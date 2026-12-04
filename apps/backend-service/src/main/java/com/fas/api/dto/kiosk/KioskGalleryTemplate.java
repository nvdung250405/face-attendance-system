package com.fas.api.dto.kiosk;

import java.util.List;

/**
 * Gallery template entry matching OpenAPI {@code KioskGalleryTemplate}.
 */
public record KioskGalleryTemplate(
        Long userId,
        String employeeCode,
        String fullName,
        String poseType,
        List<Float> vector
) {
}
