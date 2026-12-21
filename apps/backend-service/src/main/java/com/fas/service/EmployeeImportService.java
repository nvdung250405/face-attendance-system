package com.fas.service;

import com.fas.common.util.TimeConstants;
import com.fas.api.dto.response.BulkImportEmployeesResponse;
import com.fas.api.dto.response.BulkImportRowError;
import com.fas.common.error.ApiErrorCode;
import com.fas.common.error.ApiException;
import com.fas.data.entity.Department;
import com.fas.data.entity.Site;
import com.fas.data.entity.User;
import com.fas.data.enums.BiometricStatus;
import com.fas.data.enums.EmployeeStatus;
import com.fas.data.enums.EmploymentStatus;
import com.fas.data.enums.Role;
import com.fas.data.repository.DepartmentRepository;
import com.fas.data.repository.SiteRepository;
import com.fas.data.repository.UserRepository;
import com.fas.security.CurrentUserService;
import com.fas.service.audit.AuditService;
import lombok.extern.slf4j.Slf4j;
import org.apache.poi.openxml4j.util.ZipSecureFile;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Dịch vụ nhập hàng loạt hồ sơ nhân sự 2 pha all-or-nothing và tải tệp mẫu (.xlsx / .csv)
 * (PR-17, FR-22, ADR-0008).
 *
 * <p>Pha 1 (ngoài giao dịch DB): đọc tệp an toàn chống zip-bomb/XXE, kiểm định toàn bộ cấu trúc,
 * trùng lặp nội bộ và CSDL, mã {@code Site}/{@code Department} và ranh giới SoD của {@code HR_MANAGER}.
 * Nếu có bất kỳ lỗi nào thì ném {@link BulkImportValidationException} (0 bản ghi được lưu).
 *
 * <p>Pha 2 (1 giao dịch ACID): chèn toàn bộ nhân sự hợp lệ với {@code password_hash = NULL},
 * trạng thái {@code ACTIVE}/{@code NOT_CONSENTED}, gán {@code site}, {@code department},
 * {@code user_allowed_sites} và ghi {@code AuditLog} ({@code BULK_IMPORT_EMPLOYEES}).
 */
@Slf4j
@Service
public class EmployeeImportService {

    public static final long MAX_FILE_SIZE_BYTES = 5L * 1024 * 1024;
    public static final int MAX_DATA_ROWS = 1000;

    public static final List<String> TEMPLATE_HEADERS = List.of(
            "employeeCode", "fullName", "email", "siteCode", "departmentCode", "role");

    private static final List<String> REQUIRED_HEADERS = List.of(
            "employeeCode", "fullName", "email", "siteCode");

    private static final List<String> SAMPLE_ROW = List.of(
            "NV-0001", "Nguyen Van A", "nguyenvana@company.com", "SITE-HQ", "DEPT-ENG", "EMPLOYEE");

    private static final Pattern EMPLOYEE_CODE_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,32}$");
    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9._%+\\-]+@[A-Za-z0-9.\\-]+\\.[A-Za-z]{2,}$");
    private static final double MIN_INFLATE_RATIO = 0.01d;
    private static final long MAX_UNZIPPED_ENTRY_BYTES = 25L * 1024 * 1024;

    private final UserRepository userRepository;
    private final SiteRepository siteRepository;
    private final DepartmentRepository departmentRepository;
    private final CurrentUserService currentUserService;
    private final AuditService auditService;
    private final TransactionTemplate transactionTemplate;
    private final Clock clock;

    @Autowired
    public EmployeeImportService(
            UserRepository userRepository,
            SiteRepository siteRepository,
            DepartmentRepository departmentRepository,
            CurrentUserService currentUserService,
            AuditService auditService,
            PlatformTransactionManager transactionManager) {
        this(userRepository, siteRepository, departmentRepository, currentUserService, auditService,
                transactionManager != null ? new TransactionTemplate(transactionManager) : null,
                Clock.systemDefaultZone());
    }

    public EmployeeImportService(
            UserRepository userRepository,
            SiteRepository siteRepository,
            DepartmentRepository departmentRepository,
            CurrentUserService currentUserService,
            AuditService auditService,
            TransactionTemplate transactionTemplate,
            Clock clock) {
        this.userRepository = userRepository;
        this.siteRepository = siteRepository;
        this.departmentRepository = departmentRepository;
        this.currentUserService = currentUserService;
        this.auditService = auditService;
        this.transactionTemplate = transactionTemplate;
        this.clock = clock != null ? clock : Clock.systemDefaultZone();
    }

    /**
     * Nhập hàng loạt nhân sự từ tệp {@code .xlsx} hoặc {@code .csv} theo quy trình 2 pha all-or-nothing.
     */
    public BulkImportEmployeesResponse importEmployees(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(1, "file", "Tệp tải lên không được để trống")));
        }

        if (file.getSize() > MAX_FILE_SIZE_BYTES) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(1, "file", "Kích thước tệp vượt quá giới hạn tối đa 5 MB")));
        }

        String originalFilename = StringUtils.hasText(file.getOriginalFilename())
                ? file.getOriginalFilename().trim()
                : "employees.csv";
        String lowerName = originalFilename.toLowerCase(Locale.ROOT);
        boolean isXlsx = lowerName.endsWith(".xlsx");
        boolean isCsv = lowerName.endsWith(".csv");
        if (!isXlsx && !isCsv) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(1, "file", "Chỉ hỗ trợ định dạng tệp .xlsx hoặc .csv")));
        }

        // Pha 1: Phân tích cú pháp & kiểm định toàn bộ ngoài giao dịch ghi DB
        List<RawRow> rawRows = parseFile(file, isXlsx);
        if (rawRows.isEmpty()) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(1, "file", "Tệp không có dòng tiêu đề hoặc không có dữ liệu")));
        }

        Map<String, Integer> headerIndex = parseAndValidateHeaders(rawRows.get(0));
        List<RawRow> dataRows = new ArrayList<>();
        for (int i = 1; i < rawRows.size(); i++) {
            RawRow row = rawRows.get(i);
            if (!isBlankRow(row.values())) {
                dataRows.add(row);
            }
        }

        if (dataRows.isEmpty()) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(2, "file", "Tệp không chứa dòng dữ liệu nhân sự nào")));
        }

        if (dataRows.size() > MAX_DATA_ROWS) {
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(MAX_DATA_ROWS + 2, "file",
                            "Số dòng dữ liệu vượt quá giới hạn tối đa " + MAX_DATA_ROWS + " dòng")));
        }

        User actor = resolveCurrentActor();
        boolean actorIsHrManager = actor != null && actor.getRole() == Role.HR_MANAGER;
        boolean isFallbackOverride = actor != null && actor.getRole() == Role.ADMIN;

        Map<String, Site> sitesByCode = loadSitesByCode();
        Map<String, Department> departmentsByCode = loadDepartmentsByCode();

        List<BulkImportRowError> rowErrors = new ArrayList<>();
        List<ValidatedRow> validatedRows = new ArrayList<>(dataRows.size());
        Set<String> seenEmployeeCodes = new HashSet<>();
        Set<String> seenEmails = new HashSet<>();

        for (RawRow rawRow : dataRows) {
            int rowNum = rawRow.rowNumber();
            String employeeCodeRaw = getCell(rawRow.values(), headerIndex, "employeeCode");
            String fullNameRaw = getCell(rawRow.values(), headerIndex, "fullName");
            String emailRaw = getCell(rawRow.values(), headerIndex, "email");
            String siteCodeRaw = getCell(rawRow.values(), headerIndex, "siteCode");
            String departmentCodeRaw = getCell(rawRow.values(), headerIndex, "departmentCode");
            String roleRaw = getCell(rawRow.values(), headerIndex, "role");
            String allowedSiteCodesRaw = getCell(rawRow.values(), headerIndex, "allowedSiteCodes");

            boolean rowValid = true;

            String employeeCode = null;
            if (!StringUtils.hasText(employeeCodeRaw)) {
                rowErrors.add(new BulkImportRowError(rowNum, "employeeCode", "Mã nhân viên là bắt buộc"));
                rowValid = false;
            } else {
                employeeCode = employeeCodeRaw.trim().toUpperCase(Locale.ROOT);
                if (!EMPLOYEE_CODE_PATTERN.matcher(employeeCode).matches()) {
                    rowErrors.add(new BulkImportRowError(rowNum, "employeeCode",
                            "Mã nhân viên chỉ gồm chữ, số, '_', '-' và tối đa 32 ký tự"));
                    rowValid = false;
                } else if (!seenEmployeeCodes.add(employeeCode)) {
                    rowErrors.add(new BulkImportRowError(rowNum, "employeeCode",
                            "Trùng mã nhân viên trong tệp: " + employeeCode));
                    rowValid = false;
                } else if (userRepository.existsByEmployeeCode(employeeCode)) {
                    rowErrors.add(new BulkImportRowError(rowNum, "employeeCode",
                            "Mã nhân viên đã tồn tại trong hệ thống: " + employeeCode));
                    rowValid = false;
                }
            }

            String fullName = null;
            if (!StringUtils.hasText(fullNameRaw)) {
                rowErrors.add(new BulkImportRowError(rowNum, "fullName", "Họ và tên là bắt buộc"));
                rowValid = false;
            } else {
                fullName = fullNameRaw.trim();
                if (fullName.length() > 128) {
                    rowErrors.add(new BulkImportRowError(rowNum, "fullName",
                            "Họ và tên không được vượt quá 128 ký tự"));
                    rowValid = false;
                }
            }

            String email = null;
            if (!StringUtils.hasText(emailRaw)) {
                rowErrors.add(new BulkImportRowError(rowNum, "email", "Email là bắt buộc"));
                rowValid = false;
            } else {
                email = emailRaw.trim().toLowerCase(Locale.ROOT);
                if (email.length() > 128 || !EMAIL_PATTERN.matcher(email).matches()) {
                    rowErrors.add(new BulkImportRowError(rowNum, "email", "Định dạng email không hợp lệ"));
                    rowValid = false;
                } else if (!seenEmails.add(email)) {
                    rowErrors.add(new BulkImportRowError(rowNum, "email",
                            "Trùng email trong tệp: " + email));
                    rowValid = false;
                } else if (userRepository.existsByEmail(email)) {
                    rowErrors.add(new BulkImportRowError(rowNum, "email",
                            "Email đã tồn tại trong hệ thống: " + email));
                    rowValid = false;
                }
            }

            Site site = null;
            if (!StringUtils.hasText(siteCodeRaw)) {
                rowErrors.add(new BulkImportRowError(rowNum, "siteCode", "Mã cơ sở (siteCode) là bắt buộc"));
                rowValid = false;
            } else {
                String normalizedSiteCode = siteCodeRaw.trim().toUpperCase(Locale.ROOT);
                site = sitesByCode.get(normalizedSiteCode);
                if (site == null || Boolean.FALSE.equals(site.getIsActive())) {
                    rowErrors.add(new BulkImportRowError(rowNum, "siteCode",
                            "Mã cơ sở không tồn tại hoặc đã ngừng hoạt động: " + normalizedSiteCode));
                    rowValid = false;
                }
            }

            Department department = null;
            if (StringUtils.hasText(departmentCodeRaw)) {
                String normalizedDeptCode = departmentCodeRaw.trim().toUpperCase(Locale.ROOT);
                department = departmentsByCode.get(normalizedDeptCode);
                if (department == null || Boolean.FALSE.equals(department.getIsActive())) {
                    rowErrors.add(new BulkImportRowError(rowNum, "departmentCode",
                            "Mã phòng ban không tồn tại hoặc đã ngừng hoạt động: " + normalizedDeptCode));
                    rowValid = false;
                } else if (site != null && department.getSite() != null
                        && !department.getSite().getId().equals(site.getId())) {
                    rowErrors.add(new BulkImportRowError(rowNum, "departmentCode",
                            "Phòng ban " + normalizedDeptCode + " không thuộc cơ sở " + site.getSiteCode()));
                    rowValid = false;
                }
            }

            Role role = Role.EMPLOYEE;
            if (StringUtils.hasText(roleRaw)) {
                try {
                    role = Role.valueOf(roleRaw.trim().toUpperCase(Locale.ROOT));
                } catch (IllegalArgumentException ex) {
                    rowErrors.add(new BulkImportRowError(rowNum, "role",
                            "Vai trò không hợp lệ: " + roleRaw.trim()));
                    rowValid = false;
                }
            }

            if (rowValid && actorIsHrManager && role != Role.EMPLOYEE) {
                throw new ApiException(ApiErrorCode.SOD_VIOLATION,
                        "HR_MANAGER chỉ được phép nhập hàng loạt tài khoản có vai trò EMPLOYEE (vi phạm tại dòng "
                                + rowNum + ")");
            }

            Set<Site> allowedSites = new LinkedHashSet<>();
            if (site != null) {
                allowedSites.add(site);
            }
            if (StringUtils.hasText(allowedSiteCodesRaw)) {
                String[] parts = allowedSiteCodesRaw.split("[;,]");
                for (String part : parts) {
                    if (!StringUtils.hasText(part)) {
                        continue;
                    }
                    String extraCode = part.trim().toUpperCase(Locale.ROOT);
                    Site extraSite = sitesByCode.get(extraCode);
                    if (extraSite == null || Boolean.FALSE.equals(extraSite.getIsActive())) {
                        rowErrors.add(new BulkImportRowError(rowNum, "allowedSiteCodes",
                                "Mã cơ sở bổ sung không tồn tại hoặc đã ngừng hoạt động: " + extraCode));
                        rowValid = false;
                    } else {
                        allowedSites.add(extraSite);
                    }
                }
            }

            if (rowValid) {
                validatedRows.add(new ValidatedRow(
                        employeeCode, fullName, email, site, allowedSites, department, role));
            }
        }

        if (!rowErrors.isEmpty()) {
            throw new BulkImportValidationException(rowErrors);
        }

        // Pha 2: Chèn lô nguyên tử trong 1 giao dịch ACID duy nhất
        if (transactionTemplate != null) {
            return transactionTemplate.execute(
                    status -> persistBatch(validatedRows, originalFilename, isFallbackOverride));
        }
        return persistBatch(validatedRows, originalFilename, isFallbackOverride);
    }

    /**
     * Tạo tệp mẫu nhập hàng loạt nhân sự theo định dạng {@code xlsx} hoặc {@code csv}.
     */
    public TemplateFile generateTemplate(String format) {
        String normalized = StringUtils.hasText(format) ? format.trim().toLowerCase(Locale.ROOT) : "xlsx";
        if ("csv".equals(normalized)) {
            StringBuilder csv = new StringBuilder();
            csv.append(String.join(",", TEMPLATE_HEADERS)).append("\r\n");
            csv.append(String.join(",", SAMPLE_ROW)).append("\r\n");
            return new TemplateFile(
                    csv.toString().getBytes(StandardCharsets.UTF_8),
                    "text/csv; charset=UTF-8",
                    "employee-import-template.csv");
        }
        if ("xlsx".equals(normalized)) {
            byte[] bytes = buildXlsxTemplate();
            return new TemplateFile(
                    bytes,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    "employee-import-template.xlsx");
        }
        throw new ApiException(ApiErrorCode.VALIDATION_FAILED,
                "Định dạng tệp mẫu không hợp lệ (chỉ hỗ trợ xlsx hoặc csv): " + format);
    }

    private BulkImportEmployeesResponse persistBatch(
            List<ValidatedRow> rows,
            String fileName,
            boolean isFallbackOverride) {
        Instant now = clock.instant();
        List<User> usersToInsert = new ArrayList<>(rows.size());
        for (ValidatedRow row : rows) {
            User user = User.builder()
                    .employeeCode(row.employeeCode())
                    .fullName(row.fullName())
                    .email(row.email())
                    .passwordHash(null)
                    .site(row.site())
                    .allowedSites(row.allowedSites())
                    .departmentRef(row.department())
                    .department(row.department() != null ? row.department().getDepartmentName() : null)
                    .role(row.role())
                    .status(EmployeeStatus.ACTIVE)
                    .employmentStatus(EmploymentStatus.ACTIVE)
                    .biometricStatus(BiometricStatus.NOT_CONSENTED)
                    .tokenVersion(1)
                    .createdAt(now)
                    .updatedAt(now)
                    .build();
            usersToInsert.add(user);
        }

        userRepository.saveAll(usersToInsert);

        if (auditService != null) {
            Map<String, Object> summary = new LinkedHashMap<>();
            summary.put("fileName", fileName);
            summary.put("importedCount", usersToInsert.size());
            summary.put("employeeCodes", rows.stream().map(ValidatedRow::employeeCode).limit(20).toList());
            auditService.logAudit(
                    "BULK_IMPORT_EMPLOYEES",
                    "USER",
                    "BULK_IMPORT",
                    null,
                    summary,
                    isFallbackOverride);
        }

        OffsetDateTime importedAt = OffsetDateTime.ofInstant(now, TimeConstants.VIETNAM_ZONE);
        log.info("Nhập hàng loạt thành công {} nhân sự từ tệp '{}'", usersToInsert.size(), fileName);
        return new BulkImportEmployeesResponse(usersToInsert.size(), fileName, importedAt);
    }

    private Map<String, Integer> parseAndValidateHeaders(RawRow headerRow) {
        Map<String, Integer> headerIndex = new HashMap<>();
        List<String> values = headerRow.values();
        for (int i = 0; i < values.size(); i++) {
            String cell = values.get(i);
            if (StringUtils.hasText(cell)) {
                String normalized = stripBom(cell).trim().toLowerCase(Locale.ROOT);
                headerIndex.putIfAbsent(normalized, i);
            }
        }

        List<BulkImportRowError> missingHeaders = new ArrayList<>();
        for (String required : REQUIRED_HEADERS) {
            if (!headerIndex.containsKey(required.toLowerCase(Locale.ROOT))) {
                missingHeaders.add(new BulkImportRowError(1, required,
                        "Thiếu cột bắt buộc trong dòng tiêu đề: " + required));
            }
        }
        if (!missingHeaders.isEmpty()) {
            throw new BulkImportValidationException(missingHeaders);
        }
        return headerIndex;
    }

    private List<RawRow> parseFile(MultipartFile file, boolean isXlsx) {
        try (InputStream is = file.getInputStream()) {
            return isXlsx ? parseXlsx(is) : parseCsv(is);
        } catch (BulkImportValidationException ex) {
            throw ex;
        } catch (Exception ex) {
            log.warn("Không thể đọc tệp nhập hàng loạt '{}': {}", file.getOriginalFilename(), ex.getMessage());
            throw new BulkImportValidationException(List.of(
                    new BulkImportRowError(1, "file",
                            "Không thể đọc nội dung tệp (định dạng hỏng hoặc vượt giới hạn giải nén an toàn)")));
        }
    }

    private List<RawRow> parseXlsx(InputStream is) throws IOException {
        // Chống zip-bomb theo ADR-0008 (POI 5.x đã tắt XXE mặc định trong XMLHelper)
        ZipSecureFile.setMinInflateRatio(MIN_INFLATE_RATIO);
        ZipSecureFile.setMaxEntrySize(MAX_UNZIPPED_ENTRY_BYTES);

        List<RawRow> rows = new ArrayList<>();
        DataFormatter formatter = new DataFormatter(Locale.ROOT);
        try (XSSFWorkbook workbook = new XSSFWorkbook(is)) {
            if (workbook.getNumberOfSheets() == 0) {
                return rows;
            }
            Sheet sheet = workbook.getSheetAt(0);
            int lastRowNum = sheet.getLastRowNum();
            for (int r = 0; r <= lastRowNum; r++) {
                Row row = sheet.getRow(r);
                if (row == null) {
                    continue;
                }
                int lastCellNum = Math.max(row.getLastCellNum(), (short) 0);
                List<String> values = new ArrayList<>(lastCellNum);
                for (int c = 0; c < lastCellNum; c++) {
                    Cell cell = row.getCell(c);
                    values.add(cell != null ? formatter.formatCellValue(cell).trim() : "");
                }
                rows.add(new RawRow(r + 1, values));
            }
        }
        return rows;
    }

    private List<RawRow> parseCsv(InputStream is) throws IOException {
        List<RawRow> rows = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            int lineNum = 0;
            while ((line = reader.readLine()) != null) {
                lineNum++;
                if (lineNum == 1) {
                    line = stripBom(line);
                }
                rows.add(new RawRow(lineNum, parseCsvLine(line)));
            }
        }
        return rows;
    }

    private static List<String> parseCsvLine(String line) {
        List<String> cells = new ArrayList<>();
        StringBuilder current = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (inQuotes) {
                if (ch == '"') {
                    if (i + 1 < line.length() && line.charAt(i + 1) == '"') {
                        current.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    current.append(ch);
                }
            } else {
                if (ch == '"') {
                    inQuotes = true;
                } else if (ch == ',') {
                    cells.add(current.toString().trim());
                    current.setLength(0);
                } else {
                    current.append(ch);
                }
            }
        }
        cells.add(current.toString().trim());
        return cells;
    }

    private byte[] buildXlsxTemplate() {
        try (XSSFWorkbook workbook = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("Employees");
            CellStyle headerStyle = workbook.createCellStyle();
            Font headerFont = workbook.createFont();
            headerFont.setBold(true);
            headerStyle.setFont(headerFont);

            Row headerRow = sheet.createRow(0);
            for (int i = 0; i < TEMPLATE_HEADERS.size(); i++) {
                Cell cell = headerRow.createCell(i);
                cell.setCellValue(TEMPLATE_HEADERS.get(i));
                cell.setCellStyle(headerStyle);
                sheet.setColumnWidth(i, 22 * 256);
            }

            Row sampleRow = sheet.createRow(1);
            for (int i = 0; i < SAMPLE_ROW.size(); i++) {
                sampleRow.createCell(i).setCellValue(SAMPLE_ROW.get(i));
            }

            workbook.write(out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException("Không thể tạo tệp mẫu Excel nhập nhân sự", ex);
        }
    }

    private Map<String, Site> loadSitesByCode() {
        Map<String, Site> map = new HashMap<>();
        if (siteRepository == null) {
            return map;
        }
        for (Site site : siteRepository.findAll()) {
            if (site != null && StringUtils.hasText(site.getSiteCode())) {
                map.put(site.getSiteCode().trim().toUpperCase(Locale.ROOT), site);
            }
        }
        return map;
    }

    private Map<String, Department> loadDepartmentsByCode() {
        Map<String, Department> map = new HashMap<>();
        if (departmentRepository == null) {
            return map;
        }
        for (Department dept : departmentRepository.findAll()) {
            if (dept != null && StringUtils.hasText(dept.getDepartmentCode())) {
                map.put(dept.getDepartmentCode().trim().toUpperCase(Locale.ROOT), dept);
            }
        }
        return map;
    }

    private User resolveCurrentActor() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || auth instanceof AnonymousAuthenticationToken) {
            return null;
        }
        if (currentUserService != null) {
            return currentUserService.getRequiredCurrentUser();
        }
        String name = auth.getName();
        if (!StringUtils.hasText(name)) {
            return null;
        }
        return userRepository.findByEmail(name)
                .or(() -> userRepository.findByEmployeeCode(name))
                .orElse(null);
    }

    private static String getCell(List<String> values, Map<String, Integer> headerIndex, String headerName) {
        Integer idx = headerIndex.get(headerName.toLowerCase(Locale.ROOT));
        if (idx == null || idx < 0 || idx >= values.size()) {
            return "";
        }
        return values.get(idx);
    }

    private static boolean isBlankRow(List<String> values) {
        if (values == null || values.isEmpty()) {
            return true;
        }
        for (String value : values) {
            if (StringUtils.hasText(value)) {
                return false;
            }
        }
        return true;
    }

    private static String stripBom(String value) {
        if (value != null && !value.isEmpty() && value.charAt(0) == '\uFEFF') {
            return value.substring(1);
        }
        return value;
    }

    private record RawRow(int rowNumber, List<String> values) {
    }

    private record ValidatedRow(
            String employeeCode,
            String fullName,
            String email,
            Site site,
            Set<Site> allowedSites,
            Department department,
            Role role
    ) {
    }

    /**
     * Dữ liệu tệp mẫu nhị phân kèm kiểu nội dung và tên tệp gợi ý.
     */
    public record TemplateFile(byte[] content, String contentType, String fileName) {
    }
}
