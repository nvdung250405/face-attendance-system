package com.fas.api.controller;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.leave.CancelLeaveRecordRequest;
import com.fas.api.dto.leave.CreateLeaveRecordRequest;
import com.fas.api.dto.leave.LeaveRecordResponse;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.enums.LeaveStatus;
import com.fas.security.CurrentUserService;
import com.fas.service.LeaveRecordService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.LocalDate;
import java.util.List;

import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class LeaveRecordControllerTest {

    private MockMvc mockMvc;
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private LeaveRecordService leaveRecordService;

    @Mock
    private CurrentUserService currentUserService;

    @InjectMocks
    private LeaveRecordController leaveRecordController;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.standaloneSetup(leaveRecordController)
                .setCustomArgumentResolvers(new PageableHandlerMethodArgumentResolver())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    @DisplayName("GET /api/v1/admin/leave-records returns unwrapped PageResponse")
    void listLeaveRecords_Returns200() throws Exception {
        LeaveRecordResponse item = new LeaveRecordResponse(
                100L, 20L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10),
                LocalDate.of(2026, 5, 12), "Nghỉ phép", LeaveStatus.ACTIVE, 10L);
        PageResponse<LeaveRecordResponse> page = new PageResponse<>(List.of(item), 0, 20, 1L, 1, true, true);

        when(leaveRecordService.listLeaveRecords(eq(20L), eq(null), any(), any(), any(Pageable.class)))
                .thenReturn(page);

        mockMvc.perform(get("/api/v1/admin/leave-records").param("userId", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content", hasSize(1)))
                .andExpect(jsonPath("$.content[0].leaveType").value("ANNUAL_LEAVE"))
                .andExpect(jsonPath("$.totalElements").value(1));
    }

    @Test
    @DisplayName("POST /api/v1/admin/leave-records returns 201 Created")
    void createLeaveRecord_Returns201() throws Exception {
        CreateLeaveRecordRequest request = new CreateLeaveRecordRequest(
                20L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10), LocalDate.of(2026, 5, 11), "Phép");
        LeaveRecordResponse response = new LeaveRecordResponse(
                100L, 20L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10),
                LocalDate.of(2026, 5, 11), "Phép", LeaveStatus.ACTIVE, 10L);

        when(currentUserService.getCurrentUserId(any())).thenReturn(10L);
        when(leaveRecordService.createLeaveRecord(any(CreateLeaveRecordRequest.class), eq(10L)))
                .thenReturn(response);

        mockMvc.perform(post("/api/v1/admin/leave-records")
                        .principal(() -> "hr@fas.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(100))
                .andExpect(jsonPath("$.recordedBy").value(10));
    }

    @Test
    @DisplayName("POST /api/v1/admin/leave-records returns 403 SELF_APPROVAL_FORBIDDEN")
    void createLeaveRecord_SelfApproval_Returns403() throws Exception {
        CreateLeaveRecordRequest request = new CreateLeaveRecordRequest(
                10L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10), LocalDate.of(2026, 5, 11), "Self");

        when(currentUserService.getCurrentUserId(any())).thenReturn(10L);
        when(leaveRecordService.createLeaveRecord(any(CreateLeaveRecordRequest.class), eq(10L)))
                .thenThrow(new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN, "Self approval forbidden"));

        mockMvc.perform(post("/api/v1/admin/leave-records")
                        .principal(() -> "hr@fas.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("SELF_APPROVAL_FORBIDDEN"));
    }

    @Test
    @DisplayName("PATCH /api/v1/admin/leave-records/{id}/cancel returns 200 OK")
    void cancelLeaveRecord_Returns200() throws Exception {
        LeaveRecordResponse response = new LeaveRecordResponse(
                100L, 20L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10),
                LocalDate.of(2026, 5, 11), "Phép", LeaveStatus.CANCELLED, 10L);

        when(currentUserService.getCurrentUserId(any())).thenReturn(10L);
        when(leaveRecordService.cancelLeaveRecord(eq(100L), any(), eq(10L))).thenReturn(response);

        mockMvc.perform(patch("/api/v1/admin/leave-records/100/cancel")
                        .principal(() -> "hr@fas.com")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CancelLeaveRecordRequest("Hủy"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"));
    }
}
