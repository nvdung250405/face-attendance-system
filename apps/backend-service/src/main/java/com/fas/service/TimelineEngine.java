package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Shift;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.repository.AttendanceLogRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;

/**
 * Evaluates and normalizes chronological attendance timelines per user and work date (ADR-0006).
 *
 * <p>Sorts punches chronologically across {@code workDate} and adjacent overnight pairing windows,
 * pairs the first {@code CHECK_IN} and final {@code CHECK_OUT}, marks intermediate punches beyond
 * two as {@link AttendanceStatus#ANOMALOUS}, and recalculates 15-minute quantized overtime.</p>
 */
@Slf4j
@Service
public class TimelineEngine {

    private static final int DEFAULT_MAX_PAIRING_WINDOW_HOURS = 16;

    private final AttendanceLogRepository attendanceLogRepository;
    private final ShiftManagementService shiftManagementService;
    private final PayrollPeriodService payrollPeriodService;

    @Autowired
    public TimelineEngine(
            AttendanceLogRepository attendanceLogRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService) {
        this.attendanceLogRepository = attendanceLogRepository;
        this.shiftManagementService = shiftManagementService;
        this.payrollPeriodService = payrollPeriodService;
    }

    public TimelineEngine(
            AttendanceLogRepository attendanceLogRepository,
            ShiftManagementService shiftManagementService) {
        this(attendanceLogRepository, shiftManagementService, null);
    }

    /**
     * Re-evaluates all punches for {@code (userId, targetWorkDate)} including adjacent overnight shift
     * windows within {@link Shift#getMaxPairingWindowHours()}.
     *
     * @param userId         employee identifier
     * @param targetWorkDate work date to re-evaluate
     * @param defaultZone    site timezone used when log timezone is absent
     * @return updated logs persisted during re-evaluation
     */
    @Transactional(propagation = Propagation.REQUIRED)
    public List<AttendanceLog> reevaluate(Long userId, LocalDate targetWorkDate, ZoneId defaultZone) {
        ZoneId zone = defaultZone != null ? defaultZone : TimeConstants.VIETNAM_ZONE;
        LocalDate prevDate = targetWorkDate.minusDays(1);
        LocalDate nextDate = targetWorkDate.plusDays(1);

        Instant windowStart = targetWorkDate.minusDays(2).atStartOfDay(zone).toInstant();
        Instant windowEnd = targetWorkDate.plusDays(2).atStartOfDay(zone).toInstant();

        var rawPage = attendanceLogRepository
                .findByUserIdAndPunchTimestampBetween(userId, windowStart, windowEnd, Pageable.unpaged());
        List<AttendanceLog> rawLogs = rawPage != null ? rawPage.getContent() : List.of();

        List<AttendanceLog> prevBucket = new ArrayList<>();
        List<AttendanceLog> targetBucket = new ArrayList<>();
        List<AttendanceLog> nextBucket = new ArrayList<>();

        Comparator<AttendanceLog> chronologicalOrder = Comparator
                .comparing(AttendanceLog::getPunchTimestamp)
                .thenComparing(AttendanceLog::getId, Comparator.nullsLast(Comparator.naturalOrder()));

        for (AttendanceLog item : rawLogs) {
            LocalDate effectiveDate = resolveWorkDate(item, zone);
            if (effectiveDate.equals(prevDate)) {
                prevBucket.add(item);
            } else if (effectiveDate.equals(targetWorkDate)) {
                targetBucket.add(item);
            } else if (effectiveDate.equals(nextDate)) {
                nextBucket.add(item);
            }
        }

        prevBucket.sort(chronologicalOrder);
        targetBucket.sort(chronologicalOrder);
        nextBucket.sort(chronologicalOrder);

        Optional<Shift> prevShift = shiftManagementService.findActiveShiftForUser(userId, prevDate);
        Optional<Shift> targetShift = shiftManagementService.findActiveShiftForUser(userId, targetWorkDate);

        boolean claimedByPrev = claimOvernightCheckouts(prevBucket, targetBucket, prevShift, zone);
        claimOvernightCheckouts(targetBucket, nextBucket, targetShift, zone);

        List<AttendanceLog> updated = new ArrayList<>();
        if (claimedByPrev && !isPeriodLocked(prevDate)) {
            evaluateSession(prevDate, prevBucket, prevShift, zone);
            updated.addAll(prevBucket);
        }

        if (!targetBucket.isEmpty() && !isPeriodLocked(targetWorkDate)) {
            evaluateSession(targetWorkDate, targetBucket, targetShift, zone);
            updated.addAll(targetBucket);
        }

        if (!updated.isEmpty()) {
            attendanceLogRepository.saveAll(updated);
        }
        return updated;
    }

    private boolean claimOvernightCheckouts(
            List<AttendanceLog> shiftDayLogs,
            List<AttendanceLog> nextDayLogs,
            Optional<Shift> shiftOpt,
            ZoneId defaultZone) {
        if (shiftDayLogs.isEmpty() || nextDayLogs.isEmpty() || shiftOpt.isEmpty()) {
            return false;
        }
        Shift shift = shiftOpt.get();
        if (!Boolean.TRUE.equals(shift.getIsOvernight())) {
            return false;
        }

        int maxWindowHours = shift.getMaxPairingWindowHours() != null
                ? shift.getMaxPairingWindowHours()
                : DEFAULT_MAX_PAIRING_WINDOW_HOURS;
        Instant firstPunch = shiftDayLogs.get(0).getPunchTimestamp();
        boolean claimed = false;

        Iterator<AttendanceLog> it = nextDayLogs.iterator();
        while (it.hasNext()) {
            AttendanceLog candidate = it.next();
            ZoneId logZone = resolveZone(candidate, defaultZone);
            LocalTime localTime = candidate.getPunchTimestamp().atZone(logZone).toLocalTime();
            Duration elapsed = Duration.between(firstPunch, candidate.getPunchTimestamp());
            if (localTime.isBefore(shift.getStartTime())
                    && !elapsed.isNegative()
                    && elapsed.compareTo(Duration.ofHours(maxWindowHours)) <= 0) {
                shiftDayLogs.add(candidate);
                it.remove();
                claimed = true;
            } else {
                break;
            }
        }
        return claimed;
    }

    private void evaluateSession(
            LocalDate shiftDate,
            List<AttendanceLog> sessionLogs,
            Optional<Shift> shiftOpt,
            ZoneId defaultZone) {
        if (sessionLogs.isEmpty()) {
            return;
        }

        sessionLogs.sort(Comparator.comparing(AttendanceLog::getPunchTimestamp)
                .thenComparing(AttendanceLog::getId, Comparator.nullsLast(Comparator.naturalOrder())));

        int count = sessionLogs.size();
        AttendanceLog first = sessionLogs.get(0);
        applyCheckInEvaluation(first, shiftDate, shiftOpt, defaultZone);

        if (count == 1) {
            return;
        }

        for (int i = 1; i < count - 1; i++) {
            AttendanceLog middle = sessionLogs.get(i);
            middle.setPunchType((i % 2 == 1) ? PunchType.CHECK_OUT : PunchType.CHECK_IN);
            middle.setStatus(AttendanceStatus.ANOMALOUS);
            middle.setLateMinutes(0);
            middle.setOvertimeMinutes(0);
        }

        AttendanceLog last = sessionLogs.get(count - 1);
        applyCheckOutEvaluation(last, shiftDate, shiftOpt, defaultZone);
    }

    private void applyCheckInEvaluation(
            AttendanceLog logEntry,
            LocalDate shiftDate,
            Optional<Shift> shiftOpt,
            ZoneId defaultZone) {
        logEntry.setPunchType(PunchType.CHECK_IN);
        if (shiftOpt.isEmpty()) {
            logEntry.setStatus(AttendanceStatus.ANOMALOUS);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(0);
            return;
        }

        Shift shift = shiftOpt.get();
        ZoneId logZone = resolveZone(logEntry, defaultZone);
        LocalDateTime punchDateTime = logEntry.getPunchTimestamp().atZone(logZone).toLocalDateTime();
        LocalDateTime shiftStart = LocalDateTime.of(shiftDate, shift.getStartTime());
        int graceMinutes = shift.getGracePeriodMinutes() != null ? shift.getGracePeriodMinutes() : 0;
        LocalDateTime cutoff = shiftStart.plusMinutes(graceMinutes);

        if (!punchDateTime.isAfter(cutoff)) {
            logEntry.setStatus(AttendanceStatus.ON_TIME);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(0);
        } else {
            long lateMinutes = Math.max(0L, Duration.between(shiftStart, punchDateTime).toMinutes());
            logEntry.setStatus(AttendanceStatus.LATE);
            logEntry.setLateMinutes((int) lateMinutes);
            logEntry.setOvertimeMinutes(0);
        }
    }

    private void applyCheckOutEvaluation(
            AttendanceLog logEntry,
            LocalDate shiftDate,
            Optional<Shift> shiftOpt,
            ZoneId defaultZone) {
        logEntry.setPunchType(PunchType.CHECK_OUT);
        if (shiftOpt.isEmpty()) {
            logEntry.setStatus(AttendanceStatus.ANOMALOUS);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(0);
            return;
        }

        Shift shift = shiftOpt.get();
        ZoneId logZone = resolveZone(logEntry, defaultZone);
        LocalDateTime punchDateTime = logEntry.getPunchTimestamp().atZone(logZone).toLocalDateTime();
        LocalDateTime shiftEnd = Boolean.TRUE.equals(shift.getIsOvernight())
                ? LocalDateTime.of(shiftDate.plusDays(1), shift.getEndTime())
                : LocalDateTime.of(shiftDate, shift.getEndTime());

        if (punchDateTime.isBefore(shiftEnd)) {
            logEntry.setStatus(AttendanceStatus.EARLY_LEAVE);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(0);
            return;
        }

        long diffMinutes = Duration.between(shiftEnd, punchDateTime).toMinutes();
        int quantizedOvertime = (int) (diffMinutes / 15) * 15;
        if (quantizedOvertime > 0) {
            logEntry.setStatus(AttendanceStatus.OVERTIME);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(quantizedOvertime);
        } else {
            logEntry.setStatus(AttendanceStatus.ON_TIME);
            logEntry.setLateMinutes(0);
            logEntry.setOvertimeMinutes(0);
        }
    }

    private boolean isPeriodLocked(LocalDate date) {
        return payrollPeriodService != null && payrollPeriodService.isPeriodLocked(date.getYear(), date.getMonthValue());
    }

    private ZoneId resolveZone(AttendanceLog logEntry, ZoneId defaultZone) {
        if (StringUtils.hasText(logEntry.getSiteTimezone())) {
            try {
                return ZoneId.of(logEntry.getSiteTimezone().trim());
            } catch (Exception ignored) {
                log.debug("Invalid siteTimezone '{}' on AttendanceLog ID={}",
                        logEntry.getSiteTimezone(), logEntry.getId());
            }
        }
        return defaultZone;
    }

    private LocalDate resolveWorkDate(AttendanceLog logEntry, ZoneId defaultZone) {
        if (logEntry.getWorkDate() != null) {
            return logEntry.getWorkDate();
        }
        ZoneId zone = resolveZone(logEntry, defaultZone);
        return logEntry.getPunchTimestamp().atZone(zone).toLocalDate();
    }
}
