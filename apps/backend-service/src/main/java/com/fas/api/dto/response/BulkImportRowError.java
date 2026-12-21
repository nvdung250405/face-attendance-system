package com.fas.api.dto.response;

/**
 * Chi tiết lỗi kiểm định theo từng dòng khi nhập hàng loạt nhân sự (FR-22, ADR-0008).
 *
 * @param rowNumber số thứ tự dòng trong tệp (bắt đầu từ 1)
 * @param field     tên cột hoặc trường dữ liệu bị lỗi
 * @param reason    mô tả lý do không hợp lệ
 */
public record BulkImportRowError(
        int rowNumber,
        String field,
        String reason
) {
}
