import { describe, it, expect } from 'vitest'
import {
  formatTime,
  formatDate,
  formatDateTime,
  formatRelativeTime,
} from '@/utils/date'

describe('date utils (WEB-EVAL-05)', () => {
  it('trả về "—" cho chuỗi ngày không hợp lệ (Invalid Date / NaN)', () => {
    expect(formatTime('not-a-date')).toBe('—')
    expect(formatDate('not-a-date')).toBe('—')
    expect(formatDateTime('not-a-date')).toBe('—')
    expect(formatRelativeTime('not-a-date')).toBe('—')

    expect(formatTime(null)).toBe('—')
    expect(formatDate(undefined)).toBe('—')
    expect(formatDateTime('')).toBe('—')
    expect(formatRelativeTime(null)).toBe('—')
  })

  it('định dạng đúng theo múi giờ Asia/Ho_Chi_Minh với ISO hợp lệ', () => {
    const iso = '2026-12-08T01:30:00.000Z' // 08:30:00 ICT
    expect(formatTime(iso)).toBe('08:30:00')
    expect(formatDate(iso)).toBe('08/12/2026')
    expect(formatDateTime(iso)).toContain('08/12/2026')
    expect(formatDateTime(iso)).toContain('08:30:00')
  })
})
