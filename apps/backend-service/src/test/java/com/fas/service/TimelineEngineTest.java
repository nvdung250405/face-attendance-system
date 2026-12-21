package com.fas.service;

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
import org.springframework.data.domain.PageImpl;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link TimelineEngine} (ADR-0006).
 */
@ExtendWith(MockitoExtension.class)
class TimelineEngineTest {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private ShiftManagementService shiftManagementService;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    private TimelineEngine timelineEngine;
    private User user;
    private Shift dayShift;

    @BeforeEach
    void setUp() {
        timelineEngine = new TimelineEngine(attendanceLogRepository, shiftManagementService, payrollPeriodService);
        user = User.builder().id(100L).employeeCode("NV-100").build();
        dayShift = Shift.builder()
                .id(1L)
                .shiftCode("CA-HC")
                .startTime(LocalTime.of(8, 0))
                .endTime(LocalTime.of(17, 0))
                .gracePeriodMinutes(15)
                .maxPairingWindowHours(16)
                .isOvernight(false)
                .build();
    }

    @Test
    @DisplayName("Pairs earliest CHECK_IN + latest CHECK_OUT, marks middle punches ANOMALOUS, quantizes OT 15m")
    void reevaluate_multiplePunchesOnSameDay_pairsEndsAndMarksMiddleAnomalous() {
        LocalDate workDate = LocalDate.of(2026, 10, 8);
        Instant t1 = ZonedDateTime.of(workDate, LocalTime.of(8, 5), VN_ZONE).toInstant();
        Instant t2 = ZonedDateTime.of(workDate, LocalTime.of(12, 0), VN_ZONE).toInstant();
        Instant t3 = ZonedDateTime.of(workDate, LocalTime.of(17, 40), VN_ZONE).toInstant();

        AttendanceLog log1 = AttendanceLog.builder()
                .id(1L).user(user).punchTimestamp(t1).workDate(workDate)
                .siteTimezone("Asia/Ho_Chi_Minh").punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();
        AttendanceLog log2 = AttendanceLog.builder()
                .id(2L).user(user).punchTimestamp(t2).workDate(workDate)
                .siteTimezone("Asia/Ho_Chi_Minh").punchType(PunchType.CHECK_OUT).status(AttendanceStatus.EARLY_LEAVE).build();
        AttendanceLog log3 = AttendanceLog.builder()
                .id(3L).user(user).punchTimestamp(t3).workDate(workDate)
                .siteTimezone("Asia/Ho_Chi_Minh").punchType(PunchType.CHECK_IN).status(AttendanceStatus.ANOMALOUS).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(log3, log1, log2)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class)))
                .thenReturn(Optional.of(dayShift));
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> updated = timelineEngine.reevaluate(100L, workDate, VN_ZONE);

        assertThat(log1.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(log1.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(log2.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(log2.getOvertimeMinutes()).isEqualTo(0);
        assertThat(log3.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(log3.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
        assertThat(log3.getOvertimeMinutes()).isEqualTo(30);
        assertThat(updated).hasSize(3);
    }

    @Test
    @DisplayName("Skips recalculation cleanly for locked payroll period")
    void reevaluate_lockedPeriod_doesNotModifyLogs() {
        LocalDate workDate = LocalDate.of(2026, 9, 15);
        Instant t1 = ZonedDateTime.of(workDate, LocalTime.of(8, 0), VN_ZONE).toInstant();
        AttendanceLog log1 = AttendanceLog.builder()
                .id(10L).user(user).punchTimestamp(t1).workDate(workDate)
                .siteTimezone("Asia/Ho_Chi_Minh").punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(log1)));
        when(payrollPeriodService.isPeriodLocked(2026, 9)).thenReturn(true);

        List<AttendanceLog> result = timelineEngine.reevaluate(100L, workDate, VN_ZONE);

        assertThat(result).isEmpty();
    }

    @Test
    @DisplayName("2-arg constructor works without PayrollPeriodService, handles null zone and null page")
    void reevaluate_twoArgConstructorNullZoneAndNullPage_returnsEmpty() {
        TimelineEngine noPayrollEngine = new TimelineEngine(attendanceLogRepository, shiftManagementService);
        LocalDate workDate = LocalDate.of(2026, 10, 8);

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(null);

        List<AttendanceLog> result = noPayrollEngine.reevaluate(100L, workDate, null);

        assertThat(result).isEmpty();
    }

    @Test
    @DisplayName("Single punch on day with no shift marks ANOMALOUS; with gracePeriod=null and late punch marks LATE")
    void reevaluate_singlePunch_evaluatesNoShiftAndLateGraceNull() {
        LocalDate workDate = LocalDate.of(2026, 10, 9);
        Instant t1 = ZonedDateTime.of(workDate, LocalTime.of(8, 25), VN_ZONE).toInstant();
        AttendanceLog singleLog = AttendanceLog.builder()
                .id(20L).user(user).punchTimestamp(t1)
                .workDate(null)
                .siteTimezone("Invalid/Timezone")
                .punchType(PunchType.CHECK_OUT).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(singleLog)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class))).thenReturn(Optional.empty());
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> noShiftResult = timelineEngine.reevaluate(100L, workDate, VN_ZONE);
        assertThat(noShiftResult).hasSize(1);
        assertThat(singleLog.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(singleLog.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(singleLog.getLateMinutes()).isEqualTo(0);

        Shift nullGraceShift = Shift.builder()
                .id(2L).shiftCode("CA-STRICT").startTime(LocalTime.of(8, 0)).endTime(LocalTime.of(17, 0))
                .gracePeriodMinutes(null).isOvernight(false).build();
        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class)))
                .thenReturn(Optional.of(nullGraceShift));

        timelineEngine.reevaluate(100L, workDate, VN_ZONE);
        assertThat(singleLog.getStatus()).isEqualTo(AttendanceStatus.LATE);
        assertThat(singleLog.getLateMinutes()).isEqualTo(25);
    }

    @Test
    @DisplayName("Four punches on day with no shift sets middle CHECK_OUT/CHECK_IN ANOMALOUS and last CHECK_OUT ANOMALOUS")
    void reevaluate_fourPunchesWithNoShift_marksAllAnomalousWithAlternatingTypes() {
        LocalDate workDate = LocalDate.of(2026, 10, 10);
        AttendanceLog l1 = AttendanceLog.builder().id(1L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(8, 0), VN_ZONE).toInstant())
                .workDate(workDate).build();
        AttendanceLog l2 = AttendanceLog.builder().id(2L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(10, 0), VN_ZONE).toInstant())
                .workDate(workDate).build();
        AttendanceLog l3 = AttendanceLog.builder().id(3L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(13, 0), VN_ZONE).toInstant())
                .workDate(workDate).build();
        AttendanceLog l4 = AttendanceLog.builder().id(4L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(17, 0), VN_ZONE).toInstant())
                .workDate(workDate).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(l1, l2, l3, l4)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class))).thenReturn(Optional.empty());
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> updated = timelineEngine.reevaluate(100L, workDate, VN_ZONE);

        assertThat(updated).hasSize(4);
        assertThat(l1.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(l2.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(l2.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(l3.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(l3.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(l4.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(l4.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
    }

    @Test
    @DisplayName("Two punches with early checkout marks EARLY_LEAVE; checkout < 15m after end marks ON_TIME")
    void reevaluate_earlyLeaveAndSub15MinOvertime_evaluatesCorrectStatuses() {
        LocalDate workDate = LocalDate.of(2026, 10, 11);
        AttendanceLog checkIn = AttendanceLog.builder().id(1L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(7, 55), VN_ZONE).toInstant())
                .workDate(workDate).build();
        AttendanceLog earlyOut = AttendanceLog.builder().id(2L).user(user)
                .punchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(16, 45), VN_ZONE).toInstant())
                .workDate(workDate).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(checkIn, earlyOut)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(eq(100L), any(LocalDate.class)))
                .thenReturn(Optional.of(dayShift));
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        timelineEngine.reevaluate(100L, workDate, VN_ZONE);
        assertThat(earlyOut.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(earlyOut.getStatus()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
        assertThat(earlyOut.getOvertimeMinutes()).isEqualTo(0);

        earlyOut.setPunchTimestamp(ZonedDateTime.of(workDate, LocalTime.of(17, 10), VN_ZONE).toInstant());
        timelineEngine.reevaluate(100L, workDate, VN_ZONE);
        assertThat(earlyOut.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(earlyOut.getOvertimeMinutes()).isEqualTo(0);
    }

    @Test
    @DisplayName("Overnight shift claims previous-day checkout and pairs next-day checkout within maxPairingWindowHours")
    void reevaluate_overnightShift_claimsCheckoutsWithinWindowAndStopsAtExpiry() {
        LocalDate prevDate = LocalDate.of(2026, 10, 12);
        LocalDate targetDate = LocalDate.of(2026, 10, 13);
        LocalDate nextDate = LocalDate.of(2026, 10, 14);

        Shift nightShiftDefaultWindow = Shift.builder()
                .id(3L).shiftCode("CA-DEM-1").startTime(LocalTime.of(22, 0)).endTime(LocalTime.of(6, 0))
                .gracePeriodMinutes(15).maxPairingWindowHours(null).isOvernight(true).build();
        Shift nightShift12h = Shift.builder()
                .id(4L).shiftCode("CA-DEM-2").startTime(LocalTime.of(22, 0)).endTime(LocalTime.of(6, 0))
                .gracePeriodMinutes(15).maxPairingWindowHours(12).isOvernight(true).build();

        // Previous day 22:00 check-in + targetDate 06:05 checkout (claimed by prevDate)
        AttendanceLog prevIn = AttendanceLog.builder().id(11L).user(user)
                .punchTimestamp(ZonedDateTime.of(prevDate, LocalTime.of(22, 0), VN_ZONE).toInstant())
                .workDate(prevDate).build();
        AttendanceLog prevOutOnTarget = AttendanceLog.builder().id(12L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(6, 5), VN_ZONE).toInstant())
                .workDate(targetDate).build();

        // Target day 22:00 check-in + nextDate 05:50 checkout (claimed, within 12h) + nextDate 11:00 (not claimed, > 12h)
        AttendanceLog targetIn = AttendanceLog.builder().id(13L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(22, 0), VN_ZONE).toInstant())
                .workDate(targetDate).build();
        AttendanceLog targetOutOnNext = AttendanceLog.builder().id(14L).user(user)
                .punchTimestamp(ZonedDateTime.of(nextDate, LocalTime.of(5, 50), VN_ZONE).toInstant())
                .workDate(nextDate).build();
        AttendanceLog nextUnclaimed = AttendanceLog.builder().id(15L).user(user)
                .punchTimestamp(ZonedDateTime.of(nextDate, LocalTime.of(11, 0), VN_ZONE).toInstant())
                .workDate(nextDate).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(prevIn, prevOutOnTarget, targetIn, targetOutOnNext, nextUnclaimed)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(100L, prevDate))
                .thenReturn(Optional.of(nightShiftDefaultWindow));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate))
                .thenReturn(Optional.of(nightShift12h));
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> updated = timelineEngine.reevaluate(100L, targetDate, VN_ZONE);

        // prevOutOnTarget claimed by prevDate -> ON_TIME CHECK_OUT
        assertThat(prevIn.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(prevOutOnTarget.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(prevOutOnTarget.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);

        // targetOutOnNext claimed by targetDate -> EARLY_LEAVE CHECK_OUT; nextUnclaimed untouched
        assertThat(targetIn.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(targetOutOnNext.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(targetOutOnNext.getStatus()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
        assertThat(updated).containsExactlyInAnyOrder(prevIn, prevOutOnTarget, targetIn, targetOutOnNext);
        assertThat(updated).doesNotContain(nextUnclaimed);
    }

    @Test
    @DisplayName("Overnight checkout claimed into locked previous period is not re-evaluated; non-overnight prev is not claimed")
    void reevaluate_overnightLockedPrevAndNonOvernightPrev_handledCorrectly() {
        LocalDate prevDate = LocalDate.of(2026, 9, 30);
        LocalDate targetDate = LocalDate.of(2026, 10, 1);

        Shift nightShift = Shift.builder()
                .id(5L).shiftCode("CA-DEM").startTime(LocalTime.of(22, 0)).endTime(LocalTime.of(6, 0))
                .gracePeriodMinutes(15).maxPairingWindowHours(16).isOvernight(true).build();

        AttendanceLog prevIn = AttendanceLog.builder().id(21L).user(user)
                .punchTimestamp(ZonedDateTime.of(prevDate, LocalTime.of(22, 0), VN_ZONE).toInstant())
                .workDate(prevDate).build();
        AttendanceLog targetOut = AttendanceLog.builder().id(22L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(6, 0), VN_ZONE).toInstant())
                .workDate(targetDate).build();

        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(prevIn, targetOut)));
        when(payrollPeriodService.isPeriodLocked(2026, 9)).thenReturn(true);
        when(shiftManagementService.findActiveShiftForUser(100L, prevDate)).thenReturn(Optional.of(nightShift));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.of(dayShift));

        // prevDate claimed targetOut, so targetBucket is empty; prevDate is locked -> nothing saved
        List<AttendanceLog> lockedResult = timelineEngine.reevaluate(100L, targetDate, VN_ZONE);
        assertThat(lockedResult).isEmpty();

        // Now prevShift is non-overnight -> prevBucket does NOT claim targetOut
        when(shiftManagementService.findActiveShiftForUser(100L, prevDate)).thenReturn(Optional.of(dayShift));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> nonOvernightResult = timelineEngine.reevaluate(100L, targetDate, VN_ZONE);
        assertThat(nonOvernightResult).containsExactly(targetOut);
        assertThat(targetOut.getPunchType()).isEqualTo(PunchType.CHECK_IN);
    }

    @Test
    @DisplayName("Kills surviving mutants: unsorted buckets, exact max pairing window, stale minutes reset, non-overnight unlocked prev, and zone fallback")
    void reevaluate_mutationBoundaryAndStateResetInvariants() {
        LocalDate prevDate = LocalDate.of(2026, 10, 19);
        LocalDate targetDate = LocalDate.of(2026, 10, 20);
        LocalDate nextDate = LocalDate.of(2026, 10, 21);

        // 1. Unlocked non-overnight prev with non-empty prevBucket must NOT claim targetOut or appear in updated
        AttendanceLog prevEarly = AttendanceLog.builder().id(31L).user(user)
                .punchTimestamp(ZonedDateTime.of(prevDate, LocalTime.of(8, 0), VN_ZONE).toInstant())
                .workDate(prevDate).lateMinutes(12).overtimeMinutes(15).build();
        AttendanceLog prevLate = AttendanceLog.builder().id(32L).user(user)
                .punchTimestamp(ZonedDateTime.of(prevDate, LocalTime.of(17, 0), VN_ZONE).toInstant())
                .workDate(prevDate).lateMinutes(12).overtimeMinutes(15).build();
        AttendanceLog targetOnTime = AttendanceLog.builder().id(33L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(8, 5), VN_ZONE).toInstant())
                .workDate(targetDate).siteTimezone("   ")
                .status(AttendanceStatus.LATE).lateMinutes(45).overtimeMinutes(30).build();
        AttendanceLog targetMiddle = AttendanceLog.builder().id(34L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(12, 0), VN_ZONE).toInstant())
                .workDate(targetDate).lateMinutes(22).overtimeMinutes(17).build();
        AttendanceLog targetOvertime = AttendanceLog.builder().id(35L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(17, 45), VN_ZONE).toInstant())
                .workDate(targetDate).lateMinutes(11).overtimeMinutes(0).build();

        // Feed target bucket unsorted (overtime, middle, check-in) and prev bucket unsorted
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(prevLate, prevEarly, targetOvertime, targetMiddle, targetOnTime)));
        when(payrollPeriodService.isPeriodLocked(2026, 10)).thenReturn(false);
        when(shiftManagementService.findActiveShiftForUser(100L, prevDate)).thenReturn(Optional.of(dayShift));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.of(dayShift));
        when(attendanceLogRepository.saveAll(any())).thenAnswer(inv -> inv.getArgument(0));

        List<AttendanceLog> updated = timelineEngine.reevaluate(100L, targetDate, VN_ZONE);

        assertThat(updated).containsExactly(targetOnTime, targetMiddle, targetOvertime);
        assertThat(targetOnTime.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(targetOnTime.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(targetOnTime.getLateMinutes()).isZero();
        assertThat(targetOnTime.getOvertimeMinutes()).isZero();
        assertThat(targetMiddle.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(targetMiddle.getLateMinutes()).isZero();
        assertThat(targetMiddle.getOvertimeMinutes()).isZero();
        assertThat(targetOvertime.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
        assertThat(targetOvertime.getLateMinutes()).isZero();
        assertThat(targetOvertime.getOvertimeMinutes()).isEqualTo(45);

        // 2. Stale non-zero late/overtime reset for no-shift, late, early-leave, and exact-on-time checkout
        AttendanceLog noShiftCheckIn = AttendanceLog.builder().id(41L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(8, 0), VN_ZONE).toInstant())
                .workDate(targetDate).status(AttendanceStatus.ON_TIME).lateMinutes(19).overtimeMinutes(25).build();
        AttendanceLog noShiftCheckOut = AttendanceLog.builder().id(42L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(17, 0), VN_ZONE).toInstant())
                .workDate(targetDate).status(AttendanceStatus.ON_TIME).lateMinutes(14).overtimeMinutes(20).build();
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(noShiftCheckOut, noShiftCheckIn)));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.empty());

        timelineEngine.reevaluate(100L, targetDate, VN_ZONE);

        assertThat(noShiftCheckIn.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(noShiftCheckIn.getLateMinutes()).isZero();
        assertThat(noShiftCheckIn.getOvertimeMinutes()).isZero();
        assertThat(noShiftCheckOut.getStatus()).isEqualTo(AttendanceStatus.ANOMALOUS);
        assertThat(noShiftCheckOut.getLateMinutes()).isZero();
        assertThat(noShiftCheckOut.getOvertimeMinutes()).isZero();

        // 3. With shift: late check-in resets overtime, early-leave & on-time checkout reset late/overtime
        AttendanceLog lateIn = AttendanceLog.builder().id(43L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(8, 30), VN_ZONE).toInstant())
                .workDate(targetDate).lateMinutes(5).overtimeMinutes(40).build();
        AttendanceLog earlyOut = AttendanceLog.builder().id(44L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(16, 0), VN_ZONE).toInstant())
                .workDate(targetDate).lateMinutes(9).overtimeMinutes(35).build();
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(earlyOut, lateIn)));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.of(dayShift));

        timelineEngine.reevaluate(100L, targetDate, VN_ZONE);

        assertThat(lateIn.getStatus()).isEqualTo(AttendanceStatus.LATE);
        assertThat(lateIn.getLateMinutes()).isEqualTo(30);
        assertThat(lateIn.getOvertimeMinutes()).isZero();
        assertThat(earlyOut.getStatus()).isEqualTo(AttendanceStatus.EARLY_LEAVE);
        assertThat(earlyOut.getLateMinutes()).isZero();
        assertThat(earlyOut.getOvertimeMinutes()).isZero();

        // On-time checkout (< 15m after end) resets stale lateMinutes and overtimeMinutes
        earlyOut.setPunchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(17, 10), VN_ZONE).toInstant());
        earlyOut.setLateMinutes(7);
        earlyOut.setOvertimeMinutes(60);
        timelineEngine.reevaluate(100L, targetDate, VN_ZONE);
        assertThat(earlyOut.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(earlyOut.getLateMinutes()).isZero();
        assertThat(earlyOut.getOvertimeMinutes()).isZero();

        // 4. Overnight exact boundary: elapsed == maxPairingWindowHours (10h) MUST be claimed
        Shift night10h = Shift.builder()
                .id(6L).shiftCode("CA-DEM-10").startTime(LocalTime.of(22, 0)).endTime(LocalTime.of(6, 0))
                .gracePeriodMinutes(15).maxPairingWindowHours(10).isOvernight(true).build();
        AttendanceLog nightIn = AttendanceLog.builder().id(51L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(22, 0), VN_ZONE).toInstant())
                .workDate(targetDate).build();
        AttendanceLog nightOutExact = AttendanceLog.builder().id(52L).user(user)
                .punchTimestamp(ZonedDateTime.of(nextDate, LocalTime.of(8, 0), VN_ZONE).toInstant())
                .workDate(nextDate).build();
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(nightOutExact, nightIn)));
        when(shiftManagementService.findActiveShiftForUser(100L, prevDate)).thenReturn(Optional.empty());
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.of(night10h));

        List<AttendanceLog> nightUpdated = timelineEngine.reevaluate(100L, targetDate, VN_ZONE);
        assertThat(nightUpdated).containsExactly(nightIn, nightOutExact);
        assertThat(nightOutExact.getPunchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(nightOutExact.getStatus()).isEqualTo(AttendanceStatus.OVERTIME);
        assertThat(nightOutExact.getOvertimeMinutes()).isEqualTo(120);

        // 5. Explicit siteTimezone different from defaultZone changes evaluation outcome
        AttendanceLog utcLog = AttendanceLog.builder().id(61L).user(user)
                .punchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(1, 5), ZoneId.of("UTC")).toInstant())
                .workDate(targetDate).siteTimezone("UTC").build();
        when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(), any(), any()))
                .thenReturn(new PageImpl<>(List.of(utcLog)));
        when(shiftManagementService.findActiveShiftForUser(100L, targetDate)).thenReturn(Optional.of(dayShift));

        // 01:05 UTC is 08:05 Asia/Ho_Chi_Minh (ON_TIME), but in UTC shift starts at 08:00 UTC -> ON_TIME;
        // use 08:25 UTC (15:25 VN): in UTC it is 25m LATE; in VN it would be 445m LATE
        utcLog.setPunchTimestamp(ZonedDateTime.of(targetDate, LocalTime.of(8, 25), ZoneId.of("UTC")).toInstant());
        timelineEngine.reevaluate(100L, targetDate, VN_ZONE);
        assertThat(utcLog.getStatus()).isEqualTo(AttendanceStatus.LATE);
        assertThat(utcLog.getLateMinutes()).isEqualTo(25);
    }
}
