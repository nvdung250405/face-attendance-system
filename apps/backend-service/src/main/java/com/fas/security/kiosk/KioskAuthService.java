package com.fas.security.kiosk;

import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.repository.KioskRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.util.HexFormat;

/**
 * Authenticates Edge Kiosk devices via {@code X-Kiosk-Id} and {@code X-Kiosk-Secret}.
 *
 * <p>Uses Caffeine cache {@value CacheConfig#KIOSK_AUTH_CACHE} keyed by
 * {@code (kioskId + ":" + sha256(secret))} to avoid running BCrypt on every request and keeps
 * {@link PasswordEncoder#matches(CharSequence, String)} outside any database transaction.
 */
@Service
public class KioskAuthService {

    private final KioskRepository kioskRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final CacheManager cacheManager;

    @Autowired
    public KioskAuthService(
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            @Autowired(required = false) CacheManager cacheManager) {
        this(kioskRepository, passwordEncoder, Clock.systemDefaultZone(), cacheManager);
    }

    public KioskAuthService(KioskRepository kioskRepository, PasswordEncoder passwordEncoder) {
        this(kioskRepository, passwordEncoder, Clock.systemDefaultZone(), null);
    }

    public KioskAuthService(KioskRepository kioskRepository, PasswordEncoder passwordEncoder, Clock clock) {
        this(kioskRepository, passwordEncoder, clock, null);
    }

    public KioskAuthService(
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            CacheManager cacheManager) {
        this.kioskRepository = kioskRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.cacheManager = cacheManager;
    }

    /**
     * Authenticates an active kiosk without holding a database transaction during BCrypt matching
     * and without writing to the database on every read request.
     */
    public Kiosk authenticate(String kioskId, String secret) {
        if (!StringUtils.hasText(kioskId) || !StringUtils.hasText(secret)) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Thiếu thông tin xác thực trạm Kiosk (X-Kiosk-Id / X-Kiosk-Secret)");
        }

        String normalizedId = kioskId.trim();
        String cacheKey = buildCacheKey(normalizedId, secret);
        Cache cache = getKioskAuthCache();
        if (cache != null) {
            Kiosk cached = cache.get(cacheKey, Kiosk.class);
            if (cached != null) {
                return copyWithPingAt(cached, clock.instant());
            }
        }

        Kiosk kiosk = kioskRepository.findByIdAndIsActiveTrue(normalizedId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                        "Trạm Kiosk không tồn tại hoặc đã bị vô hiệu hóa: " + normalizedId));

        if (!StringUtils.hasText(kiosk.getSecretTokenHash())) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Trạm Kiosk chưa được cấp mã bí mật: " + normalizedId);
        }

        if (!passwordEncoder.matches(secret, kiosk.getSecretTokenHash())) {
            throw new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                    "Mã bí mật của trạm Kiosk không chính xác: " + normalizedId);
        }

        Kiosk snapshot = toDetachedSnapshot(kiosk, clock.instant());
        if (cache != null) {
            cache.put(cacheKey, snapshot);
        }
        return snapshot;
    }

    /**
     * Evicts all cached authentication entries for the given {@code kioskId}
     * (e.g. when rotating secret or deactivating the kiosk).
     */
    public void evictKiosk(String kioskId) {
        Cache cache = getKioskAuthCache();
        if (cache == null || !StringUtils.hasText(kioskId)) {
            return;
        }
        String prefix = kioskId.trim() + ":";
        Object nativeCache = cache.getNativeCache();
        if (nativeCache instanceof com.github.benmanes.caffeine.cache.Cache<?, ?> caffeineCache) {
            caffeineCache.asMap().keySet().removeIf(key -> key != null && key.toString().startsWith(prefix));
        } else {
            cache.clear();
        }
    }

    static String buildCacheKey(String kioskId, String secret) {
        return kioskId + ":" + sha256Hex(secret);
    }

    private Cache getKioskAuthCache() {
        return cacheManager != null ? cacheManager.getCache(CacheConfig.KIOSK_AUTH_CACHE) : null;
    }

    private static Kiosk toDetachedSnapshot(Kiosk kiosk, Instant pingAt) {
        Site detachedSite = null;
        if (kiosk.getSite() != null) {
            detachedSite = Site.builder()
                    .id(kiosk.getSite().getId())
                    .build();
        }
        return Kiosk.builder()
                .id(kiosk.getId())
                .site(detachedSite)
                .locationName(kiosk.getLocationName())
                .isActive(kiosk.getIsActive())
                .offlineCacheTtlHours(kiosk.getOfflineCacheTtlHours())
                .lastPingAt(pingAt)
                .build();
    }

    private static Kiosk copyWithPingAt(Kiosk cached, Instant pingAt) {
        return Kiosk.builder()
                .id(cached.getId())
                .site(cached.getSite())
                .locationName(cached.getLocationName())
                .isActive(cached.getIsActive())
                .offlineCacheTtlHours(cached.getOfflineCacheTtlHours())
                .lastPingAt(pingAt)
                .build();
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 algorithm not available", ex);
        }
    }
}
