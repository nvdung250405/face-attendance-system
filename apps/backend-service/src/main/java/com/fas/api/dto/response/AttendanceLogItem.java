package com.fas.api.dto.response;

import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import com.fasterxml.jackson.annotation.JsonGetter;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * Attendance log item returned by admin and employee attendance query endpoints.
 */
public record AttendanceLogItem(
        Long recordId,
        Long employeeId,
        String employeeCode,
        String fullName,
        String department,
        OffsetDateTime punchTimestamp,
        PunchType punchType,
        VerificationMethod verificationMethod,
        AttendanceStatus status,
        int lateMinutes,
        String kioskId,
        int overtimeMinutes,
        Long siteId,
        Long departmentId,
        CaptureSource captureSource,
        String siteTimezone,
        LocalDate workDate,
        boolean isOfflineSync) {

    public AttendanceLogItem(
            Long recordId,
            Long employeeId,
            String employeeCode,
            String fullName,
            String department,
            OffsetDateTime punchTimestamp,
            PunchType punchType,
            VerificationMethod verificationMethod,
            AttendanceStatus status,
            int lateMinutes,
            String kioskId) {
        this(recordId, employeeId, employeeCode, fullName, department, punchTimestamp,
                punchType, verificationMethod, status, lateMinutes, kioskId, 0,
                null, null, null, null, null, false);
    }

    public AttendanceLogItem(
            Long recordId,
            Long employeeId,
            String employeeCode,
            String fullName,
            String department,
            OffsetDateTime punchTimestamp,
            PunchType punchType,
            VerificationMethod verificationMethod,
            AttendanceStatus status,
            int lateMinutes,
            String kioskId,
            int overtimeMinutes) {
        this(recordId, employeeId, employeeCode, fullName, department, punchTimestamp,
                punchType, verificationMethod, status, lateMinutes, kioskId, overtimeMinutes,
                null, null, null, null, null, false);
    }

    @JsonGetter("id")
    public Long id() {
        return recordId;
    }

    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }
}
