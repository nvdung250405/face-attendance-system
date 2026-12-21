package com.fas.data.enums;

/**
 * Valid resolution decisions for an {@code OPEN} offline sync dead-letter queue conflict.
 */
public enum ConflictResolution {
    RESOLVED_MANUAL,
    DISMISSED;

    /**
     * Converts this resolution decision to {@link OfflineSyncConflictStatus}.
     */
    public OfflineSyncConflictStatus toConflictStatus() {
        return switch (this) {
            case RESOLVED_MANUAL -> OfflineSyncConflictStatus.RESOLVED_MANUAL;
            case DISMISSED -> OfflineSyncConflictStatus.DISMISSED;
        };
    }
}
