/**
 * KioskRegistrationModal: Hộp thoại Đăng ký Trạm Kiosk & Hiển thị Secret Một Lần [UI-12, FR-20].
 * Dùng id, siteId, locationName, và offlineCacheTtlHours (1 - 168 giờ) theo OpenAPI RegisterKioskRequest.
 */

import React, { useState, useRef, useEffect } from 'react'
import { Monitor, X, AlertTriangle, Check, Copy } from 'lucide-react'
import { useDirtyFormGuard } from '@/hooks'
import { useKioskRegistryStore } from '@/store/kioskRegistryStore'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button, Input, Label, NativeSelect } from '@/components/ui'
import type {
  KioskItemResponse,
  RegisterKioskRequest,
  RegisterKioskResponse,
  SiteItem,
} from '@/types'

const KIOSK_ID_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,63}$/

export interface KioskRegistrationModalProps {
  isOpen: boolean
  onClose: () => void
  sites: SiteItem[]
  onSuccess?: (kiosk: KioskItemResponse) => void
  onRegisterKiosk?: (payload: RegisterKioskRequest) => Promise<RegisterKioskResponse>
}

const KioskRegistrationModalContent: React.FC<
  KioskRegistrationModalProps & { onDirtyChange: (dirty: boolean) => void }
> = ({
  onClose,
  sites,
  onSuccess,
  onRegisterKiosk,
  onDirtyChange,
}) => {
  const setSecretToken = useKioskRegistryStore((s) => s.setSecretToken)
  const clearSecretToken = useKioskRegistryStore((s) => s.clearSecretToken)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [step, setStep] = useState<'FORM' | 'TOKEN_DISPLAY'>('FORM')
  const [kioskId, setKioskId] = useState('')
  const [siteId, setSiteId] = useState<string>(() => (sites[0]?.id ? String(sites[0].id) : ''))
  const [locationName, setLocationName] = useState('')
  const [offlineCacheTtlHours, setOfflineCacheTtlHours] = useState<number>(24)
  const [createdKioskId, setCreatedKioskId] = useState('')
  const [createdSecretToken, setCreatedSecretToken] = useState<string | null>(null)
  const [isCopied, setIsCopied] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    step === 'FORM' &&
    (kioskId.trim() !== '' || locationName.trim() !== '' || offlineCacheTtlHours !== 24)

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    const normalizedKioskId = kioskId.trim().toUpperCase()
    if (!normalizedKioskId) {
      const msg = 'Vui lòng nhập mã trạm chấm công.'
      setFieldErrors({ id: msg })
      setErrorMessage(msg)
      return
    }
    if (!KIOSK_ID_PATTERN.test(normalizedKioskId)) {
      const msg =
        'Mã trạm chấm công phải dài 3–64 ký tự, bắt đầu bằng chữ in hoa hoặc số và chỉ gồm A-Z, 0-9, _ hoặc -.'
      setFieldErrors({ id: msg })
      setErrorMessage(msg)
      return
    }

    const parsedSiteId = Number(siteId)
    if (!parsedSiteId || Number.isNaN(parsedSiteId)) {
      setErrorMessage('Vui lòng chọn cơ sở quản lý trạm chấm công.')
      return
    }
    if (!locationName.trim()) {
      setErrorMessage('Vui lòng nhập vị trí lắp đặt trạm chấm công.')
      return
    }
    const ttl = Number(offlineCacheTtlHours)
    if (Number.isNaN(ttl) || ttl < 1 || ttl > 168) {
      const msg = 'TTL bộ đệm ngoại tuyến phải từ 1 đến 168 giờ.'
      setFieldErrors({ offlineCacheTtlHours: msg })
      setErrorMessage(msg)
      return
    }

    try {
      setIsSubmitting(true)
      setErrorMessage(null)

      if (!onRegisterKiosk) {
        throw new Error('Không tìm thấy hàm xử lý đăng ký trạm chấm công.')
      }

      const result = await onRegisterKiosk({
        id: normalizedKioskId,
        siteId: parsedSiteId,
        locationName: locationName.trim(),
        offlineCacheTtlHours: ttl,
      })

      const regId = result.kiosk.id
      const secret = result.kioskSecret || result.secretToken || ''
      setCreatedKioskId(regId)
      if (secret) {
        setSecretToken(regId, secret)
      }
      setCreatedSecretToken(secret)
      setStep('TOKEN_DISPLAY')
      onSuccess?.(result.kiosk)
    } catch (err) {
      const apiErr = err as {
        statusCode?: number
        message?: string
        fieldErrors?: Record<string, string>
      }
      if (apiErr.statusCode === 409) {
        const conflictMsg =
          apiErr.message || 'Mã trạm chấm công đã tồn tại trong hệ thống. Vui lòng chọn mã khác.'
        setFieldErrors({ id: conflictMsg })
        setErrorMessage(conflictMsg)
      } else {
        if (apiErr.fieldErrors && Object.keys(apiErr.fieldErrors).length > 0) {
          setFieldErrors(apiErr.fieldErrors)
        }
        setErrorMessage(apiErr.message || 'Không thể đăng ký trạm chấm công.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCopyToken = () => {
    if (createdSecretToken) {
      void navigator.clipboard.writeText(createdSecretToken)
      setIsCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setIsCopied(false), 2000)
    }
  }

  const handleClose = () => {
    if (createdKioskId) {
      clearSecretToken(createdKioskId)
    }
    onClose()
  }

  return (
    <div className="relative w-full max-w-lg bg-surface-card rounded-2xl shadow-2xl border border-border-subtle overflow-hidden flex flex-col max-h-[90vh]">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-slate-50/50">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-100 text-brand-primary flex items-center justify-center">
            <Monitor size={18} strokeWidth={2} />
          </div>
          <div>
            <DialogTitle id="kiosk-registration-title" className="text-base font-bold text-text-primary">
              {step === 'FORM' ? 'Đăng ký trạm chấm công mới' : 'Khóa kết nối trạm chấm công (Một lần)'}
            </DialogTitle>
            <p className="text-xs text-text-secondary">
              {step === 'FORM'
                ? 'Khởi tạo cấu hình kết nối trạm chấm công theo cơ sở'
                : 'Khóa kết nối duy nhất — Chỉ hiển thị một lần'}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleClose}
          aria-label="Đóng"
        >
          <X size={18} strokeWidth={2} />
        </Button>
      </div>

      {/* Body */}
      <div className="p-6 space-y-4 overflow-y-auto">
        {errorMessage && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"
          >
            <AlertTriangle size={16} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {step === 'FORM' ? (
          <form id="register-kiosk-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-xs">
            <Input
              id="kiosk-id-input"
              data-testid="kiosk-id-input"
              label={
                <>
                  Mã trạm chấm công <span className="text-status-danger">*</span>
                </>
              }
              hint="3–64 ký tự in hoa (A-Z, 0-9, _, -), bắt đầu bằng chữ hoặc số"
              type="text"
              maxLength={64}
              value={kioskId}
              onChange={(e) => setKioskId(e.target.value.toUpperCase())}
              error={fieldErrors.id}
              placeholder="Ví dụ: KSK-HQ-LOBBY-01"
              className="font-mono"
              required
            />

            <div className="space-y-1.5">
              <Label htmlFor="kiosk-site-select" className="font-semibold text-text-primary">
                Cơ sở <span className="text-status-danger">*</span>
              </Label>
              <NativeSelect
                id="kiosk-site-select"
                data-testid="kiosk-site-select"
                value={siteId}
                onChange={(e) => setSiteId(e.target.value)}
                required
                className="text-xs rounded-xl"
              >
                <option value="">-- Chọn cơ sở --</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.siteName} ({s.siteCode})
                  </option>
                ))}
              </NativeSelect>
            </div>

            <Input
              id="kiosk-location-input"
              data-testid="kiosk-location-input"
              label={
                <>
                  Vị trí lắp đặt <span className="text-status-danger">*</span>
                </>
              }
              type="text"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder="Ví dụ: Tòa nhà A - Sảnh Lễ tân Tầng 1"
              required
            />

            <Input
              id="kiosk-ttl-input"
              data-testid="kiosk-ttl-input"
              label="Thời hạn bộ đệm ngoại tuyến (giờ)"
              hint="Mặc định 24 giờ (1 - 168 giờ)"
              type="number"
              min={1}
              max={168}
              value={offlineCacheTtlHours}
              onChange={(e) => setOfflineCacheTtlHours(Number(e.target.value))}
              error={fieldErrors.offlineCacheTtlHours}
            />
          </form>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertTriangle size={18} className="text-amber-600" />
                <span>LƯU Ý BẢO MẬT BẮT BUỘC</span>
              </div>
              <p className="text-xs leading-relaxed text-amber-900/90">
                Khóa kết nối này dùng để cấu hình trạm chấm công và{' '}
                <strong>CHỈ ĐƯỢC HIỂN THỊ DUY NHẤT 1 LẦN</strong>. Sau khi đóng hộp thoại này, bạn không thể xem lại khóa này.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label
                htmlFor="kiosk-secret-token-value"
                className="block text-xs font-semibold text-text-secondary uppercase tracking-wider"
              >
                Mã xác thực bí mật của trạm{' '}
                <span className="font-mono text-text-primary">{createdKioskId}</span>
              </Label>
              <div className="p-3 bg-slate-100 rounded-xl border border-border-subtle flex items-center justify-between gap-3">
                <code
                  id="kiosk-secret-token-value"
                  data-testid="secret-token-value"
                  className="font-mono text-sm font-bold text-brand-primary break-all select-all"
                >
                  {createdSecretToken}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="copy-token-btn"
                  onClick={handleCopyToken}
                  className="shrink-0"
                >
                  {isCopied ? (
                    <>
                      <Check size={14} className="text-status-success" />
                      <span className="text-status-success font-semibold">Đã sao chép</span>
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      <span>Sao chép</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-border-subtle bg-slate-50/50 flex items-center justify-end gap-3">
        {step === 'FORM' ? (
          <>
            <Button
              type="button"
              variant="secondary"
              data-testid="cancel-kiosk-btn"
              onClick={handleClose}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              form="register-kiosk-form"
              data-testid="submit-register-kiosk-btn"
              disabled={isSubmitting || !kioskId.trim() || !siteId || !locationName.trim()}
              isLoading={isSubmitting}
              variant="primary"
            >
              Đăng ký trạm
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="primary"
            data-testid="close-token-display-btn"
            onClick={handleClose}
          >
            Tôi đã lưu khóa an toàn
          </Button>
        )}
      </div>
    </div>
  )
}

export const KioskRegistrationModal: React.FC<KioskRegistrationModalProps> = (props) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen: props.isOpen })

  const handleGuardedClose = () => {
    confirmClose(() => {
      setIsDirty(false)
      props.onClose()
    })
  }

  return (
    <Dialog
      open={props.isOpen}
      onOpenChange={(open) => {
        if (!open) handleGuardedClose()
      }}
    >
      <DialogContent
        hideCloseButton
        className="p-0 sm:p-0 max-sm:p-0 max-w-lg border-0 sm:border-0 max-sm:border-0 bg-transparent shadow-none"
      >
        <KioskRegistrationModalContent
          key={props.isOpen ? 'open' : 'closed'}
          {...props}
          onClose={handleGuardedClose}
          onDirtyChange={setIsDirty}
        />
      </DialogContent>
    </Dialog>
  )
}
