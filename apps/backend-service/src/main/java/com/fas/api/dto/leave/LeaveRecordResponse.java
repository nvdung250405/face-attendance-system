package com.fas.api.dto.leave;

import com.fas.data.entity.LeaveRecord;
import com.fas.data.enums.LeaveStatus;

import java.time.LocalDate;

/**
 * Response representation of an employee leave record.
 *
 * @param id         leave record identifier
 * @param userId     employee identifier
 * @param leaveType  leave category code
 * @param startDate  inclusive start date
 * @param endDate    inclusive end date
 * @param note       optional leave note
 * @param status     current leave status
 * @param recordedBy identifier of the HR/Admin actor who recorded the leave
 */
public record LeaveRecordResponse(
        Long id,
        Long userId,
        String leaveType,
        LocalDate startDate,
        LocalDate endDate,
        String note,
        LeaveStatus status,
        Long recordedBy
) {

    /**
     * Maps a {@link LeaveRecord} entity to a {@link LeaveRecordResponse} DTO.
     */
    public static LeaveRecordResponse fromEntity(LeaveRecord record) {
        return new LeaveRecordResponse(
                record.getId(),
                record.getUser() != null ? record.getUser().getId() : null,
                record.getLeaveType(),
                record.getStartDate(),
                record.getEndDate(),
                record.getNote(),
                record.getStatus(),
                record.getRecordedBy() != null ? record.getRecordedBy().getId() : null
        );
    }
}
