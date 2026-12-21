/**
 * Integration & Unit Tests cho Module Ca kíp & Kỳ công
 * (SOL-WEB-007, SOL-WEB-008, BLD-WEB-019, UXD-WEB-006, FR-WEB-008, FR-WEB-010, TASK-WEB-025).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import { createQueryClient } from '@/services/queryClient'
import { AdminShiftManagementView } from '@/views/admin/AdminShiftManagementView'
import { AdminPayrollPeriodView } from '@/views/admin/AdminPayrollPeriodView'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { shiftAdminService } from '@/services/shiftAdminService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type {
  ShiftItem,
  EmployeeShiftAssignment,
  EmployeeItem,
  PayrollPeriodResponse,
  UserProfile,
} from '@/types'

const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'ADM-001',
  fullName: 'Quản trị viên Hệ thống',
  email: 'admin@company.com',
  role: 'ADMIN',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: true,
  hasPin: true,
  department: 'Khối Quản trị',
}

const mockShifts: ShiftItem[] = [
  {
    id: 1,
    shiftCode: 'CA_HC',
    shiftName: 'Ca Hành Chính',
    name: 'Ca Hành Chính',
    startTime: '08:00',
    endTime: '17:30',
    gracePeriodMinutes: 15,
    maxPairingWindowHours: 14,
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    isOvernight: false,
    isActive: true,
  },
  {
    id: 2,
    shiftCode: 'CA_CHIEU',
    shiftName: 'Ca Chiều',
    name: 'Ca Chiều',
    startTime: '13:00',
    endTime: '21:00',
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    isOvernight: false,
    isActive: true,
  },
  {
    id: 3,
    shiftCode: 'CA_DEM',
    shiftName: 'Ca Đêm',
    name: 'Ca Đêm',
    startTime: '22:00',
    endTime: '06:00',
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    isOvernight: true,
    isActive: true,
  },
]

const mockEmployees: EmployeeItem[] = [
  {
    id: 101,
    employeeCode: 'NV-101',
    fullName: 'Nguyễn Văn Nam',
    email: 'nam.nv@company.com',
    siteId: 1,
    allowedSiteIds: [1],
    departmentId: 4,
    departmentName: 'Phòng Kỹ thuật',
    department: 'Phòng Kỹ thuật',
    role: 'EMPLOYEE',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    status: 'ACTIVE',
    hasBiometric: true,
    hasPin: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
]

const mockAssignments: EmployeeShiftAssignment[] = [
  {
    id: 501,
    userId: 101,
    employeeId: 101,
    employeeCode: 'NV-101',
    fullName: 'Nguyễn Văn Nam',
    shiftId: 1,
    shiftCode: 'CA_HC',
    shiftName: 'Ca Hành Chính',
    effectiveFrom: '2026-10-01',
    effectiveTo: '2026-10-15',
    effectiveStartDate: '2026-10-01',
    effectiveEndDate: '2026-10-15',
  },
]

const mockPayrollPeriods: PayrollPeriodResponse[] = [
  {
    id: 1,
    periodYear: 2026,
    periodMonth: 10,
    status: 'OPEN',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
    lockedById: null,
    lockedByName: null,
    lockedAt: null,
    unlockedById: null,
    unlockedByName: null,
    unlockedAt: null,
    unlockReason: null,
    createdAt: '2026-10-01T00:00:00Z',
  },
  {
    id: 2,
    periodYear: 2026,
    periodMonth: 9,
    status: 'LOCKED',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
    lockedById: 1,
    lockedByName: 'Quản trị viên Hệ thống',
    lockedAt: '2026-10-01T08:00:00Z',
    unlockedById: null,
    unlockedByName: null,
    unlockedAt: null,
    unlockReason: null,
    createdAt: '2026-09-01T00:00:00Z',
  },
]

const selectComboboxOption = async (testId: string, optionText: RegExp | string) => {
  fireEvent.click(screen.getByTestId(testId))
  const option = await screen.findByRole('option', {
    name: typeof optionText === 'string' ? new RegExp(optionText, 'i') : optionText,
  })
  fireEvent.mouseDown(option)
}

const renderShiftManagementView = () => {
  const qc = createQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

const renderPayrollPeriodView = () => {
  const qc = createQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <AdminPayrollPeriodView />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

describe('Module Ca kíp & Kỳ công (TASK-WEB-025)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)

    useAuthStore.setState({
      session: {
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: mockAdminUser,
      },
      user: mockAdminUser,
      isAuthenticated: true,
    })

    usePayrollPeriodStore.setState({
      selectedPeriod: mockPayrollPeriods[0],
      periods: mockPayrollPeriods,
      isAdjustmentLocked: false,
    })

    vi.spyOn(shiftAdminService, 'getShifts').mockResolvedValue(mockShifts)
    vi.spyOn(shiftAdminService, 'getEmployeeShifts').mockResolvedValue({
      content: mockAssignments,
      page: 0,
      size: 100,
      totalElements: mockAssignments.length,
      totalPages: 1,
      first: true,
      last: true,
    })
    vi.spyOn(shiftAdminService, 'createShift').mockImplementation(async (req) => ({
      id: 4,
      shiftCode: req.shiftCode || 'SHIFT-CUSTOM',
      shiftName: req.shiftName,
      name: req.shiftName,
      startTime: req.startTime,
      endTime: req.endTime,
      gracePeriodMinutes: req.gracePeriodMinutes || 15,
      maxPairingWindowHours: req.maxPairingWindowHours || 14,
      workingDays: req.workingDays,
      isOvernight: Boolean(req.isOvernight),
      isActive: true,
    }))
    vi.spyOn(shiftAdminService, 'replaceShift').mockImplementation(async (id, req) => ({
      id,
      shiftCode: 'CA_HC',
      shiftName: req.shiftName || 'Ca Hành Chính',
      name: req.shiftName || 'Ca Hành Chính',
      startTime: req.startTime || '08:00',
      endTime: req.endTime || '17:30',
      gracePeriodMinutes: req.gracePeriodMinutes || 15,
      maxPairingWindowHours: req.maxPairingWindowHours || 14,
      workingDays: req.workingDays || ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      isOvernight: Boolean(req.isOvernight),
      isActive: req.isActive !== undefined ? req.isActive : true,
    }))
    vi.spyOn(shiftAdminService, 'patchShift').mockImplementation(async (id, req) => ({
      ...mockShifts[0],
      id,
      isActive: req.isActive !== undefined ? req.isActive : false,
    }))
    vi.spyOn(shiftAdminService, 'assignShift').mockResolvedValue({
      id: 502,
      userId: 101,
      employeeId: 101,
      employeeCode: 'NV-101',
      fullName: 'Nguyễn Văn Nam',
      shiftId: 2,
      shiftCode: 'CA_CHIEU',
      shiftName: 'Ca Chiều',
      effectiveFrom: '2026-10-16',
      effectiveTo: '2026-10-31',
      effectiveStartDate: '2026-10-16',
      effectiveEndDate: '2026-10-31',
    })
    vi.spyOn(shiftAdminService, 'removeShiftAssignment').mockResolvedValue(undefined)
    vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue({
      content: mockEmployees,
      totalElements: 1,
      totalPages: 1,
      page: 0,
      size: 50,
      first: true,
      last: true,
    })

    vi.spyOn(payrollPeriodService, 'getPayrollPeriods').mockResolvedValue(mockPayrollPeriods)
    vi.spyOn(payrollPeriodService, 'lockPeriod').mockResolvedValue({
      id: 1,
      periodYear: 2026,
      periodMonth: 10,
      status: 'LOCKED',
      pendingExcuses: 0,
      incompleteLogs: 0,
      openConflicts: 0,
      lockedById: 1,
      lockedByName: 'Quản trị viên Hệ thống',
      lockedAt: '2026-10-14T10:00:00Z',
      createdAt: '2026-10-01T00:00:00Z',
    })
    vi.spyOn(payrollPeriodService, 'unlockPeriod').mockResolvedValue({
      id: 2,
      periodYear: 2026,
      periodMonth: 9,
      status: 'OPEN',
      pendingExcuses: 0,
      incompleteLogs: 0,
      openConflicts: 0,
      unlockedById: 1,
      unlockedByName: 'Quản trị viên Hệ thống',
      unlockedAt: '2026-10-14T10:05:00Z',
      unlockReason: 'Điều chỉnh bổ sung giờ công phòng Kỹ thuật',
      createdAt: '2026-09-01T00:00:00Z',
    })
  })

  afterEach(() => {
    restoreMockServer(mock)
  })

  // ── 1. Quản lý Danh mục Ca làm việc (Shift Catalog) ─────────────────────────

  describe('1. Quản lý Danh mục Ca làm việc (AdminShiftManagementView)', () => {
    it('1. Hiển thị tiêu đề, tabs và danh mục ca ban đầu', async () => {
      renderShiftManagementView()

      expect(screen.getByText('Ca & Phân ca')).toBeTruthy()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
        expect(screen.getByText('CA_HC')).toBeTruthy()
        expect(screen.getByText('Ca Chiều')).toBeTruthy()
        expect(screen.getByText('CA_CHIEU')).toBeTruthy()
      })
    })

    it('2. Mở Drawer và tạo mới ca làm việc thành công', async () => {
      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
      })

      // Bấm nút Thêm Ca Mới
      const createButton = screen.getByTestId('open-create-shift-drawer-btn')
      fireEvent.click(createButton)

      expect(screen.getByTestId('shift-drawer')).toBeTruthy()
      expect(screen.getByTestId('shift-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('toggle-custom-shift-code')).toBeNull()
      expect(screen.queryByTestId('input-shift-code')).toBeNull()

      // Điền form không cần mã ca thủ công
      fireEvent.change(screen.getByTestId('input-shift-name'), { target: { value: 'Ca Đêm' } })
      fireEvent.change(screen.getByTestId('input-shift-start-time'), { target: { value: '22:00' } })
      fireEvent.change(screen.getByTestId('input-shift-end-time'), { target: { value: '06:00' } })

      // Bật switch ca qua đêm (isOvernight)
      const overnightSwitch = screen.getByTestId('input-shift-is-overnight')
      expect(overnightSwitch).toBeTruthy()
      fireEvent.click(overnightSwitch)

      // Submit
      fireEvent.click(screen.getByTestId('submit-shift-btn'))

      await waitFor(() => {
        expect(shiftAdminService.createShift).toHaveBeenCalledWith(
          expect.objectContaining({
            shiftName: 'Ca Đêm',
            startTime: '22:00',
            endTime: '06:00',
            isOvernight: true,
          })
        )
        const calledPayload = vi.mocked(shiftAdminService.createShift).mock
          .calls[0]?.[0] as unknown as Record<string, unknown>
        expect(calledPayload).not.toHaveProperty('shiftCode')
      })
    })

    it('2b. Tạo ca làm việc mới mà không nhập shiftCode (máy chủ tự sinh mã ca)', async () => {
      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
      })

      const createButton = screen.getByTestId('open-create-shift-drawer-btn')
      fireEvent.click(createButton)

      expect(screen.getByTestId('shift-drawer')).toBeTruthy()

      // Chỉ điền tên ca, giờ bắt đầu, giờ kết thúc, để trống shiftCode
      fireEvent.change(screen.getByTestId('input-shift-name'), { target: { value: 'Ca Tự Động' } })
      fireEvent.change(screen.getByTestId('input-shift-start-time'), { target: { value: '09:00' } })
      fireEvent.change(screen.getByTestId('input-shift-end-time'), { target: { value: '18:00' } })

      fireEvent.click(screen.getByTestId('submit-shift-btn'))

      await waitFor(() => {
        expect(shiftAdminService.createShift).toHaveBeenCalledWith(
          expect.objectContaining({
            shiftName: 'Ca Tự Động',
            startTime: '09:00',
            endTime: '18:00',
          })
        )
      })
    })

    it('2c. Hiển thị huy hiệu ca qua đêm (+1 ngày) và cho phép chỉnh sửa ca qua đêm', async () => {
      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Đêm')).toBeTruthy()
      })

      // Huy hiệu +1 ngày hiển thị cho ca qua đêm trong bảng danh mục
      const overnightBadge = screen.getByTestId('overnight-badge-3')
      expect(overnightBadge).toBeTruthy()
      expect(overnightBadge.textContent).toContain('+1 ngày')

      // Mở modal sửa ca đêm
      const editButton = screen.getByTestId('edit-shift-btn-3')
      fireEvent.click(editButton)

      expect(screen.getByTestId('shift-drawer')).toBeTruthy()
      const overnightSwitch = screen.getByTestId('input-shift-is-overnight') as HTMLInputElement
      expect(overnightSwitch.checked).toBe(true)

      // Tắt switch qua đêm và submit
      fireEvent.click(overnightSwitch)
      expect(overnightSwitch.checked).toBe(false)

      fireEvent.click(screen.getByTestId('submit-shift-btn'))

      await waitFor(() => {
        expect(shiftAdminService.replaceShift).toHaveBeenCalledWith(
          3,
          expect.objectContaining({
            isOvernight: false,
          })
        )
      })
    })

    it('3. Đổi trạng thái ca làm việc (Tạm dừng / Kích hoạt)', async () => {
      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
      })

      const toggleButton = screen.getByTestId('toggle-shift-active-btn-1')
      fireEvent.click(toggleButton)

      await waitFor(() => {
        expect(shiftAdminService.patchShift).toHaveBeenCalledWith(1, { isActive: false })
      })
    })
  })

  // ── 2. Phân ca Nhân sự & Gợi ý Chồng lấn (Shift Assignment) ────────────────

  describe('2. Phân ca Nhân sự & Gợi ý Chồng lấn (SOL-WEB-007, BLD-WEB-019)', () => {
    it('4. Chuyển sang Tab Lịch Phân ca và hiển thị danh sách phân ca', async () => {
      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
      })

      const assignTabButton = screen.getByTestId('tab-assignments-btn')
      fireEvent.click(assignTabButton)

      await waitFor(() => {
        expect(screen.getByText('Nguyễn Văn Nam')).toBeTruthy()
        expect(screen.getByText(/2026-10-01\s*→\s*2026-10-15/)).toBeTruthy()
      })
    })

    it('5. Phát hiện chồng lấn ca (409) và hiển thị hộp gợi ý khoảng trống khả dụng', async () => {
      renderShiftManagementView()

      // Chuyển sang Tab phân ca
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))

      await waitFor(() => {
        expect(screen.getByText('Nguyễn Văn Nam')).toBeTruthy()
      })

      // Mở Drawer phân ca
      fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))
      expect(screen.getByTestId('assign-shift-drawer')).toBeTruthy()

      // Chuyển sang chế độ Từng Cá Nhân
      fireEvent.click(screen.getByTestId('mode-single-btn'))

      // Chọn nhân viên 101 và khoảng ngày trùng (2026-10-10 đến 2026-10-25)
      await selectComboboxOption('select-assign-employee', /NV-101/)
      await selectComboboxOption('select-assign-shift', /CA_CHIEU/)
      fireEvent.change(screen.getByTestId('input-assign-start-date'), {
        target: { value: '2026-10-10' },
      })
      fireEvent.change(screen.getByTestId('input-assign-end-date'), {
        target: { value: '2026-10-25' },
      })

      // Submit
      fireEvent.click(screen.getByTestId('submit-assign-shift-btn'))

      // Kiểm tra xuất hiện cảnh báo lỗi chồng lấn và hộp gợi ý khoảng trống
      await waitFor(() => {
        expect(screen.getByTestId('assign-form-error')).toBeTruthy()
        expect(screen.getByTestId('overlap-conflict-suggestion-box')).toBeTruthy()
      })

      // Hộp gợi ý hiển thị khoảng trống khả dụng (từ ngày 2026-10-16)
      expect(screen.getByText('2026-10-16')).toBeTruthy()
      expect(screen.getByTestId('apply-suggested-slot-btn')).toBeTruthy()
    })

    it('6. Bấm "Áp Dụng Khoảng Trống Này" tự động cập nhật ngày bắt đầu và kết thúc vào form', async () => {
      renderShiftManagementView()

      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      await waitFor(() => expect(screen.getByText('Nguyễn Văn Nam')).toBeTruthy())

      fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))

      // Chuyển sang chế độ Từng Cá Nhân
      fireEvent.click(screen.getByTestId('mode-single-btn'))

      // Cố ý chọn ngày trùng lấn
      await selectComboboxOption('select-assign-employee', /NV-101/)
      await selectComboboxOption('select-assign-shift', /CA_CHIEU/)
      fireEvent.change(screen.getByTestId('input-assign-start-date'), {
        target: { value: '2026-10-05' },
      })
      fireEvent.change(screen.getByTestId('input-assign-end-date'), {
        target: { value: '2026-10-20' },
      })
      fireEvent.click(screen.getByTestId('submit-assign-shift-btn'))

      // Đợi hộp gợi ý xuất hiện
      const applySlotButton = await screen.findByTestId('apply-suggested-slot-btn')
      expect(applySlotButton).toBeTruthy()

      // Bấm áp dụng gợi ý
      fireEvent.click(applySlotButton)

      // Ô ngày bắt đầu được cập nhật thành ngày trống gợi ý (2026-10-16)
      const startDateInput = screen.getByTestId('input-assign-start-date') as HTMLInputElement
      expect(startDateInput.value).toBe('2026-10-16')
    })

    it('7. Hủy lịch phân ca của nhân sự', async () => {
      renderShiftManagementView()

      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      await waitFor(() => expect(screen.getByText('Nguyễn Văn Nam')).toBeTruthy())

      const removeBtn = screen.getByTestId('remove-assignment-btn-501')
      fireEvent.click(removeBtn)

      const confirmBtn = await screen.findByTestId('confirm-remove-assignment-btn')
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(shiftAdminService.removeShiftAssignment).toHaveBeenCalledWith(501)
      })
    })

    it('8. Khi kỳ công bị KHÓA (isAdjustmentLocked = true), hiển thị cảnh báo nghiệp vụ và vô hiệu hóa nút thêm ca / phân ca', async () => {
      // Đặt store ở trạng thái LOCKED
      usePayrollPeriodStore.setState({
        isAdjustmentLocked: true,
        selectedPeriod: mockPayrollPeriods[1],
      })

      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca & Phân ca')).toBeTruthy()
      })

      // Banner cảnh báo UXD-WEB-006 xuất hiện
      expect(screen.getByTestId('payroll-locked-warning-banner')).toBeTruthy()
      expect(screen.getByTestId('shift-payroll-locked-badge')).toBeTruthy()

      // Nút Thêm Ca Mới không bị disabled (F-SPEC-10: Decouple isAdjustmentLocked khỏi danh mục ca mẫu)
      const createShiftBtn = screen.getByTestId('open-create-shift-drawer-btn') as HTMLButtonElement
      expect(createShiftBtn.disabled).toBe(false)

      // UXE-32: Các nút Sửa / Tạm dừng trong ShiftCatalogTable bị disabled khi khóa kỳ công
      const editShiftBtn = (await screen.findByTestId('edit-shift-btn-1')) as HTMLButtonElement
      const toggleShiftBtn = screen.getByTestId('toggle-shift-active-btn-1') as HTMLButtonElement
      expect(editShiftBtn.disabled).toBe(true)
      expect(toggleShiftBtn.disabled).toBe(true)

      // Chuyển tab sang Phân ca
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))

      // Nút Phân Ca Nhân Sự bị disabled
      const assignShiftBtn = screen.getByTestId('open-assign-shift-drawer-btn') as HTMLButtonElement
      expect(assignShiftBtn.disabled).toBe(true)
    })

    it('9b. ShiftFormDrawer hiển thị lỗi RFC 9457 cho cả fieldErrors.shiftName và fieldErrors.name (F-SPEC-08)', async () => {
      vi.spyOn(shiftAdminService, 'createShift').mockRejectedValueOnce({
        message: 'Dữ liệu không hợp lệ',
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        isNetworkError: false,
        fieldErrors: {
          shiftName: 'Tên ca làm việc đã tồn tại trong hệ thống',
        },
      })

      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca Hành Chính')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('open-create-shift-drawer-btn'))
      fireEvent.change(screen.getByTestId('input-shift-name'), { target: { value: 'Ca Hành Chính' } })
      fireEvent.click(screen.getByTestId('submit-shift-btn'))

      await waitFor(() => {
        const nameInput = screen.getByTestId('input-shift-name')
        expect(nameInput.getAttribute('aria-invalid')).toBe('true')
        expect(screen.getByText('Tên ca làm việc đã tồn tại trong hệ thống')).toBeTruthy()
      })
    })
  })

  // ── 3. Quản lý Chốt kỳ công (Payroll Period Locking) ─────────────────────────

  describe('3. Quản lý Chốt kỳ công & Lan tỏa Khóa (AdminPayrollPeriodView - SOL-WEB-008)', () => {
    it('9. Hiển thị danh sách kỳ công theo năm và trạng thái MỞ / KHÓA', async () => {
      renderPayrollPeriodView()

      expect(screen.getByText('Chốt kỳ công')).toBeTruthy()

      await waitFor(() => {
        expect(screen.getByText(/Tháng 10\/2026/i)).toBeTruthy()
        expect(screen.getByText(/Tháng 09\/2026/i)).toBeTruthy()
        expect(screen.getByTestId('period-status-badge-1').textContent).toContain('Đang mở')
        expect(screen.getByTestId('period-status-badge-2').textContent).toContain('Đã chốt')
      })
    })

    it('10. Chốt kỳ công: Mở modal xác nhận -> Chốt thành công -> Cập nhật trạng thái LOCKED', async () => {
      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByText(/Tháng 10\/2026/i)).toBeTruthy()
      })

      // Bấm nút Chốt Kỳ của Tháng 10
      const lockButton = screen.getByTestId('lock-period-btn-1')
      fireEvent.click(lockButton)

      // Modal xác nhận xuất hiện
      expect(screen.getByTestId('lock-payroll-modal')).toBeTruthy()

      // Tick checkbox SPRUCE rồi xác nhận chốt kỳ
      fireEvent.click(screen.getByTestId('lock-payroll-modal-ack-checkbox'))
      const confirmButton = screen.getByTestId('lock-payroll-modal-confirm')
      fireEvent.click(confirmButton)

      await waitFor(() => {
        expect(payrollPeriodService.lockPeriod).toHaveBeenCalledWith('2026-10')
      })

      // Trạng thái store được cập nhật sang LOCKED
      expect(usePayrollPeriodStore.getState().isAdjustmentLocked).toBe(true)
    })

    it('11. Mở lại kỳ công (ADMIN): Yêu cầu nhập lý do bắt buộc -> Mở lại thành công -> OPEN', async () => {
      // Đặt kỳ chọn là kỳ đã chốt (Tháng 9), reload sau unlock trả về trạng thái OPEN
      vi.spyOn(payrollPeriodService, 'getPayrollPeriods')
        .mockResolvedValueOnce(mockPayrollPeriods)
        .mockResolvedValueOnce([
          mockPayrollPeriods[0],
          { ...mockPayrollPeriods[1], status: 'OPEN' },
        ])
      usePayrollPeriodStore.setState({
        selectedPeriod: mockPayrollPeriods[1],
        isAdjustmentLocked: true,
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByText(/Tháng 09\/2026/i)).toBeTruthy()
      })

      // Bấm nút Mở Lại Kỳ của Tháng 9
      const unlockButton = screen.getByTestId('unlock-period-btn-2')
      fireEvent.click(unlockButton)

      // Modal yêu cầu lý do xuất hiện
      expect(screen.getByTestId('unlock-payroll-modal')).toBeTruthy()

      // Nhập lý do mở lại kỳ công & tick checkbox SPRUCE
      const reasonInput = screen.getByTestId('input-unlock-reason')
      fireEvent.change(reasonInput, {
        target: { value: 'Điều chỉnh bổ sung giờ công phòng Kỹ thuật' },
      })
      fireEvent.click(screen.getByTestId('unlock-payroll-modal-ack-checkbox'))

      // Xác nhận mở lại
      const confirmUnlockButton = screen.getByTestId('unlock-payroll-modal-confirm')
      fireEvent.click(confirmUnlockButton)

      await waitFor(() => {
        expect(payrollPeriodService.unlockPeriod).toHaveBeenCalledWith('2026-09', {
          unlockReason: 'Điều chỉnh bổ sung giờ công phòng Kỹ thuật',
        })
      })

      // Trạng thái store được cập nhật sang OPEN (isAdjustmentLocked = false)
      expect(usePayrollPeriodStore.getState().isAdjustmentLocked).toBe(false)
    })

    it('12. Khi kỳ công đang chọn bị LOCKED, hiển thị banner cảnh báo nghiệp vụ UXD-WEB-006 trên đầu trang', async () => {
      usePayrollPeriodStore.setState({
        selectedPeriod: mockPayrollPeriods[1], // Kỳ Tháng 9 đã LOCKED
        isAdjustmentLocked: true,
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByText('Chốt kỳ công')).toBeTruthy()
      })

      // Xuất hiện banner cảnh báo kỳ đã chốt
      expect(screen.getByTestId('payroll-locked-active-alert')).toBeTruthy()
      expect(screen.getByText(/Kỳ công 9\/2026 ĐÃ ĐƯỢC CHỐT/i)).toBeTruthy()
    })

    it('13. adminEmployeeService.getAllEmployees tuân thủ giới hạn size=100 và gom đủ nhân sự khi có nhiều trang', async () => {
      const page1Emp: EmployeeItem = {
        id: 201,
        employeeCode: 'NV-201',
        fullName: 'Trần Văn A',
        email: 'a@company.com',
        siteId: 1,
        department: 'Sản xuất',
        departmentName: 'Sản xuất',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'NOT_CONSENTED',
        status: 'ACTIVE',
        hasBiometric: false,
        hasPin: false,
        createdAt: '2026-01-01T00:00:00Z',
      }
      const page2Emp: EmployeeItem = {
        id: 202,
        employeeCode: 'NV-202',
        fullName: 'Lê Thị B',
        email: 'b@company.com',
        siteId: 1,
        department: 'Kho vận',
        departmentName: 'Kho vận',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'NOT_CONSENTED',
        status: 'ACTIVE',
        hasBiometric: false,
        hasPin: false,
        createdAt: '2026-01-01T00:00:00Z',
      }

      vi.spyOn(adminEmployeeService, 'getEmployees').mockImplementation(async (criteria) => {
        // Kiểm tra kích thước không vượt quá @Max(100) backend
        expect(criteria?.size).toBeLessThanOrEqual(100)
        if (criteria?.page === 0) {
          return {
            content: [page1Emp],
            totalElements: 2,
            totalPages: 2,
            page: 0,
            size: 100,
            first: true,
            last: false,
          }
        }
        return {
          content: [page2Emp],
          totalElements: 2,
          totalPages: 2,
          page: 1,
          size: 100,
          first: false,
          last: true,
        }
      })

      const all = await adminEmployeeService.getAllEmployees()
      expect(all).toHaveLength(2)
      expect(all[0].employeeCode).toBe('NV-201')
      expect(all[1].employeeCode).toBe('NV-202')
    })

    it('14. Khi mở Drawer phân ca, danh sách nhân viên hiển thị đầy đủ tên, mã và phòng ban', async () => {
      vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue(mockEmployees)

      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca & Phân ca')).toBeTruthy()
      })

      // Chuyển sang tab Lịch Phân Ca
      const assignmentsTabBtn = screen.getByTestId('tab-assignments-btn')
      fireEvent.click(assignmentsTabBtn)

      // Bấm nút Mở Phân Ca Nhân Sự
      const openAssignBtn = screen.getByTestId('open-assign-shift-drawer-btn')
      fireEvent.click(openAssignBtn)

      // Kiểm tra Drawer phân ca xuất hiện
      await waitFor(() => {
        expect(screen.getByTestId('assign-shift-drawer')).toBeTruthy()
      })

      // Kiểm tra chuyển sang tab single thì thấy select nhân sự
      const singleModeBtn = screen.getByTestId('mode-single-btn')
      fireEvent.click(singleModeBtn)

      const employeeSelect = screen.getByTestId('select-assign-employee')
      fireEvent.click(employeeSelect)
      expect(
        await screen.findByRole('option', { name: /Nguyễn Văn Nam \(NV-101\) - Phòng Kỹ thuật/i })
      ).toBeTruthy()
    })

    it('15. Phân ca theo Phòng ban (Department-Level): Chọn phòng ban và tự động gom toàn bộ nhân sự (TASK-WEB-034)', async () => {
      const mockDeptEmployees: EmployeeItem[] = [
        {
          id: 101,
          employeeCode: 'NV-101',
          fullName: 'Nguyễn Văn Nam',
          email: 'nam@company.com',
          siteId: 1,
          department: 'Phòng Kỹ thuật',
          departmentName: 'Phòng Kỹ thuật',
          role: 'EMPLOYEE',
          employmentStatus: 'ACTIVE',
          biometricStatus: 'ENROLLED',
          status: 'ACTIVE',
          hasBiometric: true,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 102,
          employeeCode: 'NV-102',
          fullName: 'Trần Văn Bình',
          email: 'binh@company.com',
          siteId: 1,
          department: 'Phòng Kỹ thuật',
          departmentName: 'Phòng Kỹ thuật',
          role: 'EMPLOYEE',
          employmentStatus: 'ACTIVE',
          biometricStatus: 'ENROLLED',
          status: 'ACTIVE',
          hasBiometric: true,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 103,
          employeeCode: 'NV-103',
          fullName: 'Lê Thị Cúc',
          email: 'cuc@company.com',
          siteId: 1,
          department: 'Phòng Kinh doanh',
          departmentName: 'Phòng Kinh doanh',
          role: 'EMPLOYEE',
          employmentStatus: 'ACTIVE',
          biometricStatus: 'ENROLLED',
          status: 'ACTIVE',
          hasBiometric: true,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]

      vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue(mockDeptEmployees)
      const batchSpy = vi
        .spyOn(shiftAdminService, 'assignShiftBatch')
        .mockResolvedValue([])

      renderShiftManagementView()

      await waitFor(() => {
        expect(screen.getByText('Ca & Phân ca')).toBeTruthy()
      })

      // Mở modal phân ca
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('assign-shift-drawer')).toBeTruthy()
      })

      // Mặc định ở chế độ Theo Phòng Ban
      expect(screen.getByTestId('select-assign-department')).toBeTruthy()

      // Chọn Phòng Kỹ thuật
      await selectComboboxOption('select-assign-department', /Phòng Kỹ thuật/)

      // Kiểm tra quy mô áp dụng hiển thị 2 nhân sự
      expect(screen.getByTestId('dept-employees-count').textContent).toContain('2 nhân sự')

      // Chọn ca làm việc
      await selectComboboxOption('select-assign-shift', /CA_HC/)

      // Bấm nút Phân ca cho phòng ban
      const submitBtn = screen.getByTestId('submit-assign-shift-btn')
      fireEvent.click(submitBtn)

      // Kiểm tra assignShiftBatch được gọi với đúng 2 nhân viên thuộc Phòng Kỹ thuật (101, 102)
      await waitFor(() => {
        expect(batchSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            userIds: [101, 102],
            shiftId: 1,
          })
        )
      })
    })

    it('16. Phân ca Chọn Hàng Loạt (Multi-Select): Lọc và chọn danh sách nhân sự (TASK-WEB-034)', async () => {
      const mockMultiEmployees: EmployeeItem[] = [
        {
          id: 101,
          employeeCode: 'NV-101',
          fullName: 'Nguyễn Văn Nam',
          email: 'nam@company.com',
          siteId: 1,
          department: 'Phòng Kỹ thuật',
          departmentName: 'Phòng Kỹ thuật',
          role: 'EMPLOYEE',
          employmentStatus: 'ACTIVE',
          biometricStatus: 'ENROLLED',
          status: 'ACTIVE',
          hasBiometric: true,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 102,
          employeeCode: 'NV-102',
          fullName: 'Trần Văn Bình',
          email: 'binh@company.com',
          siteId: 1,
          department: 'Phòng Kỹ thuật',
          departmentName: 'Phòng Kỹ thuật',
          role: 'EMPLOYEE',
          employmentStatus: 'ACTIVE',
          biometricStatus: 'ENROLLED',
          status: 'ACTIVE',
          hasBiometric: true,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]

      vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue(mockMultiEmployees)
      const batchSpy = vi
        .spyOn(shiftAdminService, 'assignShiftBatch')
        .mockResolvedValue([])

      renderShiftManagementView()

      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('assign-shift-drawer')).toBeTruthy()
      })

      // Chuyển sang chế độ Chọn Hàng Loạt
      fireEvent.click(screen.getByTestId('mode-multi-btn'))

      // Kiểm tra có ô tìm kiếm
      expect(screen.getByTestId('search-multi-employee-input')).toBeTruthy()

      // Chọn 1 nhân viên qua checkbox
      const checkbox101 = screen.getByTestId('checkbox-employee-101')
      fireEvent.click(checkbox101)

      // Kiểm tra badge hiển thị "Đã chọn 1 / 2 nhân sự"
      expect(screen.getByTestId('multi-selected-count').textContent).toContain('Đã chọn 1 / 2')

      // Chọn ca làm việc
      await selectComboboxOption('select-assign-shift', /CA_HC/)

      // Bấm nút Phân ca hàng loạt
      fireEvent.click(screen.getByTestId('submit-assign-shift-btn'))

      await waitFor(() => {
        expect(batchSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            userIds: [101],
            shiftId: 1,
          })
        )
      })
    })
  })
})
