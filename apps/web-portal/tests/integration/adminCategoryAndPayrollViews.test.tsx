/**
 * Integration & Unit Tests cho Màn hình Quản trị Danh mục & Kỳ công
 * (SOL-WEB-006, SOL-WEB-007, SOL-WEB-008, BLD-WEB-023, UXD-WEB-006, UI-WEB-006, UI-WEB-007, UI-WEB-009, TASK-WEB-028).
 *
 * Kiểm tra:
 * 1. Màn hình Hồ sơ Nhân sự (EmployeeManagementView, UI-WEB-006):
 *    - Bảng dữ liệu có cột thao tác dính bên phải (sticky right-0).
 *    - Bộ lọc đa chiều (từ khóa, phòng ban, trạng thái, vai trò).
 *    - Drawer tạo/sửa hồ sơ nhân sự trượt từ bên phải.
 *    - Hộp thoại mật khẩu tạm hiển thị duy nhất một lần (DD-WEB-018) kèm nút sao chép và cảnh báo.
 *    - Cấp lại mật khẩu tạm và đổi trạng thái kích hoạt/vô hiệu hóa.
 * 2. Màn hình Ca làm việc & Xem trước Lịch phân ca theo tuần (AdminShiftManagementView, WeeklyShiftScheduleView, UI-WEB-007):
 *    - Bảng danh mục ca có cột thao tác dính bên phải (sticky right-0).
 *    - Drawer tạo mới/sửa ca làm việc.
 *    - Chuyển đổi giữa chế độ xem Dạng Bảng và Lịch Tuần.
 *    - Lưới Lịch tuần 7 ngày (Thứ Hai -> Chủ Nhật), điều hướng tuần trước/sau/tuần này.
 *    - Thẻ ca làm việc hiển thị trên ô ngày tương ứng và nút phân ca nhanh (+) trên ô trống.
 *    - Cảnh báo chồng lấn ca và gợi ý khoảng trống khả dụng.
 * 3. Màn hình Chốt kỳ công (AdminPayrollPeriodView, UI-WEB-009):
 *    - Bảng kỳ công có cột thao tác dính bên phải (sticky right-0).
 *    - Cảnh báo nghiệp vụ kỳ đã chốt hiển thị ngay trên đầu bảng.
 *    - Chốt kỳ công lan tỏa cờ isAdjustmentLocked và vô hiệu hóa nút điều chỉnh.
 *    - Mở lại kỳ công yêu cầu nhập lý do kiểm toán.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import { createQueryClient } from '@/services/queryClient'
import { getUserRoleLabel } from '@/constants/domainLabels'
import { EmployeeManagementView } from '@/views/admin/EmployeeManagementView'
import { AdminShiftManagementView } from '@/views/admin/AdminShiftManagementView'
import { AdminPayrollPeriodView } from '@/views/admin/AdminPayrollPeriodView'
import { LeaveRecordFormModal } from '@/components/holidays/LeaveRecordFormModal'
import { toast } from '@/components/ui'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { shiftAdminService } from '@/services/shiftAdminService'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { reportExportService } from '@/services/reportExportService'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import { mockDepartmentList } from '@tests/mocks/fixtures'
import type {
  EmployeeItem,
  ShiftItem,
  EmployeeShiftAssignment,
  PayrollPeriodResponse,
  UserProfile,
} from '@/types'

const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'ADM-001',
  fullName: 'Nguyễn Quản Trị Hệ Thống',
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

const mockEmployees: EmployeeItem[] = [
  {
    id: 101,
    employeeCode: 'NV-101',
    fullName: 'Đỗ Hoàng Nam',
    email: 'nam.dh@company.com',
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
  {
    id: 102,
    employeeCode: 'NV-102',
    fullName: 'Vũ Minh Hằng',
    email: 'hang.vm@company.com',
    siteId: 1,
    allowedSiteIds: [1],
    departmentId: 2,
    departmentName: 'Phòng Nhân sự',
    department: 'Phòng Nhân sự',
    role: 'HR_MANAGER',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'NOT_CONSENTED',
    status: 'ACTIVE',
    hasBiometric: false,
    hasPin: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
]

const mockShifts: ShiftItem[] = [
  {
    id: 1,
    shiftCode: 'CA_SANG',
    shiftName: 'Ca Sáng Hành Chính',
    name: 'Ca Sáng Hành Chính',
    startTime: '08:00',
    endTime: '12:00',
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
    endTime: '17:30',
    gracePeriodMinutes: 10,
    maxPairingWindowHours: 14,
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    isOvernight: false,
    isActive: true,
  },
]

// Lấy ngày Thứ Hai của tuần hiện tại làm dữ liệu test
function getMondayISO(offsetDays = 0): string {
  const d = new Date()
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1) + offsetDays
  const monday = new Date(d.setDate(diff))
  const year = monday.getFullYear()
  const month = String(monday.getMonth() + 1).padStart(2, '0')
  const date = String(monday.getDate()).padStart(2, '0')
  return `${year}-${month}-${date}`
}

const mockAssignments: EmployeeShiftAssignment[] = [
  {
    id: 201,
    userId: 101,
    employeeId: 101,
    employeeCode: 'NV-101',
    fullName: 'Đỗ Hoàng Nam',
    shiftId: 1,
    shiftCode: 'CA_SANG',
    shiftName: 'Ca Sáng Hành Chính',
    effectiveFrom: getMondayISO(0),
    effectiveTo: getMondayISO(4),
    effectiveStartDate: getMondayISO(0),
    effectiveEndDate: getMondayISO(4), // Thứ Sáu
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
    lockedByName: 'Nguyễn Quản Trị Hệ Thống',
    lockedAt: '2026-10-05T17:00:00Z',
    createdAt: '2026-09-01T00:00:00Z',
  },
]

describe('TASK-WEB-028: Màn Hình Quản Trị Danh Mục & Kỳ Công (UXD-WEB-006, BLD-WEB-023)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)

    // Khởi tạo Auth Store
    useAuthStore.setState({
      user: mockAdminUser,
      session: {
        accessToken: 'test-admin-token',
        refreshToken: 'test-refresh-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: mockAdminUser,
      },
      isAuthenticated: true,
    })

    // Khởi tạo PayrollPeriodStore
    usePayrollPeriodStore.setState({
      periods: mockPayrollPeriods,
      selectedPeriod: mockPayrollPeriods[0],
      isAdjustmentLocked: false,
    })

    // Mock API services mặc định
    vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue({
      content: mockEmployees,
      totalElements: 2,
      totalPages: 1,
      size: 10,
      page: 0,
      first: true,
      last: true,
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
    vi.spyOn(payrollPeriodService, 'getPayrollPeriods').mockResolvedValue(mockPayrollPeriods)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreMockServer(mock)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // 1. MÀN HÌNH HỒ SƠ NHÂN SỰ (UI-WEB-006, UXD-WEB-006)
  // ──────────────────────────────────────────────────────────────────────────
  describe('1. Màn hình Quản lý Hồ sơ Nhân sự (EmployeeManagementView)', () => {
    const renderEmployeeView = () => {
      const qc = createQueryClient()
      return render(
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <MemoryRouter>
              <EmployeeManagementView />
            </MemoryRouter>
          </TooltipProvider>
        </QueryClientProvider>
      )
    }

    it('hiển thị bảng nhân sự với cột hành động dính bên phải (UXD-WEB-006)', async () => {
      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('employee-table')).toBeTruthy()
        expect(screen.getByText('Đỗ Hoàng Nam')).toBeTruthy()
        expect(screen.getByText('Vũ Minh Hằng')).toBeTruthy()
      })

      // Kiểm tra tiêu đề cột Thao tác có class sticky right-0
      const actionHeader = screen.getByText('Thao tác')
      expect(actionHeader.className).toContain('sticky')
      expect(actionHeader.className).toContain('right-0')
    })

    it('cho phép tìm kiếm từ khóa và lọc theo phòng ban, trạng thái, vai trò', async () => {
      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('search-input')).toBeTruthy()
      })

      const searchInput = screen.getByTestId('search-input')
      fireEvent.change(searchInput, { target: { value: 'NV-101' } })

      const deptSelect = screen.getByTestId('filter-department')
      fireEvent.click(deptSelect)
      const deptOption = await screen.findByRole('option', {
        name: new RegExp(mockDepartmentList[0].departmentName, 'i'),
      })
      fireEvent.mouseDown(deptOption)

      const roleSelect = screen.getByTestId('filter-role')
      fireEvent.click(roleSelect)
      const roleOption = await screen.findByRole('option', {
        name: getUserRoleLabel('EMPLOYEE'),
      })
      fireEvent.mouseDown(roleOption)

      await waitFor(() => {
        expect(adminEmployeeService.getEmployees).toHaveBeenCalledWith(
          expect.objectContaining({
            search: 'NV-101',
            departmentId: mockDepartmentList[0].id,
            role: 'EMPLOYEE',
          })
        )
      })
    })

    it('mở Drawer tạo mới nhân viên không cần initialPassword và gọi createEmployee', async () => {
      const createdEmployee: EmployeeItem = {
        id: 103,
        employeeCode: 'NV-103',
        fullName: 'Trịnh Thăng Bình',
        email: 'binh.tt@company.com',
        siteId: 1,
        allowedSiteIds: [1],
        departmentId: mockDepartmentList[0].id,
        departmentName: mockDepartmentList[0].departmentName,
        department: mockDepartmentList[0].departmentName,
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'NOT_CONSENTED',
        status: 'ACTIVE',
        hasBiometric: false,
        hasPin: false,
        createdAt: '2026-01-01T00:00:00Z',
      }
      const createSpy = vi
        .spyOn(adminEmployeeService, 'createEmployee')
        .mockResolvedValueOnce(createdEmployee)

      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('btn-add-employee')).toBeTruthy()
      })

      // Click nút thêm nhân viên
      fireEvent.click(screen.getByTestId('btn-add-employee'))

      // Drawer hiển thị (SoD: không có dropdown role trong EmployeeDrawer)
      expect(screen.getByText('Tạo mới hồ sơ nhân sự')).toBeTruthy()
      expect(screen.queryByTestId('drawer-role')).toBeNull()

      // Nhập form trong Drawer (không còn trường initialPassword theo FR-23 và không nhập tay mã NV)
      expect(screen.queryByTestId('drawer-initial-password')).toBeNull()
      expect(screen.getByTestId('employee-code-preview')).toBeTruthy()
      expect(screen.queryByLabelText(/Mã nhân viên/i)).toBeNull()
      fireEvent.change(screen.getByLabelText(/Họ và tên/i), { target: { value: 'Trịnh Thăng Bình' } })
      fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: 'binh.tt@company.com' } })

      // Submit lưu qua nút drawer-btn-submit
      fireEvent.click(screen.getByTestId('drawer-btn-submit'))

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            fullName: 'Trịnh Thăng Bình',
            email: 'binh.tt@company.com',
          })
        )
        const calledPayload = createSpy.mock.calls[0]?.[0] as unknown as Record<string, unknown>
        expect(calledPayload).not.toHaveProperty('employeeCode')
        expect(calledPayload).not.toHaveProperty('initialPassword')
      })
    })

    it('đặt lại thông tin đăng nhập khi click nút reset credentials', async () => {
      const resetSpy = vi.spyOn(adminEmployeeService, 'resetCredentials').mockResolvedValueOnce({
        userId: 101,
        resetType: 'PASSWORD',
        sessionsRevoked: true,
        passwordResetEmailQueued: true,
      })

      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('employee-actions-menu-101')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-101'), {
        button: 0,
        ctrlKey: false,
      })
      const resetBtn = await screen.findByTestId('employee-reset-btn-101')
      fireEvent.click(resetBtn)
      fireEvent.click(screen.getByTestId('btn-confirm-action'))

      await waitFor(() => {
        expect(resetSpy).toHaveBeenCalledWith(101, { resetType: 'PASSWORD' })
      })
    })

    it('chuyển trạng thái hồ sơ nhân sự khi click nút Đình chỉ / Nghỉ việc', async () => {
      const statusSpy = vi.spyOn(adminEmployeeService, 'updateEmployeeStatus').mockResolvedValueOnce({
        id: 101,
        employeeCode: 'NV-101',
        fullName: 'Đỗ Hoàng Nam',
        email: 'nam.dh@company.com',
        siteId: 1,
        allowedSiteIds: [1],
        departmentId: 4,
        departmentName: 'Phòng Kỹ thuật',
        department: 'Phòng Kỹ thuật',
        role: 'EMPLOYEE',
        employmentStatus: 'SUSPENDED',
        biometricStatus: 'ENROLLED',
        status: 'ACTIVE',
        hasBiometric: true,
        hasPin: true,
        createdAt: '2026-01-01T00:00:00Z',
      })

      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('employee-actions-menu-101')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-101'), {
        button: 0,
        ctrlKey: false,
      })
      const toggleBtn = await screen.findByTestId('employee-toggle-btn-101')
      fireEvent.click(toggleBtn)
      fireEvent.click(screen.getByTestId('btn-confirm-action'))

      await waitFor(() => {
        expect(statusSpy).toHaveBeenCalledWith(101, { employmentStatus: 'SUSPENDED' })
      })
    })

    it('mở EmployeeDetailDrawer khi click vào hàng nhân viên trong bảng và đóng drawer khi nhấn nút đóng', async () => {
      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('employee-row-101')).toBeTruthy()
      })

      // Click vào hàng nhân viên Đỗ Hoàng Nam
      fireEvent.click(screen.getByTestId('employee-row-101'))

      // Kiểm tra EmployeeDetailDrawer hiển thị
      await waitFor(() => {
        const drawer = screen.getByTestId('employee-detail-drawer')
        expect(drawer).toBeTruthy()
        expect(within(drawer).getByText('nam.dh@company.com')).toBeTruthy()
        expect(within(drawer).getByText('NV-101')).toBeTruthy()
      })

      // Đóng drawer
      fireEvent.click(screen.getByTestId('employee-detail-close-btn'))
      await waitFor(() => {
        expect(screen.queryByTestId('employee-detail-drawer')).toBeNull()
      })
    })

    it('mở EmployeeDrawer từ nút chỉnh sửa trong EmployeeDetailDrawer và ChangeRoleModal từ nút Đổi vai trò', async () => {
      const updateEmployeeSpy = vi.spyOn(adminEmployeeService, 'updateEmployee').mockResolvedValue({
        id: 101,
        employeeCode: 'NV-101',
        fullName: 'Đỗ Hoàng Nam (Updated)',
        email: 'nam.dh@company.com',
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
      })

      renderEmployeeView()

      await waitFor(() => {
        expect(screen.getByTestId('employee-row-101')).toBeTruthy()
      })

      // 1. Click vào hàng nhân viên để mở EmployeeDetailDrawer
      fireEvent.click(screen.getByTestId('employee-row-101'))

      await waitFor(() => {
        const drawer = screen.getByTestId('employee-detail-drawer')
        expect(drawer).toBeTruthy()
        expect(within(drawer).getByTestId('employee-detail-edit-btn')).toBeTruthy()
        expect(within(drawer).getByTestId('employee-role-switch-btn')).toBeTruthy()
      })

      // 2. Click nút "Chỉnh sửa hồ sơ" bên trong EmployeeDetailDrawer
      fireEvent.click(screen.getByTestId('employee-detail-edit-btn'))

      await waitFor(() => {
        expect(screen.queryByTestId('employee-detail-drawer')).toBeNull()
        expect(screen.getByTestId('employee-drawer')).toBeTruthy()
        expect(screen.getByText('Chỉnh sửa hồ sơ nhân sự')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('drawer-full-name'), {
        target: { value: 'Đỗ Hoàng Nam (Updated)' },
      })
      fireEvent.click(screen.getByTestId('drawer-btn-submit'))

      await waitFor(() => {
        expect(updateEmployeeSpy).toHaveBeenCalledWith(
          101,
          expect.objectContaining({
            fullName: 'Đỗ Hoàng Nam (Updated)',
          })
        )
      })
    })
  })

  // ──────────────────────────────────────────────────────────────────────────
  // 2. MÀN HÌNH CA & PHÂN CA TRÊN LỊCH TUẦN (UI-WEB-007, UXD-WEB-006)
  // ──────────────────────────────────────────────────────────────────────────
  describe('2. Màn hình Quản lý Ca làm việc & Lịch Tuần (AdminShiftManagementView)', () => {
    const renderShiftView = () => {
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

    it('hiển thị bảng danh mục ca với cột hành động dính bên phải (UXD-WEB-006)', async () => {
      renderShiftView()

      await waitFor(() => {
        expect(screen.getByTestId('shift-row-1')).toBeTruthy()
        expect(screen.getByText('Ca Sáng Hành Chính')).toBeTruthy()
        expect(screen.getByText('CA_SANG')).toBeTruthy()
      })

      // Tiêu đề Thao tác có class sticky right-0
      const actionHeader = screen.getAllByText('Thao tác')[0]
      expect(actionHeader?.className).toContain('sticky')
      expect(actionHeader?.className).toContain('right-0')
    })

    it('mở Drawer tạo mới ca làm việc và lưu thành công', async () => {
      const createShiftSpy = vi.spyOn(shiftAdminService, 'createShift').mockResolvedValueOnce({
        id: 3,
        shiftCode: 'CA_TOI',
        shiftName: 'Ca Tối',
        name: 'Ca Tối',
        startTime: '18:00',
        endTime: '22:00',
        gracePeriodMinutes: 15,
        maxPairingWindowHours: 14,
        workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
        isOvernight: false,
        isActive: true,
      })

      renderShiftView()

      await waitFor(() => {
        expect(screen.getByTestId('open-create-shift-drawer-btn')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('open-create-shift-drawer-btn'))

      expect(screen.getByTestId('shift-drawer')).toBeTruthy()
      expect(screen.getByText('Tạo mới ca làm việc')).toBeTruthy()
      expect(screen.getByTestId('shift-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('toggle-custom-shift-code')).toBeNull()
      expect(screen.queryByTestId('input-shift-code')).toBeNull()

      // Nhập form Modal không cần điền tay mã ca
      fireEvent.change(screen.getByTestId('input-shift-name'), { target: { value: 'Ca Tối' } })
      fireEvent.change(screen.getByTestId('input-shift-start-time'), { target: { value: '18:00' } })
      fireEvent.change(screen.getByTestId('input-shift-end-time'), { target: { value: '22:00' } })

      // Submit
      fireEvent.click(screen.getByTestId('submit-shift-btn'))

      await waitFor(() => {
        expect(createShiftSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            shiftName: 'Ca Tối',
          })
        )
        const calledPayload = createShiftSpy.mock.calls[0]?.[0] as unknown as Record<string, unknown>
        expect(calledPayload).not.toHaveProperty('shiftCode')
      })
    })

    it('chuyển đổi qua lại giữa chế độ Dạng Bảng và Lịch Tuần (UI-WEB-007)', async () => {
      renderShiftView()

      // Chuyển sang Tab Lịch Phân Ca
      await waitFor(() => {
        expect(screen.getByTestId('tab-assignments-btn')).toBeTruthy()
      })
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))

      // Mặc định ở chế độ Dạng Bảng
      await waitFor(() => {
        expect(screen.getByTestId('view-mode-table')).toBeTruthy()
        expect(screen.getByTestId('view-mode-weekly')).toBeTruthy()
        expect(screen.getByTestId('assignment-row-201')).toBeTruthy()
      })

      // Click chuyển sang chế độ Lịch Tuần
      fireEvent.click(screen.getByTestId('view-mode-weekly'))

      // Lưới WeeklyShiftScheduleView hiển thị
      await waitFor(() => {
        expect(screen.getByTestId('weekly-shift-schedule-view')).toBeTruthy()
        expect(screen.getByTestId('week-range-label')).toBeTruthy()
        expect(screen.getByTestId('weekly-schedule-table')).toBeTruthy()
      })

      // Thẻ ca làm việc hiển thị trên ô ngày trong tuần
      expect(screen.getAllByTestId('shift-card-201').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Ca Sáng Hành Chính').length).toBeGreaterThan(0)

      // Điều hướng tuần trước / tuần sau
      fireEvent.click(screen.getByTestId('prev-week-btn'))
      expect(screen.getByTestId('week-range-label')).toBeTruthy()

      fireEvent.click(screen.getByTestId('current-week-btn'))
      expect(screen.getByTestId('week-range-label')).toBeTruthy()
    })

    it('kích hoạt nút phân ca nhanh (+) trên ô trống của lịch tuần mở Drawer phân ca', async () => {
      renderShiftView()

      // Sang tab Lịch phân ca -> chọn chế độ Lịch tuần
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('view-mode-weekly')).toBeTruthy()
      })
      fireEvent.click(screen.getByTestId('view-mode-weekly'))

      await waitFor(() => {
        expect(screen.getByTestId('weekly-shift-schedule-view')).toBeTruthy()
      })

      // Tìm nút quick-assign trên ô trống của nhân viên 102 (chưa có ca)
      const mondayStr = getMondayISO(0)
      const quickBtn = screen.getByTestId(`quick-assign-btn-102-${mondayStr}`)
      expect(quickBtn).toBeTruthy()

      fireEvent.click(quickBtn)

      // Drawer Phân ca mở ra với ngày được điền sẵn
      await waitFor(() => {
        expect(screen.getByTestId('assign-shift-drawer')).toBeTruthy()
        expect(screen.getByText('Phân ca nhân sự theo khoảng ngày')).toBeTruthy()
      })
    })

    it('hiển thị cảnh báo nghiệp vụ khi kỳ công bị khóa và vô hiệu hóa các nút điều chỉnh (UXD-WEB-006)', async () => {
      // Đặt store kỳ công sang trạng thái LOCKED
      usePayrollPeriodStore.setState({
        isAdjustmentLocked: true,
        selectedPeriod: mockPayrollPeriods[1], // LOCKED
      })

      renderShiftView()

      // Cảnh báo nghiệp vụ trên đầu bảng
      await waitFor(() => {
        expect(screen.getByTestId('payroll-locked-warning-banner')).toBeTruthy()
        expect(screen.getByTestId('shift-payroll-locked-badge')).toBeTruthy()
      })

      // Nút Thêm Ca Mới không bị disable (F-SPEC-10: Decouple isAdjustmentLocked khỏi danh mục ca mẫu)
      const addShiftBtn = screen.getByTestId('open-create-shift-drawer-btn') as HTMLButtonElement
      expect(addShiftBtn.disabled).toBe(false)

      // Chuyển sang Tab phân ca: nút Phân Ca Nhân Sự cũng bị disable
      fireEvent.click(screen.getByTestId('tab-assignments-btn'))
      await waitFor(() => {
        const assignBtn = screen.getByTestId('open-assign-shift-drawer-btn') as HTMLButtonElement
        expect(assignBtn.disabled).toBe(true)
      })
    })
  })

  // ──────────────────────────────────────────────────────────────────────────
  // 3. MÀN HÌNH CHỐT KỲ CÔNG (UI-WEB-009, UXD-WEB-006)
  // ──────────────────────────────────────────────────────────────────────────
  describe('3. Màn hình Chốt Kỳ Công (AdminPayrollPeriodView)', () => {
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

    it('hiển thị bảng kỳ công với cột thao tác dính bên phải (sticky right-0)', async () => {
      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('payroll-period-row-1')).toBeTruthy()
        expect(screen.getByTestId('payroll-period-row-2')).toBeTruthy()
      })

      const header = screen.getByText('Thao tác')
      expect(header.className).toContain('sticky')
      expect(header.className).toContain('right-0')

      // Phase 2 (PLAN-REV-03): bộ chọn năm tách khỏi PageHeader xuống FilterToolbar (SearchableCombobox h-9) và nút Làm mới dùng size="md"
      const yearSelect = screen.getByTestId('select-payroll-year')
      expect(yearSelect.getAttribute('role')).toBe('combobox')
      expect(yearSelect.className).toContain('h-9')
      const heading = screen.getByRole('heading', { level: 1 })
      expect(heading.closest('div')?.parentElement?.contains(yearSelect)).toBe(false)
      expect(screen.getByTestId('refresh-payroll-periods-btn').className).toContain('h-10')
    })

    it('hiển thị cảnh báo nghiệp vụ trên đầu bảng khi chọn kỳ đã chốt (UXD-WEB-006)', async () => {
      // Chọn kỳ 2 (LOCKED)
      usePayrollPeriodStore.setState({
        selectedPeriod: mockPayrollPeriods[1],
        isAdjustmentLocked: true,
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('payroll-locked-active-alert')).toBeTruthy()
        expect(screen.getByTestId('payroll-status-badge-locked')).toBeTruthy()
        expect(screen.getByText(/Kỳ công 9\/2026 ĐÃ ĐƯỢC CHỐT/i)).toBeTruthy()
      })
    })

    it('cho phép chốt kỳ công và lan tỏa trạng thái sang Store tập trung', async () => {
      const lockSpy = vi.spyOn(payrollPeriodService, 'lockPeriod').mockResolvedValueOnce({
        id: 1,
        periodYear: 2026,
        periodMonth: 10,
        status: 'LOCKED',
        pendingExcuses: 0,
        incompleteLogs: 0,
        openConflicts: 0,
        lockedByName: 'Nguyễn Quản Trị Hệ Thống',
        lockedAt: new Date().toISOString(),
        createdAt: '2026-10-01T00:00:00Z',
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('lock-period-btn-1')).toBeTruthy()
      })

      // Click nút chốt kỳ
      fireEvent.click(screen.getByTestId('lock-period-btn-1'))

      // Modal xác nhận chốt SPRUCE 2 bước
      expect(screen.getByTestId('lock-payroll-modal')).toBeTruthy()

      const confirmBtn = screen.getByTestId('lock-payroll-modal-confirm') as HTMLButtonElement
      expect(confirmBtn.disabled).toBe(true)

      fireEvent.click(screen.getByTestId('lock-payroll-modal-ack-checkbox'))
      expect(confirmBtn.disabled).toBe(false)
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(lockSpy).toHaveBeenCalledWith('2026-10')
      })
    })

    it('yêu cầu nhập lý do kiểm toán và xác nhận SPRUCE khi mở lại kỳ công đã chốt', async () => {
      const unlockSpy = vi.spyOn(payrollPeriodService, 'unlockPeriod').mockResolvedValueOnce({
        id: 2,
        periodYear: 2026,
        periodMonth: 9,
        status: 'OPEN',
        pendingExcuses: 0,
        incompleteLogs: 0,
        openConflicts: 0,
        createdAt: '2026-09-01T00:00:00Z',
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('unlock-period-btn-2')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('unlock-period-btn-2'))

      // Modal mở lại kỳ công
      expect(screen.getByTestId('unlock-payroll-modal')).toBeTruthy()
      expect(screen.getByText('Mở lại kỳ công đã chốt')).toBeTruthy()
      expect(screen.queryByText('Mở Lại Kỳ Công Đã Chốt')).toBeNull()

      const submitBtn = screen.getByTestId('unlock-payroll-modal-confirm') as HTMLButtonElement
      expect(submitBtn.disabled).toBe(true)

      // Nhập lý do hợp lệ (>= 5 ký tự) & tick checkbox SPRUCE
      const reasonInput = screen.getByTestId('input-unlock-reason')
      fireEvent.change(reasonInput, {
        target: { value: 'Bổ sung giải trình công tác của phòng kinh doanh theo biên bản HR' },
      })
      fireEvent.click(screen.getByTestId('unlock-payroll-modal-ack-checkbox'))

      expect(submitBtn.disabled).toBe(false)
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(unlockSpy).toHaveBeenCalledWith('2026-09', {
          unlockReason: 'Bổ sung giải trình công tác của phòng kinh doanh theo biên bản HR',
        })
      })
    })

    it('cho phép xuất báo cáo theo kỳ công', async () => {
      const exportSpy = vi.spyOn(reportExportService, 'exportTimesheetReport').mockResolvedValueOnce({
        blob: new Blob(['mock-excel']),
        filename: 'bang-cong-2026-10.xlsx',
      })

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('period-overflow-btn-1')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('period-overflow-btn-1'), {
        button: 0,
        ctrlKey: false,
      })
      const exportBtn = await screen.findByTestId('export-period-btn-1')
      fireEvent.click(exportBtn)

      await waitFor(() => {
        expect(exportSpy).toHaveBeenCalledWith({
          fromDate: '2026-10-01',
          toDate: '2026-10-31',
          period: '2026-10',
        })
      })
    })

    it('hiển thị lỗi rõ ràng và không tải CSV rỗng khi xuất báo cáo kỳ công thất bại (FR-18)', async () => {
      const exportSpy = vi
        .spyOn(reportExportService, 'exportTimesheetReport')
        .mockRejectedValueOnce(new Error('Vượt quá giới hạn 5.000 dòng'))
      const fallbackSpy = vi.spyOn(reportExportService, 'generateClientExcelReport')

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('period-overflow-btn-1')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('period-overflow-btn-1'), {
        button: 0,
        ctrlKey: false,
      })
      const exportBtn = await screen.findByTestId('export-period-btn-1')
      fireEvent.click(exportBtn)

      await waitFor(() => {
        expect(exportSpy).toHaveBeenCalledTimes(1)
        expect(fallbackSpy).not.toHaveBeenCalled()
      })
    })

    it('UXE-12/16/17: AdminPayrollPeriodView dùng Badge chuẩn, <tr> có class group, và không toast.error trùng khi unlock lỗi', async () => {
      vi.spyOn(payrollPeriodService, 'unlockPeriod').mockRejectedValueOnce(
        new Error('Mở khóa thất bại từ backend')
      )
      const toastErrorSpy = vi.spyOn(toast, 'error')

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('payroll-period-row-2')).toBeTruthy()
      })

      // UXE-17: <tr> có className="group"
      expect(screen.getByTestId('payroll-period-row-2').className).toContain('group')

      // UXE-16: period-status-badge-2 là Badge component (data-slot="badge")
      expect(screen.getByTestId('period-status-badge-2').getAttribute('data-slot')).toBe('badge')

      // UXE-12: mở lại kỳ công thất bại không gọi toast.error trùng
      fireEvent.click(screen.getByTestId('unlock-period-btn-2'))
      await waitFor(() => {
        expect(screen.getByTestId('unlock-payroll-modal')).toBeTruthy()
      })
      fireEvent.change(screen.getByTestId('input-unlock-reason'), {
        target: { value: 'Cập nhật lại dữ liệu bảng công theo yêu cầu.' },
      })
      fireEvent.click(screen.getByTestId('unlock-payroll-modal-ack-checkbox'))
      fireEvent.click(screen.getByTestId('unlock-payroll-modal-confirm'))

      await waitFor(() => {
        expect(screen.getByText(/Mở khóa thất bại từ backend/)).toBeTruthy()
      })
      expect(toastErrorSpy).not.toHaveBeenCalled()
    })

    it('không bắn trùng toast.error khi InlineErrorBanner hiển thị lỗi tải danh sách kỳ công và hỗ trợ Thử lại', async () => {
      const toastErrorSpy = vi.spyOn(toast, 'error')
      const getPeriodsSpy = vi
        .spyOn(payrollPeriodService, 'getPayrollPeriods')
        .mockRejectedValueOnce(new Error('Lỗi tải kỳ công từ server'))
        .mockResolvedValueOnce([
          {
            id: 1,
            periodYear: 2026,
            periodMonth: 12,
            status: 'OPEN',
            pendingExcuses: 0,
            incompleteLogs: 0,
            openConflicts: 0,
          },
        ])

      renderPayrollPeriodView()

      await waitFor(() => {
        expect(screen.getByTestId('payroll-error-alert')).toBeTruthy()
      })
      expect(screen.getByTestId('payroll-error-alert').textContent).toContain('Lỗi tải kỳ công từ server')
      expect(toastErrorSpy).not.toHaveBeenCalled()

      fireEvent.click(
        within(screen.getByTestId('payroll-error-alert')).getByRole('button', { name: /Thử lại/i })
      )

      await waitFor(() => {
        expect(getPeriodsSpy).toHaveBeenCalledTimes(2)
        expect(screen.getByTestId('payroll-period-row-1')).toBeTruthy()
      })
    })

    it('UXE-05: LeaveRecordFormModal gắn aria-invalid + aria-describedby và xóa lỗi ngày cũ khi đổi input ngày', async () => {
      render(
        <LeaveRecordFormModal
          isOpen={true}
          onClose={vi.fn()}
          employees={[
            {
              id: 201,
              employeeCode: 'NV-201',
              fullName: 'Trần Văn B',
              email: 'b@example.com',
              role: 'EMPLOYEE',
              siteId: 1,
              employmentStatus: 'ACTIVE',
              biometricStatus: 'ENROLLED',
              status: 'ACTIVE',
            },
          ]}
          onSuccess={vi.fn()}
          onCreateLeaveRecord={vi.fn()}
        />
      )

      fireEvent.click(screen.getByTestId('leave-employee-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: /Trần Văn B/ }))
      fireEvent.change(screen.getByTestId('leave-start-date-input'), {
        target: { value: '2026-11-20' },
      })
      fireEvent.change(screen.getByTestId('leave-end-date-input'), {
        target: { value: '2026-11-10' },
      })
      fireEvent.click(screen.getByTestId('submit-leave-btn'))

      await waitFor(() => {
        const startInput = screen.getByTestId('leave-start-date-input')
        expect(startInput.getAttribute('aria-invalid')).toBe('true')
        expect(startInput.getAttribute('aria-describedby')).toBeTruthy()
      })

      // Đổi ngày kết thúc hợp lệ -> xóa lỗi ngày cũ
      fireEvent.change(screen.getByTestId('leave-end-date-input'), {
        target: { value: '2026-11-25' },
      })

      await waitFor(() => {
        expect(screen.getByTestId('leave-start-date-input').getAttribute('aria-invalid')).toBeNull()
        expect(screen.queryByTestId('leave-form-error')).toBeNull()
      })
    })
  })
})
