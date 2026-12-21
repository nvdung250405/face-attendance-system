package com.fas.service;

import com.fas.api.dto.response.ConsentWithdrawalResponse;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.UserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit Tests for {@link ConsentWithdrawalService} (SOL-BE-025, FR-BE-022, ADR-0001).
 */
@ExtendWith(MockitoExtension.class)
class ConsentWithdrawalServiceTest {

    @Mock
    private ConsentWithdrawalRepository consentWithdrawalRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    @Mock
    private NotificationService notificationService;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private StompEventBroadcaster stompEventBroadcaster;

    private final Instant fixedInstant = Instant.parse("2026-10-10T10:00:00Z");
    private final Clock fixedClock = Clock.fixed(fixedInstant, ZoneId.of("UTC"));

    private ConsentWithdrawalService consentService;
    private User sampleUser;

    @BeforeEach
    void setUp() {
        consentService = new ConsentWithdrawalService(
                consentWithdrawalRepository,
                userRepository,
                biometricTemplateRepository,
                notificationService,
                auditLogRepository,
                stompEventBroadcaster,
                fixedClock);

        sampleUser = User.builder()
                .id(100L)
                .employeeCode("EMP001")
                .fullName("Nguyen Van A")
                .email("nva@fas.com")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.ENROLLED)
                .build();
    }

    @Nested
    @DisplayName("1. Withdraw Consent (withdrawConsent)")
    class WithdrawConsentTests {

        @Test
        @DisplayName("Rút consent thành công: đặt biometricStatus=WITHDRAWN, vô hiệu hóa template, hạn 7 ngày, notification & audit")
        void withdrawConsent_enrolledUserWithTemplates_withdrawsAndBroadcasts() {
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            BiometricTemplate template1 = BiometricTemplate.builder().id(1L).user(sampleUser).isActive(true).build();
            BiometricTemplate template2 = BiometricTemplate.builder().id(2L).user(sampleUser).isActive(true).build();
            when(biometricTemplateRepository.findByUserId(100L)).thenReturn(List.of(template1, template2));

            when(consentWithdrawalRepository.save(any(ConsentWithdrawal.class))).thenAnswer(inv -> {
                ConsentWithdrawal cw = inv.getArgument(0);
                cw.setId(50L);
                return cw;
            });

            ConsentWithdrawalResponse response = consentService.withdrawConsent(100L, "192.168.1.100");

            assertThat(response).isNotNull();
            assertThat(response.id()).isEqualTo(50L);
            assertThat(response.userId()).isEqualTo(100L);
            assertThat(response.clientIp()).isEqualTo("192.168.1.100");
            assertThat(response.withdrawnAt()).isEqualTo(fixedInstant);
            assertThat(response.biometricDisposalDueAt()).isEqualTo(fixedInstant.plus(Duration.ofDays(7)));

            assertThat(sampleUser.getBiometricStatus()).isEqualTo(BiometricStatus.WITHDRAWN);
            verify(userRepository).save(sampleUser);

            assertThat(template1.getIsActive()).isFalse();
            assertThat(template2.getIsActive()).isFalse();
            verify(biometricTemplateRepository).saveAll(List.of(template1, template2));
            verify(stompEventBroadcaster).broadcastGalleryVectorDeleted(
                    eq(100L),
                    eq("CONSENT_WITHDRAWN"),
                    any(OffsetDateTime.class));

            verify(notificationService).createNotification(
                    eq(100L),
                    eq(NotificationEventType.CONSENT_WITHDRAWN),
                    anyString(),
                    anyString(),
                    eq("CONSENT_WITHDRAWAL"),
                    eq("50"));

            verify(auditLogRepository).save(argThat(log ->
                    "WITHDRAW_CONSENT".equals(log.getAction())
                            && "CONSENT_WITHDRAWAL".equals(log.getEntityType())
                            && sampleUser.equals(log.getActor())));
        }

        @Test
        @DisplayName("Null clientIp defaults to 127.0.0.1, empty templates skips saveAll, and STOMP error is non-fatal")
        void withdrawConsent_nullIpNoTemplatesAndStompFailure_stillCompletes() {
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(biometricTemplateRepository.findByUserId(100L)).thenReturn(List.of());
            doThrow(new RuntimeException("broker down"))
                    .when(stompEventBroadcaster)
                    .broadcastGalleryVectorDeleted(eq(100L), eq("CONSENT_WITHDRAWN"), any(OffsetDateTime.class));
            when(consentWithdrawalRepository.save(any(ConsentWithdrawal.class))).thenAnswer(inv -> {
                ConsentWithdrawal cw = inv.getArgument(0);
                cw.setId(51L);
                return cw;
            });

            ConsentWithdrawalResponse response = consentService.withdrawConsent(100L, null);

            assertThat(response.clientIp()).isEqualTo("127.0.0.1");
            verify(biometricTemplateRepository, never()).saveAll(any());
        }

        @Test
        @DisplayName("6-arg constructors (without broadcaster / default clock) work cleanly")
        void withdrawConsent_alternativeConstructors_succeed() {
            ConsentWithdrawalService noBroadcasterService = new ConsentWithdrawalService(
                    consentWithdrawalRepository,
                    userRepository,
                    biometricTemplateRepository,
                    notificationService,
                    auditLogRepository,
                    fixedClock);
            ConsentWithdrawalService defaultClockService = new ConsentWithdrawalService(
                    consentWithdrawalRepository,
                    userRepository,
                    biometricTemplateRepository,
                    notificationService,
                    auditLogRepository,
                    stompEventBroadcaster);

            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(biometricTemplateRepository.findByUserId(100L)).thenReturn(List.of());
            when(consentWithdrawalRepository.save(any(ConsentWithdrawal.class))).thenAnswer(inv -> {
                ConsentWithdrawal cw = inv.getArgument(0);
                cw.setId(52L);
                return cw;
            });

            ConsentWithdrawalResponse response = noBroadcasterService.withdrawConsent(100L, "10.0.0.1");

            assertThat(response.id()).isEqualTo(52L);
            assertThat(defaultClockService.hasWithdrawnConsent(100L)).isTrue();
        }

        @Test
        @DisplayName("Ném 403 ACCESS_DENIED nếu nhân viên đã thôi việc (TERMINATED)")
        void withdrawConsent_terminatedUser_throwsAccessDenied() {
            sampleUser.setEmploymentStatus(EmploymentStatus.TERMINATED);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> consentService.withdrawConsent(100L, "127.0.0.1"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.ACCESS_DENIED));
        }

        @Test
        @DisplayName("Ném 403 ACCESS_DENIED nếu nhân viên đang bị tạm khóa (SUSPENDED)")
        void withdrawConsent_suspendedUser_throwsAccessDenied() {
            sampleUser.setStatus(EmployeeStatus.SUSPENDED);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> consentService.withdrawConsent(100L, "127.0.0.1"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.ACCESS_DENIED));
        }

        @Test
        @DisplayName("Ném 409 CONFLICT nếu nhân viên chưa ký chấp thuận (NOT_CONSENTED)")
        void withdrawConsent_notConsented_throwsConflict() {
            sampleUser.setBiometricStatus(BiometricStatus.NOT_CONSENTED);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> consentService.withdrawConsent(100L, "127.0.0.1"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
        }

        @Test
        @DisplayName("Ném 409 CONFLICT nếu nhân viên đang ở trạng thái WITHDRAWN")
        void withdrawConsent_alreadyWithdrawn_throwsConflict() {
            sampleUser.setBiometricStatus(BiometricStatus.WITHDRAWN);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> consentService.withdrawConsent(100L, "127.0.0.1"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));

            verify(consentWithdrawalRepository, never()).save(any());
        }

        @Test
        @DisplayName("Ném lỗi khi nhân viên không tồn tại")
        void withdrawConsent_userNotFound_throwsEmployeeNotFound() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> consentService.withdrawConsent(999L, "127.0.0.1"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            verify(consentWithdrawalRepository, never()).save(any());
        }
    }

    @Nested
    @DisplayName("2. Consent Status & Query Methods")
    class QueryAndStatusTests {

        @Test
        @DisplayName("Ném 403 ACCESS_DENIED nếu biometricStatus hiện tại là WITHDRAWN")
        void assertConsentActive_withdrawn_throwsAccessDenied() {
            sampleUser.setBiometricStatus(BiometricStatus.WITHDRAWN);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));

            assertThatThrownBy(() -> consentService.assertConsentActive(100L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.ACCESS_DENIED));
        }

        @Test
        @DisplayName("Cho phép tái đồng thuận sau khi rút (biometricStatus = CONSENTED_PENDING_ENROLL) và user không tồn tại trả về false")
        void assertConsentActive_reConsentedOrMissingUser_passes() {
            sampleUser.setBiometricStatus(BiometricStatus.CONSENTED_PENDING_ENROLL);
            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatCode(() -> consentService.assertConsentActive(100L)).doesNotThrowAnyException();
            assertThat(consentService.hasWithdrawnConsent(999L)).isFalse();
        }

        @Test
        @DisplayName("getLatestWithdrawal maps entity when present and returns empty when absent")
        void getLatestWithdrawal_presentAndEmpty_returnsExpectedOptional() {
            ConsentWithdrawal entity = ConsentWithdrawal.builder()
                    .id(10L)
                    .user(sampleUser)
                    .withdrawnAt(fixedInstant)
                    .clientIp("127.0.0.1")
                    .biometricDisposalDueAt(fixedInstant.plus(Duration.ofDays(7)))
                    .createdAt(fixedInstant)
                    .build();
            when(consentWithdrawalRepository.findFirstByUserIdOrderByWithdrawnAtDesc(100L))
                    .thenReturn(Optional.of(entity));
            when(consentWithdrawalRepository.findFirstByUserIdOrderByWithdrawnAtDesc(999L))
                    .thenReturn(Optional.empty());

            Optional<ConsentWithdrawalResponse> found = consentService.getLatestWithdrawal(100L);
            Optional<ConsentWithdrawalResponse> missing = consentService.getLatestWithdrawal(999L);

            assertThat(found).isPresent();
            assertThat(found.get().id()).isEqualTo(10L);
            assertThat(missing).isEmpty();
        }

        @Test
        @DisplayName("getAllWithdrawals routes blank, PENDING, PROCESSED/DISPOSED/COMPLETED, and rejects invalid status")
        void getAllWithdrawals_statusFilters_routeToExpectedRepositoryQueries() {
            Pageable pageable = PageRequest.of(0, 10);
            ConsentWithdrawal entity = ConsentWithdrawal.builder()
                    .id(11L)
                    .user(sampleUser)
                    .withdrawnAt(fixedInstant)
                    .clientIp("127.0.0.1")
                    .biometricDisposalDueAt(fixedInstant.plus(Duration.ofDays(7)))
                    .createdAt(fixedInstant)
                    .build();
            Page<ConsentWithdrawal> page = new PageImpl<>(List.of(entity), pageable, 1);

            when(consentWithdrawalRepository.findAllByOrderByWithdrawnAtDesc(pageable)).thenReturn(page);
            when(consentWithdrawalRepository.findByProcessedAtIsNullOrderByWithdrawnAtDesc(pageable)).thenReturn(page);
            when(consentWithdrawalRepository.findByProcessedAtIsNotNullOrderByWithdrawnAtDesc(pageable))
                    .thenReturn(page);

            assertThat(consentService.getAllWithdrawals(pageable).getTotalElements()).isEqualTo(1);
            assertThat(consentService.getAllWithdrawals(" pending ", pageable).getTotalElements()).isEqualTo(1);
            assertThat(consentService.getAllWithdrawals("PROCESSED", pageable).getTotalElements()).isEqualTo(1);
            assertThat(consentService.getAllWithdrawals("disposed", pageable).getTotalElements()).isEqualTo(1);
            assertThat(consentService.getAllWithdrawals("COMPLETED", pageable).getTotalElements()).isEqualTo(1);

            assertThatThrownBy(() -> consentService.getAllWithdrawals("INVALID_STATUS", pageable))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }
    }
}
