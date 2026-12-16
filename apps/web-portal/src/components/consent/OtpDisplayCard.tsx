/**
 * OtpDisplayCard: Thẻ hiển thị mã OTP 6 chữ số (48 giờ) để đăng ký khuôn mặt tại Kiosk (UI-15).
 *
 * - Chỉ hiển thị mã QR nếu backend/session thực sự trả về `qrCodeDataUrl` hoặc `qrCodeData` (không tự tạo QR giả).
 * - Hiển thị trạng thái kết nối STOMP `/user/queue/enrollment` (`CONNECTED`, `stomp_reconnecting`, v.v.).
 */

import React, { useState, useRef, useEffect, useCallback } from 'react'
import { Copy, Check, Clock, MapPin, Radio, WifiOff } from 'lucide-react'
import { formatDateTime } from '@/utils/date'
import { Button } from '@/components/ui'
import type { SessionPurpose } from '@/types'

export interface OtpDisplayCardProps {
  otp: string
  expiresAt?: string
  enrollmentSessionId?: number
  sessionPurpose?: SessionPurpose
  consentVersion?: string
  kioskLocations?: string[]
  qrCodeData?: string
  qrCodeDataUrl?: string
  isStompConnected?: boolean
  className?: string
}

const PURPOSE_LABELS: Record<SessionPurpose, string> = {
  INITIAL_ENROLL: 'Đăng ký khuôn mặt lần đầu',
  RE_ENROLL: 'Đăng ký lại / Cập nhật mẫu khuôn mặt',
}

export const OtpDisplayCard: React.FC<OtpDisplayCardProps> = ({
  otp,
  expiresAt,
  enrollmentSessionId,
  sessionPurpose,
  consentVersion,
  kioskLocations,
  qrCodeData,
  qrCodeDataUrl,
  isStompConnected = true,
  className = '',
}) => {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleCopyOtp = useCallback(async () => {
    if (!otp) return
    if (!navigator.clipboard?.writeText) {
      setCopyStatus('error')
      return
    }
    try {
      await navigator.clipboard.writeText(otp)
      setCopyStatus('copied')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopyStatus('idle'), 2000)
    } catch {
      setCopyStatus('error')
    }
  }, [otp])

  const hasValidQr = Boolean(qrCodeDataUrl || (qrCodeData && qrCodeData.trim().length > 0))

  return (
    <div
      data-testid="otp-display-card"
      className={`flex flex-col items-center text-center space-y-5 py-2 ${className}`}
    >
      <div className="space-y-1">
        <p className="text-xs uppercase font-bold tracking-wider text-text-tertiary">
          Mã xác nhận kích hoạt tại trạm chấm công
        </p>
        {sessionPurpose && (
          <p className="text-xs font-semibold text-brand-700">
            {PURPOSE_LABELS[sessionPurpose]}
            {consentVersion ? ` • Phiên bản ${consentVersion}` : ''}
            {enrollmentSessionId ? ` • Phiên #${enrollmentSessionId}` : ''}
          </p>
        )}
      </div>

      {/* Hộp OTP 6 chữ số + nút sao chép */}
      <div className="w-full flex flex-col items-center gap-3.5 py-5 px-6 rounded-2xl bg-gradient-to-b from-brand-50/60 to-indigo-50/30 border border-brand-200 shadow-xs">
        <span className="text-xs font-semibold text-brand-700 uppercase tracking-wider">
          Mã xác thực gồm 6 chữ số
        </span>

        <div className="flex items-center justify-center gap-3">
          <div
            data-testid="otp-display-box"
            className="px-8 py-3.5 rounded-2xl bg-white border-2 border-dashed border-brand-300 text-brand-700 font-mono text-4xl sm:text-5xl font-extrabold tracking-[0.25em] shadow-sm select-all"
          >
            {otp.length === 6 ? `${otp.slice(0, 3)} ${otp.slice(3)}` : otp}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void handleCopyOtp()}
            data-testid="copy-otp-btn"
            title="Sao chép mã xác nhận"
            aria-label="Sao chép mã xác nhận"
            className="p-3.5 min-w-[44px] min-h-[44px] rounded-xl border-border-subtle bg-white hover:bg-slate-50 text-text-secondary hover:text-brand-600 transition-colors shadow-sm flex items-center justify-center"
          >
            {copyStatus === 'copied' ? (
              <Check data-testid="otp-copy-success-icon" className="w-5 h-5 text-status-success" />
            ) : (
              <Copy className="w-5 h-5" />
            )}
          </Button>
        </div>

        <div
          data-testid="otp-copy-status"
          aria-live="polite"
          className={
            copyStatus === 'error'
              ? 'text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5'
              : 'sr-only'
          }
        >
          {copyStatus === 'copied' && 'Đã sao chép mã xác nhận vào khay nhớ tạm.'}
          {copyStatus === 'error' &&
            'Không thể tự động sao chép. Vui lòng bôi đen mã xác nhận và nhấn Ctrl+C để sao chép thủ công.'}
        </div>

        {/* Chỉ hiển thị ảnh QR nếu API thực sự trả về qrCodeDataUrl */}
        {hasValidQr && qrCodeDataUrl && (
          <div className="pt-2">
            <img
              src={qrCodeDataUrl}
              alt="Mã QR kích hoạt tại trạm"
              className="w-40 h-40 rounded-xl border border-slate-200 bg-white p-2 object-contain"
            />
          </div>
        )}

        <div className="flex items-center gap-1.5 text-xs text-slate-600">
          <Clock className="w-3.5 h-3.5 text-brand-600 shrink-0" />
          <span>
            Thời hạn: <strong>48 giờ</strong> (
            {expiresAt ? formatDateTime(expiresAt) : 'Hết hạn sau 48h'})
          </span>
        </div>
      </div>

      {/* 3 Bước hướng dẫn kích hoạt tại trạm chấm công */}
      <div className="w-full space-y-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs text-slate-700">
        <div className="font-bold text-slate-800 flex items-center gap-2">
          <MapPin className="w-4 h-4 text-brand-600 shrink-0" />
          <span>3 bước hoàn tất kích hoạt tại trạm chấm công:</span>
        </div>

        <ol className="list-decimal list-inside space-y-1.5 pl-1 text-slate-600 leading-relaxed">
          <li>Di chuyển tới trạm chấm công thuộc chi nhánh làm việc của bạn.</li>
          <li>
            Chọn chức năng <em>&ldquo;Đăng ký khuôn mặt&rdquo;</em> trên màn hình trạm chấm công.
          </li>
          <li>
            Nhập <strong>mã xác nhận gồm 6 chữ số</strong> ở trên và thực hiện quét 3 góc khuôn mặt
            (Thẳng, Nghiêng trái, Nghiêng phải).
          </li>
        </ol>

        {kioskLocations && kioskLocations.length > 0 && (
          <div className="mt-1 text-slate-600 border-t border-slate-200 pt-1.5">
            Các trạm khả dụng: {kioskLocations.join(', ')}
          </div>
        )}

        {isStompConnected ? (
          <div
            data-testid="stomp-enrollment-listening"
            className="flex items-center gap-2 pt-2 border-t border-slate-200 text-brand-700"
          >
            <Radio className="w-4 h-4 animate-pulse shrink-0 text-brand-600" />
            <span className="font-medium">
              Kênh trực tuyến: Đang đợi tín hiệu hoàn tất từ trạm chấm công...
            </span>
          </div>
        ) : (
          <div
            data-testid="stomp-enrollment-reconnecting"
            className="flex items-center gap-2 pt-2 border-t border-slate-200 text-amber-800"
          >
            <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
            <span className="font-medium">
              Đang kết nối lại kênh cập nhật thời gian thực. Bạn vẫn có thể dùng mã xác nhận trực tiếp tại trạm chấm công.
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
