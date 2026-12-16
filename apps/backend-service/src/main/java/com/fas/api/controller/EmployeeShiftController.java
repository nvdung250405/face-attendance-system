package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.AssignShiftRequest;
import com.fas.api.dto.request.BatchAssignShiftRequest;
import com.fas.api.dto.request.UpdateEmployeeShiftRequest;
import com.fas.api.dto.response.EmployeeShiftResponse;
import com.fas.service.ShiftManagementService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/**
 * REST controller for employee shift assignments.
 */
@RestController
@RequestMapping("/api/v1/admin/employee-shifts")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class EmployeeShiftController {

    private final ShiftManagementService shiftManagementService;

    public EmployeeShiftController(ShiftManagementService shiftManagementService) {
        this.shiftManagementService = shiftManagementService;
    }

    /**
     * Assigns a shift to a single employee ({@code POST /api/v1/admin/employee-shifts}).
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public EmployeeShiftResponse assignShift(@Valid @RequestBody AssignShiftRequest request) {
        return shiftManagementService.assignShift(request);
    }

    /**
     * Atomically assigns a shift to a batch of employees ({@code POST /api/v1/admin/employee-shifts/batch}).
     */
    @PostMapping("/batch")
    @ResponseStatus(HttpStatus.CREATED)
    public List<EmployeeShiftResponse> assignShiftBatch(
            @Valid @RequestBody BatchAssignShiftRequest request) {
        return shiftManagementService.assignShiftBatchAtomic(request);
    }

    /**
     * Updates the end date ({@code effectiveTo}) of an employee shift assignment
     * ({@code PATCH /api/v1/admin/employee-shifts/{id}}).
     */
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public EmployeeShiftResponse updateEmployeeShift(
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateEmployeeShiftRequest request) {
        return shiftManagementService.updateEmployeeShift(id, request);
    }

    /**
     * Deletes an employee shift assignment ({@code DELETE /api/v1/admin/employee-shifts/{id}}).
     */
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unassignShift(@PathVariable("id") Long id) {
        shiftManagementService.unassignShift(id);
    }

    /**
     * Lists paginated employee shift assignments ({@code GET /api/v1/admin/employee-shifts}).
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<EmployeeShiftResponse> getEmployeeShifts(
            @RequestParam(name = "userId", required = false) Long userId,
            @RequestParam(name = "shiftId", required = false) Long shiftId,
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "fromDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(name = "toDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @PageableDefault(size = 20) Pageable pageable) {
        return shiftManagementService.getEmployeeShifts(userId, shiftId, siteId, fromDate, toDate, pageable);
    }
}
