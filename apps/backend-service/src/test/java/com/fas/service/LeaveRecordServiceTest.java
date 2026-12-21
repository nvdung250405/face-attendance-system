package com.fas.service;

import com.fas.api.dto.PageResponse;
import com.fas.api.dto.leave.CancelLeaveRecordRequest;
import com.fas.api.dto.leave.CreateLeaveRecordRequest;
import com.fas.api.dto.leave.LeaveRecordResponse;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.LeaveRecord;
import com.fas.data.entity.User;
import com.fas.data.enums.LeaveStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.LeaveRecordRepository;
import com.fas.data.repository.UserRepository;
import com.fas.service.audit.AuditService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class LeaveRecordServiceTest {

    @Mock
    private LeaveRecordRepository leaveRecordRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private PayrollPeriodService payrollPeriodService;

    @Mock
    private AuditService auditService;

    private LeaveRecordService leaveRecordService;
    private User hrActor;
    private User adminActor;
    private User employeeTarget;

    @BeforeEach
    void setUp() {
        leaveRecordService = new LeaveRecordService(
                leaveRecordRepository, userRepository, payrollPeriodService, auditService);
        hrActor = User.builder().id(10L).email("hr@fas.com").role(Role.HR_MANAGER).build();
        adminActor = User.builder().id(1L).email("admin@fas.com").role(Role.ADMIN).build();
        employeeTarget = User.builder().id(20L).email("emp@fas.com").role(Role.EMPLOYEE).build();
    }

    @Test
    @DisplayName("createLeaveRecord by HR records leave with isFallbackOverride=false")
    void createLeaveRecord_ByHr_Success() {
        CreateLeaveRecordRequest request = new CreateLeaveRecordRequest(
                20L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10), LocalDate.of(2026, 5, 12), "Nghỉ phép năm");

        when(userRepository.findById(10L)).thenReturn(Optional.of(hrActor));
        when(userRepository.findById(20L)).thenReturn(Optional.of(employeeTarget));
        when(leaveRecordRepository.findOverlappingLeaves(
                eq(20L), eq(LeaveStatus.ACTIVE), any(), any())).thenReturn(List.of());
        when(leaveRecordRepository.save(any(LeaveRecord.class))).thenAnswer(inv -> {
            LeaveRecord r = inv.getArgument(0);
            r.setId(100L);
            return r;
        });

        LeaveRecordResponse response = leaveRecordService.createLeaveRecord(request, 10L);

        assertThat(response.id()).isEqualTo(100L);
        assertThat(response.recordedBy()).isEqualTo(10L);
        assertThat(response.status()).isEqualTo(LeaveStatus.ACTIVE);
        verify(auditService).logAudit(
                eq("CREATE_LEAVE_RECORD"), eq("LEAVE_RECORD"), eq("100"), eq(null), any(), eq(false));
    }

    @Test
    @DisplayName("createLeaveRecord by ADMIN sets isFallbackOverride=true on AuditLog")
    void createLeaveRecord_ByAdmin_SetsFallbackOverrideTrue() {
        CreateLeaveRecordRequest request = new CreateLeaveRecordRequest(
                20L, "SICK_LEAVE", LocalDate.of(2026, 5, 10), LocalDate.of(2026, 5, 10), "Ốm");

        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(userRepository.findById(20L)).thenReturn(Optional.of(employeeTarget));
        when(leaveRecordRepository.findOverlappingLeaves(
                eq(20L), eq(LeaveStatus.ACTIVE), any(), any())).thenReturn(List.of());
        when(leaveRecordRepository.save(any(LeaveRecord.class))).thenAnswer(inv -> {
            LeaveRecord r = inv.getArgument(0);
            r.setId(101L);
            return r;
        });

        leaveRecordService.createLeaveRecord(request, 1L);

        verify(auditService).logAudit(
                eq("CREATE_LEAVE_RECORD"), eq("LEAVE_RECORD"), eq("101"), eq(null), any(), eq(true));
    }

    @Test
    @DisplayName("createLeaveRecord blocks self-approval with 403 SELF_APPROVAL_FORBIDDEN")
    void createLeaveRecord_SelfApproval_Throws403() {
        CreateLeaveRecordRequest request = new CreateLeaveRecordRequest(
                10L, "ANNUAL_LEAVE", LocalDate.of(2026, 5, 10), LocalDate.of(2026, 5, 11), "Self");

        when(userRepository.findById(10L)).thenReturn(Optional.of(hrActor));

        assertThatThrownBy(() -> leaveRecordService.createLeaveRecord(request, 10L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));
        verify(leaveRecordRepository, never()).save(any());
    }

    @Test
    @DisplayName("cancelLeaveRecord blocks self-approval and cancels active leave for another user")
    void cancelLeaveRecord_SuccessAndSelfApprovalBlocked() {
        LeaveRecord record = LeaveRecord.builder()
                .id(100L)
                .user(employeeTarget)
                .leaveType("ANNUAL_LEAVE")
                .startDate(LocalDate.of(2026, 5, 10))
                .endDate(LocalDate.of(2026, 5, 11))
                .status(LeaveStatus.ACTIVE)
                .recordedBy(hrActor)
                .build();

        when(leaveRecordRepository.findById(100L)).thenReturn(Optional.of(record));
        when(userRepository.findById(20L)).thenReturn(Optional.of(employeeTarget));

        assertThatThrownBy(() -> leaveRecordService.cancelLeaveRecord(
                100L, new CancelLeaveRecordRequest("Self"), 20L))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getErrorCode())
                        .isEqualTo(ApiErrorCode.SELF_APPROVAL_FORBIDDEN));

        when(userRepository.findById(1L)).thenReturn(Optional.of(adminActor));
        when(leaveRecordRepository.save(any(LeaveRecord.class))).thenAnswer(inv -> inv.getArgument(0));

        LeaveRecordResponse cancelled = leaveRecordService.cancelLeaveRecord(
                100L, new CancelLeaveRecordRequest("Hủy theo yêu cầu"), 1L);

        assertThat(cancelled.status()).isEqualTo(LeaveStatus.CANCELLED);
        verify(auditService).logAudit(
                eq("CANCEL_LEAVE_RECORD"), eq("LEAVE_RECORD"), eq("100"), any(), any(), eq(true));
    }

    @Test
    @DisplayName("listLeaveRecords paginates filtered leave records")
    void listLeaveRecords_Paginated() {
        LeaveRecord record = LeaveRecord.builder()
                .id(100L)
                .user(employeeTarget)
                .leaveType("ANNUAL_LEAVE")
                .startDate(LocalDate.of(2026, 5, 10))
                .endDate(LocalDate.of(2026, 5, 11))
                .status(LeaveStatus.ACTIVE)
                .recordedBy(hrActor)
                .build();
        when(leaveRecordRepository.findAll(any(Sort.class))).thenReturn(List.of(record));

        PageResponse<LeaveRecordResponse> page = leaveRecordService.listLeaveRecords(
                20L, null, null, null, PageRequest.of(0, 20));

        assertThat(page.content()).hasSize(1);
        assertThat(page.totalElements()).isEqualTo(1L);
    }
}
