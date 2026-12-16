/**
 * Bộ Kiểm thử Toàn diện Module Vòng đời Tài khoản & Phiên
 * (TASK-WEB-024, BLD-WEB-018, SOL-WEB-006, SOL-WEB-010, DD-WEB-018, DD-WEB-004, UXD-WEB-006, UXD-WEB-008).
 *
 * Kiểm thử:
 * 1. ChangePasswordModal & Password Policy: Tính toán độ mạnh mật khẩu, meetsFr23PasswordPolicy, validation, đổi tự nguyện.
 * 2. EmployeeDrawer: Form tạo/sửa hồ sơ nhân sự (không có initialPassword, FR-23 email kích hoạt).
 * 3. EmployeeManagementView: Tra cứu danh sách, bộ lọc, thao tác vô hiệu hóa và đặt lại mật khẩu/PIN qua email FR-23.
 * 4. LogoutService & Multi-Tab Sync: Thu hồi phiên tại backend, dọn dẹp storage, đồng bộ đa tab, fallback khi lỗi mạng.
 * 5. Tích hợp TopHeader & Sidebar: Kích hoạt đổi mật khẩu và đăng xuất qua LogoutService.
 */

import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import {
  ChangePasswordModal,
  EmployeeDrawer,
  PinManagementModal,
  calculatePasswordStrength,
  meetsFr23PasswordPolicy,
} from '@/components/account'
import { EmployeeManagementView } from '@/views/admin/EmployeeManagementView'
import { TopHeader } from '@/components/layout/TopHeader'
import { Sidebar } from '@/components/layout/Sidebar'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { credentialService } from '@/services/credentialService'
import { logoutService } from '@/services/logoutService'
import { apiClient, AUTH_STORAGE_KEY } from '@/services/apiClient'
import { safeLocalStorage, safeSessionStorage, STORAGE_KEYS } from '@/services/storage'
import { useAuthStore, setupMultiTabAuthSync } from '@/store/authStore'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import {
  mockEmployeeList,
  mockPaginatedEmployees,
  mockCreateEmployeeSuccess,
  mockResetCredentialsSuccess,
  mockSiteList,
  mockDepartmentList,
} from '@tests/mocks/fixtures'
import type { UserProfile } from '@/types'

// Mock STOMP Connection store cho TopHeader
vi.mock('@/store/stompConnectionStore', () => ({
  useStompConnectionStore: (selector?: (state: { status: string; setStatus: ReturnType<typeof vi.fn> }) => unknown) => {
    const state = { status: 'CONNECTED', setStatus: vi.fn() }
    return typeof selector === 'function' ? selector(state) : state
  },
}))

const renderUi = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)

// Helper thiết lập auth user
const setupAuthUser = (role: 'HR_MANAGER' | 'ADMIN' | 'EMPLOYEE' = 'HR_MANAGER') => {
  const mockUser: UserProfile = {
    id: 101,
    employeeCode: 'NV-HR-001',
    fullName: 'Nguyễn Quản Trị Nhân Sự',
    email: 'hr.manager@company.com',
    role,
    siteId: 1,
    employmentStatus: 'ACTIVE',
    biometricStatus: 'ENROLLED',
    status: 'ACTIVE',
    department: 'Phòng Nhân sự',
    hasBiometric: true,
    hasPin: true,
  }

  useAuthStore.setState({
    isAuthenticated: true,
    user: mockUser,
    session: {
      accessToken: 'mock-access-token',
      refreshToken: 'mock-refresh-token',
      tokenType: 'Bearer',
      expiresAt: Date.now() + 3600_000,
      user: mockUser,
    },
  })

  safeLocalStorage.setItem(AUTH_STORAGE_KEY, {
    accessToken: 'mock-access-token',
    refreshToken: 'mock-refresh-token',
    tokenType: 'Bearer',
    expiresAt: Date.now() + 3600_000,
    user: mockUser,
  })

  return mockUser
}

describe('Module Vòng đời Tài khoản & Phiên (TASK-WEB-024, BLD-WEB-018)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    safeLocalStorage.clear()
    safeSessionStorage.clear()
    useAuthStore.setState({
      isAuthenticated: false,
      user: null,
      session: null,
      isInitialized: true,
    })
  })

  afterEach(() => {
    cleanup()
    restoreMockServer(mock)
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 2. ChangePasswordModal & Password Strength (UXD-WEB-008, DD-WEB-018)
  // ────────────────────────────────────────────────────────────────────────────
  describe('2. ChangePasswordModal (Luồng Đổi Mật khẩu Tự nguyện & Độ mạnh)', () => {
    it('calculatePasswordStrength và meetsFr23PasswordPolicy kiểm tra đúng độ mạnh và chính sách FR-23', () => {
      expect(calculatePasswordStrength('').score).toBe(0)
      expect(calculatePasswordStrength('12345').label).toBe('Rất yếu')
      expect(calculatePasswordStrength('Abcdefgh').label).toBe('Yếu')
      expect(calculatePasswordStrength('Abcdef12').label).toBe('Trung bình')
      expect(calculatePasswordStrength('Abcdef12@').label).toBe('Mạnh')
      expect(calculatePasswordStrength('Abcdef12@SuperStrong').label).toBe('Rất mạnh')

      expect(meetsFr23PasswordPolicy('Ab1@xyz')).toBe(false) // < 8 chars
      expect(meetsFr23PasswordPolicy('abcdef1@')).toBe(false) // missing upper
      expect(meetsFr23PasswordPolicy('ABCDEF1@')).toBe(false) // missing lower
      expect(meetsFr23PasswordPolicy('Abcdefg@')).toBe(false) // missing digit
      expect(meetsFr23PasswordPolicy('Abcdef12')).toBe(false) // missing special
      expect(meetsFr23PasswordPolicy('Abcdef1@')).toBe(true)
    })

    it('hiển thị hộp thoại kèm cảnh báo thu hồi phiên khi isOpen=true', () => {
      render(<ChangePasswordModal isOpen={true} onClose={vi.fn()} />)

      expect(screen.getByTestId('change-password-modal')).toBeDefined()
      expect(screen.getByText('Đổi mật khẩu tài khoản')).toBeDefined()
      expect(screen.getByText(/Lưu ý thu hồi phiên/i)).toBeDefined()
      expect(screen.getByTestId('input-old-password')).toBeDefined()
      expect(screen.getByTestId('input-new-password')).toBeDefined()
      expect(screen.getByTestId('input-confirm-password')).toBeDefined()
    })

    it('báo lỗi khi mật khẩu mới dưới 8 ký tự hoặc trùng mật khẩu cũ', async () => {
      render(<ChangePasswordModal isOpen={true} onClose={vi.fn()} />)

      fireEvent.change(screen.getByTestId('input-old-password'), { target: { value: 'CurrentPass@123' } })
      fireEvent.change(screen.getByTestId('input-new-password'), { target: { value: 'short' } })
      fireEvent.change(screen.getByTestId('input-confirm-password'), { target: { value: 'short' } })
      fireEvent.click(screen.getByTestId('btn-submit-change-password'))

      await waitFor(() => {
        expect(screen.getByText('Mật khẩu mới phải có tối thiểu 8 ký tự.')).toBeDefined()
      })

      // Trường hợp trùng mật khẩu cũ
      fireEvent.change(screen.getByTestId('input-new-password'), { target: { value: 'CurrentPass@123' } })
      fireEvent.change(screen.getByTestId('input-confirm-password'), { target: { value: 'CurrentPass@123' } })
      fireEvent.click(screen.getByTestId('btn-submit-change-password'))

      await waitFor(() => {
        expect(screen.getByText('Mật khẩu mới không được trùng với mật khẩu hiện tại.')).toBeDefined()
      })
    })

    it('báo lỗi khi xác nhận mật khẩu không khớp', async () => {
      render(<ChangePasswordModal isOpen={true} onClose={vi.fn()} />)

      fireEvent.change(screen.getByTestId('input-old-password'), { target: { value: 'OldPass@123' } })
      fireEvent.change(screen.getByTestId('input-new-password'), { target: { value: 'NewPass@456' } })
      fireEvent.change(screen.getByTestId('input-confirm-password'), { target: { value: 'NewPass@999' } })
      fireEvent.click(screen.getByTestId('btn-submit-change-password'))

      await waitFor(() => {
        expect(screen.getByText('Xác nhận mật khẩu mới không khớp.')).toBeDefined()
      })
    })

    it('gọi credentialService.changePassword và hiển thị thông báo thành công', async () => {
      const changePasswordSpy = vi.spyOn(credentialService, 'changePassword').mockResolvedValueOnce({
        message: 'Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi.',
        sessionsRevoked: true,
      })

      const onSuccess = vi.fn()
      render(
        <ChangePasswordModal
          isOpen={true}
          onClose={vi.fn()}
          onSuccess={onSuccess}
          onSubmitChangePassword={(payload) => credentialService.changePassword(payload)}
        />
      )

      fireEvent.change(screen.getByTestId('input-old-password'), { target: { value: 'OldPass@123' } })
      fireEvent.change(screen.getByTestId('input-new-password'), { target: { value: 'NewPass@456' } })
      fireEvent.change(screen.getByTestId('input-confirm-password'), { target: { value: 'NewPass@456' } })

      const progressBar = screen.getByRole('progressbar')
      expect(progressBar.getAttribute('aria-valuemax')).toBe('5')

      fireEvent.click(screen.getByTestId('btn-submit-change-password'))

      await waitFor(() => {
        expect(changePasswordSpy).toHaveBeenCalledWith({
          currentPassword: 'OldPass@123',
          newPassword: 'NewPass@456',
        })
        expect(screen.getByTestId('change-password-success')).toBeDefined()
        expect(onSuccess).toHaveBeenCalled()
      })
    })

    it('cho phép hủy và đóng hộp thoại bất kỳ lúc nào (không chặn điều hướng - DD-WEB-018)', () => {
      const onClose = vi.fn()
      render(<ChangePasswordModal isOpen={true} onClose={onClose} />)

      const cancelBtn = screen.getByTestId('btn-cancel-change-password')
      fireEvent.click(cancelBtn)
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 3. EmployeeDrawer (UXD-WEB-006, SOL-WEB-006)
  // ────────────────────────────────────────────────────────────────────────────
  describe('3. EmployeeDrawer (Khung Nhập liệu Tạo & Sửa Nhân sự)', () => {
    it('hiển thị form tạo mới và kiểm tra validation các trường bắt buộc', async () => {
      renderUi(
        <EmployeeDrawer
          isOpen={true}
          mode="create"
          sites={mockSiteList}
          departments={mockDepartmentList}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.getByTestId('employee-drawer')).toBeDefined()
      expect(screen.getByText('Tạo mới hồ sơ nhân sự')).toBeDefined()
      expect(screen.getByTestId('employee-code-preview')).toBeDefined()
      expect(screen.queryByTestId('drawer-employee-code')).toBeNull()
      expect(screen.queryByTestId('drawer-initial-password')).toBeNull()

      // Bấm lưu khi form rỗng -> kiểm tra validation bắt buộc theo OpenAPI CreateEmployeeRequest
      fireEvent.click(screen.getByTestId('drawer-btn-submit'))

      await waitFor(() => {
        expect(screen.getByText('Họ và tên không được để trống')).toBeDefined()
        expect(screen.getByText('Email không được để trống')).toBeDefined()
      })
    })

    it('gọi adminEmployeeService.createEmployee không gửi initialPassword và trả về employee', async () => {
      const createSpy = vi.spyOn(adminEmployeeService, 'createEmployee').mockResolvedValueOnce(
        mockCreateEmployeeSuccess.data
      )
      const onSuccess = vi.fn()
      const onClose = vi.fn()

      renderUi(
        <EmployeeDrawer
          isOpen={true}
          mode="create"
          sites={mockSiteList}
          departments={mockDepartmentList}
          onClose={onClose}
          onSuccess={onSuccess}
          onCreateEmployee={(payload) => adminEmployeeService.createEmployee(payload)}
        />
      )

      expect(screen.getByTestId('employee-code-preview')).toBeDefined()
      expect(screen.queryByTestId('drawer-employee-code')).toBeNull()

      fireEvent.change(screen.getByTestId('drawer-full-name'), { target: { value: 'Hoàng Minh Tuấn' } })
      fireEvent.change(screen.getByTestId('drawer-email'), { target: { value: 'tuan.hm@company.com' } })
      fireEvent.click(screen.getByTestId('drawer-department'))
      fireEvent.mouseDown(
        screen.getByRole('option', {
          name: `${mockDepartmentList[0].departmentName} (${mockDepartmentList[0].departmentCode})`,
        })
      )

      fireEvent.click(screen.getByTestId('drawer-btn-submit'))

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            fullName: 'Hoàng Minh Tuấn',
            email: 'tuan.hm@company.com',
            siteId: mockSiteList[0].id,
            departmentId: mockDepartmentList[0].id,
          })
        )
        const calledPayload = createSpy.mock.calls[0]?.[0] as unknown as Record<string, unknown>
        expect(calledPayload).not.toHaveProperty('employeeCode')
        expect(calledPayload).not.toHaveProperty('initialPassword')
        expect(onSuccess).toHaveBeenCalledWith({
          employee: mockCreateEmployeeSuccess.data,
        })
        expect(onClose).toHaveBeenCalled()
      })
    })

    it('hiển thị form chỉnh sửa với dữ liệu khởi tạo', async () => {
      const updateSpy = vi.spyOn(adminEmployeeService, 'updateEmployee').mockResolvedValueOnce({
        ...mockEmployeeList[0],
        fullName: 'Ngô Văn Dũng (Updated)',
      })

      const onSuccess = vi.fn()
      renderUi(
        <EmployeeDrawer
          isOpen={true}
          mode="edit"
          initialData={mockEmployeeList[0]}
          sites={mockSiteList}
          departments={mockDepartmentList}
          onClose={vi.fn()}
          onSuccess={onSuccess}
          onUpdateEmployee={(id, payload) => adminEmployeeService.updateEmployee(id, payload)}
        />
      )

      expect(screen.getByText('Chỉnh sửa hồ sơ nhân sự')).toBeDefined()
      const codeInput = screen.getByTestId('drawer-employee-code') as HTMLInputElement
      expect(codeInput.value).toBe('NV-1042')
      expect(codeInput.disabled).toBe(true)

      const nameInput = screen.getByTestId('drawer-full-name') as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: 'Ngô Văn Dũng (Updated)' } })
      fireEvent.click(screen.getByTestId('drawer-btn-submit'))

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith(
          1,
          expect.objectContaining({
            fullName: 'Ngô Văn Dũng (Updated)',
            siteId: mockEmployeeList[0].siteId,
          })
        )
        expect(onSuccess).toHaveBeenCalled()
      })
    })

    it('tuân thủ SoD: EmployeeDrawer không hiển thị trường chọn vai trò RBAC', () => {
      setupAuthUser('HR_MANAGER')
      renderUi(
        <EmployeeDrawer
          isOpen={true}
          mode="edit"
          initialData={mockEmployeeList[0]}
          sites={mockSiteList}
          departments={mockDepartmentList}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
        />
      )

      expect(screen.queryByTestId('drawer-role')).toBeNull()
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 4. EmployeeManagementView (Bảng Hồ sơ Nhân sự & Tác vụ)
  // ────────────────────────────────────────────────────────────────────────────
  describe('4. EmployeeManagementView (Màn hình Quản lý Danh mục & Vòng đời)', () => {
    it('tải danh sách nhân sự và hiển thị các hàng trong bảng', async () => {
      vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValueOnce(mockPaginatedEmployees)

      renderUi(<MemoryRouter><EmployeeManagementView /></MemoryRouter>)

      expect(screen.getByText('Đang tải danh sách nhân sự...')).toBeDefined()

      await waitFor(() => {
        expect(screen.getByTestId('employee-table')).toBeDefined()
        expect(screen.getByText('NV-1042')).toBeDefined()
        expect(screen.getByText('Ngô Văn Dũng')).toBeDefined()
        expect(screen.getByText('NV-HR-001')).toBeDefined()
      })
    })

    it('tìm kiếm và lọc danh sách nhân sự theo từ khóa, phòng ban, vai trò', async () => {
      const getSpy = vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue(mockPaginatedEmployees)

      renderUi(<MemoryRouter><EmployeeManagementView /></MemoryRouter>)

      await waitFor(() => {
        expect(screen.getByTestId('employee-table')).toBeDefined()
      })

      // Gõ từ khóa tìm kiếm (param search theo OpenAPI)
      const searchInput = screen.getByTestId('search-input')
      fireEvent.change(searchInput, { target: { value: 'Dũng' } })

      await waitFor(() => {
        expect(getSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            search: 'Dũng',
          })
        )
      })

      // Chọn lọc phòng ban theo departmentId
      const deptFilter = screen.getByTestId('filter-department')
      await waitFor(() => {
        fireEvent.click(deptFilter)
        const listbox = screen.getByTestId('filter-department-listbox')
        expect(within(listbox).getAllByRole('option').length).toBeGreaterThan(1)
      })
      const deptOptions = within(screen.getByTestId('filter-department-listbox')).getAllByRole('option')
      fireEvent.mouseDown(deptOptions[1])

      await waitFor(() => {
        expect(getSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            departmentId: mockDepartmentList[0].id,
          })
        )
      })
    })

    it('bấm Đặt lại mật khẩu / PIN gọi resetCredentials với ResetCredentialsRequest', async () => {
      vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue(mockPaginatedEmployees)
      const resetSpy = vi.spyOn(adminEmployeeService, 'resetCredentials').mockResolvedValueOnce(
        mockResetCredentialsSuccess.data
      )

      renderUi(<MemoryRouter><EmployeeManagementView /></MemoryRouter>)

      await waitFor(() => {
        expect(screen.getByTestId('employee-row-1')).toBeDefined()
      })

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-1'), { button: 0, ctrlKey: false })
      const resetBtn = await screen.findByTestId('employee-reset-btn-1')
      fireEvent.click(resetBtn)

      const confirmResetBtn = screen.getByTestId('btn-confirm-action')
      fireEvent.click(confirmResetBtn)

      await waitFor(() => {
        expect(resetSpy).toHaveBeenCalledWith(1, { resetType: 'PASSWORD' })
      })
    })

    it('bấm Đình chỉ / Nghỉ việc gọi updateEmployeeStatus với UpdateEmploymentStatusRequest', async () => {
      vi.spyOn(adminEmployeeService, 'getEmployees').mockResolvedValue(mockPaginatedEmployees)
      const statusSpy = vi.spyOn(adminEmployeeService, 'updateEmployeeStatus').mockResolvedValueOnce({
        ...mockEmployeeList[0],
        employmentStatus: 'SUSPENDED',
      })

      renderUi(<MemoryRouter><EmployeeManagementView /></MemoryRouter>)

      await waitFor(() => {
        expect(screen.getByTestId('employee-row-1')).toBeDefined()
      })

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-1'), { button: 0, ctrlKey: false })
      const toggleBtn = await screen.findByTestId('employee-toggle-btn-1')
      fireEvent.click(toggleBtn)

      const confirmToggleBtn = screen.getByTestId('btn-confirm-action')
      fireEvent.click(confirmToggleBtn)

      await waitFor(() => {
        expect(statusSpy).toHaveBeenCalledWith(1, { employmentStatus: 'SUSPENDED' })
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 5. LogoutService & Multi-Tab Synchronization (SOL-WEB-010, DD-WEB-004)
  // ────────────────────────────────────────────────────────────────────────────
  describe('5. LogoutService & Multi-Tab Synchronization (Thu hồi Phiên & Đa tab)', () => {
    it('logout gọi POST /api/v1/auth/logout kèm refreshToken và xóa sạch storage', async () => {
      setupAuthUser('HR_MANAGER')
      const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ status: 204 })

      await logoutService.logout()

      expect(postSpy).toHaveBeenCalledWith('/api/v1/auth/logout', {
        refreshToken: 'mock-refresh-token',
      })

      // Storage và AuthStore đã được dọn sạch
      expect(safeLocalStorage.getItem(AUTH_STORAGE_KEY)).toBeNull()
      expect(safeSessionStorage.getItem(STORAGE_KEYS.CONSENT_SESSION)).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().session).toBeNull()
    })

    it('logout vẫn xóa sạch storage kể cả khi backend lỗi mạng hoặc trả HTTP error', async () => {
      setupAuthUser('EMPLOYEE')
      vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network Error'))

      await logoutService.logout()

      expect(safeLocalStorage.getItem(AUTH_STORAGE_KEY)).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })

    it('setupMultiTabAuthSync tự động đăng xuất khi nhận sự kiện storage xóa session từ tab khác', () => {
      setupAuthUser('ADMIN')
      const cleanupSync = setupMultiTabAuthSync()

      expect(useAuthStore.getState().isAuthenticated).toBe(true)

      // Giả lập sự kiện storage từ một tab trình duyệt khác gửi tới (newValue = null)
      const storageEvent = new StorageEvent('storage', {
        key: safeLocalStorage.formatKey(AUTH_STORAGE_KEY),
        newValue: null,
        oldValue: JSON.stringify({ accessToken: 'old-token' }),
      })
      window.dispatchEvent(storageEvent)

      expect(useAuthStore.getState().isAuthenticated).toBe(false)
      expect(useAuthStore.getState().session).toBeNull()

      cleanupSync()
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 6. Tích hợp TopHeader & Sidebar
  // ────────────────────────────────────────────────────────────────────────────
  describe('6. Tích hợp Đổi Mật khẩu & Đăng xuất trong TopHeader và Sidebar', () => {
    it('TopHeader mở ChangePasswordModal khi chọn Đổi mật khẩu trong dropdown', async () => {
      setupAuthUser('HR_MANAGER')

      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <TopHeader sidebarWidth={260} />
        </MemoryRouter>
      )

      // Mở dropdown avatar (mô phỏng pointerdown + click như trình duyệt thực)
      const avatarBtn = screen.getByRole('button', { name: /Nguyễn Quản Trị Nhân Sự/i })
      fireEvent.pointerDown(avatarBtn, { button: 0, ctrlKey: false })
      fireEvent.click(avatarBtn)

      // Nút Đổi mật khẩu
      const changePwdBtn = screen.getByRole('menuitem', { name: /Đổi mật khẩu/i })
      fireEvent.click(changePwdBtn)

      await waitFor(() => {
        expect(screen.getByTestId('change-password-modal')).toBeDefined()
      })
    })

    it('TopHeader mở LogoutConfirmModal và gọi logoutService.logout khi xác nhận', async () => {
      setupAuthUser('HR_MANAGER')
      const logoutSpy = vi.spyOn(logoutService, 'logout').mockResolvedValueOnce(undefined)

      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <TopHeader sidebarWidth={260} />
        </MemoryRouter>
      )

      const avatarBtn = screen.getByRole('button', { name: /Nguyễn Quản Trị Nhân Sự/i })
      fireEvent.pointerDown(avatarBtn, { button: 0, ctrlKey: false })
      fireEvent.click(avatarBtn)

      const logoutBtn = screen.getByRole('menuitem', { name: /Đăng xuất/i })
      fireEvent.click(logoutBtn)

      // Kiểm tra LogoutConfirmModal mở ra và bấm nút xác nhận Đăng xuất
      const confirmBtn = await screen.findByTestId('btn-confirm-logout')
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(logoutSpy).toHaveBeenCalledTimes(1)
      })
    })

    it('Sidebar mở LogoutConfirmModal và gọi logoutService.logout khi xác nhận', async () => {
      setupAuthUser('HR_MANAGER')
      const logoutSpy = vi.spyOn(logoutService, 'logout').mockResolvedValueOnce(undefined)

      render(
        <MemoryRouter initialEntries={['/admin/dashboard']}>
          <Sidebar collapsed={false} onToggleCollapse={vi.fn()} />
        </MemoryRouter>
      )

      const logoutBtn = screen.getByRole('button', { name: 'Đăng xuất' })
      fireEvent.click(logoutBtn)

      // Kiểm tra LogoutConfirmModal mở ra và bấm nút xác nhận Đăng xuất
      const confirmBtn = await screen.findByTestId('btn-confirm-logout')
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(logoutSpy).toHaveBeenCalledTimes(1)
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 7. PinManagementModal dưới React 19 StrictMode
  // ────────────────────────────────────────────────────────────────────────────
  describe('7. PinManagementModal hoạt động ổn định dưới React.StrictMode', () => {
    it('không bị kẹt isLoadingStatus và cho phép chuyển đổi qua lại giữa 2 tab ngay lập tức', async () => {
      setupAuthUser('EMPLOYEE')
      const onLoadPinStatus = vi.fn().mockResolvedValue({
        pinConfigured: true,
        hasPin: true,
        isLocked: false,
        failedAttempts: 0,
        pinLockedUntil: null,
      })

      render(
        <React.StrictMode>
          <PinManagementModal
            isOpen={true}
            onClose={vi.fn()}
            onLoadPinStatus={onLoadPinStatus}
          />
        </React.StrictMode>
      )

      const changeBtn = (await screen.findByTestId('pin-mode-change-btn')) as HTMLButtonElement
      const resetBtn = screen.getByTestId('pin-mode-reset-btn') as HTMLButtonElement

      expect(changeBtn.disabled).toBe(false)
      expect(resetBtn.disabled).toBe(false)

      await waitFor(() => {
        expect(onLoadPinStatus).toHaveBeenCalled()
      })

      expect(changeBtn.disabled).toBe(false)
      expect(resetBtn.disabled).toBe(false)
      expect(screen.getByTestId('virtual-numeric-keypad')).toBeTruthy()

      fireEvent.click(resetBtn)
      expect(screen.getByTestId('pin-verify-password-input')).toBeTruthy()

      fireEvent.click(changeBtn)
      expect(screen.getByTestId('virtual-numeric-keypad')).toBeTruthy()
    })
  })
})
