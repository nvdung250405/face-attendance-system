package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.PageResponse;
import com.fas.api.dto.event.GalleryUpdateEvent;
import com.fas.api.dto.request.ChangePasswordRequest;
import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.EmployeeSearchCriteria;
import com.fas.api.dto.request.UpdateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeStatusRequest;
import com.fas.api.dto.response.CreateEmployeeResponse;
import com.fas.api.dto.response.EmployeeItem;
import com.fas.api.websocket.StompErrorPayload;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.crypto.BiometricCryptoService;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.Department;
import com.fas.data.entity.RefreshToken;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.PoseType;
import com.fas.data.enums.Role;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.RefreshTokenRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.CurrentUserService;
import com.fas.security.jwt.JwtAuthenticationFilter;
import com.fas.security.websocket.StompSessionRegistry;
import com.fas.service.audit.AuditContextHolder;
import com.fas.service.audit.AuditService;
import com.fas.service.audit.Auditable;
import jakarta.persistence.criteria.Predicate;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Dịch vụ Quản lý Hồ sơ Nhân sự & Vòng đời Mật khẩu
 * (TASK-BE-024, BLD-BE-019, SOL-BE-014, FR-BE-010, FR-BE-011, DD-BE-013, ADR-0003, ADR-0007).
 */
@Slf4j
@Service
public class AccountManagementService {

    private static final String UPPER = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private static final String LOWER = "abcdefghijklmnopqrstuvwxyz";
    private static final String DIGITS = "0123456789";
    private static final String SPECIAL = "!@#$%^&*";
    private static final String ALL_CHARS = UPPER + LOWER + DIGITS + SPECIAL;
    private static final int TEMP_PASSWORD_LENGTH = 12;
    private static final String DEFAULT_SITE_CODE = "SITE-HQ";
    private static final Map<EmploymentStatus, Set<EmploymentStatus>> ALLOWED_EMPLOYMENT_TRANSITIONS =
            createAllowedEmploymentTransitions();

    private static Map<EmploymentStatus, Set<EmploymentStatus>> createAllowedEmploymentTransitions() {
        Map<EmploymentStatus, Set<EmploymentStatus>> transitions = new EnumMap<>(EmploymentStatus.class);
        transitions.put(EmploymentStatus.ACTIVE,
                EnumSet.of(EmploymentStatus.SUSPENDED, EmploymentStatus.TERMINATED));
        transitions.put(EmploymentStatus.SUSPENDED,
                EnumSet.of(EmploymentStatus.ACTIVE, EmploymentStatus.TERMINATED));
        transitions.put(EmploymentStatus.TERMINATED, EnumSet.noneOf(EmploymentStatus.class));
        return transitions;
    }

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final BiometricTemplateRepository biometricTemplateRepository;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final BusinessCodeGenerator businessCodeGenerator;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final SiteRepository siteRepository;
    private final DepartmentRepository departmentRepository;
    private final BiometricCryptoService biometricCryptoService;
    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final CurrentUserService currentUserService;
    private final AuditService auditService;
    private final StompSessionRegistry stompSessionRegistry;
    private final SecureRandom secureRandom = new SecureRandom();

    @Autowired
    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            BusinessCodeGenerator businessCodeGenerator,
            StompEventBroadcaster stompEventBroadcaster,
            SiteRepository siteRepository,
            DepartmentRepository departmentRepository,
            BiometricCryptoService biometricCryptoService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            CurrentUserService currentUserService,
            AuditService auditService,
            @Autowired(required = false) StompSessionRegistry stompSessionRegistry) {
        this(userRepository, refreshTokenRepository, biometricTemplateRepository, passwordEncoder,
                Clock.systemDefaultZone(), businessCodeGenerator, stompEventBroadcaster,
                siteRepository, departmentRepository, biometricCryptoService,
                jwtAuthenticationFilter, currentUserService, auditService, stompSessionRegistry);
    }

    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator) {
        this(userRepository, refreshTokenRepository, biometricTemplateRepository, passwordEncoder,
                clock, businessCodeGenerator, null, null, null, null, null, null, null, null);
    }

    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator,
            StompEventBroadcaster stompEventBroadcaster) {
        this(userRepository, refreshTokenRepository, biometricTemplateRepository, passwordEncoder,
                clock, businessCodeGenerator, stompEventBroadcaster, null, null, null, null, null, null, null);
    }

    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            Clock clock) {
        this(userRepository, refreshTokenRepository, biometricTemplateRepository, passwordEncoder,
                clock, new BusinessCodeGenerator(null, null, userRepository, clock));
    }

    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator,
            StompEventBroadcaster stompEventBroadcaster,
            SiteRepository siteRepository,
            DepartmentRepository departmentRepository,
            BiometricCryptoService biometricCryptoService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            CurrentUserService currentUserService,
            AuditService auditService) {
        this(userRepository, refreshTokenRepository, biometricTemplateRepository, passwordEncoder,
                clock, businessCodeGenerator, stompEventBroadcaster, siteRepository, departmentRepository,
                biometricCryptoService, jwtAuthenticationFilter, currentUserService, auditService, null);
    }

    public AccountManagementService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            BiometricTemplateRepository biometricTemplateRepository,
            PasswordEncoder passwordEncoder,
            Clock clock,
            BusinessCodeGenerator businessCodeGenerator,
            StompEventBroadcaster stompEventBroadcaster,
            SiteRepository siteRepository,
            DepartmentRepository departmentRepository,
            BiometricCryptoService biometricCryptoService,
            JwtAuthenticationFilter jwtAuthenticationFilter,
            CurrentUserService currentUserService,
            AuditService auditService,
            StompSessionRegistry stompSessionRegistry) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.biometricTemplateRepository = biometricTemplateRepository;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.businessCodeGenerator = businessCodeGenerator;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.siteRepository = siteRepository;
        this.departmentRepository = departmentRepository;
        this.biometricCryptoService = biometricCryptoService;
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.currentUserService = currentUserService;
        this.auditService = auditService;
        this.stompSessionRegistry = stompSessionRegistry;
    }

    /**
     * Khởi tạo hồ sơ nhân sự với trạng thái {@code ACTIVE} và sinh trắc học {@code NOT_CONSENTED}
     * (FR-BE-010, ADR-0007).
     *
     * @param request dữ liệu tạo hồ sơ
     * @return thông tin hồ sơ nhân sự vừa khởi tạo
     */
    @Auditable(action = "CREATE_EMPLOYEE", entityType = "USER", entityId = "#result.employeeId")
    @Transactional
    public CreateEmployeeResponse createEmployee(CreateEmployeeRequest request) {
        if (request == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Dữ liệu tạo nhân viên không được để trống");
        }

        Department departmentEntity = resolveDepartment(request.departmentId());
        String departmentName = StringUtils.hasText(request.department())
                ? request.department().trim()
                : (departmentEntity != null ? departmentEntity.getDepartmentName() : null);

        String employeeCode;
        if (StringUtils.hasText(request.employeeCode())) {
            employeeCode = request.employeeCode().trim().toUpperCase();
            if (userRepository.existsByEmployeeCode(employeeCode)) {
                log.warn("Từ chối tạo hồ sơ: Mã nhân viên '{}' đã tồn tại", employeeCode);
                throw new ApiException(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS, "Mã nhân viên đã tồn tại: " + employeeCode);
            }
        } else {
            employeeCode = businessCodeGenerator.generateEmployeeCode(departmentName);
        }

        String email = request.email() != null ? request.email().trim().toLowerCase() : "";

        // 1. Kiểm tra trùng lặp email (HTTP 409)
        if (userRepository.existsByEmail(email)) {
            log.warn("Từ chối tạo hồ sơ: Email '{}' đã tồn tại", email);
            throw new ApiException(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS, "Email đã tồn tại: " + email);
        }

        Site primarySite = resolveSiteForCreate(request.siteId());
        Set<Site> allowedSites = resolveAllowedSites(request.allowedSiteIds());

        // 2. Sử dụng initialPassword nếu cung cấp, ngược lại sinh mật khẩu tạm ngẫu nhiên
        String temporaryPassword = null;
        String rawPassword;
        if (StringUtils.hasText(request.initialPassword())) {
            rawPassword = request.initialPassword();
            if (rawPassword.length() < 8) {
                throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mật khẩu khởi tạo phải có tối thiểu 8 ký tự");
            }
        } else {
            temporaryPassword = generateTemporaryPassword();
            rawPassword = temporaryPassword;
        }
        String passwordHash = passwordEncoder.encode(rawPassword);

        // 3. Khởi tạo đối tượng User theo ADR-0007 (ACTIVE + NOT_CONSENTED)
        User user = User.builder()
                .employeeCode(employeeCode)
                .fullName(request.fullName().trim())
                .email(email)
                .passwordHash(passwordHash)
                .site(primarySite)
                .allowedSites(allowedSites)
                .departmentRef(departmentEntity)
                .department(departmentName)
                .role(request.role() != null ? request.role() : Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .biometricStatus(BiometricStatus.NOT_CONSENTED)
                .tokenVersion(1)
                .build();

        User saved = userRepository.save(user);
        log.info("Khởi tạo hồ sơ nhân sự thành công: ID={}, EmployeeCode={}, Email={}, Role={}",
                saved.getId(), saved.getEmployeeCode(), saved.getEmail(), saved.getRole());

        List<Long> allowedSiteIds = saved.getAllowedSites() != null
                ? saved.getAllowedSites().stream().map(Site::getId).sorted().toList()
                : List.of();
        OffsetDateTime pinLockedUntil = saved.getPinLockedUntil() != null
                ? OffsetDateTime.ofInstant(saved.getPinLockedUntil(), TimeConstants.VIETNAM_ZONE)
                : null;
        OffsetDateTime createdAt = saved.getCreatedAt() != null
                ? saved.getCreatedAt().atZone(clock.getZone()).toOffsetDateTime()
                : OffsetDateTime.now(clock);

        return new CreateEmployeeResponse(
                saved.getId(),
                saved.getEmployeeCode(),
                saved.getFullName(),
                saved.getEmail(),
                saved.getSite() != null ? saved.getSite().getId() : null,
                allowedSiteIds,
                saved.getDepartmentRef() != null ? saved.getDepartmentRef().getId() : null,
                saved.getRole(),
                saved.getStatus(),
                saved.getEmploymentStatus(),
                saved.getBiometricStatus(),
                saved.getTerminatedDate(),
                pinLockedUntil,
                saved.getDepartment(),
                temporaryPassword,
                createdAt);
    }

    /**
     * Cập nhật thông tin hồ sơ nhân sự (họ tên, email, cơ sở, phòng ban, vai trò)
     * (FR-BE-010, API-BE-018, SOL-BE-014).
     *
     * @param employeeId định danh nhân viên cần cập nhật
     * @param request    dữ liệu cập nhật
     * @return hồ sơ nhân viên sau cập nhật
     */
    @Auditable(action = "UPDATE_EMPLOYEE", entityType = "USER", entityId = "#employeeId")
    @Transactional
    public EmployeeItem updateEmployeeProfile(Long employeeId, UpdateEmployeeRequest request) {
        User user = userRepository.findById(employeeId)
                .orElseThrow(() -> {
                    log.warn("Không tìm thấy nhân sự ID={}", employeeId);
                    return new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                            "Không tìm thấy nhân viên ID=" + employeeId);
                });

        // Chụp trạng thái trước khi sửa vào AuditContextHolder
        AuditContextHolder.setBeforeState(mapToAuditState(user));

        Set<Long> previousSiteIds = collectUserSiteIds(user);
        boolean siteScopeChanged = false;
        boolean roleChanged = false;

        if (request != null) {
            if (StringUtils.hasText(request.email())) {
                String newEmail = request.email().trim().toLowerCase();
                if (!newEmail.equalsIgnoreCase(user.getEmail())) {
                    if (userRepository.existsByEmail(newEmail)) {
                        log.warn("Cập nhật thất bại: Email '{}' đã được sử dụng bởi tài khoản khác", newEmail);
                        throw new ApiException(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS, "Email đã tồn tại: " + newEmail);
                    }
                    evictTokenVersionCache(user);
                    user.setEmail(newEmail);
                }
            }

            if (StringUtils.hasText(request.fullName())) {
                user.setFullName(request.fullName().trim());
            }

            if (request.siteId() != null) {
                Site newSite = resolveSiteRequired(request.siteId());
                if (user.getSite() == null || !request.siteId().equals(user.getSite().getId())) {
                    siteScopeChanged = true;
                }
                user.setSite(newSite);
            }

            if (request.allowedSiteIds() != null) {
                user.setAllowedSites(resolveAllowedSites(request.allowedSiteIds()));
                siteScopeChanged = true;
            }

            if (request.departmentId() != null) {
                Department dept = resolveDepartment(request.departmentId());
                user.setDepartmentRef(dept);
                if (request.department() == null && dept != null) {
                    user.setDepartment(dept.getDepartmentName());
                }
            }

            if (request.department() != null) {
                user.setDepartment(StringUtils.hasText(request.department()) ? request.department().trim() : null);
            }

            if (request.role() != null && request.role() != user.getRole()) {
                User actor = resolveCurrentActor();
                if (actor != null && actor.getRole() == Role.HR_MANAGER) {
                    throw new ApiException(ApiErrorCode.SOD_VIOLATION,
                            "HR_MANAGER không có quyền thay đổi vai trò tài khoản");
                }
                Role oldRole = user.getRole();
                Role newRole = request.role();
                if (oldRole == Role.ADMIN && newRole != Role.ADMIN && isUserActive(user)) {
                    ensureNotLastActiveAdmin(employeeId);
                }
                user.setRole(newRole);
                incrementTokenVersion(user);
                roleChanged = true;
            }
        }

        User saved = userRepository.save(user);
        if (roleChanged) {
            disconnectStompSessions(employeeId, StompErrorPayload.CODE_ROLE_CHANGED,
                    "Vai trò tài khoản đã được cập nhật");
            revokeAllRefreshTokensForUser(employeeId);
            evictTokenVersionCache(saved);
        }
        if (siteScopeChanged && saved.getBiometricStatus() == BiometricStatus.ENROLLED) {
            broadcastRemovedSitesIfAny(saved, previousSiteIds);
            broadcastActiveTemplatesIfPresent(saved);
        }

        log.info("Cập nhật hồ sơ nhân sự thành công: ID={}, Email={}", saved.getId(), saved.getEmail());
        return toEmployeeItem(saved);
    }

    /**
     * Vô hiệu hóa hoặc cập nhật trạng thái công tác của nhân sự theo ngữ cảnh bảo mật hiện tại.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public EmployeeItem updateEmployeeStatus(Long employeeId, UpdateEmployeeStatusRequest request) {
        return updateEmployeeStatus(employeeId, request, resolveCurrentActor());
    }

    /**
     * Vô hiệu hóa hoặc cập nhật trạng thái công tác của nhân sự với định danh tác nhân tường minh.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public EmployeeItem updateEmployeeStatus(
            Long employeeId,
            UpdateEmployeeStatusRequest request,
            Long actorUserId) {
        User actor = actorUserId != null
                ? userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy người thao tác ID=" + actorUserId))
                : resolveCurrentActor();
        return updateEmployeeStatus(employeeId, request, actor);
    }

    private EmployeeItem updateEmployeeStatus(
            Long employeeId,
            UpdateEmployeeStatusRequest request,
            User actor) {
        if (request == null || (request.resolvedEmploymentStatus() == null && request.resolvedLegacyStatus() == null)) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Trạng thái nhân sự không được để trống");
        }
        if (request.resolvedLegacyStatus() == EmployeeStatus.PENDING_CONSENT) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Không thể chuyển trạng thái nhân sự về PENDING_CONSENT");
        }

        User user = userRepository.findById(employeeId)
                .orElseThrow(() -> {
                    log.warn("Không tìm thấy nhân sự ID={}", employeeId);
                    return new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                            "Không tìm thấy nhân viên ID=" + employeeId);
                });

        boolean isFallbackOverride = actor != null && actor.getRole() == Role.ADMIN;

        // 1. No Self-Approval (ADR-0007)
        if (actor != null && actor.getId().equals(user.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", employeeId, null,
                    Map.of("actorId", actor.getId(), "targetUserId", user.getId(),
                            "operation", "UPDATE_EMPLOYEE_STATUS"),
                    isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự thay đổi trạng thái công tác của chính mình");
        }

        // 2. HR_MANAGER SoD boundary (ADR-0007)
        if (actor != null && actor.getRole() == Role.HR_MANAGER && user.getRole() != Role.EMPLOYEE) {
            recordAudit("SOD_VIOLATION_BLOCKED", employeeId, null,
                    Map.of("actorId", actor.getId(), "actorRole", actor.getRole().name(),
                            "targetUserId", user.getId(), "targetRole", user.getRole().name(),
                            "operation", "UPDATE_EMPLOYEE_STATUS"),
                    false);
            throw new ApiException(ApiErrorCode.SOD_VIOLATION,
                    "HR_MANAGER chỉ được phép cập nhật trạng thái cho tài khoản EMPLOYEE");
        }

        Map<String, Object> beforeState = mapToAuditState(user);

        EmploymentStatus currentStatus = resolveEffectiveEmploymentStatus(user);
        EmploymentStatus newStatus = request.resolvedEmploymentStatus();

        if (currentStatus == newStatus) {
            return toEmployeeItem(user);
        }

        Set<EmploymentStatus> allowedTargets = ALLOWED_EMPLOYMENT_TRANSITIONS
                .getOrDefault(currentStatus, EnumSet.noneOf(EmploymentStatus.class));
        if (!allowedTargets.contains(newStatus)) {
            log.warn("Từ chối chuyển trạng thái nhân sự ID={} từ {} sang {}", employeeId, currentStatus, newStatus);
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                    "Không thể chuyển trạng thái nhân sự từ " + currentStatus + " sang " + newStatus);
        }

        if (user.getRole() == Role.ADMIN && currentStatus == EmploymentStatus.ACTIVE
                && newStatus != EmploymentStatus.ACTIVE) {
            ensureNotLastActiveAdmin(employeeId);
        }

        user.setEmploymentStatus(newStatus);
        user.setStatus(toLegacyStatus(newStatus));

        if (newStatus == EmploymentStatus.TERMINATED) {
            LocalDate terminatedDate = request.terminatedDate() != null
                    ? request.terminatedDate()
                    : LocalDate.now(clock);
            user.setTerminatedDate(terminatedDate);
            user.setRole(Role.EMPLOYEE);
            incrementTokenVersion(user);
            disconnectStompSessions(employeeId, StompErrorPayload.CODE_SESSION_REVOKED,
                    "Tài khoản nhân sự đã bị chấm dứt hoạt động");
            revokeAllRefreshTokensForUser(employeeId);
            biometricTemplateRepository.deactivateAllByUserId(employeeId);
            broadcastBiometricRevoked(employeeId, "EMPLOYEE_TERMINATED");
            log.info("Đã vô hiệu hóa nhân sự ID={}, kích hoạt mốc thôi việc {}", employeeId, terminatedDate);
        } else if (newStatus == EmploymentStatus.SUSPENDED) {
            incrementTokenVersion(user);
            disconnectStompSessions(employeeId, StompErrorPayload.CODE_SESSION_REVOKED,
                    "Tài khoản nhân sự đã bị tạm đình chỉ");
            revokeAllRefreshTokensForUser(employeeId);
            biometricTemplateRepository.deactivateAllByUserId(employeeId);
            broadcastBiometricRevoked(employeeId, "EMPLOYEE_SUSPENDED");
            log.info("Đã tạm đình chỉ nhân sự ID={}", employeeId);
        } else if (newStatus == EmploymentStatus.ACTIVE) {
            user.setTerminatedDate(null);
            incrementTokenVersion(user);
            reactivateBiometricsIfEnrolled(user);
            log.info("Đã kích hoạt lại nhân sự ID={}", employeeId);
        }

        User saved = userRepository.save(user);
        evictTokenVersionCache(saved);

        Map<String, Object> afterState = mapToAuditState(saved);
        if (StringUtils.hasText(request.reason())) {
            afterState.put("reason", request.reason().trim());
        }
        recordAudit("UPDATE_EMPLOYEE_STATUS", saved.getId(), beforeState, afterState, isFallbackOverride);
        return toEmployeeItem(saved);
    }

    private void reactivateBiometricsIfEnrolled(User user) {
        if (user.getBiometricStatus() != BiometricStatus.ENROLLED) {
            return;
        }
        List<BiometricTemplate> userTemplates = biometricTemplateRepository.findByUserId(user.getId());
        if (userTemplates == null || userTemplates.isEmpty()) {
            return;
        }

        List<BiometricTemplate> latestThree = userTemplates.stream()
                .sorted(Comparator
                        .comparing(BiometricTemplate::getCreatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
                        .thenComparing(BiometricTemplate::getId, Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(3)
                .toList();

        latestThree.forEach(t -> t.setIsActive(true));
        biometricTemplateRepository.saveAll(latestThree);
        broadcastTemplatesAdded(user, latestThree);
    }

    private void broadcastActiveTemplatesIfPresent(User user) {
        List<BiometricTemplate> activeTemplates = biometricTemplateRepository.findByUserIdAndIsActiveTrue(user.getId());
        if (activeTemplates != null && !activeTemplates.isEmpty()) {
            broadcastTemplatesAdded(user, activeTemplates);
        }
    }

    private void broadcastTemplatesAdded(User user, List<BiometricTemplate> templates) {
        if (stompEventBroadcaster == null || biometricCryptoService == null) {
            return;
        }
        try {
            List<GalleryUpdateEvent.TemplateItem> stompTemplates = new ArrayList<>();
            List<Float> frontalVector = null;

            for (BiometricTemplate template : templates) {
                float[] decrypted = decryptTemplateVector(template, user.getId());
                if (decrypted == null) {
                    continue;
                }
                List<Float> vecList = toFloatList(decrypted);
                String poseName = template.getPoseType() != null ? template.getPoseType().name() : PoseType.FRONTAL.name();
                stompTemplates.add(new GalleryUpdateEvent.TemplateItem(poseName, vecList));
                if (template.getPoseType() == PoseType.FRONTAL || frontalVector == null) {
                    frontalVector = vecList;
                }
            }

            if (!stompTemplates.isEmpty()) {
                stompEventBroadcaster.broadcastGalleryVectorAdded(
                        user.getId(),
                        user.getEmployeeCode(),
                        user.getFullName(),
                        frontalVector,
                        stompTemplates,
                        OffsetDateTime.ofInstant(clock.instant(), TimeConstants.VIETNAM_ZONE));
            }
        } catch (Exception e) {
            log.error("Không thể phát sóng nạp lại vector sinh trắc qua STOMP cho employeeId={}: {}",
                    user.getId(), e.getMessage());
        }
    }

    private float[] decryptTemplateVector(BiometricTemplate template, Long userId) {
        byte[] cipher = template.getEncryptedVector();
        byte[] iv = template.getEncryptionNonce() != null
                ? template.getEncryptionNonce()
                : template.getEncryptionIv();
        if (cipher == null || iv == null) {
            return null;
        }
        PoseType pose = template.getPoseType() != null ? template.getPoseType() : PoseType.FRONTAL;
        short keyVersion = template.getKeyVersion() != null ? template.getKeyVersion() : 1;
        return biometricCryptoService.decryptVector(cipher, iv, userId, pose, keyVersion);
    }

    private static List<Float> toFloatList(float[] vector) {
        List<Float> list = new ArrayList<>(vector.length);
        for (float v : vector) {
            list.add(v);
        }
        return list;
    }

    private void broadcastBiometricRevoked(Long employeeId, String reason) {
        if (stompEventBroadcaster == null) {
            return;
        }
        try {
            stompEventBroadcaster.broadcastGalleryVectorDeleted(
                    employeeId,
                    reason,
                    OffsetDateTime.ofInstant(clock.instant(), TimeConstants.VIETNAM_ZONE));
        } catch (Exception e) {
            log.error("Không thể phát sóng gỡ vector sinh trắc qua STOMP cho employeeId={}: {}",
                    employeeId, e.getMessage());
        }
    }

    private void broadcastRemovedSitesIfAny(User user, Set<Long> previousSiteIds) {
        if (stompEventBroadcaster == null || previousSiteIds.isEmpty()) {
            return;
        }
        Set<Long> currentSiteIds = collectUserSiteIds(user);
        OffsetDateTime now = OffsetDateTime.ofInstant(clock.instant(), TimeConstants.VIETNAM_ZONE);
        for (Long oldSiteId : previousSiteIds) {
            if (!currentSiteIds.contains(oldSiteId)) {
                try {
                    stompEventBroadcaster.broadcastGalleryDelete(
                            oldSiteId, user.getId(), "SITE_SCOPE_REMOVED", now);
                } catch (Exception e) {
                    log.error("Không thể phát sóng gỡ vector khi chuyển Site cho employeeId={}, siteId={}: {}",
                            user.getId(), oldSiteId, e.getMessage());
                }
            }
        }
    }

    private static Set<Long> collectUserSiteIds(User user) {
        Set<Long> ids = new LinkedHashSet<>();
        if (user == null) {
            return ids;
        }
        if (user.getSite() != null && user.getSite().getId() != null) {
            ids.add(user.getSite().getId());
        }
        if (user.getAllowedSites() != null) {
            for (Site site : user.getAllowedSites()) {
                if (site != null && site.getId() != null) {
                    ids.add(site.getId());
                }
            }
        }
        return ids;
    }

    private void disconnectStompSessions(Long userId, String reasonCode, String description) {
        if (stompSessionRegistry != null && userId != null) {
            stompSessionRegistry.disconnectUserSessions(userId, reasonCode, description);
        }
    }

    /**
     * Đổi mật khẩu tự nguyện của chính người dùng đang đăng nhập,
     * tăng {@code token_version}, thu hồi toàn bộ Refresh Token và xóa cache JWT.
     *
     * @param userId  định danh người dùng đổi mật khẩu
     * @param request dữ liệu mật khẩu cũ và mới
     */
    @Auditable(action = "CHANGE_PASSWORD", entityType = "USER", entityId = "#userId", includeState = false)
    @Transactional
    public void changePassword(Long userId, ChangePasswordRequest request) {
        if (request == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Yêu cầu đổi mật khẩu không được để trống");
        }

        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy người dùng ID=" + userId));

        if (request.newPassword().length() < 8) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mật khẩu mới phải có tối thiểu 8 ký tự");
        }

        if (request.newPassword().equals(request.currentPassword())) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Mật khẩu mới phải khác mật khẩu hiện tại");
        }

        if (!passwordEncoder.matches(request.currentPassword(), user.getPasswordHash())) {
            log.warn("Đổi mật khẩu thất bại cho user ID={}: Mật khẩu hiện tại không chính xác", userId);
            throw new ApiException(ApiErrorCode.AUTH_INVALID_CREDENTIALS, "Mật khẩu hiện tại không chính xác");
        }

        user.setPasswordHash(passwordEncoder.encode(request.newPassword()));
        incrementTokenVersion(user);
        User saved = userRepository.save(user);

        disconnectStompSessions(userId, StompErrorPayload.CODE_SESSION_REVOKED,
                "Mật khẩu tài khoản đã được thay đổi");
        revokeAllRefreshTokensForUser(userId);
        evictTokenVersionCache(saved != null ? saved : user);
        log.info("Người dùng ID={} đã đổi mật khẩu thành công, tăng tokenVersion và thu hồi mọi phiên đăng nhập cũ",
                userId);
    }

    /**
     * Lấy thông tin chi tiết một nhân sự theo ID.
     */
    @Transactional(readOnly = true)
    public EmployeeItem getEmployeeById(Long employeeId) {
        User user = userRepository.findById(employeeId)
                .orElseThrow(() -> new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                        "Không tìm thấy nhân viên ID=" + employeeId));
        return toEmployeeItem(user);
    }

    /**
     * Tra cứu và phân trang danh sách nhân sự cho HR/Quản trị (GET /api/v1/admin/employees).
     *
     * @param criteria điều kiện lọc
     * @param pageable thông tin phân trang
     * @return danh sách nhân sự phân trang
     */
    @Transactional(readOnly = true)
    public PageResponse<EmployeeItem> getEmployees(EmployeeSearchCriteria criteria, Pageable pageable) {
        Specification<User> spec = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (criteria != null) {
                if (criteria.siteId() != null) {
                    predicates.add(cb.equal(root.get("site").get("id"), criteria.siteId()));
                }
                if (criteria.departmentId() != null) {
                    predicates.add(cb.equal(root.get("departmentRef").get("id"), criteria.departmentId()));
                } else if (StringUtils.hasText(criteria.department())) {
                    predicates.add(cb.equal(root.get("department"), criteria.department().trim()));
                }
                if (criteria.employmentStatus() != null) {
                    predicates.add(cb.equal(root.get("employmentStatus"), criteria.employmentStatus()));
                } else if (criteria.status() != null) {
                    predicates.add(cb.equal(root.get("status"), criteria.status()));
                }
                if (criteria.biometricStatus() != null) {
                    predicates.add(cb.equal(root.get("biometricStatus"), criteria.biometricStatus()));
                }
                if (criteria.role() != null) {
                    predicates.add(cb.equal(root.get("role"), criteria.role()));
                }
                String searchTerm = StringUtils.hasText(criteria.search())
                        ? criteria.search()
                        : criteria.keyword();
                if (StringUtils.hasText(searchTerm)) {
                    String kw = "%" + searchTerm.trim().toLowerCase() + "%";
                    Predicate nameMatch = cb.like(cb.lower(root.get("fullName")), kw);
                    Predicate codeMatch = cb.like(cb.upper(root.get("employeeCode")), kw.toUpperCase());
                    Predicate emailMatch = cb.like(cb.lower(root.get("email")), kw);
                    predicates.add(cb.or(nameMatch, codeMatch, emailMatch));
                }
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        Page<User> page = userRepository.findAll(spec, pageable);
        List<User> users = page.getContent();
        Set<Long> activeBiometricUserIds;
        if (users.isEmpty()) {
            activeBiometricUserIds = Set.of();
        } else {
            List<Long> userIds = users.stream().map(User::getId).toList();
            activeBiometricUserIds = biometricTemplateRepository.findActiveUserIdsIn(userIds);
        }
        return PageResponse.map(page, user -> toEmployeeItem(user, activeBiometricUserIds.contains(user.getId())));
    }

    private Site resolveSiteForCreate(Long siteId) {
        if (siteId != null) {
            return resolveSiteRequired(siteId);
        }
        if (siteRepository != null) {
            return siteRepository.findBySiteCode(DEFAULT_SITE_CODE).orElse(null);
        }
        return null;
    }

    private Site resolveSiteRequired(Long siteId) {
        if (siteRepository == null) {
            return null;
        }
        return siteRepository.findById(siteId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy cơ sở ID=" + siteId));
    }

    private Set<Site> resolveAllowedSites(List<Long> allowedSiteIds) {
        Set<Site> result = new LinkedHashSet<>();
        if (allowedSiteIds == null || allowedSiteIds.isEmpty() || siteRepository == null) {
            return result;
        }
        for (Long siteId : allowedSiteIds) {
            if (siteId != null) {
                result.add(resolveSiteRequired(siteId));
            }
        }
        return result;
    }

    private Department resolveDepartment(Long departmentId) {
        if (departmentId == null || departmentRepository == null) {
            return null;
        }
        return departmentRepository.findById(departmentId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy phòng ban ID=" + departmentId));
    }

    private User resolveCurrentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken) {
            return null;
        }
        if (currentUserService != null) {
            return currentUserService.getRequiredCurrentUser();
        }
        String name = auth.getName();
        if (!StringUtils.hasText(name)) {
            return null;
        }
        return userRepository.findByEmail(name)
                .or(() -> userRepository.findByEmployeeCode(name))
                .orElse(null);
    }

    private void incrementTokenVersion(User user) {
        int current = user.getTokenVersion() != null ? user.getTokenVersion() : 1;
        user.setTokenVersion(current + 1);
    }

    private void evictTokenVersionCache(User user) {
        if (jwtAuthenticationFilter == null || user == null) {
            return;
        }
        if (StringUtils.hasText(user.getEmail())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmail());
        }
        if (StringUtils.hasText(user.getEmployeeCode())) {
            jwtAuthenticationFilter.evictTokenVersionCache(user.getEmployeeCode());
        }
    }

    private void recordAudit(
            String action,
            Long entityId,
            Object beforeState,
            Object afterState,
            boolean isFallbackOverride) {
        if (auditService != null) {
            auditService.logAudit(
                    action, "USER", String.valueOf(entityId), beforeState, afterState, isFallbackOverride);
        }
    }

    private void revokeAllRefreshTokensForUser(Long userId) {
        List<RefreshToken> activeTokens = refreshTokenRepository.findByUserIdAndRevokedAtIsNull(userId);
        if (!activeTokens.isEmpty()) {
            Instant now = clock.instant();
            activeTokens.forEach(t -> t.setRevokedAt(now));
            refreshTokenRepository.saveAll(activeTokens);
            log.info("Đã thu hồi {} Refresh Token đang hoạt động của người dùng ID={}", activeTokens.size(), userId);
        }
    }

    private EmployeeItem toEmployeeItem(User user) {
        boolean hasBiometric = biometricTemplateRepository.existsByUserIdAndIsActiveTrue(user.getId());
        return toEmployeeItem(user, hasBiometric);
    }

    private EmployeeItem toEmployeeItem(User user, boolean hasBiometric) {
        boolean hasPin = StringUtils.hasText(user.getPinHash());
        Long siteId = user.getSite() != null ? user.getSite().getId() : null;
        List<Long> allowedSiteIds = user.getAllowedSites() != null
                ? user.getAllowedSites().stream()
                .map(Site::getId)
                .filter(id -> id != null)
                .sorted()
                .toList()
                : List.of();
        Long departmentId = user.getDepartmentRef() != null ? user.getDepartmentRef().getId() : null;
        EmploymentStatus employmentStatus = resolveEffectiveEmploymentStatus(user);
        BiometricStatus biometricStatus = user.getBiometricStatus() != null
                ? user.getBiometricStatus()
                : BiometricStatus.NOT_CONSENTED;
        OffsetDateTime pinLockedUntil = user.getPinLockedUntil() != null
                ? OffsetDateTime.ofInstant(user.getPinLockedUntil(), TimeConstants.VIETNAM_ZONE)
                : null;
        OffsetDateTime createdAt = user.getCreatedAt() != null
                ? user.getCreatedAt().atZone(clock.getZone()).toOffsetDateTime()
                : OffsetDateTime.now(clock);

        return new EmployeeItem(
                user.getId(),
                user.getEmployeeCode(),
                user.getFullName(),
                user.getEmail(),
                siteId,
                allowedSiteIds,
                departmentId,
                user.getDepartment(),
                user.getRole(),
                user.getStatus(),
                employmentStatus,
                biometricStatus,
                user.getTerminatedDate(),
                pinLockedUntil,
                hasBiometric,
                hasPin,
                createdAt);
    }

    private static EmploymentStatus resolveEffectiveEmploymentStatus(User user) {
        if (user.getStatus() == EmployeeStatus.TERMINATED) {
            return EmploymentStatus.TERMINATED;
        }
        if (user.getStatus() == EmployeeStatus.SUSPENDED) {
            return EmploymentStatus.SUSPENDED;
        }
        return user.getEmploymentStatus() != null ? user.getEmploymentStatus() : EmploymentStatus.ACTIVE;
    }

    private static EmployeeStatus toLegacyStatus(EmploymentStatus status) {
        return switch (status) {
            case ACTIVE -> EmployeeStatus.ACTIVE;
            case SUSPENDED -> EmployeeStatus.SUSPENDED;
            case TERMINATED -> EmployeeStatus.TERMINATED;
        };
    }

    private static boolean isUserActive(User user) {
        return resolveEffectiveEmploymentStatus(user) == EmploymentStatus.ACTIVE;
    }

    private Map<String, Object> mapToAuditState(User user) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", user.getId());
        map.put("employeeCode", user.getEmployeeCode());
        map.put("fullName", user.getFullName());
        map.put("email", user.getEmail());
        map.put("siteId", user.getSite() != null ? user.getSite().getId() : null);
        map.put("departmentId", user.getDepartmentRef() != null ? user.getDepartmentRef().getId() : null);
        map.put("role", user.getRole() != null ? user.getRole().name() : null);
        map.put("status", user.getStatus() != null ? user.getStatus().name() : null);
        map.put("employmentStatus", resolveEffectiveEmploymentStatus(user).name());
        map.put("biometricStatus", user.getBiometricStatus() != null ? user.getBiometricStatus().name() : null);
        map.put("department", user.getDepartment());
        map.put("terminatedDate", user.getTerminatedDate() != null ? user.getTerminatedDate().toString() : null);
        return map;
    }

    private String generateTemporaryPassword() {
        StringBuilder password = new StringBuilder(TEMP_PASSWORD_LENGTH);
        password.append(UPPER.charAt(secureRandom.nextInt(UPPER.length())));
        password.append(LOWER.charAt(secureRandom.nextInt(LOWER.length())));
        password.append(DIGITS.charAt(secureRandom.nextInt(DIGITS.length())));
        password.append(SPECIAL.charAt(secureRandom.nextInt(SPECIAL.length())));

        for (int i = 4; i < TEMP_PASSWORD_LENGTH; i++) {
            password.append(ALL_CHARS.charAt(secureRandom.nextInt(ALL_CHARS.length())));
        }

        char[] chars = password.toString().toCharArray();
        for (int i = chars.length - 1; i > 0; i--) {
            int j = secureRandom.nextInt(i + 1);
            char temp = chars[i];
            chars[i] = chars[j];
            chars[j] = temp;
        }
        return new String(chars);
    }

    private void ensureNotLastActiveAdmin(Long targetUserId) {
        List<User> activeAdmins = userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE);
        long activeAdminCount = activeAdmins.size();

        if (activeAdminCount <= 1) {
            log.warn(
                    "Từ chối thao tác hạ cấp/thu hồi role hoặc vô hiệu hóa: Người dùng ID={} là ADMIN đang hoạt động cuối cùng",
                    targetUserId);
            throw new ApiException(ApiErrorCode.LAST_ADMIN_CANNOT_BE_DEMOTED,
                    "Không thể thu hồi hoặc hạ cấp tài khoản Quản trị viên (ADMIN) đang hoạt động cuối cùng");
        }
    }
}
