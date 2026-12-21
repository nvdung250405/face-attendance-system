package com.fas.service;

import com.fas.api.dto.department.DepartmentPatchRequest;
import com.fas.api.dto.department.DepartmentRequest;
import com.fas.api.dto.department.DepartmentResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Department;
import com.fas.data.entity.Site;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Sort;

import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit Tests for {@link DepartmentService} covering filtering, CRUD, code normalization,
 * site resolution, deactivation guardrails, and optional collaborator constructors.
 */
@ExtendWith(MockitoExtension.class)
class DepartmentServiceTest {

    @Mock
    private DepartmentRepository departmentRepository;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private AuditService auditService;

    private DepartmentService departmentService;
    private Site hqSite;
    private Site branchSite;

    @BeforeEach
    void setUp() {
        departmentService = new DepartmentService(departmentRepository, siteRepository, userRepository, auditService);
        hqSite = Site.builder().id(1L).siteCode("SITE-HQ").siteName("HQ").timezone("Asia/Ho_Chi_Minh").build();
        branchSite = Site.builder().id(2L).siteCode("SITE-HN").siteName("Hanoi").timezone("Asia/Ho_Chi_Minh").build();
    }

    @Test
    @DisplayName("listDepartments filters by siteId and activeOnly")
    void listDepartments_withSiteAndActiveFilters_returnsMatchingOnly() {
        Department d1 = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        Department d2 = Department.builder().id(11L).departmentCode("HR").departmentName("Human Resources")
                .site(hqSite).isActive(false).build();
        Department d3 = Department.builder().id(12L).departmentCode("OPS").departmentName("Operations")
                .site(branchSite).isActive(true).build();
        Department d4 = Department.builder().id(13L).departmentCode("GLOBAL").departmentName("Global")
                .site(null).isActive(true).build();
        when(departmentRepository.findAll(any(Sort.class))).thenReturn(List.of(d1, d2, d3, d4));

        List<DepartmentResponse> filtered = departmentService.listDepartments(1L, true);
        List<DepartmentResponse> all = departmentService.listDepartments(null, false);

        assertThat(filtered).hasSize(1);
        assertThat(filtered.get(0).departmentCode()).isEqualTo("ENG");
        assertThat(all).hasSize(4);
    }

    @Test
    @DisplayName("createDepartment links site, normalizes code, and records audit")
    void createDepartment_validRequest_savesAndAudits() {
        DepartmentRequest request = new DepartmentRequest("  eng  ", "  Kỹ thuật  ", 1L, null);
        when(departmentRepository.existsByDepartmentCode("ENG")).thenReturn(false);
        when(siteRepository.findById(1L)).thenReturn(Optional.of(hqSite));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> {
            Department d = inv.getArgument(0);
            d.setId(10L);
            return d;
        });

        DepartmentResponse response = departmentService.createDepartment(request);

        assertThat(response.id()).isEqualTo(10L);
        assertThat(response.departmentCode()).isEqualTo("ENG");
        assertThat(response.departmentName()).isEqualTo("Kỹ thuật");
        assertThat(response.siteId()).isEqualTo(1L);
        assertThat(response.isActive()).isTrue();
        verify(auditService).logAudit(eq("CREATE_DEPARTMENT"), eq("DEPARTMENT"), eq("10"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("createDepartment without siteId and with 2-arg constructor skips audit and site lookup")
    void createDepartment_withoutSiteAndWithoutOptionalDeps_succeeds() {
        DepartmentService minimalService = new DepartmentService(departmentRepository, siteRepository);
        DepartmentRequest request = new DepartmentRequest("FIN", "Finance", null, false);
        when(departmentRepository.existsByDepartmentCode("FIN")).thenReturn(false);
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> {
            Department d = inv.getArgument(0);
            d.setId(20L);
            return d;
        });

        DepartmentResponse response = minimalService.createDepartment(request);

        assertThat(response.id()).isEqualTo(20L);
        assertThat(response.siteId()).isNull();
        assertThat(response.isActive()).isFalse();
        verify(siteRepository, never()).findById(any());
    }

    @Test
    @DisplayName("createDepartment throws 409 CONFLICT when departmentCode exists")
    void createDepartment_duplicateCode_throwsConflict() {
        when(departmentRepository.existsByDepartmentCode("ENG")).thenReturn(true);

        assertThatThrownBy(() -> departmentService.createDepartment(
                new DepartmentRequest("ENG", "Engineering", 1L, true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("createDepartment throws 404 RESOURCE_NOT_FOUND when siteId does not exist")
    void createDepartment_missingSite_throwsNotFound() {
        when(departmentRepository.existsByDepartmentCode("ENG")).thenReturn(false);
        when(siteRepository.findById(999L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> departmentService.createDepartment(
                new DepartmentRequest("ENG", "Engineering", 999L, true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    @DisplayName("updateDepartment replaces code, name, site, and active status when valid")
    void updateDepartment_validChange_updatesAndAudits() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Old")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(departmentRepository.existsByDepartmentCode("RD")).thenReturn(false);
        when(siteRepository.findById(2L)).thenReturn(Optional.of(branchSite));
        when(userRepository.existsByDepartmentRefIdAndEmploymentStatus(10L, EmploymentStatus.ACTIVE))
                .thenReturn(false);
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse response = departmentService.updateDepartment(
                10L, new DepartmentRequest(" rd ", "  R&D  ", 2L, false));

        assertThat(response.departmentCode()).isEqualTo("RD");
        assertThat(response.departmentName()).isEqualTo("R&D");
        assertThat(response.siteId()).isEqualTo(2L);
        assertThat(response.isActive()).isFalse();
        verify(auditService).logAudit(eq("UPDATE_DEPARTMENT"), eq("DEPARTMENT"), eq("10"), any(), any(), eq(false));
    }

    @Test
    @DisplayName("updateDepartment with same code and null isActive skips duplicate check and preserves isActive")
    void updateDepartment_sameCodeAndNullActive_preservesActiveFlag() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Old")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse response = departmentService.updateDepartment(
                10L, new DepartmentRequest("eng", "Engineering Updated", null, null));

        assertThat(response.departmentCode()).isEqualTo("ENG");
        assertThat(response.departmentName()).isEqualTo("Engineering Updated");
        assertThat(response.siteId()).isNull();
        assertThat(response.isActive()).isTrue();
        verify(departmentRepository, never()).existsByDepartmentCode(any());
    }

    @Test
    @DisplayName("updateDepartment throws 409 CONFLICT when changing to an already-taken code")
    void updateDepartment_duplicateNewCode_throwsConflict() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(departmentRepository.existsByDepartmentCode("HR")).thenReturn(true);

        assertThatThrownBy(() -> departmentService.updateDepartment(
                10L, new DepartmentRequest("HR", "Human Resources", 1L, true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("updateDepartment blocks deactivation with 409 CONFLICT when active users reference department")
    void updateDepartment_deactivateWithActiveUsers_throwsConflict() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(userRepository.existsByDepartmentRefIdAndEmploymentStatus(10L, EmploymentStatus.ACTIVE))
                .thenReturn(true);

        assertThatThrownBy(() -> departmentService.updateDepartment(
                10L, new DepartmentRequest("ENG", "Engineering", null, false)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("updateDepartment throws 404 RESOURCE_NOT_FOUND when department ID does not exist")
    void updateDepartment_missingDepartment_throwsNotFound() {
        when(departmentRepository.findById(404L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> departmentService.updateDepartment(
                404L, new DepartmentRequest("ENG", "Engineering", null, true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    @DisplayName("patchDepartment updates name, site, and active status")
    void patchDepartment_allFields_updatesCleanly() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Old")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(siteRepository.findById(2L)).thenReturn(Optional.of(branchSite));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse response = departmentService.patchDepartment(
                10L, new DepartmentPatchRequest("  New Name  ", 2L, false));

        assertThat(response.departmentName()).isEqualTo("New Name");
        assertThat(response.siteId()).isEqualTo(2L);
        assertThat(response.isActive()).isFalse();
    }

    @Test
    @DisplayName("patchDepartment handles null request, blank name, reactivation, and 3-arg constructor")
    void patchDepartment_nullOrBlankFieldsAndReactivate_preservesOrReactivates() {
        DepartmentService threeArgService =
                new DepartmentService(departmentRepository, siteRepository, auditService);
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Original")
                .site(null).isActive(false).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse nullPatch = threeArgService.patchDepartment(10L, null);
        DepartmentResponse reactivated = threeArgService.patchDepartment(
                10L, new DepartmentPatchRequest("   ", null, true));

        assertThat(nullPatch.departmentName()).isEqualTo("Original");
        assertThat(reactivated.departmentName()).isEqualTo("Original");
        assertThat(reactivated.isActive()).isTrue();
    }

    @Test
    @DisplayName("patchDepartment blocks deactivation with 409 CONFLICT when active users reference department")
    void patchDepartment_deactivateWithActiveUsers_throwsConflict() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(userRepository.existsByDepartmentRefIdAndEmploymentStatus(10L, EmploymentStatus.ACTIVE)).thenReturn(true);

        assertThatThrownBy(() -> departmentService.patchDepartment(
                10L, new DepartmentPatchRequest(null, null, false)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("createDepartment auto-generates DEPT-[SLUG]-01 when departmentCode is null")
    void createDepartment_nullCode_autoGeneratesDepartmentCode() {
        when(departmentRepository.findTopByDepartmentCodeStartingWithOrderByDepartmentCodeDesc("DEPT-ENG-"))
                .thenReturn(Optional.empty());
        when(departmentRepository.existsByDepartmentCode("DEPT-ENG-01")).thenReturn(false);
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> {
            Department d = inv.getArgument(0);
            d.setId(30L);
            return d;
        });

        DepartmentResponse response = departmentService.createDepartment(
                new DepartmentRequest(null, "Phòng Kỹ thuật", null, true));

        assertThat(response.departmentCode()).isEqualTo("DEPT-ENG-01");
    }

    @Test
    @DisplayName("updateDepartment retains existing departmentCode when request departmentCode is null")
    void updateDepartment_nullCode_retainsExistingDepartmentCode() {
        Department existing = Department.builder().id(10L).departmentCode("DEPT-ENG-01")
                .departmentName("Engineering").site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(siteRepository.findById(1L)).thenReturn(Optional.of(hqSite));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse response = departmentService.updateDepartment(
                10L, new DepartmentRequest(null, "Kỹ thuật mới", 1L, true));

        assertThat(response.departmentCode()).isEqualTo("DEPT-ENG-01");
        assertThat(response.departmentName()).isEqualTo("Kỹ thuật mới");
    }
}
