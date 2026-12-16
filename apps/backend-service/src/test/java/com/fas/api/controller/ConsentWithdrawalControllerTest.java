package com.fas.api.controller;

import com.fas.api.dto.response.ConsentWithdrawalResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.User;
import com.fas.security.CurrentUserService;
import com.fas.service.ConsentWithdrawalService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Standalone MockMvc Unit Tests for {@link ConsentWithdrawalController}.
 */
@ExtendWith(MockitoExtension.class)
class ConsentWithdrawalControllerTest {

    private MockMvc mockMvc;

    @Mock
    private ConsentWithdrawalService consentWithdrawalService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private ConsentWithdrawalController consentWithdrawalController;

    private ConsentWithdrawalResponse sampleResponse;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
                .standaloneSetup(consentWithdrawalController)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        sampleResponse = new ConsentWithdrawalResponse(
                1L, 1042L, "NV-1042",
                Instant.now(), "192.168.1.1", Instant.now().plusSeconds(7 * 86400),
                null, Instant.now());
    }

    private static User employeeUser() {
        return User.builder().id(1042L).email("dung@company.com").employeeCode("NV-1042").build();
    }

    @Test
    @DisplayName("withdrawConsent extracts first IP from X-Forwarded-For header and returns 200 OK")
    void withdrawConsent_withXForwardedFor_usesFirstForwardedIp() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(employeeUser().getId());
        when(consentWithdrawalService.withdrawConsent(1042L, "203.0.113.10", null)).thenReturn(sampleResponse);

        mockMvc.perform(post("/api/v1/employee/consent/withdraw")
                        .principal(() -> "dung@company.com")
                        .header("X-Forwarded-For", "203.0.113.10, 10.0.0.5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).withdrawConsent(1042L, "203.0.113.10", null);
    }

    @Test
    @DisplayName("withdrawConsent forwards optional reason from JSON body")
    void withdrawConsent_withReasonBody_forwardsReason() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(employeeUser().getId());
        when(consentWithdrawalService.withdrawConsent(1042L, "127.0.0.1", "Ngưng sử dụng"))
                .thenReturn(sampleResponse);

        mockMvc.perform(post("/api/v1/employee/consent/withdraw")
                        .principal(() -> "dung@company.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Ngưng sử dụng\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).withdrawConsent(1042L, "127.0.0.1", "Ngưng sử dụng");
    }

    @Test
    @DisplayName("withdrawConsent falls back to remoteAddr when X-Forwarded-For is absent")
    void withdrawConsent_withoutXForwardedFor_usesRemoteAddr() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(employeeUser().getId());
        when(consentWithdrawalService.withdrawConsent(eq(1042L), any(), eq(null))).thenReturn(sampleResponse);

        mockMvc.perform(post("/api/v1/employee/consent/withdraw")
                        .principal(() -> "dung@company.com")
                        .with(req -> {
                            req.setRemoteAddr("198.51.100.7");
                            return req;
                        }))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).withdrawConsent(1042L, "198.51.100.7", null);
    }

    @Test
    @DisplayName("withdrawConsent with null HttpServletRequest defaults clientIp to 127.0.0.1")
    void withdrawConsent_nullRequest_defaultsClientIpToLoopback() {
        when(currentUserService.getCurrentUserId(any())).thenReturn(1042L);
        when(consentWithdrawalService.withdrawConsent(1042L, "127.0.0.1", null)).thenReturn(sampleResponse);

        ConsentWithdrawalResponse result = consentWithdrawalController.withdrawConsent(
                null, () -> "dung@company.com", null);

        assertThat(result.employeeCode()).isEqualTo("NV-1042");
        verify(consentWithdrawalService).withdrawConsent(1042L, "127.0.0.1", null);
    }

    @Test
    @DisplayName("withdrawConsent maps CONFLICT ApiException to 409 ProblemDetail")
    void withdrawConsent_alreadyWithdrawn_returns409Conflict() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(1042L);
        when(consentWithdrawalService.withdrawConsent(eq(1042L), any(), eq(null)))
                .thenThrow(new ApiException(ApiErrorCode.CONFLICT, "Đã rút chấp thuận"));

        mockMvc.perform(post("/api/v1/employee/consent/withdraw")
                        .principal(() -> "dung@company.com"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));
    }

    @Test
    @DisplayName("Nhân viên tra cứu thông tin rút cam kết gần nhất -> trả về 200 OK")
    void getLatestWithdrawal_present_returns200() throws Exception {
        when(consentWithdrawalService.getLatestWithdrawal(1042L)).thenReturn(Optional.of(sampleResponse));
        when(currentUserService.getCurrentUserId(any())).thenReturn(employeeUser().getId());

        mockMvc.perform(get("/api/v1/employee/consent/withdrawal")
                        .principal(() -> "dung@company.com"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(1042));

        verify(consentWithdrawalService).getLatestWithdrawal(1042L);
    }

    @Test
    @DisplayName("Nhân viên chưa rút cam kết -> trả về 404 RESOURCE_NOT_FOUND")
    void getLatestWithdrawal_empty_returns404() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(1042L);
        when(consentWithdrawalService.getLatestWithdrawal(1042L)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/v1/employee/consent/withdrawal")
                        .principal(() -> "dung@company.com"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @DisplayName("DPO tra cứu danh sách rút cam kết không lọc -> trả về 200 OK phân trang")
    void getAllWithdrawals_noFilter_returns200() throws Exception {
        when(consentWithdrawalService.getAllWithdrawals(any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(sampleResponse), PageRequest.of(0, 20), 1));

        mockMvc.perform(get("/api/v1/dpo/consent-withdrawals"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).getAllWithdrawals(any(Pageable.class));
    }

    @Test
    @DisplayName("DPO tra cứu với pendingOnly=true -> ủy quyền status=PENDING")
    void getAllWithdrawals_pendingOnlyTrue_delegatesPendingStatus() throws Exception {
        when(consentWithdrawalService.getAllWithdrawals(eq("PENDING"), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(sampleResponse), PageRequest.of(0, 20), 1));

        mockMvc.perform(get("/api/v1/dpo/consent-withdrawals").param("pendingOnly", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).getAllWithdrawals(eq("PENDING"), any(Pageable.class));
    }

    @Test
    @DisplayName("DPO tra cứu với status=PROCESSED -> ưu tiên status tường minh")
    void getAllWithdrawals_explicitStatus_delegatesExplicitStatus() throws Exception {
        when(consentWithdrawalService.getAllWithdrawals(eq("PROCESSED"), any(Pageable.class)))
                .thenReturn(new PageImpl<>(List.of(sampleResponse), PageRequest.of(0, 20), 1));

        mockMvc.perform(get("/api/v1/dpo/consent-withdrawals")
                        .param("status", "PROCESSED")
                        .param("pendingOnly", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].employeeCode").value("NV-1042"));

        verify(consentWithdrawalService).getAllWithdrawals(eq("PROCESSED"), any(Pageable.class));
    }

    @Test
    @DisplayName("DPO tra cứu với status không hợp lệ -> trả về 400 VALIDATION_FAILED")
    void getAllWithdrawals_invalidStatus_returns400() throws Exception {
        when(consentWithdrawalService.getAllWithdrawals(eq("BAD"), any(Pageable.class)))
                .thenThrow(new ApiException(ApiErrorCode.VALIDATION_FAILED, "Trạng thái không hợp lệ"));

        mockMvc.perform(get("/api/v1/dpo/consent-withdrawals").param("status", "BAD"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }
}
