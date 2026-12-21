package com.fas.api.websocket;

import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.CaptureSource;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.VerificationMethod;
import com.fasterxml.jackson.annotation.JsonGetter;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.LocalDate;
import java.time.OffsetDateTime;

/**
 * Real-time attendance event broadcast on {@code /topic/live-attendance}
 * matching {@code stomp-websocket.yaml} ({@code LiveAttendanceEvent}).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record LiveAttendanceEvent(
        String eventType,
        Long recordId,
        Long employeeId,
        String employeeCode,
        String fullName,
        Long siteId,
        Long departmentId,
        String departmentName,
        OffsetDateTime punchTimestamp,
        String siteTimezone,
        LocalDate workDate,
        PunchType punchType,
        CaptureSource captureSource,
        VerificationMethod verificationMethod,
        AttendanceStatus status,
        int lateMinutes,
        int overtimeMinutes,
        String kioskId,
        boolean isOfflineSync) {

    public static final String ATTENDANCE_PUNCHED = "ATTENDANCE_PUNCHED";
    private static final String DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

    /**
     * OpenAPI / STOMP v1.0 alias for {@code recordId}.
     */
    @JsonGetter("id")
    public Long id() {
        return recordId;
    }

    /**
     * OpenAPI / STOMP v1.0 alias for {@code employeeId}.
     */
    @JsonGetter("userId")
    public Long userId() {
        return employeeId;
    }

    /**
     * Backward-compatible JSON alias for legacy consumers checking {@code department}.
     */
    @JsonGetter("department")
    public String department() {
        return departmentName;
    }

    /**
     * Builds a v2 {@link LiveAttendanceEvent} from an {@link AttendanceLogItem} and resolved {@code siteId}.
     */
    public static LiveAttendanceEvent of(AttendanceLogItem record, Long resolvedSiteId) {
        Long effectiveSiteId = resolvedSiteId != null ? resolvedSiteId : record.siteId();
        String effectiveTimezone = record.siteTimezone() != null && !record.siteTimezone().isBlank()
                ? record.siteTimezone()
                : DEFAULT_TIMEZONE;
        LocalDate effectiveWorkDate = record.workDate() != null
                ? record.workDate()
                : (record.punchTimestamp() != null ? record.punchTimestamp().toLocalDate() : null);
        CaptureSource effectiveSource = record.captureSource() != null
                ? record.captureSource()
                : inferCaptureSource(record.verificationMethod());

        return new LiveAttendanceEvent(
                ATTENDANCE_PUNCHED,
                record.recordId(),
                record.employeeId(),
                record.employeeCode(),
                record.fullName(),
                effectiveSiteId,
                record.departmentId(),
                record.department(),
                record.punchTimestamp(),
                effectiveTimezone,
                effectiveWorkDate,
                record.punchType(),
                effectiveSource,
                record.verificationMethod(),
                record.status(),
                record.lateMinutes(),
                record.overtimeMinutes(),
                record.kioskId(),
                record.isOfflineSync());
    }

    private static CaptureSource inferCaptureSource(VerificationMethod method) {
        if (method == null) {
            return CaptureSource.KIOSK_FACE;
        }
        return switch (method) {
            case VERIFICATION_PIN, FALLBACK_PIN -> CaptureSource.KIOSK_PIN;
            case MANUAL_HR, HR_OVERRIDE -> CaptureSource.HR_MANUAL;
            case VERIFICATION_FACE, FACE_MATCH -> CaptureSource.KIOSK_FACE;
        };
    }
}
