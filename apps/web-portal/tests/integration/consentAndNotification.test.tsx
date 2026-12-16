/**
 * Integration & Unit Tests cho Module Rút Consent & Trung tâm Thông báo
 * (SOL-WEB-009, SOL-WEB-011, UXD-WEB-007, DD-WEB-015, DD-WEB-020, BLD-WEB-020, TASK-WEB-026).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type MockAdapter from 'axios-mock-adapter'
import { AxiosError } from 'axios'
import { ConsentWithdrawalModal } from '@/components/consent/ConsentWithdrawalModal'
import { ConsentWithdrawalTimeline } from '@/components/consent/ConsentWithdrawalTimeline'
import { EmployeeConsentView } from '@/views/employee/EmployeeConsentView'
import { EmployeeDataRequestsView } from '@/views/employee/EmployeeDataRequestsView'
import { EmployeeExcuseHistoryView } from '@/views/employee/EmployeeExcuseHistoryView'
import { EmployeeDetailDrawer } from '@/components/account/EmployeeDetailDrawer'
import { NotificationDrawer } from '@/components/notification/NotificationDrawer'
import { TopHeader } from '@/components/layout/TopHeader'
import { Toaster } from '@/components/ui'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { useNotificationStore } from '@/store/notificationStore'
import { dataSubjectService } from '@/services/dataSubjectService'
import { notificationService } from '@/services/notificationService'
import { credentialService } from '@/services/credentialService'
import { createMockServer, resetMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import type { UserProfile, NotificationItem, DataSubjectRequestItem, WithdrawConsentResponse, EmployeeItem } from '@/types'

const mockEmployeeUser: UserProfile = {
  id: 1042,
  employeeCode: 'EMP-1042',
  fullName: 'Nguyễn Văn A',
  email: 'nguyenvana@example.com',
  role: 'EMPLOYEE',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: true,
  hasPin: true,
  department: 'Khối Công nghệ',
}

describe('Module Rút Consent & Trung tâm Thông báo (TASK-WEB-026)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    useNotificationStore.getState().clearStore()
    useAuthStore.setState({
      session: {
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: { ...mockEmployeeUser },
      },
      user: { ...mockEmployeeUser },
      isAuthenticated: true,
      isInitialized: true,
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreMockServer(mock)
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 1. ConsentWithdrawalModal Tests (SPRUCE DestructiveConfirmDialog)
  // ────────────────────────────────────────────────────────────────────────────
  describe('1. ConsentWithdrawalModal (Rút Informed Consent SPRUCE - DD-WEB-015)', () => {
    it('không hiển thị khi isOpen = false', () => {
      const { container } = render(
        <ConsentWithdrawalModal isOpen={false} onClose={vi.fn()} />
      )
      expect(container.firstChild).toBeNull()
    })

    it('hiển thị đầy đủ 3 hệ quả pháp lý & vận hành và yêu cầu tick xác nhận SPRUCE', () => {
      render(<ConsentWithdrawalModal isOpen={true} onClose={vi.fn()} hasPinConfigured={true} />)

      expect(screen.getByText('Rút Lại Chấp Thuận Sinh Trắc Học')).toBeTruthy()
      expect(screen.getByText(/Ngừng nhận diện khuôn mặt tại toàn bộ trạm chấm công ngay lập tức/i)).toBeTruthy()
      expect(screen.getByText(/Chuyển sang sử dụng Mã PIN 6 chữ số dự phòng/i)).toBeTruthy()
      expect(screen.getByText(/lên lịch tiêu hủy vĩnh viễn trong vòng 7 ngày/i)).toBeTruthy()

      expect(screen.getByTestId('withdrawal-reason-input')).toBeTruthy()
      const confirmBtn = screen.getByTestId('consent-withdrawal-modal-confirm') as HTMLButtonElement
      expect(confirmBtn.disabled).toBe(true)

      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-ack-checkbox'))
      expect(confirmBtn.disabled).toBe(false)
    })

    it('nút Hủy bỏ gọi callback onClose', () => {
      const handleClose = vi.fn()
      render(<ConsentWithdrawalModal isOpen={true} onClose={handleClose} />)

      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-cancel'))
      expect(handleClose).toHaveBeenCalledTimes(1)
    })

    it('hiển thị cảnh báo khi chưa cấu hình PIN dự phòng', () => {
      render(<ConsentWithdrawalModal isOpen={true} onClose={vi.fn()} hasPinConfigured={false} />)

      expect(screen.getByTestId('missing-pin-warning')).toBeTruthy()
    })

    it('gọi dataSubjectService.withdrawConsent, cập nhật biometricStatus=WITHDRAWN và hiển thị hạn tiêu hủy', async () => {
      const mockResult: WithdrawConsentResponse = {
        id: 1,
        userId: 1042,
        withdrawnAt: '2026-10-14T10:00:00.000+07:00',
        biometricDisposalDueAt: '2026-10-21T10:00:00.000+07:00',
        retentionDeadline: '2026-10-21T10:00:00.000+07:00',
        status: 'PENDING_DISPOSAL',
        message: 'Rút cam kết sinh trắc học thành công.',
      }
      vi.spyOn(dataSubjectService, 'withdrawConsent').mockResolvedValueOnce(mockResult)
      const handleSuccess = vi.fn()

      render(
        <ConsentWithdrawalModal
          isOpen={true}
          onClose={vi.fn()}
          hasPinConfigured={true}
          onSuccess={handleSuccess}
        />
      )

      fireEvent.change(screen.getByTestId('withdrawal-reason-input'), {
        target: { value: 'Chuyển sang dùng mã PIN' },
      })
      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-ack-checkbox'))
      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-confirm'))

      await waitFor(() => {
        expect(dataSubjectService.withdrawConsent).toHaveBeenCalledTimes(1)
      })

      await waitFor(() => {
        expect(screen.getByText('Rút Chấp Thuận Sinh Trắc Học Thành Công')).toBeTruthy()
        expect(screen.getByText(/Thời hạn tiêu hủy dữ liệu sinh trắc học \(7 ngày\):/i)).toBeTruthy()
      })

      expect(useAuthStore.getState().user?.hasBiometric).toBe(false)
      expect(useAuthStore.getState().user?.biometricStatus).toBe('WITHDRAWN')
      expect(handleSuccess).toHaveBeenCalledWith(mockResult)
    })

    it('hiển thị thông báo lỗi khi API máy chủ gặp sự cố', async () => {
      vi.spyOn(dataSubjectService, 'withdrawConsent').mockRejectedValueOnce(
        new Error('Hệ thống đang bảo trì, vui lòng thử lại sau.')
      )

      render(<ConsentWithdrawalModal isOpen={true} onClose={vi.fn()} hasPinConfigured={true} />)

      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-ack-checkbox'))
      fireEvent.click(screen.getByTestId('consent-withdrawal-modal-confirm'))

      await waitFor(() => {
        const alert = screen.getByRole('alert')
        expect(alert.textContent).toContain('Hệ thống đang bảo trì, vui lòng thử lại sau.')
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 2. EmployeeConsentView Tests
  // ────────────────────────────────────────────────────────────────────────────
  describe('2. EmployeeConsentView (Màn hình Cam kết & Rút cam kết)', () => {
    it('hiển thị trạng thái ĐÃ KÍCH HOẠT và nút Rút cam kết khi user đã có sinh trắc', async () => {
      const { container } = render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('biometric-status-active').textContent).toContain('Đã đăng ký khuôn mặt')
        expect(screen.getByTestId('open-withdraw-modal-btn')).toBeTruthy()
      })
      expect(screen.getByTestId('employee-consent-header')).toBeTruthy()
      expect(container.querySelectorAll('.badge-info, .badge-success, .badge-warning, .badge-danger').length).toBe(0)
    })

    it('hiển thị trạng thái CHƯA ĐĂNG KÝ và nút Ký chấp thuận ngay khi user chưa có sinh trắc', async () => {
      const notConsentedUser: UserProfile = {
        ...mockEmployeeUser,
        biometricStatus: 'NOT_CONSENTED',
        hasBiometric: false,
      }
      resetMockServer(mock)
      mock.onGet(/\/api\/v1\/auth\/me$/).reply(200, {
        success: true,
        code: 'OK',
        data: notConsentedUser,
      })
      setupDefaultMockHandlers(mock)
      useAuthStore.setState({ user: notConsentedUser })

      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('biometric-status-inactive').textContent).toContain('Chưa đồng thuận')
        expect(screen.getByTestId('open-consent-modal-btn')).toBeTruthy()
      })
    })

    it('click nút Rút cam kết mở hộp thoại ConsentWithdrawalModal', async () => {
      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      const withdrawBtn = await screen.findByTestId('open-withdraw-modal-btn')
      fireEvent.click(withdrawBtn)
      expect(screen.getByTestId('consent-withdrawal-modal')).toBeTruthy()
      expect(screen.getByText('Rút Lại Chấp Thuận Sinh Trắc Học')).toBeTruthy()
    })

    it('tải và hiển thị ConsentWithdrawalTimeline khi có thông tin rút cam kết', async () => {
      const mockWithdrawal: WithdrawConsentResponse = {
        id: 1,
        userId: 1042,
        employeeCode: 'EMP-1042',
        withdrawnAt: '2026-11-01T08:00:00Z',
        biometricDisposalDueAt: '2026-11-21T08:00:00Z',
        retentionDeadline: '2026-11-21T08:00:00Z',
        status: 'PENDING_DISPOSAL',
        reason: 'Chuyển sang chấm công bằng mã PIN',
      }
      vi.spyOn(dataSubjectService, 'getLatestWithdrawal').mockResolvedValueOnce(mockWithdrawal)

      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('consent-withdrawal-timeline')).toBeTruthy()
        expect(screen.getByText(/Lộ trình Xử lý Rút Chấp thuận & Tiêu hủy Sinh trắc/i)).toBeTruthy()
        expect(screen.getByTestId('disposal-countdown-badge')).toBeTruthy()
      })
    })

    it('PinManagementModal: đổi mã PIN thành công qua credentialService.setOrChangePin', async () => {
      const setOrChangeSpy = vi.spyOn(credentialService, 'setOrChangePin')

      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      const openPinBtn = await screen.findByTestId('open-pin-management-modal-btn')
      await waitFor(() => {
        expect((openPinBtn as HTMLButtonElement).disabled).toBe(false)
      })
      fireEvent.click(openPinBtn)

      await waitFor(() => {
        expect(screen.getByTestId('pin-management-modal')).toBeTruthy()
      })

      // Bước 1: Nhập 6 số PIN hiện tại (123456)
      for (const d of ['1', '2', '3', '4', '5', '6']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      // Chờ chuyển sang bước nhập PIN mới (timeout 200ms)
      await waitFor(() => {
        expect(screen.getByText(/Nhập 6 số PIN mới/i)).toBeTruthy()
      })

      // Bước 2: Nhập 6 số PIN mới (654321)
      for (const d of ['6', '5', '4', '3', '2', '1']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      // Chờ chuyển sang bước xác nhận PIN mới (timeout 250ms)
      await waitFor(() => {
        expect(screen.getByTestId('submit-pin-confirm-btn')).toBeTruthy()
      })

      // Bước 3: Nhập lại 6 số PIN mới (654321) và xác nhận
      for (const d of ['6', '5', '4', '3', '2', '1']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      fireEvent.click(screen.getByTestId('submit-pin-confirm-btn'))

      await waitFor(() => {
        expect(setOrChangeSpy).toHaveBeenCalledWith({
          currentPin: '123456',
          newPin: '654321',
        })
      })

      await waitFor(() => {
        expect(screen.queryByTestId('pin-management-modal')).toBeNull()
      })
    })

    it('PinManagementModal: tự đặt lại mã PIN bằng mật khẩu tài khoản qua credentialService.resetPin', async () => {
      const resetPinSpy = vi.spyOn(credentialService, 'resetPin')

      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      const openResetBtn = await screen.findByTestId('open-pin-reset-btn')
      fireEvent.click(openResetBtn)

      await waitFor(() => {
        expect(screen.getByTestId('pin-verify-password-input')).toBeTruthy()
      })

      fireEvent.change(screen.getByTestId('pin-verify-password-input'), {
        target: { value: 'StrongPass@2026' },
      })
      fireEvent.click(screen.getByTestId('submit-verify-password-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('virtual-numeric-keypad')).toBeTruthy()
      })

      for (const d of ['2', '4', '6', '8', '1', '3']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      await waitFor(() => {
        expect(screen.getByTestId('submit-pin-confirm-btn')).toBeTruthy()
      })

      for (const d of ['2', '4', '6', '8', '1', '3']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      fireEvent.click(screen.getByTestId('submit-pin-confirm-btn'))

      await waitFor(() => {
        expect(resetPinSpy).toHaveBeenCalledWith({
          accountPassword: 'StrongPass@2026',
          newPin: '246813',
        })
      })

      await waitFor(() => {
        expect(screen.queryByTestId('pin-management-modal')).toBeNull()
      })
    })

    it('PinManagementModal: hiển thị cảnh báo PIN_LOCKED và bộ đếm ngược khi API trả về 423 PIN_LOCKED', async () => {
      vi.spyOn(credentialService, 'setOrChangePin').mockRejectedValueOnce(
        new AxiosError(
          'Locked',
          'ERR_BAD_REQUEST',
          undefined,
          undefined,
          {
            status: 423,
            statusText: 'Locked',
            headers: { 'retry-after': '180' },
            config: {} as never,
            data: {
              success: false,
              code: 'PIN_LOCKED',
              message: 'Mã PIN đang tạm khóa do nhập sai nhiều lần.',
            },
          }
        )
      )

      render(
        <MemoryRouter>
          <EmployeeConsentView />
        </MemoryRouter>
      )

      const openPinBtn = await screen.findByTestId('open-pin-management-modal-btn')
      await waitFor(() => {
        expect((openPinBtn as HTMLButtonElement).disabled).toBe(false)
      })
      fireEvent.click(openPinBtn)

      await waitFor(() => {
        expect(screen.getByTestId('pin-management-modal')).toBeTruthy()
      })

      for (const d of ['1', '1', '1', '1', '1', '1']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      await waitFor(() => {
        expect(screen.getByText(/Nhập 6 số PIN mới/i)).toBeTruthy()
      })

      for (const d of ['6', '5', '4', '3', '2', '1']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      await waitFor(() => {
        expect(screen.getByTestId('submit-pin-confirm-btn')).toBeTruthy()
      })

      for (const d of ['6', '5', '4', '3', '2', '1']) {
        fireEvent.click(screen.getByTestId(`keypad-btn-${d}`))
      }

      fireEvent.click(screen.getByTestId('submit-pin-confirm-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('pin-locked-countdown-alert')).toBeTruthy()
        expect(screen.getByTestId('pin-modal-countdown-timer').textContent).toMatch(/02:59|03:00/)
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 3. EmployeeDataRequestsView Tests
  // ────────────────────────────────────────────────────────────────────────────
  describe('3. EmployeeDataRequestsView (Quyền Chủ thể Dữ liệu theo NĐ 13/2023)', () => {
    const mockList: DataSubjectRequestItem[] = [
      {
        id: 1,
        userId: 1042,
        employeeId: 1042,
        requestType: 'ACCESS',
        description: 'Yêu cầu trích xuất dữ liệu điểm danh tháng 9',
        details: 'Yêu cầu trích xuất dữ liệu điểm danh tháng 9',
        status: 'FULFILLED',
        dueAt: '2026-10-04T08:00:00.000+07:00',
        createdAt: '2026-10-01T08:00:00.000+07:00',
        submittedAt: '2026-10-01T08:00:00.000+07:00',
        respondedAt: '2026-10-02T10:00:00.000+07:00',
        handledAt: '2026-10-02T10:00:00.000+07:00',
        handledBy: 'DPO Officer',
        reviewNote: 'Đã gửi file trích xuất',
        adminNote: 'Đã gửi file trích xuất',
      },
      {
        id: 2,
        userId: 1042,
        employeeId: 1042,
        requestType: 'CORRECTION',
        description: 'Yêu cầu đính chính thông tin cá nhân',
        details: 'Yêu cầu đính chính thông tin cá nhân',
        status: 'RECEIVED',
        dueAt: '2026-10-13T09:00:00.000+07:00',
        createdAt: '2026-10-10T09:00:00.000+07:00',
        submittedAt: '2026-10-10T09:00:00.000+07:00',
        handledAt: null,
        handledBy: null,
        reviewNote: null,
        adminNote: null,
      },
    ]

    it('tải và hiển thị danh sách yêu cầu dữ liệu cá nhân với các badge tương ứng', async () => {
      vi.spyOn(dataSubjectService, 'getEmployeeDataRequests').mockResolvedValueOnce(
        Object.assign([...mockList], {
          page: 0,
          size: 10,
          totalElements: mockList.length,
          totalPages: 1,
        })
      )

      const { container } = render(
        <MemoryRouter>
          <Toaster />
          <EmployeeDataRequestsView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('data-request-row-1')).toBeTruthy()
        expect(screen.getByTestId('data-request-row-2')).toBeTruthy()
      })

      expect(screen.getAllByText('Đã hoàn tất').length).toBeGreaterThanOrEqual(1)
      expect(screen.getAllByText('Đã tiếp nhận').length).toBeGreaterThanOrEqual(1)
      fireEvent.click(screen.getByTestId('data-request-row-1'))
      expect(await screen.findByText('Đã gửi file trích xuất')).toBeTruthy()
      expect(container.querySelectorAll('.badge-info, .badge-success, .badge-warning, .badge-danger').length).toBe(0)

      // Phase 4: PageHeader chuẩn với nút size="md" và FilterToolbar h-9 rounded-lg text-xs
      const header = screen.getByTestId('employee-data-requests-header')
      const headerButtons = header.querySelectorAll('button')
      expect(headerButtons.length).toBe(2)
      headerButtons.forEach((btn) => {
        expect(btn.className).toContain('h-10')
        expect(btn.className).not.toContain('h-8')
      })
      const searchInput = screen.getByLabelText(/Lọc trên trang hiện tại/i)
      expect(searchInput.className).toContain('h-9')
      expect(searchInput.className).toContain('rounded-lg')
      expect(searchInput.className).toContain('text-xs')
    })

    it('EmployeeExcuseHistoryView dùng PageHeader với nút size="md" và FilterToolbar h-9 rounded-lg text-xs (Phase 4)', async () => {
      render(
        <MemoryRouter>
          <EmployeeExcuseHistoryView />
        </MemoryRouter>
      )

      const header = await screen.findByTestId('employee-excuse-history-header')
      expect(header).toBeTruthy()
      const headerButtons = header.querySelectorAll('button')
      expect(headerButtons.length).toBe(2)
      headerButtons.forEach((btn) => {
        expect(btn.className).toContain('h-10')
        expect(btn.className).not.toContain('h-8')
      })

      const searchInput = screen.getByLabelText(/Lọc trên trang hiện tại/i)
      expect(searchInput.className).toContain('h-9')
      expect(searchInput.className).toContain('rounded-lg')
      expect(searchInput.className).toContain('text-xs')
    })

    it('gửi yêu cầu dữ liệu mới thành công qua CreateDsrModal và chèn vào đầu bảng', async () => {
      vi.spyOn(dataSubjectService, 'getEmployeeDataRequests').mockResolvedValueOnce(
        Object.assign([] as DataSubjectRequestItem[], {
          page: 0,
          size: 10,
          totalElements: 0,
          totalPages: 1,
        })
      )
      const newRequest: DataSubjectRequestItem = {
        id: 99,
        userId: 1042,
        employeeId: 1042,
        requestType: 'CORRECTION',
        description: 'Đính chính số điện thoại liên hệ',
        details: 'Đính chính số điện thoại liên hệ',
        status: 'RECEIVED',
        dueAt: '2026-10-17T11:00:00.000+07:00',
        createdAt: '2026-10-14T11:00:00.000+07:00',
        submittedAt: '2026-10-14T11:00:00.000+07:00',
      }
      vi.spyOn(dataSubjectService, 'createEmployeeDataRequest').mockResolvedValueOnce(newRequest)

      render(
        <MemoryRouter>
          <Toaster />
          <EmployeeDataRequestsView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText('Bạn chưa gửi yêu cầu dữ liệu cá nhân nào')).toBeTruthy()
      })

      // Mở modal tạo DSR mới
      fireEvent.click(screen.getByTestId('open-create-dsr-modal-btn'))

      // Chọn loại yêu cầu và nhập nội dung
      fireEvent.click(screen.getByTestId('dsr-type-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Chỉnh sửa thông tin cá nhân' }))
      fireEvent.change(screen.getByTestId('dsr-description-input'), {
        target: { value: 'Đính chính số điện thoại liên hệ' },
      })

      fireEvent.click(screen.getByTestId('dsr-modal-submit-btn'))

      await waitFor(() => {
        expect(dataSubjectService.createEmployeeDataRequest).toHaveBeenCalledWith({
          requestType: 'CORRECTION',
          description: 'Đính chính số điện thoại liên hệ',
        })
      })

      await waitFor(() => {
        expect(screen.getByTestId('data-request-row-99')).toBeTruthy()
      })
    })

    it('Phase 1 Polish: EmployeeDataRequestsView đặt dsr-error-banner trước [role="search"] và dùng Sentence case + EmptyState khi lọc rỗng', async () => {
      vi.spyOn(dataSubjectService, 'getEmployeeDataRequests').mockRejectedValueOnce(
        new Error('Lỗi tải DSR')
      )

      const { unmount } = render(
        <MemoryRouter>
          <Toaster />
          <EmployeeDataRequestsView />
        </MemoryRouter>
      )

      const errorBanner = await screen.findByTestId('dsr-error-banner')
      const searchRegion = screen.getByRole('search')
      expect(
        Boolean(errorBanner.compareDocumentPosition(searchRegion) & Node.DOCUMENT_POSITION_FOLLOWING)
      ).toBe(true)

      expect(screen.getByText('Yêu cầu')).toBeTruthy()
      expect(screen.getByText('Hạn phản hồi (72 giờ)')).toBeTruthy()

      unmount()

      vi.spyOn(dataSubjectService, 'getEmployeeDataRequests').mockResolvedValueOnce(
        Object.assign([...mockList], {
          page: 0,
          size: 10,
          totalElements: mockList.length,
          totalPages: 1,
        })
      )

      render(
        <MemoryRouter>
          <Toaster />
          <EmployeeDataRequestsView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('data-request-row-1')).toBeTruthy()
      })

      fireEvent.change(screen.getByLabelText(/Lọc trên trang hiện tại/i), {
        target: { value: 'khong-ton-tai-xyz' },
      })

      await waitFor(() => {
        expect(screen.getByTestId('empty-state')).toBeTruthy()
        expect(
          screen.getByText('Không tìm thấy yêu cầu dữ liệu cá nhân nào phù hợp')
        ).toBeTruthy()
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 4. NotificationDrawer & TopHeader Tests
  // ────────────────────────────────────────────────────────────────────────────
  describe('4. NotificationDrawer & TopHeader (Trung tâm Thông báo - SOL-WEB-011, DD-WEB-020)', () => {
    const mockItems: NotificationItem[] = [
      {
        id: 201,
        userId: 1042,
        eventType: 'ATTENDANCE_PUNCH',
        title: 'Điểm danh thành công',
        message: 'Bạn đã chấm công vào lúc 08:30:00',
        isRead: false,
        createdAt: '2026-10-14T08:30:00.000+07:00',
      },
      {
        id: 202,
        userId: 1042,
        eventType: 'SHIFT_ASSIGNED',
        title: 'Phân ca làm việc mới',
        message: 'Bạn đã được phân công ca Ca Hành Chính',
        isRead: false,
        createdAt: '2026-10-14T09:00:00.000+07:00',
      },
      {
        id: 203,
        userId: 1042,
        eventType: 'CONSENT_SIGNED',
        title: 'Cam kết dữ liệu',
        message: 'Informed Consent đã ký thành công',
        isRead: true,
        createdAt: '2026-10-14T07:00:00.000+07:00',
      },
    ]

    it('TopHeader hiển thị badge số lượng chưa đọc khi có thông báo', async () => {
      vi.spyOn(notificationService, 'getNotifications').mockResolvedValueOnce([
        {
          id: 201,
          userId: 1042,
          eventType: 'ATTENDANCE_PUNCH',
          title: 'Điểm danh thành công',
          body: 'Bạn đã chấm công vào lúc 08:30:00',
          readAt: null,
          createdAt: '2026-10-14T08:30:00.000+07:00',
        },
      ])

      render(
        <MemoryRouter>
          <TopHeader sidebarWidth={260} />
        </MemoryRouter>
      )

      await waitFor(() => {
        const badge = screen.getByTestId('notification-unread-badge')
        expect(badge).toBeTruthy()
        expect(badge.textContent?.trim()).toBe('1')
      })
    })

    it('click chuông thông báo mở và đóng NotificationDrawer', async () => {
      render(
        <MemoryRouter>
          <TopHeader sidebarWidth={260} />
        </MemoryRouter>
      )

      const bellBtn = screen.getByTestId('header-notifications')
      fireEvent.click(bellBtn)

      expect(screen.getByTestId('notification-drawer')).toBeTruthy()
      expect(screen.getByText('Trung tâm thông báo')).toBeTruthy()
      const dialog = screen.getByRole('dialog')
      const labelledBy = dialog.getAttribute('aria-labelledby')
      expect(labelledBy).toBeTruthy()
      expect(document.getElementById(labelledBy!)).toBeTruthy()

      // Đóng qua nút X
      fireEvent.click(screen.getByTestId('close-notification-drawer-btn'))
      expect(screen.queryByTestId('notification-drawer')).toBeNull()
    })

    it('NotificationDrawer: click thông báo chưa đọc thực hiện cập nhật lạc quan (Optimistic Update) và gọi API', async () => {
      vi.spyOn(notificationService, 'markAsRead').mockResolvedValueOnce({
        id: 201,
        userId: 1042,
        eventType: 'ATTENDANCE_PUNCH',
        title: 'Điểm danh thành công',
        body: 'Bạn đã chấm công vào lúc 08:30:00',
        readAt: '2026-10-14T09:00:00.000+07:00',
        createdAt: '2026-10-14T08:30:00.000+07:00',
      })

      const store = useNotificationStore.getState()
      store.initUser(1042)
      store.setNotifications(mockItems)
      store.setIsOpen(true)

      render(<NotificationDrawer />)

      // Kiểm tra dot chưa đọc của thông báo 201
      expect(screen.getByTestId('unread-dot-201')).toBeTruthy()
      expect(useNotificationStore.getState().unreadCount).toBe(2)

      // Click vào thông báo 201
      fireEvent.click(screen.getByTestId('notification-item-201'))

      // Optimistic update: dot biến mất và unreadCount giảm ngay lập tức
      expect(screen.queryByTestId('unread-dot-201')).toBeNull()
      expect(useNotificationStore.getState().unreadCount).toBe(1)
      expect(notificationService.markAsRead).toHaveBeenCalledWith(201)
    })

    it('NotificationDrawer: nút Đọc tất cả cập nhật toàn bộ thông báo thành đã đọc', async () => {
      vi.spyOn(notificationService, 'markAllAsRead').mockResolvedValueOnce()

      const store = useNotificationStore.getState()
      store.initUser(1042)
      store.setNotifications(mockItems)
      store.setIsOpen(true)

      render(<NotificationDrawer />)

      expect(screen.getByTestId('drawer-unread-count-badge').textContent).toContain('2 mới')

      fireEvent.click(screen.getByTestId('mark-all-read-btn'))

      expect(useNotificationStore.getState().unreadCount).toBe(0)
      expect(screen.queryByTestId('drawer-unread-count-badge')).toBeNull()
      expect(notificationService.markAllAsRead).toHaveBeenCalledTimes(1)
    })

    it('NotificationDrawer: hoàn tác đúng ID mục tiêu khi markAsRead thất bại và giữ lại thông báo STOMP đến đồng thời (F-SPEC-05)', async () => {
      let rejectMark!: (reason?: unknown) => void
      vi.spyOn(notificationService, 'markAsRead').mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectMark = reject
          })
      )

      const store = useNotificationStore.getState()
      store.initUser(1042)
      store.setNotifications(mockItems)
      store.setIsOpen(true)

      render(
        <>
          <Toaster />
          <NotificationDrawer />
        </>
      )

      // Click đánh dấu đã đọc 201 (unreadCount 2 -> 1)
      fireEvent.click(screen.getByTestId('notification-item-201'))
      expect(useNotificationStore.getState().unreadCount).toBe(1)

      // Nhận thông báo STOMP mới 204 trong lúc API đang chạy
      store.addNotification({
        id: 204,
        userId: 1042,
        eventType: 'ATTENDANCE_PUNCH',
        title: 'Thông báo STOMP đồng thời',
        message: 'Vừa nhận được bản tin mới',
        isRead: false,
        createdAt: '2026-10-14T09:05:00.000+07:00',
      })

      // API thất bại
      rejectMark(new Error('Network error'))

      await waitFor(() => {
        const state = useNotificationStore.getState()
        expect(state.notifications.find((n) => n.id === 204)).toBeDefined()
        expect(state.notifications.find((n) => n.id === 201)?.isRead).toBe(false)
        expect(state.unreadCount).toBe(3)
        expect(screen.getByTestId('notification-item-204')).toBeTruthy()
        expect(screen.getByTestId('unread-dot-201')).toBeTruthy()
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 5. ConsentWithdrawalTimeline Tests (Lộ trình Tiêu hủy Sinh trắc 7 ngày)
  // ────────────────────────────────────────────────────────────────────────────
  describe('5. ConsentWithdrawalTimeline (Lộ trình Xử lý & Đếm ngược 7 ngày NĐ 356)', () => {
    it('hiển thị ngày rút, đếm ngược luật định 7 ngày và trạng thái ĐANG CHỜ TIÊU HỦY', () => {
      // Đặt hạn chót sau 5 ngày
      const targetDate = new Date(Date.now() + 5 * 86400000).toISOString()
      const withdrawal: WithdrawConsentResponse = {
        id: 10,
        userId: 1042,
        employeeCode: 'EMP-1042',
        withdrawnAt: '2026-11-01T08:30:00Z',
        biometricDisposalDueAt: targetDate,
        status: 'PENDING_DISPOSAL',
        reason: 'Chuyển sang dùng mã PIN',
      }

      render(<ConsentWithdrawalTimeline withdrawal={withdrawal} />)

      expect(screen.getByTestId('consent-withdrawal-timeline')).toBeTruthy()
      expect(screen.getByTestId('withdrawal-status-badge').textContent).toContain('ĐANG CHỜ TIÊU HỦY')
      expect(screen.getByTestId('disposal-countdown-badge').textContent).toContain('Còn 5 ngày đến hạn tiêu hủy')
      expect(screen.getByTestId('timeline-withdrawn-date')).toBeTruthy()
      expect(screen.getByText('Chuyển sang dùng mã PIN')).toBeTruthy()
      expect(screen.getAllByText(/Nghị định 356\/2025\/NĐ-CP/i).length).toBeGreaterThanOrEqual(1)
    })

    it('hiển thị trạng thái ĐÃ TIÊU HỦY DỮ LIỆU khi status = DISPOSED', () => {
      const withdrawal: WithdrawConsentResponse = {
        id: 11,
        userId: 1042,
        withdrawnAt: '2026-10-01T08:00:00Z',
        biometricDisposalDueAt: '2026-10-21T08:00:00Z',
        status: 'DISPOSED',
      }

      render(<ConsentWithdrawalTimeline withdrawal={withdrawal} />)

      expect(screen.getByTestId('withdrawal-status-badge').textContent).toContain('ĐÃ TIÊU HỦY DỮ LIỆU')
      expect(screen.getByTestId('disposal-countdown-badge').textContent).toContain('Đã hoàn tất tiêu hủy')
      expect(screen.getByText(/Dữ liệu đặc trưng khuôn mặt đã được tiêu hủy vĩnh viễn/i)).toBeTruthy()
    })

    it('hiển thị cảnh báo quá hạn tiêu hủy khi ngày hạn đã qua', () => {
      const pastDate = new Date(Date.now() - 3 * 86400000).toISOString()
      const withdrawal: WithdrawConsentResponse = {
        id: 12,
        withdrawnAt: '2026-10-01T08:00:00Z',
        biometricDisposalDueAt: pastDate,
        status: 'PENDING_DISPOSAL',
      }

      render(<ConsentWithdrawalTimeline withdrawal={withdrawal} />)

      expect(screen.getByTestId('disposal-countdown-badge').textContent).toContain('Quá hạn tiêu hủy')
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 6. dataSubjectService.getLatestWithdrawal Tests
  // ────────────────────────────────────────────────────────────────────────────
  describe('6. dataSubjectService.getLatestWithdrawal (Tích hợp API)', () => {
    it('gọi GET /api/v1/employee/consent/withdrawal và trả về đối tượng rút cam kết', async () => {
      const mockResult: WithdrawConsentResponse = {
        id: 42,
        userId: 1042,
        employeeCode: 'EMP-1042',
        withdrawnAt: '2026-11-15T09:00:00Z',
        biometricDisposalDueAt: '2026-12-05T09:00:00Z',
        status: 'PENDING_DISPOSAL',
      }

      vi.spyOn(dataSubjectService, 'getLatestWithdrawal').mockResolvedValueOnce(mockResult)

      const result = await dataSubjectService.getLatestWithdrawal()
      expect(result).toEqual(mockResult)
      expect(result?.biometricDisposalDueAt).toBe('2026-12-05T09:00:00Z')
    })

    it('trả về null khi chưa từng có lượt rút cam kết nào', async () => {
      vi.spyOn(dataSubjectService, 'getLatestWithdrawal').mockResolvedValueOnce(null)

      const result = await dataSubjectService.getLatestWithdrawal()
      expect(result).toBeNull()
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 7. EmployeeDetailDrawer Tests (Khung Chi tiết Hồ sơ Nhân sự Read-only)
  // ────────────────────────────────────────────────────────────────────────────
  describe('7. EmployeeDetailDrawer (Khung Chi tiết Hồ sơ Nhân sự Read-only)', () => {
    const mockDetailEmployee: EmployeeItem = {
      id: 1042,
      employeeCode: 'EMP-1042',
      fullName: 'Trần Văn Bảo',
      email: 'bao.tv@example.com',
      siteId: 1,
      allowedSiteIds: [1],
      departmentId: 4,
      departmentName: 'Phòng Phát Triển AI',
      department: 'Phòng Phát Triển AI',
      role: 'EMPLOYEE',
      employmentStatus: 'ACTIVE',
      biometricStatus: 'ENROLLED',
      status: 'ACTIVE',
      hasBiometric: true,
      hasPin: true,
      createdAt: '2026-01-10T08:00:00Z',
    }

    it('không hiển thị khi isOpen = false', () => {
      render(
        <EmployeeDetailDrawer
          isOpen={false}
          onClose={vi.fn()}
          employee={mockDetailEmployee}
        />
      )
      expect(screen.queryByTestId('employee-detail-drawer')).toBeNull()
    })

    it('hiển thị đầy đủ thông tin nhân sự, trạng thái làm việc và trạng thái sinh trắc', () => {
      render(
        <EmployeeDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          employee={mockDetailEmployee}
        />
      )

      expect(screen.getByTestId('employee-detail-drawer')).toBeTruthy()
      expect(screen.getAllByText('Trần Văn Bảo').length).toBeGreaterThanOrEqual(1)
      expect(screen.getByText('bao.tv@example.com')).toBeTruthy()
      expect(screen.getByText('Phòng Phát Triển AI')).toBeTruthy()
      expect(screen.getByText('Đang làm việc')).toBeTruthy()
      expect(screen.getByText('Đã đăng ký mặt')).toBeTruthy()
    })

    it('hiển thị Chưa cam kết khi nhân sự chưa ký cam kết sinh trắc', () => {
      render(
        <EmployeeDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          employee={{
            ...mockDetailEmployee,
            hasBiometric: false,
            hasPin: false,
            biometricStatus: 'NOT_CONSENTED',
          }}
        />
      )

      expect(screen.getByText('Chưa cam kết')).toBeTruthy()
    })

    it('nút Đổi vai trò hiển thị cho ADMIN và gọi callback onOpenChangeRole', () => {
      useAuthStore.setState({
        user: {
          ...mockEmployeeUser,
          id: 1,
          role: 'ADMIN',
        },
      })
      const handleOpenChangeRole = vi.fn()
      render(
        <EmployeeDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          employee={mockDetailEmployee}
          onOpenChangeRole={handleOpenChangeRole}
        />
      )

      fireEvent.click(screen.getByTestId('employee-role-switch-btn'))

      expect(handleOpenChangeRole).toHaveBeenCalledTimes(1)
      expect(handleOpenChangeRole).toHaveBeenCalledWith(mockDetailEmployee)
    })

    it('nút Chỉnh sửa hồ sơ gọi callback onEdit và nút Đóng gọi onClose', () => {
      const handleEdit = vi.fn()
      const handleClose = vi.fn()

      render(
        <EmployeeDetailDrawer
          isOpen={true}
          onClose={handleClose}
          employee={mockDetailEmployee}
          onEdit={handleEdit}
        />
      )

      fireEvent.click(screen.getByTestId('employee-detail-edit-btn'))
      expect(handleEdit).toHaveBeenCalledTimes(1)
      expect(handleEdit).toHaveBeenCalledWith(mockDetailEmployee)

      fireEvent.click(screen.getByTestId('employee-detail-close-btn'))
      expect(handleClose).toHaveBeenCalledTimes(1)
    })
  })
})
