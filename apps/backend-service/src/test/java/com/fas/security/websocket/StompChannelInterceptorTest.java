package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.security.Principal;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/**
 * Unit tests for STOMP v2 authentication, {@code token_version}/status validation,
 * site-partitioned topic authorization, and session registry lifecycle in {@link StompChannelInterceptor}.
 */
@ExtendWith(MockitoExtension.class)
class StompChannelInterceptorTest {

    @Mock
    private JwtTokenProvider jwtTokenProvider;

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private EnrollmentSessionRepository enrollmentSessionRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private MessageChannel messageChannel;

    private StompSessionRegistry sessionRegistry;
    private StompChannelInterceptor interceptor;
    private Kiosk activeKioskSite1;
    private Site site1;

    @BeforeEach
    void setUp() {
        sessionRegistry = new StompSessionRegistry();
        interceptor = new StompChannelInterceptor(
                jwtTokenProvider,
                kioskRepository,
                passwordEncoder,
                enrollmentSessionRepository,
                userRepository,
                sessionRegistry);

        site1 = Site.builder().id(1L).siteCode("SITE-HN").siteName("Ha Noi").build();
        activeKioskSite1 = Kiosk.builder()
                .id("KIOSK-HN-01")
                .site(site1)
                .locationName("Sảnh Tòa Nhà Hà Nội")
                .secretTokenHash("$2a$12$hashedSecretKey123")
                .isActive(true)
                .build();
    }

    private Message<?> createStompMessage(StompCommand command, Principal user, String destination, String sessionId) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
        accessor.setLeaveMutable(true);
        if (sessionId != null) {
            accessor.setSessionId(sessionId);
        }
        if (user != null) {
            accessor.setUser(user);
        }
        if (destination != null) {
            accessor.setDestination(destination);
        }
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private Message<?> createConnectMessage(
            String sessionId, String authHeader, String kioskId, String kioskSecret) {
        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.CONNECT);
        accessor.setLeaveMutable(true);
        if (sessionId != null) {
            accessor.setSessionId(sessionId);
        }
        if (authHeader != null) {
            accessor.setNativeHeader("Authorization", authHeader);
        }
        if (kioskId != null) {
            accessor.setNativeHeader("X-Kiosk-Id", kioskId);
        }
        if (kioskSecret != null) {
            accessor.setNativeHeader("X-Kiosk-Secret", kioskSecret);
        }
        return MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
    }

    private Principal createPrincipal(String name, String role) {
        return new UsernamePasswordAuthenticationToken(
                name,
                null,
                List.of(new SimpleGrantedAuthority(role))
        );
    }

    private Principal createKioskPrincipal(String kioskId, Long siteId) {
        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
                "KIOSK:" + kioskId,
                null,
                List.of(new SimpleGrantedAuthority("ROLE_KIOSK"))
        );
        auth.setDetails(new StompSessionDetails(null, kioskId, siteId, "ROLE_KIOSK", null));
        return auth;
    }

    @Nested
    @DisplayName("1. CONNECT Authentication & Session Registry")
    class ConnectAuthenticationTests {

        @Test
        @DisplayName("Valid JWT with active user and matching token_version succeeds and registers user session")
        void connect_ValidJwt_ActiveUser_SuccessAndRegistersSession() {
            String token = "valid.jwt.token";
            User hrUser = User.builder()
                    .id(42L)
                    .email("hr.manager@fas.com")
                    .role(Role.HR_MANAGER)
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .tokenVersion(3)
                    .site(site1)
                    .build();

            when(jwtTokenProvider.validateToken(token)).thenReturn(true);
            when(jwtTokenProvider.getUsernameFromToken(token)).thenReturn("hr.manager@fas.com");
            when(jwtTokenProvider.getRoleFromToken(token)).thenReturn("HR_MANAGER");
            when(jwtTokenProvider.getTokenVersionFromToken(token)).thenReturn(3);
            when(userRepository.findByEmail("hr.manager@fas.com")).thenReturn(Optional.of(hrUser));

            Message<?> message = createConnectMessage("sess-user-1", "Bearer " + token, null, null);
            Message<?> result = interceptor.preSend(message, messageChannel);

            assertThat(result).isNotNull();
            StompHeaderAccessor accessor = StompHeaderAccessor.wrap(result);
            assertThat(accessor.getUser()).isNotNull();
            assertThat(accessor.getUser().getName()).isEqualTo("hr.manager@fas.com");

            Authentication auth = (Authentication) accessor.getUser();
            assertThat(auth.getAuthorities()).extracting("authority").containsExactly("ROLE_HR_MANAGER");
            assertThat(sessionRegistry.getUserSessionIds(42L)).containsExactly("sess-user-1");
            assertThat(sessionRegistry.getSession("sess-user-1")).isPresent()
                    .get()
                    .satisfies(reg -> {
                        assertThat(reg.userId()).isEqualTo(42L);
                        assertThat(reg.siteId()).isEqualTo(1L);
                        assertThat(reg.tokenVersion()).isEqualTo(3);
                    });
        }

        @Test
        @DisplayName("Stale token_version is rejected with SESSION_REVOKED")
        void connect_StaleTokenVersion_ThrowsSessionRevoked() {
            String token = "stale.jwt.token";
            User user = User.builder()
                    .id(42L)
                    .email("emp@fas.com")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .tokenVersion(5)
                    .build();

            when(jwtTokenProvider.validateToken(token)).thenReturn(true);
            when(jwtTokenProvider.getUsernameFromToken(token)).thenReturn("emp@fas.com");
            when(jwtTokenProvider.getRoleFromToken(token)).thenReturn("EMPLOYEE");
            when(jwtTokenProvider.getTokenVersionFromToken(token)).thenReturn(4);
            when(userRepository.findByEmail("emp@fas.com")).thenReturn(Optional.of(user));

            Message<?> message = createConnectMessage("sess-stale", "Bearer " + token, null, null);

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_SESSION_REVOKED));
            assertThat(sessionRegistry.getActiveSessionCount()).isZero();
        }

        @Test
        @DisplayName("Suspended or terminated user is rejected with SESSION_REVOKED")
        void connect_InactiveUser_ThrowsSessionRevoked() {
            String token = "valid.jwt.token";
            User suspended = User.builder()
                    .id(55L)
                    .email("suspended@fas.com")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.SUSPENDED)
                    .employmentStatus(EmploymentStatus.SUSPENDED)
                    .tokenVersion(1)
                    .build();

            when(jwtTokenProvider.validateToken(token)).thenReturn(true);
            when(jwtTokenProvider.getUsernameFromToken(token)).thenReturn("suspended@fas.com");
            when(jwtTokenProvider.getRoleFromToken(token)).thenReturn("EMPLOYEE");
            when(jwtTokenProvider.getTokenVersionFromToken(token)).thenReturn(1);
            when(userRepository.findByEmail("suspended@fas.com")).thenReturn(Optional.of(suspended));

            Message<?> message = createConnectMessage("sess-susp", "Bearer " + token, null, null);

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_SESSION_REVOKED));
        }

        @Test
        @DisplayName("Role mismatch between JWT and DB is rejected with ROLE_CHANGED")
        void connect_RoleChangedInDb_ThrowsRoleChanged() {
            String token = "valid.jwt.token";
            User promoted = User.builder()
                    .id(66L)
                    .email("emp@fas.com")
                    .role(Role.ADMIN)
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .tokenVersion(1)
                    .build();

            when(jwtTokenProvider.validateToken(token)).thenReturn(true);
            when(jwtTokenProvider.getUsernameFromToken(token)).thenReturn("emp@fas.com");
            when(jwtTokenProvider.getRoleFromToken(token)).thenReturn("EMPLOYEE");
            when(jwtTokenProvider.getTokenVersionFromToken(token)).thenReturn(1);
            when(userRepository.findByEmail("emp@fas.com")).thenReturn(Optional.of(promoted));

            Message<?> message = createConnectMessage("sess-role", "Bearer " + token, null, null);

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_ROLE_CHANGED));
        }

        @Test
        @DisplayName("Invalid or expired JWT is rejected")
        void connect_InvalidJwt_ThrowsAccessDeniedException() {
            String token = "expired.jwt.token";
            when(jwtTokenProvider.validateToken(token)).thenReturn(false);

            Message<?> message = createConnectMessage("sess-bad", "Bearer " + token, null, null);

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(AccessDeniedException.class)
                    .hasMessageContaining("JWT Token không hợp lệ");
        }

        @Test
        @DisplayName("Valid Kiosk credentials authenticate and register kiosk session with siteId")
        void connect_ValidKioskCredentials_SuccessAndRegistersSession() {
            when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-HN-01")).thenReturn(Optional.of(activeKioskSite1));
            when(passwordEncoder.matches("rawSecret123", activeKioskSite1.getSecretTokenHash())).thenReturn(true);

            Message<?> message = createConnectMessage("sess-kiosk-1", null, "KIOSK-HN-01", "rawSecret123");
            Message<?> result = interceptor.preSend(message, messageChannel);

            assertThat(result).isNotNull();
            StompHeaderAccessor accessor = StompHeaderAccessor.wrap(result);
            assertThat(accessor.getUser()).isNotNull();
            assertThat(accessor.getUser().getName()).isEqualTo("KIOSK:KIOSK-HN-01");

            Authentication auth = (Authentication) accessor.getUser();
            assertThat(auth.getAuthorities()).extracting("authority").containsExactly("ROLE_KIOSK");
            assertThat(sessionRegistry.getKioskSessionIds("KIOSK-HN-01")).containsExactly("sess-kiosk-1");
            assertThat(sessionRegistry.getSession("sess-kiosk-1")).isPresent()
                    .get()
                    .satisfies(reg -> assertThat(reg.siteId()).isEqualTo(1L));
        }

        @Test
        @DisplayName("Inactive or unknown kiosk is rejected with KIOSK_DEACTIVATED")
        void connect_KioskNotFoundOrInactive_ThrowsKioskDeactivated() {
            when(kioskRepository.findByIdAndIsActiveTrue("UNKNOWN-KIOSK")).thenReturn(Optional.empty());

            Message<?> message = createConnectMessage("sess-kiosk-x", null, "UNKNOWN-KIOSK", "secret");

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .hasMessageContaining("không tồn tại hoặc đã bị vô hiệu hóa")
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_KIOSK_DEACTIVATED));
        }

        @Test
        @DisplayName("Wrong kiosk secret is rejected with KIOSK_SECRET_ROTATED")
        void connect_WrongKioskSecret_ThrowsKioskSecretRotated() {
            when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-HN-01")).thenReturn(Optional.of(activeKioskSite1));
            when(passwordEncoder.matches("wrongSecret", activeKioskSite1.getSecretTokenHash())).thenReturn(false);

            Message<?> message = createConnectMessage("sess-kiosk-w", null, "KIOSK-HN-01", "wrongSecret");

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .hasMessageContaining("Mã bí mật của trạm Kiosk không chính xác")
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_KIOSK_SECRET_ROTATED));
        }

        @Test
        @DisplayName("Kiosk with null or blank secretTokenHash is rejected with KIOSK_SECRET_ROTATED")
        void connect_KioskBlankSecretHash_ThrowsKioskSecretRotated() {
            Kiosk blankHashKiosk = Kiosk.builder()
                    .id("KIOSK-NO-SECRET")
                    .site(site1)
                    .locationName("Unconfigured Kiosk")
                    .secretTokenHash("   ")
                    .isActive(true)
                    .build();
            when(kioskRepository.findByIdAndIsActiveTrue("KIOSK-NO-SECRET"))
                    .thenReturn(Optional.of(blankHashKiosk));

            Message<?> message = createConnectMessage("sess-kiosk-blank", null, "KIOSK-NO-SECRET", "anySecret");

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_KIOSK_SECRET_ROTATED));
        }

        @Test
        @DisplayName("Missing all credentials throws AccessDeniedException")
        void connect_MissingAllCredentials_ThrowsAccessDeniedException() {
            Message<?> message = createConnectMessage("sess-none", null, null, null);

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(AccessDeniedException.class)
                    .hasMessageContaining("Yêu cầu thông tin xác thực để kết nối WebSocket");
        }
    }

    @Nested
    @DisplayName("2. SUBSCRIBE Authorization Rules")
    class SubscribeAuthorizationTests {

        @Test
        @DisplayName("Unauthenticated SUBSCRIBE is rejected")
        void subscribe_UnauthenticatedUser_ThrowsAccessDeniedException() {
            Message<?> message = createStompMessage(StompCommand.SUBSCRIBE, null, "/topic/live-attendance", "s1");

            assertThatThrownBy(() -> interceptor.preSend(message, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .hasMessageContaining("chưa được xác thực");
        }

        @Test
        @DisplayName("/topic/live-attendance allows HR_MANAGER and ADMIN, rejects EMPLOYEE, DPO, and KIOSK")
        void subscribe_LiveAttendance_RoleMatrix() {
            assertThat(interceptor.preSend(
                    createStompMessage(StompCommand.SUBSCRIBE,
                            createPrincipal("hr@fas.com", "ROLE_HR_MANAGER"), "/topic/live-attendance", "s1"),
                    messageChannel)).isNotNull();

            assertThat(interceptor.preSend(
                    createStompMessage(StompCommand.SUBSCRIBE,
                            createPrincipal("admin@fas.com", "ROLE_ADMIN"), "/topic/live-attendance", "s2"),
                    messageChannel)).isNotNull();

            for (String deniedRole : List.of("ROLE_EMPLOYEE", "ROLE_DPO", "ROLE_KIOSK")) {
                Message<?> deniedMsg = createStompMessage(StompCommand.SUBSCRIBE,
                        createPrincipal("user@fas.com", deniedRole), "/topic/live-attendance", "s3");
                assertThatThrownBy(() -> interceptor.preSend(deniedMsg, messageChannel))
                        .isInstanceOf(StompAccessDeniedException.class)
                        .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                                .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));
            }
        }

        @Test
        @DisplayName("Undocumented legacy /topic/attendance-events is rejected even for ADMIN and HR_MANAGER")
        void subscribe_LegacyAttendanceEvents_Rejected() {
            for (String role : List.of("ROLE_ADMIN", "ROLE_HR_MANAGER")) {
                Message<?> legacyMsg = createStompMessage(StompCommand.SUBSCRIBE,
                        createPrincipal("user@fas.com", role), "/topic/attendance-events", "s-legacy");
                assertThatThrownBy(() -> interceptor.preSend(legacyMsg, messageChannel))
                        .isInstanceOf(StompAccessDeniedException.class)
                        .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                                .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));
            }
        }

        @Test
        @DisplayName("/topic/kiosk-gallery/{siteId}: allows ONLY matching ROLE_KIOSK, rejects mismatched siteId & ADMIN")
        void subscribe_KioskGallery_SiteScopedExclusiveToKiosk() {
            Principal kioskSite1 = createKioskPrincipal("KIOSK-HN-01", 1L);
            Message<?> allowedMsg = createStompMessage(
                    StompCommand.SUBSCRIBE, kioskSite1, "/topic/kiosk-gallery/1", "sk1");
            assertThat(interceptor.preSend(allowedMsg, messageChannel)).isNotNull();

            // Mismatched siteId -> FORBIDDEN_SITE_SCOPE
            Message<?> crossSiteMsg = createStompMessage(
                    StompCommand.SUBSCRIBE, kioskSite1, "/topic/kiosk-gallery/2", "sk1");
            assertThatThrownBy(() -> interceptor.preSend(crossSiteMsg, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE));

            // Bare /topic/kiosk-gallery without siteId -> FORBIDDEN_SITE_SCOPE
            Message<?> bareMsg = createStompMessage(
                    StompCommand.SUBSCRIBE, kioskSite1, "/topic/kiosk-gallery", "sk1");
            assertThatThrownBy(() -> interceptor.preSend(bareMsg, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE));

            // ADMIN, HR_MANAGER, DPO, EMPLOYEE must ALL be rejected with UNAUTHORIZED_TOPIC
            for (String nonKioskRole : List.of("ROLE_ADMIN", "ROLE_HR_MANAGER", "ROLE_DPO", "ROLE_EMPLOYEE")) {
                Message<?> nonKioskMsg = createStompMessage(StompCommand.SUBSCRIBE,
                        createPrincipal("user@fas.com", nonKioskRole), "/topic/kiosk-gallery/1", "su1");
                assertThatThrownBy(() -> interceptor.preSend(nonKioskMsg, messageChannel))
                        .isInstanceOf(StompAccessDeniedException.class)
                        .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                                .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));
            }
        }

        @Test
        @DisplayName("/topic/kiosk-status allows ONLY ADMIN")
        void subscribe_KioskStatus_OnlyAdminAllowed() {
            assertThat(interceptor.preSend(
                    createStompMessage(StompCommand.SUBSCRIBE,
                            createPrincipal("admin@fas.com", "ROLE_ADMIN"), "/topic/kiosk-status", "sa1"),
                    messageChannel)).isNotNull();

            for (String role : List.of("ROLE_HR_MANAGER", "ROLE_EMPLOYEE", "ROLE_DPO", "ROLE_KIOSK")) {
                Message<?> deniedMsg = createStompMessage(StompCommand.SUBSCRIBE,
                        createPrincipal("u@fas.com", role), "/topic/kiosk-status", "sd1");
                assertThatThrownBy(() -> interceptor.preSend(deniedMsg, messageChannel))
                        .isInstanceOf(StompAccessDeniedException.class)
                        .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                                .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));
            }
        }

        @Test
        @DisplayName("/user/queue/enrollment allows Web users and rejects ROLE_KIOSK; legacy /topic/enrollment is denied")
        void subscribe_UserQueueEnrollment_WebAllowedKioskRejected() {
            for (String webRole : List.of("ROLE_EMPLOYEE", "ROLE_HR_MANAGER", "ROLE_DPO", "ROLE_ADMIN")) {
                Message<?> msg = createStompMessage(StompCommand.SUBSCRIBE,
                        createPrincipal("user@fas.com", webRole), "/user/queue/enrollment", "sw1");
                assertThat(interceptor.preSend(msg, messageChannel)).isNotNull();
            }

            Message<?> kioskMsg = createStompMessage(StompCommand.SUBSCRIBE,
                    createKioskPrincipal("KIOSK-HN-01", 1L), "/user/queue/enrollment", "sk1");
            assertThatThrownBy(() -> interceptor.preSend(kioskMsg, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));

            Message<?> legacyOtpTopic = createStompMessage(StompCommand.SUBSCRIBE,
                    createPrincipal("emp@fas.com", "ROLE_EMPLOYEE"), "/topic/enrollment/123456", "sw2");
            assertThatThrownBy(() -> interceptor.preSend(legacyOtpTopic, messageChannel))
                    .isInstanceOf(StompAccessDeniedException.class)
                    .satisfies(ex -> assertThat(((StompAccessDeniedException) ex).getErrorPayload().code())
                            .isEqualTo(StompErrorPayload.CODE_UNAUTHORIZED_TOPIC));
        }
    }

    @Nested
    @DisplayName("3. DISCONNECT & SEND Frames")
    class OtherFramesTests {

        @Test
        @DisplayName("DISCONNECT unregisters session from StompSessionRegistry; SEND passes through")
        void sendAndDisconnect_HandledProperly() {
            sessionRegistry.registerUserSession("sess-99", 99L, "emp@fas.com", "ROLE_EMPLOYEE", 1L, 1);
            assertThat(sessionRegistry.getActiveSessionCount()).isEqualTo(1);

            Principal user = createPrincipal("emp@fas.com", "ROLE_EMPLOYEE");
            Message<?> sendMsg = createStompMessage(StompCommand.SEND, user, "/app/ping", "sess-99");
            assertThat(interceptor.preSend(sendMsg, messageChannel)).isNotNull();

            Message<?> disconnectMsg = createStompMessage(StompCommand.DISCONNECT, user, null, "sess-99");
            assertThat(interceptor.preSend(disconnectMsg, messageChannel)).isNotNull();
            assertThat(sessionRegistry.getActiveSessionCount()).isZero();
            assertThat(sessionRegistry.getUserSessionIds(99L)).isEmpty();
        }
    }
}
