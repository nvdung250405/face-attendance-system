package com.fas.service;

import com.fas.api.dto.response.BulkImportEmployeesResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Department;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.CurrentUserService;
import com.fas.service.audit.AuditService;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiểm thử đơn vị cho {@link EmployeeImportService} (PR-17, FR-22, ADR-0008).
 */
@ExtendWith(MockitoExtension.class)
class EmployeeImportServiceTest {

    @Mock
    private UserRepository userRepository;

    @Mock
    private SiteRepository siteRepository;

    @Mock
    private DepartmentRepository departmentRepository;

    @Mock
    private CurrentUserService currentUserService;

    @Mock
    private AuditService auditService;

    private EmployeeImportService service;
    private Site hqSite;
    private Department engDept;

    @BeforeEach
    void setUp() {
        Clock fixedClock = Clock.fixed(Instant.parse("2026-10-15T03:00:00Z"), ZoneOffset.UTC);
        service = new EmployeeImportService(
                userRepository, siteRepository, departmentRepository, currentUserService, auditService, null, fixedClock);
        hqSite = Site.builder().id(1L).siteCode("SITE-HQ").siteName("Headquarters").isActive(true).build();
        engDept = Department.builder()
                .id(10L)
                .departmentCode("DEPT-ENG")
                .departmentName("Engineering")
                .site(hqSite)
                .isActive(true)
                .build();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    @DisplayName("Nhập hàng loạt từ tệp CSV hợp lệ: passwordHash = null, ACTIVE/NOT_CONSENTED, gán site/dept và ghi AuditLog")
    void importEmployees_ValidCsv_PersistsAllUsersWithNullPasswordHash() {
        authenticateAs(Role.ADMIN);
        when(siteRepository.findAll()).thenReturn(List.of(hqSite));
        when(departmentRepository.findAll()).thenReturn(List.of(engDept));

        String csv = "\uFEFFemployeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "NV-1001,\"Nguyen, Van A\",a@company.com,SITE-HQ,DEPT-ENG,\n"
                + "NV-1002,Tran Thi B,b@company.com,SITE-HQ,,HR_MANAGER\n";
        MockMultipartFile file = new MockMultipartFile(
                "file", "batch.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        BulkImportEmployeesResponse response = service.importEmployees(file);

        assertThat(response.importedCount()).isEqualTo(2);
        assertThat(response.fileName()).isEqualTo("batch.csv");

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<User>> usersCaptor = ArgumentCaptor.forClass(List.class);
        verify(userRepository).saveAll(usersCaptor.capture());

        List<User> saved = usersCaptor.getValue();
        assertThat(saved).hasSize(2);
        assertThat(saved.get(0).getEmployeeCode()).isEqualTo("NV-1001");
        assertThat(saved.get(0).getFullName()).isEqualTo("Nguyen, Van A");
        assertThat(saved.get(0).getPasswordHash()).isNull();
        assertThat(saved.get(0).getRole()).isEqualTo(Role.EMPLOYEE);
        assertThat(saved.get(0).getEmploymentStatus()).isEqualTo(EmploymentStatus.ACTIVE);
        assertThat(saved.get(0).getBiometricStatus()).isEqualTo(BiometricStatus.NOT_CONSENTED);
        assertThat(saved.get(0).getSite()).isEqualTo(hqSite);
        assertThat(saved.get(0).getAllowedSites()).containsExactly(hqSite);
        assertThat(saved.get(0).getDepartmentRef()).isEqualTo(engDept);

        assertThat(saved.get(1).getRole()).isEqualTo(Role.HR_MANAGER);
        assertThat(saved.get(1).getPasswordHash()).isNull();

        verify(auditService).logAudit(
                eq("BULK_IMPORT_EMPLOYEES"), eq("USER"), eq("BULK_IMPORT"), eq(null), any(), eq(true));
    }

    @Test
    @DisplayName("Nhập hàng loạt từ tệp XLSX hợp lệ (Apache POI) -> chèn thành công")
    void importEmployees_ValidXlsx_PersistsUsers() throws Exception {
        authenticateAs(Role.HR_MANAGER);
        when(siteRepository.findAll()).thenReturn(List.of(hqSite));
        when(departmentRepository.findAll()).thenReturn(List.of(engDept));

        byte[] xlsxBytes = buildXlsx(List.of(
                List.of("employeeCode", "fullName", "email", "siteCode", "departmentCode", "role"),
                List.of("NV-2001", "Le Van C", "c@company.com", "SITE-HQ", "DEPT-ENG", "EMPLOYEE")));
        MockMultipartFile file = new MockMultipartFile(
                "file",
                "employees.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                xlsxBytes);

        BulkImportEmployeesResponse response = service.importEmployees(file);

        assertThat(response.importedCount()).isEqualTo(1);
        verify(userRepository).saveAll(any());
        verify(auditService).logAudit(
                eq("BULK_IMPORT_EMPLOYEES"), eq("USER"), eq("BULK_IMPORT"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("Pha 1 all-or-nothing: thu thập đủ mọi lỗi dòng và không lưu bất kỳ bản ghi nào")
    void importEmployees_MultipleRowErrors_ThrowsValidationExceptionAndPersistsZeroRows() {
        authenticateAs(Role.ADMIN);
        when(siteRepository.findAll()).thenReturn(List.of(hqSite));
        when(departmentRepository.findAll()).thenReturn(List.of(engDept));
        lenient().when(userRepository.existsByEmployeeCode("NV-EXIST")).thenReturn(true);
        lenient().when(userRepository.existsByEmail("exist@company.com")).thenReturn(true);

        String csv = "employeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "NV-3001,Valid User,valid@company.com,SITE-HQ,DEPT-ENG,EMPLOYEE\n"
                + "NV-3001,Dup In File,bad-email,SITE-UNKNOWN,DEPT-UNKNOWN,INVALID_ROLE\n"
                + "NV-EXIST,,exist@company.com,SITE-HQ,,EMPLOYEE\n";
        MockMultipartFile file = new MockMultipartFile(
                "file", "errors.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        assertThatThrownBy(() -> service.importEmployees(file))
                .isInstanceOf(BulkImportValidationException.class)
                .satisfies(ex -> {
                    BulkImportValidationException validationEx = (BulkImportValidationException) ex;
                    assertThat(validationEx.getRowErrors()).hasSizeGreaterThanOrEqualTo(7);
                    assertThat(validationEx.getRowErrors())
                            .anyMatch(e -> e.rowNumber() == 3 && "employeeCode".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 3 && "email".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 3 && "siteCode".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 3 && "departmentCode".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 3 && "role".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 4 && "employeeCode".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 4 && "fullName".equals(e.field()))
                            .anyMatch(e -> e.rowNumber() == 4 && "email".equals(e.field()));
                });

        verify(userRepository, never()).saveAll(any());
        verify(auditService, never()).logAudit(any(), any(), any(), any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("SoD (ADR-0008): HR_MANAGER cố nhập tài khoản role != EMPLOYEE -> 403 SOD_VIOLATION và không lưu dòng nào")
    void importEmployees_HrManagerImportingAdminRole_ThrowsSodViolation() {
        authenticateAs(Role.HR_MANAGER);
        when(siteRepository.findAll()).thenReturn(List.of(hqSite));
        when(departmentRepository.findAll()).thenReturn(List.of());

        String csv = "employeeCode,fullName,email,siteCode,departmentCode,role\n"
                + "NV-4001,Normal Emp,emp@company.com,SITE-HQ,,EMPLOYEE\n"
                + "ADM-4002,Sneaky Admin,adm@company.com,SITE-HQ,,ADMIN\n";
        MockMultipartFile file = new MockMultipartFile(
                "file", "sod.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        assertThatThrownBy(() -> service.importEmployees(file))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SOD_VIOLATION));

        verify(userRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("Từ chối tệp vượt quá 1,000 dòng dữ liệu hoặc sai định dạng")
    void importEmployees_ExceedsMaxRowsOrBadExtension_ThrowsValidationException() {
        MockMultipartFile badExt = new MockMultipartFile(
                "file", "employees.txt", "text/plain", "a,b,c".getBytes(StandardCharsets.UTF_8));
        assertThatThrownBy(() -> service.importEmployees(badExt))
                .isInstanceOf(BulkImportValidationException.class);

        StringBuilder tooManyRows = new StringBuilder("employeeCode,fullName,email,siteCode\n");
        for (int i = 1; i <= 1001; i++) {
            tooManyRows.append("NV-").append(i)
                    .append(",User ").append(i)
                    .append(",u").append(i).append("@company.com,SITE-HQ\n");
        }
        MockMultipartFile largeCsv = new MockMultipartFile(
                "file", "too-many.csv", "text/csv",
                tooManyRows.toString().getBytes(StandardCharsets.UTF_8));

        assertThatThrownBy(() -> service.importEmployees(largeCsv))
                .isInstanceOf(BulkImportValidationException.class)
                .satisfies(ex -> assertThat(((BulkImportValidationException) ex).getRowErrors().get(0).reason())
                        .contains("1000"));
        verify(userRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("Tạo tệp mẫu XLSX và CSV hợp lệ, từ chối định dạng lạ")
    void generateTemplate_XlsxAndCsvAndInvalid() throws Exception {
        EmployeeImportService.TemplateFile xlsx = service.generateTemplate("xlsx");
        assertThat(xlsx.fileName()).isEqualTo("employee-import-template.xlsx");
        try (XSSFWorkbook wb = new XSSFWorkbook(new ByteArrayInputStream(xlsx.content()))) {
            Sheet sheet = wb.getSheetAt(0);
            assertThat(sheet.getRow(0).getCell(0).getStringCellValue()).isEqualTo("employeeCode");
            assertThat(sheet.getRow(1).getCell(0).getStringCellValue()).isEqualTo("NV-0001");
        }

        EmployeeImportService.TemplateFile csv = service.generateTemplate("csv");
        assertThat(csv.fileName()).isEqualTo("employee-import-template.csv");
        String csvText = new String(csv.content(), StandardCharsets.UTF_8);
        assertThat(csvText).contains("employeeCode,fullName,email,siteCode,departmentCode,role");
        assertThat(csvText).contains("NV-0001");

        assertThatThrownBy(() -> service.generateTemplate("pdf"))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.VALIDATION_FAILED));
    }

    private void authenticateAs(Role role) {
        User actor = User.builder()
                .id(99L)
                .employeeCode("ACTOR-1")
                .email("actor@company.com")
                .role(role)
                .build();
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken("actor@company.com", null, List.of()));
        when(currentUserService.getRequiredCurrentUser()).thenReturn(actor);
    }

    private static byte[] buildXlsx(List<List<String>> rows) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("Employees");
            for (int r = 0; r < rows.size(); r++) {
                Row row = sheet.createRow(r);
                List<String> values = rows.get(r);
                for (int c = 0; c < values.size(); c++) {
                    row.createCell(c).setCellValue(values.get(c));
                }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }
}
