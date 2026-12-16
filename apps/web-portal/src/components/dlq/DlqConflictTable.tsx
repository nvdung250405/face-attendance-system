/**
 * DlqConflictTable: Bảng danh sách xung đột đồng bộ ngoại tuyến (DLQ) [UI-10, FR-04].
 * Thực thi ADR-0007 No Self-Approval (conflict.userId === currentUser.id).
 */

import React, { useMemo } from 'react'
import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react'
import {
  Badge,
  DataTable,
  EmptyState,
  EntityCell,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import {
  getConflictStatusLabel,
  getConflictStatusMeta,
  getDlqFailureCodeLabel,
} from '@/constants/domainLabels'
import { useAuthStore } from '@/store/authStore'
import { formatDateTime } from '@/utils/date'
import type { ConflictStatus, OfflineSyncConflict } from '@/types'

const STATUS_BADGE_STYLE: Record<
  ConflictStatus,
  {
    variant: 'warning' | 'success' | 'neutral'
    icon: React.ComponentType<{ className?: string }>
  }
> = {
  OPEN: { variant: 'warning', icon: Clock },
  RESOLVED_MANUAL: { variant: 'success', icon: CheckCircle2 },
  DISMISSED: { variant: 'neutral', icon: XCircle },
}

export interface DlqConflictTableProps {
  conflicts: OfflineSyncConflict[]
  isLoading: boolean
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  onSelectDetail: (conflict: OfflineSyncConflict) => void
  onResolve: (conflict: OfflineSyncConflict) => void
}

export const DlqConflictTable: React.FC<DlqConflictTableProps> = ({
  conflicts,
  isLoading,
  page,
  pageSize,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onSelectDetail,
  onResolve,
}) => {
  const currentUser = useAuthStore((s) => s.user)

  const columns = useMemo<DataTableColumn<OfflineSyncConflict>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự / Mã lỗi',
        render: (conflict) => (
          <EntityCell
            primary={conflict.fullName || `Nhân sự #${conflict.userId}`}
            secondary={`#${conflict.id} • ${conflict.employeeCode || `ID: ${conflict.userId}`}`}
            onClick={() => onSelectDetail(conflict)}
            linkTestId={`dlq-id-link-${conflict.id}`}
            ariaLabel={`Xem chi tiết xung đột #${conflict.id}`}
          />
        ),
      },
      {
        key: 'timeAndKiosk',
        header: 'Thời gian & Trạm',
        render: (conflict) => (
          <div className="text-xs whitespace-nowrap">
            <div className="font-mono text-slate-700 font-medium">
              {formatDateTime(conflict.punchTimestamp)}
            </div>
            <div className="text-2xs font-mono text-slate-500 mt-0.5">{conflict.kioskId}</div>
          </div>
        ),
      },
      {
        key: 'failureCode',
        header: 'Nguyên nhân lỗi',
        render: (conflict) => (
          <span className="inline-flex items-center gap-1 font-mono font-semibold text-xs text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>{getDlqFailureCodeLabel(conflict.failureCode)}</span>
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (conflict) => {
          const statusStyle = STATUS_BADGE_STYLE[conflict.status] || {
            variant: 'neutral' as const,
            icon: Clock,
          }
          const statusLabel =
            getConflictStatusMeta(conflict.status)?.label ||
            getConflictStatusLabel(conflict.status)
          const StatusIcon = statusStyle.icon
          return (
            <Badge variant={statusStyle.variant} icon={<StatusIcon className="w-3 h-3 shrink-0" />}>
              {statusLabel}
            </Badge>
          )
        },
      },
    ],
    [onSelectDetail]
  )

  return (
    <DataTable
      containerTestId="dlq-conflict-table-container"
      tableTestId="dlq-conflict-table"
      columns={columns}
      data={conflicts}
      rowKey={(conflict) => conflict.id}
      rowTestId={(conflict) => `dlq-row-${conflict.id}`}
      onRowClick={onSelectDetail}
      isLoading={isLoading}
      loadingLabel="Đang tải danh sách xung đột ngoại tuyến..."
      emptyState={
        <EmptyState
          icon={<CheckCircle2 className="w-6 h-6" />}
          title="Không có xung đột đồng bộ ngoại tuyến nào"
          description="Mọi bản ghi ngoại tuyến từ trạm chấm công đã được đồng bộ hoặc xử lý."
        />
      }
      renderRowActions={(conflict) => {
        const isSelf = currentUser?.id !== undefined && conflict.userId === currentUser.id
        const isOpen = conflict.status === 'OPEN'
        if (!isOpen) return null

        if (isSelf) {
          return (
            <span
              data-testid={`dlq-self-badge-${conflict.id}`}
              title="Không thể tự giải tỏa xung đột của chính mình"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-2xs font-semibold"
            >
              <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Của bạn</span>
            </span>
          )
        }

        return (
          <TableRowActions
            primaryActions={[
              {
                key: 'resolve',
                kind: 'button',
                label: 'Xử lý',
                variant: 'primary',
                dataTestId: `resolve-dlq-btn-${conflict.id}`,
                onClick: () => onResolve(conflict),
              },
            ]}
          />
        )
      }}
      pagination={
        !isLoading && totalElements > 0
          ? {
              page,
              pageSize,
              totalElements,
              totalPages,
              onPageChange,
              onPageSizeChange,
              pageSizeOptions: [10, 20, 50],
              itemLabel: 'xung đột',
            }
          : undefined
      }
    />
  )
}
