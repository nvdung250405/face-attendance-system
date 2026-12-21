package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.EnrollmentSessionRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.security.Principal;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

/**
 * STOMP inbound channel interceptor enforcing v2 authentication, {@code token_version}
 * and account/kiosk status validation on {@code CONNECT}, site-partitioned topic
 * authorization on {@code SUBSCRIBE}, and session registry cleanup on {@code DISCONNECT}
 * per {@code stomp-websocket.yaml} and ADR-0004.
 */
@Slf4j
@Component
public class StompChannelInterceptor implements ChannelInterceptor {

    public static final String TOPIC_LIVE_ATTENDANCE = "/topic/live-attendance";
    public static final String TOPIC_KIOSK_GALLERY = "/topic/kiosk-gallery";
    public static final String PREFIX_TOPIC_KIOSK_GALLERY = "/topic/kiosk-gallery/";
    public static final String TOPIC_KIOSK_STATUS = "/topic/kiosk-status";
    public static final String USER_QUEUE_ENROLLMENT = "/user/queue/enrollment";
    public static final String PREFIX_TOPIC_ENROLLMENT = "/topic/enrollment";
    private static final String LEGACY_TOPIC_ATTENDANCE_EVENTS = "/topic/attendance-events";

    private static final String KIOSK_PRINCIPAL_PREFIX = "KIOSK:";

    private final JwtTokenProvider jwtTokenProvider;
    private final KioskRepository kioskRepository;
    private final PasswordEncoder passwordEncoder;
    private final EnrollmentSessionRepository enrollmentSessionRepository;
    private final UserRepository userRepository;
    private final StompSessionRegistry stompSessionRegistry;

    @Autowired
    public StompChannelInterceptor(
            JwtTokenProvider jwtTokenProvider,
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            EnrollmentSessionRepository enrollmentSessionRepository,
            UserRepository userRepository,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry) {
        this.jwtTokenProvider = jwtTokenProvider;
        this.kioskRepository = kioskRepository;
        this.passwordEncoder = passwordEncoder;
        this.enrollmentSessionRepository = enrollmentSessionRepository;
        this.userRepository = userRepository;
        this.stompSessionRegistry = stompSessionRegistry;
    }

    public StompChannelInterceptor(
            JwtTokenProvider jwtTokenProvider,
            KioskRepository kioskRepository,
            PasswordEncoder passwordEncoder,
            EnrollmentSessionRepository enrollmentSessionRepository,
            UserRepository userRepository) {
        this(jwtTokenProvider, kioskRepository, passwordEncoder, enrollmentSessionRepository, userRepository, null);
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        if (StompCommand.CONNECT.equals(accessor.getCommand())
                || StompCommand.STOMP.equals(accessor.getCommand())) {
            authenticateConnect(accessor);
        } else if (StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
            authorizeSubscribe(accessor);
        } else if (StompCommand.DISCONNECT.equals(accessor.getCommand()) && stompSessionRegistry != null) {
            stompSessionRegistry.unregisterSession(accessor.getSessionId());
        }

        return message;
    }

    private void authenticateConnect(StompHeaderAccessor accessor) {
        String authHeader = getHeader(accessor, "Authorization", "authorization", "token", "X-Auth-Token");
        if (StringUtils.hasText(authHeader)) {
            authenticateUserJwt(accessor, authHeader);
            return;
        }

        String kioskId = getHeader(accessor, "X-Kiosk-Id", "x-kiosk-id", "kiosk-id");
        if (StringUtils.hasText(kioskId)) {
            authenticateKiosk(accessor, kioskId);
            return;
        }

        log.warn("Từ chối kết nối WebSocket: Không tìm thấy header Authorization hoặc X-Kiosk-Id");
        throw new StompAccessDeniedException(
                StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                "Yêu cầu thông tin xác thực để kết nối WebSocket (JWT Token hoặc X-Kiosk-Id)");
    }

    private void authenticateUserJwt(StompHeaderAccessor accessor, String authHeader) {
        String token = authHeader.startsWith("Bearer ") ? authHeader.substring(7).trim() : authHeader.trim();
        if (!jwtTokenProvider.validateToken(token)) {
            log.warn("Từ chối kết nối WebSocket: JWT Token không hợp lệ hoặc đã hết hạn");
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_SESSION_REVOKED,
                    "JWT Token không hợp lệ hoặc đã hết hạn");
        }

        String username = jwtTokenProvider.getUsernameFromToken(token);
        String tokenRole = jwtTokenProvider.getRoleFromToken(token);
        Integer tokenVersion = jwtTokenProvider.getTokenVersionFromToken(token);

        Long userId = null;
        Long siteId = null;
        String effectiveRole = StringUtils.hasText(tokenRole) ? tokenRole : "EMPLOYEE";

        if (userRepository != null && StringUtils.hasText(username)) {
            Optional<User> userOpt = userRepository.findByEmail(username)
                    .or(() -> userRepository.findByEmployeeCode(username));
            if (userOpt.isPresent()) {
                User user = userOpt.get();
                if (!isUserActive(user)) {
                    log.warn("Từ chối kết nối WebSocket: Tài khoản '{}' không còn hoạt động", username);
                    throw new StompAccessDeniedException(
                            StompErrorPayload.CODE_SESSION_REVOKED,
                            "Tài khoản người dùng đã bị khóa hoặc vô hiệu hóa");
                }
                int expectedVersion = user.getTokenVersion() != null ? user.getTokenVersion() : 1;
                if (tokenVersion == null || tokenVersion != expectedVersion) {
                    log.warn("Từ chối kết nối WebSocket: Phiên JWT của '{}' đã bị thu hồi (token_version={} != {})",
                            username, tokenVersion, expectedVersion);
                    throw new StompAccessDeniedException(
                            StompErrorPayload.CODE_SESSION_REVOKED,
                            "Phiên JWT đã bị thu hồi, vui lòng đăng nhập lại");
                }
                if (user.getRole() != null) {
                    if (StringUtils.hasText(tokenRole) && !user.getRole().name().equalsIgnoreCase(tokenRole)) {
                        log.warn("Từ chối kết nối WebSocket: Vai trò của '{}' đã thay đổi ({} -> {})",
                                username, tokenRole, user.getRole().name());
                        throw new StompAccessDeniedException(
                                StompErrorPayload.CODE_ROLE_CHANGED,
                                "Vai trò tài khoản đã thay đổi, vui lòng đăng nhập lại");
                    }
                    effectiveRole = user.getRole().name();
                }
                userId = user.getId();
                siteId = user.getSite() != null ? user.getSite().getId() : null;
                tokenVersion = expectedVersion;
            }
        }

        String grantedRole = effectiveRole.startsWith("ROLE_") ? effectiveRole : "ROLE_" + effectiveRole;
        List<GrantedAuthority> authorities = Collections.singletonList(new SimpleGrantedAuthority(grantedRole));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(username, null, authorities);
        authentication.setDetails(new StompSessionDetails(userId, null, siteId, grantedRole, tokenVersion));
        accessor.setUser(authentication);

        if (stompSessionRegistry != null && StringUtils.hasText(accessor.getSessionId()) && userId != null) {
            stompSessionRegistry.registerUserSession(
                    accessor.getSessionId(), userId, username, grantedRole, siteId, tokenVersion);
        }

        log.info("Xác thực thành công kết nối WebSocket người dùng: user={}, role={}", username, grantedRole);
    }

    private void authenticateKiosk(StompHeaderAccessor accessor, String kioskId) {
        Optional<Kiosk> kioskOpt = kioskRepository.findByIdAndIsActiveTrue(kioskId);
        if (kioskOpt.isEmpty()) {
            log.warn("Từ chối kết nối WebSocket: Trạm Kiosk '{}' không tồn tại hoặc đã bị vô hiệu hóa", kioskId);
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_KIOSK_DEACTIVATED,
                    "Trạm Kiosk không tồn tại hoặc đã bị vô hiệu hóa: " + kioskId);
        }

        Kiosk kiosk = kioskOpt.get();
        String kioskSecret = getHeader(accessor, "X-Kiosk-Secret", "x-kiosk-secret", "kiosk-secret");
        if (!StringUtils.hasText(kiosk.getSecretTokenHash())
                || !StringUtils.hasText(kioskSecret)
                || !passwordEncoder.matches(kioskSecret, kiosk.getSecretTokenHash())) {
            log.warn("Từ chối kết nối WebSocket: Mã bí mật của trạm Kiosk '{}' không chính xác hoặc chưa được cấu hình",
                    kioskId);
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_KIOSK_SECRET_ROTATED,
                    "Mã bí mật của trạm Kiosk không chính xác: " + kioskId);
        }

        Long siteId = kiosk.getSite() != null ? kiosk.getSite().getId() : null;
        String principalName = KIOSK_PRINCIPAL_PREFIX + kiosk.getId();
        List<GrantedAuthority> authorities = Collections.singletonList(new SimpleGrantedAuthority("ROLE_KIOSK"));
        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(principalName, null, authorities);
        authentication.setDetails(new StompSessionDetails(null, kiosk.getId(), siteId, "ROLE_KIOSK", null));
        accessor.setUser(authentication);

        if (stompSessionRegistry != null && StringUtils.hasText(accessor.getSessionId())) {
            stompSessionRegistry.registerKioskSession(accessor.getSessionId(), kiosk.getId(), principalName, siteId);
        }

        log.info("Xác thực thành công kết nối WebSocket trạm Kiosk: kioskId={}, siteId={}", kiosk.getId(), siteId);
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        Principal principal = accessor.getUser();
        if (principal == null) {
            log.warn("Từ chối đăng ký kênh: Phiên WebSocket chưa được xác thực");
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                    "Phiên WebSocket chưa được xác thực");
        }

        String destination = accessor.getDestination();
        if (!StringUtils.hasText(destination)) {
            return;
        }

        boolean isKiosk = hasRole(principal, "ROLE_KIOSK");
        boolean isAdmin = hasRole(principal, "ROLE_ADMIN");
        boolean isHr = hasRole(principal, "ROLE_HR_MANAGER");

        // 1. /topic/live-attendance: HR_MANAGER & ADMIN only
        if (matchesTopic(destination, TOPIC_LIVE_ATTENDANCE)) {
            if (!isAdmin && !isHr) {
                log.warn("Từ chối truy cập: Người dùng '{}' không có quyền subscribe {}",
                        principal.getName(), destination);
                throw new StompAccessDeniedException(
                        StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                        "Kênh điểm danh trực tiếp yêu cầu quyền HR_MANAGER hoặc ADMIN");
            }
            return;
        }

        // Reject undocumented legacy /topic/attendance-events
        if (matchesTopic(destination, LEGACY_TOPIC_ATTENDANCE_EVENTS)) {
            log.warn("Từ chối truy cập kênh legacy '{}' bởi '{}'", destination, principal.getName());
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                    "Kênh /topic/attendance-events đã ngừng hỗ trợ; sử dụng /topic/live-attendance");
        }

        // 2. /topic/kiosk-gallery/{siteId}: exclusive to ROLE_KIOSK matching siteId
        if (matchesTopic(destination, TOPIC_KIOSK_GALLERY)) {
            authorizeKioskGallerySubscribe(accessor, principal, destination, isKiosk);
            return;
        }

        // 3. /topic/kiosk-status: ADMIN only
        if (matchesTopic(destination, TOPIC_KIOSK_STATUS)) {
            if (!isAdmin) {
                log.warn("Từ chối truy cập: Người dùng '{}' không có quyền subscribe {}",
                        principal.getName(), destination);
                throw new StompAccessDeniedException(
                        StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                        "Kênh trạng thái trạm Kiosk chỉ dành cho quản trị viên (ADMIN)");
            }
            return;
        }

        // 4. /user/queue/enrollment: Web users only (reject ROLE_KIOSK)
        if (matchesTopic(destination, USER_QUEUE_ENROLLMENT)) {
            if (isKiosk) {
                log.warn("Từ chối truy cập: Trạm Kiosk '{}' không được phép subscribe {}",
                        principal.getName(), destination);
                throw new StompAccessDeniedException(
                        StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                        "Kênh thông báo kết quả đăng ký chỉ dành cho người dùng Web Portal");
            }
            return;
        }

        // 5. Reject legacy /topic/enrollment/{otp} and direct /queue/* bypasses
        if (matchesTopic(destination, PREFIX_TOPIC_ENROLLMENT)) {
            log.warn("Từ chối truy cập kênh legacy chứa OTP thô '{}' bởi '{}'", destination, principal.getName());
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                    "Kênh /topic/enrollment/{otp} đã ngừng hỗ trợ; sử dụng /user/queue/enrollment");
        }
        if (destination.startsWith("/queue/")) {
            log.warn("Từ chối truy cập trực tiếp kênh nội bộ '{}' bởi '{}'", destination, principal.getName());
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                    "Không được phép đăng ký trực tiếp kênh /queue/*");
        }
    }

    private void authorizeKioskGallerySubscribe(
            StompHeaderAccessor accessor,
            Principal principal,
            String destination,
            boolean isKiosk) {
        if (!isKiosk) {
            log.warn("Từ chối truy cập: '{}' (không phải ROLE_KIOSK) không được phép subscribe {}",
                    principal.getName(), destination);
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                    "Kênh đồng bộ thư viện khuôn mặt theo Site chỉ dành riêng cho trạm Kiosk (ROLE_KIOSK)");
        }

        Long requestedSiteId = parseSiteIdFromGalleryDestination(destination);
        if (requestedSiteId == null) {
            log.warn("Từ chối truy cập: Đích kênh '{}' của Kiosk '{}' thiếu siteId hợp lệ",
                    destination, principal.getName());
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE,
                    "Kênh đồng bộ Kiosk phải chỉ định đúng siteId dạng /topic/kiosk-gallery/{siteId}");
        }

        Long kioskSiteId = resolveKioskSiteId(accessor, principal);
        if (kioskSiteId == null || !kioskSiteId.equals(requestedSiteId)) {
            log.warn("Từ chối truy cập chéo Site: Kiosk '{}' (siteId={}) cố gắng subscribe {}",
                    principal.getName(), kioskSiteId, destination);
            throw new StompAccessDeniedException(
                    StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE,
                    "Trạm Kiosk không được phép đăng ký kênh dữ liệu của cơ sở siteId=" + requestedSiteId);
        }
    }

    private Long parseSiteIdFromGalleryDestination(String destination) {
        if (!destination.startsWith(PREFIX_TOPIC_KIOSK_GALLERY)) {
            return null;
        }
        String suffix = destination.substring(PREFIX_TOPIC_KIOSK_GALLERY.length());
        if (!StringUtils.hasText(suffix) || suffix.contains("/")) {
            return null;
        }
        try {
            long siteId = Long.parseLong(suffix);
            return siteId > 0 ? siteId : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private Long resolveKioskSiteId(StompHeaderAccessor accessor, Principal principal) {
        if (principal instanceof Authentication auth && auth.getDetails() instanceof StompSessionDetails details) {
            if (details.siteId() != null) {
                return details.siteId();
            }
        }
        if (stompSessionRegistry != null && StringUtils.hasText(accessor.getSessionId())) {
            Optional<StompSessionRegistry.RegisteredStompSession> reg =
                    stompSessionRegistry.getSession(accessor.getSessionId());
            if (reg.isPresent() && reg.get().siteId() != null) {
                return reg.get().siteId();
            }
        }
        if (kioskRepository != null && StringUtils.hasText(principal.getName())) {
            String rawName = principal.getName();
            String kioskId = rawName.startsWith(KIOSK_PRINCIPAL_PREFIX)
                    ? rawName.substring(KIOSK_PRINCIPAL_PREFIX.length())
                    : rawName;
            return kioskRepository.findByIdAndIsActiveTrue(kioskId)
                    .map(k -> k.getSite() != null ? k.getSite().getId() : null)
                    .orElse(null);
        }
        return null;
    }

    private static boolean matchesTopic(String destination, String topic) {
        return destination.equals(topic) || destination.startsWith(topic + "/");
    }

    private static boolean isUserActive(User user) {
        EmploymentStatus employmentStatus = user.getEmploymentStatus();
        if (employmentStatus == EmploymentStatus.TERMINATED || employmentStatus == EmploymentStatus.SUSPENDED) {
            return false;
        }
        EmployeeStatus legacyStatus = user.getStatus();
        return legacyStatus != EmployeeStatus.TERMINATED && legacyStatus != EmployeeStatus.SUSPENDED;
    }

    private boolean hasRole(Principal principal, String role) {
        if (principal instanceof Authentication auth) {
            return auth.getAuthorities().stream()
                    .anyMatch(a -> a.getAuthority().equalsIgnoreCase(role));
        }
        return false;
    }

    private String getHeader(StompHeaderAccessor accessor, String... headerNames) {
        for (String name : headerNames) {
            String val = accessor.getFirstNativeHeader(name);
            if (StringUtils.hasText(val)) {
                return val.trim();
            }
        }
        return null;
    }
}
