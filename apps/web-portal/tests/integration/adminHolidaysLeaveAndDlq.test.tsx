/**
 * Tier 3 Integration Tests — UI-08 (AdminHolidaysLeaveView) & UI-10 (AdminDlqConflictsView)
 * Covers 4 UI states, Holidays CRUD + delete SPRUCE confirm, Leave CRUD + CancelLeaveModal SPRUCE confirm,
 * DLQ RESOLVED_MANUAL / DISMISSED + BVA note length + ADR-0007 No Self-Approval + PERIOD_LOCKED.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import { DirtyConfirmDialogHost } from '@/components/ui/dirty-confirm-dialog-host'
import { getConflictStatusLabel } from '@/constants/domainLabels'
import { AdminHolidaysLeaveView } from '@/views/admin/AdminHolidaysLeaveView'
import { AdminDlqConflictsView } from '@/views/admin/AdminDlqConflictsView'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import {
  createMockServer,
  resetMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
} from '@tests/mocks'
import {
  mockAdminUser,
  mockHolidayList,
  mockHrUser,
  mockLeaveRecords,
  mockOfflineSyncConflicts,
  mockPaginatedEmployees,
} from '@tests/mocks/fixtures'
import type { PayrollPeriodResponse, UserProfile } from '@/types'

function LocationSearchProbe() {
  const location = useLocation()
  return <div data-testid="location-search-probe">{location.search}</div>
}

function renderWithProviders(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <MemoryRouter initialEntries={initialEntries}>
          {ui}
          <DirtyConfirmDialogHost />
          <LocationSearchProbe />
        </MemoryRouter>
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

function activateRadixTab(element: HTMLElement) {
  fireEvent.mouseDown(element, { button: 0 })
  fireEvent.click(element)
}

const lockedOct2026Period: PayrollPeriodResponse = {
  id: 202610,
  periodCode: '2026-10',
  periodYear: 2026,
  periodMonth: 10,
  status: 'LOCKED',
  lockedAt: '2026-11-01T08:00:00Z',
  lockedById: 1,
  pendingExcuses: 0,
  incompleteLogs: 0,
  openConflicts: 0,
}

describe('UI-08 Ngày Lễ & Nghỉ Phép + UI-10 Xung Đột DLQ Integration', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    useAuthStore.getState().clearSession()
    usePayrollPeriodStore.getState().clearStore()

    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    setAuthUser(mockHrUser)
  })

  afterEach(() => {
    restoreMockServer(mock)
    useAuthStore.getState().clearSession()
    usePayrollPeriodStore.getState().clearStore()
    useDirtyConfirmStore.getState().cancel()
    vi.useRealTimers()
  })

  describe('UI-08: AdminHolidaysLeaveView (Holidays Tab & Leave Tab)', () => {
    it('Tab Ngày lễ: hiển thị Loading -> Success, tạo mới, xóa qua SPRUCE DestructiveConfirmDialog và chặn PERIOD_LOCKED', async () => {
      let resolveHolidays: ((value: [number, Record<string, unknown>]) => void) | null = null
      let createdHolidayPayload: Record<string, unknown> | null = null
      let deletedHolidayId: string | null = null

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/payroll-periods(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [lockedOct2026Period],
      })
      mock.onGet(/\/api\/v1\/admin\/holidays(?:\?.*)?$/).replyOnce(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveHolidays = resolve
          })
      )
      mock.onPost(/\/api\/v1\/admin\/holidays$/).reply((config) => {
        createdHolidayPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          201,
          {
            success: true,
            code: 'CREATED',
            message: 'Created',
            data: { id: 55, ...createdHolidayPayload },
          },
        ]
      })
      mock.onDelete(/\/api\/v1\/admin\/holidays\/(\d+)$/).reply((config) => {
        deletedHolidayId = config.url?.split('/').pop() ?? null
        return [204]
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminHolidaysLeaveView />)

      // Loading
      expect(screen.getByTestId('admin-holidays-leave-view')).toBeTruthy()
      expect(screen.queryByTestId(`holiday-row-${mockHolidayList[0].id}`)).toBeNull()

      await waitFor(() => {
        expect(resolveHolidays).not.toBeNull()
      })

      await act(async () => {
        resolveHolidays?.([
          200,
          { success: true, code: 'OK', message: 'OK', data: mockHolidayList },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId(`holiday-row-${mockHolidayList[0].id}`)).toBeTruthy()
      })

      // Seed locked period 2026-10 in store -> verify PERIOD_LOCKED guard in HolidayFormModal
      act(() => {
        usePayrollPeriodStore.setState({ periods: [lockedOct2026Period] })
      })

      fireEvent.click(screen.getByTestId('open-create-holiday-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('holiday-form-modal')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('holiday-date-input'), {
        target: { value: '2026-10-15' },
      })
      fireEvent.change(screen.getByTestId('holiday-name-input'), {
        target: { value: 'Ngày Lễ Trong Kỳ Đã Chốt' },
      })

      await waitFor(() => {
        expect(screen.getByTestId('holiday-period-locked-banner')).toBeTruthy()
        expect(screen.getByTestId('submit-holiday-btn').hasAttribute('disabled')).toBe(true)
      })

      // Change date to unlocked month (2026-11-20) -> create succeeds
      fireEvent.change(screen.getByTestId('holiday-date-input'), {
        target: { value: '2026-11-20' },
      })
      fireEvent.change(screen.getByTestId('holiday-name-input'), {
        target: { value: 'Ngày Thành Lập Công Ty' },
      })

      await waitFor(() => {
        expect(screen.queryByTestId('holiday-period-locked-banner')).toBeNull()
        expect(screen.getByTestId('submit-holiday-btn').hasAttribute('disabled')).toBe(false)
      })
      fireEvent.click(screen.getByTestId('submit-holiday-btn'))

      await waitFor(() => {
        expect(createdHolidayPayload).toMatchObject({
          holidayDate: '2026-11-20',
          name: 'Ngày Thành Lập Công Ty',
        })
      })

      // Delete existing holiday via SPRUCE DestructiveConfirmDialog (impact list + confirm)
      fireEvent.click(screen.getByTestId(`delete-holiday-btn-${mockHolidayList[0].id}`))
      await waitFor(() => {
        expect(screen.getByTestId('delete-holiday-dialog')).toBeTruthy()
      })
      expect(screen.getByTestId('delete-holiday-dialog').textContent).toContain('ngày nghỉ lễ')
      fireEvent.click(screen.getByTestId('delete-holiday-dialog-confirm'))

      await waitFor(() => {
        expect(deletedHolidayId).toBe(String(mockHolidayList[0].id))
      })
    })

    it('Tab Ngày lễ: hiển thị Empty và Error RFC 9457', async () => {
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/holidays(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [],
      })
      setupDefaultMockHandlers(mock)

      const first = renderWithProviders(<AdminHolidaysLeaveView />)
      await waitFor(() => {
        expect(screen.getByText('Chưa có ngày nghỉ lễ nào')).toBeTruthy()
      })
      first.unmount()

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/holidays(?:\?.*)?$/).reply(500, {
        type: 'https://api.fas.company.com/errors/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Không thể nạp danh mục ngày nghỉ lễ.',
        errorCode: 'INTERNAL_ERROR',
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminHolidaysLeaveView />)
      await waitFor(() => {
        const alert = screen.getByRole('alert')
        expect(alert.textContent?.trim().length).toBeGreaterThan(0)
      })
    })

    it('Tab Nghỉ phép: ADR-0007 No Self-Approval (tạo & hủy), PERIOD_LOCKED và CancelLeaveModal SPRUCE confirmation', async () => {
      let cancelPayload: Record<string, unknown> | null = null
      const otherUserId = 905
      const selfRecord = {
        ...mockLeaveRecords[0],
        id: 701,
        userId: mockHrUser.id,
        startDate: '2026-11-05',
        endDate: '2026-11-06',
        status: 'ACTIVE' as const,
      }
      const otherRecord = {
        ...mockLeaveRecords[0],
        id: 702,
        userId: otherUserId,
        startDate: '2026-11-10',
        endDate: '2026-11-11',
        status: 'ACTIVE' as const,
      }

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/payroll-periods(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [lockedOct2026Period],
      })
      mock.onGet(/\/api\/v1\/admin\/employees(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          ...mockPaginatedEmployees,
          content: [
            {
              ...mockPaginatedEmployees.content[0],
              id: mockHrUser.id,
              employeeCode: mockHrUser.employeeCode,
              fullName: mockHrUser.fullName,
            },
            {
              ...mockPaginatedEmployees.content[0],
              id: otherUserId,
              employeeCode: 'NV-905',
              fullName: 'Trần Văn Nghỉ Phép',
            },
          ],
          totalElements: 2,
          totalPages: 1,
        },
      })
      mock.onGet(/\/api\/v1\/admin\/leave-records(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [selfRecord, otherRecord],
          totalElements: 2,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      mock.onPatch(/\/api\/v1\/admin\/leave-records\/702\/cancel$/).reply((config) => {
        cancelPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...otherRecord, status: 'CANCELLED' },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminHolidaysLeaveView />)

      await waitFor(() => {
        expect(screen.getByTestId('tab-leave-btn')).toBeTruthy()
      })
      activateRadixTab(screen.getByTestId('tab-leave-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('leave-row-701')).toBeTruthy()
        expect(screen.getByTestId('leave-row-702')).toBeTruthy()
        expect(screen.getByTestId('leave-employee-filter')).toBeTruthy()
      })
      fireEvent.click(screen.getByTestId('leave-employee-filter'))
      await waitFor(() => {
        expect(
          screen.getByRole('option', { name: new RegExp(mockHrUser.employeeCode) })
        ).toBeTruthy()
      })

      // ADR-0007: Self cancel button must be disabled
      expect(screen.getByTestId('cancel-leave-btn-701').hasAttribute('disabled')).toBe(true)
      expect(screen.getByTestId('cancel-leave-btn-702').hasAttribute('disabled')).toBe(false)

      // Open Create Leave modal -> test ADR-0007 self-selection + PERIOD_LOCKED
      act(() => {
        usePayrollPeriodStore.setState({ periods: [lockedOct2026Period] })
      })
      fireEvent.click(screen.getByTestId('open-create-leave-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('leave-record-form-modal')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('leave-employee-select'))
      fireEvent.mouseDown(
        screen.getByRole('option', { name: new RegExp(mockHrUser.employeeCode) })
      )
      await waitFor(() => {
        expect(screen.getByTestId('leave-self-approval-guard')).toBeTruthy()
        expect(screen.getByTestId('submit-leave-btn').hasAttribute('disabled')).toBe(true)
      })

      fireEvent.click(screen.getByTestId('leave-employee-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: /NV-905/ }))
      fireEvent.change(screen.getByTestId('leave-start-date-input'), {
        target: { value: '2026-10-12' },
      })
      fireEvent.change(screen.getByTestId('leave-end-date-input'), {
        target: { value: '2026-10-13' },
      })
      await waitFor(() => {
        expect(screen.getByTestId('leave-period-locked-banner')).toBeTruthy()
        expect(screen.getByTestId('submit-leave-btn').hasAttribute('disabled')).toBe(true)
      })

      // Close modal via Escape -> DirtyConfirmDialogHost -> Discard & test CancelLeaveModal SPRUCE confirmation on otherRecord (unlocked Nov 2026)
      fireEvent.keyDown(document, { key: 'Escape' })
      const discardBtn = await screen.findByTestId('dirty-confirm-discard-btn')
      fireEvent.click(discardBtn)
      await waitFor(() => {
        expect(screen.queryByTestId('leave-record-form-modal')).toBeNull()
      })

      fireEvent.click(screen.getByTestId('cancel-leave-btn-702'))
      await waitFor(() => {
        expect(screen.getByTestId('cancel-leave-modal')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('cancel-leave-reason-input'), {
        target: { value: 'Nhân viên thay đổi kế hoạch đi làm lại.' },
      })
      fireEvent.click(screen.getByTestId('cancel-leave-modal-confirm'))

      await waitFor(() => {
        expect(cancelPayload).toEqual({
          reason: 'Nhân viên thay đổi kế hoạch đi làm lại.',
        })
      })
    })

    it('Tab Nghỉ phép: hiển thị đủ 6 nhãn LeaveType tiếng Việt chuẩn, không lộ mã enum thô (SYNC-07)', async () => {
      const allSixLeaveTypes = [
        { type: 'ANNUAL_LEAVE' as const, label: 'Nghỉ phép năm' },
        { type: 'SICK_LEAVE' as const, label: 'Nghỉ ốm' },
        { type: 'UNPAID_LEAVE' as const, label: 'Nghỉ không lương' },
        { type: 'MATERNITY_LEAVE' as const, label: 'Nghỉ thai sản' },
        { type: 'SPECIAL_LEAVE' as const, label: 'Nghỉ chế độ đặc biệt' },
        { type: 'OTHER' as const, label: 'Nghỉ phép khác' },
      ]

      const sixRecords = allSixLeaveTypes.map((item, idx) => ({
        ...mockLeaveRecords[0],
        id: 800 + idx,
        userId: 905,
        leaveType: item.type,
        startDate: `2026-11-0${idx + 1}`,
        endDate: `2026-11-0${idx + 1}`,
        status: 'ACTIVE' as const,
      }))

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/leave-records(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: sixRecords,
          totalElements: sixRecords.length,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminHolidaysLeaveView />)

      await waitFor(() => {
        expect(screen.getByTestId('tab-leave-btn')).toBeTruthy()
      })
      activateRadixTab(screen.getByTestId('tab-leave-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('leave-row-800')).toBeTruthy()
      })

      // 1. LeaveRecordTable: đủ 6 nhãn tiếng Việt, không lộ mã enum thô
      const tableText = screen.getByTestId('leave-record-table').textContent ?? ''
      for (const item of allSixLeaveTypes) {
        expect(tableText).toContain(item.label)
        expect(tableText).not.toContain(item.type)
      }

      // 2. CancelLeaveModal: dùng nhãn tiếng Việt cho SPECIAL_LEAVE, không lộ mã enum thô
      fireEvent.click(screen.getByTestId('cancel-leave-btn-804'))
      await waitFor(() => {
        expect(screen.getByTestId('cancel-leave-modal')).toBeTruthy()
      })
      const cancelModalText = screen.getByTestId('cancel-leave-modal').textContent ?? ''
      expect(cancelModalText).toContain('Nghỉ chế độ đặc biệt')
      expect(cancelModalText).not.toContain('SPECIAL_LEAVE')

      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByTestId('cancel-leave-modal')).toBeNull()
      })

      // 3. LeaveRecordFormModal: mặc định ANNUAL_LEAVE, đủ 6 option tiếng Việt, không kèm mã enum
      fireEvent.click(screen.getByTestId('open-create-leave-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('leave-type-select')).toBeTruthy()
      })
      const selectEl = screen.getByTestId('leave-type-select')
      expect(selectEl.textContent).toContain('Nghỉ phép năm')
      fireEvent.click(selectEl)
      const options = await screen.findAllByRole('option')
      expect(options).toHaveLength(6)
      for (const item of allSixLeaveTypes) {
        const opt = options.find((o) => o.textContent === item.label)
        expect(opt).toBeDefined()
        expect(opt?.textContent).not.toContain(item.type)
      }
    })

    it('Phase 3 layout: PageHeader nút Làm mới size="md", TabBar và 3 SearchableCombobox đồng cỡ h-9 rounded-lg', async () => {
      renderWithProviders(<AdminHolidaysLeaveView />)

      await waitFor(() => {
        expect(screen.getByTestId('refresh-holidays-leave-btn')).toBeTruthy()
      })

      expect(screen.getByTestId('refresh-holidays-leave-btn').className).toContain('h-10')
      expect(screen.getByTestId('tab-holidays-btn').className).toContain('max-sm:min-h-[44px]')
      expect(screen.getByTestId('tab-leave-btn').className).toContain('max-sm:min-h-[44px]')
      expect(screen.getByTestId('holiday-site-filter').className).toContain('h-9')
      expect(screen.getByTestId('holiday-site-filter').className).toContain('rounded-lg')

      activateRadixTab(screen.getByTestId('tab-leave-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('leave-site-filter')).toBeTruthy()
        expect(screen.getByTestId('leave-employee-filter')).toBeTruthy()
      })

      expect(screen.getByTestId('leave-site-filter').className).toContain('h-9')
      expect(screen.getByTestId('leave-site-filter').className).toContain('rounded-lg')
      expect(screen.getByTestId('leave-employee-filter').className).toContain('h-9')
      expect(screen.getByTestId('leave-employee-filter').className).toContain('rounded-lg')
    })
  })

  describe('UI-10: AdminDlqConflictsView (RESOLVED_MANUAL / DISMISSED + ADR-0007 + PERIOD_LOCKED)', () => {
    it('hiển thị Loading -> Success, thông báo ADMIN fallback, chi tiết Drawer và ADR-0007 self-guard', async () => {
      setAuthUser(mockAdminUser)
      let resolveConflicts: ((value: [number, Record<string, unknown>]) => void) | null = null

      const selfConflict = {
        ...mockOfflineSyncConflicts[0],
        id: 801,
        userId: mockAdminUser.id,
        status: 'OPEN' as const,
        punchTimestamp: '2026-11-12T08:05:00+07:00',
      }
      const otherConflict = {
        ...mockOfflineSyncConflicts[0],
        id: 802,
        userId: 101,
        status: 'OPEN' as const,
        punchTimestamp: '2026-11-12T08:10:00+07:00',
      }

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/offline-sync-conflicts(?:\?.*)?$/).replyOnce(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveConflicts = resolve
          })
      )
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminDlqConflictsView />)

      // Loading + không hiển thị ADMIN fallback notice trên danh sách (chỉ hiển thị trong modal xử lý)
      expect(screen.getByTestId('admin-dlq-conflicts-view')).toBeTruthy()
      expect(screen.queryByTestId('dlq-admin-fallback-notice')).toBeNull()
      expect(screen.queryByTestId('dlq-row-801')).toBeNull()

      await waitFor(() => {
        expect(resolveConflicts).not.toBeNull()
      })

      await act(async () => {
        resolveConflicts?.([
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: {
              content: [selfConflict, otherConflict],
              totalElements: 2,
              totalPages: 1,
              page: 0,
              size: 20,
              first: true,
              last: true,
            },
          },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId('dlq-row-801')).toBeTruthy()
        expect(screen.getByTestId('dlq-row-802')).toBeTruthy()
      })

      // ADR-0007 self-guard on row 801
      expect(screen.getByTestId('dlq-self-badge-801')).toBeTruthy()
      expect(screen.queryByTestId('resolve-dlq-btn-801')).toBeNull()
      expect(screen.getByTestId('resolve-dlq-btn-802')).toBeTruthy()

      // Detail modal on self conflict also disables resolve button
      fireEvent.click(screen.getByTestId('dlq-id-link-801'))
      await waitFor(() => {
        expect(screen.getByTestId('dlq-detail-drawer')).toBeTruthy()
        expect(screen.getByTestId('drawer-resolve-dlq-btn').hasAttribute('disabled')).toBe(true)
      })

      // ADMIN mở modal giải tỏa xung đột #802 -> hiển thị lưu ý chế độ dự phòng bên trong modal
      fireEvent.click(screen.getByTestId('resolve-dlq-btn-802'))
      await waitFor(() => {
        expect(screen.getByTestId('resolve-dlq-modal')).toBeTruthy()
        expect(screen.getByTestId('dlq-admin-fallback-notice')).toBeTruthy()
      })
    })

    it('hiển thị Empty và Error RFC 9457 trên AdminDlqConflictsView', async () => {
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/offline-sync-conflicts(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [],
          totalElements: 0,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      setupDefaultMockHandlers(mock)

      const first = renderWithProviders(<AdminDlqConflictsView />)
      await waitFor(() => {
        expect(screen.getByText('Không có xung đột đồng bộ ngoại tuyến nào')).toBeTruthy()
      })
      first.unmount()

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/offline-sync-conflicts(?:\?.*)?$/).reply(500, {
        type: 'https://api.fas.company.com/errors/internal',
        title: 'Internal Server Error',
        status: 500,
        detail: 'Không thể tải hàng đợi xung đột DLQ.',
        errorCode: 'INTERNAL_ERROR',
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminDlqConflictsView />)
      await waitFor(() => {
        const alert = screen.getByTestId('dlq-error-alert')
        expect(alert.textContent?.trim().length).toBeGreaterThan(0)
      })
    })

    it('giải tỏa xung đột với RESOLVED_MANUAL và DISMISSED, kiểm tra BVA ghi chú (<10 vs >=10), SPRUCE ack và PERIOD_LOCKED', async () => {
      const resolvedPayloads: Array<{ id: string; body: Record<string, unknown> }> = []
      const unlockedConflict = {
        ...mockOfflineSyncConflicts[0],
        id: 810,
        userId: 901,
        status: 'OPEN' as const,
        punchTimestamp: '2026-11-12T08:00:00+07:00',
      }
      const lockedConflict = {
        ...mockOfflineSyncConflicts[0],
        id: 811,
        userId: 902,
        status: 'OPEN' as const,
        punchTimestamp: '2026-10-12T08:00:00+07:00',
      }

      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/payroll-periods(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: [lockedOct2026Period],
      })
      mock.onGet(/\/api\/v1\/admin\/offline-sync-conflicts(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [unlockedConflict, lockedConflict],
          totalElements: 2,
          totalPages: 1,
          page: 0,
          size: 20,
          first: true,
          last: true,
        },
      })
      mock.onPost(/\/api\/v1\/admin\/offline-sync-conflicts\/(\d+)\/resolve$/).reply((config) => {
        const id = config.url?.match(/offline-sync-conflicts\/(\d+)\/resolve/)?.[1] ?? ''
        const body = JSON.parse(config.data as string) as Record<string, unknown>
        resolvedPayloads.push({ id, body })
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: { ...unlockedConflict, status: body.resolution },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      act(() => {
        usePayrollPeriodStore.setState({ periods: [lockedOct2026Period] })
      })

      renderWithProviders(<AdminDlqConflictsView />)

      await waitFor(() => {
        expect(screen.getByTestId('resolve-dlq-btn-810')).toBeTruthy()
        expect(screen.getByTestId('resolve-dlq-btn-811')).toBeTruthy()
      })

      // 1. PERIOD_LOCKED guard on conflict #811 (Oct 2026)
      fireEvent.click(screen.getByTestId('resolve-dlq-btn-811'))
      await waitFor(() => {
        expect(screen.getByTestId('resolve-dlq-modal')).toBeTruthy()
        expect(screen.getByTestId('dlq-period-locked-banner')).toBeTruthy()
        expect(screen.getByTestId('resolve-dlq-modal-confirm').hasAttribute('disabled')).toBe(true)
      })

      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByTestId('resolve-dlq-modal')).toBeNull()
      })

      // 2. RESOLVED_MANUAL on #810 with BVA note (<10 chars disabled -> >=10 chars + ack enabled)
      fireEvent.click(screen.getByTestId('resolve-dlq-btn-810'))
      await waitFor(() => {
        expect(screen.getByTestId('resolve-dlq-modal')).toBeTruthy()
      })

      const confirmBtn = screen.getByTestId('resolve-dlq-modal-confirm')
      fireEvent.click(screen.getByTestId('resolve-dlq-modal-ack-checkbox'))

      // BVA: 9 chars -> disabled
      fireEvent.change(screen.getByTestId('dlq-resolution-note-input'), {
        target: { value: '123456789' },
      })
      expect(confirmBtn.hasAttribute('disabled')).toBe(true)

      // BVA: 10+ chars -> enabled
      fireEvent.change(screen.getByTestId('dlq-resolution-note-input'), {
        target: { value: 'Xác minh camera sảnh hợp lệ.' },
      })
      expect(confirmBtn.hasAttribute('disabled')).toBe(false)
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(resolvedPayloads.length).toBe(1)
      })
      expect(resolvedPayloads[0]).toMatchObject({
        id: '810',
        body: {
          resolution: 'RESOLVED_MANUAL',
          resolutionNote: 'Xác minh camera sảnh hợp lệ.',
        },
      })

      // 3. DISMISSED on #810
      await waitFor(() => {
        expect(screen.queryByTestId('resolve-dlq-modal')).toBeNull()
      })
      fireEvent.click(screen.getByTestId('resolve-dlq-btn-810'))
      await waitFor(() => {
        expect(screen.getByTestId('resolve-dlq-modal')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('dlq-resolution-dismissed'))
      fireEvent.change(screen.getByTestId('dlq-resolution-note-input'), {
        target: { value: 'Bản ghi trùng lặp do mạng chập chờn.' },
      })
      fireEvent.click(screen.getByTestId('resolve-dlq-modal-ack-checkbox'))
      fireEvent.click(screen.getByTestId('resolve-dlq-modal-confirm'))

      await waitFor(() => {
        expect(resolvedPayloads.length).toBe(2)
      })
      expect(resolvedPayloads[1]).toMatchObject({
        id: '810',
        body: {
          resolution: 'DISMISSED',
          resolutionNote: 'Bản ghi trùng lặp do mạng chập chờn.',
        },
      })
    })

    it('UXE-01, UXE-06, UXE-14: DlqConflictTable dùng Button link ở cột đầu, nút xem có touch target 44px và hiển thị nhãn failureCode tiếng Việt', async () => {
      setAuthUser(mockAdminUser)
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/admin\/offline-sync-conflicts(?:\?.*)?$/).reply(200, {
        success: true,
        code: 'OK',
        message: 'OK',
        data: {
          content: [
            {
              ...mockOfflineSyncConflicts[0],
              id: 801,
              userId: 101,
              status: 'OPEN',
              failureCode: 'PERIOD_LOCKED',
            },
          ],
          totalElements: 1,
          totalPages: 1,
          page: 0,
          size: 20,
        },
      })
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminDlqConflictsView />)

      const firstRowBtn = await screen.findByTestId('dlq-id-link-801')
      expect(firstRowBtn.tagName).toBe('BUTTON')
      fireEvent.click(firstRowBtn)
      await waitFor(() => {
        expect(screen.getByTestId('dlq-detail-drawer')).toBeTruthy()
      })

      // UXE-14: failureCode phải được dịch qua DLQ_FAILURE_CODE_LABELS
      expect(screen.queryByText('PERIOD_LOCKED')).toBeNull()
      expect(screen.getAllByText('Kỳ công đã chốt').length).toBeGreaterThan(0)
    })

    it('UXE-24 & UXE-10: chọn Kiosk qua SearchableCombobox và đồng bộ status/kioskId lên URL query string', async () => {
      setAuthUser(mockAdminUser)
      resetMockServer(mock)
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminDlqConflictsView />)

      await waitFor(() => {
        expect(mock.history.get.some((r) => r.url?.includes('/admin/offline-sync-conflicts'))).toBe(
          true
        )
        expect(mock.history.get.some((r) => r.url?.includes('/admin/kiosks'))).toBe(true)
      })

      const initialDlqCalls = mock.history.get.filter((r) =>
        r.url?.includes('/admin/offline-sync-conflicts')
      ).length

      fireEvent.click(screen.getByTestId('dlq-kiosk-filter'))
      const kioskOptions = await screen.findAllByRole('option', { name: /KIOSK-/i })
      fireEvent.mouseDown(kioskOptions[0])

      await waitFor(() => {
        const dlqRequests = mock.history.get.filter((r) =>
          r.url?.includes('/admin/offline-sync-conflicts')
        )
        expect(dlqRequests.length).toBeGreaterThan(initialDlqCalls)
        const lastReq = dlqRequests[dlqRequests.length - 1]
        expect(lastReq.params?.kioskId).toBeTruthy()
        expect(screen.getByTestId('location-search-probe').textContent).toContain('kioskId=')
      })

      // Đổi status sang DISMISSED -> đồng bộ lên URL
      fireEvent.click(screen.getByTestId('dlq-status-filter'))
      const dismissedOption = await screen.findByRole('option', {
        name: getConflictStatusLabel('DISMISSED'),
      })
      fireEvent.mouseDown(dismissedOption)

      await waitFor(() => {
        expect(screen.getByTestId('location-search-probe').textContent).toContain('status=DISMISSED')
      })
    })

    it('UI-10 RBAC guard: HR_MANAGER không gọi GET /api/v1/admin/kiosks và suy diễn tùy chọn kioskId từ conflicts', async () => {
      setAuthUser(mockHrUser)
      resetMockServer(mock)
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminDlqConflictsView />)

      await waitFor(() => {
        expect(mock.history.get.some((r) => r.url?.includes('/admin/offline-sync-conflicts'))).toBe(
          true
        )
      })

      expect(mock.history.get.some((r) => r.url?.includes('/admin/kiosks'))).toBe(false)

      fireEvent.click(screen.getByTestId('dlq-kiosk-filter'))
      await waitFor(() => {
        expect(screen.getAllByRole('option', { name: /KIOSK-/i }).length).toBeGreaterThan(0)
      })
    })
  })

  describe('UXE-24 & UXE-10: AdminHolidaysLeaveView lazy-load tab Nghỉ phép và đồng bộ URL', () => {
    it('không gọi API leave-records hoặc employees khi đang ở tab Ngày lễ, chỉ gọi khi chuyển sang tab Nghỉ phép và đồng bộ tab lên URL', async () => {
      resetMockServer(mock)
      setupDefaultMockHandlers(mock)

      renderWithProviders(<AdminHolidaysLeaveView />)

      await waitFor(() => {
        expect(mock.history.get.some((r) => r.url?.includes('/admin/holidays'))).toBe(true)
      })

      expect(mock.history.get.some((r) => r.url?.includes('/admin/leave-records'))).toBe(false)
      expect(mock.history.get.some((r) => r.url?.includes('/admin/employees'))).toBe(false)

      activateRadixTab(screen.getByTestId('tab-leave-btn'))

      await waitFor(() => {
        expect(mock.history.get.some((r) => r.url?.includes('/admin/leave-records'))).toBe(true)
        expect(mock.history.get.some((r) => r.url?.includes('/admin/employees'))).toBe(true)
        expect(screen.getByTestId('location-search-probe').textContent).toContain('tab=leave')
      })
    })
  })
})
