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
import static org.mockito.Mockito.when;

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

    @BeforeEach
    void setUp() {
        departmentService = new DepartmentService(departmentRepository, siteRepository, userRepository, auditService);
        hqSite = Site.builder().id(1L).siteCode("SITE-HQ").siteName("HQ").timezone("Asia/Ho_Chi_Minh").build();
    }

    @Test
    @DisplayName("listDepartments filters by siteId and activeOnly")
    void listDepartments_FiltersCorrectly() {
        Department d1 = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        Department d2 = Department.builder().id(11L).departmentCode("HR").departmentName("Human Resources")
                .site(hqSite).isActive(false).build();
        when(departmentRepository.findAll(any(Sort.class))).thenReturn(List.of(d1, d2));

        List<DepartmentResponse> result = departmentService.listDepartments(1L, true);

        assertThat(result).hasSize(1);
        assertThat(result.get(0).departmentCode()).isEqualTo("ENG");
    }

    @Test
    @DisplayName("createDepartment links site and normalizes code")
    void createDepartment_Success() {
        DepartmentRequest request = new DepartmentRequest("eng", "Kỹ thuật", 1L, true);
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
        assertThat(response.siteId()).isEqualTo(1L);
    }

    @Test
    @DisplayName("createDepartment throws 409 CONFLICT when departmentCode exists")
    void createDepartment_Duplicate_ThrowsConflict() {
        when(departmentRepository.existsByDepartmentCode("ENG")).thenReturn(true);

        assertThatThrownBy(() -> departmentService.createDepartment(
                new DepartmentRequest("ENG", "Engineering", 1L, true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("patchDepartment updates name and active status")
    void patchDepartment_Success() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Old")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(departmentRepository.save(any(Department.class))).thenAnswer(inv -> inv.getArgument(0));

        DepartmentResponse response = departmentService.patchDepartment(
                10L, new DepartmentPatchRequest("New Name", null, false));

        assertThat(response.departmentName()).isEqualTo("New Name");
        assertThat(response.isActive()).isFalse();
    }

    @Test
    @DisplayName("patchDepartment blocks deactivation with 409 CONFLICT when active users reference department")
    void patchDepartment_DeactivateWithActiveUsers_ThrowsConflict() {
        Department existing = Department.builder().id(10L).departmentCode("ENG").departmentName("Engineering")
                .site(hqSite).isActive(true).build();
        when(departmentRepository.findById(10L)).thenReturn(Optional.of(existing));
        when(userRepository.existsByDepartmentRefIdAndEmploymentStatus(10L, EmploymentStatus.ACTIVE)).thenReturn(true);

        assertThatThrownBy(() -> departmentService.patchDepartment(
                10L, new DepartmentPatchRequest(null, null, false)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }
}
