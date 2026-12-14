/**
 * Màn hình Bảng công & Tổng quan Cá nhân (UI-14, FR-14, FR-15).
 * Không gian tự phục vụ (self-scoped) cho mọi vai trò đã xác thực.
 */

import React, { useState, useEffect, useCallback } from 'react'
import { ShieldCheck, KeyRound, Bell, AlertCircle, RefreshCw } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { useAccountSecurityActions } from '@/hooks/useAccountSecurityActions'
import { useNotificationStore } from '@/store/notificationStore'
import { ConsentModal } from '@/components/consent'
import { PinManagementModal, LogoutConfirmModal } from '@/components/account'
import { PersonalAttendanceCalendar } from '@/components/calendar'
import { consentService } from '@/services/consentService'
import { notificationService } from '@/services/notificationService'
import { useEmployeeProfilePinSync } from '@/hooks'

const EMPLOYMENT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Đang làm việc',
  SUSPENDED: 'Tạm đình chỉ',
  TERMINATED: 'Đã nghỉ việc',
}

const BIOMETRIC_STATUS_LABELS: Record<string, string> = {
  NOT_CONSENTED: 'Chưa ký chấp thuận sinh trắc học',
  CONSENTED_PENDING_ENROLL: 'Đã ký cam kết — Đang chờ quét mặt tại Kiosk',
  ENROLLED: 'Đã kích hoạt nhận diện khuôn mặt trên Kiosk',
  WITHDRAWN: 'Đã rút chấp thuận sinh trắc học (dùng Mã PIN)',
}

export const EmployeeDashboardView: React.FC = () => {
  const { user } = useAuthStore()
  const { loadPinStatus, submitPin, resetPin, confirmLogout } = useAccountSecurityActions()
  const unreadCount = useNotificationStore((s) => s.unreadCount)
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount)
  const setNotificationDrawerOpen = useNotificationStore((s) => s.setIsOpen)

  const { pinStatus, syncError: profileSyncError, syncProfileAndPin } = useEmployeeProfilePinSync()
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(() => {
    const session = consentService.getStoredConsentSession()
    return Boolean(session?.otp)
  })
  const [isPinModalOpen, setIsPinModalOpen] = useState(false)
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false)
  const [unreadError, setUnreadError] = useState<string | null>(null)

  const syncDashboardContext = useCallback(async () => {
    const [, unreadRes] = await Promise.allSettled([
      syncProfileAndPin(),
      notificationService.getUnreadCount(),
    ])

    if (unreadRes.status === 'fulfilled') {
      setUnreadCount(unreadRes.value)
      setUnreadError(null)
    } else {
      setUnreadError(
        normalizeApiError(unreadRes.reason).message ||
          'Không thể đồng bộ đầy đủ dữ liệu cá nhân. Vui lòng thử lại.'
      )
    }
  }, [syncProfileAndPin, setUnreadCount])

  const syncError = profileSyncError || unreadError

  useEffect(() => {
    const timer = setTimeout(() => {
      void syncDashboardContext()
    }, 0)
    return () => clearTimeout(timer)
  }, [syncDashboardContext])

  const employmentStatus = user?.employmentStatus ?? user?.status ?? 'ACTIVE'
  const biometricStatus =
    user?.biometricStatus ??
    (user?.hasBiometric ? 'ENROLLED' : 'NOT_CONSENTED')
  const isBiometricEnrolled = biometricStatus === 'ENROLLED'
  const isPinConfigured = Boolean(pinStatus?.pinConfigured ?? pinStatus?.hasPin ?? user?.hasPin)
  const isPinLocked = Boolean(pinStatus?.isLocked)

  return (
    <div data-testid="employee-dashboard-view" className="space-y-6">
      {/* ── Tiêu đề & Tác vụ hàng đầu ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="sr-only">Cổng Thông Tin Nhân Viên</span>
          <h1 className="page-title">
            Xin chào, {user?.fullName || 'Nhân Viên'}{' '}
            {user?.employeeCode ? `(${user.employeeCode})` : ''}
          </h1>
          <p className="page-subtitle">
            Phòng ban: {user?.departmentName || user?.department || 'Chung'} • Trạng thái nhân sự:{' '}
            <span
              className={`font-semibold ${
                employmentStatus === 'ACTIVE'
                  ? 'text-status-success'
                  : employmentStatus === 'SUSPENDED'
                    ? 'text-amber-600'
                    : 'text-status-danger'
              }`}
            >
              {EMPLOYMENT_STATUS_LABELS[employmentStatus] ?? 'Đang làm việc'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => setNotificationDrawerOpen(true)}
            data-testid="open-notifications-btn"
            className="gap-2"
          >
            <Bell className="w-4 h-4 shrink-0" />
            <span>Thông báo</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-brand-primary text-white text-2xs font-bold">
                {unreadCount}
              </span>
            )}
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => setIsLogoutModalOpen(true)}
            className="hover:bg-rose-50 hover:text-status-danger"
          >
            Đăng xuất
          </Button>
        </div>
      </div>

      {syncError && (
        <div
          role="alert"
          data-testid="employee-dashboard-sync-error"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{syncError}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void syncDashboardContext()}
            className="shrink-0 gap-1.5 border-rose-300 text-rose-700 hover:bg-rose-100"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Thử lại</span>
          </Button>
        </div>
      )}

      {/* Banner nhắc đăng ký sinh trắc học (tùy chọn, không ép buộc) */}
      {!isBiometricEnrolled && (
        <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-1 rounded-lg bg-blue-100 text-blue-700 mt-0.5 shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-blue-950 flex items-center gap-2 flex-wrap">
                <span>Chấp thuận &amp; Kích hoạt Điểm danh Khuôn mặt</span>
                <Badge
                  variant="info"
                  icon={<ShieldCheck className="w-3 h-3 shrink-0" />}
                  className="text-2xs"
                >
                  Luật 91/2025/QH15 &amp; NĐ 356/2025/NĐ-CP
                </Badge>
              </h2>
              <p className="text-xs text-blue-800 mt-1 max-w-xl leading-relaxed">
                {biometricStatus === 'CONSENTED_PENDING_ENROLL'
                  ? 'Bạn đã ký chấp thuận. Vui lòng dùng mã OTP 6 chữ số để hoàn tất quét khuôn mặt tại trạm Kiosk.'
                  : 'Bạn có thể tự nguyện ký chấp thuận để nhận mã OTP kích hoạt khuôn mặt, hoặc sử dụng Mã PIN 6 chữ số dự phòng tại Kiosk.'}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => setIsConsentModalOpen(true)}
            data-testid="open-consent-modal-btn"
            className="gap-2 shrink-0 self-start md:self-auto"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {biometricStatus === 'CONSENTED_PENDING_ENROLL'
                ? 'Xem mã OTP Kiosk'
                : 'Ký chấp thuận ngay'}
            </span>
          </Button>
        </div>
      )}

      {/* Summary card */}
      <div className="card-surface p-6 space-y-4">
        <h2 className="text-base font-bold text-text-primary">Trạng thái Nhận diện &amp; Điểm danh</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 bg-slate-50 border border-border-subtle rounded-xl space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                Dữ liệu khuôn mặt
              </span>
              <ShieldCheck className="w-4 h-4 text-brand-primary" />
            </div>
            <div className="text-sm font-bold text-text-primary">
              <span
                className={
                  isBiometricEnrolled
                    ? 'text-status-success'
                    : biometricStatus === 'WITHDRAWN'
                      ? 'text-rose-700'
                      : 'text-amber-700'
                }
              >
                {BIOMETRIC_STATUS_LABELS[biometricStatus] || biometricStatus}
              </span>
            </div>
            <Button
              type="button"
              variant="link"
              onClick={() => setIsConsentModalOpen(true)}
              className="h-auto min-h-0 p-0 text-xs text-brand-primary hover:underline font-medium inline-block pt-1"
            >
              {isBiometricEnrolled ? 'Cập nhật / Đăng ký lại khuôn mặt' : 'Mở quy trình chấp thuận & OTP'}
            </Button>
          </div>

          <div className="p-4 bg-slate-50 border border-border-subtle rounded-xl space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-secondary uppercase tracking-wider">
                Mã PIN dự phòng
              </span>
              <KeyRound className="w-4 h-4 text-text-muted" />
            </div>
            <div className="text-sm font-bold text-text-primary">
              {isPinLocked ? (
                <span className="text-status-danger">Đang tạm khóa</span>
              ) : isPinConfigured ? (
                <span className="text-status-success">Đã thiết lập</span>
              ) : (
                <span className="text-text-muted">Chưa tạo mã PIN</span>
              )}
            </div>
            <p className="text-xs text-text-tertiary">
              Dùng để chấm công thay thế hoặc dự phòng tại bàn phím Kiosk
            </p>
            <Button
              type="button"
              variant="link"
              onClick={() => setIsPinModalOpen(true)}
              data-testid="open-pin-modal-btn"
              className="h-auto min-h-0 p-0 text-xs text-brand-primary hover:underline font-medium inline-block pt-1 cursor-pointer"
            >
              {isPinLocked
                ? 'Đặt lại mã PIN bằng mật khẩu'
                : isPinConfigured
                  ? 'Đổi / Đặt lại mã PIN'
                  : 'Thiết lập mã PIN ngay'}
            </Button>
          </div>
        </div>
      </div>

      {/* Lịch chấm công cá nhân 7 cột & nhật ký lượt quẹt phân trang */}
      <PersonalAttendanceCalendar />

      {/* Modal Ký cam kết Informed Consent */}
      <ConsentModal
        isOpen={isConsentModalOpen}
        onClose={() => setIsConsentModalOpen(false)}
        defaultPurpose={isBiometricEnrolled ? 'RE_ENROLL' : 'INITIAL_ENROLL'}
        onSuccess={() => {
          void syncDashboardContext()
        }}
      />

      {/* Modal Thiết lập / Đổi / Đặt lại Mã PIN Dự phòng */}
      <PinManagementModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        onLoadPinStatus={loadPinStatus}
        onSubmitPin={submitPin}
        onResetPin={resetPin}
        onSuccess={() => {
          void syncDashboardContext()
        }}
      />

      {/* Modal Xác nhận Đăng xuất */}
      <LogoutConfirmModal
        isOpen={isLogoutModalOpen}
        onClose={() => setIsLogoutModalOpen(false)}
        onConfirmLogout={confirmLogout}
      />
    </div>
  )
}
