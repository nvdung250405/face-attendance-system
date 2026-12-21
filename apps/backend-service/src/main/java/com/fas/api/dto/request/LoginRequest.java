package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu đăng nhập hệ thống của Web Portal ({@code POST /api/v1/auth/login}).
 * Hỗ trợ đăng nhập bằng email hoặc mã nhân viên ({@code identifier}).
 *
 * @param identifier email doanh nghiệp hoặc mã nhân viên
 * @param password   mật khẩu văn bản rõ
 */
public record LoginRequest(
        @JsonAlias("email")
        @NotBlank(message = "Email hoặc mã nhân viên không được để trống")
        @Size(max = 128, message = "Email hoặc mã nhân viên không được vượt quá 128 ký tự")
        String identifier,

        @NotBlank(message = "Mật khẩu không được để trống")
        @Size(min = 8, message = "Mật khẩu phải có tối thiểu 8 ký tự")
        String password) {

    /**
     * Temporary fallback accessor for callers constructing legacy email logins until Wave 3A.
     */
    @JsonIgnore
    public String email() {
        return identifier;
    }
}
