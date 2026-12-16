package com.fas.service;

import com.fas.api.dto.site.SitePatchRequest;
import com.fas.api.dto.site.SiteRequest;
import com.fas.api.dto.site.SiteResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.common.generator.BusinessCodeGenerator;
import com.fas.data.entity.Site;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Service managing physical sites and timezone boundaries.
 */
@Service
public class SiteService {

    private final SiteRepository siteRepository;
    private final KioskRepository kioskRepository;
    private final UserRepository userRepository;
    private final AuditService auditService;
    private final BusinessCodeGenerator businessCodeGenerator;

    @Autowired
    public SiteService(
            SiteRepository siteRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            AuditService auditService,
            BusinessCodeGenerator businessCodeGenerator) {
        this.siteRepository = siteRepository;
        this.kioskRepository = kioskRepository;
        this.userRepository = userRepository;
        this.auditService = auditService;
        this.businessCodeGenerator = businessCodeGenerator != null
                ? businessCodeGenerator
                : new BusinessCodeGenerator(null, null, null, siteRepository, null, Clock.systemDefaultZone());
    }

    public SiteService(
            SiteRepository siteRepository,
            KioskRepository kioskRepository,
            UserRepository userRepository,
            AuditService auditService) {
        this(siteRepository, kioskRepository, userRepository, auditService, null);
    }

    public SiteService(SiteRepository siteRepository, AuditService auditService) {
        this(siteRepository, null, null, auditService, null);
    }

    public SiteService(SiteRepository siteRepository) {
        this(siteRepository, null, null, null, null);
    }

    /**
     * Lists all sites or only active sites ordered by site code.
     */
    @Transactional(readOnly = true)
    public List<SiteResponse> listSites(Boolean activeOnly) {
        List<Site> sites = Boolean.TRUE.equals(activeOnly)
                ? siteRepository.findByIsActiveTrueOrderBySiteCodeAsc()
                : siteRepository.findAll(Sort.by(Sort.Direction.ASC, "siteCode"));
        return sites.stream().map(SiteResponse::fromEntity).toList();
    }

    /**
     * Creates a new physical site.
     */
    @Transactional
    public SiteResponse createSite(SiteRequest request) {
        String siteCode = StringUtils.hasText(request.siteCode())
                ? normalizeCode(request.siteCode())
                : businessCodeGenerator.generateSiteCode(request.siteName());
        if (siteRepository.existsBySiteCode(siteCode)) {
            throw new ApiException(ApiErrorCode.CONFLICT, "Mã cơ sở đã tồn tại: " + siteCode);
        }
        String timezone = validateTimezone(request.timezone());
        boolean isActive = request.isActive() == null || request.isActive();

        Site site = Site.builder()
                .siteCode(siteCode)
                .siteName(request.siteName().trim())
                .timezone(timezone)
                .isActive(isActive)
                .build();

        Site saved = siteRepository.save(site);
        recordAudit("CREATE_SITE", saved.getId(), null, toAuditState(saved));
        return SiteResponse.fromEntity(saved);
    }

    /**
     * Replaces an existing physical site.
     */
    @Transactional
    public SiteResponse updateSite(Long id, SiteRequest request) {
        Site site = findSiteById(id);
        Map<String, Object> beforeState = toAuditState(site);

        String newCode = StringUtils.hasText(request.siteCode())
                ? normalizeCode(request.siteCode())
                : site.getSiteCode();
        if (!newCode.equalsIgnoreCase(site.getSiteCode()) && siteRepository.existsBySiteCode(newCode)) {
            throw new ApiException(ApiErrorCode.CONFLICT, "Mã cơ sở đã tồn tại: " + newCode);
        }

        site.setSiteCode(newCode);
        site.setSiteName(request.siteName().trim());
        site.setTimezone(validateTimezone(request.timezone()));
        if (request.isActive() != null) {
            if (Boolean.FALSE.equals(request.isActive())) {
                assertCanDeactivateSite(site.getId());
            }
            site.setIsActive(request.isActive());
        }

        Site saved = siteRepository.save(site);
        recordAudit("UPDATE_SITE", saved.getId(), beforeState, toAuditState(saved));
        return SiteResponse.fromEntity(saved);
    }

    /**
     * Partially updates a physical site (name, timezone, or active flag).
     */
    @Transactional
    public SiteResponse patchSite(Long id, SitePatchRequest request) {
        Site site = findSiteById(id);
        Map<String, Object> beforeState = toAuditState(site);

        if (request != null) {
            if (StringUtils.hasText(request.siteName())) {
                site.setSiteName(request.siteName().trim());
            }
            if (StringUtils.hasText(request.timezone())) {
                site.setTimezone(validateTimezone(request.timezone()));
            }
            if (request.isActive() != null) {
                if (Boolean.FALSE.equals(request.isActive())) {
                    assertCanDeactivateSite(site.getId());
                }
                site.setIsActive(request.isActive());
            }
        }

        Site saved = siteRepository.save(site);
        recordAudit("UPDATE_SITE", saved.getId(), beforeState, toAuditState(saved));
        return SiteResponse.fromEntity(saved);
    }

    private void assertCanDeactivateSite(Long siteId) {
        if (kioskRepository != null && kioskRepository.existsBySiteIdAndIsActiveTrue(siteId)) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Không thể vô hiệu hóa cơ sở khi vẫn còn trạm Kiosk đang hoạt động tham chiếu");
        }
        if (userRepository != null
                && userRepository.existsBySiteIdAndEmploymentStatus(siteId, EmploymentStatus.ACTIVE)) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Không thể vô hiệu hóa cơ sở khi vẫn còn nhân viên đang làm việc tham chiếu");
        }
    }

    private Site findSiteById(Long id) {
        return siteRepository.findById(id)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy cơ sở ID=" + id));
    }

    private String normalizeCode(String code) {
        return code.trim().toUpperCase(Locale.ROOT);
    }

    private String validateTimezone(String timezone) {
        String trimmed = timezone.trim();
        try {
            ZoneId.of(trimmed);
            return trimmed;
        } catch (DateTimeException ex) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Múi giờ không hợp lệ: " + timezone);
        }
    }

    private void recordAudit(String action, Long id, Object beforeState, Object afterState) {
        if (auditService != null) {
            auditService.logAudit(action, "SITE", String.valueOf(id), beforeState, afterState, false);
        }
    }

    private Map<String, Object> toAuditState(Site site) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", site.getId());
        map.put("siteCode", site.getSiteCode());
        map.put("siteName", site.getSiteName());
        map.put("timezone", site.getTimezone());
        map.put("isActive", site.getIsActive());
        return map;
    }
}
