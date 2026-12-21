package com.fas.api.controller;

import com.fas.api.dto.kiosk.KioskDlqResolutionsResponse;
import com.fas.api.dto.kiosk.KioskPingRequest;
import com.fas.api.dto.kiosk.KioskPingResponse;
import com.fas.api.dto.request.KioskEnrollFaceRequest;
import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.request.KioskSyncBatchRequest;
import com.fas.api.dto.request.KioskVerifyOtpRequest;
import com.fas.api.dto.response.BatchSyncResult;
import com.fas.api.dto.response.EnrollmentResult;
import com.fas.api.dto.response.GalleryResponse;
import com.fas.api.dto.response.KioskServerHealthResponse;
import com.fas.api.dto.response.OtpVerificationResult;
import com.fas.api.dto.response.PunchResult;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.data.entity.Kiosk;
import com.fas.security.kiosk.KioskAuthService;
import com.fas.service.AttendanceService;
import com.fas.service.EnrollmentService;
import com.fas.service.KioskAdminService;
import com.fas.service.OfflineBatchSyncService;
import com.fas.service.OfflineSyncConflictService;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

/**
 * REST controller handling authenticated Edge Kiosk attendance, heartbeat, gallery,
 * batch synchronization, DLQ acknowledgment, and enrollment requests.
 */
@Slf4j
@RestController
@RequestMapping("/api/v1/kiosk")
public class KioskAttendanceController {

    private static final int DEFAULT_OFFLINE_CACHE_TTL_HOURS = 24;
    private static final ZoneId VIETNAM_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    private final AttendanceService attendanceService;
    private final OfflineBatchSyncService offlineBatchSyncService;
    private final EnrollmentService enrollmentService;
    private final KioskAuthService kioskAuthService;
    private final StompEventBroadcaster stompEventBroadcaster;
    private final KioskAdminService kioskAdminService;
    private final OfflineSyncConflictService offlineSyncConflictService;

    @Autowired
    public KioskAttendanceController(
            AttendanceService attendanceService,
            OfflineBatchSyncService offlineBatchSyncService,
            EnrollmentService enrollmentService,
            KioskAuthService kioskAuthService,
            StompEventBroadcaster stompEventBroadcaster,
            KioskAdminService kioskAdminService,
            OfflineSyncConflictService offlineSyncConflictService) {
        this.attendanceService = attendanceService;
        this.offlineBatchSyncService = offlineBatchSyncService;
        this.enrollmentService = enrollmentService;
        this.kioskAuthService = kioskAuthService;
        this.stompEventBroadcaster = stompEventBroadcaster;
        this.kioskAdminService = kioskAdminService;
        this.offlineSyncConflictService = offlineSyncConflictService;
    }

    public KioskAttendanceController(
            AttendanceService attendanceService,
            OfflineBatchSyncService offlineBatchSyncService,
            EnrollmentService enrollmentService,
            KioskAuthService kioskAuthService,
            StompEventBroadcaster stompEventBroadcaster) {
        this(attendanceService, offlineBatchSyncService, enrollmentService,
                kioskAuthService, stompEventBroadcaster, null, null);
    }

    public KioskAttendanceController(
            AttendanceService attendanceService,
            OfflineBatchSyncService offlineBatchSyncService,
            EnrollmentService enrollmentService,
            KioskAuthService kioskAuthService) {
        this(attendanceService, offlineBatchSyncService, enrollmentService,
                kioskAuthService, null, null, null);
    }

    /**
     * Kiosk health & server-clock check ({@code GET /api/v1/kiosk/health}),
     * requiring valid {@code X-Kiosk-Id} + {@code X-Kiosk-Secret}.
     */
    @GetMapping("/health")
    @ResponseStatus(HttpStatus.OK)
    public KioskServerHealthResponse checkHealth(
            @RequestHeader(value = "X-Kiosk-Id", required = false) String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret) {
        validateKiosk(kioskId, kioskSecret);
        return new KioskServerHealthResponse("UP", Instant.now());
    }

    /**
     * Kiosk 60s heartbeat returning {@code offlineCacheTtlHours}, {@code serverTime},
     * and bounded {@code resolvedLocalIds} from the DLQ cursor ({@code POST /api/v1/kiosk/ping}).
     */
    @PostMapping("/ping")
    @ResponseStatus(HttpStatus.OK)
    public KioskPingResponse ping(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @Valid @RequestBody(required = false) KioskPingRequest request) {
        Kiosk kiosk = validateKiosk(kioskId, kioskSecret);
        Instant now = Instant.now();
        Instant lastPingInstant = kiosk.getLastPingAt() != null ? kiosk.getLastPingAt() : now;
        OffsetDateTime lastPingAt = OffsetDateTime.ofInstant(lastPingInstant, VIETNAM_ZONE);

        if (stompEventBroadcaster != null) {
            try {
                stompEventBroadcaster.broadcastKioskStatus(kiosk.getId(), "ONLINE", lastPingAt);
            } catch (Exception ex) {
                log.warn("Failed to broadcast kiosk status for '{}': {}", kiosk.getId(), ex.getMessage());
            }
        }

        String cursor = request != null ? request.dlqResolutionCursor() : null;
        KioskDlqResolutionsResponse dlq = offlineSyncConflictService != null
                ? offlineSyncConflictService.getResolvedLocalIdsForKiosk(kiosk.getId(), cursor)
                : new KioskDlqResolutionsResponse(List.of(), cursor);

        int ttlHours = kiosk.getOfflineCacheTtlHours() != null
                ? kiosk.getOfflineCacheTtlHours()
                : DEFAULT_OFFLINE_CACHE_TTL_HOURS;

        return new KioskPingResponse(
                kiosk.getId(),
                "ONLINE",
                lastPingAt,
                ttlHours,
                now,
                dlq.resolvedLocalIds(),
                dlq.nextDlqCursor());
    }

    /**
     * Pulls resolved DLQ local record IDs after {@code dlqResolutionCursor}
     * ({@code GET /api/v1/kiosk/dlq-resolutions}).
     */
    @GetMapping("/dlq-resolutions")
    @ResponseStatus(HttpStatus.OK)
    public KioskDlqResolutionsResponse getDlqResolutions(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @RequestParam(name = "dlqResolutionCursor", required = false) String dlqResolutionCursor) {
        Kiosk kiosk = validateKiosk(kioskId, kioskSecret);
        return offlineSyncConflictService != null
                ? offlineSyncConflictService.getResolvedLocalIdsForKiosk(kiosk.getId(), dlqResolutionCursor)
                : new KioskDlqResolutionsResponse(List.of(), dlqResolutionCursor);
    }

    /**
     * Records a single online kiosk punch ({@code POST /api/v1/kiosk/punch}) with optional {@code Idempotency-Key}.
     */
    @PostMapping("/punch")
    @ResponseStatus(HttpStatus.OK)
    public PunchResult recordPunch(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody KioskPunchRequest request) {
        validateKiosk(kioskId, kioskSecret);
        return StringUtils.hasText(idempotencyKey)
                ? attendanceService.recordPunch(kioskId, request, idempotencyKey)
                : attendanceService.recordPunch(kioskId, request);
    }

    /**
     * Synchronizes up to 50 offline punch records ({@code POST /api/v1/kiosk/sync-batch}).
     */
    @PostMapping("/sync-batch")
    @ResponseStatus(HttpStatus.OK)
    public BatchSyncResult syncBatch(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody KioskSyncBatchRequest request) {
        validateKiosk(kioskId, kioskSecret);
        return StringUtils.hasText(idempotencyKey)
                ? offlineBatchSyncService.processOfflineBatch(kioskId, request, idempotencyKey)
                : offlineBatchSyncService.processOfflineBatch(kioskId, request);
    }

    /**
     * Fetches the site-partitioned 512D biometric gallery with monotonic watermark and cache TTL.
     */
    @GetMapping("/gallery")
    @ResponseStatus(HttpStatus.OK)
    public GalleryResponse getGallery(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret) {
        Kiosk kiosk = validateKiosk(kioskId, kioskSecret);
        GalleryResponse base = enrollmentService.getGallery();
        return kioskAdminService != null
                ? kioskAdminService.enrichGalleryForKiosk(kiosk, base)
                : base;
    }

    /**
     * Verifies a 6-digit enrollment OTP at a kiosk ({@code POST /api/v1/kiosk/verify-otp}).
     */
    @PostMapping("/verify-otp")
    @ResponseStatus(HttpStatus.OK)
    public OtpVerificationResult verifyOtp(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @Valid @RequestBody KioskVerifyOtpRequest request) {
        validateKiosk(kioskId, kioskSecret);
        return enrollmentService.verifyOtp(kioskId, request);
    }

    /**
     * Enrolls 3 face pose vectors at a kiosk ({@code POST /api/v1/kiosk/enroll-face}).
     */
    @PostMapping("/enroll-face")
    @ResponseStatus(HttpStatus.OK)
    public EnrollmentResult enrollFace(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @Valid @RequestBody KioskEnrollFaceRequest request) {
        validateKiosk(kioskId, kioskSecret);
        return enrollmentService.enrollFace(kioskId, request);
    }

    private Kiosk validateKiosk(String headerKioskId, String kioskSecret) {
        return kioskAuthService.authenticate(headerKioskId, kioskSecret);
    }
}
