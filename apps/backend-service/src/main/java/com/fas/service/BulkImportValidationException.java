package com.fas.service;

import com.fas.api.dto.response.BulkImportRowError;

import java.util.List;

/**
 * Ngoại lệ kiểm định Pha 1 khi nhập hàng loạt nhân sự (FR-22, ADR-0008).
 * Mang đầy đủ danh sách {@code rowErrors[]} để trả về RFC 9457 {@code BulkImportValidationProblem}.
 */
public class BulkImportValidationException extends RuntimeException {

    private static final String DEFAULT_MESSAGE =
            "Tệp nhập hàng loạt chứa dữ liệu không hợp lệ; không có bản ghi nào được lưu.";

    private final List<BulkImportRowError> rowErrors;

    public BulkImportValidationException(List<BulkImportRowError> rowErrors) {
        this(DEFAULT_MESSAGE, rowErrors);
    }

    public BulkImportValidationException(String message, List<BulkImportRowError> rowErrors) {
        super(message != null ? message : DEFAULT_MESSAGE);
        this.rowErrors = rowErrors != null ? List.copyOf(rowErrors) : List.of();
    }

    public List<BulkImportRowError> getRowErrors() {
        return rowErrors;
    }
}
