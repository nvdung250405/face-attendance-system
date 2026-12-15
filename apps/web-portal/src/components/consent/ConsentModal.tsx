/**
 * ConsentModal: Hộp thoại Ký Chấp thuận có Thông tin (Informed Consent) & OTP 48h (UI-15, FR-06, FR-08).
 *
 * - Quy tắc chống thao túng (anti-dark-pattern, NĐ 356/2025/NĐ-CP):
 *   + Checkbox đồng thuận mặc định KHÔNG tích sẵn.
 *   + Hỗ trợ chọn rõ ràng mục đích phiên: INITIAL_ENROLL vs RE_ENROLL.
 *   + Gửi ConsentRequest { consentVersion, sessionPurpose, readConfirmed: true }.
 * - Hiển thị OtpDisplayCard (48h, không vẽ QR giả nếu API không trả qrCodeData).
 * - Lắng nghe STOMP /user/queue/enrollment qua useEnrollmentStatus().
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  ShieldCheck,
  CheckCircle2,
  Check,
  X,
  FileText,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Badge, Button, Checkbox, ConfettiEffect, Input } from '@/components/ui'
import {
  useConsentModalActions,
  useEnrollmentStatus,
  type EnrollmentSuccessEvent,
} from '@/hooks/useConsentAndDsrActions'
import { useAuthStore } from '@/store/authStore'
import { getConsentPurposeLabel, getPoseTypeLabel } from '@/constants/domainLabels'
import { OtpDisplayCard } from './OtpDisplayCard'
import type {
  ConsentResult,
  EnrollmentSuccessMessage,
  SessionPurpose,
} from '@/types'

export type ConsentModalStep = 'TERMS' | 'OTP_DISPLAY' | 'SUCCESS'

export const CURRENT_CONSENT_VERSION = 'v1.0-2026'

export interface ConsentModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  defaultPurpose?: SessionPurpose
  /** Cho phép tiêm OTP ban đầu phục vụ kiểm thử */
  initialOtp?: string
}

export const ConsentModal: React.FC<ConsentModalProps> = (props) => {
  if (!props.isOpen) return null
  return (
    <ConsentModalInner
      key={`${props.defaultPurpose ?? 'INITIAL_ENROLL'}-${props.initialOtp ?? ''}`}
      {...props}
    />
  )
}

const ConsentModalInner: React.FC<ConsentModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  defaultPurpose = 'INITIAL_ENROLL',
  initialOtp,
}) => {
  const { updateUser } = useAuthStore()
  const { getStoredConsentSession, clearConsentSession, submitConsent } = useConsentModalActions()

  const [sessionPurpose, setSessionPurpose] = useState<SessionPurpose>(defaultPurpose)
  const [otpData, setOtpData] = useState<{
    enrollmentSessionId?: number
    otp: string
    sessionPurpose?: SessionPurpose
    consentVersion?: string
    qrCodeData?: string
    qrCodeDataUrl?: string
    expiresAt: string
    kioskLocations?: string[]
  } | null>(() => {
    const savedSession = getStoredConsentSession()
    if (savedSession && savedSession.otp) {
      return {
        enrollmentSessionId: savedSession.enrollmentSessionId,
        otp: savedSession.otp,
        sessionPurpose: savedSession.sessionPurpose,
        consentVersion: savedSession.consentVersion,
        qrCodeDataUrl: savedSession.qrCodeDataUrl,
        expiresAt: savedSession.expiresAt,
        kioskLocations: savedSession.kioskLocations,
      }
    }
    return null
  })

  const effectiveOtpData = useMemo(() => {
    if (initialOtp) {
      return {
        otp: initialOtp,
        sessionPurpose,
        consentVersion: CURRENT_CONSENT_VERSION,
        expiresAt: '',
      }
    }
    return otpData
  }, [initialOtp, otpData, sessionPurpose])

  const [step, setStep] = useState<ConsentModalStep>(() =>
    effectiveOtpData?.otp ? 'OTP_DISPLAY' : 'TERMS'
  )
  const [enrolledInfo, setEnrolledInfo] = useState<
    (EnrollmentSuccessEvent & Partial<EnrollmentSuccessMessage>) | null
  >(null)
  const [hasScrolledToBottom, setHasScrolledToBottom] = useState(false)
  const [isAgreed, setIsAgreed] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const termsContainerRef = useRef<HTMLDivElement>(null)
  const modalCardRef = useRef<HTMLDivElement>(null)
  const lastScrollTimeRef = useRef(0)
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const activeOtp = effectiveOtpData?.otp ?? null

  const handleEnrollmentSuccess = useCallback(
    (payload: EnrollmentSuccessEvent & Partial<EnrollmentSuccessMessage>) => {
      setEnrolledInfo(payload)
      setStep('SUCCESS')
      updateUser({
        biometricStatus: 'ENROLLED',
        employmentStatus: 'ACTIVE',
        status: 'ACTIVE',
        hasBiometric: true,
      })
      clearConsentSession()
      setOtpData(null)
      onSuccess?.()
    },
    [updateUser, onSuccess, clearConsentSession]
  )

  const { isConnected, reset } = useEnrollmentStatus({
    enabled: Boolean(activeOtp),
    enrollmentSessionId: effectiveOtpData?.enrollmentSessionId ?? null,
    otp: activeOtp,
    autoConnect: true,
    onSuccess: handleEnrollmentSuccess,
  })

  useEffect(() => {
    if (step === 'SUCCESS') {
      reset()
      if (successTimerRef.current) clearTimeout(successTimerRef.current)
      successTimerRef.current = setTimeout(() => {
        onClose()
      }, 3000)
      return () => {
        if (successTimerRef.current) clearTimeout(successTimerRef.current)
      }
    }
  }, [step, reset, onClose])

  useEffect(() => {
    return () => {
      if (successTimerRef.current) {
        clearTimeout(successTimerRef.current)
      }
    }
  }, [])

  const currentStep: ConsentModalStep =
    step === 'SUCCESS'
      ? 'SUCCESS'
      : effectiveOtpData?.otp
        ? 'OTP_DISPLAY'
        : step

  const handleTermsContainerRef = useCallback(
    (el: HTMLDivElement | null) => {
      termsContainerRef.current = el
      if (el && el.scrollHeight > 0 && el.scrollHeight <= el.clientHeight) {
        setHasScrolledToBottom(true)
      }
    },
    []
  )

  const handleTermsScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      if (hasScrolledToBottom) return
      const now = Date.now()
      if (now - lastScrollTimeRef.current < 40) return
      lastScrollTimeRef.current = now

      const { scrollTop, scrollHeight, clientHeight } = e.currentTarget
      if (scrollHeight > 0 && scrollTop + clientHeight >= scrollHeight - 10) {
        setHasScrolledToBottom(true)
      }
    },
    [hasScrolledToBottom]
  )

  const handleSignConsent = async () => {
    if (!hasScrolledToBottom || !isAgreed || isSubmitting) return

    setIsSubmitting(true)
    setErrorMessage(null)

    try {
      const result: ConsentResult = await submitConsent({
        consentVersion: CURRENT_CONSENT_VERSION,
        sessionPurpose,
        readConfirmed: true,
      })

      updateUser({
        biometricStatus: 'CONSENTED_PENDING_ENROLL',
      })

      setOtpData({
        enrollmentSessionId: result.enrollmentSessionId,
        otp: result.otp,
        sessionPurpose: result.sessionPurpose,
        consentVersion: result.consentVersion,
        qrCodeData: result.qrCodeData,
        qrCodeDataUrl: result.qrCodeDataUrl,
        expiresAt: result.expiresAt,
        kioskLocations: result.kioskLocations,
      })
      setStep('OTP_DISPLAY')
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể gửi cam kết. Vui lòng thử lại sau.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSubmitting, onClose])

  if (!isOpen) return null

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open: boolean) => {
        if (!open && !isSubmitting) onClose()
      }}
    >
      <DialogContent
        data-testid="consent-modal"
        hideCloseButton
        aria-labelledby="consent-modal-title"
        aria-describedby="consent-modal-description"
        className="p-0 sm:p-0 max-sm:p-0 max-w-2xl border-0 sm:border-0 max-sm:border-0 bg-transparent shadow-none"
      >
        <div
          ref={modalCardRef}
          className="relative w-full max-w-2xl bg-surface-card border border-border-subtle rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        >
          {currentStep === 'SUCCESS' && <ConfettiEffect />}

          {/* Header Modal */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-slate-50/50">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-brand-50 text-brand-600">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle id="consent-modal-title" className="text-base font-bold text-text-primary">
                  {currentStep === 'TERMS' &&
                    'Chấp thuận Thu thập & Xử lý Dữ liệu Sinh trắc học (Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP)'}
                  {currentStep === 'OTP_DISPLAY' && 'Mã xác nhận kích hoạt tại trạm chấm công'}
                  {currentStep === 'SUCCESS' && 'Kích hoạt Thành công'}
                </DialogTitle>
                <DialogDescription id="consent-modal-description" className="text-xs text-text-secondary">
                  {currentStep === 'TERMS' &&
                    `Phiên bản ${CURRENT_CONSENT_VERSION} — Vui lòng chọn mục đích và đọc hết điều khoản trước khi ký`}
                  {currentStep === 'OTP_DISPLAY' &&
                    'Sử dụng mã xác nhận 6 chữ số tại trạm chấm công để đăng ký khuôn mặt'}
                  {currentStep === 'SUCCESS' &&
                    'Hồ sơ sinh trắc học của bạn đã sẵn sàng hoạt động'}
                </DialogDescription>
              </div>
            </div>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isSubmitting}
              onClick={() => {
                if (!isSubmitting) onClose()
              }}
              aria-label="Đóng hộp thoại"
              className="h-auto w-auto p-1.5 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-slate-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>

          {/* Nội dung theo từng bước */}
          <div className="p-6 overflow-y-auto flex-1">
            {errorMessage && (
              <div
                role="alert"
                className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3 text-sm text-status-danger"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* BƯỚC 1: CHỌN MỤC ĐÍCH & ĐIỀU KHOẢN INFORMED CONSENT */}
            {currentStep === 'TERMS' && (
              <div className="space-y-4">
                {/* Lựa chọn mục đích phiên đăng ký: INITIAL_ENROLL vs RE_ENROLL */}
                <fieldset className="space-y-2">
                  <legend className="text-xs font-bold uppercase tracking-wider text-text-secondary">
                    Mục đích phiên chấp thuận sinh trắc học
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`p-3 rounded-xl border text-xs cursor-pointer transition-colors flex items-start gap-2.5 ${
                        sessionPurpose === 'INITIAL_ENROLL'
                          ? 'border-brand-primary bg-brand-50/50 text-text-primary'
                          : 'border-border-subtle bg-white text-text-secondary hover:bg-slate-50'
                      }`}
                    >
                      <div className="shrink-0 mt-0.5 w-4">
                        <Input
                          type="radio"
                          name="sessionPurpose"
                          value="INITIAL_ENROLL"
                          data-testid="purpose-initial-enroll"
                          checked={sessionPurpose === 'INITIAL_ENROLL'}
                          onChange={() => setSessionPurpose('INITIAL_ENROLL')}
                          className="h-4 w-4 min-h-0 p-0 text-brand-primary focus:ring-brand-primary"
                        />
                      </div>
                      <div>
                        <span className="font-bold block text-text-primary">
                          {getConsentPurposeLabel('INITIAL_ENROLL')}
                        </span>
                        <span className="text-2xs text-text-secondary">
                          Chưa có mẫu khuôn mặt trên hệ thống hoặc đăng ký lại sau khi rút cam kết.
                        </span>
                      </div>
                    </label>

                    <label
                      className={`p-3 rounded-xl border text-xs cursor-pointer transition-colors flex items-start gap-2.5 ${
                        sessionPurpose === 'RE_ENROLL'
                          ? 'border-brand-primary bg-brand-50/50 text-text-primary'
                          : 'border-border-subtle bg-white text-text-secondary hover:bg-slate-50'
                      }`}
                    >
                      <div className="shrink-0 mt-0.5 w-4">
                        <Input
                          type="radio"
                          name="sessionPurpose"
                          value="RE_ENROLL"
                          data-testid="purpose-re-enroll"
                          checked={sessionPurpose === 'RE_ENROLL'}
                          onChange={() => setSessionPurpose('RE_ENROLL')}
                          className="h-4 w-4 min-h-0 p-0 text-brand-primary focus:ring-brand-primary"
                        />
                      </div>
                      <div>
                        <span className="font-bold block text-text-primary">
                          {getConsentPurposeLabel('RE_ENROLL')}
                        </span>
                        <span className="text-2xs text-text-secondary">
                          Thay thế dữ liệu khuôn mặt hiện tại bằng mẫu mới tại trạm chấm công.
                        </span>
                      </div>
                    </label>
                  </div>
                </fieldset>

                <div
                  ref={handleTermsContainerRef}
                  onScroll={handleTermsScroll}
                  tabIndex={0}
                  role="region"
                  aria-label="Văn bản điều khoản cam kết"
                  className="p-4 rounded-xl border border-border-subtle bg-slate-50 text-sm text-slate-700 space-y-3.5 max-h-60 sm:max-h-64 overflow-y-auto focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  data-testid="terms-container"
                >
                  <div className="flex items-center gap-2 font-semibold text-slate-900 border-b border-slate-200 pb-2">
                    <FileText className="w-4 h-4 text-brand-600" />
                    <span>ĐIỀU KHOẢN BẢO VỆ DỮ LIỆU CÁ NHÂN &amp; THU THẬP SINH TRẮC HỌC</span>
                  </div>

                  <p className="font-medium text-slate-800">
                    Căn cứ Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP về Bảo vệ dữ liệu cá
                    nhân, Hệ thống Điểm danh Khuôn mặt (FAS) xin thông báo và xin ý kiến chấp thuận
                    tự nguyện của Quý nhân viên:
                  </p>

                  <div className="space-y-2 pl-2">
                    <p>
                      <strong>1. Mục đích thu thập:</strong> Dữ liệu đặc trưng khuôn mặt chỉ được
                      sử dụng duy nhất cho mục đích nhận diện điểm danh vào/ra tại trạm chấm công của
                      doanh nghiệp.
                    </p>
                    <p>
                      <strong>2. Nguyên tắc bảo mật:</strong> Hệ thống
                      TUYỆT ĐỐI KHÔNG gửi hoặc lưu trữ ảnh chụp khuôn mặt thô. Chỉ dữ liệu đặc trưng
                      đã mã hóa an toàn được lưu trữ trong hệ thống.
                    </p>
                    <p>
                      <strong>3. Quyền rút chấp thuận &amp; Tiêu hủy dữ liệu:</strong> Quý nhân
                      viên có quyền rút lại chấp thuận bất kỳ lúc nào tại Cổng Nhân viên; mẫu nhận
                      diện tại trạm chấm công bị vô hiệu hóa ngay lập tức và dữ liệu sinh trắc học bị xóa vĩnh viễn
                      trong vòng <strong>7 ngày</strong> (hoặc tối đa <strong>20 ngày</strong> sau
                      khi nghỉ việc theo Nghị định 356/2025/NĐ-CP).
                    </p>
                    <p>
                      <strong>4. Quyền lựa chọn phương thức thay thế bình đẳng:</strong> Nếu không đồng
                      ý cung cấp sinh trắc học khuôn mặt, Quý nhân viên hoàn toàn có quyền sử dụng{' '}
                      <strong>Mã PIN 6 chữ số</strong> để chấm công tại trạm chấm công mà không chịu bất kỳ
                      bất lợi nào.
                    </p>
                    <p className="text-xs text-slate-500 italic pt-2 border-t border-slate-200">
                      Bằng việc tích chọn dưới đây, Quý nhân viên xác nhận đã đọc, hiểu rõ toàn bộ nội
                      dung và hoàn toàn tự nguyện chấp thuận.
                    </p>
                  </div>
                </div>

                {!hasScrolledToBottom ? (
                  <div className="flex items-center gap-2 text-xs text-amber-700 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>Vui lòng cuộn xuống dưới cùng của văn bản để mở khóa nút xác nhận.</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                    <Check className="w-4 h-4 shrink-0 text-emerald-600" />
                    <span>Đã đọc hết nội dung văn bản. Bạn có thể tích chọn xác nhận bên dưới.</span>
                  </div>
                )}

                {/* Checkbox đồng thuận mặc định KHÔNG tích sẵn */}
                <div
                  className={`p-3 rounded-xl border transition-colors ${
                    !hasScrolledToBottom
                      ? 'opacity-50 bg-slate-50 border-slate-200'
                      : isAgreed
                        ? 'bg-brand-50/40 border-brand-300'
                        : 'hover:bg-slate-50 border-border-subtle'
                  }`}
                >
                  <Checkbox
                    disabled={!hasScrolledToBottom}
                    checked={isAgreed}
                    onChange={(e) => setIsAgreed(e.target.checked)}
                    data-testid="consent-agreement-checkbox"
                    label="Tôi đã đọc kỹ, hiểu rõ và hoàn toàn tự nguyện chấp thuận cho hệ thống xử lý dữ liệu sinh trắc học theo mục đích đã chọn."
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={onClose}
                    className="px-4 py-2.5 text-sm font-medium text-text-secondary hover:text-text-primary hover:bg-slate-100 rounded-xl transition-colors"
                  >
                    Từ chối / Dùng Mã PIN
                  </Button>

                  <Button
                    type="button"
                    onClick={() => void handleSignConsent()}
                    disabled={!hasScrolledToBottom || !isAgreed || isSubmitting}
                    data-testid="submit-consent-btn"
                    className="px-5 py-2.5 text-sm font-semibold rounded-xl shadow-sm transition-all shadow-brand-500/20"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang xử lý...</span>
                      </>
                    ) : (
                      <span>Tôi đồng ý và Ký chấp thuận</span>
                    )}
                  </Button>
                </div>
              </div>
            )}

            {/* BƯỚC 2: HIỂN THỊ MÃ OTP KÍCH HOẠT */}
            {currentStep === 'OTP_DISPLAY' && effectiveOtpData && (
              <div className="space-y-4">
                <OtpDisplayCard
                  otp={effectiveOtpData.otp}
                  expiresAt={effectiveOtpData.expiresAt}
                  enrollmentSessionId={effectiveOtpData.enrollmentSessionId}
                  sessionPurpose={effectiveOtpData.sessionPurpose}
                  consentVersion={effectiveOtpData.consentVersion}
                  kioskLocations={effectiveOtpData.kioskLocations}
                  qrCodeData={effectiveOtpData.qrCodeData}
                  qrCodeDataUrl={effectiveOtpData.qrCodeDataUrl}
                  isStompConnected={isConnected}
                />

                <div className="w-full flex justify-end pt-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={onClose}
                    className="px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary rounded-xl hover:bg-slate-100 transition-colors"
                  >
                    Đóng (tiếp tục chờ tại trạm chấm công)
                  </Button>
                </div>
              </div>
            )}

            {/* BƯỚC 3: KÍCH HOẠT THÀNH CÔNG QUA STOMP */}
            {currentStep === 'SUCCESS' && (
              <div className="flex flex-col items-center text-center space-y-4 py-8 animate-fade-in relative z-10">
                <div className="w-16 h-16 rounded-full bg-emerald-100 text-status-success flex items-center justify-center shadow-lg shadow-emerald-500/20">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xl font-bold text-text-primary">
                    Kích hoạt Khuôn mặt Thành công!
                  </h3>
                  <p className="text-sm text-text-secondary max-w-sm">
                    {enrolledInfo?.message ||
                      'Dữ liệu khuôn mặt của bạn đã được quét 3 góc và nạp thành công tại trạm chấm công.'}
                  </p>
                  {enrolledInfo?.poses && enrolledInfo.poses.length > 0 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                      {enrolledInfo.poses.map((pose) => (
                        <Badge key={pose} variant="success" className="text-2xs">
                          {getPoseTypeLabel(pose)}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-text-tertiary pt-2">
                    Hộp thoại sẽ tự động đóng sau 3 giây...
                  </p>
                </div>

                <Button
                  type="button"
                  onClick={onClose}
                  data-testid="complete-consent-btn"
                  className="mt-4 px-6 py-2.5 text-sm font-semibold rounded-xl shadow-sm transition-all shadow-brand-500/20"
                >
                  Hoàn tất &amp; Bắt đầu
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
