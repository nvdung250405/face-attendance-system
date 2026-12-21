package com.fas.api.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Yêu cầu cập nhật thông tin hồ sơ nhân sự
 * ({@code PUT /api/v1/admin/employees/{id}}).
 *
 * @param fullName       họ tên mới của nhân viên
 * @param email          email mới của nhân viên
 * @param siteId         mã cơ sở làm việc chính mới
 * @param allowedSiteIds danh sách cơ sở bổ sung được phép chấm công
 * @param departmentId   mã phòng ban mới
 */
public record UpdateEmployeeRequest(
        @Size(max = 128, message = "Họ tên không được vượt quá 128 ký tự")
        String fullName,

        @Email(message = "Định dạng email không hợp lệ")
        @Size(max = 128, message = "Email không được vượt quá 128 ký tự")
        String email,

        Long siteId,

        List<Long> allowedSiteIds,

        Long departmentId
) {
}
