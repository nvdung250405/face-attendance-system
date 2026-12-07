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
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Bộ Khởi tạo Hệ thống & Tài khoản Quản trị Ban đầu (Bootstrap) theo ADR-0008 & FR-22.
 *
 * <p>Quy tắc cốt lõi:
 * <ul>
 *   <li>Thực thi dưới khóa giao dịch {@code pg_advisory_xact_lock} và chỉ chèn {@code ADMIN} đầu tiên
 *       khi {@code COUNT(users) == 0}.</li>
 *   <li>Đọc {@code BOOTSTRAP_ADMIN_EMAIL}, {@code BOOTSTRAP_ADMIN_PASSWORD},
 *       {@code BOOTSTRAP_ADMIN_FULL_NAME} và {@code BOOTSTRAP_ADMIN_CODE} (mặc định {@code ADMIN-001}).</li>
 *   <li>Không tự sinh mật khẩu ngẫu nhiên và không lưu mật khẩu thô trong bộ nhớ trường của bean;
 *       nếu thiếu {@code BOOTSTRAP_ADMIN_PASSWORD} thì ghi lỗi và bỏ qua an toàn.</li>
 *   <li>Gán cơ sở mặc định {@code SITE-HQ}, trạng thái {@code ACTIVE}/{@code NOT_CONSENTED} và ghi
 *       {@code AuditLog} ({@code BOOTSTRAP_ADMIN_CREATED}).</li>
 * </ul>
 */
@Slf4j
@Component
public class BootstrapInitializer implements ApplicationRunner {

    public static final String DEFAULT_ADMIN_EMAIL = "admin@fas.com";
    public static final String DEFAULT_ADMIN_CODE = "ADMIN-001";
    public static final String DEFAULT_ADMIN_NAME = "System Administrator";
    public static final String DEFAULT_SITE_CODE = "SITE-HQ";
    public static final int MIN_PASSWORD_LENGTH = 12;
    public static final long BOOTSTRAP_LOCK_KEY = 0L;

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final SiteRepository siteRepository;
    private final UserAdvisoryLockService userAdvisoryLockService;
    private final AuditService auditService;
    private final Clock clock;

    @Value("${fas.bootstrap.enabled:true}")
    private boolean enabled = true;

    @Value("${fas.bootstrap.admin-email:${BOOTSTRAP_ADMIN_EMAIL:}}")
    private String configuredAdminEmail;

    @Value("${fas.bootstrap.admin-password:${BOOTSTRAP_ADMIN_PASSWORD:}}")
    private String configuredAdminPassword;

    @Value("${fas.bootstrap.admin-code:${BOOTSTRAP_ADMIN_CODE:}}")
    private String configuredAdminCode;

    @Value("${fas.bootstrap.admin-full-name:${BOOTSTRAP_ADMIN_FULL_NAME:${fas.bootstrap.admin-name:${BOOTSTRAP_ADMIN_NAME:}}}}")
    private String configuredAdminFullName;

    @Autowired
    public BootstrapInitializer(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            SiteRepository siteRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            AuditService auditService) {
        this(userRepository, passwordEncoder, siteRepository, userAdvisoryLockService, auditService,
                Clock.systemDefaultZone());
    }

    public BootstrapInitializer(
            UserRepository userRepository,
            PasswordEncoder passwordEncoder,
            SiteRepository siteRepository,
            UserAdvisoryLockService userAdvisoryLockService,
            AuditService auditService,
            Clock clock) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.siteRepository = siteRepository;
        this.userAdvisoryLockService = userAdvisoryLockService;
        this.auditService = auditService;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    @Override
    public void run(ApplicationArguments args) {
        initializeAdmin();
    }

    /**
     * Thực thi khởi tạo tài khoản ADMIN ban đầu (Idempotent dưới {@code pg_advisory_xact_lock}).
     *
     * @return {@link Optional} chứa {@link User} vừa được khởi tạo, hoặc {@link Optional#empty()} nếu bỏ qua
     */
    @Transactional
    public Optional<User> initializeAdmin() {
        if (!enabled) {
            log.info("Bootstrap bị vô hiệu hóa qua cấu hình (fas.bootstrap.enabled=false).");
            return Optional.empty();
        }

        if (userAdvisoryLockService != null) {
            return userAdvisoryLockService.executeWithLock(BOOTSTRAP_LOCK_KEY, this::initializeAdminLocked);
        }
        return initializeAdminLocked();
    }

    private Optional<User> initializeAdminLocked() {
        if (userRepository.count() > 0) {
            log.info("Hệ thống đã có dữ liệu người dùng (count > 0). Bỏ qua bước bootstrap ADMIN.");
            return Optional.empty();
        }

        if (!StringUtils.hasText(configuredAdminPassword)) {
            log.error("Không thể bootstrap tài khoản ADMIN vì thiếu BOOTSTRAP_ADMIN_PASSWORD "
                    + "(fas.bootstrap.admin-password). Bỏ qua bước bootstrap an toàn.");
            return Optional.empty();
        }

        String rawPassword = configuredAdminPassword.trim();
        if (rawPassword.length() < MIN_PASSWORD_LENGTH) {
            throw new IllegalArgumentException(
                    "Mật khẩu bootstrap cung cấp phải có độ dài tối thiểu " + MIN_PASSWORD_LENGTH
                            + " ký tự (DD-SYS-022)");
        }

        String email = StringUtils.hasText(configuredAdminEmail)
                ? configuredAdminEmail.trim().toLowerCase(Locale.ROOT)
                : DEFAULT_ADMIN_EMAIL;
        String employeeCode = StringUtils.hasText(configuredAdminCode)
                ? configuredAdminCode.trim().toUpperCase(Locale.ROOT)
                : DEFAULT_ADMIN_CODE;
        String fullName = StringUtils.hasText(configuredAdminFullName)
                ? configuredAdminFullName.trim()
                : DEFAULT_ADMIN_NAME;

        Site defaultSite = siteRepository != null
                ? siteRepository.findBySiteCode(DEFAULT_SITE_CODE).orElse(null)
                : null;
        Set<Site> allowedSites = new LinkedHashSet<>();
        if (defaultSite != null) {
            allowedSites.add(defaultSite);
        }

        Instant now = clock.instant();
        User admin = User.builder()
                .employeeCode(employeeCode)
                .fullName(fullName)
                .email(email)
                .passwordHash(passwordEncoder.encode(rawPassword))
                .site(defaultSite)
                .allowedSites(allowedSites)
                .role(Role.ADMIN)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .tokenVersion(1)
                .department("IT")
                .createdAt(now)
                .updatedAt(now)
                .build();

        User saved = userRepository.save(admin);

        if (auditService != null) {
            Map<String, Object> afterState = new LinkedHashMap<>();
            afterState.put("id", saved.getId());
            afterState.put("employeeCode", saved.getEmployeeCode());
            afterState.put("fullName", saved.getFullName());
            afterState.put("email", saved.getEmail());
            afterState.put("siteCode", defaultSite != null ? defaultSite.getSiteCode() : null);
            afterState.put("role", saved.getRole().name());
            afterState.put("employmentStatus", saved.getEmploymentStatus().name());
            afterState.put("biometricStatus", saved.getBiometricStatus().name());
            afterState.put("passwordMustChange", false);
            auditService.logAudit(
                    "BOOTSTRAP_ADMIN_CREATED",
                    "USER",
                    String.valueOf(saved.getId()),
                    null,
                    afterState,
                    false);
        }

        log.info("Khởi tạo thành công tài khoản Quản trị viên đầu tiên: email={}, code={}, site={}",
                saved.getEmail(),
                saved.getEmployeeCode(),
                defaultSite != null ? defaultSite.getSiteCode() : "NONE");
        return Optional.of(saved);
    }

    public void setEnabled(boolean enabled) {
        this.enabled = enabled;
    }

    public void setConfiguredAdminEmail(String configuredAdminEmail) {
        this.configuredAdminEmail = configuredAdminEmail;
    }

    public void setConfiguredAdminPassword(String configuredAdminPassword) {
        this.configuredAdminPassword = configuredAdminPassword;
    }

    public void setConfiguredAdminCode(String configuredAdminCode) {
        this.configuredAdminCode = configuredAdminCode;
    }

    public void setConfiguredAdminFullName(String configuredAdminFullName) {
        this.configuredAdminFullName = configuredAdminFullName;
    }

    public void setConfiguredAdminName(String configuredAdminName) {
        this.configuredAdminFullName = configuredAdminName;
    }
}
