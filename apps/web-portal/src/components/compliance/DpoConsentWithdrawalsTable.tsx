import React, { useMemo } from 'react'
import { CheckCircle2, Clock, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  type DataTableColumn,
} from '@/components/ui'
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

  const columns = useMemo<DataTableColumn<DpoConsentWithdrawalItem>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự',
        render: (item) => (
          <EntityCell primary={item.fullName} secondary={item.employeeCode} />
        ),
      },
      {
        key: 'withdrawnAt',
        header: 'Thời điểm rút đồng thuận',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap font-mono',
        render: (item) => formatDateTime(item.withdrawnAt),
      },
      {
        key: 'disposalDueAt',
        header: 'Hạn xóa dữ liệu (7 ngày)',
        cellClassName: 'text-xs font-bold text-amber-700 whitespace-nowrap font-mono',
        render: (item) => formatDateTime(item.biometricDisposalDueAt),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: (item) => {
          const isCompleted = item.status === 'COMPLETED' || item.status === 'DISPOSED'
          const isCancelled = item.status === 'CANCELLED'
          return (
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
          )
        },
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      {onChangePendingOnly && (
        <FilterToolbar data-testid="dpo-withdrawals-filter-form" className="py-3">
          <Checkbox
            id="withdrawals-pending-only"
            data-testid="withdrawals-pending-only-checkbox"
            checked={pendingOnly}
            onChange={(e) => onChangePendingOnly(e.target.checked)}
            label="Chỉ mục đang chờ xóa"
          />
        </FilterToolbar>
      )}

      <DataTable
        columns={columns}
        data={dpoWithdrawals}
        rowKey={(item) => item.id}
        rowTestId={(item) => `dpo-withdrawal-row-${item.id}`}
        tableTestId="dpo-consent-withdrawals-table"
        isLoading={isWithdrawalsLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp danh sách rút cam kết..."
        headerSlot={
          <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
            <h2 className="text-sm font-bold text-slate-900">
              Danh sách rút cam kết đồng thuận
            </h2>
            <p className="text-xs text-slate-500">
              Theo dõi yêu cầu rút đồng thuận sinh trắc và hạn chót tiêu hủy 7 ngày theo Nghị định 356/2025/NĐ-CP
            </p>
          </div>
        }
        emptyState={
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
        }
        pagination={{
          page,
          pageSize,
          totalElements: effectiveTotal,
          totalPages: effectiveTotalPages,
          onPageChange: onPageChange ?? (() => {}),
          onPageSizeChange,
          pageSizeOptions: [10, 20, 50, 100],
          itemLabel: 'yêu cầu',
        }}
      />
    </div>
  )
}
