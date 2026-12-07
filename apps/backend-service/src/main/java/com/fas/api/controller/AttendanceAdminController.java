package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.attendance.AttendanceModificationHistoryResponse;
import com.fas.api.dto.attendance.CreateManualAttendanceRequest;
import com.fas.api.dto.attendance.DashboardSummaryResponse;
import com.fas.api.dto.request.AdjustAttendanceRequest;
import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.api.dto.request.EmployeeSearchCriteria;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.dto.response.AttendanceStatsResponse;
import com.fas.api.dto.response.EmployeeItem;
import com.fas.security.CurrentUserService;
import com.fas.service.AccountManagementService;
import com.fas.service.AttendanceService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;

/**
 * REST Controller for HR/Admin attendance management, live dashboard summary,
 * manual attendance entry, adjustment, and modification history.
 */
@RestController
@RequestMapping("/api/v1/admin")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class AttendanceAdminController {

    private final AttendanceService attendanceService;
    private final AccountManagementService accountManagementService;
    private final CurrentUserService currentUserService;

    @Autowired
    public AttendanceAdminController(
            AttendanceService attendanceService,
            AccountManagementService accountManagementService,
            CurrentUserService currentUserService) {
        this.attendanceService = attendanceService;
        this.accountManagementService = accountManagementService;
        this.currentUserService = currentUserService;
    }

    public AttendanceAdminController(
            AttendanceService attendanceService,
            AccountManagementService accountManagementService) {
        this(attendanceService, accountManagementService, null);
    }

    /**
     * Live attendance dashboard KPI summary ({@code GET /api/v1/admin/dashboard/summary}).
     */
    @GetMapping("/dashboard/summary")
    @ResponseStatus(HttpStatus.OK)
    public DashboardSummaryResponse getDashboardSummary(
            @RequestParam(value = "date", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam(value = "siteId", required = false) Long siteId,
            @RequestParam(value = "departmentId", required = false) Long departmentId) {
        return attendanceService.getDashboardSummary(date, siteId, departmentId);
    }

    /**
     * Queries paged company-wide attendance logs ({@code GET /api/v1/admin/attendance}).
     */
    @GetMapping("/attendance")
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<AttendanceLogItem> getAttendanceLogs(
            @Valid @ModelAttribute AttendanceSearchCriteria criteria,
            @PageableDefault(size = 20, sort = "punchTimestamp", direction = Sort.Direction.DESC) Pageable pageable) {
        return attendanceService.queryAttendanceLogs(criteria, pageable);
    }

    /**
     * Creates a manual HR attendance log ({@code POST /api/v1/admin/attendance}).
     */
    @PostMapping("/attendance")
    @ResponseStatus(HttpStatus.CREATED)
    public AttendanceLogItem createManualAttendance(
            @Valid @RequestBody CreateManualAttendanceRequest request,
            Principal principal) {
        Long actorUserId = resolveActorUserIdIfPresent(principal);
        return attendanceService.createManualAttendance(request, actorUserId);
    }

    /**
     * Legacy KPI stats endpoint ({@code GET /api/v1/admin/attendance/stats}).
     */
    @Deprecated(forRemoval = true)
    @GetMapping("/attendance/stats")
    @ResponseStatus(HttpStatus.OK)
    public AttendanceStatsResponse getAttendanceStats(
            @RequestParam(value = "date", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return attendanceService.getAttendanceStats(date);
    }

    /**
     * Adjusts an attendance log ({@code PATCH /api/v1/admin/attendance/{id}}).
     */
    @PatchMapping("/attendance/{id}")
    @ResponseStatus(HttpStatus.OK)
    public AttendanceLogItem adjustAttendance(
            @PathVariable("id") Long id,
            @Valid @RequestBody AdjustAttendanceRequest request,
            Principal principal) {
        Long actorUserId = resolveActorUserIdIfPresent(principal);
        return actorUserId != null
                ? attendanceService.adjustAttendanceLog(id, request, actorUserId)
                : attendanceService.adjustAttendanceLog(id, request);
    }

    /**
     * Returns immutable modification history for an attendance log ({@code GET /api/v1/admin/attendance/{id}/history}).
     */
    @GetMapping("/attendance/{id}/history")
    @ResponseStatus(HttpStatus.OK)
    public List<AttendanceModificationHistoryResponse> getAttendanceHistory(
            @PathVariable("id") Long id) {
        return attendanceService.getAttendanceModificationHistory(id);
    }

    /**
     * Lists employees with filters and pagination ({@code GET /api/v1/admin/employees}).
     */
    @GetMapping("/employees")
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<EmployeeItem> getEmployees(
            @Valid @ModelAttribute EmployeeSearchCriteria criteria,
            @PageableDefault(size = 20, sort = "id", direction = Sort.Direction.ASC) Pageable pageable) {
        return accountManagementService.getEmployees(criteria, pageable);
    }

    private Long resolveActorUserIdIfPresent(Principal principal) {
        if (currentUserService == null) {
            return null;
        }
        if (principal != null) {
            return currentUserService.getCurrentUserId(principal);
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.isAuthenticated() && !(auth instanceof AnonymousAuthenticationToken)) {
            return currentUserService.getCurrentUserId(null);
        }
        return null;
    }
}
