package com.fas.api.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu gửi liên kết tự đặt lại mật khẩu hoặc kích hoạt tài khoản qua email nội bộ
 * ({@code POST /api/v1/auth/forgot-password} - FR-23, ADR-0008).
 *
 * @param email địa chỉ email nội bộ của tài khoản
 */
public record ForgotPasswordRequest(
        @NotBlank(message = "Email không được để trống")
        @Email(message = "Định dạng email không hợp lệ")
        @Size(max = 128, message = "Email không được vượt quá 128 ký tự")
        String email
) {
}
