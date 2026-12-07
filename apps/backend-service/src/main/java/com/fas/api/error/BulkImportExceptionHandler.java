package com.fas.api.error;

import com.fas.api.controller.AdminEmployeeController;
import com.fas.common.util.TimeConstants;
import com.fas.api.dto.response.BulkImportRowError;
import com.fas.common.error.ApiErrorCode;
import com.fas.security.CorrelationIdFilter;
import com.fas.service.BulkImportValidationException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ProblemDetail;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MaxUploadSizeExceededException;

import java.net.URI;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Bộ xử lý ngoại lệ chuyên biệt cho chức năng nhập hàng loạt nhân sự trên {@link AdminEmployeeController}.
 * Trả về RFC 9457 {@link ProblemDetail} với {@code code=VALIDATION_FAILED}, {@code rowErrors[]}
 * và {@code correlationId} từ MDC.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = AdminEmployeeController.class)
public class BulkImportExceptionHandler {

    private static final Logger logger = LoggerFactory.getLogger(BulkImportExceptionHandler.class);

    @ExceptionHandler(BulkImportValidationException.class)
    public ProblemDetail handleBulkImportValidation(
            BulkImportValidationException ex,
            HttpServletRequest request) {
        logger.warn("Kiểm định nhập hàng loạt thất bại tại {}: {} lỗi dòng",
                request.getRequestURI(), ex.getRowErrors().size());
        return buildProblemDetail(ex.getMessage(), ex.getRowErrors(), request);
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ProblemDetail handleMaxUploadSizeExceeded(
            MaxUploadSizeExceededException ex,
            HttpServletRequest request) {
        logger.warn("Tệp tải lên vượt quá dung lượng cho phép tại {}: {}",
                request.getRequestURI(), ex.getMessage());
        List<BulkImportRowError> errors = List.of(
                new BulkImportRowError(1, "file", "Kích thước tệp vượt quá giới hạn tối đa 5 MB"));
        return buildProblemDetail("Tệp tải lên vượt quá dung lượng tối đa 5 MB.", errors, request);
    }

    private ProblemDetail buildProblemDetail(
            String detail,
            List<BulkImportRowError> rowErrors,
            HttpServletRequest request) {
        ApiErrorCode code = ApiErrorCode.VALIDATION_FAILED;
        ProblemDetail problemDetail = ProblemDetail.forStatusAndDetail(code.status(), detail);
        problemDetail.setType(URI.create(code.problemType()));
        problemDetail.setTitle(code.title());
        problemDetail.setInstance(URI.create(request.getRequestURI()));
        problemDetail.setProperty("code", code.name());
        problemDetail.setProperty("message", detail);
        problemDetail.setProperty("timestamp", OffsetDateTime.now(TimeConstants.VIETNAM_ZONE));
        problemDetail.setProperty("rowErrors", rowErrors != null ? rowErrors : List.of());

        String correlationId = MDC.get(CorrelationIdFilter.MDC_KEY);
        if (StringUtils.hasText(correlationId)) {
            problemDetail.setProperty(CorrelationIdFilter.MDC_KEY, correlationId);
        }
        return problemDetail;
    }
}
