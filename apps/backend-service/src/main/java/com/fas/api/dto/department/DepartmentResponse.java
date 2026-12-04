package com.fas.api.dto.department;

import com.fas.data.entity.Department;

/**
 * Response representation of an organizational department.
 *
 * @param id             department identifier
 * @param departmentCode unique department code
 * @param departmentName display name of the department
 * @param siteId         optional parent site identifier
 * @param isActive       whether the department is active
 */
public record DepartmentResponse(
        Long id,
        String departmentCode,
        String departmentName,
        Long siteId,
        Boolean isActive
) {

    /**
     * Maps a {@link Department} entity to a {@link DepartmentResponse} DTO.
     */
    public static DepartmentResponse fromEntity(Department department) {
        return new DepartmentResponse(
                department.getId(),
                department.getDepartmentCode(),
                department.getDepartmentName(),
                department.getSite() != null ? department.getSite().getId() : null,
                department.getIsActive()
        );
    }
}
