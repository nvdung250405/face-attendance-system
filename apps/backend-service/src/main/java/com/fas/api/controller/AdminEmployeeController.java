package com.fas.api.controller;

import com.fas.api.dto.request.CreateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeRequest;
import com.fas.api.dto.request.UpdateEmployeeStatusRequest;
import com.fas.api.dto.response.BulkImportEmployeesResponse;
import com.fas.api.dto.response.CreateEmployeeResponse;
import com.fas.api.dto.response.EmployeeItem;
import com.fas.service.AccountManagementService;
import com.fas.service.EmployeeImportService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;

/**
 * REST Controller Quản lý Hồ sơ & Vòng đời Nhân sự dành cho HR/Admin
 * (APD-BE-007, APD-BE-008, APD-BE-009, API-BE-017, API-BE-018, API-BE-019, FR-BE-010, FR-22, ADR-0008).
 *
 * <p>Yêu cầu vai trò: {@code HR_MANAGER} hoặc {@code ADMIN}.</p>
 */
@RestController
@RequestMapping("/api/v1/admin/employees")
@PreAuthorize("hasAnyRole('ADMIN', 'HR_MANAGER')")
public class AdminEmployeeController {

    private final AccountManagementService accountManagementService;
    private final EmployeeImportService employeeImportService;

    @Autowired
    public AdminEmployeeController(
            AccountManagementService accountManagementService,
            EmployeeImportService employeeImportService) {
        this.accountManagementService = accountManagementService;
        this.employeeImportService = employeeImportService;
    }

    /**
     * Tra cứu chi tiết hồ sơ nhân sự theo ID (GET /api/v1/admin/employees/{id}).
     *
     * @param id mã định danh nhân viên
     * @return hồ sơ chi tiết nhân sự kèm mã HTTP 200 OK
     */
    @GetMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public EmployeeItem getEmployeeById(@PathVariable("id") Long id) {
        return accountManagementService.getEmployeeById(id);
    }

    /**
     * Khởi tạo hồ sơ nhân sự kèm tài khoản đăng nhập (POST /api/v1/admin/employees - API-BE-017).
     *
     * @param request dữ liệu khởi tạo hồ sơ nhân sự
     * @return kết quả khởi tạo kèm mật khẩu tạm (nếu tự sinh) với mã HTTP 201 Created
     */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreateEmployeeResponse createEmployee(@Valid @RequestBody CreateEmployeeRequest request) {
        return accountManagementService.createEmployee(request);
    }

    /**
     * Nhập hàng loạt hồ sơ nhân sự từ tệp .xlsx hoặc .csv (POST /api/v1/admin/employees/import - FR-22).
     *
     * @param file tệp .xlsx hoặc .csv (<= 5 MB, <= 1,000 dòng)
     * @return tổng hợp kết quả nhập thành công với mã HTTP 201 Created
     */
    @PostMapping(value = "/import", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public BulkImportEmployeesResponse importEmployees(@RequestParam("file") MultipartFile file) {
        return employeeImportService.importEmployees(file);
    }

    /**
     * Tải tệp mẫu .xlsx hoặc .csv cho nhập hàng loạt nhân sự
     * (GET /api/v1/admin/employees/import/template?format=xlsx|csv - FR-22).
     *
     * @param format định dạng tệp mẫu ({@code xlsx} mặc định hoặc {@code csv})
     * @return nội dung nhị phân tệp mẫu kèm header Content-Disposition
     */
    @GetMapping("/import/template")
    public ResponseEntity<byte[]> downloadImportTemplate(
            @RequestParam(name = "format", defaultValue = "xlsx") String format) {
        EmployeeImportService.TemplateFile template = employeeImportService.generateTemplate(format);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(template.contentType()));
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(template.fileName(), StandardCharsets.UTF_8)
                .build());
        return ResponseEntity.ok().headers(headers).body(template.content());
    }

    /**
     * Cập nhật thông tin hồ sơ nhân sự (PUT /api/v1/admin/employees/{id} - API-BE-018).
     *
     * @param id      mã định danh nhân viên cần cập nhật
     * @param request dữ liệu cập nhật hồ sơ
     * @return hồ sơ nhân viên sau cập nhật kèm mã HTTP 200 OK
     */
    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.OK)
    public EmployeeItem updateEmployeeProfile(
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateEmployeeRequest request) {
        return accountManagementService.updateEmployeeProfile(id, request);
    }

    /**
     * Vô hiệu hóa hoặc phục hồi trạng thái công tác của nhân sự (PATCH /api/v1/admin/employees/{id}/status).
     *
     * @param id      mã định danh nhân viên
     * @param request dữ liệu trạng thái mới, ngày thôi việc (nếu có) và lý do thay đổi
     * @return hồ sơ nhân viên sau khi cập nhật trạng thái kèm mã HTTP 200 OK
     */
    @PatchMapping("/{id}/status")
    @ResponseStatus(HttpStatus.OK)
    public EmployeeItem updateEmployeeStatus(
            @PathVariable("id") Long id,
            @Valid @RequestBody UpdateEmployeeStatusRequest request) {
        return accountManagementService.updateEmployeeStatus(id, request);
    }
}
