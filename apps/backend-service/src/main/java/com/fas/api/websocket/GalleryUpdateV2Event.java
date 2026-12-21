package com.fas.api.websocket;

import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fasterxml.jackson.annotation.JsonGetter;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.OffsetDateTime;
import java.util.List;

/**
 * Site-partitioned biometric gallery and PIN signal event broadcast on
 * {@code /topic/kiosk-gallery/{siteId}} matching {@code stomp-websocket.yaml}
 * ({@code GalleryUpdateEvent}).
 *
 * <p>Never carries raw or hashed PIN verifiers; kiosks pull device-bound PIN verifiers over
 * unicast HTTPS upon receiving {@link #ACTION_PIN_VERIFIER_SYNC_REQUIRED}.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record GalleryUpdateV2Event(
        String action,
        Long siteId,
        Long employeeId,
        Long watermark,
        String employeeCode,
        String fullName,
        List<GalleryUpdateEvent.TemplateItem> templates,
        String reason,
        OffsetDateTime updatedAt) {

    public static final String ACTION_UPSERT_VECTOR = "UPSERT_VECTOR";
    public static final String ACTION_DELETE_VECTOR = "DELETE_VECTOR";
    public static final String ACTION_PIN_VERIFIER_INVALIDATED = "PIN_VERIFIER_INVALIDATED";
    public static final String ACTION_PIN_VERIFIER_SYNC_REQUIRED = "PIN_VERIFIER_SYNC_REQUIRED";

    /**
     * STOMP v1.0 alias for {@code employeeId}.
     */
    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }

    /**
     * Creates an {@code UPSERT_VECTOR} payload for a target site.
     */
    public static GalleryUpdateV2Event upsertVector(
            Long siteId,
            Long employeeId,
            Long watermark,
            String employeeCode,
            String fullName,
            List<GalleryUpdateEvent.TemplateItem> templates,
            OffsetDateTime updatedAt) {
        return new GalleryUpdateV2Event(
                ACTION_UPSERT_VECTOR,
                siteId,
                employeeId,
                watermark,
                employeeCode,
                fullName,
                templates,
                null,
                updatedAt);
    }

    /**
     * Creates a {@code DELETE_VECTOR} payload for a target site.
     */
    public static GalleryUpdateV2Event deleteVector(
            Long siteId,
            Long employeeId,
            Long watermark,
            String reason,
            OffsetDateTime updatedAt) {
        return new GalleryUpdateV2Event(
                ACTION_DELETE_VECTOR,
                siteId,
                employeeId,
                watermark,
                null,
                null,
                null,
                reason,
                updatedAt);
    }

    /**
     * Creates a {@code PIN_VERIFIER_INVALIDATED} signal payload for a target site.
     */
    public static GalleryUpdateV2Event pinVerifierInvalidated(
            Long siteId,
            Long employeeId,
            Long watermark,
            String reason,
            OffsetDateTime updatedAt) {
        return new GalleryUpdateV2Event(
                ACTION_PIN_VERIFIER_INVALIDATED,
                siteId,
                employeeId,
                watermark,
                null,
                null,
                null,
                reason,
                updatedAt);
    }

    /**
     * Creates a {@code PIN_VERIFIER_SYNC_REQUIRED} signal payload for a target site.
     */
    public static GalleryUpdateV2Event pinVerifierSyncRequired(
            Long siteId,
            Long employeeId,
            Long watermark,
            String reason,
            OffsetDateTime updatedAt) {
        return new GalleryUpdateV2Event(
                ACTION_PIN_VERIFIER_SYNC_REQUIRED,
                siteId,
                employeeId,
                watermark,
                null,
                null,
                null,
                reason,
                updatedAt);
    }
}
