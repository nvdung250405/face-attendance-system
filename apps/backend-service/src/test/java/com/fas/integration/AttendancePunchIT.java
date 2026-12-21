package com.fas.integration;

import com.fas.api.dto.request.KioskPunchRequest;
import com.fas.api.websocket.StompEventBroadcaster;
import com.fas.data.entity.AttendanceLog;
import com.fas.data.entity.EmployeeShift;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.Shift;
import com.fas.data.entity.User;
import com.fas.data.enums.AttendanceStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.PunchType;
import com.fas.data.enums.Role;
import com.fas.data.repository.AttendanceLogRepository;
import com.fas.data.repository.EmployeeShiftRepository;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.ShiftRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import com.fas.service.cache.CooldownManager;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.data.domain.Pageable;
import org.springframework.messaging.Message;
import org.springframework.messaging.converter.AbstractMessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.util.MimeType;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * End-to-end PostgreSQL 16 integration tests for the kiosk attendance punch flow:
 * REST {@code POST /api/v1/kiosk/punch}, 120s cooldown enforcement, persistence,
 * and real-time STOMP broadcast on {@code /topic/live-attendance}.
 */
class AttendancePunchIT extends AbstractPostgresIT {

    private static final long STOMP_AWAIT_TIMEOUT_MS = 5_000L;
    private static final String KIOSK_SECRET_PLAINTEXT = "integration-test-secret";

    @LocalServerPort
    private int port;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private ShiftRepository shiftRepository;

    @Autowired
    private EmployeeShiftRepository employeeShiftRepository;

    @Autowired
    private AttendanceLogRepository attendanceLogRepository;

    @Autowired
    private CooldownManager cooldownManager;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private ObjectMapper objectMapper;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private WebSocketStompClient stompClient;
    private StompSession stompSession;

    private User sampleEmployee;
    private Kiosk activeKiosk;
    private Shift standardShift;

    @BeforeEach
    void setUp() throws Exception {
        activeKiosk = kioskRepository.save(Kiosk.builder()
                .id("KIOSK-HN-01")
                .locationName("Cổng chính Tòa nhà Keangnam Hà Nội")
                .secretTokenHash(passwordEncoder.encode(KIOSK_SECRET_PLAINTEXT))
                .isActive(true)
                .build());

        standardShift = shiftRepository.save(Shift.builder()
                .shiftCode("CA-HC-INTEG")
                .shiftName("Ca hành chính kiểm thử tích hợp")
                .startTime(LocalTime.of(8, 0))
                .endTime(LocalTime.of(17, 0))
                .gracePeriodMinutes(15)
                .isActive(true)
                .build());

        sampleEmployee = userRepository.save(User.builder()
                .employeeCode("EMP-INTEG-01")
                .fullName("Nguyễn Văn Toàn")
                .email("toan.nv.integ@company.vn")
                .passwordHash("$2a$10$abcdefghijklmnopqrstuvwxyz1234567890")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .department("Phòng Kỹ thuật Hệ thống")
                .build());

        employeeShiftRepository.save(EmployeeShift.builder()
                .user(sampleEmployee)
                .shift(standardShift)
                .effectiveFrom(LocalDate.of(2026, 10, 1))
                .effectiveTo(LocalDate.of(2026, 10, 31))
                .build());

        stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        stompClient.setMessageConverter(new JsonBodyMessageConverter());

        StompHeaders connectHeaders = new StompHeaders();
        String adminToken = jwtTokenProvider.generateToken("admin.integ@company.vn", "ADMIN");
        connectHeaders.add("Authorization", "Bearer " + adminToken);

        stompSession = stompClient
                .connectAsync(
                        "ws://localhost:" + port + "/ws-attendance",
                        new WebSocketHttpHeaders(),
                        connectHeaders,
                        new StompSessionHandlerAdapter() {})
                .get(STOMP_AWAIT_TIMEOUT_MS, TimeUnit.MILLISECONDS);
    }

    @AfterEach
    void tearDown() {
        if (stompSession != null && stompSession.isConnected()) {
            stompSession.disconnect();
        }
        if (stompClient != null) {
            stompClient.stop();
        }
    }

    @Test
    @DisplayName("BLD-BE-016: Luồng toàn trình Kiosk Punch -> REST -> Cooldown -> DB -> STOMP WebSocket thành công")
    void testEndToEndPunchAndStompBroadcast_Success() throws Exception {
        BlockingQueue<String> liveAttendanceQueue = subscribe(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE);

        OffsetDateTime punchTime = OffsetDateTime.parse("2026-10-12T08:05:00+07:00");
        KioskPunchRequest request = new KioskPunchRequest(
                sampleEmployee.getId(),
                punchTime,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.965));

        HttpRequest httpRequest = buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, request);
        HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(response.body())
                .contains("\"employeeCode\":\"EMP-INTEG-01\"")
                .contains("\"punchType\":\"CHECK_IN\"")
                .contains("\"status\":\"ON_TIME\"")
                .contains("\"lateMinutes\":0")
                .contains("\"department\":\"Phòng Kỹ thuật Hệ thống\"");

        List<AttendanceLog> savedLogs = attendanceLogRepository
                .findByUserId(sampleEmployee.getId(), Pageable.unpaged())
                .getContent();
        assertThat(savedLogs).hasSize(1);
        AttendanceLog savedLog = savedLogs.get(0);
        assertThat(savedLog.getUser().getId()).isEqualTo(sampleEmployee.getId());
        assertThat(savedLog.getKiosk().getId()).isEqualTo(activeKiosk.getId());
        assertThat(savedLog.getPunchType()).isEqualTo(PunchType.CHECK_IN);
        assertThat(savedLog.getStatus()).isEqualTo(AttendanceStatus.ON_TIME);
        assertThat(savedLog.getLateMinutes()).isEqualTo(0);

        String stompPayload = awaitNextFrame(liveAttendanceQueue);
        assertThat(stompPayload)
                .contains("\"eventType\":\"ATTENDANCE_PUNCHED\"")
                .contains("\"recordId\":" + savedLog.getId())
                .contains("\"employeeId\":" + sampleEmployee.getId())
                .contains("\"employeeCode\":\"EMP-INTEG-01\"")
                .contains("\"fullName\":\"Nguyễn Văn Toàn\"")
                .contains("\"department\":\"Phòng Kỹ thuật Hệ thống\"")
                .contains("\"punchType\":\"CHECK_IN\"")
                .contains("\"status\":\"ON_TIME\"")
                .contains("\"lateMinutes\":0")
                .contains("\"kioskId\":\"KIOSK-HN-01\"");

        boolean isCooldownActive = cooldownManager.isCooldownActive(
                sampleEmployee.getId(),
                punchTime.toLocalDate(),
                punchTime.plusSeconds(30).toInstant());
        assertThat(isCooldownActive).isTrue();
    }

    @Test
    @DisplayName("BLD-BE-016: Chống quẹt lặp Cooldown 120s - Từ chối HTTP 409, không ghi DB và không bắn STOMP")
    void testDoublePunching_CooldownBlocked() throws Exception {
        BlockingQueue<String> liveAttendanceQueue = subscribe(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE);

        OffsetDateTime firstPunchTime = OffsetDateTime.parse("2026-10-12T08:05:00+07:00");
        KioskPunchRequest firstRequest = new KioskPunchRequest(
                sampleEmployee.getId(),
                firstPunchTime,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.95));

        HttpResponse<String> firstResponse = httpClient.send(
                buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, firstRequest),
                HttpResponse.BodyHandlers.ofString());
        assertThat(firstResponse.statusCode()).isEqualTo(200);
        assertThat(awaitNextFrame(liveAttendanceQueue)).isNotNull();

        OffsetDateTime secondPunchTime = firstPunchTime.plusSeconds(20);
        KioskPunchRequest secondRequest = new KioskPunchRequest(
                sampleEmployee.getId(),
                secondPunchTime,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.95));

        HttpResponse<String> secondResponse = httpClient.send(
                buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, secondRequest),
                HttpResponse.BodyHandlers.ofString());

        assertThat(secondResponse.statusCode()).isEqualTo(409);
        assertThat(secondResponse.body()).contains("COOLDOWN_ACTIVE");

        List<AttendanceLog> logs = attendanceLogRepository
                .findByUserId(sampleEmployee.getId(), Pageable.unpaged())
                .getContent();
        assertThat(logs).hasSize(1);

        String secondStompPayload = liveAttendanceQueue.poll(500, TimeUnit.MILLISECONDS);
        assertThat(secondStompPayload).isNull();
    }

    @Test
    @DisplayName("BLD-BE-016: Từ chối yêu cầu khi thiếu hoặc sai trạm Kiosk")
    void testPunch_KioskUnauthorized() throws Exception {
        OffsetDateTime punchTime = OffsetDateTime.parse("2026-10-12T08:05:00+07:00");
        KioskPunchRequest request = new KioskPunchRequest(
                sampleEmployee.getId(),
                punchTime,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.95));

        HttpRequest httpRequest = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/punch"))
                .header("Content-Type", "application/json")
                .header("X-Kiosk-Id", "KIOSK-UNKNOWN")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(request)))
                .build();

        HttpResponse<String> response = httpClient.send(httpRequest, HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(401);
        assertThat(response.body()).contains("KIOSK_UNAUTHORIZED");
        assertThat(attendanceLogRepository
                .findByUserId(sampleEmployee.getId(), Pageable.unpaged())
                .getContent()).isEmpty();
    }

    @Test
    @DisplayName("BLD-BE-016: Từ chối nhân viên không ở trạng thái ACTIVE (ACCESS_DENIED)")
    void testPunch_InactiveEmployee_Forbidden() throws Exception {
        User terminatedUser = userRepository.save(User.builder()
                .employeeCode("EMP-TERM-02")
                .fullName("Nhân viên Đã nghỉ việc")
                .email("terminated.user@company.vn")
                .passwordHash("pwd")
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.TERMINATED)
                .build());

        OffsetDateTime punchTime = OffsetDateTime.parse("2026-10-12T08:05:00+07:00");
        KioskPunchRequest request = new KioskPunchRequest(
                terminatedUser.getId(),
                punchTime,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.95));

        HttpResponse<String> response = httpClient.send(
                buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, request),
                HttpResponse.BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(403);
        assertThat(response.body()).contains("ACCESS_DENIED");
        assertThat(attendanceLogRepository
                .findByUserId(terminatedUser.getId(), Pageable.unpaged())
                .getContent()).isEmpty();
    }

    @Test
    @DisplayName("BLD-BE-016: Luồng Check-out buổi chiều phát sóng sự kiện CHECK_OUT lên STOMP")
    void testCheckOutPunch_BroadcastsCheckOutEvent() throws Exception {
        BlockingQueue<String> liveAttendanceQueue = subscribe(StompEventBroadcaster.TOPIC_LIVE_ATTENDANCE);

        OffsetDateTime morningPunch = OffsetDateTime.parse("2026-10-13T08:00:00+07:00");
        KioskPunchRequest checkInRequest = new KioskPunchRequest(
                sampleEmployee.getId(),
                morningPunch,
                "VERIFICATION_FACE",
                BigDecimal.valueOf(0.95));

        HttpResponse<String> checkInResp = httpClient.send(
                buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, checkInRequest),
                HttpResponse.BodyHandlers.ofString());
        assertThat(checkInResp.statusCode()).isEqualTo(200);
        assertThat(awaitNextFrame(liveAttendanceQueue)).isNotNull();

        cooldownManager.clearCooldown(sampleEmployee.getId(), morningPunch.toLocalDate());

        OffsetDateTime afternoonPunch = OffsetDateTime.parse("2026-10-13T17:05:00+07:00");
        KioskPunchRequest checkOutRequest = new KioskPunchRequest(
                sampleEmployee.getId(),
                afternoonPunch,
                "VERIFICATION_PIN",
                null);

        HttpResponse<String> checkOutResponse = httpClient.send(
                buildPunchRequest(activeKiosk.getId(), KIOSK_SECRET_PLAINTEXT, checkOutRequest),
                HttpResponse.BodyHandlers.ofString());

        assertThat(checkOutResponse.statusCode()).isEqualTo(200);
        assertThat(checkOutResponse.body())
                .contains("\"punchType\":\"CHECK_OUT\"")
                .contains("\"status\":\"ON_TIME\"");

        String checkOutStomp = awaitNextFrame(liveAttendanceQueue);
        assertThat(checkOutStomp)
                .contains("\"eventType\":\"ATTENDANCE_PUNCHED\"")
                .contains("\"punchType\":\"CHECK_OUT\"")
                .contains("\"status\":\"ON_TIME\"");
    }

    private HttpRequest buildPunchRequest(String kioskId, String kioskSecret, KioskPunchRequest body)
            throws Exception {
        return HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/punch"))
                .header("Content-Type", "application/json")
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();
    }

    private String awaitNextFrame(BlockingQueue<String> queue) {
        Awaitility.await()
                .atMost(STOMP_AWAIT_TIMEOUT_MS, TimeUnit.MILLISECONDS)
                .until(() -> queue.peek() != null);
        return queue.poll();
    }

    private BlockingQueue<String> subscribe(String destination) {
        BlockingQueue<String> received = new LinkedBlockingQueue<>();
        stompSession.subscribe(destination, new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                received.add((String) payload);
            }
        });
        return received;
    }

    private static final class JsonBodyMessageConverter extends AbstractMessageConverter {

        private JsonBodyMessageConverter() {
            super(new MimeType("application", "json"));
        }

        @Override
        protected boolean supports(Class<?> clazz) {
            return String.class == clazz;
        }

        @Override
        protected Object convertFromInternal(Message<?> message, Class<?> targetClass, Object conversionHint) {
            return new String((byte[]) message.getPayload(), StandardCharsets.UTF_8);
        }
    }
}
