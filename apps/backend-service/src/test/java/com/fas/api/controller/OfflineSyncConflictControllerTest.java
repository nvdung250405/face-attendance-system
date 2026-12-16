package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.conflict.OfflineSyncConflictResponse;
import com.fas.api.dto.conflict.ResolveConflictRequest;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.ConflictResolution;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.security.CurrentUserService;
import com.fas.service.OfflineSyncConflictService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Controller unit tests for {@link OfflineSyncConflictController}.
 */
@ExtendWith(MockitoExtension.class)
class OfflineSyncConflictControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private OfflineSyncConflictService conflictService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private OfflineSyncConflictController controller;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
                .standaloneSetup(controller)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/offline-sync-conflicts returns unwrapped PageResponse")
    void listConflicts_returnsUnwrappedPageResponse() throws Exception {
        OfflineSyncConflictResponse item = new OfflineSyncConflictResponse(
                77L, "KIOSK-01", "local-77", 101L, "NV-101", "Employee",
                Instant.parse("2026-10-12T01:05:00Z"), CaptureSource.KIOSK_FACE,
                "PERIOD_LOCKED", "Locked", OfflineSyncConflictStatus.OPEN,
                null, null, null, Instant.now());

        when(conflictService.listConflicts(eq(OfflineSyncConflictStatus.OPEN), eq("KIOSK-01"), eq(1L),
                any(Pageable.class)))
                .thenReturn(PageResponse.from(new PageImpl<>(List.of(item))));

        mockMvc.perform(get("/api/v1/admin/offline-sync-conflicts")
                        .param("status", "OPEN")
                        .param("kioskId", "KIOSK-01")
                        .param("siteId", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(77))
                .andExpect(jsonPath("$.content[0].failureCode").value("PERIOD_LOCKED"));
    }

    @Test
    @DisplayName("POST /api/v1/admin/offline-sync-conflicts/{id}/resolve returns unwrapped conflict response")
    void resolveConflict_returnsUnwrappedResponse() throws Exception {
        OfflineSyncConflictResponse resolved = new OfflineSyncConflictResponse(
                77L, "KIOSK-01", "local-77", 101L, "NV-101", "Employee",
                Instant.parse("2026-10-12T01:05:00Z"), CaptureSource.KIOSK_FACE,
                "PERIOD_LOCKED", "Locked", OfflineSyncConflictStatus.RESOLVED_MANUAL,
                1L, Instant.now(), "Đã xử lý", Instant.now());

        when(currentUserService.getCurrentUserId(any())).thenReturn(1L);
        when(conflictService.resolveConflict(eq(77L), any(ResolveConflictRequest.class), eq(1L)))
                .thenReturn(resolved);

        ResolveConflictRequest req = new ResolveConflictRequest(
                ConflictResolution.RESOLVED_MANUAL, "Đã xử lý bổ sung công", null);

        mockMvc.perform(post("/api/v1/admin/offline-sync-conflicts/77/resolve")
                        .principal(() -> "admin@company.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(77))
                .andExpect(jsonPath("$.status").value("RESOLVED_MANUAL"))
                .andExpect(jsonPath("$.resolvedBy").value(1));

        verify(conflictService).resolveConflict(eq(77L), any(ResolveConflictRequest.class), eq(1L));
    }
}
