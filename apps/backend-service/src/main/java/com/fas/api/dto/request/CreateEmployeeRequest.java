package com.fas.api.dto.request;

import com.fas.data.enums.Role;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Yêu cầu khởi tạo hồ sơ nhân sự kèm tài khoản đăng nhập ban đầu
 * ({@code POST /api/v1/admin/employees}).
 *
 * @param employeeCode    mã định danh nhân viên duy nhất (tùy chọn nếu tự sinh)
 * @param fullName        họ và tên đầy đủ của nhân sự
 * @param email           địa chỉ email doanh nghiệp duy nhất
 * @param siteId          mã cơ sở làm việc chính
 * @param allowedSiteIds  danh sách cơ sở bổ sung được phép chấm công
 * @param departmentId    mã phòng ban tham chiếu
 * @param department      tên phòng ban (tương thích ngược)
 * @param role            vai trò phân quyền trong hệ thống (mặc định EMPLOYEE nếu null)
 * @param initialPassword mật khẩu khởi tạo ban đầu (tối thiểu 8 ký tự, tùy chọn)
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

        Long departmentId,

        @Size(max = 64, message = "Phòng ban không được vượt quá 64 ký tự")
        String department,

        Role role,

        @Size(min = 8, message = "Mật khẩu khởi tạo phải có tối thiểu 8 ký tự")
        String initialPassword
) {

    public CreateEmployeeRequest(
            String employeeCode,
            String fullName,
            String email,
            String department,
            Role role) {
        this(employeeCode, fullName, email, null, null, null, department, role, null);
    }
}
