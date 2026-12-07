package com.fas.integration;

import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.PayrollPeriod;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.PayrollPeriodRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.UserAdvisoryLockService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * Verifies PostgreSQL-specific concurrency primitives ({@code pg_advisory_xact_lock},
 * {@code FOR SHARE} vs {@code FOR UPDATE}) and native {@code INSERT ... ON CONFLICT DO NOTHING}
 * batch persistence against a real PostgreSQL 16 instance.
 */
class PostgresConcurrencyAndBatchIT extends AbstractPostgresIT {

    @Autowired
    private UserAdvisoryLockService userAdvisoryLockService;

    @Autowired
    private PayrollPeriodRepository payrollPeriodRepository;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private AttendanceLogRepository attendanceLogRepository;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Test
    void advisoryLockSerializesConcurrentTransactionsForSameUser() throws Exception {
        assertThat(userAdvisoryLockService.isPostgresBackend()).isTrue();

        long lockedUserId = 42L;
        CountDownLatch t1Acquired = new CountDownLatch(1);
        CountDownLatch releaseT1 = new CountDownLatch(1);
        AtomicBoolean t1StillActive = new AtomicBoolean(false);
        AtomicBoolean overlapDetected = new AtomicBoolean(false);

        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Future<?> f1 = pool.submit(() -> txTemplate.executeWithoutResult(status -> {
                userAdvisoryLockService.lockForUser(lockedUserId);
                t1StillActive.set(true);
                t1Acquired.countDown();
                try {
                    assertThat(releaseT1.await(5, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                } finally {
                    t1StillActive.set(false);
                }
            }));

            assertThat(t1Acquired.await(5, TimeUnit.SECONDS)).isTrue();

            Future<?> f2 = pool.submit(() -> txTemplate.executeWithoutResult(status -> {
                userAdvisoryLockService.lockForUser(lockedUserId);
                if (t1StillActive.get()) {
                    overlapDetected.set(true);
                }
            }));

            await().during(Duration.ofMillis(150))
                    .atMost(Duration.ofSeconds(1))
                    .untilAsserted(() -> assertThat(f2.isDone()).isFalse());

            releaseT1.countDown();
            f1.get(5, TimeUnit.SECONDS);
            f2.get(5, TimeUnit.SECONDS);

            assertThat(overlapDetected).isFalse();
        }
    }

    @Test
    void forShareBlocksConcurrentForUpdateUntilShareTransactionCommits() throws Exception {
        payrollPeriodRepository.saveAndFlush(PayrollPeriod.builder()
                .periodYear(2026)
                .periodMonth(4)
                .status(PayrollPeriodStatus.OPEN)
                .build());

        CountDownLatch shareAcquired = new CountDownLatch(1);
        CountDownLatch releaseShare = new CountDownLatch(1);
        AtomicBoolean updateAcquiredWhileShareHeld = new AtomicBoolean(false);
        AtomicBoolean shareStillHeld = new AtomicBoolean(false);

        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            Future<?> shareFuture = pool.submit(() -> txTemplate.executeWithoutResult(status -> {
                PayrollPeriod shared = payrollPeriodRepository
                        .findForShareByPeriodYearAndPeriodMonth(2026, 4)
                        .orElseThrow();
                assertThat(shared.getStatus()).isEqualTo(PayrollPeriodStatus.OPEN);
                shareStillHeld.set(true);
                shareAcquired.countDown();
                try {
                    assertThat(releaseShare.await(5, TimeUnit.SECONDS)).isTrue();
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                } finally {
                    shareStillHeld.set(false);
                }
            }));

            assertThat(shareAcquired.await(5, TimeUnit.SECONDS)).isTrue();

            Future<?> updateFuture = pool.submit(() -> txTemplate.executeWithoutResult(status -> {
                PayrollPeriod locked = payrollPeriodRepository
                        .findForUpdateByPeriodYearAndPeriodMonth(2026, 4)
                        .orElseThrow();
                if (shareStillHeld.get()) {
                    updateAcquiredWhileShareHeld.set(true);
                }
                locked.setStatus(PayrollPeriodStatus.LOCKED);
                payrollPeriodRepository.save(locked);
            }));

            await().during(Duration.ofMillis(150))
                    .atMost(Duration.ofSeconds(1))
                    .untilAsserted(() -> assertThat(updateFuture.isDone()).isFalse());

            releaseShare.countDown();
            shareFuture.get(5, TimeUnit.SECONDS);
            updateFuture.get(5, TimeUnit.SECONDS);

            assertThat(updateAcquiredWhileShareHeld).isFalse();
        }

        PayrollPeriod updated = payrollPeriodRepository
                .findByPeriodYearAndPeriodMonth(2026, 4)
                .orElseThrow();
        assertThat(updated.getStatus()).isEqualTo(PayrollPeriodStatus.LOCKED);
    }

    @Test
    void batchInsertOfflineLogsIgnoresDuplicatesIdempotentlyOnConflict() {
        Site hq = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User employee = userRepository.saveAndFlush(User.builder()
                .employeeCode("EMP-PG-001")
                .fullName("Postgres Batch Tester")
                .email("emp.pg.001@fas.local")
                .passwordHash("$2a$10$dummyhashfortestingonly1234567890123456789012")
                .site(hq)
                .role(Role.EMPLOYEE)
                .build());
        Kiosk kiosk = kioskRepository.saveAndFlush(Kiosk.builder()
                .id("KIOSK-PG-01")
                .site(hq)
                .locationName("Lobby HQ")
                .secretTokenHash("hash-pg-01")
                .build());

        Instant t1 = Instant.parse("2026-04-10T01:00:00Z");
        Instant t2 = Instant.parse("2026-04-10T09:30:00Z");

        AttendanceLog log1 = buildOfflineLog(employee, kiosk, t1, PunchType.CHECK_IN);
        AttendanceLog duplicateLog1 = buildOfflineLog(employee, kiosk, t1, PunchType.CHECK_IN);
        AttendanceLog log2 = buildOfflineLog(employee, kiosk, t2, PunchType.CHECK_OUT);

        int firstInserted = attendanceLogRepository.batchInsertOfflineLogs(List.of(log1));
        int secondInserted = attendanceLogRepository.batchInsertOfflineLogs(List.of(duplicateLog1, log2));

        assertThat(firstInserted).isEqualTo(1);
        assertThat(secondInserted).isEqualTo(1);
        assertThat(attendanceLogRepository.count()).isEqualTo(2);
    }

    private static AttendanceLog buildOfflineLog(
            User user,
            Kiosk kiosk,
            Instant punchTimestamp,
            PunchType punchType) {
        return AttendanceLog.builder()
                .user(user)
                .kiosk(kiosk)
                .punchTimestamp(punchTimestamp)
                .punchType(punchType)
                .captureSource(CaptureSource.KIOSK_FACE)
                .verificationMethod(VerificationMethod.VERIFICATION_FACE)
                .confidenceScore(new BigDecimal("0.9850"))
                .status(AttendanceStatus.ON_TIME)
                .lateMinutes(0)
                .overtimeMinutes(0)
                .isOfflineSync(true)
                .offlinePinVerified(false)
                .siteTimezone("Asia/Ho_Chi_Minh")
                .build();
    }
}
