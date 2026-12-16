package com.fas.api.controller;

import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeStatusRequest;
import com.fas.api.dto.response.BulkImportEmployeesResponse;
import com.fas.api.dto.response.BulkImportRowError;
import com.fas.api.dto.response.CreateEmployeeResponse;
import com.fas.api.dto.response.EmployeeItem;
import com.fas.api.error.BulkImportExceptionHandler;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.security.CorrelationIdFilter;
import com.fas.service.AccountManagementService;
import com.fas.service.BulkImportValidationException;
import com.fas.service.EmployeeImportService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.MDC;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bộ kiểm thử REST Controller cho AdminEmployeeController
 * (API-BE-017, API-BE-018, API-BE-019, APD-BE-007..009, FR-BE-010, TST-BE-020, BLD-BE-021, TASK-BE-026).
 */
@ExtendWith(MockitoExtension.class)
class AdminEmployeeControllerTest {

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private AccountManagementService accountManagementService;

    @Mock
    private EmployeeImportService employeeImportService;

    @InjectMocks
    private AdminEmployeeController adminEmployeeController;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .standaloneSetup(adminEmployeeController)
                .setControllerAdvice(new BulkImportExceptionHandler(), new GlobalExceptionHandler())
                .build();
    }

    @Nested
    @DisplayName("1. Khởi tạo hồ sơ nhân sự (POST /api/v1/admin/employees - API-BE-017)")
    class CreateEmployeeTests {

        @Test
        @DisplayName("Khởi tạo hồ sơ thành công trả về 201 Created với ACTIVE + NOT_CONSENTED")
        void createEmployee_Success_Returns201() throws Exception {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com", 1L, List.of(1L), 10L
            );

            CreateEmployeeResponse response = new CreateEmployeeResponse(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    Role.EMPLOYEE, EmployeeStatus.ACTIVE, "Phòng Kỹ thuật",
                    "TempPass@123", OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );

            when(accountManagementService.createEmployee(any(CreateEmployeeRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(post("/api/v1/admin/employees")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.employeeId").value(1042))
                    .andExpect(jsonPath("$.employeeCode").value("NV-1042"))
                    .andExpect(jsonPath("$.fullName").value("Ngô Văn Dũng"))
                    .andExpect(jsonPath("$.temporaryPassword").value("TempPass@123"))
                    .andExpect(jsonPath("$.status").value("ACTIVE"))
                    .andExpect(jsonPath("$.employmentStatus").value("ACTIVE"))
                    .andExpect(jsonPath("$.biometricStatus").value("NOT_CONSENTED"));

            verify(accountManagementService).createEmployee(any(CreateEmployeeRequest.class));
        }

        @Test
        @DisplayName("Tạo nhân viên khi không truyền employeeCode -> thành công 201 Created")
        void createEmployee_WithoutEmployeeCode_Returns201() throws Exception {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    null, "Ngô Văn Dũng", "dung.nv@company.com", 1L, List.of(1L), 10L
            );

            CreateEmployeeResponse response = new CreateEmployeeResponse(
                    1042L, "EMP-ENG-260001", "Ngô Văn Dũng", "dung.nv@company.com",
                    Role.EMPLOYEE, EmployeeStatus.ACTIVE, "Phòng Kỹ thuật",
                    "TempPass@123", OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );

            when(accountManagementService.createEmployee(any(CreateEmployeeRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(post("/api/v1/admin/employees")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.employeeCode").value("EMP-ENG-260001"));

            verify(accountManagementService).createEmployee(any(CreateEmployeeRequest.class));
        }

        @Test
        @DisplayName("Trùng mã nhân viên hoặc email -> ném 409 Conflict EMPLOYEE_ALREADY_EXISTS")
        void createEmployee_Duplicate_Returns409() throws Exception {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com", 1L, List.of(1L), 10L
            );

            when(accountManagementService.createEmployee(any(CreateEmployeeRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS, "Mã nhân viên đã tồn tại: NV-1042"));

            mockMvc.perform(post("/api/v1/admin/employees")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_ALREADY_EXISTS"))
                    .andExpect(jsonPath("$.detail").value(containsString("Mã nhân viên đã tồn tại")));
        }

        @Test
        @DisplayName("Dữ liệu đầu vào không hợp lệ (mã hoặc họ tên trống, sai định dạng email) -> trả về 400 Bad Request")
        void createEmployee_InvalidInput_Returns400() throws Exception {
            CreateEmployeeRequest request = new CreateEmployeeRequest(
                    "", "", "invalid-email-format", null, null, null
            );

            mockMvc.perform(post("/api/v1/admin/employees")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

            verify(accountManagementService, never()).createEmployee(any());
        }
    }

    @Nested
    @DisplayName("2. Cập nhật hồ sơ nhân sự (PATCH /api/v1/admin/employees/{id} - API-BE-018)")
    class UpdateEmployeeProfileTests {

        @Test
        @DisplayName("Cập nhật hồ sơ thành công trả về 200 OK và EmployeeItem")
        void updateEmployeeProfile_Success_Returns200() throws Exception {
            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Ngô Văn Dũng (Mới)", "dung.new@company.com", 1L, List.of(1L), 10L
            );

            EmployeeItem response = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng (Mới)", "dung.new@company.com",
                    "Phòng R&D", Role.HR_MANAGER, EmployeeStatus.ACTIVE,
                    true, true, OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );

            when(accountManagementService.updateEmployeeProfile(eq(1042L), any(UpdateEmployeeRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(put("/api/v1/admin/employees/1042")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(1042))
                    .andExpect(jsonPath("$.fullName").value("Ngô Văn Dũng (Mới)"))
                    .andExpect(jsonPath("$.department").value("Phòng R&D"))
                    .andExpect(jsonPath("$.role").value("HR_MANAGER"));

            verify(accountManagementService).updateEmployeeProfile(eq(1042L), any(UpdateEmployeeRequest.class));
        }

        @Test
        @DisplayName("Không tìm thấy nhân viên khi cập nhật -> trả về 404 Not Found EMPLOYEE_NOT_FOUND")
        void updateEmployeeProfile_NotFound_Returns404() throws Exception {
            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Ngô Văn Dũng", null, null, null, null
            );

            when(accountManagementService.updateEmployeeProfile(eq(9999L), any(UpdateEmployeeRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=9999"));

            mockMvc.perform(put("/api/v1/admin/employees/9999")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_NOT_FOUND"));
        }

        @Test
        @DisplayName("Email mới trùng lặp với tài khoản khác -> trả về 409 Conflict EMPLOYEE_ALREADY_EXISTS")
        void updateEmployeeProfile_DuplicateEmail_Returns409() throws Exception {
            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    null, "existing@company.com", null, null, null
            );

            when(accountManagementService.updateEmployeeProfile(eq(1042L), any(UpdateEmployeeRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_ALREADY_EXISTS, "Email đã tồn tại: existing@company.com"));

            mockMvc.perform(put("/api/v1/admin/employees/1042")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_ALREADY_EXISTS"));
        }

        @Test
        @DisplayName("Email sai định dạng khi cập nhật -> trả về 400 Bad Request VALIDATION_FAILED")
        void updateEmployeeProfile_InvalidEmail_Returns400() throws Exception {
            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    null, "not-an-email", null, null, null
            );

            mockMvc.perform(put("/api/v1/admin/employees/1042")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

            verify(accountManagementService, never()).updateEmployeeProfile(any(), any());
        }
    }

    @Nested
    @DisplayName("3. Vô hiệu hóa hoặc cập nhật trạng thái nhân sự (PATCH /api/v1/admin/employees/{id}/status - API-BE-019)")
    class UpdateEmployeeStatusTests {

        @Test
        @DisplayName("Vô hiệu hóa nhân sự (status = TERMINATED) thành công trả về 200 OK")
        void updateEmployeeStatus_Terminate_Returns200() throws Exception {
            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmploymentStatus.TERMINATED, LocalDate.of(2026, 10, 15), "Thôi việc theo nguyện vọng cá nhân"
            );

            EmployeeItem response = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    "Phòng Kỹ thuật", Role.EMPLOYEE, EmployeeStatus.TERMINATED,
                    false, false, OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );

            when(accountManagementService.updateEmployeeStatus(eq(1042L), any(UpdateEmployeeStatusRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(patch("/api/v1/admin/employees/1042/status")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(1042))
                    .andExpect(jsonPath("$.status").value("TERMINATED"));

            verify(accountManagementService).updateEmployeeStatus(eq(1042L), any(UpdateEmployeeStatusRequest.class));
        }

        @Test
        @DisplayName("Không tìm thấy nhân viên khi cập nhật trạng thái -> trả về 404 Not Found")
        void updateEmployeeStatus_NotFound_Returns404() throws Exception {
            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmploymentStatus.TERMINATED, LocalDate.of(2026, 10, 15), "Lý do hợp lệ"
            );

            when(accountManagementService.updateEmployeeStatus(eq(9999L), any(UpdateEmployeeStatusRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=9999"));

            mockMvc.perform(patch("/api/v1/admin/employees/9999/status")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_NOT_FOUND"));
        }

        @Test
        @DisplayName("Trạng thái để trống khi gọi cập nhật -> trả về 400 Bad Request VALIDATION_FAILED")
        void updateEmployeeStatus_NullStatus_Returns400() throws Exception {
            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    null, null, "Thiếu trạng thái"
            );

            mockMvc.perform(patch("/api/v1/admin/employees/1042/status")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

            verify(accountManagementService, never()).updateEmployeeStatus(any(), any());
        }

        @Test
        @DisplayName("Cập nhật trạng thái theo payload employmentStatus + terminatedDate trả về 200 OK")
        void updateEmployeeStatus_WithEmploymentStatusPayload_Returns200() throws Exception {
            UpdateEmployeeStatusRequest request = new UpdateEmployeeStatusRequest(
                    EmploymentStatus.TERMINATED, LocalDate.of(2026, 10, 15), "Nghỉ việc"
            );
            EmployeeItem response = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    "Phòng Kỹ thuật", Role.EMPLOYEE, EmployeeStatus.TERMINATED,
                    false, false, OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );
            when(accountManagementService.updateEmployeeStatus(eq(1042L), any(UpdateEmployeeStatusRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(patch("/api/v1/admin/employees/1042/status")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.employmentStatus").value("TERMINATED"));
        }
    }

    @Nested
    @DisplayName("4. Chi tiết & PUT hồ sơ nhân sự (GET/PUT /api/v1/admin/employees/{id})")
    class GetAndPutEmployeeTests {

        @Test
        @DisplayName("GET /api/v1/admin/employees/{id} trả về 200 OK")
        void getEmployeeById_Returns200() throws Exception {
            EmployeeItem response = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    1L, java.util.List.of(1L), 10L, "Phòng Kỹ thuật", Role.EMPLOYEE,
                    EmployeeStatus.ACTIVE, EmploymentStatus.ACTIVE, BiometricStatus.ENROLLED,
                    null, null, true, true, OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );
            when(accountManagementService.getEmployeeById(1042L)).thenReturn(response);

            mockMvc.perform(get("/api/v1/admin/employees/1042"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.siteId").value(1))
                    .andExpect(jsonPath("$.biometricStatus").value("ENROLLED"));
        }

        @Test
        @DisplayName("PUT /api/v1/admin/employees/{id} trả về 200 OK")
        void putEmployeeProfile_Returns200() throws Exception {
            UpdateEmployeeRequest request = new UpdateEmployeeRequest(
                    "Ngô Văn Dũng", "dung.nv@company.com", 1L, List.of(1L), 10L
            );
            EmployeeItem response = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    "Kỹ thuật", Role.EMPLOYEE, EmployeeStatus.ACTIVE,
                    false, false, OffsetDateTime.parse("2026-10-11T08:00:00+07:00")
            );
            when(accountManagementService.updateEmployeeProfile(eq(1042L), any(UpdateEmployeeRequest.class)))
                    .thenReturn(response);

            mockMvc.perform(put("/api/v1/admin/employees/1042")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(1042));
        }
    }

    @Nested
    @DisplayName("5. Nhập hàng loạt nhân sự & tải tệp mẫu (POST /import & GET /import/template - FR-22)")
    class BulkImportTests {

        @Test
        @DisplayName("POST /api/v1/admin/employees/import thành công -> 201 Created")
        void importEmployees_Success_Returns201() throws Exception {
            MockMultipartFile file = new MockMultipartFile(
                    "file",
                    "employees.csv",
                    "text/csv",
                    "employeeCode,fullName,email,siteCode\nNV-01,Nguyen Van A,a@company.com,SITE-HQ\n"
                            .getBytes(StandardCharsets.UTF_8));
            BulkImportEmployeesResponse response = new BulkImportEmployeesResponse(
                    1, "employees.csv", OffsetDateTime.parse("2026-10-11T08:00:00+07:00"));

            when(employeeImportService.importEmployees(any())).thenReturn(response);

            mockMvc.perform(multipart("/api/v1/admin/employees/import").file(file))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.importedCount").value(1))
                    .andExpect(jsonPath("$.fileName").value("employees.csv"));
        }

        @Test
        @DisplayName("POST /api/v1/admin/employees/import lỗi kiểm định -> 400 RFC 9457 kèm rowErrors[] và correlationId")
        void importEmployees_ValidationError_Returns400WithRowErrorsAndCorrelationId() throws Exception {
            MockMultipartFile file = new MockMultipartFile(
                    "file", "bad.csv", "text/csv", "employeeCode\n".getBytes(StandardCharsets.UTF_8));

            when(employeeImportService.importEmployees(any()))
                    .thenThrow(new BulkImportValidationException(List.of(
                            new BulkImportRowError(2, "email", "Định dạng email không hợp lệ"))));

            MDC.put(CorrelationIdFilter.MDC_KEY, "corr-import-123");
            try {
                mockMvc.perform(multipart("/api/v1/admin/employees/import").file(file))
                        .andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                        .andExpect(jsonPath("$.correlationId").value("corr-import-123"))
                        .andExpect(jsonPath("$.rowErrors[0].rowNumber").value(2))
                        .andExpect(jsonPath("$.rowErrors[0].field").value("email"));
            } finally {
                MDC.remove(CorrelationIdFilter.MDC_KEY);
            }
        }

        @Test
        @DisplayName("POST /api/v1/admin/employees/import vi phạm SoD -> 403 SOD_VIOLATION")
        void importEmployees_SodViolation_Returns403() throws Exception {
            MockMultipartFile file = new MockMultipartFile(
                    "file", "sod.csv", "text/csv", "employeeCode\n".getBytes(StandardCharsets.UTF_8));

            when(employeeImportService.importEmployees(any()))
                    .thenThrow(new ApiException(ApiErrorCode.SOD_VIOLATION, "HR_MANAGER chỉ được phép nhập EMPLOYEE"));

            mockMvc.perform(multipart("/api/v1/admin/employees/import").file(file))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("SOD_VIOLATION"));
        }

        @Test
        @DisplayName("GET /api/v1/admin/employees/import/template?format=csv trả về 200 OK kèm Content-Disposition")
        void downloadImportTemplate_Csv_Returns200() throws Exception {
            byte[] content = "employeeCode,fullName,email,siteCode,departmentCode,role\r\n"
                    .getBytes(StandardCharsets.UTF_8);
            when(employeeImportService.generateTemplate("csv"))
                    .thenReturn(new EmployeeImportService.TemplateFile(
                            content, "text/csv; charset=UTF-8", "employee-import-template.csv"));

            mockMvc.perform(get("/api/v1/admin/employees/import/template").param("format", "csv"))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Content-Disposition",
                            containsString("employee-import-template.csv")));
        }
    }
}
