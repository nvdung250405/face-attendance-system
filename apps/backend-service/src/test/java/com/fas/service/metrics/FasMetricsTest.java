package com.fas.service.metrics;

import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

class FasMetricsTest {

    @Test
    void recordsAttendancePunchesTaggedBySource() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        FasMetrics metrics = new FasMetrics(registry);

        metrics.recordAttendancePunch("KIOSK_FACE");
        metrics.recordAttendancePunch("KIOSK_FACE");
        metrics.recordAttendancePunch("KIOSK_PIN");
        metrics.recordAttendancePunch(null);

        Counter faceCounter = registry.find(FasMetrics.ATTENDANCE_PUNCHES_TOTAL)
                .tag("source", "KIOSK_FACE")
                .counter();
        Counter pinCounter = registry.find(FasMetrics.ATTENDANCE_PUNCHES_TOTAL)
                .tag("source", "KIOSK_PIN")
                .counter();
        Counter unknownCounter = registry.find(FasMetrics.ATTENDANCE_PUNCHES_TOTAL)
                .tag("source", "UNKNOWN")
                .counter();

        assertThat(faceCounter).isNotNull();
        assertThat(faceCounter.count()).isEqualTo(2.0);
        assertThat(pinCounter).isNotNull();
        assertThat(pinCounter.count()).isEqualTo(1.0);
        assertThat(unknownCounter).isNotNull();
        assertThat(unknownCounter.count()).isEqualTo(1.0);
    }

    @Test
    void recordsOfflineSyncConflicts() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        FasMetrics metrics = new FasMetrics(registry);

        metrics.recordOfflineSyncConflict();
        metrics.recordOfflineSyncConflict();

        Counter conflictCounter = registry.find(FasMetrics.OFFLINE_SYNC_CONFLICTS_TOTAL).counter();
        assertThat(conflictCounter).isNotNull();
        assertThat(conflictCounter.count()).isEqualTo(2.0);
    }

    @Test
    void recordsBiometricCleanupDeletedAndIgnoresNonPositiveCounts() {
        SimpleMeterRegistry registry = new SimpleMeterRegistry();
        FasMetrics metrics = new FasMetrics(registry);

        metrics.recordBiometricCleanupDeleted("TERMINATED_OVER_20_DAYS", 3);
        metrics.recordBiometricCleanupDeleted("CONSENT_WITHDRAWAL_DUE", 2);
        metrics.recordBiometricCleanupDeleted("TERMINATED_OVER_20_DAYS", 0);
        metrics.recordBiometricCleanupDeleted("CONSENT_WITHDRAWAL_DUE", -1);

        Counter terminatedCounter = registry.find(FasMetrics.BIOMETRIC_CLEANUP_DELETED_TOTAL)
                .tag("reason", "TERMINATED_OVER_20_DAYS")
                .counter();
        Counter consentCounter = registry.find(FasMetrics.BIOMETRIC_CLEANUP_DELETED_TOTAL)
                .tag("reason", "CONSENT_WITHDRAWAL_DUE")
                .counter();

        assertThat(terminatedCounter).isNotNull();
        assertThat(terminatedCounter.count()).isEqualTo(3.0);
        assertThat(consentCounter).isNotNull();
        assertThat(consentCounter.count()).isEqualTo(2.0);
    }

    @Test
    void handlesNullMeterRegistrySafely() {
        FasMetrics metrics = new FasMetrics(null);

        assertThatCode(() -> {
            metrics.recordAttendancePunch("KIOSK_FACE");
            metrics.recordOfflineSyncConflict();
            metrics.recordBiometricCleanupDeleted("TERMINATED_OVER_20_DAYS", 5);
        }).doesNotThrowAnyException();
    }
}
