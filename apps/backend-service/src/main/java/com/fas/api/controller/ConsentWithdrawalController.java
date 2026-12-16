package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.WithdrawConsentRequest;
import com.fas.api.dto.response.ConsentWithdrawalResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.security.CurrentUserService;
import com.fas.service.ConsentWithdrawalService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST Controller Rút Cam kết Informed Consent & Tiêu hủy Dữ liệu Sinh trắc
 * (APD-BE-023, API-BE-041, FR-BE-022, DATA-BE-023, BLD-BE-034, TASK-BE-039).
 */
@RestController
@RequestMapping("/api/v1")
public class ConsentWithdrawalController {

    private final ConsentWithdrawalService consentWithdrawalService;
    private final CurrentUserService currentUserService;

    public ConsentWithdrawalController(
            ConsentWithdrawalService consentWithdrawalService,
            CurrentUserService currentUserService) {
        this.consentWithdrawalService = consentWithdrawalService;
        this.currentUserService = currentUserService;
    }

    /**
     * Nhân viên rút lại thỏa thuận Informed Consent đã ký trước đó
     * (POST /api/v1/employee/consent/withdraw - API-BE-041).
     *
     * @param principal      thông tin người dùng đang thực hiện
     * @param request        HTTP request máy khách
     * @param explicitUserId mã định danh người dùng từ header (nếu có)
     * @return kết quả rút cam kết kèm hạn tiêu hủy dữ liệu sinh trắc học
     */
    @PostMapping("/employee/consent/withdraw")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public ConsentWithdrawalResponse withdrawConsent(
            @Valid @RequestBody(required = false) WithdrawConsentRequest body,
            Principal principal,
            HttpServletRequest request) {
        Long userId = currentUserService.getCurrentUserId(principal);
        String clientIp = resolveClientIp(request);
        return consentWithdrawalService.withdrawConsent(userId, clientIp, body != null ? body.reason() : null);
    }

    /**
     * Tra cứu thông tin lượt rút cam kết gần nhất của nhân viên đang đăng nhập.
     *
     * @param principal thông tin người dùng
     * @return thông tin rút cam kết nếu có
     */
    @GetMapping("/employee/consent/withdrawal")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public ConsentWithdrawalResponse getLatestWithdrawal(Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return consentWithdrawalService.getLatestWithdrawal(userId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy thông tin rút cam kết"));
    }

    /**
     * Cán bộ DPO tra cứu toàn bộ danh sách các lượt rút cam kết phục vụ giám sát tuân thủ
     * (GET /api/v1/dpo/consent-withdrawals - API-BE-041).
     *
     * @param pageable thông số phân trang
     * @return danh sách các lượt rút cam kết
     */
    @GetMapping("/dpo/consent-withdrawals")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('DPO', 'ADMIN')")
    public PageResponse<ConsentWithdrawalResponse> getAllWithdrawals(
            @RequestParam(required = false) String status,
            @RequestParam(required = false) Boolean pendingOnly,
            @PageableDefault(size = 20) Pageable pageable) {
        String effectiveStatus = StringUtils.hasText(status)
                ? status
                : (Boolean.TRUE.equals(pendingOnly) ? "PENDING" : null);
        Page<ConsentWithdrawalResponse> withdrawals = StringUtils.hasText(effectiveStatus)
                ? consentWithdrawalService.getAllWithdrawals(effectiveStatus, pageable)
                : consentWithdrawalService.getAllWithdrawals(pageable);
        return PageResponse.from(withdrawals);
    }

    private String resolveClientIp(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }
        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (StringUtils.hasText(xForwardedFor)) {
            return xForwardedFor.split(",")[0].trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr() : "127.0.0.1";
    }

}
