package com.fas.api.dto.holiday;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;

/**
 * Request payload for creating or updating an official holiday.
 *
 * @param siteId      optional site identifier (null for company-wide holiday)
 * @param holidayDate calendar date of the holiday
 * @param name        holiday display name
 * @param isActive    whether the holiday is active (defaults to true)
 */
public record HolidayRequest(
        Long siteId,

        @NotNull(message = "Ngày lễ không được để trống")
        LocalDate holidayDate,

        @NotBlank(message = "Tên ngày lễ không được để trống")
        @Size(max = 120, message = "Tên ngày lễ không được vượt quá 120 ký tự")
        String name,

        Boolean isActive
) {
}
