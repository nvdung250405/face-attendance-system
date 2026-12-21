package com.fas.api.dto.auth;

import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * Authenticated user profile matching OpenAPI {@code UserProfile} schema.
 *
 * @param id               user identifier
 * @param employeeCode     unique employee code
 * @param fullName         full display name
 * @param email            corporate email
 * @param siteId           primary physical site identifier
 * @param allowedSiteIds   additional allowed site identifiers
 * @param departmentId     organizational department identifier
 * @param role             assigned RBAC role
 * @param employmentStatus independent employment lifecycle status
 * @param biometricStatus  independent biometric enrollment lifecycle status
 * @param terminatedDate   termination date when terminated
 * @param pinLockedUntil   PIN lockout expiry timestamp if locked
 */
public record UserProfile(
        Long id,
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

    /**
     * Maps a {@link User} entity to a {@link UserProfile} DTO.
     */
    public static UserProfile fromEntity(User user) {
        Long siteId = user.getSite() != null ? user.getSite().getId() : null;
        List<Long> allowedSiteIds = user.getAllowedSites() != null
                ? user.getAllowedSites().stream()
                .map(Site::getId)
                .filter(id -> id != null)
                .sorted()
                .toList()
                : List.of();
        Long departmentId = user.getDepartmentRef() != null ? user.getDepartmentRef().getId() : null;
        EmploymentStatus employmentStatus = resolveEmploymentStatus(user);
        BiometricStatus biometricStatus = user.getBiometricStatus() != null
                ? user.getBiometricStatus()
                : BiometricStatus.NOT_CONSENTED;
        OffsetDateTime pinLockedUntil = user.getPinLockedUntil() != null
                ? OffsetDateTime.ofInstant(user.getPinLockedUntil(), ZoneId.of("Asia/Ho_Chi_Minh"))
                : null;

        return new UserProfile(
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

    private static EmploymentStatus resolveEmploymentStatus(User user) {
        if (user.getStatus() == EmployeeStatus.TERMINATED) {
            return EmploymentStatus.TERMINATED;
        }
        if (user.getStatus() == EmployeeStatus.SUSPENDED) {
            return EmploymentStatus.SUSPENDED;
        }
        if (user.getEmploymentStatus() != null) {
            return user.getEmploymentStatus();
        }
        return EmploymentStatus.ACTIVE;
    }
}
