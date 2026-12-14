/**
 * Unit Tests cho ProtectedRoute & Role Guards (SOL-WEB-001, TST-WEB-013, TASK-WEB-016).
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'
import { PublicRoute } from '@/components/auth/PublicRoute'
import { UnauthorizedView } from '@/views/UnauthorizedView'
import { NotFoundView } from '@/views/NotFoundView'
import { useAuthStore } from '@/store/authStore'
import type { AuthSession, UserProfile, UserRole } from '@/types'

function makeSession(role: UserRole, overrides: Partial<UserProfile> = {}): AuthSession {
  return {
    accessToken: `token-${role.toLowerCase()}`,
    refreshToken: `refresh-${role.toLowerCase()}`,
    tokenType: 'Bearer',
    expiresAt: Date.now() + 3600000,
    user: {
      id: 1,
      employeeCode: `NV-${role}-001`,
      fullName: `User ${role}`,
      email: `${role.toLowerCase()}@company.com`,
      role,
      siteId: 1,
      employmentStatus: 'ACTIVE',
      biometricStatus: 'ENROLLED',
      status: 'ACTIVE',
      department: 'Engineering',
      ...overrides,
    },
  }
}

describe('ProtectedRoute & Role Guard (TASK-WEB-016)', () => {
  beforeEach(() => {
    localStorage.clear()
    useAuthStore.setState({
      session: null,
      user: null,
      isAuthenticated: false,
      isInitialized: true,
    })
  })

  it('chặn truy cập trái phép và chuyển hướng về /login khi chưa đăng nhập', () => {
    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Trang Đăng Nhập</div>} />
          <Route
            path="/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['HR_MANAGER']}>
                <div>Admin Secret Page</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Admin Secret Page')).toBeNull()
    expect(screen.getByText('Trang Đăng Nhập')).toBeDefined()
  })

  it('cho phép truy cập khi người dùng đã đăng nhập và đúng role', () => {
    const hrSession = makeSession('HR_MANAGER', {
      employeeCode: 'NV-HR-001',
      fullName: 'HR Manager',
      email: 'hr@company.com',
      department: 'HR',
    })
    useAuthStore.setState({ session: hrSession, user: hrSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Trang Đăng Nhập</div>} />
          <Route
            path="/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['HR_MANAGER']}>
                <div>Admin Secret Page</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByText('Admin Secret Page')).toBeDefined()
    expect(screen.queryByText('Trang Đăng Nhập')).toBeNull()
  })

  it('điều hướng về /unauthorized khi truy cập sai quyền (Role Guard: EMPLOYEE cố vào Admin)', () => {
    const empSession = makeSession('EMPLOYEE', {
      id: 1042,
      employeeCode: 'NV-1042',
      fullName: 'Employee',
      email: 'emp@company.com',
    })
    useAuthStore.setState({ session: empSession, user: empSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/unauthorized" element={<div>Không có quyền truy cập</div>} />
          <Route
            path="/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['HR_MANAGER']}>
                <div>Admin Secret Page</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Admin Secret Page')).toBeNull()
    expect(screen.getByText('Không có quyền truy cập')).toBeDefined()
  })

  it('PublicRoute tự động chuyển hướng người dùng đã đăng nhập sang portal mặc định', () => {
    const empSession = makeSession('EMPLOYEE', {
      id: 1042,
      employeeCode: 'NV-1042',
      fullName: 'Employee',
      email: 'emp@company.com',
    })
    useAuthStore.setState({ session: empSession, user: empSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <div>Màn Hình Login</div>
              </PublicRoute>
            }
          />
          <Route path="/employee/dashboard" element={<div>Trang Nhân Viên Cá Nhân</div>} />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Màn Hình Login')).toBeNull()
    expect(screen.getByText('Trang Nhân Viên Cá Nhân')).toBeDefined()
  })

  it('UI-14..UI-17: cho phép tất cả 4 vai trò (EMPLOYEE, HR_MANAGER, DPO, ADMIN) truy cập /employee/*', () => {
    const selfServiceRoles: UserRole[] = ['EMPLOYEE', 'HR_MANAGER', 'DPO', 'ADMIN']
    for (const role of selfServiceRoles) {
      const session = makeSession(role)
      useAuthStore.setState({ session, user: session.user, isAuthenticated: true })

      const { unmount } = render(
        <MemoryRouter initialEntries={['/employee/dashboard']}>
          <Routes>
            <Route path="/admin/dashboard" element={<div>Admin Dashboard</div>} />
            <Route path="/admin/compliance" element={<div>DPO Compliance Portal</div>} />
            <Route
              path="/employee/dashboard"
              element={
                <ProtectedRoute allowedRoles={['EMPLOYEE', 'HR_MANAGER', 'DPO', 'ADMIN']}>
                  <div>Employee Self-Service ({role})</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      )

      expect(screen.getByText(`Employee Self-Service (${role})`)).toBeDefined()
      unmount()
    }
  })

  it('không cho phép ADMIN truy cập route chỉ khai báo allowedRoles=[EMPLOYEE] và chuyển về /unauthorized', () => {
    const adminSession = makeSession('ADMIN', {
      id: 2,
      employeeCode: 'ADM-001',
      fullName: 'System Admin',
      email: 'admin@company.com',
      department: 'IT',
    })
    useAuthStore.setState({ session: adminSession, user: adminSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/employee/dashboard']}>
        <Routes>
          <Route path="/unauthorized" element={<div>Không có quyền truy cập</div>} />
          <Route
            path="/employee/dashboard"
            element={
              <ProtectedRoute allowedRoles={['EMPLOYEE']}>
                <div>Employee Page</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Employee Page')).toBeNull()
    expect(screen.getByText('Không có quyền truy cập')).toBeDefined()
  })

  it('điều hướng DPO về /unauthorized khi cố truy cập route HR_MANAGER/ADMIN', () => {
    const dpoSession = makeSession('DPO', {
      id: 3,
      employeeCode: 'DPO-001',
      fullName: 'DPO Officer',
      email: 'dpo@company.com',
      department: 'Compliance',
    })
    useAuthStore.setState({ session: dpoSession, user: dpoSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <Routes>
          <Route path="/unauthorized" element={<div>Không có quyền truy cập</div>} />
          <Route
            path="/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                <div>Admin Dashboard</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Admin Dashboard')).toBeNull()
    expect(screen.getByText('Không có quyền truy cập')).toBeDefined()
  })

  it('chặn HR_MANAGER truy cập route chỉ dành cho ADMIN (/admin/kiosks, /admin/sites) và chuyển về /unauthorized', () => {
    const hrSession = makeSession('HR_MANAGER', {
      id: 4,
      employeeCode: 'HR-001',
      fullName: 'HR Manager',
      email: 'hr@company.com',
      department: 'HR',
    })
    useAuthStore.setState({ session: hrSession, user: hrSession.user, isAuthenticated: true })

    render(
      <MemoryRouter initialEntries={['/admin/kiosks']}>
        <Routes>
          <Route path="/unauthorized" element={<div>Không có quyền truy cập</div>} />
          <Route
            path="/admin/kiosks"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <div>Kiosk Management</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.queryByText('Kiosk Management')).toBeNull()
    expect(screen.getByText('Không có quyền truy cập')).toBeDefined()
  })

  it('UXE-23: UnauthorizedView và NotFoundView hiển thị đúng 1 <h1> chuẩn, không mã HTTP và nút Về trang chính', () => {
    const { unmount } = render(
      <MemoryRouter>
        <UnauthorizedView />
      </MemoryRouter>
    )
    const unauthH1 = screen.getAllByRole('heading', { level: 1 })
    expect(unauthH1).toHaveLength(1)
    expect(unauthH1[0].textContent).toBe('Không có quyền truy cập')
    expect(screen.queryByText('403')).toBeNull()
    expect(screen.getByText(/không có quyền truy cập trang này/i)).toBeDefined()
    expect(screen.getByRole('link', { name: /Về trang chính/i })).toBeDefined()
    unmount()

    render(
      <MemoryRouter>
        <NotFoundView />
      </MemoryRouter>
    )
    const notFoundH1 = screen.getAllByRole('heading', { level: 1 })
    expect(notFoundH1).toHaveLength(1)
    expect(notFoundH1[0].textContent).toBe('Không tìm thấy trang')
    expect(screen.queryByText('404')).toBeNull()
    expect(screen.getByText(/không tồn tại hoặc đã được thay đổi/i)).toBeDefined()
    expect(screen.getByRole('link', { name: /Về trang chính/i })).toBeDefined()
  })
})
