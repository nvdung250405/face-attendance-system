package com.fas.api.dto.response;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fasterxml.jackson.annotation.JsonGetter;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * Result DTO returned when an online or PIN punch is recorded at a kiosk.
 */
public record PunchResult(
        Long recordId,
        Long employeeId,
        String employeeCode,
        String fullName,
        PunchType punchType,
        OffsetDateTime punchTime,
        AttendanceStatus status,
        int lateMinutes,
        String department,
        int overtimeMinutes,
        LocalDate workDate,
        String siteTimezone) {

    public PunchResult(
            Long recordId,
            Long employeeId,
            String employeeCode,
            String fullName,
            PunchType punchType,
            OffsetDateTime punchTime,
            AttendanceStatus status,
            int lateMinutes,
            String department) {
        this(recordId, employeeId, employeeCode, fullName, punchType,
                punchTime, status, lateMinutes, department, 0,
                punchTime != null ? punchTime.toLocalDate() : null, "Asia/Ho_Chi_Minh");
    }

    public PunchResult(
            Long recordId,
            Long employeeId,
            String employeeCode,
            String fullName,
            PunchType punchType,
            OffsetDateTime punchTime,
            AttendanceStatus status,
            int lateMinutes,
            String department,
            int overtimeMinutes) {
        this(recordId, employeeId, employeeCode, fullName, punchType,
                punchTime, status, lateMinutes, department, overtimeMinutes,
                punchTime != null ? punchTime.toLocalDate() : null, "Asia/Ho_Chi_Minh");
    }

    @JsonGetter("attendanceLogId")
    public Long attendanceLogId() {
        return recordId;
    }

    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }

    @JsonGetter("punchTimestamp")
    public OffsetDateTime punchTimestamp() {
        return punchTime;
    }
}
