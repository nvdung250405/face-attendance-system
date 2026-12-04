package com.fas.api.dto.department;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request payload for creating or replacing an organizational department.
 *
 * @param departmentCode unique department code
 * @param departmentName display name of the department
 * @param siteId         optional parent site identifier
 * @param isActive       whether the department is active (defaults to true)
 */
public record DepartmentRequest(
        @NotBlank(message = "Mã phòng ban không được để trống")
        @Size(max = 32, message = "Mã phòng ban không được vượt quá 32 ký tự")
        String departmentCode,

        @NotBlank(message = "Tên phòng ban không được để trống")
        @Size(max = 120, message = "Tên phòng ban không được vượt quá 120 ký tự")
        String departmentName,

        Long siteId,

        Boolean isActive
) {
}
