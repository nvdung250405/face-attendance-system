package com.fas.service;

import com.fas.api.dto.response.PayrollPeriodResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.PayrollPeriod;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.ExcuseRequestStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.OfflineSyncConflictStatus;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.AuditLogRepository;
import com.fas.data.repository.ExcuseRequestRepository;
import com.fas.data.repository.OfflineSyncConflictRepository;
import com.fas.data.repository.PayrollPeriodRepository;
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
import org.springframework.data.domain.Sort;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Kiểm thử đơn vị cho PayrollPeriodService (SOL-BE-024, FR-BE-021, BLD-BE-032, TASK-BE-037).
 */
@ExtendWith(MockitoExtension.class)
class PayrollPeriodServiceTest {

    @Mock
    private PayrollPeriodRepository payrollPeriodRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private ExcuseRequestRepository excuseRequestRepository;

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private OfflineSyncConflictRepository offlineSyncConflictRepository;

    @Mock
    private NotificationService notificationService;

    private final Instant fixedInstant = Instant.parse("2026-10-10T10:00:00Z");
    private final Clock fixedClock = Clock.fixed(fixedInstant, ZoneId.of("UTC"));

    private PayrollPeriodService periodService;
    private User hrManager;
    private User adminUser;

    @BeforeEach
    void setUp() {
        periodService = new PayrollPeriodService(
                payrollPeriodRepository,
                userRepository,
                auditLogRepository,
                excuseRequestRepository,
                attendanceLogRepository,
                offlineSyncConflictRepository,
                notificationService,
                fixedClock);

        hrManager = User.builder()
                .id(10L)
                .fullName("HR Manager")
                .email("hr@fas.com")
                .role(Role.HR_MANAGER)
                .build();

        adminUser = User.builder()
                .id(1L)
                .fullName("System Admin")
                .email("admin@fas.com")
                .role(Role.ADMIN)
                .build();
    }

    @Nested
    @DisplayName("Chốt kỳ công (lockPeriod)")
    class LockPeriodTests {

        @Test
        @DisplayName("Chốt kỳ công mới chưa tồn tại thành công và ghi AuditLog")
        void lockPeriod_newPeriod_success() {
            when(userRepository.findById(10L)).thenReturn(Optional.of(hrManager));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 9)).thenReturn(Optional.empty());
            when(payrollPeriodRepository.save(any(PayrollPeriod.class))).thenAnswer(inv -> {
                PayrollPeriod p = inv.getArgument(0);
                p.setId(100L);
                return p;
            });
            when(userRepository.findByStatus(EmployeeStatus.ACTIVE, Pageable.unpaged()))
                    .thenReturn(new PageImpl<>(List.of(hrManager, adminUser)));

            PayrollPeriodResponse response = periodService.lockPeriod(2026, 9, 10L);

            assertThat(response).isNotNull();
            assertThat(response.periodYear()).isEqualTo(2026);
            assertThat(response.periodMonth()).isEqualTo(9);
            assertThat(response.status()).isEqualTo(PayrollPeriodStatus.LOCKED);
            assertThat(response.lockedBy()).isEqualTo(10L);
            assertThat(response.lockedAt()).isEqualTo(fixedInstant);
            assertThat(response.pendingExcuses()).isZero();
            assertThat(response.incompleteLogs()).isZero();
            assertThat(response.openConflicts()).isZero();

            verify(payrollPeriodRepository).save(argThat(p -> fixedInstant.equals(p.getUpdatedAt())));
            verify(auditLogRepository).save(argThat(log ->
                    "LOCK_PAYROLL_PERIOD".equals(log.getAction()) &&
                    "PAYROLL_PERIOD".equals(log.getEntityType()) &&
                    hrManager.equals(log.getActor())
            ));
            verify(notificationService).createNotification(
                    eq(10L), eq(NotificationEventType.PAYROLL_PERIOD_LOCKED), anyString(), anyString(),
                    eq("PAYROLL_PERIOD"), eq("100"));
            verify(notificationService).createNotification(
                    eq(1L), eq(NotificationEventType.PAYROLL_PERIOD_LOCKED), anyString(), anyString(),
                    eq("PAYROLL_PERIOD"), eq("100"));
        }

        @Test
        @DisplayName("Từ chối chốt kỳ công bằng 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS khi còn mục tồn đọng")
        void lockPeriod_unresolvedItems_throws409WithExtensions() {
            when(userRepository.findById(10L)).thenReturn(Optional.of(hrManager));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 9)).thenReturn(Optional.empty());
            when(excuseRequestRepository.countByStatusInPeriod(
                    eq(ExcuseRequestStatus.PENDING), any(LocalDate.class), any(LocalDate.class), any(), any()))
                    .thenReturn(2L);
            when(attendanceLogRepository.countByStatusAndWorkDateBetween(
                    eq(AttendanceStatus.INCOMPLETE), any(LocalDate.class), any(LocalDate.class)))
                    .thenReturn(1L);
            when(offlineSyncConflictRepository.countByStatusAndPunchTimestampRange(
                    eq(OfflineSyncConflictStatus.OPEN), any(), any()))
                    .thenReturn(3L);

            assertThatThrownBy(() -> periodService.lockPeriod(2026, 9, 10L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> {
                        ApiException apiEx = (ApiException) e;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.PAYROLL_PERIOD_UNRESOLVED_ITEMS);
                        assertThat(apiEx.getExtensions())
                                .containsEntry("pendingExcuses", 2L)
                                .containsEntry("incompleteLogs", 1L)
                                .containsEntry("openConflicts", 3L);
                    });

            verify(payrollPeriodRepository, never()).save(any());
            verify(notificationService, never()).createNotification(
                    any(), any(), any(), any(), any(), any());
        }

        @Test
        @DisplayName("Ném lỗi khi năm hoặc tháng không hợp lệ")
        void lockPeriod_invalidYearMonth_throwsException() {
            assertThatThrownBy(() -> periodService.lockPeriod(1999, 5, 10L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            assertThatThrownBy(() -> periodService.lockPeriod(2026, 13, 10L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("Ném 409 CONFLICT khi chốt lại kỳ công đang LOCKED và EMPLOYEE_NOT_FOUND khi user không tồn tại")
        void lockPeriod_alreadyLockedOrUnknownUser_throwsException() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> periodService.lockPeriod(2026, 9, 999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            PayrollPeriod alreadyLocked = PayrollPeriod.builder()
                    .id(100L).periodYear(2026).periodMonth(9).status(PayrollPeriodStatus.LOCKED).build();
            when(userRepository.findById(10L)).thenReturn(Optional.of(hrManager));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 9))
                    .thenReturn(Optional.of(alreadyLocked));

            assertThatThrownBy(() -> periodService.lockPeriod(2026, 9, 10L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.CONFLICT));
            verify(payrollPeriodRepository, never()).save(any());
        }
    }

    @Nested
    @DisplayName("Mở lại kỳ công (unlockPeriod)")
    class UnlockPeriodTests {

        @Test
        @DisplayName("Mở lại kỳ công đã chốt kèm lý do thành công và ghi AuditLog")
        void unlockPeriod_success() {
            PayrollPeriod locked = PayrollPeriod.builder()
                    .id(100L)
                    .periodYear(2026)
                    .periodMonth(9)
                    .status(PayrollPeriodStatus.LOCKED)
                    .lockedBy(hrManager)
                    .lockedAt(fixedInstant)
                    .build();

            when(userRepository.findById(1L)).thenReturn(Optional.of(adminUser));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 9)).thenReturn(Optional.of(locked));
            when(payrollPeriodRepository.save(any(PayrollPeriod.class))).thenAnswer(inv -> inv.getArgument(0));

            PayrollPeriodResponse response = periodService.unlockPeriod(2026, 9, 1L, "Cần bổ sung tăng ca ngày cuối tháng");

            assertThat(response.status()).isEqualTo(PayrollPeriodStatus.OPEN);
            assertThat(response.unlockedBy()).isEqualTo(1L);
            assertThat(response.unlockReason()).isEqualTo("Cần bổ sung tăng ca ngày cuối tháng");
            assertThat(response.unlockedAt()).isEqualTo(fixedInstant);

            verify(payrollPeriodRepository).save(argThat(p -> fixedInstant.equals(p.getUpdatedAt())));
            verify(auditLogRepository).save(argThat(log ->
                    "UNLOCK_PAYROLL_PERIOD".equals(log.getAction()) &&
                    adminUser.equals(log.getActor())
            ));
        }

        @Test
        @DisplayName("Ném lỗi VALIDATION_FAILED nếu lý do mở lại bị rỗng")
        void unlockPeriod_blankReason_throwsException() {
            assertThatThrownBy(() -> periodService.unlockPeriod(2026, 9, 1L, "   "))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(payrollPeriodRepository, never()).save(any());
        }

        @Test
        @DisplayName("Ném lỗi RESOURCE_NOT_FOUND nếu kỳ công chưa từng tồn tại")
        void unlockPeriod_notFound_throwsException() {
            when(userRepository.findById(1L)).thenReturn(Optional.of(adminUser));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 8)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> periodService.unlockPeriod(2026, 8, 1L, "Lý do hợp lệ"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
        }

        @Test
        @DisplayName("Ném 409 CONFLICT khi mở khóa kỳ công đang OPEN và EMPLOYEE_NOT_FOUND khi actor không tồn tại")
        void unlockPeriod_alreadyOpenOrUnknownActor_throwsException() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> periodService.unlockPeriod(2026, 9, 999L, "Lý do"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            PayrollPeriod openPeriod = PayrollPeriod.builder()
                    .id(101L).periodYear(2026).periodMonth(9).status(PayrollPeriodStatus.OPEN).build();
            when(userRepository.findById(1L)).thenReturn(Optional.of(adminUser));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 9))
                    .thenReturn(Optional.of(openPeriod));

            assertThatThrownBy(() -> periodService.unlockPeriod(2026, 9, 1L, "Lý do"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.CONFLICT));
        }
    }

    @Nested
    @DisplayName("Kiểm tra kỳ công bị chốt (assertPeriodNotLocked)")
    class AssertPeriodNotLockedTests {

        @Test
        @DisplayName("Ném 409 PERIOD_LOCKED khi kỳ công đang ở trạng thái LOCKED")
        void assertPeriodNotLocked_locked_throwsException() {
            PayrollPeriod locked = PayrollPeriod.builder()
                    .periodYear(2026)
                    .periodMonth(9)
                    .status(PayrollPeriodStatus.LOCKED)
                    .build();

            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 9)).thenReturn(Optional.of(locked));

            assertThatThrownBy(() -> periodService.assertPeriodNotLocked(2026, 9))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));

            // Kiểm tra theo LocalDate
            assertThatThrownBy(() -> periodService.assertPeriodNotLocked(LocalDate.of(2026, 9, 15)))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.PERIOD_LOCKED));
        }

        @Test
        @DisplayName("Không ném lỗi khi kỳ công đang OPEN hoặc chưa tạo bản ghi")
        void assertPeriodNotLocked_openOrNonExistent_passes() {
            PayrollPeriod openPeriod = PayrollPeriod.builder()
                    .periodYear(2026)
                    .periodMonth(10)
                    .status(PayrollPeriodStatus.OPEN)
                    .build();

            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 10)).thenReturn(Optional.of(openPeriod));
            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 11)).thenReturn(Optional.empty());

            assertThatCode(() -> periodService.assertPeriodNotLocked(2026, 10)).doesNotThrowAnyException();
            assertThatCode(() -> periodService.assertPeriodNotLocked(LocalDate.of(2026, 11, 1))).doesNotThrowAnyException();
        }

        @Test
        @DisplayName("assertPeriodNotLocked(Instant, ZoneId) và isPeriodLocked xử lý đúng ranh giới múi giờ")
        void assertPeriodNotLocked_instantWithTimezoneBoundary_andIsPeriodLocked() {
            PayrollPeriod octLocked = PayrollPeriod.builder()
                    .periodYear(2026).periodMonth(10).status(PayrollPeriodStatus.LOCKED).build();
            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 10))
                    .thenReturn(Optional.of(octLocked));
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2026, 10))
                    .thenReturn(Optional.of(octLocked));
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2026, 11))
                    .thenReturn(Optional.empty());

            // 2026-09-30T18:00:00Z = 2026-10-01 01:00 Asia/Ho_Chi_Minh -> kỳ 10/2026
            Instant boundaryInstant = Instant.parse("2026-09-30T18:00:00Z");
            assertThatThrownBy(() -> periodService.assertPeriodNotLocked(boundaryInstant))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.PERIOD_LOCKED));

            assertThat(periodService.isPeriodLocked(2026, 10)).isTrue();
            assertThat(periodService.isPeriodLocked(2026, 11)).isFalse();
            assertThat(periodService.isPeriodLockedForShare(2026, 10)).isTrue();
            verify(payrollPeriodRepository, atLeastOnce()).findForShareByPeriodYearAndPeriodMonth(2026, 10);
        }
    }

    @Nested
    @DisplayName("Tra cứu kỳ công")
    class QueryPayrollPeriodTests {

        @Test
        @DisplayName("Tra cứu danh sách kỳ công theo năm")
        void getPayrollPeriods_success() {
            PayrollPeriod p1 = PayrollPeriod.builder().id(1L).periodYear(2026).periodMonth(1).status(PayrollPeriodStatus.LOCKED).build();
            Pageable pageable = PageRequest.of(0, 10);
            when(payrollPeriodRepository.findByPeriodYear(2026, pageable))
                    .thenReturn(new PageImpl<>(List.of(p1), pageable, 1));

            Page<PayrollPeriodResponse> result = periodService.getPayrollPeriods(2026, pageable);

            assertThat(result.getTotalElements()).isEqualTo(1);
            assertThat(result.getContent().get(0).periodMonth()).isEqualTo(1);
        }

        @Test
        @DisplayName("getPayrollPeriod, getPayrollPeriods(null) và listPayrollPeriods(year/null)")
        void getAndListPayrollPeriods_allBranches() {
            PayrollPeriod jan = PayrollPeriod.builder().id(1L).periodYear(2026).periodMonth(1).status(PayrollPeriodStatus.LOCKED).build();
            PayrollPeriod mar = PayrollPeriod.builder().id(2L).periodYear(2026).periodMonth(3).status(PayrollPeriodStatus.OPEN).build();

            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2026, 1)).thenReturn(Optional.of(jan));
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2026, 2)).thenReturn(Optional.empty());
            when(excuseRequestRepository.countByStatusInPeriod(
                    eq(ExcuseRequestStatus.PENDING), any(LocalDate.class), any(LocalDate.class), any(), any()))
                    .thenReturn(1L);
            when(attendanceLogRepository.countByStatusAndWorkDateBetween(
                    eq(AttendanceStatus.INCOMPLETE), any(LocalDate.class), any(LocalDate.class)))
                    .thenReturn(2L);
            when(offlineSyncConflictRepository.countByStatusAndPunchTimestampRange(
                    eq(OfflineSyncConflictStatus.OPEN), any(), any()))
                    .thenReturn(3L);

            PayrollPeriodResponse janResponse = periodService.getPayrollPeriod(2026, 1);
            assertThat(janResponse.periodMonth()).isEqualTo(1);
            assertThat(janResponse.pendingExcuses()).isEqualTo(1L);
            assertThat(janResponse.incompleteLogs()).isEqualTo(2L);
            assertThat(janResponse.openConflicts()).isEqualTo(3L);
            assertThatThrownBy(() -> periodService.getPayrollPeriod(2026, 2))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));

            Pageable pageable = PageRequest.of(0, 10);
            when(payrollPeriodRepository.findAll(pageable)).thenReturn(new PageImpl<>(List.of(jan, mar), pageable, 2));
            assertThat(periodService.getPayrollPeriods(null, pageable).getTotalElements()).isEqualTo(2);

            when(payrollPeriodRepository.findByPeriodYear(2026, Pageable.unpaged()))
                    .thenReturn(new PageImpl<>(List.of(jan, mar)));
            List<PayrollPeriodResponse> byYear = periodService.listPayrollPeriods(2026);
            assertThat(byYear).extracting(PayrollPeriodResponse::periodMonth).containsExactly(3, 1);

            when(payrollPeriodRepository.findAll(any(Sort.class))).thenReturn(List.of(mar, jan));
            List<PayrollPeriodResponse> all = periodService.listPayrollPeriods(null);
            assertThat(all).hasSize(2);
        }

        @Test
        @DisplayName("Kills surviving mutants: validation boundaries, OPEN checks, explicit zoneId, notification fallbacks")
        void mutationBoundaryAndNotificationFallbackTests() {
            // Year/month validation on unlockPeriod and getPayrollPeriod
            assertThatThrownBy(() -> periodService.unlockPeriod(1999, 5, 1L, "Reason"))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
            assertThatThrownBy(() -> periodService.getPayrollPeriod(2026, 0))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            // Boundary valid years and months (2000/1 and 2100/12) pass validation
            PayrollPeriod minPeriod = PayrollPeriod.builder()
                    .id(10L).periodYear(2000).periodMonth(1).status(PayrollPeriodStatus.OPEN).build();
            PayrollPeriod maxPeriod = PayrollPeriod.builder()
                    .id(11L).periodYear(2100).periodMonth(12).status(PayrollPeriodStatus.OPEN).build();
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2000, 1)).thenReturn(Optional.of(minPeriod));
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2100, 12)).thenReturn(Optional.of(maxPeriod));
            assertThat(periodService.getPayrollPeriod(2000, 1).periodYear()).isEqualTo(2000);
            assertThat(periodService.getPayrollPeriod(2100, 12).periodMonth()).isEqualTo(12);

            // isPeriodLocked and isPeriodLockedForShare return false for OPEN and missing periods
            when(payrollPeriodRepository.findByPeriodYearAndPeriodMonth(2026, 10))
                    .thenReturn(Optional.of(PayrollPeriod.builder().status(PayrollPeriodStatus.OPEN).build()));
            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 10))
                    .thenReturn(Optional.of(PayrollPeriod.builder().status(PayrollPeriodStatus.OPEN).build()));
            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 9))
                    .thenReturn(Optional.of(PayrollPeriod.builder().status(PayrollPeriodStatus.OPEN).build()));
            when(payrollPeriodRepository.findForShareByPeriodYearAndPeriodMonth(2026, 12))
                    .thenReturn(Optional.empty());

            assertThat(periodService.isPeriodLocked(2026, 10)).isFalse();
            assertThat(periodService.isPeriodLockedForShare(2026, 10)).isFalse();
            assertThat(periodService.isPeriodLockedForShare(2026, 12)).isFalse();

            // Explicit non-default zoneId (UTC): 2026-09-30T18:00:00Z belongs to 9/2026 (OPEN), not 10/2026
            assertThatCode(() -> periodService.assertPeriodNotLocked(
                    Instant.parse("2026-09-30T18:00:00Z"), ZoneId.of("UTC"))).doesNotThrowAnyException();

            // Notification fallback: empty active users -> notifies lockedBy, blank fullName -> "HR/Admin"
            User blankNameActor = User.builder().id(77L).fullName("   ").email("anon@fas.com").build();
            User userWithoutId = User.builder().id(null).fullName("No ID").build();
            when(userRepository.findById(77L)).thenReturn(Optional.of(blankNameActor));
            when(payrollPeriodRepository.findForUpdateByPeriodYearAndPeriodMonth(2026, 7))
                    .thenReturn(Optional.empty());
            when(payrollPeriodRepository.save(any(PayrollPeriod.class))).thenAnswer(inv -> {
                PayrollPeriod p = inv.getArgument(0);
                p.setId(700L);
                return p;
            });
            when(userRepository.findByStatus(EmployeeStatus.ACTIVE, Pageable.unpaged()))
                    .thenReturn(new PageImpl<>(List.of(userWithoutId)));

            periodService.lockPeriod(2026, 7, 77L);

            verify(notificationService).createNotification(
                    eq(77L), eq(NotificationEventType.PAYROLL_PERIOD_LOCKED), anyString(),
                    contains("HR/Admin"), eq("PAYROLL_PERIOD"), eq("700"));
        }
    }
}
