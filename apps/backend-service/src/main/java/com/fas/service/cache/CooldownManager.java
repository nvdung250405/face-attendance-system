package com.fas.service.cache;

import com.fas.config.CacheConfig;
import com.fas.data.enums.PunchType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;

/**
 * Manages the in-memory 120-second punch cooldown fast-path cache.
 * Authoritative enforcement is performed against the database under per-user advisory locks,
 * while Caffeine updates happen post-commit.
 */
@Service
public class CooldownManager {

    private static final Logger log = LoggerFactory.getLogger(CooldownManager.class);

    private final CacheManager cacheManager;

    @Value("${fas.attendance.cooldown-seconds:120}")
    private long cooldownSeconds = 120L;

    public CooldownManager(CacheManager cacheManager) {
        this.cacheManager = cacheManager;
    }

    /**
     * Builds the cache key {@code cooldown:punch:{userId}:{date}}.
     */
    public String buildKey(Long userId, LocalDate date) {
        return String.format("cooldown:punch:%d:%s", userId, date);
    }

    /**
     * Returns configured cooldown window in seconds (default 120).
     */
    public long getCooldownSeconds() {
        return cooldownSeconds > 0 ? cooldownSeconds : 120L;
    }

    /**
     * Atomically checks and records a fast-path cooldown entry in Caffeine cache.
     */
    public boolean tryAcquire(Long userId, LocalDate date, Instant punchInstant, PunchType punchType, String kioskId) {
        Cache cache = getCache();
        if (cache == null) {
            return true;
        }

        String key = buildKey(userId, date);
        CooldownPunchRecord candidate = new CooldownPunchRecord(userId, punchInstant, punchType, kioskId);

        Cache.ValueWrapper existing = cache.putIfAbsent(key, candidate);
        if (existing == null) {
            return true;
        }

        CooldownPunchRecord record = (CooldownPunchRecord) existing.get();
        long diffSeconds = Math.abs(Duration.between(record.lastPunchTimestamp(), punchInstant).getSeconds());

        boolean active = diffSeconds < getCooldownSeconds();
        if (active) {
            log.warn("Cooldown active for userId={}, diff={}s (threshold={}s)",
                    userId, diffSeconds, getCooldownSeconds());
            return false;
        }

        cache.put(key, candidate);
        return true;
    }

    /**
     * Checks whether a new punch timestamp falls within the cooldown window of the cached punch.
     */
    public boolean isCooldownActive(Long userId, LocalDate date, Instant newPunchTimestamp) {
        Optional<CooldownPunchRecord> recordOpt = getCooldownRecord(userId, date);
        if (recordOpt.isEmpty()) {
            return false;
        }

        CooldownPunchRecord record = recordOpt.get();
        long diffSeconds = Math.abs(Duration.between(record.lastPunchTimestamp(), newPunchTimestamp).getSeconds());

        boolean active = diffSeconds < getCooldownSeconds();
        if (active) {
            log.warn("Cooldown active for userId={}, diff={}s (threshold={}s)",
                    userId, diffSeconds, getCooldownSeconds());
        }
        return active;
    }

    /**
     * Registers a post-commit synchronization to update the cooldown cache only after the DB
     * transaction commits successfully. Falls back to immediate write when no synchronization is active.
     */
    public void recordPunchAfterCommit(
            Long userId,
            LocalDate date,
            Instant punchTimestamp,
            PunchType punchType,
            String kioskId) {
        if (userId == null || date == null || punchTimestamp == null) {
            return;
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    recordPunch(userId, date, punchTimestamp, punchType, kioskId);
                }
            });
            return;
        }
        recordPunch(userId, date, punchTimestamp, punchType, kioskId);
    }

    /**
     * Stores a successful punch into the Caffeine cooldown cache.
     */
    public void recordPunch(Long userId, LocalDate date, Instant punchTimestamp, PunchType punchType, String kioskId) {
        Cache cache = getCache();
        if (cache != null) {
            String key = buildKey(userId, date);
            CooldownPunchRecord record = new CooldownPunchRecord(userId, punchTimestamp, punchType, kioskId);
            cache.put(key, record);
            log.debug("Recorded cooldown cache: key={}, timestamp={}", key, punchTimestamp);
        }
    }

    /**
     * Stores a successful punch into the Caffeine cooldown cache without kioskId.
     */
    public void recordPunch(Long userId, LocalDate date, Instant punchTimestamp, PunchType punchType) {
        recordPunch(userId, date, punchTimestamp, punchType, null);
    }

    /**
     * Retrieves the latest cached cooldown record for a user and work date.
     */
    public Optional<CooldownPunchRecord> getCooldownRecord(Long userId, LocalDate date) {
        Cache cache = getCache();
        if (cache == null) {
            return Optional.empty();
        }
        String key = buildKey(userId, date);
        CooldownPunchRecord record = cache.get(key, CooldownPunchRecord.class);
        return Optional.ofNullable(record);
    }

    /**
     * Evicts the cooldown entry for a user and work date.
     */
    public void clearCooldown(Long userId, LocalDate date) {
        Cache cache = getCache();
        if (cache != null) {
            cache.evict(buildKey(userId, date));
        }
    }

    private Cache getCache() {
        return cacheManager != null ? cacheManager.getCache(CacheConfig.PUNCH_COOLDOWN_CACHE) : null;
    }
}
