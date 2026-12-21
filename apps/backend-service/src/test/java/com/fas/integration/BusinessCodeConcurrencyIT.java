package com.fas.integration;

import com.fas.api.dto.department.DepartmentRequest;
import com.fas.api.dto.department.DepartmentResponse;
import com.fas.api.dto.kiosk.KioskProvisionResponse;
import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.CreateShiftRequest;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.response.CreateEmployeeResponse;
import com.fas.api.dto.response.ShiftResponse;
import com.fas.api.dto.site.SiteRequest;
import com.fas.api.dto.site.SiteResponse;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.service.AccountManagementService;
import com.fas.service.DepartmentService;
import com.fas.service.KioskAdminService;
import com.fas.service.ShiftManagementService;
import com.fas.service.SiteService;
import com.fas.service.UserAdvisoryLockService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Verifies PostgreSQL 16 concurrency safety of {@link BusinessCodeGenerator} and
 * {@link UserAdvisoryLockService#lockForNamespaceKey(int, int)}.
 */
class BusinessCodeConcurrencyIT extends AbstractPostgresIT {

    @Autowired
    private AccountManagementService accountManagementService;

    @Autowired
    private SiteService siteService;

    @Autowired
    private DepartmentService departmentService;

    @Autowired
    private ShiftManagementService shiftManagementService;

    @Autowired
    private KioskAdminService kioskAdminService;

    @Autowired
    private UserAdvisoryLockService advisoryLockService;

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Test
    @DisplayName("10 concurrent employee auto-code creations succeed with unique EMP-ENG-YY#### codes")
    void concurrentEmployeeAutoCodeProvisioning() throws Exception {
        SiteResponse site = siteService.createSite(
                new SiteRequest(null, "Chi nhánh Hà Nội", "Asia/Ho_Chi_Minh", true));
        DepartmentResponse department = departmentService.createDepartment(
                new DepartmentRequest(null, "Phòng Kỹ thuật", site.id(), true));

        int threads = 10;
        Set<String> codes = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            CreateEmployeeResponse response = accountManagementService.createEmployee(
                    new CreateEmployeeRequest(
                            null,
                            "Nhân sự kiểm thử " + index,
                            "emp.conc." + index + "@fas.test",
                            site.id(),
                            List.of(site.id()),
                            department.id()));
            codes.add(response.employeeCode());
        });

        assertThat(codes).hasSize(threads);
        assertThat(codes).allSatisfy(code -> assertThat(code).matches("EMP-ENG-\\d{2}\\d{4}"));
    }

    @Test
    @DisplayName("8 concurrent site, department, shift, and kiosk creations produce unique codes")
    void concurrentSiteDepartmentShiftKioskAutoCodeProvisioning() throws Exception {
        int threads = 8;

        Set<String> siteCodes = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            SiteResponse site = siteService.createSite(
                    new SiteRequest(null, "Chi nhánh Đà Nẵng", "Asia/Ho_Chi_Minh", true));
            siteCodes.add(site.siteCode());
        });
        assertThat(siteCodes).hasSize(threads);
        assertThat(siteCodes).allSatisfy(code -> assertThat(code).startsWith("SITE-DN-"));

        SiteResponse baseSite = siteService.createSite(
                new SiteRequest(null, "Trụ sở chính", "Asia/Ho_Chi_Minh", true));

        Set<String> departmentCodes = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            DepartmentResponse dept = departmentService.createDepartment(
                    new DepartmentRequest(null, "Phòng Kỹ thuật", baseSite.id(), true));
            departmentCodes.add(dept.departmentCode());
        });
        assertThat(departmentCodes).hasSize(threads);
        assertThat(departmentCodes).allSatisfy(code -> assertThat(code).startsWith("DEPT-ENG-"));

        Set<String> shiftCodes = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            ShiftResponse shift = shiftManagementService.createShift(
                    new CreateShiftRequest(
                            null,
                            "Ca Hành Chính",
                            LocalTime.of(8, 0),
                            LocalTime.of(17, 0),
                            15));
            shiftCodes.add(shift.shiftCode());
        });
        assertThat(shiftCodes).hasSize(threads);
        assertThat(shiftCodes).allSatisfy(code -> assertThat(code).startsWith("SHF-HC-0817"));

        Set<String> regularKioskIds = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            KioskProvisionResponse provisioned = kioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest(null, baseSite.id(), "Cổng chính Hà Nội", 24));
            regularKioskIds.add(provisioned.kiosk().id());
        });
        assertThat(regularKioskIds).hasSize(threads);
        assertThat(regularKioskIds).allSatisfy(id -> assertThat(id).startsWith("KSK-HN-"));

        Set<String> floorKioskIds = ConcurrentHashMap.newKeySet();
        runConcurrently(threads, index -> {
            KioskProvisionResponse provisioned = kioskAdminService.registerKioskProvision(
                    new RegisterKioskRequest(
                            null, baseSite.id(), "Văn phòng Hồ Chí Minh - Tầng 5", 24));
            floorKioskIds.add(provisioned.kiosk().id());
        });
        assertThat(floorKioskIds).hasSize(threads);
        assertThat(floorKioskIds).allSatisfy(id -> assertThat(id).startsWith("KSK-HCM-FL05"));
    }

    @Test
    @DisplayName("Two-key namespace lock isolates from single-key user lock and blocks same key")
    void twoKeyNamespaceLockIsolatesFromSingleKeyUserLock() throws Exception {
        TransactionTemplate txTemplate = new TransactionTemplate(transactionManager);
        txTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);

        try (ExecutorService executor = Executors.newFixedThreadPool(2)) {
            // Part 1: TX1 holds single-key lockForUser(42L), TX2 acquires (0, 42) immediately.
            CountDownLatch userLockHeld = new CountDownLatch(1);
            CountDownLatch releaseUserLock = new CountDownLatch(1);
            AtomicBoolean namespacePassedWhileUserLocked = new AtomicBoolean(false);

            Future<?> tx1User = executor.submit(() -> txTemplate.executeWithoutResult(status -> {
                advisoryLockService.lockForUser(42L);
                userLockHeld.countDown();
                awaitQuietly(releaseUserLock, 10);
            }));

            assertThat(userLockHeld.await(5, TimeUnit.SECONDS)).isTrue();
            Future<?> tx2Namespace = executor.submit(() -> txTemplate.executeWithoutResult(status -> {
                advisoryLockService.lockForNamespaceKey(0, 42);
                namespacePassedWhileUserLocked.set(true);
            }));

            tx2Namespace.get(3, TimeUnit.SECONDS);
            assertThat(namespacePassedWhileUserLocked).isTrue();
            releaseUserLock.countDown();
            tx1User.get(5, TimeUnit.SECONDS);

            // Part 2: TX1 holds (FASC, 99), TX2 must wait until TX1 commits.
            CountDownLatch firstHeld = new CountDownLatch(1);
            CountDownLatch releaseFirst = new CountDownLatch(1);
            CountDownLatch secondAcquired = new CountDownLatch(1);

            Future<?> tx1Code = executor.submit(() -> txTemplate.executeWithoutResult(status -> {
                advisoryLockService.lockForNamespaceKey(
                        BusinessCodeGenerator.ADVISORY_LOCK_NAMESPACE, 99);
                firstHeld.countDown();
                awaitQuietly(releaseFirst, 10);
            }));

            assertThat(firstHeld.await(5, TimeUnit.SECONDS)).isTrue();
            Future<?> tx2Code = executor.submit(() -> txTemplate.executeWithoutResult(status -> {
                advisoryLockService.lockForNamespaceKey(
                        BusinessCodeGenerator.ADVISORY_LOCK_NAMESPACE, 99);
                secondAcquired.countDown();
            }));

            assertThat(secondAcquired.await(300, TimeUnit.MILLISECONDS)).isFalse();
            releaseFirst.countDown();
            tx1Code.get(5, TimeUnit.SECONDS);
            tx2Code.get(5, TimeUnit.SECONDS);
            assertThat(secondAcquired.getCount()).isZero();
        }
    }

    @FunctionalInterface
    private interface IndexedRunnable {
        void run(int index) throws Exception;
    }

    private void runConcurrently(int threads, IndexedRunnable task) throws Exception {
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();

        try (ExecutorService executor = Executors.newFixedThreadPool(threads)) {
            for (int i = 0; i < threads; i++) {
                final int index = i;
                futures.add(executor.submit(() -> {
                    ready.countDown();
                    assertThat(start.await(10, TimeUnit.SECONDS)).isTrue();
                    task.run(index);
                    return null;
                }));
            }
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            start.countDown();
            for (Future<?> future : futures) {
                future.get(30, TimeUnit.SECONDS);
            }
        }
    }

    private static void awaitQuietly(CountDownLatch latch, long timeoutSeconds) {
        try {
            assertThat(latch.await(timeoutSeconds, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while holding advisory lock", ex);
        }
    }
}
