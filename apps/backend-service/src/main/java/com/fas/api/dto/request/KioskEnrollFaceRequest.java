package com.fas.api.dto.request;

import com.fasterxml.jackson.annotation.JsonIgnore;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

import java.util.List;

/**
 * Yêu cầu nạp vector ArcFace 512D mới trích xuất từ camera Kiosk
 * ({@code POST /api/v1/kiosk/enroll-face} - APD-BE-001, FEAT-ENROLL-001 Task 3).
 *
 * @param sessionToken token tạm thời được cấp từ {@code verify-otp}
 * @param vectors      danh sách 3 mẫu khuôn mặt theo 3 tư thế chuẩn (FRONTAL, LEFT_TILT, RIGHT_TILT)
 */
public record KioskEnrollFaceRequest(
        @NotBlank(message = "sessionToken không được để trống")
        String sessionToken,

        @NotEmpty(message = "vectors không được để trống")
        @ArraySchema(minItems = 3, maxItems = 3)
        List<@Valid PoseTemplateDto> vectors) {

    /**
     * Internal accessor for callers reading {@code templates()}.
     */
    @JsonIgnore
    public List<PoseTemplateDto> templates() {
        return vectors;
    }
}
