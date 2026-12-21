package com.fas.api.controller;

import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.request.KioskVerifyPinRequest;
import com.fas.api.dto.response.KioskPinVerifiersResponse;
import com.fas.api.dto.response.PinVerificationResult;
import com.fas.api.dto.response.PunchResult;
import com.fas.data.entity.Kiosk;
import com.fas.security.kiosk.KioskAuthService;
import com.fas.service.AttendanceService;
import com.fas.service.PinService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST Controller Thẩm định Mã PIN Dự phòng & Kho PIN Ngoại tuyến Trạm Kiosk
 * (APD-BE-012, API-BE-022, FR-BE-012, BLD-BE-022, TASK-BE-027, ADR-0005).
 */
@RestController
@RequestMapping("/api/v1/kiosk")
public class KioskPinController {

    private final PinService pinService;
    private final KioskAuthService kioskAuthService;
    private final AttendanceService attendanceService;

    @Autowired
    public KioskPinController(
            PinService pinService,
            KioskAuthService kioskAuthService,
            AttendanceService attendanceService) {
        this.pinService = pinService;
        this.kioskAuthService = kioskAuthService;
        this.attendanceService = attendanceService;
    }

    public KioskPinController(PinService pinService, KioskAuthService kioskAuthService) {
        this(pinService, kioskAuthService, null);
    }

    /**
     * Tải kho xác thực PIN ngoại tuyến gắn riêng với thiết bị Kiosk gọi API (ADR-0005).
     */
    @GetMapping("/pin-verifiers")
    @ResponseStatus(HttpStatus.OK)
    public KioskPinVerifiersResponse getPinVerifiers(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret
    ) {
        Kiosk kiosk = kioskAuthService.authenticate(kioskId, kioskSecret);
        return pinService.getKioskPinVerifiers(kiosk, kioskSecret);
    }

    /**
     * Thẩm định mã PIN dự phòng của nhân viên tại trạm Kiosk và ghi nhận chấm công (nếu có punchTimestamp).
     */
    @PostMapping("/verify-pin")
    @ResponseStatus(HttpStatus.OK)
    public PinVerificationResult verifyPin(
            @RequestHeader("X-Kiosk-Id") String kioskId,
            @RequestHeader(value = "X-Kiosk-Secret", required = false) String kioskSecret,
            @RequestHeader(value = "Idempotency-Key", required = false) String idempotencyKey,
            @Valid @RequestBody KioskVerifyPinRequest request
    ) {
        kioskAuthService.authenticate(kioskId, kioskSecret);

        PinVerificationResult result = pinService.verifyPin(request);

        if (request.punchTimestamp() != null && attendanceService != null) {
            PunchResult punch = attendanceService.recordPunch(
                    kioskId,
                    new KioskPunchRequest(result.employeeId(), request.punchTimestamp(), "VERIFICATION_PIN", null),
                    idempotencyKey);
            result = new PinVerificationResult(
                    result.employeeId(),
                    result.employeeCode(),
                    result.fullName(),
                    result.department(),
                    punch.recordId(),
                    punch.employeeId(),
                    punch.punchType(),
                    punch.status(),
                    punch.punchTime(),
                    punch.workDate(),
                    punch.siteTimezone(),
                    punch.lateMinutes(),
                    punch.overtimeMinutes());
        }

        return result;
    }
}
