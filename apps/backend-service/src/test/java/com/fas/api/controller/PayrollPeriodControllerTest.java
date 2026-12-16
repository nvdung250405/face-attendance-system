package com.fas.api.controller;

import com.fas.api.dto.request.UnlockPeriodRequest;
import com.fas.api.dto.response.PayrollPeriodResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.User;
import com.fas.data.enums.PayrollPeriodStatus;
import com.fas.security.CurrentUserService;
import com.fas.service.PayrollPeriodService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class PayrollPeriodControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper();

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private PayrollPeriodController payrollPeriodController;

    private PayrollPeriodResponse sampleResponse;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders
                .standaloneSetup(payrollPeriodController)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        sampleResponse = new PayrollPeriodResponse(
                1L, 2026, 10, PayrollPeriodStatus.LOCKED,
                100L, "Admin User", Instant.now(),
                null, null, null, null,
                Instant.now(), Instant.now()
        );
    }

    private static User adminUser() {
        return User.builder().id(100L).email("admin@company.com").employeeCode("ADMIN-001").build();
    }

    @Test
    @DisplayName("Lấy danh sách kỳ công -> trả về 200 OK")
    void getPayrollPeriods_Success() throws Exception {
        when(payrollPeriodService.listPayrollPeriods(2026))
                .thenReturn(List.of(sampleResponse));

        mockMvc.perform(get("/api/v1/admin/payroll-periods?year=2026"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].periodYear").value(2026))
                .andExpect(jsonPath("$[0].lockedBy").value(100L));

        verify(payrollPeriodService).listPayrollPeriods(2026);
    }

    @Test
    @DisplayName("Lấy chi tiết một kỳ công -> trả về 200 OK")
    void getPayrollPeriod_Success() throws Exception {
        when(payrollPeriodService.getPayrollPeriod(2026, 10)).thenReturn(sampleResponse);

        mockMvc.perform(get("/api/v1/admin/payroll-periods/2026-10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.periodMonth").value(10));

        verify(payrollPeriodService).getPayrollPeriod(2026, 10);
    }

    @Test
    @DisplayName("Chốt kỳ công -> trả về 200 OK")
    void lockPeriod_Success() throws Exception {
        when(payrollPeriodService.lockPeriod(2026, 10, 100L)).thenReturn(sampleResponse);

        when(currentUserService.getCurrentUserId(any())).thenReturn(adminUser().getId());

        mockMvc.perform(post("/api/v1/admin/payroll-periods/2026-10/lock")
                        .principal(() -> "admin@company.com"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("LOCKED"));

        verify(payrollPeriodService).lockPeriod(2026, 10, 100L);
    }

    @Test
    @DisplayName("Mở lại kỳ công -> trả về 200 OK")
    void unlockPeriod_Success() throws Exception {
        UnlockPeriodRequest request = new UnlockPeriodRequest("Điều chỉnh lỗi kỹ thuật");
        PayrollPeriodResponse openResponse = new PayrollPeriodResponse(
                1L, 2026, 10, PayrollPeriodStatus.OPEN,
                null, null, null,
                100L, "Admin User", Instant.now(), "Điều chỉnh lỗi kỹ thuật",
                Instant.now(), Instant.now()
        );
        when(payrollPeriodService.unlockPeriod(2026, 10, 100L, "Điều chỉnh lỗi kỹ thuật"))
                .thenReturn(openResponse);

        when(currentUserService.getCurrentUserId(any())).thenReturn(adminUser().getId());

        mockMvc.perform(post("/api/v1/admin/payroll-periods/2026-10/unlock")
                        .principal(() -> "admin@company.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OPEN"));

        verify(payrollPeriodService).unlockPeriod(2026, 10, 100L, "Điều chỉnh lỗi kỹ thuật");
    }

    @Test
    @DisplayName("OpenAPI Contract: mở lại kỳ công nhận unlockReason")
    void unlockPeriod_ContractUnlockReasonField_Returns200() throws Exception {
        PayrollPeriodResponse openResponse = new PayrollPeriodResponse(
                1L, 2026, 10, PayrollPeriodStatus.OPEN,
                null, null, null,
                100L, "Admin User", Instant.now(), "Mở kỳ công để bổ sung giải trình",
                Instant.now(), Instant.now()
        );
        when(payrollPeriodService.unlockPeriod(2026, 10, 100L, "Mở kỳ công để bổ sung giải trình"))
                .thenReturn(openResponse);
        when(currentUserService.getCurrentUserId(any())).thenReturn(adminUser().getId());

        mockMvc.perform(post("/api/v1/admin/payroll-periods/2026-10/unlock")
                        .principal(() -> "admin@company.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"unlockReason\":\"Mở kỳ công để bổ sung giải trình\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("OPEN"));
    }

    @Test
    @DisplayName("Chốt kỳ công khi còn mục tồn đọng -> trả về 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS kèm bộ đếm")
    void lockPeriod_UnresolvedItems_Returns409WithExtensions() throws Exception {
        when(currentUserService.getCurrentUserId(any())).thenReturn(adminUser().getId());
        when(payrollPeriodService.lockPeriod(2026, 10, 100L))
                .thenThrow(new ApiException(
                        ApiErrorCode.PAYROLL_PERIOD_UNRESOLVED_ITEMS,
                        "Kỳ công tháng 10/2026 còn mục chưa được xử lý hoàn tất",
                        Map.of("pendingExcuses", 2L, "incompleteLogs", 1L, "openConflicts", 3L)));

        mockMvc.perform(post("/api/v1/admin/payroll-periods/2026-10/lock")
                        .principal(() -> "admin@company.com"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PAYROLL_PERIOD_UNRESOLVED_ITEMS"))
                .andExpect(jsonPath("$.pendingExcuses").value(2))
                .andExpect(jsonPath("$.incompleteLogs").value(1))
                .andExpect(jsonPath("$.openConflicts").value(3));
    }

    @Test
    @DisplayName("Kỳ công sai định dạng -> trả về 400 Bad Request")
    void lockPeriod_InvalidFormat_Returns400() throws Exception {
        mockMvc.perform(post("/api/v1/admin/payroll-periods/invalid-format/lock"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        verifyNoInteractions(payrollPeriodService);
    }
}
