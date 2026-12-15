/**
 * DpoDataRequestsReviewTable: Bảng thẩm tra Yêu cầu Chủ thể Dữ liệu DSR [UI-13, FR-09].
 * - Tuân thủ SoD (NFR-15): chỉ DPO có quyền ghi (PATCH /api/v1/dpo/data-requests/{id}); ADMIN chỉ đọc.
 * - Hỗ trợ 3 loại DSR: ACCESS, CORRECTION, ERASURE.
 * - Hiển thị DsrSlaWarningBadge (cảnh báo quá hạn / sắp đến hạn 72 giờ).
 * - Kích hoạt SPRUCE DestructiveConfirmDialog khi hoàn tất (FULFILLED) yêu cầu ERASURE.
 */

import React, { useState } from 'react'
import { X, ShieldAlert, Lock, CheckCircle2, Loader2, XCircle, Clock, Search, RotateCcw } from 'lucide-react'
import {
  Badge,
  Button,
  Checkbox,
  DestructiveConfirmDialog,
  EmptyState,
  InlineErrorBanner,
  NativeSelect,
  PaginationBar,
  TableSkeleton,
  Textarea,
} from '@/components/ui'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { DsrSlaWarningBadge } from './DsrSlaWarningBadge'
import { useDpoDataRequestReview } from '@/hooks/useDpoDataRequestReview'
import {
  getDsrStatusLabel,
  getDsrStatusMeta,
  getDsrTypeLabel,
  getDsrTypeMeta,
  type GlossaryTone,
} from '@/constants/domainLabels'
import { formatDateTime } from '@/utils/date'
import type {
  DataSubjectRequestItem,
  DataSubjectRequestStatus,
  DataSubjectRequestType,
  UpdateDataSubjectRequest,
} from '@/types'

interface DpoDataRequestsReviewTableProps {
  dataRequests: DataSubjectRequestItem[]
  isLoading: boolean
  canEdit?: boolean
  onUpdateStatus?: (id: number, data: UpdateDataSubjectRequest) => Promise<void>
  filterStatus?: DataSubjectRequestStatus | ''
  onChangeFilterStatus?: (status: DataSubjectRequestStatus | '') => void
  filterRequestType?: DataSubjectRequestType | ''
  onChangeFilterRequestType?: (type: DataSubjectRequestType | '') => void
  filterOverdueOnly?: boolean
  onChangeFilterOverdueOnly?: (overdueOnly: boolean) => void
  onFilterSubmit?: (e: React.FormEvent) => void
  onResetFilter?: () => void
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onRefresh?: () => void
}

const TONE_TO_BADGE_VARIANT: Record<GlossaryTone, 'success' | 'info' | 'danger' | 'warning' | 'neutral'> = {
  success: 'success',
  info: 'info',
  danger: 'danger',
  warning: 'warning',
  neutral: 'neutral',
}

function getRequestTypeBadge(type: string): {
  label: string
  variant: 'info' | 'warning' | 'danger' | 'neutral'
} {
  const meta = getDsrTypeMeta(type)
  const mappedVariant = TONE_TO_BADGE_VARIANT[meta.tone]
  return {
    label: meta.label || getDsrTypeLabel(type),
    variant: mappedVariant === 'success' ? 'info' : mappedVariant,
  }
}

function getStatusBadge(status: string): {
  label: string
  variant: 'success' | 'info' | 'danger' | 'warning' | 'neutral'
  icon: React.ReactNode
} {
  const meta = getDsrStatusMeta(status)
  const label = meta.label || getDsrStatusLabel(status)
  switch (status) {
    case 'FULFILLED':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
      }
    case 'IN_PROGRESS':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <Loader2 className="w-3 h-3 shrink-0" />,
      }
    case 'REJECTED':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <XCircle className="w-3 h-3 shrink-0" />,
      }
    case 'RECEIVED':
    default:
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <Clock className="w-3 h-3 shrink-0" />,
      }
  }
}

export const DpoDataRequestsReviewTable: React.FC<DpoDataRequestsReviewTableProps> = ({
  dataRequests,
  isLoading,
  canEdit = true,
  onUpdateStatus,
  filterStatus = '',
  onChangeFilterStatus,
  filterRequestType = '',
  onChangeFilterRequestType,
  filterOverdueOnly = false,
  onChangeFilterOverdueOnly,
  onFilterSubmit,
  onResetFilter,
  page = 0,
  pageSize = 20,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  const effectiveTotal = totalElements ?? dataRequests.length
  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(effectiveTotal / pageSize))
  const { updateDataRequestStatus } = useDpoDataRequestReview()

  const [selectedRequest, setSelectedRequest] = useState<DataSubjectRequestItem | null>(null)
  const [reviewStatus, setReviewStatus] = useState<DataSubjectRequestStatus>('FULFILLED')
  const [reviewNote, setReviewNote] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)
  const [pendingErasureConfirm, setPendingErasureConfirm] = useState<boolean>(false)

  const handleOpenReviewModal = (item: DataSubjectRequestItem) => {
    if (!canEdit) return
    setSelectedRequest(item)
    const currentStatus = item.status as DataSubjectRequestStatus
    if (['RECEIVED', 'IN_PROGRESS', 'FULFILLED', 'REJECTED'].includes(currentStatus)) {
      setReviewStatus(currentStatus)
    } else {
      setReviewStatus('FULFILLED')
    }
    setReviewNote(item.reviewNote || item.response || item.adminNote || '')
    setModalError(null)
    setPendingErasureConfirm(false)
  }

  const handleCloseModal = () => {
    if (isSubmitting) return
    setSelectedRequest(null)
    setReviewNote('')
    setModalError(null)
    setPendingErasureConfirm(false)
  }

  const isTerminalSelected =
    selectedRequest?.status === 'FULFILLED' || selectedRequest?.status === 'REJECTED'

  const executeSubmitReview = async () => {
    if (!selectedRequest) return
    try {
      setIsSubmitting(true)
      setModalError(null)
      const payload: UpdateDataSubjectRequest = {
        status: reviewStatus,
        reviewNote: reviewNote.trim() || undefined,
      }

      if (onUpdateStatus) {
        await onUpdateStatus(selectedRequest.id, payload)
      } else {
        await updateDataRequestStatus(selectedRequest.id, payload)
      }
      setPendingErasureConfirm(false)
      setSelectedRequest(null)
      setReviewNote('')
    } catch (err) {
      setModalError(
        err instanceof Error && err.message ? err.message : 'Không thể cập nhật trạng thái yêu cầu dữ liệu.'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSubmitReview = async (e: React.FormEvent) => {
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

    // Yêu cầu ERASURE khi hoàn tất (FULFILLED) bắt buộc qua xác nhận 2 bước SPRUCE
    if (selectedRequest.requestType === 'ERASURE' && reviewStatus === 'FULFILLED') {
      setPendingErasureConfirm(true)
      return
    }

    await executeSubmitReview()
  }

  return (
    <div className="space-y-4">
      {!canEdit && (
        <InlineErrorBanner
          tone="info"
          testId="dsr-readonly-banner"
          message="Chế độ chỉ đọc: Chỉ cán bộ bảo vệ dữ liệu mới có quyền thẩm tra và cập nhật yêu cầu dữ liệu cá nhân."
        />
      )}

      {onFilterSubmit && (
        <form
          onSubmit={onFilterSubmit}
          data-testid="dpo-dsr-filter-form"
          className="card-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label
              htmlFor="dsr-filter-status"
              className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
            >
              Trạng thái
            </label>
            <NativeSelect
              id="dsr-filter-status"
              data-testid="dsr-filter-status-select"
              value={filterStatus}
              onChange={(e) =>
                onChangeFilterStatus?.(e.target.value as DataSubjectRequestStatus | '')
              }
              className="h-9 min-h-0 max-sm:min-h-[44px] rounded-lg border-slate-200 px-3 text-xs font-medium text-slate-700 shadow-2xs"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="RECEIVED">{getDsrStatusLabel('RECEIVED')}</option>
              <option value="IN_PROGRESS">{getDsrStatusLabel('IN_PROGRESS')}</option>
              <option value="FULFILLED">{getDsrStatusLabel('FULFILLED')}</option>
              <option value="REJECTED">{getDsrStatusLabel('REJECTED')}</option>
            </NativeSelect>
          </div>

          <div>
            <label
              htmlFor="dsr-filter-type"
              className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
            >
              Loại yêu cầu
            </label>
            <NativeSelect
              id="dsr-filter-type"
              data-testid="dsr-filter-type-select"
              value={filterRequestType}
              onChange={(e) =>
                onChangeFilterRequestType?.(e.target.value as DataSubjectRequestType | '')
              }
              className="h-9 min-h-0 max-sm:min-h-[44px] rounded-lg border-slate-200 px-3 text-xs font-medium text-slate-700 shadow-2xs"
            >
              <option value="">Tất cả loại yêu cầu</option>
              <option value="ACCESS">{getDsrTypeLabel('ACCESS')}</option>
              <option value="CORRECTION">{getDsrTypeLabel('CORRECTION')}</option>
              <option value="ERASURE">{getDsrTypeLabel('ERASURE')}</option>
            </NativeSelect>
          </div>

          <div className="flex items-center">
            <Checkbox
              id="dsr-filter-overdue-only"
              data-testid="dsr-filter-overdue-checkbox"
              checked={filterOverdueOnly}
              onChange={(e) => onChangeFilterOverdueOnly?.(e.target.checked)}
              label="Chỉ quá hạn 72 giờ"
            />
          </div>

          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="dsr-search-btn"
              leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
              className="flex-1 h-9"
            >
              Tìm kiếm
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="dsr-reset-btn"
              onClick={onResetFilter}
              leftIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
              className="h-9"
            >
              Đặt lại
            </Button>
          </div>
        </form>
      )}

      <div className="card-surface overflow-hidden">
        <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
          <h2 className="text-sm font-bold text-slate-900">
            Yêu cầu về quyền chủ thể dữ liệu
          </h2>
          <p className="text-xs text-slate-500">
            Thẩm tra và cập nhật kết quả xử lý các yêu cầu liên quan đến thông tin cá nhân và dữ liệu sinh trắc học
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="dpo-data-requests-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th
                  scope="col"
                  className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
                >
                  Mã NV
                </th>
                <th scope="col" className="py-3 px-4">
                  Họ và tên
                </th>
                <th scope="col" className="py-3 px-4">
                  Loại quyền dữ liệu
                </th>
                <th scope="col" className="py-3 px-4">
                  Nội dung yêu cầu
                </th>
                <th scope="col" className="py-3 px-4">
                  Hạn xử lý 72 giờ
                </th>
                <th scope="col" className="py-3 px-4">
                  Trạng thái
                </th>
                <th scope="col" className="py-3 px-4">
                  Ghi chú phản hồi
                </th>
                <th scope="col" className="py-3 px-4 text-center">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton columns={8} rows={5} ariaLabel="Đang nạp danh sách yêu cầu quyền dữ liệu..." />
              ) : dataRequests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6">
                    <EmptyState
                      dataTestId="dpo-dsr-empty-state"
                      title="Chưa có yêu cầu quyền chủ thể dữ liệu nào"
                      description="Các yêu cầu truy cập, đính chính hoặc xóa dữ liệu từ nhân viên sẽ hiển thị tại đây."
                      action={
                        <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
                          Tải lại dữ liệu
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                dataRequests.map((item) => {
                  const typeBadge = getRequestTypeBadge(item.requestType)
                  const statusBadge = getStatusBadge(item.status)
                  const detailText =
                    item.description || item.detail || item.details || item.reason || '—'
                  const responseText =
                    item.reviewNote || item.response || item.adminNote || item.responseSummary || '—'

                  return (
                    <tr
                      key={item.id}
                      data-testid={`data-request-row-${item.id}`}
                      className="hover:bg-slate-50/80 group transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-xs text-text-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap">
                        {item.employeeCode || `NV-${item.userId ?? item.employeeId ?? item.id}`}
                      </td>
                      <td className="py-3 px-4 font-semibold text-xs text-text-primary">
                        <span className="truncate max-w-[180px] block" title={item.fullName || '—'}>
                          {item.fullName || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={typeBadge.variant}>{typeBadge.label}</Badge>
                      </td>
                      <td
                        className="py-3 px-4 text-xs text-text-secondary max-w-[220px] truncate"
                        title={detailText}
                      >
                        {detailText}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <DsrSlaWarningBadge
                          dueAt={item.dueAt}
                          isOverdue={item.isOverdue}
                          status={item.status}
                          dataTestId={`dsr-sla-badge-${item.id}`}
                        />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={statusBadge.variant} icon={statusBadge.icon}>
                          {statusBadge.label}
                        </Badge>
                      </td>
                      <td
                        className="py-3 px-4 text-xs text-text-secondary max-w-[200px] truncate"
                        title={responseText}
                      >
                        {responseText !== '—' ? (
                          responseText
                        ) : (
                          <span className="text-text-muted italic">Chưa phản hồi</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {canEdit ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            data-testid={`review-request-btn-${item.id}`}
                            onClick={() => handleOpenReviewModal(item)}
                            className="text-xs font-semibold"
                          >
                            Xử lý
                          </Button>
                        ) : (
                          <span
                            data-testid={`dsr-readonly-badge-${item.id}`}
                            title="Chỉ cán bộ bảo vệ dữ liệu mới có quyền xử lý yêu cầu này"
                            className="inline-flex items-center gap-1 text-2xs font-semibold text-slate-500 bg-slate-100 px-2 py-1 rounded border border-slate-200"
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>Chỉ đọc</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={effectiveTotal}
          totalPages={effectiveTotalPages}
          onPageChange={onPageChange ?? (() => {})}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 20, 50, 100]}
          itemLabel="yêu cầu"
        />
      </div>

      {/* Modal Thẩm Tra & Phản Hồi Yêu Cầu DSR của DPO */}
      <Dialog
        open={Boolean(selectedRequest) && !pendingErasureConfirm}
        onOpenChange={(open) => !open && handleCloseModal()}
      >
        <DialogContent
          hideCloseButton
          className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4 max-h-[85vh] overflow-y-auto"
        >
          {selectedRequest && (
            <form onSubmit={handleSubmitReview} className="space-y-4">
              <div className="flex items-center justify-between border-b border-border-subtle pb-3">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-indigo-600 shrink-0" />
                  <div>
                    <DialogTitle className="text-base font-bold text-slate-900">
                      Thẩm tra yêu cầu #{selectedRequest.id}
                    </DialogTitle>
                    <DialogDescription className="text-xs text-slate-500 mt-0.5">
                      Cập nhật tiến độ xử lý và phản hồi cho chủ thể dữ liệu
                    </DialogDescription>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleCloseModal}
                  aria-label="Đóng hộp thoại"
                  className="h-auto w-auto p-1.5 rounded-lg text-slate-600 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4 shrink-0" />
                </Button>
              </div>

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
                      {getRequestTypeBadge(selectedRequest.requestType).label}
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
                  Yêu cầu này đã ở trạng thái kết thúc ({getDsrStatusLabel(selectedRequest.status)}), không thể thay đổi
                  trạng thái.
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
                  <NativeSelect
                    id="review-status-select"
                    data-testid="request-status-select"
                    value={reviewStatus}
                    disabled={isTerminalSelected || isSubmitting}
                    onChange={(e) => setReviewStatus(e.target.value as DataSubjectRequestStatus)}
                    className="h-auto min-h-0 px-3 py-2 text-xs border-slate-300"
                  >
                    <option value="IN_PROGRESS">{getDsrStatusLabel('IN_PROGRESS')}</option>
                    <option value="FULFILLED">{getDsrStatusLabel('FULFILLED')}</option>
                    <option value="REJECTED">{getDsrStatusLabel('REJECTED')}</option>
                    <option value="RECEIVED">{getDsrStatusLabel('RECEIVED')}</option>
                  </NativeSelect>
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

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="cancel-review-btn"
                  onClick={handleCloseModal}
                  disabled={isSubmitting}
                >
                  Hủy
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  data-testid="submit-review-btn"
                  disabled={isSubmitting || isTerminalSelected}
                >
                  {isSubmitting ? 'Đang lưu...' : 'Lưu kết quả xử lý'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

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
                selectedRequest.fullName || selectedRequest.employeeCode || `#${selectedRequest.userId}`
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
    </div>
  )
}
