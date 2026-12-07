package com.fas.api.dto.request;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request DTO for registering a new kiosk device ({@code POST /api/v1/admin/kiosks}).
 */
public record RegisterKioskRequest(
        @Size(max = 64, message = "Mã trạm không được vượt quá 64 ký tự")
        String id,

        Long siteId,

        @NotBlank(message = "Tên vị trí không được để trống")
        @Size(max = 128, message = "Tên vị trí không được vượt quá 128 ký tự")
        String locationName,

        @Min(value = 1, message = "offlineCacheTtlHours tối thiểu là 1 giờ")
        @Max(value = 168, message = "offlineCacheTtlHours tối đa là 168 giờ")
        Integer offlineCacheTtlHours) {

    public RegisterKioskRequest(String id, String locationName) {
        this(id, null, locationName, 24);
    }
}
