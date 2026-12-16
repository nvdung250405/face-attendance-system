import React from 'react'
import { FileCheck2, Clock, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import { Badge, Button, Modal } from '@/components/ui'
import { DsrSlaWarningBadge } from '@/components/compliance'
import { getDsrStatusMeta, getDsrTypeLabel } from '@/constants/domainLabels'
import { formatDateTime } from '@/utils/date'
import { sanitizePlainText } from '@/utils/security'
import type { DataSubjectRequestItem, DataSubjectRequestStatus } from '@/types'

const STATUS_ICON_MAP: Record<DataSubjectRequestStatus, React.ReactNode> = {
  RECEIVED: <Clock className="w-3 h-3 shrink-0" />,
  IN_PROGRESS: <Loader2 className="w-3 h-3 shrink-0" />,
  FULFILLED: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  REJECTED: <XCircle className="w-3 h-3 shrink-0" />,
}

export interface DsrDetailModalProps {
  request: DataSubjectRequestItem | null
  onClose: () => void
}

export const DsrDetailModal: React.FC<DsrDetailModalProps> = ({ request, onClose }) => {
  const statusMeta = request ? getDsrStatusMeta(request.status) : null
  const statusIcon = request
    ? (STATUS_ICON_MAP[request.status] ?? <Clock className="w-3 h-3 shrink-0" />)
    : null
  const descriptionText = request
    ? sanitizePlainText(request.description || request.details || request.reason || '')
    : ''
  const reviewNoteText = request
    ? sanitizePlainText(request.reviewNote || request.adminNote || request.responseSummary || '')
    : ''
  const respondedAt = request
    ? request.respondedAt || request.handledAt || request.completedAt
    : undefined

  return (
    <Modal
      isOpen={Boolean(request)}
      onClose={onClose}
      size="lg"
      dataTestId="dsr-detail-modal"
      icon={<FileCheck2 className="w-5 h-5 text-brand-primary" />}
      title={request ? `Chi tiết yêu cầu #${request.id}` : ''}
      description="Thông tin tiến độ xử lý và phản hồi từ Cán bộ bảo vệ dữ liệu"
      badge={
        request && statusMeta ? (
          <Badge variant={statusMeta.tone} icon={statusIcon}>
            {statusMeta.label}
          </Badge>
        ) : undefined
      }
      footer={
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {request && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
            <div>
              <span className="text-slate-500 font-medium block">Mã yêu cầu</span>
              <span className="font-mono font-semibold text-slate-900">#{request.id}</span>
            </div>
            <div>
              <span className="text-slate-500 font-medium block">Loại yêu cầu</span>
              <span className="font-semibold text-slate-900">
                {getDsrTypeLabel(request.requestType)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 font-medium block">Ngày gửi</span>
              <span className="font-mono text-slate-800">
                {formatDateTime(request.createdAt || request.submittedAt)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 font-medium block mb-1">Hạn phản hồi (72 giờ)</span>
              <DsrSlaWarningBadge
                dueAt={request.dueAt}
                isOverdue={request.isOverdue}
                status={request.status}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">Nội dung yêu cầu chi tiết</span>
            <div className="p-3 bg-white rounded-xl border border-slate-200 text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
              {descriptionText || '—'}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-700 block">
              Phản hồi của Cán bộ bảo vệ dữ liệu
            </span>
            {reviewNoteText ? (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                <p className="text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                  {reviewNoteText}
                </p>
                {respondedAt && (
                  <p className="text-[11px] text-slate-500 font-mono">
                    Xử lý lúc: {formatDateTime(respondedAt)}
                  </p>
                )}
              </div>
            ) : (
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-500 italic">
                Chưa có phản hồi từ Cán bộ bảo vệ dữ liệu.
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
