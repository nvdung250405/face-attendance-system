import React from 'react'
import { WifiOff } from 'lucide-react'
import { Button, PaginationBar, TableSkeleton } from '@/components/ui'
import { formatDate, formatTime } from '@/utils/date'
import { CalendarDayStatusBadge } from './CalendarDayStatusBadge'
import { CAPTURE_SOURCE_LABELS } from './PersonalCalendarHelpers'
import type { AttendanceLog } from '@/types'

export interface PersonalAttendanceLogsTableProps {
  currentMonth: number
  currentYear: number
  fromDate: string
  toDate: string
  logs: AttendanceLog[]
  logsPage: number
  logsPageSize: number
  logsTotalElements: number
  logsTotalPages: number
  isLoadingLogs: boolean
  logsError: string | null
  onFetchMonthLogs: (page: number) => void
}

export const PersonalAttendanceLogsTable: React.FC<PersonalAttendanceLogsTableProps> = ({
  currentMonth,
  currentYear,
  fromDate,
  toDate,
  logs,
  logsPage,
  logsPageSize,
  logsTotalElements,
  logsTotalPages,
  isLoadingLogs,
  logsError,
  onFetchMonthLogs,
}) => {
  return (
    <div className="card-surface overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-text-primary">
            Nhật ký Lượt Chấm Công Tháng {currentMonth}/{currentYear}
          </h3>
          <p className="text-xs text-text-secondary">
            Danh sách lượt quẹt vào/ra từ {fromDate} đến {toDate} ({logsTotalElements} lượt)
          </p>
        </div>
      </div>

      {logsError && (
        <div
          role="alert"
          className="p-4 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2"
        >
          <span>{logsError}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => onFetchMonthLogs(logsPage)}>
            Thử lại
          </Button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="my-attendance-logs-table">
          <thead className="bg-slate-50/95 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-wider">
            <tr>
              <th
                scope="col"
                className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
              >
                Ngày công
              </th>
              <th scope="col" className="py-3 px-4">Giờ ghi nhận</th>
              <th scope="col" className="py-3 px-4">Loại lượt</th>
              <th scope="col" className="py-3 px-4">Trạng thái</th>
              <th scope="col" className="py-3 px-4">Phương thức</th>
              <th scope="col" className="py-3 px-4">Trạm Kiosk</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle text-text-primary">
            {isLoadingLogs ? (
              <TableSkeleton columns={6} rows={4} ariaLabel="Đang tải lượt chấm công..." />
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-xs text-text-secondary">
                  Chưa có lượt chấm công nào được ghi nhận trong tháng {currentMonth}/{currentYear}.
                </td>
              </tr>
            ) : (
              logs.map((log) => (
                <tr key={log.id} className="group hover:bg-slate-50 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]">
                    {formatDate(log.workDate)}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-xs whitespace-nowrap">
                    {formatTime(log.punchTimestamp)}
                  </td>
                  <td className="py-3 px-4 text-xs whitespace-nowrap">
                    {log.punchType === 'CHECK_IN' ? 'Vào ca' : 'Ra ca'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <CalendarDayStatusBadge
                      status={log.status}
                      lateMinutes={log.lateMinutes}
                      overtimeMinutes={log.overtimeMinutes}
                      size="sm"
                    />
                  </td>
                  <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap">
                    <span className="inline-flex items-center gap-1.5">
                      <span>{CAPTURE_SOURCE_LABELS[log.captureSource] || log.captureSource}</span>
                      {log.isOfflineSync && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-2xs text-slate-600">
                          <WifiOff className="w-3 h-3" />
                          Ngoại tuyến
                        </span>
                      )}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-text-secondary whitespace-nowrap">
                    {log.kioskId || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        page={logsPage}
        pageSize={logsPageSize}
        totalElements={logsTotalElements}
        totalPages={logsTotalPages}
        onPageChange={onFetchMonthLogs}
        itemLabel="lượt"
      />
    </div>
  )
}
