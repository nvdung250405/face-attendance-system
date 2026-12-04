package com.fas.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Verifies {@link UserAdvisoryLockService} behavior on H2 test backend.
 */
@SpringBootTest
@ActiveProfiles("test")
class UserAdvisoryLockServiceTest {

    @Autowired
    private UserAdvisoryLockService advisoryLockService;

    @Test
    @DisplayName("Wave1: Detects H2 as non-PostgreSQL backend")
    void detectsH2Backend() {
        assertThat(advisoryLockService.isPostgresBackend()).isFalse();
    }

    @Test
    @DisplayName("Wave1: Serializes concurrent mutations for the same userId")
    void serializesSameUserMutations() throws Exception {
        AtomicInteger activeInsideLock = new AtomicInteger(0);
        AtomicInteger maxConcurrent = new AtomicInteger(0);
        CountDownLatch startLatch = new CountDownLatch(1);

        try (ExecutorService executor = Executors.newFixedThreadPool(4)) {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                futures.add(executor.submit(() -> {
                    startLatch.await(2, TimeUnit.SECONDS);
                    advisoryLockService.executeWithLock(999L, () -> {
                        int active = activeInsideLock.incrementAndGet();
                        maxConcurrent.accumulateAndGet(active, Math::max);
                        try {
                            Thread.sleep(15);
                        } catch (InterruptedException ignored) {
                            Thread.currentThread().interrupt();
                        } finally {
                            activeInsideLock.decrementAndGet();
                        }
                    });
                    return null;
                }));
            }
            startLatch.countDown();
            for (Future<?> future : futures) {
                future.get(5, TimeUnit.SECONDS);
            }
        }

        assertThat(maxConcurrent.get()).isEqualTo(1);
    }

    @Test
    @Transactional
    @DisplayName("Wave1: Acquires transaction-scoped lock cleanly inside @Transactional")
    void acquiresLockInsideTransaction() {
        advisoryLockService.lockForUser(12345L);
        String result = advisoryLockService.executeWithLock(12345L, () -> "locked-ok");
        assertThat(result).isEqualTo("locked-ok");
    }
}
