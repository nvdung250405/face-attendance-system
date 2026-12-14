/**
 * DpoComplianceAuditLogTable: Lát cắt Nhật ký Kiểm toán Tuân thủ Chỉ đọc dành cho DPO
 * (GET /api/v1/dpo/audit-logs) [UI-13, FR-21].
 */

import React from 'react'
import { Search, RotateCcw, Eye, ShieldCheck } from 'lucide-react'
import { Button, EmptyState, Input, TableSkeleton, PaginationBar } from '@/components/ui'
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
  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 text-indigo-900 text-xs flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
        <span>
          Nhật ký kiểm toán tuân thủ dành cho Cán bộ bảo vệ dữ liệu:
          chỉ hiển thị các sự kiện liên quan đến bảo vệ dữ liệu cá nhân, chấp thuận, yêu cầu dữ liệu và tiêu hủy sinh trắc.
        </span>
      </div>

      {/* Bộ lọc */}
      <form
        onSubmit={onFilterSubmit}
        data-testid="dpo-audit-filter-form"
        className="card-surface p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end"
      >
        <div>
          <label
            htmlFor="dpo-filter-action"
            className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
          >
            Hành động
          </label>
          <Input
            type="text"
            inputSize="sm"
            id="dpo-filter-action"
            data-testid="dpo-filter-action-input"
            placeholder="VD: CONSENT_WITHDRAWN..."
            value={filterAction}
            maxLength={100}
            onChange={(e) => onChangeFilterAction(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label
            htmlFor="dpo-filter-from"
            className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
          >
            Từ ngày
          </label>
          <Input
            type="date"
            inputSize="sm"
            id="dpo-filter-from"
            data-testid="dpo-filter-from-input"
            value={filterFrom}
            onChange={(e) => onChangeFilterFrom(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div>
          <label
            htmlFor="dpo-filter-to"
            className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
          >
            Đến ngày
          </label>
          <Input
            type="date"
            inputSize="sm"
            id="dpo-filter-to"
            data-testid="dpo-filter-to-input"
            value={filterTo}
            onChange={(e) => onChangeFilterTo(e.target.value)}
            className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
          />
        </div>

        <div className="flex gap-2">
          <Button
            type="submit"
            variant="primary"
            size="sm"
            data-testid="dpo-audit-search-btn"
            leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
            className="flex-1"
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
          >
            Đặt lại
          </Button>
        </div>
      </form>

      {/* Bảng */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="dpo-audit-logs-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95">
                  Mã #
                </th>
                <th scope="col" className="py-3 px-4">
                  Thời Điểm
                </th>
                <th scope="col" className="py-3 px-4">
                  Hành Động
                </th>
                <th scope="col" className="py-3 px-4">
                  Tác Nhân
                </th>
                <th scope="col" className="py-3 px-4">
                  Đối Tượng
                </th>
                <th scope="col" className="py-3 px-4">
                  Địa Chỉ IP
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Chi Tiết
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton columns={7} rows={6} ariaLabel="Đang nạp nhật ký kiểm toán DPO..." />
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6">
                    <EmptyState
                      dataTestId="dpo-audit-logs-empty-state"
                      title="Không có sự kiện kiểm toán tuân thủ nào"
                      description="Không tìm thấy sự kiện kiểm toán tuân thủ nào phù hợp điều kiện lọc."
                      action={
                        <Button type="button" variant="outline" size="sm" onClick={onResetFilter}>
                          Đặt lại bộ lọc
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    data-testid={`dpo-audit-row-${log.id}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-semibold text-xs text-text-secondary sticky left-0 z-10 bg-white whitespace-nowrap">
                      #{log.id}
                    </td>
                    <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap">
                      {formatDateTime(log.createdAt || log.timestamp)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-text-primary font-medium">
                      {log.actorEmail || (log.actorId != null ? `User #${log.actorId}` : 'Hệ thống')}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-text-secondary">
                      {log.entityType}
                      {log.entityId ? `:${log.entityId}` : ''}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-text-muted">
                      {log.ipAddress || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {log.beforeState || log.afterState ? (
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

        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={totalElements}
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
