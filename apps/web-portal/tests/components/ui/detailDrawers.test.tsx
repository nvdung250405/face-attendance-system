import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DetailDrawer } from '@/components/ui/DetailDrawer'
import { AttendanceDetailDrawer, type AttendanceRecordDetail } from '@/components/attendance/AttendanceDetailDrawer'
import { ExcuseDetailDrawer, type ExcuseRequestDetail } from '@/components/excuse/ExcuseDetailDrawer'
import { KioskDetailDrawer } from '@/components/kiosk/KioskDetailDrawer'
import { attendanceService } from '@/services/attendanceService'
import { useAuthStore } from '@/store/authStore'
import type { AttendanceRecord, ExcuseRequestItem, KioskItemResponse } from '@/types'

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

describe('Master-Detail Slide-over Detail Drawers', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useAuthStore.setState({ user: null, session: null, isAuthenticated: false })
  })
  describe('1. DetailDrawer Base Primitive', () => {
    it('không hiển thị khi isOpen = false', () => {
      render(
        <DetailDrawer isOpen={false} onClose={vi.fn()} title="Test Drawer">
          <div>Nội dung drawer</div>
        </DetailDrawer>
      )
      expect(screen.queryByTestId('detail-drawer')).toBeNull()
    })

    it('hiển thị tiêu đề, mô tả, badge và nội dung khi isOpen = true', () => {
      render(
        <DetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          title="Chi tiết thực thể"
          description="Mô tả bổ sung của drawer"
          badge={<span data-testid="test-badge">ACTIVE</span>}
          footer={<button type="button">Xác nhận</button>}
        >
          <div data-testid="drawer-body">Dữ liệu chi tiết</div>
        </DetailDrawer>
      )

      expect(screen.getByTestId('detail-drawer')).toBeDefined()
      expect(screen.getByText('Chi tiết thực thể')).toBeDefined()
      expect(screen.getByText('Mô tả bổ sung của drawer')).toBeDefined()
      expect(screen.getByTestId('test-badge')).toBeDefined()
      expect(screen.getByTestId('drawer-body')).toBeDefined()
      expect(screen.getByText('Xác nhận')).toBeDefined()
    })

    it('gọi onClose khi nhấn nút đóng', () => {
      const handleClose = vi.fn()
      render(
        <DetailDrawer
          isOpen={true}
          onClose={handleClose}
          title="Test Close"
          closeButtonAriaLabel="Đóng ngăn thử nghiệm"
        >
          <div>Nội dung</div>
        </DetailDrawer>
      )

      const closeBtn = screen.getByRole('button', { name: 'Đóng ngăn thử nghiệm' })
      fireEvent.click(closeBtn)
      expect(handleClose).toHaveBeenCalledTimes(1)
    })
  })

  describe('2. AttendanceDetailDrawer', () => {
    const mockRecord: AttendanceRecordDetail = {
      id: 101,
      userId: 42,
      recordId: 101,
      employeeId: 42,
      employeeCode: 'EMP-0042',
      fullName: 'Nguyễn Văn An',
      departmentName: 'Phòng Kỹ thuật',
      department: 'Phòng Kỹ thuật',
      punchTimestamp: '2026-11-24T08:15:00+07:00',
      siteTimezone: 'Asia/Ho_Chi_Minh',
      workDate: '2026-11-24',
      punchType: 'CHECK_IN',
      captureSource: 'KIOSK_FACE',
      verificationMethod: 'KIOSK_FACE',
      status: 'LATE',
      lateMinutes: 15,
      overtimeMinutes: 45,
      isOfflineSync: true,
      offlineSynced: true,
      kioskId: 'KIOSK-GATE-01',
    }

    it('hiển thị thông báo khi record = null', () => {
      renderWithQuery(
        <AttendanceDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          record={null}
        />
      )
      expect(screen.getByText('Không có dữ liệu bản ghi được chọn.')).toBeDefined()
    })

    it('hiển thị đầy đủ thông tin nhân sự, Kiosk, nguồn thu thập và chuỗi lịch sử hiệu chỉnh', async () => {
      vi.spyOn(attendanceService, 'getAttendanceHistory').mockResolvedValueOnce([
        {
          id: 1,
          attendanceLogId: 101,
          originalTimestamp: '2026-11-24T08:00:00+07:00',
          updatedTimestamp: '2026-11-24T08:15:00+07:00',
          originalStatus: 'ANOMALOUS',
          updatedStatus: 'LATE',
          modifiedBy: 101,
          reason: 'Hiệu chỉnh do lỗi mạng Kiosk',
          modifiedAt: '2026-11-24T09:00:00+07:00',
        },
      ])

      const handleAdjust = vi.fn()
      const handlePrev = vi.fn()
      const handleNext = vi.fn()

      renderWithQuery(
        <AttendanceDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          record={mockRecord}
          onAdjust={handleAdjust}
          onLoadHistory={(id) => attendanceService.getAttendanceHistory(id)}
          onNavigatePrev={handlePrev}
          onNavigateNext={handleNext}
          hasPrev={true}
          hasNext={true}
        />
      )

      expect(screen.getByTestId('attendance-detail-drawer')).toBeDefined()
      expect(screen.getAllByText('Nguyễn Văn An').length).toBeGreaterThan(0)
      expect(screen.getAllByText('EMP-0042').length).toBeGreaterThan(0)
      expect(screen.getByText('KIOSK-GATE-01')).toBeDefined()
      expect(screen.getAllByText('Khuôn mặt tại trạm').length).toBeGreaterThan(0)
      expect(screen.getByText('+45 phút')).toBeDefined()
      expect(screen.getByText('15 phút')).toBeDefined()
      expect(
        screen.getByText(/Bản ghi được đồng bộ từ bộ nhớ ngoại tuyến của trạm chấm công\./)
      ).toBeDefined()
      expect(screen.queryByText(/Kiosk Face/)).toBeNull()
      expect(screen.queryByText(/SQLite/)).toBeNull()
      expect(screen.queryByText(/CHECK_IN/)).toBeNull()
      expect(screen.queryByText(/Raw UTC/)).toBeNull()

      // Audit trail via AttendanceHistoryTimeline
      await waitFor(() => {
        expect(screen.getByTestId('attendance-history-timeline')).toBeDefined()
      })
      expect(screen.getByText(/Người sửa: #101/)).toBeDefined()
      expect(screen.getByText(/Hiệu chỉnh do lỗi mạng Kiosk/)).toBeDefined()

      // Adjust button
      const adjustBtn = screen.getByTestId('drawer-adjust-btn')
      fireEvent.click(adjustBtn)
      expect(handleAdjust).toHaveBeenCalledWith(mockRecord)

      // Navigation
      const prevBtn = screen.getByTestId('drawer-nav-prev')
      fireEvent.click(prevBtn)
      expect(handlePrev).toHaveBeenCalled()

      const nextBtn = screen.getByTestId('drawer-nav-next')
      fireEvent.click(nextBtn)
      expect(handleNext).toHaveBeenCalled()
    })

    it('hiển thị trạng thái nguyên bản khi không có điều chỉnh', async () => {
      vi.spyOn(attendanceService, 'getAttendanceHistory').mockResolvedValueOnce([])

      const pristineRecord: AttendanceRecord = {
        id: 102,
        userId: 43,
        recordId: 102,
        employeeId: 43,
        employeeCode: 'EMP-0043',
        fullName: 'Trần Thị Bình',
        departmentName: 'Phòng Nhân sự',
        department: 'Phòng Nhân sự',
        punchTimestamp: '2026-11-24T08:00:00+07:00',
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: '2026-11-24',
        punchType: 'CHECK_IN',
        captureSource: 'KIOSK_PIN',
        verificationMethod: 'KIOSK_PIN',
        status: 'ON_TIME',
        lateMinutes: 0,
        overtimeMinutes: 0,
        isOfflineSync: false,
        kioskId: 'KIOSK-GATE-02',
      }

      renderWithQuery(
        <AttendanceDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          record={pristineRecord}
          onLoadHistory={(id) => attendanceService.getAttendanceHistory(id)}
        />
      )

      expect(screen.getAllByText('Mã PIN tại trạm').length).toBeGreaterThan(0)
      await waitFor(() => {
        expect(
          screen.getByText('Bản ghi nguyên bản từ trạm chấm công. Chưa qua điều chỉnh thủ công nào.')
        ).toBeDefined()
      })
    })
  })

  describe('3. ExcuseDetailDrawer', () => {
    const mockPendingExcuse: ExcuseRequestDetail = {
      id: 501,
      userId: 10,
      employeeCode: 'EMP-0010',
      fullName: 'Lê Hoàng Nam',
      excuseType: 'ADJUST_PUNCH',
      attendanceLogId: 205,
      targetDate: '2026-11-24',
      punchType: 'CHECK_IN',
      originalPunchTimestamp: '2026-11-24T08:45:00+07:00',
      requestedPunchTimestamp: '2026-11-24T08:00:00+07:00',
      reason: 'Bị tắc đường do mưa lớn kèm tai nạn giao thông.',
      status: 'PENDING',
      decidedBy: null,
      decidedById: null,
      decidedByName: null,
      decidedAt: null,
      rejectionReason: null,
      createdAt: '2026-11-24T09:10:00+07:00',
      updatedAt: '2026-11-24T09:10:00+07:00',
      shiftName: 'Ca Sáng Hành Chính',
      proofUrl: 'https://example.com/proof-img.png',
      proofFileName: 'giay_xac_nhan.png',
    }

    it('hiển thị thông báo khi request = null', () => {
      render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={null}
        />
      )
      expect(screen.getByText('Không có dữ liệu đơn giải trình được chọn.')).toBeDefined()
    })

    it('hiển thị đầy đủ thông tin đối soát ca, lý do giải trình, minh chứng và nút duyệt/từ chối', () => {
      const handleApprove = vi.fn()
      const handleReject = vi.fn()

      render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={mockPendingExcuse}
          onApprove={handleApprove}
          onReject={handleReject}
        />
      )

      expect(screen.getByTestId('excuse-detail-drawer')).toBeDefined()
      expect(screen.getByText('Đơn giải trình #501')).toBeDefined()
      expect(screen.getByText('Ca Sáng Hành Chính')).toBeDefined()
      expect(screen.getByText(/Bị tắc đường do mưa lớn kèm tai nạn giao thông/)).toBeDefined()
      expect(screen.getByText('giay_xac_nhan.png')).toBeDefined()
      expect(screen.getByText('Chờ duyệt')).toBeDefined()

      // Approve CTA
      const approveBtn = screen.getByTestId('drawer-approve-btn')
      fireEvent.click(approveBtn)
      expect(handleApprove).toHaveBeenCalledWith(mockPendingExcuse)

      // Reject CTA
      const rejectBtn = screen.getByTestId('drawer-reject-btn')
      fireEvent.click(rejectBtn)
      expect(handleReject).toHaveBeenCalledWith(mockPendingExcuse)
    })

    it('hiển thị trạng thái đã phê duyệt kèm kiểm toán', () => {
      const approvedExcuse: ExcuseRequestItem = {
        ...mockPendingExcuse,
        status: 'APPROVED',
        decidedByName: 'Trần Quản Lý',
        decidedAt: '2026-11-24T10:00:00+07:00',
        rejectionReason: 'Đã xác nhận sự cố giao thông.',
      }

      render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={approvedExcuse}
        />
      )

      expect(screen.getByText('Đã duyệt')).toBeDefined()
      expect(screen.getByText(/Đã phê duyệt bởi: Trần Quản Lý/)).toBeDefined()
      expect(screen.queryByTestId('drawer-approve-btn')).toBeNull()
      expect(screen.queryByTestId('drawer-reject-btn')).toBeNull()
    })

    it('hiển thị trạng thái đã từ chối kèm lý do từ chối', () => {
      const rejectedExcuse: ExcuseRequestItem = {
        ...mockPendingExcuse,
        status: 'REJECTED',
        decidedByName: 'Trần Quản Lý',
        decidedAt: '2026-11-24T10:00:00+07:00',
        rejectionReason: 'Không có minh chứng hợp lệ đi kèm.',
      }

      render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={rejectedExcuse}
        />
      )

      expect(screen.getByText('Từ chối')).toBeDefined()
      expect(screen.getByText(/Đã từ chối bởi: Trần Quản Lý/)).toBeDefined()
      expect(screen.getByText(/Không có minh chứng hợp lệ đi kèm/)).toBeDefined()
    })

    it('không render thẻ <a> hoặc <img> khi proofUrl chứa scheme độc hại như javascript: (F-SPEC-13)', () => {
      const maliciousExcuse: ExcuseRequestDetail = {
        ...mockPendingExcuse,
        proofUrl: 'javascript:alert(1)',
      }

      render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={maliciousExcuse}
        />
      )

      expect(screen.queryByText('Mở toàn màn hình')).toBeNull()
      expect(screen.queryByAltText('Minh chứng giải trình')).toBeNull()
      expect(screen.getByText('Không có tệp minh chứng đính kèm.')).toBeDefined()
    })
  })

  describe('4. KioskDetailDrawer', () => {
    const mockKiosk: KioskItemResponse = {
      id: 'KSK-HQ-LOBBY-01',
      siteId: 1,
      siteName: 'Trụ sở Hà Nội',
      locationName: 'Tầng 1 - Sảnh chính HQ',
      isActive: true,
      offlineCacheTtlHours: 24,
      dlqCount: 0,
      kioskId: 'KSK-HQ-LOBBY-01',
      name: 'Kiosk Sảnh Chính Tòa A',
      location: 'Tầng 1 - Sảnh chính HQ',
      ipAddress: '192.168.10.101',
      status: 'ACTIVE_ONLINE',
      lastPingAt: new Date(Date.now() - 60 * 1000).toISOString(),
      appVersion: 'v2.4.0',
    }

    it('hiển thị thông báo khi kiosk = null', () => {
      render(
        <KioskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          kiosk={null}
        />
      )
      expect(screen.getByText('Chưa chọn trạm chấm công nào để kiểm tra.')).toBeDefined()
    })

    it('hiển thị đầy đủ thông tin cơ sở, chính sách offline cache TTL và nút thao tác', () => {
      const handleReissue = vi.fn()
      const handleConfigure = vi.fn()

      render(
        <KioskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          kiosk={mockKiosk}
          onReissueToken={handleReissue}
          onConfigure={handleConfigure}
        />
      )

      expect(screen.getByTestId('kiosk-detail-drawer')).toBeDefined()
      expect(screen.getAllByText('KSK-HQ-LOBBY-01').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText('Trụ sở Hà Nội')).toBeDefined()
      expect(screen.getByTestId('kiosk-offline-ttl-value').textContent).toBe('24h')
      expect(screen.getByTestId('kiosk-detail-dlq-badge').textContent).toContain('0 xung đột')
      expect(screen.getByText('192.168.10.101')).toBeDefined()
      expect(screen.getByText('v2.4.0')).toBeDefined()

      // Nút Cấu hình trạm
      const configBtn = screen.getByTestId('drawer-configure-kiosk-btn-KSK-HQ-LOBBY-01')
      fireEvent.click(configBtn)
      expect(handleConfigure).toHaveBeenCalledWith(mockKiosk)

      // Nút Xoay vòng Token
      const reissueBtn = screen.getByTestId('drawer-reissue-token-btn-KSK-HQ-LOBBY-01')
      fireEvent.click(reissueBtn)
      expect(handleReissue).toHaveBeenCalledWith(mockKiosk)
    })

    it('hiển thị cảnh báo xung đột DLQ khi dlqCount > 0', () => {
      render(
        <KioskDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          kiosk={{ ...mockKiosk, dlqCount: 4 }}
        />
      )
      expect(screen.getByTestId('kiosk-detail-dlq-badge').textContent).toContain('4 xung đột')
    })
  })
})
