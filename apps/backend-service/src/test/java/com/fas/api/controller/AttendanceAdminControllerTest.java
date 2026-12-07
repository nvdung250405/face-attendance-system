package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.attendance.AttendanceModificationHistoryResponse;
import com.fas.api.dto.attendance.CreateManualAttendanceRequest;
import com.fas.api.dto.attendance.DashboardSummaryResponse;
import com.fas.api.dto.request.AdjustAttendanceRequest;
import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.api.dto.request.EmployeeSearchCriteria;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.dto.response.AttendanceStatsResponse;
import com.fas.api.dto.response.EmployeeItem;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.enums.VerificationMethod;
import com.fas.security.CurrentUserService;
import com.fas.service.AccountManagementService;
import com.fas.service.AttendanceService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.security.Principal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Standalone MockMvc Unit Tests for {@link AttendanceAdminController}
 * covering dashboard summary, attendance query/create/adjust/history, legacy stats,
 * employees listing, actor resolution branches, and RFC 9457 validation/error paths.
 */
@ExtendWith(MockitoExtension.class)
class AttendanceAdminControllerTest {

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private AttendanceService attendanceService;

    @Mock
    private AccountManagementService accountManagementService;

    @Mock
    private CurrentUserService currentUserService;

    private AttendanceAdminController attendanceAdminController;

    @BeforeEach
    void setUp() {
        attendanceAdminController = new AttendanceAdminController(
                attendanceService,
                accountManagementService,
                currentUserService);
        this.mockMvc = buildMockMvc(attendanceAdminController);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private MockMvc buildMockMvc(AttendanceAdminController controller) {
        return MockMvcBuilders
                .standaloneSetup(controller)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Nested
    @DisplayName("1. Live Dashboard Summary (GET /api/v1/admin/dashboard/summary)")
    class DashboardSummaryTests {

        @Test
        @DisplayName("getDashboardSummary with explicit date, siteId, departmentId returns 200 OK")
        void getDashboardSummary_withFilters_returns200AndMetrics() throws Exception {
            LocalDate date = LocalDate.of(2026, 10, 10);
            DashboardSummaryResponse summary = new DashboardSummaryResponse(
                    date, 100L, 85L, 75L, 10L, 8L, 5L, 2L, 1L);
            when(attendanceService.getDashboardSummary(date, 2L, 5L)).thenReturn(summary);

            mockMvc.perform(get("/api/v1/admin/dashboard/summary")
                            .param("date", "2026-10-10")
                            .param("siteId", "2")
                            .param("departmentId", "5"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalActiveEmployees").value(100))
                    .andExpect(jsonPath("$.checkedInCount").value(85))
                    .andExpect(jsonPath("$.onTimeCount").value(75))
                    .andExpect(jsonPath("$.lateCount").value(10))
                    .andExpect(jsonPath("$.openDlqCount").value(1));

            verify(attendanceService).getDashboardSummary(date, 2L, 5L);
        }

        @Test
        @DisplayName("getDashboardSummary with omitted optional params delegates nulls cleanly")
        void getDashboardSummary_withoutParams_delegatesNullsAndReturns200() throws Exception {
            DashboardSummaryResponse summary = new DashboardSummaryResponse(
                    LocalDate.of(2026, 10, 10), 10L, 9L, 9L, 0L, 1L, 0L, 0L, 0L);
            when(attendanceService.getDashboardSummary(null, null, null)).thenReturn(summary);

            mockMvc.perform(get("/api/v1/admin/dashboard/summary"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalActiveEmployees").value(10));

            verify(attendanceService).getDashboardSummary(null, null, null);
        }
    }

    @Nested
    @DisplayName("2. Attendance Log Query (GET /api/v1/admin/attendance)")
    class GetAttendanceLogsTests {

        @Test
        @DisplayName("Tra cứu danh sách điểm danh thành công trả về 200 OK và PageResponse")
        void getAttendanceLogs_Success_Returns200() throws Exception {
            AttendanceLogItem item = new AttendanceLogItem(
                    101L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:30:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01");

            PageResponse<AttendanceLogItem> pageResponse = new PageResponse<>(
                    List.of(item), 0, 20, 1L, 1, true, true);

            when(attendanceService.queryAttendanceLogs(any(AttendanceSearchCriteria.class), any(Pageable.class)))
                    .thenReturn(pageResponse);

            mockMvc.perform(get("/api/v1/admin/attendance")
                            .param("page", "0")
                            .param("size", "20")
                            .param("department", "Phòng Kỹ thuật")
                            .param("status", "ON_TIME"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content", hasSize(1)))
                    .andExpect(jsonPath("$.content[0].employeeCode").value("NV-1042"))
                    .andExpect(jsonPath("$.totalElements").value(1));

            verify(attendanceService).queryAttendanceLogs(any(AttendanceSearchCriteria.class), any(Pageable.class));
        }
    }

    @Nested
    @DisplayName("3. Manual Attendance Creation (POST /api/v1/admin/attendance)")
    class CreateManualAttendanceTests {

        @Test
        @DisplayName("createManualAttendance with Principal resolves actorUserId and returns 201 Created")
        void createManualAttendance_withPrincipal_returns201() throws Exception {
            CreateManualAttendanceRequest request = new CreateManualAttendanceRequest(
                    1042L,
                    PunchType.CHECK_IN,
                    OffsetDateTime.parse("2026-10-10T08:05:00+07:00"),
                    "Kiosk mất điện đột xuất");
            AttendanceLogItem created = new AttendanceLogItem(
                    201L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:05:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.MANUAL_HR,
                    AttendanceStatus.ON_TIME, 0, null);
            Principal principal = () -> "hr@company.com";

            when(currentUserService.getCurrentUserId(principal)).thenReturn(77L);
            when(attendanceService.createManualAttendance(any(CreateManualAttendanceRequest.class), eq(77L)))
                    .thenReturn(created);

            mockMvc.perform(post("/api/v1/admin/attendance")
                            .principal(principal)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.id").value(201))
                    .andExpect(jsonPath("$.verificationMethod").value("MANUAL_HR"));

            verify(attendanceService).createManualAttendance(any(CreateManualAttendanceRequest.class), eq(77L));
        }

        @Test
        @DisplayName("createManualAttendance falls back to authenticated SecurityContext when Principal is absent")
        void createManualAttendance_withAuthenticatedSecurityContext_resolvesActorId() throws Exception {
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(
                            "admin@company.com", "n/a", List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
            CreateManualAttendanceRequest request = new CreateManualAttendanceRequest(
                    1042L,
                    PunchType.CHECK_OUT,
                    OffsetDateTime.parse("2026-10-10T17:30:00+07:00"),
                    "Bổ sung giờ ra theo xác nhận quản lý");
            AttendanceLogItem created = new AttendanceLogItem(
                    202L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T17:30:00+07:00"),
                    PunchType.CHECK_OUT, VerificationMethod.MANUAL_HR,
                    AttendanceStatus.ON_TIME, 0, null);

            when(currentUserService.getCurrentUserId(null)).thenReturn(88L);
            when(attendanceService.createManualAttendance(any(CreateManualAttendanceRequest.class), eq(88L)))
                    .thenReturn(created);

            mockMvc.perform(post("/api/v1/admin/attendance")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.id").value(202));

            verify(currentUserService).getCurrentUserId(null);
            verify(attendanceService).createManualAttendance(any(CreateManualAttendanceRequest.class), eq(88L));
        }

        @Test
        @DisplayName("createManualAttendance passes null actorUserId when SecurityContext is anonymous")
        void createManualAttendance_withAnonymousAuthentication_passesNullActorId() throws Exception {
            SecurityContextHolder.getContext().setAuthentication(
                    new AnonymousAuthenticationToken(
                            "key", "anonymousUser", List.of(new SimpleGrantedAuthority("ROLE_ANONYMOUS"))));
            CreateManualAttendanceRequest request = new CreateManualAttendanceRequest(
                    1042L,
                    PunchType.CHECK_IN,
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    "Bổ sung công hợp lệ");
            AttendanceLogItem created = new AttendanceLogItem(
                    203L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.MANUAL_HR,
                    AttendanceStatus.ON_TIME, 0, null);

            when(attendanceService.createManualAttendance(any(CreateManualAttendanceRequest.class), isNull()))
                    .thenReturn(created);

            mockMvc.perform(post("/api/v1/admin/attendance")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.id").value(203));

            verify(attendanceService).createManualAttendance(any(CreateManualAttendanceRequest.class), isNull());
        }

        @Test
        @DisplayName("createManualAttendance with short reason (<5 chars) returns 400 VALIDATION_FAILED")
        void createManualAttendance_shortReason_returns400() throws Exception {
            CreateManualAttendanceRequest request = new CreateManualAttendanceRequest(
                    1042L,
                    PunchType.CHECK_IN,
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    "abc");

            mockMvc.perform(post("/api/v1/admin/attendance")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }

        @Test
        @DisplayName("createManualAttendance when user not found returns 404 EMPLOYEE_NOT_FOUND")
        void createManualAttendance_employeeNotFound_returns404() throws Exception {
            CreateManualAttendanceRequest request = new CreateManualAttendanceRequest(
                    9999L,
                    PunchType.CHECK_IN,
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    "Bổ sung công hợp lệ");
            when(attendanceService.createManualAttendance(any(CreateManualAttendanceRequest.class), isNull()))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên"));

            mockMvc.perform(post("/api/v1/admin/attendance")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_NOT_FOUND"));
        }
    }

    @Nested
    @DisplayName("4. Legacy Stats Endpoint (GET /api/v1/admin/attendance/stats)")
    class LegacyStatsTests {

        @Test
        @DisplayName("getAttendanceStats returns 200 OK with KPI metrics")
        void getAttendanceStats_withDate_returns200() throws Exception {
            LocalDate date = LocalDate.of(2026, 10, 10);
            AttendanceStatsResponse stats = new AttendanceStatsResponse(50L, 42L, 38L, 4L, 8L);
            when(attendanceService.getAttendanceStats(date)).thenReturn(stats);

            mockMvc.perform(get("/api/v1/admin/attendance/stats").param("date", "2026-10-10"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalEmployees").value(50))
                    .andExpect(jsonPath("$.presentCount").value(42))
                    .andExpect(jsonPath("$.absentCount").value(8));

            verify(attendanceService).getAttendanceStats(date);
        }
    }

    @Nested
    @DisplayName("5. Adjust Attendance (PATCH /api/v1/admin/attendance/{id})")
    class AdjustAttendanceTests {

        @Test
        @DisplayName("Điều chỉnh giờ công không có Principal dùng overload 2 tham số trả về 200 OK")
        void adjustAttendance_withoutPrincipal_usesTwoArgServiceAndReturns200() throws Exception {
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    AttendanceStatus.ON_TIME,
                    "Điều chỉnh do lỗi cảm biến kiosk");

            AttendanceLogItem item = new AttendanceLogItem(
                    101L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01");

            when(attendanceService.adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class)))
                    .thenReturn(item);

            mockMvc.perform(patch("/api/v1/admin/attendance/101")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.status").value("ON_TIME"))
                    .andExpect(jsonPath("$.lateMinutes").value(0));

            verify(attendanceService).adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class));
        }

        @Test
        @DisplayName("Điều chỉnh giờ công có Principal dùng overload 3 tham số kèm actorUserId")
        void adjustAttendance_withPrincipal_usesThreeArgServiceAndReturns200() throws Exception {
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    AttendanceStatus.ON_TIME,
                    "Điều chỉnh bởi HR Manager");
            AttendanceLogItem item = new AttendanceLogItem(
                    101L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01");
            Principal principal = () -> "hr@company.com";

            when(currentUserService.getCurrentUserId(principal)).thenReturn(55L);
            when(attendanceService.adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class), eq(55L)))
                    .thenReturn(item);

            mockMvc.perform(patch("/api/v1/admin/attendance/101")
                            .principal(principal)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(101));

            verify(attendanceService).adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class), eq(55L));
        }

        @Test
        @DisplayName("2-arg constructor without CurrentUserService resolves null actorUserId")
        void adjustAttendance_twoArgConstructor_resolvesNullActorUserId() throws Exception {
            MockMvc legacyMvc = buildMockMvc(
                    new AttendanceAdminController(attendanceService, accountManagementService));
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    null, AttendanceStatus.ON_TIME, "Điều chỉnh qua constructor 2 tham số");
            AttendanceLogItem item = new AttendanceLogItem(
                    101L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-10T08:00:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01");
            when(attendanceService.adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class)))
                    .thenReturn(item);

            legacyMvc.perform(patch("/api/v1/admin/attendance/101")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(101));

            verify(attendanceService).adjustAttendanceLog(eq(101L), any(AdjustAttendanceRequest.class));
        }

        @Test
        @DisplayName("Không tìm thấy bản ghi điểm danh -> trả về 404 RESOURCE_NOT_FOUND")
        void adjustAttendance_NotFound_Returns404() throws Exception {
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    null, AttendanceStatus.ON_TIME, "Lý do hợp lệ");

            when(attendanceService.adjustAttendanceLog(eq(999L), any(AdjustAttendanceRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bản ghi điểm danh ID=999"));

            mockMvc.perform(patch("/api/v1/admin/attendance/999")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
        }

        @Test
        @DisplayName("Thiếu lý do điều chỉnh -> trả về 400 Bad Request VALIDATION_FAILED")
        void adjustAttendance_MissingReason_Returns400() throws Exception {
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    null, AttendanceStatus.ON_TIME, null);

            mockMvc.perform(patch("/api/v1/admin/attendance/101")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }

        @Test
        @DisplayName("Lý do điều chỉnh toàn khoảng trắng -> trả về 400 Bad Request VALIDATION_FAILED")
        void adjustAttendance_BlankReason_Returns400() throws Exception {
            AdjustAttendanceRequest request = new AdjustAttendanceRequest(
                    null, AttendanceStatus.ON_TIME, "   ");

            mockMvc.perform(patch("/api/v1/admin/attendance/101")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }
    }

    @Nested
    @DisplayName("6. Modification History (GET /api/v1/admin/attendance/{id}/history)")
    class AttendanceHistoryTests {

        @Test
        @DisplayName("getAttendanceHistory returns immutable history list with 200 OK")
        void getAttendanceHistory_existingLog_returns200AndHistoryList() throws Exception {
            AttendanceModificationHistoryResponse entry = new AttendanceModificationHistoryResponse(
                    1L,
                    101L,
                    Instant.parse("2026-10-10T01:15:00Z"),
                    Instant.parse("2026-10-10T01:00:00Z"),
                    AttendanceStatus.LATE,
                    AttendanceStatus.ON_TIME,
                    55L,
                    "hr@company.com",
                    "Chỉnh theo xác nhận công tác",
                    Instant.parse("2026-10-10T02:00:00Z"));
            when(attendanceService.getAttendanceModificationHistory(101L)).thenReturn(List.of(entry));

            mockMvc.perform(get("/api/v1/admin/attendance/101/history"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$", hasSize(1)))
                    .andExpect(jsonPath("$[0].attendanceLogId").value(101))
                    .andExpect(jsonPath("$[0].originalStatus").value("LATE"))
                    .andExpect(jsonPath("$[0].updatedStatus").value("ON_TIME"));

            verify(attendanceService).getAttendanceModificationHistory(101L);
        }

        @Test
        @DisplayName("getAttendanceHistory when log not found returns 404 RESOURCE_NOT_FOUND")
        void getAttendanceHistory_notFound_returns404() throws Exception {
            when(attendanceService.getAttendanceModificationHistory(404L))
                    .thenThrow(new ApiException(ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bản ghi"));

            mockMvc.perform(get("/api/v1/admin/attendance/404/history"))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
        }
    }

    @Nested
    @DisplayName("7. Quản lý Danh sách Nhân sự (GET /api/v1/admin/employees - API-BE-011)")
    class GetEmployeesTests {

        @Test
        @DisplayName("Tra cứu danh sách nhân sự thành công trả về 200 OK")
        void getEmployees_Success_Returns200() throws Exception {
            EmployeeItem employee = new EmployeeItem(
                    1042L, "NV-1042", "Ngô Văn Dũng", "dung.nv@company.com",
                    "Phòng Kỹ thuật", Role.EMPLOYEE, EmployeeStatus.ACTIVE,
                    true, true, OffsetDateTime.parse("2026-10-01T08:00:00+07:00"));

            PageResponse<EmployeeItem> pageResponse = new PageResponse<>(
                    List.of(employee), 0, 20, 1L, 1, true, true);

            when(accountManagementService.getEmployees(any(EmployeeSearchCriteria.class), any(Pageable.class)))
                    .thenReturn(pageResponse);

            mockMvc.perform(get("/api/v1/admin/employees")
                            .param("page", "0")
                            .param("size", "20")
                            .param("status", "ACTIVE")
                            .param("keyword", "Dũng"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content", hasSize(1)))
                    .andExpect(jsonPath("$.content[0].employeeCode").value("NV-1042"))
                    .andExpect(jsonPath("$.content[0].hasBiometric").value(true))
                    .andExpect(jsonPath("$.content[0].hasPin").value(true));

            verify(accountManagementService).getEmployees(any(EmployeeSearchCriteria.class), any(Pageable.class));
        }
    }
}
