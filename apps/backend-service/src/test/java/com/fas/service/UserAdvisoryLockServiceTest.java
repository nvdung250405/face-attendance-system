package com.fas.service;

import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pure isolated Unit Tests for {@link UserAdvisoryLockService} covering PostgreSQL
 * {@code pg_advisory_xact_lock} execution and non-PostgreSQL {@code ReentrantLock} fallback.
 */
class UserAdvisoryLockServiceTest {

    @AfterEach
    void tearDown() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.clearSynchronization();
        }
        TransactionSynchronizationManager.setActualTransactionActive(false);
    }

    private UserAdvisoryLockService createService(String databaseProductName) throws SQLException {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        DatabaseMetaData metaData = mock(DatabaseMetaData.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getMetaData()).thenReturn(metaData);
        when(metaData.getDatabaseProductName()).thenReturn(databaseProductName);
        return new UserAdvisoryLockService(dataSource);
    }

    @Test
    @DisplayName("Constructor detects PostgreSQL backend case-insensitively")
    void constructor_postgresProductName_detectsPostgresBackend() throws Exception {
        UserAdvisoryLockService service = createService("PostgreSQL");

        assertThat(service.isPostgresBackend()).isTrue();
    }

    @Test
    @DisplayName("Constructor detects H2 and null product name as non-PostgreSQL backend")
    void constructor_nonPostgresOrNullProductName_detectsNonPostgresBackend() throws Exception {
        UserAdvisoryLockService h2Service = createService("H2");
        UserAdvisoryLockService nullService = createService(null);

        assertThat(h2Service.isPostgresBackend()).isFalse();
        assertThat(nullService.isPostgresBackend()).isFalse();
    }

    @Test
    @DisplayName("Constructor throws IllegalStateException when DataSource metadata lookup fails")
    void constructor_sqlException_throwsIllegalStateException() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        when(dataSource.getConnection()).thenThrow(new SQLException("Connection refused"));

        assertThatThrownBy(() -> new UserAdvisoryLockService(dataSource))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Failed to inspect database product name");
    }

    @Test
    @DisplayName("lockForUser on PostgreSQL executes SELECT pg_advisory_xact_lock(:userId)")
    void lockForUser_postgresBackend_executesPgAdvisoryXactLock() throws Exception {
        UserAdvisoryLockService service = createService("PostgreSQL");
        EntityManager entityManager = mock(EntityManager.class);
        Query nativeQuery = mock(Query.class);
        when(entityManager.createNativeQuery("SELECT pg_advisory_xact_lock(:userId)"))
                .thenReturn(nativeQuery);
        when(nativeQuery.setParameter("userId", 42L)).thenReturn(nativeQuery);
        when(nativeQuery.getSingleResult()).thenReturn(null);
        ReflectionTestUtils.setField(service, "entityManager", entityManager);

        service.lockForUser(42L);

        verify(entityManager).createNativeQuery("SELECT pg_advisory_xact_lock(:userId)");
        verify(nativeQuery).setParameter("userId", 42L);
        verify(nativeQuery).getSingleResult();
    }

    @Test
    @DisplayName("executeWithLock on PostgreSQL invokes advisory lock before Supplier and Runnable")
    void executeWithLock_postgresBackend_locksAndExecutesAction() throws Exception {
        UserAdvisoryLockService service = createService("PostgreSQL");
        EntityManager entityManager = mock(EntityManager.class);
        Query nativeQuery = mock(Query.class);
        when(entityManager.createNativeQuery("SELECT pg_advisory_xact_lock(:userId)"))
                .thenReturn(nativeQuery);
        when(nativeQuery.setParameter("userId", 77L)).thenReturn(nativeQuery);
        when(nativeQuery.getSingleResult()).thenReturn(null);
        ReflectionTestUtils.setField(service, "entityManager", entityManager);

        String supplierResult = service.executeWithLock(77L, () -> "pg-locked-ok");
        AtomicBoolean runnableRan = new AtomicBoolean(false);
        service.executeWithLock(77L, () -> runnableRan.set(true));

        assertThat(supplierResult).isEqualTo("pg-locked-ok");
        assertThat(runnableRan).isTrue();
    }

    @Test
    @DisplayName("executeWithLock on non-PostgreSQL serializes concurrent mutations for same userId")
    void executeWithLock_nonPostgresConcurrentSameUser_serializesAccess() throws Exception {
        UserAdvisoryLockService service = createService("H2");
        AtomicInteger activeInsideLock = new AtomicInteger(0);
        AtomicInteger maxConcurrent = new AtomicInteger(0);
        CountDownLatch startLatch = new CountDownLatch(1);

        try (ExecutorService executor = Executors.newFixedThreadPool(4)) {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < 8; i++) {
                futures.add(executor.submit(() -> {
                    startLatch.await(2, TimeUnit.SECONDS);
                    service.executeWithLock(999L, () -> {
                        int active = activeInsideLock.incrementAndGet();
                        maxConcurrent.accumulateAndGet(active, Math::max);
                        try {
                            Thread.sleep(10);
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
    @DisplayName("lockForUser and executeWithLock on non-PostgreSQL release ReentrantLock on transaction completion")
    void lockForUser_nonPostgresWithTransactionSynchronization_unlocksAfterCompletion() throws Exception {
        UserAdvisoryLockService service = createService("H2");
        TransactionSynchronizationManager.initSynchronization();

        service.lockForUser(12345L);
        String result = service.executeWithLock(12345L, () -> "locked-ok");

        assertThat(result).isEqualTo("locked-ok");
        List<TransactionSynchronization> synchronizations =
                TransactionSynchronizationManager.getSynchronizations();
        assertThat(synchronizations).hasSize(2);

        for (TransactionSynchronization sync : synchronizations) {
            sync.afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
        }
    }

    @Test
    @DisplayName("Null guards reject null userId and null actions")
    void lockAndExecute_nullArguments_throwNullPointerException() throws Exception {
        UserAdvisoryLockService service = createService("H2");

        assertThatThrownBy(() -> service.lockForUser(null))
                .isInstanceOf(NullPointerException.class)
                .hasMessageContaining("userId");
        assertThatThrownBy(() -> service.executeWithLock(1L, (Supplier<String>) null))
                .isInstanceOf(NullPointerException.class)
                .hasMessageContaining("action");
        assertThatThrownBy(() -> service.executeWithLock(1L, (Runnable) null))
                .isInstanceOf(NullPointerException.class)
                .hasMessageContaining("action");
    }

    @Test
    @DisplayName("lockForNamespaceKey on PostgreSQL executes two-key advisory lock when tx active")
    void lockForNamespaceKey_postgresWithActiveTx_executesTwoKeyPgAdvisoryLock() throws Exception {
        UserAdvisoryLockService service = createService("PostgreSQL");
        EntityManager entityManager = mock(EntityManager.class);
        Query nativeQuery = mock(Query.class);
        when(entityManager.createNativeQuery("SELECT pg_advisory_xact_lock(:namespace, :key)"))
                .thenReturn(nativeQuery);
        when(nativeQuery.setParameter("namespace", 0x46415343)).thenReturn(nativeQuery);
        when(nativeQuery.setParameter("key", 123)).thenReturn(nativeQuery);
        when(nativeQuery.getSingleResult()).thenReturn(null);
        ReflectionTestUtils.setField(service, "entityManager", entityManager);

        TransactionSynchronizationManager.setActualTransactionActive(true);
        service.lockForNamespaceKey(0x46415343, 123);

        verify(entityManager).createNativeQuery("SELECT pg_advisory_xact_lock(:namespace, :key)");
        verify(nativeQuery).setParameter("namespace", 0x46415343);
        verify(nativeQuery).setParameter("key", 123);
        verify(nativeQuery).getSingleResult();
    }

    @Test
    @DisplayName("lockForNamespaceKey on PostgreSQL throws when no active transaction exists")
    void lockForNamespaceKey_postgresWithoutActiveTx_throwsIllegalStateException()
            throws Exception {
        UserAdvisoryLockService service = createService("PostgreSQL");
        TransactionSynchronizationManager.setActualTransactionActive(false);

        assertThatThrownBy(() -> service.lockForNamespaceKey(0x46415343, 123))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("active transaction");
    }

    @Test
    @DisplayName("lockForNamespaceKey on H2 serializes same namespace+key and unlocks on completion")
    void lockForNamespaceKey_nonPostgresConcurrentSameKey_serializesAndUnlocks() throws Exception {
        UserAdvisoryLockService service = createService("H2");
        AtomicInteger activeInsideLock = new AtomicInteger(0);
        AtomicInteger maxConcurrent = new AtomicInteger(0);
        CountDownLatch startLatch = new CountDownLatch(1);

        try (ExecutorService executor = Executors.newFixedThreadPool(4)) {
            List<Future<?>> futures = new ArrayList<>();
            for (int i = 0; i < 6; i++) {
                futures.add(executor.submit(() -> {
                    startLatch.await(2, TimeUnit.SECONDS);
                    TransactionSynchronizationManager.initSynchronization();
                    try {
                        service.lockForNamespaceKey(0x46415343, 55);
                        int active = activeInsideLock.incrementAndGet();
                        maxConcurrent.accumulateAndGet(active, Math::max);
                        Thread.sleep(10);
                    } finally {
                        activeInsideLock.decrementAndGet();
                        for (TransactionSynchronization sync
                                : TransactionSynchronizationManager.getSynchronizations()) {
                            sync.afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
                        }
                        TransactionSynchronizationManager.clearSynchronization();
                    }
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
    @DisplayName("lockForNamespaceKey on H2 uses separate lock map from lockForUser")
    void lockForNamespaceKey_nonPostgres_isolatedFromLockForUser() throws Exception {
        UserAdvisoryLockService service = createService("H2");
        CountDownLatch userLockHeld = new CountDownLatch(1);
        CountDownLatch releaseUserLock = new CountDownLatch(1);
        AtomicBoolean namespaceLockAcquired = new AtomicBoolean(false);

        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            Future<?> userLockTask = executor.submit(() -> {
                TransactionSynchronizationManager.initSynchronization();
                try {
                    service.lockForUser(42L);
                    userLockHeld.countDown();
                    releaseUserLock.await(5, TimeUnit.SECONDS);
                } finally {
                    for (TransactionSynchronization sync
                            : TransactionSynchronizationManager.getSynchronizations()) {
                        sync.afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
                    }
                    TransactionSynchronizationManager.clearSynchronization();
                }
                return null;
            });

            assertThat(userLockHeld.await(2, TimeUnit.SECONDS)).isTrue();
            Future<?> namespaceLockTask = executor.submit(() -> {
                TransactionSynchronizationManager.initSynchronization();
                try {
                    service.lockForNamespaceKey(0, 42);
                    namespaceLockAcquired.set(true);
                } finally {
                    for (TransactionSynchronization sync
                            : TransactionSynchronizationManager.getSynchronizations()) {
                        sync.afterCompletion(TransactionSynchronization.STATUS_COMMITTED);
                    }
                    TransactionSynchronizationManager.clearSynchronization();
                }
                return null;
            });

            namespaceLockTask.get(2, TimeUnit.SECONDS);
            releaseUserLock.countDown();
            userLockTask.get(2, TimeUnit.SECONDS);
        }

        assertThat(namespaceLockAcquired).isTrue();
    }
}
