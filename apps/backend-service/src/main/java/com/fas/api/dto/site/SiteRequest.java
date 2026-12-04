package com.fas.api.dto.site;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Request payload for creating or replacing a physical site.
 *
 * @param siteCode unique site code
 * @param siteName display name of the site
 * @param timezone IANA timezone identifier
 * @param isActive whether the site is active (defaults to true)
 */
public record SiteRequest(
        @NotBlank(message = "Mã cơ sở không được để trống")
        @Size(max = 32, message = "Mã cơ sở không được vượt quá 32 ký tự")
        String siteCode,

        @NotBlank(message = "Tên cơ sở không được để trống")
        @Size(max = 120, message = "Tên cơ sở không được vượt quá 120 ký tự")
        String siteName,

        @NotBlank(message = "Múi giờ không được để trống")
        @Size(max = 64, message = "Múi giờ không được vượt quá 64 ký tự")
        String timezone,

        Boolean isActive
) {
}
