package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class StompSessionRegistryTest {

    @Test
    @DisplayName("Registers user and kiosk sessions, disconnects with STOMP ERROR frame, and cleans up on disconnect")
    void registryLifecycleAndForcedDisconnect() throws Exception {
        StompSessionRegistry registry = new StompSessionRegistry();
        WebSocketSession userWs = mock(WebSocketSession.class);
        when(userWs.getId()).thenReturn("ws-user-1");
        when(userWs.isOpen()).thenReturn(true);

        WebSocketSession kioskWs = mock(WebSocketSession.class);
        when(kioskWs.getId()).thenReturn("ws-kiosk-1");
        when(kioskWs.isOpen()).thenReturn(true);

        registry.registerWebSocketSession(userWs);
        registry.registerUserSession("ws-user-1", 10L, "emp@fas.com", "ROLE_EMPLOYEE", 1L, 1);
        registry.registerWebSocketSession(kioskWs);
        registry.registerKioskSession("ws-kiosk-1", "KIOSK-HN-01", "KIOSK:KIOSK-HN-01", 1L);

        assertThat(registry.getActiveSessionCount()).isEqualTo(2);
        assertThat(registry.getPrincipalNamesForUser(10L)).containsExactly("emp@fas.com");
        assertThat(registry.getKioskSessionIds("kiosk-hn-01")).containsExactly("ws-kiosk-1");

        int userEvicted = registry.disconnectUserSessions(
                10L, StompErrorPayload.CODE_ROLE_CHANGED, "Role updated");
        assertThat(userEvicted).isEqualTo(1);
        assertThat(registry.getUserSessionIds(10L)).isEmpty();
        verify(userWs).sendMessage(argThat(msg -> msg instanceof TextMessage tm
                && tm.getPayload().contains("ERROR")
                && tm.getPayload().contains("\"code\":\"ROLE_CHANGED\"")));
        verify(userWs).close(CloseStatus.POLICY_VIOLATION.withReason(StompErrorPayload.CODE_ROLE_CHANGED));

        int kioskEvicted = registry.disconnectKioskSessions(
                "KIOSK-HN-01", StompErrorPayload.CODE_KIOSK_DEACTIVATED, "Kiosk disabled");
        assertThat(kioskEvicted).isEqualTo(1);
        assertThat(registry.getKioskSessionIds("KIOSK-HN-01")).isEmpty();
        verify(kioskWs).sendMessage(argThat(msg -> msg instanceof TextMessage tm
                && tm.getPayload().contains("ERROR")
                && tm.getPayload().contains("\"code\":\"KIOSK_DEACTIVATED\"")));
        verify(kioskWs).close(CloseStatus.POLICY_VIOLATION.withReason(StompErrorPayload.CODE_KIOSK_DEACTIVATED));

        assertThat(registry.getActiveSessionCount()).isZero();
    }

    @Test
    @DisplayName("SessionDisconnectEvent removes active session from registry")
    void sessionDisconnectEventCleansUp() {
        StompSessionRegistry registry = new StompSessionRegistry();
        registry.registerUserSession("ws-ev-1", 77L, "user@fas.com", "ROLE_ADMIN", 1L, 1);
        assertThat(registry.getActiveSessionCount()).isEqualTo(1);

        Message<byte[]> closeMsg = MessageBuilder.withPayload(new byte[0]).build();
        SessionDisconnectEvent event = new SessionDisconnectEvent(
                this, closeMsg, "ws-ev-1", CloseStatus.NORMAL);
        registry.handleSessionDisconnect(event);

        assertThat(registry.getActiveSessionCount()).isZero();
        assertThat(registry.getUserSessionIds(77L)).isEmpty();
    }

    @Test
    @DisplayName("FasStompErrorHandler serializes StompAccessDeniedException into JSON StompErrorPayload")
    void stompErrorHandlerSerializesStructuredPayload() {
        FasStompErrorHandler errorHandler = new FasStompErrorHandler();
        StompHeaderAccessor clientAccessor = StompHeaderAccessor.create(StompCommand.SUBSCRIBE);
        clientAccessor.setReceipt("rcpt-42");
        Message<byte[]> clientMessage = MessageBuilder.createMessage(new byte[0], clientAccessor.getMessageHeaders());

        MessageDeliveryException wrapped = new MessageDeliveryException(
                clientMessage,
                new StompAccessDeniedException(StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE, "Wrong site"));

        Message<byte[]> errorFrame = errorHandler.handleClientMessageProcessingError(clientMessage, wrapped);
        assertThat(errorFrame).isNotNull();

        StompHeaderAccessor errorAccessor = StompHeaderAccessor.wrap(errorFrame);
        assertThat(errorAccessor.getCommand()).isEqualTo(StompCommand.ERROR);
        assertThat(errorAccessor.getMessage()).isEqualTo(StompErrorPayload.CODE_FORBIDDEN_SITE_SCOPE);
        assertThat(errorAccessor.getReceiptId()).isEqualTo("rcpt-42");

        String body = new String(errorFrame.getPayload(), StandardCharsets.UTF_8);
        assertThat(body)
                .contains("\"code\":\"FORBIDDEN_SITE_SCOPE\"")
                .contains("\"description\":\"Wrong site\"");
    }
}
