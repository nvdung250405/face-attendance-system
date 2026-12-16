/**
 * Ngăn kéo Tạo / Chỉnh sửa Cơ sở (SiteFormDrawer - UI-05, FR-11).
 */

import React, { useState } from 'react'
import { AlertCircle, Sparkles } from 'lucide-react'
import { Modal, Button, Input, Label, SearchableCombobox, Switch } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks/useDirtyFormGuard'
import { previewSiteCode } from '@/utils/codePreview'
import type { SiteItem, SitePayload } from '@/types'

const COMMON_TIMEZONES = [
  'Asia/Ho_Chi_Minh',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'UTC',
]

export interface SiteFormModalProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  initialData?: SiteItem | null
  onClose: () => void
  onSuccess: (site: SiteItem) => void
  onSaveSite?: (payload: SitePayload, editingId?: number) => Promise<SiteItem>
}

export type SiteFormDrawerProps = SiteFormModalProps

interface SiteFormInnerProps {
  mode: 'create' | 'edit'
  initialData?: SiteItem | null
  onClose: () => void
  onCancel: () => void
  onSuccess: (site: SiteItem) => void
  onSaveSite?: (payload: SitePayload, editingId?: number) => Promise<SiteItem>
  onDirtyChange: (dirty: boolean) => void
}

const SiteFormInner: React.FC<SiteFormInnerProps> = ({
  mode,
  initialData,
  onClose,
  onCancel,
  onSuccess,
  onSaveSite,
  onDirtyChange,
}) => {
  const initialCode = initialData?.siteCode ?? ''
  const initialName = initialData?.siteName ?? ''
  const initialTimezone = initialData?.timezone ?? 'Asia/Ho_Chi_Minh'
  const initialActive = initialData?.isActive ?? true

  const siteCode = initialCode
  const [siteName, setSiteName] = useState(initialName)
  const [timezone, setTimezone] = useState(initialTimezone)
  const [isActive, setIsActive] = useState(initialActive)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    siteName !== initialName ||
    timezone !== initialTimezone ||
    isActive !== initialActive

  const previewCode = previewSiteCode(siteName)

  React.useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    const errs: Record<string, string> = {}
    if (!siteName.trim()) {
      errs.siteName = 'Tên cơ sở không được để trống'
    } else if (siteName.trim().length > 128) {
      errs.siteName = 'Tên cơ sở tối đa 128 ký tự'
    }
    if (!timezone.trim()) {
      errs.timezone = 'Vui lòng chọn múi giờ'
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs)
      return
    }

    setIsSubmitting(true)
    setGeneralError(null)
    setFieldErrors({})

    try {
      if (!onSaveSite) {
        throw new Error('Không tìm thấy hàm xử lý lưu thông tin cơ sở.')
      }
      const payload: SitePayload = {
        ...(mode === 'edit' && siteCode ? { siteCode: siteCode.trim().toUpperCase() } : {}),
        siteName: siteName.trim(),
        timezone: timezone.trim(),
        isActive,
      }
      const saved = await onSaveSite(payload, mode === 'edit' ? initialData?.id : undefined)

      onClose()
      onSuccess(saved)
    } catch (err: unknown) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      if (apiErr.fieldErrors && Object.keys(apiErr.fieldErrors).length > 0) {
        setFieldErrors(apiErr.fieldErrors)
      }
      setGeneralError(apiErr.message || 'Không thể lưu thông tin cơ sở.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form id="site-form" onSubmit={handleSubmit} className="space-y-4">
      {generalError && (
        <div
          data-testid="site-form-error"
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{generalError}</span>
        </div>
      )}

      {mode === 'edit' ? (
        <Input
          id="site-code-input"
          data-testid="site-code-input"
          label="Mã cơ sở"
          value={siteCode}
          maxLength={32}
          disabled
          className="font-mono bg-slate-50 text-text-muted"
        />
      ) : (
        <div
          data-testid="site-code-preview"
          className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-border-subtle"
        >
          <Sparkles aria-hidden="true" className="w-4 h-4 text-brand-primary shrink-0" />
          <span className="text-xs text-text-secondary">Mã cơ sở dự kiến:</span>
          <span className="text-xs font-mono font-bold text-brand-primary">{previewCode}</span>
        </div>
      )}

      <Input
        id="site-name-input"
        data-testid="site-name-input"
        label={
          <>
            Tên cơ sở <span className="text-status-danger">*</span>
          </>
        }
        value={siteName}
        maxLength={128}
        disabled={isSubmitting}
        error={fieldErrors.siteName}
        onChange={(e) => setSiteName(e.target.value)}
        placeholder="VD: Trụ sở chính TP. Hồ Chí Minh"
      />

      <div className="space-y-1.5">
        <Label htmlFor="site-timezone-select" className="text-xs font-semibold text-text-secondary">
          Múi giờ (IANA) <span className="text-status-danger">*</span>
        </Label>
        <SearchableCombobox
          id="site-timezone-select"
          data-testid="site-timezone-select"
          value={timezone}
          onChange={(val) => setTimezone(val)}
          options={timezoneOptions.map((tz) => ({
            value: tz,
            label: tz,
          }))}
          searchable={false}
          clearable={false}
          disabled={isSubmitting}
          hasError={Boolean(fieldErrors.timezone)}
          aria-invalid={fieldErrors.timezone ? 'true' : undefined}
          aria-describedby={fieldErrors.timezone ? 'site-timezone-select-error' : undefined}
        />
        {fieldErrors.timezone && (
          <p id="site-timezone-select-error" className="text-xs text-status-danger font-medium">
            {fieldErrors.timezone}
          </p>
        )}
      </div>

      <div className="pt-2 border-t border-border-subtle">
        <Switch
          id="site-active-switch"
          data-testid="site-active-switch"
          checked={isActive}
          disabled={isSubmitting}
          onChange={(e) => setIsActive(e.target.checked)}
          label="Trạng thái hoạt động"
          description="Cơ sở ngừng hoạt động sẽ không thể gắn cho nhân sự hoặc trạm chấm công mới."
        />
      </div>

      <div className="pt-4 border-t border-border-subtle flex items-center justify-end gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={isSubmitting}
          data-testid="site-form-cancel"
        >
          Hủy
        </Button>
        <Button
          type="submit"
          isLoading={isSubmitting}
          loadingText="Đang lưu..."
          data-testid="site-form-submit"
        >
          {mode === 'create' ? 'Tạo cơ sở' : 'Lưu thay đổi'}
        </Button>
      </div>
    </form>
  )
}

export const SiteFormModal: React.FC<SiteFormModalProps> = ({
  isOpen,
  mode,
  initialData,
  onClose,
  onSuccess,
  onSaveSite,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  const handleClose = () => {
    setIsDirty(false)
    onClose()
  }

  const handleGuardedCancel = () => {
    confirmClose(handleClose)
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      isDirty={isDirty}
      title={mode === 'create' ? 'Thêm cơ sở mới' : 'Chỉnh sửa thông tin cơ sở'}
      description={
        mode === 'create'
          ? 'Khai báo tên gọi và múi giờ chuẩn phục vụ chấm công đa điểm'
          : `Mã cơ sở: ${initialData?.siteCode ?? ''}`
      }
      size="md"
      dataTestId="site-form-drawer"
    >
      <SiteFormInner
        key={`${mode}-${initialData?.id ?? 'new'}`}
        mode={mode}
        initialData={initialData}
        onClose={handleClose}
        onCancel={handleGuardedCancel}
        onSuccess={onSuccess}
        onSaveSite={onSaveSite}
        onDirtyChange={setIsDirty}
      />
    </Modal>
  )
}

export const SiteFormDrawer = SiteFormModal
