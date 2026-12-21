package com.fas.api.controller;

import com.fas.api.dto.holiday.HolidayRequest;
import com.fas.api.dto.holiday.HolidayResponse;
import com.fas.service.HolidayService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * REST Controller managing global and site-specific holidays.
 */
@RestController
@RequestMapping("/api/v1/admin/holidays")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class HolidayController {

    private final HolidayService holidayService;

    public HolidayController(HolidayService holidayService) {
        this.holidayService = holidayService;
    }

    /**
     * Lists active holidays optionally filtered by year and site.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public List<HolidayResponse> listHolidays(
            @RequestParam(name = "year", required = false) Integer year,
            @RequestParam(name = "siteId", required = false) Long siteId) {
        return holidayService.listHolidays(year, siteId);
    }

    /**
     * Creates a new holiday.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public HolidayResponse createHoliday(@Valid @RequestBody HolidayRequest request) {
        return holidayService.createHoliday(request);
    }

    /**
     * Updates an existing holiday.
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public HolidayResponse updateHoliday(
            @PathVariable("id") Long id,
            @Valid @RequestBody HolidayRequest request) {
        return holidayService.updateHoliday(id, request);
    }

    /**
     * Deactivates an existing holiday.
     */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteHoliday(@PathVariable("id") Long id) {
        holidayService.deleteHoliday(id);
    }
}
