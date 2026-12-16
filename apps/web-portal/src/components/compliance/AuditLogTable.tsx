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
  SearchableCombobox,
  TableRowActions,
  type DataTableColumn,
  type SearchableComboboxOption,
} from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { AuditLogItem } from '@/types'

interface AuditLogTableProps {
  filterAction: string
  onChangeFilterAction: (val: string) => void
  filterActorId: string
  onChangeFilterActorId: (val: string) => void
  actorOptions: SearchableComboboxOption[]
  filterEntityType: string
  onChangeFilterEntityType: (val: string) => void
  filterEntityId: string
  onChangeFilterEntityId: (val: string) => void
  filterStartDate: string
  onChangeFilterStartDate: (val: string) => void
  filterEndDate: string
  onChangeFilterEndDate: (val: string) => void
  onFilterSubmit: (e: React.FormEvent) => void
  onResetFilter: () => void
  auditLogs: AuditLogItem[]
  isAuditLoading: boolean
  auditTotal: number
  page: number
  pageSize: number
  totalPages: number
  onPageChange: (newPage: number) => void
  onPageSizeChange: (newSize: number) => void
  onSelectLogDetail: (log: AuditLogItem) => void
}

export const AuditLogTable: React.FC<AuditLogTableProps> = ({
  filterAction,
  onChangeFilterAction,
  filterActorId,
  onChangeFilterActorId,
  actorOptions,
  filterEntityType,
  onChangeFilterEntityType,
  filterEntityId,
  onChangeFilterEntityId,
  filterStartDate,
  onChangeFilterStartDate,
  filterEndDate,
  onChangeFilterEndDate,
  onFilterSubmit,
  onResetFilter,
  auditLogs,
  isAuditLoading,
  auditTotal,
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
            log.actorEmail || log.actor || log.actorUsername || 'Hệ thống'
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
        render: (log) => (
          <div className="inline-flex items-center gap-1.5">
            <Badge variant="neutral">{log.action}</Badge>
            {log.isFallbackOverride && (
              <Badge
                variant="warning"
                title="Can thiệp dự phòng kỹ thuật bởi ADMIN"
              >
                Ghi đè dự phòng
              </Badge>
            )}
          </div>
        ),
      },
      {
        key: 'target',
        header: 'Đối tượng',
        cellClassName: 'text-xs font-mono text-text-secondary',
        render: (log) => {
          const target =
            log.targetResource ||
            log.target ||
            log.resource ||
            (log.entityType
              ? `${log.entityType}${log.entityId ? `:${log.entityId}` : ''}`
              : '—')
          return (
            <span className="truncate max-w-[200px] block" title={target}>
              {target}
            </span>
          )
        },
      },
      {
        key: 'summary',
        header: 'Chi tiết tóm tắt',
        cellClassName: 'text-xs text-text-secondary',
        render: (log) => {
          const hasDiff = Boolean(
            log.beforeState || log.afterState || log.oldValues || log.newValues
          )
          if (hasDiff) {
            return <span className="text-slate-700">Có dữ liệu thay đổi</span>
          }
          return (
            <span className="font-mono text-text-muted">
              {log.ipAddress || '—'}
            </span>
          )
        },
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      <form onSubmit={onFilterSubmit} data-testid="audit-filter-form">
        <FilterToolbar className="items-end">
          <div className="w-full sm:w-44">
            <label
              htmlFor="filter-action"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Hành động
            </label>
            <Input
              type="text"
              inputSize="sm"
              id="filter-action"
              data-testid="filter-action-input"
              placeholder="Nhập loại hành động..."
              value={filterAction}
              maxLength={100}
              onChange={(e) => onChangeFilterAction(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-52">
            <label
              htmlFor="filter-actor-id"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Người thực hiện
            </label>
            <SearchableCombobox
              id="filter-actor-id"
              data-testid="filter-actor-id-combobox"
              size="sm"
              value={filterActorId}
              onChange={onChangeFilterActorId}
              options={actorOptions}
              placeholder="Chọn người thực hiện..."
              emptyText="Không tìm thấy nhân sự phù hợp"
              aria-label="Người thực hiện"
            />
          </div>

          <div className="w-full sm:w-40">
            <label
              htmlFor="filter-entity-type"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Loại đối tượng
            </label>
            <Input
              type="text"
              inputSize="sm"
              id="filter-entity-type"
              data-testid="filter-entity-type-input"
              placeholder="Nhập loại đối tượng..."
              value={filterEntityType}
              maxLength={100}
              onChange={(e) => onChangeFilterEntityType(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-36">
            <label
              htmlFor="filter-entity-id"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Mã đối tượng
            </label>
            <Input
              type="text"
              inputSize="sm"
              id="filter-entity-id"
              data-testid="filter-entity-id-input"
              placeholder="Nhập mã..."
              value={filterEntityId}
              maxLength={100}
              onChange={(e) => onChangeFilterEntityId(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-36">
            <label
              htmlFor="filter-start-date"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Từ thời điểm
            </label>
            <Input
              type="date"
              inputSize="sm"
              id="filter-start-date"
              data-testid="filter-start-date-input"
              value={filterStartDate}
              onChange={(e) => onChangeFilterStartDate(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="w-full sm:w-36">
            <label
              htmlFor="filter-end-date"
              className="block text-xs font-semibold text-slate-600 mb-1"
            >
              Đến thời điểm
            </label>
            <Input
              type="date"
              inputSize="sm"
              id="filter-end-date"
              data-testid="filter-end-date-input"
              value={filterEndDate}
              onChange={(e) => onChangeFilterEndDate(e.target.value)}
              className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="audit-search-btn"
              leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
              className="w-auto h-9"
            >
              Tìm kiếm
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="audit-reset-btn"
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
        data={auditLogs}
        rowKey={(log) => log.id}
        rowTestId={(log) => `audit-row-${log.id}`}
        tableTestId="audit-logs-table"
        isLoading={isAuditLoading}
        skeletonRows={8}
        loadingLabel="Đang nạp dữ liệu kiểm toán..."
        emptyState={
          <EmptyState
            dataTestId="audit-logs-empty-state"
            title="Không tìm thấy sự kiện kiểm toán nào"
            description="Không có sự kiện kiểm toán nào phù hợp điều kiện lọc hiện tại."
            action={
              <Button type="button" variant="outline" size="sm" onClick={onResetFilter}>
                Xóa bộ lọc
              </Button>
            }
          />
        }
        renderRowActions={(log) => {
          const hasDiff = Boolean(
            log.beforeState || log.afterState || log.oldValues || log.newValues
          )
          return (
            <TableRowActions
              primaryActions={
                hasDiff
                  ? [
                      {
                        key: 'diff',
                        kind: 'button',
                        label: 'Xem thay đổi',
                        variant: 'ghost',
                        onClick: () => onSelectLogDetail(log),
                        dataTestId: `view-audit-diff-${log.id}`,
                      },
                    ]
                  : []
              }
              statusFallback={<span className="text-xs text-text-muted">—</span>}
            />
          )
        }}
        pagination={{
          page,
          pageSize,
          totalElements: auditTotal,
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
