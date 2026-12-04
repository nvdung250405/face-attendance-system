package com.fas.service;

import com.fas.api.dto.request.KioskVerifyPinRequest;
import com.fas.api.dto.request.PinChangeRequest;
import com.fas.api.dto.request.PinResetRequest;
import com.fas.api.dto.request.PinSetupRequest;
import com.fas.api.dto.response.KioskPinVerifiersResponse;
import com.fas.api.dto.response.PinOperationResult;
import com.fas.api.dto.response.PinVerificationResult;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.Method;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Bộ kiểm thử đơn vị cho PinService (SOL-BE-016, FR-BE-012, DATA-BE-012, BLD-BE-020, TASK-BE-025).
 */
@ExtendWith(MockitoExtension.class)
class PinServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private NotificationService notificationService;

    private PinService pinService;

    private User sampleUser;

    @BeforeEach
    void setUp() {
        pinService = new PinService(userRepository, passwordEncoder, notificationService);

        sampleUser = User.builder()
                .id(1042L)
                .employeeCode("NV-1042")
                .fullName("Ngô Văn Dũng")
                .email("dung.nv@company.com")
                .passwordHash("$2a$12$hashedPassword1234567890")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .department("Phòng Kỹ thuật")
                .pinHash(null)
                .pinLockedUntil(null)
                .build();
    }

    @Nested
    @DisplayName("1. Thiết lập mã PIN lần đầu (setupPin)")
    class SetupPinTests {

        @Test
        @DisplayName("Thiết lập mã PIN thành công khi dữ liệu hợp lệ và chưa có PIN")
        void setupPin_Success() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.encode("123456")).thenReturn("$2a$12$hashedPin123456");
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            PinOperationResult result = pinService.setupPin(1042L, new PinSetupRequest("123456", "123456"));

            assertThat(result.hasPin()).isTrue();
            assertThat(sampleUser.getPinHash()).isEqualTo("$2a$12$hashedPin123456");
            assertThat(sampleUser.getPinLockedUntil()).isNull();
            verify(userRepository).save(sampleUser);
        }

        @Test
        @DisplayName("Ném lỗi EMPLOYEE_NOT_FOUND khi không tìm thấy người dùng")
        void setupPin_UserNotFound_ThrowsException() {
            when(userRepository.findById(9999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> pinService.setupPin(9999L, "123456", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND);
        }

        @Test
        @DisplayName("Ném lỗi DATA_INTEGRITY_VIOLATION khi người dùng đã có mã PIN")
        void setupPin_AlreadyHasPin_ThrowsException() {
            sampleUser.setPinHash("$2a$12$existingPinHash");
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.setupPin(1042L, "123456", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.DATA_INTEGRITY_VIOLATION);
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED khi mã PIN không đủ 6 chữ số")
        void setupPin_InvalidFormat_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.setupPin(1042L, "12345", "12345"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);

            assertThatThrownBy(() -> pinService.setupPin(1042L, "12a456", "12a456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED khi mã PIN xác nhận không khớp")
        void setupPin_ConfirmPinMismatch_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.setupPin(1042L, "123456", "654321"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);
        }
    }

    @Nested
    @DisplayName("2. Đổi mã PIN dự phòng (changePin)")
    class ChangePinTests {

        @BeforeEach
        void initPin() {
            sampleUser.setPinHash("$2a$12$currentHashedPin");
        }

        @Test
        @DisplayName("Đổi mã PIN thành công khi mã PIN hiện tại đúng và mã mới hợp lệ")
        void changePin_Success() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("123456", "$2a$12$currentHashedPin")).thenReturn(true);
            when(passwordEncoder.encode("654321")).thenReturn("$2a$12$newHashedPin");
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            PinOperationResult result = pinService.changePin(1042L, new PinChangeRequest("123456", "654321", "654321"));

            assertThat(result.hasPin()).isTrue();
            assertThat(sampleUser.getPinHash()).isEqualTo("$2a$12$newHashedPin");
            verify(userRepository).save(sampleUser);
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED khi người dùng chưa từng thiết lập mã PIN")
        void changePin_NoExistingPin_ThrowsException() {
            sampleUser.setPinHash(null);
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.changePin(1042L, "123456", "654321", "654321"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);
        }

        @Test
        @DisplayName("Ném lỗi PIN_INVALID khi mã PIN hiện tại không chính xác")
        void changePin_IncorrectCurrentPin_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("999999", "$2a$12$currentHashedPin")).thenReturn(false);

            assertThatThrownBy(() -> pinService.changePin(1042L, "999999", "654321", "654321"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED khi mã PIN mới trùng với mã PIN hiện tại")
        void changePin_SamePin_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("123456", "$2a$12$currentHashedPin")).thenReturn(true);

            assertThatThrownBy(() -> pinService.changePin(1042L, "123456", "123456", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED khi mã PIN mới xác nhận không khớp")
        void changePin_NewPinMismatch_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("123456", "$2a$12$currentHashedPin")).thenReturn(true);

            assertThatThrownBy(() -> pinService.changePin(1042L, "123456", "654321", "111111"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.VALIDATION_FAILED);
        }
    }

    @Nested
    @DisplayName("3. Đặt lại mã PIN bằng mật khẩu (resetPinWithPassword)")
    class ResetPinTests {

        @Test
        @DisplayName("Đặt lại mã PIN thành công khi mật khẩu tài khoản chính xác")
        void resetPinWithPassword_Success() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("Password@123", sampleUser.getPasswordHash())).thenReturn(true);
            when(passwordEncoder.encode("987654")).thenReturn("$2a$12$resetHashedPin");
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            PinOperationResult result = pinService.resetPinWithPassword(1042L,
                    new PinResetRequest("Password@123", "987654"));

            assertThat(result.hasPin()).isTrue();
            assertThat(sampleUser.getPinHash()).isEqualTo("$2a$12$resetHashedPin");
            assertThat(sampleUser.getPinLockedUntil()).isNull();
            verify(userRepository).save(sampleUser);
        }

        @Test
        @DisplayName("Ném lỗi AUTH_INVALID_CREDENTIALS khi mật khẩu tài khoản không đúng")
        void resetPinWithPassword_WrongPassword_ThrowsException() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("WrongPassword", sampleUser.getPasswordHash())).thenReturn(false);

            assertThatThrownBy(() -> pinService.resetPinWithPassword(1042L, "WrongPassword", "987654"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.AUTH_INVALID_CREDENTIALS);
        }
    }

    @Nested
    @DisplayName("4. Thẩm định mã PIN tại trạm Kiosk (verifyPin) & Khóa 15 phút")
    class VerifyPinTests {

        @BeforeEach
        void initPin() {
            sampleUser.setPinHash("$2a$12$correctPinHash");
        }

        @Test
        @DisplayName("Xác thực thành công khi mã nhân viên và mã PIN chính xác")
        void verifyPin_Success() {
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("123456", "$2a$12$correctPinHash")).thenReturn(true);

            PinVerificationResult result = pinService.verifyPin(new KioskVerifyPinRequest("NV-1042", "123456"));

            assertThat(result).isNotNull();
            assertThat(result.employeeId()).isEqualTo(1042L);
            assertThat(result.employeeCode()).isEqualTo("NV-1042");
            assertThat(result.fullName()).isEqualTo("Ngô Văn Dũng");
            assertThat(result.department()).isEqualTo("Phòng Kỹ thuật");
        }

        @Test
        @DisplayName("Ném lỗi EMPLOYEE_NOT_FOUND khi mã nhân viên không tồn tại")
        void verifyPin_EmployeeNotFound_ThrowsException() {
            when(userRepository.findByEmployeeCode("NV-UNKNOWN")).thenReturn(Optional.empty());

            assertThatThrownBy(() -> pinService.verifyPin("NV-UNKNOWN", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND);
        }

        @Test
        @DisplayName("Ném lỗi ACCESS_DENIED khi nhân viên có trạng thái TERMINATED")
        void verifyPin_TerminatedEmployee_ThrowsException() {
            sampleUser.setStatus(EmployeeStatus.TERMINATED);
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.ACCESS_DENIED);
        }

        @Test
        @DisplayName("Ném lỗi PIN_INVALID khi nhân viên chưa từng thiết lập mã PIN")
        void verifyPin_NoPinConfigured_ThrowsException() {
            sampleUser.setPinHash(null);
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "123456"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);
        }

        @Test
        @DisplayName("Lần sai 1 đến 4: ném PIN_INVALID và báo số lần thử còn lại")
        void verifyPin_FailedAttempts_UnderLimit() {
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("999999", "$2a$12$correctPinHash")).thenReturn(false);
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            // Lần 1
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("Bạn còn 4 lần thử")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);

            // Lần 2
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("Bạn còn 3 lần thử")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);

            // Lần 3
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("Bạn còn 2 lần thử")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);

            // Lần 4
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("Bạn còn 1 lần thử")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);

            // Chưa bị khóa; bộ đếm lần sai được lưu bền vững trên thực thể User (không phải RAM)
            assertThat(sampleUser.getPinLockedUntil()).isNull();
            assertThat(sampleUser.getPinFailedAttempts()).isEqualTo(4);
            verify(userRepository, atLeastOnce()).save(sampleUser);
            verifyNoInteractions(notificationService);
        }

        @Test
        @DisplayName("Lần sai thứ 5 liên tiếp: ném PIN_LOCKED và đặt pinLockedUntil = now + 15m")
        void verifyPin_FifthFailure_LocksAccount() {
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("999999", "$2a$12$correctPinHash")).thenReturn(false);
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            // 4 lần sai đầu
            for (int i = 0; i < 4; i++) {
                assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                        .isInstanceOf(ApiException.class)
                        .extracting("errorCode")
                        .isEqualTo(ApiErrorCode.PIN_INVALID);
            }

            // Lần sai thứ 5
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("bị khóa 15 phút")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_LOCKED);

            // Kiểm tra trạng thái khóa 15 phút; bộ đếm được reset về 0 khi khóa
            assertThat(sampleUser.getPinLockedUntil()).isNotNull();
            assertThat(sampleUser.getPinLockedUntil()).isAfter(Instant.now().plus(14, ChronoUnit.MINUTES));
            assertThat(sampleUser.getPinFailedAttempts()).isZero();
            verify(userRepository, atLeastOnce()).save(sampleUser);
            verify(notificationService, times(1)).createNotification(
                    eq(1042L),
                    eq(NotificationEventType.PIN_LOCKED),
                    anyString(),
                    anyString(),
                    eq("USER"),
                    eq("1042"));
        }

        @Test
        @DisplayName("Khi tài khoản đang bị khóa, từ chối ngay lập tức với mã lỗi PIN_LOCKED")
        void verifyPin_CurrentlyLocked_RejectsImmediately() {
            Instant futureLock = Instant.now().plus(12, ChronoUnit.MINUTES);
            sampleUser.setPinLockedUntil(futureLock);
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "123456"))
                    .isInstanceOf(ApiException.class)
                    .hasMessageContaining("đang bị khóa")
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_LOCKED);

            // Không gọi so khớp mật khẩu khi đang bị khóa
            verify(passwordEncoder, never()).matches(anyString(), anyString());
        }

        @Test
        @DisplayName("Khi mốc khóa đã hết hạn, tự động mở khóa và cho phép xác thực")
        void verifyPin_LockExpired_UnlocksAndVerifies() {
            Instant pastLock = Instant.now().minus(2, ChronoUnit.MINUTES);
            sampleUser.setPinLockedUntil(pastLock);
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("123456", "$2a$12$correctPinHash")).thenReturn(true);
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            PinVerificationResult result = pinService.verifyPin("NV-1042", "123456");

            assertThat(result).isNotNull();
            assertThat(sampleUser.getPinLockedUntil()).isNull();
            verify(userRepository, atLeastOnce()).save(sampleUser);
        }

        @Test
        @DisplayName("Xác thực đúng sau các lần sai: xóa bộ đếm và không bị khóa")
        void verifyPin_CorrectPinAfterFailures_ResetsCounter() {
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("999999", "$2a$12$correctPinHash")).thenReturn(false);
            when(passwordEncoder.matches("123456", "$2a$12$correctPinHash")).thenReturn(true);
            when(userRepository.save(any(User.class))).thenAnswer(invocation -> invocation.getArgument(0));

            // Sai 2 lần
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class);
            assertThatThrownBy(() -> pinService.verifyPin("NV-1042", "999999"))
                    .isInstanceOf(ApiException.class);

            // Lần 3 nhập đúng
            PinVerificationResult result = pinService.verifyPin("NV-1042", "123456");
            assertThat(result).isNotNull();
            assertThat(pinService.getRemainingAttempts(1042L)).isEqualTo(5);
        }
    }

    @Nested
    @DisplayName("5. Các phương thức kiểm tra trạng thái (hasPin, isPinLocked)")
    class StatusCheckTests {

        @Test
        void hasPin_ReturnsTrueWhenPinHashExists() {
            sampleUser.setPinHash("$2a$12$someHash");
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThat(pinService.hasPin(1042L)).isTrue();
        }

        @Test
        void hasPin_ReturnsFalseWhenPinHashIsNull() {
            sampleUser.setPinHash(null);
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThat(pinService.hasPin(1042L)).isFalse();
        }

        @Test
        void isPinLocked_ReturnsTrueWhenLockedUntilInFuture() {
            sampleUser.setPinLockedUntil(Instant.now().plus(10, ChronoUnit.MINUTES));
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThat(pinService.isPinLocked(1042L)).isTrue();
        }

        @Test
        void isPinLocked_ReturnsFalseWhenLockedUntilInPastOrNull() {
            sampleUser.setPinLockedUntil(Instant.now().minus(5, ChronoUnit.MINUTES));
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));

            assertThat(pinService.isPinLocked(1042L)).isFalse();

            sampleUser.setPinLockedUntil(null);
            assertThat(pinService.isPinLocked(1042L)).isFalse();
        }
    }

    @Nested
    @DisplayName("6. PIN Vault Argon2id + Offline Edge Verifiers & Transaction Boundaries (ADR-0005)")
    class PinVaultAndOfflineVerifiersTests {

        private static final String TEST_MASTER_KEY_HEX =
                "9f8e7d6c5b4a3a2b1c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b";
        private static final String TEST_PEPPER = "test-pin-pepper-2026";

        @Mock
        private BiometricTemplateRepository biometricTemplateRepository;

        private BiometricCryptoService cryptoService;
        private PinService vaultPinService;

        @BeforeEach
        void initVault() {
            cryptoService = new BiometricCryptoService(TEST_MASTER_KEY_HEX);
            vaultPinService = new PinService(
                    userRepository,
                    passwordEncoder,
                    notificationService,
                    cryptoService,
                    biometricTemplateRepository,
                    null,
                    TEST_PEPPER);
        }

        @Test
        @DisplayName("Argon2id methods must NOT be @Transactional so DB connections are never held during hashing")
        void pinHashingMethods_AreNotAnnotatedTransactional() throws NoSuchMethodException {
            List<Method> methods = List.of(
                    PinService.class.getMethod("setupPin", Long.class, String.class, String.class),
                    PinService.class.getMethod("changePin", Long.class, String.class, String.class, String.class),
                    PinService.class.getMethod("resetPinWithPassword", Long.class, String.class, String.class),
                    PinService.class.getMethod("verifyPin", String.class, String.class)
            );
            for (Method method : methods) {
                assertThat(method.isAnnotationPresent(Transactional.class))
                        .as("Method %s must NOT have @Transactional", method.getName())
                        .isFalse();
            }
        }

        @Test
        @DisplayName("setupPin lưu đủ 6 cột PIN vault và verifyPin xác thực thành công qua Argon2id + HMAC")
        void setupAndVerifyPin_PersistsVaultColumnsAndVerifiesViaArgon2id() {
            when(userRepository.findById(1042L)).thenReturn(Optional.of(sampleUser));
            when(userRepository.findByEmployeeCode("NV-1042")).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.encode("246810")).thenReturn("$2a$12$encoded");
            when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

            PinOperationResult setupResult = vaultPinService.setupPin(1042L, "246810", "246810");

            assertThat(setupResult.pinConfigured()).isTrue();
            assertThat(setupResult.isLocked()).isFalse();
            assertThat(setupResult.pinUpdatedAt()).isNotNull();
            assertThat(sampleUser.getUserPinSalt()).hasSize(16);
            assertThat(sampleUser.getPinVerifierHash()).hasSize(32);
            assertThat(sampleUser.getEncryptedPinKdf()).isNotEmpty();
            assertThat(sampleUser.getPinKdfNonce()).hasSize(12);
            assertThat(sampleUser.getPinKeyVersion()).isEqualTo((short) 1);
            assertThat(sampleUser.getPinUpdatedAt()).isNotNull();

            PinVerificationResult verified = vaultPinService.verifyPin("NV-1042", "246810");
            assertThat(verified.employeeId()).isEqualTo(1042L);

            assertThatThrownBy(() -> vaultPinService.verifyPin("NV-1042", "000000"))
                    .isInstanceOf(ApiException.class)
                    .extracting("errorCode")
                    .isEqualTo(ApiErrorCode.PIN_INVALID);
        }

        @Test
        @DisplayName("getKioskPinVerifiers lọc theo site/allowedSites, giải mã base KDF và dẫn xuất verifier gắn Kiosk")
        void getKioskPinVerifiers_FiltersBySiteAndDerivesDeviceBoundVerifier() {
            Site hqSite = Site.builder().id(1L).siteCode("SITE-HQ").siteName("HQ").build();
            Site hcmSite = Site.builder().id(2L).siteCode("SITE-HCM").siteName("HCM").build();

            User hqUser = User.builder()
                    .id(10L)
                    .employeeCode("NV-0010")
                    .fullName("HQ User")
                    .email("hq@fas.com")
                    .passwordHash("pwd")
                    .status(EmployeeStatus.PENDING_CONSENT)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .site(hqSite)
                    .build();

            User roamingUser = User.builder()
                    .id(11L)
                    .employeeCode("NV-0011")
                    .fullName("Roaming User")
                    .email("roam@fas.com")
                    .passwordHash("pwd")
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .site(hcmSite)
                    .allowedSites(Set.of(hqSite))
                    .build();

            User otherSiteUser = User.builder()
                    .id(12L)
                    .employeeCode("NV-0012")
                    .fullName("Other User")
                    .email("other@fas.com")
                    .passwordHash("pwd")
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .site(hcmSite)
                    .build();

            when(userRepository.findById(10L)).thenReturn(Optional.of(hqUser));
            when(userRepository.findById(11L)).thenReturn(Optional.of(roamingUser));
            when(userRepository.findById(12L)).thenReturn(Optional.of(otherSiteUser));
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$encoded");
            when(userRepository.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));

            vaultPinService.setupPin(10L, "111222", "111222");
            vaultPinService.setupPin(11L, "333444", "333444");
            vaultPinService.setupPin(12L, "555666", "555666");

            Kiosk hqKiosk = Kiosk.builder()
                    .id("KIOSK-HQ-01")
                    .site(hqSite)
                    .offlineCacheTtlHours(24)
                    .isActive(true)
                    .build();

            when(userRepository.findAll()).thenReturn(List.of(hqUser, roamingUser, otherSiteUser));
            when(biometricTemplateRepository.nextSyncWatermark()).thenReturn(42L);

            KioskPinVerifiersResponse response = vaultPinService.getKioskPinVerifiers(hqKiosk, "kiosk-secret-xyz");

            assertThat(response.siteId()).isEqualTo(1L);
            assertThat(response.watermark()).isEqualTo(42L);
            assertThat(response.offlineCacheTtlHours()).isEqualTo(24);
            assertThat(response.verifiers()).hasSize(2);
            assertThat(response.verifiers())
                    .extracting(v -> v.employeeCode())
                    .containsExactlyInAnyOrder("NV-0010", "NV-0011");
            assertThat(response.verifiers().get(0).pinVerifier()).hasSize(64);
            assertThat(response.verifiers().get(0).userPinSalt()).isNotBlank();
        }
    }
}
