package com.fas.api.dto.response;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Phản hồi đặt lại thông tin xác thực cho nhân sự
 * ({@code POST /api/v1/admin/employees/{id}/credentials/reset}).
 *
 * @param userId                   mã định danh nhân viên
 * @param resetType                loại thông tin đã đặt lại (PASSWORD, PIN, BOTH)
 * @param sessionsRevoked          xác nhận toàn bộ phiên đăng nhập cũ đã bị thu hồi
 * @param passwordResetEmailQueued true khi đã xếp hàng email đặt lại mật khẩu (FR-23)
 */
public record ResetCredentialsResponse(
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        Long userId,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        String resetType,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        boolean sessionsRevoked,
        @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
        boolean passwordResetEmailQueued
) {
}
