/**
 * NotificationDrawer: Trung tâm Thông báo Trong Ứng dụng (UI-14).
 *
 * - Sử dụng NotificationItem chuẩn OpenAPI { body, readAt, eventType }.
 * - Đồng bộ danh sách thông báo & unreadCount với GET /notifications và GET /notifications/unread-count.
 * - Hỗ trợ đánh dấu đã đọc đơn lẻ (PATCH /notifications/{id}/read) và đọc tất cả (POST /notifications/read-all).
 */

import React from 'react'
import {
  Check,
  FileText,
  UserCheck,
  Calendar,
  Lock,
  AlertTriangle,
  Bell,
  X,
  ChevronRight,
  KeyRound,
  ShieldAlert,
  Loader2,
  RefreshCw,
} from 'lucide-react'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui'
import { useNotificationStore } from '@/store/notificationStore'
import { useNotificationDrawerActions } from '@/hooks/useNotifications'
import { formatDateTime } from '@/utils/date'
import type { NotificationEventType, NotificationItem } from '@/types'

const NotificationEventIcon: React.FC<{ type: NotificationEventType | string }> = ({ type }) => {
  switch (type) {
    case 'ACCOUNT_CREATED':
    case 'ENROLLMENT_COMPLETED':
      return (
        <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
          <UserCheck size={14} strokeWidth={2} />
        </div>
      )
    case 'EXCUSE_REQUEST_DECIDED':
    case 'ATTENDANCE_PUNCH':
      return (
        <div className="w-7 h-7 rounded-lg bg-emerald-100 text-status-success flex items-center justify-center shrink-0">
          <Check size={14} strokeWidth={2.5} />
        </div>
      )
    case 'DATA_REQUEST_UPDATED':
    case 'CONSENT_SIGNED':
      return (
        <div className="w-7 h-7 rounded-lg bg-indigo-100 text-brand-primary flex items-center justify-center shrink-0">
          <FileText size={14} strokeWidth={2} />
        </div>
      )
    case 'CONSENT_WITHDRAWN':
    case 'SESSION_REVOKED':
    case 'SECURITY_ALERT':
      return (
        <div className="w-7 h-7 rounded-lg bg-rose-100 text-status-danger flex items-center justify-center shrink-0">
          <ShieldAlert size={14} strokeWidth={2} />
        </div>
      )
    case 'PIN_LOCKED':
      return (
        <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
          <KeyRound size={14} strokeWidth={2} />
        </div>
      )
    case 'PAYROLL_PERIOD_LOCKED':
    case 'PAYROLL_LOCKED':
      return (
        <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
          <Lock size={14} strokeWidth={2} />
        </div>
      )
    case 'DSR_SLA_WARNING':
    case 'OFFLINE_SYNC_CONFLICT_RESOLVED':
      return (
        <div className="w-7 h-7 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
          <AlertTriangle size={14} strokeWidth={2} />
        </div>
      )
    case 'SHIFT_ASSIGNED':
      return (
        <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-600 flex items-center justify-center shrink-0">
          <Calendar size={14} strokeWidth={2} />
        </div>
      )
    default:
      return (
        <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
          <Bell size={14} strokeWidth={2} />
        </div>
      )
  }
}

function formatNotificationTime(isoString?: string | null): string {
  if (!isoString) return '—'
  const d = new Date(isoString)
  if (Number.isNaN(d.getTime())) return '—'
  return formatDateTime(isoString)
}

function isItemRead(item: NotificationItem): boolean {
  return Boolean(item.readAt ?? item.isRead)
}

export const NotificationDrawer: React.FC = () => {
  const isOpen = useNotificationStore((s) => s.isOpen)
  const setIsOpen = useNotificationStore((s) => s.setIsOpen)
  const notifications = useNotificationStore((s) => s.notifications)
  const unreadCount = useNotificationStore((s) => s.unreadCount)

  const {
    isLoading,
    errorMessage,
    syncNotifications,
    handleMarkAllRead,
    handleItemClick,
  } = useNotificationDrawerActions(isOpen)

  if (!isOpen) return null

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetContent
        side="right"
        data-testid="notification-drawer"
        hideCloseButton
        className="w-full max-w-md p-0 flex flex-col sm:max-w-md bg-surface-card border-l border-border-subtle"
      >
        <div className="w-full flex-1 flex flex-col overflow-hidden">
          {/* Drawer Header */}
          <div className="p-4 sm:p-5 border-b border-border-subtle flex items-center justify-between bg-slate-50/50">
            <div className="flex items-center gap-2">
              <SheetHeader className="border-b-0 pb-0 gap-0 text-left">
                <SheetTitle className="text-base font-bold text-text-primary">
                  Trung tâm thông báo
                </SheetTitle>
              </SheetHeader>
              {unreadCount > 0 && (
                <span
                  data-testid="drawer-unread-count-badge"
                  className="px-2 py-0.5 rounded-full text-xs font-semibold bg-brand-light text-brand-primary"
                >
                  {unreadCount} mới
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid="mark-all-read-btn"
                  onClick={() => void handleMarkAllRead()}
                  className="text-brand-primary hover:text-brand-hover hover:bg-brand-50"
                >
                  Đọc tất cả
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => void syncNotifications()}
                disabled={isLoading}
                aria-label="Làm mới thông báo"
                className="text-text-secondary hover:text-text-primary"
              >
                <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                data-testid="close-notification-drawer-btn"
                onClick={() => setIsOpen(false)}
                aria-label="Đóng bảng thông báo"
                className="text-text-secondary hover:text-text-primary"
              >
                <X size={18} strokeWidth={2} />
              </Button>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="p-3 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2"
            >
              <span>{errorMessage}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void syncNotifications()}>
                Thử lại
              </Button>
            </div>
          )}

          {/* Drawer Body: Danh sách thông báo */}
          <div className="flex-1 overflow-y-auto divide-y divide-border-subtle">
            {isLoading && notifications.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-text-muted gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
                <span className="text-xs">Đang tải thông báo...</span>
              </div>
            ) : notifications.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center text-text-muted space-y-3">
                <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-600">
                  <Bell size={24} strokeWidth={1.75} />
                </div>
                <p className="text-sm font-semibold text-text-secondary">Chưa có thông báo nào</p>
              </div>
            ) : (
              notifications.map((item) => {
                const itemRead = isItemRead(item)
                const bodyText = item.body ?? item.message ?? ''
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    data-testid={`notification-item-${item.id}`}
                    onClick={() => void handleItemClick(item)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        void handleItemClick(item)
                      }
                    }}
                    className={`group px-3.5 py-2.5 sm:px-4 sm:py-3 transition-colors flex items-center gap-3 cursor-pointer ${
                      !itemRead
                        ? 'bg-indigo-50/40 hover:bg-indigo-50/70'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <NotificationEventIcon type={item.eventType} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3
                          className={`text-xs sm:text-sm truncate ${
                            !itemRead
                              ? 'font-bold text-text-primary'
                              : 'font-medium text-text-secondary'
                          }`}
                        >
                          {item.title}
                        </h3>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] sm:text-[11px] text-text-muted">
                            {formatNotificationTime(item.createdAt)}
                          </span>
                          {!itemRead && (
                            <span
                              data-testid={`unread-dot-${item.id}`}
                              className="w-2 h-2 rounded-full bg-brand-primary"
                              title="Chưa đọc"
                            />
                          )}
                        </div>
                      </div>
                      {bodyText && (
                        <p className="text-2xs sm:text-xs text-text-secondary line-clamp-2 mt-0.5 leading-snug">
                          {bodyText}
                        </p>
                      )}
                    </div>

                    <ChevronRight
                      size={14}
                      className="text-slate-300 group-hover:text-slate-500 transition-colors shrink-0"
                    />
                  </div>
                )
              })
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
