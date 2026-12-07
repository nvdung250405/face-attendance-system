package com.fas.api.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu xác nhận token một lần (TTL 15 phút) để đặt mật khẩu mới
 * ({@code POST /api/v1/auth/reset-password} - FR-23, ADR-0008).
 *
 * @param token       chuỗi token đặt lại mật khẩu thô nhận qua email
 * @param newPassword mật khẩu mới đáp ứng chính sách độ mạnh
 */
public record ResetPasswordRequest(
        @NotBlank(message = "Token đặt lại mật khẩu không được để trống")
        @Size(min = 32, max = 128, message = "Token đặt lại mật khẩu không hợp lệ")
        String token,

        @NotBlank(message = "Mật khẩu mới không được để trống")
        @Size(min = 8, max = 128, message = "Mật khẩu mới phải có từ 8 đến 128 ký tự")
        String newPassword
) {
}
