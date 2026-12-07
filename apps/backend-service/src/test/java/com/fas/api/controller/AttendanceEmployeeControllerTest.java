package com.fas.api.controller;

import com.fas.api.dto.attendance.AttendanceCalendarDayResponse;
import com.fas.api.dto.attendance.AttendanceCalendarResponse;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CalendarDayStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import com.fas.security.CurrentUserService;
import com.fas.service.EmployeeAttendanceQueryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.security.Principal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bộ kiểm thử REST Controller cho AttendanceEmployeeController
 * (API-BE-009, APD-BE-002, FR-BE-008, FR-BE-025, TASK-BE-020, BLD-BE-007).
 */
@ExtendWith(MockitoExtension.class)
class AttendanceEmployeeControllerTest {

    private MockMvc mockMvc;

    @Mock
    private EmployeeAttendanceQueryService employeeAttendanceQueryService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private AttendanceEmployeeController attendanceEmployeeController;

    private User sampleUser;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .standaloneSetup(attendanceEmployeeController)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        sampleUser = User.builder()
                .id(1042L)
                .employeeCode("NV-1042")
                .fullName("Ngô Văn Dũng")
                .email("dung.nv@company.com")
                .build();
    }

    @Nested
    @DisplayName("1. Tra cứu Lịch sử Chấm công Cá nhân Phân trang (GET /api/v1/employee/attendance)")
    class ListPersonalAttendanceTests {

        @Test
        @DisplayName("Tra cứu thành công với khoảng ngày fromDate/toDate")
        void listMyAttendance_WithDateRange_Success() throws Exception {
            Principal mockPrincipal = () -> "dung.nv@company.com";
            when(currentUserService.getCurrentUserId(any())).thenReturn(sampleUser.getId());

            AttendanceLogItem item = new AttendanceLogItem(
                    201L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-08T08:25:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01"
            );
            Page<AttendanceLogItem> page = new PageImpl<>(List.of(item));

            when(employeeAttendanceQueryService.getPersonalAttendanceLogs(
                    eq(1042L),
                    eq(LocalDate.of(2026, 10, 1)),
                    eq(LocalDate.of(2026, 10, 31)),
                    any(Pageable.class)))
                    .thenReturn(page);

            mockMvc.perform(get("/api/v1/employee/attendance")
                            .principal(mockPrincipal)
                            .param("fromDate", "2026-10-01")
                            .param("toDate", "2026-10-31"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content", hasSize(1)))
                    .andExpect(jsonPath("$.content[0].recordId").value(201));

            verify(employeeAttendanceQueryService).getPersonalAttendanceLogs(
                    eq(1042L), eq(LocalDate.of(2026, 10, 1)), eq(LocalDate.of(2026, 10, 31)), any(Pageable.class));
        }

        @Test
        @DisplayName("Tra cứu lịch công tháng thành công (GET /api/v1/employee/attendance/calendar)")
        void getMonthlyAttendanceCalendar_Success() throws Exception {
            Principal mockPrincipal = () -> "NV-1042";
            when(currentUserService.getCurrentUserId(any())).thenReturn(sampleUser.getId());

            AttendanceCalendarDayResponse day = new AttendanceCalendarDayResponse(
                    LocalDate.of(2026, 10, 8),
                    CalendarDayStatus.ON_TIME,
                    OffsetDateTime.parse("2026-10-08T08:25:00+07:00"),
                    OffsetDateTime.parse("2026-10-08T17:30:00+07:00"),
                    0, 0, null, null
            );
            AttendanceCalendarResponse calendar = new AttendanceCalendarResponse(2026, 10, List.of(day));

            when(employeeAttendanceQueryService.getMonthlyAttendanceCalendar(1042L, 2026, 10))
                    .thenReturn(calendar);

            mockMvc.perform(get("/api/v1/employee/attendance/calendar")
                            .principal(mockPrincipal)
                            .param("year", "2026")
                            .param("month", "10"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.year").value(2026))
                    .andExpect(jsonPath("$.month").value(10))
                    .andExpect(jsonPath("$.days[0].dayStatus").value("ON_TIME"));

            verify(employeeAttendanceQueryService).getMonthlyAttendanceCalendar(1042L, 2026, 10);
        }

        @Test
        @DisplayName("Không có thông tin xác thực -> trả về 403 Forbidden ACCESS_DENIED")
        void getPersonalAttendance_Unauthenticated_Returns403() throws Exception {
            when(currentUserService.getCurrentUserId(any()))
                    .thenThrow(new ApiException(ApiErrorCode.ACCESS_DENIED, "Người dùng chưa đăng nhập"));

            mockMvc.perform(get("/api/v1/employee/attendance"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        }
    }

    @Nested
    @DisplayName("2. Tra cứu Chi tiết Lượt Chấm công (GET /api/v1/employee/attendance/logs)")
    class GetPersonalLogsTests {

        @Test
        @DisplayName("Tra cứu danh sách lượt chấm công phân trang thành công")
        void getPersonalLogs_Success() throws Exception {
            AttendanceLogItem item = new AttendanceLogItem(
                    201L, 1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật",
                    OffsetDateTime.parse("2026-10-08T08:25:00+07:00"),
                    PunchType.CHECK_IN, VerificationMethod.VERIFICATION_FACE,
                    AttendanceStatus.ON_TIME, 0, "KIOSK-HN-01"
            );

            Page<AttendanceLogItem> page = new PageImpl<>(List.of(item));

            when(employeeAttendanceQueryService.getPersonalAttendanceLogs(eq(1042L), eq(2026), eq(10), any(Pageable.class)))
                    .thenReturn(page);

            Principal mockPrincipal = () -> "dung.nv@company.com";
            when(currentUserService.getCurrentUserId(any())).thenReturn(sampleUser.getId());

            mockMvc.perform(get("/api/v1/employee/attendance/logs")
                            .principal(mockPrincipal)
                            .param("year", "2026")
                            .param("month", "10"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.content", hasSize(1)))
                    .andExpect(jsonPath("$.content[0].recordId").value(201));

            verify(employeeAttendanceQueryService).getPersonalAttendanceLogs(eq(1042L), eq(2026), eq(10), any(Pageable.class));
        }
    }
}
