import React, { useMemo } from 'react'
import { CheckCircle2, Clock } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  type DataTableColumn,
} from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { RetentionScheduleItem } from '@/types'

interface RetentionScheduleTableProps {
  retentionItems: RetentionScheduleItem[]
  isRetentionLoading: boolean
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onRefresh?: () => void
}

export const RetentionScheduleTable: React.FC<RetentionScheduleTableProps> = ({
  retentionItems,
  isRetentionLoading,
  page = 0,
  pageSize = 20,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  const effectiveTotal = totalElements ?? retentionItems.length
  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(effectiveTotal / pageSize))

  const columns = useMemo<DataTableColumn<RetentionScheduleItem>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự',
        render: (item) => {
          const pendingCount = item.pendingPurgeTemplatesCount ?? 0
          return (
            <EntityCell
              primary={item.fullName}
              secondary={`${item.employeeCode} • ${pendingCount} mẫu`}
            />
          )
        },
      },
      {
        key: 'terminatedDate',
        header: 'Ngày nghỉ việc',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap font-mono',
        render: (item) => {
          const terminatedDate = item.terminatedDate || item.resignedAt || ''
          return terminatedDate ? formatDateTime(terminatedDate) : '—'
        },
      },
      {
        key: 'purgeDueDate',
        header: 'Hạn xóa sinh trắc học (20 ngày)',
        cellClassName: 'text-xs font-bold text-amber-700 whitespace-nowrap font-mono',
        render: (item) => {
          const purgeDueDate = item.purgeDueDate || item.scheduledDestructionDate || ''
          return purgeDueDate ? formatDateTime(purgeDueDate) : '—'
        },
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: (item) => {
          const pendingCount = item.pendingPurgeTemplatesCount ?? 0
          const isCompleted = pendingCount === 0 || item.status === 'COMPLETED'
          return (
            <Badge
              variant={isCompleted ? 'success' : 'warning'}
              icon={
                isCompleted ? (
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                ) : (
                  <Clock className="w-3 h-3 shrink-0" />
                )
              }
            >
              {isCompleted ? 'Đã xóa dữ liệu' : 'Đang chờ xóa'}
            </Badge>
          )
        },
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <DataTable
        columns={columns}
        data={retentionItems}
        rowKey={(item) => item.userId}
        rowTestId={(item) => `retention-row-${item.userId}`}
        tableTestId="retention-schedule-table"
        isLoading={isRetentionLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp lịch trình tiêu hủy..."
        headerSlot={
          <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
            <h2 className="text-sm font-bold text-slate-900">
              Lịch trình tiêu hủy vector sinh trắc học (20 ngày)
            </h2>
            <p className="text-xs text-slate-500">
              Theo dõi ngày nghỉ việc, hạn tiêu hủy và số lượng mẫu vector sinh trắc đang tồn tại
            </p>
          </div>
        }
        emptyState={
          <EmptyState
            dataTestId="retention-empty-state"
            title="Hiện không có dữ liệu sinh trắc nào đang trong lịch tiêu hủy"
            description="Lịch trình tiêu hủy vector sinh trắc 20 ngày sau nghỉ việc sẽ hiển thị tại đây."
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
          itemLabel: 'bản ghi',
        }}
      />
    </div>
  )
}
