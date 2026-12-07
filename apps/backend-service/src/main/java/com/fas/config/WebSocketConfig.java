package com.fas.config;

import com.fas.security.websocket.FasStompErrorHandler;
import com.fas.security.websocket.StompChannelInterceptor;
import com.fas.security.websocket.StompSessionRegistry;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.util.StringUtils;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;

import java.util.Arrays;
import java.util.List;

/**
 * Configures STOMP 1.2 over WebSocket/SockJS message broker with 10s/10s heartbeats,
 * user-destination routing ({@code /user}), {@link FasStompErrorHandler}, and transport
 * lifecycle hooks into {@link StompSessionRegistry}.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    public static final long HEARTBEAT_INTERVAL_MS = 10_000L;
    private static final String DEFAULT_ALLOWED_ORIGINS = "http://localhost:*,http://127.0.0.1:*";

    private final StompChannelInterceptor stompChannelInterceptor;
    private final StompSessionRegistry stompSessionRegistry;
    private final FasStompErrorHandler fasStompErrorHandler;
    private final String corsAllowedOrigins;

    @Autowired
    public WebSocketConfig(
            StompChannelInterceptor stompChannelInterceptor,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry,
            @Autowired(required = false) FasStompErrorHandler fasStompErrorHandler,
            @Value("${fas.security.cors.allowed-origins:http://localhost:*,http://127.0.0.1:*}")
            String corsAllowedOrigins) {
        this.stompChannelInterceptor = stompChannelInterceptor;
        this.stompSessionRegistry = stompSessionRegistry;
        this.fasStompErrorHandler = fasStompErrorHandler;
        this.corsAllowedOrigins = corsAllowedOrigins;
    }

    public WebSocketConfig(
            StompChannelInterceptor stompChannelInterceptor,
            StompSessionRegistry stompSessionRegistry,
            FasStompErrorHandler fasStompErrorHandler) {
        this(stompChannelInterceptor, stompSessionRegistry, fasStompErrorHandler, DEFAULT_ALLOWED_ORIGINS);
    }

    public WebSocketConfig(StompChannelInterceptor stompChannelInterceptor) {
        this(stompChannelInterceptor, null, null, DEFAULT_ALLOWED_ORIGINS);
    }

    /**
     * Task scheduler driving bidirectional 10s/10s STOMP heartbeats on the SimpleBroker.
     */
    @Bean
    public ThreadPoolTaskScheduler stompBrokerTaskScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(2);
        scheduler.setThreadNamePrefix("stomp-heartbeat-");
        scheduler.initialize();
        return scheduler;
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry config) {
        config.enableSimpleBroker("/topic", "/queue")
                .setHeartbeatValue(new long[] {HEARTBEAT_INTERVAL_MS, HEARTBEAT_INTERVAL_MS})
                .setTaskScheduler(stompBrokerTaskScheduler());
        config.setApplicationDestinationPrefixes("/app");
        config.setUserDestinationPrefix("/user");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        if (fasStompErrorHandler != null) {
            registry.setErrorHandler(fasStompErrorHandler);
        }

        String[] allowedOriginPatterns = resolveAllowedOriginPatterns();

        // Native WebSocket endpoints (primary for Edge Kiosk and native browser clients)
        registry.addEndpoint("/ws", "/ws-attendance")
                .setAllowedOriginPatterns(allowedOriginPatterns);

        // SockJS fallback endpoints (Web Portal fallback)
        registry.addEndpoint("/ws", "/ws-attendance")
                .setAllowedOriginPatterns(allowedOriginPatterns)
                .withSockJS();
    }

    String[] resolveAllowedOriginPatterns() {
        if (!StringUtils.hasText(corsAllowedOrigins)) {
            return new String[] {"http://localhost:*", "http://127.0.0.1:*"};
        }
        List<String> origins = Arrays.stream(corsAllowedOrigins.split(","))
                .map(String::trim)
                .filter(StringUtils::hasText)
                .toList();
        if (origins.isEmpty()) {
            return new String[] {"http://localhost:*", "http://127.0.0.1:*"};
        }
        return origins.toArray(String[]::new);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registry) {
        if (stompSessionRegistry == null) {
            return;
        }
        registry.addDecoratorFactory(handler -> new WebSocketHandlerDecorator(handler) {
            @Override
            public void afterConnectionEstablished(WebSocketSession session) throws Exception {
                stompSessionRegistry.registerWebSocketSession(session);
                super.afterConnectionEstablished(session);
            }

            @Override
            public void afterConnectionClosed(WebSocketSession session, CloseStatus closeStatus) throws Exception {
                stompSessionRegistry.unregisterSession(session.getId());
                super.afterConnectionClosed(session, closeStatus);
            }
        });
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(stompChannelInterceptor);
    }
}
