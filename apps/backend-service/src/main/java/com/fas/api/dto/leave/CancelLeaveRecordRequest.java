package com.fas.api.dto.leave;

import jakarta.validation.constraints.Size;

/**
 * Optional request payload for cancelling a leave record.
 *
 * @param reason optional cancellation reason
 */
public record CancelLeaveRecordRequest(
        @Size(max = 500, message = "Lý do hủy không được vượt quá 500 ký tự")
        String reason
) {
}
