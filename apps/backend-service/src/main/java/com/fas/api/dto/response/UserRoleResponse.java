package com.fas.api.dto.response;

import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * Phản hồi sau khi cập nhật vai trò người dùng ({@code PATCH /api/v1/admin/users/{id}/role}).
 */
public record UserRoleResponse(
        Long userId,
        String employeeCode,
        String fullName,
        String email,
        Long siteId,
        List<Long> allowedSiteIds,
        Long departmentId,
        Role role,
        EmploymentStatus employmentStatus,
        BiometricStatus biometricStatus,
        LocalDate terminatedDate,
        OffsetDateTime pinLockedUntil
) {

    public UserRoleResponse(
            Long userId,
            String employeeCode,
            String fullName,
            String email,
            Role role) {
        this(userId, employeeCode, fullName, email, null, List.of(), null, role,
                EmploymentStatus.ACTIVE, BiometricStatus.NOT_CONSENTED, null, null);
    }

    @JsonProperty("id")
    public Long id() {
        return userId;
    }

    public static UserRoleResponse fromEntity(User user) {
        Long siteId = user.getSite() != null ? user.getSite().getId() : null;
        List<Long> allowedSiteIds = user.getAllowedSites() != null
                ? user.getAllowedSites().stream()
                .map(Site::getId)
                .filter(id -> id != null)
                .sorted()
                .toList()
                : List.of();
        Long departmentId = user.getDepartmentRef() != null ? user.getDepartmentRef().getId() : null;
        EmploymentStatus employmentStatus = user.getEmploymentStatus() != null
                ? user.getEmploymentStatus()
                : EmploymentStatus.ACTIVE;
        BiometricStatus biometricStatus = user.getBiometricStatus() != null
                ? user.getBiometricStatus()
                : BiometricStatus.NOT_CONSENTED;
        OffsetDateTime pinLockedUntil = user.getPinLockedUntil() != null
                ? OffsetDateTime.ofInstant(user.getPinLockedUntil(), ZoneId.of("Asia/Ho_Chi_Minh"))
                : null;

        return new UserRoleResponse(
                user.getId(),
                user.getEmployeeCode(),
                user.getFullName(),
                user.getEmail(),
                siteId,
                allowedSiteIds,
                departmentId,
                user.getRole(),
                employmentStatus,
                biometricStatus,
                user.getTerminatedDate(),
                pinLockedUntil
        );
    }
}
