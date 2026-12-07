"""Unit tests for PII/secret log redaction and Zero-Photo-Upload log hygiene.

# Implements: FR-04, FR-05, NFR-07 | Ref: ADR-0001, ADR-0005
"""

import io
import logging

from config.logger import PiiRedactionFilter, redact_pii


def test_redact_pii_masks_six_digit_pins_and_otps():
    """# Implements: FR-04, FR-05 | Ref: ADR-0005 — Redact 6-digit PINs and OTPs in key-value/JSON logs."""
    # Arrange
    raw = 'auth payload pin=123456, pin_code: "654321", otp=482910, "otpCode": "998877"'

    # Act
    masked = redact_pii(raw)

    # Assert
    assert "123456" not in masked
    assert "654321" not in masked
    assert "482910" not in masked
    assert "998877" not in masked
    assert "pin=[REDACTED]" in masked
    assert 'pin_code: "[REDACTED]"' in masked
    assert "otp=[REDACTED]" in masked


def test_redact_pii_masks_kiosk_secret_bearer_and_session_token():
    """# Implements: FR-05 | Ref: ADR-0005 — Redact X-Kiosk-Secret, Bearer tokens, and sessionToken."""
    # Arrange
    raw = (
        "headers={'X-Kiosk-Secret': 'kiosk-secret-xyz', "
        "'Authorization': 'Bearer eyJhbGciOiJIUzI1NiJ9.abc.def'} "
        'body={"sessionToken": "sess_tok_987654", "access_token": "acc_111"}'
    )

    # Act
    masked = redact_pii(raw)

    # Assert
    assert "kiosk-secret-xyz" not in masked
    assert "eyJhbGciOiJIUzI1NiJ9.abc.def" not in masked
    assert "sess_tok_987654" not in masked
    assert "acc_111" not in masked
    assert "Bearer [REDACTED]" in masked
    assert "[REDACTED]" in masked


def test_redact_pii_masks_emails_and_preserves_safe_telemetry():
    """# Implements: NFR-07 | Ref: ADR-0001 — Redact emails while keeping non-PII biometric metadata."""
    # Arrange
    raw = "employee=NV001 email=nguyen.van.a@company.vn embedding_dim=512 liveness_score=0.98"

    # Act
    masked = redact_pii(raw)

    # Assert
    assert "nguyen.van.a@company.vn" not in masked
    assert "[REDACTED_EMAIL]" in masked
    assert "employee=NV001" in masked
    assert "embedding_dim=512" in masked
    assert "liveness_score=0.98" in masked


def test_pii_redaction_filter_masks_formatted_log_record_and_clears_args():
    """# Implements: NFR-07 | Ref: ADR-0001, ADR-0005 — PiiRedactionFilter redacts %-formatted records."""
    # Arrange
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(PiiRedactionFilter())
    test_logger = logging.getLogger("test_pii_redaction_filter")
    test_logger.handlers.clear()
    test_logger.propagate = False
    test_logger.setLevel(logging.INFO)
    test_logger.addHandler(handler)

    # Act
    test_logger.info(
        "Login failed for %s with pin=%s and sessionToken=%s",
        "staff@corp.vn",
        "112233",
        "tok_secret_42",
    )
    output = stream.getvalue()

    # Assert
    assert "staff@corp.vn" not in output
    assert "112233" not in output
    assert "tok_secret_42" not in output
    assert "[REDACTED_EMAIL]" in output
    assert "pin=[REDACTED]" in output
    assert "sessionToken=[REDACTED]" in output


def test_pii_redaction_filter_handles_malformed_format_args_safely():
    """# Implements: NFR-07 | Ref: ADR-0001 — Filter falls back to str(msg) when getMessage fails."""
    # Arrange
    filt = PiiRedactionFilter()
    record = logging.LogRecord(
        name="kiosk_app.test",
        level=logging.WARNING,
        pathname=__file__,
        lineno=1,
        msg="X-Kiosk-Secret=super_secret_val %s %s",
        args=("only_one_arg",),
        exc_info=None,
    )

    # Act
    allowed = filt.filter(record)

    # Assert
    assert allowed is True
    assert "super_secret_val" not in str(record.msg)
    assert "[REDACTED]" in str(record.msg)
    assert record.args == ()
