package com.fas.common.error;

import lombok.Getter;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Ngoại lệ nghiệp vụ toàn cục của phân hệ Backend.
 *
 * <p>Mang theo {@link ApiErrorCode}, thông điệp lỗi cụ thể và tùy chọn các trường mở rộng RFC 9457
 * để {@code GlobalExceptionHandler} chuyển đổi thành cấu trúc ProblemDetails với mã lỗi chuẩn hóa.
 */
@Getter
public class ApiException extends RuntimeException {

    private final ApiErrorCode errorCode;
    private final Map<String, Object> extensions;

    public ApiException(ApiErrorCode errorCode) {
        this(errorCode, errorCode.title(), Map.of());
    }

    public ApiException(ApiErrorCode errorCode, String message) {
        this(errorCode, message, Map.of());
    }

    public ApiException(ApiErrorCode errorCode, String message, Throwable cause) {
        super(message, cause);
        this.errorCode = errorCode;
        this.extensions = Map.of();
    }

    public ApiException(ApiErrorCode errorCode, String message, Map<String, Object> extensions) {
        super(message);
        this.errorCode = errorCode;
        this.extensions = (extensions == null || extensions.isEmpty())
                ? Map.of()
                : Collections.unmodifiableMap(new LinkedHashMap<>(extensions));
    }
}
