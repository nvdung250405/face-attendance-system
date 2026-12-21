package com.fas.api.dto.request;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

/**
 * Request DTO for partially updating a shift definition ({@code PATCH /api/v1/admin/shifts/{id}}).
 */
public record PatchShiftRequest(
        @Size(max = 64, message = "Tên ca không được vượt quá 64 ký tự")
        String shiftName,

        @Min(value = 0, message = "Thời gian ân hạn tối thiểu là 0 phút")
        @Max(value = 60, message = "Thời gian ân hạn tối đa là 60 phút")
        Integer gracePeriodMinutes,

        @Min(value = 8, message = "Cửa sổ ghép ca tối thiểu 8 giờ")
        @Max(value = 20, message = "Cửa sổ ghép ca tối đa 20 giờ")
        Integer maxPairingWindowHours,

        Boolean isActive
) {
}
