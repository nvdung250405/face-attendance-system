/**
 * Thanh Điều hướng Bên trái Admin Shell (UI-24).
 *
 * - Chiều rộng 260px (mở rộng) / 72px (thu gọn).
 * - Phân tách hai nhóm rõ ràng: "Quản trị / Tuân thủ" và "Tự phục vụ Cá nhân"
 *   (mọi vai trò đã đăng nhập đều truy cập được nhóm Tự phục vụ Cá nhân).
 */

import React, { useState, useMemo } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui'
import {
  LayoutDashboard,
  History,
  Users,
  Building2,
  Network,
  Calendar,
  CalendarOff,
  AlertTriangle,
  Lock,
  Monitor,
  ShieldCheck,
  CalendarCheck,
  ScanFace,
  MessageSquareText,
  FileQuestion,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
} from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { LogoutConfirmModal } from '@/components/account'
import { useAccountSecurityActions } from '@/hooks/useAccountSecurityActions'
import { ROUTE_NAVIGATION_META, type RouteNavigationMeta } from '@/constants/navigation'
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '@/components/ui/tooltip'

const NAV_ICONS: Record<string, React.ReactNode> = {
  '/admin/dashboard': <LayoutDashboard size={20} strokeWidth={1.75} />,
  '/admin/attendance': <History size={20} strokeWidth={1.75} />,
  '/admin/employees': <Users size={20} strokeWidth={1.75} />,
  '/admin/sites': <Building2 size={20} strokeWidth={1.75} />,
  '/admin/departments': <Network size={20} strokeWidth={1.75} />,
  '/admin/shifts': <Calendar size={20} strokeWidth={1.75} />,
  '/admin/holidays-leave': <CalendarOff size={20} strokeWidth={1.75} />,
  '/admin/excuse-requests': <FileQuestion size={20} strokeWidth={1.75} />,
  '/admin/offline-sync-conflicts': <AlertTriangle size={20} strokeWidth={1.75} />,
  '/admin/payroll-periods': <Lock size={20} strokeWidth={1.75} />,
  '/admin/kiosks': <Monitor size={20} strokeWidth={1.75} />,
  '/admin/compliance': <ShieldCheck size={20} strokeWidth={1.75} />,
  '/employee/dashboard': <CalendarCheck size={20} strokeWidth={1.75} />,
  '/employee/consent': <ScanFace size={20} strokeWidth={1.75} />,
  '/employee/excuse-requests': <FileQuestion size={20} strokeWidth={1.75} />,
  '/employee/data-requests': <MessageSquareText size={20} strokeWidth={1.75} />,
}

export interface SidebarProps {
  collapsed: boolean
  onToggleCollapse: () => void
}

export const Sidebar: React.FC<SidebarProps> = ({ collapsed, onToggleCollapse }) => {
  const userRole = useAuthStore((s) => s.user?.role)
  const location = useLocation()
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false)
  const { confirmLogout } = useAccountSecurityActions()

  const { adminItems, selfItems } = useMemo(() => {
    const visible = ROUTE_NAVIGATION_META.filter(
      (item) => item.showInSidebar && userRole && item.roles?.includes(userRole)
    )
    return {
      adminItems: visible.filter((item) => item.group === 'admin'),
      selfItems: visible.filter((item) => item.group === 'self'),
    }
  }, [userRole])

  const renderNavItem = (item: RouteNavigationMeta) => {
    const isActive = location.pathname === item.to
    const icon = NAV_ICONS[item.to]
    const linkClassName = [
      'flex items-center rounded-xl min-h-[44px] text-sm font-medium transition-all duration-150',
      collapsed ? 'justify-center px-0 w-11 h-11 mx-auto' : 'px-3 py-2.5 gap-3',
      'group relative select-none focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900',
      isActive
        ? 'bg-indigo-600 text-white font-semibold shadow-xs'
        : 'text-slate-300 hover:bg-white/8 hover:text-white',
    ].join(' ')

    const navLink = (
      <NavLink
        to={item.to}
        onClick={() => {
          if (window.innerWidth < 768 && !collapsed) {
            onToggleCollapse()
          }
        }}
        className={linkClassName}
      >
        <span className="shrink-0 transition-colors duration-150">{icon}</span>
        {!collapsed && <span className="truncate whitespace-nowrap">{item.navLabel}</span>}
      </NavLink>
    )

    return (
      <React.Fragment key={item.to}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>{navLink}</TooltipTrigger>
            <TooltipContent side="right" sideOffset={12}>
              {item.navLabel}
            </TooltipContent>
          </Tooltip>
        ) : (
          navLink
        )}
      </React.Fragment>
    )
  }

  return (
    <aside
      data-testid="sidebar"
      data-collapsed={collapsed}
      className={`fixed left-0 top-0 h-screen z-40 flex flex-col bg-gradient-to-b from-sidebar-from to-sidebar-to border-r border-white/8 overflow-hidden shrink-0 shadow-sm transition-[width,transform] duration-200 ease-in-out ${
        collapsed
          ? 'w-sidebar-collapsed -translate-x-full md:translate-x-0'
          : 'w-sidebar translate-x-0'
      }`}
    >
      {/* ── Logo ── */}
      <div className="flex items-center justify-between px-4.5 h-16 border-b border-white/8 shrink-0 bg-white/2">
        <div className="flex items-center gap-3">
          <div className="w-9.5 h-9.5 rounded-xl bg-indigo-600 flex items-center justify-center font-black text-white text-sm shrink-0 shadow-xs ring-1 ring-white/15 tracking-wide">
            FAS
          </div>
          {!collapsed && (
            <div className="overflow-hidden">
              <div className="text-white font-bold text-sm tracking-tight leading-tight whitespace-nowrap">
                FAS Portal
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 ring-2 ring-emerald-400/20" />
                <span className="text-slate-400 text-2xs font-semibold tracking-wider uppercase">
                  Cổng chấm công
                </span>
              </div>
            </div>
          )}
        </div>
        {!collapsed && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            id="sidebar-close-mobile"
            data-testid="sidebar-close-mobile"
            aria-label="Đóng sidebar"
            onClick={onToggleCollapse}
            className="md:hidden p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900"
          >
            <X size={20} />
          </Button>
        )}
      </div>

      {/* ── Nav Menu ── */}
      <TooltipProvider delayDuration={150}>
        <nav
          aria-label="Điều hướng chính"
          className="flex-1 overflow-y-auto overflow-x-hidden py-4 space-y-4 px-3"
        >
          {adminItems.length > 0 && (
            <div className="space-y-1" data-testid="sidebar-group-admin">
              {!collapsed && (
                <div className="px-3 pb-1 text-2xs font-bold uppercase tracking-wider text-slate-400">
                  Quản trị / Tuân thủ
                </div>
              )}
              {adminItems.map(renderNavItem)}
            </div>
          )}

          {adminItems.length > 0 && selfItems.length > 0 && collapsed && (
            <hr className="border-white/10 my-2" aria-hidden="true" />
          )}

          {selfItems.length > 0 && (
            <div className="space-y-1" data-testid="sidebar-group-self">
              {!collapsed && (
                <div className="px-3 pb-1 text-2xs font-bold uppercase tracking-wider text-slate-400">
                  Tự phục vụ Cá nhân
                </div>
              )}
              {selfItems.map(renderNavItem)}
            </div>
          )}
        </nav>
      </TooltipProvider>

      {/* ── Footer: Toggle + Logout ── */}
      <div className="shrink-0 border-t border-white/8 px-3 py-3 space-y-1 bg-black/20">
        <Button
          type="button"
          variant="ghost"
          id="sidebar-toggle"
          aria-label={collapsed ? 'Mở rộng sidebar' : 'Thu gọn sidebar'}
          onClick={onToggleCollapse}
          className={`w-full hidden md:flex items-center justify-start rounded-xl min-h-[44px] text-slate-300 hover:bg-white/8 hover:text-white transition-all duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
            collapsed ? 'justify-center px-0 w-11 mx-auto' : 'px-3 py-2.5 gap-3'
          }`}
        >
          <span className="shrink-0">
            {collapsed ? (
              <ChevronRight size={18} strokeWidth={2} />
            ) : (
              <ChevronLeft size={18} strokeWidth={2} />
            )}
          </span>
          {!collapsed && <span className="text-sm font-medium whitespace-nowrap">Thu gọn</span>}
        </Button>

        <Button
          type="button"
          variant="ghost"
          id="sidebar-logout"
          onClick={() => setIsLogoutModalOpen(true)}
          title={collapsed ? 'Đăng xuất' : undefined}
          className={`w-full flex items-center justify-start rounded-xl min-h-[44px] text-slate-300 hover:bg-rose-500/20 hover:text-rose-200 transition-all duration-150 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 ${
            collapsed ? 'justify-center px-0 w-11 mx-auto' : 'px-3 py-2.5 gap-3'
          }`}
        >
          <span className="shrink-0">
            <LogOut size={18} strokeWidth={1.75} />
          </span>
          {!collapsed && <span className="text-sm font-medium whitespace-nowrap">Đăng xuất</span>}
        </Button>
      </div>

      <LogoutConfirmModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirmLogout={confirmLogout}
      />
    </aside>
  )
}
