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
import com.fas.data.entity.EmployeeShift;
import com.fas.data.entity.Holiday;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CalendarDayStatus;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.EmployeeShiftRepository;
import com.fas.data.repository.HolidayRepository;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.UserRepository;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Self-service employee attendance query and monthly calendar evaluation service (ADR-0006, ADR-0007).
 */
@Slf4j
@Service
public class EmployeeAttendanceQueryService {

    private static final Set<String> DEFAULT_WORKING_DAYS = Set.of("MON", "TUE", "WED", "THU", "FRI");

    private final AttendanceLogRepository attendanceLogRepository;
    private final UserRepository userRepository;
    private final LeaveRecordRepository leaveRecordRepository;
    private final HolidayRepository holidayRepository;
    private final EmployeeShiftRepository employeeShiftRepository;

    @Autowired
    public EmployeeAttendanceQueryService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository,
            LeaveRecordRepository leaveRecordRepository,
            HolidayRepository holidayRepository,
            EmployeeShiftRepository employeeShiftRepository) {
        this.attendanceLogRepository = attendanceLogRepository;
        this.userRepository = userRepository;
        this.leaveRecordRepository = leaveRecordRepository;
        this.holidayRepository = holidayRepository;
        this.employeeShiftRepository = employeeShiftRepository;
    }

    public EmployeeAttendanceQueryService(
            AttendanceLogRepository attendanceLogRepository,
            UserRepository userRepository) {
        this(attendanceLogRepository, userRepository, null, null, null);
    }

    /**
     * Queries paginated personal attendance logs optionally filtered by {@code fromDate}/{@code toDate}.
     */
    @Transactional(readOnly = true)
    public Page<AttendanceLogItem> getPersonalAttendanceLogs(
            Long userId,
            LocalDate fromDate,
            LocalDate toDate,
            Pageable pageable) {
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + userId));
        ZoneId userZone = resolveUserZone(user);

        if (fromDate != null && toDate != null) {
            if (fromDate.isAfter(toDate)) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                        "fromDate không được lớn hơn toDate");
            }
            Instant startInstant = fromDate.atStartOfDay(userZone).toInstant();
            Instant endInstant = toDate.atTime(23, 59, 59, 999_999_999).atZone(userZone).toInstant();
            return attendanceLogRepository
                    .findByUserIdAndPunchTimestampBetween(userId, startInstant, endInstant, pageable)
                    .map(logEntry -> mapToItem(logEntry, userZone));
        }

        if (fromDate == null && toDate == null) {
            return attendanceLogRepository.findByUserId(userId, pageable)
                    .map(logEntry -> mapToItem(logEntry, userZone));
        }

        Specification<AttendanceLog> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("user").get("id"), userId));
            if (fromDate != null) {
                Instant startInstant = fromDate.atStartOfDay(userZone).toInstant();
                predicates.add(cb.or(
                        cb.greaterThanOrEqualTo(root.get("workDate"), fromDate),
                        cb.and(cb.isNull(root.get("workDate")),
                                cb.greaterThanOrEqualTo(root.get("punchTimestamp"), startInstant))));
            }
            if (toDate != null) {
                Instant endInstant = toDate.atTime(23, 59, 59, 999_999_999).atZone(userZone).toInstant();
                predicates.add(cb.or(
                        cb.lessThanOrEqualTo(root.get("workDate"), toDate),
                        cb.and(cb.isNull(root.get("workDate")),
                                cb.lessThanOrEqualTo(root.get("punchTimestamp"), endInstant))));
            }
            return cb.and(predicates.toArray(new Predicate[0]));
        };
        return attendanceLogRepository.findAll(spec, pageable)
                .map(logEntry -> mapToItem(logEntry, userZone));
    }

    /**
     * Queries paginated personal attendance logs optionally filtered by year/month.
     */
    @Transactional(readOnly = true)
    public Page<AttendanceLogItem> getPersonalAttendanceLogs(
            Long userId, Integer year, Integer month, Pageable pageable) {
        ensureUserExists(userId);

        Page<AttendanceLog> page;
        if (year != null && month != null) {
            validateYearMonth(year, month);
            YearMonth ym = YearMonth.of(year, month);
            Instant startInstant = ym.atDay(1).atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();
            Instant endInstant = ym.atEndOfMonth().atTime(23, 59, 59, 999_999_999)
                    .atZone(TimeConstants.VIETNAM_ZONE).toInstant();
            page = attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                    userId, startInstant, endInstant, pageable);
        } else {
            page = attendanceLogRepository.findByUserId(userId, pageable);
        }

        return page.map(logEntry -> mapToItem(logEntry, TimeConstants.VIETNAM_ZONE));
    }

    /**
     * Builds the monthly attendance calendar with precedence:
     * {@code ON_LEAVE -> HOLIDAY -> REST_DAY -> ABSENT} for days without punches.
     */
    @Transactional(readOnly = true)
    public AttendanceCalendarResponse getMonthlyAttendanceCalendar(Long userId, int year, int month) {
        validateYearMonth(year, month);
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + userId));
        ZoneId userZone = resolveUserZone(user);

        YearMonth ym = YearMonth.of(year, month);
        LocalDate firstDay = ym.atDay(1);
        LocalDate lastDay = ym.atEndOfMonth();

        Instant queryStart = firstDay.minusDays(1).atStartOfDay(userZone).toInstant();
        Instant queryEnd = lastDay.plusDays(1).atTime(23, 59, 59, 999_999_999).atZone(userZone).toInstant();
        List<AttendanceLog> rawLogs = attendanceLogRepository
                .findByUserIdAndPunchTimestampBetween(userId, queryStart, queryEnd, Pageable.unpaged())
                .getContent();

        Map<LocalDate, List<AttendanceLog>> logsByDate = new HashMap<>();
        for (AttendanceLog item : rawLogs) {
            LocalDate workDate = resolveWorkDate(item, userZone);
            if (!workDate.isBefore(firstDay) && !workDate.isAfter(lastDay)) {
                logsByDate.computeIfAbsent(workDate, ignored -> new ArrayList<>()).add(item);
            }
        }

        List<LeaveRecord> leaves = leaveRecordRepository != null
                ? leaveRecordRepository.findOverlappingLeaves(userId, LeaveStatus.ACTIVE, firstDay, lastDay)
                : List.of();

        List<Holiday> holidays = List.of();
        if (holidayRepository != null) {
            holidays = user.getSite() != null
                    ? holidayRepository.findActiveForSiteInRange(user.getSite().getId(), firstDay, lastDay)
                    : holidayRepository.findByHolidayDateBetweenAndIsActiveTrue(firstDay, lastDay);
        }
        Map<LocalDate, Holiday> holidayByDate = new HashMap<>();
        for (Holiday holiday : holidays) {
            holidayByDate.putIfAbsent(holiday.getHolidayDate(), holiday);
        }

        List<EmployeeShift> shifts = employeeShiftRepository != null
                ? employeeShiftRepository.findByUserId(userId)
                : List.of();

        List<AttendanceCalendarDayResponse> days = new ArrayList<>(ym.lengthOfMonth());
        for (int dayOfMonth = 1; dayOfMonth <= ym.lengthOfMonth(); dayOfMonth++) {
            LocalDate date = ym.atDay(dayOfMonth);
            LeaveRecord leave = findLeaveForDate(leaves, date);
            Holiday holiday = holidayByDate.get(date);
            List<AttendanceLog> dayLogs = logsByDate.getOrDefault(date, List.of());

            if (!dayLogs.isEmpty()) {
                dayLogs.sort(Comparator.comparing(AttendanceLog::getPunchTimestamp)
                        .thenComparing(AttendanceLog::getId, Comparator.nullsLast(Comparator.naturalOrder())));

                OffsetDateTime checkInAt = null;
                OffsetDateTime checkOutAt = null;
                int lateMinutes = 0;
                int overtimeMinutes = 0;

                for (AttendanceLog l : dayLogs) {
                    ZoneId logZone = resolveLogZone(l, userZone);
                    if (l.getPunchType() == PunchType.CHECK_IN && checkInAt == null) {
                        checkInAt = l.getPunchTimestamp().atZone(logZone).toOffsetDateTime();
                    } else if (l.getPunchType() == PunchType.CHECK_OUT) {
                        checkOutAt = l.getPunchTimestamp().atZone(logZone).toOffsetDateTime();
                    }
                    lateMinutes += l.getLateMinutes() != null ? l.getLateMinutes() : 0;
                    overtimeMinutes += l.getOvertimeMinutes() != null ? l.getOvertimeMinutes() : 0;
                }
                if (checkInAt == null) {
                    AttendanceLog first = dayLogs.get(0);
                    checkInAt = first.getPunchTimestamp().atZone(resolveLogZone(first, userZone)).toOffsetDateTime();
                }

                days.add(new AttendanceCalendarDayResponse(
                        date,
                        mapDayStatus(dayLogs),
                        checkInAt,
                        checkOutAt,
                        lateMinutes,
                        overtimeMinutes,
                        holiday != null ? holiday.getName() : null,
                        leave != null ? leave.getLeaveType() : null
                ));
            } else if (leave != null) {
                days.add(new AttendanceCalendarDayResponse(
                        date, CalendarDayStatus.ON_LEAVE, null, null, 0, 0,
                        holiday != null ? holiday.getName() : null, leave.getLeaveType()));
            } else if (holiday != null) {
                days.add(new AttendanceCalendarDayResponse(
                        date, CalendarDayStatus.HOLIDAY, null, null, 0, 0,
                        holiday.getName(), null));
            } else if (isRestDay(date, shifts)) {
                days.add(new AttendanceCalendarDayResponse(
                        date, CalendarDayStatus.REST_DAY, null, null, 0, 0, null, null));
            } else {
                days.add(new AttendanceCalendarDayResponse(
                        date, CalendarDayStatus.ABSENT, null, null, 0, 0, null, null));
            }
        }

        return new AttendanceCalendarResponse(year, month, days);
    }

    /**
     * Legacy monthly personal summary method retained for internal callers and existing tests.
     */
    @Transactional(readOnly = true)
    public PersonalAttendanceResponse getMonthlyPersonalAttendance(Long userId, int year, int month) {
        validateYearMonth(year, month);
        ensureUserExists(userId);

        YearMonth ym = YearMonth.of(year, month);
        Instant startInstant = ym.atDay(1).atStartOfDay(TimeConstants.VIETNAM_ZONE).toInstant();
        Instant endInstant = ym.atEndOfMonth().atTime(23, 59, 59, 999_999_999)
                .atZone(TimeConstants.VIETNAM_ZONE).toInstant();

        Page<AttendanceLog> logsPage = attendanceLogRepository.findByUserIdAndPunchTimestampBetween(
                userId, startInstant, endInstant, Pageable.unpaged());
        List<AttendanceLog> logs = logsPage.getContent();

        Map<LocalDate, List<AttendanceLog>> logsByDate = logs.stream()
                .collect(Collectors.groupingBy(l -> resolveWorkDate(l, TimeConstants.VIETNAM_ZONE)));

        List<DailyAttendanceItem> dailyItems = new ArrayList<>();
        int totalOnTimeDays = 0;
        int totalLateDays = 0;

        for (Map.Entry<LocalDate, List<AttendanceLog>> entry : logsByDate.entrySet()) {
            LocalDate date = entry.getKey();
            List<AttendanceLog> dayLogs = entry.getValue();
            dayLogs.sort(Comparator.comparing(AttendanceLog::getPunchTimestamp));

            LocalTime checkInTime = null;
            LocalTime checkOutTime = null;
            Long checkInLogId = null;
            Long checkOutLogId = null;
            int totalLateMinutes = 0;

            for (AttendanceLog l : dayLogs) {
                ZoneId logZone = resolveLogZone(l, TimeConstants.VIETNAM_ZONE);
                if (l.getPunchType() == PunchType.CHECK_IN && checkInTime == null) {
                    checkInTime = l.getPunchTimestamp().atZone(logZone).toLocalTime();
                    checkInLogId = l.getId();
                } else if (l.getPunchType() == PunchType.CHECK_OUT) {
                    checkOutTime = l.getPunchTimestamp().atZone(logZone).toLocalTime();
                    checkOutLogId = l.getId();
                }
                if (l.getLateMinutes() != null) {
                    totalLateMinutes += l.getLateMinutes();
                }
            }

            if (checkInTime == null && !dayLogs.isEmpty()) {
                AttendanceLog first = dayLogs.get(0);
                checkInTime = first.getPunchTimestamp()
                        .atZone(resolveLogZone(first, TimeConstants.VIETNAM_ZONE)).toLocalTime();
                checkInLogId = first.getId();
            }

            AttendanceStatus dayStatus = evaluateDayStatus(dayLogs);
            if (dayStatus == AttendanceStatus.ON_TIME) {
                totalOnTimeDays++;
            } else if (dayStatus == AttendanceStatus.LATE) {
                totalLateDays++;
            }

            dailyItems.add(new DailyAttendanceItem(
                    date, checkInTime, checkOutTime, dayStatus, totalLateMinutes, checkInLogId, checkOutLogId));
        }

        dailyItems.sort(Comparator.comparing(DailyAttendanceItem::date));
        return new PersonalAttendanceResponse(
                month, year, dailyItems.size(), totalOnTimeDays, totalLateDays, dailyItems);
    }

    /**
     * Checks cross-user access boundary.
     */
    public void assertCanAccess(Long callerUserId, Long targetUserId) {
        if (callerUserId != null && !callerUserId.equals(targetUserId)) {
            throw new ApiException(ApiErrorCode.ACCESS_DENIED,
                    "Không được phép truy cập dữ liệu chấm công của nhân viên khác");
        }
    }

    private LeaveRecord findLeaveForDate(List<LeaveRecord> leaves, LocalDate date) {
        for (LeaveRecord lr : leaves) {
            if (!date.isBefore(lr.getStartDate()) && !date.isAfter(lr.getEndDate())) {
                return lr;
            }
        }
        return null;
    }

    private boolean isRestDay(LocalDate date, List<EmployeeShift> shifts) {
        Shift activeShift = shifts.stream()
                .filter(es -> es.getShift() != null && Boolean.TRUE.equals(es.getShift().getIsActive()))
                .filter(es -> !es.getEffectiveFrom().isAfter(date)
                        && (es.getEffectiveTo() == null || !es.getEffectiveTo().isBefore(date)))
                .max(Comparator.comparing(EmployeeShift::getEffectiveFrom)
                        .thenComparing(EmployeeShift::getId, Comparator.nullsLast(Comparator.naturalOrder())))
                .map(EmployeeShift::getShift)
                .orElse(null);

        Set<String> workingDays = DEFAULT_WORKING_DAYS;
        if (activeShift != null && StringUtils.hasText(activeShift.getWorkingDays())) {
            workingDays = Arrays.stream(activeShift.getWorkingDays().split(","))
                    .map(s -> s.trim().toUpperCase(Locale.ROOT))
                    .filter(s -> !s.isEmpty())
                    .collect(Collectors.toSet());
        }
        return !workingDays.contains(toDayToken(date.getDayOfWeek()));
    }

    private String toDayToken(DayOfWeek dayOfWeek) {
        return switch (dayOfWeek) {
            case MONDAY -> "MON";
            case TUESDAY -> "TUE";
            case WEDNESDAY -> "WED";
            case THURSDAY -> "THU";
            case FRIDAY -> "FRI";
            case SATURDAY -> "SAT";
            case SUNDAY -> "SUN";
        };
    }

    private CalendarDayStatus mapDayStatus(List<AttendanceLog> dayLogs) {
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.INCOMPLETE)) {
            return CalendarDayStatus.INCOMPLETE;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.ANOMALOUS)) {
            return CalendarDayStatus.ANOMALOUS;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.LATE)) {
            return CalendarDayStatus.LATE;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.EARLY_LEAVE)) {
            return CalendarDayStatus.EARLY_LEAVE;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.OVERTIME)) {
            return CalendarDayStatus.OVERTIME;
        }
        return CalendarDayStatus.ON_TIME;
    }

    private AttendanceStatus evaluateDayStatus(List<AttendanceLog> dayLogs) {
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.LATE)) {
            return AttendanceStatus.LATE;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.EARLY_LEAVE)) {
            return AttendanceStatus.EARLY_LEAVE;
        }
        if (dayLogs.stream().anyMatch(l -> l.getStatus() == AttendanceStatus.ANOMALOUS)) {
            return AttendanceStatus.ANOMALOUS;
        }
        return AttendanceStatus.ON_TIME;
    }

    private void ensureUserExists(Long userId) {
        if (!userRepository.existsById(userId)) {
            throw new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                    "Không tìm thấy nhân viên ID=" + userId);
        }
    }

    private void validateYearMonth(int year, int month) {
        if (year < 2000 || year > 2100) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Năm không hợp lệ: " + year);
        }
        if (month < 1 || month > 12) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Tháng không hợp lệ: " + month);
        }
    }

    private ZoneId resolveUserZone(User user) {
        if (user != null && user.getSite() != null && StringUtils.hasText(user.getSite().getTimezone())) {
            try {
                return ZoneId.of(user.getSite().getTimezone().trim());
            } catch (Exception ignored) {
                return TimeConstants.VIETNAM_ZONE;
            }
        }
        return TimeConstants.VIETNAM_ZONE;
    }

    private ZoneId resolveLogZone(AttendanceLog logEntry, ZoneId fallbackZone) {
        if (logEntry != null && StringUtils.hasText(logEntry.getSiteTimezone())) {
            try {
                return ZoneId.of(logEntry.getSiteTimezone().trim());
            } catch (Exception ignored) {
                return fallbackZone;
            }
        }
        return fallbackZone;
    }

    private LocalDate resolveWorkDate(AttendanceLog logEntry, ZoneId fallbackZone) {
        if (logEntry.getWorkDate() != null) {
            return logEntry.getWorkDate();
        }
        ZoneId logZone = resolveLogZone(logEntry, fallbackZone);
        return logEntry.getPunchTimestamp().atZone(logZone).toLocalDate();
    }

    private AttendanceLogItem mapToItem(AttendanceLog logEntry, ZoneId fallbackZone) {
        User user = logEntry.getUser();
        ZoneId logZone = resolveLogZone(logEntry, fallbackZone);
        LocalDate workDate = resolveWorkDate(logEntry, fallbackZone);
        return new AttendanceLogItem(
                logEntry.getId(),
                user != null ? user.getId() : null,
                user != null ? user.getEmployeeCode() : null,
                user != null ? user.getFullName() : null,
                user != null ? user.getDepartment() : null,
                logEntry.getPunchTimestamp().atZone(logZone).toOffsetDateTime(),
                logEntry.getPunchType(),
                logEntry.getVerificationMethod(),
                logEntry.getStatus(),
                logEntry.getLateMinutes() != null ? logEntry.getLateMinutes() : 0,
                logEntry.getKiosk() != null ? logEntry.getKiosk().getId() : null,
                logEntry.getOvertimeMinutes() != null ? logEntry.getOvertimeMinutes() : 0,
                user != null && user.getSite() != null ? user.getSite().getId() : null,
                user != null && user.getDepartmentRef() != null ? user.getDepartmentRef().getId() : null,
                logEntry.getCaptureSource(),
                logZone.getId(),
                workDate,
                Boolean.TRUE.equals(logEntry.getIsOfflineSync())
        );
    }
}
