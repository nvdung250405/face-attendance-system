/**
 * Màn hình Bảng công & Tổng quan Cá nhân (UI-14, FR-14, FR-15).
 * Không gian tự phục vụ (self-scoped) cho mọi vai trò đã xác thực.
 */

import React, { useState, useEffect, useCallback } from 'react'
import { ShieldCheck, KeyRound, Plus } from 'lucide-react'
import { Button, InlineErrorBanner } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { useAccountSecurityActions } from '@/hooks/useAccountSecurityActions'
import { useNotificationStore } from '@/store/notificationStore'
import { ConsentModal } from '@/components/consent'
import { PinManagementModal } from '@/components/account'
import { PersonalAttendanceCalendar } from '@/components/calendar'
import { SubmitExcuseModal, type ExcusePunchOption } from '@/components/excuse'
import { consentService } from '@/services/consentService'
import { notificationService } from '@/services/notificationService'
import { attendanceService } from '@/services/attendanceService'
import { excuseService } from '@/services/excuseService'
import {
  getBiometricStatusLabel,
  getEmploymentStatusLabel,
  getPunchTypeLabel,
} from '@/constants/domainLabels'
import { formatTime, toHanoiDateISO } from '@/utils/date'
import { useEmployeeProfilePinSync } from '@/hooks'

export const EmployeeDashboardView: React.FC = () => {
  const { user } = useAuthStore()
  const { loadPinStatus, submitPin, resetPin } = useAccountSecurityActions()
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount)

  const { pinStatus, syncError: profileSyncError, syncProfileAndPin } = useEmployeeProfilePinSync()
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(() => {
    const session = consentService.getStoredConsentSession()
    return Boolean(session?.otp)
  })
  const [isPinModalOpen, setIsPinModalOpen] = useState(false)
  const [isExcuseModalOpen, setIsExcuseModalOpen] = useState(false)
  const [punchOptions, setPunchOptions] = useState<ExcusePunchOption[]>([])
  const [unreadError, setUnreadError] = useState<string | null>(null)

  const handleOpenSubmitExcuseModal = useCallback(async () => {
    setIsExcuseModalOpen(true)
    try {
      const res = await attendanceService.getMyAttendance({
        page: 0,
        size: 30,
        sort: 'punchTimestamp,desc',
      })
      const opts: ExcusePunchOption[] = (res?.content || []).map((log) => {
        const dateIso = log.workDate || toHanoiDateISO(log.punchTimestamp)
        const timeStr = formatTime(log.punchTimestamp)
        const typeLabel = getPunchTypeLabel(log.punchType)
        return {
          logId: log.id,
          label: `${dateIso} — ${typeLabel} (${timeStr})`,
          punchTime: timeStr,
          date: dateIso,
          punchType: log.punchType,
        }
      })
      setPunchOptions(opts)
    } catch {
      setPunchOptions([])
    }
  }, [])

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
          <h1 className="page-title">Bảng công của tôi</h1>
          <p className="page-subtitle">
            {user?.fullName || 'Nhân viên'}
            {user?.employeeCode ? ` (${user.employeeCode})` : ''} •{' '}
            {user?.departmentName || user?.department || 'Chung'} •{' '}
            <span
              className={`font-semibold ${
                employmentStatus === 'ACTIVE'
                  ? 'text-status-success'
                  : employmentStatus === 'SUSPENDED'
                    ? 'text-amber-600'
                    : 'text-status-danger'
              }`}
            >
              {getEmploymentStatusLabel(employmentStatus)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => void handleOpenSubmitExcuseModal()}
            data-testid="primary-submit-excuse-btn"
            leftIcon={<Plus className="w-4 h-4 shrink-0" />}
          >
            Gửi đơn giải trình
          </Button>
        </div>
      </div>

      {syncError && (
        <InlineErrorBanner
          testId="employee-dashboard-sync-error"
          message={syncError}
          onRetry={() => void syncDashboardContext()}
        />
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
                {getBiometricStatusLabel(biometricStatus)}
              </span>
            </div>
            <Button
              type="button"
              variant="link"
              onClick={() => setIsConsentModalOpen(true)}
              className="h-auto min-h-0 p-0 text-xs text-brand-primary hover:underline font-medium inline-block pt-1"
            >
              {isBiometricEnrolled
                ? 'Cập nhật / Đăng ký lại khuôn mặt'
                : 'Mở quy trình chấp thuận & mã xác nhận'}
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
              Dùng để chấm công thay thế hoặc dự phòng tại trạm chấm công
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

      {/* Modal Nộp đơn giải trình */}
      <SubmitExcuseModal
        isOpen={isExcuseModalOpen}
        onClose={() => setIsExcuseModalOpen(false)}
        punchOptions={punchOptions}
        onSubmitExcuse={(payload) => excuseService.submitExcuseRequest(payload)}
        onSuccess={() => {
          void syncDashboardContext()
        }}
      />
    </div>
  )
}
