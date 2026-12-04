package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompEncoder;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.stereotype.Component;
import org.springframework.util.MimeTypeUtils;
import org.springframework.util.StringUtils;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Thread-safe registry of active STOMP WebSocket sessions indexed by {@code userId} and
 * {@code kioskId} per {@code stomp-websocket.yaml} and ADR-0004.
 *
 * <p>Supports immediate forced disconnection with a structured STOMP {@code ERROR} frame
 * upon {@code SESSION_REVOKED}, {@code ROLE_CHANGED}, {@code KIOSK_DEACTIVATED}, or
 * {@code KIOSK_SECRET_ROTATED} without waiting for JWT expiry or heartbeat timeout.
 */
@Slf4j
@Component
public class StompSessionRegistry {

    private final ConcurrentHashMap<String, RegisteredStompSession> sessionsById = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Long, Set<String>> sessionIdsByUserId = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> sessionIdsByKioskId = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, WebSocketSession> webSocketSessions = new ConcurrentHashMap<>();
    private final StompEncoder stompEncoder = new StompEncoder();
    private final ObjectMapper objectMapper;

    public StompSessionRegistry() {
        this(new ObjectMapper());
    }

    @Autowired
    public StompSessionRegistry(@Autowired(required = false) ObjectMapper objectMapper) {
        this.objectMapper = objectMapper != null ? objectMapper : new ObjectMapper();
    }

    /**
     * Associates the underlying transport {@link WebSocketSession} for immediate forced close.
     */
    public void registerWebSocketSession(WebSocketSession session) {
        if (session != null && StringUtils.hasText(session.getId())) {
            webSocketSessions.put(session.getId(), session);
        }
    }

    /**
     * Registers an authenticated Web Portal user STOMP session indexed by {@code userId}.
     */
    public void registerUserSession(
            String sessionId,
            Long userId,
            String principalName,
            String role,
            Long siteId,
            Integer tokenVersion) {
        if (!StringUtils.hasText(sessionId) || userId == null) {
            return;
        }
        RegisteredStompSession entry = new RegisteredStompSession(
                sessionId,
                principalName,
                ClientType.USER,
                userId,
                null,
                siteId,
                role,
                tokenVersion,
                Instant.now());
        sessionsById.put(sessionId, entry);
        sessionIdsByUserId.computeIfAbsent(userId, ignored -> ConcurrentHashMap.newKeySet()).add(sessionId);
    }

    /**
     * Registers an authenticated Edge Kiosk STOMP session indexed by normalized {@code kioskId}.
     */
    public void registerKioskSession(
            String sessionId,
            String kioskId,
            String principalName,
            Long siteId) {
        if (!StringUtils.hasText(sessionId) || !StringUtils.hasText(kioskId)) {
            return;
        }
        String normalizedKioskId = normalizeKioskId(kioskId);
        RegisteredStompSession entry = new RegisteredStompSession(
                sessionId,
                principalName,
                ClientType.KIOSK,
                null,
                normalizedKioskId,
                siteId,
                "ROLE_KIOSK",
                null,
                Instant.now());
        sessionsById.put(sessionId, entry);
        sessionIdsByKioskId.computeIfAbsent(normalizedKioskId, ignored -> ConcurrentHashMap.newKeySet())
                .add(sessionId);
    }

    /**
     * Removes a STOMP session and its transport handle from all indices (idempotent).
     */
    public void unregisterSession(String sessionId) {
        if (!StringUtils.hasText(sessionId)) {
            return;
        }
        webSocketSessions.remove(sessionId);
        RegisteredStompSession removed = sessionsById.remove(sessionId);
        if (removed == null) {
            return;
        }
        if (removed.userId() != null) {
            sessionIdsByUserId.computeIfPresent(removed.userId(), (ignored, ids) -> {
                ids.remove(sessionId);
                return ids.isEmpty() ? null : ids;
            });
        }
        if (removed.kioskId() != null) {
            sessionIdsByKioskId.computeIfPresent(removed.kioskId(), (ignored, ids) -> {
                ids.remove(sessionId);
                return ids.isEmpty() ? null : ids;
            });
        }
    }

    /**
     * Cleans up registry entries when Spring publishes {@link SessionDisconnectEvent}.
     */
    @EventListener
    public void handleSessionDisconnect(SessionDisconnectEvent event) {
        if (event != null) {
            unregisterSession(event.getSessionId());
        }
    }

    /**
     * Sends a STOMP {@code ERROR} frame and forcibly disconnects all active sessions for {@code userId}.
     *
     * @return number of sessions evicted
     */
    public int disconnectUserSessions(Long userId, String reasonCode, String description) {
        if (userId == null) {
            return 0;
        }
        Set<String> sessionIds = sessionIdsByUserId.remove(userId);
        if (sessionIds == null || sessionIds.isEmpty()) {
            return 0;
        }
        return disconnectSessionIds(new ArrayList<>(sessionIds), reasonCode, description);
    }

    /**
     * Sends a STOMP {@code ERROR} frame and forcibly disconnects all active sessions for {@code kioskId}.
     *
     * @return number of sessions evicted
     */
    public int disconnectKioskSessions(String kioskId, String reasonCode, String description) {
        if (!StringUtils.hasText(kioskId)) {
            return 0;
        }
        String normalizedKioskId = normalizeKioskId(kioskId);
        Set<String> sessionIds = sessionIdsByKioskId.remove(normalizedKioskId);
        if (sessionIds == null || sessionIds.isEmpty()) {
            return 0;
        }
        return disconnectSessionIds(new ArrayList<>(sessionIds), reasonCode, description);
    }

    public Optional<RegisteredStompSession> getSession(String sessionId) {
        if (!StringUtils.hasText(sessionId)) {
            return Optional.empty();
        }
        return Optional.ofNullable(sessionsById.get(sessionId));
    }

    public Set<String> getUserSessionIds(Long userId) {
        if (userId == null) {
            return Set.of();
        }
        Set<String> ids = sessionIdsByUserId.get(userId);
        return ids != null ? Set.copyOf(ids) : Set.of();
    }

    public Set<String> getKioskSessionIds(String kioskId) {
        if (!StringUtils.hasText(kioskId)) {
            return Set.of();
        }
        Set<String> ids = sessionIdsByKioskId.get(normalizeKioskId(kioskId));
        return ids != null ? Set.copyOf(ids) : Set.of();
    }

    /**
     * Returns distinct principal names for all currently connected sessions of {@code userId}.
     */
    public Set<String> getPrincipalNamesForUser(Long userId) {
        if (userId == null) {
            return Set.of();
        }
        Set<String> ids = sessionIdsByUserId.get(userId);
        if (ids == null || ids.isEmpty()) {
            return Set.of();
        }
        Set<String> principals = new LinkedHashSet<>();
        for (String id : ids) {
            RegisteredStompSession session = sessionsById.get(id);
            if (session != null && StringUtils.hasText(session.principalName())) {
                principals.add(session.principalName());
            }
        }
        return principals;
    }

    public int getActiveSessionCount() {
        return sessionsById.size();
    }

    private int disconnectSessionIds(List<String> sessionIds, String reasonCode, String description) {
        String effectiveCode = StringUtils.hasText(reasonCode)
                ? reasonCode
                : StompErrorPayload.CODE_SESSION_REVOKED;
        String effectiveDescription = StringUtils.hasText(description)
                ? description
                : "Phiên WebSocket đã bị thu hồi cưỡng bức";

        int disconnected = 0;
        for (String sessionId : sessionIds) {
            RegisteredStompSession entry = sessionsById.remove(sessionId);
            WebSocketSession wsSession = webSocketSessions.remove(sessionId);
            if (entry != null || wsSession != null) {
                disconnected++;
            }
            if (wsSession != null) {
                sendErrorAndClose(wsSession, effectiveCode, effectiveDescription);
            }
        }
        return disconnected;
    }

    private void sendErrorAndClose(WebSocketSession wsSession, String reasonCode, String description) {
        try {
            synchronized (wsSession) {
                if (!wsSession.isOpen()) {
                    return;
                }
                byte[] frameBytes = encodeStompErrorFrame(reasonCode, description);
                wsSession.sendMessage(new TextMessage(new String(frameBytes, StandardCharsets.UTF_8)));
                wsSession.close(CloseStatus.POLICY_VIOLATION.withReason(reasonCode));
            }
        } catch (IOException | IllegalStateException ex) {
            log.debug("Could not gracefully close WebSocket session '{}': {}", wsSession.getId(), ex.getMessage());
        }
    }

    private byte[] encodeStompErrorFrame(String reasonCode, String description) {
        StompErrorPayload payload = new StompErrorPayload(reasonCode, description);
        byte[] body;
        try {
            body = objectMapper.writeValueAsBytes(payload);
        } catch (JsonProcessingException ex) {
            body = ("{\"code\":\"" + reasonCode + "\",\"description\":\""
                    + description.replace("\"", "\\\"") + "\"}").getBytes(StandardCharsets.UTF_8);
        }

        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.ERROR);
        accessor.setMessage(reasonCode);
        accessor.setContentType(MimeTypeUtils.APPLICATION_JSON);
        accessor.setContentLength(body.length);
        Message<byte[]> errorMessage = MessageBuilder.createMessage(body, accessor.getMessageHeaders());
        return stompEncoder.encode(errorMessage);
    }

    private static String normalizeKioskId(String kioskId) {
        return kioskId.trim().toUpperCase(Locale.ROOT);
    }

    public enum ClientType {
        USER,
        KIOSK
    }

    public record RegisteredStompSession(
            String sessionId,
            String principalName,
            ClientType clientType,
            Long userId,
            String kioskId,
            Long siteId,
            String role,
            Integer tokenVersion,
            Instant connectedAt) {
    }
}
