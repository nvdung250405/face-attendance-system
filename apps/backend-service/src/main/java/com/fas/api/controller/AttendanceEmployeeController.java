package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.attendance.AttendanceCalendarResponse;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.security.CurrentUserService;
import com.fas.service.EmployeeAttendanceQueryService;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.time.LocalDate;

/**
 * Self-service REST controller for authenticated employees to query personal attendance logs
 * and monthly attendance calendars.
 */
@Validated
@RestController
@RequestMapping("/api/v1/employee/attendance")
@PreAuthorize("isAuthenticated()")
public class AttendanceEmployeeController {

    private final EmployeeAttendanceQueryService employeeAttendanceQueryService;
    private final CurrentUserService currentUserService;

    public AttendanceEmployeeController(
            EmployeeAttendanceQueryService employeeAttendanceQueryService,
            CurrentUserService currentUserService) {
        this.employeeAttendanceQueryService = employeeAttendanceQueryService;
        this.currentUserService = currentUserService;
    }

    /**
     * Queries paginated personal attendance logs ({@code GET /api/v1/employee/attendance}).
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<AttendanceLogItem> listMyAttendance(
            @RequestParam(name = "fromDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(name = "toDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @PageableDefault(size = 20, sort = "punchTimestamp", direction = Sort.Direction.DESC) Pageable pageable,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        Page<AttendanceLogItem> page = employeeAttendanceQueryService
                .getPersonalAttendanceLogs(userId, fromDate, toDate, pageable);
        return PageResponse.from(page);
    }

    /**
     * Returns monthly attendance calendar ({@code GET /api/v1/employee/attendance/calendar})
     * with precedence {@code ON_LEAVE -> HOLIDAY -> REST_DAY -> ABSENT}.
     */
    @GetMapping("/calendar")
    @ResponseStatus(HttpStatus.OK)
    public AttendanceCalendarResponse getMyAttendanceCalendar(
            @RequestParam(name = "year") @Min(2020) @Max(2100) int year,
            @RequestParam(name = "month") @Min(1) @Max(12) int month,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return employeeAttendanceQueryService.getMonthlyAttendanceCalendar(userId, year, month);
    }

    /**
     * Legacy alias for paginated personal attendance logs ({@code GET /api/v1/employee/attendance/logs}).
     */
    @Deprecated(forRemoval = true)
    @GetMapping("/logs")
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<AttendanceLogItem> getPersonalAttendanceLogs(
            @RequestParam(name = "year", required = false) Integer year,
            @RequestParam(name = "month", required = false) Integer month,
            @PageableDefault(size = 20, sort = "punchTimestamp", direction = Sort.Direction.DESC) Pageable pageable,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        Page<AttendanceLogItem> page = employeeAttendanceQueryService
                .getPersonalAttendanceLogs(userId, year, month, pageable);
        return PageResponse.from(page);
    }
}
