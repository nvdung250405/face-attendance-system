package com.fas.api.dto.request;

import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Yêu cầu cập nhật trạng thái công tác của nhân sự
 * ({@code PATCH /api/v1/admin/employees/{id}/status}).
 *
 * @param employmentStatus trạng thái công tác độc lập mới (ACTIVE, SUSPENDED, TERMINATED)
 * @param status           trạng thái kế thừa tương thích ngược
 * @param terminatedDate   ngày thôi việc khi chuyển TERMINATED
 * @param reason           lý do thay đổi trạng thái (phục vụ nhật ký kiểm toán)
 */
public record UpdateEmployeeStatusRequest(
        EmploymentStatus employmentStatus,

        EmployeeStatus status,

        LocalDate terminatedDate,

        @Size(max = 500, message = "Lý do không được vượt quá 500 ký tự")
        String reason
) {

    @AssertTrue(message = "Trạng thái công tác không được để trống")
    @JsonIgnore
    public boolean isStatusProvided() {
        return employmentStatus != null || status != null;
    }

    public UpdateEmployeeStatusRequest(EmployeeStatus status, String reason) {
        this(toEmploymentStatus(status), status, null, reason);
    }

    public UpdateEmployeeStatusRequest(EmploymentStatus employmentStatus, LocalDate terminatedDate, String reason) {
        this(employmentStatus, toLegacyStatus(employmentStatus), terminatedDate, reason);
    }

    /**
     * Resolves the requested employment status from either {@code employmentStatus} or legacy {@code status}.
     */
    public EmploymentStatus resolvedEmploymentStatus() {
        if (employmentStatus != null) {
            return employmentStatus;
        }
        return toEmploymentStatus(status);
    }

    /**
     * Resolves the legacy {@link EmployeeStatus} representation for validation/synchronization.
     */
    public EmployeeStatus resolvedLegacyStatus() {
        if (status != null) {
            return status;
        }
        return toLegacyStatus(employmentStatus);
    }

    private static EmploymentStatus toEmploymentStatus(EmployeeStatus status) {
        if (status == null) {
            return null;
        }
        return switch (status) {
            case ACTIVE -> EmploymentStatus.ACTIVE;
            case SUSPENDED -> EmploymentStatus.SUSPENDED;
            case TERMINATED -> EmploymentStatus.TERMINATED;
            case PENDING_CONSENT -> null;
        };
    }

    private static EmployeeStatus toLegacyStatus(EmploymentStatus employmentStatus) {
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
