package com.fas.api.dto.site;

import com.fas.data.entity.Site;

/**
 * Response representation of a physical site.
 *
 * @param id       site identifier
 * @param siteCode unique site code
 * @param siteName display name of the site
 * @param timezone IANA timezone identifier
 * @param isActive whether the site is active
 */
public record SiteResponse(
        Long id,
        String siteCode,
        String siteName,
        String timezone,
        Boolean isActive
) {

    /**
     * Maps a {@link Site} entity to a {@link SiteResponse} DTO.
     */
    public static SiteResponse fromEntity(Site site) {
        return new SiteResponse(
                site.getId(),
                site.getSiteCode(),
                site.getSiteName(),
                site.getTimezone(),
                site.getIsActive()
        );
    }
}
