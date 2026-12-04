package com.fas.api.dto.response;

import com.fas.api.dto.auth.UserProfile;
import com.fasterxml.jackson.annotation.JsonIgnore;

/**
 * Kết quả làm mới Access Token ({@code POST /api/v1/auth/refresh}).
 *
 * @param accessToken      JWT Access Token mới
 * @param refreshToken     Refresh Token được luân chuyển
 * @param tokenType        loại token (Bearer)
 * @param expiresInSeconds thời hạn Access Token tính bằng giây (900)
 * @param user             thông tin hồ sơ người dùng hiện tại
 */
public record TokenResponse(
        String accessToken,
        String refreshToken,
        String tokenType,
        long expiresInSeconds,
        UserProfile user) {

    public TokenResponse(
            String accessToken,
            String refreshToken,
            String tokenType,
            long expiresInSeconds) {
        this(accessToken, refreshToken, tokenType, expiresInSeconds, null);
    }

    /**
     * Backwards-compatible accessor for legacy callers.
     */
    @JsonIgnore
    public long expiresIn() {
        return expiresInSeconds;
    }
}
