package com.fas.service;

import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.repository.AttendanceLogRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link IncompleteSweepScheduler} (ADR-0006).
 */
@ExtendWith(MockitoExtension.class)
class IncompleteSweepSchedulerTest {

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private ShiftManagementService shiftManagementService;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private UserAdvisoryLockService userAdvisoryLockService;

    @Mock
    private CacheManager cacheManager;

    @Mock
    private Cache statsCache;

    private final Instant now = Instant.parse("2026-10-12T10:00:00Z");
    private final Clock fixedClock = Clock.fixed(now, ZoneId.of("UTC"));

    private IncompleteSweepScheduler scheduler;
    private User employee;
    private Shift shift16h;

    @BeforeEach
    void setUp() {
        scheduler = new IncompleteSweepScheduler(
                attendanceLogRepository,
                shiftManagementService,
                payrollPeriodService,
                userAdvisoryLockService,
                (TransactionTemplate) null,
                cacheManager,
                fixedClock);

        employee = User.builder().id(101L).employeeCode("NV-101").build();
        shift16h = Shift.builder().id(1L).shiftCode("CA-HC").maxPairingWindowHours(16).isOvernight(false).build();
    }

    @Test
    @DisplayName("Marks open CHECK_IN past maxPairingWindowHours as INCOMPLETE")
    void sweepIncompleteCheckIns_overdueOpenCheckIn_marksIncomplete() {
        Instant punchAt = now.minus(18, ChronoUnit.HOURS);
        AttendanceLog openLog = AttendanceLog.builder()
                .id(501L)
                .user(employee)
                .punchTimestamp(punchAt)
                .workDate(LocalDate.of(2026, 10, 11))
                .siteTimezone("Asia/Ho_Chi_Minh")
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.ON_TIME)
                .build();

        when(attendanceLogRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(List.of(openLog));
        when(attendanceLogRepository.findById(501L)).thenReturn(Optional.of(openLog));
        when(payrollPeriodService.isPeriodLockedForShare(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(101L), any(LocalDate.class)))
                .thenReturn(Optional.of(shift16h));
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(101L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(openLog)));
        when(cacheManager.getCache(CacheConfig.ATTENDANCE_STATS_CACHE)).thenReturn(statsCache);

        int swept = scheduler.sweepIncompleteCheckIns();

        assertThat(swept).isEqualTo(1);
        assertThat(openLog.getStatus()).isEqualTo(AttendanceStatus.INCOMPLETE);
        verify(userAdvisoryLockService).lockForUser(101L);
        verify(attendanceLogRepository).save(openLog);
        verify(statsCache).clear();
    }

    @Test
    @DisplayName("Skips LOCKED payroll periods cleanly without updating status")
    void sweepIncompleteCheckIns_lockedPeriod_skipped() {
        Instant punchAt = now.minus(24, ChronoUnit.HOURS);
        AttendanceLog lockedLog = AttendanceLog.builder()
                .id(502L)
                .user(employee)
                .punchTimestamp(punchAt)
                .workDate(LocalDate.of(2026, 9, 10))
                .siteTimezone("Asia/Ho_Chi_Minh")
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.LATE)
                .build();

        when(attendanceLogRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(List.of(lockedLog));
        when(attendanceLogRepository.findById(502L)).thenReturn(Optional.of(lockedLog));
        when(payrollPeriodService.isPeriodLockedForShare(2026, 9)).thenReturn(true);

        int swept = scheduler.sweepIncompleteCheckIns();

        assertThat(swept).isEqualTo(0);
        assertThat(lockedLog.getStatus()).isEqualTo(AttendanceStatus.LATE);
        verify(payrollPeriodService).isPeriodLockedForShare(2026, 9);
        verify(payrollPeriodService, never()).isPeriodLocked(2026, 9);
        verify(attendanceLogRepository, never()).save(any());
    }

    @Test
    @DisplayName("Returns 0 when no candidate open CHECK_IN logs exist")
    @SuppressWarnings("unchecked")
    void sweepIncompleteCheckIns_noCandidates_returnsZero() {
        when(attendanceLogRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(List.of());

        int swept = scheduler.sweepIncompleteCheckIns();

        assertThat(swept).isZero();
        verify(userAdvisoryLockService, never()).lockForUser(any());
        verify(statsCache, never()).clear();
    }

    @Test
    @DisplayName("Does not sweep CHECK_IN still within maxPairingWindowHours or paired with CHECK_OUT")
    @SuppressWarnings("unchecked")
    void sweepIncompleteCheckIns_withinWindowOrPaired_notSwept() {
        // 1. Within 16h window (10h old)
        Instant recentPunchAt = now.minus(10, ChronoUnit.HOURS);
        AttendanceLog withinWindow = AttendanceLog.builder()
                .id(503L)
                .user(employee)
                .punchTimestamp(recentPunchAt)
                .workDate(LocalDate.of(2026, 10, 12))
                .siteTimezone("Asia/Ho_Chi_Minh")
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.ON_TIME)
                .build();

        // 2. Past 16h window (18h old) BUT has a closing CHECK_OUT on same workDate
        Instant olderPunchAt = now.minus(18, ChronoUnit.HOURS);
        AttendanceLog pairedCheckIn = AttendanceLog.builder()
                .id(504L)
                .user(employee)
                .punchTimestamp(olderPunchAt)
                .workDate(LocalDate.of(2026, 10, 11))
                .siteTimezone("Asia/Ho_Chi_Minh")
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.ON_TIME)
                .build();
        AttendanceLog closingCheckOut = AttendanceLog.builder()
                .id(505L)
                .user(employee)
                .punchTimestamp(olderPunchAt.plus(8, ChronoUnit.HOURS))
                .workDate(LocalDate.of(2026, 10, 11))
                .siteTimezone("Asia/Ho_Chi_Minh")
                .punchType(PunchType.CHECK_OUT)
                .status(AttendanceStatus.ON_TIME)
                .build();

        when(attendanceLogRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(List.of(withinWindow, pairedCheckIn));
        when(attendanceLogRepository.findById(503L)).thenReturn(Optional.of(withinWindow));
        when(attendanceLogRepository.findById(504L)).thenReturn(Optional.of(pairedCheckIn));
        when(payrollPeriodService.isPeriodLockedForShare(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(101L), any(LocalDate.class)))
                .thenReturn(Optional.of(shift16h));
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(101L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(pairedCheckIn, closingCheckOut)));

        int swept = scheduler.sweepIncompleteCheckIns();

        assertThat(swept).isZero();
        assertThat(withinWindow.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(pairedCheckIn.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        verify(attendanceLogRepository, never()).save(any());
    }

    @Test
    @DisplayName("Overnight shift pairs CHECK_OUT on D+1; null workDate & invalid timezone fallback to default 16h/VN zone")
    @SuppressWarnings("unchecked")
    void sweepIncompleteCheckIns_overnightAndTimezoneFallback() {
        // Overnight check-in paired with D+1 check-out -> not swept
        Instant nightInAt = now.minus(20, ChronoUnit.HOURS);
        AttendanceLog nightIn = AttendanceLog.builder()
                .id(506L)
                .user(employee)
                .punchTimestamp(nightInAt)
                .workDate(LocalDate.of(2026, 10, 11))
                .siteTimezone("Invalid/Zone")
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.ON_TIME)
                .build();
        AttendanceLog morningOut = AttendanceLog.builder()
                .id(507L)
                .user(employee)
                .punchTimestamp(nightInAt.plus(8, ChronoUnit.HOURS))
                .workDate(LocalDate.of(2026, 10, 12))
                .punchType(PunchType.CHECK_OUT)
                .status(AttendanceStatus.ON_TIME)
                .build();

        // Unpaired log with null workDate, null shift -> uses default 16h & Vietnam zone -> swept
        AttendanceLog orphanLog = AttendanceLog.builder()
                .id(508L)
                .user(employee)
                .punchTimestamp(now.minus(17, ChronoUnit.HOURS))
                .workDate(null)
                .siteTimezone(null)
                .punchType(PunchType.CHECK_IN)
                .status(AttendanceStatus.ON_TIME)
                .build();

        Shift overnightShift = Shift.builder()
                .id(2L).shiftCode("CA-DEM").maxPairingWindowHours(16).isOvernight(true).build();

        when(attendanceLogRepository.findAll(any(Specification.class), any(Sort.class)))
                .thenReturn(List.of(nightIn, orphanLog));
        when(attendanceLogRepository.findById(506L)).thenReturn(Optional.of(nightIn));
        when(attendanceLogRepository.findById(508L)).thenReturn(Optional.of(orphanLog));
        when(payrollPeriodService.isPeriodLockedForShare(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(101L), any(LocalDate.class)))
                .thenReturn(Optional.of(overnightShift))
                .thenReturn(Optional.empty());
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(101L), eq(nightInAt), any(), any()))
                .thenReturn(new PageImpl<>(List.of(nightIn, morningOut)));
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                eq(101L), eq(orphanLog.getPunchTimestamp()), any(), any()))
                .thenReturn(new PageImpl<>(List.of(orphanLog)));
        when(cacheManager.getCache(CacheConfig.ATTENDANCE_STATS_CACHE)).thenReturn(statsCache);

        scheduler.runScheduledSweep();

        assertThat(nightIn.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(orphanLog.getStatus()).isEqualTo(AttendanceStatus.INCOMPLETE);
        verify(attendanceLogRepository).save(orphanLog);
        verify(statsCache).clear();
    }
}
