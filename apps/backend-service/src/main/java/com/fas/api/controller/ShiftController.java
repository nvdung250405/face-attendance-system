package com.fas.api.controller;

import com.fas.api.dto.request.CreateShiftRequest;
import com.fas.api.dto.request.PatchShiftRequest;
import com.fas.api.dto.request.UpdateShiftRequest;
import com.fas.api.dto.response.ShiftResponse;
import com.fas.service.ShiftManagementService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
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
 * REST controller for managing shift definitions.
 */
@RestController
@RequestMapping("/api/v1/admin/shifts")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class ShiftController {

    private final ShiftManagementService shiftManagementService;

    public ShiftController(ShiftManagementService shiftManagementService) {
        this.shiftManagementService = shiftManagementService;
    }

    /**
     * Creates a new shift definition ({@code POST /api/v1/admin/shifts}).
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ShiftResponse createShift(@Valid @RequestBody CreateShiftRequest request) {
        return shiftManagementService.createShift(request);
    }

    /**
     * Replaces an existing shift definition ({@code PUT /api/v1/admin/shifts/{id}}).
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public ShiftResponse replaceShift(
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateShiftRequest request) {
        return shiftManagementService.replaceShift(id, request);
    }

    /**
     * Partially updates an existing shift definition ({@code PATCH /api/v1/admin/shifts/{id}}).
     */
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public ShiftResponse updateShift(
            @PathVariable("id") Long id,
            @Valid @RequestBody PatchShiftRequest request) {
        return shiftManagementService.patchShift(id, request);
    }

    /**
     * Lists shift definitions optionally filtered to active-only ({@code GET /api/v1/admin/shifts}).
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public List<ShiftResponse> getAllShifts(
            @RequestParam(name = "activeOnly", required = false) Boolean activeOnly) {
        return shiftManagementService.getAllShifts(activeOnly);
    }
}
