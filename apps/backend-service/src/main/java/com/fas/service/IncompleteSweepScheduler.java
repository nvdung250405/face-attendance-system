package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.config.CacheConfig;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Shift;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.repository.AttendanceLogRepository;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

/**
 * Hourly scheduled job that transitions open {@code CHECK_IN} attendance logs past their
 * {@link Shift#getMaxPairingWindowHours()} into {@link AttendanceStatus#INCOMPLETE},
 * skipping any logs that fall in {@code LOCKED} payroll periods (ADR-0006).
 */
@Slf4j
@Service
public class IncompleteSweepScheduler {

    private static final int DEFAULT_MAX_PAIRING_WINDOW_HOURS = 16;
    private static final int MIN_PAIRING_WINDOW_HOURS = 8;
    private static final int LOOKBACK_DAYS = 45;

    private final AttendanceLogRepository attendanceLogRepository;
    private final ShiftManagementService shiftManagementService;
    private final PayrollPeriodService payrollPeriodService;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final TransactionTemplate requiresNewTxTemplate;
    private final CacheManager cacheManager;
    private final Clock clock;

    @Autowired
    public IncompleteSweepScheduler(
            AttendanceLogRepository attendanceLogRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            PlatformTransactionManager transactionManager,
            CacheManager cacheManager) {
        this(
                attendanceLogRepository,
                shiftManagementService,
                payrollPeriodService,
                userAdvisoryLockService,
                buildRequiresNewTemplate(transactionManager),
                cacheManager,
                Clock.systemDefaultZone());
    }

    public IncompleteSweepScheduler(
            AttendanceLogRepository attendanceLogRepository,
            ShiftManagementService shiftManagementService,
            PayrollPeriodService payrollPeriodService,
            UserAdvisoryLockService userAdvisoryLockService,
            TransactionTemplate requiresNewTxTemplate,
            CacheManager cacheManager,
            Clock clock) {
        this.attendanceLogRepository = attendanceLogRepository;
        this.shiftManagementService = shiftManagementService;
        this.payrollPeriodService = payrollPeriodService;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.requiresNewTxTemplate = requiresNewTxTemplate;
        this.cacheManager = cacheManager;
        this.clock = clock;
    }

    private static TransactionTemplate buildRequiresNewTemplate(PlatformTransactionManager transactionManager) {
        if (transactionManager == null) {
            return null;
        }
        TransactionTemplate template = new TransactionTemplate(transactionManager);
        template.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        return template;
    }

    /**
     * Runs hourly at minute 0 to sweep overdue open {@code CHECK_IN} punches to {@code INCOMPLETE}.
     */
    @Scheduled(cron = "${fas.scheduler.incomplete-sweep.cron:0 0 * * * ?}")
    public void runScheduledSweep() {
        int swept = sweepIncompleteCheckIns();
        if (swept > 0) {
            log.info("IncompleteSweepScheduler transitioned {} open CHECK_IN log(s) to INCOMPLETE", swept);
        }
    }

    /**
     * Scans open {@code CHECK_IN} logs past {@code Shift.maxPairingWindowHours} and marks them
     * {@link AttendanceStatus#INCOMPLETE}, skipping {@code LOCKED} payroll periods.
     *
     * @return number of attendance logs transitioned to {@code INCOMPLETE}
     */
    public int sweepIncompleteCheckIns() {
        Instant now = clock.instant();
        Instant minAgeCutoff = now.minus(MIN_PAIRING_WINDOW_HOURS, ChronoUnit.HOURS);
        Instant lookbackStart = now.minus(LOOKBACK_DAYS, ChronoUnit.DAYS);

        Specification<AttendanceLog> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            predicates.add(cb.equal(root.get("punchType"), PunchType.CHECK_IN));
            predicates.add(cb.notEqual(root.get("status"), AttendanceStatus.INCOMPLETE));
            predicates.add(cb.lessThanOrEqualTo(root.get("punchTimestamp"), minAgeCutoff));
            predicates.add(cb.greaterThanOrEqualTo(root.get("punchTimestamp"), lookbackStart));
            return cb.and(predicates.toArray(new Predicate[0]));
        };

        List<AttendanceLog> candidates = attendanceLogRepository.findAll(
                spec, Sort.by(Sort.Direction.ASC, "punchTimestamp"));
        if (candidates.isEmpty()) {
            return 0;
        }

        Map<Long, List<AttendanceLog>> byUser = new TreeMap<>();
        for (AttendanceLog candidate : candidates) {
            if (candidate.getUser() != null && candidate.getUser().getId() != null) {
                byUser.computeIfAbsent(candidate.getUser().getId(), ignored -> new ArrayList<>()).add(candidate);
            }
        }

        int totalSwept = 0;
        for (Map.Entry<Long, List<AttendanceLog>> entry : byUser.entrySet()) {
            Long userId = entry.getKey();
            List<AttendanceLog> userCandidates = entry.getValue();
            Integer userSwept = executeInUserTransaction(() -> sweepUserCandidates(userId, userCandidates, now));
            if (userSwept != null) {
                totalSwept += userSwept;
            }
        }

        if (totalSwept > 0 && cacheManager != null) {
            Cache statsCache = cacheManager.getCache(CacheConfig.ATTENDANCE_STATS_CACHE);
            if (statsCache != null) {
                statsCache.clear();
            }
        }
        return totalSwept;
    }

    private int sweepUserCandidates(Long userId, List<AttendanceLog> candidates, Instant now) {
        if (userAdvisoryLockService != null) {
            userAdvisoryLockService.lockForUser(userId);
        }

        int swept = 0;
        for (AttendanceLog candidate : candidates) {
            AttendanceLog current = attendanceLogRepository.findById(candidate.getId()).orElse(candidate);
            if (current.getPunchType() != PunchType.CHECK_IN
                    || current.getStatus() == AttendanceStatus.INCOMPLETE) {
                continue;
            }

            ZoneId zone = resolveZone(current.getSiteTimezone());
            LocalDate workDate = current.getWorkDate() != null
                    ? current.getWorkDate()
                    : current.getPunchTimestamp().atZone(zone).toLocalDate();

            if (payrollPeriodService != null
                    && payrollPeriodService.isPeriodLockedForShare(workDate.getYear(), workDate.getMonthValue())) {
                log.debug("Skipping INCOMPLETE sweep for logId={} in LOCKED period {}/{}",
                        current.getId(), workDate.getMonthValue(), workDate.getYear());
                continue;
            }

            Optional<Shift> shiftOpt = shiftManagementService.findActiveShiftForUser(userId, workDate);
            int maxWindowHours = shiftOpt
                    .map(Shift::getMaxPairingWindowHours)
                    .orElse(DEFAULT_MAX_PAIRING_WINDOW_HOURS);
            Instant pairingDeadline = current.getPunchTimestamp().plus(Duration.ofHours(maxWindowHours));

            if (!now.isAfter(pairingDeadline)) {
                continue;
            }

            boolean isOvernight = shiftOpt.isPresent() && Boolean.TRUE.equals(shiftOpt.get().getIsOvernight());
            var windowPage = attendanceLogRepository
                    .findByUserIdAndPunchTimestampBetween(
                            userId,
                            current.getPunchTimestamp(),
                            pairingDeadline.plusSeconds(1),
                            Pageable.unpaged());
            List<AttendanceLog> windowLogs = windowPage != null ? windowPage.getContent() : List.of();

            boolean hasClosingCheckOut = windowLogs.stream().anyMatch(other -> {
                if (other.getId() != null && other.getId().equals(current.getId())) {
                    return false;
                }
                if (other.getPunchType() != PunchType.CHECK_OUT
                        || !other.getPunchTimestamp().isAfter(current.getPunchTimestamp())) {
                    return false;
                }
                if (isOvernight) {
                    return true;
                }
                LocalDate otherWorkDate = other.getWorkDate() != null
                        ? other.getWorkDate()
                        : other.getPunchTimestamp().atZone(resolveZone(other.getSiteTimezone())).toLocalDate();
                return workDate.equals(otherWorkDate);
            });

            if (!hasClosingCheckOut) {
                current.setStatus(AttendanceStatus.INCOMPLETE);
                attendanceLogRepository.save(current);
                swept++;
            }
        }
        return swept;
    }

    private <T> T executeInUserTransaction(java.util.function.Supplier<T> action) {
        if (requiresNewTxTemplate != null) {
            return requiresNewTxTemplate.execute(status -> action.get());
        }
        return action.get();
    }

    private ZoneId resolveZone(String siteTimezone) {
        if (StringUtils.hasText(siteTimezone)) {
            try {
                return ZoneId.of(siteTimezone.trim());
            } catch (Exception ignored) {
                return TimeConstants.VIETNAM_ZONE;
            }
        }
        return TimeConstants.VIETNAM_ZONE;
    }
}
