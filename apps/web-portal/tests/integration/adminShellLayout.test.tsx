/**
 * Kiểm thử Khung Bố cục Admin Shell Responsive (TST-WEB-005, TASK-WEB-009, UXD-WEB-001).
 *
 * Xác minh:
 * - Sidebar render đúng với chiều rộng 260px / 72px.
 * - Toggle collapse/expand hoạt động chính xác.
 * - TopHeader sticky và hiển thị breadcrumb theo route.
 * - Main viewport nhận padding-top 64px.
 * - Menu điều hướng lọc đúng theo vai trò người dùng.
 * - Mobile overlay hiển thị khi sidebar mở trên màn hình nhỏ.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type MockAdapter from 'axios-mock-adapter'
import { AdminShellLayout } from '@/components/layout/AdminShellLayout'
import { RouteLoadingFallback, AppRoutes } from '@/routes/AppRoutes'
import { ROUTE_NAVIGATION_META } from '@/constants/navigation'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'

// Stub useStompConnectionStore — cung cấp đủ interface (status + setStatus)
vi.mock('@/store/stompConnectionStore', () => ({
  useStompConnectionStore: (selector?: (state: { status: string; setStatus: ReturnType<typeof vi.fn> }) => unknown) => {
    const state = { status: 'CONNECTED', setStatus: vi.fn() }
    return typeof selector === 'function' ? selector(state) : state
  },
}))

// Stub useStompClient để AdminShellLayout không thử kết nối STOMP thật trong test
vi.mock('@/services/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/hooks')>()
  return {
    ...actual,
    useStompClient: () => ({ status: 'CONNECTED', isConnected: true, connect: vi.fn(), disconnect: vi.fn() }),
  }
})

// ── Helper: Render AdminShellLayout trong MemoryRouter với session đã đăng nhập ──

function renderShell(role: 'HR_MANAGER' | 'ADMIN' | 'EMPLOYEE' | 'DPO' = 'HR_MANAGER', path = '/admin/dashboard') {
  const mockUser = {
    id: 1,
    employeeCode: 'EMP-001',
    email: 'test@company.com',
    fullName: 'Nguyen Van A',
    role,
    siteId: 1,
    employmentStatus: 'ACTIVE' as const,
    biometricStatus: 'NOT_CONSENTED' as const,
    status: 'ACTIVE' as const,
    department: 'HR',
  }

  // Khởi tạo auth state theo đúng shape AuthState
  useAuthStore.setState({
    isAuthenticated: true,
    user: mockUser,
    session: {
      accessToken: 'mock-token',
      refreshToken: 'mock-refresh',
      tokenType: 'Bearer',
      expiresAt: Date.now() + 3600_000,
      user: mockUser,
    },
  })

  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AdminShellLayout />}>
          <Route path="/admin/dashboard" element={<div data-testid="page-content">Admin Dashboard</div>} />
          <Route path="/admin/attendance" element={<div data-testid="page-content">Attendance</div>} />
          <Route path="/admin/compliance" element={<div data-testid="page-content">Compliance</div>} />
          <Route path="/employee/dashboard" element={<div data-testid="page-content">Employee Dashboard</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

describe('Khung Bố cục Admin Shell Responsive (TST-WEB-005, TASK-WEB-009, UXD-WEB-001)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    useAuthStore.getState().clearSession()
  })

  afterEach(() => {
    cleanup()
    restoreMockServer(mock)
  })

  // 1. Cấu trúc tổng thể
  describe('1. Cấu trúc tổng thể Admin Shell', () => {
    it('Render đầy đủ: sidebar, top-header và main-viewport', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      expect(screen.getByTestId('admin-shell-layout')).toBeDefined()
      expect(screen.getByTestId('sidebar')).toBeDefined()
      expect(screen.getByTestId('top-header')).toBeDefined()
      expect(screen.getByTestId('main-viewport')).toBeDefined()
    })

    it('Main viewport nhận padding-top 64px khớp với TopHeader', () => {
      renderShell()

      const mainViewport = screen.getByTestId('main-viewport')
      expect(mainViewport.className).toContain('pt-top-header')
    })

    it('Render nội dung trang con qua Outlet', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      expect(screen.getByTestId('page-content')).toBeDefined()
      expect(screen.getByText('Admin Dashboard')).toBeDefined()
    })
  })

  // 2. Sidebar collapse / expand
  describe('2. Sidebar Thu gọn / Mở rộng (DD-WEB-013)', () => {
    it('Sidebar mặc định hiển thị trạng thái mở rộng (data-collapsed=false)', () => {
      renderShell()

      const sidebar = screen.getByTestId('sidebar')
      expect(sidebar.getAttribute('data-collapsed')).toBe('false')
    })

    it('Nhấn nút toggle chuyển sidebar sang thu gọn (data-collapsed=true)', () => {
      renderShell()

      const toggleBtn = screen.getByRole('button', { name: 'Thu gọn sidebar' })
      fireEvent.click(toggleBtn)

      const sidebar = screen.getByTestId('sidebar')
      expect(sidebar.getAttribute('data-collapsed')).toBe('true')
    })

    it('Nhấn toggle lần 2 trả về trạng thái mở rộng', () => {
      renderShell()

      const toggleBtn = screen.getByRole('button', { name: 'Thu gọn sidebar' })
      fireEvent.click(toggleBtn) // → collapsed
      const expandBtn = screen.getByRole('button', { name: 'Mở rộng sidebar' })
      fireEvent.click(expandBtn) // → expanded

      const sidebar = screen.getByTestId('sidebar')
      expect(sidebar.getAttribute('data-collapsed')).toBe('false')
    })

    it('Sidebar thu gọn: nhãn menu không hiển thị trong nav sidebar', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      const toggleBtn = screen.getByRole('button', { name: 'Thu gọn sidebar' })
      fireEvent.click(toggleBtn)

      // Khi collapsed=true, span nhãn bị unmount khỏi DOM trong sidebar nav
      const sidebar = screen.getByTestId('sidebar')
      expect(within(sidebar).queryByText('Chấm công trực tiếp')).toBeNull()
    })

    it('Sidebar mở rộng: nhãn menu hiển thị đầy đủ trong nav', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      // Chưa collapse → nav sidebar chứa nhãn menu
      const sidebar = screen.getByTestId('sidebar')
      expect(within(sidebar).getByText('Chấm công trực tiếp')).toBeDefined()
      expect(within(sidebar).getByText('Chấm công & Báo cáo')).toBeDefined()
    })
  })

  // 3. Phân quyền Menu theo Vai trò
  describe('3. Phân quyền Điều hướng theo Vai trò Người dùng', () => {
    it('HR_MANAGER thấy menu HR và không thấy Quản lý trạm chấm công hoặc Kiểm toán & Tuân thủ', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      expect(screen.getByText('Hồ sơ nhân sự')).toBeDefined()
      expect(screen.getByText('Ca & Phân ca')).toBeDefined()
      expect(screen.queryByText('Quản lý trạm chấm công')).toBeNull()
      expect(screen.queryByText('Kiểm toán & Tuân thủ')).toBeNull()
    })

    it('DPO chỉ thấy menu Kiểm toán & Tuân thủ, không thấy menu HR/ADMIN', () => {
      renderShell('DPO', '/admin/compliance')

      const sidebar = screen.getByTestId('sidebar')
      expect(screen.queryByText('Chấm công trực tiếp')).toBeNull()
      expect(screen.queryByText('Chấm công & Báo cáo')).toBeNull()
      expect(screen.queryByText('Hồ sơ nhân sự')).toBeNull()
      expect(screen.queryByText('Quản lý trạm chấm công')).toBeNull()
      expect(sidebar.textContent).toContain('Kiểm toán & Tuân thủ')
    })

    it('ADMIN thấy toàn bộ menu quản trị (bao gồm Trạm chấm công, Tuân thủ) và nhóm Tự phục vụ Cá nhân', () => {
      renderShell('ADMIN', '/admin/dashboard')

      expect(screen.getByText('Quản lý trạm chấm công')).toBeDefined()
      expect(screen.getByText('Kiểm toán & Tuân thủ')).toBeDefined()
      expect(screen.getByText('Tự phục vụ Cá nhân')).toBeDefined()
      expect(screen.getByText('Bảng công của tôi')).toBeDefined()
    })

    it('DPO thấy menu Kiểm toán & Tuân thủ, Tự phục vụ Cá nhân và breadcrumb hiển thị đúng (F-SPEC-03)', () => {
      renderShell('DPO', '/admin/compliance')

      const sidebar = screen.getByTestId('sidebar')
      expect(sidebar.textContent).toContain('Kiểm toán & Tuân thủ')
      expect(sidebar.textContent).toContain('Tự phục vụ Cá nhân')
      const header = screen.getByTestId('top-header')
      expect(header.textContent).toContain('Kiểm toán & Tuân thủ')
    })

    it('EMPLOYEE thấy menu Bảng công và Sinh trắc học & Mã PIN nhưng không thấy menu quản trị', () => {
      renderShell('EMPLOYEE', '/employee/dashboard')

      const sidebar = screen.getByTestId('sidebar')
      expect(within(sidebar).getByText('Bảng công của tôi')).toBeDefined()
      expect(within(sidebar).getByText('Sinh trắc học & Mã PIN')).toBeDefined()
      expect(within(sidebar).queryByText('Chấm công trực tiếp')).toBeNull()
    })
  })

  // 4. TopHeader
  describe('4. TopHeader Cố định \u0026 Breadcrumb', () => {
    it('TopHeader render với data-testid top-header', () => {
      renderShell()

      expect(screen.getByTestId('top-header')).toBeDefined()
    })

    it('Breadcrumb hiển thị tên trang hiện tại theo route', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      // Breadcrumb nằm trong header, query qua testid
      const header = screen.getByTestId('top-header')
      expect(header.textContent).toContain('Chấm công trực tiếp')
      expect(header.textContent).toContain('FAS Portal')
    })

    it('Chỉ báo STOMP "Trực tuyến" hiển thị khi status CONNECTED', () => {
      renderShell()

      const stompEl = screen.getByTestId('stomp-status')
      expect(stompEl.textContent).toContain('Trực tuyến')
    })

    it('Chỉ báo STOMP có tooltip giải thích trực quan và vai trò người dùng được việt hóa', () => {
      renderShell('HR_MANAGER')

      const stompEl = screen.getByTestId('stomp-status')
      expect(stompEl.getAttribute('title')).toBe('Kết nối trực tiếp thời gian thực ổn định')

      const header = screen.getByTestId('top-header')
      expect(header.textContent).toContain('Quản lý nhân sự')
    })

    it('Avatar button hiển thị với aria-expanded và id header-avatar', () => {
      renderShell()

      const avatarBtn = screen.getByRole('button', { name: /VA Nguyen Van A/i })
      expect(avatarBtn).toBeDefined()
      expect(avatarBtn.getAttribute('id')).toBe('header-avatar')
    })
  })

  // 5. Mobile Overlay
  describe('5. Mobile Overlay', () => {
    it('Overlay hiển thị khi sidebar đang mở', () => {
      renderShell()

      // Sidebar mặc định mở → overlay xuất hiện
      expect(screen.getByTestId('mobile-overlay')).toBeDefined()
    })

    it('Click overlay đóng sidebar (collapsed=true)', () => {
      renderShell()

      const overlay = screen.getByTestId('mobile-overlay')
      fireEvent.click(overlay)

      const sidebar = screen.getByTestId('sidebar')
      expect(sidebar.getAttribute('data-collapsed')).toBe('true')
    })

    it('Overlay không hiển thị khi sidebar đã thu gọn', () => {
      renderShell()

      const toggleBtn = screen.getByRole('button', { name: 'Thu gọn sidebar' })
      fireEvent.click(toggleBtn)

      expect(screen.queryByTestId('mobile-overlay')).toBeNull()
    })
  })

  // 6. UI-24 Session Sync (GET /auth/me) & GlobalFooter
  describe('6. UI-24 Session Sync & GlobalFooter', () => {
    it('gọi GET /api/v1/auth/me khi đã đăng nhập để đồng bộ hồ sơ người dùng', async () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      await waitFor(() => {
        expect(useAuthStore.getState().user?.fullName).toBe('Nguyễn Quản Trị Nhân Sự')
      })
    })

    it('GlobalFooter hiển thị bản quyền + Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP và không còn SLA >= 99.5% / Enterprise 2.0', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      const footer = screen.getByTestId('global-footer')
      expect(footer.textContent).not.toContain('SLA >= 99.5%')
      expect(footer.textContent).not.toContain('Enterprise 2.0')
      expect(footer.textContent).toContain('FAS Enterprise')
      expect(footer.textContent).toContain('Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15')
      expect(footer.textContent).toContain('Nghị định 356/2025/NĐ-CP')
    })
  })

  // 7. UXE-04: Skip Link, main-content landmark & RouteLoadingFallback status
  describe('7. UXE-04: Skip Link, main-content landmark & RouteLoadingFallback status', () => {
    it('render Skip Link tới #main-content và thuộc tính id/tabIndex trên thẻ main', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      const skipLink = screen.getByRole('link', { name: 'Bỏ qua đến nội dung chính' })
      expect(skipLink.getAttribute('href')).toBe('#main-content')

      const mainEl = screen.getByTestId('main-viewport')
      expect(mainEl.getAttribute('id')).toBe('main-content')
      expect(mainEl.getAttribute('tabindex')).toBe('-1')
    })

    it('RouteLoadingFallback có role="status" và aria-live="polite"', () => {
      render(<RouteLoadingFallback />)

      const fallback = screen.getByTestId('route-loading-fallback')
      expect(fallback.getAttribute('role')).toBe('status')
      expect(fallback.getAttribute('aria-live')).toBe('polite')
    })
  })

  // 8. UXE-10 & UXE-22: TopHeader @theme tokens & document.title sync
  describe('8. UXE-10 & UXE-22: TopHeader @theme tokens & document.title sync', () => {
    it('UXE-22: TopHeader dùng token md:left-sidebar và md:left-sidebar-collapsed thay vì arbitrary px', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      const header = screen.getByTestId('top-header')
      expect(header.className).toContain('md:left-sidebar')
      expect(header.className).not.toContain('md:left-[260px]')

      fireEvent.click(screen.getByRole('button', { name: 'Thu gọn sidebar' }))
      expect(header.className).toContain('md:left-sidebar-collapsed')
      expect(header.className).not.toContain('md:left-[72px]')
    })

    it('UXE-10: AppRoutes cập nhật document.title theo route hiện hành', async () => {
      useAuthStore.getState().clearSession()
      render(
        <MemoryRouter initialEntries={['/login']}>
          <AppRoutes />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(document.title).toBe('Đăng nhập | Hệ thống Điểm danh Khuôn mặt')
      })
      expect(ROUTE_NAVIGATION_META).toHaveLength(21)
    })

    it('UXE-MAJ-02: TopHeader và GlobalFooter dùng nền phẳng bg-white không có backdrop-blur', () => {
      renderShell('HR_MANAGER', '/admin/dashboard')

      const header = screen.getByTestId('top-header')
      const footer = screen.getByTestId('global-footer')
      expect(header.className).toContain('bg-white')
      expect(header.className).not.toContain('backdrop-blur')
      expect(footer.className).toContain('bg-white')
      expect(footer.className).not.toContain('backdrop-blur')
    })
  })
})
