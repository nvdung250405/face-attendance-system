package com.fas.integration;

import com.fas.api.dto.request.KioskEnrollFaceRequest;
import com.fas.data.entity.Kiosk;
import com.fas.data.entity.User;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.KioskRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.jwt.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * PostgreSQL 16 integration tests verifying DTO validation and RFC 9457 / RFC 7807
 * {@code ProblemDetail} contracts against real endpoints without spawning a separate
 * Spring {@code ApplicationContext}.
 */
@DisplayName("Hợp đồng DTO, Validation & ProblemDetails RFC 9457")
class ProblemDetailsContractIT extends AbstractPostgresIT {

    private static final String PUNCH_URL = "/api/v1/kiosk/punch";
    private static final String ENROLL_URL = "/api/v1/kiosk/enroll-face";
    private static final String KIOSK_HEALTH_URL = "/api/v1/kiosk/health";
    private static final String ADMIN_ATTENDANCE_URL = "/api/v1/admin/attendance";
    private static final String EMPLOYEE_CALENDAR_URL = "/api/v1/employee/attendance/calendar";
    private static final String ISO_8601_VN_PATTERN = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?\\+07:00";

    private static final String KIOSK_ID = "KIOSK-CONTRACT-01";
    private static final String KIOSK_SECRET = "contract-secret-123";

    @Autowired
    private WebApplicationContext context;

    @Autowired
    private KioskRepository kioskRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtTokenProvider jwtTokenProvider;

    @Autowired
    private ObjectMapper objectMapper;

    private MockMvc mockMvc;
    private String adminToken;
    private String employeeToken;

    @BeforeEach
    void setUp() {
        this.mockMvc = MockMvcBuilders
                .webAppContextSetup(this.context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .build();

        kioskRepository.save(Kiosk.builder()
                .id(KIOSK_ID)
                .locationName("Contract Gate")
                .isActive(true)
                .secretTokenHash(passwordEncoder.encode(KIOSK_SECRET))
                .build());

        User employee = userRepository.save(User.builder()
                .employeeCode("EMP-CONTRACT-01")
                .fullName("Contract Employee")
                .email("emp.contract@company.vn")
                .passwordHash(passwordEncoder.encode("Pass@1234"))
                .role(Role.EMPLOYEE)
                .status(EmployeeStatus.ACTIVE)
                .build());

        adminToken = jwtTokenProvider.generateToken("admin.contract@company.vn", "ADMIN");
        employeeToken = jwtTokenProvider.generateToken(employee.getEmail(), "EMPLOYEE");
    }

    @Test
    @DisplayName("Request Body vi phạm ràng buộc trả về 400 kèm invalidParams chi tiết từng trường")
    void invalidPunchBodyShouldReturn400WithInvalidParams() throws Exception {
        String payload = """
                {
                  "userId": 0,
                  "captureSource": "PIN_CODE",
                  "similarityScore": 1.5
                }
                """;

        MvcResult result = mockMvc.perform(post(PUNCH_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isBadRequest())
                .andReturn();

        assertThat(result.getResponse().getContentType()).contains("application/problem+json");
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());

        assertThat(body.path("type").asText()).isEqualTo("https://fas.company.com/errors/validation-failed");
        assertThat(body.path("title").asText()).isEqualTo("Dữ liệu không hợp lệ");
        assertThat(body.path("status").asInt()).isEqualTo(400);
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(body.path("message").asText()).isNotBlank();
        assertThat(body.path("instance").asText()).isEqualTo(PUNCH_URL);
        assertThat(body.path("timestamp").asText()).matches(ISO_8601_VN_PATTERN);

        assertThat(invalidParamFields(body))
                .containsExactlyInAnyOrder("userId", "punchTimestamp", "captureSource", "similarityScore");
        assertThat(reasonsFor(body, "userId")).containsExactly("userId phải là số nguyên dương");
        assertThat(reasonsFor(body, "captureSource"))
                .containsExactly("captureSource chỉ chấp nhận KIOSK_FACE, KIOSK_PIN, VERIFICATION_FACE hoặc VERIFICATION_PIN");
    }

    @Test
    @DisplayName("Endpoint hợp lệ trả về dữ liệu trực tiếp không bao bọc ApiResponse")
    void validResponseShouldReturnDirectPayload() throws Exception {
        MvcResult result = mockMvc.perform(get(KIOSK_HEALTH_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());

        assertThat(body.has("success")).isFalse();
        assertThat(body.has("data")).isFalse();
        assertThat(body.path("status").asText()).isEqualTo("UP");
    }

    @Test
    @DisplayName("Request Body sai kiểu dữ liệu trả về 400 ProblemDetails thay vì lỗi hệ thống")
    void malformedRequestBodyShouldReturn400ProblemDetails() throws Exception {
        String payload = """
                {
                  "employeeId": "khong-phai-so",
                  "punchTimestamp": "2026-10-03T08:29:45.120+07:00",
                  "verificationMethod": "VERIFICATION_FACE"
                }
                """;

        MvcResult result = mockMvc.perform(post(PUNCH_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(body.path("instance").asText()).isEqualTo(PUNCH_URL);
    }

    @Test
    @DisplayName("Vector sai kích thước bị từ chối kèm chi tiết trường vectors")
    void enrollFaceWithWrongVectorDimensionShouldReturn400() throws Exception {
        String payload = enrollFacePayload(vectorOf(10, unitVectorComponent()));

        MvcResult result = mockMvc.perform(post(ENROLL_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(invalidParamFields(body)).contains("vectors[0].vector");
        assertThat(reasonsFor(body, "vectors[0].vector")).contains("vector phải có đúng 512 phần tử");
    }

    @Test
    @DisplayName("Vector 512D chưa chuẩn hóa L2 bị từ chối kèm chi tiết trường vectors")
    void enrollFaceWithNonNormalizedVectorShouldReturn400() throws Exception {
        String payload = enrollFacePayload(vectorOf(512, 0.1f));

        MvcResult result = mockMvc.perform(post(ENROLL_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(reasonsFor(body, "vectors[0].vector")).contains("Vector 512D phải được chuẩn hóa L2 = 1.0 ± 1e-4");
    }

    @Test
    @DisplayName("Vector 512D chuẩn hóa L2 vượt qua tầng @Valid (không trả về VALIDATION_FAILED)")
    void enrollFaceWithNormalizedVectorShouldPassValidation() throws Exception {
        String payload = enrollFacePayload(vectorOf(512, unitVectorComponent()));

        MvcResult result = mockMvc.perform(post(ENROLL_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isNotEqualTo("VALIDATION_FAILED");
    }

    @Test
    @DisplayName("Tham số truy vấn vi phạm ràng buộc trả về 400 kèm invalidParams")
    void invalidQueryCriteriaShouldReturn400WithInvalidParams() throws Exception {
        MvcResult result = mockMvc.perform(get(ADMIN_ATTENDANCE_URL)
                        .header("Authorization", "Bearer " + adminToken)
                        .param("page", "-1")
                        .param("size", "500"))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(body.path("instance").asText()).isEqualTo(ADMIN_ATTENDANCE_URL);
        assertThat(invalidParamFields(body)).contains("page", "size");
    }

    @Test
    @DisplayName("Tham số truy vấn sai kiểu dữ liệu trả về 400 kèm tên tham số vi phạm")
    void malformedQueryParameterShouldReturn400WithInvalidParams() throws Exception {
        MvcResult result = mockMvc.perform(get(ADMIN_ATTENDANCE_URL)
                        .header("Authorization", "Bearer " + adminToken)
                        .param("page", "khong-phai-so"))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(invalidParamFields(body)).contains("page");
    }

    @Test
    @DisplayName("Truy cập vượt quyền trả về 403 ProblemDetails với mã ACCESS_DENIED")
    void accessDeniedShouldReturn403ProblemDetails() throws Exception {
        MvcResult result = mockMvc.perform(get(ADMIN_ATTENDANCE_URL)
                        .header("Authorization", "Bearer " + employeeToken))
                .andExpect(status().isForbidden())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("ACCESS_DENIED");
        assertThat(body.path("title").asText()).isEqualTo("Không đủ quyền");
        assertThat(body.path("status").asInt()).isEqualTo(403);
        assertThat(body.has("invalidParams")).isFalse();
    }

    @Test
    @DisplayName("Thiếu tham số bắt buộc trả về 400 kèm tên tham số và lý do tiếng Việt")
    void missingRequiredParameterShouldReturn400WithLocalizedReason() throws Exception {
        MvcResult result = mockMvc.perform(get(EMPLOYEE_CALENDAR_URL)
                        .header("Authorization", "Bearer " + employeeToken)
                        .param("year", "2026"))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(invalidParamFields(body)).contains("month");
        assertThat(reasonsFor(body, "month")).containsExactly("Thiếu tham số bắt buộc 'month'");
    }

    @Test
    @DisplayName("Tham số @Validated vi phạm ràng buộc trả về 400 VALIDATION_FAILED với invalidParams")
    void constrainedRequestParameterShouldReturn400WithInvalidParams() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/v1/employee/attendance/calendar")
                        .header("Authorization", "Bearer " + employeeToken)
                        .param("year", "2026")
                        .param("month", "13"))
                .andExpect(status().isBadRequest())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(body.path("status").asInt()).isEqualTo(400);
        assertThat(invalidParamFields(body)).contains("month");
    }

    @Test
    @DisplayName("Tài nguyên không tồn tại giữ đúng HTTP 404 ProblemDetails thay vì bị chuyển thành lỗi 500")
    void unknownResourceShouldReturn404ProblemDetails() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/v1/admin/khong-ton-tai")
                        .header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isNotFound())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("RESOURCE_NOT_FOUND");
        assertThat(body.path("status").asInt()).isEqualTo(404);
        assertThat(body.path("instance").asText()).isEqualTo("/api/v1/admin/khong-ton-tai");
    }

    @Test
    @DisplayName("Phương thức HTTP không được hỗ trợ giữ đúng HTTP 405 ProblemDetails")
    void unsupportedMethodShouldReturn405ProblemDetails() throws Exception {
        MvcResult result = mockMvc.perform(post(KIOSK_HEALTH_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET))
                .andExpect(status().isMethodNotAllowed())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("METHOD_NOT_ALLOWED");
        assertThat(body.path("status").asInt()).isEqualTo(405);
    }

    @Test
    @DisplayName("Định dạng nội dung không được hỗ trợ giữ đúng HTTP 415 ProblemDetails")
    void unsupportedMediaTypeShouldReturn415ProblemDetails() throws Exception {
        MvcResult result = mockMvc.perform(post(PUNCH_URL)
                        .header("X-Kiosk-Id", KIOSK_ID)
                        .header("X-Kiosk-Secret", KIOSK_SECRET)
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("employeeId=1042"))
                .andExpect(status().isUnsupportedMediaType())
                .andReturn();

        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        assertThat(body.path("code").asText()).isEqualTo("UNSUPPORTED_MEDIA_TYPE");
        assertThat(body.path("status").asInt()).isEqualTo(415);
    }

    private Set<String> invalidParamFields(JsonNode body) {
        Set<String> fields = new HashSet<>();
        body.path("invalidParams").forEach(node -> fields.add(node.path("field").asText()));
        return fields;
    }

    private List<String> reasonsFor(JsonNode body, String field) {
        List<String> reasons = new ArrayList<>();
        body.path("invalidParams").forEach(node -> {
            if (field.equals(node.path("field").asText())) {
                reasons.add(node.path("reason").asText());
            }
        });
        return reasons;
    }

    private String enrollFacePayload(List<Float> vector512) throws Exception {
        return objectMapper.writeValueAsString(new com.fas.api.dto.request.KioskEnrollFaceRequest(
                "tmp_sess_9a8b7c6d5e4f3a2b1c0d",
                List.of(
                        new com.fas.api.dto.request.PoseTemplateDto("FRONTAL", vector512),
                        new com.fas.api.dto.request.PoseTemplateDto("LEFT_TILT", vector512),
                        new com.fas.api.dto.request.PoseTemplateDto("RIGHT_TILT", vector512))));
    }

    private List<Float> vectorOf(int dimension, float component) {
        List<Float> vector = new ArrayList<>(dimension);
        for (int index = 0; index < dimension; index++) {
            vector.add(component);
        }
        return vector;
    }

    private float unitVectorComponent() {
        return (float) (1.0 / Math.sqrt(512));
    }
}
