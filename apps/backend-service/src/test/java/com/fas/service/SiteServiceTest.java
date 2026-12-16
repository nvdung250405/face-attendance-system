package com.fas.service;

import com.fas.api.dto.site.SitePatchRequest;
import com.fas.api.dto.site.SiteRequest;
import com.fas.api.dto.site.SiteResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Site;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.repository.KioskRepository;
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
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SiteServiceTest {

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private KioskRepository kioskRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private AuditService auditService;

    private SiteService siteService;

    @BeforeEach
    void setUp() {
        siteService = new SiteService(siteRepository, kioskRepository, userRepository, auditService);
    }

    @Test
    @DisplayName("listSites with activeOnly=true returns active sites sorted by siteCode")
    void listSites_ActiveOnly_Success() {
        Site site = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở chính")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findByIsActiveTrueOrderBySiteCodeAsc()).thenReturn(List.of(site));

        List<SiteResponse> result = siteService.listSites(true);

        assertThat(result).hasSize(1);
        assertThat(result.get(0).siteCode()).isEqualTo("SITE-HQ");
    }

    @Test
    @DisplayName("listSites with activeOnly=null returns all sites")
    void listSites_All_Success() {
        Site site = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở chính")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findAll(any(Sort.class))).thenReturn(List.of(site));

        List<SiteResponse> result = siteService.listSites(null);

        assertThat(result).hasSize(1);
    }

    @Test
    @DisplayName("createSite normalizes code, validates timezone, and records audit")
    void createSite_Success() {
        SiteRequest request = new SiteRequest("site-hcm", "Chi nhánh HCM", "Asia/Ho_Chi_Minh", true);
        when(siteRepository.existsBySiteCode("SITE-HCM")).thenReturn(false);
        when(siteRepository.save(any(Site.class))).thenAnswer(inv -> {
            Site s = inv.getArgument(0);
            s.setId(2L);
            return s;
        });

        SiteResponse response = siteService.createSite(request);

        assertThat(response.id()).isEqualTo(2L);
        assertThat(response.siteCode()).isEqualTo("SITE-HCM");
        verify(auditService).logAudit(eq("CREATE_SITE"), eq("SITE"), eq("2"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("createSite rejects duplicate siteCode with 409 CONFLICT")
    void createSite_DuplicateCode_ThrowsConflict() {
        SiteRequest request = new SiteRequest("SITE-HQ", "Trụ sở", "Asia/Ho_Chi_Minh", true);
        when(siteRepository.existsBySiteCode("SITE-HQ")).thenReturn(true);

        assertThatThrownBy(() -> siteService.createSite(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("createSite rejects invalid IANA timezone with 400 VALIDATION_FAILED")
    void createSite_InvalidTimezone_ThrowsValidationFailed() {
        SiteRequest request = new SiteRequest("SITE-BAD", "Bad", "Invalid/Zone", true);
        when(siteRepository.existsBySiteCode("SITE-BAD")).thenReturn(false);

        assertThatThrownBy(() -> siteService.createSite(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
    }

    @Test
    @DisplayName("patchSite updates active flag and name")
    void patchSite_Success() {
        Site existing = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(siteRepository.save(any(Site.class))).thenAnswer(inv -> inv.getArgument(0));

        SiteResponse response = siteService.patchSite(1L, new SitePatchRequest("Trụ sở mới", null, false));

        assertThat(response.siteName()).isEqualTo("Trụ sở mới");
        assertThat(response.isActive()).isFalse();
    }

    @Test
    @DisplayName("patchSite blocks deactivation with 409 CONFLICT when active kiosk references site")
    void patchSite_DeactivateWithActiveKiosk_ThrowsConflict() {
        Site existing = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(kioskRepository.existsBySiteIdAndIsActiveTrue(1L)).thenReturn(true);

        assertThatThrownBy(() -> siteService.patchSite(1L, new SitePatchRequest(null, null, false)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("updateSite blocks deactivation with 409 CONFLICT when active user references site")
    void updateSite_DeactivateWithActiveUser_ThrowsConflict() {
        Site existing = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(kioskRepository.existsBySiteIdAndIsActiveTrue(1L)).thenReturn(false);
        when(userRepository.existsBySiteIdAndEmploymentStatus(1L, EmploymentStatus.ACTIVE)).thenReturn(true);

        assertThatThrownBy(() -> siteService.updateSite(
                1L, new SiteRequest("SITE-HQ", "Trụ sở", "Asia/Ho_Chi_Minh", false)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode()).isEqualTo(ApiErrorCode.CONFLICT));
    }

    @Test
    @DisplayName("updateSite throws 404 RESOURCE_NOT_FOUND when missing")
    void updateSite_NotFound_Throws404() {
        when(siteRepository.findById(99L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> siteService.updateSite(
                99L, new SiteRequest("SITE-99", "Name", "Asia/Ho_Chi_Minh", true)))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    @DisplayName("createSite auto-generates SITE-[SLUG]-01 when siteCode is null or blank")
    void createSite_NullCode_AutoGeneratesSiteCode() {
        when(siteRepository.findTopBySiteCodeStartingWithOrderBySiteCodeDesc("SITE-DN-"))
                .thenReturn(Optional.empty());
        when(siteRepository.existsBySiteCode("SITE-DN-01")).thenReturn(false);
        when(siteRepository.save(any(Site.class))).thenAnswer(inv -> {
            Site s = inv.getArgument(0);
            s.setId(5L);
            return s;
        });

        SiteResponse response = siteService.createSite(
                new SiteRequest(null, "Chi nhánh Đà Nẵng", "Asia/Ho_Chi_Minh", true));

        assertThat(response.siteCode()).isEqualTo("SITE-DN-01");
    }

    @Test
    @DisplayName("updateSite retains existing siteCode when request siteCode is null")
    void updateSite_NullCode_RetainsExistingSiteCode() {
        Site existing = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Trụ sở")
                .timezone("Asia/Ho_Chi_Minh").isActive(true).build();
        when(siteRepository.findById(1L)).thenReturn(Optional.of(existing));
        when(siteRepository.save(any(Site.class))).thenAnswer(inv -> inv.getArgument(0));

        SiteResponse response = siteService.updateSite(
                1L, new SiteRequest(null, "Trụ sở mới", "Asia/Ho_Chi_Minh", true));

        assertThat(response.siteCode()).isEqualTo("SITE-HQ");
        assertThat(response.siteName()).isEqualTo("Trụ sở mới");
    }
}
