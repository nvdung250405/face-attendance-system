package com.fas.api.dto.response;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Phản hồi đặt lại thông tin xác thực cho nhân sự
 * ({@code POST /api/v1/admin/employees/{id}/credentials/reset}).
 *
 * @param userId            mã định danh nhân viên
 * @param resetType         loại thông tin đã đặt lại (PASSWORD, PIN, BOTH)
 * @param sessionsRevoked   xác nhận toàn bộ phiên đăng nhập cũ đã bị thu hồi
 * @param temporaryPassword mật khẩu tạm nếu hệ thống tự sinh
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ResetCredentialsResponse(
        Long userId,
        String resetType,
        boolean sessionsRevoked,
        String temporaryPassword
) {

    public ResetCredentialsResponse(Long userId, String resetType, boolean sessionsRevoked) {
        this(userId, resetType, sessionsRevoked, null);
    }
}
