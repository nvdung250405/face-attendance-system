package com.fas.service;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.SQLException;
import java.util.Locale;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

/**
 * Serializes per-user attendance mutations using PostgreSQL transaction-scoped advisory locks
 * ({@code pg_advisory_xact_lock}) with a per-user {@link ReentrantLock} fallback on H2.
 */
@Service
public class UserAdvisoryLockService {

    private final boolean postgresBackend;
    private final ConcurrentHashMap<Long, ReentrantLock> inMemoryLocks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ReentrantLock> inMemoryNamespaceLocks = new ConcurrentHashMap<>();

    @PersistenceContext
    private EntityManager entityManager;

    public UserAdvisoryLockService(DataSource dataSource) {
        this.postgresBackend = detectPostgres(dataSource);
    }

    /**
     * Acquires a transaction-scoped advisory lock for the given user ID.
     *
     * <p>On PostgreSQL, invokes {@code SELECT pg_advisory_xact_lock(:userId)} on the active
     * transaction connection. On H2, acquires a per-user {@link ReentrantLock} that is released on
     * transaction completion when Spring transaction synchronization is active.
     */
    public void lockForUser(Long userId) {
        Objects.requireNonNull(userId, "userId must not be null");
        if (postgresBackend) {
            entityManager.createNativeQuery("SELECT pg_advisory_xact_lock(:userId)")
                    .setParameter("userId", userId)
                    .getSingleResult();
            return;
        }
        ReentrantLock lock = inMemoryLocks.computeIfAbsent(userId, ignored -> new ReentrantLock());
        lock.lock();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    lock.unlock();
                }
            });
        }
    }

    /**
     * Acquires a transaction-scoped two-key advisory lock for the given namespace and key.
     *
     * <p>On PostgreSQL, invokes {@code SELECT pg_advisory_xact_lock(:namespace, :key)} which uses
     * the two-argument {@code (int, int)} keyspace ({@code objsubid = 2}), strictly isolated from
     * single-argument {@code bigint} locks ({@code objsubid = 1}) such as
     * {@link #lockForUser(Long)} and {@code BootstrapInitializer.BOOTSTRAP_LOCK_KEY = 0L}.
     * Requires an active Spring transaction; otherwise throws {@link IllegalStateException}.
     *
     * <p>On H2 / non-PostgreSQL backends, acquires a {@link ReentrantLock} stored in a separate
     * namespace map and releases it in {@link TransactionSynchronization#afterCompletion(int)} when
     * transaction synchronization is active.
     */
    public void lockForNamespaceKey(int namespace, int key) {
        if (postgresBackend) {
            if (!TransactionSynchronizationManager.isActualTransactionActive()) {
                throw new IllegalStateException("Advisory transaction lock requires an active transaction");
            }
            entityManager.createNativeQuery("SELECT pg_advisory_xact_lock(:namespace, :key)")
                    .setParameter("namespace", namespace)
                    .setParameter("key", key)
                    .getSingleResult();
            return;
        }
        String lockKey = namespace + ":" + key;
        ReentrantLock lock = inMemoryNamespaceLocks.computeIfAbsent(lockKey, ignored -> new ReentrantLock());
        lock.lock();
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    lock.unlock();
                }
            });
        }
    }

    /**
     * Executes an action while holding the per-user lock, ensuring cleanup if no transaction
     * synchronization is active.
     */
    public <T> T executeWithLock(Long userId, Supplier<T> action) {
        Objects.requireNonNull(action, "action must not be null");
        if (postgresBackend) {
            lockForUser(userId);
            return action.get();
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            lockForUser(userId);
            return action.get();
        }
        ReentrantLock lock = inMemoryLocks.computeIfAbsent(userId, ignored -> new ReentrantLock());
        lock.lock();
        try {
            return action.get();
        } finally {
            lock.unlock();
        }
    }

    /**
     * Executes a void action while holding the per-user lock.
     */
    public void executeWithLock(Long userId, Runnable action) {
        Objects.requireNonNull(action, "action must not be null");
        executeWithLock(userId, () -> {
            action.run();
            return null;
        });
    }

    public boolean isPostgresBackend() {
        return postgresBackend;
    }

    private static boolean detectPostgres(DataSource dataSource) {
        try (Connection connection = dataSource.getConnection()) {
            String productName = connection.getMetaData().getDatabaseProductName();
            return productName != null && productName.toLowerCase(Locale.ROOT).contains("postgresql");
        } catch (SQLException ex) {
            throw new IllegalStateException("Failed to inspect database product name", ex);
        }
    }
}
