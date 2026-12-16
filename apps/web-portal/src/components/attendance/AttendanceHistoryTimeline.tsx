/**
 * AttendanceHistoryTimeline: Chuỗi lịch sử chỉnh sửa bất biến của một bản ghi chấm công
 * (GET /api/v1/admin/attendance/{id}/history) [UI-03, FR-16].
 */

import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, ShieldCheck, ArrowRight, AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { formatDateTime } from '@/utils/date'
import { AttendanceStatusBadge } from './AttendanceStatusBadge'
import type { AttendanceModificationHistory } from '@/types'

export interface AttendanceHistoryTimelineProps {
  attendanceLogId: number | null
  enabled?: boolean
  onLoadHistory?: (attendanceLogId: number) => Promise<AttendanceModificationHistory[]>
}

export const AttendanceHistoryTimeline: React.FC<AttendanceHistoryTimelineProps> = ({
  attendanceLogId,
  enabled = true,
  onLoadHistory,
}) => {
  const historyQuery = useQuery({
    queryKey: ['attendance', 'history', attendanceLogId] as const,
    queryFn: () =>
      onLoadHistory ? onLoadHistory(attendanceLogId as number) : Promise.resolve([]),
    enabled: Boolean(onLoadHistory) && enabled && attendanceLogId !== null && attendanceLogId > 0,
  })

  if (historyQuery.isLoading) {
    return (
      <div
        data-testid="attendance-history-loading"
        className="space-y-2 p-3 bg-white rounded-lg border border-slate-200"
      >
        <div className="h-3 w-2/3 bg-slate-200 rounded animate-pulse" />
        <div className="h-3 w-1/2 bg-slate-100 rounded animate-pulse" />
      </div>
    )
  }

  if (historyQuery.isError) {
    const err = normalizeApiError(historyQuery.error)
    return (
      <div
        role="alert"
        data-testid="attendance-history-error"
        className="flex items-center justify-between gap-2 p-3 bg-rose-50 rounded-lg border border-rose-200 text-rose-700 text-xs"
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{err.message}</span>
        </div>
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => void historyQuery.refetch()}
          className="h-auto min-h-0 p-0 text-xs font-semibold text-rose-700 hover:text-rose-900 shrink-0"
        >
          Thử lại
        </Button>
      </div>
    )
  }

  const items = historyQuery.data ?? []

  if (items.length === 0) {
    return (
      <div
        data-testid="attendance-history-empty"
        className="flex items-center gap-2 p-3 bg-white rounded-lg border border-slate-200 text-slate-600 text-xs"
      >
        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
        <span>Bản ghi nguyên bản từ trạm chấm công. Chưa qua điều chỉnh thủ công nào.</span>
      </div>
    )
  }

  return (
    <ol
      data-testid="attendance-history-timeline"
      className="relative space-y-3 pl-4 border-l-2 border-indigo-200 ml-1.5"
    >
      {items.map((item) => (
        <li
          key={item.id}
          data-testid={`attendance-history-item-${item.id}`}
          className="relative bg-white rounded-lg border border-slate-200 p-3 text-xs space-y-2"
        >
          <span
            className="absolute -left-[21px] top-3.5 w-2.5 h-2.5 rounded-full bg-indigo-500 ring-2 ring-white"
            aria-hidden="true"
          />

          <div className="flex items-center justify-between gap-2 text-2xs">
            <span className="inline-flex items-center gap-1 font-semibold text-indigo-900">
              <History className="w-3 h-3 text-indigo-600 shrink-0" />
              <span>Người sửa: #{item.modifiedBy}</span>
            </span>
            <span className="font-mono text-slate-500">{formatDateTime(item.modifiedAt)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-2xs">
            {item.originalStatus ? (
              <AttendanceStatusBadge status={item.originalStatus} size="sm" />
            ) : (
              <span className="text-slate-600 italic">Tạo mới</span>
            )}
            <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />
            <AttendanceStatusBadge status={item.updatedStatus} size="sm" />
          </div>

          <div className="text-2xs font-mono text-slate-600 bg-slate-50 rounded px-2 py-1 border border-slate-100">
            {item.originalTimestamp ? formatDateTime(item.originalTimestamp) : '—'}{' '}
            <span className="text-slate-600">→</span> {formatDateTime(item.updatedTimestamp)}
          </div>

          <p className="text-xs text-slate-800 italic bg-indigo-50/40 px-2.5 py-1.5 rounded border border-indigo-100">
            &ldquo;{item.reason}&rdquo;
          </p>
        </li>
      ))}
    </ol>
  )
}
