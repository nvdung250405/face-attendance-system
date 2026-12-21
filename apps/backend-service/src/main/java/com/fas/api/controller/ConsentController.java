package com.fas.api.controller;

import com.fas.api.dto.request.ConsentRequest;
import com.fas.api.dto.response.ConsentResult;
import com.fas.security.CurrentUserService;
import com.fas.service.EnrollmentService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST Controller Quản lý Thỏa thuận Informed Consent của Nhân viên
 * (APD-BE-002, API-BE-010, FR-BE-005, BLD-BE-007, TASK-BE-020, ADR-0001).
 */
@RestController
@RequestMapping("/api/v1/employee/consent")
@PreAuthorize("isAuthenticated()")
public class ConsentController {

    private final EnrollmentService enrollmentService;
    private final CurrentUserService currentUserService;

    public ConsentController(
            EnrollmentService enrollmentService,
            CurrentUserService currentUserService) {
        this.enrollmentService = enrollmentService;
        this.currentUserService = currentUserService;
    }

    /**
     * Ghi nhận chữ ký điện tử Informed Consent và tự động sinh mã OTP 48h (POST /api/v1/employee/consent).
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ConsentResult signConsent(
            @Valid @RequestBody ConsentRequest request,
            HttpServletRequest servletRequest,
            Principal principal) {

        Long userId = currentUserService.getCurrentUserId(principal);
        String clientIp = resolveClientIp(servletRequest);

        return enrollmentService.createConsentSession(userId, request, clientIp);
    }

    private String resolveClientIp(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }
        String forwarded = request.getHeader("X-Forwarded-For");
        if (StringUtils.hasText(forwarded)) {
            return forwarded.split(",")[0].trim();
        }
        String remoteAddr = request.getRemoteAddr();
        return StringUtils.hasText(remoteAddr) ? remoteAddr : "127.0.0.1";
    }
}
