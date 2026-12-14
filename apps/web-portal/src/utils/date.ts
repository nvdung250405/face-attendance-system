/**
 * Shared date & time utilities for web-portal
 * (EXP3-09: Standardized date/time formatting across components)
 */

export const HANOI_TIMEZONE = 'Asia/Ho_Chi_Minh'

export interface HanoiDateParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

const hanoiPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: HANOI_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function getHanoiDateParts(input?: string | Date | null): HanoiDateParts | null {
  if (!input) return null
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, d] = input.trim().split('-').map(Number)
    return { year: y, month: m, day: d, hour: 0, minute: 0 }
  }
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return null

  const parts = hanoiPartsFormatter.formatToParts(d)
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0')

  return {
    year: getPart('year'),
    month: getPart('month'),
    day: getPart('day'),
    hour: getPart('hour') % 24,
    minute: getPart('minute'),
  }
}

export function formatTime(isoString?: string | null): string {
  if (!isoString) return '—'
  try {
    const d = new Date(isoString)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleTimeString('vi-VN', {
      timeZone: HANOI_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  } catch {
    return '—'
  }
}

export const formatTimeOnly = formatTime

export function formatDate(isoString?: string | null): string {
  if (!isoString) return '—'
  try {
    const d = new Date(isoString)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleDateString('vi-VN', {
      timeZone: HANOI_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    return '—'
  }
}

export function formatDateTime(isoString?: string | null): string {
  if (!isoString) return '—'
  try {
    const d = new Date(isoString)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString('vi-VN', {
      timeZone: HANOI_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  } catch {
    return '—'
  }
}

export function formatRelativeTime(isoString?: string | null): string {
  if (!isoString) return '—'
  try {
    const d = new Date(isoString)
    if (Number.isNaN(d.getTime())) return '—'
    const now = new Date()
    const diffMs = now.getTime() - d.getTime()
    const diffSec = Math.floor(diffMs / 1000)
    if (diffSec < 60) return `${Math.max(1, diffSec)} giây trước`
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) return `${diffMin} phút trước`
    const diffHour = Math.floor(diffMin / 60)
    if (diffHour < 24) return `${diffHour} giờ trước`
    const diffDay = Math.floor(diffHour / 24)
    return `${diffDay} ngày trước`
  } catch {
    return '—'
  }
}

export function formatLocalDateISO(d: Date = new Date()): string {
  const parts = getHanoiDateParts(d)
  if (!parts) return ''
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

export function toHanoiDateISO(isoOrDate?: string | Date | null): string {
  const parts = getHanoiDateParts(isoOrDate)
  if (!parts) return ''
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

export function toHanoiDateTimeLocal(isoString?: string | null): string {
  const parts = getHanoiDateParts(isoString)
  if (!parts) return ''
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`
}

export function fromHanoiDateTimeLocalToISO(dateTimeLocal?: string | null): string {
  if (!dateTimeLocal) return ''
  const trimmed = dateTimeLocal.trim()
  if (!trimmed) return ''
  const hasSeconds = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(trimmed)
  const withOffset = hasSeconds ? `${trimmed}+07:00` : `${trimmed}:00+07:00`
  const parsed = new Date(withOffset)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toISOString()
}

/**
 * Kiểm tra xem ca làm việc có phải là ca đêm (vắt qua nửa đêm) hay không.
 * Ca đêm khi giờ kết thúc nhỏ hơn giờ bắt đầu (ví dụ: 22:00 -> 06:00).
 */
export function isOvernightShift(startTime?: string, endTime?: string): boolean {
  if (!startTime || !endTime) return false
  const parseMinutes = (timeStr: string) => {
    const parts = timeStr.trim().split(':')
    if (parts.length < 2) return null
    const h = Number(parts[0])
    const m = Number(parts[1])
    if (isNaN(h) || isNaN(m)) return null
    return h * 60 + m
  }
  const startM = parseMinutes(startTime)
  const endM = parseMinutes(endTime)
  if (startM === null || endM === null) return false
  return endM < startM
}
