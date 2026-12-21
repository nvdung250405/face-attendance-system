/**
 * Integration tests cho AdminShiftManagementView [UI-07, FR-11, WEB-EVAL-08, WEB-EVAL-19].
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import { toast } from '@/components/ui'
import { AdminShiftManagementView } from '@/views/admin/AdminShiftManagementView'
import { shiftAdminService } from '@/services/shiftAdminService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type { EmployeeItem, EmployeeShiftAssignment, ShiftItem, SiteItem } from '@/types'

const mockSites: SiteItem[] = [
  { id: 1, siteCode: 'HQ', siteName: 'Trụ sở chính', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
]

const mockShifts: ShiftItem[] = [
  {
    id: 10,
    shiftCode: 'CA-SANG',
    shiftName: 'Ca Sáng',
    startTime: '08:00',
    endTime: '17:00',
    gracePeriodMinutes: 15,
    maxPairingWindowHours: 16,
    workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    isOvernight: false,
    isActive: true,
  },
]

const mockEmployees: EmployeeItem[] = [
  {
    id: 101,
    employeeCode: 'NV-001',
    fullName: 'Nguyễn Văn An',
    email: 'an@company.vn',
    role: 'EMPLOYEE',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    siteId: 1,
    departmentId: 1,
    departmentName: 'Kỹ thuật',
  },
]

const mockAssignments: EmployeeShiftAssignment[] = [
  {
    id: 501,
    userId: 101,
    employeeCode: 'NV-001',
    fullName: 'Nguyễn Văn An',
    shiftId: 10,
    shiftCode: 'CA-SANG',
    shiftName: 'Ca Sáng',
    effectiveFrom: '2026-12-01',
    effectiveTo: '2026-12-31',
  },
]

describe('AdminShiftManagementView Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    usePayrollPeriodStore.setState({
      periods: [],
      selectedPeriod: null,
      isAdjustmentLocked: false,
    })
    vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValue(mockSites)
    vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue(mockEmployees)
    vi.spyOn(shiftAdminService, 'getShifts').mockResolvedValue(mockShifts)
    vi.spyOn(shiftAdminService, 'getEmployeeShifts').mockResolvedValue({
      content: mockAssignments,
      totalElements: 1,
      totalPages: 1,
      page: 0,
      size: 10,
      first: true,
      last: true,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('hiển thị danh mục ca làm việc, chuyển tab phân ca và mở/đóng drawer tạo ca', async () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    // Mở drawer tạo ca mới
    fireEvent.click(screen.getByTestId('open-create-shift-drawer-btn'))
    expect(screen.getByText('Tạo mới ca làm việc')).toBeDefined()

    // Đóng drawer
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))

    // Chuyển sang tab Phân ca Nhân sự
    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('open-assign-shift-drawer-btn')).toBeDefined()
    })

    // Mở drawer phân ca
    fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('select-assign-shift')).toBeDefined()
    })
  })

  it('hiển thị lỗi và nút Thử lại khi tải danh mục ca thất bại (WEB-EVAL-08)', async () => {
    const toastErrorSpy = vi.spyOn(toast, 'error')
    const getShiftsSpy = vi
      .spyOn(shiftAdminService, 'getShifts')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(mockShifts)

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('shifts-error-alert')).toBeDefined()
    })
    expect(toastErrorSpy).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByTestId('shifts-error-alert')).getByRole('button', { name: /Thử lại/i }))

    await waitFor(() => {
      expect(getShiftsSpy).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })
  })

  it('hiển thị lỗi và nút Thử lại khi tải lịch phân ca thất bại (WEB-EVAL-08)', async () => {
    const toastErrorSpy = vi.spyOn(toast, 'error')
    const getAssignSpy = vi
      .spyOn(shiftAdminService, 'getEmployeeShifts')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        content: mockAssignments,
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 10,
        first: true,
        last: true,
      })

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('tab-assignments-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('assignments-error-alert')).toBeDefined()
    })
    expect(toastErrorSpy).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByTestId('assignments-error-alert')).getByRole('button', { name: /Thử lại/i }))

    await waitFor(() => {
      expect(getAssignSpy).toHaveBeenCalledTimes(2)
    })
  })

  it('khóa thao tác phân ca và hiển thị banner khi kỳ công bị chốt', async () => {
    usePayrollPeriodStore.setState({
      isAdjustmentLocked: true,
      selectedPeriod: {
        id: 1,
        periodYear: 2026,
        periodMonth: 12,
        status: 'LOCKED',
        pendingExcuses: 0,
        incompleteLogs: 0,
        openConflicts: 0,
      },
    })

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('shift-payroll-locked-badge')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    expect((screen.getByTestId('open-assign-shift-drawer-btn') as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => {
      expect((screen.getByTestId('edit-assignment-btn-501') as HTMLButtonElement).disabled).toBe(true)
    })
  })

  it('chỉnh sửa ngày kết thúc hiệu lực phân ca (PATCH effectiveTo), validate effectiveTo >= effectiveFrom và hỗ trợ đặt vô thời hạn (SYNC-04)', async () => {
    const updateSpy = vi
      .spyOn(shiftAdminService, 'updateEmployeeShift')
      .mockResolvedValueOnce({ ...mockAssignments[0], effectiveTo: '2026-12-25' })
      .mockResolvedValueOnce({ ...mockAssignments[0], effectiveTo: null })

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('edit-assignment-btn-501')).toBeDefined()
    })

    // Mở modal chỉnh sửa ngày kết thúc
    fireEvent.click(screen.getByTestId('edit-assignment-btn-501'))
    await waitFor(() => {
      expect(screen.getByTestId('edit-shift-assignment-modal')).toBeDefined()
    })

    // Validate effectiveTo < effectiveFrom ('2026-11-30' < '2026-12-01') -> chặn lưu
    const dateInput = screen.getByTestId('edit-assignment-effective-to-input') as HTMLInputElement
    fireEvent.change(dateInput, { target: { value: '2026-11-30' } })
    expect(
      screen.getByText('Ngày kết thúc hiệu lực phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.')
    ).toBeDefined()
    expect((screen.getByTestId('save-edit-assignment-btn') as HTMLButtonElement).disabled).toBe(true)
    expect(updateSpy).not.toHaveBeenCalled()

    // Cập nhật ngày hợp lệ -> gọi PATCH với { effectiveTo: '2026-12-25' }
    fireEvent.change(dateInput, { target: { value: '2026-12-25' } })
    expect((screen.getByTestId('save-edit-assignment-btn') as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByTestId('save-edit-assignment-btn'))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(501, { effectiveTo: '2026-12-25' })
    })
    await waitFor(() => {
      expect(screen.queryByTestId('edit-shift-assignment-modal')).toBeNull()
    })

    // Mở lại và chọn "Đặt vô thời hạn" -> gọi PATCH với { effectiveTo: null }
    fireEvent.click(screen.getByTestId('edit-assignment-btn-501'))
    await waitFor(() => {
      expect(screen.getByTestId('clear-effective-to-btn')).toBeDefined()
    })
    fireEvent.click(screen.getByTestId('clear-effective-to-btn'))
    fireEvent.click(screen.getByTestId('save-edit-assignment-btn'))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(501, { effectiveTo: null })
    })
  })

  it('hiển thị lỗi 409 PERIOD_LOCKED và SHIFT_OVERLAPPING khi cập nhật effectiveTo thất bại (SYNC-04)', async () => {
    vi.spyOn(shiftAdminService, 'updateEmployeeShift')
      .mockRejectedValueOnce({
        statusCode: 409,
        code: 'PERIOD_LOCKED',
        message: 'Kỳ công tháng 12/2026 đã chốt, không thể chỉnh sửa phân ca.',
        fieldErrors: {},
        isNetworkError: false,
      })
      .mockRejectedValueOnce({
        statusCode: 409,
        code: 'SHIFT_OVERLAPPING',
        message: 'Khoảng ngày phân ca bị chồng lấn với ca khác.',
        fieldErrors: {},
        isNetworkError: false,
      })

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('edit-assignment-btn-501')).toBeDefined()
    })

    fireEvent.click(screen.getByTestId('edit-assignment-btn-501'))
    await waitFor(() => {
      expect(screen.getByTestId('edit-assignment-effective-to-input')).toBeDefined()
    })

    // Case 1: 409 PERIOD_LOCKED
    fireEvent.change(screen.getByTestId('edit-assignment-effective-to-input'), {
      target: { value: '2026-12-28' },
    })
    fireEvent.click(screen.getByTestId('save-edit-assignment-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('edit-assignment-error-alert').textContent).toContain(
        'Kỳ công tháng 12/2026 đã chốt'
      )
    })

    // Case 2: 409 SHIFT_OVERLAPPING
    fireEvent.change(screen.getByTestId('edit-assignment-effective-to-input'), {
      target: { value: '2026-12-29' },
    })
    fireEvent.click(screen.getByTestId('save-edit-assignment-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('edit-assignment-error-alert').textContent).toContain(
        'chồng lấn'
      )
    })
  })

  it('UXE-06/13/17/29/32: kiểm tra touch target, effectiveTo tùy chọn, group row, giữ dialog xóa khi pending và khóa sửa/tạm dừng ca khi kỳ công chốt', async () => {
    vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue([
      ...mockEmployees,
      {
        id: 102,
        employeeCode: 'NV-002',
        fullName: 'Trần Thị Bình',
        email: 'binh@company.vn',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        siteId: 1,
        departmentId: 1,
        departmentName: 'Kỹ thuật',
      },
    ])
    vi.spyOn(shiftAdminService, 'getShifts').mockResolvedValue(mockShifts)
    vi.spyOn(shiftAdminService, 'getEmployeeShifts').mockResolvedValue({
      content: mockAssignments,
      totalElements: mockAssignments.length,
      totalPages: 1,
      page: 0,
      size: 100,
      first: true,
      last: true,
    })
    const assignSpy = vi.spyOn(shiftAdminService, 'assignShift').mockResolvedValue(mockAssignments[0])

    let resolveDelete: (() => void) | undefined
    vi.spyOn(shiftAdminService, 'removeShiftAssignment').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve
        })
    )

    // Kỳ công đang chốt -> UXE-32: ShiftCatalogTable khóa nút sửa/tạm dừng
    usePayrollPeriodStore.setState({
      isAdjustmentLocked: true,
      selectedPeriod: {
        id: 1,
        periodYear: 2026,
        periodMonth: 12,
        status: 'LOCKED',
        pendingExcuses: 0,
        incompleteLogs: 0,
        openConflicts: 0,
        lockedAt: '2026-12-31T00:00:00Z',
        lockedById: 1,
        lockedByName: 'Admin',
        unlockedAt: null,
        unlockedById: null,
        unlockedByName: null,
        unlockReason: null,
      },
    })

    const { rerender } = render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('shift-row-10')).toBeTruthy()
    })

    // UXE-17: <tr> có className="group"
    expect(screen.getByTestId('shift-row-10').className).toContain('group')

    // UXE-06: tab triggers có max-sm:min-h-[44px] max-sm:min-w-[44px]
    expect(screen.getByTestId('tab-shifts-btn').className).toContain('max-sm:min-h-[44px]')
    expect(screen.getByTestId('tab-assignments-btn').className).toContain('max-sm:min-h-[44px]')

    // UXE-32: nút sửa và tạm dừng ca bị disabled khi isAdjustmentLocked = true
    expect(screen.getByTestId('edit-shift-btn-10').hasAttribute('disabled')).toBe(true)
    expect(screen.getByTestId('toggle-shift-active-btn-10').hasAttribute('disabled')).toBe(true)

    // Mở khóa kỳ công để test UXE-06 (weekly quick-assign), UXE-13 (effectiveTo tùy chọn) và UXE-29 (delete dialog)
    usePayrollPeriodStore.setState({ isAdjustmentLocked: false, selectedPeriod: null })
    rerender(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('remove-assignment-btn-501')).toBeTruthy()
    })

    // UXE-06: Weekly view quick-assign-btn có focus-visible:opacity-100 min-h-[44px] min-w-[44px]
    fireEvent.click(screen.getByTestId('view-mode-weekly'))
    await waitFor(() => {
      const quickBtns = screen.getAllByTestId(/^quick-assign-btn-/)
      expect(quickBtns.length).toBeGreaterThan(0)
      expect(quickBtns[0].className).toContain('focus-visible:opacity-100')
      expect(quickBtns[0].className).toContain('min-h-[44px]')
      expect(quickBtns[0].className).toContain('min-w-[44px]')
    })

    // UXE-13: Mở AssignShiftDrawer từ quick-assign, chọn chế độ cá nhân, xóa effectiveTo và gửi -> gửi effectiveTo: null
    fireEvent.click(screen.getAllByTestId(/^quick-assign-btn-/)[0])
    await waitFor(() => {
      expect(screen.getByTestId('input-assign-end-date')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('mode-single-btn'))
    fireEvent.change(screen.getByTestId('input-assign-start-date'), {
      target: { value: '2027-01-10' },
    })
    fireEvent.change(screen.getByTestId('input-assign-end-date'), {
      target: { value: '' },
    })
    fireEvent.click(screen.getByTestId('submit-assign-shift-btn'))

    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          effectiveFrom: '2027-01-10',
          effectiveTo: null,
        })
      )
    })

    // Quay lại chế độ bảng để test UXE-29
    fireEvent.click(screen.getByTestId('view-mode-table'))
    await waitFor(() => {
      expect(screen.getByTestId('remove-assignment-btn-501')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('remove-assignment-btn-501'))
    await waitFor(() => {
      expect(screen.getByTestId('delete-assignment-confirm-dialog')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('confirm-remove-assignment-btn'))

    // Dialog vẫn mở trong khi API đang pending
    expect(screen.getByTestId('delete-assignment-confirm-dialog')).toBeTruthy()
    resolveDelete?.()
    await waitFor(() => {
      expect(screen.queryByTestId('delete-assignment-confirm-dialog')).toBeNull()
    })
  })

  it('UI-07: lazy-load tab assignments, lọc server activeOnly và lọc userId server-side qua SearchableCombobox', async () => {
    const getShiftsSpy = vi.spyOn(shiftAdminService, 'getShifts').mockResolvedValue(mockShifts)
    const getAssignSpy = vi.spyOn(shiftAdminService, 'getEmployeeShifts').mockResolvedValue({
      content: mockAssignments,
      totalElements: 1,
      totalPages: 1,
      page: 0,
      size: 20,
      first: true,
      last: true,
    })

    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(getShiftsSpy).toHaveBeenCalledTimes(1)
    })

    // Chưa mở tab assignments -> tuyệt đối không gọi getEmployeeShifts lúc mount
    expect(getAssignSpy).not.toHaveBeenCalled()

    // Bật bộ lọc server activeOnly
    fireEvent.click(screen.getByTestId('filter-shifts-active-only'))
    await waitFor(() => {
      expect(getShiftsSpy).toHaveBeenCalledWith({ activeOnly: true })
    })

    // Chuyển sang tab assignments -> mới tải lười getEmployeeShifts
    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(getAssignSpy).toHaveBeenCalledTimes(1)
    })

    // Chọn nhân sự qua SearchableCombobox -> truyền userId server-side
    const userCombobox = screen.getByTestId('filter-assigned-user-select')
    fireEvent.click(userCombobox)
    const empOption = await screen.findByRole('option', { name: /NV-001/i })
    fireEvent.mouseDown(empOption)

    await waitFor(() => {
      expect(getAssignSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          userId: 101,
        })
      )
    })
  })

  it('Phase 3 layout: PageHeader nút size="md" Sentence case, TabBarList/TabBarTrigger Sentence case và thanh lọc đồng cỡ h-9', async () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    // Header buttons: đồng cỡ md (h-10) và Sentence case
    const refreshBtn = screen.getByTestId('refresh-shifts-btn')
    expect(refreshBtn.className).toContain('h-10')
    const createBtn = screen.getByTestId('open-create-shift-drawer-btn')
    expect(createBtn.textContent).toContain('Thêm ca mới')
    expect(createBtn.textContent).not.toContain('Thêm Ca Mới')

    // Tabs: Sentence case
    const shiftsTab = screen.getByTestId('tab-shifts-btn')
    const assignmentsTab = screen.getByTestId('tab-assignments-btn')
    expect(shiftsTab.textContent).toContain('Danh mục ca làm việc')
    expect(shiftsTab.textContent).not.toContain('Danh Mục Ca Làm Việc')
    expect(assignmentsTab.textContent).toContain('Lịch phân ca nhân sự')
    expect(assignmentsTab.textContent).not.toContain('Lịch Phân Ca Nhân Sự')

    // Chuyển sang tab phân ca -> kiểm tra nút header Sentence case + toolbar đồng cỡ h-9
    fireEvent.click(assignmentsTab)
    await waitFor(() => {
      expect(screen.getByTestId('open-assign-shift-drawer-btn')).toBeDefined()
    })
    const assignBtn = screen.getByTestId('open-assign-shift-drawer-btn')
    expect(assignBtn.textContent).toContain('Phân ca nhân sự')
    expect(assignBtn.textContent).not.toContain('Phân Ca Nhân Sự')

    expect(screen.getByTestId('filter-assigned-user-select').className).toContain('h-9')
    expect(screen.getByTestId('filter-assigned-user-select').className).toContain('rounded-lg')
    expect(screen.getByTestId('filter-assigned-site-select').className).toContain('h-9')
    expect(screen.getByTestId('filter-assigned-site-select').className).toContain('rounded-lg')
    expect(screen.getByTestId('filter-assigned-shift-select').className).toContain('h-9')
    expect(screen.getByTestId('filter-assigned-shift-select').className).toContain('max-sm:min-h-[44px]')
  })

  it('Final Polish: ShiftFormDrawer đóng bằng Esc, MultiSelectAssignSection đồng cỡ h-9 và delete-assignment-confirm-dialog dùng InAppConfirmDialog', async () => {
    render(
      <TooltipProvider>
        <MemoryRouter>
          <AdminShiftManagementView />
        </MemoryRouter>
      </TooltipProvider>
    )

    await waitFor(() => {
      expect(screen.getByText('Ca Sáng')).toBeDefined()
    })

    // 1. ShiftFormDrawer đóng bằng phím Escape khi form chưa chỉnh sửa
    fireEvent.click(screen.getByTestId('open-create-shift-drawer-btn'))
    const shiftDrawer = screen.getByTestId('shift-drawer')
    expect(shiftDrawer).toBeDefined()
    fireEvent.keyDown(shiftDrawer, { key: 'Escape', code: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByTestId('shift-drawer')).toBeNull()
    })

    // 2. MultiSelectAssignSection: dropdown lọc phòng ban đồng cỡ h-9 + nhãn Sentence case
    fireEvent.click(screen.getByTestId('tab-assignments-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('open-assign-shift-drawer-btn')).toBeDefined()
    })
    fireEvent.click(screen.getByTestId('open-assign-shift-drawer-btn'))
    await waitFor(() => {
      expect(screen.getByTestId('mode-multi-btn')).toBeDefined()
    })
    fireEvent.click(screen.getByTestId('mode-multi-btn'))
    expect(screen.getByText('Danh sách nhân sự áp dụng')).toBeDefined()
    const deptFilter = screen.getByTestId('filter-multi-dept-select')
    expect(deptFilter.className).toContain('h-9')
    expect(deptFilter.className).toContain('max-sm:min-h-[44px]')

    // Đóng AssignShiftDrawer bằng nút Đóng
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))
    await waitFor(() => {
      expect(screen.queryByTestId('assign-shift-drawer')).toBeNull()
    })

    // 3. delete-assignment-confirm-dialog dùng InAppConfirmDialog
    await waitFor(() => {
      expect(screen.getByTestId('remove-assignment-btn-501')).toBeDefined()
    })
    fireEvent.click(screen.getByTestId('remove-assignment-btn-501'))
    await waitFor(() => {
      expect(screen.getByTestId('delete-assignment-confirm-dialog')).toBeDefined()
    })
    expect(screen.getByText('Xác nhận hủy phân ca')).toBeDefined()
    expect(screen.getByTestId('confirm-remove-assignment-btn').textContent).toContain('Hủy phân ca')
    fireEvent.click(screen.getByTestId('in-app-confirm-cancel-btn'))
    await waitFor(() => {
      expect(screen.queryByTestId('delete-assignment-confirm-dialog')).toBeNull()
    })
  })
})
