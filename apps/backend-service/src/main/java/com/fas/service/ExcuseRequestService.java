package com.fas.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fas.common.util.TimeConstants;
import com.fas.api.dto.request.ApproveExcuseRequest;
import com.fas.api.dto.request.RejectExcuseRequest;
import com.fas.api.dto.request.SubmitExcuseRequest;
import com.fas.api.dto.response.ExcuseRequestResponse;
import com.fas.api.dto.response.ShiftEvaluationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.AttendanceModificationHistory;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.ExcuseRequest;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.ExcuseType;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AttendanceModificationHistoryRepository;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.ExcuseRequestRepository;
import com.fas.data.repository.UserRepository;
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
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Manages employee attendance excuse requests ({@code ADJUST_PUNCH} and {@code MISSING_PUNCH})
 * with {@code No Self-Approval}, {@code isFallbackOverride} auditing, and timeline re-evaluation.
 */
@Slf4j
@Service
public class ExcuseRequestService {

    public static final Duration MAX_SUBMISSION_WINDOW = Duration.ofDays(30);

    private final ExcuseRequestRepository excuseRequestRepository;
    private final AttendanceLogRepository attendanceLogRepository;
    private final UserRepository userRepository;
    private final AuditLogRepository auditLogRepository;
    private final ObjectMapper objectMapper;
    private final PayrollPeriodService payrollPeriodService;
    private final ShiftManagementService shiftManagementService;
    private final AttendanceModificationHistoryRepository attendanceModificationHistoryRepository;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final TimelineEngine timelineEngine;
    private final NotificationService notificationService;
    private final Clock clock;

    @PersistenceContext
    private EntityManager entityManager;

    @Autowired
    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            PayrollPeriodService payrollPeriodService,
            ShiftManagementService shiftManagementService,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            NotificationService notificationService) {
        this(excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                objectMapper, payrollPeriodService, shiftManagementService,
                attendanceModificationHistoryRepository, userAdvisoryLockService,
                timelineEngine, notificationService, Clock.systemDefaultZone());
    }

    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            PayrollPeriodService payrollPeriodService,
            ShiftManagementService shiftManagementService,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository) {
        this(excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                objectMapper, payrollPeriodService, shiftManagementService,
                attendanceModificationHistoryRepository, null, null, null, Clock.systemDefaultZone());
    }

    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            PayrollPeriodService payrollPeriodService) {
        this(excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                objectMapper, payrollPeriodService, null, null, null, null, null, Clock.systemDefaultZone());
    }

    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            Clock clock) {
        this(excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                objectMapper, null, null, null, null, null, null, clock);
    }

    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            PayrollPeriodService payrollPeriodService,
            Clock clock) {
        this(excuseRequestRepository, attendanceLogRepository, userRepository, auditLogRepository,
                objectMapper, payrollPeriodService, null, null, null, null, null, clock);
    }

    public ExcuseRequestService(
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ObjectMapper objectMapper,
            PayrollPeriodService payrollPeriodService,
            ShiftManagementService shiftManagementService,
            AttendanceModificationHistoryRepository attendanceModificationHistoryRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            TimelineEngine timelineEngine,
            NotificationService notificationService,
            Clock clock) {
        this.excuseRequestRepository = excuseRequestRepository;
        this.attendanceLogRepository = attendanceLogRepository;
        this.userRepository = userRepository;
        this.auditLogRepository = auditLogRepository;
        this.objectMapper = objectMapper;
        this.payrollPeriodService = payrollPeriodService;
        this.shiftManagementService = shiftManagementService;
        this.attendanceModificationHistoryRepository = attendanceModificationHistoryRepository;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.timelineEngine = timelineEngine;
        this.notificationService = notificationService;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    /**
     * Submits a new {@code ADJUST_PUNCH} or {@code MISSING_PUNCH} excuse request within the 30-day window.
     */
    @Transactional
    public ExcuseRequestResponse submitExcuseRequest(Long userId, SubmitExcuseRequest request) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + userId));

        ExcuseType excuseType = request.excuseType() != null
                ? request.excuseType()
                : (request.attendanceLogId() != null ? ExcuseType.ADJUST_PUNCH : ExcuseType.MISSING_PUNCH);

        ZoneId userZone = resolveUserZone(user);
        Instant now = clock.instant();
        Instant windowStart = now.minus(MAX_SUBMISSION_WINDOW);

        AttendanceLog attendanceLog = null;
        LocalDate targetDate = request.targetDate();
        PunchType punchType = request.punchType();

        if (excuseType == ExcuseType.ADJUST_PUNCH) {
            if (request.attendanceLogId() == null) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "attendanceLogId không được để trống đối với đơn ADJUST_PUNCH");
            }
            attendanceLog = attendanceLogRepository.findById(request.attendanceLogId())
                    .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                            "Không tìm thấy bản ghi điểm danh ID=" + request.attendanceLogId()));

            if (!attendanceLog.getUser().getId().equals(userId)) {
                throw new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy bản ghi điểm danh thuộc nhân viên ID=" + userId);
            }

            if (attendanceLog.getPunchTimestamp().isBefore(windowStart)) {
                throw new ApiException(ApiErrorCode.EXCUSE_WINDOW_EXPIRED,
                        "Bản ghi điểm danh đã vượt quá thời hạn 30 ngày cho phép nộp đơn giải trình");
            }

            assertPeriodsOpen(attendanceLog, request.requestedPunchTimestamp(), userZone);

            if (excuseRequestRepository.existsByAttendanceLogIdAndStatus(
                    attendanceLog.getId(), ExcuseRequestStatus.PENDING)) {
                throw new ApiException(ApiErrorCode.EXCUSE_ALREADY_PENDING,
                        "Lượt điểm danh ID=" + attendanceLog.getId() + " đã có đơn giải trình đang chờ xử lý");
            }

            if (targetDate == null) {
                targetDate = attendanceLog.getWorkDate() != null
                        ? attendanceLog.getWorkDate()
                        : attendanceLog.getPunchTimestamp().atZone(resolveLogZone(attendanceLog, userZone)).toLocalDate();
            }
            if (punchType == null) {
                punchType = attendanceLog.getPunchType() != null
                        ? attendanceLog.getPunchType()
                        : PunchType.CHECK_IN;
            }
        } else {
            if (request.requestedPunchTimestamp() == null) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "requestedPunchTimestamp không được để trống đối với đơn MISSING_PUNCH");
            }
            if (request.requestedPunchTimestamp().isBefore(windowStart)) {
                throw new ApiException(ApiErrorCode.EXCUSE_WINDOW_EXPIRED,
                        "Mốc thời gian bổ sung đã vượt quá thời hạn 30 ngày cho phép nộp đơn giải trình");
            }
            if (targetDate == null) {
                targetDate = request.requestedPunchTimestamp().atZone(userZone).toLocalDate();
            }
            if (punchType == null) {
                punchType = PunchType.CHECK_IN;
            }
            if (payrollPeriodService != null) {
                payrollPeriodService.assertPeriodNotLocked(request.requestedPunchTimestamp(), userZone);
            }

            LocalDate effectiveTargetDate = targetDate;
            PunchType effectivePunchType = punchType;
            Page<ExcuseRequest> pendingPage = excuseRequestRepository.findByUserIdAndStatus(
                    userId, ExcuseRequestStatus.PENDING, Pageable.unpaged());
            if (pendingPage != null && pendingPage.getContent().stream().anyMatch(existing ->
                    existing.getExcuseType() == ExcuseType.MISSING_PUNCH
                            && effectiveTargetDate.equals(existing.getTargetDate())
                            && effectivePunchType == existing.getPunchType())) {
                throw new ApiException(ApiErrorCode.EXCUSE_ALREADY_PENDING,
                        "Đã tồn tại đơn giải trình bổ sung lượt thiếu PENDING cho ngày " + effectiveTargetDate);
            }
        }

        ExcuseRequest excuseRequest = ExcuseRequest.builder()
                .user(user)
                .excuseType(excuseType)
                .attendanceLog(attendanceLog)
                .targetDate(targetDate)
                .punchType(punchType)
                .reason(request.reason().trim())
                .requestedPunchTimestamp(request.requestedPunchTimestamp())
                .status(ExcuseRequestStatus.PENDING)
                .build();

        ExcuseRequest saved = excuseRequestRepository.save(excuseRequest);
        log.info("Submitted excuse request ID={}, type={}, user={}",
                saved.getId(), excuseType, user.getEmployeeCode());
        return ExcuseRequestResponse.fromEntity(saved);
    }

    /**
     * Queries excuse requests for the authenticated employee, optionally filtered by status.
     */
    @Transactional(readOnly = true)
    public Page<ExcuseRequestResponse> getEmployeeExcuseRequests(Long userId, Pageable pageable) {
        return getEmployeeExcuseRequests(userId, null, pageable);
    }

    /**
     * Queries excuse requests for the authenticated employee with optional status filter.
     */
    @Transactional(readOnly = true)
    public Page<ExcuseRequestResponse> getEmployeeExcuseRequests(
            Long userId,
            ExcuseRequestStatus status,
            Pageable pageable) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + userId);
        }
        if (status != null) {
            return excuseRequestRepository.findByUserIdAndStatus(userId, status, pageable)
                    .map(ExcuseRequestResponse::fromEntity);
        }
        return excuseRequestRepository.findByUserId(userId, pageable)
                .map(ExcuseRequestResponse::fromEntity);
    }

    /**
     * Queries excuse requests for HR/Admin review.
     */
    @Transactional(readOnly = true)
    public Page<ExcuseRequestResponse> getExcuseRequests(ExcuseRequestStatus status, Pageable pageable) {
        return getExcuseRequests(status, null, null, pageable);
    }

    /**
     * Queries excuse requests for HR/Admin review with optional status, siteId, and departmentId filters.
     */
    @Transactional(readOnly = true)
    public Page<ExcuseRequestResponse> getExcuseRequests(
            ExcuseRequestStatus status,
            Long siteId,
            Long departmentId,
            Pageable pageable) {
        if (entityManager != null && (siteId != null || departmentId != null)) {
            return queryWithCriteria(status, siteId, departmentId, pageable);
        }
        if (status != null) {
            return excuseRequestRepository.findByStatus(status, pageable)
                    .map(ExcuseRequestResponse::fromEntity);
        }
        return excuseRequestRepository.findAll(pageable)
                .map(ExcuseRequestResponse::fromEntity);
    }

    /**
     * Retrieves a single excuse request by ID.
     */
    @Transactional(readOnly = true)
    public ExcuseRequestResponse getExcuseRequestById(Long id) {
        ExcuseRequest excuseRequest = excuseRequestRepository.findById(id)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy đơn giải trình ID=" + id));
        return ExcuseRequestResponse.fromEntity(excuseRequest);
    }

    /**
     * Approves an excuse request, enforcing {@code No Self-Approval}, {@code isFallbackOverride},
     * payroll locks, per-user advisory locks, and {@link TimelineEngine} re-evaluation.
     */
    @CacheEvict(value = CacheConfig.ATTENDANCE_STATS_CACHE, allEntries = true)
    @Transactional(noRollbackFor = ApiException.class)
    public ExcuseRequestResponse approveExcuseRequest(
            Long requestId,
            Long decidedByUserId,
            ApproveExcuseRequest request) {
        User decidedBy = userRepository.findById(decidedByUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người duyệt ID=" + decidedByUserId));

        ExcuseRequest excuseRequest = excuseRequestRepository.findById(requestId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy đơn giải trình ID=" + requestId));

        if (excuseRequest.getStatus() != ExcuseRequestStatus.PENDING) {
            throw new ApiException(ApiErrorCode.EXCUSE_ALREADY_PROCESSED,
                    "Đơn giải trình ID=" + requestId + " đã được xử lý (trạng thái: "
                            + excuseRequest.getStatus() + ")");
        }

        User targetUser = excuseRequest.getUser();
        boolean isFallbackOverride = decidedBy.getRole() == Role.ADMIN;
        if (targetUser != null && targetUser.getId().equals(decidedBy.getId())) {
            auditLogRepository.save(AuditLog.builder()
                    .actor(decidedBy)
                    .actorEmail(decidedBy.getEmail())
                    .action("SELF_APPROVAL_BLOCKED")
                    .entityType("EXCUSE_REQUEST")
                    .entityId(String.valueOf(requestId))
                    .afterState("{\"actorId\":" + decidedBy.getId()
                            + ",\"userId\":" + targetUser.getId()
                            + ",\"operation\":\"APPROVE_EXCUSE_REQUEST\"}")
                    .isFallbackOverride(isFallbackOverride)
                    .build());
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự phê duyệt đơn giải trình của chính mình");
        }

        if (targetUser != null && userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(targetUser.getId());
        }

        ZoneId userZone = resolveUserZone(targetUser);
        AttendanceLog attendanceLog = excuseRequest.getAttendanceLog();
        assertPeriodsOpen(attendanceLog, excuseRequest.getRequestedPunchTimestamp(), userZone);

        if (excuseRequest.getExcuseType() == ExcuseType.MISSING_PUNCH && attendanceLog == null) {
            handleMissingPunchApproval(excuseRequest, decidedBy, targetUser, userZone, isFallbackOverride);
        } else if (attendanceLog != null) {
            handleAdjustPunchApproval(excuseRequest, attendanceLog, decidedBy, userZone, isFallbackOverride);
        }

        Instant decidedAt = clock.instant();
        excuseRequest.setStatus(ExcuseRequestStatus.APPROVED);
        excuseRequest.setDecidedBy(decidedBy);
        excuseRequest.setDecidedAt(decidedAt);

        ExcuseRequest saved = excuseRequestRepository.save(excuseRequest);

        if (notificationService != null && targetUser != null) {
            notificationService.createNotification(
                    targetUser.getId(),
                    NotificationEventType.EXCUSE_REQUEST_DECIDED,
                    "Đơn giải trình công đã được phê duyệt",
                    "Đơn giải trình #" + saved.getId() + " đã được phê duyệt.",
                    "EXCUSE_REQUEST",
                    String.valueOf(saved.getId()));
        }

        log.info("Approved excuse request ID={}, decidedBy={}, fallbackOverride={}",
                saved.getId(), decidedBy.getEmployeeCode(), isFallbackOverride);
        return ExcuseRequestResponse.fromEntity(saved);
    }

    /**
     * Rejects an excuse request, enforcing {@code No Self-Approval}, mandatory rejection reason,
     * {@code isFallbackOverride} auditing, and employee notification.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public ExcuseRequestResponse rejectExcuseRequest(
            Long requestId,
            Long decidedByUserId,
            RejectExcuseRequest request) {
        if (request == null || !StringUtils.hasText(request.rejectionReason())
                || request.rejectionReason().trim().length() < 3) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Lý do từ chối không được để trống và phải có ít nhất 3 ký tự");
        }

        User decidedBy = userRepository.findById(decidedByUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người xử lý ID=" + decidedByUserId));

        ExcuseRequest excuseRequest = excuseRequestRepository.findById(requestId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy đơn giải trình ID=" + requestId));

        if (excuseRequest.getStatus() != ExcuseRequestStatus.PENDING) {
            throw new ApiException(ApiErrorCode.EXCUSE_ALREADY_PROCESSED,
                    "Đơn giải trình ID=" + requestId + " đã được xử lý (trạng thái: "
                            + excuseRequest.getStatus() + ")");
        }

        User targetUser = excuseRequest.getUser();
        boolean isFallbackOverride = decidedBy.getRole() == Role.ADMIN;
        if (targetUser != null && targetUser.getId().equals(decidedBy.getId())) {
            auditLogRepository.save(AuditLog.builder()
                    .actor(decidedBy)
                    .actorEmail(decidedBy.getEmail())
                    .action("SELF_APPROVAL_BLOCKED")
                    .entityType("EXCUSE_REQUEST")
                    .entityId(String.valueOf(requestId))
                    .afterState("{\"actorId\":" + decidedBy.getId()
                            + ",\"userId\":" + targetUser.getId()
                            + ",\"operation\":\"REJECT_EXCUSE_REQUEST\"}")
                    .isFallbackOverride(isFallbackOverride)
                    .build());
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự từ chối đơn giải trình của chính mình");
        }

        ZoneId userZone = resolveUserZone(targetUser);
        assertPeriodsOpen(excuseRequest.getAttendanceLog(), excuseRequest.getRequestedPunchTimestamp(), userZone);

        Instant decidedAt = clock.instant();
        excuseRequest.setStatus(ExcuseRequestStatus.REJECTED);
        excuseRequest.setDecidedBy(decidedBy);
        excuseRequest.setDecidedAt(decidedAt);
        excuseRequest.setRejectionReason(request.rejectionReason().trim());

        ExcuseRequest saved = excuseRequestRepository.save(excuseRequest);

        auditLogRepository.save(AuditLog.builder()
                .actor(decidedBy)
                .actorEmail(decidedBy.getEmail())
                .action("REJECT_EXCUSE_REQUEST")
                .entityType("EXCUSE_REQUEST")
                .entityId(String.valueOf(saved.getId()))
                .beforeState("{\"status\":\"PENDING\"}")
                .afterState("{\"status\":\"REJECTED\",\"rejectionReason\":\""
                        + saved.getRejectionReason().replace("\"", "\\\"") + "\"}")
                .isFallbackOverride(isFallbackOverride)
                .build());

        if (notificationService != null && targetUser != null) {
            notificationService.createNotification(
                    targetUser.getId(),
                    NotificationEventType.EXCUSE_REQUEST_DECIDED,
                    "Đơn giải trình công bị từ chối",
                    "Đơn giải trình #" + saved.getId() + " bị từ chối: " + saved.getRejectionReason(),
                    "EXCUSE_REQUEST",
                    String.valueOf(saved.getId()));
        }

        log.info("Rejected excuse request ID={}, decidedBy={}", saved.getId(), decidedBy.getEmployeeCode());
        return ExcuseRequestResponse.fromEntity(saved);
    }

    private void handleAdjustPunchApproval(
            ExcuseRequest excuseRequest,
            AttendanceLog attendanceLog,
            User decidedBy,
            ZoneId userZone,
            boolean isFallbackOverride) {
        Instant originalTimestamp = attendanceLog.getPunchTimestamp();
        AttendanceStatus originalStatus = attendanceLog.getStatus();
        ZoneId logZone = resolveLogZone(attendanceLog, userZone);
        LocalDate originalWorkDate = attendanceLog.getWorkDate() != null
                ? attendanceLog.getWorkDate()
                : (originalTimestamp != null ? originalTimestamp.atZone(logZone).toLocalDate() : null);

        String beforeStateJson = serializeAttendanceLogState(attendanceLog);

        if (excuseRequest.getRequestedPunchTimestamp() != null) {
            Instant requestedTs = excuseRequest.getRequestedPunchTimestamp();
            LocalDate updatedWorkDate = requestedTs.atZone(logZone).toLocalDate();
            attendanceLog.setPunchTimestamp(requestedTs);
            attendanceLog.setWorkDate(updatedWorkDate);
            reevaluateAttendanceLog(attendanceLog, logZone);
        } else {
            attendanceLog.setStatus(AttendanceStatus.ON_TIME);
            attendanceLog.setLateMinutes(0);
            attendanceLog.setOvertimeMinutes(0);
        }
        AttendanceLog persistedLog = attendanceLogRepository.save(attendanceLog);
        AttendanceLog savedLog = persistedLog != null ? persistedLog : attendanceLog;

        if (timelineEngine != null && savedLog.getUser() != null && savedLog.getWorkDate() != null) {
            if (originalWorkDate != null && !originalWorkDate.equals(savedLog.getWorkDate())) {
                timelineEngine.reevaluate(savedLog.getUser().getId(), originalWorkDate, logZone);
            }
            List<AttendanceLog> reevaluated = timelineEngine.reevaluate(
                    savedLog.getUser().getId(), savedLog.getWorkDate(), logZone);
            if (savedLog.getId() != null) {
                Long savedId = savedLog.getId();
                savedLog = reevaluated.stream()
                        .filter(l -> savedId.equals(l.getId()))
                        .findFirst()
                        .orElse(savedLog);
            }
        }

        String afterStateJson = serializeAttendanceLogState(savedLog);
        auditLogRepository.save(AuditLog.builder()
                .actor(decidedBy)
                .actorEmail(decidedBy.getEmail())
                .action("APPROVE_EXCUSE_REQUEST")
                .entityType("ATTENDANCE_LOG")
                .entityId(String.valueOf(savedLog.getId()))
                .beforeState(beforeStateJson)
                .afterState(afterStateJson)
                .isFallbackOverride(isFallbackOverride)
                .build());

        saveModificationHistory(savedLog.getId(), originalTimestamp, savedLog.getPunchTimestamp(),
                originalStatus, savedLog.getStatus(), decidedBy, excuseRequest.getReason());
    }

    private void handleMissingPunchApproval(
            ExcuseRequest excuseRequest,
            User decidedBy,
            User targetUser,
            ZoneId userZone,
            boolean isFallbackOverride) {
        Instant requestedTs = excuseRequest.getRequestedPunchTimestamp();
        if (requestedTs == null || targetUser == null) {
            return;
        }
        LocalDate workDate = requestedTs.atZone(userZone).toLocalDate();
        PunchType punchType = excuseRequest.getPunchType() != null
                ? excuseRequest.getPunchType()
                : PunchType.CHECK_IN;

        AttendanceLog newLog = AttendanceLog.builder()
                .user(targetUser)
                .kiosk(null)
                .captureSource(CaptureSource.EXCUSE_APPROVED)
                .verificationMethod(VerificationMethod.MANUAL_HR)
                .punchTimestamp(requestedTs)
                .punchType(punchType)
                .siteTimezone(userZone.getId())
                .workDate(workDate)
                .status(AttendanceStatus.ON_TIME)
                .lateMinutes(0)
                .overtimeMinutes(0)
                .isOfflineSync(false)
                .build();
        reevaluateAttendanceLog(newLog, userZone);
        AttendanceLog persistedLog = attendanceLogRepository.save(newLog);
        AttendanceLog savedLog = persistedLog != null ? persistedLog : newLog;

        if (timelineEngine != null) {
            List<AttendanceLog> reevaluated = timelineEngine.reevaluate(targetUser.getId(), workDate, userZone);
            if (savedLog.getId() != null) {
                Long savedId = savedLog.getId();
                savedLog = reevaluated.stream()
                        .filter(l -> savedId.equals(l.getId()))
                        .findFirst()
                        .orElse(savedLog);
            }
        }

        excuseRequest.setAttendanceLog(savedLog);

        auditLogRepository.save(AuditLog.builder()
                .actor(decidedBy)
                .actorEmail(decidedBy.getEmail())
                .action("APPROVE_EXCUSE_REQUEST")
                .entityType("ATTENDANCE_LOG")
                .entityId(String.valueOf(savedLog.getId()))
                .beforeState(null)
                .afterState(serializeAttendanceLogState(savedLog))
                .isFallbackOverride(isFallbackOverride)
                .build());

        saveModificationHistory(savedLog.getId(), null, savedLog.getPunchTimestamp(),
                null, savedLog.getStatus(), decidedBy, excuseRequest.getReason());
    }

    private void saveModificationHistory(
            Long attendanceLogId,
            Instant originalTimestamp,
            Instant updatedTimestamp,
            AttendanceStatus originalStatus,
            AttendanceStatus updatedStatus,
            User decidedBy,
            String reason) {
        if (attendanceModificationHistoryRepository == null) {
            return;
        }
        String modifiedBy = StringUtils.hasText(decidedBy.getEmail())
                ? decidedBy.getEmail()
                : decidedBy.getEmployeeCode();
        AttendanceModificationHistory history = AttendanceModificationHistory.builder()
                .attendanceLogId(attendanceLogId)
                .originalTimestamp(originalTimestamp)
                .updatedTimestamp(updatedTimestamp)
                .originalStatus(originalStatus != null ? originalStatus.name() : null)
                .updatedStatus(updatedStatus != null ? updatedStatus.name() : null)
                .modifiedBy(modifiedBy)
                .modifiedByUser(decidedBy)
                .reason(reason)
                .createdAt(clock.instant())
                .build();
        attendanceModificationHistoryRepository.save(history);
    }

    private void reevaluateAttendanceLog(AttendanceLog attendanceLog, ZoneId zoneId) {
        if (shiftManagementService == null || attendanceLog.getUser() == null
                || attendanceLog.getPunchTimestamp() == null) {
            attendanceLog.setStatus(AttendanceStatus.ON_TIME);
            attendanceLog.setLateMinutes(0);
            attendanceLog.setOvertimeMinutes(0);
            return;
        }

        ZonedDateTime punchZdt = attendanceLog.getPunchTimestamp().atZone(zoneId);
        LocalDate punchDate = punchZdt.toLocalDate();
        LocalTime punchTime = punchZdt.toLocalTime();
        Long userId = attendanceLog.getUser().getId();
        PunchType punchType = attendanceLog.getPunchType() != null
                ? attendanceLog.getPunchType()
                : PunchType.CHECK_IN;

        if (punchType == PunchType.CHECK_IN) {
            ShiftEvaluationResult evalResult = shiftManagementService.evaluatePunch(userId, punchDate, punchTime);
            attendanceLog.setStatus(evalResult.status());
            attendanceLog.setLateMinutes((int) evalResult.lateMinutes());
            attendanceLog.setOvertimeMinutes(0);
        } else {
            Optional<Shift> activeShiftOpt = ShiftManagementService.resolveCheckOutShift(
                    shiftManagementService, userId, punchDate, punchTime);
            ShiftManagementService.CheckOutEvaluation checkOutEval =
                    ShiftManagementService.evaluateCheckOut(activeShiftOpt, punchDate, punchTime);
            attendanceLog.setStatus(checkOutEval.status());
            attendanceLog.setLateMinutes(0);
            attendanceLog.setOvertimeMinutes(checkOutEval.overtimeMinutes());
        }
    }

    private void assertPeriodsOpen(
            AttendanceLog attendanceLog,
            Instant requestedPunchTimestamp,
            ZoneId fallbackZone) {
        if (payrollPeriodService == null) {
            return;
        }
        if (attendanceLog != null && attendanceLog.getPunchTimestamp() != null) {
            ZoneId logZone = resolveLogZone(attendanceLog, fallbackZone);
            payrollPeriodService.assertPeriodNotLocked(attendanceLog.getPunchTimestamp(), logZone);
        }
        if (requestedPunchTimestamp != null) {
            ZoneId reqZone = attendanceLog != null
                    ? resolveLogZone(attendanceLog, fallbackZone)
                    : fallbackZone;
            payrollPeriodService.assertPeriodNotLocked(requestedPunchTimestamp, reqZone);
        }
    }

    private Page<ExcuseRequestResponse> queryWithCriteria(
            ExcuseRequestStatus status,
            Long siteId,
            Long departmentId,
            Pageable pageable) {
        CriteriaBuilder cb = entityManager.getCriteriaBuilder();
        CriteriaQuery<ExcuseRequest> cq = cb.createQuery(ExcuseRequest.class);
        Root<ExcuseRequest> root = cq.from(ExcuseRequest.class);
        List<Predicate> predicates = buildPredicates(cb, root, status, siteId, departmentId);
        cq.where(predicates.toArray(new Predicate[0]));
        cq.orderBy(cb.desc(root.get("createdAt")));

        TypedQuery<ExcuseRequest> query = entityManager.createQuery(cq);
        query.setFirstResult((int) pageable.getOffset());
        query.setMaxResults(pageable.getPageSize());
        List<ExcuseRequest> content = query.getResultList();

        CriteriaQuery<Long> countQuery = cb.createQuery(Long.class);
        Root<ExcuseRequest> countRoot = countQuery.from(ExcuseRequest.class);
        countQuery.select(cb.count(countRoot));
        countQuery.where(buildPredicates(cb, countRoot, status, siteId, departmentId).toArray(new Predicate[0]));
        long total = entityManager.createQuery(countQuery).getSingleResult();

        return new PageImpl<>(content, pageable, total).map(ExcuseRequestResponse::fromEntity);
    }

    private List<Predicate> buildPredicates(
            CriteriaBuilder cb,
            Root<ExcuseRequest> root,
            ExcuseRequestStatus status,
            Long siteId,
            Long departmentId) {
        List<Predicate> predicates = new ArrayList<>();
        if (status != null) {
            predicates.add(cb.equal(root.get("status"), status));
        }
        if (siteId != null) {
            predicates.add(cb.equal(root.get("user").get("site").get("id"), siteId));
        }
        if (departmentId != null) {
            predicates.add(cb.equal(root.get("user").get("departmentRef").get("id"), departmentId));
        }
        return predicates;
    }

    private ZoneId resolveUserZone(User user) {
        if (user != null && user.getSite() != null && StringUtils.hasText(user.getSite().getTimezone())) {
            try {
                return ZoneId.of(user.getSite().getTimezone().trim());
            } catch (DateTimeException ignored) {
                return TimeConstants.VIETNAM_ZONE;
            }
        }
        return TimeConstants.VIETNAM_ZONE;
    }

    private ZoneId resolveLogZone(AttendanceLog logEntry, ZoneId fallbackZone) {
        if (logEntry != null && StringUtils.hasText(logEntry.getSiteTimezone())) {
            try {
                return ZoneId.of(logEntry.getSiteTimezone().trim());
            } catch (DateTimeException ignored) {
                return fallbackZone;
            }
        }
        return fallbackZone;
    }

    private String serializeAttendanceLogState(AttendanceLog attendanceLog) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("id", attendanceLog.getId());
        state.put("punchTimestamp", attendanceLog.getPunchTimestamp() != null
                ? attendanceLog.getPunchTimestamp().toString() : null);
        state.put("punchType", attendanceLog.getPunchType() != null ? attendanceLog.getPunchType().name() : null);
        state.put("captureSource", attendanceLog.getCaptureSource() != null
                ? attendanceLog.getCaptureSource().name() : null);
        state.put("status", attendanceLog.getStatus() != null ? attendanceLog.getStatus().name() : null);
        state.put("lateMinutes", attendanceLog.getLateMinutes());
        state.put("overtimeMinutes", attendanceLog.getOvertimeMinutes());
        try {
            return objectMapper.writeValueAsString(state);
        } catch (JsonProcessingException e) {
            log.error("Failed to serialize AttendanceLog audit state: {}", e.getMessage());
            return "{\"id\":" + attendanceLog.getId() + ",\"status\":\"" + attendanceLog.getStatus() + "\"}";
        }
    }
}
