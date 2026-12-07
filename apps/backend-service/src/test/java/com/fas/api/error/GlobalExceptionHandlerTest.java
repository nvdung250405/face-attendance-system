package com.fas.api.error;

import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.security.CorrelationIdFilter;
import jakarta.validation.ConstraintViolationException;
import jakarta.validation.Valid;
import jakarta.validation.Validation;
import jakarta.validation.constraints.NotBlank;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Isolated standalone MockMvc unit tests for {@link GlobalExceptionHandler}
 * verifying RFC 9457 ProblemDetail contract across error categories.
 */
class GlobalExceptionHandlerTest {

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        MDC.clear();
        mockMvc = MockMvcBuilders.standaloneSetup(new TestErrorController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @RestController
    @RequestMapping("/test-errors")
    static class TestErrorController {

        record ValidatedPayload(@NotBlank(message = "name is required") String name) {
        }

        @GetMapping("/api-exception")
        void throwApiException(@RequestParam String code) {
            ApiErrorCode errorCode = ApiErrorCode.valueOf(code);
            throw new ApiException(errorCode, "Custom business error for " + code);
        }

        @PostMapping("/validation")
        void validatePayload(@Valid @RequestBody ValidatedPayload payload) {
        }

        @GetMapping("/type-mismatch")
        void typeMismatch(@RequestParam Long id) {
        }

        @GetMapping("/missing-header")
        void missingHeader(@RequestHeader("X-Kiosk-Id") String kioskId) {
        }

        @GetMapping("/access-denied")
        void accessDenied() {
            throw new AccessDeniedException("Forbidden resource");
        }

        @GetMapping("/auth-exception")
        void authException() {
            throw new BadCredentialsException("Bad credentials");
        }

        @GetMapping("/data-integrity")
        void dataIntegrity() {
            throw new DataIntegrityViolationException("duplicate key value");
        }

        @GetMapping("/unexpected")
        void unexpected() {
            throw new RuntimeException("sensitive internal stack info");
        }

        @GetMapping("/constraint-violation")
        void constraintViolation() {
            var violations = Validation.buildDefaultValidatorFactory()
                    .getValidator()
                    .validate(new ValidatedPayload(""));
            throw new ConstraintViolationException(violations);
        }
    }

    @Test
    @DisplayName("ApiException maps errorCode status, type, title, detail, code and instance")
    void handleApiException_mapsProblemDetailFields() throws Exception {
        mockMvc.perform(get("/test-errors/api-exception").param("code", "PERIOD_LOCKED"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/period-locked"))
                .andExpect(jsonPath("$.title").value(ApiErrorCode.PERIOD_LOCKED.title()))
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(jsonPath("$.detail").value("Custom business error for PERIOD_LOCKED"))
                .andExpect(jsonPath("$.code").value("PERIOD_LOCKED"))
                .andExpect(jsonPath("$.instance").value("/test-errors/api-exception"))
                .andExpect(jsonPath("$.timestamp").exists());

        mockMvc.perform(get("/test-errors/api-exception").param("code", "SOD_VIOLATION"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/sod-violation"))
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.code").value("SOD_VIOLATION"));

        mockMvc.perform(get("/test-errors/api-exception").param("code", "UNAUTHORIZED"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/unauthorized"))
                .andExpect(jsonPath("$.status").value(401))
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    @Test
    @DisplayName("MethodArgumentNotValidException returns 400 with invalidParams")
    void handleMethodArgumentNotValid_returns400WithInvalidParams() throws Exception {
        mockMvc.perform(post("/test-errors/validation")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/validation-failed"))
                .andExpect(jsonPath("$.title").value(ApiErrorCode.VALIDATION_FAILED.title()))
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.invalidParams[0].field").value("name"))
                .andExpect(jsonPath("$.invalidParams[0].reason").value("name is required"));
    }

    @Test
    @DisplayName("Malformed JSON, type mismatch and missing header return 400 VALIDATION_FAILED")
    void handleBindingAndMalformedErrors_returns400() throws Exception {
        mockMvc.perform(post("/test-errors/validation")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{invalid-json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        mockMvc.perform(get("/test-errors/type-mismatch").param("id", "not-a-number"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.invalidParams[0].field").value("id"));

        mockMvc.perform(get("/test-errors/missing-header"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.invalidParams[0].field").value("X-Kiosk-Id"));
    }

    @Test
    @DisplayName("AccessDeniedException returns 403 ACCESS_DENIED ProblemDetail")
    void handleAccessDenied_returns403() throws Exception {
        mockMvc.perform(get("/test-errors/access-denied"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/access-denied"))
                .andExpect(jsonPath("$.title").value(ApiErrorCode.ACCESS_DENIED.title()))
                .andExpect(jsonPath("$.status").value(403))
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"))
                .andExpect(jsonPath("$.detail").isNotEmpty());
    }

    @Test
    @DisplayName("MethodNotAllowed and UnsupportedMediaType return 405 and 415")
    void handleHttpMethodAndMediaTypeErrors() throws Exception {
        mockMvc.perform(post("/test-errors/access-denied"))
                .andExpect(status().isMethodNotAllowed())
                .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"))
                .andExpect(jsonPath("$.status").value(405));

        mockMvc.perform(post("/test-errors/validation")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("plain text"))
                .andExpect(status().isUnsupportedMediaType())
                .andExpect(jsonPath("$.code").value("UNSUPPORTED_MEDIA_TYPE"))
                .andExpect(jsonPath("$.status").value(415));
    }

    @Test
    @DisplayName("DataIntegrityViolationException returns 409 CONFLICT with DATA_INTEGRITY_VIOLATION")
    void handleDataIntegrityViolation_returns409() throws Exception {
        mockMvc.perform(get("/test-errors/data-integrity"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/data-integrity-violation"))
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(jsonPath("$.code").value("DATA_INTEGRITY_VIOLATION"));
    }

    @Test
    @DisplayName("Generic Exception and unhandled AuthenticationException return 500 without leaking details")
    void handleUnexpectedAndAuthExceptions_returns500Sanitized() throws Exception {
        mockMvc.perform(get("/test-errors/unexpected"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.type").value("https://fas.company.com/errors/internal-server-error"))
                .andExpect(jsonPath("$.title").value(ApiErrorCode.INTERNAL_SERVER_ERROR.title()))
                .andExpect(jsonPath("$.status").value(500))
                .andExpect(jsonPath("$.code").value("INTERNAL_SERVER_ERROR"))
                .andExpect(jsonPath("$.detail").value("Lỗi hệ thống nội bộ."));

        mockMvc.perform(get("/test-errors/auth-exception"))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_SERVER_ERROR"));
    }

    @Test
    @DisplayName("ConstraintViolationException returns 400 VALIDATION_FAILED with invalidParams")
    void handleConstraintViolation_returns400WithInvalidParams() throws Exception {
        mockMvc.perform(get("/test-errors/constraint-violation"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.invalidParams[0].field").value("name"))
                .andExpect(jsonPath("$.invalidParams[0].reason").value("name is required"));
    }

    @Test
    @DisplayName("Attaches correlationId from MDC to ProblemDetail for both ApiException and DataIntegrityViolation")
    void handleExceptions_withMdcCorrelationId_attachesCorrelationIdToProblemDetail() throws Exception {
        MDC.put(CorrelationIdFilter.MDC_KEY, "corr-abc-999");

        mockMvc.perform(get("/test-errors/api-exception").param("code", "PERIOD_LOCKED"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.correlationId").value("corr-abc-999"));

        mockMvc.perform(get("/test-errors/data-integrity"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.correlationId").value("corr-abc-999"));
    }
}
