package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.PageResponse;
import com.fas.api.dto.kiosk.KioskGalleryTemplate;
import com.fas.api.dto.kiosk.KioskProvisionResponse;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.request.UpdateKioskRequest;
import com.fas.api.dto.response.GalleryItem;
import com.fas.api.dto.response.GalleryResponse;
import com.fas.api.dto.response.KioskHealthResponse;
import com.fas.api.dto.response.KioskItemResponse;
import com.fas.api.dto.response.RegisterKioskResponse;
import com.fas.api.dto.response.RotateKioskTokenResponse;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.KioskStatus;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.kiosk.KioskAuthService;
import com.fas.security.websocket.StompSessionRegistry;
import com.fas.service.audit.AuditContextHolder;
import com.fas.service.audit.Auditable;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Manages Edge Kiosk lifecycle, provisioning secrets, site partitioning, health,
 * and site-scoped biometric gallery enrichment.
 */
@Slf4j
@Service
public class KioskAdminService {

    private static final String TOKEN_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    private static final int SECRET_TOKEN_LENGTH = 36;
    private static final long HEALTH_WARNING_THRESHOLD_MINUTES = 5;
    private static final int DEFAULT_OFFLINE_CACHE_TTL_HOURS = 24;

    private final KioskRepository kioskRepository;
    private final SiteRepository siteRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final BusinessCodeGenerator businessCodeGenerator;
    private final StompSessionRegistry stompSessionRegistry;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final OfflineSyncConflictRepository offlineSyncConflictRepository;
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired(required = false)
    private KioskAuthService kioskAuthService;

    @Autowired
    public KioskAdminService(
            KioskRepository kioskRepository,
            SiteRepository siteRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            BusinessCodeGenerator businessCodeGenerator,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry,
            @Autowired(required = false) StompEventBroadcaster stompEventBroadcaster,
            @Autowired(required = false) OfflineSyncConflictRepository offlineSyncConflictRepository) {
        this(kioskRepository, siteRepository, biometricTemplateRepository, userRepository,
                passwordEncoder, Clock.systemDefaultZone(), businessCodeGenerator,
                stompSessionRegistry, stompEventBroadcaster, offlineSyncConflictRepository);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            SiteRepository siteRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            BusinessCodeGenerator businessCodeGenerator) {
        this(kioskRepository, siteRepository, biometricTemplateRepository, userRepository,
                passwordEncoder, Clock.systemDefaultZone(), businessCodeGenerator, null, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            BusinessCodeGenerator businessCodeGenerator) {
        this(kioskRepository, null, null, null, passwordEncoder, Clock.systemDefaultZone(),
                businessCodeGenerator, null, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator) {
        this(kioskRepository, null, null, null, passwordEncoder, clock, businessCodeGenerator, null, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            Clock clock) {
        this(kioskRepository, null, null, null, passwordEncoder, clock,
                new BusinessCodeGenerator(null, kioskRepository, null, clock), null, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            SiteRepository siteRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator) {
        this(kioskRepository, siteRepository, biometricTemplateRepository, userRepository,
                passwordEncoder, clock, businessCodeGenerator, null, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            SiteRepository siteRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator,
            StompSessionRegistry stompSessionRegistry,
            StompEventBroadcaster stompEventBroadcaster) {
        this(kioskRepository, siteRepository, biometricTemplateRepository, userRepository,
                passwordEncoder, clock, businessCodeGenerator, stompSessionRegistry,
                stompEventBroadcaster, null);
    }

    public KioskAdminService(
            KioskRepository kioskRepository,
            SiteRepository siteRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator,
            StompSessionRegistry stompSessionRegistry,
            StompEventBroadcaster stompEventBroadcaster,
            OfflineSyncConflictRepository offlineSyncConflictRepository) {
        this.kioskRepository = kioskRepository;
        this.siteRepository = siteRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
        this.businessCodeGenerator = businessCodeGenerator;
        this.stompSessionRegistry = stompSessionRegistry;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.offlineSyncConflictRepository = offlineSyncConflictRepository;
    }

    /**
     * Registers a new kiosk and returns {@link KioskProvisionResponse} containing the one-time plain secret.
     */
    @Auditable(action = "REGISTER_KIOSK", entityType = "KIOSK", entityId = "#result.kiosk.id", includeState = false)
    @Transactional
    public KioskProvisionResponse registerKioskProvision(RegisterKioskRequest request) {
        ProvisionOutcome outcome = createKioskInternal(request);
        return new KioskProvisionResponse(toKioskItem(outcome.saved()), outcome.secretToken());
    }

    /**
     * Legacy register method returning {@link RegisterKioskResponse}.
     */
    @Auditable(action = "REGISTER_KIOSK", entityType = "KIOSK", entityId = "#result.id", includeState = false)
    @Transactional
    public RegisterKioskResponse registerKiosk(RegisterKioskRequest request) {
        ProvisionOutcome outcome = createKioskInternal(request);
        Kiosk saved = outcome.saved();
        return new RegisterKioskResponse(
                saved.getId(),
                saved.getLocationName(),
                outcome.secretToken(),
                saved.getCreatedAt()
        );
    }

    private ProvisionOutcome createKioskInternal(RegisterKioskRequest request) {
        if (request == null || !StringUtils.hasText(request.locationName())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Tên vị trí không được để trống");
        }

        String kioskId = null;
        if (StringUtils.hasText(request.id())) {
            kioskId = request.id().trim().toUpperCase();
            if (kioskRepository.existsById(kioskId)) {
                throw new ApiException(ApiErrorCode.KIOSK_ALREADY_EXISTS,
                        "Mã trạm Kiosk đã tồn tại: " + kioskId);
            }
        }

        Site site = resolveSiteForCreate(request.siteId());
        int ttlHours = request.offlineCacheTtlHours() != null
                ? request.offlineCacheTtlHours()
                : DEFAULT_OFFLINE_CACHE_TTL_HOURS;
        if (ttlHours < 1 || ttlHours > 168) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "offlineCacheTtlHours phải nằm trong khoảng 1 đến 168");
        }

        // Băm secret trước khi giữ khóa sinh mã (giảm contention BCrypt)
        String secretToken = generateSecretToken();
        String secretTokenHash = passwordEncoder.encode(secretToken);

        if (kioskId == null) {
            kioskId = businessCodeGenerator.generateKioskId(request.locationName());
        }

        Kiosk kiosk = Kiosk.builder()
                .id(kioskId)
                .site(site)
                .locationName(request.locationName().trim())
                .secretTokenHash(secretTokenHash)
                .isActive(true)
                .offlineCacheTtlHours(ttlHours)
                .createdAt(clock.instant())
                .build();

        Kiosk saved = kioskRepository.save(kiosk);
        log.info("Registered kiosk ID={}, siteId={}", saved.getId(), site != null ? site.getId() : null);
        return new ProvisionOutcome(saved, secretToken);
    }

    /**
     * Lists kiosks optionally filtered by {@code siteId} and {@code status}.
     */
    @Transactional(readOnly = true)
    public List<KioskItemResponse> listKiosks(Long siteId, KioskStatus status) {
        Map<String, Integer> dlqCounts = loadOpenDlqCounts();
        return kioskRepository.findAll().stream()
                .map(kiosk -> toKioskItem(kiosk, dlqCounts.getOrDefault(kiosk.getId(), 0)))
                .filter(item -> siteId == null || siteId.equals(item.siteId()))
                .filter(item -> status == null || status == item.status())
                .toList();
    }

    /**
     * Legacy paged list method.
     */
    @Transactional(readOnly = true)
    public PageResponse<KioskItemResponse> listKiosks(Pageable pageable) {
        Page<Kiosk> page = kioskRepository.findAll(pageable);
        Map<String, Integer> dlqCounts = loadOpenDlqCounts();
        return PageResponse.map(page, kiosk -> toKioskItem(kiosk, dlqCounts.getOrDefault(kiosk.getId(), 0)));
    }

    /**
     * Lists all kiosks without filters.
     */
    @Transactional(readOnly = true)
    public List<KioskItemResponse> listAllKiosks() {
        Map<String, Integer> dlqCounts = loadOpenDlqCounts();
        return kioskRepository.findAll().stream()
                .map(kiosk -> toKioskItem(kiosk, dlqCounts.getOrDefault(kiosk.getId(), 0)))
                .toList();
    }

    /**
     * Returns details of a kiosk by ID.
     */
    @Transactional(readOnly = true)
    public KioskItemResponse getKioskById(String kioskId) {
        return toKioskItem(findKioskOrThrow(kioskId));
    }

    /**
     * Rotates the kiosk secret and returns {@link KioskProvisionResponse}.
     */
    @Auditable(action = "ROTATE_KIOSK_TOKEN", entityType = "KIOSK", entityId = "#kioskId", includeState = false)
    @Transactional
    public KioskProvisionResponse rotateSecretProvision(String kioskId) {
        Kiosk kiosk = findKioskOrThrow(kioskId);

        String newSecretToken = generateSecretToken();
        String newSecretTokenHash = passwordEncoder.encode(newSecretToken);

        kiosk.setSecretTokenHash(newSecretTokenHash);
        Kiosk saved = kioskRepository.save(kiosk);
        evictKioskAuthCache(saved.getId());

        disconnectKioskStompSessions(
                saved.getId(),
                StompErrorPayload.CODE_KIOSK_SECRET_ROTATED,
                "Khóa bí mật của trạm Kiosk đã được xoay vòng, yêu cầu kết nối lại");
        log.info("Rotated secret token for kiosk ID={}", kioskId);
        return new KioskProvisionResponse(toKioskItem(saved), newSecretToken);
    }

    /**
     * Legacy secret rotation method returning {@link RotateKioskTokenResponse}.
     */
    @Auditable(action = "ROTATE_KIOSK_TOKEN", entityType = "KIOSK", entityId = "#kioskId", includeState = false)
    @Transactional
    public RotateKioskTokenResponse rotateSecretToken(String kioskId) {
        Kiosk kiosk = findKioskOrThrow(kioskId);

        String newSecretToken = generateSecretToken();
        String newSecretTokenHash = passwordEncoder.encode(newSecretToken);

        kiosk.setSecretTokenHash(newSecretTokenHash);
        Kiosk saved = kioskRepository.save(kiosk);
        evictKioskAuthCache(saved.getId());

        disconnectKioskStompSessions(
                saved.getId(),
                StompErrorPayload.CODE_KIOSK_SECRET_ROTATED,
                "Khóa bí mật của trạm Kiosk đã được xoay vòng, yêu cầu kết nối lại");
        log.info("Rotated secret token for kiosk ID={}", kioskId);
        return new RotateKioskTokenResponse(kioskId, newSecretToken, clock.instant());
    }

    /**
     * Updates kiosk configuration ({@code siteId}, {@code locationName}, {@code isActive},
     * {@code offlineCacheTtlHours}).
     */
    @Auditable(action = "UPDATE_KIOSK", entityType = "KIOSK", entityId = "#kioskId")
    @Transactional
    public KioskItemResponse updateKiosk(String kioskId, UpdateKioskRequest request) {
        Kiosk kiosk = findKioskOrThrow(kioskId);
        AuditContextHolder.setBeforeState(mapToAuditState(kiosk));
        boolean wasActive = Boolean.TRUE.equals(kiosk.getIsActive());

        if (request != null) {
            if (request.siteId() != null) {
                Site site = resolveSiteRequired(request.siteId());
                kiosk.setSite(site);
            }
            if (StringUtils.hasText(request.locationName())) {
                kiosk.setLocationName(request.locationName().trim());
            }
            if (request.isActive() != null) {
                kiosk.setIsActive(request.isActive());
            }
            if (request.offlineCacheTtlHours() != null) {
                if (request.offlineCacheTtlHours() < 1 || request.offlineCacheTtlHours() > 168) {
                    throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                            "offlineCacheTtlHours phải nằm trong khoảng 1 đến 168");
                }
                kiosk.setOfflineCacheTtlHours(request.offlineCacheTtlHours());
            }
        }

        Kiosk saved = kioskRepository.save(kiosk);
        if (Boolean.FALSE.equals(saved.getIsActive())
                && (wasActive || (request != null && Boolean.FALSE.equals(request.isActive())))) {
            evictKioskAuthCache(saved.getId());
            disconnectKioskStompSessions(
                    saved.getId(),
                    StompErrorPayload.CODE_KIOSK_DEACTIVATED,
                    "Trạm Kiosk đã bị quản trị viên vô hiệu hóa");
            broadcastKioskInactive(saved);
        }
        return toKioskItem(saved);
    }

    /**
     * Returns kiosk health and connectivity warning status.
     */
    @Transactional(readOnly = true)
    public KioskHealthResponse getKioskHealth(String kioskId) {
        Kiosk kiosk = findKioskOrThrow(kioskId);
        Instant now = clock.instant();

        boolean isHealthy;
        String warningMessage = null;

        if (Boolean.FALSE.equals(kiosk.getIsActive())) {
            isHealthy = false;
            warningMessage = "Trạm Kiosk đang bị vô hiệu hóa";
        } else if (kiosk.getLastPingAt() == null) {
            isHealthy = false;
            warningMessage = "Trạm Kiosk chưa từng gửi tín hiệu ping";
        } else {
            long minutesSinceLastPing = Duration.between(kiosk.getLastPingAt(), now).toMinutes();
            if (minutesSinceLastPing > HEALTH_WARNING_THRESHOLD_MINUTES) {
                isHealthy = false;
                warningMessage = String.format("Trạm Kiosk mất kết nối quá %d phút (lần cuối: %s)",
                        HEALTH_WARNING_THRESHOLD_MINUTES, kiosk.getLastPingAt());
            } else {
                isHealthy = true;
            }
        }

        return new KioskHealthResponse(
                kiosk.getId(),
                kiosk.getLocationName(),
                kiosk.getIsActive(),
                kiosk.getLastPingAt(),
                isHealthy,
                warningMessage
        );
    }

    /**
     * Updates {@code lastPingAt} for an active kiosk.
     */
    @Transactional
    public void recordPing(String kioskId) {
        if (!StringUtils.hasText(kioskId)) {
            return;
        }
        kioskRepository.findById(kioskId).ifPresent(kiosk -> {
            if (Boolean.TRUE.equals(kiosk.getIsActive())) {
                kiosk.setLastPingAt(clock.instant());
                kioskRepository.save(kiosk);
            }
        });
    }

    /**
     * Enriches the biometric gallery response with {@code siteId}, monotonic {@code watermark},
     * {@code offlineCacheTtlHours}, and {@code templates} for the requesting kiosk.
     */
    @Transactional
    public GalleryResponse enrichGalleryForKiosk(Kiosk kiosk, GalleryResponse base) {
        Long siteId = kiosk != null && kiosk.getSite() != null ? kiosk.getSite().getId() : null;
        Integer ttlHours = kiosk != null && kiosk.getOfflineCacheTtlHours() != null
                ? kiosk.getOfflineCacheTtlHours()
                : DEFAULT_OFFLINE_CACHE_TTL_HOURS;
        Long watermark = null;
        if (biometricTemplateRepository != null) {
            try {
                watermark = biometricTemplateRepository.nextSyncWatermark();
            } catch (Exception ex) {
                log.debug("Could not query kiosk_sync_watermark_seq: {}", ex.getMessage());
            }
        }
        if (watermark == null) {
            watermark = 1L;
        }

        List<GalleryItem> items = base != null && base.items() != null ? base.items() : List.of();
        if (siteId != null && userRepository != null && !items.isEmpty()) {
            Set<Long> userIds = items.stream()
                    .map(GalleryItem::employeeId)
                    .filter(id -> id != null)
                    .collect(Collectors.toSet());
            Map<Long, User> userById = userRepository.findAllById(userIds).stream()
                    .collect(Collectors.toMap(User::getId, Function.identity()));
            if (!userById.isEmpty()) {
                items = items.stream()
                        .filter(item -> {
                            User u = userById.get(item.employeeId());
                            if (u == null) {
                                return true;
                            }
                            if (u.getSite() != null && siteId.equals(u.getSite().getId())) {
                                return true;
                            }
                            return u.getAllowedSites() != null && u.getAllowedSites().stream()
                                    .anyMatch(s -> siteId.equals(s.getId()));
                        })
                        .toList();
            }
        }

        List<KioskGalleryTemplate> templates = items.stream()
                .map(i -> new KioskGalleryTemplate(
                        i.employeeId(),
                        i.employeeCode(),
                        i.fullName(),
                        i.poseType(),
                        i.vector512()))
                .toList();

        int version = base != null ? base.galleryVersion() : 1;
        return new GalleryResponse(version, items.size(), items, siteId, watermark, ttlHours, templates);
    }

    private Site resolveSiteForCreate(Long siteId) {
        if (siteRepository == null) {
            return null;
        }
        if (siteId != null) {
            return resolveSiteRequired(siteId);
        }
        return siteRepository.findBySiteCode("SITE-HQ").orElse(null);
    }

    private Site resolveSiteRequired(Long siteId) {
        if (siteRepository == null) {
            return null;
        }
        return siteRepository.findById(siteId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND,
                        "Không tìm thấy cơ sở với ID: " + siteId));
    }

    private Kiosk findKioskOrThrow(String kioskId) {
        if (!StringUtils.hasText(kioskId)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mã trạm Kiosk không được để trống");
        }
        return kioskRepository.findById(kioskId.trim().toUpperCase())
                .orElseThrow(() -> new ApiException(ApiErrorCode.KIOSK_NOT_FOUND,
                        "Không tìm thấy trạm Kiosk: " + kioskId));
    }

    private KioskItemResponse toKioskItem(Kiosk kiosk) {
        return toKioskItem(kiosk, countOpenDlqForKiosk(kiosk.getId()));
    }

    private KioskItemResponse toKioskItem(Kiosk kiosk, int dlqCount) {
        Instant now = clock.instant();
        boolean isOnline = Boolean.TRUE.equals(kiosk.getIsActive())
                && kiosk.getLastPingAt() != null
                && Duration.between(kiosk.getLastPingAt(), now).toMinutes() <= HEALTH_WARNING_THRESHOLD_MINUTES;
        KioskStatus status;
        if (!Boolean.TRUE.equals(kiosk.getIsActive())) {
            status = KioskStatus.INACTIVE;
        } else {
            status = isOnline ? KioskStatus.ACTIVE_ONLINE : KioskStatus.ACTIVE_OFFLINE;
        }

        return new KioskItemResponse(
                kiosk.getId(),
                kiosk.getSite() != null ? kiosk.getSite().getId() : null,
                kiosk.getLocationName(),
                kiosk.getIsActive(),
                status,
                kiosk.getLastPingAt(),
                kiosk.getOfflineCacheTtlHours() != null
                        ? kiosk.getOfflineCacheTtlHours()
                        : DEFAULT_OFFLINE_CACHE_TTL_HOURS,
                Math.max(0, dlqCount),
                kiosk.getCreatedAt(),
                isOnline
        );
    }

    private int countOpenDlqForKiosk(String kioskId) {
        if (offlineSyncConflictRepository == null || !StringUtils.hasText(kioskId)) {
            return 0;
        }
        return (int) offlineSyncConflictRepository.countByKioskIdAndStatus(
                kioskId, OfflineSyncConflictStatus.OPEN);
    }

    private Map<String, Integer> loadOpenDlqCounts() {
        if (offlineSyncConflictRepository == null) {
            return Map.of();
        }
        List<Object[]> rows = offlineSyncConflictRepository
                .countGroupedByKioskIdAndStatus(OfflineSyncConflictStatus.OPEN);
        if (rows == null || rows.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (Object[] row : rows) {
            if (row != null && row.length >= 2 && row[0] != null && row[1] instanceof Number num) {
                counts.put(String.valueOf(row[0]), num.intValue());
            }
        }
        return counts;
    }

    private Map<String, Object> mapToAuditState(Kiosk kiosk) {
        Map<String, Object> state = new LinkedHashMap<>();
        state.put("id", kiosk.getId());
        state.put("siteId", kiosk.getSite() != null ? kiosk.getSite().getId() : null);
        state.put("locationName", kiosk.getLocationName());
        state.put("isActive", kiosk.getIsActive());
        state.put("offlineCacheTtlHours", kiosk.getOfflineCacheTtlHours());
        state.put("lastPingAt", kiosk.getLastPingAt() != null ? kiosk.getLastPingAt().toString() : null);
        return state;
    }

    private String generateSecretToken() {
        StringBuilder sb = new StringBuilder(SECRET_TOKEN_LENGTH);
        for (int i = 0; i < SECRET_TOKEN_LENGTH; i++) {
            sb.append(TOKEN_CHARS.charAt(secureRandom.nextInt(TOKEN_CHARS.length())));
        }
        return sb.toString();
    }

    private void disconnectKioskStompSessions(String kioskId, String reasonCode, String description) {
        if (stompSessionRegistry != null && StringUtils.hasText(kioskId)) {
            stompSessionRegistry.disconnectKioskSessions(kioskId, reasonCode, description);
        }
    }

    private void evictKioskAuthCache(String kioskId) {
        if (kioskAuthService != null && StringUtils.hasText(kioskId)) {
            kioskAuthService.evictKiosk(kioskId);
        }
    }

    private void broadcastKioskInactive(Kiosk kiosk) {
        if (stompEventBroadcaster == null || kiosk == null) {
            return;
        }
        try {
            Long siteId = kiosk.getSite() != null ? kiosk.getSite().getId() : null;
            OffsetDateTime lastPingAt = kiosk.getLastPingAt() != null
                    ? OffsetDateTime.ofInstant(kiosk.getLastPingAt(), TimeConstants.VIETNAM_ZONE)
                    : null;
            stompEventBroadcaster.broadcastKioskStatus(
                    kiosk.getId(), siteId, KioskStatus.INACTIVE, lastPingAt, null);
        } catch (RuntimeException ex) {
            log.warn("Could not broadcast INACTIVE status for kiosk '{}': {}", kiosk.getId(), ex.getMessage());
        }
    }

    private record ProvisionOutcome(Kiosk saved, String secretToken) {
    }
}
