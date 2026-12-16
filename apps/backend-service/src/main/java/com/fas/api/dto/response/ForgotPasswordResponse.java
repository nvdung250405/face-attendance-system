package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Neutral response payload returned by {@code POST /api/v1/auth/forgot-password} ({@code 202 Accepted}).
 */
public record ForgotPasswordResponse(
        @Schema(
                requiredMode = Schema.RequiredMode.REQUIRED,
                description = "Thông điệp trung tính xác nhận đã tiếp nhận yêu cầu đặt lại mật khẩu"
        )
        String message
) {
}
