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
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Service managing HR-recorded leave entries with No Self-Approval and payroll period locks.
 */
@Service
public class LeaveRecordService {

    private final LeaveRecordRepository leaveRecordRepository;
    private final UserRepository userRepository;
    private final PayrollPeriodService payrollPeriodService;
    private final AuditService auditService;

    @Autowired
    public LeaveRecordService(
            LeaveRecordRepository leaveRecordRepository,
            UserRepository userRepository,
            PayrollPeriodService payrollPeriodService,
            AuditService auditService) {
        this.leaveRecordRepository = leaveRecordRepository;
        this.userRepository = userRepository;
        this.payrollPeriodService = payrollPeriodService;
        this.auditService = auditService;
    }

    public LeaveRecordService(
            LeaveRecordRepository leaveRecordRepository,
            UserRepository userRepository,
            PayrollPeriodService payrollPeriodService) {
        this(leaveRecordRepository, userRepository, payrollPeriodService, null);
    }

    /**
     * Lists leave records with optional user, site, and date range filters.
     */
    @Transactional(readOnly = true)
    public PageResponse<LeaveRecordResponse> listLeaveRecords(
            Long userId,
            Long siteId,
            LocalDate fromDate,
            LocalDate toDate,
            Pageable pageable) {
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            throw new ApiException(
                    ApiErrorCode.VALIDATION_FAILED, "fromDate không được lớn hơn toDate");
        }

        List<LeaveRecord> filtered = leaveRecordRepository
                .findAll(Sort.by(Sort.Direction.DESC, "startDate", "id"))
                .stream()
                .filter(lr -> userId == null || (lr.getUser() != null && userId.equals(lr.getUser().getId())))
                .filter(lr -> siteId == null || (lr.getUser() != null && lr.getUser().getSite() != null
                        && siteId.equals(lr.getUser().getSite().getId())))
                .filter(lr -> fromDate == null || !lr.getEndDate().isBefore(fromDate))
                .filter(lr -> toDate == null || !lr.getStartDate().isAfter(toDate))
                .toList();

        int pageNumber = pageable.isPaged() ? pageable.getPageNumber() : 0;
        int pageSize = pageable.isPaged() ? pageable.getPageSize() : Math.max(filtered.size(), 1);
        int start = Math.min((int) pageable.getOffset(), filtered.size());
        int end = Math.min(start + pageSize, filtered.size());
        List<LeaveRecord> slice = pageable.isPaged() ? filtered.subList(start, end) : filtered;
        Page<LeaveRecord> page = new PageImpl<>(slice, pageable, filtered.size());

        return PageResponse.map(page, LeaveRecordResponse::fromEntity);
    }

    /**
     * Records a leave entry for another employee, enforcing No Self-Approval and payroll locks.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public LeaveRecordResponse createLeaveRecord(CreateLeaveRecordRequest request, Long actorUserId) {
        if (request == null || request.startDate() == null || request.endDate() == null) {
            throw new ApiException(ApiErrorCode.VALIDATION_FAILED, "Thông tin nghỉ phép không hợp lệ");
        }
        if (request.startDate().isAfter(request.endDate())) {
            throw new ApiException(
                    ApiErrorCode.VALIDATION_FAILED, "startDate không được lớn hơn endDate");
        }

        User actor = userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy người thao tác ID=" + actorUserId));
        User targetUser = userRepository.findById(request.userId())
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy nhân viên ID=" + request.userId()));

        boolean isFallbackOverride = actor.getRole() == Role.ADMIN;

        if (actor.getId().equals(targetUser.getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", "LEAVE_RECORD", String.valueOf(targetUser.getId()),
                    null, Map.of("actorId", actor.getId(), "userId", targetUser.getId(),
                            "operation", "CREATE_LEAVE_RECORD"), isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự ghi nhận nghỉ phép cho chính mình");
        }

        assertDateRangeNotLocked(request.startDate(), request.endDate());

        List<LeaveRecord> overlapping = leaveRecordRepository.findOverlappingLeaves(
                targetUser.getId(), LeaveStatus.ACTIVE, request.startDate(), request.endDate());
        if (!overlapping.isEmpty()) {
            throw new ApiException(ApiErrorCode.CONFLICT,
                    "Khoảng thời gian nghỉ phép bị trùng lặp với bản ghi hiện có");
        }

        LeaveRecord record = LeaveRecord.builder()
                .user(targetUser)
                .leaveType(request.leaveType().trim().toUpperCase())
                .startDate(request.startDate())
                .endDate(request.endDate())
                .note(StringUtils.hasText(request.note()) ? request.note().trim() : null)
                .status(LeaveStatus.ACTIVE)
                .recordedBy(actor)
                .build();

        LeaveRecord saved = leaveRecordRepository.save(record);
        recordAudit("CREATE_LEAVE_RECORD", "LEAVE_RECORD", String.valueOf(saved.getId()),
                null, toAuditState(saved), isFallbackOverride);
        return LeaveRecordResponse.fromEntity(saved);
    }

    /**
     * Cancels an active leave record, enforcing No Self-Approval and payroll locks.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public LeaveRecordResponse cancelLeaveRecord(
            Long id,
            CancelLeaveRecordRequest request,
            Long actorUserId) {
        LeaveRecord record = leaveRecordRepository.findById(id)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy bản ghi nghỉ phép ID=" + id));
        User actor = userRepository.findById(actorUserId)
                .orElseThrow(() -> new ApiException(
                        ApiErrorCode.EMPLOYEE_NOT_FOUND, "Không tìm thấy người thao tác ID=" + actorUserId));

        boolean isFallbackOverride = actor.getRole() == Role.ADMIN;

        if (record.getUser() != null && actor.getId().equals(record.getUser().getId())) {
            recordAudit("SELF_APPROVAL_BLOCKED", "LEAVE_RECORD", String.valueOf(id),
                    null, Map.of("actorId", actor.getId(), "userId", record.getUser().getId(),
                            "operation", "CANCEL_LEAVE_RECORD"), isFallbackOverride);
            throw new ApiException(ApiErrorCode.SELF_APPROVAL_FORBIDDEN,
                    "Không được tự hủy bản ghi nghỉ phép của chính mình");
        }

        if (record.getStatus() == LeaveStatus.CANCELLED) {
            throw new ApiException(ApiErrorCode.CONFLICT, "Bản ghi nghỉ phép đã được hủy trước đó");
        }

        assertDateRangeNotLocked(record.getStartDate(), record.getEndDate());

        Map<String, Object> beforeState = toAuditState(record);
        record.setStatus(LeaveStatus.CANCELLED);
        LeaveRecord saved = leaveRecordRepository.save(record);

        Map<String, Object> afterState = toAuditState(saved);
        if (request != null && StringUtils.hasText(request.reason())) {
            afterState.put("cancelReason", request.reason().trim());
        }
        recordAudit("CANCEL_LEAVE_RECORD", "LEAVE_RECORD", String.valueOf(saved.getId()),
                beforeState, afterState, isFallbackOverride);
        return LeaveRecordResponse.fromEntity(saved);
    }

    private void assertDateRangeNotLocked(LocalDate startDate, LocalDate endDate) {
        YearMonth current = YearMonth.from(startDate);
        YearMonth last = YearMonth.from(endDate);
        while (!current.isAfter(last)) {
            payrollPeriodService.assertPeriodNotLocked(current.getYear(), current.getMonthValue());
            current = current.plusMonths(1);
        }
    }

    private void recordAudit(
            String action,
            String entityType,
            String entityId,
            Object beforeState,
            Object afterState,
            boolean isFallbackOverride) {
        if (auditService != null) {
            auditService.logAudit(action, entityType, entityId, beforeState, afterState, isFallbackOverride);
        }
    }

    private Map<String, Object> toAuditState(LeaveRecord record) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("id", record.getId());
        map.put("userId", record.getUser() != null ? record.getUser().getId() : null);
        map.put("leaveType", record.getLeaveType());
        map.put("startDate", record.getStartDate() != null ? record.getStartDate().toString() : null);
        map.put("endDate", record.getEndDate() != null ? record.getEndDate().toString() : null);
        map.put("status", record.getStatus() != null ? record.getStatus().name() : null);
        map.put("recordedBy", record.getRecordedBy() != null ? record.getRecordedBy().getId() : null);
        return map;
    }
}
