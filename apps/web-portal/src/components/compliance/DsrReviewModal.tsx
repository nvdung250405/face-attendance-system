import React, { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import {
  Button,
  DestructiveConfirmDialog,
  Modal,
  SearchableCombobox,
  Textarea,
} from '@/components/ui'
import { DsrSlaWarningBadge } from './DsrSlaWarningBadge'
import { getDsrStatusLabel, getDsrTypeLabel } from '@/constants/domainLabels'
import { formatDateTime } from '@/utils/date'
import type {
  DataSubjectRequestItem,
  DataSubjectRequestStatus,
  UpdateDataSubjectRequest,
} from '@/types'

export interface DsrReviewModalProps {
  selectedRequest: DataSubjectRequestItem | null
  canEdit?: boolean
  onClose: () => void
  onSubmitReview: (id: number, payload: UpdateDataSubjectRequest) => Promise<void>
}

function getInitialStatus(request: DataSubjectRequestItem | null): DataSubjectRequestStatus {
  const currentStatus = request?.status as DataSubjectRequestStatus | undefined
  if (
    currentStatus &&
    ['RECEIVED', 'IN_PROGRESS', 'FULFILLED', 'REJECTED'].includes(currentStatus)
  ) {
    return currentStatus
  }
  return 'FULFILLED'
}

const DsrReviewModalInner: React.FC<DsrReviewModalProps> = ({
  selectedRequest,
  canEdit = true,
  onClose,
  onSubmitReview,
}) => {
  const [reviewStatus, setReviewStatus] = useState<DataSubjectRequestStatus>(() =>
    getInitialStatus(selectedRequest)
  )
  const [reviewNote, setReviewNote] = useState<string>(
    () =>
      selectedRequest?.reviewNote ||
      selectedRequest?.response ||
      selectedRequest?.adminNote ||
      ''
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [pendingErasureConfirm, setPendingErasureConfirm] = useState(false)

  const isTerminalSelected =
    selectedRequest?.status === 'FULFILLED' || selectedRequest?.status === 'REJECTED'

  const handleClose = () => {
    if (isSubmitting) return
    setPendingErasureConfirm(false)
    setModalError(null)
    onClose()
  }

  const executeSubmitReview = async () => {
    if (!selectedRequest) return
    try {
      setIsSubmitting(true)
      setModalError(null)
      await onSubmitReview(selectedRequest.id, {
        status: reviewStatus,
        reviewNote: reviewNote.trim() || undefined,
      })
      setPendingErasureConfirm(false)
      onClose()
    } catch (err) {
      setModalError(
        err instanceof Error && err.message
          ? err.message
          : 'Không thể cập nhật trạng thái yêu cầu dữ liệu.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedRequest || !canEdit) return

    if (isTerminalSelected) {
      setModalError('Yêu cầu đã ở trạng thái kết thúc, không thể thay đổi trạng thái.')
      return
    }

    if (reviewStatus === 'REJECTED' && !reviewNote.trim()) {
      setModalError('Vui lòng nhập lý do từ chối yêu cầu dữ liệu.')
      return
    }

    if (selectedRequest.requestType === 'ERASURE' && reviewStatus === 'FULFILLED') {
      setPendingErasureConfirm(true)
      return
    }

    await executeSubmitReview()
  }

  return (
    <>
      <Modal
        isOpen={Boolean(selectedRequest) && !pendingErasureConfirm}
        onClose={handleClose}
        size="lg"
        dataTestId="dsr-review-modal"
        icon={<ShieldAlert className="w-5 h-5 text-indigo-600" />}
        title={selectedRequest ? `Thẩm tra yêu cầu #${selectedRequest.id}` : ''}
        description="Cập nhật tiến độ xử lý và phản hồi cho chủ thể dữ liệu"
        closeOnOverlayClick={!isSubmitting}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="cancel-review-btn"
              onClick={handleClose}
              disabled={isSubmitting}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              form="dsr-review-form"
              variant="primary"
              size="sm"
              data-testid="submit-review-btn"
              disabled={isSubmitting || isTerminalSelected}
              isLoading={isSubmitting}
              loadingText="Đang lưu..."
            >
              Lưu kết quả xử lý
            </Button>
          </>
        }
      >
        {selectedRequest && (
          <form id="dsr-review-form" onSubmit={handleFormSubmit} className="space-y-4">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500 font-medium block">Nhân sự:</span>
                  <span className="font-bold text-slate-800">
                    {selectedRequest.fullName || '—'} (
                    {selectedRequest.employeeCode ||
                      `NV-${selectedRequest.userId ?? selectedRequest.id}`}
                    )
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 font-medium block">Loại quyền:</span>
                  <span className="font-semibold text-slate-800">
                    {getDsrTypeLabel(selectedRequest.requestType)}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-500">
                  Ngày gửi: {formatDateTime(selectedRequest.createdAt)}
                </span>
                <DsrSlaWarningBadge
                  dueAt={selectedRequest.dueAt}
                  isOverdue={selectedRequest.isOverdue}
                  status={selectedRequest.status}
                />
              </div>
              <div>
                <span className="text-slate-500 font-medium block">
                  Nội dung yêu cầu chi tiết:
                </span>
                <p className="mt-1 p-2 bg-white rounded-lg border border-slate-200 text-slate-800 font-mono text-2xs leading-relaxed break-words">
                  {selectedRequest.description ||
                    selectedRequest.detail ||
                    selectedRequest.details ||
                    selectedRequest.reason ||
                    '—'}
                </p>
              </div>
            </div>

            {isTerminalSelected && (
              <div
                role="alert"
                data-testid="dsr-terminal-notice"
                className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs"
              >
                Yêu cầu này đã ở trạng thái kết thúc (
                {getDsrStatusLabel(selectedRequest.status)}), không thể thay đổi trạng thái.
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label
                  htmlFor="review-status-select"
                  className="block font-semibold text-slate-700 mb-1"
                >
                  Trạng thái xử lý <span className="text-rose-500">*</span>
                </label>
                <SearchableCombobox
                  id="review-status-select"
                  data-testid="request-status-select"
                  size="md"
                  searchable={false}
                  clearable={false}
                  value={reviewStatus}
                  disabled={isTerminalSelected || isSubmitting}
                  onChange={(val) =>
                    setReviewStatus(val as DataSubjectRequestStatus)
                  }
                  options={[
                    { value: 'IN_PROGRESS', label: getDsrStatusLabel('IN_PROGRESS') },
                    { value: 'FULFILLED', label: getDsrStatusLabel('FULFILLED') },
                    { value: 'REJECTED', label: getDsrStatusLabel('REJECTED') },
                    { value: 'RECEIVED', label: getDsrStatusLabel('RECEIVED') },
                  ]}
                />
              </div>

              <div>
                <label
                  htmlFor="review-response-input"
                  className="block font-semibold text-slate-700 mb-1"
                >
                  Ghi chú thẩm tra
                  {reviewStatus === 'REJECTED' && <span className="text-rose-500"> *</span>}
                </label>
                <Textarea
                  id="review-response-input"
                  data-testid="request-response-input"
                  rows={4}
                  value={reviewNote}
                  disabled={isTerminalSelected || isSubmitting}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="Nhập chi tiết biện pháp đã thực hiện hoặc lý do từ chối theo điều khoản pháp lý..."
                  className="px-3 py-2 text-xs border-slate-300"
                />
              </div>
            </div>

            {modalError && (
              <div className="p-2.5 bg-rose-50 text-rose-700 text-xs rounded-lg border border-rose-200">
                {modalError}
              </div>
            )}
          </form>
        )}
      </Modal>

      {/* Xác nhận SPRUCE 2 bước khi hoàn tất yêu cầu ERASURE */}
      <DestructiveConfirmDialog
        isOpen={pendingErasureConfirm}
        onClose={() => {
          if (!isSubmitting) setPendingErasureConfirm(false)
        }}
        onConfirm={executeSubmitReview}
        title="Xác nhận tiêu hủy dữ liệu cá nhân"
        description={
          selectedRequest
            ? `Hoàn tất yêu cầu xóa dữ liệu #${selectedRequest.id} cho nhân sự ${
                selectedRequest.fullName ||
                selectedRequest.employeeCode ||
                `#${selectedRequest.userId}`
              }.`
            : undefined
        }
        severity="danger"
        impactItems={[
          'Toàn bộ mẫu vector sinh trắc học và dữ liệu cá nhân thuộc phạm vi yêu cầu sẽ được đánh dấu tiêu hủy vĩnh viễn.',
          'Thao tác này không thể hoàn tác sau khi xác nhận hoàn tất.',
          'Hành động được ghi nhận bất biến vào nhật ký kiểm toán.',
        ]}
        requireAcknowledgeCheckbox={true}
        acknowledgeLabel="Tôi xác nhận đã thực thi xóa dữ liệu theo đúng quy trình pháp lý Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 và Nghị định 356/2025/NĐ-CP."
        confirmationPhrase="XOA DU LIEU"
        confirmLabel="Xác nhận hoàn tất xóa dữ liệu"
        isLoading={isSubmitting}
        error={modalError}
        dataTestId="dsr-erasure-confirm-dialog"
      />
    </>
  )
}

export const DsrReviewModal: React.FC<DsrReviewModalProps> = (props) => (
  <DsrReviewModalInner
    key={props.selectedRequest?.id ?? 'none'}
    {...props}
  />
)
