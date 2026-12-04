package com.fas.integration;

import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import com.fas.security.websocket.StompSessionRegistry;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.Message;
import org.springframework.messaging.converter.AbstractMessageConverter;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.util.MimeType;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * End-to-end STOMP 1.2 WebSocket PostgreSQL 16 integration tests verifying v2 payload schemas,
 * site-partitioned kiosk gallery isolation, {@code /user/queue/enrollment} delivery without
 * raw OTP, structured STOMP {@code ERROR} frames on unauthorized {@code SUBSCRIBE}, and forced
 * disconnect via {@link StompSessionRegistry}.
 */
class StompEventBroadcasterIT extends AbstractPostgresIT {

    private static final long AWAIT_TIMEOUT_MILLIS = 5_000L;

    @LocalServerPort
    private int port;

    @Autowired
    private StompEventBroadcaster broadcaster;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private StompSessionRegistry stompSessionRegistry;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private WebSocketStompClient stompClient;
    private StompSession adminSession;
    private StompSession kioskSession;
    private StompSession employeeSession;

    private Site site1;
    private User testEmployee;

    @BeforeEach
    void setUp() throws Exception {
        site1 = siteRepository.save(Site.builder()
                .siteCode("SITE-STOMP-1")
                .siteName("Site Stomp 1")
                .timezone("Asia/Ho_Chi_Minh")
                .isActive(true)
                .build());

        kioskRepository.save(Kiosk.builder()
                .id("KIOSK-STOMP-01")
                .site(site1)
                .locationName("Gate 1")
                .secretTokenHash(passwordEncoder.encode("kiosk-secret-v2"))
                .isActive(true)
                .build());

        testEmployee = userRepository.save(User.builder()
                .employeeCode("EMP-STOMP-1")
                .fullName("Nguyen Van Stomp")
                .email("emp.stomp@fas.com")
                .passwordHash(passwordEncoder.encode("Pass@1234"))
                .site(site1)
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build());

        stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        stompClient.setMessageConverter(new JsonBodyMessageConverter());

        adminSession = connectUser("/ws-attendance", "admin@fas.com", "ADMIN", new LinkedBlockingQueue<>());
        employeeSession = connectUser("/ws-attendance", testEmployee.getEmail(), "EMPLOYEE", new LinkedBlockingQueue<>());
        kioskSession = connectKiosk("/ws", "KIOSK-STOMP-01", "kiosk-secret-v2", new LinkedBlockingQueue<>());
    }

    @AfterEach
    void tearDown() {
        disconnectQuietly(adminSession);
        disconnectQuietly(employeeSession);
        disconnectQuietly(kioskSession);
        if (stompClient != null) {
            stompClient.stop();
        }
    }

    @Test
    @DisplayName("v2 LiveAttendanceEvent broadcast onto /topic/live-attendance includes siteId, captureSource, and backward-compatible department")
    void broadcastsAttendancePunchEvent() {
        BlockingQueue<String> received = subscribe(adminSession, StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE);

        String payload = awaitPayload(received, () -> broadcaster.broadcastAttendancePunch(samplePunch()));

        assertThat(payload)
                .contains("\"eventType\":\"ATTENDANCE_PUNCHED\"")
                .contains("\"recordId\":98231")
                .contains("\"employeeId\":1042")
                .contains("\"employeeCode\":\"NV-1042\"")
                .contains("\"fullName\":\"Ngô Văn Dũng\"")
                .contains("\"siteId\":" + site1.getId())
                .contains("\"departmentId\":12")
                .contains("\"departmentName\":\"Phòng Kỹ thuật\"")
                .contains("\"department\":\"Phòng Kỹ thuật\"")
                .contains("\"siteTimezone\":\"Asia/Ho_Chi_Minh\"")
                .contains("\"workDate\":\"2026-10-03\"")
                .contains("\"punchType\":\"CHECK_IN\"")
                .contains("\"captureSource\":\"KIOSK_FACE\"")
                .contains("\"status\":\"ON_TIME\"")
                .contains("\"lateMinutes\":0")
                .contains("\"overtimeMinutes\":0")
                .contains("\"isOfflineSync\":false")
                .contains("\"kioskId\":\"KIOSK-HN-01\"");
    }

    @Test
    @DisplayName("v2 GalleryUpdateV2Event UPSERT_VECTOR and DELETE_VECTOR are site-partitioned to /topic/kiosk-gallery/{siteId}")
    void broadcastsSitePartitionedGalleryUpdatesToAuthorizedKiosk() {
        String siteTopic = StompEventBroadcaster.kioskGalleryTopic(site1.getId());
        BlockingQueue<String> kioskQueue = subscribe(kioskSession, siteTopic);

        List<Float> frontalVec = List.of(0.0412f, -0.0521f, 0.0189f);
        List<GalleryUpdateEvent.TemplateItem> templates = List.of(
                new GalleryUpdateEvent.TemplateItem("FRONTAL", frontalVec),
                new GalleryUpdateEvent.TemplateItem("LEFT_TILT", List.of(-0.012f, 0.034f, 0.056f)),
                new GalleryUpdateEvent.TemplateItem("RIGHT_TILT", List.of(0.078f, -0.090f, 0.012f))
        );

        String upsertPayload = awaitPayload(kioskQueue, () -> broadcaster.broadcastGalleryVectorAdded(
                testEmployee.getId(),
                testEmployee.getEmployeeCode(),
                testEmployee.getFullName(),
                frontalVec,
                templates,
                OffsetDateTime.parse("2026-10-03T08:41:05.320+07:00")));

        assertThat(upsertPayload)
                .contains("\"action\":\"UPSERT_VECTOR\"")
                .contains("\"siteId\":" + site1.getId())
                .contains("\"employeeId\":" + testEmployee.getId())
                .contains("\"watermark\":")
                .contains("\"templates\":[")
                .contains("\"poseType\":\"FRONTAL\"")
                .doesNotContain("pinHash")
                .doesNotContain("pinVerifier");

        broadcaster.broadcastGalleryVectorDeleted(
                testEmployee.getId(),
                "CONSENT_WITHDRAWN",
                OffsetDateTime.parse("2026-10-03T09:00:00.000+07:00"));
        String deletePayload = awaitMatchingFrame(kioskQueue, "\"action\":\"DELETE_VECTOR\"");

        assertThat(deletePayload)
                .contains("\"action\":\"DELETE_VECTOR\"")
                .contains("\"siteId\":" + site1.getId())
                .contains("\"employeeId\":" + testEmployee.getId())
                .contains("\"reason\":\"CONSENT_WITHDRAWN\"")
                .contains("\"watermark\":");

        broadcaster.broadcastPinVerifierSyncRequired(
                site1.getId(),
                testEmployee.getId(),
                "PIN_CHANGED",
                OffsetDateTime.parse("2026-10-03T09:05:00.000+07:00"));
        String pinSignalPayload = awaitMatchingFrame(kioskQueue, "\"action\":\"PIN_VERIFIER_SYNC_REQUIRED\"");

        assertThat(pinSignalPayload)
                .contains("\"action\":\"PIN_VERIFIER_SYNC_REQUIRED\"")
                .contains("\"siteId\":" + site1.getId())
                .doesNotContain("pinVerifierHash")
                .doesNotContain("encryptedPinKdf");
    }

    @Test
    @DisplayName("v2 EnrollmentCompletedEvent routes to /user/queue/enrollment without raw OTP or face vector")
    void broadcastsEnrollmentCompleted_UserScopedWithoutOtp() {
        BlockingQueue<String> received = subscribe(employeeSession, "/user/queue/enrollment");

        String secretOtp = "839201";
        String payload = awaitPayload(received, () -> broadcaster.broadcastEnrollmentSuccess(
                secretOtp,
                testEmployee.getId(),
                testEmployee.getEmployeeCode(),
                testEmployee.getFullName(),
                3,
                List.of("FRONTAL", "LEFT_TILT", "RIGHT_TILT"),
                "Đăng ký thành công 3 góc khuôn mặt!",
                OffsetDateTime.parse("2026-10-03T08:41:05.320+07:00")));

        assertThat(payload)
                .contains("\"status\":\"ENROLLMENT_SUCCESS\"")
                .contains("\"enrollmentSessionId\":")
                .contains("\"sessionPurpose\":\"INITIAL_ENROLL\"")
                .contains("\"employeeId\":" + testEmployee.getId())
                .contains("\"templateCount\":3")
                .contains("\"poses\":[\"FRONTAL\",\"LEFT_TILT\",\"RIGHT_TILT\"]")
                .doesNotContain(secretOtp)
                .doesNotContain("\"otp\"")
                .doesNotContain("vector512");
    }

    @Test
    @DisplayName("v2 KioskStatusV2Event broadcast onto /topic/kiosk-status normalizes status and includes siteId")
    void broadcastsKioskStatusEvent() {
        BlockingQueue<String> received = subscribe(adminSession, StompEventBroadcaster.TOPIC_KIOSK_STATUS);

        String payload = awaitPayload(received, () -> broadcaster.broadcastKioskStatus(
                "KIOSK-STOMP-01",
                "ONLINE",
                OffsetDateTime.parse("2026-10-13T08:45:00.000+07:00")));

        assertThat(payload)
                .contains("\"kioskId\":\"KIOSK-STOMP-01\"")
                .contains("\"siteId\":" + site1.getId())
                .contains("\"status\":\"ACTIVE_ONLINE\"")
                .contains("\"lastPingAt\":\"2026-10-13T08:45:00+07:00\"");
    }

    @Test
    @DisplayName("Unauthorized SUBSCRIBE emits structured STOMP ERROR frame (UNAUTHORIZED_TOPIC & FORBIDDEN_SITE_SCOPE)")
    void unauthorizedSubscribeEmitsStompErrorFrame() throws Exception {
        BlockingQueue<String> adminErrors = new LinkedBlockingQueue<>();
        StompSession errAdmin = connectUser("/ws-attendance", "admin2@fas.com", "ADMIN", adminErrors);
        try {
            errAdmin.subscribe("/topic/kiosk-gallery/" + site1.getId(), noopHandler());
            String adminErrorPayload = awaitQueueHead(adminErrors);
            assertThat(adminErrorPayload)
                    .isNotNull()
                    .contains("\"code\":\"UNAUTHORIZED_TOPIC\"");
        } finally {
            disconnectQuietly(errAdmin);
        }

        BlockingQueue<String> kioskErrors = new LinkedBlockingQueue<>();
        StompSession errKiosk = connectKiosk("/ws", "KIOSK-STOMP-01", "kiosk-secret-v2", kioskErrors);
        try {
            long wrongSiteId = site1.getId() + 999L;
            errKiosk.subscribe("/topic/kiosk-gallery/" + wrongSiteId, noopHandler());
            String kioskErrorPayload = awaitQueueHead(kioskErrors);
            assertThat(kioskErrorPayload)
                    .isNotNull()
                    .contains("\"code\":\"FORBIDDEN_SITE_SCOPE\"");
        } finally {
            disconnectQuietly(errKiosk);
        }
    }

    @Test
    @DisplayName("Forced disconnect sends STOMP ERROR frame (ROLE_CHANGED) and closes live WebSocket session")
    void forcedDisconnectSendsErrorFrameAndClosesSession() throws Exception {
        BlockingQueue<String> userErrors = new LinkedBlockingQueue<>();
        StompSession targetSession = connectUser(
                "/ws-attendance", testEmployee.getEmail(), "EMPLOYEE", userErrors);
        try {
            Awaitility.await()
                    .atMost(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS)
                    .until(() -> stompSessionRegistry.getUserSessionIds(testEmployee.getId()).size() >= 2);

            int disconnected = stompSessionRegistry.disconnectUserSessions(
                    testEmployee.getId(),
                    StompErrorPayload.CODE_ROLE_CHANGED,
                    "Role changed by admin");
            assertThat(disconnected).isGreaterThanOrEqualTo(1);

            String errFrame = awaitQueueHead(userErrors);
            assertThat(errFrame)
                    .isNotNull()
                    .contains("\"code\":\"ROLE_CHANGED\"");
        } finally {
            disconnectQuietly(targetSession);
        }
    }

    private StompSession connectUser(
            String endpoint,
            String username,
            String role,
            BlockingQueue<String> errorQueue) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + jwtTokenProvider.generateToken(username, role));
        return stompClient
                .connectAsync(
                        "ws://localhost:" + port + endpoint,
                        new WebSocketHttpHeaders(),
                        connectHeaders,
                        errorCapturingHandler(errorQueue))
                .get(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS);
    }

    private StompSession connectKiosk(
            String endpoint,
            String kioskId,
            String kioskSecret,
            BlockingQueue<String> errorQueue) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("X-Kiosk-Id", kioskId);
        connectHeaders.add("X-Kiosk-Secret", kioskSecret);
        return stompClient
                .connectAsync(
                        "ws://localhost:" + port + endpoint,
                        new WebSocketHttpHeaders(),
                        connectHeaders,
                        errorCapturingHandler(errorQueue))
                .get(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS);
    }

    private StompSessionHandlerAdapter errorCapturingHandler(BlockingQueue<String> errorQueue) {
        return new StompSessionHandlerAdapter() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                if (payload != null) {
                    errorQueue.add(payload.toString());
                } else if (headers != null && headers.getFirst("message") != null) {
                    errorQueue.add(headers.getFirst("message"));
                }
            }

            @Override
            public void handleException(
                    StompSession session,
                    StompCommand command,
                    StompHeaders headers,
                    byte[] payload,
                    Throwable exception) {
                if (payload != null && payload.length > 0) {
                    errorQueue.add(new String(payload, StandardCharsets.UTF_8));
                } else if (headers != null && headers.getFirst("message") != null) {
                    errorQueue.add(headers.getFirst("message"));
                }
            }
        };
    }

    private StompFrameHandler noopHandler() {
        return new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
            }
        };
    }

    private BlockingQueue<String> subscribe(StompSession targetSession, String destination) {
        BlockingQueue<String> received = new LinkedBlockingQueue<>();
        targetSession.subscribe(destination, new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                received.add((String) payload);
            }
        });
        return received;
    }

    private String awaitPayload(BlockingQueue<String> received, Runnable broadcastAction) {
        Awaitility.await()
                .atMost(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS)
                .pollInterval(250, TimeUnit.MILLISECONDS)
                .until(() -> {
                    broadcastAction.run();
                    return received.peek() != null;
                });
        return received.poll();
    }

    private String awaitQueueHead(BlockingQueue<String> queue) {
        Awaitility.await()
                .atMost(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS)
                .until(() -> queue.peek() != null);
        return queue.poll();
    }

    private String awaitMatchingFrame(BlockingQueue<String> queue, String expectedSubstring) {
        java.util.concurrent.atomic.AtomicReference<String> matched = new java.util.concurrent.atomic.AtomicReference<>();
        Awaitility.await()
                .atMost(AWAIT_TIMEOUT_MILLIS, TimeUnit.MILLISECONDS)
                .until(() -> {
                    String frame;
                    while ((frame = queue.poll()) != null) {
                        if (frame.contains(expectedSubstring)) {
                            matched.set(frame);
                            return true;
                        }
                    }
                    return false;
                });
        return matched.get();
    }

    private void disconnectQuietly(StompSession session) {
        if (session != null && session.isConnected()) {
            try {
                session.disconnect();
            } catch (Exception ignored) {
                // ignore disconnect errors during teardown
            }
        }
    }

    private AttendanceLogItem samplePunch() {
        return new AttendanceLogItem(
                98231L,
                1042L,
                "NV-1042",
                "Ngô Văn Dũng",
                "Phòng Kỹ thuật",
                OffsetDateTime.parse("2026-10-03T08:29:45.120+07:00"),
                PunchType.CHECK_IN,
                VerificationMethod.VERIFICATION_FACE,
                AttendanceStatus.ON_TIME,
                0,
                "KIOSK-HN-01",
                0,
                site1.getId(),
                12L,
                CaptureSource.KIOSK_FACE,
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 10, 3),
                false);
    }

    private static final class JsonBodyMessageConverter extends AbstractMessageConverter {

        private JsonBodyMessageConverter() {
            super(new MimeType("application", "json"));
        }

        @Override
        protected boolean supports(Class<?> clazz) {
            return String.class == clazz;
        }

        @Override
        protected Object convertFromInternal(Message<?> message, Class<?> targetClass, Object conversionHint) {
            return new String((byte[]) message.getPayload(), StandardCharsets.UTF_8);
        }
    }
}
