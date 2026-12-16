package com.fas.data.enums;

/**
 * Kiosk-originated attendance capture source used in offline sync conflict records.
 */
public enum KioskCaptureSource {
    KIOSK_FACE,
    KIOSK_PIN;

    /**
     * Converts a {@link CaptureSource} from an offline kiosk conflict into {@link KioskCaptureSource}.
     */
    public static KioskCaptureSource fromCaptureSource(CaptureSource source) {
        if (source == null) {
            return null;
        }
        return switch (source) {
            case KIOSK_FACE -> KIOSK_FACE;
            case KIOSK_PIN -> KIOSK_PIN;
            default -> throw new IllegalArgumentException("Unsupported kiosk captureSource: " + source);
        };
    }

    /**
     * Converts back to the persistence {@link CaptureSource} enum.
     */
    public CaptureSource toCaptureSource() {
        return switch (this) {
            case KIOSK_FACE -> CaptureSource.KIOSK_FACE;
            case KIOSK_PIN -> CaptureSource.KIOSK_PIN;
        };
    }
}
