/**
 * DpoComplianceAuditLogTable: Lát cắt Nhật ký Kiểm toán Tuân thủ Chỉ đọc dành cho DPO
 * (GET /api/v1/dpo/audit-logs) [UI-13, FR-21].
 */

import React, { useMemo } from 'react'
import { Search, RotateCcw } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  Input,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { AuditLogItem } from '@/types'

export interface DpoComplianceAuditLogTableProps {
  filterAction: string
  onChangeFilterAction: (val: string) => void
  filterFrom: string
  onChangeFilterFrom: (val: string) => void
  filterTo: string
  onChangeFilterTo: (val: string) => void
  onFilterSubmit: (e: React.FormEvent) => void
  onResetFilter: () => void
  logs: AuditLogItem[]
  isLoading: boolean
  totalElements: number
  page: number
  pageSize: number
  totalPages: number
  onPageChange: (newPage: number) => void
  onPageSizeChange: (newSize: number) => void
  onSelectLogDetail: (log: AuditLogItem) => void
}

export const DpoComplianceAuditLogTable: React.FC<DpoComplianceAuditLogTableProps> = ({
  filterAction,
  onChangeFilterAction,
  filterFrom,
  onChangeFilterFrom,
  filterTo,
  onChangeFilterTo,
  onFilterSubmit,
  onResetFilter,
  logs,
  isLoading,
  totalElements,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onSelectLogDetail,
}) => {
  const columns = useMemo<DataTableColumn<AuditLogItem>[]>(
    () => [
      {
        key: 'createdAt',
        header: 'Thời điểm',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap font-mono',
        render: (log) => formatDateTime(log.createdAt || log.timestamp),
      },
      {
        key: 'actor',
        header: 'Người thực hiện',
        render: (log) => {
          const actorName =
            log.actorEmail ||
            (log.actorId != null ? `Người dùng #${log.actorId}` : 'Hệ thống')
          const secondaryParts = [`#${log.id}`, log.ipAddress].filter(Boolean)
          return (
            <EntityCell
              primary={actorName}
              secondary={secondaryParts.join(' • ')}
            />
          )
        },
      },
      {
        key: 'action',
        header: 'Hành động',
        cellClassName: 'whitespace-nowrap',
        render: (log) => <Badge variant="neutral">{log.action}</Badge>,
      },
      {
        key: 'target',
        header: 'Đối tượng',
        cellClassName: 'text-xs font-mono text-text-secondary',
        render: (log) =>
          `${log.entityType || '—'}${log.entityId ? `:${log.entityId}` : ''}`,
      },
      {
        key: 'summary',
        header: 'Chi tiết tóm tắt',
        cellClassName: 'text-xs text-text-secondary',
        render: (log) =>
          log.beforeState || log.afterState ? (
            <span className="text-slate-700">Có dữ liệu thay đổi</span>
          ) : (
            <span className="font-mono text-text-muted">{log.ipAddress || '—'}</span>
          ),
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <form onSubmit={onFilterSubmit} data-testid="dpo-audit-filter-form">
        <FilterToolbar className="items-end">
          <div className="w-full sm:w-52">
            <label
              htmlFor="dpo-filter-action"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Hành động
            </label>
            <Input
              type="text"
              inputSize="sm"
              id="dpo-filter-action"
              data-testid="dpo-filter-action-input"
              placeholder="Nhập loại hành động..."
              value={filterAction}
              maxLength={100}
              onChange={(e) => onChangeFilterAction(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-40">
            <label
              htmlFor="dpo-filter-from"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Từ thời điểm
            </label>
            <Input
              type="date"
              inputSize="sm"
              id="dpo-filter-from"
              data-testid="dpo-filter-from-input"
              value={filterFrom}
              onChange={(e) => onChangeFilterFrom(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-40">
            <label
              htmlFor="dpo-filter-to"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Đến thời điểm
            </label>
            <Input
              type="date"
              inputSize="sm"
              id="dpo-filter-to"
              data-testid="dpo-filter-to-input"
              value={filterTo}
              onChange={(e) => onChangeFilterTo(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="dpo-audit-search-btn"
              leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
              className="w-auto h-9"
            >
              Tìm kiếm
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="dpo-audit-reset-btn"
              onClick={onResetFilter}
              leftIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
              className="w-auto h-9"
            >
              Đặt lại
            </Button>
          </div>
        </FilterToolbar>
      </form>

      <DataTable
        columns={columns}
        data={logs}
        rowKey={(log) => log.id}
        rowTestId={(log) => `dpo-audit-row-${log.id}`}
        tableTestId="dpo-audit-logs-table"
        isLoading={isLoading}
        skeletonRows={6}
        loadingLabel="Đang nạp nhật ký kiểm toán DPO..."
        emptyState={
          <EmptyState
            dataTestId="dpo-audit-logs-empty-state"
            title="Không có sự kiện kiểm toán tuân thủ nào"
            description="Không tìm thấy sự kiện kiểm toán tuân thủ nào phù hợp điều kiện lọc."
            action={
              <Button type="button" variant="outline" size="sm" onClick={onResetFilter}>
                Xóa bộ lọc
              </Button>
            }
          />
        }
        renderRowActions={(log) => (
          <TableRowActions
            primaryActions={
              log.beforeState || log.afterState
                ? [
                    {
                      key: 'diff',
                      kind: 'button',
                      label: 'Xem thay đổi',
                      variant: 'ghost',
                      onClick: () => onSelectLogDetail(log),
                    },
                  ]
                : []
            }
            statusFallback={<span className="text-xs text-text-muted">—</span>}
          />
        )}
        pagination={{
          page,
          pageSize,
          totalElements,
          totalPages,
          onPageChange,
          onPageSizeChange,
          pageSizeOptions: [10, 20, 50, 100],
          itemLabel: 'sự kiện',
        }}
      />
    </div>
  )
}
