package com.fas.api.dto.request;

import com.fas.data.enums.DataSubjectRequestType;
import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu gửi quyền về Dữ liệu Cá nhân (FR-BE-022, API-BE-042).
 */
public record CreateDataSubjectRequest(
        @NotNull(message = "Loại yêu cầu không được để trống (ACCESS, CORRECTION hoặc ERASURE)")
        DataSubjectRequestType requestType,

        @JsonAlias({"detail", "description"})
        @Size(max = 2000, message = "Chi tiết yêu cầu tối đa 2000 ký tự")
        String detail
) {
}
