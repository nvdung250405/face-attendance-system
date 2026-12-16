package com.fas.api.controller;

import com.fas.api.dto.site.SitePatchRequest;
import com.fas.api.dto.site.SiteRequest;
import com.fas.api.dto.site.SiteResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.service.SiteService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class SiteControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private SiteService siteService;

    @InjectMocks
    private SiteController siteController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(siteController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/sites returns unwrapped JSON array")
    void listSites_ReturnsUnwrappedArray() throws Exception {
        when(siteService.listSites(true)).thenReturn(List.of(
                new SiteResponse(1L, "SITE-HQ", "Trụ sở chính", "Asia/Ho_Chi_Minh", true)));

        mockMvc.perform(get("/api/v1/admin/sites").param("activeOnly", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].siteCode").value("SITE-HQ"))
                .andExpect(jsonPath("$[0].timezone").value("Asia/Ho_Chi_Minh"));
    }

    @Test
    @DisplayName("POST /api/v1/admin/sites returns 201 Created with unwrapped Site")
    void createSite_Returns201() throws Exception {
        SiteRequest request = new SiteRequest("SITE-DN", "Đà Nẵng", "Asia/Ho_Chi_Minh", true);
        when(siteService.createSite(any(SiteRequest.class)))
                .thenReturn(new SiteResponse(2L, "SITE-DN", "Đà Nẵng", "Asia/Ho_Chi_Minh", true));

        mockMvc.perform(post("/api/v1/admin/sites")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(2))
                .andExpect(jsonPath("$.siteCode").value("SITE-DN"));
    }

    @Test
    @DisplayName("PUT /api/v1/admin/sites/{id} updates site and returns 200")
    void updateSite_Returns200() throws Exception {
        SiteRequest request = new SiteRequest("SITE-HQ", "Trụ sở mới", "Asia/Ho_Chi_Minh", true);
        when(siteService.updateSite(eq(1L), any(SiteRequest.class)))
                .thenReturn(new SiteResponse(1L, "SITE-HQ", "Trụ sở mới", "Asia/Ho_Chi_Minh", true));

        mockMvc.perform(put("/api/v1/admin/sites/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteName").value("Trụ sở mới"));
    }

    @Test
    @DisplayName("PATCH /api/v1/admin/sites/{id} handles 404 ProblemDetail")
    void patchSite_NotFound_Returns404() throws Exception {
        when(siteService.patchSite(eq(99L), any(SitePatchRequest.class)))
                .thenThrow(new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND, "Not found"));

        mockMvc.perform(patch("/api/v1/admin/sites/99")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new SitePatchRequest(null, null, false))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    @DisplayName("POST /api/v1/admin/sites without siteCode passes validation and returns 201")
    void createSite_WithoutSiteCode_Returns201() throws Exception {
        when(siteService.createSite(any(SiteRequest.class)))
                .thenReturn(new SiteResponse(3L, "SITE-DN-01", "Chi nhánh Đà Nẵng", "Asia/Ho_Chi_Minh", true));

        mockMvc.perform(post("/api/v1/admin/sites")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"siteName\":\"Chi nhánh Đà Nẵng\",\"timezone\":\"Asia/Ho_Chi_Minh\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.siteCode").value("SITE-DN-01"));
    }
}
