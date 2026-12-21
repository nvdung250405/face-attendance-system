package com.fas.api.dto.site;

import jakarta.validation.constraints.Size;

/**
 * Partial update payload for a physical site.
 *
 * @param siteName updated site name (optional)
 * @param timezone updated IANA timezone (optional)
 * @param isActive updated active flag (optional)
 */
public record SitePatchRequest(
        @Size(max = 120, message = "Tên cơ sở không được vượt quá 120 ký tự")
        String siteName,

        @Size(max = 64, message = "Múi giờ không được vượt quá 64 ký tự")
        String timezone,

        Boolean isActive
) {
}
