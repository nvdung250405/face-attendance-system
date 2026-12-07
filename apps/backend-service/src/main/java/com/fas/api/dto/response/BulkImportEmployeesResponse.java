package com.fas.api.dto.response;

import java.time.OffsetDateTime;

/**
 * Phản hồi nhập hàng loạt hồ sơ nhân sự ({@code POST /api/v1/admin/employees/import} - FR-22, ADR-0008).
 *
 * @param importedCount tổng số hồ sơ nhân sự đã được nhập thành công
 * @param fileName      tên tệp gốc đã tải lên
 * @param importedAt    mốc thời gian hoàn tất giao dịch nhập
 */
public record BulkImportEmployeesResponse(
        int importedCount,
        String fileName,
        OffsetDateTime importedAt
) {
}
