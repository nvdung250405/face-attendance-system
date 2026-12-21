package com.fas.api.dto.request;

import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

/**
 * Điều kiện tra cứu và phân trang danh sách nhân sự của HR/Quản trị
 * ({@code GET /api/v1/admin/employees} - APD-BE-002, FR-19).
 * Các trường {@code null} nghĩa là không áp dụng bộ lọc tương ứng.
 *
 * @param page             chỉ số trang (bắt đầu từ 0)
 * @param size             số lượng bản ghi trên một trang (tối đa 100)
 * @param siteId           mã định danh cơ sở cần lọc
 * @param departmentId     mã định danh phòng ban cần lọc
 * @param employmentStatus trạng thái công tác độc lập cần lọc
 * @param biometricStatus  trạng thái sinh trắc học độc lập cần lọc
 * @param role             vai trò phân quyền cần lọc
 * @param search           từ khóa tìm kiếm theo tên, mã nhân viên hoặc email
 * @param status           trạng thái hồ sơ nhân sự cũ (tương thích ngược)
 * @param department       tên phòng ban cũ (tương thích ngược)
 * @param keyword          từ khóa tìm kiếm cũ (tương thích ngược)
 */
public record EmployeeSearchCriteria(
        @Min(value = 0, message = "page phải lớn hơn hoặc bằng 0")
        Integer page,

        @Min(value = 1, message = "size phải nằm trong khoảng 1 đến 100")
        @Max(value = 100, message = "size phải nằm trong khoảng 1 đến 100")
        Integer size,

        Long siteId,

        Long departmentId,

        EmploymentStatus employmentStatus,

        BiometricStatus biometricStatus,

        Role role,

        @Size(max = 128, message = "search không được vượt quá 128 ký tự")
        String search,

        EmployeeStatus status,

        @Size(max = 64, message = "department không được vượt quá 64 ký tự")
        String department,

        @Size(max = 128, message = "keyword không được vượt quá 128 ký tự")
        String keyword) {

    public EmployeeSearchCriteria(
            Integer page,
            Integer size,
            EmployeeStatus status,
            String department,
            String keyword) {
        this(page, size, null, null, null, null, null, null, status, department, keyword);
    }
}
