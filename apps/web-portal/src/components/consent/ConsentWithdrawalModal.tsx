/**
 * ConsentWithdrawalModal: Quy trình Rút Chấp thuận Sinh trắc học chuẩn SPRUCE 2 bước (UI-15, FR-08).
 *
 * - Sử dụng DestructiveConfirmDialog (SPRUCE) với impactItems, checkbox xác nhận mặc định không tích sẵn,
 *   cảnh báo nếu chưa thiết lập Mã PIN dự phòng, và ô nhập lý do tùy chọn.
 * - Hiển thị kết quả kèm hạn tiêu hủy 7 ngày (biometricDisposalDueAt) theo NĐ 356/2025/NĐ-CP.
 */

import React, { useState } from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import { useAuthStore } from '@/store/authStore'
import { Button, DestructiveConfirmDialog, Modal, Textarea } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import { useConsentWithdrawal } from '@/hooks/useConsentAndDsrActions'
import { formatDateTime } from '@/utils/date'
import type { WithdrawConsentResponse } from '@/types'

export interface ConsentWithdrawalModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: (result: WithdrawConsentResponse) => void
  hasPinConfigured?: boolean
}

export const ConsentWithdrawalModal: React.FC<ConsentWithdrawalModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  hasPinConfigured,
}) => {
  const { user, updateUser } = useAuthStore()
  const { withdrawConsent } = useConsentWithdrawal()
  const [reason, setReason] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [withdrawalResult, setWithdrawalResult] = useState<WithdrawConsentResponse | null>(null)

  const effectiveHasPin = hasPinConfigured ?? Boolean(user?.hasPin)

  const { confirmClose } = useDirtyFormGuard({
    isDirty: Boolean(reason.trim()),
    isOpen: isOpen && !withdrawalResult,
  })

  const handleCloseAll = () => {
    if (isSubmitting) return
    setReason('')
    setErrorMessage(null)
    setWithdrawalResult(null)
    onClose()
  }

  const handleRequestClose = () => {
    if (withdrawalResult) {
      handleCloseAll()
    } else {
      confirmClose(handleCloseAll)
    }
  }

  const handleExecuteWithdrawal = async () => {
    if (isSubmitting) return

    try {
      setIsSubmitting(true)
      setErrorMessage(null)

      const result = await withdrawConsent({
        reason: reason.trim() || undefined,
      })

      updateUser({
        biometricStatus: 'WITHDRAWN',
        hasBiometric: false,
      })

      setWithdrawalResult(result)
      onSuccess?.(result)
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể rút chấp thuận sinh trắc. Vui lòng thử lại sau.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const deadlineIso =
    withdrawalResult?.biometricDisposalDueAt || withdrawalResult?.retentionDeadline

  // Bước hoàn tất sau khi rút thành công
  if (isOpen && withdrawalResult) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={handleCloseAll}
        size="md"
        dataTestId="consent-withdrawal-success-modal"
        title="Rút Chấp Thuận Sinh Trắc Học Thành Công"
        description="Quy trình thu hồi tại trạm chấm công và lịch tiêu hủy dữ liệu 7 ngày đã được kích hoạt."
        footer={
          <div className="flex justify-end w-full">
            <Button
              type="button"
              variant="primary"
              data-testid="withdrawal-close-success-btn"
              onClick={handleCloseAll}
            >
              Đóng
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-center py-2">
          <div className="w-14 h-14 rounded-full bg-emerald-100 text-status-success mx-auto flex items-center justify-center">
            <Check size={28} strokeWidth={2.5} />
          </div>

          <p className="text-xs sm:text-sm text-text-secondary">
            {withdrawalResult.message ||
              'Hệ thống đã ngừng nhận diện khuôn mặt của bạn trên toàn bộ trạm chấm công.'}
          </p>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-left space-y-2">
            <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Thời hạn tiêu hủy dữ liệu sinh trắc học (7 ngày):
            </div>
            <div className="text-sm font-bold text-text-primary font-mono">
              {deadlineIso ? formatDateTime(deadlineIso) : 'Trong vòng 7 ngày làm việc'}
            </div>
            <p className="text-xs text-text-muted">
              Theo Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP, toàn bộ vector khuôn mặt
              512D sẽ bị xóa cứng trước thời hạn trên (và tối đa 20 ngày sau khi nghỉ việc).
            </p>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <DestructiveConfirmDialog
      isOpen={isOpen}
      onClose={handleRequestClose}
      onConfirm={handleExecuteWithdrawal}
      severity="danger"
      size="lg"
      dataTestId="consent-withdrawal-modal"
      title="Rút Lại Chấp Thuận Sinh Trắc Học"
      description="Quy trình tuân thủ quyền chủ thể dữ liệu theo Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 & Nghị định 356/2025/NĐ-CP."
      impactItems={[
        'Ngừng nhận diện khuôn mặt tại toàn bộ trạm chấm công ngay lập tức.',
        'Bạn chuyển sang sử dụng Mã PIN 6 chữ số dự phòng để chấm công.',
        'Vector đặc trưng khuôn mặt 512D sẽ được lên lịch tiêu hủy vĩnh viễn trong vòng 7 ngày.',
      ]}
      requireAcknowledgeCheckbox
      acknowledgeLabel="Tôi đã đọc, hiểu rõ các tác động trên và tự nguyện xác nhận rút chấp thuận sinh trắc học."
      confirmLabel="Xác nhận rút chấp thuận"
      cancelLabel="Giữ nguyên chấp thuận"
      isLoading={isSubmitting}
      error={errorMessage}
    >
      <div className="space-y-3">
        {!effectiveHasPin && (
          <div
            role="alert"
            data-testid="missing-pin-warning"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-bold text-xs text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Lưu ý: Bạn chưa thiết lập Mã PIN dự phòng!</span>
            </div>
            <p className="text-xs text-amber-900 leading-relaxed">
              Sau khi rút chấp thuận sinh trắc học, bạn sẽ cần Mã PIN 6 chữ số để chấm công tại
              trạm chấm công. Bạn có thể thiết lập Mã PIN ngay tại thẻ Mã PIN dự phòng trên trang này.
            </p>
          </div>
        )}

        <div>
          <label
            htmlFor="withdrawal-reason"
            className="block text-xs font-semibold text-text-secondary uppercase tracking-wider mb-1.5"
          >
            Lý do rút chấp thuận (không bắt buộc)
          </label>
          <Textarea
            id="withdrawal-reason"
            data-testid="withdrawal-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            disabled={isSubmitting}
            placeholder="Ví dụ: Mong muốn chuyển sang chấm công bằng mã PIN..."
            className="p-3 rounded-xl resize-none"
          />
        </div>
      </div>
    </DestructiveConfirmDialog>
  )
}
