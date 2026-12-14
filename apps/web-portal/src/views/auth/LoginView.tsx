/**
 * Giao diện Đăng nhập Phân quyền Cổng Web (UI-01, FR-19, FR-23).
 * Hỗ trợ đăng nhập bằng Email hoặc Mã nhân viên (`identifier` + `password`),
 * hiển thị banner thu hồi phiên cưỡng bức (`SESSION_REVOKED` / `ROLE_CHANGED`)
 * và liên kết khôi phục mật khẩu `/forgot-password`.
 */

import React, { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { AlertTriangle, Eye, EyeOff, X } from 'lucide-react'
import { useAuthStore, getDefaultPathForRole } from '@/store/authStore'
import { authService } from '@/services'
import { normalizeApiError } from '@/services/errorNormalizer'
import { AuthShellLayout } from '@/components/auth'
import { Button, Input, Label } from '@/components/ui'
import type {
  AuthSession,
  LoginRequest,
  UserRole,
} from '@/types'

const HR_AND_ADMIN_ROUTES = new Set([
  '/admin',
  '/admin/dashboard',
  '/admin/attendance',
  '/admin/employees',
  '/admin/departments',
  '/admin/shifts',
  '/admin/holidays-leave',
  '/admin/excuse-requests',
  '/admin/offline-sync-conflicts',
  '/admin/payroll-periods',
  '/admin/reports',
])

const DPO_AND_ADMIN_ROUTES = new Set([
  '/admin',
  '/admin/compliance',
  '/admin/audit-logs',
])

const ADMIN_ONLY_ROUTES = new Set([
  '/admin/sites',
  '/admin/kiosks',
])

function isRouteAllowedForRole(pathname: string | undefined, role: UserRole): boolean {
  if (!pathname || !pathname.startsWith('/') || pathname.startsWith('//')) return false
  const cleanPath = pathname.split('?')[0].split('#')[0]

  if (cleanPath === '/employee' || cleanPath.startsWith('/employee/')) {
    return true
  }

  if (role === 'ADMIN') {
    return (
      HR_AND_ADMIN_ROUTES.has(cleanPath) ||
      DPO_AND_ADMIN_ROUTES.has(cleanPath) ||
      ADMIN_ONLY_ROUTES.has(cleanPath)
    )
  }

  if (role === 'HR_MANAGER') {
    return HR_AND_ADMIN_ROUTES.has(cleanPath)
  }

  if (role === 'DPO') {
    return DPO_AND_ADMIN_ROUTES.has(cleanPath)
  }

  return false
}

export const LoginView: React.FC = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const setSession = useAuthStore((state) => state.setSession)
  const forcedLogoutBanner = useAuthStore((state) => state.forcedLogoutBanner)
  const clearForcedLogoutBanner = useAuthStore((state) => state.clearForcedLogoutBanner)

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname

  const loginWithCredentials = async (loginIdentifier: string, loginPass: string) => {
    setIsLoading(true)
    setError(null)

    try {
      const requestBody: LoginRequest = {
        identifier: loginIdentifier.trim(),
        password: loginPass,
      }
      const session = await authService.login(requestBody)

      setSession(session)
      const target = isRouteAllowedForRole(from, session.user.role)
        ? (from as string)
        : getDefaultPathForRole(session.user.role)
      navigate(target, { replace: true })
    } catch (err: unknown) {
      const apiError = normalizeApiError(err)
      setError(apiError.message || 'Đăng nhập không thành công. Vui lòng kiểm tra lại thông tin.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading) return
    const trimmedIdentifier = identifier.trim()
    if (!trimmedIdentifier) {
      setError('Vui lòng nhập email doanh nghiệp hoặc mã nhân viên.')
      return
    }
    if (!password) {
      setError('Vui lòng nhập mật khẩu.')
      return
    }
    await loginWithCredentials(trimmedIdentifier, password)
  }

  const handleDevQuickLogin = (role: UserRole) => {
    const mockSessions: Record<UserRole, { session: AuthSession; targetPath: string }> = {
      ADMIN: {
        session: {
          accessToken: 'mock-dev-token-admin',
          refreshToken: 'mock-dev-refresh-admin',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 86400000,
          user: {
            id: 1,
            employeeCode: 'EMP-ADMIN-001',
            fullName: 'Quản Trị Viên (Dev)',
            email: 'staging-admin@fas.company.com',
            role: 'ADMIN',
            siteId: 1,
            allowedSiteIds: [1],
            departmentId: 1,
            departmentName: 'Ban Quản Trị',
            employmentStatus: 'ACTIVE',
            biometricStatus: 'ENROLLED',
            status: 'ACTIVE',
            department: 'Ban Quản Trị',
            hasBiometric: true,
            hasPin: true,
            mustChangePassword: false,
          },
        },
        targetPath: '/admin/dashboard',
      },
      HR_MANAGER: {
        session: {
          accessToken: 'mock-dev-token-hr',
          refreshToken: 'mock-dev-refresh-hr',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 86400000,
          user: {
            id: 4,
            employeeCode: 'EMP-HR-004',
            fullName: 'Quản Lý Nhân Sự (Dev)',
            email: 'hr.manager@fas.company.com',
            role: 'HR_MANAGER',
            siteId: 1,
            allowedSiteIds: [1],
            departmentId: 2,
            departmentName: 'Phòng Nhân Sự',
            employmentStatus: 'ACTIVE',
            biometricStatus: 'ENROLLED',
            status: 'ACTIVE',
            department: 'Phòng Nhân Sự',
            hasBiometric: true,
            hasPin: true,
            mustChangePassword: false,
          },
        },
        targetPath: '/admin/dashboard',
      },
      EMPLOYEE: {
        session: {
          accessToken: 'mock-dev-token-employee',
          refreshToken: 'mock-dev-refresh-employee',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 86400000,
          user: {
            id: 2,
            employeeCode: 'EMP-DEV-002',
            fullName: 'Nhân Viên Mẫu (Dev)',
            email: 'dev.an@fas.company.com',
            role: 'EMPLOYEE',
            siteId: 1,
            allowedSiteIds: [1],
            departmentId: 3,
            departmentName: 'Phòng Phát Triển',
            employmentStatus: 'ACTIVE',
            biometricStatus: 'ENROLLED',
            status: 'ACTIVE',
            department: 'Phòng Phát Triển',
            hasBiometric: true,
            hasPin: true,
            mustChangePassword: false,
          },
        },
        targetPath: '/employee/dashboard',
      },
      DPO: {
        session: {
          accessToken: 'mock-dev-token-dpo',
          refreshToken: 'mock-dev-refresh-dpo',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 86400000,
          user: {
            id: 3,
            employeeCode: 'EMP-DPO-003',
            fullName: 'Cán Bộ DPO (Dev)',
            email: 'dpo.officer@fas.company.com',
            role: 'DPO',
            siteId: 1,
            allowedSiteIds: [1],
            departmentId: 4,
            departmentName: 'Phòng Pháp Chế & DPO',
            employmentStatus: 'ACTIVE',
            biometricStatus: 'ENROLLED',
            status: 'ACTIVE',
            department: 'Phòng Pháp Chế & DPO',
            hasBiometric: true,
            hasPin: true,
            mustChangePassword: false,
          },
        },
        targetPath: '/admin/compliance',
      },
    }

    const { session, targetPath } = mockSessions[role]
    setSession(session)
    const target = from || targetPath
    navigate(target, { replace: true })
  }

  return (
    <AuthShellLayout>
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-bold text-text-primary tracking-tight">
          Đăng nhập Cổng Web
        </h2>
        <p className="text-xs sm:text-sm text-text-secondary">
          Nhập email doanh nghiệp hoặc mã nhân viên và mật khẩu để tiếp tục
        </p>
      </div>

      {forcedLogoutBanner && (
        <div
          data-testid="forced-logout-banner"
          role="alert"
          aria-live="assertive"
          className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-0.5">
            <div className="font-semibold">
              {forcedLogoutBanner.reason === 'ROLE_CHANGED'
                ? 'Phân quyền tài khoản vừa thay đổi'
                : 'Phiên đăng nhập đã bị thu hồi'}
            </div>
            <p className="leading-relaxed">{forcedLogoutBanner.message}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={clearForcedLogoutBanner}
            aria-label="Đóng thông báo"
            className="size-7 text-amber-700 hover:bg-amber-100 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}

      {error && (
        <div
          id="login-error-alert"
          role="alert"
          aria-live="assertive"
          className="p-3 bg-rose-50 border border-rose-200 text-status-danger text-xs sm:text-sm rounded-xl"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleLoginSubmit} className="space-y-4">
        <Input
          id="identifier-input"
          data-testid="identifier-input"
          label="Email hoặc Mã nhân viên"
          type="text"
          required
          autoComplete="username"
          hasError={Boolean(error)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'login-error-alert' : undefined}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="ten.nv@company.com hoặc EMP-001"
        />

        <div className="space-y-1.5 text-left">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="password-input" className="text-xs font-semibold text-text-secondary">
              Mật khẩu
            </Label>
            <Link
              to="/forgot-password"
              data-testid="forgot-password-link"
              className="text-xs font-semibold text-brand-primary hover:text-brand-hover focus-visible:outline-hidden focus-visible:underline"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <Input
            id="password-input"
            data-testid="password-input"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="current-password"
            hasError={Boolean(error)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'login-error-alert' : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            rightIcon={
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setShowPassword((prev) => !prev)}
                className="min-w-[44px] min-h-[44px] w-8 h-8 flex items-center justify-center rounded-lg text-text-muted hover:text-text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 cursor-pointer"
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </Button>
            }
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isLoading}
          data-testid="login-submit-btn"
          className="w-full"
        >
          {isLoading ? 'Đang xác thực...' : 'Đăng nhập'}
        </Button>
      </form>

      {/* Chế độ Phát triển (Dev Mode) - Render khi import.meta.env.DEV */}
      {import.meta.env.DEV && (
        <div className="pt-4 border-t border-border-subtle space-y-3" data-testid="dev-quick-login-section">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              Chế độ Phát triển (Dev Mode)
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              {import.meta.env.VITE_ENABLE_MOCK === 'true' ? 'MOCK AUTH' : 'DEV QUICK LOGIN'}
            </span>
          </div>
          <p className="text-[11px] text-text-muted">
            Đăng nhập nhanh 1-click cho môi trường phát triển cục bộ:
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleDevQuickLogin('ADMIN')}
            >
              Admin
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleDevQuickLogin('HR_MANAGER')}
            >
              HR Manager
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleDevQuickLogin('EMPLOYEE')}
            >
              Nhân viên
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleDevQuickLogin('DPO')}
            >
              Cán bộ DPO
            </Button>
          </div>
        </div>
      )}
    </AuthShellLayout>
  )
}
