package com.fas.api.dto.holiday;

import com.fas.data.entity.Holiday;

import java.time.LocalDate;

/**
 * Response representation of an official holiday.
 *
 * @param id          holiday identifier
 * @param siteId      optional site identifier (null when global)
 * @param holidayDate calendar date of the holiday
 * @param name        holiday display name
 * @param isActive    whether the holiday is active
 */
public record HolidayResponse(
        Long id,
        Long siteId,
        LocalDate holidayDate,
        String name,
        Boolean isActive
) {

    /**
     * Maps a {@link Holiday} entity to a {@link HolidayResponse} DTO.
     */
    public static HolidayResponse fromEntity(Holiday holiday) {
        return new HolidayResponse(
                holiday.getId(),
                holiday.getSite() != null ? holiday.getSite().getId() : null,
                holiday.getHolidayDate(),
                holiday.getName(),
                holiday.getIsActive()
        );
    }
}
