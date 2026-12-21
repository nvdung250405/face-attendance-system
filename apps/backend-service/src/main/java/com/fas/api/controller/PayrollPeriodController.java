package com.fas.api.controller;

import com.fas.api.dto.request.UnlockPeriodRequest;
import com.fas.api.dto.response.PayrollPeriodResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.security.CurrentUserService;
import com.fas.service.PayrollPeriodService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.util.List;

/**
 * REST controller for monthly payroll period management (list, get, lock, unlock).
 */
@RestController
@RequestMapping("/api/v1/admin/payroll-periods")
public class PayrollPeriodController {

    private final PayrollPeriodService payrollPeriodService;
    private final CurrentUserService currentUserService;

    public PayrollPeriodController(
            PayrollPeriodService payrollPeriodService,
            CurrentUserService currentUserService) {
        this.payrollPeriodService = payrollPeriodService;
        this.currentUserService = currentUserService;
    }

    /**
     * Lists payroll periods optionally filtered by {@code year} ({@code GET /api/v1/admin/payroll-periods}).
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('HR_MANAGER', 'ADMIN')")
    public List<PayrollPeriodResponse> getPayrollPeriods(
            @RequestParam(name = "year", required = false) Integer year) {
        return payrollPeriodService.listPayrollPeriods(year);
    }

    /**
     * Retrieves details of a single payroll period {@code YYYY-MM}.
     */
    @GetMapping("/{period}")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('HR_MANAGER', 'ADMIN')")
    public PayrollPeriodResponse getPayrollPeriod(@PathVariable("period") String periodStr) {
        int[] ym = parsePeriod(periodStr);
        return payrollPeriodService.getPayrollPeriod(ym[0], ym[1]);
    }

    /**
     * Locks a monthly payroll period ({@code OPEN -> LOCKED}).
     */
    @PostMapping("/{period}/lock")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('HR_MANAGER', 'ADMIN')")
    public PayrollPeriodResponse lockPeriod(
            @PathVariable("period") String periodStr,
            Principal principal) {
        int[] ym = parsePeriod(periodStr);
        Long userId = currentUserService.getCurrentUserId(principal);
        return payrollPeriodService.lockPeriod(ym[0], ym[1], userId);
    }

    /**
     * Unlocks a locked payroll period ({@code LOCKED -> OPEN}, exclusive to {@code ADMIN}).
     */
    @PostMapping("/{period}/unlock")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasRole('ADMIN')")
    public PayrollPeriodResponse unlockPeriod(
            @PathVariable("period") String periodStr,
            @Valid @RequestBody UnlockPeriodRequest request,
            Principal principal) {
        int[] ym = parsePeriod(periodStr);
        Long userId = currentUserService.getCurrentUserId(principal);
        String reason = request != null ? request.reason() : null;
        return payrollPeriodService.unlockPeriod(ym[0], ym[1], userId, reason);
    }

    private int[] parsePeriod(String periodStr) {
        if (!StringUtils.hasText(periodStr)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Kỳ công không được để trống");
        }
        String[] parts = periodStr.trim().split("-");
        if (parts.length != 2) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Định dạng kỳ công không hợp lệ (yêu cầu YYYY-MM): " + periodStr);
        }
        try {
            int year = Integer.parseInt(parts[0]);
            int month = Integer.parseInt(parts[1]);
            return new int[]{year, month};
        } catch (NumberFormatException ex) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Định dạng kỳ công không hợp lệ: " + periodStr);
        }
    }
}
