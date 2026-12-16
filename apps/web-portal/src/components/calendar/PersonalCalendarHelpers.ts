import { formatTime } from '@/utils/date'
import type {
  AttendanceCalendarDay,
  CalendarDayStatus,
  PersonalAttendanceDayRecord,
} from '@/types'

export const WEEKDAYS = [
  { key: 1, label: 'Thứ 2', short: 'T2' },
  { key: 2, label: 'Thứ 3', short: 'T3' },
  { key: 3, label: 'Thứ 4', short: 'T4' },
  { key: 4, label: 'Thứ 5', short: 'T5' },
  { key: 5, label: 'Thứ 6', short: 'T6' },
  { key: 6, label: 'Thứ 7', short: 'T7' },
  { key: 0, label: 'Chủ Nhật', short: 'CN' },
]

export const ALL_CALENDAR_STATUSES: readonly CalendarDayStatus[] = [
  'ON_TIME',
  'LATE',
  'EARLY_LEAVE',
  'OVERTIME',
  'INCOMPLETE',
  'ANOMALOUS',
  'ABSENT',
  'REST_DAY',
  'HOLIDAY',
  'ON_LEAVE',
]

export const WORK_STATUS_SET = new Set([
  'ON_TIME',
  'LATE',
  'EARLY_LEAVE',
  'OVERTIME',
  'INCOMPLETE',
  'ANOMALOUS',
])

export const CAPTURE_SOURCE_LABELS: Record<string, string> = {
  KIOSK_FACE: 'Khuôn mặt',
  KIOSK_PIN: 'Mã PIN',
  EXCUSE_APPROVED: 'Giải trình duyệt',
  HR_MANUAL: 'HR bổ sung',
}

export interface CalendarCell {
  dateStr: string
  dayNum: number
  isCurrentMonth: boolean
  isToday: boolean
  isWeekend: boolean
  day?: AttendanceCalendarDay
}

export function getMonthDateRange(year: number, month: number): { fromDate: string; toDate: string } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const lastDay = new Date(year, month, 0).getDate()
  return {
    fromDate: `${year}-${pad(month)}-01`,
    toDate: `${year}-${pad(month)}-${pad(lastDay)}`,
  }
}

export function formatShortTime(isoOrTime?: string | null): string {
  if (!isoOrTime) return ''
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(isoOrTime.trim())) {
    return isoOrTime.trim().slice(0, 5)
  }
  const formatted = formatTime(isoOrTime)
  return formatted === '—' ? '' : formatted.slice(0, 5)
}

export function toDrawerRecord(day: AttendanceCalendarDay): PersonalAttendanceDayRecord & AttendanceCalendarDay {
  return {
    ...day,
    date: day.workDate,
    status: day.dayStatus,
    checkIn: day.checkInAt ?? null,
    checkOut: day.checkOutAt ?? null,
  }
}
