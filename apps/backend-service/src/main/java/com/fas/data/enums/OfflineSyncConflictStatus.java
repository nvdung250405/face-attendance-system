package com.fas.data.enums;

/**
 * Resolution status of an offline kiosk sync conflict record (DLQ).
 */
public enum OfflineSyncConflictStatus {
    OPEN,
    RESOLVED_MANUAL,
    DISMISSED
}
