/**
 * Test Suite: Lịch Chấm công Cá nhân & Xuất Báo Cáo
 * (TASK-WEB-012, BLD-WEB-008, UXD-WEB-005, UI-WEB-005, DD-WEB-017, TST-WEB-008).
 *
 * Kiểm định:
 * 1. Calendar Grid 7 cột (Thứ 2 -> Chủ Nhật) theo tiêu chuẩn UXD-WEB-005.
 * 2. Tô màu ô ngày phân biệt: Xanh lá (Đúng giờ), Vàng (Đi muộn), Xám (Nghỉ tuần).
 * 3. Mở và đóng Drawer chi tiết ngày 420px (3:25772).
 * 4. Xuất file CSV bảng công có phòng chống Formula Injection (DD-WEB-017).
 * 5. Điều hướng chuyển tháng/năm và hiển thị các thẻ tóm tắt KPI.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import type MockAdapter from 'axios-mock-adapter'
import { PersonalAttendanceCalendar } from '@/components/calendar/PersonalAttendanceCalendar'
import { AttendanceDayDetailDrawer } from '@/components/calendar/AttendanceDayDetailDrawer'
import { EmployeeDashboardView } from '@/views/employee/EmployeeDashboardView'
import { apiClient } from '@/services/apiClient'
import {
  attendanceService,
  sanitizeFormulaValue,
} from '@/services/attendanceService'
import { useAuthStore } from '@/store/authStore'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type { AttendanceCalendarResponse, AttendanceLog, PageResponse } from '@/types'

const mockCalendarData: AttendanceCalendarResponse = {
  month: 10,
  year: 2026,
  days: [
    {
      workDate: '2026-10-14',
      dayStatus: 'ON_TIME',
      checkInAt: '2026-10-14T08:28:10+07:00',
      checkOutAt: '2026-10-14T17:32:00+07:00',
      lateMinutes: 0,
      overtimeMinutes: 0,
    },
    {
      workDate: '2026-10-13',
      dayStatus: 'LATE',
      checkInAt: '2026-10-13T08:42:00+07:00',
      checkOutAt: '2026-10-13T17:30:00+07:00',
      lateMinutes: 12,
      overtimeMinutes: 0,
    },
    {
      workDate: '2026-10-11',
      dayStatus: 'REST_DAY',
      checkInAt: null,
      checkOutAt: null,
      lateMinutes: 0,
      overtimeMinutes: 0,
    },
    {
      workDate: '2026-10-05',
      dayStatus: 'ABSENT',
      checkInAt: null,
      checkOutAt: null,
      lateMinutes: 0,
      overtimeMinutes: 0,
    },
  ],
}

const mockMyLogs: AttendanceLog[] = [
  {
    id: 501,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-14T08:28:10+07:00',
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: '2026-10-14',
    punchType: 'CHECK_IN',
    status: 'ON_TIME',
    lateMinutes: 0,
    overtimeMinutes: 0,
    isOfflineSync: false,
    kioskId: 'KIOSK-HN-01',
  },
  {
    id: 502,
    userId: 1042,
    employeeCode: 'NV-1042',
    fullName: 'Ngô Văn Dũng',
    captureSource: 'KIOSK_FACE',
    punchTimestamp: '2026-10-13T08:42:00+07:00',
    siteTimezone: 'Asia/Ho_Chi_Minh',
    workDate: '2026-10-13',
    punchType: 'CHECK_IN',
    status: 'LATE',
    lateMinutes: 12,
    overtimeMinutes: 0,
    isOfflineSync: false,
    kioskId: 'KIOSK-HN-01',
  },
]

const mockLogsPage: PageResponse<AttendanceLog> = {
  content: mockMyLogs,
  page: 0,
  size: 10,
  totalElements: mockMyLogs.length,
  totalPages: 1,
  first: true,
  last: true,
}

describe('Lịch Chấm công Cá nhân & Xuất Báo Cáo (TASK-WEB-012)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)

    // Cấu hình AuthStore với nhân viên mẫu
    useAuthStore.setState({
      user: {
        id: 1042,
        employeeCode: 'NV-1042',
        fullName: 'Ngô Văn Dũng',
        email: 'dung.nv@company.com',
        role: 'EMPLOYEE',
        siteId: 1,
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        status: 'ACTIVE',
        department: 'Phòng Kỹ thuật',
        hasBiometric: true,
        hasPin: true,
      },
      isAuthenticated: true,
    })

    // Mock API getMyAttendanceCalendar và getMyAttendance
    vi.spyOn(attendanceService, 'getMyAttendanceCalendar').mockResolvedValue(mockCalendarData)
    vi.spyOn(attendanceService, 'getMyAttendance').mockImplementation(async (params) => {
      const filtered = params?.fromDate && params?.fromDate === params?.toDate
        ? mockMyLogs.filter((l) => l.workDate === params.fromDate)
        : mockMyLogs
      return {
        ...mockLogsPage,
        content: filtered,
        totalElements: filtered.length,
      }
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreMockServer(mock)
  })

  // ──────────────────────────────────────────────────────────────────────────
  describe('1. Calendar Grid 7 Cột & Điều Hướng (UXD-WEB-005, TST-WEB-008)', () => {
    it('render đầy đủ 7 tiêu đề cột thứ trong tuần từ Thứ 2 đến Chủ Nhật', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByTestId('personal-attendance-calendar')).toBeTruthy()
      })

      // Tiêu đề 7 thứ trong tuần
      expect(await screen.findByText('Thứ 2')).toBeTruthy()
      expect(screen.getByText('Thứ 3')).toBeTruthy()
      expect(screen.getByText('Thứ 4')).toBeTruthy()
      expect(screen.getByText('Thứ 5')).toBeTruthy()
      expect(screen.getByText('Thứ 6')).toBeTruthy()
      expect(screen.getByText('Thứ 7')).toBeTruthy()
      expect(screen.getByText('Chủ Nhật')).toBeTruthy()
    })

    it('hiển thị đúng tiêu đề tháng và thanh tóm tắt chỉ số', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByText(/Bảng Công Cá Nhân Tháng 10\/2026/i)).toBeTruthy()
      })

      // KPI số ngày (tính từ calendarData.days)
      await waitFor(() => {
        expect(screen.getByTestId('kpi-total-work-days').textContent).toBe('2')
        expect(screen.getByTestId('kpi-total-ontime-days').textContent).toBe('1')
        expect(screen.getByTestId('kpi-total-late-days').textContent).toBe('1')
      })
    })

    it('cho phép chuyển sang tháng tiếp theo và tháng trước đó', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByText(/Bảng Công Cá Nhân Tháng 10\/2026/i)).toBeTruthy()
      })

      // Click nút Tháng sau (Next Month)
      const nextBtn = screen.getByTestId('calendar-next-month-btn')
      fireEvent.click(nextBtn)

      await waitFor(() => {
        expect(screen.getByText(/Bảng Công Cá Nhân Tháng 11\/2026/i)).toBeTruthy()
      })

      // Click nút Tháng trước 2 lần để về Tháng 9
      const prevBtn = screen.getByTestId('calendar-prev-month-btn')
      fireEvent.click(prevBtn)
      fireEvent.click(prevBtn)

      await waitFor(() => {
        expect(screen.getByText(/Bảng Công Cá Nhân Tháng 9\/2026/i)).toBeTruthy()
      })
    })

    it('phân biệt trực quan màu sắc trạng thái các ô ngày (Đúng giờ, Đi muộn, Vắng mặt)', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        const day14 = screen.getByTestId('calendar-day-cell-2026-10-14')
        expect(within(day14).getByText('Đúng giờ')).toBeTruthy()
        const day13 = screen.getByTestId('calendar-day-cell-2026-10-13')
        expect(within(day13).getByText(/Muộn 12p/i)).toBeTruthy()
        const day05 = screen.getByTestId('calendar-day-cell-2026-10-05')
        expect(within(day05).getByText('Vắng mặt')).toBeTruthy()
      })
    })
  })

  // ──────────────────────────────────────────────────────────────────────────
  describe('2. Drawer Chi Tiết Ngày 420px (3:25772, UXD-WEB-005)', () => {
    it('nhấp chuột vào ô ngày sẽ mở Drawer trượt từ bên phải', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByTestId('calendar-day-cell-2026-10-14')).toBeTruthy()
      })

      // Click ô ngày 14/10
      const dayCell = screen.getByTestId('calendar-day-cell-2026-10-14')
      fireEvent.click(dayCell)

      // Drawer hiển thị
      const drawer = await screen.findByTestId('attendance-day-detail-drawer')
      expect(drawer).toBeTruthy()

      // Kiểm tra thông tin trong Drawer
      expect(within(drawer).getByText(/14\/10\/2026/i)).toBeTruthy()
      expect(within(drawer).getByTestId('drawer-check-in-time').textContent).toBe('08:28:10')
      expect(within(drawer).getByTestId('drawer-check-out-time').textContent).toBe('17:32:00')
      await waitFor(() => {
        expect(within(drawer).getByTestId('drawer-punch-log-501')).toBeTruthy()
      })
    })

    it('hiển thị cảnh báo giải trình và nút nộp đơn khi ngày có đi muộn', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByTestId('calendar-day-cell-2026-10-13')).toBeTruthy()
      })

      // Click ô ngày 13/10 (Đi muộn 12 phút)
      const dayCell = screen.getByTestId('calendar-day-cell-2026-10-13')
      fireEvent.click(dayCell)

      expect(await screen.findByText(/Cần giải trình công\?/i)).toBeTruthy()
      expect(screen.getByTestId('open-missing-excuse-btn')).toBeTruthy()
    })

    it('đóng Drawer khi bấm phím Escape hoặc nút đóng', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByTestId('calendar-day-cell-2026-10-14')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('calendar-day-cell-2026-10-14'))
      expect(await screen.findByTestId('attendance-day-detail-drawer')).toBeTruthy()

      // Bấm nút đóng
      const closeBtn = screen.getByTestId('drawer-footer-close-btn')
      fireEvent.click(closeBtn)

      await waitFor(() => {
        expect(screen.queryByTestId('attendance-day-detail-drawer')).toBeNull()
      })

      // Mở lại và test phím Escape
      fireEvent.click(screen.getByTestId('calendar-day-cell-2026-10-14'))
      expect(await screen.findByTestId('attendance-day-detail-drawer')).toBeTruthy()

      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
      await waitFor(() => {
        expect(screen.queryByTestId('attendance-day-detail-drawer')).toBeNull()
      })
    })

    it('AttendanceDayDetailDrawer hoạt động độc lập và gọi onOpenExcuseModal với OpenExcuseFromDayPayload', () => {
      const handleExcuse = vi.fn()
      const handleClose = vi.fn()

      render(
        <AttendanceDayDetailDrawer
          isOpen={true}
          onClose={handleClose}
          record={{
            date: '2026-10-13',
            workDate: '2026-10-13',
            dayOfWeek: 'Thứ Ba',
            checkIn: '08:42:00',
            checkOut: '17:30:00',
            status: 'LATE',
            dayStatus: 'LATE',
            workingHours: 7.8,
            lateMinutes: 12,
          }}
          dayLogs={[mockMyLogs[1]]}
          onOpenExcuseModal={handleExcuse}
        />
      )

      expect(screen.getByTestId('attendance-day-detail-drawer')).toBeTruthy()
      const excuseBtn = screen.getByTestId('open-excuse-btn')
      fireEvent.click(excuseBtn)

      expect(handleExcuse).toHaveBeenCalledWith(
        expect.objectContaining({
          date: '2026-10-13',
          excuseType: 'ADJUST_PUNCH',
          attendanceLogId: 502,
        })
      )
    })
  })

  // ──────────────────────────────────────────────────────────────────────────
  describe('3. Xuất Báo Cáo CSV & Phòng Chống Formula Injection (DD-WEB-017)', () => {
    it('sanitizeFormulaValue khử các ký tự nguy hiểm (=, +, -, @) bằng dấu nháy đơn', () => {
      // Công thức nguy hiểm
      expect(sanitizeFormulaValue('=cmd|\'/C calc\'!A0')).toBe('\'=cmd|\'/C calc\'!A0')
      expect(sanitizeFormulaValue('@SUM(1,2)')).toBe('\'@SUM(1,2)')
      expect(sanitizeFormulaValue('+12345')).toBe('\'+12345')
      expect(sanitizeFormulaValue('-67890')).toBe('\'-67890')

      // Dữ liệu văn bản bình thường không bị ảnh hưởng
      expect(sanitizeFormulaValue('Ngô Văn Dũng')).toBe('Ngô Văn Dũng')
      expect(sanitizeFormulaValue('08:30:00')).toBe('08:30:00')
      expect(sanitizeFormulaValue(null)).toBe('')
      expect(sanitizeFormulaValue(undefined)).toBe('')
    })

    it('exportPersonalAttendanceCsv tạo nội dung CSV có UTF-8 BOM và dữ liệu được làm sạch', () => {
      const maliciousRecords = [
        {
          date: '2026-10-15',
          dayOfWeek: 'Thứ Năm',
          checkIn: '=1+1', // Formula
          checkOut: '17:30:00',
          status: 'ON_TIME',
          workingHours: 8,
          shiftCode: '@MALICIOUS_SHIFT', // Formula
        },
      ]

      const csv = attendanceService.exportPersonalAttendanceCsv(
        10,
        2026,
        maliciousRecords,
        {
          fullName: '=Ngô Văn Dũng',
          employeeCode: '+NV-1042',
          department: '-Phòng IT',
        }
      )

      // Có chứa UTF-8 BOM để Excel hiển thị tiếng Việt chuẩn
      expect(csv.startsWith('\uFEFF')).toBe(true)

      // Các trường có ký tự nguy hiểm đã được làm sạch
      expect(csv).toContain('\'=1+1')
      expect(csv).toContain('\'@MALICIOUS_SHIFT')
      expect(csv).toContain('\'=Ngô Văn Dũng')
      expect(csv).toContain('\'+NV-1042')
      expect(csv).toContain('\'-Phòng IT')

      // Tiêu đề cột xuất CSV chuẩn Plain Language (Phase 4)
      expect(csv).toContain('Trạm chấm công')
      expect(csv).not.toContain('Trạm Kiosk')
    })

    it('click nút Xuất Báo Cáo kích hoạt callback onExport hoặc hàm xuất service', async () => {
      const onExportMock = vi.fn()
      render(
        <PersonalAttendanceCalendar
          initialMonth={10}
          initialYear={2026}
          onExport={onExportMock}
        />
      )

      await waitFor(() => {
        expect(screen.getByTestId('calendar-export-csv-btn')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('calendar-export-csv-btn'))
      expect(onExportMock).toHaveBeenCalledWith(10, 2026)
    })

    it('hiển thị nhãn LeaveType tiếng Việt chuẩn trên PersonalCalendarGrid (agenda) và AttendanceDayDetailDrawer, không lộ mã enum thô (SYNC-07)', async () => {
      const leaveCalendarData: AttendanceCalendarResponse = {
        month: 10,
        year: 2026,
        days: [
          {
            workDate: '2026-10-15',
            dayStatus: 'ON_LEAVE',
            checkInAt: null,
            checkOutAt: null,
            lateMinutes: 0,
            overtimeMinutes: 0,
            leaveType: 'SPECIAL_LEAVE',
          },
          {
            workDate: '2026-10-16',
            dayStatus: 'ON_LEAVE',
            checkInAt: null,
            checkOutAt: null,
            lateMinutes: 0,
            overtimeMinutes: 0,
            leaveType: 'ANNUAL_LEAVE',
          },
        ],
      }

      vi.spyOn(attendanceService, 'getMyAttendanceCalendar').mockResolvedValue(leaveCalendarData)

      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        expect(screen.getByTestId('calendar-day-cell-2026-10-15')).toBeTruthy()
      })

      // Chuyển sang chế độ danh sách (agenda) để kiểm tra hiển thị nhãn leaveType
      fireEvent.click(screen.getByTestId('calendar-view-agenda-btn'))
      await waitFor(() => {
        expect(screen.getByTestId('calendar-agenda-view')).toBeTruthy()
      })

      const agendaText = screen.getByTestId('calendar-agenda-view').textContent ?? ''
      expect(agendaText).toContain('Nghỉ chế độ đặc biệt')
      expect(agendaText).toContain('Nghỉ phép năm')
      expect(agendaText).not.toContain('SPECIAL_LEAVE')
      expect(agendaText).not.toContain('ANNUAL_LEAVE')

      // Mở Drawer chi tiết ngày 2026-10-15 -> kiểm tra hiển thị nhãn tiếng Việt
      fireEvent.click(screen.getByTestId('calendar-agenda-item-2026-10-15'))
      await waitFor(() => {
        expect(screen.getByTestId('attendance-day-detail-drawer')).toBeTruthy()
      })
      const drawerText = screen.getByTestId('attendance-day-detail-drawer').textContent ?? ''
      expect(drawerText).toContain('Nghỉ phép: Nghỉ chế độ đặc biệt')
      expect(drawerText).not.toContain('SPECIAL_LEAVE')
    })

    it('AttendanceDayDetailDrawer có aria-labelledby hợp lệ trên dialog và PersonalAttendanceLogsTable ghim sticky left-0 ở cột đầu (UXE-02, UXE-17)', async () => {
      render(<PersonalAttendanceCalendar initialMonth={10} initialYear={2026} />)

      await waitFor(() => {
        const logsTable = screen.getByTestId('my-attendance-logs-table')
        const firstTh = logsTable.querySelector('thead th')
        const firstTd = logsTable.querySelector('tbody td')
        expect(firstTh?.className).toContain('sticky')
        expect(firstTh?.className).toContain('left-0')
        expect(firstTd?.className).toContain('sticky')
        expect(firstTd?.className).toContain('left-0')
      })

      fireEvent.click(screen.getByTestId('calendar-day-cell-2026-10-14'))
      const dialog = await screen.findByRole('dialog')
      const labelledBy = dialog.getAttribute('aria-labelledby')
      expect(labelledBy).toBeTruthy()
      expect(document.getElementById(labelledBy!)).toBeTruthy()
    })
  })

  describe('4. EmployeeDashboardView (UI-14 Single Entry Point & Primary CTA)', () => {
    it('không render open-notifications-btn hay nút Đăng xuất thừa và có nút Gửi đơn giải trình mở SubmitExcuseModal', async () => {
      render(<EmployeeDashboardView />)

      expect(screen.getByRole('heading', { level: 1, name: 'Bảng công của tôi' })).toBeTruthy()
      expect(screen.queryByTestId('open-notifications-btn')).toBeNull()
      expect(screen.queryByRole('button', { name: /Đăng xuất/i })).toBeNull()

      const submitExcuseBtn = screen.getByTestId('primary-submit-excuse-btn')
      expect(submitExcuseBtn.textContent).toContain('Gửi đơn giải trình')

      fireEvent.click(submitExcuseBtn)
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeTruthy()
        expect(screen.getByTestId('submit-excuse-btn')).toBeTruthy()
      })
    })
  })
})
