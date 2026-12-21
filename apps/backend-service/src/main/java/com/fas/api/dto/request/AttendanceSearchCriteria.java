package com.fas.api.dto.request;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Search and pagination criteria for admin attendance log queries.
 */
public record AttendanceSearchCriteria(
        @Min(value = 0, message = "page phải lớn hơn hoặc bằng 0")
        Integer page,

        @Min(value = 1, message = "size phải nằm trong khoảng 1 đến 100")
        @Max(value = 100, message = "size phải nằm trong khoảng 1 đến 100")
        Integer size,

        LocalDate fromDate,

        LocalDate toDate,

        @Size(max = 64, message = "department không được vượt quá 64 ký tự")
        String department,

        AttendanceStatus status,

        @Size(max = 128, message = "keyword không được vượt quá 128 ký tự")
        String keyword,

        Long siteId,

        Long departmentId,

        Long userId,

        CaptureSource captureSource) {

    public AttendanceSearchCriteria(
            Integer page,
            Integer size,
            LocalDate fromDate,
            LocalDate toDate,
            String department,
            AttendanceStatus status,
            String keyword) {
        this(page, size, fromDate, toDate, department, status, keyword, null, null, null, null);
    }
}
