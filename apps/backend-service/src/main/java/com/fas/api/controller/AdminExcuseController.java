package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.ApproveExcuseRequest;
import com.fas.api.dto.request.DecideExcuseRequest;
import com.fas.api.dto.request.RejectExcuseRequest;
import com.fas.api.dto.response.ExcuseRequestResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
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
import org.springframework.util.StringUtils;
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
 * REST controller for HR/Admin review and decision of employee excuse requests.
 */
@RestController
@RequestMapping("/api/v1/admin/excuse-requests")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class AdminExcuseController {

    private final ExcuseRequestService excuseRequestService;
    private final CurrentUserService currentUserService;

    public AdminExcuseController(ExcuseRequestService excuseRequestService, CurrentUserService currentUserService) {
        this.excuseRequestService = excuseRequestService;
        this.currentUserService = currentUserService;
    }

    /**
     * Lists excuse requests optionally filtered by {@code status}, {@code siteId}, and {@code departmentId}.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<ExcuseRequestResponse> getExcuseRequests(
            @RequestParam(name = "status", required = false) ExcuseRequestStatus status,
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "departmentId", required = false) Long departmentId,
            @PageableDefault(size = 20, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable) {
        Page<ExcuseRequestResponse> page = (siteId != null || departmentId != null)
                ? excuseRequestService.getExcuseRequests(status, siteId, departmentId, pageable)
                : excuseRequestService.getExcuseRequests(status, pageable);
        return PageResponse.from(page);
    }

    /**
     * Retrieves a single excuse request by ID.
     */
    @Deprecated(forRemoval = true)
    @GetMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public ExcuseRequestResponse getExcuseRequestById(@PathVariable("id") Long id) {
        return excuseRequestService.getExcuseRequestById(id);
    }

    /**
     * Legacy PATCH decision endpoint delegating to approve or reject.
     */
    @Deprecated(forRemoval = true)
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public ExcuseRequestResponse decideExcuseRequest(
            @PathVariable("id") Long id,
            @Valid @RequestBody DecideExcuseRequest request,
            Principal principal) {
        Long decidedByUserId = currentUserService.getCurrentUserId(principal);

        if (request.status() == ExcuseRequestStatus.APPROVED) {
            ApproveExcuseRequest approveRequest = new ApproveExcuseRequest(request.reviewNote());
            return excuseRequestService.approveExcuseRequest(id, decidedByUserId, approveRequest);
        } else if (request.status() == ExcuseRequestStatus.REJECTED) {
            if (!StringUtils.hasText(request.rejectionReason())) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "Lý do từ chối không được để trống khi từ chối đơn");
            }
            RejectExcuseRequest rejectRequest = new RejectExcuseRequest(request.rejectionReason());
            return excuseRequestService.rejectExcuseRequest(id, decidedByUserId, rejectRequest);
        } else {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Trạng thái quyết định chỉ có thể là APPROVED hoặc REJECTED");
        }
    }

    /**
     * Approves an excuse request ({@code POST /api/v1/admin/excuse-requests/{id}/approve}).
     */
    @PostMapping("/{id}/approve")
    @ResponseStatus(HttpStatus.OK)
    public ExcuseRequestResponse approveExcuseRequest(
            @PathVariable("id") Long id,
            @Valid @RequestBody(required = false) ApproveExcuseRequest request,
            Principal principal) {
        Long decidedByUserId = currentUserService.getCurrentUserId(principal);
        ApproveExcuseRequest approveReq = request != null ? request : new ApproveExcuseRequest(null);
        return excuseRequestService.approveExcuseRequest(id, decidedByUserId, approveReq);
    }

    /**
     * Rejects an excuse request with mandatory rejection reason ({@code POST /api/v1/admin/excuse-requests/{id}/reject}).
     */
    @PostMapping("/{id}/reject")
    @ResponseStatus(HttpStatus.OK)
    public ExcuseRequestResponse rejectExcuseRequest(
            @PathVariable("id") Long id,
            @Valid @RequestBody RejectExcuseRequest request,
            Principal principal) {
        Long decidedByUserId = currentUserService.getCurrentUserId(principal);
        return excuseRequestService.rejectExcuseRequest(id, decidedByUserId, request);
    }
}
