/**
 * Khung Bố cục Quản trị Admin Shell (UI-24).
 *
 * - Sidebar 260px (thu gọn 72px) cố định bên trái.
 * - TopHeader 64px sticky top-0.
 * - useStompClient kích hoạt kết nối STOMP và xử lý forced-logout <= 1s.
 * - Hiển thị forcedLogoutBanner khi nhận SESSION_REVOKED / ROLE_CHANGED.
 */

import React, { useState, useEffect } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { AlertTriangle, X } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { TopHeader } from './TopHeader'
import { GlobalFooter } from './GlobalFooter'
import { useStompClient, useAuthSessionSync } from '@/hooks'
import { useAuthStore } from '@/store/authStore'
import { Button } from '@/components/ui'
import type { UserRole } from '@/types'

const SIDEBAR_WIDTH = 260
const SIDEBAR_COLLAPSED_WIDTH = 72

const DEV_ROLE_OPTIONS: Array<{ role: UserRole; label: string; ariaLabel: string }> = [
  { role: 'ADMIN', label: 'Admin', ariaLabel: 'Chuyển sang vai trò Admin' },
  { role: 'HR_MANAGER', label: 'HR', ariaLabel: 'Chuyển sang vai trò HR Manager' },
  { role: 'EMPLOYEE', label: 'Nhân viên', ariaLabel: 'Chuyển sang vai trò Nhân viên' },
  { role: 'DPO', label: 'DPO', ariaLabel: 'Chuyển sang vai trò DPO' },
]

export const AdminShellLayout: React.FC = () => {
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 1024
    }
    return false
  })

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1024) {
        setCollapsed((prev) => (prev ? prev : true))
      }
    }
    window.addEventListener('resize', handleResize, { passive: true })
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (collapsed) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCollapsed(true)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [collapsed])

  useAuthSessionSync()

  useStompClient({
    autoConnect: true,
    onForcedDisconnect: () => {
      navigate('/login', { replace: true })
    },
  })

  const user = useAuthStore((state) => state.user)
  const updateUser = useAuthStore((state) => state.updateUser)
  const forcedLogoutBanner = useAuthStore((state) => state.forcedLogoutBanner)
  const clearForcedLogoutBanner = useAuthStore((state) => state.clearForcedLogoutBanner)

  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH

  return (
    <div className="min-h-screen bg-bg-app" data-testid="admin-shell-layout">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-brand-primary focus:text-white focus:font-semibold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-primary"
      >
        Bỏ qua đến nội dung chính
      </a>
      <Sidebar collapsed={collapsed} onToggleCollapse={() => setCollapsed((v) => !v)} />

      <div
        className={`transition-all duration-200 ease-in-out flex flex-col min-h-screen ${
          collapsed ? 'md:ml-sidebar-collapsed' : 'md:ml-sidebar'
        } ml-0 min-w-0`}
      >
        <TopHeader
          sidebarWidth={sidebarWidth}
          collapsed={collapsed}
          onToggleSidebar={() => setCollapsed((v) => !v)}
        />

        <main
          id="main-content"
          tabIndex={-1}
          data-testid="main-viewport"
          className="flex-1 min-w-0 flex flex-col pt-top-header focus:outline-none"
        >
          {forcedLogoutBanner && (
            <div
              data-testid="forced-logout-banner"
              role="alert"
              aria-live="assertive"
              className="mx-3 sm:mx-6 mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <span className="font-semibold">
                  {forcedLogoutBanner.reason === 'ROLE_CHANGED'
                    ? 'Vai trò phân quyền đã thay đổi: '
                    : 'Phiên làm việc đã bị thu hồi: '}
                </span>
                <span>{forcedLogoutBanner.message}</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={clearForcedLogoutBanner}
                aria-label="Đóng cảnh báo phiên"
                className="h-auto w-auto p-1 rounded-md text-amber-700 hover:bg-amber-100 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}

          <div className="flex-1 p-3 sm:p-6 pb-8 max-sm:pb-12 max-sm:px-3">
            <Outlet />
          </div>
          <GlobalFooter />
        </main>
      </div>

      {!collapsed && (
        <div
          data-testid="mobile-overlay"
          className="fixed inset-0 z-35 bg-slate-950/60 backdrop-blur-xs md:hidden transition-opacity"
          onClick={() => setCollapsed(true)}
          aria-hidden="true"
        />
      )}

      {import.meta.env.DEV && (
        <aside
          data-testid="dev-badge"
          aria-label="Bảng điều khiển chế độ phát triển"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-1.5 text-xs font-mono text-slate-200 shadow-lg backdrop-blur-md border border-slate-700/80"
        >
          <span className="font-semibold text-amber-400">
            {import.meta.env.VITE_ENABLE_MOCK === 'true' ? '[DEV MOCK]' : '[DEV MODE]'}
          </span>
          <span className="text-slate-600" aria-hidden="true">
            |
          </span>
          <span className="text-xs font-sans text-slate-300">Vai trò:</span>
          <div
            role="group"
            aria-label="Chuyển đổi vai trò người dùng nhanh"
            className="flex items-center rounded bg-slate-800 p-0.5 border border-slate-700 text-xs font-sans"
          >
            {DEV_ROLE_OPTIONS.map((opt) => (
              <Button
                key={opt.role}
                type="button"
                variant="ghost"
                aria-label={opt.ariaLabel}
                onClick={() => updateUser({ role: opt.role })}
                className={`h-auto min-h-0 px-2 py-0.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                  user?.role === opt.role
                    ? 'bg-indigo-600 text-white shadow-xs hover:bg-indigo-600 hover:text-white'
                    : 'text-slate-300 hover:text-white hover:bg-transparent'
                }`}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        </aside>
      )}
    </div>
  )
}
