package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.CreateDataSubjectRequest;
import com.fas.api.dto.request.UpdateDataSubjectRequest;
import com.fas.api.dto.response.DataSubjectRequestResponse;
import com.fas.data.enums.DataSubjectRequestStatus;
import com.fas.data.enums.DataSubjectRequestType;
import com.fas.security.CurrentUserService;
import com.fas.service.DataSubjectRequestService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableDefault;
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

/**
 * REST Controller Tiếp nhận & Xử lý Yêu cầu Quyền Chủ thể Dữ liệu Cá nhân
 * (APD-BE-024, API-BE-042, FR-BE-022, DATA-BE-024, ADR-0007).
 */
@RestController
@RequestMapping("/api/v1")
public class DataSubjectRequestController {

    private final DataSubjectRequestService dataSubjectRequestService;
    private final CurrentUserService currentUserService;

    public DataSubjectRequestController(
            DataSubjectRequestService dataSubjectRequestService,
            CurrentUserService currentUserService) {
        this.dataSubjectRequestService = dataSubjectRequestService;
        this.currentUserService = currentUserService;
    }

    @PostMapping("/employee/data-requests")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("isAuthenticated()")
    public DataSubjectRequestResponse createRequest(
            @Valid @RequestBody CreateDataSubjectRequest request,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return dataSubjectRequestService.createRequest(userId, request);
    }

    @GetMapping("/employee/data-requests")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public PageResponse<DataSubjectRequestResponse> getMyRequests(
            @PageableDefault(size = 20) Pageable pageable,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        Page<DataSubjectRequestResponse> requests = dataSubjectRequestService.getRequestsByUser(userId, pageable);
        return PageResponse.from(requests);
    }

    @Deprecated(forRemoval = true)
    @GetMapping("/employee/data-requests/{id}")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("isAuthenticated()")
    public DataSubjectRequestResponse getMyRequestDetail(
            @PathVariable("id") Long id,
            Principal principal) {
        Long userId = currentUserService.getCurrentUserId(principal);
        return dataSubjectRequestService.getRequestByIdForUser(id, userId);
    }

    @GetMapping("/dpo/data-requests")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('DPO', 'ADMIN')")
    public PageResponse<DataSubjectRequestResponse> getDpoRequests(
            @RequestParam(name = "status", required = false) DataSubjectRequestStatus status,
            @RequestParam(name = "requestType", required = false) DataSubjectRequestType requestType,
            @RequestParam(name = "overdueOnly", required = false) Boolean overdueOnly,
            @PageableDefault(size = 20) Pageable pageable) {
        Page<DataSubjectRequestResponse> requests = (requestType == null && !Boolean.TRUE.equals(overdueOnly))
                ? dataSubjectRequestService.getAllRequests(status, pageable)
                : dataSubjectRequestService.getAllRequests(status, requestType, overdueOnly, pageable);
        return PageResponse.from(requests);
    }

    /**
     * Cán bộ DPO cập nhật trạng thái xử lý và gửi phản hồi cho yêu cầu (độc quyền DPO - ADR-0007).
     */
    @PatchMapping("/dpo/data-requests/{id}")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasRole('DPO')")
    public DataSubjectRequestResponse updateRequestStatus(
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateDataSubjectRequest request,
            Principal principal) {
        Long dpoUserId = currentUserService.getCurrentUserId(principal);
        return dataSubjectRequestService.updateRequestStatus(id, dpoUserId, request);
    }
}
