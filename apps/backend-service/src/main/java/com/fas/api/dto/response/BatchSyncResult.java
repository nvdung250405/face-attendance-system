package com.fas.api.dto.response;

import java.util.List;

/**
 * Response DTO for {@code POST /api/v1/kiosk/sync-batch}.
 */
public record BatchSyncResult(
        int syncedCount,
        List<String> syncedLocalIds,
        List<KioskSyncFailedItem> failedLocalIds) {

    /**
     * Details of an offline punch item quarantined into {@code offline_sync_conflicts} or rejected.
     */
    public record KioskSyncFailedItem(
            String localRecordId,
            String failureCode,
            String failureDetail) {
    }
}
