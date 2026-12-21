package com.fas.api.dto.request;

import jakarta.validation.constraints.Size;

/**
 * Optional request body when withdrawing Informed Consent ({@code POST /api/v1/employee/consent/withdraw}).
 *
 * @param reason optional withdrawal reason (max 500 characters)
 */
public record WithdrawConsentRequest(
        @Size(max = 500, message = "Lý do rút chấp thuận tối đa 500 ký tự")
        String reason
) {
}
