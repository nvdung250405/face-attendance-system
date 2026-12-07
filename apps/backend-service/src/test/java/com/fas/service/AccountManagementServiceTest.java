package com.fas.service;

import com.fas.api.dto.request.ChangePasswordRequest;
import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeStatusRequest;
import com.fas.api.dto.response.CreateEmployeeResponse;
import com.fas.api.dto.response.EmployeeItem;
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
import com.fas.service.audit.AuditService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Bộ kiểm thử đơn vị cho AccountManagementService
 * (TASK-BE-024, BLD-BE-019, SOL-BE-014, FR-BE-010, FR-BE-011, DD-BE-013, ADR-0003, ADR-0007).
 */
@ExtendWith(MockitoExtension.class)
class AccountManagementServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private RefreshTokenRepository refreshTokenRepository;

    @Mock
    private BiometricTemplateRepository biometricTemplateRepository;

    @Mock
    private PasswordEncoder passwordEncoder;

    @Mock
    private StompEventBroadcaster stompEventBroadcaster;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private DepartmentRepository departmentRepository;

    @Mock
    private BiometricCryptoService biometricCryptoService;

    @Mock
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @Mock
    private CurrentUserService currentUserService;

    @Mock
    private AuditService auditService;

    private Clock fixedClock;
    private AccountManagementService accountManagementService;

    private static final Instant NOW = Instant.parse("2026-10-10T10:00:00Z");
    private static final ZoneId ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @BeforeEach
    void setUp() {
        fixedClock = Clock.fixed(NOW, ZONE);
        accountManagementService = new AccountManagementService(
                userRepository,
                refreshTokenRepository,
                biometricTemplateRepository,
                passwordEncoder,
                fixedClock,
                new BusinessCodeGenerator(null, null, userRepository, fixedClock),
                stompEventBroadcaster,
                siteRepository,
                departmentRepository,
                biometricCryptoService,
                jwtAuthenticationFilter,
                currentUserService,
                auditService);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Nested
    @DisplayName("Khởi tạo hồ sơ nhân sự (createEmployee)")
    class CreateEmployeeTests {

        @Test
        @DisplayName("Tạo nhân viên thành công: sinh mật khẩu tạm, trạng thái ACTIVE + NOT_CONSENTED (ADR-0007)")
        void createEmployee_Success() {
            Site site = Site.builder().id(1L).siteCode("SITE-HQ").build();
            Department dept = Department.builder().id(10L).departmentCode("ENG").departmentName("Kỹ thuật").build();
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1001",
                    "Nguyễn Văn A",
                    "nguyenvana@company.com",
                    1L,
                    List.of(1L),
                    10L,
                    null,
                    Role.EMPLOYEE,
                    null);

            when(departmentRepository.findById(10L)).thenReturn(Optional.of(dept));
            when(siteRepository.findById(1L)).thenReturn(Optional.of(site));
            when(userRepository.existsByEmployeeCode("NV-1001")).thenReturn(false);
            when(userRepository.existsByEmail("nguyenvana@company.com")).thenReturn(false);
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$hashedTemporaryPassword");

            when(userRepository.save(any(User.class))).thenAnswer(invocation -> {
                User u = invocation.getArgument(0);
                return User.builder()
                        .id(1L)
                        .employeeCode(u.getEmployeeCode())
                        .fullName(u.getFullName())
                        .email(u.getEmail())
                        .passwordHash(u.getPasswordHash())
                        .site(u.getSite())
                        .allowedSites(u.getAllowedSites())
                        .departmentRef(u.getDepartmentRef())
                        .role(u.getRole())
                        .status(u.getStatus())
                        .employmentStatus(u.getEmploymentStatus())
                        .biometricStatus(u.getBiometricStatus())
                        .department(u.getDepartment())
                        .createdAt(NOW)
                        .updatedAt(NOW)
                        .build();
            });

            CreateEmployeeResponse response = accountManagementService.createEmployee(request);

            assertThat(response).isNotNull();
            assertThat(response.employeeId()).isEqualTo(1L);
            assertThat(response.employeeCode()).isEqualTo("NV-1001");
            assertThat(response.fullName()).isEqualTo("Nguyễn Văn A");
            assertThat(response.email()).isEqualTo("nguyenvana@company.com");
            assertThat(response.siteId()).isEqualTo(1L);
            assertThat(response.allowedSiteIds()).containsExactly(1L);
            assertThat(response.departmentId()).isEqualTo(10L);
            assertThat(response.role()).isEqualTo(Role.EMPLOYEE);
            assertThat(response.status()).isEqualTo(EmployeeStatus.ACTIVE);
            assertThat(response.employmentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
            assertThat(response.biometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
            assertThat(response.department()).isEqualTo("Kỹ thuật");
            assertThat(response.temporaryPassword()).isNotBlank().hasSize(12);

            ArgumentCaptor<User> userCaptor = ArgumentCaptor.forClass(User.class);
            verify(userRepository).save(userCaptor.capture());
            User saved = userCaptor.getValue();
            assertThat(saved.getPasswordHash()).isEqualTo("$2a$12$hashedTemporaryPassword");
            assertThat(saved.getStatus()).isEqualTo(EmployeeStatus.ACTIVE);
            assertThat(saved.getEmploymentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
            assertThat(saved.getBiometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
        }

        @Test
        @DisplayName("Tạo nhân viên với initialPassword tùy chọn: sử dụng initialPassword và không trả temporaryPassword")
        void createEmployee_WithInitialPassword_Success() {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1009", "Trần Văn D", "tranvand@company.com",
                    null, null, null, "Kỹ thuật", Role.EMPLOYEE, "Initial@123");

            when(userRepository.existsByEmployeeCode("NV-1009")).thenReturn(false);
            when(userRepository.existsByEmail("tranvand@company.com")).thenReturn(false);
            when(passwordEncoder.encode("Initial@123")).thenReturn("$2a$12$encodedInitial");
            when(userRepository.save(any(User.class))).thenAnswer(inv -> {
                User u = inv.getArgument(0);
                u.setId(9L);
                u.setCreatedAt(NOW);
                return u;
            });

            CreateEmployeeResponse response = accountManagementService.createEmployee(request);

            assertThat(response.temporaryPassword()).isNull();
            assertThat(response.employmentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
            assertThat(response.biometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
            verify(passwordEncoder).encode("Initial@123");
        }

        @Test
        @DisplayName("Tạo nhân viên khi employeeCode null: tự động sinh mã nhân viên ngữ nghĩa")
        void createEmployee_BlankEmployeeCode_AutoGeneratesCode() {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    null,
                    "Nguyễn Văn A",
                    "nguyenvana@company.com",
                    "Kỹ thuật",
                    Role.EMPLOYEE);

            when(userRepository.findTopByEmployeeCodeStartingWithOrderByEmployeeCodeDesc("EMP-ENG-26")).thenReturn(Optional.empty());
            when(userRepository.existsByEmail("nguyenvana@company.com")).thenReturn(false);
            when(passwordEncoder.encode(anyString())).thenReturn("$2a$12$hashedTemporaryPassword");

            when(userRepository.save(any(User.class))).thenAnswer(invocation -> {
                User u = invocation.getArgument(0);
                return User.builder()
                        .id(1L)
                        .employeeCode(u.getEmployeeCode())
                        .fullName(u.getFullName())
                        .email(u.getEmail())
                        .passwordHash(u.getPasswordHash())
                        .role(u.getRole())
                        .status(u.getStatus())
                        .department(u.getDepartment())
                        .createdAt(NOW)
                        .updatedAt(NOW)
                        .build();
            });

            CreateEmployeeResponse response = accountManagementService.createEmployee(request);

            assertThat(response).isNotNull();
            assertThat(response.employeeCode()).isEqualTo("EMP-ENG-260001");
            assertThat(response.fullName()).isEqualTo("Nguyễn Văn A");
        }

        @Test
        @DisplayName("Tạo nhân viên thất bại khi mã nhân viên đã tồn tại -> 409 Conflict")
        void createEmployee_DuplicateEmployeeCode_ThrowsException() {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1001",
                    "Nguyễn Văn A",
                    "nguyenvana@company.com",
                    "Kỹ thuật",
                    Role.EMPLOYEE);

            when(userRepository.existsByEmployeeCode("NV-1001")).thenReturn(true);

            assertThatThrownBy(() -> accountManagementService.createEmployee(request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS);
                    });

            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("Tạo nhân viên thất bại khi email đã tồn tại -> 409 Conflict")
        void createEmployee_DuplicateEmail_ThrowsException() {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1001",
                    "Nguyễn Văn A",
                    "nguyenvana@company.com",
                    "Kỹ thuật",
                    Role.EMPLOYEE);

            when(userRepository.existsByEmployeeCode("NV-1001")).thenReturn(false);
            when(userRepository.existsByEmail("nguyenvana@company.com")).thenReturn(true);

            assertThatThrownBy(() -> accountManagementService.createEmployee(request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS);
                    });

            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("Tạo nhân viên thất bại khi request null -> 400 Bad Request")
        void createEmployee_NullRequest_ThrowsException() {
            assertThatThrownBy(() -> accountManagementService.createEmployee(null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });
        }
    }

    @Nested
    @DisplayName("Cập nhật thông tin hồ sơ (updateEmployeeProfile)")
    class UpdateEmployeeProfileTests {

        private User existingUser;

        @BeforeEach
        void initUser() {
            existingUser = User.builder()
                    .id(2L)
                    .employeeCode("NV-1002")
                    .fullName("Trần Thị B")
                    .email("tranthib@company.com")
                    .passwordHash("hashedPass")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .department("Kế toán")
                    .createdAt(NOW)
                    .updatedAt(NOW)
                    .build();
        }

        @Test
        @DisplayName("Cập nhật hồ sơ thành công khi thay đổi thông tin hợp lệ")
        void updateEmployeeProfile_Success() {
            when(userRepository.findById(2L)).thenReturn(Optional.of(existingUser));
            when(userRepository.existsByEmail("new.email@company.com")).thenReturn(false);
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(2L)).thenReturn(false);

            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Trần Thị Bích",
                    "new.email@company.com",
                    "Tài chính",
                    Role.HR_MANAGER);

            EmployeeItem result = accountManagementService.updateEmployeeProfile(2L, request);

            assertThat(result.fullName()).isEqualTo("Trần Thị Bích");
            assertThat(result.email()).isEqualTo("new.email@company.com");
            assertThat(result.department()).isEqualTo("Tài chính");
            assertThat(result.role()).isEqualTo(Role.HR_MANAGER);
            assertThat(result.hasBiometric()).isFalse();
            assertThat(result.hasPin()).isFalse();
        }

        @Test
        @DisplayName("Cập nhật hồ sơ thành công khi giữ nguyên email của chính mình")
        void updateEmployeeProfile_SameEmail_Success() {
            when(userRepository.findById(2L)).thenReturn(Optional.of(existingUser));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(2L)).thenReturn(false);

            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Trần Thị B",
                    "tranthib@company.com", // cùng email
                    "Kế toán",
                    Role.EMPLOYEE);

            EmployeeItem result = accountManagementService.updateEmployeeProfile(2L, request);

            assertThat(result.email()).isEqualTo("tranthib@company.com");
            verify(userRepository, never()).existsByEmail(anyString());
        }

        @Test
        @DisplayName("Cập nhật hồ sơ thất bại khi email mới trùng với người khác -> 409 Conflict")
        void updateEmployeeProfile_DuplicateEmail_ThrowsException() {
            when(userRepository.findById(2L)).thenReturn(Optional.of(existingUser));
            when(userRepository.existsByEmail("other@company.com")).thenReturn(true);

            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    null,
                    "other@company.com",
                    null,
                    null);

            assertThatThrownBy(() -> accountManagementService.updateEmployeeProfile(2L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS);
                    });
        }

        @Test
        @DisplayName("Cập nhật hồ sơ thất bại khi không tìm thấy nhân viên -> 404 Not Found")
        void updateEmployeeProfile_NotFound_ThrowsException() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            UpdateEmployeeRequest request = new UpdateEmployeeRequest("Tên mới", null, null, null);

            assertThatThrownBy(() -> accountManagementService.updateEmployeeProfile(999L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND);
                    });
        }

        @Test
        @DisplayName("Hạ cấp ADMIN thất bại khi là ADMIN đang hoạt động cuối cùng -> 409 Conflict")
        void updateEmployeeProfile_DemoteLastAdmin_ThrowsConflict() {
            User lastAdmin = User.builder()
                    .id(1L)
                    .role(Role.ADMIN)
                    .status(EmployeeStatus.ACTIVE)
                    .build();
            when(userRepository.findById(1L)).thenReturn(Optional.of(lastAdmin));
            when(userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE))
                    .thenReturn(List.of(lastAdmin));

            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Admin Name",
                    null,
                    null,
                    Role.EMPLOYEE);

            assertThatThrownBy(() -> accountManagementService.updateEmployeeProfile(1L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.LAST_ADMIN_CANNOT_BE_DEMOTED);
                    });
        }

        @Test
        @DisplayName("Hạ cấp ADMIN thành công khi hệ thống còn ADMIN đang hoạt động khác")
        void updateEmployeeProfile_DemoteAdminWhenMultipleAdminsExist_Success() {
            User adminToDemote = User.builder()
                    .id(1L)
                    .role(Role.ADMIN)
                    .status(EmployeeStatus.ACTIVE)
                    .fullName("Admin One")
                    .email("admin1@company.com")
                    .createdAt(NOW)
                    .build();
            User secondAdmin = User.builder()
                    .id(2L)
                    .role(Role.ADMIN)
                    .status(EmployeeStatus.ACTIVE)
                    .build();

            when(userRepository.findById(1L)).thenReturn(Optional.of(adminToDemote));
            when(userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE))
                    .thenReturn(List.of(adminToDemote, secondAdmin));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(1L)).thenReturn(false);

            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Admin One",
                    null,
                    null,
                    Role.EMPLOYEE);

            EmployeeItem result = accountManagementService.updateEmployeeProfile(1L, request);
            assertThat(result.role()).isEqualTo(Role.EMPLOYEE);
        }
    }

    @Nested
    @DisplayName("Cập nhật trạng thái nhân sự (updateEmployeeStatus)")
    class UpdateEmployeeStatusTests {

        private User adminUser;

        @BeforeEach
        void initUser() {
            adminUser = User.builder()
                    .id(3L)
                    .employeeCode("NV-ADMIN")
                    .fullName("Lê Quản Trị")
                    .email("admin.le@company.com")
                    .role(Role.ADMIN)
                    .status(EmployeeStatus.ACTIVE)
                    .createdAt(NOW)
                    .build();
        }

        @Test
        @DisplayName("Vô hiệu hóa TERMINATED: gán ngày thôi việc, hạ role xuống EMPLOYEE, thu hồi Refresh Token")
        void updateEmployeeStatus_Terminated_Success() {
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));
            User secondAdmin = User.builder().id(99L).role(Role.ADMIN).status(EmployeeStatus.ACTIVE).build();
            when(userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE))
                    .thenReturn(List.of(adminUser, secondAdmin));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));

            RefreshToken token1 = RefreshToken.builder().id(101L).user(adminUser).tokenHash("hash1").build();
            RefreshToken token2 = RefreshToken.builder().id(102L).user(adminUser).tokenHash("hash2").build();
            when(refreshTokenRepository.findByUserIdAndRevokedAtIsNull(3L)).thenReturn(List.of(token1, token2));

            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmployeeStatus.TERMINATED,
                    "Nghỉ việc theo nguyện vọng");

            EmployeeItem result = accountManagementService.updateEmployeeStatus(3L, request);

            assertThat(result.status()).isEqualTo(EmployeeStatus.TERMINATED);
            assertThat(result.role()).isEqualTo(Role.EMPLOYEE); // Thu hồi admin

            ArgumentCaptor<User> captor = ArgumentCaptor.forClass(User.class);
            verify(userRepository).save(captor.capture());
            User saved = captor.getValue();
            assertThat(saved.getTerminatedDate()).isEqualTo(LocalDate.now(fixedClock));
            assertThat(saved.getRole()).isEqualTo(Role.EMPLOYEE);

            // Kiểm tra thu hồi token
            assertThat(token1.getRevokedAt()).isEqualTo(NOW);
            assertThat(token2.getRevokedAt()).isEqualTo(NOW);
            verify(biometricTemplateRepository).deactivateAllByUserId(3L);
            verify(stompEventBroadcaster).broadcastGalleryVectorDeleted(
                    eq(3L),
                    eq("EMPLOYEE_TERMINATED"),
                    any(OffsetDateTime.class));
            verify(refreshTokenRepository).saveAll(List.of(token1, token2));
        }

        @Test
        @DisplayName("Vô hiệu hóa ADMIN thất bại khi là ADMIN đang hoạt động cuối cùng -> 409 Conflict")
        void updateEmployeeStatus_LastAdmin_ThrowsConflict() {
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));
            when(userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE))
                    .thenReturn(List.of(adminUser));

            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmployeeStatus.TERMINATED,
                    "Vô hiệu hóa admin cuối cùng");

            assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(3L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.LAST_ADMIN_CANNOT_BE_DEMOTED);
                    });
        }

        @Test
        @DisplayName("Kích hoạt lại ACTIVE từ SUSPENDED: xóa ngày thôi việc")
        void updateEmployeeStatus_ReactivateFromSuspended_ClearsTerminatedDate() {
            adminUser.setStatus(EmployeeStatus.SUSPENDED);
            adminUser.setTerminatedDate(LocalDate.now(fixedClock).minusDays(5));

            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));

            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmployeeStatus.ACTIVE,
                    "Quay lại làm việc");

            EmployeeItem result = accountManagementService.updateEmployeeStatus(3L, request);

            assertThat(result.status()).isEqualTo(EmployeeStatus.ACTIVE);
            assertThat(adminUser.getTerminatedDate()).isNull();
        }

        @Test
        @DisplayName("Từ chối chuyển trạng thái rời khỏi TERMINATED -> 400 VALIDATION_FAILED")
        void updateEmployeeStatus_FromTerminated_ThrowsValidationFailed() {
            adminUser.setStatus(EmployeeStatus.TERMINATED);
            adminUser.setTerminatedDate(LocalDate.now(fixedClock).minusDays(5));
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));

            for (EmployeeStatus target : List.of(
                    EmployeeStatus.ACTIVE,
                    EmployeeStatus.SUSPENDED,
                    EmployeeStatus.PENDING_CONSENT)) {
                UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(target, "Thử khôi phục");

                assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(3L, request))
                        .isInstanceOf(ApiException.class)
                        .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                                .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
            }
            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("Từ chối chuyển từ ACTIVE hoặc SUSPENDED về PENDING_CONSENT -> 400 VALIDATION_FAILED")
        void updateEmployeeStatus_BackToPendingConsent_ThrowsValidationFailed() {
            assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(
                    3L, new UpdateEmployeeStatusRequest(EmployeeStatus.PENDING_CONSENT, "Lý do")))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.VALIDATION_FAILED));

            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("No Self-Approval: từ chối 403 SELF_APPROVAL_FORBIDDEN khi tự đổi trạng thái chính mình")
        void updateEmployeeStatus_SelfApproval_Throws403() {
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));

            assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(
                    3L, new UpdateEmployeeStatusRequest(EmployeeStatus.SUSPENDED, "Self"), 3L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));
            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("HR_MANAGER SoD: từ chối 403 SOD_VIOLATION khi HR_MANAGER cố khóa tài khoản không phải EMPLOYEE và ghi AuditLog")
        void updateEmployeeStatus_HrTargetingAdmin_ThrowsSodViolationAndAudits() {
            User hrActor = User.builder().id(10L).email("hr@fas.com").role(Role.HR_MANAGER).build();
            when(userRepository.findById(10L)).thenReturn(Optional.of(hrActor));
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));

            assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(
                    3L, new UpdateEmployeeStatusRequest(EmployeeStatus.SUSPENDED, "Lock"), 10L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                            .isEqualTo(ApiErrorCode.SOD_VIOLATION));

            verify(auditService).logAudit(
                    eq("SOD_VIOLATION_BLOCKED"), eq("USER"), eq("3"), eq(null), any(), eq(false));
            verify(userRepository, never()).save(any());
        }

        @Test
        @DisplayName("ADMIN fallback override đặt isFallbackOverride=true trên AuditLog")
        void updateEmployeeStatus_ByAdmin_SetsFallbackOverrideTrue() {
            User otherAdmin = User.builder().id(1L).email("super@fas.com").role(Role.ADMIN).build();
            User empTarget = User.builder().id(20L).employeeCode("EMP-20").email("emp20@fas.com")
                    .role(Role.EMPLOYEE).status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE).tokenVersion(1).createdAt(NOW).build();
            when(userRepository.findById(1L)).thenReturn(Optional.of(otherAdmin));
            when(userRepository.findById(20L)).thenReturn(Optional.of(empTarget));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));

            accountManagementService.updateEmployeeStatus(
                    20L, new UpdateEmployeeStatusRequest(EmploymentStatus.SUSPENDED, null, "Đình chỉ"), 1L);

            assertThat(empTarget.getTokenVersion()).isEqualTo(2);
            verify(jwtAuthenticationFilter).evictTokenVersionCache("emp20@fas.com");
            verify(jwtAuthenticationFilter).evictTokenVersionCache("EMP-20");
            verify(auditService).logAudit(
                    eq("UPDATE_EMPLOYEE_STATUS"), eq("USER"), eq("20"), any(), any(), eq(true));
        }

        @Test
        @DisplayName("SUSPENDED -> ACTIVE khi ENROLLED: kích hoạt lại 3 mẫu gần nhất và phát ADD_VECTOR qua STOMP")
        void updateEmployeeStatus_SuspendedToActive_Enrolled_ReactivatesTemplatesAndBroadcasts() {
            User empTarget = User.builder().id(20L).employeeCode("EMP-20").fullName("Nguyen Van E")
                    .email("emp20@fas.com").role(Role.EMPLOYEE).status(EmployeeStatus.SUSPENDED)
                    .employmentStatus(EmploymentStatus.SUSPENDED).biometricStatus(BiometricStatus.ENROLLED)
                    .tokenVersion(1).createdAt(NOW).build();
            BiometricTemplate t1 = BiometricTemplate.builder().id(1L).user(empTarget).poseType(PoseType.FRONTAL)
                    .encryptedVector(new byte[]{1}).encryptionNonce(new byte[]{2}).keyVersion((short) 1)
                    .isActive(false).createdAt(NOW.minusSeconds(30)).build();
            BiometricTemplate t2 = BiometricTemplate.builder().id(2L).user(empTarget).poseType(PoseType.LEFT_TILT)
                    .encryptedVector(new byte[]{3}).encryptionNonce(new byte[]{4}).keyVersion((short) 1)
                    .isActive(false).createdAt(NOW.minusSeconds(20)).build();
            BiometricTemplate t3 = BiometricTemplate.builder().id(3L).user(empTarget).poseType(PoseType.RIGHT_TILT)
                    .encryptedVector(new byte[]{5}).encryptionNonce(new byte[]{6}).keyVersion((short) 1)
                    .isActive(false).createdAt(NOW.minusSeconds(10)).build();

            when(userRepository.findById(20L)).thenReturn(Optional.of(empTarget));
            when(biometricTemplateRepository.findByUserId(20L)).thenReturn(List.of(t1, t2, t3));
            float[] vec = new float[512];
            vec[0] = 0.5f;
            when(biometricCryptoService.decryptVector(any(), any(), eq(20L), any(PoseType.class), eq((short) 1)))
                    .thenReturn(vec);
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));

            accountManagementService.updateEmployeeStatus(
                    20L, new UpdateEmployeeStatusRequest(EmploymentStatus.ACTIVE, null, "Khôi phục"));

            assertThat(t1.getIsActive()).isTrue();
            assertThat(t2.getIsActive()).isTrue();
            assertThat(t3.getIsActive()).isTrue();
            verify(biometricTemplateRepository).saveAll(anyList());
            verify(stompEventBroadcaster).broadcastGalleryVectorAdded(
                    eq(20L), eq("EMP-20"), eq("Nguyen Van E"), anyList(), anyList(), any(OffsetDateTime.class));
        }

        @Test
        @DisplayName("Tạm đình chỉ SUSPENDED: thu hồi toàn bộ Refresh Token")
        void updateEmployeeStatus_Suspended_RevokesTokens() {
            when(userRepository.findById(3L)).thenReturn(Optional.of(adminUser));
            User secondAdmin = User.builder().id(99L).role(Role.ADMIN).status(EmployeeStatus.ACTIVE).build();
            when(userRepository.findByRoleAndStatusForUpdate(Role.ADMIN, EmployeeStatus.ACTIVE))
                    .thenReturn(List.of(adminUser, secondAdmin));
            when(userRepository.save(any(User.class))).thenAnswer(i -> i.getArgument(0));

            RefreshToken token = RefreshToken.builder().id(101L).user(adminUser).tokenHash("hash1").build();
            when(refreshTokenRepository.findByUserIdAndRevokedAtIsNull(3L)).thenReturn(List.of(token));

            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmployeeStatus.SUSPENDED,
                    "Đang kiểm tra kỷ luật");

            EmployeeItem result = accountManagementService.updateEmployeeStatus(3L, request);

            assertThat(result.status()).isEqualTo(EmployeeStatus.SUSPENDED);
            assertThat(token.getRevokedAt()).isEqualTo(NOW);
            verify(refreshTokenRepository).saveAll(List.of(token));
            verify(biometricTemplateRepository).deactivateAllByUserId(3L);
            verify(stompEventBroadcaster).broadcastGalleryVectorDeleted(
                    eq(3L),
                    eq("EMPLOYEE_SUSPENDED"),
                    any(OffsetDateTime.class));
        }

        @Test
        @DisplayName("Cập nhật trạng thái thất bại khi request null -> 400 Bad Request")
        void updateEmployeeStatus_NullRequest_ThrowsException() {
            assertThatThrownBy(() -> accountManagementService.updateEmployeeStatus(3L, null))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });
        }
    }

    @Nested
    @DisplayName("Đổi mật khẩu (changePassword)")
    class ChangePasswordTests {

        private User sampleUser;

        @BeforeEach
        void initUser() {
            sampleUser = User.builder()
                    .id(4L)
                    .employeeCode("NV-1004")
                    .email("nv1004@fas.com")
                    .fullName("Phạm Văn C")
                    .passwordHash("$2a$12$oldHashedPassword")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .tokenVersion(1)
                    .build();
        }

        @Test
        @DisplayName("Đổi mật khẩu thành công: băm BCrypt mới, cập nhật db, thu hồi Refresh Token")
        void changePassword_Success() {
            when(userRepository.findById(4L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("OldPassword@123", "$2a$12$oldHashedPassword")).thenReturn(true);
            when(passwordEncoder.encode("NewPassword@456")).thenReturn("$2a$12$newHashedPassword");

            RefreshToken token = RefreshToken.builder().id(201L).user(sampleUser).tokenHash("active_token").build();
            when(refreshTokenRepository.findByUserIdAndRevokedAtIsNull(4L)).thenReturn(List.of(token));

            ChangePasswordRequest request = new ChangePasswordRequest(
                    "OldPassword@123",
                    "NewPassword@456");

            accountManagementService.changePassword(4L, request);

            verify(userRepository).save(sampleUser);
            assertThat(sampleUser.getPasswordHash()).isEqualTo("$2a$12$newHashedPassword");
            assertThat(sampleUser.getTokenVersion()).isEqualTo(2);
            assertThat(token.getRevokedAt()).isEqualTo(NOW);
            verify(refreshTokenRepository).saveAll(List.of(token));
            verify(jwtAuthenticationFilter).evictTokenVersionCache("nv1004@fas.com");
            verify(jwtAuthenticationFilter).evictTokenVersionCache("NV-1004");
        }

        @Test
        @DisplayName("Đổi mật khẩu thất bại khi mật khẩu mới dưới 8 ký tự")
        void changePassword_TooShort_ThrowsException() {
            when(userRepository.findById(4L)).thenReturn(Optional.of(sampleUser));

            ChangePasswordRequest request = new ChangePasswordRequest(
                    "OldPassword@123",
                    "Short@1");

            assertThatThrownBy(() -> accountManagementService.changePassword(4L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });
        }

        @Test
        @DisplayName("Đổi mật khẩu thất bại khi mật khẩu mới trùng mật khẩu hiện tại")
        void changePassword_SameAsCurrent_ThrowsException() {
            when(userRepository.findById(4L)).thenReturn(Optional.of(sampleUser));

            ChangePasswordRequest request = new ChangePasswordRequest(
                    "SamePassword@123",
                    "SamePassword@123");

            assertThatThrownBy(() -> accountManagementService.changePassword(4L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.VALIDATION_FAILED);
                    });
        }

        @Test
        @DisplayName("Đổi mật khẩu thất bại khi mật khẩu hiện tại không đúng -> 401 Unauthorized")
        void changePassword_WrongCurrentPassword_ThrowsException() {
            when(userRepository.findById(4L)).thenReturn(Optional.of(sampleUser));
            when(passwordEncoder.matches("WrongPassword@123", "$2a$12$oldHashedPassword")).thenReturn(false);

            ChangePasswordRequest request = new ChangePasswordRequest(
                    "WrongPassword@123",
                    "NewPassword@456");

            assertThatThrownBy(() -> accountManagementService.changePassword(4L, request))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.AUTH_INVALID_CREDENTIALS);
                    });

            verify(userRepository, never()).save(any());
        }
    }

    @Nested
    @DisplayName("Lấy chi tiết nhân sự (getEmployeeById)")
    class GetEmployeeByIdTests {

        @Test
        @DisplayName("Lấy chi tiết nhân sự thành công kèm cờ sinh trắc và PIN")
        void getEmployeeById_Success() {
            User user = User.builder()
                    .id(5L)
                    .employeeCode("NV-1005")
                    .fullName("Vũ Thị E")
                    .email("vuthie@company.com")
                    .pinHash("$2a$12$pinHash")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .createdAt(NOW)
                    .build();

            when(userRepository.findById(5L)).thenReturn(Optional.of(user));
            when(biometricTemplateRepository.existsByUserIdAndIsActiveTrue(5L))
                    .thenReturn(true);

            EmployeeItem item = accountManagementService.getEmployeeById(5L);

            assertThat(item.id()).isEqualTo(5L);
            assertThat(item.employeeCode()).isEqualTo("NV-1005");
            assertThat(item.hasBiometric()).isTrue();
            assertThat(item.hasPin()).isTrue();
        }

        @Test
        @DisplayName("Lấy chi tiết thất bại khi không tìm thấy nhân viên -> 404 Not Found")
        void getEmployeeById_NotFound_ThrowsException() {
            when(userRepository.findById(999L)).thenReturn(Optional.empty());

            assertThatThrownBy(() -> accountManagementService.getEmployeeById(999L))
                    .isInstanceOf(ApiException.class)
                    .satisfies(ex -> {
                        ApiException apiEx = (ApiException) ex;
                        assertThat(apiEx.getErrorCode()).isEqualTo(ApiErrorCode.EMPLOYEE_NOT_FOUND);
                    });
        }

        @Test
        @DisplayName("Tra cứu danh sách nhân sự phân trang theo batch O(1) kiểm tra biometric")
        void getEmployees_BatchBiometricCheck_Success() {
            User u1 = User.builder()
                    .id(1L)
                    .employeeCode("EMP-001")
                    .fullName("User One")
                    .email("user1@example.com")
                    .department("IT")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .createdAt(NOW)
                    .build();
            User u2 = User.builder()
                    .id(2L)
                    .employeeCode("EMP-002")
                    .fullName("User Two")
                    .email("user2@example.com")
                    .department("HR")
                    .role(Role.EMPLOYEE)
                    .status(EmployeeStatus.ACTIVE)
                    .createdAt(NOW)
                    .build();

            org.springframework.data.domain.Page<User> page = new org.springframework.data.domain.PageImpl<>(
                    List.of(u1, u2),
                    org.springframework.data.domain.PageRequest.of(0, 10),
                    2
            );

            when(userRepository.findAll(any(org.springframework.data.jpa.domain.Specification.class), any(org.springframework.data.domain.Pageable.class)))
                    .thenReturn(page);
            when(biometricTemplateRepository.findActiveUserIdsIn(List.of(1L, 2L)))
                    .thenReturn(java.util.Set.of(1L));

            com.fas.api.dto.PageResponse<EmployeeItem> result = accountManagementService.getEmployees(
                    null,
                    org.springframework.data.domain.PageRequest.of(0, 10)
            );

            assertThat(result.content()).hasSize(2);
            assertThat(result.content().get(0).hasBiometric()).isTrue();
            assertThat(result.content().get(1).hasBiometric()).isFalse();
            verify(biometricTemplateRepository).findActiveUserIdsIn(List.of(1L, 2L));
            verify(biometricTemplateRepository, never()).existsByUserIdAndIsActiveTrue(anyLong());
        }

        @Test
        @DisplayName("Tra cứu nhân sự áp dụng đầy đủ bộ lọc mới (siteId, departmentId, employmentStatus, biometricStatus, role, search)")
        void getEmployees_WithNewFilterCriteria_ExecutesSpecification() {
            com.fas.api.dto.request.EmployeeSearchCriteria criteria =
                    new com.fas.api.dto.request.EmployeeSearchCriteria(
                            0, 20, 1L, 10L, EmploymentStatus.ACTIVE, BiometricStatus.ENROLLED,
                            Role.EMPLOYEE, "dung", null, null, null);

            org.springframework.data.domain.Page<User> emptyPage = new org.springframework.data.domain.PageImpl<>(
                    List.of(), org.springframework.data.domain.PageRequest.of(0, 20), 0);

            when(userRepository.findAll(
                    any(org.springframework.data.jpa.domain.Specification.class),
                    any(org.springframework.data.domain.Pageable.class)))
                    .thenReturn(emptyPage);

            com.fas.api.dto.PageResponse<EmployeeItem> result = accountManagementService.getEmployees(
                    criteria, org.springframework.data.domain.PageRequest.of(0, 20));

            assertThat(result.content()).isEmpty();
            ArgumentCaptor<org.springframework.data.jpa.domain.Specification<User>> specCaptor =
                    ArgumentCaptor.forClass(org.springframework.data.jpa.domain.Specification.class);
            verify(userRepository).findAll(specCaptor.capture(), any(org.springframework.data.domain.Pageable.class));
            assertThat(specCaptor.getValue()).isNotNull();
        }
    }

}

    

    
