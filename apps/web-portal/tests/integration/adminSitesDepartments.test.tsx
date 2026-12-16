/**
 * Tier 3 Integration Tests — UI-05 (AdminSitesView) & UI-06 (AdminDepartmentsView)
 * Covers 4 UI states (Loading/Success/Empty/Error), full CRUD + RFC 9457 conflicts,
 * and RBAC route enforcement (ADMIN vs HR_MANAGER vs EMPLOYEE) via AppRoutes + createMockServer.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type MockAdapter from 'axios-mock-adapter'
import { AppRoutes } from '@/routes/AppRoutes'
import { AdminSitesView } from '@/views/admin/AdminSitesView'
import { AdminDepartmentsView } from '@/views/admin/AdminDepartmentsView'
import { SiteFormDrawer, DepartmentFormDrawer } from '@/components/organization'
import { apiClient } from '@/services/apiClient'
import { stompClientService } from '@/services/stompClientService'
import { useAuthStore } from '@/store/authStore'
import {
  createMockServer,
  resetMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
} from '@tests/mocks'
import {
  mockAdminUser,
  mockDepartmentList,
  mockEmployeeUser,
  mockHrUser,
  mockSiteList,
} from '@tests/mocks/fixtures'
import type { UserProfile } from '@/types'

function createFreshQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

function setAuthUser(mock: MockAdapter, user: UserProfile) {
  resetMockServer(mock)
  mock.onGet(/\/api\/v1\/auth\/me$/).reply(200, {
    success: true,
    code: 'OK',
    message: 'OK',
    data: { ...user },
  })
  setupDefaultMockHandlers(mock)
  useAuthStore.getState().setSession({
    accessToken: `mock-token-${user.role}`,
    refreshToken: `mock-refresh-${user.role}`,
    tokenType: 'Bearer',
    expiresAt: Date.now() + 900_000,
    user: { ...user },
  })
  useAuthStore.setState({ isInitialized: true })
}

function renderView(ui: React.ReactElement, initialEntries = ['/']) {
  const queryClient = createFreshQueryClient()
  return render(
    <TooltipProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </TooltipProvider>
  )
}

describe('UI-05 Quản lý Cơ sở & UI-06 Quản lý Phòng ban Integration', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    useAuthStore.getState().clearSession()
    useAuthStore.setState({ isInitialized: true })
    vi.spyOn(stompClientService, 'activate').mockImplementation(() => {})
    vi.spyOn(stompClientService, 'deactivate').mockResolvedValue()

    mock = createMockServer(apiClient)
    setAuthUser(mock, mockAdminUser)
  })

  afterEach(() => {
    restoreMockServer(mock)
    useAuthStore.getState().clearSession()
    vi.useRealTimers()
  })

  describe('UI-05: AdminSitesView — 4 UI states & CRUD', () => {
    it('hiển thị trạng thái Loading rồi Success với danh sách cơ sở', async () => {
      let resolveSites: ((value: [number, Record<string, unknown>]) => void) | null = null
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/sites(?:\?.*)?$/).reply(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveSites = resolve
          })
      )
      setupDefaultMockHandlers(mock)

      renderView(<AdminSitesView />)

      // Loading skeleton
      expect(screen.getByTestId('admin-sites-view')).toBeTruthy()
      expect(screen.queryByTestId(`site-row-${mockSiteList[0].id}`)).toBeNull()

      await waitFor(() => {
        expect(resolveSites).not.toBeNull()
      })

      await act(async () => {
        resolveSites?.([
          200,
          { success: true, code: 'OK', message: 'OK', data: mockSiteList },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId(`site-row-${mockSiteList[0].id}`)).toBeTruthy()
      })
      const sitesH1 = screen.getAllByRole('heading', { level: 1 })
      expect(sitesH1).toHaveLength(1)
      expect(sitesH1[0].textContent).toBe('Quản lý cơ sở')
      expect(screen.queryByText(/\(Sites\)/i)).toBeNull()
      expect(screen.getByText(mockSiteList[0].siteCode)).toBeTruthy()
      expect(screen.getByText(mockSiteList[0].siteName)).toBeTruthy()
    })

    it('hiển thị trạng thái Empty khi danh sách rỗng hoặc không khớp tìm kiếm', async () => {
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/sites(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [],
      })
      setupDefaultMockHandlers(mock)

      renderView(<AdminSitesView />)

      await waitFor(() => {
        expect(screen.getByTestId('sites-empty-state')).toBeTruthy()
      })
    })

    it('hiển thị trạng thái Error RFC 9457 khi GET /admin/sites thất bại', async () => {
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/sites(?:\?.*)?$/).reply(500, {
        type: 'https://api.fas.company.com/errors/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Máy chủ danh mục cơ sở đang bảo trì.',
        errorCode: 'INTERNAL_ERROR',
      })
      setupDefaultMockHandlers(mock)

      renderView(<AdminSitesView />)

      await waitFor(() => {
        expect(screen.getByTestId('sites-error-alert').textContent).toContain(
          'Hệ thống đang gặp sự cố tạm thời.'
        )
      })
    })

    it('thực hiện CRUD tạo mới, chỉnh sửa, bật/tắt trạng thái và xử lý lỗi 409 trùng mã cơ sở', async () => {
      let createCount = 0
      let patchCalledWith: Record<string, unknown> | null = null
      let putCalledWith: Record<string, unknown> | null = null

      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/admin\/sites$/).reply((config) => {
        createCount += 1
        const body = JSON.parse(config.data as string) as Record<string, unknown>
        if (createCount === 1) {
          return [
            409,
            {
              type: 'https://api.fas.company.com/errors/conflict',
              title: 'Conflict',
              status: 409,
              detail: 'Mã cơ sở DN-01 đã tồn tại trong hệ thống.',
              errorCode: 'SITE_CODE_EXISTS',
            },
          ]
        }
        return [
          201,
          {
            success: true,
            code: 'CREATED',
            message: 'Created',
            data: { id: 99, isActive: true, ...body },
          },
        ]
      })
      mock.onPut(/\/api\/v1\/admin\/sites\/\d+$/).reply((config) => {
        putCalledWith = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...mockSiteList[0], ...putCalledWith },
          },
        ]
      })
      mock.onPatch(/\/api\/v1\/admin\/sites\/\d+$/).reply((config) => {
        patchCalledWith = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...mockSiteList[0], ...patchCalledWith },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      renderView(<AdminSitesView />)

      await waitFor(() => {
        expect(screen.getByTestId(`site-row-${mockSiteList[0].id}`)).toBeTruthy()
      })
      const sitesH1 = screen.getAllByRole('heading', { level: 1 })
      expect(sitesH1).toHaveLength(1)
      expect(sitesH1[0].textContent).toBe('Quản lý cơ sở')
      expect(screen.queryByText(/\(Sites\)/i)).toBeNull()

      // 1. Create -> 409 conflict then 201 success
      fireEvent.click(screen.getByTestId('btn-add-site'))
      await waitFor(() => {
        expect(screen.getByTestId('site-form-drawer')).toBeTruthy()
      })

      expect(screen.getByTestId('site-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('site-code-input')).toBeNull()
      fireEvent.change(screen.getByTestId('site-name-input'), {
        target: { value: 'Chi nhánh Đà Nẵng' },
      })
      fireEvent.click(screen.getByTestId('site-form-submit'))

      await waitFor(() => {
        expect(screen.getByTestId('site-form-error').textContent).toContain(
          'Dữ liệu bị trùng hoặc đã thay đổi trước đó.'
        )
      })

      fireEvent.change(screen.getByTestId('site-name-input'), {
        target: { value: 'Chi nhánh Đà Nẵng 2' },
      })
      fireEvent.click(screen.getByTestId('site-form-submit'))

      await waitFor(() => {
        expect(screen.queryByTestId('site-form-drawer')).toBeNull()
      })

      // 2. Edit existing site
      fireEvent.click(screen.getByTestId(`site-edit-btn-${mockSiteList[0].id}`))
      await waitFor(() => {
        expect(screen.getByTestId('site-form-drawer')).toBeTruthy()
      })
      fireEvent.change(screen.getByTestId('site-name-input'), {
        target: { value: 'Trụ sở Chính Cập Nhật' },
      })
      fireEvent.click(screen.getByTestId('site-form-submit'))

      await waitFor(() => {
        expect(putCalledWith).toMatchObject({ siteName: 'Trụ sở Chính Cập Nhật' })
      })

      // 3. Toggle active status via TableRowActions icon button
      fireEvent.click(screen.getByTestId(`site-toggle-btn-${mockSiteList[0].id}`))
      await waitFor(() => {
        expect(patchCalledWith).toEqual({ isActive: !mockSiteList[0].isActive })
      })
    })
  })

  describe('UI-06: AdminDepartmentsView — 4 UI states & CRUD', () => {
    it('hiển thị trạng thái Loading rồi Success với danh sách phòng ban và tên cơ sở', async () => {
      let resolveDepts: ((value: [number, Record<string, unknown>]) => void) | null = null
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/departments(?:\?.*)?$/).reply(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveDepts = resolve
          })
      )
      setupDefaultMockHandlers(mock)

      renderView(<AdminDepartmentsView />)

      expect(screen.getByTestId('admin-departments-view')).toBeTruthy()
      expect(screen.queryByTestId(`department-row-${mockDepartmentList[0].id}`)).toBeNull()

      await waitFor(() => {
        expect(resolveDepts).not.toBeNull()
      })

      await act(async () => {
        resolveDepts?.([
          200,
          { success: true, code: 'OK', message: 'OK', data: mockDepartmentList },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId(`department-row-${mockDepartmentList[0].id}`)).toBeTruthy()
      })
      expect(screen.getByText(mockDepartmentList[0].departmentCode)).toBeTruthy()
      expect(screen.getByText(mockDepartmentList[0].departmentName)).toBeTruthy()
    })

    it('hiển thị trạng thái Empty và Error RFC 9457 khi GET /admin/departments rỗng hoặc lỗi', async () => {
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/departments(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [],
      })
      setupDefaultMockHandlers(mock)

      const { unmount } = renderView(<AdminDepartmentsView />)
      await waitFor(() => {
        expect(screen.getByTestId('departments-empty-state')).toBeTruthy()
      })
      unmount()

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/departments(?:\?.*)?$/).reply(500, {
        type: 'https://api.fas.company.com/errors/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Lỗi truy vấn danh sách phòng ban.',
        errorCode: 'INTERNAL_ERROR',
      })
      setupDefaultMockHandlers(mock)

      renderView(<AdminDepartmentsView />)
      await waitFor(() => {
        expect(screen.getByTestId('departments-error-alert').textContent).toContain(
          'Hệ thống đang gặp sự cố tạm thời.'
        )
      })
    })

    it('thực hiện CRUD tạo mới, chỉnh sửa, bật/tắt trạng thái và xử lý 409 trùng mã phòng ban', async () => {
      let postAttempts = 0
      let putPayload: Record<string, unknown> | null = null
      let patchPayload: Record<string, unknown> | null = null

      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/admin\/departments$/).reply((config) => {
        postAttempts += 1
        const body = JSON.parse(config.data as string) as Record<string, unknown>
        if (postAttempts === 1) {
          return [
            409,
            {
              type: 'https://api.fas.company.com/errors/conflict',
              title: 'Conflict',
              status: 409,
              detail: 'Mã phòng ban QA-01 đã tồn tại.',
              errorCode: 'DEPARTMENT_CODE_EXISTS',
            },
          ]
        }
        return [
          201,
          {
            success: true,
            code: 'CREATED',
            message: 'Created',
            data: { id: 88, isActive: true, ...body },
          },
        ]
      })
      mock.onPut(/\/api\/v1\/admin\/departments\/\d+$/).reply((config) => {
        putPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...mockDepartmentList[0], ...putPayload },
          },
        ]
      })
      mock.onPatch(/\/api\/v1\/admin\/departments\/\d+$/).reply((config) => {
        patchPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...mockDepartmentList[0], ...patchPayload },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      renderView(<AdminDepartmentsView />)

      await waitFor(() => {
        expect(screen.getByTestId(`department-row-${mockDepartmentList[0].id}`)).toBeTruthy()
      })

      // 1. Create -> 409 then 201
      fireEvent.click(screen.getByTestId('btn-add-department'))
      await waitFor(() => {
        expect(screen.getByTestId('department-form-drawer')).toBeTruthy()
      })
      expect(screen.getByTestId('department-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('department-code-input')).toBeNull()
      fireEvent.change(screen.getByTestId('department-name-input'), {
        target: { value: 'Phòng Đảm bảo Chất lượng' },
      })
      fireEvent.click(screen.getByTestId('department-site-select'))
      fireEvent.mouseDown(
        screen.getByRole('option', {
          name: `${mockSiteList[0].siteName} (${mockSiteList[0].siteCode})`,
        })
      )
      fireEvent.click(screen.getByTestId('department-form-submit'))

      await waitFor(() => {
        expect(screen.getByTestId('department-form-error').textContent).toContain(
          'Dữ liệu bị trùng hoặc đã thay đổi trước đó.'
        )
      })

      fireEvent.change(screen.getByTestId('department-name-input'), {
        target: { value: 'Phòng Đảm bảo Chất lượng 2' },
      })
      fireEvent.click(screen.getByTestId('department-form-submit'))

      await waitFor(() => {
        expect(screen.queryByTestId('department-form-drawer')).toBeNull()
      })

      // 2. Edit department
      fireEvent.click(
        screen.getByTestId(`department-edit-btn-${mockDepartmentList[0].id}`)
      )
      await waitFor(() => {
        expect(screen.getByTestId('department-form-drawer')).toBeTruthy()
      })
      fireEvent.change(screen.getByTestId('department-name-input'), {
        target: { value: 'Khối Kỹ thuật Mới' },
      })
      fireEvent.click(screen.getByTestId('department-form-submit'))

      await waitFor(() => {
        expect(putPayload).toMatchObject({ departmentName: 'Khối Kỹ thuật Mới' })
      })

      // 3. Toggle active status
      fireEvent.click(
        screen.getByTestId(`department-toggle-btn-${mockDepartmentList[0].id}`)
      )
      await waitFor(() => {
        expect(patchPayload).toEqual({ isActive: !mockDepartmentList[0].isActive })
      })
    })
  })

  describe('RBAC Route Access: ADMIN vs HR_MANAGER vs EMPLOYEE trên /admin/sites & /admin/departments', () => {
    it('ADMIN được phép truy cập cả /admin/sites và /admin/departments', async () => {
      setAuthUser(mock, mockAdminUser)

      const first = renderView(<AppRoutes />, ['/admin/sites'])
      await waitFor(() => {
        expect(screen.getByTestId('admin-sites-view')).toBeTruthy()
      })
      first.unmount()

      renderView(<AppRoutes />, ['/admin/departments'])
      await waitFor(() => {
        expect(screen.getByTestId('admin-departments-view')).toBeTruthy()
      })
    })

    it('HR_MANAGER bị chặn trên /admin/sites nhưng được phép truy cập /admin/departments', async () => {
      setAuthUser(mock, mockHrUser)

      const first = renderView(<AppRoutes />, ['/admin/sites'])
      await waitFor(() => {
        expect(screen.queryByTestId('admin-sites-view')).toBeNull()
        expect(screen.getByText('Không có quyền truy cập')).toBeTruthy()
      })
      first.unmount()

      renderView(<AppRoutes />, ['/admin/departments'])
      await waitFor(() => {
        expect(screen.getByTestId('admin-departments-view')).toBeTruthy()
      })
    })

    it('EMPLOYEE bị chặn trên cả /admin/sites và /admin/departments', async () => {
      setAuthUser(mock, mockEmployeeUser)

      const first = renderView(<AppRoutes />, ['/admin/sites'])
      await waitFor(() => {
        expect(screen.queryByTestId('admin-sites-view')).toBeNull()
        expect(screen.getByText('Không có quyền truy cập')).toBeTruthy()
      })
      first.unmount()

      renderView(<AppRoutes />, ['/admin/departments'])
      await waitFor(() => {
        expect(screen.queryByTestId('admin-departments-view')).toBeNull()
        expect(screen.getByText('Không có quyền truy cập')).toBeTruthy()
      })
    })
  })

  describe('UXE-05 & UXE-07: Drawer ARIA error linking & Department site code contrast', () => {
    it('SiteFormDrawer và DepartmentFormDrawer gắn aria-invalid và aria-describedby cho SearchableCombobox khi có lỗi', async () => {
      const onSaveSite = vi.fn().mockRejectedValueOnce({
        message: 'Múi giờ không hợp lệ',
        fieldErrors: { timezone: 'Múi giờ không được hỗ trợ' },
      })

      const first = render(
        <SiteFormDrawer
          isOpen={true}
          mode="create"
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onSaveSite={onSaveSite}
        />
      )

      expect(screen.getByTestId('site-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('site-code-input')).toBeNull()
      fireEvent.change(screen.getByTestId('site-name-input'), { target: { value: 'Cơ sở X' } })
      fireEvent.click(screen.getByTestId('site-form-submit'))

      await waitFor(() => {
        expect(screen.getByText('Múi giờ không được hỗ trợ')).toBeTruthy()
      })

      const tzSelect = screen.getByTestId('site-timezone-select')
      expect(tzSelect.getAttribute('aria-invalid')).toBe('true')
      expect(tzSelect.getAttribute('aria-describedby')).toBe('site-timezone-select-error')
      first.unmount()

      const onSaveDepartment = vi.fn().mockRejectedValueOnce({
        message: 'Cơ sở không hợp lệ',
        fieldErrors: { siteId: 'Cơ sở trực thuộc không hợp lệ' },
      })

      render(
        <DepartmentFormDrawer
          isOpen={true}
          mode="create"
          sites={mockSiteList}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onSaveDepartment={onSaveDepartment}
        />
      )

      expect(screen.getByTestId('department-code-preview')).toBeTruthy()
      expect(screen.queryByTestId('department-code-input')).toBeNull()
      fireEvent.change(screen.getByTestId('department-name-input'), { target: { value: 'Phòng X' } })
      fireEvent.click(screen.getByTestId('department-form-submit'))

      await waitFor(() => {
        expect(screen.getByText('Cơ sở trực thuộc không hợp lệ')).toBeTruthy()
      })

      const siteSelect = screen.getByTestId('department-site-select')
      expect(siteSelect.getAttribute('aria-invalid')).toBe('true')
      expect(siteSelect.getAttribute('aria-describedby')).toBe('department-site-select-error')
    })

    it('AdminDepartmentsView dùng text-slate-600 thay vì text-slate-400 cho mã cơ sở', async () => {
      setAuthUser(mock, mockAdminUser)
      mock.onGet('/api/v1/admin/sites').reply(200, {
        success: true,
        data: mockSiteList,
      })
      mock.onGet('/api/v1/admin/departments').reply(200, {
        success: true,
        data: mockDepartmentList,
      })

      renderView(<AppRoutes />, ['/admin/departments'])

      await waitFor(() => {
        expect(screen.getAllByText(`(${mockSiteList[0].siteCode})`).length).toBeGreaterThan(0)
      })

      const codeSpan = screen.getAllByText(`(${mockSiteList[0].siteCode})`)[0]
      expect(codeSpan.className).toContain('text-slate-600')
      expect(codeSpan.className).not.toContain('text-slate-400')
    })

    it('UI-05: AdminSitesView đồng bộ keyword & activeOnly từ URL query string', async () => {
      renderView(<AdminSitesView />, [
        `/admin/sites?keyword=${encodeURIComponent(mockSiteList[0].siteCode)}&activeOnly=ACTIVE`,
      ])

      await waitFor(() => {
        expect(screen.getByTestId(`site-row-${mockSiteList[0].id}`)).toBeTruthy()
      })

      expect((screen.getByTestId('sites-search-input') as HTMLInputElement).value).toBe(
        mockSiteList[0].siteCode
      )
      expect(screen.getByTestId('sites-status-filter').textContent).toContain('Đang hoạt động')
    })

    it('UI-06: AdminDepartmentsView đồng bộ URL (keyword, siteId, activeOnly) và SearchableCombobox cơ sở', async () => {
      renderView(<AdminDepartmentsView />, [
        `/admin/departments?keyword=${encodeURIComponent(mockDepartmentList[0].departmentCode)}&siteId=${mockSiteList[0].id}&activeOnly=ACTIVE`,
      ])

      await waitFor(() => {
        expect(screen.getByTestId(`department-row-${mockDepartmentList[0].id}`)).toBeTruthy()
      })

      expect((screen.getByTestId('departments-search-input') as HTMLInputElement).value).toBe(
        mockDepartmentList[0].departmentCode
      )
      expect(screen.getByTestId('departments-status-filter').textContent).toContain(
        'Đang hoạt động'
      )

      const siteCombobox = screen.getByTestId('departments-site-filter')
      expect(siteCombobox.className).toContain('h-9')
      expect(siteCombobox.className).toContain('rounded-lg')
      fireEvent.click(siteCombobox)
      const globalOption = await screen.findByRole('option', { name: 'Dùng chung toàn hệ thống' })
      fireEvent.mouseDown(globalOption)

      await waitFor(() => {
        expect(siteCombobox.textContent).toContain('Dùng chung toàn hệ thống')
      })
    })
  })
})
