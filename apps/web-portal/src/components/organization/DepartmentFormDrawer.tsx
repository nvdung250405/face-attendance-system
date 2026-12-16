/**
 * Ngăn kéo Tạo / Chỉnh sửa Phòng ban (DepartmentFormDrawer - UI-06, FR-11).
 */

import React, { useState } from 'react'
import { AlertCircle, Sparkles } from 'lucide-react'
import { Modal, Button, Input, Label, SearchableCombobox, Switch } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks/useDirtyFormGuard'
import { previewDepartmentCode } from '@/utils/codePreview'
import type { DepartmentItem, DepartmentPayload, SiteItem } from '@/types'

export interface DepartmentFormModalProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  initialData?: DepartmentItem | null
  sites: SiteItem[]
  onClose: () => void
  onSuccess: (department: DepartmentItem) => void
  onSaveDepartment?: (payload: DepartmentPayload, editingId?: number) => Promise<DepartmentItem>
}

export type DepartmentFormDrawerProps = DepartmentFormModalProps

interface DepartmentFormInnerProps {
  mode: 'create' | 'edit'
  initialData?: DepartmentItem | null
  sites: SiteItem[]
  onClose: () => void
  onCancel: () => void
  onSuccess: (department: DepartmentItem) => void
  onSaveDepartment?: (payload: DepartmentPayload, editingId?: number) => Promise<DepartmentItem>
  onDirtyChange: (dirty: boolean) => void
}

const DepartmentFormInner: React.FC<DepartmentFormInnerProps> = ({
  mode,
  initialData,
  sites,
  onClose,
  onCancel,
  onSuccess,
  onSaveDepartment,
  onDirtyChange,
}) => {
  const initialCode = initialData?.departmentCode ?? ''
  const initialName = initialData?.departmentName ?? ''
  const initialSiteId = initialData?.siteId != null ? String(initialData.siteId) : ''
  const initialActive = initialData?.isActive ?? true

  const departmentCode = initialCode
  const [departmentName, setDepartmentName] = useState(initialName)
  const [siteId, setSiteId] = useState<string>(initialSiteId)
  const [isActive, setIsActive] = useState(initialActive)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    departmentName !== initialName ||
    siteId !== initialSiteId ||
    isActive !== initialActive

  const previewCode = previewDepartmentCode(departmentName)

  React.useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    const errs: Record<string, string> = {}
    if (!departmentName.trim()) {
      errs.departmentName = 'Tên phòng ban không được để trống'
    } else if (departmentName.trim().length > 128) {
      errs.departmentName = 'Tên phòng ban tối đa 128 ký tự'
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs)
      return
    }

    setIsSubmitting(true)
    setGeneralError(null)
    setFieldErrors({})

    try {
      if (!onSaveDepartment) {
        throw new Error('Không tìm thấy hàm xử lý lưu thông tin phòng ban.')
      }
      const payload: DepartmentPayload = {
        ...(mode === 'edit' && departmentCode
          ? { departmentCode: departmentCode.trim().toUpperCase() }
          : {}),
        departmentName: departmentName.trim(),
        siteId: siteId ? Number(siteId) : null,
        isActive,
      }
      const saved = await onSaveDepartment(payload, mode === 'edit' ? initialData?.id : undefined)

      onClose()
      onSuccess(saved)
    } catch (err: unknown) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      if (apiErr.fieldErrors && Object.keys(apiErr.fieldErrors).length > 0) {
        setFieldErrors(apiErr.fieldErrors)
      }
      setGeneralError(apiErr.message || 'Không thể lưu thông tin phòng ban.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form id="department-form" onSubmit={handleSubmit} className="space-y-4">
      {generalError && (
        <div
          data-testid="department-form-error"
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{generalError}</span>
        </div>
      )}

      {mode === 'edit' ? (
        <Input
          id="department-code-input"
          data-testid="department-code-input"
          label="Mã phòng ban"
          value={departmentCode}
          maxLength={32}
          disabled
          className="font-mono bg-slate-50 text-text-muted"
        />
      ) : (
        <div
          data-testid="department-code-preview"
          className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-border-subtle"
        >
          <Sparkles aria-hidden="true" className="w-4 h-4 text-brand-primary shrink-0" />
          <span className="text-xs text-text-secondary">Mã phòng ban dự kiến:</span>
          <span className="text-xs font-mono font-bold text-brand-primary">{previewCode}</span>
        </div>
      )}

      <Input
        id="department-name-input"
        data-testid="department-name-input"
        label={
          <>
            Tên phòng ban <span className="text-status-danger">*</span>
          </>
        }
        value={departmentName}
        maxLength={128}
        disabled={isSubmitting}
        error={fieldErrors.departmentName}
        onChange={(e) => setDepartmentName(e.target.value)}
        placeholder="VD: Phòng Kỹ thuật & Tích hợp"
      />

      <div className="space-y-1.5">
        <Label htmlFor="department-site-select" className="text-xs font-semibold text-text-secondary">
          Cơ sở trực thuộc (Tùy chọn)
        </Label>
        <SearchableCombobox
          id="department-site-select"
          data-testid="department-site-select"
          value={siteId}
          onChange={(val) => setSiteId(val)}
          options={[
            { value: '', label: 'Dùng chung toàn hệ thống' },
            ...sites.map((site) => ({
              value: String(site.id),
              label: `${site.siteName} (${site.siteCode})`,
            })),
          ]}
          placeholder="Dùng chung toàn hệ thống"
          searchable={sites.length > 15}
          disabled={isSubmitting}
          hasError={Boolean(fieldErrors.siteId)}
          aria-invalid={fieldErrors.siteId ? 'true' : undefined}
          aria-describedby={fieldErrors.siteId ? 'department-site-select-error' : undefined}
        />
        {fieldErrors.siteId && (
          <p id="department-site-select-error" className="text-xs text-status-danger font-medium">
            {fieldErrors.siteId}
          </p>
        )}
      </div>

      <div className="pt-2 border-t border-border-subtle">
        <Switch
          id="department-active-switch"
          data-testid="department-active-switch"
          checked={isActive}
          disabled={isSubmitting}
          onChange={(e) => setIsActive(e.target.checked)}
          label="Trạng thái hoạt động"
          description="Phòng ban tạm ngưng sẽ không xuất hiện khi gắn mới cho nhân sự."
        />
      </div>

      <div className="pt-4 border-t border-border-subtle flex items-center justify-end gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onCancel}
          disabled={isSubmitting}
          data-testid="department-form-cancel"
        >
          Hủy
        </Button>
        <Button
          type="submit"
          isLoading={isSubmitting}
          loadingText="Đang lưu..."
          data-testid="department-form-submit"
        >
          {mode === 'create' ? 'Tạo phòng ban' : 'Lưu thay đổi'}
        </Button>
      </div>
    </form>
  )
}

export const DepartmentFormModal: React.FC<DepartmentFormModalProps> = ({
  isOpen,
  mode,
  initialData,
  sites,
  onClose,
  onSuccess,
  onSaveDepartment,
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
      title={mode === 'create' ? 'Thêm phòng ban mới' : 'Chỉnh sửa thông tin phòng ban'}
      description={
        mode === 'create'
          ? 'Khai báo tên gọi và cơ sở trực thuộc'
          : `Mã phòng ban: ${initialData?.departmentCode ?? ''}`
      }
      size="md"
      dataTestId="department-form-drawer"
    >
      <DepartmentFormInner
        key={`${mode}-${initialData?.id ?? 'new'}`}
        mode={mode}
        initialData={initialData}
        sites={sites}
        onClose={handleClose}
        onCancel={handleGuardedCancel}
        onSuccess={onSuccess}
        onSaveDepartment={onSaveDepartment}
        onDirtyChange={setIsDirty}
      />
    </Modal>
  )
}

export const DepartmentFormDrawer = DepartmentFormModal
