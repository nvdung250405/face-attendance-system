package com.fas.api.dto.request;

import com.fas.data.enums.EnrollmentPurpose;
import com.fasterxml.jackson.annotation.JsonAlias;
import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Yêu cầu ký thỏa thuận Informed Consent của nhân viên trên Web Portal
 * ({@code POST /api/v1/employee/consent} - APD-BE-002, ADR-0001).
 */
public record ConsentRequest(
        @JsonAlias({"isAgreed", "agreed"})
        Boolean agreed,

        @NotBlank(message = "consentVersion không được để trống")
        @Size(max = 32, message = "consentVersion không được vượt quá 32 ký tự")
        String consentVersion,

        EnrollmentPurpose sessionPurpose,

        Boolean readConfirmed) {

    public ConsentRequest(Boolean agreed, String consentVersion) {
        this(agreed, consentVersion, null, agreed);
    }

    public Boolean isAgreed() {
        return agreed != null ? agreed : readConfirmed;
    }

    @AssertTrue(message = "Cần đồng ý với thỏa thuận Informed Consent để tiếp tục")
    public boolean isConsentConfirmed() {
        return Boolean.TRUE.equals(readConfirmed) || Boolean.TRUE.equals(agreed);
    }
}
