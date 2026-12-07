package com.fas.api.dto.recovery;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Request payload for resetting an employee's password, PIN, or both.
 *
 * @param resetType   credential types to reset (PASSWORD, PIN, or BOTH)
 * @param newPassword optional new password (minimum 8 chars; auto-generated when omitted for PASSWORD/BOTH)
 * @param newPin      optional new 6-digit PIN (clears PIN when omitted for PIN/BOTH)
 */
public record ResetCredentialsRequest(
        @NotNull(message = "Loại đặt lại thông tin xác thực không được để trống")
        ResetType resetType,

        @Size(min = 8, message = "Mật khẩu mới phải có tối thiểu 8 ký tự")
        String newPassword,

        @Pattern(regexp = "^\\d{6}$", message = "Mã PIN mới phải gồm đúng 6 chữ số")
        String newPin
) {

    /** Supported credential reset targets. */
    public enum ResetType {
        PASSWORD,
        PIN,
        BOTH
    }
}
