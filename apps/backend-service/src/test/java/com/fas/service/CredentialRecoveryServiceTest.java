package com.fas.service;

import com.fas.api.dto.recovery.ResetCredentialsRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.ResetCredentialsResponse;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.security.websocket.StompSessionRegistry;
import com.fas.service.audit.AuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử Dịch vụ Khôi phục Thông tin Xác thực (Reset Password & Reset PIN, SoD, No Self-Approval).
 */
@ExtendWith(MockitoExtension.class)
class CredentialRecoveryServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private SessionService sessionService;

    @Mock
    private PinService pinService;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @Mock
    private BiometricCryptoService biometricCryptoService;

    @Mock
    private AuditService auditService;

    @Mock
    private StompSessionRegistry stompSessionRegistry;

    @Mock
    private PlatformTransactionManager transactionManager;

    private CredentialRecoveryService credentialRecoveryService;

    @BeforeEach
    void setUp() {
        credentialRecoveryService = new CredentialRecoveryService(
                userRepository,
                sessionService,
                pinService,
                passwordEncoder,
                jwtAuthenticationFilter,
                biometricCryptoService,
                auditService,
                stompSessionRegistry,
                transactionManager);
    }

    @Test
    @DisplayName("HR đặt lại mật khẩu tạm: tăng tokenVersion, thu hồi phiên, xóa cache, isFallbackOverride=false")
    void resetPassword_ActiveEmployee_Success() {
        Long employeeId = 100L;
        User hrActor = User.builder().id(10L).email("hr@fas.com").role(Role.HR_MANAGER).build();
        User user = User.builder()
                .id(employeeId)
                .employeeCode("NV-100")
                .fullName("Nguyen Van A")
                .email("nva@fas.com")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .passwordHash("$2a$12$oldHashedPassword")
                .tokenVersion(1)
                .build();

        when(userRepository.findById(employeeId)).thenReturn(Optional.of(user));
        when(userRepository.findById(10L)).thenReturn(Optional.of(hrActor));
        when(passwordEncoder.encode(anyString())).thenAnswer(inv -> "$2a$12$newHashed_" + inv.getArgument(0));
        when(transactionManager.getTransaction(any(TransactionDefinition.class)))
                .thenReturn(new SimpleTransactionStatus());
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        ResetCredentialsResponse response = credentialRecoveryService.resetCredentials(
                employeeId, new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null), 10L);

        assertThat(response).isNotNull();
        assertThat(response.userId()).isEqualTo(employeeId);
        assertThat(response.resetType()).isEqualTo("PASSWORD");
        assertThat(response.sessionsRevoked()).isTrue();
        assertThat(response.passwordResetEmailQueued()).isTrue();

        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(captor.capture());
        User updated = captor.getValue();
        assertThat(updated.getPasswordHash()).startsWith("$2a$12$newHashed_");
        assertThat(updated.getTokenVersion()).isEqualTo(2);

        verify(sessionService).revokeAllSessionsForUser(employeeId);
        verify(jwtAuthenticationFilter).evictTokenVersionCache("nva@fas.com");
        verify(jwtAuthenticationFilter).evictTokenVersionCache("NV-100");
        verify(stompSessionRegistry).disconnectUserSessions(
                eq(employeeId), eq(StompErrorPayload.CODE_SESSION_REVOKED), anyString());
        verify(auditService).logAudit(
                eq("RESET_CREDENTIALS"), eq("USER"), eq("100"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("ADMIN đặt lại PIN và mật khẩu (BOTH): cập nhật cả 2 và ghi isFallbackOverride=true")
    void resetCredentials_BothByAdmin_Success() {
        Long employeeId = 100L;
        User adminActor = User.builder().id(1L).email("admin@fas.com").role(Role.ADMIN).build();
        User user = User.builder()
                .id(employeeId)
                .employeeCode("NV-100")
                .email("nva@fas.com")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(3)
                .build();

        when(userRepository.findById(employeeId)).thenReturn(Optional.of(user));
        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$encodedTempPass");
        when(passwordEncoder.encode("654321")).thenReturn("$2a$12$encodedPin");
        when(biometricCryptoService.generateRandomBytes(16)).thenReturn(new byte[16]);
        when(biometricCryptoService.derivePinBaseKdf(any(), any())).thenReturn(new byte[32]);
        when(biometricCryptoService.encryptPinKdf(any(), eq(100L)))
                .thenReturn(new BiometricCryptoService.EncryptedPayload(new byte[]{1}, new byte[]{2}, (short) 1));
        when(transactionManager.getTransaction(any(TransactionDefinition.class)))
                .thenReturn(new SimpleTransactionStatus());
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        ResetCredentialsResponse response = credentialRecoveryService.resetCredentials(
                employeeId,
                new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.BOTH, "654321"),
                1L);

        // Xác minh BCrypt và Argon2id (derivePinBaseKdf) chạy NGOÀI TransactionTemplate (ADR-0005)
        InOrder order = inOrder(passwordEncoder, biometricCryptoService, transactionManager, userRepository);
        order.verify(passwordEncoder).encode(argThat(raw -> !"654321".equals(raw)));
        order.verify(passwordEncoder).encode("654321");
        order.verify(biometricCryptoService).derivePinBaseKdf(any(), any());
        order.verify(transactionManager).getTransaction(any(TransactionDefinition.class));
        order.verify(userRepository).save(user);

        assertThat(response.userId()).isEqualTo(100L);
        assertThat(response.resetType()).isEqualTo("BOTH");
        assertThat(response.sessionsRevoked()).isTrue();
        assertThat(response.passwordResetEmailQueued()).isTrue();
        assertThat(user.getTokenVersion()).isEqualTo(4);
        verify(stompSessionRegistry).disconnectUserSessions(
                eq(100L), eq(StompErrorPayload.CODE_SESSION_REVOKED), anyString());
        verify(auditService).logAudit(
                eq("RESET_CREDENTIALS"), eq("USER"), eq("100"), eq(null), any(), eq(true));
    }

    @Test
    @DisplayName("No Self-Approval: từ chối 403 SELF_APPROVAL_FORBIDDEN khi tự đặt lại thông tin xác thực")
    void resetCredentials_SelfApproval_Throws403() {
        User adminActor = User.builder().id(1L).email("admin@fas.com").role(Role.ADMIN).build();
        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));

        assertThatThrownBy(() -> credentialRecoveryService.resetCredentials(
                1L, new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null), 1L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("HR_MANAGER SoD: từ chối 403 SOD_VIOLATION khi HR_MANAGER đặt lại cho DPO/ADMIN và ghi AuditLog")
    void resetCredentials_HrTargetingNonEmployee_ThrowsSodViolation() {
        User hrActor = User.builder().id(10L).email("hr@fas.com").role(Role.HR_MANAGER).build();
        User dpoTarget = User.builder().id(20L).email("dpo@fas.com").role(Role.DPO).build();

        when(userRepository.findById(20L)).thenReturn(Optional.of(dpoTarget));
        when(userRepository.findById(10L)).thenReturn(Optional.of(hrActor));

        assertThatThrownBy(() -> credentialRecoveryService.resetCredentials(
                20L, new ResetCredentialsRequest(ResetCredentialsRequest.ResetType.PASSWORD, null), 10L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SOD_VIOLATION));

        verify(auditService).logAudit(
                eq("SOD_VIOLATION_BLOCKED"), eq("USER"), eq("20"), eq(null), any(), eq(false));
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("Cấp lại mật khẩu cho nhân sự không tồn tại ném EMPLOYEE_NOT_FOUND")
    void resetPassword_EmployeeNotFound_ThrowsException() {
        when(userRepository.findById(999L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> credentialRecoveryService.resetPassword(999L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

        verify(sessionService, never()).revokeAllSessionsForUser(any());
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("Từ chối cấp lại mật khẩu cho nhân sự đã thôi việc (TERMINATED)")
    void resetPassword_TerminatedEmployee_ThrowsAccessDenied() {
        Long employeeId = 101L;
        User user = User.builder()
                .id(employeeId)
                .employeeCode("NV-101")
                .status(EmployeeStatus.TERMINATED)
                .employmentStatus(EmploymentStatus.TERMINATED)
                .build();

        when(userRepository.findById(employeeId)).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> credentialRecoveryService.resetPassword(employeeId))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.ACCESS_DENIED));

        verify(sessionService, never()).revokeAllSessionsForUser(any());
        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("Đặt lại mã PIN dự phòng ủy quyền cho PinService xử lý")
    void resetPin_ValidRequest_DelegatesToPinService() {
        Long userId = 100L;
        PinResetRequest request = new PinResetRequest("CurrentPassword123!", "654321");
        PinOperationResult expectedResult = new PinOperationResult(true, "Đặt lại mã PIN thành công");

        when(pinService.resetPinWithPassword(userId, request)).thenReturn(expectedResult);

        PinOperationResult actualResult = credentialRecoveryService.resetPin(userId, request);

        assertThat(actualResult).isNotNull();
        assertThat(actualResult.hasPin()).isTrue();
        assertThat(actualResult.message()).isEqualTo("Đặt lại mã PIN thành công");
        verify(pinService).resetPinWithPassword(userId, request);
    }

    @Test
    @DisplayName("Đặt lại PIN với request null ném VALIDATION_FAILED")
    void resetPin_NullRequest_ThrowsException() {
        assertThatThrownBy(() -> credentialRecoveryService.resetPin(100L, null))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        verify(pinService, never()).resetPinWithPassword(any(), any());
    }
}
