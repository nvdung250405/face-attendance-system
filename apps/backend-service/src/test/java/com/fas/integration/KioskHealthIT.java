package com.fas.integration;

import com.fas.data.entity.Kiosk;
import com.fas.data.repository.KioskRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Spring Security PostgreSQL 16 integration tests for the Kiosk Health Check endpoint
 * requiring {@code X-Kiosk-Id} and {@code X-Kiosk-Secret}.
 */
class KioskHealthIT extends AbstractPostgresIT {

    private static final String TEST_KIOSK_ID = "KIOSK-HEALTH-TEST";
    private static final String TEST_KIOSK_SECRET = "health-secret-123";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .webAppContextSetup(this.context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .build();

        kioskRepository.save(Kiosk.builder()
                .id(TEST_KIOSK_ID)
                .locationName("Gate Test")
                .isActive(true)
                .secretTokenHash(passwordEncoder.encode(TEST_KIOSK_SECRET))
                .build());
    }

    @Test
    @DisplayName("Endpoint /api/v1/kiosk/health thiếu header Kiosk -> trả về HTTP 401 KIOSK_UNAUTHORIZED")
    void kioskHealthEndpointWithoutCredentialsShouldReturn401() throws Exception {
        mockMvc.perform(get("/api/v1/kiosk/health")
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("KIOSK_UNAUTHORIZED"));
    }

    @Test
    @DisplayName("Endpoint /api/v1/kiosk/health với X-Kiosk-Id & X-Kiosk-Secret hợp lệ trả về HTTP 200 UP + serverTime")
    void kioskHealthEndpointWithValidCredentialsShouldReturn200Up() throws Exception {
        mockMvc.perform(get("/api/v1/kiosk/health")
                        .header("X-Kiosk-Id", TEST_KIOSK_ID)
                        .header("X-Kiosk-Secret", TEST_KIOSK_SECRET)
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(jsonPath("$.serverTime").isNotEmpty());
    }
}
