/**
 * Integration Tests cho Phân Hệ Đơn Giải Trình Công (Excuse Requests)
 * (FR-BE-014, FR-BE-015, API-BE-026, API-BE-027, API-BE-028, API-BE-029).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type MockAdapter from 'axios-mock-adapter'
import { EmployeeExcuseHistoryView } from '@/views/employee/EmployeeExcuseHistoryView'
import { AdminExcuseManagementView } from '@/views/admin/AdminExcuseManagementView'
import { ExcuseDetailDrawer } from '@/components/excuse/ExcuseDetailDrawer'
import { SubmitExcuseModal } from '@/components/excuse/SubmitExcuseModal'
import { apiClient } from '@/services/apiClient'
import { excuseService } from '@/services/excuseService'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type { ExcuseRequestItem } from '@/types'

const mockExcuseItem: ExcuseRequestItem = {
  id: 101,
  userId: 1042,
  employeeCode: 'NV-1042',
  fullName: 'Ngô Văn Dũng',
  excuseType: 'ADJUST_PUNCH',
  targetDate: '2026-10-18',
  punchType: 'CHECK_IN',
  attendanceLogId: 98231,
  originalPunchTimestamp: '2026-10-18T08:35:00Z',
  requestedPunchTimestamp: '2026-10-18T08:00:00Z',
  reason: 'Sự cố tắc đường nghiêm trọng tại nút giao thông',
  status: 'PENDING',
  decidedBy: null,
  decidedById: null,
  decidedByName: null,
  decidedAt: null,
  rejectionReason: null,
  createdAt: '2026-10-18T09:00:00Z',
  updatedAt: '2026-10-18T09:00:00Z',
}

describe('Phân Hệ Giải Trình Công (UI & Consumer Integration)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    usePayrollPeriodStore.getState().clearStore()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
  })

  afterEach(() => {
    usePayrollPeriodStore.getState().clearStore()
    vi.restoreAllMocks()
    restoreMockServer(mock)
  })

  describe('1. EmployeeExcuseHistoryView (API-BE-027)', () => {
    it('hiển thị danh sách đơn giải trình và trạng thái badge', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValueOnce({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        size: 10,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByRole('heading', { level: 1, name: 'Đơn giải trình của tôi' })).toBeTruthy()
        expect(screen.getByText(/#101/)).toBeTruthy()
        expect(screen.getAllByText('Chờ duyệt').length).toBeGreaterThanOrEqual(1)
        expect(screen.getByText(/Sự cố tắc đường/)).toBeTruthy()
      })
    })

    it('nút nộp đơn mới mở SubmitExcuseModal', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValueOnce({
        content: [],
        totalElements: 0,
        totalPages: 0,
        size: 10,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('create-excuse-btn')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('create-excuse-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('excuse-reason-input')).toBeTruthy()
      })
    })

    it('làm sạch thẻ HTML và script trong lý do giải trình và lý do từ chối (F-TECH-11)', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValueOnce({
        content: [
          {
            ...mockExcuseItem,
            id: 88,
            status: 'REJECTED',
            reason: '<b>Sick</b><script>alert(1)</script>',
            rejectionReason: '<b>Missing proof</b> &amp; invalid',
            decidedByName: 'Admin',
            decidedAt: '2026-10-18T10:00:00Z',
          },
        ],
        totalElements: 1,
        totalPages: 1,
        size: 10,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText('#88')).toBeTruthy()
      })

      const tableText = screen.getByTestId('employee-excuses-table').textContent || ''
      expect(tableText).toContain('Sick')
      expect(tableText).not.toContain('<b>')
      expect(tableText).not.toContain('<script>')
      expect(tableText).not.toContain('alert(1)')
    })

    it('nhấp nút Chi tiết mở ExcuseDetailDrawer và đóng được bằng drawer-close-btn', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValueOnce({
        content: [
          {
            ...mockExcuseItem,
            excuseType: 'MISSING_PUNCH',
            attendanceLogId: null,
            originalPunchTimestamp: null,
          },
        ],
        totalElements: 1,
        totalPages: 1,
        size: 10,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      const detailBtn = await screen.findByRole('button', { name: /#101/ })
      fireEvent.click(detailBtn)

      await waitFor(() => {
        expect(screen.getByTestId('excuse-detail-drawer')).toBeTruthy()
        expect(screen.getAllByText('Bổ sung lượt chấm công thiếu').length).toBeGreaterThanOrEqual(1)
        expect(screen.getByTestId('excuse-reason-text').textContent).toContain(
          'Sự cố tắc đường nghiêm trọng tại nút giao thông'
        )
      })

      fireEvent.click(screen.getByTestId('drawer-close-btn'))

      await waitFor(() => {
        expect(screen.queryByTestId('excuse-detail-drawer')).toBeNull()
      })
    })
  })

  describe('2. SubmitExcuseModal (API-BE-026)', () => {
    it('gửi đơn giải trình gọi excuseService.submitExcuseRequest thành công', async () => {
      const submitSpy = vi.spyOn(excuseService, 'submitExcuseRequest').mockResolvedValueOnce({
        ...mockExcuseItem,
      })

      const onClose = vi.fn()
      const onSuccess = vi.fn()

      render(
        <SubmitExcuseModal
          isOpen={true}
          onClose={onClose}
          attendanceLogId={98231}
          attendanceDate={new Date().toISOString().slice(0, 10)}
          currentPunchTime="08:35:00"
          onSubmitExcuse={excuseService.submitExcuseRequest}
          onSuccess={onSuccess}
        />
      )

      expect(screen.getByText('Nộp đơn giải trình công')).toBeTruthy()

      const reasonInput = screen.getByTestId('excuse-reason-input')
      fireEvent.change(reasonInput, { target: { value: 'Sự cố kẹt xe đường Nguyễn Trãi' } })

      const submitBtn = screen.getByTestId('submit-excuse-btn')
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            attendanceLogId: 98231,
            reason: 'Sự cố kẹt xe đường Nguyễn Trãi',
          })
        )
        expect(screen.getByText('Nộp đơn thành công!')).toBeTruthy()
      })
    })

    it('vô hiệu hóa nút gửi và KHÔNG gọi API khi chọn ADJUST_PUNCH nhưng thiếu attendanceLogId', async () => {
      const submitSpy = vi.spyOn(excuseService, 'submitExcuseRequest')

      render(
        <SubmitExcuseModal
          isOpen={true}
          onClose={vi.fn()}
          attendanceDate={new Date().toISOString().slice(0, 10)}
          currentPunchTime="08:35:00"
        />
      )

      fireEvent.click(screen.getByTestId('excuse-type-adjust-btn'))

      const submitBtn = screen.getByTestId('submit-excuse-btn') as HTMLButtonElement
      expect(submitBtn.disabled).toBe(true)
      expect(screen.getByTestId('excuse-missing-log-id-notice')).toBeTruthy()

      fireEvent.change(screen.getByTestId('excuse-reason-input'), {
        target: { value: 'Lý do hợp lệ' },
      })
      fireEvent.click(submitBtn)

      expect(submitSpy).not.toHaveBeenCalled()
    })

    it('gửi đơn bổ sung lượt thiếu (MISSING_PUNCH) với targetDate, punchType và requestedPunchTimestamp', async () => {
      const today = new Date().toISOString().slice(0, 10)
      const submitSpy = vi.spyOn(excuseService, 'submitExcuseRequest').mockResolvedValueOnce({
        ...mockExcuseItem,
        id: 105,
        excuseType: 'MISSING_PUNCH',
        targetDate: today,
        punchType: 'CHECK_OUT',
        attendanceLogId: null,
      })

      render(
        <SubmitExcuseModal
          isOpen={true}
          onClose={vi.fn()}
          defaultExcuseType="MISSING_PUNCH"
          onSubmitExcuse={excuseService.submitExcuseRequest}
        />
      )

      fireEvent.click(screen.getByTestId('excuse-type-missing-btn'))

      fireEvent.change(screen.getByTestId('excuse-target-date-input'), {
        target: { value: today },
      })
      fireEvent.click(screen.getByTestId('excuse-punch-type-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Tan ca' }))
      fireEvent.change(screen.getByTestId('excuse-punch-time-input'), {
        target: { value: `${today}T17:30` },
      })
      fireEvent.change(screen.getByTestId('excuse-reason-input'), {
        target: { value: 'Quên quẹt thẻ ra về do họp khẩn với khách hàng' },
      })

      fireEvent.click(screen.getByTestId('submit-excuse-btn'))

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            excuseType: 'MISSING_PUNCH',
            attendanceLogId: null,
            targetDate: today,
            punchType: 'CHECK_OUT',
            requestedPunchTimestamp: expect.any(String),
            reason: 'Quên quẹt thẻ ra về do họp khẩn với khách hàng',
          })
        )
        expect(screen.getByText('Nộp đơn thành công!')).toBeTruthy()
      })
    })
  })

  describe('3. AdminExcuseManagementView (API-BE-028, API-BE-029)', () => {
    it('hiển thị danh sách đơn chờ duyệt và các tab lọc', async () => {
      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockResolvedValueOnce({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        size: 15,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText('Duyệt giải trình')).toBeTruthy()
        expect(screen.getByTestId('tab-pending')).toBeTruthy()
        expect(screen.getByTestId('tab-approved')).toBeTruthy()
        expect(screen.getByTestId('tab-rejected')).toBeTruthy()
        expect(screen.getByText(/#101/)).toBeTruthy()
        expect(screen.getByText('Ngô Văn Dũng')).toBeTruthy()
      })
    })

    it('HR phê duyệt đơn giải trình gọi excuseService.approveExcuseRequest', async () => {
      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockResolvedValue({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        size: 15,
        page: 0,
        first: true,
        last: true,
      })

      const approveSpy = vi.spyOn(excuseService, 'approveExcuseRequest').mockResolvedValueOnce({
        ...mockExcuseItem,
        status: 'APPROVED',
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('approve-btn-101')).toBeTruthy()
      })

      // F-TECH-14: Kiểm tra aria-label mang ngữ cảnh tên nhân viên
      expect(screen.getByTestId('approve-btn-101').getAttribute('aria-label')).toContain('Phê duyệt đơn giải trình của')
      expect(screen.getByTestId('reject-btn-101').getAttribute('aria-label')).toContain('Từ chối đơn giải trình của')

      fireEvent.click(screen.getByTestId('approve-btn-101'))

      await waitFor(() => {
        expect(screen.getByTestId('approve-note-input')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('approve-note-input'), {
        target: { value: 'Đồng ý điều chỉnh giờ vào 08:00' },
      })

      fireEvent.click(screen.getByTestId('confirm-approve-btn'))

      await waitFor(() => {
        expect(approveSpy).toHaveBeenCalledWith(101, 'Đồng ý điều chỉnh giờ vào 08:00')
      })
    })

    it('HR từ chối đơn giải trình bắt buộc nhập lý do và gọi excuseService.rejectExcuseRequest', async () => {
      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockResolvedValue({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        size: 15,
        page: 0,
        first: true,
        last: true,
      })

      const rejectSpy = vi.spyOn(excuseService, 'rejectExcuseRequest').mockResolvedValueOnce({
        ...mockExcuseItem,
        status: 'REJECTED',
        rejectionReason: 'Không có minh chứng hợp lệ',
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('reject-btn-101')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('reject-btn-101'))

      await waitFor(() => {
        expect(screen.getByTestId('reject-reason-input')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('reject-reason-input'), {
        target: { value: 'Không có minh chứng hợp lệ' },
      })

      fireEvent.click(screen.getByTestId('confirm-reject-btn'))

      await waitFor(() => {
        expect(rejectSpy).toHaveBeenCalledWith(101, 'Không có minh chứng hợp lệ')
      })
    })

    it('khử độc XSS (XSS-01) khi hiển thị lý do và ghi chú từ chối có mã độc', async () => {
      const maliciousExcuseItem: ExcuseRequestItem = {
        ...mockExcuseItem,
        id: 102,
        reason: '<script>alert("XSS")</script>Sự cố khẩn cấp do mưa ngập',
        rejectionReason: '<img src="x" onerror="alert(1)">Minh chứng không đạt yêu cầu',
        status: 'REJECTED',
      }

      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockResolvedValueOnce({
        content: [maliciousExcuseItem],
        totalElements: 1,
        totalPages: 1,
        size: 15,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText(/#102/)).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('excuse-row-102'))
      await waitFor(() => {
        expect(screen.getByTestId('excuse-detail-drawer')).toBeTruthy()
      })

      // Mã script và event handler độc hại bị triệt tiêu hoàn toàn
      expect(document.body.innerHTML).not.toContain('<script>')
      expect(document.body.innerHTML).not.toContain('</script>')
      expect(document.body.innerHTML).not.toContain('onerror=')
      expect(document.body.innerHTML).not.toContain('alert(1)')
      // Nội dung text an toàn được giữ lại trong Modal chi tiết
      expect(screen.getByText(/Sự cố khẩn cấp do mưa ngập/)).toBeTruthy()
      expect(screen.getByText(/Minh chứng không đạt yêu cầu/)).toBeTruthy()
    })

    it('gắn ARIA tablist/tab/aria-selected cho các tab trạng thái và hiển thị nút Thử lại khi lỗi', async () => {
      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockRejectedValueOnce(
        new Error('Raw backend error')
      )

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      const tablist = screen.getByRole('tablist')
      expect(tablist).toBeTruthy()
      const tabs = screen.getAllByRole('tab')
      expect(tabs).toHaveLength(4)
      expect(screen.getByTestId('tab-pending').getAttribute('aria-selected')).toBe('true')
      expect(screen.getByTestId('tab-approved').getAttribute('aria-selected')).toBe('false')

      await waitFor(() => {
        expect(screen.getByRole('alert')).toBeTruthy()
        expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy()
      })
    })

    it('UXE-01/08/12: hỗ trợ nút liên kết #id cho bàn phím, ArrowLeft/ArrowRight + aria-controls trên tablist, và giữ pendingCount khi chuyển tab', async () => {
      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockImplementation(async (params) => {
        if (params?.status === 'APPROVED') {
          return {
            content: [{ ...mockExcuseItem, id: 202, status: 'APPROVED' }],
            totalElements: 1,
            totalPages: 1,
            page: 0,
            size: 10,
            first: true,
            last: true,
          }
        }
        return {
          content: [mockExcuseItem],
          totalElements: 3,
          totalPages: 1,
          page: 0,
          size: 10,
          first: true,
          last: true,
        }
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /#101/ })).toBeTruthy()
      })

      // UXE-01: nút link #101 mở ExcuseDetailModal
      fireEvent.click(screen.getByRole('button', { name: /#101/ }))
      await waitFor(() => {
        expect(screen.getByTestId('excuse-detail-drawer')).toBeTruthy()
      })
      fireEvent.click(screen.getByTestId('drawer-close-btn'))

      // UXE-08: aria-controls & ArrowRight chuyển sang tab APPROVED
      const tabPending = screen.getByTestId('tab-pending')
      expect(tabPending.getAttribute('aria-controls')).toBeTruthy()
      fireEvent.keyDown(tabPending, { key: 'ArrowRight' })

      await waitFor(() => {
        expect(screen.getByTestId('tab-approved').getAttribute('aria-selected')).toBe('true')
      })

      // UXE-12: pendingCount vẫn hiển thị (3) trên tab Chờ xử lý khi đang ở tab Đã phê duyệt
      await waitFor(() => {
        expect(tabPending.textContent).toContain('3')
      })
    })

    it('UXE-01/14: EmployeeExcuseHistoryView có nút #id mở drawer và SubmitExcuseModal không rò rỉ raw enum', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValue({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 10,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /#101/ })).toBeTruthy()
      })

      fireEvent.click(screen.getByRole('button', { name: /#101/ }))
      await waitFor(() => {
        expect(screen.getByTestId('excuse-detail-drawer')).toBeTruthy()
      })

      // UXE-14: SubmitExcuseModal không hiển thị raw enum CHECK_IN / CHECK_OUT trong option text
      render(
        <SubmitExcuseModal
          isOpen={true}
          onClose={vi.fn()}
          onSubmitExcuse={vi.fn()}
        />
      )
      const select = screen.getByTestId('excuse-punch-type-select')
      expect(select.textContent).not.toContain('CHECK_IN')
      expect(select.textContent).not.toContain('CHECK_OUT')
    })

    it('UXE-10 & UXE-11: EmployeeExcuseHistoryView gắn nhãn lọc trên trang hiện tại và đồng bộ bộ lọc URL', async () => {
      const getSpy = vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValue({
        content: [mockExcuseItem],
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 10,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter initialEntries={['/employee/excuses?status=APPROVED']}>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(getSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'APPROVED',
          })
        )
      })

      const searchInput = screen.getByPlaceholderText(/Lọc trên trang hiện tại/i)
      expect(searchInput).toBeTruthy()
    })

    it('Phase 2: AdminExcuseManagementView dùng SearchableCombobox size="sm" và Sentence case (không còn ĐÃ CHỐT / quẹt)', async () => {
      const lockedOct2026 = {
        id: 10,
        periodYear: 2026,
        periodMonth: 10,
        status: 'LOCKED' as const,
        pendingExcuses: 1,
        incompleteLogs: 0,
        openConflicts: 0,
        createdAt: '2026-10-01T00:00:00Z',
      }
      vi.spyOn(payrollPeriodService, 'getPayrollPeriods').mockResolvedValue([lockedOct2026])
      usePayrollPeriodStore.setState({
        periods: [lockedOct2026],
        loadedYears: [2026],
        selectedPeriod: lockedOct2026,
        isAdjustmentLocked: true,
      })

      vi.spyOn(excuseService, 'getAdminExcuseRequests').mockResolvedValueOnce({
        content: [{ ...mockExcuseItem, originalPunchTimestamp: undefined }],
        totalElements: 1,
        totalPages: 1,
        page: 0,
        size: 10,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <AdminExcuseManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('excuse-site-filter')).toBeTruthy()
      })

      const siteCombobox = screen.getByTestId('excuse-site-filter')
      expect(siteCombobox.className).toContain('h-9')
      expect(siteCombobox.className).toContain('rounded-lg')

      const lockedBanner = screen.getByTestId('excuse-payroll-locked-banner')
      expect(lockedBanner.textContent).toContain('trạng thái đã chốt')
      expect(lockedBanner.textContent).not.toContain('ĐÃ CHỐT')

      const excuseLink = await screen.findByRole('button', {
        name: new RegExp(`#${mockExcuseItem.id}`),
      })
      fireEvent.click(excuseLink)
      await waitFor(() => {
        expect(screen.getByText('Không có dữ liệu chấm công')).toBeTruthy()
      })
      expect(screen.queryByText('Không có dữ liệu quẹt')).toBeNull()
    })

    it('Phase 1 Polish: ExcuseDetailDrawer render an toàn payload <script>alert(1)</script> không dùng dangerouslySetInnerHTML', () => {
      const { rerender } = render(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={{
            ...mockExcuseItem,
            status: 'APPROVED',
            reason: '<b>Lý do hợp lệ</b><script>alert(1)</script>',
            note: '<i>Đã duyệt</i><script>alert(1)</script>',
            decidedAt: '2026-10-18T10:00:00Z',
          }}
        />
      )

      const reasonEl = screen.getByTestId('excuse-reason-text')
      expect(reasonEl.textContent).toBe('Lý do hợp lệ')
      expect(reasonEl.querySelectorAll('b, script').length).toBe(0)
      expect(screen.getByTestId('excuse-detail-drawer').textContent).not.toContain('alert(1)')
      expect(screen.getByTestId('excuse-detail-drawer').querySelectorAll('i, script').length).toBe(0)

      rerender(
        <ExcuseDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          request={{
            ...mockExcuseItem,
            status: 'REJECTED',
            reason: 'Lý do khác',
            rejectionReason: '<strong>Thiếu minh chứng</strong><script>alert(1)</script>',
            decidedAt: '2026-10-18T10:00:00Z',
          }}
        />
      )

      const drawer = screen.getByTestId('excuse-detail-drawer')
      expect(drawer.textContent).toContain('Thiếu minh chứng')
      expect(drawer.textContent).not.toContain('alert(1)')
      expect(drawer.querySelectorAll('strong, script').length).toBe(0)
    })

    it('Phase 1 Polish: EmployeeExcuseHistoryView dùng domainLabels, Phản hồi của nhân sự và EmptyState', async () => {
      vi.spyOn(excuseService, 'getMyExcuseRequests').mockResolvedValueOnce({
        content: [],
        totalElements: 0,
        totalPages: 0,
        size: 10,
        page: 0,
        first: true,
        last: true,
      })

      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('empty-state')).toBeTruthy()
      })
      fireEvent.click(screen.getByTestId('filter-toolbar-select'))
      expect(screen.getByRole('option', { name: 'Chờ duyệt' })).toBeTruthy()
      expect(screen.getByRole('option', { name: 'Đã duyệt' })).toBeTruthy()
      expect(screen.getByRole('option', { name: 'Từ chối' })).toBeTruthy()
    })
  })
})
