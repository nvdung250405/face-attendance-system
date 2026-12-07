package com.fas.api.dto.response;

import com.fas.api.dto.kiosk.KioskGalleryTemplate;

import java.util.List;

/**
 * Response DTO for {@code GET /api/v1/kiosk/gallery}.
 * Includes both V2 site/watermark/TTL/templates fields and legacy gallery fields.
 */
public record GalleryResponse(
        int galleryVersion,
        int totalCount,
        List<GalleryItem> items,
        Long siteId,
        Long watermark,
        Integer offlineCacheTtlHours,
        List<KioskGalleryTemplate> templates) {

    public GalleryResponse(
            int galleryVersion,
            int totalCount,
            List<GalleryItem> items) {
        this(galleryVersion, totalCount, items, null, null, null, null);
    }
}
