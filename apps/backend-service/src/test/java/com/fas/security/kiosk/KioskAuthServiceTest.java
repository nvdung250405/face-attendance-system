package com.fas.security.kiosk;

import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.config.CacheConfig;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.repository.KioskRepository;
import com.github.benmanes.caffeine.cache.Caffeine;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.Method;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link KioskAuthService} verifying Caffeine auth caching,
 * non-transactional BCrypt execution, cache eviction, and error paths.
 */
@ExtendWith(MockitoExtension.class)
class KioskAuthServiceTest {

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    private CaffeineCacheManager cacheManager;
    private KioskAuthService kioskAuthService;
    private Kiosk activeKiosk;

    @BeforeEach
    void setUp() {
        cacheManager = new CaffeineCacheManager(CacheConfig.KIOSK_AUTH_CACHE);
        cacheManager.registerCustomCache(CacheConfig.KIOSK_AUTH_CACHE,
                Caffeine.newBuilder()
                        .expireAfterWrite(60, TimeUnit.SECONDS)
                        .maximumSize(500)
                        .build());

        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-07T08:00:00Z"), ZoneOffset.UTC);
        kioskAuthService = new KioskAuthService(kioskRepository, passwordEncoder, fixedClock, cacheManager);

        Site site = Site.builder().id(1L).siteCode("SITE-HN").siteName("Ha Noi").build();
        activeKiosk = Kiosk.builder()
                .id("KIOSK-HN-01")
                .site(site)
                .locationName("Main Lobby")
                .secretTokenHash("$2a$12$hashedSecret")
                .isActive(true)
                .offlineCacheTtlHours(24)
                .build();
    }

    @Test
    @DisplayName("authenticate() is not @Transactional so BCrypt runs outside DB transactions")
    void authenticate_IsNotTransactional() throws NoSuchMethodException {
        Method method = KioskAuthService.class.getMethod("authenticate", String.class, String.class);
        assertThat(method.isAnnotationPresent(Transactional.class)).isFalse();
        assertThat(KioskAuthService.class.isAnnotationPresent(Transactional.class)).isFalse();
    }

    @Test
    @DisplayName("Caches validated kiosk auth in Caffeine, avoids repeat BCrypt/DB lookups and never saves on hot path")
    void authenticate_ValidCredentials_UsesCacheAndAvoidsSave() {
        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-HN-01")).thenReturn(Optional.of(activeKiosk));
        when(passwordEncoder.matches("raw-secret", "$2a$12$hashedSecret")).thenReturn(true);

        Kiosk first = kioskAuthService.authenticate("KIOSK-HN-01", "raw-secret");
        Kiosk second = kioskAuthService.authenticate("KIOSK-HN-01", "raw-secret");

        assertThat(first.getId()).isEqualTo("KIOSK-HN-01");
        assertThat(first.getSite().getId()).isEqualTo(1L);
        assertThat(second.getId()).isEqualTo("KIOSK-HN-01");
        assertThat(second.getSite().getId()).isEqualTo(1L);

        verify(kioskRepository, times(1)).findByIdAndIsActiveTrue("KIOSK-HN-01");
        verify(passwordEncoder, times(1)).matches("raw-secret", "$2a$12$hashedSecret");
        verify(kioskRepository, never()).save(any());
    }

    @Test
    @DisplayName("evictKiosk() clears cached entry so subsequent call re-validates against DB and BCrypt")
    void evictKiosk_ForcesRevalidationOnNextAuthenticate() {
        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-HN-01")).thenReturn(Optional.of(activeKiosk));
        when(passwordEncoder.matches("raw-secret", "$2a$12$hashedSecret")).thenReturn(true);

        kioskAuthService.authenticate("KIOSK-HN-01", "raw-secret");
        kioskAuthService.evictKiosk("KIOSK-HN-01");
        kioskAuthService.authenticate("KIOSK-HN-01", "raw-secret");

        verify(kioskRepository, times(2)).findByIdAndIsActiveTrue("KIOSK-HN-01");
        verify(passwordEncoder, times(2)).matches("raw-secret", "$2a$12$hashedSecret");
    }

    @Test
    @DisplayName("Rejects missing credentials, inactive kiosk, blank hash, and wrong secret with KIOSK_UNAUTHORIZED")
    void authenticate_InvalidCases_ThrowsKioskUnauthorized() {
        assertThatThrownBy(() -> kioskAuthService.authenticate("", "secret"))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).getErrorCode())
                .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED);

        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-UNKNOWN")).thenReturn(Optional.empty());
        assertThatThrownBy(() -> kioskAuthService.authenticate("KIOSK-UNKNOWN", "secret"))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).getErrorCode())
                .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED);

        Kiosk blankHashKiosk = Kiosk.builder().id("KIOSK-BLANK").secretTokenHash(" ").isActive(true).build();
        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-BLANK")).thenReturn(Optional.of(blankHashKiosk));
        assertThatThrownBy(() -> kioskAuthService.authenticate("KIOSK-BLANK", "secret"))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).getErrorCode())
                .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED);

        when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-HN-01")).thenReturn(Optional.of(activeKiosk));
        when(passwordEncoder.matches("wrong", "$2a$12$hashedSecret")).thenReturn(false);
        assertThatThrownBy(() -> kioskAuthService.authenticate("KIOSK-HN-01", "wrong"))
                .isInstanceOf(ApiException.class)
                .extracting(ex -> ((ApiException) ex).getErrorCode())
                .isEqualTo(ApiErrorCode.KIOSK_UNAUTHORIZED);
    }
}
