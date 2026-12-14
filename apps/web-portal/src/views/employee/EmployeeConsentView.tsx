/**
 * EmployeeConsentView: Màn hình Chấp thuận Sinh trắc học, OTP 48h & Mã PIN Cá nhân (UI-15, FR-05, FR-06, FR-08).
 *
 * - Áp dụng quy tắc chống thao túng (anti-dark-pattern):
 *   + Lựa chọn sinh trắc học và chấm công Mã PIN dự phòng hiển thị bình đẳng.
 *   + Rút chấp thuận 1 chạm ngang hàng (mở SPRUCE ConsentWithdrawalModal).
 *   + Hỗ trợ cả INITIAL_ENROLL và RE_ENROLL, hiển thị OtpDisplayCard khi có phiên OTP trong RAM,
 *     lắng nghe STOMP /user/queue/enrollment, và hiển thị ConsentWithdrawalTimeline (7 ngày / 20 ngày).
 */

import React, { useState, useEffect, useCallback } from 'react'
import {
  RefreshCw,
  Shield,
  ScanFace,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Clock,
  ShieldOff,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import { useAccountSecurityActions } from '@/hooks/useAccountSecurityActions'
import {
  ConsentModal,
  ConsentWithdrawalModal,
  ConsentWithdrawalTimeline,
  OtpDisplayCard,
  PersonalPinCard,
} from '@/components/consent'
import { PinManagementModal } from '@/components/account'
import { consentService } from '@/services/consentService'
import { dataSubjectService } from '@/services/dataSubjectService'
import { useEnrollmentStatus } from '@/services/hooks/useEnrollmentStatus'
import { useEmployeeProfilePinSync } from '@/hooks'
import type {
  ConsentFlowSession,
  SessionPurpose,
  WithdrawConsentResponse,
} from '@/types'

export const EmployeeConsentView: React.FC = () => {
  const { user, updateUser } = useAuthStore()
  const { loadPinStatus, submitPin, resetPin } = useAccountSecurityActions()
  const [isConsentModalOpen, setIsConsentModalOpen] = useState(false)
  const [consentPurpose, setConsentPurpose] = useState<SessionPurpose>('INITIAL_ENROLL')
  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false)
  const [isPinModalOpen, setIsPinModalOpen] = useState(false)
  const [pinModalInitialMode, setPinModalInitialMode] = useState<'auto' | 'reset'>('auto')

  const [isRefreshing, setIsRefreshing] = useState(false)
  const [withdrawalError, setWithdrawalError] = useState<string | null>(null)
  const [withdrawal, setWithdrawal] = useState<WithdrawConsentResponse | null>(null)
  const [isLoadingPin, setIsLoadingPin] = useState(true)
  const { pinStatus, syncError: profileSyncError, syncProfileAndPin } = useEmployeeProfilePinSync()
  const [activeOtpSession, setActiveOtpSession] = useState<ConsentFlowSession | null>(() =>
    consentService.getStoredConsentSession()
  )

  const refreshProfile = useCallback(async () => {
    setIsRefreshing(true)
    setIsLoadingPin(true)
    const [, withdrawalRes] = await Promise.allSettled([
      syncProfileAndPin(),
      dataSubjectService.getLatestWithdrawal(),
    ])

    if (withdrawalRes.status === 'fulfilled') {
      setWithdrawal(withdrawalRes.value)
      setWithdrawalError(null)
    } else {
      setWithdrawalError(
        normalizeApiError(withdrawalRes.reason).message ||
          'Không thể tải đầy đủ trạng thái chấp thuận và mã PIN. Vui lòng thử lại.'
      )
    }

    setActiveOtpSession(consentService.getStoredConsentSession())
    setIsRefreshing(false)
    setIsLoadingPin(false)
  }, [syncProfileAndPin])

  const syncError = profileSyncError || withdrawalError

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshProfile()
    }, 0)
    return () => clearTimeout(timer)
  }, [refreshProfile])

  // Lắng nghe STOMP /user/queue/enrollment nếu người dùng đóng modal và giữ phiên OTP trên trang
  const { isConnected: isStompConnected } = useEnrollmentStatus({
    enabled: Boolean(activeOtpSession?.otp) && !isConsentModalOpen,
    enrollmentSessionId: activeOtpSession?.enrollmentSessionId ?? null,
    autoConnect: true,
    onSuccess: () => {
      consentService.clearConsentSession()
      setActiveOtpSession(null)
      updateUser({
        biometricStatus: 'ENROLLED',
        employmentStatus: 'ACTIVE',
        status: 'ACTIVE',
        hasBiometric: true,
      })
      void refreshProfile()
    },
  })

  const biometricStatus =
    user?.biometricStatus ?? (user?.hasBiometric ? 'ENROLLED' : 'NOT_CONSENTED')
  const isEnrolled = biometricStatus === 'ENROLLED'
  const canWithdraw =
    isEnrolled || biometricStatus === 'CONSENTED_PENDING_ENROLL'
  const isPinConfigured = Boolean(pinStatus?.pinConfigured ?? pinStatus?.hasPin ?? user?.hasPin)

  const openConsentFor = (purpose: SessionPurpose) => {
    setConsentPurpose(purpose)
    setIsConsentModalOpen(true)
  }

  return (
    <div data-testid="employee-consent-view" className="space-y-6">
      {/* ── Tiêu đề trang ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Sinh trắc học, OTP &amp; Mã PIN Cá nhân</h1>
          <p className="page-subtitle">
            Quản lý chấp thuận có thông tin &amp; lựa chọn phương thức chấm công
            tự nguyện theo Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => void refreshProfile()}
          disabled={isRefreshing}
          className="self-start sm:self-auto flex items-center gap-2 shrink-0"
          title="Đồng bộ lại trạng thái sinh trắc & PIN từ máy chủ"
        >
          <RefreshCw size={16} className={`shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
          <span>{isRefreshing ? 'Đang đồng bộ...' : 'Làm mới'}</span>
        </Button>
      </div>

      {syncError && (
        <div
          role="alert"
          data-testid="employee-consent-sync-error"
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
            onClick={() => void refreshProfile()}
            className="shrink-0 gap-1.5 border-rose-300 text-rose-700 hover:bg-rose-100"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Thử lại</span>
          </Button>
        </div>
      )}

      {/* ── Khung Thông tin Pháp lý (Anti-Dark-Pattern) ── */}
      <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 flex flex-col md:flex-row items-start gap-3">
        <div className="p-1 rounded-lg bg-blue-100 text-blue-700 mt-0.5 shrink-0">
          <Shield size={20} strokeWidth={2} className="shrink-0" />
        </div>
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-blue-950 flex items-center gap-2 flex-wrap">
            <span>Quyền Tự Nguyện, Không Ép Buộc &amp; Minh Bạch Xóa Dữ Liệu</span>
            <span className="badge-info text-2xs shrink-0">Luật 91/2025/QH15 &amp; NĐ 356/2025/NĐ-CP</span>
          </h2>
          <p className="text-xs text-blue-800 leading-relaxed">
            Hệ thống không lưu ảnh khuôn mặt thô mà chỉ lưu vector 512D mã hóa AES-256-GCM. Bạn có
            quyền chọn chấm công bằng Mã PIN 6 chữ số bình đẳng với nhận diện khuôn mặt, hoặc rút
            lại chấp thuận bất kỳ lúc nào với thời hạn tiêu hủy dữ liệu 7 ngày (và tối đa 20 ngày
            sau nghỉ việc).
          </p>
        </div>
      </div>

      {/* ── Thẻ OTP 48h đang hoạt động (nếu đã ký và đang chờ quét tại Kiosk) ── */}
      {activeOtpSession?.otp && !isEnrolled && (
        <div className="card-surface p-6">
          <OtpDisplayCard
            otp={activeOtpSession.otp}
            expiresAt={activeOtpSession.expiresAt}
            enrollmentSessionId={activeOtpSession.enrollmentSessionId}
            sessionPurpose={activeOtpSession.sessionPurpose}
            consentVersion={activeOtpSession.consentVersion}
            kioskLocations={activeOtpSession.kioskLocations}
            qrCodeDataUrl={activeOtpSession.qrCodeDataUrl}
            isStompConnected={isStompConnected}
          />
        </div>
      )}

      {/* ── Lộ trình Rút chấp thuận & Tiêu hủy Sinh trắc ── */}
      {withdrawal && (
        <ConsentWithdrawalTimeline
          withdrawal={withdrawal}
          onRefresh={() => void refreshProfile()}
        />
      )}

      {/* ── Hai thẻ bình đẳng: Sinh trắc học Khuôn mặt & Mã PIN Dự phòng ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Thẻ 1: Khuôn mặt */}
        <div className="card-surface p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-indigo-100 text-brand-primary flex items-center justify-center shrink-0">
                  <ScanFace size={20} strokeWidth={1.75} className="shrink-0" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-text-primary">Dữ liệu khuôn mặt Kiosk</h3>
                  <p className="text-xs text-text-muted">Nhận diện điểm danh tự động</p>
                </div>
              </div>

              {isEnrolled ? (
                <span className="badge-success inline-flex items-center gap-1 shrink-0" data-testid="biometric-status-active">
                  <CheckCircle2 size={13} className="shrink-0" />
                  <span>Đã kích hoạt</span>
                </span>
              ) : biometricStatus === 'CONSENTED_PENDING_ENROLL' ? (
                <span className="badge-info inline-flex items-center gap-1 shrink-0" data-testid="biometric-status-pending">
                  <Clock size={13} className="shrink-0" />
                  <span>Chờ quét Kiosk</span>
                </span>
              ) : biometricStatus === 'WITHDRAWN' ? (
                <span className="badge-danger inline-flex items-center gap-1 shrink-0" data-testid="biometric-status-withdrawn">
                  <ShieldOff size={13} className="shrink-0" />
                  <span>Đã rút chấp thuận</span>
                </span>
              ) : (
                <span className="badge-warning inline-flex items-center gap-1 shrink-0" data-testid="biometric-status-inactive">
                  <AlertTriangle size={13} className="shrink-0" />
                  <span>Chưa đăng ký</span>
                </span>
              )}
            </div>

            <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
              {isEnrolled
                ? 'Mẫu khuôn mặt của bạn đã được kích hoạt tại các trạm Kiosk. Bạn có thể cập nhật mẫu mới hoặc rút chấp thuận bất kỳ lúc nào.'
                : biometricStatus === 'CONSENTED_PENDING_ENROLL'
                  ? 'Bạn đã ký chấp thuận. Vui lòng nhập mã OTP 6 chữ số tại Kiosk để hoàn tất đăng ký, hoặc rút lại chấp thuận nếu muốn chuyển sang dùng Mã PIN.'
                  : 'Bạn chưa kích hoạt nhận diện khuôn mặt. Nếu tự nguyện đồng ý, hãy ký chấp thuận để nhận mã OTP 48 giờ.'}
            </p>
          </div>

          {/* Các nút hành động ngang hàng (Equalized 1-click withdrawal & enrollment) */}
          <div className="pt-3 border-t border-border-subtle flex items-center justify-end gap-2 flex-wrap">
            {canWithdraw && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="open-withdraw-modal-btn"
                onClick={() => setIsWithdrawModalOpen(true)}
                className="border-rose-300 text-status-danger hover:bg-rose-50 gap-1.5 shrink-0"
              >
                <AlertTriangle size={15} strokeWidth={2} className="shrink-0" />
                <span>Rút lại chấp thuận</span>
              </Button>
            )}

            {isEnrolled ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="open-re-enroll-btn"
                onClick={() => openConsentFor('RE_ENROLL')}
                className="gap-1.5 shrink-0"
              >
                <RotateCcw size={15} strokeWidth={2} className="shrink-0" />
                <span>Đăng ký lại khuôn mặt</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="open-consent-modal-btn"
                onClick={() => openConsentFor('INITIAL_ENROLL')}
                className="gap-1.5 shrink-0"
              >
                <Plus size={16} strokeWidth={2} className="shrink-0" />
                <span>
                  {biometricStatus === 'CONSENTED_PENDING_ENROLL'
                    ? 'Xem mã OTP / Ký lại'
                    : 'Ký chấp thuận ngay'}
                </span>
              </Button>
            )}
          </div>
        </div>

        {/* Thẻ 2: Mã PIN dự phòng (Hiển thị bình đẳng) */}
        <PersonalPinCard
          pinStatus={pinStatus}
          isLoading={isLoadingPin}
          onOpenManagePin={() => {
            setPinModalInitialMode('auto')
            setIsPinModalOpen(true)
          }}
          onOpenResetPin={() => {
            setPinModalInitialMode('reset')
            setIsPinModalOpen(true)
          }}
        />
      </div>

      {/* ── Modal Ký Chấp thuận & OTP ── */}
      <ConsentModal
        isOpen={isConsentModalOpen}
        onClose={() => {
          setIsConsentModalOpen(false)
          setActiveOtpSession(consentService.getStoredConsentSession())
        }}
        defaultPurpose={consentPurpose}
        onSuccess={() => void refreshProfile()}
      />

      {/* ── Modal Rút Chấp thuận SPRUCE 2 bước ── */}
      <ConsentWithdrawalModal
        isOpen={isWithdrawModalOpen}
        onClose={() => setIsWithdrawModalOpen(false)}
        hasPinConfigured={isPinConfigured}
        onSuccess={() => void refreshProfile()}
      />

      {/* ── Modal Thiết lập / Đổi / Đặt lại Mã PIN Dự phòng ── */}
      <PinManagementModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
        initialMode={pinModalInitialMode}
        onLoadPinStatus={loadPinStatus}
        onSubmitPin={submitPin}
        onResetPin={resetPin}
        onSuccess={() => void refreshProfile()}
      />
    </div>
  )
}
