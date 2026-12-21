/**
 * LockPayrollModal: Xác nhận Chốt Kỳ Công theo chuẩn SPRUCE 2 bước (DestructiveConfirmDialog)
 * và hiển thị phân rã 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS kèm lối tắt điều hướng [UI-11, FR-17].
 */

import React from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ExternalLink } from 'lucide-react'
import { DestructiveConfirmDialog } from '@/components/ui'
import type { PayrollPeriodResponse, PayrollPeriodUnresolvedItems } from '@/types'

export interface LockPayrollModalProps {
  period: PayrollPeriodResponse | null
  isLocking: boolean
  error?: string | null
  unresolvedItems?: PayrollPeriodUnresolvedItems | null
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

export const LockPayrollModal: React.FC<LockPayrollModalProps> = ({
  period,
  isLocking,
  error = null,
  unresolvedItems = null,
  onConfirm,
  onCancel,
}) => {
  if (!period) return null

  const periodLabel = `Tháng ${String(period.periodMonth).padStart(2, '0')}/${period.periodYear}`

  const effectiveUnresolved: PayrollPeriodUnresolvedItems | null = (() => {
    if (unresolvedItems) return unresolvedItems
    const hasPending =
      (period.pendingExcuses ?? 0) > 0 ||
      (period.incompleteLogs ?? 0) > 0 ||
      (period.openConflicts ?? 0) > 0
    if (!hasPending) return null
    return {
      pendingExcuses: period.pendingExcuses ?? 0,
      incompleteLogs: period.incompleteLogs ?? 0,
      openConflicts: period.openConflicts ?? 0,
    }
  })()

  return (
    <DestructiveConfirmDialog
      isOpen={Boolean(period)}
      onClose={onCancel}
      onConfirm={onConfirm}
      title="Xác Nhận Chốt Kỳ Công"
      description={`Khóa bảng công ${periodLabel} theo quy trình kiểm soát kỳ lương.`}
      severity="warning"
      impactItems={[
        'Bảng chấm công và số liệu kỳ này sẽ chính thức bị đóng băng.',
        'Toàn bộ chức năng duyệt đơn giải trình, phân ca, ngày lễ/nghỉ phép và điều chỉnh công thuộc kỳ này sẽ bị khóa.',
        'Mọi thao tác mở lại kỳ sau này đều yêu cầu vai trò Quản trị viên kèm lý do kiểm toán bắt buộc.',
      ]}
      requireAcknowledgeCheckbox={true}
      acknowledgeLabel={`Tôi xác nhận đã kiểm tra số liệu và đồng ý chốt kỳ công ${periodLabel}.`}
      confirmLabel="Xác Nhận Chốt Kỳ"
      cancelLabel="Hủy"
      isLoading={isLocking}
      error={error}
      dataTestId="lock-payroll-modal"
    >
      {effectiveUnresolved && (
        <div
          role="alert"
          data-testid="payroll-unresolved-items-breakdown"
          className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 text-xs space-y-2"
        >
          <div className="flex items-center gap-2 font-bold text-rose-900">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Còn mục tồn đọng chưa xử lý trong kỳ công:</span>
          </div>
          <ul className="space-y-1.5">
            <li className="flex items-center justify-between bg-white/80 px-2.5 py-1.5 rounded-lg border border-rose-100">
              <span>
                Đơn giải trình chờ duyệt:{' '}
                <strong className="font-mono" data-testid="unresolved-pending-excuses">
                  {effectiveUnresolved.pendingExcuses}
                </strong>
              </span>
              <Link
                to="/admin/excuse-requests"
                data-testid="nav-unresolved-excuses"
                onClick={onCancel}
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-semibold"
              >
                <span>Xử lý ngay</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </li>
            <li className="flex items-center justify-between bg-white/80 px-2.5 py-1.5 rounded-lg border border-rose-100">
              <span>
                Bản ghi công chưa hoàn tất:{' '}
                <strong className="font-mono" data-testid="unresolved-incomplete-logs">
                  {effectiveUnresolved.incompleteLogs}
                </strong>
              </span>
              <Link
                to="/admin/attendance"
                data-testid="nav-unresolved-attendance"
                onClick={onCancel}
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-semibold"
              >
                <span>Kiểm tra công</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </li>
            <li className="flex items-center justify-between bg-white/80 px-2.5 py-1.5 rounded-lg border border-rose-100">
              <span>
                Xung đột đồng bộ ngoại tuyến đang mở:{' '}
                <strong className="font-mono" data-testid="unresolved-open-conflicts">
                  {effectiveUnresolved.openConflicts}
                </strong>
              </span>
              <Link
                to="/admin/offline-sync-conflicts"
                data-testid="nav-unresolved-dlq"
                onClick={onCancel}
                className="inline-flex items-center gap-1 text-indigo-700 hover:underline font-semibold"
              >
                <span>Xử lý xung đột</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </li>
          </ul>
        </div>
      )}
    </DestructiveConfirmDialog>
  )
}
