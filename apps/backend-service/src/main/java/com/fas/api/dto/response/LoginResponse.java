package com.fas.api.dto.response;

import com.fas.api.dto.auth.UserProfile;
import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * Kết quả đăng nhập hệ thống kèm cặp Access Token (15 phút) và Refresh Token (7 ngày).
 *
 * @param accessToken      JWT Access Token có hiệu lực 15 phút
 * @param refreshToken     Refresh Token dạng UUID có hiệu lực 7 ngày
 * @param tokenType        loại token (Bearer)
 * @param expiresInSeconds thời hạn Access Token tính bằng giây (900)
 * @param user             thông tin hồ sơ tài khoản vừa xác thực
 */
public record LoginResponse(
        String accessToken,
        String refreshToken,
        String tokenType,
        long expiresInSeconds,
        UserProfile user) {

    /**
     * Backwards-compatible accessor for legacy callers.
     */
    @JsonIgnore
    public long expiresIn() {
        return expiresInSeconds;
    }
}
