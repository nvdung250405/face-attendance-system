package com.fas.api.dto.response;

import java.time.OffsetDateTime;

/**
 * Kết quả thao tác thiết lập, đổi, đặt lại hoặc tra cứu trạng thái mã PIN dự phòng
 * ({@code GET/POST /api/v1/employee/pin} - APD-BE-011, API-BE-021).
 */
public record PinOperationResult(
        boolean hasPin,
        boolean pinConfigured,
        boolean isLocked,
        OffsetDateTime pinLockedUntil,
        OffsetDateTime pinUpdatedAt,
        String message) {

    public PinOperationResult(boolean hasPin, String message) {
        this(hasPin, hasPin, false, null, null, message);
    }
}
