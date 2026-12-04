package com.fas.security.websocket;

import com.fas.api.websocket.StompErrorPayload;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.messaging.StompSubProtocolErrorHandler;

import java.nio.charset.StandardCharsets;

/**
 * Custom STOMP sub-protocol error handler emitting structured JSON {@link StompErrorPayload}
 * in STOMP {@code ERROR} frames whenever {@link StompChannelInterceptor} rejects a frame.
 */
@Component
public class FasStompErrorHandler extends StompSubProtocolErrorHandler {

    private final ObjectMapper objectMapper;

    public FasStompErrorHandler() {
        this(new ObjectMapper());
    }

    @Autowired
    public FasStompErrorHandler(@Autowired(required = false) ObjectMapper objectMapper) {
        this.objectMapper = objectMapper != null ? objectMapper : new ObjectMapper();
    }

    @Override
    public Message<byte[]> handleClientMessageProcessingError(Message<byte[]> clientMessage, Throwable ex) {
        StompErrorPayload payload = extractErrorPayload(ex);
        if (payload == null) {
            return super.handleClientMessageProcessingError(clientMessage, ex);
        }

        StompHeaderAccessor accessor = StompHeaderAccessor.create(StompCommand.ERROR);
        accessor.setMessage(payload.code());
        accessor.setContentType(MimeTypeUtils.APPLICATION_JSON);
        if (clientMessage != null) {
            StompHeaderAccessor clientAccessor = StompHeaderAccessor.wrap(clientMessage);
            String receipt = clientAccessor.getReceipt();
            if (receipt != null) {
                accessor.setReceiptId(receipt);
            }
        }

        byte[] body = serializePayload(payload);
        accessor.setContentLength(body.length);
        return MessageBuilder.createMessage(body, accessor.getMessageHeaders());
    }

    private StompErrorPayload extractErrorPayload(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof StompAccessDeniedException stompEx) {
                return stompEx.getErrorPayload();
            }
            if (cursor instanceof AccessDeniedException accessEx) {
                return new StompErrorPayload(
                        StompErrorPayload.CODE_UNAUTHORIZED_TOPIC,
                        accessEx.getMessage() != null ? accessEx.getMessage() : "Access denied");
            }
            cursor = cursor.getCause();
        }
        return null;
    }

    private byte[] serializePayload(StompErrorPayload payload) {
        try {
            return objectMapper.writeValueAsBytes(payload);
        } catch (JsonProcessingException ex) {
            String fallback = "{\"code\":\"" + payload.code() + "\",\"description\":\""
                    + String.valueOf(payload.description()).replace("\"", "\\\"") + "\"}";
            return fallback.getBytes(StandardCharsets.UTF_8);
        }
    }
}
