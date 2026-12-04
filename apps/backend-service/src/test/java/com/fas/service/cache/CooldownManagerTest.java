package com.fas.service.cache;

import com.fas.config.CacheConfig;
import com.fas.data.enums.PunchType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * TST-BE-DAT-004: Kiểm thử Cooldown Cache 120 Giây (isolated unit test).
 * Covers: DBL-BE-004, SOL-BE-002.
 */
class CooldownManagerTest {

    private CooldownManager cooldownManager;

    private final Long testUserId = 9999L;
    private final LocalDate today = LocalDate.of(2026, 10, 11);

    @BeforeEach
    void setUp() {
        CaffeineCacheManager cacheManager = new CaffeineCacheManager(CacheConfig.PUNCH_COOLDOWN_CACHE);
        cooldownManager = new CooldownManager(cacheManager);
    }

    @AfterEach
    void tearDown() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
    }

    @Test
    @DisplayName("TST-BE-DAT-004: Lượt quẹt đầu tiên không bị chặn bởi Cooldown")
    void testFirstPunchAllowed() {
        Instant now = Instant.now();
        boolean active = cooldownManager.isCooldownActive(testUserId, today, now);
        assertThat(active).isFalse();
    }

    @Test
    @DisplayName("TST-BE-DAT-004: Quẹt lần 2 trong vòng 120s bị chặn tức thời từ bộ nhớ RAM (Cache Hit)")
    void testSecondPunchWithin120SecondsBlocked() {
        Instant firstPunchTime = Instant.now();

        // 1. Ghi nhận lượt quẹt đầu tiên
        cooldownManager.recordPunch(testUserId, today, firstPunchTime, PunchType.CHECK_IN, "KIOSK-01");

        // 2. Kiểm tra bản ghi trong bộ nhớ RAM
        Optional<CooldownPunchRecord> recordOpt = cooldownManager.getCooldownRecord(testUserId, today);
        assertThat(recordOpt).isPresent();
        assertThat(recordOpt.get().userId()).isEqualTo(testUserId);
        assertThat(recordOpt.get().punchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(recordOpt.get().kioskId()).isEqualTo("KIOSK-01");

        // 3. Quẹt lại sau 30 giây -> Cooldown phải kích hoạt (true)
        Instant secondPunchTime = firstPunchTime.plus(30, ChronoUnit.SECONDS);
        boolean active = cooldownManager.isCooldownActive(testUserId, today, secondPunchTime);
        assertThat(active).isTrue();

        // 4. Quẹt lại sau 119 giây -> Vẫn trong thời gian Cooldown (true)
        Instant nearLimitPunchTime = firstPunchTime.plus(119, ChronoUnit.SECONDS);
        assertThat(cooldownManager.isCooldownActive(testUserId, today, nearLimitPunchTime)).isTrue();
    }

    @Test
    @DisplayName("TST-BE-DAT-004: Quẹt sau 120s được cho phép bình thường (Cooldown hết hiệu lực)")
    void testPunchAfter120SecondsAllowed() {
        Instant firstPunchTime = Instant.now();
        cooldownManager.recordPunch(testUserId, today, firstPunchTime, PunchType.CHECK_IN);

        // Quẹt lại sau 121 giây -> Cooldown hết hạn (false)
        Instant subsequentPunchTime = firstPunchTime.plus(121, ChronoUnit.SECONDS);
        boolean active = cooldownManager.isCooldownActive(testUserId, today, subsequentPunchTime);
        assertThat(active).isFalse();
    }

    @Test
    @DisplayName("DBL-BE-004: Hai nhân viên khác nhau quẹt đồng thời không ảnh hưởng lẫn nhau")
    void testIndependentUsersCooldown() {
        Long anotherUser = 8888L;
        cooldownManager.clearCooldown(anotherUser, today);

        Instant punchTime = Instant.now();
        cooldownManager.recordPunch(testUserId, today, punchTime, PunchType.CHECK_IN);

        // testUserId bị cooldown
        assertThat(cooldownManager.isCooldownActive(testUserId, today, punchTime.plusSeconds(10))).isTrue();

        // anotherUser chưa quẹt nên không bị cooldown
        assertThat(cooldownManager.isCooldownActive(anotherUser, today, punchTime.plusSeconds(10))).isFalse();
    }

    @Test
    @DisplayName("DBL-BE-004: Xóa Cooldown cho phép quẹt lại ngay lập tức")
    void testClearCooldownAllowsImmediatePunch() {
        Instant now = Instant.now();
        cooldownManager.recordPunch(testUserId, today, now, PunchType.CHECK_IN);
        assertThat(cooldownManager.isCooldownActive(testUserId, today, now.plusSeconds(10))).isTrue();

        // Xóa cooldown
        cooldownManager.clearCooldown(testUserId, today);
        assertThat(cooldownManager.isCooldownActive(testUserId, today, now.plusSeconds(10))).isFalse();
    }

    @Test
    @DisplayName("tryAcquire: cấp quyền lần đầu, chặn trong 120s, và cho phép cập nhật lại sau 120s")
    void testTryAcquireAtomicBehavior() {
        Instant t0 = Instant.parse("2026-10-11T08:00:00Z");

        assertThat(cooldownManager.tryAcquire(testUserId, today, t0, PunchType.CHECK_IN, "KIOSK-01")).isTrue();
        assertThat(cooldownManager.tryAcquire(testUserId, today, t0.plusSeconds(119), PunchType.CHECK_IN, "KIOSK-01"))
                .isFalse();
        assertThat(cooldownManager.tryAcquire(testUserId, today, t0.plusSeconds(120), PunchType.CHECK_OUT, "KIOSK-02"))
                .isTrue();

        Optional<CooldownPunchRecord> record = cooldownManager.getCooldownRecord(testUserId, today);
        assertThat(record).isPresent();
        assertThat(record.get().punchType()).isEqualTo(PunchType.CHECK_OUT);
        assertThat(record.get().kioskId()).isEqualTo("KIOSK-02");
    }

    @Test
    @DisplayName("recordPunchAfterCommit: trì hoãn ghi cache tới khi transaction commit")
    void testRecordPunchAfterCommitWithActiveSynchronization() {
        Instant t0 = Instant.parse("2026-10-11T08:00:00Z");
        TransactionSynchronizationManager.initSynchronization();

        cooldownManager.recordPunchAfterCommit(testUserId, today, t0, PunchType.CHECK_IN, "KIOSK-01");
        assertThat(cooldownManager.getCooldownRecord(testUserId, today)).isEmpty();

        for (TransactionSynchronization sync : TransactionSynchronizationManager.getSynchronizations()) {
            sync.afterCommit();
        }
        assertThat(cooldownManager.getCooldownRecord(testUserId, today)).isPresent();
    }

    @Test
    @DisplayName("recordPunchAfterCommit: bỏ qua khi tham số null và ghi ngay khi không có transaction")
    void testRecordPunchAfterCommitNullAndImmediateFallback() {
        Instant t0 = Instant.parse("2026-10-11T08:00:00Z");
        cooldownManager.recordPunchAfterCommit(null, today, t0, PunchType.CHECK_IN, "KIOSK-01");
        cooldownManager.recordPunchAfterCommit(testUserId, null, t0, PunchType.CHECK_IN, "KIOSK-01");
        cooldownManager.recordPunchAfterCommit(testUserId, today, null, PunchType.CHECK_IN, "KIOSK-01");
        assertThat(cooldownManager.getCooldownRecord(testUserId, today)).isEmpty();

        cooldownManager.recordPunchAfterCommit(testUserId, today, t0, PunchType.CHECK_IN, "KIOSK-01");
        assertThat(cooldownManager.getCooldownRecord(testUserId, today)).isPresent();
    }

    @Test
    @DisplayName("Fallback an toàn khi CacheManager null hoặc cooldownSeconds <= 0")
    void testNullCacheManagerAndInvalidCooldownSecondsFallback() {
        ReflectionTestUtils.setField(cooldownManager, "cooldownSeconds", 0L);
        assertThat(cooldownManager.getCooldownSeconds()).isEqualTo(120L);

        CooldownManager noCacheManager = new CooldownManager(null);
        Instant t0 = Instant.parse("2026-10-11T08:00:00Z");
        assertThat(noCacheManager.tryAcquire(testUserId, today, t0, PunchType.CHECK_IN, "KIOSK-01")).isTrue();
        assertThat(noCacheManager.getCooldownRecord(testUserId, today)).isEmpty();
        assertThat(noCacheManager.isCooldownActive(testUserId, today, t0)).isFalse();
        noCacheManager.recordPunch(testUserId, today, t0, PunchType.CHECK_IN);
        noCacheManager.clearCooldown(testUserId, today);
    }
}
