package com.fas.api.controller;

import com.fas.api.dto.department.DepartmentPatchRequest;
import com.fas.api.dto.department.DepartmentRequest;
import com.fas.api.dto.department.DepartmentResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.service.DepartmentService;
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
class DepartmentControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private DepartmentService departmentService;

    @InjectMocks
    private DepartmentController departmentController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(departmentController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/departments returns unwrapped list")
    void listDepartments_Returns200() throws Exception {
        when(departmentService.listDepartments(1L, true)).thenReturn(List.of(
                new DepartmentResponse(10L, "ENG", "Engineering", 1L, true)));

        mockMvc.perform(get("/api/v1/admin/departments")
                        .param("siteId", "1")
                        .param("activeOnly", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].departmentCode").value("ENG"));
    }

    @Test
    @DisplayName("POST /api/v1/admin/departments returns 201 Created")
    void createDepartment_Returns201() throws Exception {
        DepartmentRequest request = new DepartmentRequest("ENG", "Engineering", 1L, true);
        when(departmentService.createDepartment(any(DepartmentRequest.class)))
                .thenReturn(new DepartmentResponse(10L, "ENG", "Engineering", 1L, true));

        mockMvc.perform(post("/api/v1/admin/departments")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(10))
                .andExpect(jsonPath("$.siteId").value(1));
    }

    @Test
    @DisplayName("PUT /api/v1/admin/departments/{id} returns 200 OK")
    void updateDepartment_Returns200() throws Exception {
        DepartmentRequest request = new DepartmentRequest("ENG", "R&D", 1L, true);
        when(departmentService.updateDepartment(eq(10L), any(DepartmentRequest.class)))
                .thenReturn(new DepartmentResponse(10L, "ENG", "R&D", 1L, true));

        mockMvc.perform(put("/api/v1/admin/departments/10")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.departmentName").value("R&D"));
    }

    @Test
    @DisplayName("PATCH /api/v1/admin/departments/{id} returns 200 OK")
    void patchDepartment_Returns200() throws Exception {
        when(departmentService.patchDepartment(eq(10L), any(DepartmentPatchRequest.class)))
                .thenReturn(new DepartmentResponse(10L, "ENG", "Engineering", 1L, false));

        mockMvc.perform(patch("/api/v1/admin/departments/10")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new DepartmentPatchRequest(null, null, false))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isActive").value(false));
    }

    @Test
    @DisplayName("POST /api/v1/admin/departments without departmentCode passes validation and returns 201")
    void createDepartment_WithoutCode_Returns201() throws Exception {
        when(departmentService.createDepartment(any(DepartmentRequest.class)))
                .thenReturn(new DepartmentResponse(12L, "DEPT-ENG-01", "Phòng Kỹ thuật", 1L, true));

        mockMvc.perform(post("/api/v1/admin/departments")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"departmentName\":\"Phòng Kỹ thuật\",\"siteId\":1}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.departmentCode").value("DEPT-ENG-01"));
    }
}
