/**
 * Bộ Định Tuyến Chính của Ứng dụng Cổng Web (UI-01, UI-18, UI-24).
 * Phân luồng điều hướng Dual-Role (HR_MANAGER/ADMIN/DPO vs Tự phục vụ Cá nhân cho mọi vai trò)
 * và bảo vệ Protected Routes.
 */

import React, { useEffect, Suspense, lazy } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore, setupMultiTabAuthSync, getDefaultPathForRole } from '@/store/authStore'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'
import { PublicRoute } from '@/components/auth/PublicRoute'
import { AdminShellLayout } from '@/components/layout/AdminShellLayout'
import { useDocumentTitle } from '@/hooks'
import type { UserRole } from '@/types'

const ALL_AUTHENTICATED_ROLES: UserRole[] = ['EMPLOYEE', 'HR_MANAGER', 'DPO', 'ADMIN']

// Lazy-loaded Views
const LoginView = lazy(() =>
  import('@/views/auth/LoginView').then((m) => ({ default: m.LoginView }))
)
const ForgotPasswordView = lazy(() =>
  import('@/views/auth/ForgotPasswordView').then((m) => ({ default: m.ForgotPasswordView }))
)
const ResetPasswordView = lazy(() =>
  import('@/views/auth/ResetPasswordView').then((m) => ({ default: m.ResetPasswordView }))
)
const AdminDashboardView = lazy(() =>
  import('@/views/admin/AdminDashboardView').then((m) => ({ default: m.AdminDashboardView }))
)
const EmployeeManagementView = lazy(() =>
  import('@/views/admin/EmployeeManagementView').then((m) => ({
    default: m.EmployeeManagementView,
  }))
)
const AdminSitesView = lazy(() =>
  import('@/views/admin/AdminSitesView').then((m) => ({ default: m.AdminSitesView }))
)
const AdminDepartmentsView = lazy(() =>
  import('@/views/admin/AdminDepartmentsView').then((m) => ({ default: m.AdminDepartmentsView }))
)
const AdminHolidaysLeaveView = lazy(() =>
  import('@/views/admin/AdminHolidaysLeaveView').then((m) => ({
    default: m.AdminHolidaysLeaveView,
  }))
)
const AdminDlqConflictsView = lazy(() =>
  import('@/views/admin/AdminDlqConflictsView').then((m) => ({
    default: m.AdminDlqConflictsView,
  }))
)
const AdminKioskManagementView = lazy(() =>
  import('@/views/admin/AdminKioskManagementView').then((m) => ({
    default: m.AdminKioskManagementView,
  }))
)
const AdminAuditLogView = lazy(() =>
  import('@/views/admin/AdminAuditLogView').then((m) => ({ default: m.AdminAuditLogView }))
)
const EmployeeDashboardView = lazy(() =>
  import('@/views/employee/EmployeeDashboardView').then((m) => ({
    default: m.EmployeeDashboardView,
  }))
)
const EmployeeConsentView = lazy(() =>
  import('@/views/employee/EmployeeConsentView').then((m) => ({ default: m.EmployeeConsentView }))
)
const EmployeeDataRequestsView = lazy(() =>
  import('@/views/employee/EmployeeDataRequestsView').then((m) => ({
    default: m.EmployeeDataRequestsView,
  }))
)
const AdminAttendanceView = lazy(() =>
  import('@/views/admin/AdminAttendanceView').then((m) => ({ default: m.AdminAttendanceView }))
)
const AdminShiftManagementView = lazy(() =>
  import('@/views/admin/AdminShiftManagementView').then((m) => ({
    default: m.AdminShiftManagementView,
  }))
)
const AdminPayrollPeriodView = lazy(() =>
  import('@/views/admin/AdminPayrollPeriodView').then((m) => ({
    default: m.AdminPayrollPeriodView,
  }))
)
const AdminExcuseManagementView = lazy(() =>
  import('@/views/admin/AdminExcuseManagementView').then((m) => ({
    default: m.AdminExcuseManagementView,
  }))
)
const EmployeeExcuseHistoryView = lazy(() =>
  import('@/views/employee/EmployeeExcuseHistoryView').then((m) => ({
    default: m.EmployeeExcuseHistoryView,
  }))
)
const UnauthorizedView = lazy(() =>
  import('@/views/UnauthorizedView').then((m) => ({ default: m.UnauthorizedView }))
)
const NotFoundView = lazy(() =>
  import('@/views/NotFoundView').then((m) => ({ default: m.NotFoundView }))
)
const DesignSystemShowcaseView = lazy(() =>
  import('@/views/dev/DesignSystemShowcaseView').then((m) => ({
    default: m.DesignSystemShowcaseView,
  }))
)
const ErrorBoundaryTriggerView = lazy(() =>
  import('@/views/dev/ErrorBoundaryTriggerView').then((m) => ({
    default: m.ErrorBoundaryTriggerView,
  }))
)

export const RouteLoadingFallback: React.FC = () => (
  <div
    data-testid="route-loading-fallback"
    role="status"
    aria-live="polite"
    className="flex min-h-[300px] w-full items-center justify-center py-12"
    aria-label="Đang tải trang..."
  >
    <div className="flex flex-col items-center gap-3">
      <div className="h-8 w-8 animate-spin rounded-full border-3 border-brand-primary border-t-transparent" />
      <span className="text-sm font-medium text-text-secondary">Đang tải trang...</span>
    </div>
  </div>
)

export const RootRedirect: React.FC = () => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const userRole = useAuthStore((state) => state.user?.role)
  if (isAuthenticated && userRole) {
    return <Navigate to={getDefaultPathForRole(userRole)} replace />
  }
  return <Navigate to="/login" replace />
}

const AdminIndexRedirect: React.FC = () => {
  const userRole = useAuthStore((state) => state.user?.role)
  return <Navigate to={getDefaultPathForRole(userRole)} replace />
}

export const AppRoutes: React.FC = () => {
  const initialize = useAuthStore((state) => state.initialize)
  useDocumentTitle()

  useEffect(() => {
    initialize()
    const cleanup = setupMultiTabAuthSync()
    return cleanup
  }, [initialize])

  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Root redirect */}
        <Route path="/" element={<RootRedirect />} />

        {/* Public Auth Routes (UI-01) */}
        <Route
          path="/login"
          element={
            <PublicRoute>
              <LoginView />
            </PublicRoute>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <PublicRoute>
              <ForgotPasswordView />
            </PublicRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicRoute>
              <ResetPasswordView />
            </PublicRoute>
          }
        />

        {/* ── Không gian được bảo vệ — bọc bởi AdminShellLayout (UI-24) ── */}
        <Route element={<AdminShellLayout />}>
          {/* Không gian Quản trị HR / ADMIN / DPO */}
          <Route
            path="/admin"
            element={<ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN', 'DPO']} />}
          >
            <Route index element={<AdminIndexRedirect />} />
            <Route
              path="dashboard"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminDashboardView />
                </ProtectedRoute>
              }
            />
            <Route
              path="attendance"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminAttendanceView />
                </ProtectedRoute>
              }
            />
            <Route
              path="employees"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <EmployeeManagementView />
                </ProtectedRoute>
              }
            />
            <Route
              path="sites"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AdminSitesView />
                </ProtectedRoute>
              }
            />
            <Route
              path="departments"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminDepartmentsView />
                </ProtectedRoute>
              }
            />
            <Route
              path="shifts"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminShiftManagementView />
                </ProtectedRoute>
              }
            />
            <Route
              path="holidays-leave"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminHolidaysLeaveView />
                </ProtectedRoute>
              }
            />
            <Route
              path="excuse-requests"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminExcuseManagementView />
                </ProtectedRoute>
              }
            />
            <Route
              path="offline-sync-conflicts"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminDlqConflictsView />
                </ProtectedRoute>
              }
            />
            <Route
              path="payroll-periods"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <AdminPayrollPeriodView />
                </ProtectedRoute>
              }
            />
            <Route
              path="kiosks"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <AdminKioskManagementView />
                </ProtectedRoute>
              }
            />
            <Route
              path="reports"
              element={
                <ProtectedRoute allowedRoles={['HR_MANAGER', 'ADMIN']}>
                  <Navigate to="/admin/attendance" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="audit-logs"
              element={
                <ProtectedRoute allowedRoles={['ADMIN', 'DPO']}>
                  <Navigate to="/admin/compliance" replace />
                </ProtectedRoute>
              }
            />
            <Route
              path="compliance"
              element={
                <ProtectedRoute allowedRoles={['ADMIN', 'DPO']}>
                  <AdminAuditLogView />
                </ProtectedRoute>
              }
            />
          </Route>

          {/* Không gian Tự phục vụ Cá nhân (Mọi vai trò đã xác thực theo phạm vi self-scoped) */}
          <Route
            path="/employee"
            element={<ProtectedRoute allowedRoles={ALL_AUTHENTICATED_ROLES} />}
          >
            <Route index element={<Navigate to="/employee/dashboard" replace />} />
            <Route path="dashboard" element={<EmployeeDashboardView />} />
            <Route path="consent" element={<EmployeeConsentView />} />
            <Route path="excuse-requests" element={<EmployeeExcuseHistoryView />} />
            <Route path="data-requests" element={<EmployeeDataRequestsView />} />
          </Route>
        </Route>

        {/* Trang lỗi & 404 */}
        <Route path="/unauthorized" element={<UnauthorizedView />} />

        {/* Dev showcases chỉ gắn khi ở chế độ phát triển */}
        {import.meta.env.DEV && (
          <>
            <Route path="/dev/primitives" element={<DesignSystemShowcaseView />} />
            <Route path="/dev/error-boundary" element={<ErrorBoundaryTriggerView />} />
            <Route
              path="/dev/loading"
              element={
                <div className="min-h-screen bg-bg-app flex items-center justify-center p-4">
                  <RouteLoadingFallback />
                </div>
              }
            />
          </>
        )}

        <Route path="*" element={<NotFoundView />} />
      </Routes>
    </Suspense>
  )
}
