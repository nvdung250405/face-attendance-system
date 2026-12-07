package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.PageResponse;
import com.fas.api.dto.attendance.AttendanceModificationHistoryResponse;
import com.fas.api.dto.attendance.CreateManualAttendanceRequest;
import com.fas.api.dto.attendance.DashboardSummaryResponse;
import com.fas.api.dto.request.AdjustAttendanceRequest;
import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.dto.response.AttendanceStatsResponse;
import com.fas.api.dto.response.PunchResult;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AttendanceModificationHistoryRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditContextHolder;
import com.fas.service.audit.AuditService;
import com.fas.service.audit.Auditable;
import com.fas.service.cache.CooldownManager;
import com.fas.service.metrics.FasMetrics;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Core attendance processing service covering online kiosk punches, PIN punches,
 * manual HR adjustments, dashboard KPIs, and modification history (ADR-0006, ADR-0007).
 */
@Slf4j
@Service
@Transactional(readOnly = true)
public class AttendanceService {

    private static final long DEFAULT_COOLDOWN_SECONDS = 120L;

    private final AttendanceLogRepository attendanceLogRepository;
    private final UserRepository userRepository;
    private final KioskRepository kioskRepository;
    private final ShiftManagementService shiftManagementService;
    private final CooldownManager cooldownManager;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final AttendanceModificationHistoryRepository attendanceModificationHistoryRepository;
    private final PayrollPeriodService payrollPeriodService;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final TimelineEngine timelineEngine;
    private final AuditService auditService;
    private final SiteRepository siteRepository;
    private final LeaveRecordRepository leaveRecordRepository;
    private final OfflineSyncConflictRepository offlineSyncConflictRepository;
    private final Clock clock;

    @Autowired(required = false)
    private FasMetrics fasMetrics;

    @Autowired
    public AttendanceService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            KioskRepository kioskRepository,
            ShiftManagementService shiftManagementService,
            CooldownManager cooldownManager,
            StompEventBroadcaster stompEventBroadcaster,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            AuditService auditService,
            SiteRepository siteRepository,
            LeaveRecordRepository leaveRecordRepository,
            OfflineSyncConflictRepository offlineSyncConflictRepository) {
        this(attendanceLogRepository, userRepository, kioskRepository, shiftManagementService,
                cooldownManager, stompEventBroadcaster, attendanceModificationHistoryRepository,
                payrollPeriodService, userAdvisoryLockService, timelineEngine, auditService,
                siteRepository, leaveRecordRepository, offlineSyncConflictRepository,
                Clock.systemDefaultZone());
    }

    public AttendanceService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            KioskRepository kioskRepository,
            ShiftManagementService shiftManagementService,
            CooldownManager cooldownManager,
            StompEventBroadcaster stompEventBroadcaster,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            AuditService auditService,
            SiteRepository siteRepository,
            LeaveRecordRepository leaveRecordRepository,
            OfflineSyncConflictRepository offlineSyncConflictRepository,
            Clock clock) {
        this.attendanceLogRepository = attendanceLogRepository;
        this.userRepository = userRepository;
        this.kioskRepository = kioskRepository;
        this.shiftManagementService = shiftManagementService;
        this.cooldownManager = cooldownManager;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.attendanceModificationHistoryRepository = attendanceModificationHistoryRepository;
        this.payrollPeriodService = payrollPeriodService;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.timelineEngine = timelineEngine;
        this.auditService = auditService;
        this.siteRepository = siteRepository;
        this.leaveRecordRepository = leaveRecordRepository;
        this.offlineSyncConflictRepository = offlineSyncConflictRepository;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    public AttendanceService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            KioskRepository kioskRepository,
            ShiftManagementService shiftManagementService,
            CooldownManager cooldownManager,
            StompEventBroadcaster stompEventBroadcaster,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository,
            PayrollPeriodService payrollPeriodService) {
        this(attendanceLogRepository, userRepository, kioskRepository, shiftManagementService,
                cooldownManager, stompEventBroadcaster, attendanceModificationHistoryRepository,
                payrollPeriodService, null, null, null, null, null, null, Clock.systemDefaultZone());
    }

    public AttendanceService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            KioskRepository kioskRepository,
            ShiftManagementService shiftManagementService,
            CooldownManager cooldownManager,
            StompEventBroadcaster stompEventBroadcaster,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository) {
        this(attendanceLogRepository, userRepository, kioskRepository, shiftManagementService,
                cooldownManager, stompEventBroadcaster, attendanceModificationHistoryRepository, null);
    }

    public AttendanceService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            KioskRepository kioskRepository,
            ShiftManagementService shiftManagementService,
            CooldownManager cooldownManager,
            StompEventBroadcaster stompEventBroadcaster) {
        this(attendanceLogRepository, userRepository, kioskRepository, shiftManagementService,
                cooldownManager, stompEventBroadcaster, null, null);
    }

    /**
     * Records an online punch from a kiosk without an explicit idempotency key header.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public PunchResult recordPunch(String kioskId, KioskPunchRequest request) {
        return recordPunch(kioskId, request, null);
    }

    /**
     * Records an online punch from a kiosk with optional {@code Idempotency-Key} deduplication,
     * per-user advisory locking, DB-authoritative 120s cooldown enforcement, and timeline re-evaluation.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public PunchResult recordPunch(String kioskId, KioskPunchRequest request, String idempotencyKey) {
        Kiosk kiosk = kioskRepository.findByIdAndIsActiveTrue(kioskId)
                .orElseThrow(() -> {
                    log.warn("Rejected punch: Kiosk '{}' not found or inactive", kioskId);
                    return new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                            "Trạm Kiosk không tồn tại hoặc đã bị vô hiệu hóa: " + kioskId);
                });

        User employee = userRepository.findById(request.employeeId())
                .orElseThrow(() -> {
                    log.warn("Rejected punch: Employee ID={} not found", request.employeeId());
                    return new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                            "Không tìm thấy nhân sự ID=" + request.employeeId());
                });

        if (isEmployeeInactive(employee)) {
            log.warn("Rejected punch: Employee ID={} is not active (employmentStatus={}, status={})",
                    employee.getId(), employee.getEmploymentStatus(), employee.getStatus());
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Tài khoản nhân viên không ở trạng thái hoạt động: " + employee.getEmploymentStatus());
        }

        ZoneId zoneId = resolvePunchZone(kiosk, request.siteTimezone(), employee);
        String siteTimezone = zoneId.getId();
        OffsetDateTime punchTimeOffset = request.punchTimestamp().atZoneSameInstant(zoneId).toOffsetDateTime();
        Instant punchInstant = punchTimeOffset.toInstant();
        LocalDate workDate = punchTimeOffset.toLocalDate();
        LocalTime punchTime = punchTimeOffset.toLocalTime();

        if (punchInstant.isAfter(clock.instant().plus(2, ChronoUnit.MINUTES))) {
            log.warn("Rejected punch: Employee ID={} sent future timestamp {}", employee.getId(), punchInstant);
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Thời gian điểm danh không được ở tương lai");
        }

        ParsedCapture parsedCapture = parseCapture(request.verificationMethod());

        if (userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(employee.getId());
        }

        if (payrollPeriodService != null) {
            payrollPeriodService.assertPeriodNotLocked(punchInstant, zoneId);
        }

        if (StringUtils.hasText(idempotencyKey)) {
            Optional<AttendanceLog> existingByKey = findExistingByIdempotencyKey(
                    employee.getId(), idempotencyKey.trim());
            if (existingByKey.isPresent()) {
                return toPunchResult(existingByKey.get(), zoneId);
            }
        }

        enforceDatabaseCooldown(employee.getId(), punchInstant);

        PunchType punchType = determinePunchType(employee.getId(), punchInstant, workDate, zoneId);

        AttendanceStatus status;
        int lateMinutes = 0;
        int overtimeMinutes = 0;

        if (punchType == PunchType.CHECK_IN) {
            Instant dayStart = workDate.atStartOfDay(zoneId).toInstant();
            Instant dayEnd = workDate.plusDays(1).atStartOfDay(zoneId).toInstant().minusNanos(1);
            boolean duplicateCheckIn = attendanceLogRepository
                    .existsByUserIdAndPunchTimestampBetweenAndPunchType(
                            employee.getId(), dayStart, dayEnd, PunchType.CHECK_IN);
            if (duplicateCheckIn) {
                status = AttendanceStatus.ANOMALOUS;
                lateMinutes = 0;
            } else {
                ShiftEvaluationResult evaluation = shiftManagementService.evaluatePunch(
                        employee.getId(), workDate, punchTime);
                status = evaluation.status();
                lateMinutes = (int) evaluation.lateMinutes();
            }
        } else {
            Optional<Shift> shiftOpt = ShiftManagementService.resolveCheckOutShift(
                    shiftManagementService, employee.getId(), workDate, punchTime);
            ShiftManagementService.CheckOutEvaluation checkOutEval =
                    ShiftManagementService.evaluateCheckOut(shiftOpt, workDate, punchTime);
            status = checkOutEval.status();
            overtimeMinutes = checkOutEval.overtimeMinutes();
        }

        AttendanceLog attendanceLog = AttendanceLog.builder()
                .user(employee)
                .punchTimestamp(punchInstant)
                .punchType(punchType)
                .captureSource(parsedCapture.captureSource())
                .verificationMethod(parsedCapture.verificationMethod())
                .confidenceScore(request.confidenceScore())
                .kiosk(kiosk)
                .siteTimezone(siteTimezone)
                .workDate(workDate)
                .status(status)
                .lateMinutes(lateMinutes)
                .overtimeMinutes(overtimeMinutes)
                .isOfflineSync(false)
                .idempotencyKey(StringUtils.hasText(idempotencyKey) ? idempotencyKey.trim() : null)
                .build();

        AttendanceLog savedLog = attendanceLogRepository.save(attendanceLog);
        if (fasMetrics != null) {
            fasMetrics.recordAttendancePunch(parsedCapture.captureSource().name());
        }

        if (timelineEngine != null) {
            List<AttendanceLog> reevaluated = timelineEngine.reevaluate(employee.getId(), workDate, zoneId);
            if (savedLog.getId() != null) {
                Long savedLogId = savedLog.getId();
                savedLog = reevaluated.stream()
                        .filter(l -> savedLogId.equals(l.getId()))
                        .findFirst()
                        .orElse(savedLog);
            }
        }

        if (cooldownManager != null) {
            cooldownManager.recordPunchAfterCommit(
                    employee.getId(), workDate, punchInstant, savedLog.getPunchType(), kiosk.getId());
        }

        log.info("Recorded punch: LogID={}, User={}, Type={}, Status={}, LateMinutes={}, OvertimeMinutes={}",
                savedLog.getId(), employee.getEmployeeCode(), savedLog.getPunchType(),
                savedLog.getStatus(), savedLog.getLateMinutes(), savedLog.getOvertimeMinutes());

        AttendanceLogItem logItem = toAttendanceLogItem(savedLog, zoneId);
        try {
            stompEventBroadcaster.broadcastAttendancePunch(logItem);
        } catch (Exception e) {
            log.error("Failed to broadcast STOMP punch event for LogID={}: {}",
                    savedLog.getId(), e.getMessage());
        }

        return toPunchResult(savedLog, zoneId);
    }

    /**
     * Clean entry point for recording an online punch after {@code KioskPinController} verifies PIN.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public PunchResult recordVerifiedPinPunch(
            String kioskId,
            Long userId,
            OffsetDateTime punchTimestamp,
            String idempotencyKey) {
        OffsetDateTime effectiveTimestamp = punchTimestamp != null
                ? punchTimestamp
                : OffsetDateTime.ofInstant(clock.instant(), TimeConstants.VIETNAM_ZONE);
        KioskPunchRequest request = new KioskPunchRequest(
                userId, effectiveTimestamp, CaptureSource.KIOSK_PIN.name(), null, null, null);
        return recordPunch(kioskId, request, idempotencyKey);
    }

    /**
     * Creates a manual attendance log entry ({@code POST /api/v1/admin/attendance}), enforcing
     * {@code No Self-Approval}, advisory locking, payroll period locks, and timeline re-evaluation.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(noRollbackFor = ApiException.class, isolation = Isolation.READ_COMMITTED)
    public AttendanceLogItem createManualAttendance(CreateManualAttendanceRequest request, Long actorUserId) {
        User employee = userRepository.findById(request.userId())
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân sự ID=" + request.userId()));

        User actor = actorUserId != null
                ? userRepository.findById(actorUserId)
                        .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                                "Không tìm thấy người thao tác ID=" + actorUserId))
                : null;

        boolean isFallbackOverride = actor != null && actor.getRole() == Role.ADMIN;
        if (actor != null && actor.getId().equals(employee.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", "ATTENDANCE_LOG", String.valueOf(employee.getId()),
                    null, Map.of("actorId", actor.getId(), "userId", employee.getId(),
                            "operation", "CREATE_MANUAL_ATTENDANCE"), isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự tạo bản ghi chấm công cho chính mình");
        }

        if (userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(employee.getId());
        }

        ZoneId zoneId = resolveEmployeeZone(employee);
        Instant punchInstant = request.punchTimestamp().toInstant();
        LocalDate workDate = punchInstant.atZone(zoneId).toLocalDate();

        if (payrollPeriodService != null) {
            payrollPeriodService.assertPeriodNotLocked(punchInstant, zoneId);
        }

        if (attendanceLogRepository.existsByUserIdAndPunchTimestamp(employee.getId(), punchInstant)) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Đã tồn tại bản ghi chấm công tại mốc thời gian này");
        }

        LocalTime punchTime = punchInstant.atZone(zoneId).toLocalTime();
        AttendanceStatus initialStatus;
        int lateMinutes = 0;
        int overtimeMinutes = 0;
        if (request.punchType() == PunchType.CHECK_IN) {
            ShiftEvaluationResult eval = shiftManagementService.evaluatePunch(
                    employee.getId(), workDate, punchTime);
            initialStatus = eval.status();
            lateMinutes = (int) eval.lateMinutes();
        } else {
            Optional<Shift> shiftOpt = ShiftManagementService.resolveCheckOutShift(
                    shiftManagementService, employee.getId(), workDate, punchTime);
            ShiftManagementService.CheckOutEvaluation checkOutEval =
                    ShiftManagementService.evaluateCheckOut(shiftOpt, workDate, punchTime);
            initialStatus = checkOutEval.status();
            overtimeMinutes = checkOutEval.overtimeMinutes();
        }

        AttendanceLog logEntry = AttendanceLog.builder()
                .user(employee)
                .punchTimestamp(punchInstant)
                .punchType(request.punchType())
                .captureSource(CaptureSource.HR_MANUAL)
                .verificationMethod(VerificationMethod.MANUAL_HR)
                .kiosk(null)
                .siteTimezone(zoneId.getId())
                .workDate(workDate)
                .status(initialStatus)
                .lateMinutes(lateMinutes)
                .overtimeMinutes(overtimeMinutes)
                .isOfflineSync(false)
                .build();

        AttendanceLog saved = attendanceLogRepository.save(logEntry);
        if (fasMetrics != null) {
            fasMetrics.recordAttendancePunch(CaptureSource.HR_MANUAL.name());
        }

        if (timelineEngine != null) {
            List<AttendanceLog> reevaluated = timelineEngine.reevaluate(employee.getId(), workDate, zoneId);
            if (saved.getId() != null) {
                Long savedId = saved.getId();
                saved = reevaluated.stream()
                        .filter(l -> savedId.equals(l.getId()))
                        .findFirst()
                        .orElse(saved);
            }
        }

        saveModificationHistory(saved.getId(), null, saved.getPunchTimestamp(),
                null, saved.getStatus(), actor, request.reason().trim());

        recordAudit("CREATE_MANUAL_ATTENDANCE", "ATTENDANCE_LOG", String.valueOf(saved.getId()),
                null, mapToAuditState(saved), isFallbackOverride);

        return toAttendanceLogItem(saved, zoneId);
    }

    /**
     * Adjusts an existing attendance log without explicit actor context (legacy callers/tests).
     */
    @Auditable(action = "UPDATE_ATTENDANCE", entityType = "ATTENDANCE_LOG", entityId = "#logId")
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(rollbackFor = Exception.class, isolation = Isolation.READ_COMMITTED)
    public AttendanceLogItem adjustAttendanceLog(Long logId, AdjustAttendanceRequest request) {
        return adjustAttendanceLogInternal(logId, request, null, false);
    }

    /**
     * Adjusts an existing attendance log with explicit actor context enforcing {@code No Self-Approval}
     * and {@code isFallbackOverride} auditing when {@code ADMIN} performs HR actions.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(noRollbackFor = ApiException.class, isolation = Isolation.READ_COMMITTED)
    public AttendanceLogItem adjustAttendanceLog(Long logId, AdjustAttendanceRequest request, Long actorUserId) {
        return adjustAttendanceLogInternal(logId, request, actorUserId, true);
    }

    private AttendanceLogItem adjustAttendanceLogInternal(
            Long logId,
            AdjustAttendanceRequest request,
            Long actorUserId,
            boolean writeExplicitAudit) {
        AttendanceLog attendanceLog = attendanceLogRepository.findById(logId)
                .orElseThrow(() -> {
                    log.warn("Attendance log ID={} not found for adjustment", logId);
                    return new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                            "Không tìm thấy bản ghi điểm danh ID=" + logId);
                });

        User employee = attendanceLog.getUser();
        User actor = actorUserId != null
                ? userRepository.findById(actorUserId)
                        .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                                "Không tìm thấy người thao tác ID=" + actorUserId))
                : null;

        boolean isFallbackOverride = actor != null && actor.getRole() == Role.ADMIN;
        if (actor != null && employee != null && actor.getId().equals(employee.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", "ATTENDANCE_LOG", String.valueOf(logId),
                    null, Map.of("actorId", actor.getId(), "userId", employee.getId(),
                            "operation", "UPDATE_ATTENDANCE"), isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự điều chỉnh bản ghi chấm công của chính mình");
        }

        if (employee != null && userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(employee.getId());
        }

        ZoneId zoneId = resolveLogZone(attendanceLog);
        Instant originalTimestamp = attendanceLog.getPunchTimestamp();
        AttendanceStatus originalStatus = attendanceLog.getStatus();
        LocalDate originalWorkDate = attendanceLog.getWorkDate() != null
                ? attendanceLog.getWorkDate()
                : (originalTimestamp != null ? originalTimestamp.atZone(zoneId).toLocalDate() : null);

        if (payrollPeriodService != null) {
            if (originalTimestamp != null) {
                payrollPeriodService.assertPeriodNotLocked(originalTimestamp, zoneId);
            }
            if (request.punchTimestamp() != null) {
                payrollPeriodService.assertPeriodNotLocked(request.punchTimestamp().toInstant(), zoneId);
            }
        }

        Map<String, Object> beforeState = mapToAuditState(attendanceLog);
        AuditContextHolder.setBeforeState(beforeState);

        if (request.punchType() != null) {
            attendanceLog.setPunchType(request.punchType());
        }

        if (request.punchTimestamp() != null) {
            Instant updatedInstant = request.punchTimestamp().toInstant();
            LocalDate updatedWorkDate = updatedInstant.atZone(zoneId).toLocalDate();
            attendanceLog.setPunchTimestamp(updatedInstant);
            attendanceLog.setWorkDate(updatedWorkDate);

            if (employee != null) {
                LocalTime punchTime = updatedInstant.atZone(zoneId).toLocalTime();
                PunchType punchType = attendanceLog.getPunchType() != null
                        ? attendanceLog.getPunchType()
                        : PunchType.CHECK_IN;
                AttendanceStatus evaluatedStatus;
                int lateMinutes = 0;
                int overtimeMinutes = 0;
                if (punchType == PunchType.CHECK_IN) {
                    ShiftEvaluationResult evalResult = shiftManagementService.evaluatePunch(
                            employee.getId(), updatedWorkDate, punchTime);
                    evaluatedStatus = evalResult.status();
                    lateMinutes = (int) evalResult.lateMinutes();
                } else {
                    Optional<Shift> activeShiftOpt = ShiftManagementService.resolveCheckOutShift(
                            shiftManagementService, employee.getId(), updatedWorkDate, punchTime);
                    ShiftManagementService.CheckOutEvaluation checkOutEval =
                            ShiftManagementService.evaluateCheckOut(activeShiftOpt, updatedWorkDate, punchTime);
                    evaluatedStatus = checkOutEval.status();
                    overtimeMinutes = checkOutEval.overtimeMinutes();
                }

                AttendanceStatus finalStatus = request.status() != null ? request.status() : evaluatedStatus;
                attendanceLog.setStatus(finalStatus);
                attendanceLog.setLateMinutes(lateMinutes);
                attendanceLog.setOvertimeMinutes(overtimeMinutes);
                if (request.status() != null) {
                    normalizeMinutesForStatus(attendanceLog, finalStatus);
                }
            } else if (request.status() != null) {
                attendanceLog.setStatus(request.status());
                normalizeMinutesForStatus(attendanceLog, request.status());
            }
        } else if (request.status() != null) {
            attendanceLog.setStatus(request.status());
            if ((request.status() == AttendanceStatus.LATE || request.status() == AttendanceStatus.OVERTIME)
                    && employee != null
                    && attendanceLog.getPunchTimestamp() != null) {
                recalculateMinutesFromShift(attendanceLog, request.status(), zoneId);
            }
            normalizeMinutesForStatus(attendanceLog, request.status());
        }

        AttendanceLog saved = attendanceLogRepository.save(attendanceLog);

        if (timelineEngine != null && employee != null && saved.getWorkDate() != null) {
            if (originalWorkDate != null && !originalWorkDate.equals(saved.getWorkDate())) {
                timelineEngine.reevaluate(employee.getId(), originalWorkDate, zoneId);
            }
            List<AttendanceLog> reevaluated = timelineEngine.reevaluate(
                    employee.getId(), saved.getWorkDate(), zoneId);
            Long savedId = saved.getId();
            AttendanceLog reevaluatedSelf = reevaluated.stream()
                    .filter(l -> savedId != null && savedId.equals(l.getId()))
                    .findFirst()
                    .orElse(null);
            if (reevaluatedSelf != null) {
                if (request.status() != null) {
                    reevaluatedSelf.setStatus(request.status());
                    normalizeMinutesForStatus(reevaluatedSelf, request.status());
                    saved = attendanceLogRepository.save(reevaluatedSelf);
                } else {
                    saved = reevaluatedSelf;
                }
            }
        }

        log.info("Adjusted attendance log ID={} (Status={}, LateMinutes={}, OvertimeMinutes={}): {}",
                saved.getId(), saved.getStatus(), saved.getLateMinutes(),
                saved.getOvertimeMinutes(), request.reason());

        saveModificationHistory(saved.getId(), originalTimestamp, saved.getPunchTimestamp(),
                originalStatus, saved.getStatus(), actor, request.reason());

        if (writeExplicitAudit) {
            recordAudit("UPDATE_ATTENDANCE", "ATTENDANCE_LOG", String.valueOf(saved.getId()),
                    beforeState, mapToAuditState(saved), isFallbackOverride);
        }

        return toAttendanceLogItem(saved, zoneId);
    }

    /**
     * Returns immutable modification history for an attendance log.
     */
    @Transactional(readOnly = true)
    public List<AttendanceModificationHistoryResponse> getAttendanceModificationHistory(Long attendanceLogId) {
        if (!attendanceLogRepository.existsById(attendanceLogId)) {
            throw new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                    "Không tìm thấy bản ghi điểm danh ID=" + attendanceLogId);
        }
        return attendanceModificationHistoryRepository
                .findByAttendanceLogIdOrderByCreatedAtDesc(attendanceLogId)
                .stream()
                .map(AttendanceModificationHistoryResponse::fromEntity)
                .toList();
    }

    /**
     * Determines {@code CHECK_IN} or {@code CHECK_OUT} based on existing day/overnight logs.
     */
    public PunchType determinePunchType(Long userId, LocalDate punchDate, ZoneId zoneId) {
        return determinePunchType(userId, null, punchDate, zoneId);
    }

    /**
     * Determines {@code CHECK_IN} or {@code CHECK_OUT} considering overnight {@code maxPairingWindowHours}.
     */
    public PunchType determinePunchType(Long userId, Instant punchInstant, LocalDate punchDate, ZoneId zoneId) {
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

    /**
     * Queries paged attendance logs for HR/Admin with site, department, user, status, source, and date filters.
     */
    @Transactional(readOnly = true)
    public PageResponse<AttendanceLogItem> queryAttendanceLogs(AttendanceSearchCriteria criteria, Pageable pageable) {
        Specification<AttendanceLog> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (criteria != null) {
                if (criteria.fromDate() != null) {
                    Instant fromInstant = criteria.fromDate().atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();
                    predicates.add(cb.or(
                            cb.greaterThanOrEqualTo(root.get("workDate"), criteria.fromDate()),
                            cb.and(cb.isNull(root.get("workDate")),
                                    cb.greaterThanOrEqualTo(root.get("punchTimestamp"), fromInstant))));
                }
                if (criteria.toDate() != null) {
                    Instant toInstant = criteria.toDate().atTime(23, 59, 59, 999_999_999)
                            .atZone(TimeConstants.VIETNAM_ZONE).toInstant();
                    predicates.add(cb.or(
                            cb.lessThanOrEqualTo(root.get("workDate"), criteria.toDate()),
                            cb.and(cb.isNull(root.get("workDate")),
                                    cb.lessThanOrEqualTo(root.get("punchTimestamp"), toInstant))));
                }
                if (StringUtils.hasText(criteria.department())) {
                    predicates.add(cb.equal(root.get("user").get("department"), criteria.department().trim()));
                }
                if (criteria.departmentId() != null) {
                    predicates.add(cb.equal(root.get("user").get("departmentRef").get("id"), criteria.departmentId()));
                }
                if (criteria.siteId() != null) {
                    predicates.add(cb.equal(root.get("user").get("site").get("id"), criteria.siteId()));
                }
                if (criteria.userId() != null) {
                    predicates.add(cb.equal(root.get("user").get("id"), criteria.userId()));
                }
                if (criteria.captureSource() != null) {
                    predicates.add(cb.equal(root.get("captureSource"), criteria.captureSource()));
                }
                if (criteria.status() != null) {
                    predicates.add(cb.equal(root.get("status"), criteria.status()));
                }
                if (StringUtils.hasText(criteria.keyword())) {
                    String kw = "%" + criteria.keyword().trim().toLowerCase() + "%";
                    Predicate nameMatch = cb.like(cb.lower(root.get("user").get("fullName")), kw);
                    Predicate codeMatch = cb.like(cb.upper(root.get("user").get("employeeCode")), kw.toUpperCase());
                    predicates.add(cb.or(nameMatch, codeMatch));
                }
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<AttendanceLog> page = attendanceLogRepository.findAll(spec, pageable);
        return PageResponse.map(page, logEntry -> toAttendanceLogItem(logEntry, resolveLogZone(logEntry)));
    }

    /**
     * Legacy KPI stats endpoint backing {@code GET /api/v1/admin/attendance/stats}.
     */
    @Cacheable(value = CacheConfig.ATTENDANCE_STATS_CACHE,
            key = "#targetDate != null ? #targetDate.toString() : 'TODAY'")
    @Transactional(readOnly = true)
    public AttendanceStatsResponse getAttendanceStats(LocalDate targetDate) {
        LocalDate date = targetDate != null ? targetDate : LocalDate.now(TimeConstants.VIETNAM_ZONE);
        Instant start = date.atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();
        Instant end = date.plusDays(1).atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();

        long totalEmployees = userRepository.countByStatus(EmployeeStatus.ACTIVE);
        if (totalEmployees == 0) {
            totalEmployees = userRepository.count();
        }

        long presentCount = attendanceLogRepository.countDistinctUserByPunchTimestampBetween(start, end);
        long onTimeCount = attendanceLogRepository.countByPunchTimestampBetweenAndStatus(
                start, end, AttendanceStatus.ON_TIME);
        long lateCount = attendanceLogRepository.countByPunchTimestampBetweenAndStatus(
                start, end, AttendanceStatus.LATE);
        long absentCount = Math.max(0, totalEmployees - presentCount);

        return new AttendanceStatsResponse(
                totalEmployees,
                presentCount,
                onTimeCount,
                lateCount,
                absentCount
        );
    }

    /**
     * Live attendance dashboard summary KPIs backing {@code GET /api/v1/admin/dashboard/summary}.
     */
    @Transactional(readOnly = true)
    public DashboardSummaryResponse getDashboardSummary(LocalDate date, Long siteId, Long departmentId) {
        ZoneId zoneId = resolveSiteZone(siteId);
        LocalDate targetDate = date != null ? date : LocalDate.now(zoneId);

        Specification<User> userSpec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("employmentStatus"), EmploymentStatus.ACTIVE));
            if (siteId != null) {
                predicates.add(cb.equal(root.get("site").get("id"), siteId));
            }
            if (departmentId != null) {
                predicates.add(cb.equal(root.get("departmentRef").get("id"), departmentId));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        List<User> activeEmployees = userRepository.findAll(userSpec);
        Set<Long> activeUserIds = activeEmployees.stream().map(User::getId).collect(Collectors.toSet());
        long totalActiveEmployees = activeEmployees.size();

        Instant start = targetDate.atStartOfDay(zoneId).toInstant();
        Instant end = targetDate.plusDays(1).atStartOfDay(zoneId).toInstant();
        Specification<AttendanceLog> logSpec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.or(
                    cb.equal(root.get("workDate"), targetDate),
                    cb.and(cb.isNull(root.get("workDate")),
                            cb.greaterThanOrEqualTo(root.get("punchTimestamp"), start),
                            cb.lessThan(root.get("punchTimestamp"), end))));
            if (siteId != null) {
                predicates.add(cb.equal(root.get("user").get("site").get("id"), siteId));
            }
            if (departmentId != null) {
                predicates.add(cb.equal(root.get("user").get("departmentRef").get("id"), departmentId));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        List<AttendanceLog> dayLogs = attendanceLogRepository.findAll(logSpec);

        long checkedInCount = dayLogs.stream()
                .map(l -> l.getUser() != null ? l.getUser().getId() : null)
                .filter(id -> id != null)
                .distinct()
                .count();
        long onTimeCount = dayLogs.stream().filter(l -> l.getStatus() == AttendanceStatus.ON_TIME).count();
        long lateCount = dayLogs.stream().filter(l -> l.getStatus() == AttendanceStatus.LATE).count();
        long incompleteCount = dayLogs.stream().filter(l -> l.getStatus() == AttendanceStatus.INCOMPLETE).count();

        long onLeaveCount = 0L;
        if (leaveRecordRepository != null && !activeUserIds.isEmpty()) {
            var leavePage = leaveRecordRepository.findByStatus(LeaveStatus.ACTIVE, Pageable.unpaged());
            List<LeaveRecord> leaves = leavePage != null ? leavePage.getContent() : List.of();
            onLeaveCount = leaves.stream()
                    .filter(lr -> lr.getUser() != null && activeUserIds.contains(lr.getUser().getId()))
                    .filter(lr -> !targetDate.isBefore(lr.getStartDate()) && !targetDate.isAfter(lr.getEndDate()))
                    .map(lr -> lr.getUser().getId())
                    .distinct()
                    .count();
        }

        long openDlqCount = 0L;
        if (offlineSyncConflictRepository != null) {
            var conflictPage = offlineSyncConflictRepository.findByStatus(
                    OfflineSyncConflictStatus.OPEN, Pageable.unpaged());
            List<OfflineSyncConflict> openConflicts = conflictPage != null
                    ? conflictPage.getContent() : List.of();
            if (siteId != null) {
                openDlqCount = openConflicts.stream()
                        .filter(c -> c.getKiosk() != null
                                && c.getKiosk().getSite() != null
                                && siteId.equals(c.getKiosk().getSite().getId()))
                        .count();
            } else {
                openDlqCount = openConflicts.size();
            }
        }

        long absentCount = Math.max(0L, totalActiveEmployees - checkedInCount - onLeaveCount);

        return new DashboardSummaryResponse(
                targetDate,
                totalActiveEmployees,
                checkedInCount,
                onTimeCount,
                lateCount,
                absentCount,
                onLeaveCount,
                incompleteCount,
                openDlqCount
        );
    }

    private void enforceDatabaseCooldown(Long userId, Instant punchInstant) {
        long configuredCooldown = cooldownManager != null
                ? cooldownManager.getCooldownSeconds()
                : DEFAULT_COOLDOWN_SECONDS;
        long cooldownSeconds = configuredCooldown > 0 ? configuredCooldown : DEFAULT_COOLDOWN_SECONDS;
        var nearbyPage = attendanceLogRepository
                .findByUserIdAndPunchTimestampBetween(
                        userId,
                        punchInstant.minusSeconds(cooldownSeconds),
                        punchInstant.plusSeconds(cooldownSeconds),
                        Pageable.unpaged());
        List<AttendanceLog> nearbyLogs = nearbyPage != null ? nearbyPage.getContent() : List.of();

        boolean violated = nearbyLogs.stream()
                .anyMatch(existing -> existing.getPunchTimestamp() != null
                        && Math.abs(Duration.between(existing.getPunchTimestamp(), punchInstant).getSeconds())
                        < cooldownSeconds);

        if (violated) {
            log.warn("Rejected punch: Employee ID={} violated DB 120s cooldown at {}", userId, punchInstant);
            throw new ApiException(ApiErrorCode.COOLDOWN_ACTIVE,
                    "Chống quẹt trùng lặp: Lượt điểm danh trong vòng 120 giây trước đó đã được ghi nhận");
        }
    }

    private Optional<AttendanceLog> findExistingByIdempotencyKey(Long userId, String idempotencyKey) {
        Specification<AttendanceLog> spec = (root, query, cb) -> cb.and(
                cb.equal(root.get("user").get("id"), userId),
                cb.equal(root.get("idempotencyKey"), idempotencyKey));
        return attendanceLogRepository.findAll(spec).stream().findFirst();
    }

    private void saveModificationHistory(
            Long attendanceLogId,
            Instant originalTimestamp,
            Instant updatedTimestamp,
            AttendanceStatus originalStatus,
            AttendanceStatus updatedStatus,
            User actor,
            String reason) {
        if (attendanceModificationHistoryRepository == null) {
            return;
        }
        String modifiedBy = "SYSTEM";
        if (actor != null) {
            modifiedBy = StringUtils.hasText(actor.getEmail()) ? actor.getEmail() : actor.getEmployeeCode();
        } else {
            org.springframework.security.core.Authentication auth =
                    org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
            if (auth != null && auth.isAuthenticated()
                    && !(auth instanceof org.springframework.security.authentication.AnonymousAuthenticationToken)
                    && StringUtils.hasText(auth.getName())) {
                modifiedBy = auth.getName();
            }
        }

        AttendanceModificationHistory history = AttendanceModificationHistory.builder()
                .attendanceLogId(attendanceLogId)
                .originalTimestamp(originalTimestamp)
                .updatedTimestamp(updatedTimestamp)
                .originalStatus(originalStatus != null ? originalStatus.name() : null)
                .updatedStatus(updatedStatus != null ? updatedStatus.name() : null)
                .modifiedBy(modifiedBy)
                .modifiedByUser(actor)
                .reason(reason)
                .createdAt(clock.instant())
                .build();
        attendanceModificationHistoryRepository.save(history);
    }

    private void recordAudit(
            String action,
            String entityType,
            String entityId,
            Object beforeState,
            Object afterState,
            boolean isFallbackOverride) {
        if (auditService != null) {
            auditService.logAudit(action, entityType, entityId, beforeState, afterState, isFallbackOverride);
        }
    }

    private void recalculateMinutesFromShift(
            AttendanceLog attendanceLog,
            AttendanceStatus targetStatus,
            ZoneId zoneId) {
        LocalDate punchDate = attendanceLog.getPunchTimestamp().atZone(zoneId).toLocalDate();
        LocalTime punchTime = attendanceLog.getPunchTimestamp().atZone(zoneId).toLocalTime();
        Long userId = attendanceLog.getUser().getId();

        if (targetStatus == AttendanceStatus.LATE) {
            ShiftEvaluationResult evalResult = shiftManagementService.evaluatePunch(userId, punchDate, punchTime);
            attendanceLog.setLateMinutes((int) evalResult.lateMinutes());
        } else if (targetStatus == AttendanceStatus.OVERTIME) {
            Optional<Shift> activeShiftOpt = ShiftManagementService.resolveCheckOutShift(
                    shiftManagementService, userId, punchDate, punchTime);
            ShiftManagementService.CheckOutEvaluation checkOutEval =
                    ShiftManagementService.evaluateCheckOut(activeShiftOpt, punchDate, punchTime);
            attendanceLog.setOvertimeMinutes(checkOutEval.overtimeMinutes());
        }
    }

    private void normalizeMinutesForStatus(AttendanceLog attendanceLog, AttendanceStatus status) {
        if (status == AttendanceStatus.ON_TIME
                || status == AttendanceStatus.ANOMALOUS
                || status == AttendanceStatus.EARLY_LEAVE
                || status == AttendanceStatus.INCOMPLETE) {
            attendanceLog.setLateMinutes(0);
            attendanceLog.setOvertimeMinutes(0);
        } else if (status == AttendanceStatus.LATE) {
            attendanceLog.setOvertimeMinutes(0);
        } else if (status == AttendanceStatus.OVERTIME) {
            attendanceLog.setLateMinutes(0);
        }
    }

    private Map<String, Object> mapToAuditState(AttendanceLog logEntry) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("id", logEntry.getId());
        state.put("userId", logEntry.getUser() != null ? logEntry.getUser().getId() : null);
        state.put("punchTimestamp", logEntry.getPunchTimestamp() != null
                ? logEntry.getPunchTimestamp().toString() : null);
        state.put("punchType", logEntry.getPunchType() != null ? logEntry.getPunchType().name() : null);
        state.put("status", logEntry.getStatus() != null ? logEntry.getStatus().name() : null);
        state.put("lateMinutes", logEntry.getLateMinutes());
        state.put("overtimeMinutes", logEntry.getOvertimeMinutes());
        return state;
    }

    private boolean isEmployeeInactive(User employee) {
        return employee.getEmploymentStatus() != EmploymentStatus.ACTIVE
                || employee.getStatus() == EmployeeStatus.TERMINATED
                || employee.getStatus() == EmployeeStatus.SUSPENDED;
    }

    private ParsedCapture parseCapture(String rawMethod) {
        if (!StringUtils.hasText(rawMethod)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Phương thức xác thực không được để trống");
        }
        String normalized = rawMethod.trim().toUpperCase();
        return switch (normalized) {
            case "VERIFICATION_FACE", "KIOSK_FACE" ->
                    new ParsedCapture(CaptureSource.KIOSK_FACE, VerificationMethod.VERIFICATION_FACE);
            case "VERIFICATION_PIN", "KIOSK_PIN" ->
                    new ParsedCapture(CaptureSource.KIOSK_PIN, VerificationMethod.VERIFICATION_PIN);
            default -> throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Phương thức xác thực không hợp lệ: " + rawMethod);
        };
    }

    private ZoneId resolvePunchZone(Kiosk kiosk, String requestedTimezone, User employee) {
        if (kiosk != null && kiosk.getSite() != null && StringUtils.hasText(kiosk.getSite().getTimezone())) {
            return safeZoneId(kiosk.getSite().getTimezone());
        }
        if (StringUtils.hasText(requestedTimezone)) {
            return safeZoneId(requestedTimezone);
        }
        return resolveEmployeeZone(employee);
    }

    private ZoneId resolveEmployeeZone(User employee) {
        if (employee != null && employee.getSite() != null && StringUtils.hasText(employee.getSite().getTimezone())) {
            return safeZoneId(employee.getSite().getTimezone());
        }
        return TimeConstants.VIETNAM_ZONE;
    }

    private ZoneId resolveLogZone(AttendanceLog logEntry) {
        if (logEntry != null && StringUtils.hasText(logEntry.getSiteTimezone())) {
            return safeZoneId(logEntry.getSiteTimezone());
        }
        return resolveEmployeeZone(logEntry != null ? logEntry.getUser() : null);
    }

    private ZoneId resolveSiteZone(Long siteId) {
        if (siteId != null && siteRepository != null) {
            return siteRepository.findById(siteId)
                    .map(Site::getTimezone)
                    .filter(StringUtils::hasText)
                    .map(this::safeZoneId)
                    .orElse(TimeConstants.VIETNAM_ZONE);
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

    private AttendanceLogItem toAttendanceLogItem(AttendanceLog logEntry, ZoneId zoneId) {
        User u = logEntry.getUser();
        LocalDate workDate = logEntry.getWorkDate() != null
                ? logEntry.getWorkDate()
                : logEntry.getPunchTimestamp().atZone(zoneId).toLocalDate();
        return new AttendanceLogItem(
                logEntry.getId(),
                u != null ? u.getId() : null,
                u != null ? u.getEmployeeCode() : null,
                u != null ? u.getFullName() : null,
                u != null ? u.getDepartment() : null,
                logEntry.getPunchTimestamp().atZone(zoneId).toOffsetDateTime(),
                logEntry.getPunchType(),
                logEntry.getVerificationMethod(),
                logEntry.getStatus(),
                logEntry.getLateMinutes() != null ? logEntry.getLateMinutes() : 0,
                logEntry.getKiosk() != null ? logEntry.getKiosk().getId() : null,
                logEntry.getOvertimeMinutes() != null ? logEntry.getOvertimeMinutes() : 0,
                u != null && u.getSite() != null ? u.getSite().getId() : null,
                u != null && u.getDepartmentRef() != null ? u.getDepartmentRef().getId() : null,
                logEntry.getCaptureSource(),
                zoneId.getId(),
                workDate,
                Boolean.TRUE.equals(logEntry.getIsOfflineSync())
        );
    }

    private PunchResult toPunchResult(AttendanceLog logEntry, ZoneId zoneId) {
        User employee = logEntry.getUser();
        OffsetDateTime offsetTime = logEntry.getPunchTimestamp().atZone(zoneId).toOffsetDateTime();
        LocalDate workDate = logEntry.getWorkDate() != null ? logEntry.getWorkDate() : offsetTime.toLocalDate();
        return new PunchResult(
                logEntry.getId(),
                employee != null ? employee.getId() : null,
                employee != null ? employee.getEmployeeCode() : null,
                employee != null ? employee.getFullName() : null,
                logEntry.getPunchType(),
                offsetTime,
                logEntry.getStatus(),
                logEntry.getLateMinutes() != null ? logEntry.getLateMinutes() : 0,
                employee != null ? employee.getDepartment() : null,
                logEntry.getOvertimeMinutes() != null ? logEntry.getOvertimeMinutes() : 0,
                workDate,
                zoneId.getId()
        );
    }

    private record ParsedCapture(CaptureSource captureSource, VerificationMethod verificationMethod) {
    }
}
