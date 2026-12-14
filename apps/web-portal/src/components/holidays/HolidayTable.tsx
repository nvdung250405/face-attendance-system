/**
 * HolidayTable: Bảng danh sách Ngày nghỉ lễ toàn công ty / theo Cơ sở [UI-08, FR-12].
 */

import React from 'react'
import { Calendar, CheckCircle2, Edit2, Trash2, XCircle } from 'lucide-react'
import { Badge, Button, EmptyState, TableSkeleton } from '@/components/ui'
import type { Holiday, SiteItem } from '@/types'

export interface HolidayTableProps {
  holidays: Holiday[]
  sitesMap: Map<number, SiteItem>
  isLoading: boolean
  deletingId?: number | null
  onEdit: (holiday: Holiday) => void
  onDelete: (holiday: Holiday) => void
  onCreateNew?: () => void
}

export const HolidayTable: React.FC<HolidayTableProps> = ({
  holidays,
  sitesMap,
  isLoading,
  deletingId,
  onEdit,
  onDelete,
  onCreateNew,
}) => {
  return (
    <div className="card-surface overflow-hidden" data-testid="holiday-table-container">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm" data-testid="holiday-table">
          <thead>
            <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th scope="col" className="py-3 px-4">Ngày Nghỉ Lễ</th>
              <th scope="col" className="py-3 px-4">Tên Ngày Lễ</th>
              <th scope="col" className="py-3 px-4">Phạm Vi Áp Dụng</th>
              <th scope="col" className="py-3 px-4">Trạng Thái</th>
              <th scope="col" className="py-3 px-4 text-right sticky right-0 bg-slate-50/95 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-20">
                Thao Tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isLoading ? (
              <TableSkeleton columns={5} rows={5} hasActionColumn ariaLabel="Đang tải ngày nghỉ lễ..." />
            ) : holidays.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10">
                  <EmptyState
                    icon={<Calendar className="w-6 h-6" />}
                    title="Chưa có ngày nghỉ lễ nào"
                    description="Thiết lập ngày nghỉ lễ theo năm hoặc theo từng cơ sở để tính công chính xác."
                    action={
                      onCreateNew ? (
                        <Button type="button" variant="primary" size="sm" onClick={onCreateNew}>
                          Thêm ngày lễ
                        </Button>
                      ) : undefined
                    }
                  />
                </td>
              </tr>
            ) : (
              holidays.map((holiday) => {
                const site = holiday.siteId != null ? sitesMap.get(holiday.siteId) : undefined
                const isDeleting = deletingId === holiday.id
                return (
                  <tr
                    key={holiday.id}
                    data-testid={`holiday-row-${holiday.id}`}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-mono font-bold text-xs text-indigo-700 whitespace-nowrap">
                      {holiday.holidayDate}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold text-slate-900">
                      {holiday.name}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">
                      {holiday.siteId == null ? (
                        <Badge variant="info" className="text-2xs">
                          Toàn công ty
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="text-2xs">
                          {site ? `${site.siteName} (${site.siteCode})` : `Cơ sở #${holiday.siteId}`}
                        </Badge>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge
                        variant={holiday.isActive ? 'success' : 'neutral'}
                        icon={
                          holiday.isActive ? (
                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <XCircle className="w-3 h-3" aria-hidden="true" />
                          )
                        }
                      >
                        {holiday.isActive ? 'Đang áp dụng' : 'Ngưng áp dụng'}
                      </Badge>
                    </td>
                    <td className="py-3.5 px-4 text-right sticky right-0 bg-white shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-10 whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => onEdit(holiday)}
                          disabled={isDeleting}
                          data-testid={`edit-holiday-btn-${holiday.id}`}
                          title="Chỉnh sửa ngày lễ"
                          aria-label="Chỉnh sửa ngày lễ"
                        >
                          <Edit2 className="w-3.5 h-3.5 shrink-0" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => onDelete(holiday)}
                          disabled={isDeleting}
                          data-testid={`delete-holiday-btn-${holiday.id}`}
                          title="Xóa ngày lễ"
                          aria-label="Xóa ngày lễ"
                          className="text-slate-500 hover:text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
