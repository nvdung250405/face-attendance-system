package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.request.KioskSyncBatchRequest;
import com.fas.api.dto.request.OfflinePunchRecord;
import com.fas.api.dto.response.BatchSyncResult;
import com.fas.api.dto.response.BatchSyncResult.KioskSyncFailedItem;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.cache.CooldownManager;
import com.fas.service.metrics.FasMetrics;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;

/**
 * Non-transactional orchestrator for offline kiosk batch synchronization (ADR-0002, ADR-0005, ADR-0006).
 *
 * <p>Groups incoming punches by {@code userId ASC}, sorts each user's punches chronologically,
 * and executes each user group inside an isolated {@code REQUIRES_NEW} transaction protected by
 * {@link UserAdvisoryLockService}.</p>
 */
@Slf4j
@Service
public class OfflineBatchSyncService {

    private static final long DEFAULT_COOLDOWN_SECONDS = 120L;
    private static final int DEFAULT_PIN_LOCKOUT_MINUTES = 15;

    private final AttendanceLogRepository attendanceLogRepository;
    private final KioskRepository kioskRepository;
    private final UserRepository userRepository;
    private final ShiftManagementService shiftManagementService;
    private final PayrollPeriodService payrollPeriodService;
    private final OfflineSyncConflictRepository offlineSyncConflictRepository;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final TimelineEngine timelineEngine;
    private final CooldownManager cooldownManager;
    private final TransactionTemplate requiresNewTxTemplate;
    private final Clock clock;

    @Value("${fas.pin.lockout-minutes:15}")
    private int pinLockoutMinutes = DEFAULT_PIN_LOCKOUT_MINUTES;

    @Autowired(required = false)
    private FasMetrics fasMetrics;

    @Autowired
    public OfflineBatchSyncService(
            AttendanceLogRepository attendanceLogRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService,
            OfflineSyncConflictRepository offlineSyncConflictRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            CooldownManager cooldownManager,
            PlatformTransactionManager transactionManager) {
        this(attendanceLogRepository, kioskRepository, userRepository, shiftManagementService,
                payrollPeriodService, offlineSyncConflictRepository, userAdvisoryLockService,
                timelineEngine, cooldownManager, buildRequiresNewTemplate(transactionManager),
                Clock.systemDefaultZone());
    }

    public OfflineBatchSyncService(
            AttendanceLogRepository attendanceLogRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService,
            OfflineSyncConflictRepository offlineSyncConflictRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            CooldownManager cooldownManager,
            TransactionTemplate requiresNewTxTemplate,
            Clock clock) {
        this.attendanceLogRepository = attendanceLogRepository;
        this.kioskRepository = kioskRepository;
        this.userRepository = userRepository;
        this.shiftManagementService = shiftManagementService;
        this.payrollPeriodService = payrollPeriodService;
        this.offlineSyncConflictRepository = offlineSyncConflictRepository;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.timelineEngine = timelineEngine;
        this.cooldownManager = cooldownManager;
        this.requiresNewTxTemplate = requiresNewTxTemplate;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    public OfflineBatchSyncService(
            AttendanceLogRepository attendanceLogRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService,
            Clock clock) {
        this(attendanceLogRepository, kioskRepository, userRepository, shiftManagementService,
                payrollPeriodService, null, null, null, null, null, clock);
    }

    public OfflineBatchSyncService(
            AttendanceLogRepository attendanceLogRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            ShiftManagementService shiftManagementService,
            Clock clock) {
        this(attendanceLogRepository, kioskRepository, userRepository, shiftManagementService,
                null, clock);
    }

    public OfflineBatchSyncService(
            AttendanceLogRepository attendanceLogRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            ShiftManagementService shiftManagementService) {
        this(attendanceLogRepository, kioskRepository, userRepository, shiftManagementService,
                null, Clock.systemDefaultZone());
    }

    private static TransactionTemplate buildRequiresNewTemplate(PlatformTransactionManager transactionManager) {
        if (transactionManager == null) {
            return null;
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template;
    }

    /**
     * Non-transactional orchestrator processing an offline batch without a header idempotency key.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    public BatchSyncResult processOfflineBatch(String kioskId, KioskSyncBatchRequest request) {
        return processOfflineBatch(kioskId, request, null);
    }

    /**
     * Non-transactional orchestrator processing up to 50 offline punch records grouped by {@code userId ASC}.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    public BatchSyncResult processOfflineBatch(
            String kioskId,
            KioskSyncBatchRequest request,
            String headerIdempotencyKey) {
        validateRequest(kioskId, request);

        Kiosk kiosk = kioskRepository.findById(kioskId)
                .orElseThrow(() -> {
                    log.warn("Kiosk not found: {}", kioskId);
                    return new ApiException(ApiErrorCode.KIOSK_NOT_FOUND,
                            "Không tìm thấy trạm Kiosk: " + kioskId);
                });

        if (Boolean.FALSE.equals(kiosk.getIsActive())) {
            log.warn("Rejected batch sync: Kiosk ID={} is inactive", kiosk.getId());
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Trạm Kiosk đã bị vô hiệu hóa");
        }

        kiosk.setLastPingAt(clock.instant());
        kioskRepository.save(kiosk);

        Map<Long, List<OfflinePunchRecord>> groupedByUser = new TreeMap<>();
        List<KioskSyncFailedItem> invalidUserFailures = new ArrayList<>();
        for (OfflinePunchRecord record : request.records()) {
            Long uid = record.employeeId();
            if (uid == null || uid <= 0) {
                invalidUserFailures.add(new KioskSyncFailedItem(
                        record.effectiveLocalRecordId(),
                        "VALIDATION_FAILED",
                        "userId không hợp lệ"));
                continue;
            }
            groupedByUser.computeIfAbsent(uid, ignored -> new ArrayList<>()).add(record);
        }

        List<String> syncedLocalIds = new ArrayList<>();
        List<KioskSyncFailedItem> failedItems = new ArrayList<>(invalidUserFailures);

        for (Map.Entry<Long, List<OfflinePunchRecord>> entry : groupedByUser.entrySet()) {
            Long userId = entry.getKey();
            List<OfflinePunchRecord> userRecords = entry.getValue();
            userRecords.sort(Comparator.comparing(OfflinePunchRecord::punchTimestamp));

            UserBatchOutcome outcome = executeInUserTransaction(
                    () -> processUserRecords(kiosk, userId, userRecords, headerIdempotencyKey));
            if (outcome != null) {
                syncedLocalIds.addAll(outcome.syncedLocalIds());
                failedItems.addAll(outcome.failedItems());
            }
        }

        return new BatchSyncResult(syncedLocalIds.size(), syncedLocalIds, failedItems);
    }

    private UserBatchOutcome processUserRecords(
            Kiosk kiosk,
            Long userId,
            List<OfflinePunchRecord> userRecords,
            String headerIdempotencyKey) {
        if (userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(userId);
        }

        Kiosk activeKiosk = kioskRepository.findById(kiosk.getId()).orElse(kiosk);

        List<String> synced = new ArrayList<>();
        List<KioskSyncFailedItem> failed = new ArrayList<>();

        Optional<User> userOpt = userRepository.findById(userId);
        if (userOpt.isEmpty()) {
            log.warn("Batch sync skipped records for unknown userId={}", userId);
            for (OfflinePunchRecord rec : userRecords) {
                failed.add(new KioskSyncFailedItem(
                        rec.effectiveLocalRecordId(),
                        "UNKNOWN_USER",
                        "Nhân viên ID=" + userId + " không tồn tại"));
            }
            return new UserBatchOutcome(synced, failed);
        }

        User employee = userOpt.get();
        if (isEmployeeInactive(employee)) {
            for (OfflinePunchRecord rec : userRecords) {
                String localId = rec.effectiveLocalRecordId();
                String detail = "Tài khoản nhân viên không ở trạng thái ACTIVE";
                persistConflictIdempotently(kiosk, employee, rec, localId,
                        rec.punchTimestamp().toInstant(), "USER_INACTIVE", detail);
                failed.add(new KioskSyncFailedItem(localId, "USER_INACTIVE", detail));
            }
            return new UserBatchOutcome(synced, failed);
        }

        long configuredCooldown = cooldownManager != null
                ? cooldownManager.getCooldownSeconds()
                : DEFAULT_COOLDOWN_SECONDS;
        long cooldownSeconds = configuredCooldown > 0 ? configuredCooldown : DEFAULT_COOLDOWN_SECONDS;

        List<Instant> acceptedInBatchInstants = new ArrayList<>();
        Set<LocalDate> affectedDates = new LinkedHashSet<>();
        ZoneId lastZoneId = resolveEmployeeZone(activeKiosk, employee);
        AttendanceLog lastAcceptedLog = null;

        for (OfflinePunchRecord record : userRecords) {
            String localRecordId = record.effectiveLocalRecordId();
            Instant punchInstant = record.punchTimestamp().toInstant();

            ZoneId zoneId;
            try {
                zoneId = resolveZone(activeKiosk, record.siteTimezone(), employee);
            } catch (ApiException ex) {
                String detail = ex.getMessage();
                persistConflictIdempotently(kiosk, employee, record, localRecordId,
                        punchInstant, "INVALID_TIMEZONE", detail);
                failed.add(new KioskSyncFailedItem(localRecordId, "INVALID_TIMEZONE", detail));
                continue;
            }
            lastZoneId = zoneId;
            LocalDate workDate = punchInstant.atZone(zoneId).toLocalDate();
            LocalTime punchTime = punchInstant.atZone(zoneId).toLocalTime();

            String itemIdempotencyKey = resolveItemIdempotencyKey(record, localRecordId, headerIdempotencyKey);

            // 1. Idempotency check (existing AttendanceLog or existing OfflineSyncConflict)
            if (isAlreadySynced(userId, punchInstant, itemIdempotencyKey)) {
                synced.add(localRecordId);
                continue;
            }

            if (offlineSyncConflictRepository != null) {
                Optional<OfflineSyncConflict> existingConflictOpt = offlineSyncConflictRepository
                        .findByKioskIdAndLocalRecordId(kiosk.getId(), localRecordId);
                if (existingConflictOpt.isPresent()) {
                    OfflineSyncConflict existingConflict = existingConflictOpt.get();
                    if (existingConflict.getStatus() == OfflineSyncConflictStatus.OPEN) {
                        failed.add(new KioskSyncFailedItem(
                                localRecordId,
                                existingConflict.getFailureCode(),
                                existingConflict.getFailureDetail()));
                    } else {
                        synced.add(localRecordId);
                    }
                    continue;
                }
            }

            // 2. Future punch guard (> 2 minutes ahead of server clock)
            if (punchInstant.isAfter(clock.instant().plus(2, ChronoUnit.MINUTES))) {
                String detail = "Mốc thời gian chấm công ở tương lai: " + punchInstant;
                persistConflictIdempotently(kiosk, employee, record, localRecordId,
                        punchInstant, "FUTURE_TIMESTAMP", detail);
                failed.add(new KioskSyncFailedItem(localRecordId, "FUTURE_TIMESTAMP", detail));
                continue;
            }

            // 3. Offline PIN post-verification (ADR-0005)
            if (Boolean.TRUE.equals(record.offlinePinVerified())) {
                String pinFailureCode = validateOfflinePinPostVerification(employee, record, punchInstant);
                if (pinFailureCode != null) {
                    String detail = "OFFLINE_PIN_LOCKED".equals(pinFailureCode)
                            ? "Lượt chấm PIN ngoại tuyến nằm trong cửa sổ khóa PIN"
                            : "Bộ xác thực PIN ngoại tuyến đã lỗi thời sau khi đổi PIN";
                    persistConflictIdempotently(kiosk, employee, record, localRecordId,
                            punchInstant, pinFailureCode, detail);
                    failed.add(new KioskSyncFailedItem(localRecordId, pinFailureCode, detail));
                    continue;
                }
            }

            // 4. Payroll period lock check (FOR SHARE)
            if (payrollPeriodService != null) {
                try {
                    payrollPeriodService.assertPeriodNotLocked(punchInstant, zoneId);
                } catch (ApiException ex) {
                    if (ex.getErrorCode() == ApiErrorCode.PERIOD_LOCKED) {
                        String detail = ex.getMessage();
                        persistConflictIdempotently(kiosk, employee, record, localRecordId,
                                punchInstant, "PERIOD_LOCKED", detail);
                        failed.add(new KioskSyncFailedItem(localRecordId, "PERIOD_LOCKED", detail));
                        continue;
                    }
                    throw ex;
                }
            }

            // 5. DB-authoritative 120s cooldown check inside advisory-locked tx
            if (violatesDatabaseCooldown(userId, punchInstant, cooldownSeconds, acceptedInBatchInstants)) {
                String detail = "Vi phạm cửa sổ cooldown 120 giây";
                persistConflictIdempotently(kiosk, employee, record, localRecordId,
                        punchInstant, "COOLDOWN_ACTIVE", detail);
                failed.add(new KioskSyncFailedItem(localRecordId, "COOLDOWN_ACTIVE", detail));
                continue;
            }

            // 6. Save AttendanceLog
            ParsedCapture parsed = parseCapture(record.verificationMethod());
            PunchType punchType = determineInitialPunchType(
                    userId, punchInstant, workDate, zoneId, lastAcceptedLog);

            AttendanceStatus status;
            int lateMinutes = 0;
            int overtimeMinutes = 0;
            if (punchType == PunchType.CHECK_IN) {
                ShiftEvaluationResult eval = shiftManagementService.evaluatePunch(userId, workDate, punchTime);
                status = eval.status();
                lateMinutes = (int) eval.lateMinutes();
            } else {
                Optional<Shift> shiftOpt = ShiftManagementService.resolveCheckOutShift(
                        shiftManagementService, userId, workDate, punchTime);
                ShiftManagementService.CheckOutEvaluation checkOutEval =
                        ShiftManagementService.evaluateCheckOut(shiftOpt, workDate, punchTime);
                status = checkOutEval.status();
                overtimeMinutes = checkOutEval.overtimeMinutes();
            }

            AttendanceLog logEntry = AttendanceLog.builder()
                    .user(employee)
                    .kiosk(kiosk)
                    .punchTimestamp(punchInstant)
                    .punchType(punchType)
                    .captureSource(parsed.captureSource())
                    .verificationMethod(parsed.verificationMethod())
                    .confidenceScore(record.confidenceScore())
                    .siteTimezone(zoneId.getId())
                    .workDate(workDate)
                    .status(status)
                    .lateMinutes(lateMinutes)
                    .overtimeMinutes(overtimeMinutes)
                    .isOfflineSync(true)
                    .offlinePinVerified(Boolean.TRUE.equals(record.offlinePinVerified()))
                    .verifierPinUpdatedAt(record.verifierPinUpdatedAt() != null
                            ? record.verifierPinUpdatedAt().toInstant() : null)
                    .idempotencyKey(itemIdempotencyKey)
                    .createdAt(clock.instant())
                    .build();

            AttendanceLog saved = attendanceLogRepository.save(logEntry);
            if (fasMetrics != null) {
                fasMetrics.recordAttendancePunch(
                        saved.getCaptureSource() != null ? saved.getCaptureSource().name() : null);
            }
            acceptedInBatchInstants.add(punchInstant);
            affectedDates.add(workDate);
            lastAcceptedLog = saved;
            synced.add(localRecordId);
        }

        if (timelineEngine != null && !affectedDates.isEmpty()) {
            for (LocalDate affectedDate : affectedDates) {
                timelineEngine.reevaluate(userId, affectedDate, lastZoneId);
            }
        }

        if (cooldownManager != null && lastAcceptedLog != null) {
            LocalDate lastWorkDate = lastAcceptedLog.getWorkDate() != null
                    ? lastAcceptedLog.getWorkDate()
                    : lastAcceptedLog.getPunchTimestamp().atZone(lastZoneId).toLocalDate();
            cooldownManager.recordPunchAfterCommit(
                    userId,
                    lastWorkDate,
                    lastAcceptedLog.getPunchTimestamp(),
                    lastAcceptedLog.getPunchType(),
                    kiosk.getId());
        }

        return new UserBatchOutcome(synced, failed);
    }

    private String validateOfflinePinPostVerification(
            User employee,
            OfflinePunchRecord record,
            Instant punchInstant) {
        if (employee.getPinLockedAt() != null) {
            Instant lockStart = employee.getPinLockedAt();
            Instant lockEnd = lockStart.plus(pinLockoutMinutes, ChronoUnit.MINUTES);
            if (!punchInstant.isBefore(lockStart) && !punchInstant.isAfter(lockEnd)) {
                return "OFFLINE_PIN_LOCKED";
            }
        }
        Instant verifierPinUpdatedAt = record.verifierPinUpdatedAt() != null
                ? record.verifierPinUpdatedAt().toInstant()
                : null;
        if (verifierPinUpdatedAt != null
                && employee.getPinUpdatedAt() != null
                && verifierPinUpdatedAt.isBefore(employee.getPinUpdatedAt())
                && !punchInstant.isBefore(employee.getPinUpdatedAt())) {
            return "STALE_OFFLINE_PIN_VERIFIER";
        }
        return null;
    }

    private boolean isAlreadySynced(Long userId, Instant punchInstant, String itemIdempotencyKey) {
        if (attendanceLogRepository.existsByUserIdAndPunchTimestamp(userId, punchInstant)) {
            return true;
        }
        if (StringUtils.hasText(itemIdempotencyKey)) {
            Specification<AttendanceLog> spec = (root, query, cb) -> {
                Predicate keyMatch = cb.equal(root.get("idempotencyKey"), itemIdempotencyKey);
                Predicate userMatch = cb.equal(root.get("user").get("id"), userId);
                return cb.and(userMatch, keyMatch);
            };
            return !attendanceLogRepository.findAll(spec).isEmpty();
        }
        return false;
    }

    private boolean violatesDatabaseCooldown(
            Long userId,
            Instant punchInstant,
            long cooldownSeconds,
            List<Instant> acceptedInBatchInstants) {
        for (Instant batchInstant : acceptedInBatchInstants) {
            if (Math.abs(Duration.between(batchInstant, punchInstant).getSeconds()) < cooldownSeconds) {
                return true;
            }
        }
        var nearbyPage = attendanceLogRepository
                .findByUserIdAndPunchTimestampBetween(
                        userId,
                        punchInstant.minusSeconds(cooldownSeconds),
                        punchInstant.plusSeconds(cooldownSeconds),
                        Pageable.unpaged());
        List<AttendanceLog> nearby = nearbyPage != null ? nearbyPage.getContent() : List.of();
        return nearby.stream()
                .anyMatch(existing -> existing.getPunchTimestamp() != null
                        && !existing.getPunchTimestamp().equals(punchInstant)
                        && Math.abs(Duration.between(existing.getPunchTimestamp(), punchInstant).getSeconds())
                        < cooldownSeconds);
    }

    private void persistConflictIdempotently(
            Kiosk kiosk,
            User employee,
            OfflinePunchRecord record,
            String localRecordId,
            Instant punchInstant,
            String failureCode,
            String failureDetail) {
        if (offlineSyncConflictRepository == null) {
            return;
        }
        Optional<OfflineSyncConflict> existingOpt = offlineSyncConflictRepository
                .findByKioskIdAndLocalRecordId(kiosk.getId(), localRecordId);
        if (existingOpt.isPresent()) {
            return;
        }

        CaptureSource source = CaptureSource.KIOSK_FACE;
        try {
            source = parseCapture(record.verificationMethod()).captureSource();
        } catch (ApiException ignored) {
            if (Boolean.TRUE.equals(record.offlinePinVerified())) {
                source = CaptureSource.KIOSK_PIN;
            }
        }

        OfflineSyncConflict conflict = OfflineSyncConflict.builder()
                .kiosk(kiosk)
                .localRecordId(localRecordId)
                .user(employee)
                .punchTimestamp(punchInstant)
                .captureSource(source)
                .failureCode(failureCode)
                .failureDetail(failureDetail)
                .status(OfflineSyncConflictStatus.OPEN)
                .createdAt(clock.instant())
                .build();
        offlineSyncConflictRepository.save(conflict);
        if (fasMetrics != null) {
            fasMetrics.recordOfflineSyncConflict();
        }
    }

    private PunchType determineInitialPunchType(
            Long userId,
            Instant punchInstant,
            LocalDate punchDate,
            ZoneId zoneId,
            AttendanceLog lastAcceptedLog) {
        if (lastAcceptedLog != null && lastAcceptedLog.getPunchTimestamp() != null) {
            LocalDate lastDate = lastAcceptedLog.getWorkDate() != null
                    ? lastAcceptedLog.getWorkDate()
                    : lastAcceptedLog.getPunchTimestamp().atZone(zoneId).toLocalDate();
            if (punchDate.equals(lastDate)) {
                return lastAcceptedLog.getPunchType() == PunchType.CHECK_IN
                        ? PunchType.CHECK_OUT
                        : PunchType.CHECK_IN;
            }
            if (punchDate.minusDays(1).equals(lastDate)
                    && lastAcceptedLog.getPunchType() == PunchType.CHECK_IN) {
                Optional<Shift> shiftOpt = shiftManagementService.findActiveShiftForUser(userId, lastDate);
                if (shiftOpt.isEmpty()) {
                    shiftOpt = shiftManagementService.findActiveShiftForUser(userId, punchDate);
                }
                int maxWindowHours = shiftOpt.map(Shift::getMaxPairingWindowHours).orElse(16);
                if (Duration.between(lastAcceptedLog.getPunchTimestamp(), punchInstant)
                                .compareTo(Duration.ofHours(maxWindowHours)) <= 0
                        && shiftOpt.isPresent()
                        && Boolean.TRUE.equals(shiftOpt.get().getIsOvernight())) {
                    return PunchType.CHECK_OUT;
                }
            }
        }

        Instant startOfDay = punchDate.atStartOfDay(zoneId).toInstant();
        Instant endOfDay = punchDate.plusDays(1).atStartOfDay(zoneId).toInstant().minusNanos(1);

        Optional<AttendanceLog> latestLog = attendanceLogRepository
                .findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                        userId, startOfDay, endOfDay);

        if (latestLog.isEmpty()) {
            Instant yesterdayStart = punchDate.minusDays(1).atStartOfDay(zoneId).toInstant();
            Optional<AttendanceLog> yesterdayLog = attendanceLogRepository
                    .findFirstByUserIdAndPunchTimestampBetweenOrderByPunchTimestampDesc(
                            userId, yesterdayStart, startOfDay);
            if (yesterdayLog.isPresent() && yesterdayLog.get().getPunchType() == PunchType.CHECK_IN) {
                Optional<Shift> shiftOpt = shiftManagementService.findActiveShiftForUser(
                        userId, punchDate.minusDays(1));
                if (shiftOpt.isEmpty()) {
                    shiftOpt = shiftManagementService.findActiveShiftForUser(userId, punchDate);
                }
                int maxWindowHours = shiftOpt.map(Shift::getMaxPairingWindowHours).orElse(16);
                Instant yesterdayPunchInstant = yesterdayLog.get().getPunchTimestamp();
                if (punchInstant != null && yesterdayPunchInstant != null
                        && Duration.between(yesterdayPunchInstant, punchInstant)
                                .compareTo(Duration.ofHours(maxWindowHours)) > 0) {
                    return PunchType.CHECK_IN;
                }
                if (shiftOpt.isPresent() && Boolean.TRUE.equals(shiftOpt.get().getIsOvernight())) {
                    return PunchType.CHECK_OUT;
                }
            }
            return PunchType.CHECK_IN;
        }

        return latestLog.get().getPunchType() == PunchType.CHECK_IN ? PunchType.CHECK_OUT : PunchType.CHECK_IN;
    }

    private void validateRequest(String kioskId, KioskSyncBatchRequest request) {
        if (!StringUtils.hasText(kioskId)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "kioskId không được để trống");
        }
        if (request == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Dữ liệu gói đồng bộ không được để trống");
        }
        if (request.records() == null || request.records().isEmpty()) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Danh sách bản ghi records không được để trống");
        }
        if (request.records().size() > 50) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Gói đồng bộ chỉ được chứa tối đa 50 bản ghi");
        }
    }

    private <T> T executeInUserTransaction(java.util.function.Supplier<T> action) {
        if (requiresNewTxTemplate != null) {
            return requiresNewTxTemplate.execute(status -> action.get());
        }
        return action.get();
    }

    private String resolveItemIdempotencyKey(
            OfflinePunchRecord record,
            String localRecordId,
            String headerIdempotencyKey) {
        if (StringUtils.hasText(record.idempotencyKey())) {
            return record.idempotencyKey().trim();
        }
        if (StringUtils.hasText(headerIdempotencyKey)) {
            return headerIdempotencyKey.trim() + ":" + localRecordId;
        }
        return null;
    }

    private boolean isEmployeeInactive(User employee) {
        return employee.getEmploymentStatus() != EmploymentStatus.ACTIVE
                || employee.getStatus() == EmployeeStatus.TERMINATED
                || employee.getStatus() == EmployeeStatus.SUSPENDED;
    }

    private ZoneId resolveZone(Kiosk kiosk, String itemSiteTimezone, User employee) {
        if (kiosk != null && kiosk.getSite() != null && StringUtils.hasText(kiosk.getSite().getTimezone())) {
            return safeZoneId(kiosk.getSite().getTimezone());
        }
        if (StringUtils.hasText(itemSiteTimezone)) {
            return safeZoneId(itemSiteTimezone);
        }
        return resolveEmployeeZone(kiosk, employee);
    }

    private ZoneId resolveEmployeeZone(Kiosk kiosk, User employee) {
        if (kiosk != null && kiosk.getSite() != null && StringUtils.hasText(kiosk.getSite().getTimezone())) {
            return safeZoneId(kiosk.getSite().getTimezone());
        }
        if (employee != null && employee.getSite() != null && StringUtils.hasText(employee.getSite().getTimezone())) {
            return safeZoneId(employee.getSite().getTimezone());
        }
        return TimeConstants.VIETNAM_ZONE;
    }

    private ZoneId safeZoneId(String rawZone) {
        try {
            return ZoneId.of(rawZone.trim());
        } catch (DateTimeException ex) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Múi giờ không hợp lệ: " + rawZone);
        }
    }

    private ParsedCapture parseCapture(String rawMethod) {
        if (!StringUtils.hasText(rawMethod)) {
            return new ParsedCapture(CaptureSource.KIOSK_FACE, VerificationMethod.VERIFICATION_FACE);
        }
        String normalized = rawMethod.trim().toUpperCase();
        return switch (normalized) {
            case "VERIFICATION_FACE", "KIOSK_FACE", "FACE" ->
                    new ParsedCapture(CaptureSource.KIOSK_FACE, VerificationMethod.VERIFICATION_FACE);
            case "VERIFICATION_PIN", "KIOSK_PIN", "PIN" ->
                    new ParsedCapture(CaptureSource.KIOSK_PIN, VerificationMethod.VERIFICATION_PIN);
            default -> throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Phương thức xác thực không hợp lệ: " + rawMethod);
        };
    }

    public void clearCooldownBuffer() {
        // No-op: cooldown is enforced authoritatively in DB under per-user advisory locks.
    }

    private record ParsedCapture(CaptureSource captureSource, VerificationMethod verificationMethod) {
    }

    private record UserBatchOutcome(
            List<String> syncedLocalIds,
            List<KioskSyncFailedItem> failedItems) {
    }
}
