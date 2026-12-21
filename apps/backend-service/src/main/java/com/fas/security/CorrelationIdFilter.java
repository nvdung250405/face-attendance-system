package com.fas.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;

/**
 * Servlet filter extracting or generating a request correlation ID, storing it in SLF4J MDC
 * under {@value #MDC_KEY}, echoing it on the {@value #HEADER_CORRELATION_ID} response header,
 * and clearing MDC in {@code finally}.
 */
@Component
public class CorrelationIdFilter extends OncePerRequestFilter {

    public static final String HEADER_CORRELATION_ID = "X-Correlation-Id";
    public static final String HEADER_REQUEST_ID = "X-Request-Id";
    public static final String MDC_KEY = "correlationId";
    private static final int MAX_CORRELATION_ID_LENGTH = 128;

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        String correlationId = resolveCorrelationId(request);
        MDC.put(MDC_KEY, correlationId);
        response.setHeader(HEADER_CORRELATION_ID, correlationId);
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove(MDC_KEY);
        }
    }

    private String resolveCorrelationId(HttpServletRequest request) {
        String candidate = request.getHeader(HEADER_CORRELATION_ID);
        if (!StringUtils.hasText(candidate)) {
            candidate = request.getHeader(HEADER_REQUEST_ID);
        }
        String sanitized = sanitize(candidate);
        return StringUtils.hasText(sanitized) ? sanitized : UUID.randomUUID().toString();
    }

    private String sanitize(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        String cleaned = value.replace("\r", "").replace("\n", "").trim();
        if (cleaned.length() > MAX_CORRELATION_ID_LENGTH) {
            return cleaned.substring(0, MAX_CORRELATION_ID_LENGTH);
        }
        return cleaned;
    }
}
