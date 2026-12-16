/**
 * Integration tests cho EmployeeManagementView [UI-04, FR-19, WEB-EVAL-08, WEB-EVAL-09, WEB-EVAL-19].
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import { EmployeeManagementView } from '@/views/admin/EmployeeManagementView'
import { EmployeeTable, EmployeeDetailDrawer, EmployeeDrawer } from '@/components/account'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/components/ui'
import type { DepartmentItem, EmployeeItem, SiteItem } from '@/types'

const mockSites: SiteItem[] = [
  { id: 1, siteCode: 'HQ', siteName: 'Trụ sở chính', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
]

const mockDepartments: DepartmentItem[] = [
  { id: 1, departmentCode: 'ENG', departmentName: 'Kỹ thuật', siteId: 1, isActive: true },
]

const mockEmployees: EmployeeItem[] = [
  {
    id: 1,
    employeeCode: 'AD-001',
    fullName: 'Trần Quản Trị',
    email: 'admin1@company.vn',
    role: 'ADMIN',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    siteId: 1,
    departmentId: 1,
    departmentName: 'Kỹ thuật',
  },
  {
    id: 2,
    employeeCode: 'NV-002',
    fullName: 'Lê Nhân Viên',
    email: 'nv2@company.vn',
    role: 'EMPLOYEE',
    employmentStatus: 'ACTIVE',
    biometricStatus: 'NOT_CONSENTED',
    siteId: 1,
    departmentId: 1,
    departmentName: 'Kỹ thuật',
  },
]

const renderUi = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)

describe('EmployeeManagementView Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      user: {
        id: 99,
        employeeCode: 'AD-099',
        fullName: 'Super Admin',
        email: 'super@company.vn',
        role: 'ADMIN',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        siteId: 1,
      },
      isAuthenticated: true,
    })
    vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValue(mockSites)
    vi.spyOn(siteDepartmentService, 'listDepartments').mockResolvedValue(mockDepartments)
    vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue({
      content: mockEmployees,
      totalElements: 2,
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

  it('hiển thị danh sách nhân sự, mở chi tiết, drawer tạo mới và modal nhập hàng loạt', async () => {
    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Trần Quản Trị')).toBeDefined()
      expect(screen.getByText('Lê Nhân Viên')).toBeDefined()
    })

    const h1s = screen.getAllByRole('heading', { level: 1 })
    expect(h1s).toHaveLength(1)
    expect(h1s[0].textContent).toBe('Hồ sơ nhân sự')
    expect(screen.queryByText(/\(Sites\)|RBAC/i)).toBeNull()

    // Mở drawer thêm nhân viên
    fireEvent.click(screen.getByTestId('btn-add-employee'))
    expect(screen.getByText('Tạo mới hồ sơ nhân sự')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }))

    // Mở modal nhập hàng loạt
    fireEvent.click(screen.getByTestId('btn-bulk-import-employees'))
    expect(screen.getByTestId('bulk-import-employees-modal')).toBeDefined()
    fireEvent.click(screen.getByTestId('bulk-import-close-btn'))
  })

  it('hiển thị lỗi và nút Thử lại khi tải danh sách nhân sự thất bại', async () => {
    const getSpy = vi
      .spyOn(adminEmployeeService, 'getEmployees')
      .mockRejectedValueOnce(new Error('Server unavailable'))
      .mockResolvedValueOnce({
        content: mockEmployees,
        totalElements: 2,
        totalPages: 1,
        page: 0,
        size: 10,
        first: true,
        last: true,
      })

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('employee-list-error')).toBeDefined()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledTimes(2)
      expect(screen.getByText('Trần Quản Trị')).toBeDefined()
    })
  })

  it('truy vấn activeAdminCount toàn cục không phân trang khi mở ChangeRoleModal cho ADMIN (WEB-EVAL-09)', async () => {
    const getSpy = vi
      .spyOn(adminEmployeeService, 'getEmployees')
      .mockImplementation(async (criteria) => {
        if (criteria?.role === 'ADMIN' && criteria?.employmentStatus === 'ACTIVE' && criteria?.size === 1) {
          return {
            content: [mockEmployees[0]],
            totalElements: 3, // Có 3 ADMIN trên toàn hệ thống dù trang hiện tại chỉ có 1
            totalPages: 3,
            page: 0,
            size: 1,
            first: true,
            last: false,
          }
        }
        return {
          content: mockEmployees,
          totalElements: 2,
          totalPages: 1,
          page: 0,
          size: 10,
          first: true,
          last: true,
        }
      })

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Trần Quản Trị')).toBeDefined()
    })

    fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-1'), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByTestId('employee-role-btn-1'))

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith({
        role: 'ADMIN',
        employmentStatus: 'ACTIVE',
        page: 0,
        size: 1,
      })
      // Vì totalElements = 3 > 1, không hiện cảnh báo last-admin-guard
      expect(screen.queryByTestId('change-role-last-admin-guard')).toBeNull()
    })
  })

  it('hiển thị toast tiếng Việt chuẩn và thông báo xếp hàng email đặt lại mật khẩu khi reset credentials (SYNC-02)', async () => {
    const toastSuccessSpy = vi.spyOn(toast, 'success')
    const resetSpy = vi.spyOn(adminEmployeeService, 'resetCredentials').mockResolvedValueOnce({
      userId: 2,
      resetType: 'BOTH',
      sessionsRevoked: true,
      passwordResetEmailQueued: true,
    })

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('employee-actions-menu-2')).toBeDefined()
    })

    fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-2'), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByTestId('employee-reset-btn-2'))

    // Không còn input nhập mật khẩu mới (FR-23)
    expect(screen.queryByTestId('reset-new-password-input')).toBeNull()
    expect(screen.getByTestId('reset-password-email-notice')).toBeDefined()

    fireEvent.click(screen.getByTestId('reset-type-select'))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Đặt lại cả mật khẩu và mã PIN' }))
    fireEvent.change(screen.getByTestId('reset-new-pin-input'), { target: { value: '654321' } })
    fireEvent.click(screen.getByTestId('btn-confirm-action'))

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledWith(2, { resetType: 'BOTH', newPin: '654321' })
      expect(toastSuccessSpy).toHaveBeenCalledWith(
        expect.stringContaining('mật khẩu và mã PIN')
      )
      expect(toastSuccessSpy).toHaveBeenCalledWith(
        expect.stringContaining('xếp hàng gửi email đặt lại mật khẩu nội bộ')
      )
    })

    const toastMessage = String(toastSuccessSpy.mock.calls[0]?.[0] ?? '')
    expect(toastMessage).not.toContain('BOTH')
    expect(toastMessage).not.toContain('PASSWORD')
  })

  it('UXE-01 & UXE-06 & UXE-07: mở EmployeeDetailDrawer qua nút link ở cột Mã NV, touch target & contrast đạt chuẩn', async () => {
    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Xem chi tiết hồ sơ Trần Quản Trị/ })).toBeTruthy()
    })

    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết hồ sơ Trần Quản Trị/ }))

    await waitFor(() => {
      expect(screen.getByTestId('employee-detail-drawer')).toBeTruthy()
    })

    // Khác tài khoản hiện tại -> thử mở drawer của NV-002 để kiểm tra nút Đổi vai trò
    fireEvent.click(screen.getByTestId('employee-detail-close-btn'))
    fireEvent.click(screen.getByRole('button', { name: /Xem chi tiết hồ sơ Lê Nhân Viên/ }))

    await waitFor(() => {
      expect(screen.getByTestId('employee-role-switch-btn')).toBeTruthy()
    })

    const roleBtn = screen.getByTestId('employee-role-switch-btn')
    expect(roleBtn.className).toContain('max-sm:min-h-[44px]')
    expect(roleBtn.className).toContain('max-sm:min-w-[44px]')
    const mailIcon = screen.getByTestId('employee-detail-drawer').querySelector('.lucide-mail')
    expect(mailIcon?.getAttribute('class') ?? '').toContain('text-slate-600')
    expect(mailIcon?.getAttribute('class') ?? '').not.toContain('text-slate-400')
  })

  it('UXE-12 & UXE-05: handleToggleStatus kiểm tra tổng ADMIN hoạt động toàn hệ thống để chặn đình chỉ ADMIN cuối cùng', async () => {
    const secondAdmin: EmployeeItem = {
      ...mockEmployees[0],
      id: 100,
      employeeCode: 'AD-100',
      fullName: 'Quản Trị Thứ Hai',
      email: 'admin100@company.vn',
    }
    vi.spyOn(adminEmployeeService, 'getEmployees').mockImplementation(async (params) => {
      if (params?.role === 'ADMIN' && params?.employmentStatus === 'ACTIVE') {
        return {
          content: [secondAdmin],
          page: 0,
          size: 1,
          totalElements: 1,
          totalPages: 1,
          first: true,
          last: true,
        }
      }
      return {
        content: [...mockEmployees, secondAdmin],
        page: 0,
        size: 10,
        totalElements: 3,
        totalPages: 1,
        first: true,
        last: true,
      }
    })

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('employee-actions-menu-100')).toBeTruthy()
    })

    fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-100'), { button: 0, ctrlKey: false })
    fireEvent.click(await screen.findByTestId('employee-toggle-btn-100'))

    await waitFor(() => {
      expect(screen.getByTestId('last-admin-status-guard')).toBeTruthy()
    })
  })

  it('UXE-13: EmployeeTable EmptyState hiển thị nút Thêm nhân sự khi không có bộ lọc và có onCreate', () => {
    const onCreate = vi.fn()
    renderUi(
      <EmployeeTable
        employees={[]}
        sites={mockSites}
        departments={mockDepartments}
        isLoading={false}
        actionLoadingId={null}
        page={0}
        pageSize={20}
        totalElements={0}
        hasActiveFilters={false}
        onCreate={onCreate}
        onPageChange={vi.fn()}
        onEdit={vi.fn()}
        onChangeRole={vi.fn()}
        onResetCredentials={vi.fn()}
        onToggleStatus={vi.fn()}
      />
    )

    const cta = screen.getByRole('button', { name: 'Thêm nhân sự' })
    fireEvent.click(cta)
    expect(onCreate).toHaveBeenCalledTimes(1)
  })

  it('UXE-05: EmployeeDrawer & SiteAssignmentMultiSelect gắn aria-invalid và aria-describedby khi có lỗi field', async () => {
    const onCreateEmployee = vi.fn().mockRejectedValueOnce({
      message: 'Dữ liệu không hợp lệ',
      fieldErrors: {
        siteId: 'Cơ sở không hợp lệ',
        departmentId: 'Phòng ban không hợp lệ',
      },
    })

    renderUi(
      <EmployeeDrawer
        isOpen={true}
        mode="create"
        sites={mockSites}
        departments={mockDepartments}
        onClose={vi.fn()}
        onCreateEmployee={onCreateEmployee}
        onSuccess={vi.fn()}
      />
    )

    expect(screen.getByTestId('employee-code-preview')).toBeTruthy()
    expect(screen.queryByTestId('drawer-employee-code')).toBeNull()

    fireEvent.change(screen.getByTestId('drawer-full-name'), { target: { value: 'Nguyễn Văn Test' } })
    fireEvent.change(screen.getByTestId('drawer-email'), { target: { value: 'test@company.vn' } })
    fireEvent.click(screen.getByTestId('drawer-btn-submit'))

    await waitFor(() => {
      expect(screen.getByText('Cơ sở không hợp lệ')).toBeTruthy()
    })

    const siteSelect = screen.getByTestId('drawer-site-id')
    expect(siteSelect.getAttribute('aria-invalid')).toBe('true')
    expect(siteSelect.getAttribute('aria-describedby')).toBe('drawer-site-id-error')

    const deptSelect = screen.getByTestId('drawer-department')
    expect(deptSelect.getAttribute('aria-invalid')).toBe('true')
    expect(deptSelect.getAttribute('aria-describedby')).toBe('drawer-department-error')
  })

  it('UXE-07: EmployeeDetailDrawer fallback khi không có employee dùng text-slate-600', () => {
    renderUi(
      <EmployeeDetailDrawer
        isOpen={true}
        employee={null}
        sites={mockSites}
        departments={mockDepartments}
        onClose={vi.fn()}
      />
    )
    const fallbackMsg = screen.getByText('Không có thông tin nhân sự được chọn.')
    expect(fallbackMsg.className).toContain('text-slate-600')
    expect(fallbackMsg.className).not.toContain('text-slate-400')
  })

  it('UXE-27: EmployeeTable cột thao tác bên phải dùng md:sticky md:right-0 thay vì sticky right-0', async () => {
    const { container } = renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByText('Trần Quản Trị')).toBeTruthy()
    })

    const actionHeader = container.querySelector('thead th:last-child')
    expect(actionHeader?.className).toContain('md:sticky')
    expect(actionHeader?.className).toContain('md:right-0')
    expect(actionHeader?.className).not.toMatch(/(^|\s)sticky(\s|$)/)

    const actionCell = container.querySelector('tbody tr:first-child td:last-child')
    expect(actionCell?.className).toContain('md:sticky')
    expect(actionCell?.className).toContain('md:right-0')
    expect(actionCell?.className).not.toMatch(/(^|\s)sticky(\s|$)/)
  })

  it('UXE-13: EmployeeManagementView nối onCreate vào EmployeeTable để hiện nút Thêm nhân viên khi danh sách rỗng', async () => {
    vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValueOnce({
      content: [],
      totalElements: 0,
      totalPages: 0,
      page: 0,
      size: 10,
      first: true,
      last: true,
    })

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    const emptyState = await screen.findByTestId('employee-empty-state')
    const createBtn = emptyState.querySelector('button')
    expect(createBtn).not.toBeNull()
    fireEvent.click(createBtn!)
    expect(screen.getByText('Tạo mới hồ sơ nhân sự')).toBeDefined()
  })

  it('UXE-10: EmployeeManagementView đồng bộ tham số status từ URL khi khởi tạo', async () => {
    const getSpy = vi.spyOn(adminEmployeeService, 'getEmployees')

    renderUi(
      <MemoryRouter initialEntries={['/admin/employees?status=TERMINATED']}>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          employmentStatus: 'TERMINATED',
        })
      )
    })
  })

  it('UI-04: SearchableCombobox lọc theo cơ sở (focus + mouseDown trên role="option") gửi siteId', async () => {
    const getSpy = vi.spyOn(adminEmployeeService, 'getEmployees')

    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('filter-site')).toBeTruthy()
    })

    const siteCombobox = screen.getByTestId('filter-site')
    fireEvent.click(siteCombobox)

    const listbox = await screen.findByTestId('filter-site-listbox')
    const options = listbox.querySelectorAll('[role="option"]')
    expect(options.length).toBeGreaterThan(1)
    fireEvent.mouseDown(options[1])

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          siteId: expect.any(Number),
        })
      )
    })
  })

  it('Phase 2: EmployeeFilterToolbar dùng SearchableCombobox size="sm" và nhãn domainLabels (không lộ raw enum)', async () => {
    renderUi(
      <MemoryRouter>
        <EmployeeManagementView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(screen.getByTestId('filter-site')).toBeTruthy()
    })

    const siteCombobox = screen.getByTestId('filter-site')
    expect(siteCombobox.className).toContain('h-9')
    expect(siteCombobox.className).toContain('rounded-lg')

    const getComboboxOptionLabels = (testId: string) => {
      const trigger = screen.getByTestId(testId)
      fireEvent.click(trigger)
      const listbox = screen.getByTestId(`${testId}-listbox`)
      const labels = within(listbox)
        .getAllByRole('option')
        .map((o) => o.textContent)
      fireEvent.click(trigger)
      return labels
    }

    const roleLabels = getComboboxOptionLabels('filter-role')
    expect(roleLabels).toContain('Nhân viên')
    expect(roleLabels).toContain('Quản lý nhân sự')
    expect(roleLabels).toContain('Quản trị hệ thống')
    expect(roleLabels).toContain('Cán bộ bảo vệ dữ liệu')
    expect(roleLabels).not.toContain('EMPLOYEE')
    expect(roleLabels).not.toContain('HR_MANAGER')
    expect(roleLabels).not.toContain('ADMIN')
    expect(roleLabels).not.toContain('DPO')

    const statusLabels = getComboboxOptionLabels('filter-status')
    expect(statusLabels).toContain('Đang làm việc')
    expect(statusLabels).toContain('Tạm khóa')
    expect(statusLabels).toContain('Đã nghỉ việc')

    const bioLabels = getComboboxOptionLabels('filter-biometric-select')
    expect(bioLabels).toContain('Chưa đồng thuận')
    expect(bioLabels).toContain('Chờ đăng ký khuôn mặt')
    expect(bioLabels).toContain('Đã đăng ký khuôn mặt')
    expect(bioLabels).toContain('Đã rút đồng thuận')
  })
})
