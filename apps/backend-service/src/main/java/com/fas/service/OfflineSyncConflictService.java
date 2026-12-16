package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.PageResponse;
import com.fas.api.dto.conflict.OfflineSyncConflictResponse;
import com.fas.api.dto.conflict.ResolveConflictRequest;
import com.fas.api.dto.kiosk.KioskDlqResolutionsResponse;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.OfflineSyncConflict;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.ConflictResolution;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AttendanceModificationHistoryRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import jakarta.persistence.TypedQuery;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Service managing dead-letter queue offline sync conflicts ({@code offline_sync_conflicts})
 * and bounded cursor-based DLQ resolution acknowledgments for Edge Kiosks (ADR-0002, ADR-0007).
 */
@Slf4j
@Service
public class OfflineSyncConflictService {

    private static final int MAX_DLQ_RESOLUTION_PAGE_SIZE = 100;

    private final OfflineSyncConflictRepository conflictRepository;
    private final AttendanceLogRepository attendanceLogRepository;
    private final AttendanceModificationHistoryRepository historyRepository;
    private final UserRepository userRepository;
    private final PayrollPeriodService payrollPeriodService;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final TimelineEngine timelineEngine;
    private final ShiftManagementService shiftManagementService;
    private final AuditService auditService;
    private final NotificationService notificationService;
    private final Clock clock;

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired
    public OfflineSyncConflictService(
            OfflineSyncConflictRepository conflictRepository,
            AttendanceLogRepository attendanceLogRepository,
            AttendanceModificationHistoryRepository historyRepository,
            UserRepository userRepository,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            ShiftManagementService shiftManagementService,
            AuditService auditService,
            NotificationService notificationService) {
        this(conflictRepository, attendanceLogRepository, historyRepository, userRepository,
                payrollPeriodService, userAdvisoryLockService, timelineEngine, shiftManagementService,
                auditService, notificationService, Clock.systemDefaultZone());
    }

    public OfflineSyncConflictService(
            OfflineSyncConflictRepository conflictRepository,
            AttendanceLogRepository attendanceLogRepository,
            AttendanceModificationHistoryRepository historyRepository,
            UserRepository userRepository,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            ShiftManagementService shiftManagementService,
            AuditService auditService,
            NotificationService notificationService,
            Clock clock) {
        this.conflictRepository = conflictRepository;
        this.attendanceLogRepository = attendanceLogRepository;
        this.historyRepository = historyRepository;
        this.userRepository = userRepository;
        this.payrollPeriodService = payrollPeriodService;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.timelineEngine = timelineEngine;
        this.shiftManagementService = shiftManagementService;
        this.auditService = auditService;
        this.notificationService = notificationService;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    /**
     * Queries paginated offline sync conflicts filtered by {@code status}, {@code kioskId}, and {@code siteId}.
     */
    @Transactional(readOnly = true)
    public PageResponse<OfflineSyncConflictResponse> listConflicts(
            OfflineSyncConflictStatus status,
            String kioskId,
            Long siteId,
            Pageable pageable) {
        if (entityManager != null && (siteId != null || (StringUtils.hasText(kioskId) && status == null))) {
            return queryWithCriteria(status, kioskId, siteId, pageable);
        }

        Page<OfflineSyncConflict> page;
        if (StringUtils.hasText(kioskId) && status != null) {
            page = conflictRepository.findByKioskIdAndStatus(kioskId.trim(), status, pageable);
        } else if (status != null) {
            page = conflictRepository.findByStatus(status, pageable);
        } else {
            page = conflictRepository.findAll(pageable);
        }
        return PageResponse.map(page, OfflineSyncConflictResponse::fromEntity);
    }

    /**
     * Resolves an {@code OPEN} offline sync conflict as {@code RESOLVED_MANUAL} or {@code DISMISSED},
     * enforcing {@code No Self-Approval}, {@code isFallbackOverride} auditing, timeline re-evaluation,
     * and employee notification.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(noRollbackFor = ApiException.class)
    public OfflineSyncConflictResponse resolveConflict(
            Long conflictId,
            ResolveConflictRequest request,
            Long actorUserId) {
        if (request == null || request.resolution() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "resolution chỉ chấp nhận RESOLVED_MANUAL hoặc DISMISSED");
        }
        OfflineSyncConflictStatus targetStatus = request.resolution().toConflictStatus();
        if (!StringUtils.hasText(request.resolutionNote())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "resolutionNote không được để trống");
        }

        User actor = userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người xử lý ID=" + actorUserId));

        OfflineSyncConflict conflict = conflictRepository.findById(conflictId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy bản ghi xung đột đồng bộ ID=" + conflictId));

        if (conflict.getStatus() != OfflineSyncConflictStatus.OPEN) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Bản ghi xung đột ID=" + conflictId + " đã được xử lý trước đó");
        }

        User targetUser = conflict.getUser();
        boolean isFallbackOverride = actor.getRole() == Role.ADMIN;
        if (targetUser != null && targetUser.getId().equals(actor.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", "OFFLINE_SYNC_CONFLICT", String.valueOf(conflictId),
                    null, Map.of("actorId", actor.getId(), "userId", targetUser.getId(),
                            "operation", "RESOLVE_OFFLINE_SYNC_CONFLICT"), isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự giải quyết lỗi đồng bộ cho chính mình");
        }

        Map<String, Object> beforeState = mapToAuditState(conflict);

        if (targetStatus == OfflineSyncConflictStatus.RESOLVED_MANUAL && targetUser != null) {
            if (userAdvisoryLockService != null) {
                userAdvisoryLockService.lockForUser(targetUser.getId());
            }

            Instant effectiveTimestamp = request.overridePunchTimestamp() != null
                    ? request.overridePunchTimestamp().toInstant()
                    : conflict.getPunchTimestamp();
            ZoneId zoneId = resolveConflictZone(conflict, targetUser);
            LocalDate workDate = effectiveTimestamp.atZone(zoneId).toLocalDate();

            if (payrollPeriodService != null) {
                payrollPeriodService.assertPeriodNotLocked(effectiveTimestamp, zoneId);
            }

            if (!attendanceLogRepository.existsByUserIdAndPunchTimestamp(targetUser.getId(), effectiveTimestamp)) {
                LocalTime punchTime = effectiveTimestamp.atZone(zoneId).toLocalTime();
                ShiftEvaluationResult eval = shiftManagementService != null
                        ? shiftManagementService.evaluatePunch(targetUser.getId(), workDate, punchTime)
                        : ShiftEvaluationResult.anomalous();

                AttendanceLog manualLog = AttendanceLog.builder()
                        .user(targetUser)
                        .kiosk(conflict.getKiosk())
                        .punchTimestamp(effectiveTimestamp)
                        .punchType(PunchType.CHECK_IN)
                        .captureSource(CaptureSource.HR_MANUAL)
                        .verificationMethod(VerificationMethod.MANUAL_HR)
                        .siteTimezone(zoneId.getId())
                        .workDate(workDate)
                        .status(eval.status())
                        .lateMinutes((int) eval.lateMinutes())
                        .overtimeMinutes(0)
                        .isOfflineSync(true)
                        .build();

                AttendanceLog savedLog = attendanceLogRepository.save(manualLog);
                if (timelineEngine != null) {
                    List<AttendanceLog> reevaluated = timelineEngine.reevaluate(
                            targetUser.getId(), workDate, zoneId);
                    if (savedLog.getId() != null) {
                        Long savedId = savedLog.getId();
                        savedLog = reevaluated.stream()
                                .filter(l -> savedId.equals(l.getId()))
                                .findFirst()
                                .orElse(savedLog);
                    }
                }

                if (historyRepository != null) {
                    String modifiedBy = StringUtils.hasText(actor.getEmail())
                            ? actor.getEmail()
                            : actor.getEmployeeCode();
                    AttendanceModificationHistory history = AttendanceModificationHistory.builder()
                            .attendanceLogId(savedLog.getId())
                            .originalTimestamp(conflict.getPunchTimestamp())
                            .updatedTimestamp(savedLog.getPunchTimestamp())
                            .originalStatus(null)
                            .updatedStatus(savedLog.getStatus() != null ? savedLog.getStatus().name() : null)
                            .modifiedBy(modifiedBy)
                            .modifiedByUser(actor)
                            .reason(request.resolutionNote().trim())
                            .createdAt(clock.instant())
                            .build();
                    historyRepository.save(history);
                }
            }
        }

        conflict.setStatus(targetStatus);
        conflict.setResolvedBy(actor);
        conflict.setResolvedAt(clock.instant());
        conflict.setResolutionNote(request.resolutionNote().trim());

        OfflineSyncConflict saved = conflictRepository.save(conflict);

        recordAudit("RESOLVE_OFFLINE_SYNC_CONFLICT", "OFFLINE_SYNC_CONFLICT", String.valueOf(saved.getId()),
                beforeState, mapToAuditState(saved), isFallbackOverride);

        if (notificationService != null && targetUser != null) {
            notificationService.createNotification(
                    targetUser.getId(),
                    NotificationEventType.OFFLINE_SYNC_CONFLICT_RESOLVED,
                    "Xung đột chấm công ngoại tuyến đã được xử lý",
                    "Bản ghi " + saved.getLocalRecordId() + " đã chuyển trạng thái " + saved.getStatus(),
                    "OFFLINE_SYNC_CONFLICT",
                    String.valueOf(saved.getId()));
        }

        return OfflineSyncConflictResponse.fromEntity(saved);
    }

    /**
     * Returns bounded resolved conflict local IDs after {@code dlqResolutionCursor} for a kiosk.
     */
    @Transactional(readOnly = true)
    public KioskDlqResolutionsResponse getResolvedLocalIdsForKiosk(
            String kioskId,
            String dlqResolutionCursor) {
        Instant cursorInstant = parseCursor(dlqResolutionCursor);
        List<OfflineSyncConflict> resolved = conflictRepository.findResolvedAfterCursor(
                kioskId, OfflineSyncConflictStatus.OPEN, cursorInstant);
        if (resolved.isEmpty()) {
            return new KioskDlqResolutionsResponse(List.of(), dlqResolutionCursor);
        }

        int limit = Math.min(resolved.size(), MAX_DLQ_RESOLUTION_PAGE_SIZE);
        List<OfflineSyncConflict> slice = resolved.subList(0, limit);
        List<String> ids = slice.stream().map(OfflineSyncConflict::getLocalRecordId).toList();
        Instant lastResolvedAt = slice.get(slice.size() - 1).getResolvedAt();
        String nextCursor = lastResolvedAt != null ? lastResolvedAt.toString() : dlqResolutionCursor;
        return new KioskDlqResolutionsResponse(ids, nextCursor);
    }

    private Instant parseCursor(String dlqResolutionCursor) {
        if (!StringUtils.hasText(dlqResolutionCursor)) {
            return Instant.EPOCH;
        }
        try {
            return Instant.parse(dlqResolutionCursor.trim());
        } catch (Exception ex) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "dlqResolutionCursor không hợp lệ: " + dlqResolutionCursor);
        }
    }

    private PageResponse<OfflineSyncConflictResponse> queryWithCriteria(
            OfflineSyncConflictStatus status,
            String kioskId,
            Long siteId,
            Pageable pageable) {
        CriteriaBuilder cb = entityManager.getCriteriaBuilder();
        CriteriaQuery<OfflineSyncConflict> cq = cb.createQuery(OfflineSyncConflict.class);
        Root<OfflineSyncConflict> root = cq.from(OfflineSyncConflict.class);
        List<Predicate> predicates = buildPredicates(cb, root, status, kioskId, siteId);
        cq.where(predicates.toArray(new Predicate[0]));
        cq.orderBy(cb.desc(root.get("createdAt")));

        TypedQuery<OfflineSyncConflict> query = entityManager.createQuery(cq);
        query.setFirstResult((int) pageable.getOffset());
        query.setMaxResults(pageable.getPageSize());
        List<OfflineSyncConflict> content = query.getResultList();

        CriteriaQuery<Long> countQuery = cb.createQuery(Long.class);
        Root<OfflineSyncConflict> countRoot = countQuery.from(OfflineSyncConflict.class);
        List<Predicate> countPredicates = buildPredicates(cb, countRoot, status, kioskId, siteId);
        countQuery.select(cb.count(countRoot));
        countQuery.where(countPredicates.toArray(new Predicate[0]));
        long total = entityManager.createQuery(countQuery).getSingleResult();

        Page<OfflineSyncConflict> page = new PageImpl<>(content, pageable, total);
        return PageResponse.map(page, OfflineSyncConflictResponse::fromEntity);
    }

    private List<Predicate> buildPredicates(
            CriteriaBuilder cb,
            Root<OfflineSyncConflict> root,
            OfflineSyncConflictStatus status,
            String kioskId,
            Long siteId) {
        List<Predicate> predicates = new ArrayList<>();
        if (status != null) {
            predicates.add(cb.equal(root.get("status"), status));
        }
        if (StringUtils.hasText(kioskId)) {
            predicates.add(cb.equal(root.get("kiosk").get("id"), kioskId.trim()));
        }
        if (siteId != null) {
            predicates.add(cb.equal(root.get("kiosk").get("site").get("id"), siteId));
        }
        return predicates;
    }

    private ZoneId resolveConflictZone(OfflineSyncConflict conflict, User user) {
        if (conflict.getKiosk() != null
                && conflict.getKiosk().getSite() != null
                && StringUtils.hasText(conflict.getKiosk().getSite().getTimezone())) {
            return safeZone(conflict.getKiosk().getSite().getTimezone());
        }
        if (user != null && user.getSite() != null && StringUtils.hasText(user.getSite().getTimezone())) {
            return safeZone(user.getSite().getTimezone());
        }
        return TimeConstants.VIETNAM_ZONE;
    }

    private ZoneId safeZone(String timezone) {
        try {
            return ZoneId.of(timezone.trim());
        } catch (DateTimeException ex) {
            return TimeConstants.VIETNAM_ZONE;
        }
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

    private Map<String, Object> mapToAuditState(OfflineSyncConflict conflict) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("id", conflict.getId());
        state.put("kioskId", conflict.getKiosk() != null ? conflict.getKiosk().getId() : null);
        state.put("localRecordId", conflict.getLocalRecordId());
        state.put("userId", conflict.getUser() != null ? conflict.getUser().getId() : null);
        state.put("status", conflict.getStatus() != null ? conflict.getStatus().name() : null);
        state.put("resolutionNote", conflict.getResolutionNote());
        return state;
    }
}
