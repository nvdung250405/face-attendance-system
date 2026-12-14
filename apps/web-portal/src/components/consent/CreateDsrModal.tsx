/**
 * CreateDsrModal: Modal Tạo Yêu cầu Chủ thể Dữ liệu Cá nhân (UI-17, FR-09, Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP).
 * Hỗ trợ đầy đủ 3 loại DSR: ACCESS, CORRECTION, ERASURE kèm hạn SLA 72 giờ.
 */

import React, { useState } from 'react'
import { FileCheck2, Send, AlertCircle, Clock } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button, Label, NativeSelect, Textarea, toast } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import { useCreateDsr } from '@/hooks/useConsentAndDsrActions'
import { getDsrTypeLabel } from '@/constants/domainLabels'
import type { DataSubjectRequestItem, DataSubjectRequestType } from '@/types'

const DSR_TYPE_OPTIONS: Record<
  DataSubjectRequestType,
  { label: string; description: string }
> = {
  ACCESS: {
    label: getDsrTypeLabel('ACCESS'),
    description: 'Trích xuất hồ sơ cá nhân, nhật ký chấm công và thông tin sinh trắc đang lưu trữ.',
  },
  CORRECTION: {
    label: getDsrTypeLabel('CORRECTION'),
    description: 'Yêu cầu chỉnh sửa, cập nhật thông tin hồ sơ cá nhân bị sai lệch.',
  },
  ERASURE: {
    label: getDsrTypeLabel('ERASURE'),
    description: 'Yêu cầu xóa bỏ dữ liệu cá nhân hoặc mẫu sinh trắc theo phạm vi pháp luật cho phép.',
  },
}

export interface CreateDsrModalProps {
  isOpen: boolean
  onClose: () => void
  onCreated?: (item: DataSubjectRequestItem) => void
}

const CreateDsrModalContent: React.FC<
  Omit<CreateDsrModalProps, 'isOpen'> & {
    isOpen: boolean
    onDirtyChange: (dirty: boolean) => void
  }
> = ({ isOpen, onClose, onCreated, onDirtyChange }) => {
  const [requestType, setRequestType] = useState<DataSubjectRequestType>('ACCESS')
  const [description, setDescription] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const { createEmployeeDataRequest } = useCreateDsr()
  const { confirmClose } = useDirtyFormGuard({
    isDirty: Boolean(description.trim()),
    isOpen,
  })

  const trimmedLength = description.trim().length
  const isValidLength = trimmedLength >= 10 && description.length <= 2000

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmitting) return

    if (trimmedLength < 10) {
      setErrorMessage('Nội dung chi tiết yêu cầu phải có ít nhất 10 ký tự.')
      return
    }
    if (description.length > 2000) {
      setErrorMessage('Nội dung chi tiết không được vượt quá 2000 ký tự.')
      return
    }

    try {
      setIsSubmitting(true)
      setErrorMessage(null)

      const created = await createEmployeeDataRequest({
        requestType,
        description: description.trim(),
      })

      toast.success('Đã gửi yêu cầu dữ liệu cá nhân tới Cán bộ bảo vệ dữ liệu (hạn xử lý 72 giờ).')
      onCreated?.(created)
      onClose()
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể gửi yêu cầu. Vui lòng thử lại.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <DialogHeader className="text-left">
        <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
          <FileCheck2 className="w-5 h-5 text-brand-primary shrink-0" />
          <span>Tạo Yêu Cầu Dữ Liệu Cá Nhân</span>
        </DialogTitle>
        <DialogDescription className="text-xs text-slate-500">
          Gửi yêu cầu truy cập, đính chính hoặc xóa dữ liệu tới Cán bộ bảo vệ dữ liệu.
        </DialogDescription>
      </DialogHeader>

      <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-start gap-2">
        <Clock className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
        <span>
          Cam kết thời hạn luật định: Cán bộ bảo vệ dữ liệu tiếp nhận và xử lý yêu cầu trong vòng{' '}
          <strong>72 giờ</strong> theo Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP.
        </span>
      </div>

      {errorMessage && (
        <div
          id="dsr-form-error"
          role="alert"
          aria-live="assertive"
          data-testid="dsr-modal-error"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="dsr-request-type" className="text-xs font-semibold text-slate-800">
          Loại yêu cầu dữ liệu <span className="text-status-danger">*</span>
        </Label>
        <NativeSelect
          id="dsr-request-type"
          data-testid="dsr-type-select"
          value={requestType}
          disabled={isSubmitting}
          onChange={(e) => setRequestType(e.target.value as DataSubjectRequestType)}
          className="h-11 px-3 rounded-xl border-slate-200 text-slate-900"
        >
          {(Object.keys(DSR_TYPE_OPTIONS) as DataSubjectRequestType[]).map((type) => (
            <option key={type} value={type}>
              {DSR_TYPE_OPTIONS[type].label}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-slate-500">{DSR_TYPE_OPTIONS[requestType].description}</p>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="dsr-description-input" className="text-xs font-semibold text-slate-800">
            Nội dung chi tiết yêu cầu <span className="text-status-danger">*</span>
          </Label>
          <span className="text-[11px] font-mono text-slate-500">{description.length}/2000</span>
        </div>
        <Textarea
          id="dsr-description-input"
          data-testid="dsr-description-input"
          rows={4}
          minLength={10}
          maxLength={2000}
          required
          disabled={isSubmitting}
          aria-invalid={Boolean(errorMessage)}
          aria-describedby={errorMessage ? 'dsr-form-error' : undefined}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value)
            onDirtyChange(Boolean(e.target.value.trim()))
          }}
          placeholder="Mô tả rõ phạm vi dữ liệu, lý do tiếp cận, đính chính hoặc yêu cầu xóa (tối thiểu 10 ký tự)..."
          className="rounded-xl border-slate-200 p-3 text-slate-900 placeholder:text-slate-600 resize-none"
        />
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => confirmClose(onClose)}
          disabled={isSubmitting}
          data-testid="dsr-modal-cancel-btn"
        >
          Hủy
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={isSubmitting || !isValidLength}
          isLoading={isSubmitting}
          loadingText="Đang gửi..."
          leftIcon={<Send className="w-4 h-4 shrink-0" />}
          data-testid="dsr-modal-submit-btn"
        >
          Gửi yêu cầu đến Cán bộ bảo vệ dữ liệu
        </Button>
      </DialogFooter>
    </form>
  )
}

export const CreateDsrModal: React.FC<CreateDsrModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const [isDirty, setIsDirty] = useState(false)
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && confirmClose(onClose)}>
      <DialogContent className="sm:max-w-lg" data-testid="create-dsr-modal">
        <CreateDsrModalContent
          key={isOpen ? 'open' : 'closed'}
          isOpen={isOpen}
          onDirtyChange={setIsDirty}
          onClose={() => {
            setIsDirty(false)
            onClose()
          }}
          onCreated={onCreated}
        />
      </DialogContent>
    </Dialog>
  )
}
