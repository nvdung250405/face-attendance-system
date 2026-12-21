package com.fas.service.metrics;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/**
 * Custom Micrometer observability counters for core attendance, offline sync DLQ,
 * and biometric compliance disposal flows (architecture.md:355).
 *
 * <p>All methods are null-safe when {@link MeterRegistry} is absent (for example in
 * lightweight unit tests).</p>
 */
@Component
public class FasMetrics {

    public static final String ATTENDANCE_PUNCHES_TOTAL = "fas.attendance.punches.total";
    public static final String OFFLINE_SYNC_CONFLICTS_TOTAL = "fas.offline.sync.conflicts.total";
    public static final String BIOMETRIC_CLEANUP_DELETED_TOTAL = "fas.biometric.cleanup.deleted.total";

    private static final String TAG_SOURCE = "source";
    private static final String TAG_REASON = "reason";
    private static final String UNKNOWN_TAG = "UNKNOWN";

    private final MeterRegistry meterRegistry;

    public FasMetrics(@Autowired(required = false) MeterRegistry meterRegistry) {
        this.meterRegistry = meterRegistry;
    }

    /**
     * Increments the attendance punch counter tagged with the capture source.
     *
     * @param source capture source label (e.g. {@code KIOSK_FACE}, {@code KIOSK_PIN}, {@code HR_MANUAL})
     */
    public void recordAttendancePunch(String source) {
        if (meterRegistry == null) {
            return;
        }
        String normalizedSource = StringUtils.hasText(source) ? source.trim() : UNKNOWN_TAG;
        Counter.builder(ATTENDANCE_PUNCHES_TOTAL)
                .description("Total attendance punches persisted by capture source")
                .tag(TAG_SOURCE, normalizedSource)
                .register(meterRegistry)
                .increment();
    }

    /**
     * Increments the offline sync DLQ conflict counter.
     */
    public void recordOfflineSyncConflict() {
        if (meterRegistry == null) {
            return;
        }
        Counter.builder(OFFLINE_SYNC_CONFLICTS_TOTAL)
                .description("Total offline kiosk punches quarantined to the sync conflict DLQ")
                .register(meterRegistry)
                .increment();
    }

    /**
     * Increments the biometric template disposal counter tagged with the cleanup reason.
     *
     * @param reason disposal reason (e.g. {@code TERMINATED_OVER_20_DAYS}, {@code CONSENT_WITHDRAWAL_DUE})
     * @param count  number of deleted biometric templates
     */
    public void recordBiometricCleanupDeleted(String reason, int count) {
        if (meterRegistry == null || count <= 0) {
            return;
        }
        String normalizedReason = StringUtils.hasText(reason) ? reason.trim() : UNKNOWN_TAG;
        Counter.builder(BIOMETRIC_CLEANUP_DELETED_TOTAL)
                .description("Total biometric templates permanently deleted by compliance cleanup")
                .tag(TAG_REASON, normalizedReason)
                .register(meterRegistry)
                .increment(count);
    }
}
