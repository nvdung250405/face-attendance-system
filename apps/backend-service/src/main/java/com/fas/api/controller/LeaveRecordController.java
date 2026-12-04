package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.leave.CancelLeaveRecordRequest;
import com.fas.api.dto.leave.CreateLeaveRecordRequest;
import com.fas.api.dto.leave.LeaveRecordResponse;
import com.fas.security.CurrentUserService;
import com.fas.service.LeaveRecordService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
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

/**
 * REST Controller managing employee leave records with No Self-Approval enforcement.
 */
@RestController
@RequestMapping("/api/v1/admin/leave-records")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class LeaveRecordController {

    private final LeaveRecordService leaveRecordService;
    private final CurrentUserService currentUserService;

    public LeaveRecordController(
            LeaveRecordService leaveRecordService,
            CurrentUserService currentUserService) {
        this.leaveRecordService = leaveRecordService;
        this.currentUserService = currentUserService;
    }

    /**
     * Lists leave records with optional filters and pagination.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<LeaveRecordResponse> listLeaveRecords(
            @RequestParam(name = "userId", required = false) Long userId,
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "fromDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(name = "toDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @PageableDefault(size = 20) Pageable pageable) {
        return leaveRecordService.listLeaveRecords(userId, siteId, fromDate, toDate, pageable);
    }

    /**
     * Records a leave entry for another employee.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public LeaveRecordResponse createLeaveRecord(
            @Valid @RequestBody CreateLeaveRecordRequest request,
            Principal principal) {
        Long actorUserId = currentUserService.getCurrentUserId(principal);
        return leaveRecordService.createLeaveRecord(request, actorUserId);
    }

    /**
     * Cancels an active leave record for another employee.
     */
    @PatchMapping("/{id}/cancel")
    @ResponseStatus(HttpStatus.OK)
    public LeaveRecordResponse cancelLeaveRecord(
            @PathVariable("id") Long id,
            @Valid @RequestBody(required = false) CancelLeaveRecordRequest request,
            Principal principal) {
        Long actorUserId = currentUserService.getCurrentUserId(principal);
        return leaveRecordService.cancelLeaveRecord(id, request, actorUserId);
    }
}
