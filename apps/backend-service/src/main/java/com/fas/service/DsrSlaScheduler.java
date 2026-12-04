package com.fas.service;

import com.fas.data.entity.DataSubjectRequest;
import com.fas.data.entity.User;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.NotificationEventType;
import com.fas.data.enums.Role;
import com.fas.data.repository.DataSubjectRequestRepository;
import com.fas.data.repository.UserRepository;
import com.github.benmanes.caffeine.cache.Caffeine;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.concurrent.ConcurrentMap;

/**
 * Tác vụ định kỳ giám sát hạn SLA 72 giờ cho Yêu cầu Chủ thể Dữ liệu (ADR-0007).
 */
@Slf4j
@Component
public class DsrSlaScheduler {

    private static final long SLA_WARNING_WINDOW_HOURS = 24;

    private final DataSubjectRequestRepository dataSubjectRequestRepository;
    private final UserRepository userRepository;
    private final NotificationService notificationService;
    private final Clock clock;

    private final ConcurrentMap<Long, Instant> warnedRequestIds = Caffeine.newBuilder()
            .expireAfterWrite(Duration.ofHours(24))
            .maximumSize(5000)
            .<Long, Instant>build()
            .asMap();

    @Autowired
    public DsrSlaScheduler(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService) {
        this(dataSubjectRequestRepository, userRepository, notificationService, Clock.systemDefaultZone());
    }

    public DsrSlaScheduler(
            DataSubjectRequestRepository dataSubjectRequestRepository,
            UserRepository userRepository,
            NotificationService notificationService,
            Clock clock) {
        this.dataSubjectRequestRepository = dataSubjectRequestRepository;
        this.userRepository = userRepository;
        this.notificationService = notificationService;
        this.clock = clock;
    }

    /**
     * Quét hàng giờ các DSR sắp chạm hoặc quá hạn SLA 72 giờ và gửi cảnh báo cho DPO.
     */
    @Scheduled(cron = "${fas.scheduler.dsr-sla.cron:0 0 * * * ?}")
    public void checkApproachingSla() {
        Instant now = clock.instant();
        Instant threshold = now.plus(SLA_WARNING_WINDOW_HOURS, ChronoUnit.HOURS);

        List<DataSubjectRequest> approaching = dataSubjectRequestRepository.findPendingApproachingSla(threshold);
        if (approaching.isEmpty()) {
            return;
        }

        List<User> activeDpos = userRepository.findAll((root, query, cb) -> cb.and(
                cb.equal(root.get("role"), Role.DPO),
                cb.equal(root.get("employmentStatus"), EmploymentStatus.ACTIVE)));

        if (activeDpos.isEmpty()) {
            log.warn("Phát hiện {} DSR sắp đến hạn SLA nhưng không có tài khoản DPO hoạt động", approaching.size());
            return;
        }

        for (DataSubjectRequest dsr : approaching) {
            if (dsr.getId() == null || warnedRequestIds.putIfAbsent(dsr.getId(), now) != null) {
                continue;
            }
            for (User dpo : activeDpos) {
                try {
                    notificationService.createNotification(
                            dpo.getId(),
                            NotificationEventType.DSR_SLA_WARNING,
                            "Cảnh báo hạn SLA Yêu cầu Chủ thể Dữ liệu #" + dsr.getId(),
                            "Yêu cầu DSR #" + dsr.getId() + " (" + dsr.getRequestType()
                                    + ") sắp đến hoặc đã quá hạn xử lý 72 giờ (dueAt=" + dsr.getDueAt() + ").",
                            "DATA_SUBJECT_REQUEST",
                            String.valueOf(dsr.getId()));
                } catch (Exception ex) {
                    log.warn("Không thể gửi cảnh báo DSR SLA tới DPO ID={}: {}", dpo.getId(), ex.getMessage());
                }
            }
        }
    }
}
