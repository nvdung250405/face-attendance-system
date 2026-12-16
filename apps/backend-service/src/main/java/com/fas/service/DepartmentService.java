package com.fas.service;

import com.fas.api.dto.department.DepartmentPatchRequest;
import com.fas.api.dto.department.DepartmentRequest;
import com.fas.api.dto.department.DepartmentResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.entity.Department;
import com.fas.data.entity.Site;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Service managing organizational departments optionally scoped to a physical site.
 */
@Service
public class DepartmentService {

    private final DepartmentRepository departmentRepository;
    private final SiteRepository siteRepository;
    private final UserRepository userRepository;
    private final AuditService auditService;
    private final BusinessCodeGenerator businessCodeGenerator;

    @Autowired
    public DepartmentService(
            DepartmentRepository departmentRepository,
            SiteRepository siteRepository,
            UserRepository userRepository,
            AuditService auditService,
            BusinessCodeGenerator businessCodeGenerator) {
        this.departmentRepository = departmentRepository;
        this.siteRepository = siteRepository;
        this.userRepository = userRepository;
        this.auditService = auditService;
        this.businessCodeGenerator = businessCodeGenerator != null
                ? businessCodeGenerator
                : new BusinessCodeGenerator(null, null, null, siteRepository, departmentRepository,
                        Clock.systemDefaultZone());
    }

    public DepartmentService(
            DepartmentRepository departmentRepository,
            SiteRepository siteRepository,
            UserRepository userRepository,
            AuditService auditService) {
        this(departmentRepository, siteRepository, userRepository, auditService, null);
    }

    public DepartmentService(
            DepartmentRepository departmentRepository,
            SiteRepository siteRepository,
            AuditService auditService) {
        this(departmentRepository, siteRepository, null, auditService, null);
    }

    public DepartmentService(DepartmentRepository departmentRepository, SiteRepository siteRepository) {
        this(departmentRepository, siteRepository, null, null, null);
    }

    /**
     * Lists departments filtered optionally by site and active status.
     */
    @Transactional(readOnly = true)
    public List<DepartmentResponse> listDepartments(Long siteId, Boolean activeOnly) {
        return departmentRepository.findAll(Sort.by(Sort.Direction.ASC, "departmentCode")).stream()
                .filter(d -> siteId == null || (d.getSite() != null && siteId.equals(d.getSite().getId())))
                .filter(d -> !Boolean.TRUE.equals(activeOnly) || Boolean.TRUE.equals(d.getIsActive()))
                .map(DepartmentResponse::fromEntity)
                .toList();
    }

    /**
     * Creates a new department.
     */
    @Transactional
    public DepartmentResponse createDepartment(DepartmentRequest request) {
        String code = StringUtils.hasText(request.departmentCode())
                ? normalizeCode(request.departmentCode())
                : businessCodeGenerator.generateDepartmentCode(request.departmentName());
        if (departmentRepository.existsByDepartmentCode(code)) {
            throw new ApiException(ApiErrorCode.CONFLICT, "Mã phòng ban đã tồn tại: " + code);
        }

        Site site = resolveSite(request.siteId());
        boolean isActive = request.isActive() == null || request.isActive();

        Department department = Department.builder()
                .departmentCode(code)
                .departmentName(request.departmentName().trim())
                .site(site)
                .isActive(isActive)
                .build();

        Department saved = departmentRepository.save(department);
        recordAudit("CREATE_DEPARTMENT", saved.getId(), null, toAuditState(saved));
        return DepartmentResponse.fromEntity(saved);
    }

    /**
     * Replaces an existing department.
     */
    @Transactional
    public DepartmentResponse updateDepartment(Long id, DepartmentRequest request) {
        Department department = findDepartmentById(id);
        Map<String, Object> beforeState = toAuditState(department);

        String newCode = StringUtils.hasText(request.departmentCode())
                ? normalizeCode(request.departmentCode())
                : department.getDepartmentCode();
        if (!newCode.equalsIgnoreCase(department.getDepartmentCode())
                && departmentRepository.existsByDepartmentCode(newCode)) {
            throw new ApiException(ApiErrorCode.CONFLICT, "Mã phòng ban đã tồn tại: " + newCode);
        }

        department.setDepartmentCode(newCode);
        department.setDepartmentName(request.departmentName().trim());
        department.setSite(resolveSite(request.siteId()));
        if (request.isActive() != null) {
            if (Boolean.FALSE.equals(request.isActive())) {
                assertCanDeactivateDepartment(department.getId());
            }
            department.setIsActive(request.isActive());
        }

        Department saved = departmentRepository.save(department);
        recordAudit("UPDATE_DEPARTMENT", saved.getId(), beforeState, toAuditState(saved));
        return DepartmentResponse.fromEntity(saved);
    }

    /**
     * Partially updates a department (name, site, or active flag).
     */
    @Transactional
    public DepartmentResponse patchDepartment(Long id, DepartmentPatchRequest request) {
        Department department = findDepartmentById(id);
        Map<String, Object> beforeState = toAuditState(department);

        if (request != null) {
            if (StringUtils.hasText(request.departmentName())) {
                department.setDepartmentName(request.departmentName().trim());
            }
            if (request.siteId() != null) {
                department.setSite(resolveSite(request.siteId()));
            }
            if (request.isActive() != null) {
                if (Boolean.FALSE.equals(request.isActive())) {
                    assertCanDeactivateDepartment(department.getId());
                }
                department.setIsActive(request.isActive());
            }
        }

        Department saved = departmentRepository.save(department);
        recordAudit("UPDATE_DEPARTMENT", saved.getId(), beforeState, toAuditState(saved));
        return DepartmentResponse.fromEntity(saved);
    }

    private void assertCanDeactivateDepartment(Long departmentId) {
        if (userRepository != null
                && userRepository.existsByDepartmentRefIdAndEmploymentStatus(departmentId, EmploymentStatus.ACTIVE)) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Không thể vô hiệu hóa phòng ban khi vẫn còn nhân viên đang làm việc tham chiếu");
        }
    }

    private Department findDepartmentById(Long id) {
        return departmentRepository.findById(id)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy phòng ban ID=" + id));
    }

    private Site resolveSite(Long siteId) {
        if (siteId == null) {
            return null;
        }
        return siteRepository.findById(siteId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy cơ sở ID=" + siteId));
    }

    private String normalizeCode(String code) {
        return code.trim().toUpperCase(Locale.ROOT);
    }

    private void recordAudit(String action, Long id, Object beforeState, Object afterState) {
        if (auditService != null) {
            auditService.logAudit(action, "DEPARTMENT", String.valueOf(id), beforeState, afterState, false);
        }
    }

    private Map<String, Object> toAuditState(Department department) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", department.getId());
        map.put("departmentCode", department.getDepartmentCode());
        map.put("departmentName", department.getDepartmentName());
        map.put("siteId", department.getSite() != null ? department.getSite().getId() : null);
        map.put("isActive", department.getIsActive());
        return map;
    }
}
