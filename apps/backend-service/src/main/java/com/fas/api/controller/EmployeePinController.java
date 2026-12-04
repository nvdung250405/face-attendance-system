package com.fas.api.controller;

import com.fas.api.dto.request.PinManagementRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.security.CurrentUserService;
import com.fas.service.PinService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST Controller Quản lý Mã PIN Dự phòng Nhân sự
 * (APD-BE-011, API-BE-021, FR-BE-012, BLD-BE-022, TASK-BE-027).
 */
@RestController
@RequestMapping("/api/v1/employee")
public class EmployeePinController {

    private final PinService pinService;
    private final CurrentUserService currentUserService;

    public EmployeePinController(PinService pinService, CurrentUserService currentUserService) {
        this.pinService = pinService;
        this.currentUserService = currentUserService;
    }

    /**
     * Tra cứu trạng thái mã PIN dự phòng của nhân viên đang đăng nhập.
     *
     * @param principal thông tin người dùng đang đăng nhập
     * @return trạng thái cấu hình và khóa mã PIN cá nhân
     */
    @GetMapping("/pin")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public PinOperationResult getPinStatus(Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return pinService.getPinStatus(userId);
    }

    /**
     * Thiết lập hoặc đổi mã PIN dự phòng 6 số cho nhân viên
     * (POST /api/v1/employee/pin - APD-BE-011, API-BE-021).
     *
     * @param request   dữ liệu yêu cầu gồm pin/newPin, confirmPin và currentPin (nếu đổi)
     * @param principal thông tin người dùng đang đăng nhập
     * @return kết quả thao tác kèm trạng thái mã PIN
     */
    @PostMapping("/pin")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public PinOperationResult managePin(
            @Valid @RequestBody PinManagementRequest request,
            Principal principal
    ) {
        Long userId = currentUserService.getCurrentUserId(principal);

        String currentPin = request != null ? request.currentPin() : null;
        String pin = request != null ? request.pin() : null;
        String newPin = request != null ? request.newPin() : null;
        String confirmPin = request != null ? request.confirmPin() : null;

        if (StringUtils.hasText(currentPin)) {
            String targetNewPin = StringUtils.hasText(newPin) ? newPin : pin;
            return pinService.changePin(userId, currentPin, targetNewPin, confirmPin);
        }
        String targetPin = StringUtils.hasText(pin) ? pin : newPin;
        return pinService.setupPin(userId, targetPin, confirmPin);
    }
}
