package com.fas.api.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Yêu cầu khởi tạo hồ sơ nhân sự kèm tài khoản đăng nhập ban đầu
 * ({@code POST /api/v1/admin/employees}).
 *
 * @param employeeCode   mã định danh nhân viên duy nhất (tùy chọn nếu tự sinh)
 * @param fullName       họ và tên đầy đủ của nhân sự
 * @param email          địa chỉ email doanh nghiệp duy nhất
 * @param siteId         mã cơ sở làm việc chính
 * @param allowedSiteIds danh sách cơ sở bổ sung được phép chấm công
 * @param departmentId   mã phòng ban tham chiếu
 */
public record CreateEmployeeRequest(
        @Size(max = 32, message = "Mã nhân viên không được vượt quá 32 ký tự")
        String employeeCode,

        @NotBlank(message = "Họ tên nhân viên không được để trống")
        @Size(max = 128, message = "Họ tên không được vượt quá 128 ký tự")
        String fullName,

        @NotBlank(message = "Email không được để trống")
        @Email(message = "Định dạng email không hợp lệ")
        @Size(max = 128, message = "Email không được vượt quá 128 ký tự")
        String email,

        Long siteId,

        List<Long> allowedSiteIds,

        Long departmentId
) {
}
