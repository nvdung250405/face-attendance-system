package com.fas.service;

import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.enums.KioskStatus;
import com.fas.data.repository.KioskRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class KioskHeartbeatWatchdogSchedulerTest {

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private StompEventBroadcaster stompEventBroadcaster;

    private final Instant now = Instant.parse("2026-10-10T10:00:00Z");
    private KioskHeartbeatWatchdogScheduler scheduler;

    @BeforeEach
    void setUp() {
        scheduler = new KioskHeartbeatWatchdogScheduler(
                kioskRepository, stompEventBroadcaster, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    @DisplayName("Broadcasts ACTIVE_OFFLINE once for stale kiosks and deduplicates repeated scans")
    void checkOfflineKiosks_BroadcastsOnceAndDeduplicates() {
        Site site = Site.builder().id(1L).siteCode("SITE-HQ").build();
        Kiosk staleKiosk = Kiosk.builder()
                .id("KIOSK-HQ-01")
                .site(site)
                .isActive(true)
                .lastPingAt(now.minusSeconds(360))
                .build();

        Instant expectedThreshold = now.minus(KioskHeartbeatWatchdogScheduler.OFFLINE_THRESHOLD);
        when(kioskRepository.findByIsActiveTrueAndLastPingAtBefore(expectedThreshold))
                .thenReturn(List.of(staleKiosk));

        int firstRun = scheduler.checkOfflineKiosks();
        int secondRun = scheduler.checkOfflineKiosks();

        assertThat(firstRun).isEqualTo(1);
        assertThat(secondRun).isEqualTo(0);
        verify(stompEventBroadcaster, times(1)).broadcastKioskStatus(
                eq("KIOSK-HQ-01"), eq(1L), eq(KioskStatus.ACTIVE_OFFLINE),
                any(OffsetDateTime.class), isNull());
    }

    @Test
    @DisplayName("Re-reports a kiosk if it recovers and later goes offline again")
    void checkOfflineKiosks_ReReportsAfterRecovery() {
        Site site = Site.builder().id(2L).siteCode("SITE-HCM").build();
        Kiosk staleKiosk = Kiosk.builder()
                .id("KIOSK-HCM-01")
                .site(site)
                .isActive(true)
                .lastPingAt(now.minusSeconds(400))
                .build();

        Instant expectedThreshold = now.minus(KioskHeartbeatWatchdogScheduler.OFFLINE_THRESHOLD);
        when(kioskRepository.findByIsActiveTrueAndLastPingAtBefore(expectedThreshold))
                .thenReturn(List.of(staleKiosk))
                .thenReturn(List.of())
                .thenReturn(List.of(staleKiosk));

        assertThat(scheduler.checkOfflineKiosks()).isEqualTo(1);
        assertThat(scheduler.checkOfflineKiosks()).isEqualTo(0);
        assertThat(scheduler.checkOfflineKiosks()).isEqualTo(1);

        verify(stompEventBroadcaster, times(2)).broadcastKioskStatus(
                eq("KIOSK-HCM-01"), eq(2L), eq(KioskStatus.ACTIVE_OFFLINE),
                any(OffsetDateTime.class), isNull());
    }
}
