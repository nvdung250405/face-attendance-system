package com.fas.api.websocket;

import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.enums.KioskStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.websocket.StompSessionRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.simp.SimpMessagingTemplate;

import java.time.OffsetDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pure Mockito Unit Tests for {@link StompEventBroadcaster} (0 Spring Context, 0 DB)
 * covering site resolution fallbacks, watermark sequence fallback, gallery add/delete/pin events,
 * kiosk status normalization, and enrollment completion without OTP leakage.
 */
@ExtendWith(MockitoExtension.class)
class StompEventBroadcasterUnitTest {

    @Mock
    private SimpMessagingTemplate messagingTemplate;

    @Mock
    private UserRepository userRepository;

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    @Mock
    private EnrollmentSessionRepository enrollmentSessionRepository;

    @Mock
    private StompSessionRegistry stompSessionRegistry;

    private StompEventBroadcaster broadcaster;
    private OffsetDateTime now;

    @BeforeEach
    void setUp() {
        broadcaster = new StompEventBroadcaster(
                messagingTemplate,
                userRepository,
                kioskRepository,
                siteRepository,
                biometricTemplateRepository,
                enrollmentSessionRepository,
                stompSessionRegistry);
        now = OffsetDateTime.parse("2026-10-10T08:30:00+07:00");
    }

    private AttendanceLogItem attendanceItem(Long siteId, String kioskId, Long employeeId) {
        return new AttendanceLogItem(
                100L, employeeId, "NV-100", "Nguyen Van A", "Engineering",
                now, PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                AttendanceStatus.ON_TIME, 0, kioskId, 0, siteId, null, null, null, null, false);
    }

    @Nested
    @DisplayName("1. Attendance Punch Broadcast & Site Resolution Fallbacks")
    class AttendancePunchTests {

        @Test
        @DisplayName("Null attendance record is ignored without sending STOMP frame")
        void broadcastAttendancePunch_nullRecord_doesNothing() {
            broadcaster.broadcastAttendancePunch(null);

            verifyNoInteractions(messagingTemplate);
        }

        @Test
        @DisplayName("Uses explicit record.siteId when present without querying repositories")
        void broadcastAttendancePunch_explicitSiteId_sendsDirectSiteId() {
            AttendanceLogItem record = attendanceItem(3L, "KIOSK-01", 10L);

            broadcaster.broadcastAttendancePunch(record);

            ArgumentCaptor<LiveAttendanceEvent> captor = ArgumentCaptor.forClass(LiveAttendanceEvent.class);
            verify(messagingTemplate).convertAndSend(
                    eq(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE), captor.capture());
            assertThat(captor.getValue().siteId()).isEqualTo(3L);
            verifyNoInteractions(kioskRepository, userRepository);
        }

        @Test
        @DisplayName("Falls back to kioskRepository siteId when record.siteId is null")
        void broadcastAttendancePunch_nullRecordSite_resolvesFromKiosk() {
            Site site = Site.builder().id(5L).siteCode("SITE-5").build();
            Kiosk kiosk = Kiosk.builder().id("KIOSK-05").site(site).build();
            when(kioskRepository.findById("KIOSK-05")).thenReturn(Optional.of(kiosk));

            broadcaster.broadcastAttendancePunch(attendanceItem(null, "KIOSK-05", 10L));

            ArgumentCaptor<LiveAttendanceEvent> captor = ArgumentCaptor.forClass(LiveAttendanceEvent.class);
            verify(messagingTemplate).convertAndSend(
                    eq(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE), captor.capture());
            assertThat(captor.getValue().siteId()).isEqualTo(5L);
        }

        @Test
        @DisplayName("Falls back to userRepository siteId when kiosk lookup fails, and tolerates user lookup error")
        void broadcastAttendancePunch_kioskLookupFails_fallsBackToUserAndToleratesExceptions() {
            Site userSite = Site.builder().id(7L).siteCode("SITE-7").build();
            User user = User.builder().id(10L).site(userSite).build();
            when(kioskRepository.findById("KIOSK-ERR")).thenThrow(new RuntimeException("db timeout"));
            when(userRepository.findById(10L)).thenReturn(Optional.of(user));

            broadcaster.broadcastAttendancePunch(attendanceItem(null, "KIOSK-ERR", 10L));

            ArgumentCaptor<LiveAttendanceEvent> captor = ArgumentCaptor.forClass(LiveAttendanceEvent.class);
            verify(messagingTemplate).convertAndSend(
                    eq(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE), captor.capture());
            assertThat(captor.getValue().siteId()).isEqualTo(7L);

            when(userRepository.findById(11L)).thenThrow(new RuntimeException("user db error"));
            broadcaster.broadcastAttendancePunch(attendanceItem(null, "", 11L));

            ArgumentCaptor<LiveAttendanceEvent> captor2 = ArgumentCaptor.forClass(LiveAttendanceEvent.class);
            verify(messagingTemplate, times(2)).convertAndSend(
                    eq(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE), captor2.capture());
            assertThat(captor2.getAllValues().get(1).siteId()).isNull();
        }
    }

    @Nested
    @DisplayName("2. Gallery Upsert, Delete, PIN Invalidation & Watermark Fallback")
    class GalleryAndPinEventsTests {

        @Test
        @DisplayName("broadcastGalleryVectorAdded routes to primary + allowedSites and uses DB watermark sequence")
        void broadcastGalleryVectorAdded_userWithAllowedSites_broadcastsToAllUniqueSites() {
            Site site1 = Site.builder().id(1L).siteCode("S1").build();
            Site site2 = Site.builder().id(2L).siteCode("S2").build();
            Site nullIdSite = Site.builder().id(null).siteCode("S-NULL").build();
            Set<Site> allowed = new LinkedHashSet<>();
            allowed.add(site1);
            allowed.add(site2);
            allowed.add(nullIdSite);
            User user = User.builder().id(42L).site(site1).allowedSites(allowed).build();

            when(userRepository.findById(42L)).thenReturn(Optional.of(user));
            when(biometricTemplateRepository.nextSyncWatermark()).thenReturn(101L, 102L);

            broadcaster.broadcastGalleryVectorAdded(42L, "NV-42", "Alice", List.of(0.1f, 0.2f), List.of(), now);

            ArgumentCaptor<GalleryUpdateV2Event> captor = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/1"), captor.capture());
            assertThat(captor.getValue().watermark()).isEqualTo(101L);
            assertThat(captor.getValue().templates()).hasSize(1);
            assertThat(captor.getValue().templates().get(0).poseType()).isEqualTo("FRONTAL");

            ArgumentCaptor<GalleryUpdateV2Event> captor2 = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/2"), captor2.capture());
            assertThat(captor2.getValue().watermark()).isEqualTo(102L);
        }

        @Test
        @DisplayName("Legacy 5-arg broadcastGalleryVectorAdded handles null vector and lazy allowedSites failure")
        void broadcastGalleryVectorAdded_legacyOverloadAndLazyException_fallsBackCleanly() {
            Site primary = Site.builder().id(3L).siteCode("S3").build();
            User lazyUser = mock(User.class);
            when(lazyUser.getSite()).thenReturn(primary);
            when(lazyUser.getAllowedSites()).thenThrow(new RuntimeException("LazyInitializationException"));
            when(userRepository.findById(50L)).thenReturn(Optional.of(lazyUser));
            when(biometricTemplateRepository.nextSyncWatermark()).thenThrow(new RuntimeException("seq missing"));

            broadcaster.broadcastGalleryVectorAdded(50L, "NV-50", "Bob", null, now);

            ArgumentCaptor<GalleryUpdateV2Event> captor = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/3"), captor.capture());
            assertThat(captor.getValue().watermark()).isEqualTo(1L);
            assertThat(captor.getValue().templates()).isEmpty();
        }

        @Test
        @DisplayName("broadcastGalleryVectorDeleted falls back to active sites then DEFAULT_SITE_ID=1 when user lookup fails")
        void broadcastGalleryVectorDeleted_siteResolutionFallbacks_coverActiveSitesAndDefault() {
            when(userRepository.findById(60L)).thenThrow(new RuntimeException("db error"));
            when(siteRepository.findByIsActiveTrueOrderBySiteCodeAsc())
                    .thenReturn(List.of(Site.builder().id(9L).siteCode("S9").build()));
            when(biometricTemplateRepository.nextSyncWatermark()).thenReturn(0L);

            broadcaster.broadcastGalleryVectorDeleted(60L, "TERMINATED", now);

            ArgumentCaptor<GalleryUpdateV2Event> captor = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/9"), captor.capture());
            assertThat(captor.getValue().watermark()).isEqualTo(1L);
            assertThat(captor.getValue().reason()).isEqualTo("TERMINATED");

            // Now test fallback to DEFAULT_SITE_ID=1 when siteRepository throws
            when(siteRepository.findByIsActiveTrueOrderBySiteCodeAsc()).thenThrow(new RuntimeException("site error"));
            broadcaster.broadcastGalleryVectorDeleted(60L, "CONSENT_WITHDRAWN", now);

            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/1"), any(GalleryUpdateV2Event.class));
        }

        @Test
        @DisplayName("PIN verifier invalidated & sync required default null siteId to 1 and use 1-arg constructor fallback watermark")
        void broadcastPinVerifierEvents_nullSiteIdAndMinimalConstructor_defaultsToSite1() {
            StompEventBroadcaster minimal = new StompEventBroadcaster(messagingTemplate);

            minimal.broadcastPinVerifierInvalidated(null, 88L, "PIN_LOCKED", now);
            minimal.broadcastPinVerifierSyncRequired(4L, 88L, "PIN_ROTATED", now);
            minimal.broadcastGalleryUpsert(null, 88L, "NV-88", "Carol",
                    List.of(new GalleryUpdateEvent.TemplateItem("FRONTAL", List.of(1.0f))), now);
            minimal.broadcastGalleryDelete(null, 88L, "REVOKED", now);

            ArgumentCaptor<GalleryUpdateV2Event> invCaptor = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate, times(3)).convertAndSend(eq("/topic/kiosk-gallery/1"), invCaptor.capture());
            assertThat(invCaptor.getAllValues().get(0).watermark()).isEqualTo(1L);
            assertThat(invCaptor.getAllValues().get(0).reason()).isEqualTo("PIN_LOCKED");

            ArgumentCaptor<GalleryUpdateV2Event> syncCaptor = ArgumentCaptor.forClass(GalleryUpdateV2Event.class);
            verify(messagingTemplate).convertAndSend(eq("/topic/kiosk-gallery/4"), syncCaptor.capture());
            assertThat(syncCaptor.getValue().watermark()).isEqualTo(2L);
            assertThat(syncCaptor.getValue().reason()).isEqualTo("PIN_ROTATED");
        }
    }

    @Nested
    @DisplayName("3. Enrollment Completed (Zero OTP Leakage) & Kiosk Status")
    class EnrollmentAndKioskStatusTests {

        @Test
        @DisplayName("broadcastEnrollmentSuccess routes to registry + email principals without leaking OTP")
        void broadcastEnrollmentSuccess_withPrincipalsAndSession_neverExposesOtp() {
            User user = User.builder().id(77L).email("emp77@fas.com").employeeCode("NV-77").build();
            EnrollmentSession session = EnrollmentSession.builder()
                    .id(900L)
                    .user(user)
                    .sessionPurpose(EnrollmentPurpose.RE_ENROLL)
                    .build();

            when(enrollmentSessionRepository.findTop100ByIsUsedTrueOrderByCreatedAtDesc())
                    .thenReturn(List.of(session));
            when(stompSessionRegistry.getPrincipalNamesForUser(77L)).thenReturn(Set.of("ws-principal-77"));
            when(userRepository.findById(77L)).thenReturn(Optional.of(user));

            broadcaster.broadcastEnrollmentSuccess("654321", 77L, "NV-77", "Dave", 3,
                    List.of("FRONTAL", "LEFT_TILT", "RIGHT_TILT"), "Done", now);

            ArgumentCaptor<EnrollmentCompletedEvent> captor = ArgumentCaptor.forClass(EnrollmentCompletedEvent.class);
            verify(messagingTemplate).convertAndSendToUser(
                    eq("ws-principal-77"), eq(StompEventBroadcaster.USER_QUEUE_ENROLLMENT), captor.capture());
            verify(messagingTemplate).convertAndSendToUser(
                    eq("emp77@fas.com"), eq(StompEventBroadcaster.USER_QUEUE_ENROLLMENT), any(EnrollmentCompletedEvent.class));

            EnrollmentCompletedEvent sent = captor.getValue();
            assertThat(sent.enrollmentSessionId()).isEqualTo(900L);
            assertThat(sent.sessionPurpose()).isEqualTo("RE_ENROLL");
            assertThat(sent.toString()).doesNotContain("654321");
        }

        @Test
        @DisplayName("Legacy 4-arg broadcastEnrollmentSuccess falls back to employeeCode and handles missing principals/exceptions")
        void broadcastEnrollmentSuccess_legacy4ArgAndFallbacks_handlesEmployeeCodeAndNoPrincipals() {
            User noEmailUser = User.builder().id(78L).email("  ").employeeCode("NV-78").build();
            when(enrollmentSessionRepository.findTop100ByIsUsedTrueOrderByCreatedAtDesc())
                    .thenThrow(new RuntimeException("session db error"));
            when(stompSessionRegistry.getPrincipalNamesForUser(78L)).thenReturn(Set.of());
            when(userRepository.findById(78L)).thenReturn(Optional.of(noEmailUser));

            broadcaster.broadcastEnrollmentSuccess("111222", 78L, "OK", now);

            ArgumentCaptor<EnrollmentCompletedEvent> captor = ArgumentCaptor.forClass(EnrollmentCompletedEvent.class);
            verify(messagingTemplate).convertAndSendToUser(
                    eq("NV-78"), eq(StompEventBroadcaster.USER_QUEUE_ENROLLMENT), captor.capture());
            assertThat(captor.getValue().enrollmentSessionId()).isEqualTo(0L);
            assertThat(captor.getValue().sessionPurpose()).isEqualTo("INITIAL_ENROLL");

            // Null employeeId -> no principals -> no send
            broadcaster.broadcastEnrollmentSuccess("111222", null, "OK", now);
            // Blank principalName in direct call -> no send
            broadcaster.broadcastEnrollmentCompleted("   ", null, "", 78L, "NV-78", "Test", 1, List.of(), "OK", now);
            verify(messagingTemplate, times(1)).convertAndSendToUser(anyString(), anyString(), any());
        }

        @Test
        @DisplayName("broadcastKioskStatus normalizes legacy status and supports v2 overload with null site/status fallback")
        void broadcastKioskStatus_legacyAndV2Overloads_publishNormalizedEvents() {
            Site site = Site.builder().id(4L).siteCode("SITE-4").build();
            when(kioskRepository.findById("KIOSK-04"))
                    .thenReturn(Optional.of(Kiosk.builder().id("KIOSK-04").site(site).build()));

            broadcaster.broadcastKioskStatus("KIOSK-04", "ONLINE", now);
            broadcaster.broadcastKioskStatus("KIOSK-04", 4L, KioskStatus.ACTIVE_ONLINE, now, 3);
            broadcaster.broadcastKioskStatus("KIOSK-04", null, null, now, 0);

            ArgumentCaptor<KioskStatusV2Event> captor = ArgumentCaptor.forClass(KioskStatusV2Event.class);
            verify(messagingTemplate, times(3)).convertAndSend(
                    eq(StompEventBroadcaster.TOPIC_KIOSK_STATUS), captor.capture());

            List<KioskStatusV2Event> events = captor.getAllValues();
            assertThat(events.get(0).siteId()).isEqualTo(4L);
            assertThat(events.get(0).status()).isEqualTo(KioskStatusV2Event.STATUS_ACTIVE_ONLINE);
            assertThat(events.get(1).dlqCount()).isEqualTo(3);
            assertThat(events.get(2).siteId()).isEqualTo(4L);
            assertThat(events.get(2).status()).isEqualTo(KioskStatusV2Event.STATUS_ACTIVE_OFFLINE);
            verify(messagingTemplate, never()).convertAndSend(eq(StompEventBroadcaster.TOPIC_KIOSK_GALLERY), any(Object.class));
        }
    }
}
