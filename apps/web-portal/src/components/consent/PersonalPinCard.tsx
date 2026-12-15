/**
 * PersonalPinCard: Thẻ quản lý Mã PIN dự phòng 6 chữ số (UI-15).
 * Hiển thị bình đẳng với phương thức sinh trắc học (anti-dark-pattern),
 * hỗ trợ trạng thái PIN_LOCKED kèm bộ đếm ngược thời gian mở khóa.
 */

import React, { useState, useEffect } from 'react'
import { Lock, KeyRound, ShieldAlert, CheckCircle2, Clock, AlertTriangle } from 'lucide-react'
import { Badge, Button } from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { EmployeePinStatus } from '@/services/credentialService'

export interface PersonalPinCardProps {
  pinStatus: EmployeePinStatus | null
  isLoading?: boolean
  onOpenManagePin: () => void
  onOpenResetPin?: () => void
}

function getRemainingLockSeconds(pinLockedUntil?: string | null, nowMs = Date.now()): number {
  if (!pinLockedUntil) return 0
  const targetMs = Date.parse(pinLockedUntil)
  if (Number.isNaN(targetMs)) return 0
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000))
}

function formatCountdown(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export const PersonalPinCard: React.FC<PersonalPinCardProps> = ({
  pinStatus,
  isLoading = false,
  onOpenManagePin,
  onOpenResetPin,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  useEffect(() => {
    if (!pinStatus?.pinLockedUntil) return

    const timer = setInterval(() => {
      const current = Date.now()
      setNowMs(current)
      if (getRemainingLockSeconds(pinStatus.pinLockedUntil, current) <= 0) {
        clearInterval(timer)
      }
    }, 1000)

    return () => clearInterval(timer)
  }, [pinStatus?.pinLockedUntil])

  const remainingSeconds = getRemainingLockSeconds(pinStatus?.pinLockedUntil, nowMs)

  const isConfigured = Boolean(pinStatus?.pinConfigured ?? pinStatus?.hasPin)
  const isLocked = Boolean(pinStatus?.isLocked && (remainingSeconds > 0 || !pinStatus.pinLockedUntil))

  return (
    <div
      data-testid="personal-pin-card"
      className="card-surface p-6 flex flex-col justify-between space-y-4"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Lock size={20} strokeWidth={1.75} className="shrink-0" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-primary">Mã PIN dự phòng (6 chữ số)</h3>
              <p className="text-xs text-text-muted">Chấm công thay thế trên bàn phím trạm chấm công</p>
            </div>
          </div>

          {isLoading ? (
            <Badge variant="neutral">Đang kiểm tra...</Badge>
          ) : isLocked ? (
            <Badge
              data-testid="pin-status-locked"
              variant="danger"
              icon={<ShieldAlert size={13} className="shrink-0" />}
            >
              ĐANG TẠM KHÓA
            </Badge>
          ) : isConfigured ? (
            <Badge
              data-testid="pin-status-configured"
              variant="success"
              icon={<CheckCircle2 size={13} className="shrink-0" />}
            >
              ĐÃ THIẾT LẬP
            </Badge>
          ) : (
            <Badge
              data-testid="pin-status-unconfigured"
              variant="warning"
              icon={<AlertTriangle size={13} className="shrink-0" />}
            >
              CHƯA THIẾT LẬP
            </Badge>
          )}
        </div>

        <p className="text-xs sm:text-sm text-text-secondary leading-relaxed">
          Bạn có quyền lựa chọn chấm công bằng Mã PIN 6 chữ số thay cho sinh trắc học khuôn mặt bất cứ lúc nào,
          hoặc sử dụng làm phương thức dự phòng khi thiết bị không nhận diện được khuôn mặt.
        </p>

        {isLocked && (
          <div
            role="alert"
            data-testid="pin-locked-banner"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1"
          >
            <div className="flex items-center justify-between gap-2 font-bold">
              <span className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Mã PIN đang tạm khóa do nhập sai nhiều lần</span>
              </span>
              {remainingSeconds > 0 && (
                <span data-testid="pin-locked-countdown" className="font-mono text-rose-700">
                  Mở lại sau {formatCountdown(remainingSeconds)}
                </span>
              )}
            </div>
            <p className="text-rose-800">
              Bạn có thể dùng mật khẩu tài khoản để đặt lại mã PIN ngay lập tức và gỡ trạng thái khóa.
            </p>
          </div>
        )}

        {pinStatus?.pinUpdatedAt && !isLocked && (
          <p className="text-2xs text-text-muted">
            Cập nhật lần cuối: <span className="font-mono">{formatDateTime(pinStatus.pinUpdatedAt)}</span>
          </p>
        )}
      </div>

      <div className="pt-3 border-t border-border-subtle flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs text-text-muted flex items-center gap-1.5">
          <KeyRound className="w-3.5 h-3.5 shrink-0" />
          <span>Hỗ trợ chấm công ngoại tuyến tại trạm</span>
        </span>
        <div className="flex items-center gap-2">
          {isConfigured && onOpenResetPin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="open-pin-reset-btn"
              onClick={onOpenResetPin}
              className="shrink-0"
            >
              Đặt lại bằng mật khẩu
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid="open-pin-management-modal-btn"
            onClick={onOpenManagePin}
            disabled={isLoading}
            className="shrink-0"
          >
            {isConfigured ? 'Đổi mã PIN' : 'Thiết lập mã PIN'}
          </Button>
        </div>
      </div>
    </div>
  )
}
