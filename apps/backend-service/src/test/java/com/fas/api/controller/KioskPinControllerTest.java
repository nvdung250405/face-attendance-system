package com.fas.api.controller;

import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.dto.request.KioskVerifyPinRequest;
import com.fas.api.dto.response.KioskPinVerifierEntry;
import com.fas.api.dto.response.KioskPinVerifiersResponse;
import com.fas.api.dto.response.PinVerificationResult;
import com.fas.api.dto.response.PunchResult;
import com.fas.api.error.GlobalExceptionHandler;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Kiosk;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.PunchType;
import com.fas.security.kiosk.KioskAuthService;
import com.fas.service.AttendanceService;
import com.fas.service.PinService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Bộ kiểm thử REST Controller cho KioskPinController
 * (APD-BE-012, API-BE-022, FR-BE-012, BLD-BE-022, TST-BE-021, TASK-BE-027, ADR-0005).
 */
@ExtendWith(MockitoExtension.class)
class KioskPinControllerTest {

    private static final String KIOSK_SECRET = "test-secret";

    private MockMvc mockMvc;

    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();

    @Mock
    private PinService pinService;

    @Mock
    private KioskAuthService kioskAuthService;

    @Mock
    private AttendanceService attendanceService;

    private KioskPinController kioskPinController;

    private Kiosk activeKiosk;

    @BeforeEach
    void setUp() {
        kioskPinController = new KioskPinController(pinService, kioskAuthService, attendanceService);
        this.mockMvc = MockMvcBuilders
                .standaloneSetup(kioskPinController)
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        activeKiosk = Kiosk.builder()
                .id("KIOSK-HN-01")
                .locationName("Cổng chính Hà Nội")
                .isActive(true)
                .build();
    }

    @Nested
    @DisplayName("1. Kho PIN ngoại tuyến gắn thiết bị (GET /api/v1/kiosk/pin-verifiers)")
    class GetPinVerifiersTests {

        @Test
        @DisplayName("Tải kho PIN ngoại tuyến thành công -> trả về 200 OK kèm watermark và danh sách verifiers")
        void getPinVerifiers_Success_Returns200() throws Exception {
            OffsetDateTime updatedAt = OffsetDateTime.now(ZoneId.of("Asia/Ho_Chi_Minh"));
            KioskPinVerifierEntry entry = new KioskPinVerifierEntry(
                    1042L, "NV-1042", "Ngô Văn Dũng",
                    "c2FsdA==", "deadbeef", "deadbeef",
                    updatedAt, updatedAt, null);
            KioskPinVerifiersResponse response = new KioskPinVerifiersResponse(
                    1L, 12L, 24, List.of(entry));

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.getKioskPinVerifiers(activeKiosk, KIOSK_SECRET)).thenReturn(response);

            mockMvc.perform(get("/api/v1/kiosk/pin-verifiers")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.siteId").value(1))
                    .andExpect(jsonPath("$.watermark").value(12))
                    .andExpect(jsonPath("$.offlineCacheTtlHours").value(24))
                    .andExpect(jsonPath("$.verifiers[0].userId").value(1042))
                    .andExpect(jsonPath("$.verifiers[0].employeeCode").value("NV-1042"))
                    .andExpect(jsonPath("$.verifiers[0].pinVerifier").value("deadbeef"))
                    .andExpect(jsonPath("$.verifiers[0].kioskVerifier").value("deadbeef"));

            verify(pinService).getKioskPinVerifiers(activeKiosk, KIOSK_SECRET);
        }

        @Test
        @DisplayName("Sai X-Kiosk-Secret -> trả về 401 KIOSK_UNAUTHORIZED")
        void getPinVerifiers_Unauthorized_Returns401() throws Exception {
            when(kioskAuthService.authenticate("KIOSK-HN-01", "wrong"))
                    .thenThrow(new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED, "Unauthorized"));

            mockMvc.perform(get("/api/v1/kiosk/pin-verifiers")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", "wrong"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("KIOSK_UNAUTHORIZED"));

            verifyNoInteractions(pinService);
        }
    }

    @Nested
    @DisplayName("2. Thẩm định mã PIN trạm Kiosk (POST /api/v1/kiosk/verify-pin)")
    class VerifyPinTests {

        @Test
        @DisplayName("Thẩm định PIN đúng (không kèm punchTimestamp) -> trả về 200 OK kèm mã PIN_VERIFIED")
        void verifyPin_Success_Returns200() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");
            PinVerificationResult result = new PinVerificationResult(
                    1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật");

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class))).thenReturn(result);

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.employeeId").value(1042))
                    .andExpect(jsonPath("$.employeeCode").value("NV-1042"))
                    .andExpect(jsonPath("$.fullName").value("Ngô Văn Dũng"))
                    .andExpect(jsonPath("$.department").value("Phòng Kỹ thuật"));

            verify(pinService).verifyPin(any(KioskVerifyPinRequest.class));
            verifyNoInteractions(attendanceService);
        }

        @Test
        @DisplayName("Thẩm định PIN kèm punchTimestamp & Idempotency-Key -> ủy thác AttendanceService")
        void verifyPin_WithPunchTimestampAndIdempotencyKey_RecordsPunch() throws Exception {
            OffsetDateTime punchTs = OffsetDateTime.parse("2026-12-03T08:05:00+07:00");
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456", punchTs);
            PinVerificationResult pinResult = new PinVerificationResult(
                    1042L, "NV-1042", "Ngô Văn Dũng", "Phòng Kỹ thuật");
            PunchResult punchResult = new PunchResult(
                    9001L, 1042L, "NV-1042", "Ngô Văn Dũng",
                    PunchType.CHECK_IN, punchTs, AttendanceStatus.ON_TIME, 0, "Phòng Kỹ thuật", 0);

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class))).thenReturn(pinResult);
            when(attendanceService.recordPunch(eq("KIOSK-HN-01"), any(KioskPunchRequest.class), eq("idem-key-123")))
                    .thenReturn(punchResult);

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .header("Idempotency-Key", "idem-key-123")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.attendanceLogId").value(9001))
                    .andExpect(jsonPath("$.punchType").value("CHECK_IN"))
                    .andExpect(jsonPath("$.status").value("ON_TIME"))
                    .andExpect(jsonPath("$.siteTimezone").value("Asia/Ho_Chi_Minh"));

            verify(attendanceService, times(1))
                    .recordPunch(eq("KIOSK-HN-01"), any(KioskPunchRequest.class), eq("idem-key-123"));
        }

        @Test
        @DisplayName("Thiếu header X-Kiosk-Id -> trả về 400 Bad Request VALIDATION_FAILED")
        void verifyPin_MissingKioskHeader_Returns400() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

            verifyNoInteractions(pinService);
        }

        @Test
        @DisplayName("Thiếu header X-Kiosk-Secret -> trả về 401 KIOSK_UNAUTHORIZED")
        void verifyPin_MissingSecretHeader_Returns401() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            when(kioskAuthService.authenticate("KIOSK-HN-01", null))
                    .thenThrow(new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                            "Mã bí mật của trạm Kiosk không chính xác: KIOSK-HN-01"));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("KIOSK_UNAUTHORIZED"));

            verifyNoInteractions(pinService);
        }

        @Test
        @DisplayName("Sai header X-Kiosk-Secret -> trả về 401 KIOSK_UNAUTHORIZED")
        void verifyPin_WrongSecretHeader_Returns401() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            when(kioskAuthService.authenticate("KIOSK-HN-01", "wrong-secret"))
                    .thenThrow(new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                            "Mã bí mật của trạm Kiosk không chính xác: KIOSK-HN-01"));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", "wrong-secret")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("KIOSK_UNAUTHORIZED"));

            verifyNoInteractions(pinService);
        }

        @Test
        @DisplayName("Trạm Kiosk không tồn tại hoặc inactive -> trả về 401 KIOSK_UNAUTHORIZED")
        void verifyPin_KioskInactiveOrNotFound_Returns401() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            when(kioskAuthService.authenticate("KIOSK-DISABLED", KIOSK_SECRET))
                    .thenThrow(new ApiException(ApiErrorCode.KIOSK_UNAUTHORIZED,
                            "Trạm Kiosk không tồn tại hoặc đã bị vô hiệu hóa: KIOSK-DISABLED"));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-DISABLED")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("KIOSK_UNAUTHORIZED"));

            verifyNoInteractions(pinService);
        }

        @Test
        @DisplayName("Mã PIN không đúng -> ném PIN_INVALID trả về 400 Bad Request")
        void verifyPin_WrongPin_Returns400() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "000000");

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.PIN_INVALID, "Mã PIN không chính xác. Bạn còn 4 lần thử."));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("PIN_INVALID"));
        }

        @Test
        @DisplayName("Sai quá 5 lần hoặc đang bị khóa -> ném PIN_LOCKED trả về 423 Locked")
        void verifyPin_Locked_Returns423() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.PIN_LOCKED,
                            "Mã PIN đã bị khóa 15 phút do nhập sai 5 lần liên tiếp."));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isLocked())
                    .andExpect(jsonPath("$.code").value("PIN_LOCKED"));
        }

        @Test
        @DisplayName("Không tìm thấy nhân viên -> trả về 404 EMPLOYEE_NOT_FOUND")
        void verifyPin_EmployeeNotFound_Returns404() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-9999", "123456");

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.EMPLOYEE_NOT_FOUND,
                            "Không tìm thấy nhân sự với mã: NV-9999"));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("EMPLOYEE_NOT_FOUND"));
        }

        @Test
        @DisplayName("Nhân viên bị TERMINATED -> trả về 403 ACCESS_DENIED")
        void verifyPin_TerminatedEmployee_Returns403() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123456");

            when(kioskAuthService.authenticate("KIOSK-HN-01", KIOSK_SECRET)).thenReturn(activeKiosk);
            when(pinService.verifyPin(any(KioskVerifyPinRequest.class)))
                    .thenThrow(new ApiException(ApiErrorCode.ACCESS_DENIED,
                            "Tài khoản nhân viên không ở trạng thái hoạt động."));

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        }

        @Test
        @DisplayName("Dữ liệu request không hợp lệ (mã PIN không đủ 6 chữ số) -> trả về 400 Bad Request")
        void verifyPin_InvalidPinFormat_Returns400() throws Exception {
            KioskVerifyPinRequest request = new KioskVerifyPinRequest("NV-1042", "123");

            mockMvc.perform(post("/api/v1/kiosk/verify-pin")
                            .header("X-Kiosk-Id", "KIOSK-HN-01")
                            .header("X-Kiosk-Secret", KIOSK_SECRET)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        }
    }
}
