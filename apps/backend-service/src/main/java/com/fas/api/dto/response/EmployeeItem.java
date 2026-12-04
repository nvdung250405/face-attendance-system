package com.fas.api.dto.response;

import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Hồ sơ nhân sự trong danh sách và chi tiết quản lý nhân sự của HR/Quản trị
 * ({@code GET /api/v1/admin/employees}, {@code GET /api/v1/admin/employees/{id}}).
 */
public record EmployeeItem(
        Long id,
        String employeeCode,
        String fullName,
        String email,
        Long siteId,
        List<Long> allowedSiteIds,
        Long departmentId,
        String department,
        Role role,
        EmployeeStatus status,
        EmploymentStatus employmentStatus,
        BiometricStatus biometricStatus,
        LocalDate terminatedDate,
        OffsetDateTime pinLockedUntil,
        boolean hasBiometric,
        boolean hasPin,
        OffsetDateTime createdAt) {

    public EmployeeItem(
            Long id,
            String employeeCode,
            String fullName,
            String email,
            String department,
            Role role,
            EmployeeStatus status,
            boolean hasBiometric,
            boolean hasPin,
            OffsetDateTime createdAt) {
        this(id, employeeCode, fullName, email, null, List.of(), null, department,
                role, status, toEmploymentStatus(status), BiometricStatus.NOT_CONSENTED,
                null, null, hasBiometric, hasPin, createdAt);
    }

    private static EmploymentStatus toEmploymentStatus(EmployeeStatus status) {
        if (status == EmployeeStatus.SUSPENDED) {
            return EmploymentStatus.SUSPENDED;
        }
        if (status == EmployeeStatus.TERMINATED) {
            return EmploymentStatus.TERMINATED;
        }
        return EmploymentStatus.ACTIVE;
    }
}
