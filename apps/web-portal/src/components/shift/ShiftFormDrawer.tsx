/**
 * Modal Drawer Tạo mới / Chỉnh sửa Ca làm việc (PUT/POST /api/v1/admin/shifts) [UI-07, FR-11].
 * Hỗ trợ workingDays: Weekday[] và maxPairingWindowHours (8-20 giờ).
 */

import React, { useState } from 'react'
import { Clock, X, AlertTriangle, Sparkles, ChevronDown } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Switch } from '@/components/ui/switch'
import { previewShiftCode } from '@/utils/codePreview'
import { useDirtyFormGuard } from '@/hooks'
import type { CreateShiftRequest, ShiftItem, Weekday } from '@/types'

const WEEKDAY_OPTIONS: Array<{ value: Weekday; label: string }> = [
  { value: 'MON', label: 'T2' },
  { value: 'TUE', label: 'T3' },
  { value: 'WED', label: 'T4' },
  { value: 'THU', label: 'T5' },
  { value: 'FRI', label: 'T6' },
  { value: 'SAT', label: 'T7' },
  { value: 'SUN', label: 'CN' },
]

export interface ShiftFormDrawerProps {
  isOpen: boolean
  onClose: () => void
  editingShift: ShiftItem | null
  formData: CreateShiftRequest
  onChangeFormData: React.Dispatch<React.SetStateAction<CreateShiftRequest>>
  formError: string | null
  fieldErrors?: Record<string, string>
  isSubmitting: boolean
  onSubmit: (e: React.FormEvent) => void
}

export const ShiftFormDrawer: React.FC<ShiftFormDrawerProps> = ({
  isOpen,
  onClose,
  editingShift,
  formData,
  onChangeFormData,
  formError,
  fieldErrors,
  isSubmitting,
  onSubmit,
}) => {
  return (
    <Dialog open={isOpen} onOpenChange={() => {}}>
      {isOpen && (
        <ShiftFormDrawerInner
          key={editingShift?.id ?? 'new'}
          isOpen={isOpen}
          onClose={onClose}
          editingShift={editingShift}
          formData={formData}
          onChangeFormData={onChangeFormData}
          formError={formError}
          fieldErrors={fieldErrors}
          isSubmitting={isSubmitting}
          onSubmit={onSubmit}
        />
      )}
    </Dialog>
  )
}

const ShiftFormDrawerInner: React.FC<ShiftFormDrawerProps> = ({
  isOpen,
  onClose,
  editingShift,
  formData,
  onChangeFormData,
  formError,
  fieldErrors,
  isSubmitting,
  onSubmit,
}) => {
  const [initialSnapshot] = useState(() => JSON.stringify(formData))
  const isDirty = JSON.stringify(formData) !== initialSnapshot
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })
  const handleGuardedClose = () => confirmClose(onClose)

  const [customCodeExpanded, setCustomCodeExpanded] = useState(false)
  const isCustomCodeActive = customCodeExpanded || Boolean(formData.shiftCode)

  const previewCode = previewShiftCode(
    formData.shiftName || '',
    formData.startTime || '',
    formData.endTime || ''
  )

  const toggleWorkingDay = (day: Weekday) => {
    onChangeFormData((prev) => {
      const exists = prev.workingDays.includes(day)
      const next = exists
        ? prev.workingDays.filter((d) => d !== day)
        : WEEKDAY_OPTIONS.map((w) => w.value).filter(
            (w) => w === day || prev.workingDays.includes(w)
          )
      return { ...prev, workingDays: next }
    })
  }

  return (
      <DialogContent
        data-testid="shift-drawer"
        hideCloseButton
        onEscapeKeyDown={(e) => {
          if (isDirty) {
            e.preventDefault()
            handleGuardedClose()
          } else {
            onClose()
          }
        }}
        onPointerDownOutside={(e) => {
          if (isDirty) {
            e.preventDefault()
            handleGuardedClose()
          } else {
            onClose()
          }
        }}
        className="p-0 max-w-lg border-0 bg-transparent shadow-none"
      >
        <div className="relative w-full max-w-lg bg-surface-card rounded-2xl shadow-2xl border border-border-subtle overflow-hidden flex flex-col max-h-[90vh]">
          {/* Header Modal */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-slate-50/50 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 text-brand-primary flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <DialogTitle className="font-bold text-base text-text-primary">
                  {editingShift ? 'Chỉnh Sửa Ca Làm Việc' : 'Tạo Mới Ca Làm Việc'}
                </DialogTitle>
                <p className="text-xs text-text-secondary">
                  {editingShift
                    ? 'Cập nhật khung giờ, ngày làm việc & cấu hình ghép ca'
                    : 'Thiết lập khung giờ làm việc chuẩn cho tổ chức'}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={handleGuardedClose}
              disabled={isSubmitting}
              aria-label="Đóng"
            >
              <X className="w-4 h-4 shrink-0" />
            </Button>
          </div>

          {/* Form Modal */}
          <form onSubmit={onSubmit} className="p-6 space-y-4 flex-1 overflow-y-auto">
            {formError && (
              <div
                data-testid="shift-form-error"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-xs flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Mã ca làm việc */}
            {editingShift ? (
              <Input
                id="input-shift-code"
                data-testid="input-shift-code"
                label="Mã ca làm việc"
                type="text"
                value={formData.shiftCode || editingShift.shiftCode}
                disabled
                className="uppercase font-mono bg-slate-50 text-text-muted"
              />
            ) : (
              <div className="space-y-2">
                <div
                  data-testid="shift-code-preview"
                  className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <Sparkles className="w-4 h-4 text-brand-primary shrink-0" />
                  <span className="text-xs text-text-secondary">Mã ca dự kiến:</span>
                  <span className="text-xs font-mono font-bold text-brand-primary">
                    {formData.shiftCode?.trim() || previewCode}
                  </span>
                </div>

                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid="toggle-custom-shift-code"
                    onClick={() => {
                      if (isCustomCodeActive) {
                        setCustomCodeExpanded(false)
                        onChangeFormData((f) => ({ ...f, shiftCode: '' }))
                      } else {
                        setCustomCodeExpanded(true)
                      }
                    }}
                    className="h-auto min-h-0 p-0 text-xs text-brand-primary hover:bg-transparent hover:text-brand-hover font-medium flex items-center gap-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isCustomCodeActive ? 'rotate-180' : ''
                      }`}
                    />
                    <span>Tùy chỉnh mã ca (nâng cao)</span>
                  </Button>
                </div>

                {isCustomCodeActive && (
                  <div className="animate-in fade-in duration-150">
                    <Input
                      id="input-shift-code"
                      data-testid="input-shift-code"
                      label="Mã ca làm việc thủ công"
                      type="text"
                      error={fieldErrors?.shiftCode}
                      value={formData.shiftCode || ''}
                      onChange={(e) =>
                        onChangeFormData((prev) => ({
                          ...prev,
                          shiftCode: e.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="Để trống để hệ thống dùng mã gợi ý"
                      className="uppercase font-mono"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Tên ca */}
            <Input
              id="input-shift-name"
              data-testid="input-shift-name"
              label={
                <>
                  Tên ca làm việc <span className="text-status-danger">*</span>
                </>
              }
              type="text"
              error={fieldErrors?.shiftName || fieldErrors?.name}
              value={formData.shiftName}
              onChange={(e) =>
                onChangeFormData((prev) => ({ ...prev, shiftName: e.target.value }))
              }
              placeholder="Ví dụ: Ca Hành Chính, Ca Chiều..."
            />

            {/* Khung giờ: Bắt đầu - Kết thúc */}
            <div className="grid grid-cols-2 gap-3">
              <Input
                id="input-shift-start-time"
                data-testid="input-shift-start-time"
                label={
                  <>
                    Giờ bắt đầu <span className="text-status-danger">*</span>
                  </>
                }
                type="time"
                error={fieldErrors?.startTime}
                value={formData.startTime}
                onChange={(e) =>
                  onChangeFormData((prev) => ({ ...prev, startTime: e.target.value }))
                }
                className="font-mono"
              />
              <Input
                id="input-shift-end-time"
                data-testid="input-shift-end-time"
                label={
                  <>
                    Giờ kết thúc <span className="text-status-danger">*</span>
                  </>
                }
                type="time"
                error={fieldErrors?.endTime}
                value={formData.endTime}
                onChange={(e) =>
                  onChangeFormData((prev) => ({ ...prev, endTime: e.target.value }))
                }
                className="font-mono"
              />
            </div>

            {/* Ngày làm việc trong tuần (workingDays) */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-text-secondary">
                Ngày làm việc trong tuần <span className="text-status-danger">*</span>
              </Label>
              <div className="flex flex-wrap gap-1.5" data-testid="shift-working-days-group">
                {WEEKDAY_OPTIONS.map((day) => {
                  const selected = formData.workingDays.includes(day.value)
                  return (
                    <Button
                      key={day.value}
                      type="button"
                      variant={selected ? 'primary' : 'outline'}
                      size="sm"
                      data-testid={`working-day-btn-${day.value}`}
                      aria-pressed={selected}
                      onClick={() => toggleWorkingDay(day.value)}
                      className={`h-auto min-h-0 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        selected
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs hover:bg-indigo-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {day.label}
                    </Button>
                  )
                })}
              </div>
              {fieldErrors?.workingDays && (
                <p role="alert" className="text-2xs text-status-danger">
                  {fieldErrors.workingDays}
                </p>
              )}
            </div>

            {/* Ân hạn & Cửa sổ ghép cặp công */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                id="input-shift-grace-minutes"
                data-testid="input-shift-grace-minutes"
                label="Thời gian ân hạn (Phút)"
                hint="Từ 0 đến 60 phút"
                type="number"
                min={0}
                max={60}
                error={fieldErrors?.gracePeriodMinutes}
                value={formData.gracePeriodMinutes ?? 15}
                onChange={(e) =>
                  onChangeFormData((prev) => ({
                    ...prev,
                    gracePeriodMinutes: Number(e.target.value),
                  }))
                }
              />

              <Input
                id="input-shift-max-pairing-hours"
                data-testid="input-shift-max-pairing-hours"
                label="Cửa sổ ghép cặp (Giờ)"
                hint="Từ 8 đến 20 giờ"
                type="number"
                min={8}
                max={20}
                error={fieldErrors?.maxPairingWindowHours}
                value={formData.maxPairingWindowHours ?? 16}
                onChange={(e) =>
                  onChangeFormData((prev) => ({
                    ...prev,
                    maxPairingWindowHours: Number(e.target.value),
                  }))
                }
              />
            </div>

            {/* Ca qua đêm (isOvernight) */}
            <div className="pt-1">
              <Switch
                id="shift-is-overnight"
                data-testid="input-shift-is-overnight"
                checked={Boolean(formData.isOvernight)}
                onChange={(e) =>
                  onChangeFormData((prev) => ({ ...prev, isOvernight: e.target.checked }))
                }
                label="Ca qua đêm"
                description="Ca làm việc bắt đầu hôm trước và kết thúc vào ngày hôm sau (ví dụ: 22:00 - 06:00)"
              />
            </div>

            {/* Kích hoạt trạng thái khi chỉnh sửa */}
            {editingShift && (
              <div className="pt-2">
                <Checkbox
                  id="shift-is-active"
                  checked={Boolean(formData.isActive)}
                  onChange={(e) =>
                    onChangeFormData((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  data-testid="input-shift-is-active"
                  label={
                    <span className="text-xs font-semibold text-text-secondary">
                      Kích hoạt áp dụng ca làm việc này
                    </span>
                  }
                />
              </div>
            )}
          </form>

          {/* Footer Modal */}
          <div className="px-6 py-4 border-t border-border-subtle flex items-center justify-end gap-3 bg-slate-50/50 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleGuardedClose}
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={onSubmit}
              isLoading={isSubmitting}
              disabled={isSubmitting}
              data-testid="submit-shift-btn"
            >
              {editingShift ? 'Lưu Thay Đổi' : 'Tạo Ca'}
            </Button>
          </div>
        </div>
      </DialogContent>
  )
}
