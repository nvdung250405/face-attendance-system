package com.fas.service;

import com.fas.api.dto.ApiResponse;
import com.fas.api.dto.response.PayrollPeriodResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.PayrollPeriod;
import com.fas.data.entity.User;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.data.repository.AuditLogRepository;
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
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Comparator;
import java.util.List;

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
    private final Clock clock;

    @Autowired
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
        this.payrollPeriodRepository = payrollPeriodRepository;
        this.userRepository = userRepository;
        this.auditLogRepository = auditLogRepository;
        this.clock = clock;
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

        String beforeStatus = period.getStatus().name();
        period.setStatus(PayrollPeriodStatus.LOCKED);
        period.setLockedBy(lockedBy);
        period.setLockedAt(now);
        period.setUpdatedAt(now);

        PayrollPeriod saved = payrollPeriodRepository.save(period);

        AuditLog auditLog = AuditLog.builder()
                .actor(lockedBy)
                .actorEmail(lockedBy.getEmail())
                .action("LOCK_PAYROLL_PERIOD")
                .entityType("PAYROLL_PERIOD")
                .entityId(saved.getId() != null ? String.valueOf(saved.getId()) : year + "-" + month)
                .beforeState("{\"status\":\"" + beforeStatus + "\"}")
                .afterState("{\"status\":\"LOCKED\",\"year\":" + year + ",\"month\":" + month + "}")
                .build();
        auditLogRepository.save(auditLog);

        log.info("Locked payroll period {}/{} by userId={}", month, year, lockedByUserId);
        return PayrollPeriodResponse.fromEntity(saved);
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
        return PayrollPeriodResponse.fromEntity(saved);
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
        assertPeriodNotLocked(timestamp, ApiResponse.VIETNAM_ZONE);
    }

    /**
     * Asserts that the payroll period covering {@code timestamp} in {@code zoneId} is not locked.
     */
    @Transactional
    public void assertPeriodNotLocked(Instant timestamp, ZoneId zoneId) {
        if (timestamp != null) {
            ZoneId effectiveZone = zoneId != null ? zoneId : ApiResponse.VIETNAM_ZONE;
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
        return PayrollPeriodResponse.fromEntity(period);
    }

    /**
     * Queries paged payroll periods optionally filtered by year.
     */
    @Transactional(readOnly = true)
    public Page<PayrollPeriodResponse> getPayrollPeriods(Integer year, Pageable pageable) {
        if (year != null) {
            return payrollPeriodRepository.findByPeriodYear(year, pageable)
                    .map(PayrollPeriodResponse::fromEntity);
        }
        return payrollPeriodRepository.findAll(pageable)
                .map(PayrollPeriodResponse::fromEntity);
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
                .map(PayrollPeriodResponse::fromEntity)
                .toList();
    }

    private void validateYearMonth(Integer year, Integer month) {
        if (year == null || year < 2000 || year > 2100) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Năm kỳ công không hợp lệ: " + year);
        }
        if (month == null || month < 1 || month > 12) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Tháng kỳ công không hợp lệ: " + month);
        }
    }
}
