/**
 * DlqConflictDetailDrawer: Ngăn kéo chi tiết bản ghi lỗi đồng bộ ngoại tuyến (DLQ) [UI-10, FR-04].
 */

import React from 'react'
import { AlertTriangle, CheckCircle2, Clock, HardDrive, History, ShieldAlert, User, XCircle } from 'lucide-react'
import { Badge, Button, Modal } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { formatDateTime } from '@/utils/date'
import { getCaptureSourceLabel, getConflictStatusLabel, getDlqFailureCodeLabel } from '@/constants/domainLabels'
import type { OfflineSyncConflict } from '@/types'

export interface DlqConflictDetailModalProps {
  isOpen: boolean
  onClose: () => void
  conflict: OfflineSyncConflict | null
  onResolve?: (conflict: OfflineSyncConflict) => void
}

export type DlqConflictDetailDrawerProps = DlqConflictDetailModalProps

export const DlqConflictDetailModal: React.FC<DlqConflictDetailModalProps> = ({
  isOpen,
  onClose,
  conflict,
  onResolve,
}) => {
  const currentUser = useAuthStore((s) => s.user)

  if (!conflict) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Chi tiết xung đột ngoại tuyến"
        size="xl"
        dataTestId="dlq-detail-drawer-empty"
      >
        <div className="py-12 text-center text-slate-600 text-xs">
          Không có dữ liệu xung đột được chọn.
        </div>
      </Modal>
    )
  }

  const isSelf = currentUser?.id !== undefined && conflict.userId === currentUser.id
  const isOpenConflict = conflict.status === 'OPEN'

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Xung đột ngoại tuyến #${conflict.id}`}
      description={`Trạm chấm công ${conflict.kioskId} • Bản ghi cục bộ: ${conflict.localRecordId}`}
      badge={
        <Badge
          variant={
            conflict.status === 'OPEN'
              ? 'warning'
              : conflict.status === 'RESOLVED_MANUAL'
                ? 'success'
                : 'neutral'
          }
          icon={
            conflict.status === 'OPEN' ? (
              <Clock className="w-3 h-3 shrink-0" />
            ) : conflict.status === 'RESOLVED_MANUAL' ? (
              <CheckCircle2 className="w-3 h-3 shrink-0" />
            ) : (
              <XCircle className="w-3 h-3 shrink-0" />
            )
          }
        >
          {getConflictStatusLabel(conflict.status)}
        </Badge>
      }
      size="xl"
      dataTestId="dlq-detail-drawer"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          {isOpenConflict && onResolve ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSelf}
              title={
                isSelf
                  ? 'Không thể tự giải tỏa xung đột của chính mình'
                  : undefined
              }
              onClick={() => onResolve(conflict)}
              data-testid="drawer-resolve-dlq-btn"
            >
              Giải tỏa xung đột
            </Button>
          ) : (
            <span />
          )}

          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Đóng
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-xs">
        {isSelf && isOpenConflict && (
          <div
            role="alert"
            data-testid="dlq-drawer-self-approval-notice"
            className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Đây là lượt chấm công ngoại tuyến của chính bạn. Theo quy định kiểm soát độc lập,
              bạn không thể tự xử lý xung đột này.
            </span>
          </div>
        )}

        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-slate-600" />
            <span>Thông tin nhân sự</span>
          </h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-slate-500 text-2xs block">Họ và tên</span>
              <span className="font-bold text-slate-900">
                {conflict.fullName || `Nhân sự #${conflict.userId}`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Mã nhân viên</span>
              <span className="font-mono font-semibold text-indigo-600">
                {conflict.employeeCode || `ID: ${conflict.userId}`}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-slate-600" />
            <span>Dữ liệu đồng bộ ngoại tuyến</span>
          </h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="text-slate-500 text-2xs block">Trạm chấm công</span>
              <span className="font-mono font-semibold text-slate-900">{conflict.kioskId}</span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Mã bản ghi cục bộ</span>
              <span className="font-mono text-slate-700 break-all">{conflict.localRecordId}</span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Nguồn xác thực</span>
              <span className="font-semibold text-slate-800">
                {getCaptureSourceLabel(conflict.captureSource)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Mốc giờ chấm công</span>
              <span className="font-mono font-semibold text-slate-900 flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-600" />
                {formatDateTime(conflict.punchTimestamp)}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-rose-50/70 rounded-xl p-4 border border-rose-200 space-y-2">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
            <span>Chi tiết lỗi đồng bộ</span>
          </h4>
          <div className="font-semibold text-rose-900">{getDlqFailureCodeLabel(conflict.failureCode)}</div>
          <p className="text-rose-800 leading-relaxed">
            {conflict.failureDetail || 'Không có mô tả chi tiết từ máy chủ.'}
          </p>
        </div>

        {conflict.status !== 'OPEN' && (
          <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-2">
            <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-600" />
              <span>Kết quả giải tỏa</span>
            </h4>
            <div className="flex justify-between text-2xs text-slate-600">
              <span>Người xử lý: #{conflict.resolvedBy ?? '—'}</span>
              <span className="font-mono">{formatDateTime(conflict.resolvedAt)}</span>
            </div>
            {conflict.resolutionNote && (
              <p className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-800 italic">
                &ldquo;{conflict.resolutionNote}&rdquo;
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

export const DlqConflictDetailDrawer = DlqConflictDetailModal
