package com.fas.service;

import com.fas.api.dto.request.AttendanceSearchCriteria;
import com.fas.api.dto.response.AttendanceLogItem;
import com.fas.data.entity.Site;
import com.fas.data.repository.SiteRepository;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Service generating Excel attendance reports with CWE-1236 formula-injection sanitization
 * and a 5,000-row export cap.
 */
@Service
public class ReportExportService {

    public static final int MAX_EXPORT_LIMIT = 5000;
    private static final DateTimeFormatter ISO_FORMATTER = DateTimeFormatter.ISO_OFFSET_DATE_TIME;

    private final AttendanceService attendanceService;
    private final SiteRepository siteRepository;

    @Autowired
    public ReportExportService(
            AttendanceService attendanceService,
            @Autowired(required = false) SiteRepository siteRepository) {
        this.attendanceService = attendanceService;
        this.siteRepository = siteRepository;
    }

    public ReportExportService(AttendanceService attendanceService) {
        this(attendanceService, null);
    }

    /**
     * Queries attendance logs (capped at 5,000 rows) and generates an {@code .xlsx} workbook.
     */
    public byte[] exportAttendanceReport(AttendanceSearchCriteria criteria) throws IOException {
        List<AttendanceLogItem> records = attendanceService.queryAttendanceLogs(
                criteria,
                PageRequest.of(0, MAX_EXPORT_LIMIT, Sort.by(Sort.Direction.DESC, "punchTimestamp"))
        ).content();

        return generateExcelReport(records);
    }

    /**
     * Builds an Excel workbook from attendance items with Site and captureSource columns.
     */
    public byte[] generateExcelReport(List<AttendanceLogItem> records) throws IOException {
        Map<Long, String> siteLabels = resolveSiteLabels(records);

        try (Workbook workbook = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {

            Sheet sheet = workbook.createSheet("Bang_Cham_Cong");

            Font headerFont = workbook.createFont();
            headerFont.setBold(true);
            CellStyle headerCellStyle = workbook.createCellStyle();
            headerCellStyle.setFont(headerFont);

            String[] headers = {
                    "STT", "Mã nhân viên", "Họ và tên", "Phòng ban",
                    "Thời gian điểm danh", "Loại điểm danh", "Trạng thái",
                    "Đi muộn (phút)", "Tăng ca (phút)", "Trạm Kiosk",
                    "Cơ sở (Site)", "Nguồn ghi nhận"
            };

            Row headerRow = sheet.createRow(0);
            for (int i = 0; i < headers.length; i++) {
                Cell cell = headerRow.createCell(i);
                cell.setCellValue(headers[i]);
                cell.setCellStyle(headerCellStyle);
            }

            int rowIdx = 1;
            for (AttendanceLogItem item : records) {
                Row row = sheet.createRow(rowIdx++);

                row.createCell(0).setCellValue(rowIdx - 1);
                row.createCell(1).setCellValue(sanitizeFormula(item.employeeCode()));
                row.createCell(2).setCellValue(sanitizeFormula(item.fullName()));
                row.createCell(3).setCellValue(sanitizeFormula(item.department()));
                row.createCell(4).setCellValue(
                        item.punchTimestamp() != null ? ISO_FORMATTER.format(item.punchTimestamp()) : "");
                row.createCell(5).setCellValue(item.punchType() != null ? item.punchType().name() : "");
                row.createCell(6).setCellValue(item.status() != null ? item.status().name() : "");
                row.createCell(7).setCellValue(item.lateMinutes());
                row.createCell(8).setCellValue(item.overtimeMinutes());
                row.createCell(9).setCellValue(sanitizeFormula(item.kioskId()));
                row.createCell(10).setCellValue(sanitizeFormula(formatSite(item.siteId(), siteLabels)));
                row.createCell(11).setCellValue(formatCaptureSource(item));
            }

            for (int i = 0; i < headers.length; i++) {
                sheet.autoSizeColumn(i);
            }

            workbook.write(out);
            return out.toByteArray();
        }
    }

    /**
     * Neutralizes Excel formula injection (CWE-1236) by prefixing dangerous leading characters with {@code '}.
     */
    public static String sanitizeFormula(String value) {
        if (value == null) {
            return "";
        }
        if (value.startsWith("=") || value.startsWith("+") || value.startsWith("-")
                || value.startsWith("@") || value.startsWith("\t") || value.startsWith("\r")) {
            return "'" + value;
        }
        return value;
    }

    private Map<Long, String> resolveSiteLabels(List<AttendanceLogItem> records) {
        Map<Long, String> labels = new HashMap<>();
        if (siteRepository == null || records == null || records.isEmpty()) {
            return labels;
        }
        Set<Long> siteIds = records.stream()
                .map(AttendanceLogItem::siteId)
                .filter(Objects::nonNull)
                .collect(Collectors.toSet());
        if (siteIds.isEmpty()) {
            return labels;
        }
        for (Site site : siteRepository.findAllById(siteIds)) {
            if (site != null && site.getId() != null) {
                String label = site.getSiteCode() != null && !site.getSiteCode().isBlank()
                        ? site.getSiteCode()
                        : (site.getSiteName() != null ? site.getSiteName() : String.valueOf(site.getId()));
                labels.put(site.getId(), label);
            }
        }
        return labels;
    }

    private static String formatSite(Long siteId, Map<Long, String> siteLabels) {
        if (siteId == null) {
            return "";
        }
        return siteLabels.getOrDefault(siteId, String.valueOf(siteId));
    }

    private static String formatCaptureSource(AttendanceLogItem item) {
        if (item.captureSource() != null) {
            return item.captureSource().name();
        }
        if (item.verificationMethod() != null) {
            return item.verificationMethod().name();
        }
        return "";
    }
}
