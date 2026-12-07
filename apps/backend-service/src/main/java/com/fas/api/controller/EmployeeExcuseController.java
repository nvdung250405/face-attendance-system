package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.SubmitExcuseRequest;
import com.fas.api.dto.response.ExcuseRequestResponse;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.security.CurrentUserService;
import com.fas.service.ExcuseRequestService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * Self-service REST controller for employees to submit and list personal excuse requests.
 */
@RestController
@RequestMapping("/api/v1/employee/excuse-requests")
@PreAuthorize("isAuthenticated()")
public class EmployeeExcuseController {

    private final ExcuseRequestService excuseRequestService;
    private final CurrentUserService currentUserService;

    public EmployeeExcuseController(ExcuseRequestService excuseRequestService, CurrentUserService currentUserService) {
        this.excuseRequestService = excuseRequestService;
        this.currentUserService = currentUserService;
    }

    /**
     * Submits a new {@code ADJUST_PUNCH} or {@code MISSING_PUNCH} excuse request.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ExcuseRequestResponse submitExcuseRequest(
            @Valid @RequestBody SubmitExcuseRequest request,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return excuseRequestService.submitExcuseRequest(userId, request);
    }

    /**
     * Lists the authenticated employee's excuse requests, optionally filtered by {@code status}.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<ExcuseRequestResponse> getMyExcuseRequests(
            @RequestParam(name = "status", required = false) ExcuseRequestStatus status,
            @PageableDefault(size = 20, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        Page<ExcuseRequestResponse> page = status != null
                ? excuseRequestService.getEmployeeExcuseRequests(userId, status, pageable)
                : excuseRequestService.getEmployeeExcuseRequests(userId, pageable);
        return PageResponse.from(page);
    }
}
