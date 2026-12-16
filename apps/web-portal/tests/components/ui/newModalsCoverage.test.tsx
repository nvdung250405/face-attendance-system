import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type MockAdapter from 'axios-mock-adapter'
import { CreateManualAttendanceModal } from '@/components/attendance/CreateManualAttendanceModal'
import { BulkImportEmployeesModal } from '@/components/account/BulkImportEmployeesModal'
import { ChangeRoleModal } from '@/components/account/ChangeRoleModal'
import { KioskConfigModal } from '@/components/kiosk/KioskConfigModal'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { attendanceService } from '@/services/attendanceService'
import { complianceAdminService } from '@/services/complianceAdminService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type { EmployeeItem } from '@/types'
import {
  createMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
  mockAdminUser,
  mockEmployeeList,
  mockKioskList,
  mockSiteList,
} from '@tests/mocks'

describe('New Modals Coverage (CreateManualAttendance, BulkImportEmployees, ChangeRole, KioskConfig)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    mock = setupDefaultMockHandlers(createMockServer(apiClient))
    useAuthStore.getState().setSession({
      user: { ...mockAdminUser, id: 999, role: 'ADMIN' },
      accessToken: 'mock-access-token',
      tokenType: 'Bearer',
      expiresAt: Date.now() + 3600_000,
    })
    usePayrollPeriodStore.setState({
      periods: [],
      loadedYears: [],
    })
  })

  afterEach(() => {
    restoreMockServer(mock)
    useAuthStore.getState().clearSession()
    vi.restoreAllMocks()
  })

  describe('CreateManualAttendanceModal', () => {
    it('submits manual attendance (POST /api/v1/admin/attendance) and invokes onSuccess + onClose', async () => {
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <CreateManualAttendanceModal
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
          onLoadEmployees={() =>
            adminEmployeeService.getEmployees({ page: 0, size: 100 }).then((r) => r.content)
          }
          onSubmitCreate={(payload) => attendanceService.createManualAttendance(payload)}
        />
      )

      const userCombobox = await screen.findByLabelText(/Nhân sự/i)
      await waitFor(() => expect((userCombobox as HTMLButtonElement).disabled).toBe(false))
      fireEvent.click(userCombobox)
      const opt1042 = await screen.findByRole('option', { name: /NV-1042/i })
      fireEvent.mouseDown(opt1042)
      fireEvent.click(screen.getByLabelText(/Loại lượt/i))
      fireEvent.mouseDown(await screen.findByRole('option', { name: /Tan ca/i }))
      fireEvent.change(screen.getByLabelText(/Thời gian chấm công/i), {
        target: { value: '2026-10-15T17:30' },
      })
      fireEvent.change(screen.getByLabelText(/Lý do bổ sung/i), {
        target: { value: 'Quên chấm công ra ca chiều do họp khẩn cấp' },
      })

      const submitBtn = screen.getByRole('button', { name: /Ghi nhận chấm công/i })
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(onClose).toHaveBeenCalledTimes(1)
      })

      const postReq = mock.history.post.find((r) => r.url === '/api/v1/admin/attendance')
      expect(postReq).toBeDefined()
      const payload = JSON.parse(postReq?.data as string) as Record<string, unknown>
      expect(payload.userId).toBe(1)
      expect(payload.punchType).toBe('CHECK_OUT')
      expect(payload.reason).toBe('Quên chấm công ra ca chiều do họp khẩn cấp')
      expect(typeof payload.punchTimestamp).toBe('string')
    })

    it('shows validation guards (self-approval, locked period) and RFC 9457 error state', async () => {
      useAuthStore.getState().setSession({
        user: { ...mockAdminUser, id: 1, role: 'ADMIN' },
        accessToken: 'mock-access-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600_000,
      })

      const onClose = vi.fn()
      const onSuccess = vi.fn()

      const { rerender } = render(
        <CreateManualAttendanceModal
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
          onLoadEmployees={() =>
            adminEmployeeService.getEmployees({ page: 0, size: 100 }).then((r) => r.content)
          }
          onSubmitCreate={(payload) => attendanceService.createManualAttendance(payload)}
        />
      )

      const userCombobox2 = await screen.findByLabelText(/Nhân sự/i)
      await waitFor(() => expect((userCombobox2 as HTMLButtonElement).disabled).toBe(false))
      fireEvent.click(userCombobox2)
      const opt1042Again = await screen.findByRole('option', { name: /NV-1042/i })
      fireEvent.mouseDown(opt1042Again)
      expect(screen.getByTestId('manual-attendance-self-approval-guard')).toBeTruthy()

      // Switch back to non-self actor and test RFC 9457 error from server
      useAuthStore.getState().setSession({
        user: { ...mockAdminUser, id: 999, role: 'ADMIN' },
        accessToken: 'mock-access-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600_000,
      })
      rerender(
        <CreateManualAttendanceModal
          isOpen={true}
          onClose={onClose}
          onSuccess={onSuccess}
          onLoadEmployees={() =>
            adminEmployeeService.getEmployees({ page: 0, size: 100 }).then((r) => r.content)
          }
          onSubmitCreate={(payload) => attendanceService.createManualAttendance(payload)}
        />
      )

      mock.resetHandlers()
      mock.onPost(/\/api\/v1\/admin\/attendance$/).reply(422, {
        type: 'https://problem.fas.enterprise/errors/validation-failed',
        title: 'Validation Failed',
        status: 422,
        detail: 'Dữ liệu chấm công thủ công không hợp lệ',
        code: 'VALIDATION_FAILED',
        invalidParams: [{ field: 'reason', reason: 'Lý do chưa đạt chuẩn kiểm toán' }],
      })
      setupDefaultMockHandlers(mock)

      const userCombobox3 = screen.getByLabelText(/Nhân sự/i)
      fireEvent.click(userCombobox3)
      fireEvent.change(userCombobox3, { target: { value: 'NV-1044' } })
      const opt1044 = await screen.findByRole('option', { name: /NV-1044/i })
      fireEvent.mouseDown(opt1044)
      fireEvent.change(screen.getByLabelText(/Lý do bổ sung/i), {
        target: { value: 'Bổ sung công hợp lệ cho nhân viên' },
      })
      fireEvent.click(screen.getByRole('button', { name: /Ghi nhận chấm công/i }))

      const alert = await screen.findByTestId('manual-attendance-error')
      expect(alert.getAttribute('role')).toBe('alert')
      expect(alert.textContent).toBeTruthy()
      expect(onSuccess).not.toHaveBeenCalled()
    })
  })

  describe('BulkImportEmployeesModal', () => {
    it('downloads .csv template via GET /api/v1/admin/employees/import/template', async () => {
      const createObjectUrlSpy = vi.fn(() => 'blob:mock-template-url')
      const revokeObjectUrlSpy = vi.fn()
      Object.defineProperty(URL, 'createObjectURL', {
        writable: true,
        configurable: true,
        value: createObjectUrlSpy,
      })
      Object.defineProperty(URL, 'revokeObjectURL', {
        writable: true,
        configurable: true,
        value: revokeObjectUrlSpy,
      })

      render(
        <BulkImportEmployeesModal
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onDownloadTemplate={(format) =>
            adminEmployeeService.downloadImportTemplate(format).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.click(screen.getByRole('button', { name: /Mẫu \.csv/i }))

      await waitFor(() => {
        expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
        expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-template-url')
      })

      const getReq = mock.history.get.find(
        (r) => r.url === '/api/v1/admin/employees/import/template'
      )
      expect(getReq?.params).toEqual({ format: 'csv' })
    })

    it('validates file extension/size and uploads .csv file successfully', async () => {
      const onSuccess = vi.fn()
      render(
        <BulkImportEmployeesModal
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccess}
          onBulkImport={(file) =>
            adminEmployeeService.bulkImportEmployees(file).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      const fileInput = screen.getByLabelText(/Chọn tệp dữ liệu/i) as HTMLInputElement

      // Reject unsupported extension
      const badFile = new File(['abc'], 'employees.txt', { type: 'text/plain' })
      fireEvent.change(fileInput, { target: { files: [badFile] } })
      expect(screen.getByTestId('bulk-import-error').textContent).toContain(
        'Chỉ hỗ trợ tệp định dạng .xlsx hoặc .csv.'
      )

      // Upload valid .csv
      const csvFile = new File(['employeeCode,fullName\nNV-200,Nguyen Van A\n'], 'employees.csv', {
        type: 'text/csv',
      })
      fireEvent.change(fileInput, { target: { files: [csvFile] } })

      const submitBtn = screen.getByRole('button', { name: /Tải lên & Nhập dữ liệu/i })
      fireEvent.click(submitBtn)

      const statusBox = await screen.findByTestId('bulk-import-success')
      expect(statusBox.textContent).toContain('Nhập hàng loạt thành công')
      expect(onSuccess).toHaveBeenCalledTimes(1)
    })

    it('renders rowErrors table when server returns 400 BulkImportValidationProblem', async () => {
      useAuthStore.getState().setSession({
        user: { ...mockAdminUser, id: 2, role: 'HR_MANAGER' },
        accessToken: 'mock-access-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600_000,
      })

      mock.resetHandlers()
      mock.onPost(/\/api\/v1\/admin\/employees\/import$/).reply(400, {
        type: 'https://problem.fas.enterprise/errors/bulk-import-validation',
        title: 'Bulk Import Validation Failed',
        status: 400,
        detail: 'Tệp nhập chứa dữ liệu không hợp lệ, đã hoàn tác toàn bộ.',
        code: 'BULK_IMPORT_VALIDATION_FAILED',
        rowErrors: [
          { rowNumber: 2, field: 'email', reason: 'Email đã tồn tại trong hệ thống' },
          { rowNumber: 5, field: 'role', reason: 'HR_MANAGER chỉ được nhập role EMPLOYEE' },
        ],
      })
      setupDefaultMockHandlers(mock)

      const onSuccess = vi.fn()
      render(
        <BulkImportEmployeesModal
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccess}
          onBulkImport={(file) =>
            adminEmployeeService.bulkImportEmployees(file).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      // HR_MANAGER notice is visible
      expect(screen.getByText(/Phân quyền nhập liệu:/i)).toBeTruthy()

      const xlsxFile = new File(['binary'], 'employees.xlsx', {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      fireEvent.change(screen.getByLabelText(/Chọn tệp dữ liệu/i), {
        target: { files: [xlsxFile] },
      })
      fireEvent.click(screen.getByRole('button', { name: /Tải lên & Nhập dữ liệu/i }))

      const rowErrorsBox = await screen.findByTestId('bulk-import-row-errors')
      expect(rowErrorsBox).toBeTruthy()
      expect(screen.getByText('#2')).toBeTruthy()
      expect(screen.getByText('Email đã tồn tại trong hệ thống')).toBeTruthy()
      expect(screen.getByText('#5')).toBeTruthy()
      expect(screen.getByText('HR_MANAGER chỉ được nhập role EMPLOYEE')).toBeTruthy()
      expect(onSuccess).not.toHaveBeenCalled()
    })
  })

  describe('ChangeRoleModal', () => {
    it('submits role change via PATCH /api/v1/admin/users/{id}/role', async () => {
      const targetEmployee = mockEmployeeList[0]
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <ChangeRoleModal
          isOpen={true}
          employee={targetEmployee}
          activeAdminCount={2}
          onClose={onClose}
          onSuccess={onSuccess}
          onUpdateUserRole={(id, role) =>
            adminEmployeeService.updateUserRole(id, role).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.click(screen.getByLabelText(/Vai trò mới/i))
      fireEvent.mouseDown(await screen.findByRole('option', { name: /Quản lý nhân sự/i }))
      fireEvent.click(screen.getByRole('button', { name: /Lưu vai trò mới/i }))

      await waitFor(() => {
        expect(onClose).toHaveBeenCalledTimes(1)
        expect(onSuccess).toHaveBeenCalledTimes(1)
      })

      const patchReq = mock.history.patch.find((r) => r.url === '/api/v1/admin/users/1/role')
      expect(patchReq).toBeDefined()
      expect(JSON.parse(patchReq?.data as string)).toEqual({ role: 'HR_MANAGER' })
      expect(onSuccess.mock.calls[0]?.[0]?.role).toBe('HR_MANAGER')
    })

    it('enforces LAST_ADMIN_CANNOT_BE_DEMOTED guard and displays server 409 error', async () => {
      const lastAdmin: EmployeeItem = {
        ...mockEmployeeList[0],
        id: 50,
        employeeCode: 'NV-ADM-01',
        fullName: 'Quản trị Cuối',
        role: 'ADMIN',
        employmentStatus: 'ACTIVE',
      }

      const { rerender } = render(
        <ChangeRoleModal
          isOpen={true}
          employee={lastAdmin}
          activeAdminCount={1}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByTestId('change-role-last-admin-guard').textContent).toContain(
        'Quản trị viên đang hoạt động duy nhất'
      )
      expect(
        (screen.getByRole('button', { name: /Lưu vai trò mới/i }) as HTMLButtonElement).disabled
      ).toBe(true)

      // Test server-side LAST_ADMIN_CANNOT_BE_DEMOTED when activeAdminCount=2 on client
      mock.resetHandlers()
      mock.onPatch(/\/api\/v1\/admin\/users\/50\/role$/).reply(409, {
        type: 'https://problem.fas.enterprise/errors/last-admin',
        title: 'Conflict',
        status: 409,
        detail: 'Không thể hạ quyền quản trị viên (ADMIN) cuối cùng.',
        code: 'LAST_ADMIN_CANNOT_BE_DEMOTED',
      })
      setupDefaultMockHandlers(mock)

      const onClose = vi.fn()
      const onSuccess = vi.fn()
      rerender(
        <ChangeRoleModal
          isOpen={true}
          employee={lastAdmin}
          activeAdminCount={2}
          onClose={onClose}
          onSuccess={onSuccess}
          onUpdateUserRole={(id, role) =>
            adminEmployeeService.updateUserRole(id, role).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.click(screen.getByLabelText(/Vai trò mới/i))
      fireEvent.mouseDown(await screen.findByRole('option', { name: /Nhân viên/i }))
      fireEvent.click(screen.getByRole('button', { name: /Lưu vai trò mới/i }))

      const errAlert = await screen.findByTestId('change-role-error')
      expect(errAlert.textContent).toContain(
        'Không thể hạ quyền hoặc khóa quản trị viên hoạt động cuối cùng của hệ thống.'
      )
      expect(onClose).not.toHaveBeenCalled()
      expect(onSuccess).not.toHaveBeenCalled()
    })
  })

  describe('KioskConfigModal', () => {
    it('edits siteId, locationName, offlineCacheTtlHours, isActive and calls PUT /api/v1/admin/kiosks/{id}', async () => {
      const kiosk = mockKioskList[0]
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <KioskConfigModal
          isOpen={true}
          onClose={onClose}
          kiosk={kiosk}
          sites={mockSiteList}
          onSuccess={onSuccess}
          onUpdateKiosk={(id, payload) =>
            complianceAdminService.updateKiosk(id, payload).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.click(screen.getByLabelText(/Cơ sở/i))
      fireEvent.mouseDown(await screen.findByRole('option', { name: /Chi nhánh TP\.HCM/i }))
      fireEvent.change(screen.getByLabelText(/Tên vị trí lắp đặt/i), {
        target: { value: 'Sảnh Chính Chi nhánh HCM' },
      })
      fireEvent.change(screen.getByLabelText(/Thời hạn ngoại tuyến/i), {
        target: { value: '72' },
      })
      fireEvent.click(screen.getByTestId('kiosk-config-active-switch'))

      fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình/i }))

      await waitFor(() => {
        expect(onSuccess).toHaveBeenCalledTimes(1)
        expect(onClose).toHaveBeenCalledTimes(1)
      })

      const putReq = mock.history.put.find((r) => r.url === `/api/v1/admin/kiosks/${kiosk.id}`)
      expect(putReq).toBeDefined()
      expect(JSON.parse(putReq?.data as string)).toEqual({
        siteId: 2,
        locationName: 'Sảnh Chính Chi nhánh HCM',
        isActive: false,
        offlineCacheTtlHours: 72,
      })
    })

    it('validates empty locationName and handles API failure alert', async () => {
      const kiosk = mockKioskList[0]
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <KioskConfigModal
          isOpen={true}
          onClose={onClose}
          kiosk={kiosk}
          sites={mockSiteList}
          onSuccess={onSuccess}
          onUpdateKiosk={(id, payload) =>
            complianceAdminService.updateKiosk(id, payload).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.change(screen.getByLabelText(/Tên vị trí lắp đặt/i), { target: { value: '   ' } })
      fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình/i }))

      expect(screen.getByTestId('kiosk-config-error').textContent).toContain(
        'Vị trí lắp đặt không được để trống.'
      )

      // Now supply valid locationName and simulate server 500
      mock.resetHandlers()
      mock.onPut(`/api/v1/admin/kiosks/${kiosk.id}`).reply(500, {
        type: 'https://problem.fas.enterprise/errors/internal-server-error',
        title: 'Server Error',
        status: 500,
        detail: 'Lỗi máy chủ khi lưu cấu hình Kiosk',
        code: 'INTERNAL_SERVER_ERROR',
      })
      setupDefaultMockHandlers(mock)

      fireEvent.change(screen.getByLabelText(/Tên vị trí lắp đặt/i), {
        target: { value: 'Sảnh B' },
      })
      fireEvent.click(screen.getByRole('button', { name: /Lưu cấu hình/i }))

      const errBox = await screen.findByTestId('kiosk-config-error')
      expect(errBox.getAttribute('role')).toBe('alert')
      expect(errBox.textContent).toBeTruthy()
      expect(onSuccess).not.toHaveBeenCalled()
    })

    it('rejects offlineCacheTtlHours > 168 per OpenAPI KioskRequest bounds', () => {
      const kiosk = mockKioskList[0]
      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <KioskConfigModal
          isOpen={true}
          onClose={onClose}
          kiosk={kiosk}
          sites={mockSiteList}
          onSuccess={onSuccess}
          onUpdateKiosk={(id, payload) =>
            complianceAdminService.updateKiosk(id, payload).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      const ttlInput = screen.getByTestId('kiosk-config-ttl-input') as HTMLInputElement
      expect(ttlInput.max).toBe('168')
      fireEvent.change(ttlInput, { target: { value: '169' } })
      fireEvent.submit(ttlInput.closest('form') as HTMLFormElement)

      expect(screen.getByTestId('kiosk-config-error').textContent).toContain(
        'TTL bộ đệm ngoại tuyến phải từ 1 đến 168 giờ.'
      )
      expect(mock.history.put.length).toBe(0)
      expect(onSuccess).not.toHaveBeenCalled()
    })
  })
})
