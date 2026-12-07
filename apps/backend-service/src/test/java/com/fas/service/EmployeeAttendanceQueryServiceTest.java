package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.attendance.AttendanceCalendarDayResponse;
import com.fas.api.dto.attendance.AttendanceCalendarResponse;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.dto.response.DailyAttendanceItem;
import com.fas.api.dto.response.PersonalAttendanceResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Department;
import com.fas.data.entity.EmployeeShift;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.Shift;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CalendarDayStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.EmployeeShiftRepository;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.CriteriaQuery;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử đơn vị cho EmployeeAttendanceQueryService (SOL-BE-028, FR-BE-025, DD-BE-019, BLD-BE-033, TASK-BE-038).
 */
@ExtendWith(MockitoExtension.class)
class EmployeeAttendanceQueryServiceTest {

    @Mock
    private AttendanceLogRepository attendanceLogRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private LeaveRecordRepository leaveRecordRepository;

    @Mock
    private HolidayRepository holidayRepository;

    @Mock
    private EmployeeShiftRepository employeeShiftRepository;

    private EmployeeAttendanceQueryService queryService;
    private EmployeeAttendanceQueryService fullQueryService;

    private User sampleUser;
    private Kiosk sampleKiosk;

    @BeforeEach
    void setUp() {
        queryService = new EmployeeAttendanceQueryService(attendanceLogRepository, userRepository);
        fullQueryService = new EmployeeAttendanceQueryService(
                attendanceLogRepository, userRepository, leaveRecordRepository,
                holidayRepository, employeeShiftRepository);

        sampleUser = User.builder()
                .id(100L)
                .employeeCode("EMP001")
                .fullName("Nguyen Van A")
                .department("Engineering")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build();

        sampleKiosk = Kiosk.builder()
                .id("KIOSK-01")
                .locationName("Cổng chính")
                .secretTokenHash("hash123")
                .build();
    }

    @Nested
    @DisplayName("Tra cứu bảng công cá nhân tổng hợp (getMonthlyPersonalAttendance)")
    class MonthlyAttendanceTests {

        @Test
        @DisplayName("Tổng hợp bảng công tháng chính xác khi có nhiều lượt quẹt khác nhau")
        void getMonthlyPersonalAttendance_success() {
            when(userRepository.existsById(100L)).thenReturn(true);

            // Ngày 2026-10-01: Đúng giờ (In 08:00, Out 17:00)
            Instant day1In = ZonedDateTime.of(2026, 10, 1, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            Instant day1Out = ZonedDateTime.of(2026, 10, 1, 17, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            AttendanceLog log1 = AttendanceLog.builder()
                    .id(1L).user(sampleUser).punchTimestamp(day1In).punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.FACE_MATCH).status(AttendanceStatus.ON_TIME).lateMinutes(0).build();
            AttendanceLog log2 = AttendanceLog.builder()
                    .id(2L).user(sampleUser).punchTimestamp(day1Out).punchType(PunchType.CHECK_OUT)
                    .verificationMethod(VerificationMethod.FACE_MATCH).status(AttendanceStatus.ON_TIME).lateMinutes(0).build();

            // Ngày 2026-10-02: Đi trễ (In 08:35, Out 17:30, late 35m)
            Instant day2In = ZonedDateTime.of(2026, 10, 2, 8, 35, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            Instant day2Out = ZonedDateTime.of(2026, 10, 2, 17, 30, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            AttendanceLog log3 = AttendanceLog.builder()
                    .id(3L).user(sampleUser).punchTimestamp(day2In).punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.FALLBACK_PIN).status(AttendanceStatus.LATE).lateMinutes(35).build();
            AttendanceLog log4 = AttendanceLog.builder()
                    .id(4L).user(sampleUser).punchTimestamp(day2Out).punchType(PunchType.CHECK_OUT)
                    .verificationMethod(VerificationMethod.FACE_MATCH).status(AttendanceStatus.ON_TIME).lateMinutes(0).build();

            // Ngày 2026-10-03: Về sớm (In 08:00, Out 15:00)
            Instant day3In = ZonedDateTime.of(2026, 10, 3, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            Instant day3Out = ZonedDateTime.of(2026, 10, 3, 15, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            AttendanceLog log5 = AttendanceLog.builder()
                    .id(5L).user(sampleUser).punchTimestamp(day3In).punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.FACE_MATCH).status(AttendanceStatus.ON_TIME).lateMinutes(0).build();
            AttendanceLog log6 = AttendanceLog.builder()
                    .id(6L).user(sampleUser).punchTimestamp(day3Out).punchType(PunchType.CHECK_OUT)
                    .verificationMethod(VerificationMethod.FACE_MATCH).status(AttendanceStatus.EARLY_LEAVE).lateMinutes(0).build();

            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(Instant.class), any(Instant.class), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(log1, log2, log3, log4, log5, log6)));

            PersonalAttendanceResponse response = queryService.getMonthlyPersonalAttendance(100L, 2026, 10);

            assertThat(response).isNotNull();
            assertThat(response.year()).isEqualTo(2026);
            assertThat(response.month()).isEqualTo(10);
            assertThat(response.totalWorkDays()).isEqualTo(3);
            assertThat(response.totalOnTimeDays()).isEqualTo(1);
            assertThat(response.totalLateDays()).isEqualTo(1);
            assertThat(response.records()).hasSize(3);

            // Kiểm tra chi tiết ngày 2
            DailyAttendanceItem day2Item = response.records().stream()
                    .filter(r -> r.date().equals(LocalDate.of(2026, 10, 2)))
                    .findFirst()
                    .orElseThrow();
            assertThat(day2Item.status()).isEqualTo(AttendanceStatus.LATE);
            assertThat(day2Item.lateMinutes()).isEqualTo(35);
            assertThat(day2Item.checkInTime()).isEqualTo(LocalTime.of(8, 35));
            assertThat(day2Item.checkOutTime()).isEqualTo(LocalTime.of(17, 30));
        }

        @Test
        @DisplayName("Ném lỗi khi nhân viên không tồn tại")
        void getMonthlyPersonalAttendance_userNotFound_throwsException() {
            when(userRepository.existsById(999L)).thenReturn(false);

            assertThatThrownBy(() -> queryService.getMonthlyPersonalAttendance(999L, 2026, 10))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));
        }

        @Test
        @DisplayName("Ném lỗi khi tháng hoặc năm không hợp lệ")
        void getMonthlyPersonalAttendance_invalidMonthYear_throwsException() {
            assertThatThrownBy(() -> queryService.getMonthlyPersonalAttendance(100L, 1999, 10))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            assertThatThrownBy(() -> queryService.getMonthlyPersonalAttendance(100L, 2026, 13))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            assertThatThrownBy(() -> queryService.getMonthlyPersonalAttendance(100L, 2101, 5))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            assertThatThrownBy(() -> queryService.getMonthlyPersonalAttendance(100L, 2026, 0))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));
        }

        @Test
        @DisplayName("Fallback checkInTime khi chỉ có CHECK_OUT và phân loại ANOMALOUS")
        void getMonthlyPersonalAttendance_checkOutOnlyAndAnomalous_mapsCorrectly() {
            when(userRepository.existsById(100L)).thenReturn(true);

            Instant outOnly = ZonedDateTime.of(2026, 10, 4, 17, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            AttendanceLog log = AttendanceLog.builder()
                    .id(10L).user(sampleUser).punchTimestamp(outOnly).punchType(PunchType.CHECK_OUT)
                    .status(AttendanceStatus.ANOMALOUS).lateMinutes(null).build();

            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                    eq(100L), any(Instant.class), any(Instant.class), any(Pageable.class)))
                    .thenReturn(new PageImpl<>(List.of(log)));

            PersonalAttendanceResponse response = queryService.getMonthlyPersonalAttendance(100L, 2026, 10);

            assertThat(response.records()).hasSize(1);
            DailyAttendanceItem item = response.records().get(0);
            assertThat(item.checkInTime()).isEqualTo(LocalTime.of(17, 0));
            assertThat(item.checkOutTime()).isEqualTo(LocalTime.of(17, 0));
            assertThat(item.status()).isEqualTo(AttendanceStatus.ANOMALOUS);
        }
    }

    @Nested
    @DisplayName("Tra cứu danh sách lượt chấm công phân trang (getPersonalAttendanceLogs)")
    class AttendanceLogsTests {

        @Test
        @DisplayName("Tra cứu có lọc theo tháng và phân trang")
        void getPersonalAttendanceLogs_filteredByMonth_success() {
            when(userRepository.existsById(100L)).thenReturn(true);

            Instant punchTime = ZonedDateTime.of(2026, 10, 1, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant();
            AttendanceLog log = AttendanceLog.builder()
                    .id(1L)
                    .user(sampleUser)
                    .punchTimestamp(punchTime)
                    .punchType(PunchType.CHECK_IN)
                    .verificationMethod(VerificationMethod.FACE_MATCH)
                    .status(AttendanceStatus.ON_TIME)
                    .kiosk(sampleKiosk)
                    .build();

            Pageable pageable = PageRequest.of(0, 10);
            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(eq(100L), any(Instant.class), any(Instant.class), eq(pageable)))
                    .thenReturn(new PageImpl<>(List.of(log), pageable, 1));

            Page<AttendanceLogItem> page = queryService.getPersonalAttendanceLogs(100L, 2026, 10, pageable);

            assertThat(page.getTotalElements()).isEqualTo(1);
            AttendanceLogItem item = page.getContent().get(0);
            assertThat(item.recordId()).isEqualTo(1L);
            assertThat(item.employeeId()).isEqualTo(100L);
            assertThat(item.employeeCode()).isEqualTo("EMP001");
            assertThat(item.department()).isEqualTo("Engineering");
            assertThat(item.kioskId()).isEqualTo("KIOSK-01");
        }

        @Test
        @DisplayName("Tra cứu theo year/month null trả về tất cả bản ghi phân trang")
        void getPersonalAttendanceLogs_nullYearMonth_queriesAllByUser() {
            when(userRepository.existsById(100L)).thenReturn(true);
            Pageable pageable = PageRequest.of(0, 10);
            when(attendanceLogRepository.findByUserId(100L, pageable))
                    .thenReturn(new PageImpl<>(List.of(), pageable, 0));

            Page<AttendanceLogItem> page = queryService.getPersonalAttendanceLogs(100L, null, (Integer) null, pageable);

            assertThat(page.getContent()).isEmpty();
            verify(attendanceLogRepository).findByUserId(100L, pageable);
        }

        @Test
        @DisplayName("Tra cứu theo khoảng ngày fromDate/toDate (cả hai, null, một đầu, và lỗi validation)")
        @SuppressWarnings({"unchecked", "rawtypes"})
        void getPersonalAttendanceLogs_dateRangeVariants_handledCorrectly() {
            Pageable pageable = PageRequest.of(0, 10);
            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> queryService.getPersonalAttendanceLogs(999L, LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 5), pageable))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            Site site = Site.builder().id(10L).siteCode("BKK").siteName("Bangkok").timezone("Asia/Bangkok").build();
            Department dept = Department.builder().id(20L).departmentCode("ENG").departmentName("Eng").build();
            User siteUser = User.builder().id(100L).employeeCode("EMP001").fullName("Nguyen Van A")
                    .department("Engineering").site(site).departmentRef(dept).build();
            when(userRepository.findById(100L)).thenReturn(Optional.of(siteUser));

            // fromDate > toDate -> VALIDATION_FAILED
            assertThatThrownBy(() -> queryService.getPersonalAttendanceLogs(
                    100L, LocalDate.of(2026, 10, 10), LocalDate.of(2026, 10, 1), pageable))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            // Both fromDate and toDate present
            AttendanceLog logWithZone = AttendanceLog.builder()
                    .id(11L).user(siteUser)
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 5, 8, 0, 0, 0, ZoneId.of("Asia/Bangkok")).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME)
                    .captureSource(CaptureSource.KIOSK_FACE).siteTimezone("Invalid/Zone")
                    .workDate(LocalDate.of(2026, 10, 5)).overtimeMinutes(15).lateMinutes(0).isOfflineSync(true)
                    .build();
            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                    eq(100L), any(Instant.class), any(Instant.class), eq(pageable)))
                    .thenReturn(new PageImpl<>(List.of(logWithZone), pageable, 1));

            Page<AttendanceLogItem> ranged = queryService.getPersonalAttendanceLogs(
                    100L, LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31), pageable);
            assertThat(ranged.getContent()).hasSize(1);
            AttendanceLogItem rangedItem = ranged.getContent().get(0);
            assertThat(rangedItem.siteId()).isEqualTo(10L);
            assertThat(rangedItem.departmentId()).isEqualTo(20L);
            assertThat(rangedItem.siteTimezone()).isEqualTo("Asia/Bangkok");
            assertThat(rangedItem.isOfflineSync()).isTrue();

            // Both fromDate and toDate null -> findByUserId with invalid user site timezone fallback
            site.setTimezone("Bad/Timezone");
            when(attendanceLogRepository.findByUserId(100L, pageable))
                    .thenReturn(new PageImpl<>(List.of(logWithZone), pageable, 1));
            Page<AttendanceLogItem> allLogs = queryService.getPersonalAttendanceLogs(
                    100L, (LocalDate) null, (LocalDate) null, pageable);
            assertThat(allLogs.getContent()).hasSize(1);
            assertThat(allLogs.getContent().get(0).siteTimezone()).isEqualTo(TimeConstants.VIETNAM_ZONE.getId());

            // Only fromDate != null and only toDate != null -> Specification branch + invoke toPredicate
            ArgumentCaptor<Specification<AttendanceLog>> specCaptor = ArgumentCaptor.forClass(Specification.class);
            when(attendanceLogRepository.findAll(any(Specification.class), eq(pageable)))
                    .thenReturn(new PageImpl<>(List.of(), pageable, 0));

            queryService.getPersonalAttendanceLogs(100L, LocalDate.of(2026, 10, 1), null, pageable);
            queryService.getPersonalAttendanceLogs(100L, null, LocalDate.of(2026, 10, 31), pageable);
            verify(attendanceLogRepository, org.mockito.Mockito.times(2)).findAll(specCaptor.capture(), eq(pageable));

            Root root = mock(Root.class);
            CriteriaQuery cq = mock(CriteriaQuery.class);
            CriteriaBuilder cb = mock(CriteriaBuilder.class, org.mockito.Mockito.withSettings().strictness(org.mockito.quality.Strictness.LENIENT));
            Path path = mock(Path.class);
            Predicate pred = mock(Predicate.class);
            when(root.get(any(String.class))).thenReturn(path);
            when(path.get(any(String.class))).thenReturn(path);
            when(cb.equal(any(), (Object) any())).thenReturn(pred);
            when(cb.isNull(any())).thenReturn(pred);
            when(cb.greaterThanOrEqualTo(any(), any(Comparable.class))).thenReturn(pred);
            when(cb.lessThanOrEqualTo(any(), any(Comparable.class))).thenReturn(pred);
            when(cb.and(any(), any())).thenReturn(pred);
            when(cb.and(any(Predicate[].class))).thenReturn(pred);
            when(cb.or(any(), any())).thenReturn(pred);

            for (Specification<AttendanceLog> spec : specCaptor.getAllValues()) {
                assertThat(spec.toPredicate(root, cq, cb)).isNotNull();
            }
        }
    }

    @Nested
    @DisplayName("Lịch chấm công tháng (getMonthlyAttendanceCalendar)")
    class MonthlyCalendarTests {

        @Test
        @DisplayName("Tổng hợp lịch tháng đầy đủ: ON_LEAVE, HOLIDAY, REST_DAY, ABSENT và đủ các trạng thái quẹt")
        void getMonthlyAttendanceCalendar_fullStatusesAndPrecedence_returnsAllDays() {
            Site site = Site.builder().id(5L).siteCode("HN").siteName("Ha Noi").timezone("Asia/Ho_Chi_Minh").build();
            User siteUser = User.builder().id(100L).employeeCode("EMP001").fullName("Nguyen Van A").site(site).build();

            when(userRepository.findById(100L)).thenReturn(Optional.of(siteUser));

            // Outside month (Sep 30) - filtered out
            AttendanceLog outsideLog = AttendanceLog.builder()
                    .id(1L).user(siteUser).workDate(LocalDate.of(2026, 9, 30))
                    .punchTimestamp(ZonedDateTime.of(2026, 9, 30, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();

            // Day 1 (Thu): INCOMPLETE
            AttendanceLog d1 = AttendanceLog.builder()
                    .id(2L).user(siteUser).workDate(LocalDate.of(2026, 10, 1))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 1, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.INCOMPLETE).lateMinutes(0).overtimeMinutes(0).build();

            // Day 2 (Fri): ANOMALOUS + LATE -> ANOMALOUS wins
            AttendanceLog d2a = AttendanceLog.builder()
                    .id(3L).user(siteUser).workDate(LocalDate.of(2026, 10, 2))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 2, 8, 20, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.LATE).lateMinutes(20).build();
            AttendanceLog d2b = AttendanceLog.builder()
                    .id(4L).user(siteUser).workDate(LocalDate.of(2026, 10, 2))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 2, 12, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_OUT).status(AttendanceStatus.ANOMALOUS).build();

            // Day 5 (Mon): LATE
            AttendanceLog d5 = AttendanceLog.builder()
                    .id(5L).user(siteUser).workDate(LocalDate.of(2026, 10, 5))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 5, 8, 30, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.LATE).lateMinutes(30).build();

            // Day 6 (Tue): EARLY_LEAVE
            AttendanceLog d6a = AttendanceLog.builder()
                    .id(6L).user(siteUser).workDate(LocalDate.of(2026, 10, 6))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 6, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();
            AttendanceLog d6b = AttendanceLog.builder()
                    .id(7L).user(siteUser).workDate(LocalDate.of(2026, 10, 6))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 6, 16, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_OUT).status(AttendanceStatus.EARLY_LEAVE).build();

            // Day 7 (Wed): OVERTIME
            AttendanceLog d7a = AttendanceLog.builder()
                    .id(8L).user(siteUser).workDate(LocalDate.of(2026, 10, 7))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 7, 8, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();
            AttendanceLog d7b = AttendanceLog.builder()
                    .id(9L).user(siteUser).workDate(LocalDate.of(2026, 10, 7))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 7, 18, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_OUT).status(AttendanceStatus.OVERTIME).overtimeMinutes(60).build();

            // Day 8 (Thu): ON_TIME
            AttendanceLog d8a = AttendanceLog.builder()
                    .id(10L).user(siteUser).workDate(LocalDate.of(2026, 10, 8))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 8, 7, 55, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_IN).status(AttendanceStatus.ON_TIME).build();
            AttendanceLog d8b = AttendanceLog.builder()
                    .id(11L).user(siteUser).workDate(LocalDate.of(2026, 10, 8))
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 8, 17, 5, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_OUT).status(AttendanceStatus.ON_TIME).build();

            // Day 9 (Fri): CHECK_OUT only (workDate == null, null minutes) -> checkInAt fallback + punch on Holiday/Leave
            AttendanceLog d9 = AttendanceLog.builder()
                    .id(12L).user(siteUser).workDate(null).siteTimezone("Asia/Ho_Chi_Minh")
                    .punchTimestamp(ZonedDateTime.of(2026, 10, 9, 17, 0, 0, 0, TimeConstants.VIETNAM_ZONE).toInstant())
                    .punchType(PunchType.CHECK_OUT).status(AttendanceStatus.ON_TIME).build();

            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                    eq(100L), any(Instant.class), any(Instant.class), eq(Pageable.unpaged())))
                    .thenReturn(new PageImpl<>(List.of(outsideLog, d1, d2a, d2b, d5, d6a, d6b, d7a, d7b, d8a, d8b, d9)));

            // Leaves: Day 9 (overlapping punch), Day 12, Day 13 (overlapping holiday)
            LeaveRecord leave1 = LeaveRecord.builder()
                    .id(1L).user(siteUser).leaveType("ANNUAL")
                    .startDate(LocalDate.of(2026, 10, 9)).endDate(LocalDate.of(2026, 10, 9))
                    .status(LeaveStatus.ACTIVE).build();
            LeaveRecord leave2 = LeaveRecord.builder()
                    .id(2L).user(siteUser).leaveType("SICK")
                    .startDate(LocalDate.of(2026, 10, 12)).endDate(LocalDate.of(2026, 10, 13))
                    .status(LeaveStatus.ACTIVE).build();
            when(leaveRecordRepository.findOverlappingLeaves(
                    eq(100L), eq(LeaveStatus.ACTIVE), eq(LocalDate.of(2026, 10, 1)), eq(LocalDate.of(2026, 10, 31))))
                    .thenReturn(List.of(leave1, leave2));

            // Holidays: Day 9 (with punch), Day 13 (with leave), Day 14 (pure holiday)
            Holiday h9 = Holiday.builder().id(1L).holidayDate(LocalDate.of(2026, 10, 9)).name("Holiday 9").build();
            Holiday h13 = Holiday.builder().id(2L).holidayDate(LocalDate.of(2026, 10, 13)).name("Holiday 13").build();
            Holiday h14 = Holiday.builder().id(3L).holidayDate(LocalDate.of(2026, 10, 14)).name("Company Day").build();
            when(holidayRepository.findActiveForSiteInRange(
                    eq(5L), eq(LocalDate.of(2026, 10, 1)), eq(LocalDate.of(2026, 10, 31))))
                    .thenReturn(List.of(h9, h13, h14));

            Shift activeShift = Shift.builder().id(1L).isActive(true).workingDays("MON, TUE, WED, THU, FRI").build();
            Shift inactiveShift = Shift.builder().id(2L).isActive(false).workingDays("MON").build();
            EmployeeShift esActive = EmployeeShift.builder().id(1L).user(siteUser).shift(activeShift)
                    .effectiveFrom(LocalDate.of(2026, 1, 1)).effectiveTo(null).build();
            EmployeeShift esInactive = EmployeeShift.builder().id(2L).user(siteUser).shift(inactiveShift)
                    .effectiveFrom(LocalDate.of(2026, 1, 1)).effectiveTo(LocalDate.of(2026, 12, 31)).build();
            EmployeeShift esFuture = EmployeeShift.builder().id(3L).user(siteUser).shift(activeShift)
                    .effectiveFrom(LocalDate.of(2027, 1, 1)).build();
            when(employeeShiftRepository.findByUserId(100L)).thenReturn(List.of(esInactive, esFuture, esActive));

            AttendanceCalendarResponse calendar = fullQueryService.getMonthlyAttendanceCalendar(100L, 2026, 10);

            assertThat(calendar.year()).isEqualTo(2026);
            assertThat(calendar.month()).isEqualTo(10);
            assertThat(calendar.days()).hasSize(31);

            AttendanceCalendarDayResponse day1 = calendar.days().get(0);
            assertThat(day1.dayStatus()).isEqualTo(CalendarDayStatus.INCOMPLETE);
            assertThat(calendar.days().get(1).dayStatus()).isEqualTo(CalendarDayStatus.ANOMALOUS);
            assertThat(calendar.days().get(4).dayStatus()).isEqualTo(CalendarDayStatus.LATE);
            assertThat(calendar.days().get(5).dayStatus()).isEqualTo(CalendarDayStatus.EARLY_LEAVE);
            assertThat(calendar.days().get(6).dayStatus()).isEqualTo(CalendarDayStatus.OVERTIME);
            assertThat(calendar.days().get(7).dayStatus()).isEqualTo(CalendarDayStatus.ON_TIME);

            AttendanceCalendarDayResponse day9 = calendar.days().get(8);
            assertThat(day9.checkInAt()).isNotNull();
            assertThat(day9.checkOutAt()).isNotNull();
            assertThat(day9.holidayName()).isEqualTo("Holiday 9");
            assertThat(day9.leaveType()).isEqualTo("ANNUAL");

            // Day 10 (Sat) -> REST_DAY
            assertThat(calendar.days().get(9).dayStatus()).isEqualTo(CalendarDayStatus.REST_DAY);
            // Day 12 (Mon) -> ON_LEAVE without holiday
            assertThat(calendar.days().get(11).dayStatus()).isEqualTo(CalendarDayStatus.ON_LEAVE);
            assertThat(calendar.days().get(11).holidayName()).isNull();
            // Day 13 (Tue) -> ON_LEAVE takes precedence over HOLIDAY
            assertThat(calendar.days().get(12).dayStatus()).isEqualTo(CalendarDayStatus.ON_LEAVE);
            assertThat(calendar.days().get(12).holidayName()).isEqualTo("Holiday 13");
            // Day 14 (Wed) -> HOLIDAY
            assertThat(calendar.days().get(13).dayStatus()).isEqualTo(CalendarDayStatus.HOLIDAY);
            assertThat(calendar.days().get(13).holidayName()).isEqualTo("Company Day");
            // Day 15 (Thu) -> ABSENT
            assertThat(calendar.days().get(14).dayStatus()).isEqualTo(CalendarDayStatus.ABSENT);
        }

        @Test
        @DisplayName("Lịch tháng với user không có site và constructor 2-tham-số mặc định MON-FRI")
        void getMonthlyAttendanceCalendar_noSiteAndNullOptionalRepos_handledCleanly() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> fullQueryService.getMonthlyAttendanceCalendar(999L, 2026, 10))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND));

            when(userRepository.findById(100L)).thenReturn(Optional.of(sampleUser));
            when(attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                    eq(100L), any(Instant.class), any(Instant.class), eq(Pageable.unpaged())))
                    .thenReturn(new PageImpl<>(List.of()));
            when(leaveRecordRepository.findOverlappingLeaves(any(), any(), any(), any())).thenReturn(List.of());
            when(holidayRepository.findByHolidayDateBetweenAndIsActiveTrue(any(), any())).thenReturn(List.of());
            when(employeeShiftRepository.findByUserId(100L)).thenReturn(List.of());

            AttendanceCalendarResponse noSiteCal = fullQueryService.getMonthlyAttendanceCalendar(100L, 2026, 11);
            assertThat(noSiteCal.days()).hasSize(30);
            // 2026-11-01 is Sunday -> REST_DAY; 2026-11-02 is Monday -> ABSENT
            assertThat(noSiteCal.days().get(0).dayStatus()).isEqualTo(CalendarDayStatus.REST_DAY);
            assertThat(noSiteCal.days().get(1).dayStatus()).isEqualTo(CalendarDayStatus.ABSENT);

            // Also verify 2-arg constructor with null optional repositories
            AttendanceCalendarResponse minimalCal = queryService.getMonthlyAttendanceCalendar(100L, 2026, 11);
            assertThat(minimalCal.days()).hasSize(30);
        }
    }

    @Nested
    @DisplayName("Bảo mật chống truy cập chéo (assertCanAccess)")
    class AccessControlTests {

        @Test
        @DisplayName("Chặn truy cập khi ID người gọi khác với ID người cần tra cứu")
        void assertCanAccess_crossAccess_throwsAccessDenied() {
            assertThatThrownBy(() -> queryService.assertCanAccess(100L, 200L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(e -> assertThat(((ApiException) e).getErrorCode()).isEqualTo(ApiErrorCode.ACCESS_DENIED));
        }

        @Test
        @DisplayName("Cho phép khi ID người gọi khớp với ID cần tra cứu hoặc callerUserId null")
        void assertCanAccess_sameUserOrNull_passes() {
            assertThatCode(() -> queryService.assertCanAccess(100L, 100L)).doesNotThrowAnyException();
            assertThatCode(() -> queryService.assertCanAccess(null, 100L)).doesNotThrowAnyException();
        }
    }
}
