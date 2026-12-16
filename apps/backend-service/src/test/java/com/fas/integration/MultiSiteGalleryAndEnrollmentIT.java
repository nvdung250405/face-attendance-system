package com.fas.integration;

import com.fas.api.dto.request.ConsentRequest;
import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.KioskEnrollFaceRequest;
import com.fas.api.dto.request.KioskVerifyOtpRequest;
import com.fas.api.dto.request.LoginRequest;
import com.fas.api.dto.request.PoseTemplateDto;
import com.fas.api.dto.request.RegisterKioskRequest;
import com.fas.api.dto.site.SiteRequest;
import com.fas.data.entity.BiometricTemplate;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.EnrollmentPurpose;
import com.fas.data.enums.Role;
import com.fas.data.repository.BiometricTemplateRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHeaders;
import org.springframework.messaging.converter.MessageConverter;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * ATDD suite verifying multi-site gallery partitioning ({@code user_allowed_sites}),
 * consent -> OTP -> atomic {@code RE_ENROLL} vector replacement, and real STOMP
 * WebSocket authorization + {@code /user/queue/enrollment} delivery without leaking OTPs or vectors.
 */
class MultiSiteGalleryAndEnrollmentIT extends AbstractPostgresIT {

    private static final String RAW_PASSWORD = "Password@123";

    @LocalServerPort
    private int port;

    @Autowired
    private SiteRepository siteRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private BiometricTemplateRepository biometricTemplateRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().findAndRegisterModules();
    private final List<WebSocketStompClient> activeStompClients = new ArrayList<>();

    @AfterEach
    void stopStompClients() {
        for (WebSocketStompClient client : activeStompClients) {
            client.stop();
        }
        activeStompClients.clear();
    }

    @Test
    void multiSiteGalleryIsolationAndAtomicReEnrollAndStompDelivery() throws Exception {
        Site hqSite = siteRepository.findBySiteCode("SITE-HQ").orElseThrow();
        User admin = createAdmin("ADM-MS-01", "admin.ms@fas.com", hqSite);
        String adminJwt = login(admin.getEmployeeCode());

        // Create second site SITE-HCM
        HttpResponse<String> hcmSiteResp = postJson("/api/v1/admin/sites",
                new SiteRequest("SITE-HCM", "Ho Chi Minh Branch", "Asia/Ho_Chi_Minh", true),
                adminJwt);
        assertThat(hcmSiteResp.statusCode()).isEqualTo(201);
        long hcmSiteId = objectMapper.readTree(hcmSiteResp.body()).get("id").asLong();

        // Provision kiosks at SITE-HQ and SITE-HCM
        String hqKioskId = "KSK-HQ-MS01";
        String hqKioskSecret = registerKiosk(hqKioskId, hqSite.getId(), adminJwt);
        String hcmKioskId = "KSK-HCM-MS01";
        String hcmKioskSecret = registerKiosk(hcmKioskId, hcmSiteId, adminJwt);

        // Create EMP-HQ (SITE-HQ only) and EMP-MULTI (SITE-HQ primary + SITE-HCM allowed)
        long empHqId = createEmployee("EMP-HQ-01", "emp.hq@fas.com",
                hqSite.getId(), List.of(), adminJwt);
        long empMultiId = createEmployee("EMP-MULTI-01", "emp.multi@fas.com",
                hqSite.getId(), List.of(hcmSiteId), adminJwt);

        String empHqJwt = login("EMP-HQ-01");
        String empMultiJwt = login("EMP-MULTI-01");

        // Initial enroll EMP-HQ
        enroll3Poses(empHqJwt, hqKioskId, hqKioskSecret, EnrollmentPurpose.INITIAL_ENROLL, 0);

        // Initial enroll EMP-MULTI
        enroll3Poses(empMultiJwt, hqKioskId, hqKioskSecret, EnrollmentPurpose.INITIAL_ENROLL, 1);
        List<Long> initialTemplateIds = biometricTemplateRepository.findByUserId(empMultiId).stream()
                .map(BiometricTemplate::getId)
                .toList();
        assertThat(initialTemplateIds).hasSize(3);

        // Subscribe EMP-MULTI to /user/queue/enrollment via real STOMP before RE_ENROLL
        BlockingQueue<String> enrollmentFrames = new LinkedBlockingQueue<>();
        StompSession empStomp = connectUserStomp(empMultiJwt, new BlockingQueueErrorHandler());
        empStomp.subscribe("/user/queue/enrollment", new StringFrameHandler(enrollmentFrames));

        // RE_ENROLL EMP-MULTI -> atomically hard-deletes old vectors & replaces with new encrypted ones
        String reEnrollOtp = enroll3Poses(
                empMultiJwt, hqKioskId, hqKioskSecret, EnrollmentPurpose.RE_ENROLL, 2);

        List<BiometricTemplate> replacedTemplates = biometricTemplateRepository.findByUserId(empMultiId);
        assertThat(replacedTemplates).hasSize(3);
        assertThat(replacedTemplates)
                .extracting(BiometricTemplate::getId)
                .doesNotContainAnyElementsOf(initialTemplateIds);
        assertThat(replacedTemplates)
                .allSatisfy(t -> assertThat(t.getEncryptedVector()).isNotEmpty());

        // Verify /user/queue/enrollment received EnrollmentCompletedEvent without plaintext OTP or vectors
        await().atMost(Duration.ofSeconds(5)).until(() -> !enrollmentFrames.isEmpty());
        String eventPayload = enrollmentFrames.poll();
        assertThat(eventPayload)
                .contains("ENROLLMENT_SUCCESS")
                .contains("RE_ENROLL")
                .contains("EMP-MULTI-01")
                .doesNotContain(reEnrollOtp)
                .doesNotContain("vector512")
                .doesNotContain("encryptedVector");
        empStomp.disconnect();

        // Gallery isolation: HQ kiosk sees EMP-HQ and EMP-MULTI; HCM kiosk sees ONLY EMP-MULTI
        JsonNode hqGallery = getKioskGallery(hqKioskId, hqKioskSecret);
        List<String> hqCodes = extractEmployeeCodes(hqGallery);
        assertThat(hqCodes).contains("EMP-HQ-01", "EMP-MULTI-01");

        JsonNode hcmGallery = getKioskGallery(hcmKioskId, hcmKioskSecret);
        List<String> hcmCodes = extractEmployeeCodes(hcmGallery);
        assertThat(hcmCodes).contains("EMP-MULTI-01").doesNotContain("EMP-HQ-01");

        // STOMP authorization: HQ kiosk subscribing to HCM gallery topic -> ERROR frame
        BlockingQueue<String> wrongSiteErrors = new LinkedBlockingQueue<>();
        StompSession hqKioskStomp = connectKioskStomp(hqKioskId, hqKioskSecret,
                new ErrorCapturingSessionHandler(wrongSiteErrors));
        hqKioskStomp.subscribe("/topic/kiosk-gallery/" + hcmSiteId,
                new StringFrameHandler(new LinkedBlockingQueue<>()));
        await().atMost(Duration.ofSeconds(5)).until(() -> !wrongSiteErrors.isEmpty());
        assertThat(wrongSiteErrors.poll()).isNotBlank();

        // STOMP authorization: non-kiosk role (EMPLOYEE) subscribing to /topic/kiosk-gallery/{siteId} -> ERROR frame
        BlockingQueue<String> nonKioskErrors = new LinkedBlockingQueue<>();
        StompSession nonKioskStomp = connectUserStomp(empHqJwt,
                new ErrorCapturingSessionHandler(nonKioskErrors));
        nonKioskStomp.subscribe("/topic/kiosk-gallery/" + hqSite.getId(),
                new StringFrameHandler(new LinkedBlockingQueue<>()));
        await().atMost(Duration.ofSeconds(5)).until(() -> !nonKioskErrors.isEmpty());
        assertThat(nonKioskErrors.poll()).isNotBlank();
    }

    private String registerKiosk(String kioskId, Long siteId, String adminJwt) throws Exception {
        HttpResponse<String> resp = postJson("/api/v1/admin/kiosks",
                new RegisterKioskRequest(kioskId, siteId, "Gate " + kioskId, 24),
                adminJwt);
        assertThat(resp.statusCode()).isEqualTo(201);
        return objectMapper.readTree(resp.body()).get("kioskSecret").asText();
    }

    private long createEmployee(
            String code, String email, Long siteId, List<Long> allowedSiteIds, String adminJwt)
            throws Exception {
        HttpResponse<String> resp = postJson("/api/v1/admin/employees",
                new CreateEmployeeRequest(
                        code, "Name " + code, email, siteId, allowedSiteIds, null),
                adminJwt);
        assertThat(resp.statusCode()).isEqualTo(201);
        long id = objectMapper.readTree(resp.body()).get("id").asLong();
        User created = userRepository.findById(id).orElseThrow();
        created.setPasswordHash(passwordEncoder.encode(RAW_PASSWORD));
        userRepository.saveAndFlush(created);
        return id;
    }

    private String enroll3Poses(
            String empJwt,
            String kioskId,
            String kioskSecret,
            EnrollmentPurpose purpose,
            int basisIndex) throws Exception {
        HttpResponse<String> consentResp = postJson("/api/v1/employee/consent",
                new ConsentRequest("v2.0", purpose, true),
                empJwt);
        assertThat(consentResp.statusCode()).isEqualTo(201);
        String otp = objectMapper.readTree(consentResp.body()).get("otp").asText();

        HttpResponse<String> verifyResp = postKioskJson("/api/v1/kiosk/verify-otp",
                new KioskVerifyOtpRequest(otp), kioskId, kioskSecret);
        assertThat(verifyResp.statusCode()).isEqualTo(200);
        String sessionToken = objectMapper.readTree(verifyResp.body()).get("sessionToken").asText();

        List<Float> unitVec = unitVector(basisIndex);
        List<PoseTemplateDto> templates = List.of(
                new PoseTemplateDto("FRONTAL", unitVec),
                new PoseTemplateDto("LEFT_TILT", unitVec),
                new PoseTemplateDto("RIGHT_TILT", unitVec));

        HttpResponse<String> enrollResp = postKioskJson("/api/v1/kiosk/enroll-face",
                new KioskEnrollFaceRequest(sessionToken, templates),
                kioskId, kioskSecret);
        assertThat(enrollResp.statusCode()).isEqualTo(200);
        return otp;
    }

    private List<Float> unitVector(int activeIndex) {
        List<Float> vec = new ArrayList<>(512);
        for (int i = 0; i < 512; i++) {
            vec.add(i == activeIndex ? 1.0f : 0.0f);
        }
        return vec;
    }

    private JsonNode getKioskGallery(String kioskId, String kioskSecret) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + "/api/v1/kiosk/gallery"))
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .GET()
                .build();
        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body());
    }

    private List<String> extractEmployeeCodes(JsonNode gallery) {
        List<String> codes = new ArrayList<>();
        JsonNode items = gallery.has("templates") ? gallery.get("templates") : gallery.get("items");
        if (items != null && items.isArray()) {
            for (JsonNode item : items) {
                codes.add(item.get("employeeCode").asText());
            }
        }
        return codes;
    }

    private User createAdmin(String code, String email, Site site) {
        return userRepository.saveAndFlush(User.builder()
                .employeeCode(code)
                .fullName("Admin " + code)
                .email(email)
                .passwordHash(passwordEncoder.encode(RAW_PASSWORD))
                .site(site)
                .role(Role.ADMIN)
                .status(EmployeeStatus.ACTIVE)
                .employmentStatus(EmploymentStatus.ACTIVE)
                .tokenVersion(1)
                .build());
    }

    private String login(String identifier) throws Exception {
        HttpResponse<String> resp = postJson("/api/v1/auth/login",
                new LoginRequest(identifier, RAW_PASSWORD), null);
        assertThat(resp.statusCode()).isEqualTo(200);
        return objectMapper.readTree(resp.body()).get("accessToken").asText();
    }

    private HttpResponse<String> postJson(String path, Object body, String bearerToken) throws Exception {
        String json = objectMapper.writeValueAsString(body);
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json));
        if (bearerToken != null) {
            builder.header("Authorization", "Bearer " + bearerToken);
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> postKioskJson(
            String path, Object body, String kioskId, String kioskSecret) throws Exception {
        String json = objectMapper.writeValueAsString(body);
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .header("X-Kiosk-Id", kioskId)
                .header("X-Kiosk-Secret", kioskSecret)
                .POST(HttpRequest.BodyPublishers.ofString(json))
                .build();
        return httpClient.send(req, HttpResponse.BodyHandlers.ofString());
    }

    private StompSession connectUserStomp(String jwt, StompSessionHandlerAdapter handler) throws Exception {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        client.setMessageConverter(new Utf8StringMessageConverter());
        activeStompClients.add(client);

        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + jwt);
        return client.connectAsync(
                        "ws://localhost:" + port + "/ws-attendance",
                        new WebSocketHttpHeaders(),
                        connectHeaders,
                        handler)
                .get(5, TimeUnit.SECONDS);
    }

    private StompSession connectKioskStomp(
            String kioskId, String kioskSecret, StompSessionHandlerAdapter handler) throws Exception {
        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        client.setMessageConverter(new Utf8StringMessageConverter());
        activeStompClients.add(client);

        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("X-Kiosk-Id", kioskId);
        connectHeaders.add("X-Kiosk-Secret", kioskSecret);
        return client.connectAsync(
                        "ws://localhost:" + port + "/ws",
                        new WebSocketHttpHeaders(),
                        connectHeaders,
                        handler)
                .get(5, TimeUnit.SECONDS);
    }

    private static final class StringFrameHandler implements StompFrameHandler {
        private final BlockingQueue<String> queue;

        private StringFrameHandler(BlockingQueue<String> queue) {
            this.queue = queue;
        }

        @Override
        public Type getPayloadType(StompHeaders headers) {
            return String.class;
        }

        @Override
        public void handleFrame(StompHeaders headers, Object payload) {
            if (payload != null) {
                queue.offer(payload.toString());
            }
        }
    }

    private static final class ErrorCapturingSessionHandler extends StompSessionHandlerAdapter {
        private final BlockingQueue<String> errors;

        private ErrorCapturingSessionHandler(BlockingQueue<String> errors) {
            this.errors = errors;
        }

        @Override
        public void handleException(
                StompSession session,
                StompCommand command,
                StompHeaders headers,
                byte[] payload,
                Throwable exception) {
            errors.offer(exception != null ? exception.getMessage() : "stomp-exception");
        }

        @Override
        public void handleTransportError(StompSession session, Throwable exception) {
            errors.offer(exception != null ? exception.getMessage() : "transport-error");
        }
    }

    private static final class BlockingQueueErrorHandler extends StompSessionHandlerAdapter {
    }

    private static final class Utf8StringMessageConverter implements MessageConverter {
        @Override
        public Object fromMessage(Message<?> message, Class<?> targetClass) {
            Object payload = message.getPayload();
            if (payload instanceof byte[] bytes) {
                return new String(bytes, StandardCharsets.UTF_8);
            }
            return payload != null ? payload.toString() : null;
        }

        @Override
        public Message<?> toMessage(Object payload, MessageHeaders headers) {
            return org.springframework.messaging.support.MessageBuilder
                    .createMessage(payload.toString().getBytes(StandardCharsets.UTF_8), headers);
        }
    }
}
