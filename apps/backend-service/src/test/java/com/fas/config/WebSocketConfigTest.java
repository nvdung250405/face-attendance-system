package com.fas.config;

import com.fas.security.websocket.FasStompErrorHandler;
import com.fas.security.websocket.StompSessionRegistry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.user.UserDestinationMessageHandler;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.test.context.ActiveProfiles;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class WebSocketConfigTest {

    @Autowired(required = false)
    private SimpMessagingTemplate messagingTemplate;

    @Autowired(required = false)
    private WebSocketConfig webSocketConfig;

    @Autowired(required = false)
    private ThreadPoolTaskScheduler stompBrokerTaskScheduler;

    @Autowired(required = false)
    private SimpleBrokerMessageHandler simpleBrokerMessageHandler;

    @Autowired(required = false)
    private UserDestinationMessageHandler userDestinationMessageHandler;

    @Autowired(required = false)
    private StompSessionRegistry stompSessionRegistry;

    @Autowired(required = false)
    private FasStompErrorHandler fasStompErrorHandler;

    @Test
    @DisplayName("WebSocket STOMP Broker v2 khởi tạo heartbeat 10s/10s, /user destination, SessionRegistry và ErrorHandler")
    void webSocketAndBrokerShouldBeLoaded() {
        assertThat(webSocketConfig).isNotNull();
        assertThat(messagingTemplate).isNotNull();
        assertThat(messagingTemplate.getUserDestinationPrefix()).isEqualTo("/user/");
        assertThat(stompBrokerTaskScheduler).isNotNull();
        assertThat(simpleBrokerMessageHandler).isNotNull();
        assertThat(simpleBrokerMessageHandler.getHeartbeatValue()).containsExactly(10_000L, 10_000L);
        assertThat(simpleBrokerMessageHandler.getTaskScheduler()).isSameAs(stompBrokerTaskScheduler);
        assertThat(userDestinationMessageHandler).isNotNull();
        assertThat(stompSessionRegistry).isNotNull();
        assertThat(fasStompErrorHandler).isNotNull();
    }
}
