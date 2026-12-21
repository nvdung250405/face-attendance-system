/**
 * Integration & Unit Tests cho Bảng Chấm Công HR Trực Tiếp
 * (SOL-WEB-004, BLD-WEB-015, DD-WEB-014, TASK-WEB-019).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import type MockAdapter from 'axios-mock-adapter'
import { createQueryClient } from '@/services/queryClient'
import { AdminAttendanceView } from '@/views/admin/AdminAttendanceView'
import { AttendanceKpiStrip } from '@/components/attendance'
import { TooltipProvider } from '@/components/ui'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { attendanceService } from '@/services/attendanceService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { reportExportService } from '@/services/reportExportService'
import * as useLiveAttendanceModule from '@/services/hooks/useLiveAttendance'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type { AttendanceRecord, AttendanceStats, UserProfile, PageResponse } from '@/types'

const renderAdminAttendance = () => {
  const qc = createQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <AdminAttendanceView />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>
  )
}

const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'HR-001',
  fullName: 'Nguyễn Quản Trị Nhân Sự',
  email: 'hr.manager@company.com',
  role: 'HR_MANAGER',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: true,
  hasPin: true,
  department: 'Phòng Nhân sự',
}

const mockStats: AttendanceStats = {
  date: '2026-10-14',
  totalActiveEmployees: 128,
  checkedInCount: 96,
  totalEmployees: 128,
  presentCount: 96,
  onTimeCount: 88,
  lateCount: 8,
  absentCount: 32,
  onLeaveCount: 0,
  incompleteCount: 0,
  openDlqCount: 0,
}

const mockRecords: AttendanceRecord[] = [
  {
    id: 201,
    recordId: 201,
    userId: 2001,
    employeeId: 2001,
    employeeCode: 'NV-2001',
    fullName: 'Hoàng Kim Chi',
    department: 'Khối Công nghệ',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-14T08:10:00.000+07:00',
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: '2026-10-14',
    punchType: 'CHECK_IN',
    verificationMethod: 'VERIFICATION_FACE',
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    kioskId: 'KSK-HQ-01',
  },
  {
    id: 202,
    recordId: 202,
    userId: 2002,
    employeeId: 2002,
    employeeCode: 'NV-2002',
    fullName: 'Vũ Đức Đam',
    department: 'Khối Kinh doanh',
    captureSource: 'KIOSK_PIN',
    punchTimestamp: '2026-10-14T08:35:00.000+07:00',
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: '2026-10-14',
    punchType: 'CHECK_IN',
    verificationMethod: 'VERIFICATION_PIN',
    status: 'LATE',
    lateMinutes: 5,
    overtimeMinutes: 0,
    isOfflineSync: false,
    kioskId: 'KSK-HQ-02',
  },
  {
    id: 203,
    recordId: 203,
    userId: 2003,
    employeeId: 2003,
    employeeCode: 'NV-2003',
    fullName: 'Đặng Mai Phương',
    department: 'Khối Tài chính',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-14T08:02:00.000+07:00',
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: '2026-10-14',
    punchType: 'CHECK_IN',
    verificationMethod: 'VERIFICATION_FACE',
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    kioskId: 'KSK-HQ-01',
  },
]

const mockPageResponse: PageResponse<AttendanceRecord> = {
  content: mockRecords,
  totalElements: 3,
  totalPages: 1,
  size: 50,
  page: 0,
  first: true,
  last: true,
}

describe('Bảng Chấm Công HR Trực Tiếp (TASK-WEB-019)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)

    useAuthStore.setState({
      session: {
        accessToken: 'mock-hr-access-token',
        refreshToken: 'mock-hr-refresh-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: mockAdminUser,
      },
      user: mockAdminUser,
      isAuthenticated: true,
    })

    vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue(mockPageResponse)
    vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValue(mockStats)
    vi.spyOn(reportExportService, 'exportTimesheetReport').mockResolvedValue({
      blob: new Blob(['mock content'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      filename: 'bang-cham-cong-2026-10.xlsx',
    })

    // Mặc định mock useLiveAttendance để tránh kết nối SockJS thật
    vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation(() => {
      return {
        latestEvents: [],
        isConnected: true,
        connectionState: 'CONNECTED',
        clearEvents: vi.fn(),
      }
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    restoreMockServer(mock)
  })

  it('1. Hiển thị tiêu đề, thẻ KPI, thanh công cụ bộ lọc và dữ liệu ban đầu', async () => {
    renderAdminAttendance()

    // Tiêu đề trang
    expect(screen.getByText('Chấm công & Báo cáo')).toBeTruthy()

    // 4 KPI Cards
    await waitFor(() => {
      expect(screen.getByText('Lượt chấm công hôm nay')).toBeTruthy()
      expect(screen.getByTestId('kpi-today-ontime')).toBeTruthy()
      expect(screen.getByTestId('kpi-today-late')).toBeTruthy()
      expect(screen.getByTestId('kpi-face-ratio')).toBeTruthy()
    })

    // Dữ liệu bảng từ REST API
    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
      expect(screen.getByText('Vũ Đức Đam')).toBeTruthy()
      expect(screen.getByText('Đặng Mai Phương')).toBeTruthy()
    })
  })

  it('2. Chèn dòng mới lên đầu bảng và kích hoạt Green Flash trong 3 giây khi nhận sự kiện STOMP (BLD-WEB-015, DD-WEB-014)', async () => {
    let capturedCallback: ((record: AttendanceRecord) => void) | undefined

    vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((options) => {
      capturedCallback = options?.onRecordReceived
      return {
        latestEvents: [],
        isConnected: true,
        connectionState: 'CONNECTED',
        clearEvents: vi.fn(),
      }
    })

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    expect(capturedCallback).toBeDefined()

    // Khởi tạo fake timers SAU KHI render ban đầu xong
    vi.useFakeTimers()

    const incomingStompRecord: AttendanceRecord = {
      id: 999,
      recordId: 999,
      userId: 9999,
      employeeId: 9999,
      employeeCode: 'NV-9999',
      fullName: 'Phạm Nhật Vượng',
      department: 'Khối Điều hành',
      captureSource: 'KIOSK_FACE',
      punchTimestamp: '2026-10-14T08:50:00.000+07:00',
      siteTimezone: 'Asia/Ho_Chi_Minh',
      workDate: '2026-10-14',
      punchType: 'CHECK_IN',
      verificationMethod: 'VERIFICATION_FACE',
      status: 'ON_TIME',
      lateMinutes: 0,
      overtimeMinutes: 0,
      isOfflineSync: false,
      kioskId: 'KSK-HQ-VIP',
    }

    // Gửi sự kiện STOMP
    act(() => {
      capturedCallback!(incomingStompRecord)
    })

    // Kiểm tra dòng mới xuất hiện ngay lập tức
    expect(screen.getByText('Phạm Nhật Vượng')).toBeTruthy()

    // Kiểm tra thẻ tr hoặc row có highlight ring-emerald-400
    const newRow = screen.getByText('Phạm Nhật Vượng').closest('tr')
    expect(newRow?.className).toContain('ring-emerald-400')

    // Tua 2900ms -> Vẫn còn hiệu ứng highlight
    act(() => {
      vi.advanceTimersByTime(2900)
    })
    expect(newRow?.className).toContain('ring-emerald-400')

    // Sau khi đủ 3000ms -> Hiệu ứng flash biến mất (DD-WEB-014)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(newRow?.className).not.toContain('ring-emerald-400')

    vi.useRealTimers()
  })

  it('3. Tạm dừng Live Mode gom bản ghi mới vào hàng chờ, hiển thị badge và xả khi tiếp tục', async () => {
    let capturedCallback: ((record: AttendanceRecord) => void) | undefined

    vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((options) => {
      capturedCallback = options?.onRecordReceived
      return {
        latestEvents: [],
        isConnected: true,
        connectionState: 'CONNECTED',
        clearEvents: vi.fn(),
      }
    })

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    // Bấm nút Tạm dừng (Pause Live Stream)
    const toggleButton = screen.getByTestId('toggle-live-mode-btn')
    fireEvent.click(toggleButton)

    // Xác nhận trạng thái TẠM DỪNG
    expect(screen.getByText(/Tạm dừng trực tiếp/i)).toBeTruthy()

    // Nhận bản ghi STOMP trong lúc tạm dừng
    const queuedRecord: AttendanceRecord = {
      id: 777,
      recordId: 777,
      userId: 7777,
      employeeId: 7777,
      employeeCode: 'NV-7777',
      fullName: 'Bản Ghi Chờ Điểm Danh',
      department: 'Khối Nhân sự',
      captureSource: 'KIOSK_FACE',
      punchTimestamp: '2026-10-14T08:55:00.000+07:00',
      siteTimezone: 'Asia/Ho_Chi_Minh',
      workDate: '2026-10-14',
      punchType: 'CHECK_IN',
      verificationMethod: 'VERIFICATION_FACE',
      status: 'ON_TIME',
      lateMinutes: 0,
      overtimeMinutes: 0,
      isOfflineSync: false,
      kioskId: 'KSK-HQ-01',
    }

    act(() => {
      capturedCallback!(queuedRecord)
    })

    // Bản ghi chưa xuất hiện trên bảng để tránh ngắt quãng HR đang tra cứu
    expect(screen.queryByText('Bản Ghi Chờ Điểm Danh')).toBeNull()

    // Nút badge "+1 bản ghi mới" xuất hiện
    const applyBadgeButton = screen.getByTestId('flush-pending-btn')
    expect(applyBadgeButton).toBeTruthy()
    expect(applyBadgeButton.textContent).toContain('+1 bản ghi mới')

    // Bấm vào badge để chèn bản ghi chờ vào bảng
    fireEvent.click(applyBadgeButton)

    // Lúc này bản ghi đã xuất hiện trên bảng
    expect(screen.getByText('Bản Ghi Chờ Điểm Danh')).toBeTruthy()
  })

  it('4. Lọc dữ liệu theo nhân sự (filter-user-combobox) và không còn filter-keyword-input', async () => {
    vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue([
      {
        id: 2001,
        employeeCode: 'NV-2001',
        fullName: 'Hoàng Kim Chi',
        email: 'chi.hk@company.com',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        departmentName: 'Khối Công nghệ',
        siteId: 1,
      },
      {
        id: 2002,
        employeeCode: 'NV-2002',
        fullName: 'Vũ Đức Đam',
        email: 'dam.vd@company.com',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        departmentName: 'Khối Kinh doanh',
        siteId: 1,
      },
    ])
    vi.mocked(attendanceService.getAdminAttendance).mockImplementation(async (params) => {
      const filtered = params?.userId
        ? mockRecords.filter((r) => r.userId === params.userId)
        : mockRecords
      return {
        ...mockPageResponse,
        content: filtered,
        totalElements: filtered.length,
      }
    })

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
      expect(screen.getByText('Vũ Đức Đam')).toBeTruthy()
    })

    expect(screen.queryByTestId('filter-keyword-input')).toBeNull()

    const userCombobox = screen.getByTestId('filter-user-combobox')
    fireEvent.click(userCombobox)
    fireEvent.change(screen.getByTestId('filter-user-combobox-search'), {
      target: { value: 'Hoàng Kim' },
    })

    const option = await screen.findByText(/NV-2001 — Hoàng Kim Chi/)
    fireEvent.mouseDown(option)

    await waitFor(() => {
      expect(attendanceService.getAdminAttendance).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 2001 })
      )
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
      expect(screen.queryByText('Vũ Đức Đam')).toBeNull()
    })
  })

  it('5. Lọc dữ liệu theo Trạng thái (ON_TIME, LATE) và Nguồn chấm công (KIOSK_FACE / KIOSK_PIN)', async () => {
    vi.mocked(attendanceService.getAdminAttendance).mockImplementation(async (params) => {
      const filtered = params?.captureSource
        ? mockRecords.filter((r) => r.captureSource === params.captureSource)
        : mockRecords
      return {
        ...mockPageResponse,
        content: filtered,
        totalElements: filtered.length,
      }
    })

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
      expect(screen.getByText('Vũ Đức Đam')).toBeTruthy()
    })

    // Lọc theo nguồn chấm công KIOSK_FACE
    fireEvent.click(screen.getByTestId('filter-method-select'))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Khuôn mặt tại trạm' }))

    await waitFor(() => {
      expect(attendanceService.getAdminAttendance).toHaveBeenCalledWith(
        expect.objectContaining({ captureSource: 'KIOSK_FACE' })
      )
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
      expect(screen.getByText('Đặng Mai Phương')).toBeTruthy()
      expect(screen.queryByText('Vũ Đức Đam')).toBeNull()
    })

    // Đổi sang lọc KIOSK_PIN
    fireEvent.click(screen.getByTestId('filter-method-select'))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Mã PIN tại trạm' }))
    await waitFor(() => {
      expect(attendanceService.getAdminAttendance).toHaveBeenCalledWith(
        expect.objectContaining({ captureSource: 'KIOSK_PIN' })
      )
      expect(screen.getByText('Vũ Đức Đam')).toBeTruthy()
      expect(screen.queryByText('Hoàng Kim Chi')).toBeNull()
    })
  })

  it('6. Nút "Xóa bộ lọc" xóa toàn bộ các trường bộ lọc', async () => {
    vi.spyOn(adminEmployeeService, 'getAllEmployees').mockResolvedValue([
      {
        id: 2001,
        employeeCode: 'NV-2001',
        fullName: 'Hoàng Kim Chi',
        email: 'chi.hk@company.com',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        departmentName: 'Khối Công nghệ',
        siteId: 1,
      },
    ])

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    const userCombobox = screen.getByTestId('filter-user-combobox')
    fireEvent.click(userCombobox)
    fireEvent.change(screen.getByTestId('filter-user-combobox-search'), {
      target: { value: 'NV-2001' },
    })
    const option = await screen.findByText(/NV-2001 — Hoàng Kim Chi/)
    fireEvent.mouseDown(option)

    // Nút Xóa bộ lọc xuất hiện khi hasActiveFilters = true
    const resetButton = await screen.findByTestId('reset-filters-btn')
    expect(resetButton).toBeTruthy()

    fireEvent.click(resetButton)

    // Ô chọn nhân sự được đưa về rỗng
    await waitFor(() => {
      expect(userCombobox.textContent).toContain('Tất cả nhân sự')
    })
  })

  it('7. Nút "Xuất Báo Cáo" kích hoạt xuất tệp Excel qua reportExportService', async () => {
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    const exportButton = screen.getByTestId('export-attendance-report-btn')
    fireEvent.click(exportButton)

    await waitFor(() => {
      expect(reportExportService.exportTimesheetReport).toHaveBeenCalledTimes(1)
    })
  })

  it('8. Nút "Làm mới" gọi lại API tải danh sách chấm công', async () => {
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    const refreshButton = screen.getByTestId('refresh-attendance-btn')
    fireEvent.click(refreshButton)

    await waitFor(() => {
      expect(attendanceService.getAdminAttendance).toHaveBeenCalledTimes(2)
    })
  })

  it('9. Mở CreateManualAttendanceModal và gửi bổ sung bản ghi chấm công thủ công thành công', async () => {
    const createSpy = vi.spyOn(attendanceService, 'createManualAttendance')

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    fireEvent.click(screen.getByTestId('open-create-manual-attendance-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('create-manual-attendance-modal')).toBeTruthy()
    })

    const userSelect = screen.getByTestId('manual-user-select') as HTMLButtonElement
    await waitFor(() => {
      expect(userSelect.disabled).toBe(false)
    })
    fireEvent.click(userSelect)
    await waitFor(() => {
      expect(screen.getByTestId('manual-user-select-listbox')).toBeTruthy()
    })
    const userSearch = screen.getByTestId('manual-user-select-search')
    fireEvent.keyDown(userSearch, { key: 'ArrowDown' })
    fireEvent.keyDown(userSearch, { key: 'Enter' })
    fireEvent.change(screen.getByTestId('manual-punch-type-select'), {
      target: { value: 'CHECK_IN' },
    })
    fireEvent.change(screen.getByTestId('manual-punch-timestamp-input'), {
      target: { value: '2026-10-14T08:05' },
    })
    fireEvent.change(screen.getByTestId('manual-reason-input'), {
      target: { value: 'Bổ sung lượt quẹt do sự cố mất điện trạm Kiosk' },
    })

    fireEvent.click(screen.getByTestId('submit-manual-attendance-btn'))

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 2,
          punchType: 'CHECK_IN',
          reason: 'Bổ sung lượt quẹt do sự cố mất điện trạm Kiosk',
        })
      )
    })

    await waitFor(() => {
      expect(screen.queryByTestId('create-manual-attendance-modal')).toBeNull()
    })
  })

  it('10. Nhấp vào một dòng bảng mở AttendanceDetailDrawer và hiển thị chuỗi lịch sử từ GET /admin/attendance/{id}/history', async () => {
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    fireEvent.click(screen.getByText('Hoàng Kim Chi'))

    await waitFor(() => {
      expect(screen.getByTestId('attendance-detail-drawer')).toBeTruthy()
      expect(screen.getByText('Bản ghi #201')).toBeTruthy()
    })

    await waitFor(() => {
      expect(screen.getByTestId('attendance-history-timeline')).toBeTruthy()
    })

    const historyGetCalls = mock.history.get.filter((req) =>
      req.url?.includes('/admin/attendance/201/history')
    )
    expect(historyGetCalls.length).toBeGreaterThanOrEqual(1)
  })

  it('11. Hiển thị nút Thử lại khi tải danh sách điểm danh thất bại và gọi lại API khi nhấn', async () => {
    vi.mocked(attendanceService.getAdminAttendance).mockRejectedValue(new Error('503'))

    renderAdminAttendance()

    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toBeTruthy()
        expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy()
      },
      { timeout: 3000 }
    )

    vi.mocked(attendanceService.getAdminAttendance).mockResolvedValueOnce(mockPageResponse)
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })
  })

  it('12. CreateManualAttendanceModal gắn aria-invalid và aria-describedby khi thiếu trường bắt buộc (UXE-05)', async () => {
    vi.spyOn(attendanceService, 'createManualAttendance').mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 422,
        data: {
          message: 'Dữ liệu không hợp lệ',
          errors: {
            userId: 'Vui lòng chọn nhân sự.',
            reason: 'Lý do quá ngắn.',
          },
        },
      },
    })

    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    fireEvent.click(screen.getByTestId('open-create-manual-attendance-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('create-manual-attendance-modal')).toBeTruthy()
    })

    const userSelect = screen.getByTestId('manual-user-select') as HTMLButtonElement
    await waitFor(() => {
      expect(userSelect.disabled).toBe(false)
    })
    fireEvent.click(userSelect)
    await waitFor(() => {
      expect(screen.getByTestId('manual-user-select-listbox')).toBeTruthy()
    })
    const userSearch = screen.getByTestId('manual-user-select-search')
    fireEvent.keyDown(userSearch, { key: 'ArrowDown' })
    fireEvent.keyDown(userSearch, { key: 'Enter' })
    fireEvent.change(screen.getByTestId('manual-reason-input'), {
      target: { value: 'Lý do hợp lệ đủ mười ký tự để test lỗi 422' },
    })
    fireEvent.click(screen.getByTestId('submit-manual-attendance-btn'))

    await waitFor(() => {
      const selectEl = screen.getByTestId('manual-user-select')
      const reasonEl = screen.getByTestId('manual-reason-input')
      expect(selectEl.getAttribute('aria-invalid')).toBe('true')
      expect(reasonEl.getAttribute('aria-invalid')).toBe('true')
      const selectDesc = selectEl.getAttribute('aria-describedby')
      const reasonDesc = reasonEl.getAttribute('aria-describedby')
      expect(selectDesc).toBeTruthy()
      expect(reasonDesc).toBeTruthy()
      expect(document.getElementById(selectDesc!)).toBeTruthy()
      expect(document.getElementById(reasonDesc!)).toBeTruthy()
    })
  })

  it('13. UXE-11 & UXE-10: SearchableCombobox (ArrowDown/Enter/Escape) chọn nhân sự gửi userId tới GET /api/v1/admin/attendance', async () => {
    const getAdminSpy = vi.spyOn(attendanceService, 'getAdminAttendance')
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    const combobox = screen.getByTestId('filter-user-combobox')
    fireEvent.click(combobox)

    await waitFor(() => {
      expect(screen.getByTestId('filter-user-combobox-listbox')).toBeTruthy()
    })

    // Nhấn Escape đóng listbox
    fireEvent.keyDown(screen.getByTestId('filter-user-combobox-search'), { key: 'Escape' })
    expect(screen.queryByTestId('filter-user-combobox-listbox')).toBeNull()

    // Mở lại, gõ lọc và dùng ArrowDown + Enter để chọn nhân sự
    fireEvent.click(combobox)
    await waitFor(() => {
      expect(screen.getByTestId('filter-user-combobox-listbox')).toBeTruthy()
    })
    const searchInput = screen.getByTestId('filter-user-combobox-search')
    fireEvent.change(searchInput, { target: { value: 'NV-1042' } })
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' })
    fireEvent.keyDown(searchInput, { key: 'Enter' })

    await waitFor(() => {
      expect(getAdminSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: expect.any(Number),
        })
      )
    })
  })

  it('14. UI-03: SearchableCombobox lọc theo cơ sở (focus + mouseDown trên role="option") gửi siteId', async () => {
    const getAdminSpy = vi.spyOn(attendanceService, 'getAdminAttendance')
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    const siteCombobox = screen.getByTestId('filter-site-select')
    fireEvent.click(siteCombobox)

    const listbox = await screen.findByTestId('filter-site-select-listbox')
    const options = listbox.querySelectorAll('[role="option"]')
    expect(options.length).toBeGreaterThan(0)
    fireEvent.mouseDown(options[0])

    await waitFor(() => {
      expect(getAdminSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          siteId: expect.any(Number),
        })
      )
    })
  })

  it('15. P1-MIN-03 & P1-MIN-04: InlineErrorBanner hiển thị phía trên KPI khi lỗi và AttendanceKpiStrip render skeleton khi isLoading', async () => {
    vi.spyOn(attendanceService, 'getAdminAttendance').mockRejectedValue(new Error('Network error'))
    renderAdminAttendance()

    const banner = await screen.findByTestId('inline-error-banner', {}, { timeout: 3000 })
    const kpiPunches = screen.getByTestId('kpi-today-punches')
    expect(banner.compareDocumentPosition(kpiPunches) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const { container } = render(
      <AttendanceKpiStrip summary={null} totalElements={0} faceRecognitionRatio="0%" isLoading={true} />
    )
    expect(container.querySelectorAll('.animate-pulse').length).toBe(4)
  })

  it('16. Tooltip nút Chỉnh sửa hàng loạt bị khóa khi chọn dòng của chính mình', async () => {
    vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue({
      ...mockPageResponse,
      content: [
        { ...mockRecords[0], userId: 1, employeeId: 1 },
        mockRecords[1],
      ],
    })
    renderAdminAttendance()

    await waitFor(() => {
      expect(screen.getByText('Hoàng Kim Chi')).toBeTruthy()
    })

    // Tích chọn dòng của chính người dùng đang đăng nhập (userId: 1 -> record id: 201)
    fireEvent.click(screen.getByTestId('select-record-checkbox-201'))

    const trigger = await screen.findByTestId('bulk-adjust-disabled-tooltip-trigger')
    expect(trigger.getAttribute('tabindex')).toBe('0')
    const bulkBtn = screen.getByTestId('bulk-adjust-trigger-btn') as HTMLButtonElement
    expect(bulkBtn.disabled).toBe(true)

    fireEvent.focus(trigger)
    const tooltips = await screen.findAllByRole('tooltip')
    expect(
      tooltips.some((el) =>
        el.textContent?.includes('Không thể tự điều chỉnh bản ghi của chính mình')
      )
    ).toBe(true)
  })
})
