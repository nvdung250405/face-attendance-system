/**
 * HolidayFormModal: Tạo mới / Chỉnh sửa Ngày nghỉ lễ (POST/PUT /api/v1/admin/holidays) [UI-08, FR-12].
 */

import React, { useEffect, useMemo, useState } from 'react'
import { Calendar, AlertTriangle, Lock } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button, Input, Label, NativeSelect, Switch, toast } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { formatLocalDateISO } from '@/utils/date'
import type { Holiday, SiteItem } from '@/types'

export interface HolidayFormPayload {
  holidayDate: string
  name: string
  siteId: number | null
  isActive: boolean
}

export interface HolidayFormModalProps {
  isOpen: boolean
  onClose: () => void
  editingHoliday: Holiday | null
  sites: SiteItem[]
  onSuccess: () => void
  onCreateHoliday?: (payload: HolidayFormPayload) => Promise<void>
  onUpdateHoliday?: (id: number, payload: HolidayFormPayload) => Promise<void>
}

const HolidayFormInner: React.FC<
  Omit<HolidayFormModalProps, 'isOpen'> & { onDirtyChange: (dirty: boolean) => void }
> = ({
  onClose,
  editingHoliday,
  sites,
  onSuccess,
  onCreateHoliday,
  onUpdateHoliday,
  onDirtyChange,
}) => {
  const periods = usePayrollPeriodStore((s) => s.periods)
  const ensurePeriodsLoaded = usePayrollPeriodStore((s) => s.ensurePeriodsLoaded)

  const [initialDate] = useState(() => editingHoliday?.holidayDate ?? formatLocalDateISO(new Date()))
  const initialName = editingHoliday?.name ?? ''
  const initialSiteId = editingHoliday?.siteId != null ? String(editingHoliday.siteId) : ''
  const initialActive = editingHoliday?.isActive ?? true

  const [holidayDate, setHolidayDate] = useState(initialDate)
  const [name, setName] = useState(initialName)
  const [siteId, setSiteId] = useState<string>(initialSiteId)
  const [isActive, setIsActive] = useState(initialActive)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isDirty =
    holidayDate !== initialDate ||
    name !== initialName ||
    siteId !== initialSiteId ||
    isActive !== initialActive

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    if (!holidayDate) return
    const year = Number(holidayDate.slice(0, 4))
    if (!Number.isNaN(year) && year > 2000) {
      void ensurePeriodsLoaded(year)
    }
  }, [holidayDate, ensurePeriodsLoaded])

  const isDateLocked = useMemo(
    () => (holidayDate ? isDateInLockedPeriod(holidayDate, periods) : false),
    [holidayDate, periods]
  )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setFieldErrors({})

    if (!holidayDate) {
      setFieldErrors({ holidayDate: 'Vui lòng chọn ngày nghỉ lễ.' })
      setErrorMessage('Vui lòng chọn ngày nghỉ lễ.')
      return
    }
    if (!name.trim()) {
      setFieldErrors({ name: 'Tên ngày nghỉ lễ không được để trống.' })
      setErrorMessage('Tên ngày nghỉ lễ không được để trống.')
      return
    }
    if (isDateLocked) {
      setErrorMessage('Ngày lễ rơi vào kỳ công đã CHỐT (LOCKED), không thể tạo hoặc cập nhật.')
      return
    }

    setIsSubmitting(true)
    try {
      const payload = {
        holidayDate,
        name: name.trim(),
        siteId: siteId ? Number(siteId) : null,
        isActive,
      }
      if (editingHoliday) {
        if (!onUpdateHoliday) {
          throw new Error('Không tìm thấy hàm xử lý cập nhật ngày nghỉ lễ.')
        }
        await onUpdateHoliday(editingHoliday.id, payload)
        toast.success('Đã cập nhật ngày nghỉ lễ thành công!')
      } else {
        if (!onCreateHoliday) {
          throw new Error('Không tìm thấy hàm xử lý tạo ngày nghỉ lễ.')
        }
        await onCreateHoliday(payload)
        toast.success('Đã thêm ngày nghỉ lễ mới thành công!')
      }
      onSuccess()
      onClose()
    } catch (err) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      setErrorMessage(apiErr.message || 'Không thể lưu ngày nghỉ lễ.')
      setFieldErrors(apiErr.fieldErrors || {})
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-text-primary">
          <Calendar className="w-5 h-5 text-brand-primary" />
          <span>{editingHoliday ? 'Chỉnh Sửa Ngày Nghỉ Lễ' : 'Thêm Ngày Nghỉ Lễ'}</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-text-secondary">
          Cấu hình ngày lễ toàn công ty hoặc áp dụng riêng cho một cơ sở (Site).
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <div
          role="alert"
          data-testid="holiday-form-error"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isDateLocked && (
        <div
          role="alert"
          data-testid="holiday-period-locked-banner"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <span>Ngày này thuộc kỳ công đã CHỐT (LOCKED) — không thể lưu thay đổi.</span>
        </div>
      )}

      <div className="space-y-3 text-xs">
        <Input
          id="holiday-date"
          type="date"
          data-testid="holiday-date-input"
          label={
            <>
              Ngày nghỉ lễ <span className="text-status-danger">*</span>
            </>
          }
          value={holidayDate}
          onChange={(e) => {
            setHolidayDate(e.target.value)
            if (fieldErrors.holidayDate) setFieldErrors((p) => ({ ...p, holidayDate: '' }))
          }}
          error={fieldErrors.holidayDate}
          disabled={isSubmitting}
          className="font-mono"
        />

        <Input
          id="holiday-name"
          type="text"
          data-testid="holiday-name-input"
          label={
            <>
              Tên ngày lễ <span className="text-status-danger">*</span>
            </>
          }
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }))
          }}
          error={fieldErrors.name}
          disabled={isSubmitting}
          placeholder="Ví dụ: Ngày Quốc Khánh 02/09"
        />

        <div className="space-y-1.5">
          <Label htmlFor="holiday-site-select" className="font-semibold text-text-primary">
            Phạm vi cơ sở (Site)
          </Label>
          <NativeSelect
            id="holiday-site-select"
            data-testid="holiday-site-select"
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            disabled={isSubmitting}
            className="text-xs rounded-xl"
          >
            <option value="">Toàn công ty (Mặc định)</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.siteName} ({s.siteCode})
              </option>
            ))}
          </NativeSelect>
        </div>

        {editingHoliday && (
          <div className="pt-1">
            <Switch
              id="holiday-is-active"
              data-testid="holiday-is-active-switch"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              label="Áp dụng ngày nghỉ lễ này"
            />
          </div>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          isLoading={isSubmitting}
          disabled={isSubmitting || isDateLocked}
          data-testid="submit-holiday-btn"
        >
          {editingHoliday ? 'Lưu thay đổi' : 'Tạo ngày lễ'}
        </Button>
      </DialogFooter>
    </form>
  )
}

export const HolidayFormModal: React.FC<HolidayFormModalProps> = ({
  isOpen,
  onClose,
  editingHoliday,
  sites,
  onSuccess,
  onCreateHoliday,
  onUpdateHoliday,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  const handleGuardedClose = () => {
    confirmClose(() => {
      setIsDirty(false)
      onClose()
    })
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleGuardedClose()}>
      <DialogContent className="sm:max-w-md" data-testid="holiday-form-modal">
        {isOpen && (
          <HolidayFormInner
            key={editingHoliday?.id ?? 'new'}
            onClose={handleGuardedClose}
            editingHoliday={editingHoliday}
            sites={sites}
            onCreateHoliday={onCreateHoliday}
            onUpdateHoliday={onUpdateHoliday}
            onSuccess={() => {
              setIsDirty(false)
              onSuccess()
            }}
            onDirtyChange={setIsDirty}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
