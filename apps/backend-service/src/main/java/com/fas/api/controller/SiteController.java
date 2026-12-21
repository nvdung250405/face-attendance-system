package com.fas.api.controller;

import com.fas.api.dto.site.SitePatchRequest;
import com.fas.api.dto.site.SiteRequest;
import com.fas.api.dto.site.SiteResponse;
import com.fas.service.SiteService;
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
 * REST Controller managing physical sites and timezone boundaries.
 */
@RestController
@RequestMapping("/api/v1/admin/sites")
public class SiteController {

    private final SiteService siteService;

    public SiteController(SiteService siteService) {
        this.siteService = siteService;
    }

    /**
     * Lists physical sites, optionally filtered by active status.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
    public List<SiteResponse> listSites(
            @RequestParam(name = "activeOnly", required = false) Boolean activeOnly) {
        return siteService.listSites(activeOnly);
    }

    /**
     * Creates a new physical site (ADMIN only).
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('ADMIN')")
    public SiteResponse createSite(@Valid @RequestBody SiteRequest request) {
        return siteService.createSite(request);
    }

    /**
     * Replaces an existing physical site (ADMIN only).
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasRole('ADMIN')")
    public SiteResponse updateSite(
            @PathVariable("id") Long id,
            @Valid @RequestBody SiteRequest request) {
        return siteService.updateSite(id, request);
    }

    /**
     * Partially updates a physical site (ADMIN only).
     */
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    @PreAuthorize("hasRole('ADMIN')")
    public SiteResponse patchSite(
            @PathVariable("id") Long id,
            @Valid @RequestBody SitePatchRequest request) {
        return siteService.patchSite(id, request);
    }
}
