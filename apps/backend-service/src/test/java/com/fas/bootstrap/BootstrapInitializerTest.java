package com.fas.bootstrap;

import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.UserAdvisoryLockService;
import com.fas.service.audit.AuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Optional;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử Bộ Khởi tạo Hệ thống An toàn & Idempotent Bootstrap theo ADR-0008 & FR-22.
 */
@ExtendWith(MockitoExtension.class)
class BootstrapInitializerTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private UserAdvisoryLockService userAdvisoryLockService;

    @Mock
    private AuditService auditService;

    private final Clock clock = Clock.fixed(Instant.parse("2026-10-11T10:00:00Z"), ZoneId.of("UTC"));

    private BootstrapInitializer bootstrapInitializer;

    @BeforeEach
    void setUp() {
        lenient().when(userAdvisoryLockService.executeWithLock(eq(BootstrapInitializer.BOOTSTRAP_LOCK_KEY), any(Supplier.class)))
                .thenAnswer(inv -> {
                    Supplier<?> supplier = inv.getArgument(1);
                    return supplier.get();
                });
        bootstrapInitializer = new BootstrapInitializer(
                userRepository, passwordEncoder, siteRepository, userAdvisoryLockService, auditService, clock);
    }

    @Test
    @DisplayName("ADR-0008: Khi COUNT(users) == 0 và có BOOTSTRAP_ADMIN_PASSWORD >= 12 ký tự -> tạo ADMIN gán SITE-HQ và ghi AuditLog")
    void initializeAdmin_EmptyDatabaseWithConfiguredPassword_CreatesAdminUnderLock() {
        Site hqSite = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Headquarters").isActive(true).build();
        bootstrapInitializer.setConfiguredAdminPassword("CustomAdminPass2026!");
        bootstrapInitializer.setConfiguredAdminEmail("root@company.com");
        bootstrapInitializer.setConfiguredAdminCode("ADMIN-999");
        bootstrapInitializer.setConfiguredAdminFullName("Root Admin");

        when(userRepository.count()).thenReturn(0L);
        when(siteRepository.findBySiteCode("SITE-HQ")).thenReturn(Optional.of(hqSite));
        when(passwordEncoder.encode("CustomAdminPass2026!")).thenReturn("$2a$12$hashed_CustomAdminPass2026!");
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(100L);
            return u;
        });

        Optional<User> result = bootstrapInitializer.initializeAdmin();

        assertThat(result).isPresent();
        verify(userAdvisoryLockService).executeWithLock(eq(BootstrapInitializer.BOOTSTRAP_LOCK_KEY), any(Supplier.class));

        ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
        verify(userRepository, times(1)).save(captor.capture());

        User created = captor.getValue();
        assertThat(created.getEmail()).isEqualTo("root@company.com");
        assertThat(created.getEmployeeCode()).isEqualTo("ADMIN-999");
        assertThat(created.getFullName()).isEqualTo("Root Admin");
        assertThat(created.getRole()).isEqualTo(Role.ADMIN);
        assertThat(created.getStatus()).isEqualTo(EmployeeStatus.ACTIVE);
        assertThat(created.getEmploymentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
        assertThat(created.getBiometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
        assertThat(created.getSite()).isEqualTo(hqSite);
        assertThat(created.getAllowedSites()).containsExactly(hqSite);
        assertThat(created.getPasswordHash()).isEqualTo("$2a$12$hashed_CustomAdminPass2026!");

        verify(auditService).logAudit(
                eq("BOOTSTRAP_ADMIN_CREATED"), eq("USER"), eq("100"), eq(null), any(), anyBoolean());
    }

    @Test
    @DisplayName("ADR-0008: Idempotent - Khi COUNT(users) > 0 thì bỏ qua hoàn toàn")
    void initializeAdmin_UsersAlreadyExist_DoesNotCreateAccount() {
        bootstrapInitializer.setConfiguredAdminPassword("CustomAdminPass2026!");
        when(userRepository.count()).thenReturn(1L);

        Optional<User> result = bootstrapInitializer.initializeAdmin();

        assertThat(result).isEmpty();
        verify(userAdvisoryLockService).executeWithLock(eq(BootstrapInitializer.BOOTSTRAP_LOCK_KEY), any(Supplier.class));
        verify(userRepository, never()).save(any());
        verify(auditService, never()).logAudit(any(), any(), any(), any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("ADR-0008: Thiếu BOOTSTRAP_ADMIN_PASSWORD khi COUNT(users) == 0 -> không tự sinh mật khẩu ngẫu nhiên, bỏ qua an toàn")
    void initializeAdmin_MissingPassword_SkipsCleanlyWithoutGeneratingPassword() {
        bootstrapInitializer.setConfiguredAdminPassword("   ");
        when(userRepository.count()).thenReturn(0L);

        Optional<User> result = bootstrapInitializer.initializeAdmin();

        assertThat(result).isEmpty();
        verify(userRepository, never()).save(any());
        verify(passwordEncoder, never()).encode(any());
        verify(auditService, never()).logAudit(any(), any(), any(), any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("DD-SYS-022: Mật khẩu bootstrap ngắn hơn 12 ký tự bị từ chối")
    void initializeAdmin_PasswordTooShort_ThrowsException() {
        bootstrapInitializer.setConfiguredAdminPassword("shortpass1");
        when(userRepository.count()).thenReturn(0L);

        assertThatThrownBy(() -> bootstrapInitializer.initializeAdmin())
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("tối thiểu 12 ký tự");

        verify(userRepository, never()).save(any());
    }

    @Test
    @DisplayName("Khi bootstrap bị vô hiệu hóa (fas.bootstrap.enabled=false) thì không chạy và không khóa")
    void initializeAdmin_Disabled_DoesNotCreateAccount() {
        bootstrapInitializer.setEnabled(false);

        Optional<User> result = bootstrapInitializer.initializeAdmin();

        assertThat(result).isEmpty();
        verify(userAdvisoryLockService, never()).executeWithLock(any(), any(Supplier.class));
        verify(userRepository, never()).save(any());
    }
}
