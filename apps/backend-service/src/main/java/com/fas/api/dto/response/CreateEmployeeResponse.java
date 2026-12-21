package com.fas.api.dto.response;

import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Phản hồi khởi tạo hồ sơ nhân sự ({@code POST /api/v1/admin/employees}).
 *
 * @param employeeId        mã định danh nhân viên
 * @param employeeCode      mã nhân viên
 * @param fullName          họ tên nhân viên
 * @param email             email doanh nghiệp
 * @param siteId            cơ sở chính
 * @param allowedSiteIds    danh sách cơ sở bổ sung
 * @param departmentId      mã phòng ban
 * @param role              vai trò phân quyền
 * @param status            trạng thái hồ sơ (ACTIVE)
 * @param employmentStatus  trạng thái công tác độc lập (ACTIVE)
 * @param biometricStatus   trạng thái sinh trắc độc lập (NOT_CONSENTED)
 * @param terminatedDate    ngày thôi việc (nếu có)
 * @param pinLockedUntil    mốc mở khóa mã PIN (nếu đang khóa)
 * @param department        tên phòng ban công tác
 * @param temporaryPassword mật khẩu tạm nếu được hệ thống tự sinh
 * @param createdAt         mốc thời gian tạo hồ sơ
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record CreateEmployeeResponse(
        Long employeeId,
        String employeeCode,
        String fullName,
        String email,
        Long siteId,
        List<Long> allowedSiteIds,
        Long departmentId,
        Role role,
        EmployeeStatus status,
        EmploymentStatus employmentStatus,
        BiometricStatus biometricStatus,
        LocalDate terminatedDate,
        OffsetDateTime pinLockedUntil,
        String department,
        String temporaryPassword,
        OffsetDateTime createdAt
) {

    public CreateEmployeeResponse(
            Long employeeId,
            String employeeCode,
            String fullName,
            String email,
            Long siteId,
            List<Long> allowedSiteIds,
            Long departmentId,
            Role role,
            EmployeeStatus status,
            EmploymentStatus employmentStatus,
            BiometricStatus biometricStatus,
            String department,
            String temporaryPassword,
            OffsetDateTime createdAt) {
        this(employeeId, employeeCode, fullName, email, siteId, allowedSiteIds, departmentId,
                role, status, employmentStatus, biometricStatus, null, null,
                department, temporaryPassword, createdAt);
    }

    public CreateEmployeeResponse(
            Long employeeId,
            String employeeCode,
            String fullName,
            String email,
            Role role,
            EmployeeStatus status,
            String department,
            String temporaryPassword,
            OffsetDateTime createdAt) {
        this(employeeId, employeeCode, fullName, email, null, List.of(), null,
                role, status, EmploymentStatus.ACTIVE, BiometricStatus.NOT_CONSENTED,
                null, null, department, temporaryPassword, createdAt);
    }

    @JsonProperty("id")
    public Long id() {
        return employeeId;
    }
}
