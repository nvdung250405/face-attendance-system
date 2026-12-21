package com.fas.api.dto.department;

import jakarta.validation.constraints.Size;

/**
 * Partial update payload for an organizational department.
 *
 * @param departmentName updated department name (optional)
 * @param siteId         updated site identifier (optional)
 * @param isActive       updated active flag (optional)
 */
public record DepartmentPatchRequest(
        @Size(max = 120, message = "Tên phòng ban không được vượt quá 120 ký tự")
        String departmentName,

        Long siteId,

        Boolean isActive
) {
}
