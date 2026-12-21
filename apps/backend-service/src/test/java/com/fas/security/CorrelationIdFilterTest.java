package com.fas.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link CorrelationIdFilter}.
 */
class CorrelationIdFilterTest {

    private final CorrelationIdFilter filter = new CorrelationIdFilter();

    @AfterEach
    void tearDown() {
        MDC.clear();
    }

    @Test
    @DisplayName("Uses X-Correlation-Id header, stores in MDC during chain, echoes response header, and clears MDC")
    void doFilter_WithCorrelationIdHeader_UsesProvidedValueAndClearsMdc() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/auth/me");
        request.addHeader(CorrelationIdFilter.HEADER_CORRELATION_ID, "corr-12345");
        request.addHeader(CorrelationIdFilter.HEADER_REQUEST_ID, "req-ignored");
        MockHttpServletResponse response = new MockHttpServletResponse();

        AtomicReference<String> mdcInsideChain = new AtomicReference<>();
        FilterChain chain = (req, res) -> mdcInsideChain.set(MDC.get(CorrelationIdFilter.MDC_KEY));

        filter.doFilter(request, response, chain);

        assertThat(mdcInsideChain.get()).isEqualTo("corr-12345");
        assertThat(response.getHeader(CorrelationIdFilter.HEADER_CORRELATION_ID)).isEqualTo("corr-12345");
        assertThat(MDC.get(CorrelationIdFilter.MDC_KEY)).isNull();
    }

    @Test
    @DisplayName("Falls back to X-Request-Id when X-Correlation-Id is absent")
    void doFilter_WithRequestIdOnly_UsesRequestId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/auth/me");
        request.addHeader(CorrelationIdFilter.HEADER_REQUEST_ID, "req-98765");
        MockHttpServletResponse response = new MockHttpServletResponse();

        AtomicReference<String> mdcInsideChain = new AtomicReference<>();
        filter.doFilter(request, response, (req, res) -> mdcInsideChain.set(MDC.get(CorrelationIdFilter.MDC_KEY)));

        assertThat(mdcInsideChain.get()).isEqualTo("req-98765");
        assertThat(response.getHeader(CorrelationIdFilter.HEADER_CORRELATION_ID)).isEqualTo("req-98765");
        assertThat(MDC.get(CorrelationIdFilter.MDC_KEY)).isNull();
    }

    @Test
    @DisplayName("Generates UUID when neither X-Correlation-Id nor X-Request-Id is present")
    void doFilter_WithoutHeaders_GeneratesUuid() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/actuator/health");
        MockHttpServletResponse response = new MockHttpServletResponse();

        AtomicReference<String> mdcInsideChain = new AtomicReference<>();
        filter.doFilter(request, response, (req, res) -> mdcInsideChain.set(MDC.get(CorrelationIdFilter.MDC_KEY)));

        String generated = mdcInsideChain.get();
        assertThat(generated).isNotBlank();
        assertThat(UUID.fromString(generated)).isNotNull();
        assertThat(response.getHeader(CorrelationIdFilter.HEADER_CORRELATION_ID)).isEqualTo(generated);
        assertThat(MDC.get(CorrelationIdFilter.MDC_KEY)).isNull();
    }

    @Test
    @DisplayName("Clears MDC in finally even when downstream filter chain throws")
    void doFilter_WhenChainThrows_StillClearsMdc() {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/v1/fail");
        request.addHeader(CorrelationIdFilter.HEADER_CORRELATION_ID, "corr-err-1");
        MockHttpServletResponse response = new MockHttpServletResponse();

        FilterChain failingChain = (req, res) -> {
            assertThat(MDC.get(CorrelationIdFilter.MDC_KEY)).isEqualTo("corr-err-1");
            throw new ServletException("boom");
        };

        assertThatThrownBy(() -> filter.doFilter(request, response, failingChain))
                .isInstanceOf(ServletException.class);
        assertThat(MDC.get(CorrelationIdFilter.MDC_KEY)).isNull();
    }
}
