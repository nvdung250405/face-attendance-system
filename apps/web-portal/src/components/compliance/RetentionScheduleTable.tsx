import React from 'react'
import { CheckCircle2, Clock } from 'lucide-react'
import { Button, EmptyState, TableSkeleton, PaginationBar } from '@/components/ui'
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

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-950 text-xs sm:text-sm leading-relaxed shadow-xs">
        <strong className="font-bold">
          Quy định Tiêu hủy Dữ liệu (Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP):
        </strong>{' '}
        Toàn bộ bản mã vector đặc trưng khuôn mặt của nhân viên nghỉ việc phải được xóa sạch hoàn
        toàn khỏi hệ thống trong thời hạn tối đa 20 ngày theo quy định tại Nghị định 356/2025/NĐ-CP
        kể từ ngày chấm dứt hợp đồng.
      </div>

      <div className="card-surface overflow-hidden">
        <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
          <h2 className="text-sm font-bold text-slate-900">
            Lịch Trình Tiêu Hủy Vector Sinh Trắc Học (20 Ngày)
          </h2>
          <p className="text-xs text-slate-500">
            Theo dõi ngày nghỉ việc, hạn tiêu hủy và số lượng mẫu vector sinh trắc đang tồn tại
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="retention-schedule-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th
                  scope="col"
                  className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
                >
                  Mã NV
                </th>
                <th scope="col" className="py-3 px-4">
                  Họ và Tên
                </th>
                <th scope="col" className="py-3 px-4">
                  Ngày Nghỉ Việc
                </th>
                <th scope="col" className="py-3 px-4">
                  Hạn Tiêu Hủy 20 Ngày
                </th>
                <th scope="col" className="py-3 px-4">
                  Mẫu Sinh Trắc Còn Lại
                </th>
                <th scope="col" className="py-3 px-4">
                  Trạng Thái
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isRetentionLoading ? (
                <TableSkeleton columns={6} rows={5} ariaLabel="Đang nạp lịch trình tiêu hủy..." />
              ) : retentionItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6">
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
                  </td>
                </tr>
              ) : (
                retentionItems.map((item) => {
                  const terminatedDate = item.terminatedDate || item.resignedAt || ''
                  const purgeDueDate = item.purgeDueDate || item.scheduledDestructionDate || ''
                  const pendingCount = item.pendingPurgeTemplatesCount ?? 0
                  const isCompleted = pendingCount === 0 || item.status === 'COMPLETED'

                  return (
                    <tr
                      key={item.userId}
                      data-testid={`retention-row-${item.userId}`}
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
                        {terminatedDate ? formatDateTime(terminatedDate) : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-bold text-amber-700 whitespace-nowrap font-mono">
                        {purgeDueDate ? formatDateTime(purgeDueDate) : '—'}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono font-bold text-slate-900">
                        {pendingCount} mẫu
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`${isCompleted ? 'badge-success' : 'badge-warning'} inline-flex items-center gap-1`}>
                          {isCompleted ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                          ) : (
                            <Clock className="w-3 h-3 shrink-0" />
                          )}
                          <span>{isCompleted ? 'ĐÃ TIÊU HỦY' : 'ĐANG CHỜ TIÊU HỦY'}</span>
                        </span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={effectiveTotal}
          totalPages={effectiveTotalPages}
          onPageChange={onPageChange ?? (() => {})}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 20, 50, 100]}
          itemLabel="bản ghi"
        />
      </div>
    </div>
  )
}
