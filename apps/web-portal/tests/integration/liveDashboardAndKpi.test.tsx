/**
 * Integration & Unit Tests cho Bảng Điều Khiển Chấm Công Trực Tiếp & Thẻ KPI
 * (UXD-WEB-003, UXD-WEB-004, UI-WEB-003, DD-WEB-007, DD-WEB-014, BLD-WEB-006, TASK-WEB-010).
 */

import { useState } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import type MockAdapter from 'axios-mock-adapter'
import { createQueryClient } from '@/services/queryClient'
import { formatLocalDateISO } from '@/utils/date'
import { KpiCardsGrid } from '@/components/dashboard/KpiCardsGrid'
import { LiveAttendanceTable } from '@/components/dashboard/LiveAttendanceTable'
import { AdminDashboardView } from '@/views/admin/AdminDashboardView'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { attendanceService } from '@/services/attendanceService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import * as useLiveAttendanceModule from '@/services/hooks/useLiveAttendance'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type { AttendanceRecord, AttendanceStats, UserProfile } from '@/types'

const renderAdminDashboard = (initialEntries: string[] = ['/']) => {
  const qc = createQueryClient()
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <AdminDashboardView />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'ADM-001',
  fullName: 'Quản trị viên Nhân sự',
  email: 'hr.admin@company.com',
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
  totalActiveEmployees: 120,
  checkedInCount: 100,
  totalEmployees: 120,
  presentCount: 100,
  onTimeCount: 92,
  lateCount: 8,
  absentCount: 20,
  onLeaveCount: 0,
  incompleteCount: 0,
  openDlqCount: 0,
}

const mockRecords: AttendanceRecord[] = [
  {
    id: 101,
    recordId: 101,
    userId: 1001,
    employeeId: 1001,
    employeeCode: 'NV-1001',
    fullName: 'Trần Văn An',
    department: 'Khối Công nghệ',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-14T08:15:30.000+07:00',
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
    id: 102,
    recordId: 102,
    userId: 1002,
    employeeId: 1002,
    employeeCode: 'NV-1002',
    fullName: 'Lê Thị Bích',
    department: 'Khối Kinh doanh',
    captureSource: 'KIOSK_PIN',
    punchTimestamp: '2026-10-14T08:35:10.000+07:00',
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
    id: 103,
    recordId: 103,
    userId: 1003,
    employeeId: 1003,
    employeeCode: 'NV-1003',
    fullName: 'Phạm Minh Châu',
    department: 'Khối Tài chính',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-14T08:05:00.000+07:00',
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

describe('Bảng Chấm Công Trực Tiếp & Thẻ KPI (TASK-WEB-010)', () => {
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
        user: { ...mockAdminUser },
      },
      user: { ...mockAdminUser },
      isAuthenticated: true,
      isInitialized: true,
    })

    vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValue({ ...mockStats })
    vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue({
      content: [...mockRecords],
      page: 0,
      size: 50,
      totalElements: mockRecords.length,
      totalPages: 1,
      first: true,
      last: true,
    })

    vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation(() => {
      return {
        latestEvents: [],
        isConnected: true,
        clearEvents: vi.fn(),
      }
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreMockServer(mock)
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 1. KpiCardsGrid Tests (UXD-WEB-003)
  // ────────────────────────────────────────────────────────────────────────────
  describe('1. KpiCardsGrid Component (Lưới 4 Thẻ Chỉ Số KPI)', () => {
    it('render đầy đủ 4 thẻ KPI với số liệu và tỷ lệ phần trăm chính xác', () => {
      render(<KpiCardsGrid stats={mockStats} />)

      // Thẻ 1: Tổng nhân sự
      expect(screen.getByTestId('kpi-total-employees').textContent).toBe('120')

      // Thẻ 2: Đã có mặt
      expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
      // Tỷ lệ có mặt = 100 / 120 = 83%
      expect(screen.getByTestId('kpi-present-percentage').textContent).toBe('83%')
      expect(screen.getByText(/Đúng giờ:/i)).toBeTruthy()

      // Thẻ 3: Đi muộn
      expect(screen.getByTestId('kpi-late-count').textContent).toBe('8')

      // Thẻ 4: Chưa đến
      expect(screen.getByTestId('kpi-absent-count').textContent).toBe('20')
    })

    it('hiển thị trạng thái loading bằng skeleton block khi isLoading = true (UXE-33)', () => {
      render(<KpiCardsGrid stats={mockStats} isLoading={true} />)

      const ids = [
        'kpi-total-employees',
        'kpi-present-count',
        'kpi-late-count',
        'kpi-absent-count',
      ]
      for (const id of ids) {
        const el = screen.getByTestId(id)
        expect(el.textContent).toBe('')
        const skeleton = el.querySelector('.animate-pulse')
        expect(skeleton).toBeTruthy()
        expect(skeleton?.className).toContain('h-9')
        expect(skeleton?.className).toContain('w-16')
      }
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 2. LiveAttendanceTable Tests (UXD-WEB-004, DD-WEB-014)
  // ────────────────────────────────────────────────────────────────────────────
  describe('2. LiveAttendanceTable Component (Bảng Chấm Công Trực Tiếp)', () => {
    it('render danh sách bản ghi điểm danh và thông tin sự kiện', () => {
      render(
        <LiveAttendanceTable
          records={mockRecords}
          highlightedRecordId={null}
        />
      )

      // Dữ liệu dòng
      expect(screen.getByText('NV-1001')).toBeTruthy()
      expect(screen.getByText('Trần Văn An')).toBeTruthy()
      expect(screen.getAllByText('Khối Công nghệ')[0]).toBeTruthy()
      expect(screen.getAllByText('Khuôn mặt tại trạm')[0]).toBeTruthy()
      expect(screen.getAllByText('Đúng giờ')[0]).toBeTruthy()

      expect(screen.getByText('NV-1002')).toBeTruthy()
      expect(screen.getByText('Mã PIN tại trạm')).toBeTruthy()
      expect(screen.getByText(/Đi muộn \(5p\)/i)).toBeTruthy()
    })

    it('hỗ trợ mở chi tiết qua nút liên kết bàn phím ở cột Mã NV (UXE-01)', () => {
      const handleRowClick = vi.fn()
      render(
        <LiveAttendanceTable
          records={mockRecords}
          onRowClick={handleRowClick}
          highlightedRecordId={null}
        />
      )

      const triggerBtn = screen.getByRole('button', { name: 'NV-1001' })
      fireEvent.click(triggerBtn)
      expect(handleRowClick).toHaveBeenCalledTimes(1)
      expect(handleRowClick).toHaveBeenCalledWith(mockRecords[0])
    })

    it('không lặp badge live-connection-badge trên tiêu đề bảng và hỗ trợ prop title tùy biến', () => {
      render(
        <LiveAttendanceTable
          title="Danh sách lượt chấm công"
          records={mockRecords}
          isConnected={false}
        />
      )
      expect(screen.queryByTestId('live-connection-badge')).toBeNull()
      expect(screen.getByRole('heading', { level: 2, name: 'Danh sách lượt chấm công' })).toBeTruthy()
      expect(screen.getByText('Giờ chấm')).toBeTruthy()
      expect(screen.getByText('Loại lượt')).toBeTruthy()
      expect(screen.queryByText('Giờ Quẹt')).toBeNull()
      expect(screen.getByTestId('live-filter-status').className).toContain('h-9')
      expect(screen.getByTestId('live-filter-status').className).not.toContain('sm:h-8')
      fireEvent.change(screen.getByTestId('live-filter-status'), { target: { value: 'LATE' } })
      const clearBtn = screen.getByTestId('live-clear-filters-btn')
      expect(clearBtn.className).toContain('h-9')
      expect(clearBtn.className).not.toContain('sm:h-8')
    })

    it('tránh chồng lấn giữa cột checkbox sticky left-0 và cột Giờ Quẹt (UXE-17)', () => {
      render(
        <LiveAttendanceTable
          records={mockRecords}
          selectedRecordIds={[]}
          onToggleSelectRecord={vi.fn()}
          onToggleSelectAll={vi.fn()}
        />
      )

      const checkboxCell = screen.getByTestId('select-record-checkbox-101').closest('td')
      expect(checkboxCell?.className).toContain('sticky')
      expect(checkboxCell?.className).toContain('left-0')

      const row = screen.getByTestId('attendance-row-101')
      const timeCell = row.querySelectorAll('td')[1]
      expect(timeCell.className).toContain('sticky')
      expect(timeCell.className).toContain('left-10')
    })

    it('kích hoạt hiệu ứng chớp sáng Green Flash (1.5s) trên hàng được chỉ định', () => {
      render(
        <LiveAttendanceTable
          records={mockRecords}
          isConnected={true}
          highlightedRecordId={101}
        />
      )

      const row = screen.getByTestId('attendance-row-101')
      expect(row.className).toContain('bg-emerald-50')
      expect(row.className).toContain('ring-emerald-400')
    })

    it('lọc dữ liệu theo từ khóa tìm kiếm (Mã NV hoặc Họ Tên)', async () => {
      render(
        <LiveAttendanceTable
          records={mockRecords}
          isConnected={true}
          highlightedRecordId={null}
        />
      )

      const searchInput = screen.getByTestId('live-search-input')
      fireEvent.change(searchInput, { target: { value: 'Bích' } })

      await waitFor(() => {
        expect(screen.getByText('Lê Thị Bích')).toBeTruthy()
        expect(screen.queryByText('Trần Văn An')).toBeNull()
        expect(screen.queryByText('Phạm Minh Châu')).toBeNull()
      })
    })

    it('lọc dữ liệu theo phòng ban và trạng thái', () => {
      render(
        <LiveAttendanceTable
          records={mockRecords}
          isConnected={true}
          highlightedRecordId={null}
        />
      )

      const deptFilter = screen.getByTestId('live-filter-department')
      fireEvent.change(deptFilter, { target: { value: 'Khối Kinh doanh' } })

      expect(screen.getByText('Lê Thị Bích')).toBeTruthy()
      expect(screen.queryByText('Trần Văn An')).toBeNull()

      const statusFilter = screen.getByTestId('live-filter-status')
      fireEvent.change(statusFilter, { target: { value: 'ON_TIME' } })

      // Không có ai ở Khối Kinh doanh mà Đúng giờ
      expect(screen.getByText(/Chưa có lượt điểm danh nào phù hợp/i)).toBeTruthy()
    })

    it('render huy hiệu độ tin cậy confidenceScore và số phút tăng ca overtimeMinutes telemetry', () => {
      const recordsWithTelemetry: Array<AttendanceRecord & { confidenceScore?: number }> = [
        {
          id: 104,
          recordId: 104,
          userId: 1004,
          employeeId: 1004,
          employeeCode: 'NV-1004',
          fullName: 'Đỗ Văn Dũng',
          department: 'Khối Công nghệ',
          captureSource: 'KIOSK_FACE',
          punchTimestamp: '2026-10-14T19:30:00.000+07:00',
          siteTimezone: 'Asia/Ho_Chi_Minh',
          workDate: '2026-10-14',
          punchType: 'CHECK_OUT',
          verificationMethod: 'VERIFICATION_FACE',
          status: 'OVERTIME',
          lateMinutes: 0,
          overtimeMinutes: 45,
          isOfflineSync: false,
          confidenceScore: 0.962,
          kioskId: 'KSK-HQ-01',
        },
      ]

      render(<LiveAttendanceTable records={recordsWithTelemetry} />)

      expect(screen.getByTestId('confidence-badge-104').textContent).toBe('96%')
      expect(screen.getByTestId('overtime-badge-104').textContent).toBe('+45m OT')
    })

    it('render các cột telemetry riêng biệt khi showTelemetryColumns = true', () => {
      const recordsWithTelemetry: Array<AttendanceRecord & { confidenceScore?: number }> = [
        {
          id: 105,
          recordId: 105,
          userId: 1005,
          employeeId: 1005,
          employeeCode: 'NV-1005',
          fullName: 'Ngô Thanh Vân',
          department: 'Khối Kinh doanh',
          captureSource: 'KIOSK_FACE',
          punchTimestamp: '2026-10-14T20:00:00.000+07:00',
          siteTimezone: 'Asia/Ho_Chi_Minh',
          workDate: '2026-10-14',
          punchType: 'CHECK_OUT',
          verificationMethod: 'FACE_MATCH',
          status: 'OVERTIME',
          lateMinutes: 0,
          overtimeMinutes: 60,
          isOfflineSync: false,
          confidenceScore: 0.94,
          kioskId: 'KSK-HQ-02',
        },
      ]

      render(<LiveAttendanceTable records={recordsWithTelemetry} showTelemetryColumns={true} />)

      expect(screen.getByRole('columnheader', { name: 'Độ tin cậy' })).toBeTruthy()
      expect(screen.getByRole('columnheader', { name: 'Tăng ca' })).toBeTruthy()
      expect(screen.getByText('Tan ca')).toBeTruthy()
      expect(screen.getByTestId('confidence-badge-105').textContent).toBe('94%')
      expect(screen.getByTestId('overtime-badge-105').textContent).toBe('+60m OT')
    })

    it('hiển thị phương thức xác thực Khuôn mặt cho ARCFACE_512D (F-TECH-18)', () => {
      const arcfaceRecord: AttendanceRecord = {
        id: 106,
        recordId: 106,
        userId: 1006,
        employeeId: 1006,
        employeeCode: 'NV-1006',
        fullName: 'Lê ArcFace',
        department: 'Kỹ thuật',
        captureSource: 'KIOSK_FACE',
        punchTimestamp: '2026-10-14T08:00:00.000+07:00',
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: '2026-10-14',
        punchType: 'CHECK_IN',
        verificationMethod: 'ARCFACE_512D',
        status: 'ON_TIME',
        lateMinutes: 0,
        overtimeMinutes: 0,
        isOfflineSync: false,
        kioskId: 'KIOSK-01',
      }

      render(<LiveAttendanceTable records={[arcfaceRecord]} />)

      const row = screen.getByTestId('attendance-row-106')
      expect(row.textContent).toContain('Khuôn mặt')
      expect(row.textContent).not.toContain('Mã PIN')
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 3. AdminDashboardView Integration Tests (STOMP + KPI + Live Flash)
  // ────────────────────────────────────────────────────────────────────────────
  describe('3. AdminDashboardView Integration (STOMP Event & Realtime KPI Update)', () => {
    it('tải dữ liệu ban đầu từ REST và hiển thị cả KPI và bảng Live', async () => {
      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByText('Chấm công trực tiếp')).toBeTruthy()
        expect(screen.getByTestId('kpi-total-employees').textContent).toBe('120')
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
        expect(screen.getByTestId('kpi-late-count').textContent).toBe('8')
        expect(screen.getByTestId('kpi-absent-count').textContent).toBe('20')
      })

      // Dữ liệu bảng ban đầu
      expect(screen.getByText('Trần Văn An')).toBeTruthy()
      expect(screen.getByText('Lê Thị Bích')).toBeTruthy()
    })

    it('tự động chèn dòng mới lên đầu bảng và tăng bộ đếm KPI khi nhận tin STOMP', async () => {
      let registeredCallback: ((record: AttendanceRecord) => void) | undefined

      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((options) => {
        const [events, setEvents] = useState<AttendanceRecord[]>([])
        registeredCallback = (record: AttendanceRecord) => {
          setEvents((prev) => [record, ...prev])
          options?.onRecordReceived?.(record)
        }
        return {
          latestEvents: events,
          isConnected: true,
          clearEvents: vi.fn(),
        }
      })

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
      })

      expect(registeredCallback).toBeDefined()

      // Giả lập nhận bản tin STOMP mới: Nhân viên Đỗ Văn Dũng (Đúng giờ)
      const newStompRecord: AttendanceRecord = {
        id: 999,
        recordId: 999,
        userId: 1099,
        employeeId: 1099,
        employeeCode: 'NV-1099',
        fullName: 'Đỗ Văn Dũng',
        department: 'Khối Vận hành',
        captureSource: 'KIOSK_FACE',
        punchTimestamp: '2026-10-14T08:45:00.000+07:00',
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: formatLocalDateISO(new Date()),
        punchType: 'CHECK_IN',
        verificationMethod: 'VERIFICATION_FACE',
        status: 'ON_TIME',
        lateMinutes: 0,
        overtimeMinutes: 0,
        isOfflineSync: false,
        kioskId: 'KSK-HQ-01',
      }

      // Bắn sự kiện
      act(() => {
        registeredCallback?.(newStompRecord)
      })

      // 1. Kiểm tra bộ đếm KPI tăng tự động theo thời gian thực (DD-WEB-014)
      await waitFor(() => {
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('101') // 100 + 1
      })
      // Đúng giờ tăng 92 -> 93
      expect(screen.getByText(/Đúng giờ:/i).textContent).toContain('93')
      // Chưa đến giảm 20 -> 19
      expect(screen.getByTestId('kpi-absent-count').textContent).toBe('19')

      // 2. Kiểm tra dòng mới xuất hiện với hiệu ứng Green Flash
      expect(screen.getByText('Đỗ Văn Dũng')).toBeTruthy()
      const newRow = screen.getByTestId('attendance-row-999')
      expect(newRow.className).toContain('bg-emerald-50')
    })

    it('nhận sự kiện STOMP đi muộn: tăng đồng thời presentCount và lateCount', async () => {
      let registeredCallback: ((record: AttendanceRecord) => void) | undefined

      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((options) => {
        const [events, setEvents] = useState<AttendanceRecord[]>([])
        registeredCallback = (record: AttendanceRecord) => {
          setEvents((prev) => [record, ...prev])
          options?.onRecordReceived?.(record)
        }
        return {
          latestEvents: events,
          isConnected: true,
          clearEvents: vi.fn(),
        }
      })

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('kpi-late-count').textContent).toBe('8')
      })

      // Bản tin STOMP đi muộn
      const lateRecord: AttendanceRecord = {
        id: 888,
        recordId: 888,
        userId: 1088,
        employeeId: 1088,
        employeeCode: 'NV-1088',
        fullName: 'Hoàng Văn Em',
        department: 'Khối Kỹ thuật',
        captureSource: 'KIOSK_FACE',
        punchTimestamp: '2026-10-14T09:10:00.000+07:00',
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: formatLocalDateISO(new Date()),
        punchType: 'CHECK_IN',
        verificationMethod: 'VERIFICATION_FACE',
        status: 'LATE',
        lateMinutes: 40,
        overtimeMinutes: 0,
        isOfflineSync: false,
        kioskId: 'KSK-HQ-02',
      }

      act(() => {
        registeredCallback?.(lateRecord)
      })

      await waitFor(() => {
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('101')
      })
      expect(screen.getByTestId('kpi-late-count').textContent).toBe('9') // 8 + 1
    })

    it('nút Làm mới gọi lại API tải dữ liệu và clearEvents xóa buffer STOMP (F-TECH-02)', async () => {
      const clearEventsSpy = vi.fn()
      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation(() => ({
        latestEvents: [],
        isConnected: true,
        clearEvents: clearEventsSpy,
      }))

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
      })

      fireEvent.click(screen.getByTestId('refresh-dashboard-btn'))

      await waitFor(() => {
        expect(clearEventsSpy).toHaveBeenCalledTimes(1)
        expect(attendanceService.getDashboardSummary).toHaveBeenCalledTimes(2)
        expect(attendanceService.getAdminAttendance).toHaveBeenCalledTimes(2)
      })
    })

    it('khử trùng lặp recordId khi nhận tin STOMP trùng lặp và không tăng trùng KPI (F-TECH-02)', async () => {
      let registeredCallback: ((record: AttendanceRecord) => void) | undefined

      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((options) => {
        const [events, setEvents] = useState<AttendanceRecord[]>([])
        registeredCallback = (record: AttendanceRecord) => {
          setEvents((prev) => [record, ...prev])
          options?.onRecordReceived?.(record)
        }
        return {
          latestEvents: events,
          isConnected: true,
          clearEvents: vi.fn(),
        }
      })

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
      })

      const dupRecord: AttendanceRecord = {
        id: 9999,
        recordId: 9999,
        userId: 1999,
        employeeId: 1999,
        employeeCode: 'NV-1999',
        fullName: 'Trần Trùng Lặp',
        department: 'Khối Công nghệ',
        captureSource: 'KIOSK_FACE',
        punchTimestamp: '2026-10-14T08:45:00.000+07:00',
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: formatLocalDateISO(new Date()),
        punchType: 'CHECK_IN',
        verificationMethod: 'ARCFACE_512D',
        status: 'ON_TIME',
        lateMinutes: 0,
        overtimeMinutes: 0,
        isOfflineSync: false,
        kioskId: 'KSK-HQ-01',
      }

      act(() => {
        registeredCallback?.(dupRecord)
        registeredCallback?.(dupRecord)
      })

      await waitFor(() => {
        expect(screen.getAllByTestId('attendance-row-9999')).toHaveLength(1)
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('101')
      })
    })

    it('hiển thị thông báo lỗi và nút Thử lại khi một trong hai truy vấn (KPI hoặc bảng) thất bại', async () => {
      vi.spyOn(attendanceService, 'getDashboardSummary').mockRejectedValue(
        new Error('Network timeout')
      )

      renderAdminDashboard()

      await waitFor(
        () => {
          expect(screen.getByRole('alert')).toBeTruthy()
          expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy()
        },
        { timeout: 3000 }
      )

      vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValueOnce(mockStats)
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))

      await waitFor(() => {
        expect(screen.getByTestId('kpi-total-employees').textContent).toBe('120')
      })
    })

    it('hỗ trợ lọc Site/Department, truyền tham số vào API và lọc sự kiện STOMP không khớp (FR-14)', async () => {
      let registeredCallback: ((rec: AttendanceRecord) => void) | undefined
      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((opts) => {
        registeredCallback = opts?.onRecordReceived
        return {
          latestEvents: [],
          isConnected: true,
          connectionState: 'CONNECTED',
          clearEvents: vi.fn(),
        }
      })

      vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValue([
        { id: 1, siteCode: 'HQ', siteName: 'Trụ sở chính', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
        { id: 2, siteCode: 'HCM', siteName: 'Chi nhánh HCM', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
      ])
      vi.spyOn(siteDepartmentService, 'listDepartments').mockResolvedValue([
        { id: 10, departmentCode: 'TECH', departmentName: 'Khối Công nghệ', siteId: 1, isActive: true },
      ])
      const summarySpy = vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValue(mockStats)
      const attendanceSpy = vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue({
        content: [],
        totalElements: 0,
        totalPages: 1,
        size: 50,
        page: 0,
        first: true,
        last: true,
      })

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-site-filter')).toBeTruthy()
      })

      fireEvent.focus(screen.getByTestId('dashboard-site-filter'))
      const siteOption = await screen.findByRole('option', { name: 'Trụ sở chính (HQ)' })
      fireEvent.mouseDown(siteOption)

      await waitFor(() => {
        expect(summarySpy).toHaveBeenCalledWith(expect.objectContaining({ siteId: 1 }))
        expect(attendanceSpy).toHaveBeenCalledWith(expect.objectContaining({ siteId: 1 }))
        expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
      })

      // Sự kiện STOMP thuộc siteId: 2 không được chèn vào bảng hoặc tăng KPI khi đang lọc siteId: 1
      act(() => {
        registeredCallback?.({
          id: 777,
          recordId: 777,
          userId: 1777,
          employeeCode: 'NV-777',
          fullName: 'Nhân viên Chi nhánh HCM',
          siteId: 2,
          department: 'Kinh doanh',
          captureSource: 'KIOSK_FACE',
          punchTimestamp: '2026-10-14T08:50:00.000+07:00',
          siteTimezone: 'Asia/Ho_Chi_Minh',
          workDate: formatLocalDateISO(new Date()),
          punchType: 'CHECK_IN',
          status: 'ON_TIME',
          lateMinutes: 0,
          overtimeMinutes: 0,
          isOfflineSync: false,
        })
      })

      expect(screen.queryByTestId('attendance-row-777')).toBeNull()
      expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
    })

    it('chọn date quá khứ truyền date vào query và bỏ qua sự kiện STOMP live (UI-02)', async () => {
      let registeredCallback: ((rec: AttendanceRecord) => void) | undefined
      vi.spyOn(useLiveAttendanceModule, 'useLiveAttendance').mockImplementation((opts) => {
        const [events, setEvents] = useState<AttendanceRecord[]>([])
        registeredCallback = (record: AttendanceRecord) => {
          setEvents((prev) => [record, ...prev])
          opts?.onRecordReceived?.(record)
        }
        return {
          latestEvents: events,
          isConnected: true,
          connectionState: 'CONNECTED',
          clearEvents: vi.fn(),
        }
      })

      const summarySpy = vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValue(mockStats)
      const attendanceSpy = vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue({
        content: [],
        totalElements: 0,
        totalPages: 1,
        size: 50,
        page: 0,
        first: true,
        last: true,
      })

      renderAdminDashboard()

      await waitFor(() => {
        expect(screen.getByTestId('dashboard-date-filter')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('dashboard-date-filter'), {
        target: { value: '2026-10-01' },
      })

      await waitFor(() => {
        expect(summarySpy).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-10-01' }))
        expect(attendanceSpy).toHaveBeenCalledWith(
          expect.objectContaining({ fromDate: '2026-10-01', toDate: '2026-10-01' })
        )
      })

      // Sự kiện STOMP live của hôm nay bị bỏ qua khi đang xem ngày quá khứ
      act(() => {
        registeredCallback?.({
          id: 888,
          recordId: 888,
          userId: 1888,
          employeeCode: 'NV-888',
          fullName: 'Nhân viên Ngày Khác',
          department: 'Khối Công nghệ',
          captureSource: 'KIOSK_FACE',
          punchTimestamp: '2026-12-14T08:50:00.000+07:00',
          siteTimezone: 'Asia/Ho_Chi_Minh',
          workDate: formatLocalDateISO(new Date()),
          punchType: 'CHECK_IN',
          status: 'ON_TIME',
          lateMinutes: 0,
          overtimeMinutes: 0,
          isOfflineSync: false,
        })
      })

      expect(screen.queryByTestId('attendance-row-888')).toBeNull()
      expect(screen.getByTestId('kpi-present-count').textContent).toBe('100')
    })

    it('đồng bộ date, siteId, departmentId từ URL query string khi khởi tạo (UI-02)', async () => {
      vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValue([
        { id: 1, siteCode: 'HQ', siteName: 'Trụ sở chính', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
      ])
      vi.spyOn(siteDepartmentService, 'listDepartments').mockResolvedValue([
        { id: 10, departmentCode: 'TECH', departmentName: 'Khối Công nghệ', siteId: 1, isActive: true },
      ])
      const summarySpy = vi.spyOn(attendanceService, 'getDashboardSummary').mockResolvedValue(mockStats)
      const attendanceSpy = vi.spyOn(attendanceService, 'getAdminAttendance').mockResolvedValue({
        content: [],
        totalElements: 0,
        totalPages: 1,
        size: 50,
        page: 0,
        first: true,
        last: true,
      })

      renderAdminDashboard(['/?date=2026-10-14&siteId=1&departmentId=10'])

      await waitFor(() => {
        expect(summarySpy).toHaveBeenCalledWith(
          expect.objectContaining({ date: '2026-10-14', siteId: 1, departmentId: 10 })
        )
        expect(attendanceSpy).toHaveBeenCalledWith(
          expect.objectContaining({ fromDate: '2026-10-14', toDate: '2026-10-14', siteId: 1, departmentId: 10 })
        )
      })
      expect((screen.getByTestId('dashboard-date-filter') as HTMLInputElement).value).toBe('2026-10-14')
      const searchRegion = screen.getByRole('search', { name: 'Thanh công cụ lọc' })
      expect(searchRegion.contains(screen.getByTestId('dashboard-date-filter'))).toBe(true)
      expect(searchRegion.contains(screen.getByTestId('dashboard-site-filter'))).toBe(true)
      expect(searchRegion.contains(screen.getByTestId('dashboard-department-filter'))).toBe(true)
      expect(screen.getByTestId('dashboard-site-filter').className).toContain('h-9')
      expect(screen.queryByTestId('live-search-input')).toBeNull()

      const resetBtn = screen.getByTestId('dashboard-reset-filters-btn')
      fireEvent.click(resetBtn)
      await waitFor(() => {
        expect(screen.queryByTestId('dashboard-reset-filters-btn')).toBeNull()
      })
    })
  })
})
