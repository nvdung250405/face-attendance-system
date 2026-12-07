package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.response.PayrollPeriodResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.PayrollPeriod;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.ExcuseRequestRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.PayrollPeriodRepository;
import com.fas.data.repository.UserRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Manages monthly payroll periods and enforces share/update locking between
 * attendance mutations and payroll lock/unlock transitions.
 */
@Slf4j
@Service
public class PayrollPeriodService {

    private final PayrollPeriodRepository payrollPeriodRepository;
    private final UserRepository userRepository;
    private final AuditLogRepository auditLogRepository;
    private final ExcuseRequestRepository excuseRequestRepository;
    private final AttendanceLogRepository attendanceLogRepository;
    private final OfflineSyncConflictRepository offlineSyncConflictRepository;
    private final NotificationService notificationService;
    private final Clock clock;

    @Autowired
    public PayrollPeriodService(
            PayrollPeriodRepository payrollPeriodRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            OfflineSyncConflictRepository offlineSyncConflictRepository,
            NotificationService notificationService) {
        this(
                payrollPeriodRepository,
                userRepository,
                auditLogRepository,
                excuseRequestRepository,
                attendanceLogRepository,
                offlineSyncConflictRepository,
                notificationService,
                Clock.systemDefaultZone());
    }

    public PayrollPeriodService(
            PayrollPeriodRepository payrollPeriodRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            ExcuseRequestRepository excuseRequestRepository,
            AttendanceLogRepository attendanceLogRepository,
            OfflineSyncConflictRepository offlineSyncConflictRepository,
            NotificationService notificationService,
            Clock clock) {
        this.payrollPeriodRepository = payrollPeriodRepository;
        this.userRepository = userRepository;
        this.auditLogRepository = auditLogRepository;
        this.excuseRequestRepository = excuseRequestRepository;
        this.attendanceLogRepository = attendanceLogRepository;
        this.offlineSyncConflictRepository = offlineSyncConflictRepository;
        this.notificationService = notificationService;
        this.clock = clock;
    }

    public PayrollPeriodService(
            PayrollPeriodRepository payrollPeriodRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository) {
        this(payrollPeriodRepository, userRepository, auditLogRepository, Clock.systemDefaultZone());
    }

    public PayrollPeriodService(
            PayrollPeriodRepository payrollPeriodRepository,
            UserRepository userRepository,
            AuditLogRepository auditLogRepository,
            Clock clock) {
        this(payrollPeriodRepository, userRepository, auditLogRepository, null, null, null, null, clock);
    }

    /**
     * Locks a monthly payroll period ({@code OPEN -> LOCKED}) under {@code FOR UPDATE}.
     */
    @Transactional
    public PayrollPeriodResponse lockPeriod(Integer year, Integer month, Long lockedByUserId) {
        validateYearMonth(year, month);

        User lockedBy = userRepository.findById(lockedByUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người chốt ID=" + lockedByUserId));

        Instant now = clock.instant();
        PayrollPeriod period = payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(year, month)
                .orElseGet(() -> PayrollPeriod.builder()
                        .periodYear(year)
                        .periodMonth(month)
                        .status(PayrollPeriodStatus.OPEN)
                        .createdAt(now)
                        .updatedAt(now)
                        .build());

        if (period.getId() != null && period.getStatus() == PayrollPeriodStatus.LOCKED) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Kỳ công tháng " + month + "/" + year + " đã được chốt trước đó");
        }

        UnresolvedCounts unresolved = countUnresolvedItems(year, month);
        if (unresolved.hasAny()) {
            throw new ApiException(
                    ApiErrorCode.PAYROLL_PERIOD_UNRESOLVED_ITEMS,
                    "Kỳ công tháng " + month + "/" + year + " còn mục chưa được xử lý hoàn tất",
                    unresolved.toExtensions());
        }

        String beforeStatus = period.getStatus().name();
        period.setStatus(PayrollPeriodStatus.LOCKED);
        period.setLockedBy(lockedBy);
        period.setLockedAt(now);
        period.setUpdatedAt(now);

        PayrollPeriod saved = payrollPeriodRepository.save(period);

        String referenceId = saved.getId() != null ? String.valueOf(saved.getId()) : year + "-" + month;
        AuditLog auditLog = AuditLog.builder()
                .actor(lockedBy)
                .actorEmail(lockedBy.getEmail())
                .action("LOCK_PAYROLL_PERIOD")
                .entityType("PAYROLL_PERIOD")
                .entityId(referenceId)
                .beforeState("{\"status\":\"" + beforeStatus + "\"}")
                .afterState("{\"status\":\"LOCKED\",\"year\":" + year + ",\"month\":" + month + "}")
                .build();
        auditLogRepository.save(auditLog);

        notifyPayrollPeriodLocked(year, month, lockedBy, referenceId);

        log.info("Locked payroll period {}/{} by userId={}", month, year, lockedByUserId);
        return PayrollPeriodResponse.fromEntity(saved, 0L, 0L, 0L);
    }

    /**
     * Unlocks a locked payroll period ({@code LOCKED -> OPEN}) under {@code FOR UPDATE}.
     */
    @Transactional
    public PayrollPeriodResponse unlockPeriod(Integer year, Integer month, Long unlockedByUserId, String reason) {
        validateYearMonth(year, month);

        if (!StringUtils.hasText(reason)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Lý do mở lại kỳ công không được để trống");
        }

        User unlockedBy = userRepository.findById(unlockedByUserId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người mở lại ID=" + unlockedByUserId));

        PayrollPeriod period = payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(year, month)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy kỳ công tháng " + month + "/" + year));

        if (period.getStatus() == PayrollPeriodStatus.OPEN) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Kỳ công tháng " + month + "/" + year + " đang ở trạng thái OPEN");
        }

        Instant now = clock.instant();
        String beforeStatus = period.getStatus().name();
        period.setStatus(PayrollPeriodStatus.OPEN);
        period.setUnlockedBy(unlockedBy);
        period.setUnlockedAt(now);
        period.setUnlockReason(reason.trim());
        period.setUpdatedAt(now);

        PayrollPeriod saved = payrollPeriodRepository.save(period);

        AuditLog auditLog = AuditLog.builder()
                .actor(unlockedBy)
                .actorEmail(unlockedBy.getEmail())
                .action("UNLOCK_PAYROLL_PERIOD")
                .entityType("PAYROLL_PERIOD")
                .entityId(String.valueOf(saved.getId()))
                .beforeState("{\"status\":\"" + beforeStatus + "\"}")
                .afterState("{\"status\":\"OPEN\",\"reason\":\"" + reason.trim().replace("\"", "\\\"") + "\"}")
                .build();
        auditLogRepository.save(auditLog);

        log.info("Unlocked payroll period {}/{} by userId={}", month, year, unlockedByUserId);
        return toResponse(saved);
    }

    /**
     * Checks whether the given payroll period is currently locked.
     */
    @Transactional(readOnly = true)
    public boolean isPeriodLocked(Integer year, Integer month) {
        return payrollPeriodRepository.findByPeriodYearAndPeriodMonth(year, month)
                .map(p -> p.getStatus() == PayrollPeriodStatus.LOCKED)
                .orElse(false);
    }

    /**
     * Acquires a {@code FOR SHARE} lock on the payroll period row and returns whether it is locked.
     */
    @Transactional
    public boolean isPeriodLockedForShare(Integer year, Integer month) {
        return payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(year, month)
                .map(p -> p.getStatus() == PayrollPeriodStatus.LOCKED)
                .orElse(false);
    }

    /**
     * Acquires a share lock on the payroll period row and throws {@code 409 PERIOD_LOCKED} if locked.
     */
    @Transactional
    public void assertPeriodNotLocked(Integer year, Integer month) {
        boolean locked = payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(year, month)
                .map(p -> p.getStatus() == PayrollPeriodStatus.LOCKED)
                .orElse(false);
        if (locked) {
            throw new ApiException(ApiErrorCode.PERIOD_LOCKED,
                    "Kỳ công tháng " + month + "/" + year + " đã bị chốt. Không thể thực hiện thao tác.");
        }
    }

    /**
     * Asserts that the payroll period covering {@code date} is not locked.
     */
    @Transactional
    public void assertPeriodNotLocked(LocalDate date) {
        if (date != null) {
            assertPeriodNotLocked(date.getYear(), date.getMonthValue());
        }
    }

    /**
     * Asserts that the payroll period covering {@code timestamp} in the default Vietnam zone is not locked.
     */
    @Transactional
    public void assertPeriodNotLocked(Instant timestamp) {
        assertPeriodNotLocked(timestamp, TimeConstants.VIETNAM_ZONE);
    }

    /**
     * Asserts that the payroll period covering {@code timestamp} in {@code zoneId} is not locked.
     */
    @Transactional
    public void assertPeriodNotLocked(Instant timestamp, ZoneId zoneId) {
        if (timestamp != null) {
            ZoneId effectiveZone = zoneId != null ? zoneId : TimeConstants.VIETNAM_ZONE;
            ZonedDateTime zdt = timestamp.atZone(effectiveZone);
            assertPeriodNotLocked(zdt.getYear(), zdt.getMonthValue());
        }
    }

    /**
     * Retrieves details of a single monthly payroll period.
     */
    @Transactional(readOnly = true)
    public PayrollPeriodResponse getPayrollPeriod(Integer year, Integer month) {
        validateYearMonth(year, month);
        PayrollPeriod period = payrollPeriodRepository.findByPeriodYearAndPeriodMonth(year, month)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy kỳ công tháng " + month + "/" + year));
        return toResponse(period);
    }

    /**
     * Queries paged payroll periods optionally filtered by year.
     */
    @Transactional(readOnly = true)
    public Page<PayrollPeriodResponse> getPayrollPeriods(Integer year, Pageable pageable) {
        if (year != null) {
            return payrollPeriodRepository.findByPeriodYear(year, pageable)
                    .map(this::toResponse);
        }
        return payrollPeriodRepository.findAll(pageable)
                .map(this::toResponse);
    }

    /**
     * Returns all payroll periods optionally filtered by year, ordered newest first.
     */
    @Transactional(readOnly = true)
    public List<PayrollPeriodResponse> listPayrollPeriods(Integer year) {
        List<PayrollPeriod> periods;
        if (year != null) {
            periods = payrollPeriodRepository.findByPeriodYear(year, Pageable.unpaged()).getContent();
        } else {
            periods = payrollPeriodRepository.findAll(
                    Sort.by(Sort.Order.desc("periodYear"), Sort.Order.desc("periodMonth")));
        }
        return periods.stream()
                .sorted(Comparator.comparing(PayrollPeriod::getPeriodYear, Comparator.reverseOrder())
                        .thenComparing(PayrollPeriod::getPeriodMonth, Comparator.reverseOrder()))
                .map(this::toResponse)
                .toList();
    }

    private PayrollPeriodResponse toResponse(PayrollPeriod period) {
        UnresolvedCounts counts = countUnresolvedItems(period.getPeriodYear(), period.getPeriodMonth());
        return PayrollPeriodResponse.fromEntity(
                period,
                counts.pendingExcuses(),
                counts.incompleteLogs(),
                counts.openConflicts());
    }

    private UnresolvedCounts countUnresolvedItems(Integer year, Integer month) {
        YearMonth ym = YearMonth.of(year, month);
        LocalDate startDate = ym.atDay(1);
        LocalDate endDate = ym.atEndOfMonth();
        Instant startInstant = startDate.atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();
        Instant endInstant = endDate.plusDays(1).atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();

        long pendingExcuses = excuseRequestRepository != null
                ? excuseRequestRepository.countByStatusInPeriod(
                        ExcuseRequestStatus.PENDING, startDate, endDate, startInstant, endInstant)
                : 0L;
        long incompleteLogs = attendanceLogRepository != null
                ? attendanceLogRepository.countByStatusAndWorkDateBetween(
                        AttendanceStatus.INCOMPLETE, startDate, endDate)
                : 0L;
        long openConflicts = offlineSyncConflictRepository != null
                ? offlineSyncConflictRepository.countByStatusAndPunchTimestampRange(
                        OfflineSyncConflictStatus.OPEN, startInstant, endInstant)
                : 0L;

        return new UnresolvedCounts(pendingExcuses, incompleteLogs, openConflicts);
    }

    private void notifyPayrollPeriodLocked(Integer year, Integer month, User lockedBy, String referenceId) {
        if (notificationService == null) {
            return;
        }
        Set<Long> recipientIds = new LinkedHashSet<>();
        Page<User> activeUsers = userRepository.findByStatus(EmployeeStatus.ACTIVE, Pageable.unpaged());
        if (activeUsers != null && activeUsers.hasContent()) {
            for (User user : activeUsers.getContent()) {
                if (user.getId() != null) {
                    recipientIds.add(user.getId());
                }
            }
        }
        if (recipientIds.isEmpty() && lockedBy != null && lockedBy.getId() != null) {
            recipientIds.add(lockedBy.getId());
        }

        String actorName = lockedBy != null && StringUtils.hasText(lockedBy.getFullName())
                ? lockedBy.getFullName()
                : "HR/Admin";
        String title = "Kỳ công tháng " + month + "/" + year + " đã được chốt";
        String body = "Kỳ công tháng " + month + "/" + year + " đã được chốt bởi " + actorName + ".";
        for (Long recipientId : recipientIds) {
            notificationService.createNotification(
                    recipientId,
                    NotificationEventType.PAYROLL_PERIOD_LOCKED,
                    title,
                    body,
                    "PAYROLL_PERIOD",
                    referenceId);
        }
    }

    private void validateYearMonth(Integer year, Integer month) {
        if (year == null || year < 2000 || year > 2100) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Năm kỳ công không hợp lệ: " + year);
        }
        if (month == null || month < 1 || month > 12) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Tháng kỳ công không hợp lệ: " + month);
        }
    }

    private record UnresolvedCounts(long pendingExcuses, long incompleteLogs, long openConflicts) {
        boolean hasAny() {
            return pendingExcuses > 0 || incompleteLogs > 0 || openConflicts > 0;
        }

        Map<String, Object> toExtensions() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("pendingExcuses", pendingExcuses);
            map.put("incompleteLogs", incompleteLogs);
            map.put("openConflicts", openConflicts);
            return map;
        }
    }
}
