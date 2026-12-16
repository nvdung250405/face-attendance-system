package com.fas.api.controller;

import com.fas.api.dto.recovery.ResetCredentialsRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.ResetCredentialsResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.User;
import com.fas.security.CurrentUserService;
import com.fas.service.CredentialRecoveryService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class CredentialRecoveryControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Mock
    private CredentialRecoveryService credentialRecoveryService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private CredentialRecoveryController credentialRecoveryController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
                .standaloneSetup(credentialRecoveryController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    private static User employeeUser() {
        return User.builder().id(1042L).email("dung@company.com").employeeCode("NV-1042").build();
    }

    @Test
    @DisplayName("Admin đặt lại thông tin xác thực (BOTH) thành công -> trả về userId, resetType, sessionsRevoked")
    void resetCredentials_WithBody_Success() throws Exception {
        ResetCredentialsRequest request = new ResetCredentialsRequest(
                ResetCredentialsRequest.ResetType.BOTH, "654321");
        ResetCredentialsResponse response = new ResetCredentialsResponse(1042L, "BOTH", true, true);

        when(currentUserService.getCurrentUserId(any())).thenReturn(1L);
        when(credentialRecoveryService.resetCredentials(eq(1042L), any(ResetCredentialsRequest.class), eq(1L)))
                .thenReturn(response);

        mockMvc.perform(post("/api/v1/admin/employees/1042/credentials/reset")
                        .principal(() -> "admin@fas.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(1042))
                .andExpect(jsonPath("$.resetType").value("BOTH"))
                .andExpect(jsonPath("$.sessionsRevoked").value(true))
                .andExpect(jsonPath("$.passwordResetEmailQueued").value(true));

        verify(credentialRecoveryService).resetCredentials(eq(1042L), any(ResetCredentialsRequest.class), eq(1L));
    }

    @Test
    @DisplayName("HR_MANAGER đặt lại cho ADMIN -> trả về 403 SOD_VIOLATION")
    void resetCredentials_SodViolation_Returns403() throws Exception {
        ResetCredentialsRequest request = new ResetCredentialsRequest(
                ResetCredentialsRequest.ResetType.PASSWORD, null);

        when(currentUserService.getCurrentUserId(any())).thenReturn(10L);
        when(credentialRecoveryService.resetCredentials(eq(1L), any(), eq(10L)))
                .thenThrow(new ApiException(ApiErrorCode.SOD_VIOLATION, "SoD Violation"));

        mockMvc.perform(post("/api/v1/admin/employees/1/credentials/reset")
                        .principal(() -> "hr@fas.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("SOD_VIOLATION"));
    }

    @Test
    @DisplayName("Nhân viên đặt lại PIN thành công -> trả về 200 OK")
    void resetPin_Success() throws Exception {
        PinResetRequest request = new PinResetRequest("Current@123", "654321");
        PinOperationResult result = new PinOperationResult(true, "Đặt lại mã PIN thành công");

        when(credentialRecoveryService.resetPin(eq(1042L), any(PinResetRequest.class))).thenReturn(result);

        when(currentUserService.getCurrentUserId(any())).thenReturn(employeeUser().getId());

        mockMvc.perform(post("/api/v1/employee/pin/reset")
                        .principal(() -> "dung@company.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.hasPin").value(true));

        verify(credentialRecoveryService).resetPin(eq(1042L), any(PinResetRequest.class));
    }

    @Test
    @DisplayName("Đặt lại PIN với dữ liệu sai định dạng (PIN < 6 số) -> trả về 400 Bad Request")
    void resetPin_InvalidPin_Returns400() throws Exception {
        PinResetRequest request = new PinResetRequest("Current@123", "123");

        mockMvc.perform(post("/api/v1/employee/pin/reset")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        verifyNoInteractions(credentialRecoveryService);
    }
}
