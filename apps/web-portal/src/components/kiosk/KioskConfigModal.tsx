/**
 * KioskConfigModal: Cập nhật cấu hình trạm Kiosk (PUT /api/v1/admin/kiosks/{id})
 * với siteId, locationName, isActive, offlineCacheTtlHours [UI-12, FR-20].
 */

import React, { useEffect, useState } from 'react'
import { Settings2, AlertTriangle } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { Button, Input, Label, SearchableCombobox, Switch, toast } from '@/components/ui'
import type { KioskItemResponse, SiteItem } from '@/types'

export interface KioskConfigPayload {
  siteId: number
  locationName: string
  isActive: boolean
  offlineCacheTtlHours: number
}

export interface KioskConfigModalProps {
  isOpen: boolean
  onClose: () => void
  kiosk: KioskItemResponse | null
  sites: SiteItem[]
  onSuccess: () => void
  onUpdateKiosk?: (kioskId: string, payload: KioskConfigPayload) => Promise<unknown>
}

const KioskConfigInner: React.FC<
  Omit<KioskConfigModalProps, 'isOpen' | 'kiosk'> & {
    kiosk: KioskItemResponse
    onDirtyChange: (dirty: boolean) => void
    onForceClose?: () => void
  }
> = ({ onClose, onForceClose, kiosk, sites, onSuccess, onUpdateKiosk, onDirtyChange }) => {
  const initialSiteId = kiosk.siteId ? String(kiosk.siteId) : String(sites[0]?.id ?? '')
  const initialLocationName = kiosk.locationName || kiosk.location || kiosk.name || ''
  const initialTtl = kiosk.offlineCacheTtlHours || 24
  const initialActive = kiosk.isActive

  const [siteId, setSiteId] = useState<string>(initialSiteId)
  const [locationName, setLocationName] = useState<string>(initialLocationName)
  const [offlineCacheTtlHours, setOfflineCacheTtlHours] = useState<number>(initialTtl)
  const [isActive, setIsActive] = useState<boolean>(initialActive)
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    siteId !== initialSiteId ||
    locationName !== initialLocationName ||
    offlineCacheTtlHours !== initialTtl ||
    isActive !== initialActive

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    const parsedSiteId = Number(siteId)
    if (!parsedSiteId || Number.isNaN(parsedSiteId)) {
      setFieldErrors({ siteId: 'Vui lòng chọn cơ sở (Site) quản lý trạm.' })
      setErrorMessage('Vui lòng chọn cơ sở (Site) quản lý trạm.')
      return
    }
    if (!locationName.trim()) {
      setFieldErrors({ locationName: 'Vị trí lắp đặt không được để trống.' })
      setErrorMessage('Vị trí lắp đặt không được để trống.')
      return
    }
    const ttl = Number(offlineCacheTtlHours)
    if (Number.isNaN(ttl) || ttl < 1 || ttl > 168) {
      setFieldErrors({ offlineCacheTtlHours: 'TTL bộ đệm ngoại tuyến phải từ 1 đến 168 giờ.' })
      setErrorMessage('TTL bộ đệm ngoại tuyến phải từ 1 đến 168 giờ.')
      return
    }

    setIsSubmitting(true)
    try {
      if (!onUpdateKiosk) {
        throw new Error('Không tìm thấy hàm xử lý cập nhật cấu hình trạm chấm công.')
      }
      await onUpdateKiosk(kiosk.id, {
        siteId: parsedSiteId,
        locationName: locationName.trim(),
        isActive,
        offlineCacheTtlHours: ttl,
      })
      toast.success(`Đã cập nhật cấu hình trạm chấm công ${kiosk.id} thành công!`)
      onSuccess()
      if (onForceClose) {
        onForceClose()
      } else {
        onClose()
      }
    } catch (err) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      setErrorMessage(apiErr.message || 'Không thể cập nhật cấu hình trạm chấm công.')
      setFieldErrors(apiErr.fieldErrors || {})
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form id="kiosk-config-form" onSubmit={handleSubmit} className="space-y-4">

      {errorMessage && (
        <div
          role="alert"
          data-testid="kiosk-config-error"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <div className="space-y-1.5">
          <Label htmlFor="kiosk-config-site" className="font-semibold text-text-primary">
            Cơ sở <span className="text-status-danger">*</span>
          </Label>
          <SearchableCombobox
            id="kiosk-config-site"
            data-testid="kiosk-config-site-select"
            value={siteId}
            onChange={(val) => setSiteId(val)}
            options={sites.map((s) => ({
              value: String(s.id),
              label: `${s.siteName} (${s.siteCode})`,
            }))}
            placeholder="-- Chọn cơ sở --"
            searchable={sites.length > 15}
            clearable={false}
            disabled={isSubmitting}
            hasError={Boolean(fieldErrors.siteId)}
            aria-invalid={fieldErrors.siteId ? 'true' : undefined}
            className="text-xs rounded-xl"
          />
          {fieldErrors.siteId && (
            <p role="alert" className="text-2xs text-status-danger">
              {fieldErrors.siteId}
            </p>
          )}
        </div>

        <Input
          id="kiosk-config-location"
          data-testid="kiosk-config-location-input"
          label={
            <>
              Tên vị trí lắp đặt <span className="text-status-danger">*</span>
            </>
          }
          value={locationName}
          onChange={(e) => setLocationName(e.target.value)}
          error={fieldErrors.locationName}
          disabled={isSubmitting}
          placeholder="Ví dụ: Sảnh Chính Tòa nhà A"
        />

        <Input
          id="kiosk-config-ttl"
          data-testid="kiosk-config-ttl-input"
          type="number"
          min={1}
          max={168}
          label="Thời hạn ngoại tuyến (giờ)"
          hint="Số giờ trạm chấm công được phép giữ dữ liệu nhận diện ngoại tuyến trước khi hết hạn bộ đệm (1 - 168 giờ, mặc định 24 giờ)"
          value={offlineCacheTtlHours}
          onChange={(e) => setOfflineCacheTtlHours(Number(e.target.value))}
          error={fieldErrors.offlineCacheTtlHours}
          disabled={isSubmitting}
        />

        <div className="pt-1">
          <Switch
            id="kiosk-config-active"
            data-testid="kiosk-config-active-switch"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            label="Trạm chấm công đang hoạt động"
            description="Tắt công tắc này sẽ vô hiệu hóa trạm và ngắt kết nối thời gian thực ngay lập tức."
          />
        </div>
      </div>

      <div className="pt-4 border-t border-border-subtle flex items-center justify-end gap-3">
        <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={isSubmitting}
          disabled={isSubmitting}
          data-testid="submit-kiosk-config-btn"
        >
          Lưu cấu hình
        </Button>
      </div>
    </form>
  )
}

export const KioskConfigModal: React.FC<KioskConfigModalProps> = ({
  isOpen,
  onClose,
  kiosk,
  sites,
  onSuccess,
  onUpdateKiosk,
}) => {
  const [isDirty, setIsDirty] = useState(false)

  const handleForceClose = () => {
    setIsDirty(false)
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleForceClose}
      size="md"
      isDirty={isDirty}
      dataTestId="kiosk-config-modal"
      icon={<Settings2 className="w-5 h-5 text-brand-primary" />}
      title={`Cấu hình trạm chấm công ${kiosk?.id ?? ''}`}
      description="Cập nhật cơ sở trực thuộc, vị trí lắp đặt, trạng thái hoạt động và thời hạn ngoại tuyến."
    >
      {isOpen && kiosk && (
        <KioskConfigInner
          key={kiosk.id}
          onClose={handleForceClose}
          onForceClose={handleForceClose}
          kiosk={kiosk}
          sites={sites}
          onUpdateKiosk={onUpdateKiosk}
          onSuccess={() => {
            setIsDirty(false)
            onSuccess()
          }}
          onDirtyChange={setIsDirty}
        />
      )}
    </Modal>
  )
}
