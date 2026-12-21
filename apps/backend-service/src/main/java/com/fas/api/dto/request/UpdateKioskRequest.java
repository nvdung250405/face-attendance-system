package com.fas.api.dto.request;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

/**
 * Request DTO for updating a kiosk device ({@code PUT} / {@code PATCH /api/v1/admin/kiosks/{id}}).
 */
public record UpdateKioskRequest(
        Long siteId,

        @Size(max = 128, message = "Tên vị trí không được vượt quá 128 ký tự")
        String locationName,

        Boolean isActive,

        @Min(value = 1, message = "offlineCacheTtlHours tối thiểu là 1 giờ")
        @Max(value = 168, message = "offlineCacheTtlHours tối đa là 168 giờ")
        Integer offlineCacheTtlHours
) {

    public UpdateKioskRequest(String locationName, Boolean isActive) {
        this(null, locationName, isActive, null);
    }
}
