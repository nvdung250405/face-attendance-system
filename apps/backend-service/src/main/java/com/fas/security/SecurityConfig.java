package com.fas.security;

import com.fas.security.jwt.JwtAuthenticationFilter;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.context.SecurityContextHolderFilter;
import org.springframework.util.StringUtils;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.Arrays;
import java.util.List;

/**
 * Cấu hình bảo mật Spring Security không trạng thái (Stateless) theo FND-BE-004.
 */
@Configuration
@EnableWebSecurity
@EnableMethodSecurity
public class SecurityConfig {

    public static final String DEFAULT_DEV_PIN_PEPPER = "dev-pin-pepper-change-in-prod";

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final KioskTokenAuthenticationFilter kioskTokenAuthenticationFilter;
    private final CustomAuthenticationEntryPoint customAuthenticationEntryPoint;
    private final CorrelationIdFilter correlationIdFilter;
    private final String corsAllowedOrigins;
    private final String pinPepper;
    private final Environment environment;

    @Autowired
    public SecurityConfig(
            JwtAuthenticationFilter jwtAuthenticationFilter,
            KioskTokenAuthenticationFilter kioskTokenAuthenticationFilter,
            CustomAuthenticationEntryPoint customAuthenticationEntryPoint,
            CorrelationIdFilter correlationIdFilter,
            @Value("${fas.security.cors.allowed-origins:http://localhost:*,http://127.0.0.1:*}")
            String corsAllowedOrigins,
            @Value("${fas.security.pin-pepper:}")
            String pinPepper,
            Environment environment) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.kioskTokenAuthenticationFilter = kioskTokenAuthenticationFilter;
        this.customAuthenticationEntryPoint = customAuthenticationEntryPoint;
        this.correlationIdFilter = correlationIdFilter;
        this.corsAllowedOrigins = corsAllowedOrigins;
        this.pinPepper = pinPepper;
        this.environment = environment;
    }

    @PostConstruct
    void validateProductionSecrets() {
        if (environment == null) {
            return;
        }
        boolean isProd = Arrays.asList(environment.getActiveProfiles()).contains("prod");
        if (!isProd) {
            return;
        }
        if (!StringUtils.hasText(pinPepper) || DEFAULT_DEV_PIN_PEPPER.equals(pinPepper.trim())) {
            throw new IllegalStateException(
                    "SERVER_PIN_PEPPER must be configured with a non-default secret when 'prod' profile is active");
        }
        if (parseAllowedOrigins(corsAllowedOrigins).isEmpty()) {
            throw new IllegalStateException(
                    "FAS_CORS_ALLOWED_ORIGINS must be configured with explicit non-wildcard origin(s) "
                            + "when 'prod' profile is active");
        }
    }

    private List<String> parseAllowedOrigins(String rawOrigins) {
        if (!StringUtils.hasText(rawOrigins)) {
            return List.of();
        }
        return Arrays.stream(rawOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty() && !s.equals("*"))
                .toList();
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(customAuthenticationEntryPoint)
                )
                .authorizeHttpRequests(auth -> auth
                        // 1. Endpoint logout, me, change-password yêu cầu đã xác thực người dùng (SEC-005)
                        .requestMatchers("/api/v1/auth/logout", "/api/v1/auth/me", "/api/v1/auth/change-password")
                        .authenticated()
                        // 2. Endpoint xác thực công khai (login, refresh, forgot-password, reset-password)
                        .requestMatchers(
                                "/api/v1/auth/login",
                                "/api/v1/auth/refresh",
                                "/api/v1/auth/forgot-password",
                                "/api/v1/auth/reset-password").permitAll()
                        // 3. Endpoint tự phục vụ của trạm Kiosk (xác thực OTP, đăng ký mẫu, đồng bộ điểm danh)
                        .requestMatchers("/api/v1/kiosk/**", "/api/v1/enrollment/**").permitAll()
                        // Endpoint trạm kiosk (bảo vệ bởi KioskTokenAuthenticationFilter - SEC-004)
                        .requestMatchers("/api/v1/attendance/kiosk-punch", "/api/v1/sync/offline-batch").permitAll()
                        // 4. Endpoint WebSocket STOMP
                        .requestMatchers("/ws/**", "/ws-attendance/**").permitAll()
                        // 5. Giám sát sức khỏe hệ thống Actuator
                        .requestMatchers("/actuator/health", "/actuator/info").permitAll()
                        // 6. Trang lỗi mặc định
                        .requestMatchers("/error").permitAll()
                        // 7. Tài liệu OpenAPI & Swagger UI
                        .requestMatchers("/swagger-ui/**", "/v3/api-docs/**", "/swagger-ui.html").permitAll()
                        // Mọi yêu cầu nghiệp vụ còn lại đều yêu cầu JWT Token
                        .anyRequest().authenticated()
                )
                .addFilterBefore(correlationIdFilter, SecurityContextHolderFilter.class)
                .addFilterBefore(kioskTokenAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        List<String> origins = parseAllowedOrigins(corsAllowedOrigins);
        configuration.setAllowedOriginPatterns(origins.isEmpty()
                ? List.of("http://localhost:*", "http://127.0.0.1:*")
                : origins);
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(Arrays.asList(
                "Authorization", "Content-Type", "X-Kiosk-Id", "X-Kiosk-Secret", "X-Kiosk-Token",
                CorrelationIdFilter.HEADER_CORRELATION_ID, CorrelationIdFilter.HEADER_REQUEST_ID));
        configuration.setExposedHeaders(List.of(CorrelationIdFilter.HEADER_CORRELATION_ID));
        configuration.setAllowCredentials(true);
        configuration.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }

    @Bean
    public org.springframework.security.web.firewall.RequestRejectedHandler requestRejectedHandler() {
        return new org.springframework.security.web.firewall.HttpStatusRequestRejectedHandler(
                org.springframework.http.HttpStatus.BAD_REQUEST.value());
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(
            AuthenticationConfiguration authenticationConfiguration) throws Exception {
        return authenticationConfiguration.getAuthenticationManager();
    }
}
