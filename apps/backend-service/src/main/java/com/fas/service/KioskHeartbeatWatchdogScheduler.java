package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.data.entity.Kiosk;
import com.fas.data.enums.KioskStatus;
import com.fas.data.repository.KioskRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Watchdog scheduler detecting active kiosks whose heartbeat is older than 5 minutes
 * and broadcasting {@code ACTIVE_OFFLINE} events over STOMP ({@code /topic/kiosk-status}).
 */
@Slf4j
@Component
public class KioskHeartbeatWatchdogScheduler {

    public static final Duration OFFLINE_THRESHOLD = Duration.ofMinutes(5);
    private static final long WATCHDOG_INTERVAL_MS = 60_000L;

    private final KioskRepository kioskRepository;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final Clock clock;
    private final Set<String> reportedOfflineKioskIds = ConcurrentHashMap.newKeySet();

    @Autowired
    public KioskHeartbeatWatchdogScheduler(
            KioskRepository kioskRepository,
            StompEventBroadcaster stompEventBroadcaster) {
        this(kioskRepository, stompEventBroadcaster, Clock.systemDefaultZone());
    }

    public KioskHeartbeatWatchdogScheduler(
            KioskRepository kioskRepository,
            StompEventBroadcaster stompEventBroadcaster,
            Clock clock) {
        this.kioskRepository = kioskRepository;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.clock = clock;
    }

    /**
     * Scans active kiosks with {@code lastPingAt < now - 5 minutes} every 60 seconds
     * and broadcasts {@code ACTIVE_OFFLINE} once per offline episode.
     *
     * @return number of newly reported offline kiosks
     */
    @Scheduled(fixedDelay = WATCHDOG_INTERVAL_MS)
    public int checkOfflineKiosks() {
        Instant threshold = clock.instant().minus(OFFLINE_THRESHOLD);
        List<Kiosk> staleKiosks = kioskRepository.findByIsActiveTrueAndLastPingAtBefore(threshold);

        Set<String> currentStaleIds = new HashSet<>();
        if (staleKiosks != null) {
            for (Kiosk kiosk : staleKiosks) {
                if (kiosk != null && kiosk.getId() != null) {
                    currentStaleIds.add(kiosk.getId());
                }
            }
        }
        // Clear kiosks that have resumed heartbeats or been deactivated so future outages are reported.
        reportedOfflineKioskIds.retainAll(currentStaleIds);

        if (staleKiosks == null || staleKiosks.isEmpty()) {
            return 0;
        }

        int newlyReported = 0;
        for (Kiosk kiosk : staleKiosks) {
            if (kiosk == null || kiosk.getId() == null) {
                continue;
            }
            if (!reportedOfflineKioskIds.add(kiosk.getId())) {
                continue;
            }

            Long siteId = kiosk.getSite() != null ? kiosk.getSite().getId() : null;
            OffsetDateTime lastPingAt = kiosk.getLastPingAt() != null
                    ? OffsetDateTime.ofInstant(kiosk.getLastPingAt(), TimeConstants.VIETNAM_ZONE)
                    : null;
            try {
                stompEventBroadcaster.broadcastKioskStatus(
                        kiosk.getId(),
                        siteId,
                        KioskStatus.ACTIVE_OFFLINE,
                        lastPingAt,
                        null);
                newlyReported++;
                log.warn("Kiosk {} (siteId={}) marked ACTIVE_OFFLINE: lastPingAt={}",
                        kiosk.getId(), siteId, kiosk.getLastPingAt());
            } catch (Exception ex) {
                reportedOfflineKioskIds.remove(kiosk.getId());
                log.error("Failed to broadcast ACTIVE_OFFLINE for kiosk {}: {}",
                        kiosk.getId(), ex.getMessage());
            }
        }

        return newlyReported;
    }
}
