import React from 'react'
import { Calendar as CalendarIcon, Loader2, AlertCircle } from 'lucide-react'
import { Button, EmptyState } from '@/components/ui'
import { CalendarDayStatusBadge } from './CalendarDayStatusBadge'
import { WEEKDAYS, formatShortTime, type CalendarCell } from './PersonalCalendarHelpers'
import { getLeaveTypeLabel, type AttendanceCalendarDay } from '@/types'

export interface PersonalCalendarGridProps {
  isLoading: boolean
  calendarError: string | null
  hasCalendarDays: boolean
  currentMonth: number
  currentYear: number
  viewMode: 'grid' | 'agenda'
  calendarDays: CalendarCell[]
  selectedDateStr?: string
  onRefreshAll: () => void
  onSelectDay: (dayItem?: AttendanceCalendarDay, dateStr?: string) => void
}

function renderCellStatus(day?: AttendanceCalendarDay, isWeekend = false) {
  if (!day) {
    if (isWeekend) {
      return <CalendarDayStatusBadge status="REST_DAY" size="sm" />
    }
    return null
  }

  const slug = day.dayStatus.toLowerCase().replace(/_/g, '-')
  return (
    <CalendarDayStatusBadge
      status={day.dayStatus}
      lateMinutes={day.lateMinutes}
      overtimeMinutes={day.overtimeMinutes}
      shortLate
      size="sm"
      data-testid={`cell-status-${slug}`}
    />
  )
}

export const PersonalCalendarGrid: React.FC<PersonalCalendarGridProps> = ({
  isLoading,
  calendarError,
  hasCalendarDays,
  currentMonth,
  currentYear,
  viewMode,
  calendarDays,
  selectedDateStr,
  onRefreshAll,
  onSelectDay,
}) => {
  if (isLoading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-text-tertiary">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600 shrink-0" />
        <span className="text-sm">Đang tải lịch chấm công...</span>
      </div>
    )
  }

  if (calendarError) {
    return (
      <div
        role="alert"
        data-testid="calendar-error-banner"
        className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 text-sm">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <span>{calendarError}</span>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRefreshAll}>
          Thử lại
        </Button>
      </div>
    )
  }

  if (!hasCalendarDays) {
    return (
      <EmptyState
        dataTestId="calendar-empty-state"
        icon={<CalendarIcon className="w-6 h-6" />}
        title={`Chưa có dữ liệu lịch công tháng ${currentMonth}/${currentYear}`}
        description="Khi có ca làm việc được phân công hoặc dữ liệu chấm công phát sinh, lịch công sẽ hiển thị tại đây."
      />
    )
  }

  if (viewMode === 'agenda') {
    return (
      <div data-testid="calendar-agenda-view" className="space-y-2.5">
        {calendarDays
          .filter((cell) => cell.isCurrentMonth)
          .map((cell) => {
            const day = cell.day
            const isSelected = selectedDateStr === cell.dateStr
            const checkIn = formatShortTime(day?.checkInAt)
            const checkOut = formatShortTime(day?.checkOutAt)

            return (
              <div
                key={`agenda-${cell.dateStr}`}
                role="button"
                tabIndex={0}
                onClick={() => onSelectDay(day, cell.dateStr)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectDay(day, cell.dateStr)
                  }
                }}
                data-testid={`calendar-agenda-item-${cell.dateStr}`}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isSelected
                    ? 'border-brand-500 ring-2 ring-brand-500/20 bg-brand-50/30'
                    : cell.isToday
                      ? 'border-brand-300 ring-1 ring-brand-400 bg-white shadow-xs'
                      : cell.isWeekend
                        ? 'border-border-subtle bg-slate-50/70 hover:bg-slate-100/80'
                        : 'border-border-subtle bg-white hover:border-brand-200 hover:shadow-xs'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center font-bold shrink-0 ${
                      cell.isToday
                        ? 'bg-brand-600 text-white'
                        : cell.isWeekend
                          ? 'bg-slate-100 text-slate-600'
                          : 'bg-slate-50 text-text-primary border border-border-subtle'
                    }`}
                  >
                    <span className="text-sm leading-none">{cell.dayNum}</span>
                    <span className="text-2xs font-medium mt-0.5 opacity-80">
                      {cell.isToday ? 'Hôm nay' : cell.isWeekend ? 'Nghỉ' : 'Ngày'}
                    </span>
                  </div>

                  <div>
                    <div className="text-xs font-bold text-text-primary flex items-center gap-2">
                      <span>{cell.dateStr}</span>
                      {day?.holidayName && (
                        <span className="text-2xs text-sky-700 font-semibold">
                          ({day.holidayName})
                        </span>
                      )}
                      {day?.leaveType && (
                        <span className="text-2xs text-teal-700 font-semibold">
                          ({getLeaveTypeLabel(day.leaveType)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 mt-1 text-2xs font-mono text-slate-600">
                      {checkIn ? (
                        <span className="text-emerald-700 font-medium">Vào: {checkIn}</span>
                      ) : (
                        <span className="text-slate-600">Chưa vào</span>
                      )}
                      <span>•</span>
                      {checkOut ? (
                        <span className="text-blue-700 font-medium">Ra: {checkOut}</span>
                      ) : (
                        <span className="text-slate-600">Chưa ra</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                  {renderCellStatus(day, cell.isWeekend)}
                </div>
              </div>
            )
          })}
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center">
        {WEEKDAYS.map((w) => (
          <div
            key={w.key}
            className={`py-2 text-xs font-bold uppercase tracking-wider rounded-lg ${
              w.key === 0 || w.key === 6
                ? 'text-slate-600 bg-slate-50'
                : 'text-text-secondary bg-slate-100/70'
            }`}
          >
            <span className="hidden sm:inline">{w.label}</span>
            <span className="sm:hidden">{w.short}</span>
          </div>
        ))}
      </div>

      <div data-testid="calendar-grid-cells" className="grid grid-cols-7 gap-1.5 sm:gap-2">
        {calendarDays.map((cell, idx) => {
          if (!cell.isCurrentMonth) {
            return (
              <div
                key={`empty-${idx}`}
                className="min-h-[96px] sm:min-h-[110px] rounded-xl bg-slate-50/40 border border-transparent"
              />
            )
          }

          const day = cell.day
          const isSelected = selectedDateStr === cell.dateStr
          const checkIn = formatShortTime(day?.checkInAt)
          const checkOut = formatShortTime(day?.checkOutAt)

          return (
            <div
              key={cell.dateStr}
              role="button"
              tabIndex={0}
              onClick={() => onSelectDay(day, cell.dateStr)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectDay(day, cell.dateStr)
                }
              }}
              data-testid={`calendar-day-cell-${cell.dateStr}`}
              className={`min-h-[96px] sm:min-h-[110px] p-2 rounded-xl border transition-all cursor-pointer flex flex-col justify-between select-none relative group ${
                isSelected
                  ? 'border-brand-500 ring-2 ring-brand-500/20 bg-brand-50/30'
                  : cell.isToday
                    ? 'border-brand-300 ring-1 ring-brand-400 bg-white shadow-xs'
                    : cell.isWeekend
                      ? 'border-border-subtle bg-slate-50/70 hover:bg-slate-100/80'
                      : 'border-border-subtle bg-white hover:border-brand-200 hover:shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`text-xs font-bold rounded-md px-1.5 py-0.5 ${
                    cell.isToday
                      ? 'bg-brand-600 text-white'
                      : cell.isWeekend
                        ? 'text-slate-600'
                        : 'text-text-primary'
                  }`}
                >
                  {cell.dayNum}
                </span>

                {cell.isToday && (
                  <span className="text-2xs font-semibold text-brand-600 hidden sm:inline">
                    Hôm nay
                  </span>
                )}
              </div>

              <div className="my-1 overflow-hidden">
                {renderCellStatus(day, cell.isWeekend)}
              </div>

              <div className="space-y-0.5 text-2xs font-mono">
                {checkIn ? (
                  <div className="text-emerald-700 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    <span className="truncate">{checkIn}</span>
                  </div>
                ) : null}

                {checkOut ? (
                  <div className="text-blue-700 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                    <span className="truncate">{checkOut}</span>
                  </div>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
