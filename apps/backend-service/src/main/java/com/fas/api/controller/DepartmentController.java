package com.fas.api.controller;

import com.fas.api.dto.department.DepartmentPatchRequest;
import com.fas.api.dto.department.DepartmentRequest;
import com.fas.api.dto.department.DepartmentResponse;
import com.fas.service.DepartmentService;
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
 * REST Controller managing organizational departments.
 */
@RestController
@RequestMapping("/api/v1/admin/departments")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class DepartmentController {

    private final DepartmentService departmentService;

    public DepartmentController(DepartmentService departmentService) {
        this.departmentService = departmentService;
    }

    /**
     * Lists departments with optional site and active filters.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public List<DepartmentResponse> listDepartments(
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "activeOnly", required = false) Boolean activeOnly) {
        return departmentService.listDepartments(siteId, activeOnly);
    }

    /**
     * Creates a new department.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public DepartmentResponse createDepartment(@Valid @RequestBody DepartmentRequest request) {
        return departmentService.createDepartment(request);
    }

    /**
     * Replaces an existing department.
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public DepartmentResponse updateDepartment(
            @PathVariable("id") Long id,
            @Valid @RequestBody DepartmentRequest request) {
        return departmentService.updateDepartment(id, request);
    }

    /**
     * Partially updates a department.
     */
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public DepartmentResponse patchDepartment(
            @PathVariable("id") Long id,
            @Valid @RequestBody DepartmentPatchRequest request) {
        return departmentService.patchDepartment(id, request);
    }
}
