package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.AuditLogFilterCriteria;
import com.fas.api.dto.response.AuditLogItemResponse;
import com.fas.api.dto.response.ConsentRecordItem;
import com.fas.api.dto.response.RetentionScheduleItem;
import com.fas.service.AuditQueryService;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;

/**
 * REST Controller Tra cứu Dữ liệu Tuân thủ Bảo vệ Dữ liệu (DPO Compliance) ở Chế độ Chỉ đọc
 * (APD-BE-017, API-BE-031, FR-BE-016, BLD-BE-029, TASK-BE-034, ADR-0007).
 */
@Validated
@RestController
@RequestMapping("/api/v1/dpo")
@PreAuthorize("hasAnyRole('DPO', 'ADMIN')")
public class DpoComplianceController {

    private final AuditQueryService auditQueryService;

    public DpoComplianceController(AuditQueryService auditQueryService) {
        this.auditQueryService = auditQueryService;
    }

    /**
     * Tra cứu lịch sử thỏa thuận Informed Consent phục vụ DPO (GET /api/v1/dpo/consents).
     */
    @GetMapping("/consents")
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<ConsentRecordItem> getConsents(
            @RequestParam(required = false) Long userId,
            @RequestParam(required = false) String consentVersion,
            @PageableDefault(size = 20) Pageable pageable
    ) {
        return auditQueryService.queryConsents(userId, consentVersion, pageable);
    }

    /**
     * Tra cứu lịch trình tiêu hủy dữ liệu sinh trắc học nhân sự thôi việc (GET /api/v1/dpo/retention-schedule).
     */
    @GetMapping("/retention-schedule")
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<RetentionScheduleItem> getRetentionSchedule(
            @PageableDefault(size = 20) Pageable pageable
    ) {
        return auditQueryService.queryRetentionSchedule(pageable);
    }

    /**
     * Tra cứu lát cắt nhật ký kiểm toán tuân thủ chỉ đọc dành cho DPO và ADMIN (GET /api/v1/dpo/audit-logs).
     */
    @GetMapping("/audit-logs")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('DPO', 'ADMIN')")
    public PageResponse<AuditLogItemResponse> getComplianceAuditLogs(
            @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to,
            @RequestParam(required = false)
            @Size(max = 64, message = "Mã hành vi không được vượt quá 64 ký tự")
            @Pattern(regexp = "^[A-Za-z0-9_]*$", message = "Mã hành vi chỉ được chứa chữ cái, số và dấu gạch dưới")
            String action,
            @PageableDefault(size = 20, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable
    ) {
        AuditLogFilterCriteria criteria = new AuditLogFilterCriteria(from, to, null, action, null, null);
        return auditQueryService.queryComplianceAuditLogs(criteria, pageable);
    }
}
