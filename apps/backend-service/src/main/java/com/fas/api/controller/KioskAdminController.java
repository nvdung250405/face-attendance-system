package com.fas.api.controller;

import com.fas.api.dto.kiosk.KioskProvisionResponse;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.request.UpdateKioskRequest;
import com.fas.api.dto.response.KioskHealthResponse;
import com.fas.api.dto.response.KioskItemResponse;
import com.fas.data.enums.KioskStatus;
import com.fas.service.KioskAdminService;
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
 * REST controller for Edge Kiosk fleet administration (exclusive to {@code ADMIN}).
 */
@RestController
@RequestMapping("/api/v1/admin/kiosks")
@PreAuthorize("hasRole('ADMIN')")
public class KioskAdminController {

    private final KioskAdminService kioskAdminService;

    public KioskAdminController(KioskAdminService kioskAdminService) {
        this.kioskAdminService = kioskAdminService;
    }

    /**
     * Provisions a new kiosk device and returns its one-time {@code kioskSecret}.
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public KioskProvisionResponse registerKiosk(@Valid @RequestBody RegisterKioskRequest request) {
        return kioskAdminService.registerKioskProvision(request);
    }

    /**
     * Lists kiosks optionally filtered by {@code siteId} and {@code status}.
     */
    @GetMapping
    @ResponseStatus(HttpStatus.OK)
    public List<KioskItemResponse> listKiosks(
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "status", required = false) KioskStatus status) {
        return kioskAdminService.listKiosks(siteId, status);
    }

    /**
     * Retrieves details of a single kiosk by ID.
     */
    @Deprecated(forRemoval = true)
    @GetMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public KioskItemResponse getKioskById(@PathVariable("id") String id) {
        return kioskAdminService.getKioskById(id);
    }

    /**
     * Updates a kiosk configuration via {@code PUT /api/v1/admin/kiosks/{id}}.
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public KioskItemResponse replaceKiosk(
            @PathVariable("id") String id,
            @Valid @RequestBody UpdateKioskRequest request) {
        return kioskAdminService.updateKiosk(id, request);
    }

    /**
     * Updates a kiosk configuration via {@code PATCH /api/v1/admin/kiosks/{id}}.
     */
    @Deprecated(forRemoval = true)
    @PatchMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public KioskItemResponse updateKiosk(
            @PathVariable("id") String id,
            @Valid @RequestBody UpdateKioskRequest request) {
        return kioskAdminService.updateKiosk(id, request);
    }

    /**
     * Rotates the kiosk secret and returns {@link KioskProvisionResponse}.
     */
    @PostMapping("/{id}/rotate-secret")
    @ResponseStatus(HttpStatus.OK)
    public KioskProvisionResponse rotateSecretToken(@PathVariable("id") String id) {
        return kioskAdminService.rotateSecretProvision(id);
    }

    /**
     * Retrieves kiosk connectivity health and staleness warnings.
     */
    @Deprecated(forRemoval = true)
    @GetMapping("/{id}/health")
    @ResponseStatus(HttpStatus.OK)
    public KioskHealthResponse getKioskHealth(@PathVariable("id") String id) {
        return kioskAdminService.getKioskHealth(id);
    }
}
