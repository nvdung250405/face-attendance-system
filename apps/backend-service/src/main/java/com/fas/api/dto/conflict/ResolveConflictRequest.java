package com.fas.api.dto.conflict;

import com.fas.data.enums.OfflineSyncConflictStatus;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.OffsetDateTime;

/**
 * Request DTO for resolving an offline sync dead-letter queue conflict.
 */
public record ResolveConflictRequest(
        @NotNull(message = "resolution không được để trống")
        OfflineSyncConflictStatus resolution,

        @NotBlank(message = "resolutionNote không được để trống")
        @Size(min = 5, max = 1000, message = "resolutionNote phải có độ dài từ 5 đến 1000 ký tự")
        String resolutionNote,

        OffsetDateTime overridePunchTimestamp
) {
}
