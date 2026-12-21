/**
 * Tier 3 Integration Tests — UI-11 (AdminPayrollPeriodView SPRUCE + 409 Unresolved Items),
 * UI-13 (AdminAuditLogView DPO Exclusive DSR Write + ERASURE SPRUCE vs ADMIN Read-Only),
 * and UI-14 (PersonalAttendanceCalendar 10 CalendarDayStatus values).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import { AdminPayrollPeriodView } from '@/views/admin/AdminPayrollPeriodView'
import { AdminAuditLogView } from '@/views/admin/AdminAuditLogView'
import { PersonalAttendanceCalendar } from '@/components/calendar/PersonalAttendanceCalendar'
import { getDsrStatusLabel } from '@/constants/domainLabels'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import {
  createMockServer,
  resetMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
} from '@tests/mocks'
import {
  mockAdminUser,
  mockDpoUser,
  mockEmployeeUser,
  mockHrUser,
} from '@tests/mocks/fixtures'
import type {
  AttendanceCalendarResponse,
  CalendarDayStatus,
  DataSubjectRequestItem,
  PayrollPeriodResponse,
  UserProfile,
} from '@/types'

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

function setAuthUser(user: UserProfile) {
  useAuthStore.getState().setSession({
    accessToken: `mock-token-${user.role}`,
    refreshToken: `mock-refresh-${user.role}`,
    tokenType: 'Bearer',
    expiresAt: Date.now() + 900_000,
    user: { ...user },
  })
  useAuthStore.setState({ isInitialized: true })
}

const samplePeriods: PayrollPeriodResponse[] = [
  {
    id: 10,
    periodCode: '2026-10',
    periodYear: 2026,
    periodMonth: 10,
    status: 'OPEN',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
  },
  {
    id: 9,
    periodCode: '2026-09',
    periodYear: 2026,
    periodMonth: 9,
    status: 'LOCKED',
    lockedAt: '2026-10-01T08:00:00Z',
    lockedById: 1,
    lockedByName: 'Admin Hệ thống',
    pendingExcuses: 0,
    incompleteLogs: 0,
    openConflicts: 0,
  },
]

const ALL_10_STATUSES: CalendarDayStatus[] = [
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

describe('UI-11 Payroll SPRUCE + UI-13 DPO Exclusive DSR + UI-14 10 Calendar Statuses Integration', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    useAuthStore.getState().clearSession()
    usePayrollPeriodStore.getState().clearStore()

    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
  })

  afterEach(() => {
    restoreMockServer(mock)
    useAuthStore.getState().clearSession()
    usePayrollPeriodStore.getState().clearStore()
    vi.useRealTimers()
  })

  describe('UI-11: AdminPayrollPeriodView (SPRUCE Lock/Unlock & 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS)', () => {
    it('chặn chốt kỳ công khi 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS kèm đủ số lượng tồn đọng & 3 liên kết xử lý', async () => {
      setAuthUser(mockHrUser)
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/payroll-periods(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: samplePeriods,
      })
      mock.onPost(/\/api\/v1\/admin\/payroll-periods\/2026-10\/lock$/).reply(409, {
        type: 'https://api.fas.company.com/errors/payroll-unresolved',
        title: 'Payroll Period Has Unresolved Items',
        status: 409,
        detail: 'Không thể chốt kỳ công 2026-10 vì còn dữ liệu tồn đọng chưa xử lý.',
        errorCode: 'PAYROLL_PERIOD_UNRESOLVED_ITEMS',
        pendingExcuses: 3,
        incompleteLogs: 2,
        openConflicts: 1,
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminPayrollPeriodView />)

      await waitFor(() => {
        expect(screen.getByTestId('lock-period-btn-10')).toBeTruthy()
      })

      // HR_MANAGER cannot unlock LOCKED period #9
      expect(screen.getByTestId('unlock-period-btn-9').hasAttribute('disabled')).toBe(true)

      // Open SPRUCE LockPayrollModal
      fireEvent.click(screen.getByTestId('lock-period-btn-10'))
      await waitFor(() => {
        expect(screen.getByTestId('lock-payroll-modal')).toBeTruthy()
      })

      const confirmLockBtn = screen.getByTestId('lock-payroll-modal-confirm')
      expect(confirmLockBtn.hasAttribute('disabled')).toBe(true)
      fireEvent.click(screen.getByTestId('lock-payroll-modal-ack-checkbox'))
      expect(confirmLockBtn.hasAttribute('disabled')).toBe(false)
      fireEvent.click(confirmLockBtn)

      await waitFor(() => {
        expect(screen.getByTestId('payroll-unresolved-items-breakdown')).toBeTruthy()
      })

      expect(screen.getByTestId('unresolved-pending-excuses').textContent).toContain('3')
      expect(screen.getByTestId('unresolved-incomplete-logs').textContent).toContain('2')
      expect(screen.getByTestId('unresolved-open-conflicts').textContent).toContain('1')

      expect(screen.getByTestId('nav-unresolved-excuses').getAttribute('href')).toBe(
        '/admin/excuse-requests'
      )
      expect(screen.getByTestId('nav-unresolved-attendance').getAttribute('href')).toBe(
        '/admin/attendance'
      )
      expect(screen.getByTestId('nav-unresolved-dlq').getAttribute('href')).toBe(
        '/admin/offline-sync-conflicts'
      )
    })

    it('ADMIN mở lại kỳ công LOCKED qua SPRUCE UnlockPayrollModal với lý do >=10 ký tự & ack checkbox', async () => {
      setAuthUser(mockAdminUser)
      let unlockPayload: Record<string, unknown> | null = null

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/payroll-periods(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: samplePeriods,
      })
      mock.onPost(/\/api\/v1\/admin\/payroll-periods\/2026-09\/unlock$/).reply((config) => {
        unlockPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...samplePeriods[1], status: 'OPEN' },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminPayrollPeriodView />)

      await waitFor(() => {
        expect(screen.getByTestId('unlock-period-btn-9')).toBeTruthy()
      })
      expect(screen.getByTestId('unlock-period-btn-9').hasAttribute('disabled')).toBe(false)

      fireEvent.click(screen.getByTestId('unlock-period-btn-9'))
      await waitFor(() => {
        expect(screen.getByTestId('unlock-payroll-modal')).toBeTruthy()
      })

      const confirmUnlockBtn = screen.getByTestId('unlock-payroll-modal-confirm')
      expect(confirmUnlockBtn.hasAttribute('disabled')).toBe(true)

      fireEvent.change(screen.getByTestId('input-unlock-reason'), {
        target: { value: 'Cập nhật lại ngày nghỉ phép bổ sung từ Ban Giám đốc.' },
      })
      fireEvent.click(screen.getByTestId('unlock-payroll-modal-ack-checkbox'))
      expect(confirmUnlockBtn.hasAttribute('disabled')).toBe(false)
      fireEvent.click(confirmUnlockBtn)

      await waitFor(() => {
        expect(unlockPayload).toEqual({
          unlockReason: 'Cập nhật lại ngày nghỉ phép bổ sung từ Ban Giám đốc.',
        })
      })
    })
  })

  describe('UI-13: AdminAuditLogView (DPO Exclusive DSR Write + ERASURE SPRUCE vs ADMIN Read-Only)', () => {
    const erasureDsr: DataSubjectRequestItem = {
      id: 501,
      userId: 1042,
      employeeId: 1042,
      employeeCode: 'EMP-1042',
      fullName: 'Nguyễn Văn Xóa Dữ Liệu',
      requestType: 'ERASURE',
      description: 'Yêu cầu xóa toàn bộ dữ liệu sinh trắc và hồ sơ cá nhân theo NĐ 13/2023.',
      detail: 'Yêu cầu xóa toàn bộ dữ liệu sinh trắc và hồ sơ cá nhân theo NĐ 13/2023.',
      status: 'RECEIVED',
      dueAt: '2026-10-18T08:00:00Z',
      createdAt: '2026-10-15T08:00:00Z',
      submittedAt: '2026-10-15T08:00:00Z',
    }

    it('DPO: ẩn tab Audit Logs hệ thống, gọi /dpo/audit-logs, và xử lý DSR ERASURE -> FULFILLED qua xác nhận SPRUCE phrase "XOA DU LIEU"', async () => {
      setAuthUser(mockDpoUser)
      let dpoAuditCalled = false
      let adminAuditCalled = false
      let patchDsrPayload: Record<string, unknown> | null = null

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/audit-logs(?:\?.*)?$/).reply(() => {
        adminAuditCalled = true
        return [200, { success: true, code: 'OK', message: 'OK', data: { content: [], totalElements: 0, totalPages: 1, page: 0, size: 20 } }]
      })
      mock.onGet(/\/api\/v1\/dpo\/audit-logs(?:\?.*)?$/).reply(() => {
        dpoAuditCalled = true
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { content: [], totalElements: 0, totalPages: 1, page: 0, size: 20 },
          },
        ]
      })
      mock.onGet(/\/api\/v1\/dpo\/data-requests(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [erasureDsr],
          totalElements: 1,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      mock.onPatch(/\/api\/v1\/dpo\/data-requests\/501$/).reply((config) => {
        patchDsrPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...erasureDsr, status: 'FULFILLED', reviewNote: patchDsrPayload.reviewNote },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminAuditLogView />)

      await waitFor(() => {
        expect(dpoAuditCalled).toBe(true)
      })
      expect(adminAuditCalled).toBe(false)
      expect(screen.queryByTestId('tab-audit-logs')).toBeNull()
      expect(screen.getByTestId('tab-dpo-audit-logs')).toBeTruthy()

      // Switch to DSR tab
      fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
      await waitFor(() => {
        expect(screen.getByTestId('review-request-btn-501')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('review-request-btn-501'))
      await waitFor(() => {
        expect(screen.getByTestId('request-status-select')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('request-status-select'))
      const fulfilledOption = await screen.findByRole('option', {
        name: getDsrStatusLabel('FULFILLED'),
      })
      fireEvent.mouseDown(fulfilledOption)
      fireEvent.change(screen.getByTestId('request-response-input'), {
        target: { value: 'Đã hoàn tất xóa dữ liệu sinh trắc và lưu chứng từ DPO.' },
      })
      fireEvent.click(screen.getByTestId('submit-review-btn'))

      // SPRUCE 2-step confirmation dialog for ERASURE -> FULFILLED
      await waitFor(() => {
        expect(screen.getByTestId('dsr-erasure-confirm-dialog')).toBeTruthy()
      })

      const confirmErasureBtn = screen.getByTestId('dsr-erasure-confirm-dialog-confirm')
      expect(confirmErasureBtn.hasAttribute('disabled')).toBe(true)

      // Checkbox alone is not enough without phrase "XOA DU LIEU"
      fireEvent.click(screen.getByTestId('dsr-erasure-confirm-dialog-ack-checkbox'))
      expect(confirmErasureBtn.hasAttribute('disabled')).toBe(true)

      fireEvent.change(screen.getByTestId('dsr-erasure-confirm-dialog-phrase-input'), {
        target: { value: 'SAI CU PHAP' },
      })
      expect(confirmErasureBtn.hasAttribute('disabled')).toBe(true)

      fireEvent.change(screen.getByTestId('dsr-erasure-confirm-dialog-phrase-input'), {
        target: { value: 'XOA DU LIEU' },
      })
      expect(confirmErasureBtn.hasAttribute('disabled')).toBe(false)
      fireEvent.click(confirmErasureBtn)

      await waitFor(() => {
        expect(patchDsrPayload).toEqual({
          status: 'FULFILLED',
          reviewNote: 'Đã hoàn tất xóa dữ liệu sinh trắc và lưu chứng từ DPO.',
        })
      })
    })

    it('ADMIN: chế độ chỉ đọc trên tab DSR (SoD), hiển thị dsr-readonly-badge và ẩn nút xử lý', async () => {
      setAuthUser(mockAdminUser)
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/dpo\/data-requests(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [erasureDsr],
          totalElements: 1,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminAuditLogView />)

      await waitFor(() => {
        expect(screen.getByTestId('tab-audit-logs')).toBeTruthy()
        expect(screen.getByTestId('tab-dpo-data-requests')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
      await waitFor(() => {
        expect(screen.getByTestId('dsr-readonly-badge-501')).toBeTruthy()
      })

      expect(screen.queryByTestId('review-request-btn-501')).toBeNull()
      expect(screen.getByTestId('dsr-readonly-banner')).toBeTruthy()
      expect(screen.getByText(/Chế độ chỉ đọc/i)).toBeTruthy()
    })
  })

  describe('UI-14: PersonalAttendanceCalendar — đủ 10 trạng thái CalendarDayStatus & trạng thái Loading/Error', () => {
    it('hiển thị Loading -> Success với đủ 10 trạng thái CalendarDayStatus trong chú thích và các ô ngày', async () => {
      setAuthUser(mockEmployeeUser)
      let resolveCalendar: ((value: [number, Record<string, unknown>]) => void) | null = null

      const calendarPayload: AttendanceCalendarResponse = {
        month: 10,
        year: 2026,
        days: ALL_10_STATUSES.map((dayStatus, idx) => ({
          workDate: `2026-10-${String(idx + 1).padStart(2, '0')}`,
          dayStatus,
          checkInAt:
            dayStatus === 'ABSENT' ||
            dayStatus === 'REST_DAY' ||
            dayStatus === 'HOLIDAY' ||
            dayStatus === 'ON_LEAVE'
              ? null
              : '2026-10-01T08:00:00+07:00',
          checkOutAt:
            dayStatus === 'INCOMPLETE' ||
            dayStatus === 'ABSENT' ||
            dayStatus === 'REST_DAY' ||
            dayStatus === 'HOLIDAY' ||
            dayStatus === 'ON_LEAVE'
              ? null
              : '2026-10-01T17:30:00+07:00',
          lateMinutes: dayStatus === 'LATE' ? 15 : 0,
          overtimeMinutes: dayStatus === 'OVERTIME' ? 60 : 0,
          holidayName: dayStatus === 'HOLIDAY' ? 'Ngày Quốc Khánh' : null,
          leaveType: dayStatus === 'ON_LEAVE' ? 'ANNUAL_LEAVE' : null,
        })),
      }

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/employee\/attendance\/calendar(?:\?.*)?$/).reply(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveCalendar = resolve
          })
      )
      setupDefaultMockHandlers(mock)

      renderWithProviders(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(resolveCalendar).not.toBeNull()
      })

      await act(async () => {
        resolveCalendar?.([
          200,
          { success: true, code: 'OK', message: 'OK', data: calendarPayload },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId('calendar-status-legend')).toBeTruthy()
        expect(screen.getByTestId('calendar-day-cell-2026-10-01')).toBeTruthy()
      })

      // Verify all 10 calendar day cells rendered
      ALL_10_STATUSES.forEach((_status, idx) => {
        const dateStr = `2026-10-${String(idx + 1).padStart(2, '0')}`
        expect(screen.getByTestId(`calendar-day-cell-${dateStr}`)).toBeTruthy()
      })

      // Verify all 10 status badges appear in legend
      const legendText = screen.getByTestId('calendar-status-legend').textContent ?? ''
      expect(legendText).toContain('Đúng giờ')
      expect(legendText).toContain('Muộn')
      expect(legendText).toContain('Về sớm')
      expect(legendText).toContain('Tăng ca')
      expect(legendText).toContain('Thiếu lượt')
      expect(legendText).toContain('Bất thường')
      expect(legendText).toContain('Vắng mặt')
      expect(legendText).toContain('Nghỉ tuần')
      expect(legendText).toContain('Nghỉ lễ')
      expect(legendText).toContain('Nghỉ phép')
    })

    it('hiển thị trạng thái Error khi GET /employee/attendance/calendar thất bại 500', async () => {
      setAuthUser(mockEmployeeUser)
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/employee\/attendance\/calendar(?:\?.*)?$/).reply(500, {
        type: 'https://api.fas.company.com/errors/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Không thể tải lịch công cá nhân lúc này.',
        errorCode: 'INTERNAL_ERROR',
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        const alerts = screen.getAllByRole('alert')
        expect(alerts.length).toBeGreaterThan(0)
      })
    })
  })
})
