/**
 * LeaveRecordTable: Bảng danh sách bản ghi Nghỉ phép có lọc và phân trang [UI-08, FR-12].
 * Áp dụng rào chắn No Self-Approval (ADR-0007): vô hiệu hóa nút Hủy nếu record.userId === currentUser.id.
 */

import React from 'react'
import { CalendarOff, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react'
import { Badge, Button, EmptyState, PaginationBar, TableSkeleton } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { getLeaveTypeLabel, type EmployeeItem, type LeaveRecord } from '@/types'

export interface LeaveRecordTableProps {
  records: LeaveRecord[]
  employeesMap: Map<number, EmployeeItem>
  isLoading: boolean
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  onCancelLeave: (record: LeaveRecord) => void
  onCreateNew?: () => void
}

export const LeaveRecordTable: React.FC<LeaveRecordTableProps> = ({
  records,
  employeesMap,
  isLoading,
  page,
  pageSize,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onCancelLeave,
  onCreateNew,
}) => {
  const currentUser = useAuthStore((s) => s.user)

  return (
    <div className="card-surface overflow-hidden" data-testid="leave-record-table-container">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm" data-testid="leave-record-table">
          <thead>
            <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th scope="col" className="py-3 px-4">Nhân Sự</th>
              <th scope="col" className="py-3 px-4">Loại Nghỉ Phép</th>
              <th scope="col" className="py-3 px-4">Từ Ngày</th>
              <th scope="col" className="py-3 px-4">Đến Ngày</th>
              <th scope="col" className="py-3 px-4">Ghi Chú</th>
              <th scope="col" className="py-3 px-4">Trạng Thái</th>
              <th scope="col" className="py-3 px-4 text-right sticky right-0 bg-slate-50/95 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-20">
                Thao Tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isLoading ? (
              <TableSkeleton columns={7} rows={5} hasActionColumn ariaLabel="Đang tải danh sách nghỉ phép..." />
            ) : records.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10">
                  <EmptyState
                    icon={<CalendarOff className="w-6 h-6" />}
                    title="Chưa có bản ghi nghỉ phép nào"
                    description="Ghi nhận lịch nghỉ phép cho nhân viên để tự động đánh dấu trạng thái ON_LEAVE trên bảng công."
                    action={
                      onCreateNew ? (
                        <Button type="button" variant="primary" size="sm" onClick={onCreateNew}>
                          Ghi nhận nghỉ phép
                        </Button>
                      ) : undefined
                    }
                  />
                </td>
              </tr>
            ) : (
              records.map((rec) => {
                const emp = employeesMap.get(rec.userId)
                const isSelf = currentUser?.id !== undefined && rec.userId === currentUser.id
                const isCancelled = rec.status === 'CANCELLED'

                return (
                  <tr
                    key={rec.id}
                    data-testid={`leave-row-${rec.id}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div>
                        <span className="font-semibold text-xs text-slate-900 block">
                          {emp?.fullName || `Nhân sự #${rec.userId}`}
                        </span>
                        <span className="text-2xs font-mono text-indigo-600">
                          {emp?.employeeCode || `ID: ${rec.userId}`}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium text-slate-800">
                      {getLeaveTypeLabel(rec.leaveType)}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {rec.startDate}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {rec.endDate}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600 max-w-[220px] truncate" title={rec.note || ''}>
                      {rec.note || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge
                        variant={isCancelled ? 'neutral' : 'success'}
                        icon={
                          isCancelled ? (
                            <XCircle className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          )
                        }
                      >
                        {isCancelled ? 'Đã hủy' : 'Đang hiệu lực'}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4 text-right sticky right-0 bg-white shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-10 whitespace-nowrap">
                      {!isCancelled && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onCancelLeave(rec)}
                          disabled={isSelf}
                          data-testid={`cancel-leave-btn-${rec.id}`}
                          title={
                            isSelf
                              ? 'Không thể tự hủy nghỉ phép của chính mình'
                              : 'Hủy bản ghi nghỉ phép'
                          }
                          leftIcon={
                            isSelf ? (
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            )
                          }
                          className="border-rose-200 text-rose-700 hover:bg-rose-50"
                        >
                          Hủy phép
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      {!isLoading && totalElements > 0 && (
        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 20, 50]}
          itemLabel="bản ghi nghỉ phép"
        />
      )}
    </div>
  )
}
