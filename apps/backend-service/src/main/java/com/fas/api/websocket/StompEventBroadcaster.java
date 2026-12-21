package com.fas.api.websocket;

import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.KioskStatus;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.websocket.StompSessionRegistry;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;

/**
 * STOMP 1.2 realtime event broadcaster conforming to {@code stomp-websocket.yaml} and ADR-0004:
 * <ul>
 *   <li>{@code /topic/live-attendance} — {@link LiveAttendanceEvent}</li>
 *   <li>{@code /topic/kiosk-gallery/{siteId}} — site-partitioned {@link GalleryUpdateV2Event}</li>
 *   <li>{@code /user/queue/enrollment} — user-scoped {@link EnrollmentCompletedEvent} (no raw OTP)</li>
 *   <li>{@code /topic/kiosk-status} — {@link KioskStatusV2Event}</li>
 * </ul>
 */
@Slf4j
@Component
public class StompEventBroadcaster {

    public static final String TOPIC_LIVE_ATTENDANCE = "/topic/live-attendance";
    public static final String TOPIC_KIOSK_GALLERY = "/topic/kiosk-gallery";
    public static final String TOPIC_KIOSK_GALLERY_PREFIX = "/topic/kiosk-gallery/";
    public static final String TOPIC_KIOSK_STATUS = "/topic/kiosk-status";
    public static final String USER_QUEUE_ENROLLMENT = "/queue/enrollment";
    private static final long DEFAULT_SITE_ID = 1L;

    private final SimpMessagingTemplate messagingTemplate;
    private final UserRepository userRepository;
    private final KioskRepository kioskRepository;
    private final SiteRepository siteRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final EnrollmentSessionRepository enrollmentSessionRepository;
    private final StompSessionRegistry stompSessionRegistry;
    private final AtomicLong fallbackWatermark = new AtomicLong(0L);

    @Autowired
    public StompEventBroadcaster(
            SimpMessagingTemplate messagingTemplate,
            @Autowired(required = false) UserRepository userRepository,
            @Autowired(required = false) KioskRepository kioskRepository,
            @Autowired(required = false) SiteRepository siteRepository,
            @Autowired(required = false) BiometricTemplateRepository biometricTemplateRepository,
            @Autowired(required = false) EnrollmentSessionRepository enrollmentSessionRepository,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry) {
        this.messagingTemplate = messagingTemplate;
        this.userRepository = userRepository;
        this.kioskRepository = kioskRepository;
        this.siteRepository = siteRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.enrollmentSessionRepository = enrollmentSessionRepository;
        this.stompSessionRegistry = stompSessionRegistry;
    }

    public StompEventBroadcaster(SimpMessagingTemplate messagingTemplate) {
        this(messagingTemplate, null, null, null, null, null, null);
    }

    /**
     * Broadcasts a validated attendance punch event to {@code /topic/live-attendance}.
     */
    public void broadcastAttendancePunch(AttendanceLogItem record) {
        if (record == null) {
            return;
        }
        Long siteId = resolveAttendanceSiteId(record);
        messagingTemplate.convertAndSend(TOPIC_LIVE_ATTENDANCE, LiveAttendanceEvent.of(record, siteId));
    }

    /**
     * Broadcasts a multi-template {@code UPSERT_VECTOR} event to each site topic
     * {@code /topic/kiosk-gallery/{siteId}} authorized for {@code employeeId}.
     */
    public void broadcastGalleryVectorAdded(
            Long employeeId,
            String employeeCode,
            String fullName,
            List<Float> vector512,
            List<GalleryUpdateEvent.TemplateItem> templates,
            OffsetDateTime updatedAt) {
        List<GalleryUpdateEvent.TemplateItem> effectiveTemplates = templates;
        if ((effectiveTemplates == null || effectiveTemplates.isEmpty()) && vector512 != null) {
            effectiveTemplates = List.of(new GalleryUpdateEvent.TemplateItem("FRONTAL", vector512));
        }
        Collection<Long> targetSites = resolveTargetSiteIdsForEmployee(employeeId);
        for (Long siteId : targetSites) {
            broadcastGalleryUpsert(siteId, employeeId, employeeCode, fullName, effectiveTemplates, updatedAt);
        }
    }

    /**
     * Legacy single-vector overload delegating to site-partitioned {@code UPSERT_VECTOR}.
     */
    public void broadcastGalleryVectorAdded(
            Long employeeId,
            String employeeCode,
            String fullName,
            List<Float> vector512,
            OffsetDateTime updatedAt) {
        List<GalleryUpdateEvent.TemplateItem> templates = vector512 != null
                ? List.of(new GalleryUpdateEvent.TemplateItem("FRONTAL", vector512))
                : List.of();
        broadcastGalleryVectorAdded(employeeId, employeeCode, fullName, vector512, templates, updatedAt);
    }

    /**
     * Broadcasts {@code UPSERT_VECTOR} to a specific {@code /topic/kiosk-gallery/{siteId}}.
     */
    public void broadcastGalleryUpsert(
            Long siteId,
            Long employeeId,
            String employeeCode,
            String fullName,
            List<GalleryUpdateEvent.TemplateItem> templates,
            OffsetDateTime updatedAt) {
        long effectiveSiteId = siteId != null ? siteId : DEFAULT_SITE_ID;
        long watermark = nextSyncWatermark();
        GalleryUpdateV2Event payload = GalleryUpdateV2Event.upsertVector(
                effectiveSiteId, employeeId, watermark, employeeCode, fullName, templates, updatedAt);
        messagingTemplate.convertAndSend(kioskGalleryTopic(effectiveSiteId), payload);
    }

    /**
     * Broadcasts {@code DELETE_VECTOR} to all site gallery topics authorized for {@code employeeId}.
     */
    public void broadcastGalleryVectorDeleted(Long employeeId, String reason, OffsetDateTime updatedAt) {
        Collection<Long> targetSites = resolveTargetSiteIdsForEmployee(employeeId);
        for (Long siteId : targetSites) {
            broadcastGalleryDelete(siteId, employeeId, reason, updatedAt);
        }
    }

    /**
     * Broadcasts {@code DELETE_VECTOR} to a specific {@code /topic/kiosk-gallery/{siteId}}.
     */
    public void broadcastGalleryDelete(Long siteId, Long employeeId, String reason, OffsetDateTime updatedAt) {
        long effectiveSiteId = siteId != null ? siteId : DEFAULT_SITE_ID;
        long watermark = nextSyncWatermark();
        GalleryUpdateV2Event payload = GalleryUpdateV2Event.deleteVector(
                effectiveSiteId, employeeId, watermark, reason, updatedAt);
        messagingTemplate.convertAndSend(kioskGalleryTopic(effectiveSiteId), payload);
    }

    /**
     * Broadcasts {@code PIN_VERIFIER_INVALIDATED} to {@code /topic/kiosk-gallery/{siteId}} without any PIN hash.
     */
    public void broadcastPinVerifierInvalidated(
            Long siteId, Long employeeId, String reason, OffsetDateTime updatedAt) {
        long effectiveSiteId = siteId != null ? siteId : DEFAULT_SITE_ID;
        long watermark = nextSyncWatermark();
        GalleryUpdateV2Event payload = GalleryUpdateV2Event.pinVerifierInvalidated(
                effectiveSiteId, employeeId, watermark, reason, updatedAt);
        messagingTemplate.convertAndSend(kioskGalleryTopic(effectiveSiteId), payload);
    }

    /**
     * Broadcasts {@code PIN_VERIFIER_SYNC_REQUIRED} to {@code /topic/kiosk-gallery/{siteId}} without any PIN hash.
     */
    public void broadcastPinVerifierSyncRequired(
            Long siteId, Long employeeId, String reason, OffsetDateTime updatedAt) {
        long effectiveSiteId = siteId != null ? siteId : DEFAULT_SITE_ID;
        long watermark = nextSyncWatermark();
        GalleryUpdateV2Event payload = GalleryUpdateV2Event.pinVerifierSyncRequired(
                effectiveSiteId, employeeId, watermark, reason, updatedAt);
        messagingTemplate.convertAndSend(kioskGalleryTopic(effectiveSiteId), payload);
    }

    /**
     * Legacy signature kept for existing callers; never exposes {@code otp} in destination or payload
     * and routes to {@code /user/queue/enrollment}.
     */
    public void broadcastEnrollmentSuccess(
            String otp,
            Long employeeId,
            String employeeCode,
            String fullName,
            int templateCount,
            List<String> poses,
            String message,
            OffsetDateTime activatedAt) {
        EnrollmentSessionMeta sessionMeta = resolveLatestSessionMeta(employeeId);
        Set<String> principals = resolveUserPrincipals(employeeId);
        if (principals.isEmpty()) {
            log.debug("No target principal found for enrollment completion notification employeeId={}", employeeId);
            return;
        }
        for (String principal : principals) {
            broadcastEnrollmentCompleted(
                    principal,
                    sessionMeta.sessionId(),
                    sessionMeta.sessionPurpose(),
                    employeeId,
                    employeeCode,
                    fullName,
                    templateCount,
                    poses,
                    message,
                    activatedAt);
        }
    }

    /**
     * Legacy 4-argument overload delegating to {@code /user/queue/enrollment} without exposing OTP.
     */
    public void broadcastEnrollmentSuccess(String otp, Long employeeId, String message, OffsetDateTime activatedAt) {
        broadcastEnrollmentSuccess(otp, employeeId, null, null, 1, List.of("FRONTAL"), message, activatedAt);
    }

    /**
     * Sends {@link EnrollmentCompletedEvent} to a specific user's {@code /user/queue/enrollment} destination.
     */
    public void broadcastEnrollmentCompleted(
            String principalName,
            Long enrollmentSessionId,
            String sessionPurpose,
            Long employeeId,
            String employeeCode,
            String fullName,
            int templateCount,
            List<String> poses,
            String message,
            OffsetDateTime activatedAt) {
        if (!StringUtils.hasText(principalName)) {
            return;
        }
        EnrollmentCompletedEvent payload = new EnrollmentCompletedEvent(
                EnrollmentCompletedEvent.STATUS_ENROLLMENT_SUCCESS,
                enrollmentSessionId != null ? enrollmentSessionId : 0L,
                StringUtils.hasText(sessionPurpose) ? sessionPurpose : "INITIAL_ENROLL",
                employeeId,
                employeeCode,
                fullName,
                templateCount,
                poses,
                message,
                activatedAt);
        messagingTemplate.convertAndSendToUser(principalName, USER_QUEUE_ENROLLMENT, payload);
    }

    /**
     * Backward-compatible kiosk status broadcast normalizing legacy {@code ONLINE}/{@code OFFLINE}
     * labels and enriching {@code siteId} onto {@code /topic/kiosk-status}.
     */
    public void broadcastKioskStatus(String kioskId, String status, OffsetDateTime lastPingAt) {
        Long siteId = resolveKioskSiteId(kioskId);
        String normalizedStatus = KioskStatusV2Event.normalizeStatus(status);
        messagingTemplate.convertAndSend(
                TOPIC_KIOSK_STATUS,
                new KioskStatusV2Event(kioskId, siteId, normalizedStatus, lastPingAt, null));
    }

    /**
     * Broadcasts a v2 {@link KioskStatusV2Event} onto {@code /topic/kiosk-status}.
     */
    public void broadcastKioskStatus(
            String kioskId,
            Long siteId,
            KioskStatus status,
            OffsetDateTime lastPingAt,
            Integer dlqCount) {
        Long effectiveSiteId = siteId != null ? siteId : resolveKioskSiteId(kioskId);
        String statusName = status != null ? status.name() : KioskStatusV2Event.STATUS_ACTIVE_OFFLINE;
        messagingTemplate.convertAndSend(
                TOPIC_KIOSK_STATUS,
                new KioskStatusV2Event(kioskId, effectiveSiteId, statusName, lastPingAt, dlqCount));
    }

    public static String kioskGalleryTopic(Long siteId) {
        return TOPIC_KIOSK_GALLERY_PREFIX + siteId;
    }

    private Long resolveAttendanceSiteId(AttendanceLogItem record) {
        if (record.siteId() != null) {
            return record.siteId();
        }
        Long kioskSite = resolveKioskSiteId(record.kioskId());
        if (kioskSite != null) {
            return kioskSite;
        }
        if (record.employeeId() != null && userRepository != null) {
            try {
                return userRepository.findById(record.employeeId())
                        .map(u -> u.getSite() != null ? u.getSite().getId() : null)
                        .orElse(null);
            } catch (RuntimeException ex) {
                log.debug("Could not resolve siteId for employeeId={}: {}", record.employeeId(), ex.getMessage());
            }
        }
        return null;
    }

    private Long resolveKioskSiteId(String kioskId) {
        if (!StringUtils.hasText(kioskId) || kioskRepository == null) {
            return null;
        }
        try {
            return kioskRepository.findById(kioskId)
                    .map(Kiosk::getSite)
                    .map(Site::getId)
                    .orElse(null);
        } catch (RuntimeException ex) {
            log.debug("Could not resolve siteId for kioskId={}: {}", kioskId, ex.getMessage());
            return null;
        }
    }

    private Collection<Long> resolveTargetSiteIdsForEmployee(Long employeeId) {
        Set<Long> siteIds = new LinkedHashSet<>();
        if (employeeId != null && userRepository != null) {
            try {
                Optional<User> userOpt = userRepository.findById(employeeId);
                if (userOpt.isPresent()) {
                    User user = userOpt.get();
                    if (user.getSite() != null && user.getSite().getId() != null) {
                        siteIds.add(user.getSite().getId());
                    }
                    try {
                        if (user.getAllowedSites() != null) {
                            for (Site site : user.getAllowedSites()) {
                                if (site != null && site.getId() != null) {
                                    siteIds.add(site.getId());
                                }
                            }
                        }
                    } catch (RuntimeException lazyEx) {
                        log.debug("Could not read allowedSites for employeeId={}: {}", employeeId, lazyEx.getMessage());
                    }
                }
            } catch (RuntimeException ex) {
                log.debug("Could not resolve sites for employeeId={}: {}", employeeId, ex.getMessage());
            }
        }
        if (siteIds.isEmpty() && siteRepository != null) {
            try {
                for (Site activeSite : siteRepository.findByIsActiveTrueOrderBySiteCodeAsc()) {
                    if (activeSite.getId() != null) {
                        siteIds.add(activeSite.getId());
                    }
                }
            } catch (RuntimeException ex) {
                log.debug("Could not list active sites: {}", ex.getMessage());
            }
        }
        if (siteIds.isEmpty()) {
            siteIds.add(DEFAULT_SITE_ID);
        }
        return siteIds;
    }

    private Set<String> resolveUserPrincipals(Long employeeId) {
        Set<String> principals = new LinkedHashSet<>();
        if (employeeId == null) {
            return principals;
        }
        if (stompSessionRegistry != null) {
            principals.addAll(stompSessionRegistry.getPrincipalNamesForUser(employeeId));
        }
        if (userRepository != null) {
            try {
                userRepository.findById(employeeId).ifPresent(user -> {
                    if (StringUtils.hasText(user.getEmail())) {
                        principals.add(user.getEmail());
                    } else if (StringUtils.hasText(user.getEmployeeCode())) {
                        principals.add(user.getEmployeeCode());
                    }
                });
            } catch (RuntimeException ex) {
                log.debug("Could not resolve principal for employeeId={}: {}", employeeId, ex.getMessage());
            }
        }
        return principals;
    }

    private EnrollmentSessionMeta resolveLatestSessionMeta(Long employeeId) {
        if (employeeId != null && enrollmentSessionRepository != null) {
            try {
                List<EnrollmentSession> recent = enrollmentSessionRepository.findTop100ByIsUsedTrueOrderByCreatedAtDesc();
                if (recent != null) {
                    for (EnrollmentSession s : recent) {
                        if (s.getUser() != null && employeeId.equals(s.getUser().getId())) {
                            String purpose = s.getSessionPurpose() != null
                                    ? s.getSessionPurpose().name()
                                    : "INITIAL_ENROLL";
                            return new EnrollmentSessionMeta(s.getId(), purpose);
                        }
                    }
                }
            } catch (RuntimeException ex) {
                log.debug("Could not resolve EnrollmentSession metadata for employeeId={}: {}",
                        employeeId, ex.getMessage());
            }
        }
        return new EnrollmentSessionMeta(0L, "INITIAL_ENROLL");
    }

    private long nextSyncWatermark() {
        if (biometricTemplateRepository != null) {
            try {
                Long seq = biometricTemplateRepository.nextSyncWatermark();
                if (seq != null && seq > 0) {
                    return seq;
                }
            } catch (RuntimeException ex) {
                log.debug("Could not query kiosk_sync_watermark_seq: {}", ex.getMessage());
            }
        }
        return fallbackWatermark.incrementAndGet();
    }

    private record EnrollmentSessionMeta(Long sessionId, String sessionPurpose) {
    }
}
