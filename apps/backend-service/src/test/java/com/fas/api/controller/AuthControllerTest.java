package com.fas.api.controller;

import com.fas.api.dto.auth.UserProfile;
import com.fas.api.dto.request.ChangePasswordRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.RefreshTokenRequest;
import com.fas.api.dto.response.LoginResponse;
import com.fas.api.dto.response.TokenResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.security.CurrentUserService;
import com.fas.service.AccountManagementService;
import com.fas.service.AuthService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.security.Principal;
import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bộ kiểm thử REST Controller cho AuthController
 * (API-BE-001, API-BE-002, APD-BE-002, TASK-BE-020, BLD-BE-007).
 */
@ExtendWith(MockitoExtension.class)
class AuthControllerTest {

        private MockMvc mockMvc;

        private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

        @Mock
        private AuthService authService;

        @Mock
        private AccountManagementService accountManagementService;

        @Mock
        private CurrentUserService currentUserService;

        @Mock
        private com.fas.service.SessionService sessionService;

        @InjectMocks
        private AuthController authController;

        private UserProfile sampleProfile;

        @BeforeEach
        void setUp() {
                this.mockMvc = MockMvcBuilders
                                .standaloneSetup(authController)
                                .setControllerAdvice(new GlobalExceptionHandler())
                                .build();
                this.sampleProfile = new UserProfile(
                                1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                                1L, List.of(1L, 2L), 10L, Role.EMPLOYEE,
                                EmploymentStatus.ACTIVE, BiometricStatus.NOT_CONSENTED, null, null);
        }

        @Nested
        @DisplayName("1. Đăng nhập hệ thống (POST /api/v1/auth/login)")
        class LoginTests {

                @Test
                @DisplayName("Đăng nhập thành công bằng email hoặc mã nhân viên trả về 200 OK kèm expiresInSeconds=900 và UserProfile")
                void login_Success_Returns200() throws Exception {
                        LoginRequest request = new LoginRequest("NV-1042", "Password@123");

                        LoginResponse response = new LoginResponse(
                                        "jwt-access-token", "refresh-token-uuid", "Bearer", 900L, sampleProfile);

                        when(authService.login(any(LoginRequest.class))).thenReturn(response);

                        mockMvc.perform(post("/api/v1/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isOk())
                                        .andExpect(jsonPath("$.accessToken").value("jwt-access-token"))
                                        .andExpect(jsonPath("$.refreshToken").value("refresh-token-uuid"))
                                        .andExpect(jsonPath("$.tokenType").value("Bearer"))
                                        .andExpect(jsonPath("$.expiresInSeconds").value(900))
                                        .andExpect(jsonPath("$.user.id").value(1042))
                                        .andExpect(jsonPath("$.user.employeeCode").value("NV-1042"))
                                        .andExpect(jsonPath("$.user.siteId").value(1))
                                        .andExpect(jsonPath("$.user.employmentStatus").value("ACTIVE"))
                                        .andExpect(jsonPath("$.user.biometricStatus").value("NOT_CONSENTED"));

                        verify(authService).login(any(LoginRequest.class));
                }

                @Test
                @DisplayName("Sai mật khẩu hoặc tài khoản không tồn tại -> trả về 401 Unauthorized")
                void login_InvalidCredentials_Returns401() throws Exception {
                        LoginRequest request = new LoginRequest("dung.nv@company.com", "WrongPassword");

                        when(authService.login(any(LoginRequest.class)))
                                        .thenThrow(new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS,
                                                        "Email/mã nhân viên hoặc mật khẩu không chính xác"));

                        mockMvc.perform(post("/api/v1/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isUnauthorized())
                                        .andExpect(jsonPath("$.code").value("AUTH_INVALID_CREDENTIALS"))
                                        .andExpect(jsonPath("$.detail")
                                                        .value(containsString("không chính xác")));
                }

                @Test
                @DisplayName("Identifier để trống -> trả về 400 Bad Request kèm invalidParams")
                void login_BlankIdentifier_Returns400() throws Exception {
                        LoginRequest request = new LoginRequest("", "Password@123");

                        mockMvc.perform(post("/api/v1/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isBadRequest())
                                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                                        .andExpect(jsonPath("$.invalidParams", hasSize(greaterThanOrEqualTo(1))));
                }

                @Test
                @DisplayName("Mật khẩu dưới 8 ký tự -> trả về 400 Bad Request")
                void login_ShortPassword_Returns400() throws Exception {
                        LoginRequest request = new LoginRequest("dung.nv@company.com", "short");

                        mockMvc.perform(post("/api/v1/auth/login")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isBadRequest())
                                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
                }
        }

        @Nested
        @DisplayName("2. Làm mới Token (POST /api/v1/auth/refresh)")
        class RefreshTokenTests {

                @Test
                @DisplayName("Làm mới token thành công trả về 200 OK kèm expiresInSeconds=900 và UserProfile")
                void refreshToken_Success_Returns200() throws Exception {
                        RefreshTokenRequest request = new RefreshTokenRequest("valid-refresh-token");
                        TokenResponse response = new TokenResponse(
                                        "new-jwt-token", "new-refresh-token", "Bearer", 900L, sampleProfile);

                        when(authService.refreshToken(any(RefreshTokenRequest.class))).thenReturn(response);

                        mockMvc.perform(post("/api/v1/auth/refresh")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isOk())
                                        .andExpect(jsonPath("$.accessToken").value("new-jwt-token"))
                                        .andExpect(jsonPath("$.refreshToken").value("new-refresh-token"))
                                        .andExpect(jsonPath("$.expiresInSeconds").value(900))
                                        .andExpect(jsonPath("$.user.employeeCode").value("NV-1042"));

                        verify(authService).refreshToken(any(RefreshTokenRequest.class));
                }

                @Test
                @DisplayName("Refresh token hết hạn hoặc không hợp lệ -> trả về 401 Unauthorized")
                void refreshToken_ExpiredOrInvalid_Returns401() throws Exception {
                        RefreshTokenRequest request = new RefreshTokenRequest("expired-token");

                        when(authService.refreshToken(any(RefreshTokenRequest.class)))
                                        .thenThrow(new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS,
                                                        "Refresh Token không hợp lệ hoặc đã hết hạn"));

                        mockMvc.perform(post("/api/v1/auth/refresh")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isUnauthorized())
                                        .andExpect(jsonPath("$.code").value("AUTH_INVALID_CREDENTIALS"));
                }

                @Test
                @DisplayName("Refresh token để trống -> trả về 400 Bad Request")
                void refreshToken_BlankToken_Returns400() throws Exception {
                        RefreshTokenRequest request = new RefreshTokenRequest("  ");

                        mockMvc.perform(post("/api/v1/auth/refresh")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isBadRequest())
                                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
                }
        }

        @Nested
        @DisplayName("3. Hồ sơ phiên hiện tại (GET /api/v1/auth/me)")
        class CurrentUserTests {

                @Test
                @DisplayName("GET /api/v1/auth/me trả về UserProfile đầy đủ")
                void getCurrentUser_ReturnsProfile() throws Exception {
                        when(currentUserService.getCurrentUserId(any())).thenReturn(1042L);
                        when(authService.getUserProfile(1042L)).thenReturn(sampleProfile);

                        mockMvc.perform(get("/api/v1/auth/me").principal(() -> "dung.nv@company.com"))
                                        .andExpect(status().isOk())
                                        .andExpect(jsonPath("$.id").value(1042))
                                        .andExpect(jsonPath("$.siteId").value(1))
                                        .andExpect(jsonPath("$.employmentStatus").value("ACTIVE"))
                                        .andExpect(jsonPath("$.biometricStatus").value("NOT_CONSENTED"));
                }
        }

        @Nested
        @DisplayName("4. Đổi mật khẩu tự nguyện (POST /api/v1/auth/change-password)")
        class ChangePasswordTests {

                private final Principal mockPrincipal = () -> "dung.nv@company.com";

                @Test
                @DisplayName("Đổi mật khẩu thành công trả về 204 No Content")
                void changePassword_Success_Returns204() throws Exception {
                        ChangePasswordRequest request = new ChangePasswordRequest("OldPassword@123", "NewPassword@123");
                        User user = User.builder().id(1042L).email("dung.nv@company.com").build();

                        when(currentUserService.getCurrentUserId(any())).thenReturn(user.getId());
                        doNothing().when(accountManagementService).changePassword(eq(1042L),
                                        any(ChangePasswordRequest.class));

                        mockMvc.perform(post("/api/v1/auth/change-password")
                                        .principal(mockPrincipal)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isNoContent());

                        verify(accountManagementService).changePassword(eq(1042L), any(ChangePasswordRequest.class));
                }

                @Test
                @DisplayName("Sai mật khẩu hiện tại -> trả về 401 Unauthorized")
                void changePassword_WrongCurrentPassword_Returns401() throws Exception {
                        ChangePasswordRequest request = new ChangePasswordRequest("WrongPassword@123",
                                        "NewPassword@123");
                        User user = User.builder().id(1042L).email("dung.nv@company.com").build();

                        when(currentUserService.getCurrentUserId(any())).thenReturn(user.getId());
                        doThrow(new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS,
                                        "Mật khẩu hiện tại không chính xác"))
                                        .when(accountManagementService)
                                        .changePassword(eq(1042L), any(ChangePasswordRequest.class));

                        mockMvc.perform(post("/api/v1/auth/change-password")
                                        .principal(mockPrincipal)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isUnauthorized())
                                        .andExpect(jsonPath("$.code").value("AUTH_INVALID_CREDENTIALS"));
                }

                @Test
                @DisplayName("Mật khẩu mới trùng mật khẩu hiện tại -> trả về 400 Bad Request")
                void changePassword_SamePassword_Returns400() throws Exception {
                        ChangePasswordRequest request = new ChangePasswordRequest("CurrentPassword@123",
                                        "CurrentPassword@123");
                        User user = User.builder().id(1042L).email("dung.nv@company.com").build();

                        when(currentUserService.getCurrentUserId(any())).thenReturn(user.getId());
                        doThrow(new ApiException(ApiErrorCode.VALIDATION_FAILED,
                                        "Mật khẩu mới phải khác mật khẩu hiện tại"))
                                        .when(accountManagementService)
                                        .changePassword(eq(1042L), any(ChangePasswordRequest.class));

                        mockMvc.perform(post("/api/v1/auth/change-password")
                                        .principal(mockPrincipal)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isBadRequest())
                                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
                }

                @Test
                @DisplayName("Mật khẩu mới không hợp lệ -> trả về 400 Bad Request")
                void changePassword_ValidationFailed_Returns400() throws Exception {
                        ChangePasswordRequest request = new ChangePasswordRequest("CurrentPassword@123", "short");

                        mockMvc.perform(post("/api/v1/auth/change-password")
                                        .principal(mockPrincipal)
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isBadRequest())
                                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

                        verify(accountManagementService, never()).changePassword(any(), any());
                }

                @Test
                @DisplayName("Chưa đăng nhập (thiếu Principal) -> trả về 403 Forbidden")
                void changePassword_Unauthenticated_Returns403() throws Exception {
                        when(currentUserService.getCurrentUserId(any()))
                                        .thenThrow(new ApiException(ApiErrorCode.ACCESS_DENIED,
                                                        "Người dùng chưa đăng nhập"));
                        ChangePasswordRequest request = new ChangePasswordRequest("OldPassword@123", "NewPassword@123");

                        mockMvc.perform(post("/api/v1/auth/change-password")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isForbidden())
                                        .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
                }
        }

        @Nested
        @DisplayName("5. Đăng xuất hệ thống (POST /api/v1/auth/logout)")
        class LogoutTests {

                @Test
                @DisplayName("Đăng xuất thành công trả về 204 No Content và thu hồi token")
                void logout_Success_Returns204() throws Exception {
                        com.fas.api.dto.request.LogoutRequest request = new com.fas.api.dto.request.LogoutRequest(
                                        "sample-refresh-token");

                        mockMvc.perform(post("/api/v1/auth/logout")
                                        .contentType(MediaType.APPLICATION_JSON)
                                        .content(objectMapper.writeValueAsString(request)))
                                        .andExpect(status().isNoContent());

                        verify(sessionService).logout("sample-refresh-token");
                }

                @Test
                @DisplayName("Đăng xuất với body rỗng trả về 204 No Content không gọi sessionService")
                void logout_EmptyBody_Returns204() throws Exception {
                        mockMvc.perform(post("/api/v1/auth/logout"))
                                        .andExpect(status().isNoContent());

                        verify(sessionService, never()).logout(any());
                }
        }
}
