import React from 'react'
import { Search, RotateCcw, Eye } from 'lucide-react'
import {
  Button,
  EmptyState,
  Input,
  TableSkeleton,
  PaginationBar,
  SearchableCombobox,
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
  return (
    <div className="space-y-4">
      {/* Bộ lọc tra cứu đa tiêu chí */}
      <form
        onSubmit={onFilterSubmit}
        data-testid="audit-filter-form"
        className="card-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
      >
        <div>
          <label htmlFor="filter-action" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Hành động
          </label>
          <Input
            type="text"
            inputSize="sm"
            id="filter-action"
            data-testid="filter-action-input"
            placeholder="VD: KIOSK_REGISTERED..."
            value={filterAction}
            maxLength={100}
            onChange={(e) => onChangeFilterAction(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label htmlFor="filter-actor-id" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Người thực hiện
          </label>
          <SearchableCombobox
            id="filter-actor-id"
            data-testid="filter-actor-id-combobox"
            value={filterActorId}
            onChange={onChangeFilterActorId}
            options={actorOptions}
            placeholder="Chọn người thực hiện..."
            emptyText="Không tìm thấy nhân sự phù hợp"
            aria-label="Người thực hiện"
          />
        </div>

        <div>
          <label htmlFor="filter-entity-type" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Loại tài nguyên
          </label>
          <Input
            type="text"
            inputSize="sm"
            id="filter-entity-type"
            data-testid="filter-entity-type-input"
            placeholder="VD: USER, KIOSK..."
            value={filterEntityType}
            maxLength={100}
            onChange={(e) => onChangeFilterEntityType(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label htmlFor="filter-entity-id" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Mã tài nguyên
          </label>
          <Input
            type="text"
            inputSize="sm"
            id="filter-entity-id"
            data-testid="filter-entity-id-input"
            placeholder="VD: 101, KSK-01..."
            value={filterEntityId}
            maxLength={100}
            onChange={(e) => onChangeFilterEntityId(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label htmlFor="filter-start-date" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Từ ngày
          </label>
          <Input
            type="date"
            inputSize="sm"
            id="filter-start-date"
            data-testid="filter-start-date-input"
            value={filterStartDate}
            onChange={(e) => onChangeFilterStartDate(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label htmlFor="filter-end-date" className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Đến ngày
          </label>
          <Input
            type="date"
            inputSize="sm"
            id="filter-end-date"
            data-testid="filter-end-date-input"
            value={filterEndDate}
            onChange={(e) => onChangeFilterEndDate(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div className="flex gap-2">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            data-testid="audit-search-btn"
            leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
            className="flex-1"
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
          >
            Đặt lại
          </Button>
        </div>
      </form>

      {/* Bảng Audit Logs */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="audit-logs-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]">Mã #</th>
                <th scope="col" className="py-3 px-4">Thời Điểm</th>
                <th scope="col" className="py-3 px-4">Hành Động</th>
                <th scope="col" className="py-3 px-4">Người Thực Hiện</th>
                <th scope="col" className="py-3 px-4">Tài Nguyên Tác Động</th>
                <th scope="col" className="py-3 px-4">Địa Chỉ IP</th>
                <th scope="col" className="py-3 px-4 text-right">Chi Tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isAuditLoading ? (
                <TableSkeleton columns={7} rows={8} ariaLabel="Đang nạp dữ liệu kiểm toán..." />
              ) : auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6">
                    <EmptyState
                      dataTestId="audit-logs-empty-state"
                      title="Không tìm thấy sự kiện kiểm toán nào"
                      description="Không có sự kiện kiểm toán nào phù hợp điều kiện lọc hiện tại."
                      action={
                        <Button type="button" variant="outline" size="sm" onClick={onResetFilter}>
                          Đặt lại bộ lọc
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr
                    key={log.id}
                    data-testid={`audit-row-${log.id}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-xs text-text-secondary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap">
                      #{log.id}
                    </td>
                    <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap">
                      {formatDateTime(log.createdAt || log.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                          {log.action}
                        </span>
                        {log.isFallbackOverride && (
                          <span
                            title="Can thiệp dự phòng kỹ thuật bởi ADMIN"
                            className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300"
                          >
                            OVERRIDE
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-text-primary font-medium">
                      <span
                        className="truncate max-w-[200px] block"
                        title={log.actorEmail || log.actor || log.actorUsername || '—'}
                      >
                        {log.actorEmail || log.actor || log.actorUsername || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-text-secondary">
                      <span
                        className="truncate max-w-[200px] block"
                        title={log.targetResource || log.target || log.resource || '—'}
                      >
                        {log.targetResource || log.target || log.resource || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-text-muted">
                      {log.ipAddress || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {(log.beforeState || log.afterState || log.oldValues || log.newValues) ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelectLogDetail(log)}
                          className="h-auto min-h-0 max-sm:min-h-[44px] max-sm:min-w-[44px] inline-flex items-center gap-1 text-xs text-indigo-600 hover:text-indigo-800 font-semibold px-2 py-1 rounded-lg hover:bg-indigo-50 transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Xem diff</span>
                        </Button>
                      ) : (
                        <span className="text-xs text-text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Phân trang Audit Logs */}
        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={auditTotal}
          totalPages={totalPages}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 20, 50, 100]}
          itemLabel="sự kiện"
        />
      </div>
    </div>
  )
}
