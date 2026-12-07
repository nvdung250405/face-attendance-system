package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.request.AuditLogFilterCriteria;
import com.fas.api.dto.response.AuditLogItemResponse;
import com.fas.api.dto.response.ConsentRecordItem;
import com.fas.api.dto.response.RetentionScheduleItem;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AuditLog;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.ConsentWithdrawal;
import com.fas.data.entity.EnrollmentSession;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.ConsentWithdrawalRepository;
import com.fas.data.repository.EnrollmentSessionRepository;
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
import org.springframework.data.jpa.domain.Specification;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Bộ kiểm thử đơn vị cho AuditQueryService (TASK-BE-031, BLD-BE-026, SOL-BE-019, FR-BE-016).
 */
@ExtendWith(MockitoExtension.class)
class AuditQueryServiceTest {

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private EnrollmentSessionRepository enrollmentSessionRepository;

    @Mock
    private ConsentWithdrawalRepository consentWithdrawalRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    private Clock fixedClock;
    private AuditQueryService auditQueryService;

    private static final Instant NOW = Instant.parse("2026-10-10T12:00:00Z");
    private static final ZoneId ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @BeforeEach
    void setUp() {
        fixedClock = Clock.fixed(NOW, ZONE);
        auditQueryService = new AuditQueryService(
                auditLogRepository,
                enrollmentSessionRepository,
                consentWithdrawalRepository,
                userRepository,
                biometricTemplateRepository,
                fixedClock
        );
    }

    @Nested
    @DisplayName("1. Tra cứu nhật ký kiểm toán (queryAuditLogs)")
    class QueryAuditLogsTests {

        @Test
        @DisplayName("Tra cứu thành công có tiêu chí lọc theo thời gian, tác nhân và hành vi")
        void queryAuditLogs_WithCriteria_Success() {
            User actor = User.builder().id(100L).email("admin@fas.com").build();
            AuditLog log1 = AuditLog.builder()
                    .id(1L)
                    .actor(actor)
                    .actorEmail("admin@fas.com")
                    .action("CREATE_EMPLOYEE")
                    .entityType("USER")
                    .entityId("200")
                    .beforeState(null)
                    .afterState("{\"employeeCode\":\"NV-1001\"}")
                    .ipAddress("192.168.1.10")
                    .isFallbackOverride(true)
                    .createdAt(NOW.minusSeconds(3600))
                    .build();

            Page<AuditLog> page = new PageImpl<>(List.of(log1), PageRequest.of(0, 10), 1);
            when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class))).thenReturn(page);

            AuditLogFilterCriteria criteria = new AuditLogFilterCriteria(
                    NOW.minusSeconds(7200),
                    NOW,
                    100L,
                    "CREATE_EMPLOYEE",
                    "USER"
            );

            PageResponse<AuditLogItemResponse> response = auditQueryService.queryAuditLogs(criteria, PageRequest.of(0, 10));

            assertThat(response).isNotNull();
            assertThat(response.totalElements()).isEqualTo(1);
            assertThat(response.content()).hasSize(1);

            AuditLogItemResponse item = response.content().get(0);
            assertThat(item.id()).isEqualTo(1L);
            assertThat(item.actorId()).isEqualTo(100L);
            assertThat(item.actorEmail()).isEqualTo("admin@fas.com");
            assertThat(item.action()).isEqualTo("CREATE_EMPLOYEE");
            assertThat(item.entityType()).isEqualTo("USER");
            assertThat(item.ipAddress()).isEqualTo("192.168.1.10");
            assertThat(item.isFallbackOverride()).isTrue();
            assertThat(item.afterState()).isEqualTo(Map.of("employeeCode", "NV-1001"));

            verify(auditLogRepository).findAll(any(Specification.class), eq(PageRequest.of(0, 10)));
        }

        @Test
        @DisplayName("Tra cứu lát cắt tuân thủ DPO: chấp nhận DELETE_BIOMETRIC_DATA và từ chối RESET_PASSWORD")
        @SuppressWarnings("unchecked")
        void queryComplianceAuditLogs_EnforcesComplianceScope() {
            AuditLog complianceLog = AuditLog.builder()
                    .id(2L)
                    .actorEmail("SYSTEM")
                    .action("DELETE_BIOMETRIC_DATA")
                    .entityType("biometric_templates")
                    .entityId("70")
                    .beforeState("{\"deletedTemplatesCount\":3}")
                    .isFallbackOverride(false)
                    .createdAt(NOW)
                    .build();

            when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(complianceLog), PageRequest.of(0, 10), 1));

            PageResponse<AuditLogItemResponse> allowed = auditQueryService.queryComplianceAuditLogs(
                    new AuditLogFilterCriteria(null, null, null, "DELETE_BIOMETRIC_DATA", null),
                    PageRequest.of(0, 10));
            assertThat(allowed.content()).hasSize(1);
            assertThat(allowed.content().get(0).beforeState()).isEqualTo(Map.of("deletedTemplatesCount", 3));

            AuditLogFilterCriteria outOfScope = new AuditLogFilterCriteria(
                    null, null, null, "RESET_PASSWORD", null);
            assertThatThrownBy(() -> auditQueryService.queryComplianceAuditLogs(outOfScope, PageRequest.of(0, 10)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.ACCESS_DENIED));
        }

        @Test
        @DisplayName("Tra cứu thành công khi criteria null (lấy toàn bộ phân trang)")
        void queryAuditLogs_NullCriteria_Success() {
            Page<AuditLog> emptyPage = new PageImpl<>(Collections.emptyList(), PageRequest.of(0, 20), 0);
            when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class))).thenReturn(emptyPage);

            PageResponse<AuditLogItemResponse> response = auditQueryService.queryAuditLogs(null, PageRequest.of(0, 20));

            assertThat(response).isNotNull();
            assertThat(response.totalElements()).isZero();
            assertThat(response.content()).isEmpty();
        }

        @Test
        @DisplayName("Tra cứu tuân thủ DPO với criteria null và action viết thường/biểu thức JSON mảng hoặc chuỗi thô")
        @SuppressWarnings("unchecked")
        void queryComplianceAuditLogs_NullCriteriaAndJsonFallbackParsing() {
            AuditLog arrayAndRawLog = AuditLog.builder()
                    .id(3L)
                    .actor(null)
                    .actorEmail("SYSTEM")
                    .action("CONSENT_SIGNED")
                    .entityType("USER")
                    .entityId("50")
                    .beforeState("[1, 2]")
                    .afterState("not-json-raw")
                    .isFallbackOverride(null)
                    .createdAt(NOW)
                    .build();

            when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(arrayAndRawLog), PageRequest.of(0, 10), 1));

            PageResponse<AuditLogItemResponse> noFilter = auditQueryService.queryComplianceAuditLogs(
                    null, PageRequest.of(0, 10));
            assertThat(noFilter.content()).hasSize(1);
            AuditLogItemResponse item = noFilter.content().get(0);
            assertThat(item.actorId()).isNull();
            assertThat(item.isFallbackOverride()).isFalse();
            assertThat(item.beforeState()).isEqualTo(List.of(1, 2));
            assertThat(item.afterState()).isEqualTo("not-json-raw");

            // PIN_* is no longer in DPO compliance scope
            AuditLogFilterCriteria pinAction = new AuditLogFilterCriteria(
                    null, null, null, "PIN_RESET", null);
            assertThatThrownBy(() -> auditQueryService.queryComplianceAuditLogs(pinAction, PageRequest.of(0, 10)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.ACCESS_DENIED));

            // Lowercase allowed compliance action with whitespace is normalized and accepted
            PageResponse<AuditLogItemResponse> lowercaseAllowed = auditQueryService.queryComplianceAuditLogs(
                    new AuditLogFilterCriteria(null, null, null, "  consent_signed ", null, "50"),
                    PageRequest.of(0, 10));
            assertThat(lowercaseAllowed.content()).hasSize(1);
        }
    }

    @Nested
    @DisplayName("2. Tra cứu thỏa thuận Informed Consent (queryConsents)")
    class QueryConsentsTests {

        @Test
        @DisplayName("Tra cứu thỏa thuận Consent thành công trả về đầy đủ metadata ký và IP")
        void queryConsents_Success() {
            User user = User.builder()
                    .id(50L)
                    .employeeCode("NV-50")
                    .fullName("Nguyễn Thị C")
                    .email("c.nguyen@fas.com")
                    .build();

            EnrollmentSession session = EnrollmentSession.builder()
                    .id(10L)
                    .user(user)
                    .sessionPurpose(EnrollmentPurpose.RE_ENROLL)
                    .consentVersion("v1.0")
                    .consentSignedAt(NOW.minusSeconds(86400))
                    .clientIp("10.0.0.15")
                    .isUsed(true)
                    .build();

            Page<EnrollmentSession> page = new PageImpl<>(List.of(session), PageRequest.of(0, 10), 1);
            when(enrollmentSessionRepository.findAllByOrderByConsentSignedAtDesc(any(Pageable.class))).thenReturn(page);

            PageResponse<ConsentRecordItem> response = auditQueryService.queryConsents(PageRequest.of(0, 10));

            assertThat(response).isNotNull();
            assertThat(response.totalElements()).isEqualTo(1);
            ConsentRecordItem item = response.content().get(0);
            assertThat(item.id()).isEqualTo(10L);
            assertThat(item.sessionId()).isEqualTo(10L);
            assertThat(item.sessionPurpose()).isEqualTo(EnrollmentPurpose.RE_ENROLL);
            assertThat(item.userId()).isEqualTo(50L);
            assertThat(item.employeeCode()).isEqualTo("NV-50");
            assertThat(item.fullName()).isEqualTo("Nguyễn Thị C");
            assertThat(item.email()).isEqualTo("c.nguyen@fas.com");
            assertThat(item.consentVersion()).isEqualTo("v1.0");
            assertThat(item.clientIp()).isEqualTo("10.0.0.15");
            assertThat(item.isUsed()).isTrue();
        }

        @Test
        @DisplayName("Tra cứu thỏa thuận Consent khi user null và sessionPurpose null -> fallback INITIAL_ENROLL")
        void queryConsents_NullUserAndNullPurposeFallback() {
            EnrollmentSession session = EnrollmentSession.builder()
                    .id(11L)
                    .user(null)
                    .sessionPurpose(null)
                    .consentVersion("v1.1")
                    .consentSignedAt(NOW)
                    .clientIp("127.0.0.1")
                    .isUsed(false)
                    .build();

            when(enrollmentSessionRepository.findAllByOrderByConsentSignedAtDesc(any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(session), PageRequest.of(0, 10), 1));

            PageResponse<ConsentRecordItem> response = auditQueryService.queryConsents(PageRequest.of(0, 10));
            ConsentRecordItem item = response.content().get(0);
            assertThat(item.userId()).isNull();
            assertThat(item.employeeCode()).isNull();
            assertThat(item.sessionPurpose()).isEqualTo(EnrollmentPurpose.INITIAL_ENROLL);
        }
    }

    @Nested
    @DisplayName("3. Tra cứu lịch trình tiêu hủy dữ liệu sinh trắc học (queryRetentionSchedule)")
    class QueryRetentionScheduleTests {

        @Test
        @DisplayName("Tra cứu lịch trình nhân sự thôi việc: tính mốc 20 ngày và trạng thái tiêu hủy mẫu")
        void queryRetentionSchedule_Success() {
            LocalDate termDate = LocalDate.now(fixedClock).minusDays(10);
            User terminatedUser = User.builder()
                    .id(70L)
                    .employeeCode("NV-70")
                    .fullName("Lê Văn T")
                    .email("t.le@fas.com")
                    .status(EmployeeStatus.TERMINATED)
                    .terminatedDate(termDate)
                    .updatedAt(NOW)
                    .build();

            Page<User> page = new PageImpl<>(List.of(terminatedUser), PageRequest.of(0, 10), 1);
            when(userRepository.findByEmploymentStatusOrderByTerminatedDateDesc(
                    eq(EmploymentStatus.TERMINATED), any(Pageable.class)))
                    .thenReturn(page);

            // Mẫu sinh trắc học đã bị xóa
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(70L)).thenReturn(false);
            when(biometricTemplateRepository.findByUserId(70L)).thenReturn(Collections.emptyList());

            PageResponse<RetentionScheduleItem> response = auditQueryService.queryRetentionSchedule(PageRequest.of(0, 10));

            assertThat(response).isNotNull();
            assertThat(response.totalElements()).isEqualTo(1);

            RetentionScheduleItem item = response.content().get(0);
            assertThat(item.sourceId()).isEqualTo(70L);
            assertThat(item.userId()).isEqualTo(70L);
            assertThat(item.employeeCode()).isEqualTo("NV-70");
            assertThat(item.triggerDate()).isEqualTo(termDate.toString());
            assertThat(item.terminatedDate()).isEqualTo(termDate.toString());
            assertThat(item.scheduledDisposalDate()).isEqualTo(termDate.plusDays(20).toString());
            assertThat(item.purgeDueDate()).isEqualTo(termDate.plusDays(20).toString());
            assertThat(item.activeTemplatesCount()).isZero();
            assertThat(item.isDisposed()).isTrue();
            assertThat(item.retentionType()).isEqualTo("EMPLOYEE_TERMINATION");
        }

        @Test
        @DisplayName("Tra cứu lịch trình rút Consent: mốc tiêu hủy 7 ngày")
        void queryConsentWithdrawals_Success() {
            User user = User.builder().id(80L).employeeCode("NV-80").fullName("Trần Rút").email("rut@fas.com").build();
            ConsentWithdrawal withdrawal = ConsentWithdrawal.builder()
                    .id(99L)
                    .user(user)
                    .withdrawnAt(NOW.minusSeconds(3600))
                    .biometricDisposalDueAt(NOW.plusSeconds(7 * 86400))
                    .processedAt(null)
                    .build();

            Page<ConsentWithdrawal> page = new PageImpl<>(List.of(withdrawal), PageRequest.of(0, 10), 1);
            when(consentWithdrawalRepository.findAllByOrderByWithdrawnAtDesc(any(Pageable.class))).thenReturn(page);

            PageResponse<RetentionScheduleItem> response = auditQueryService.queryConsentWithdrawals(PageRequest.of(0, 10));

            assertThat(response).isNotNull();
            assertThat(response.totalElements()).isEqualTo(1);

            RetentionScheduleItem item = response.content().get(0);
            assertThat(item.sourceId()).isEqualTo(99L);
            assertThat(item.employeeCode()).isEqualTo("NV-80");
            assertThat(item.isDisposed()).isFalse();
            assertThat(item.retentionType()).isEqualTo("CONSENT_WITHDRAWAL");
        }

        @Test
        @DisplayName("Lịch trình nhân sự thôi việc: terminatedDate null, quá hạn 20 ngày đã xóa và còn mẫu đang hoạt động")
        void queryRetentionSchedule_NullTerminatedDateAndActiveTemplatesAndOverdueDisposed() {
            LocalDate oldTermDate = LocalDate.now(fixedClock).minusDays(25);
            User overdueDisposed = User.builder()
                    .id(71L).employeeCode("NV-71").fullName("Overdue").email("o@fas.com")
                    .status(EmployeeStatus.TERMINATED).terminatedDate(oldTermDate).updatedAt(NOW).build();
            User activeTemplatesUser = User.builder()
                    .id(72L).employeeCode("NV-72").fullName("Pending").email("p@fas.com")
                    .status(EmployeeStatus.TERMINATED).terminatedDate(null).updatedAt(NOW).build();

            when(userRepository.findByEmploymentStatusOrderByTerminatedDateDesc(
                    eq(EmploymentStatus.TERMINATED), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(overdueDisposed, activeTemplatesUser), PageRequest.of(0, 10), 2));

            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(71L)).thenReturn(false);
            when(biometricTemplateRepository.findByUserId(71L)).thenReturn(Collections.emptyList());

            BiometricTemplate activeTpl = BiometricTemplate.builder().id(1L).isActive(true).build();
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(72L)).thenReturn(true);
            when(biometricTemplateRepository.findByUserId(72L)).thenReturn(List.of(activeTpl));

            PageResponse<RetentionScheduleItem> response = auditQueryService.queryRetentionSchedule(PageRequest.of(0, 10));
            assertThat(response.content()).hasSize(2);

            RetentionScheduleItem item1 = response.content().get(0);
            assertThat(item1.isDisposed()).isTrue();
            assertThat(item1.processedAt()).isEqualTo(NOW);

            RetentionScheduleItem item2 = response.content().get(1);
            assertThat(item2.terminatedDate()).isEqualTo("N/A");
            assertThat(item2.scheduledDisposalDate()).isEqualTo("N/A");
            assertThat(item2.activeTemplatesCount()).isEqualTo(1);
            assertThat(item2.isDisposed()).isFalse();
        }

        @Test
        @DisplayName("Lịch trình rút Consent: đã xử lý (processedAt != null) và trường hợp user null")
        void queryConsentWithdrawals_DisposedAndNullUser() {
            ConsentWithdrawal disposed = ConsentWithdrawal.builder()
                    .id(100L)
                    .user(null)
                    .withdrawnAt(NOW.minusSeconds(86400))
                    .biometricDisposalDueAt(NOW.plusSeconds(6 * 86400))
                    .processedAt(NOW)
                    .build();

            when(consentWithdrawalRepository.findAllByOrderByWithdrawnAtDesc(any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(disposed), PageRequest.of(0, 10), 1));

            PageResponse<RetentionScheduleItem> response = auditQueryService.queryConsentWithdrawals(PageRequest.of(0, 10));
            RetentionScheduleItem item = response.content().get(0);
            assertThat(item.userId()).isNull();
            assertThat(item.employeeCode()).isEqualTo("N/A");
            assertThat(item.isDisposed()).isTrue();
            assertThat(item.activeTemplatesCount()).isZero();
            assertThat(item.processedAt()).isEqualTo(NOW);
        }
    }
}
