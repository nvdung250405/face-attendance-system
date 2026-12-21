package com.fas.integration;

import com.fas.security.CorrelationIdFilter;
import com.fas.security.SecurityConfig;
import com.fas.security.jwt.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SecurityConfigIT extends AbstractPostgresIT {

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .webAppContextSetup(this.context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .build();
    }

    @Test
    @DisplayName("Endpoint /actuator/health được cấu hình permitAll")
    void actuatorHealthShouldBePermitted() throws Exception {
        mockMvc.perform(get("/actuator/health"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Endpoint OpenAPI docs /v3/api-docs được cấu hình permitAll")
    void openApiDocsShouldBePermitted() throws Exception {
        mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Endpoint bảo vệ trả về 401 Unauthorized khi thiếu JWT Token")
    void protectedEndpointShouldReturn401WhenNoToken() throws Exception {
        mockMvc.perform(get("/api/v1/users"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("Content-Type", startsWith("application/problem+json")));
    }

    @Test
    @DisplayName("SEC-005: Endpoint /api/v1/auth/logout, /me, /change-password yêu cầu xác thực JWT Token")
    void logoutEndpointShouldRequireAuthentication() throws Exception {
        mockMvc.perform(post("/api/v1/auth/logout"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(post("/api/v1/auth/change-password"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("SEC-004: Endpoint /api/v1/attendance/kiosk-punch yêu cầu header X-Kiosk-Token hợp lệ")
    void kioskPunchShouldRequireKioskTokenHeader() throws Exception {
        mockMvc.perform(post("/api/v1/attendance/kiosk-punch"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Endpoint bảo vệ chấp nhận request khi có JWT Token hợp lệ")
    void protectedEndpointShouldPassSecurityWithValidToken() throws Exception {
        String token = jwtTokenProvider.generateToken("admin@fas.com", "ROLE_ADMIN");

        // Do controller chưa triển khai nên sau khi vượt qua SecurityFilter,
        // kết quả mong đợi là 404 (Not Found) thay vì 401
        mockMvc.perform(get("/api/v1/users")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("CORS preflight request trả về các header hợp lệ theo cấu hình bao gồm X-Correlation-Id và X-Request-Id")
    void corsPreflightShouldReturnExpectedHeaders() throws Exception {
        mockMvc.perform(options("/api/v1/auth/login")
                        .header("Origin", "http://localhost:5173")
                        .header("Access-Control-Request-Method", "POST")
                        .header("Access-Control-Request-Headers", "Authorization,X-Correlation-Id,X-Request-Id"))
                .andExpect(status().isOk())
                .andExpect(header().exists("Access-Control-Allow-Origin"))
                .andExpect(header().string("Access-Control-Allow-Headers", containsString("X-Correlation-Id")))
                .andExpect(header().string("Access-Control-Allow-Headers", containsString("X-Request-Id")));
    }

    @Test
    @DisplayName("CorrelationIdFilter gắn X-Correlation-Id vào response header")
    void correlationIdFilterShouldEchoHeader() throws Exception {
        mockMvc.perform(get("/actuator/health")
                        .header(CorrelationIdFilter.HEADER_CORRELATION_ID, "trace-health-01"))
                .andExpect(status().isOk())
                .andExpect(header().string(CorrelationIdFilter.HEADER_CORRELATION_ID, "trace-health-01"));
    }

    @Test
    @DisplayName("Production profile rejects default or blank SERVER_PIN_PEPPER")
    void prodProfileRejectsDefaultPinPepper() {
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        SecurityConfig defaultPepperConfig = new SecurityConfig(
                null, null, null, null, "https://fas.example.com",
                SecurityConfig.DEFAULT_DEV_PIN_PEPPER, prodEnv);
        assertThatThrownBy(() -> ReflectionTestUtils.invokeMethod(defaultPepperConfig, "validateProductionSecrets"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("SERVER_PIN_PEPPER");

        SecurityConfig validPepperConfig = new SecurityConfig(
                null, null, null, null, "https://fas.example.com",
                "strong-prod-pepper-secret-2026", prodEnv);
        assertThatCode(() -> ReflectionTestUtils.invokeMethod(validPepperConfig, "validateProductionSecrets"))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("Production profile rejects blank or wildcard FAS_CORS_ALLOWED_ORIGINS")
    void prodProfileRejectsWildcardOrBlankCorsOrigins() {
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");

        for (String badOrigins : new String[]{"", "   ", "*", "*, "}) {
            SecurityConfig invalidCorsConfig = new SecurityConfig(
                    null, null, null, null, badOrigins,
                    "strong-prod-pepper-secret-2026", prodEnv);
            assertThatThrownBy(() -> ReflectionTestUtils.invokeMethod(invalidCorsConfig, "validateProductionSecrets"))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("FAS_CORS_ALLOWED_ORIGINS");
        }

        SecurityConfig validCorsConfig = new SecurityConfig(
                null, null, null, null, "https://fas.example.com,https://admin.example.com",
                "strong-prod-pepper-secret-2026", prodEnv);
        assertThatCode(() -> ReflectionTestUtils.invokeMethod(validCorsConfig, "validateProductionSecrets"))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("application-prod.yml disables Swagger UI, OpenAPI docs, and SQL logging")
    void prodProfileYamlDisablesSwaggerAndSqlLogging() {
        YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource("application-prod.yml"));
        var props = yaml.getObject();

        assertThat(props).isNotNull();
        assertThat(props.getProperty("springdoc.api-docs.enabled")).isEqualTo("false");
        assertThat(props.getProperty("springdoc.swagger-ui.enabled")).isEqualTo("false");
        assertThat(props.getProperty("spring.jpa.show-sql")).isEqualTo("false");
        assertThat(props.getProperty("spring.jpa.properties.hibernate.format_sql")).isEqualTo("false");
        assertThat(props.getProperty("fas.security.cookie.secure")).isEqualTo("true");
        assertThat(props.getProperty("fas.security.jwt-expiration-minutes"))
                .isEqualTo("${JWT_EXPIRATION_MINUTES:15}");
        assertThat(props.getProperty("fas.security.cors.allowed-origins"))
                .isEqualTo("${FAS_CORS_ALLOWED_ORIGINS}");
    }
}
