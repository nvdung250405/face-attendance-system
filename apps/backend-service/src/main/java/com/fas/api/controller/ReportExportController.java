package com.fas.api.controller;

import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.service.ReportExportService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.time.LocalDate;

/**
 * REST Controller Kết xuất Báo cáo Bảng công Định dạng Excel An toàn
 * (APD-BE-019, API-BE-035, FR-BE-008, API-SYS-011, SRS-007, BLD-BE-029, TASK-BE-034).
 *
 * <p>Yêu cầu vai trò: {@code HR_MANAGER} hoặc {@code ADMIN}.</p>
 */
@RestController
@RequestMapping("/api/v1/admin/reports")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class ReportExportController {

    private static final String EXCEL_MIME_TYPE =
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private final ReportExportService reportExportService;

    public ReportExportController(ReportExportService reportExportService) {
        this.reportExportService = reportExportService;
    }

    /**
     * Kết xuất báo cáo bảng công định dạng Excel (.xlsx) an toàn chống Formula Injection
     * (GET /api/v1/admin/reports/export - API-BE-035).
     *
     * @param criteria tiêu chí lọc báo cáo
     * @return tệp nhị phân Excel dạng .xlsx đính kèm trong response
     */
    @GetMapping("/export")
    public ResponseEntity<byte[]> exportAttendanceReport(
            @RequestParam(name = "fromDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fromDate,
            @RequestParam(name = "toDate", required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate toDate,
            @RequestParam(name = "siteId", required = false) Long siteId,
            @RequestParam(name = "departmentId", required = false) Long departmentId,
            @RequestParam(name = "userId", required = false) Long userId) throws IOException {
        AttendanceSearchCriteria criteria = new AttendanceSearchCriteria(
                null, null, fromDate, toDate, null, null, null, siteId, departmentId, userId, null);
        byte[] excelBytes = reportExportService.exportAttendanceReport(criteria);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(EXCEL_MIME_TYPE));
        headers.set(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"attendance_report.xlsx\"");
        headers.setContentLength(excelBytes.length);

        return new ResponseEntity<>(excelBytes, headers, HttpStatus.OK);
    }

    /**
     * Delegates CWE-1236 formula sanitization to {@link ReportExportService#sanitizeFormula(String)}.
     */
    public static String sanitizeFormula(String value) {
        return ReportExportService.sanitizeFormula(value);
    }
}
