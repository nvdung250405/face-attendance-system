import React, { useMemo, useState } from 'react'
import { CalendarCheck, WifiOff } from 'lucide-react'
import {
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  type DataTableColumn,
} from '@/components/ui'
import { formatDate, formatTime } from '@/utils/date'
import { CalendarDayStatusBadge } from './CalendarDayStatusBadge'
import { AttendanceDayDetailModal } from './AttendanceDayDetailDrawer'
import { getCaptureSourceLabel, getPunchTypeLabel } from '@/constants/domainLabels'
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
  onRowClick?: (log: AttendanceLog) => void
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
  onRowClick,
}) => {
  const [selectedLog, setSelectedLog] = useState<AttendanceLog | null>(null)

  const handleOpenDetail = (log: AttendanceLog) => {
    if (onRowClick) {
      onRowClick(log)
      return
    }
    setSelectedLog(log)
  }

  const columns = useMemo<DataTableColumn<AttendanceLog>[]>(
    () => [
      {
        key: 'workDate',
        header: 'Ngày công',
        headerClassName:
          'sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]',
        cellClassName:
          'font-mono text-xs whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]',
        render: (log) => formatDate(log.workDate),
      },
      {
        key: 'shift',
        header: 'Ca làm việc',
        cellClassName: 'whitespace-nowrap',
        render: (log) => (
          <EntityCell
            primary={getPunchTypeLabel(log.punchType)}
            secondary={`${getCaptureSourceLabel(log.captureSource)}${
              log.kioskId ? ` • ${log.kioskId}` : ''
            }`}
            badge={
              log.isOfflineSync ? (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-2xs text-slate-600">
                  <WifiOff className="w-3 h-3" />
                  Ngoại tuyến
                </span>
              ) : undefined
            }
            onClick={() => handleOpenDetail(log)}
            ariaLabel={`Xem chi tiết ngày ${formatDate(log.workDate)}`}
          />
        ),
      },
      {
        key: 'checkIn',
        header: 'Giờ vào',
        cellClassName: 'font-mono font-semibold text-xs whitespace-nowrap',
        render: (log) =>
          log.punchType === 'CHECK_IN' ? formatTime(log.punchTimestamp) : '—',
      },
      {
        key: 'checkOut',
        header: 'Giờ ra',
        cellClassName: 'font-mono font-semibold text-xs whitespace-nowrap',
        render: (log) =>
          log.punchType === 'CHECK_OUT' ? formatTime(log.punchTimestamp) : '—',
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: (log) => (
          <CalendarDayStatusBadge
            status={log.status}
            lateMinutes={log.lateMinutes}
            overtimeMinutes={log.overtimeMinutes}
            size="sm"
          />
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onRowClick]
  )

  const headerSlot = (
    <>
      <div className="p-4 sm:p-5 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-text-primary">
            Nhật ký lượt chấm công tháng {currentMonth}/{currentYear}
          </h3>
          <p className="text-xs text-text-secondary">
            Danh sách lượt chấm công vào/ra từ {fromDate} đến {toDate} ({logsTotalElements} lượt)
          </p>
        </div>
      </div>

      {logsError && (
        <div
          role="alert"
          className="p-4 bg-rose-50 border-b border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2"
        >
          <span>{logsError}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onFetchMonthLogs(logsPage)}
          >
            Thử lại
          </Button>
        </div>
      )}
    </>
  )

  return (
    <>
      <DataTable<AttendanceLog>
        columns={columns}
        data={logs}
        rowKey={(log) => log.id}
        isLoading={isLoadingLogs}
        skeletonRows={4}
        loadingLabel="Đang tải lượt chấm công..."
        emptyState={
          <EmptyState
            icon={<CalendarCheck className="w-6 h-6" />}
            title={`Chưa có lượt chấm công nào được ghi nhận trong tháng ${currentMonth}/${currentYear}.`}
          />
        }
        onRowClick={handleOpenDetail}
        headerSlot={headerSlot}
        tableTestId="my-attendance-logs-table"
        pagination={{
          page: logsPage,
          pageSize: logsPageSize,
          totalElements: logsTotalElements,
          totalPages: logsTotalPages,
          onPageChange: onFetchMonthLogs,
          itemLabel: 'lượt',
        }}
      />

      {!onRowClick && (
        <AttendanceDayDetailModal
          isOpen={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          record={
            selectedLog
              ? {
                  workDate: selectedLog.workDate,
                  date: selectedLog.workDate,
                  status: selectedLog.status,
                  dayStatus: selectedLog.status,
                  checkInAt:
                    selectedLog.punchType === 'CHECK_IN'
                      ? selectedLog.punchTimestamp
                      : undefined,
                  checkOutAt:
                    selectedLog.punchType === 'CHECK_OUT'
                      ? selectedLog.punchTimestamp
                      : undefined,
                  lateMinutes: selectedLog.lateMinutes,
                  overtimeMinutes: selectedLog.overtimeMinutes,
                  kioskId: selectedLog.kioskId ?? undefined,
                  verificationMethod: selectedLog.captureSource,
                }
              : null
          }
          dayLogs={selectedLog ? [selectedLog] : []}
        />
      )}
    </>
  )
}
