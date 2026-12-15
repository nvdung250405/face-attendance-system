import React from 'react'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import { Badge, Button, Checkbox, EmptyState, TableSkeleton, PaginationBar } from '@/components/ui'
import { getWithdrawalStatusLabel } from '@/constants/domainLabels'
import { formatDateTime } from '@/utils/date'
import type { DpoConsentWithdrawalItem } from '@/types'

interface DpoConsentWithdrawalsTableProps {
  dpoWithdrawals: DpoConsentWithdrawalItem[]
  isWithdrawalsLoading: boolean
  pendingOnly?: boolean
  onChangePendingOnly?: (pendingOnly: boolean) => void
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onRefresh?: () => void
}

export const DpoConsentWithdrawalsTable: React.FC<DpoConsentWithdrawalsTableProps> = ({
  dpoWithdrawals,
  isWithdrawalsLoading,
  pendingOnly = false,
  onChangePendingOnly,
  page = 0,
  pageSize = 20,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  const effectiveTotal = totalElements ?? dpoWithdrawals.length
  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(effectiveTotal / pageSize))
  return (
    <div className="space-y-4">
      {onChangePendingOnly && (
        <div
          data-testid="dpo-withdrawals-filter-form"
          className="card-surface px-4 py-3 flex items-center justify-between gap-4"
        >
          <Checkbox
            id="withdrawals-pending-only"
            data-testid="withdrawals-pending-only-checkbox"
            checked={pendingOnly}
            onChange={(e) => onChangePendingOnly(e.target.checked)}
            label="Chỉ hiển thị đang chờ tiêu hủy"
          />
        </div>
      )}
      <div className="card-surface overflow-hidden">
        <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
          <h2 className="text-sm font-bold text-slate-900">
            Danh sách rút cam kết đồng thuận
          </h2>
          <p className="text-xs text-slate-500">
            Theo dõi yêu cầu rút đồng thuận sinh trắc và hạn chót tiêu hủy 7 ngày theo Nghị định 356/2025/NĐ-CP
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="dpo-consent-withdrawals-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]">
                  Mã NV
                </th>
                <th scope="col" className="py-3 px-4">Họ và tên</th>
                <th scope="col" className="py-3 px-4">Thời điểm rút</th>
                <th scope="col" className="py-3 px-4">Hạn tiêu hủy sinh trắc (7 ngày)</th>
                <th scope="col" className="py-3 px-4">Lý do rút đồng thuận</th>
                <th scope="col" className="py-3 px-4">Trạng thái</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isWithdrawalsLoading ? (
                <TableSkeleton columns={6} rows={5} ariaLabel="Đang nạp danh sách rút cam kết..." />
              ) : dpoWithdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6">
                    <EmptyState
                      dataTestId="withdrawals-empty-state"
                      title="Chưa có yêu cầu rút đồng thuận nào"
                      description="Các yêu cầu rút đồng thuận và hạn tiêu hủy 7 ngày sẽ hiển thị tại đây."
                      action={
                        <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
                          Tải lại dữ liệu
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                dpoWithdrawals.map((item) => {
                  const isCompleted = item.status === 'COMPLETED' || item.status === 'DISPOSED'
                  const isCancelled = item.status === 'CANCELLED'

                  return (
                    <tr
                      key={item.id}
                      data-testid={`dpo-withdrawal-row-${item.id}`}
                      className="hover:bg-slate-50/80 group transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-xs text-text-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap">
                        {item.employeeCode}
                      </td>
                      <td className="py-3 px-4 font-semibold text-xs text-text-primary">
                        <span className="truncate max-w-[200px] block" title={item.fullName}>
                          {item.fullName}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap font-mono">
                        {formatDateTime(item.withdrawnAt)}
                      </td>
                      <td className="py-3 px-4 text-xs font-bold text-amber-700 whitespace-nowrap font-mono">
                        {formatDateTime(item.biometricDisposalDueAt)}
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary max-w-[260px] truncate" title={item.reason || '—'}>
                        {item.reason || <span className="text-text-muted italic">Không nêu lý do</span>}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge
                          variant={isCompleted ? 'success' : isCancelled ? 'neutral' : 'warning'}
                          icon={
                            isCompleted ? (
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                            ) : isCancelled ? (
                              <XCircle className="w-3 h-3 shrink-0" />
                            ) : (
                              <Clock className="w-3 h-3 shrink-0" />
                            )
                          }
                        >
                          {isCompleted
                            ? getWithdrawalStatusLabel('DISPOSED')
                            : isCancelled
                              ? 'Đã hủy'
                              : getWithdrawalStatusLabel('PENDING_DISPOSAL')}
                        </Badge>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang DPO Withdrawals (F-SPEC-04) */}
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
    </div>
  )
}
