package com.fas.api.controller;

import com.fas.api.dto.recovery.ResetCredentialsRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.ResetCredentialsResponse;
import com.fas.security.CurrentUserService;
import com.fas.service.CredentialRecoveryService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST Controller Khôi phục Thông tin Xác thực & Đặt lại PIN Dự phòng
 * (APD-BE-020, API-BE-036, API-BE-037, FR-BE-019, DD-BE-022, ADR-0007).
 */
@RestController
@RequestMapping("/api/v1")
public class CredentialRecoveryController {

    private final CredentialRecoveryService credentialRecoveryService;
    private final CurrentUserService currentUserService;

    public CredentialRecoveryController(
            CredentialRecoveryService credentialRecoveryService,
            CurrentUserService currentUserService) {
        this.credentialRecoveryService = credentialRecoveryService;
        this.currentUserService = currentUserService;
    }

    /**
     * Đặt lại mật khẩu, PIN hoặc cả hai cho nhân sự
     * (POST /api/v1/admin/employees/{id}/credentials/reset).
     *
     * @param id        định danh nhân viên
     * @param request   yêu cầu đặt lại thông tin xác thực (mặc định PASSWORD nếu body trống)
     * @param principal thông tin tác nhân thực hiện
     * @return kết quả đặt lại kèm cờ {@code sessionsRevoked}
     */
    @PostMapping("/admin/employees/{id}/credentials/reset")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('HR_MANAGER', 'ADMIN')")
    public ResetCredentialsResponse resetCredentials(
            @PathVariable("id") Long id,
            @Valid @RequestBody(required = false) ResetCredentialsRequest request,
            Principal principal) {
        Long actorUserId = currentUserService.getCurrentUserId(principal);
        return credentialRecoveryService.resetCredentials(id, request, actorUserId);
    }

    /**
     * Nhân viên tự đặt lại mã PIN dự phòng bằng mật khẩu tài khoản
     * (POST /api/v1/employee/pin/reset - API-BE-037).
     *
     * @param request   dữ liệu gồm mật khẩu hiện tại, mã PIN mới
     * @param principal thông tin người dùng đang đăng nhập
     * @return kết quả thao tác chứa cờ hasPin = true
     */
    @PostMapping("/employee/pin/reset")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public PinOperationResult resetPin(
            @Valid @RequestBody PinResetRequest request,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return credentialRecoveryService.resetPin(userId, request);
    }
}
