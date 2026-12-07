package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.conflict.OfflineSyncConflictResponse;
import com.fas.api.dto.conflict.ResolveConflictRequest;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.security.CurrentUserService;
import com.fas.service.OfflineSyncConflictService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.security.Principal;

/**
 * REST Controller managing dead-letter queue offline sync conflicts ({@code offline_sync_conflicts}).
 */
@RestController
@RequestMapping("/api/v1/admin/offline-sync-conflicts")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class OfflineSyncConflictController {

    private final OfflineSyncConflictService conflictService;
    private final CurrentUserService currentUserService;

    public OfflineSyncConflictController(
            OfflineSyncConflictService conflictService,
            CurrentUserService currentUserService) {
        this.conflictService = conflictService;
        this.currentUserService = currentUserService;
    }

    /**
     * Lists offline sync conflicts filtered by {@code status}, {@code kioskId}, and {@code siteId}.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public PageResponse<OfflineSyncConflictResponse> listConflicts(
            @RequestParam(name = "status", required = false) OfflineSyncConflictStatus status,
            @RequestParam(name = "kioskId", required = false) String kioskId,
            @RequestParam(name = "siteId", required = false) Long siteId,
            @PageableDefault(size = 20, sort = "createdAt", direction = Sort.Direction.DESC) Pageable pageable) {
        return conflictService.listConflicts(status, kioskId, siteId, pageable);
    }

    /**
     * Resolves an open offline sync conflict ({@code RESOLVED_MANUAL} or {@code DISMISSED}).
     */
    @PostMapping("/{id}/resolve")
    @ResponseStatus(HttpStatus.OK)
    public OfflineSyncConflictResponse resolveConflict(
            @PathVariable("id") Long id,
            @Valid @RequestBody ResolveConflictRequest request,
            Principal principal) {
        Long actorUserId = currentUserService.getCurrentUserId(principal);
        return conflictService.resolveConflict(id, request, actorUserId);
    }
}
