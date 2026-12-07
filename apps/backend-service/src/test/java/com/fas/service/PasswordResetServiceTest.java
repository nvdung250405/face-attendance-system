package com.fas.service;

import com.fas.api.websocket.StompErrorPayload;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.PasswordResetToken;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.PasswordResetTokenRepository;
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
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.SimpleTransactionStatus;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử đơn vị cho {@link PasswordResetService} (FR-23, ADR-0008).
 */
@ExtendWith(MockitoExtension.class)
class PasswordResetServiceTest {

    private static final Instant FIXED_NOW = Instant.parse("2026-04-01T10:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordResetTokenRepository passwordResetTokenRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private SessionService sessionService;

    @Mock
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @Mock
    private StompSessionRegistry stompSessionRegistry;

    @Mock
    private AuditService auditService;

    @Mock
    private JavaMailSender mailSender;

    @Mock
    private PlatformTransactionManager transactionManager;

    private PasswordResetService passwordResetService;

    @BeforeEach
    void setUp() {
        passwordResetService = new PasswordResetService(
                userRepository,
                passwordResetTokenRepository,
                passwordEncoder,
                sessionService,
                jwtAuthenticationFilter,
                stompSessionRegistry,
                auditService,
                null,
                mailSender,
                null,
                transactionManager,
                FIXED_CLOCK,
                "test-pepper-secret",
                "smtp.internal.local",
                "no-reply@fas.company.com",
                "https://portal.fas.company.com/reset-password");
    }

    @Test
    @DisplayName("forgotPassword với tài khoản ACTIVE (gồm user nhập hàng loạt passwordHash=null): lưu HMAC token TTL 15p và gửi SMTP trên Virtual Thread")
    void forgotPassword_ActiveImportedUser_SavesHmacTokenAndDispatchesEmailAsync() throws Exception {
        User importedUser = User.builder()
                .id(42L)
                .employeeCode("NV-0042")
                .fullName("Tran Thi B")
                .email("b.tran@company.com")
                .passwordHash(null)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build();

        when(transactionManager.getTransaction(any(TransactionDefinition.class)))
                .thenReturn(new SimpleTransactionStatus());
        when(userRepository.findByEmail("b.tran@company.com")).thenReturn(Optional.of(importedUser));
        when(passwordResetTokenRepository.save(any(PasswordResetToken.class)))
                .thenAnswer(inv -> inv.getArgument(0));

        CountDownLatch emailLatch = new CountDownLatch(1);
        AtomicReference<SimpleMailMessage> sentMessage = new AtomicReference<>();
        AtomicReference<Boolean> ranOnVirtualThread = new AtomicReference<>(false);
        doAnswer(inv -> {
            sentMessage.set(inv.getArgument(0));
            ranOnVirtualThread.set(Thread.currentThread().isVirtual());
            emailLatch.countDown();
            return null;
        }).when(mailSender).send(any(SimpleMailMessage.class));

        passwordResetService.forgotPassword("  B.Tran@Company.com ", "10.0.0.15");

        ArgumentCaptor<PasswordResetToken> tokenCaptor = ArgumentCaptor.forClass(PasswordResetToken.class);
        verify(passwordResetTokenRepository).save(tokenCaptor.capture());
        PasswordResetToken savedToken = tokenCaptor.getValue();
        assertThat(savedToken.getUser().getId()).isEqualTo(42L);
        assertThat(savedToken.getTokenHash()).hasSize(64);
        assertThat(savedToken.getRequestedIp()).isEqualTo("10.0.0.15");
        assertThat(savedToken.getExpiresAt()).isEqualTo(FIXED_NOW.plus(Duration.ofMinutes(15)));
        assertThat(savedToken.getUsedAt()).isNull();

        assertThat(emailLatch.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(ranOnVirtualThread.get()).isTrue();
        assertThat(sentMessage.get()).isNotNull();
        assertThat(sentMessage.get().getTo()).containsExactly("b.tran@company.com");
        assertThat(sentMessage.get().getText()).contains("https://portal.fas.company.com/reset-password?token=");
    }

    @Test
    @DisplayName("forgotPassword với email không tồn tại hoặc tài khoản TERMINATED: trả về bình thường không lưu token hay gửi email")
    void forgotPassword_UnknownOrTerminatedUser_ReturnsSilentlyWithoutEnumeration() {
        when(userRepository.findByEmail("unknown@company.com")).thenReturn(Optional.empty());
        User terminated = User.builder()
                .id(99L)
                .email("terminated@company.com")
                .status(EmployeeStatus.TERMINATED)
                .employmentStatus(EmploymentStatus.TERMINATED)
                .build();
        when(userRepository.findByEmail("terminated@company.com")).thenReturn(Optional.of(terminated));

        passwordResetService.forgotPassword("unknown@company.com", "10.0.0.1");
        passwordResetService.forgotPassword("terminated@company.com", "10.0.0.2");

        verify(passwordResetTokenRepository, never()).save(any());
        verify(mailSender, never()).send(any(SimpleMailMessage.class));
    }

    @Test
    @DisplayName("forgotPassword vượt quá 5 yêu cầu/giờ theo email -> ném 429 RATE_LIMITED")
    void forgotPassword_ExceedsEmailRateLimit_Throws429() {
        when(userRepository.findByEmail("limit@company.com")).thenReturn(Optional.empty());

        for (int i = 0; i < 5; i++) {
            passwordResetService.forgotPassword("Limit@Company.com", "10.0.1." + i);
        }

        assertThatThrownBy(() -> passwordResetService.forgotPassword("limit@company.com", "10.0.1.99"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RATE_LIMITED));
    }

    @Test
    @DisplayName("forgotPassword vượt quá 5 yêu cầu/giờ theo IP -> ném 429 RATE_LIMITED")
    void forgotPassword_ExceedsIpRateLimit_Throws429() {
        when(userRepository.findByEmail(anyString())).thenReturn(Optional.empty());

        for (int i = 0; i < 5; i++) {
            passwordResetService.forgotPassword("user" + i + "@company.com", "192.168.1.50");
        }

        assertThatThrownBy(() -> passwordResetService.forgotPassword("user5@company.com", "192.168.1.50"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RATE_LIMITED));
    }

    @Test
    @DisplayName("resetPassword hợp lệ: BCrypt chạy NGOÀI transaction, tiêu thụ token FOR UPDATE, tăng tokenVersion, thu hồi phiên, ngắt STOMP và ghi AuditLog")
    void resetPassword_ValidToken_RunsBcryptOutsideTxAndRevokesAllSessions() {
        String rawToken = "a".repeat(43);
        String expectedHash = passwordResetService.computeTokenHash(rawToken);

        User user = User.builder()
                .id(77L)
                .employeeCode("NV-0077")
                .email("emp77@company.com")
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(2)
                .build();
        PasswordResetToken resetToken = PasswordResetToken.builder()
                .id(501L)
                .user(user)
                .tokenHash(expectedHash)
                .expiresAt(FIXED_NOW.plus(Duration.ofMinutes(10)))
                .createdAt(FIXED_NOW.minus(Duration.ofMinutes(5)))
                .build();

        when(passwordEncoder.encode("NewSecure123")).thenReturn("$2a$10$encodedNewHash");
        when(transactionManager.getTransaction(any(TransactionDefinition.class)))
                .thenReturn(new SimpleTransactionStatus());
        when(passwordResetTokenRepository.findByTokenHashForUpdate(expectedHash))
                .thenReturn(Optional.of(resetToken));
        when(passwordResetTokenRepository.save(any(PasswordResetToken.class)))
                .thenAnswer(inv -> inv.getArgument(0));
        when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

        passwordResetService.resetPassword(rawToken, "NewSecure123");

        // Xác minh BCrypt chạy trước khi mở DB transaction (ADR-0008)
        InOrder order = inOrder(passwordEncoder, transactionManager, passwordResetTokenRepository, userRepository);
        order.verify(passwordEncoder).encode("NewSecure123");
        order.verify(transactionManager).getTransaction(any(TransactionDefinition.class));
        order.verify(passwordResetTokenRepository).findByTokenHashForUpdate(expectedHash);
        order.verify(userRepository).save(user);

        assertThat(resetToken.getUsedAt()).isEqualTo(FIXED_NOW);
        assertThat(user.getPasswordHash()).isEqualTo("$2a$10$encodedNewHash");
        assertThat(user.getTokenVersion()).isEqualTo(3);

        verify(sessionService).revokeAllSessionsForUser(77L);
        verify(jwtAuthenticationFilter).evictTokenVersionCache("emp77@company.com");
        verify(jwtAuthenticationFilter).evictTokenVersionCache("NV-0077");
        verify(stompSessionRegistry).disconnectUserSessions(
                eq(77L), eq(StompErrorPayload.CODE_SESSION_REVOKED), anyString());
        verify(auditService).logAudit(
                eq("PASSWORD_RESET_COMPLETED"), eq("USER"), eq("77"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("resetPassword với token không tồn tại, đã dùng hoặc đã hết hạn -> ném 400 RESET_TOKEN_INVALID_OR_EXPIRED")
    void resetPassword_MissingUsedOrExpiredToken_Throws400() {
        String rawToken = "b".repeat(43);
        String expectedHash = passwordResetService.computeTokenHash(rawToken);
        when(passwordEncoder.encode("NewSecure123")).thenReturn("$2a$10$encoded");
        when(transactionManager.getTransaction(any(TransactionDefinition.class)))
                .thenReturn(new SimpleTransactionStatus());

        // Missing token
        when(passwordResetTokenRepository.findByTokenHashForUpdate(expectedHash)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> passwordResetService.resetPassword(rawToken, "NewSecure123"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED));

        // Used token
        User activeUser = User.builder()
                .id(1L).status(EmployeeStatus.ACTIVE).employmentStatus(EmploymentStatus.ACTIVE).build();
        PasswordResetToken usedToken = PasswordResetToken.builder()
                .user(activeUser)
                .tokenHash(expectedHash)
                .expiresAt(FIXED_NOW.plus(Duration.ofMinutes(5)))
                .usedAt(FIXED_NOW.minusSeconds(10))
                .build();
        when(passwordResetTokenRepository.findByTokenHashForUpdate(expectedHash)).thenReturn(Optional.of(usedToken));
        assertThatThrownBy(() -> passwordResetService.resetPassword(rawToken, "NewSecure123"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED));

        // Expired token
        PasswordResetToken expiredToken = PasswordResetToken.builder()
                .user(activeUser)
                .tokenHash(expectedHash)
                .expiresAt(FIXED_NOW.minusSeconds(1))
                .build();
        when(passwordResetTokenRepository.findByTokenHashForUpdate(expectedHash)).thenReturn(Optional.of(expiredToken));
        assertThatThrownBy(() -> passwordResetService.resetPassword(rawToken, "NewSecure123"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESET_TOKEN_INVALID_OR_EXPIRED));
    }

    @Test
    @DisplayName("resetPassword với mật khẩu yếu -> ném 400 VALIDATION_FAILED mà không gọi DB hay BCrypt")
    void resetPassword_WeakPassword_ThrowsValidationFailed() {
        assertThatThrownBy(() -> passwordResetService.resetPassword("c".repeat(43), "weakpass"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

        verify(passwordEncoder, never()).encode(anyString());
        verify(passwordResetTokenRepository, never()).findByTokenHashForUpdate(anyString());
    }
}
