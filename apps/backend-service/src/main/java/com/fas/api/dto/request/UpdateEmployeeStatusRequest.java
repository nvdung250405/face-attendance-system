package com.fas.api.dto.request;

import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Yêu cầu cập nhật trạng thái công tác của nhân sự
 * ({@code PATCH /api/v1/admin/employees/{id}/status}).
 *
 * @param employmentStatus trạng thái công tác độc lập mới (ACTIVE, SUSPENDED, TERMINATED)
 * @param terminatedDate   ngày thôi việc khi chuyển TERMINATED
 * @param reason           lý do thay đổi trạng thái (phục vụ nhật ký kiểm toán)
 */
public record UpdateEmployeeStatusRequest(
        @NotNull(message = "Trạng thái công tác không được để trống")
        EmploymentStatus employmentStatus,

        LocalDate terminatedDate,

        @Size(max = 500, message = "Lý do không được vượt quá 500 ký tự")
        String reason
) {

    /**
     * Resolves the requested employment status.
     */
    @JsonIgnore
    public EmploymentStatus resolvedEmploymentStatus() {
        return employmentStatus;
    }

    /**
     * Resolves the legacy {@link EmployeeStatus} representation for synchronization.
     */
    @JsonIgnore
    public EmployeeStatus resolvedLegacyStatus() {
        if (employmentStatus == null) {
            return null;
        }
        return switch (employmentStatus) {
            case ACTIVE -> EmployeeStatus.ACTIVE;
            case SUSPENDED -> EmployeeStatus.SUSPENDED;
            case TERMINATED -> EmployeeStatus.TERMINATED;
        };
    }
}
