/**
 * Tier 3 Integration Tests — UI-01 (Forgot/Reset Password) & UI-24 (STOMP Forced Logout Banner)
 * Strict OpenAPI/STOMP/RBAC verification via createMockServer() + StompMockHarness + QueryClient + MemoryRouter.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type MockAdapter from 'axios-mock-adapter'
import { AppRoutes } from '@/routes/AppRoutes'
import { apiClient } from '@/services/apiClient'
import { stompClientService } from '@/services/stompClientService'
import { useAuthStore } from '@/store/authStore'
import { useStompConnectionStore } from '@/store/stompConnectionStore'
import {
  createMockServer,
  resetMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
  stompMockHarness,
} from '@tests/mocks'
import { mockAdminUser, mockEmployeeUser } from '@tests/mocks/fixtures'

function renderWithRouter(initialEntries: Array<string | { pathname: string; state?: unknown }>) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    ),
  }
}

describe('UI-01 Quên/Đặt Lại Mật Khẩu & UI-24 STOMP Forced Logout Integration', () => {
  let mock: MockAdapter
  let unsubErrorBridge: { unsubscribe: () => void } | null = null

  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    stompMockHarness.reset()
    useAuthStore.getState().clearSession()
    useAuthStore.getState().clearForcedLogoutBanner()
    useAuthStore.setState({ isInitialized: true })
    useStompConnectionStore.setState({ status: 'DISCONNECTED' })

    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
  })

  afterEach(() => {
    unsubErrorBridge?.unsubscribe()
    unsubErrorBridge = null
    restoreMockServer(mock)
    stompMockHarness.reset()
    useAuthStore.getState().clearSession()
    useAuthStore.getState().clearForcedLogoutBanner()
    vi.useRealTimers()
  })

  describe('UI-01: /forgot-password (POST /api/v1/auth/forgot-password)', () => {
    it('hiển thị trạng thái Loading rồi Success trung tính (202 Accepted) khi gửi email hợp lệ', async () => {
      let resolveRequest: ((value: [number, Record<string, unknown>]) => void) | null = null
      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/auth\/forgot-password$/).reply(
        () =>
          new Promise<[number, Record<string, unknown>]>((resolve) => {
            resolveRequest = resolve
          })
      )
      setupDefaultMockHandlers(mock)

      renderWithRouter(['/forgot-password'])

      const emailInput = await screen.findByTestId('forgot-email-input')
      const submitBtn = screen.getByTestId('forgot-password-submit')

      fireEvent.change(emailInput, { target: { value: 'nhanvien@company.com' } })
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(submitBtn.hasAttribute('disabled')).toBe(true)
        expect(submitBtn.textContent).toContain('Đang gửi')
      })

      await act(async () => {
        resolveRequest?.([
          202,
          {
            success: true,
            code: 'ACCEPTED',
            message:
              'Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.',
            data: null,
          },
        ])
      })

      await waitFor(() => {
        expect(screen.getByTestId('forgot-password-success')).toBeTruthy()
      })
      expect(screen.getByTestId('forgot-password-success').textContent).toContain(
        'Đã tiếp nhận yêu cầu'
      )
      expect(screen.getByTestId('back-to-login-link').getAttribute('href')).toBe('/login')
    })

    it('kiểm tra BVA định dạng email rỗng / không hợp lệ và lỗi 429 RATE_LIMITED kèm Retry-After', async () => {
      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/auth\/forgot-password$/).reply(
        429,
        {
          type: 'https://api.fas.company.com/errors/rate-limited',
          title: 'Too Many Requests',
          status: 429,
          detail: 'Bạn đã yêu cầu gửi liên kết quá số lần cho phép.',
          errorCode: 'RATE_LIMITED',
        },
        { 'retry-after': '45' }
      )
      setupDefaultMockHandlers(mock)

      renderWithRouter(['/forgot-password'])

      await screen.findByTestId('forgot-password-form-container')
      const submitBtn = screen.getByTestId('forgot-password-submit')

      // Empty email -> BVA
      fireEvent.click(submitBtn)
      await waitFor(() => {
        expect(screen.getByTestId('forgot-password-error').textContent).toContain(
          'Vui lòng nhập địa chỉ email công vụ.'
        )
      })

      // Invalid email syntax
      fireEvent.change(screen.getByTestId('forgot-email-input'), {
        target: { value: 'not-an-email' },
      })
      fireEvent.click(submitBtn)
      await waitFor(() => {
        expect(screen.getByTestId('forgot-password-error').textContent).toContain(
          'Địa chỉ email không đúng định dạng.'
        )
      })

      // Valid email -> 429 RATE_LIMITED with Retry-After seconds
      fireEvent.change(screen.getByTestId('forgot-email-input'), {
        target: { value: 'hr@company.com' },
      })
      fireEvent.click(submitBtn)

      await waitFor(() => {
        const errBox = screen.getByTestId('forgot-password-error')
        expect(errBox.textContent).toContain('Bạn gửi yêu cầu quá nhiều lần trong thời gian ngắn')
        expect(errBox.textContent).toContain('45 giây')
      })
    })

    it('chỉ render đúng 1 thẻ <h1> chuẩn trên /login, /forgot-password và /reset-password', async () => {
      const { unmount: unmountLogin } = renderWithRouter(['/login'])
      const loginH1 = await screen.findAllByRole('heading', { level: 1 })
      expect(loginH1).toHaveLength(1)
      expect(loginH1[0].textContent).toBe('Đăng nhập')
      expect(screen.queryByText(/trạm Kiosk AI Edge/i)).toBeNull()
      expect(screen.getByText(/trạm chấm công thông minh/i)).toBeTruthy()
      unmountLogin()

      const { unmount: unmountForgot } = renderWithRouter(['/forgot-password'])
      const forgotH1 = await screen.findAllByRole('heading', { level: 1 })
      expect(forgotH1).toHaveLength(1)
      expect(forgotH1[0].textContent).toBe('Quên mật khẩu')
      unmountForgot()

      renderWithRouter(['/reset-password?token=valid-token'])
      const resetH1 = await screen.findAllByRole('heading', { level: 1 })
      expect(resetH1).toHaveLength(1)
      expect(resetH1[0].textContent).toBe('Đặt lại mật khẩu')
    })
  })

  describe('UI-01: /reset-password (POST /api/v1/auth/reset-password)', () => {
    it('hiển thị cảnh báo Empty/Missing Token khi truy cập /reset-password không có ?token=', async () => {
      renderWithRouter(['/reset-password'])

      const missingAlert = await screen.findByTestId('reset-token-missing-alert')
      expect(missingAlert.textContent).toContain('Không tìm thấy mã xác thực hợp lệ')
      expect(screen.getByTestId('reset-password-submit').hasAttribute('disabled')).toBe(true)
    })

    it('kiểm tra BVA độ dài mật khẩu (<8 vs >=8) và không khớp xác nhận mật khẩu', async () => {
      renderWithRouter(['/reset-password?token=valid-reset-token-123'])

      const newPassInput = await screen.findByTestId('reset-new-password')
      const confirmPassInput = screen.getByTestId('reset-confirm-password')
      const submitBtn = screen.getByTestId('reset-password-submit')

      // BVA: 7 chars (< 8)
      fireEvent.change(newPassInput, { target: { value: 'Ab1@xyz' } })
      fireEvent.change(confirmPassInput, { target: { value: 'Ab1@xyz' } })
      expect(screen.getByTestId('reset-password-strength-meter')).toBeTruthy()
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(screen.getByTestId('reset-password-error').textContent).toContain(
          'Mật khẩu mới phải có tối thiểu 8 ký tự.'
        )
      })

      // BVA: 8 chars but mismatch confirmPassword
      fireEvent.change(newPassInput, { target: { value: 'Ab1@wxyz' } })
      fireEvent.change(confirmPassInput, { target: { value: 'Ab1@diff' } })
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(screen.getByTestId('reset-password-error').textContent).toContain(
          'Xác nhận mật khẩu mới không khớp.'
        )
      })
    })

    it('chặn submit khi mật khẩu >= 8 ký tự nhưng thiếu chữ hoa, chữ thường, chữ số hoặc ký tự đặc biệt (FR-23)', async () => {
      renderWithRouter(['/reset-password?token=valid-reset-token-123'])

      const newPassInput = await screen.findByTestId('reset-new-password')
      const confirmPassInput = screen.getByTestId('reset-confirm-password')
      const submitBtn = screen.getByTestId('reset-password-submit')

      const weakPasswords = [
        'alllower1@', // thiếu chữ hoa
        'ALLUPPER1@', // thiếu chữ thường
        'NoDigits@@', // thiếu chữ số
        'NoSpecial12', // thiếu ký tự đặc biệt
      ]

      for (const pwd of weakPasswords) {
        fireEvent.change(newPassInput, { target: { value: pwd } })
        fireEvent.change(confirmPassInput, { target: { value: pwd } })
        fireEvent.click(submitBtn)

        await waitFor(() => {
          expect(screen.getByTestId('reset-password-error').textContent).toContain(
            'chữ hoa, 1 chữ thường, 1 chữ số và 1 ký tự đặc biệt'
          )
        })
      }

      expect(
        mock.history.post.filter((req) => req.url?.includes('/api/v1/auth/reset-password')).length
      ).toBe(0)
    })

    it('hiển thị trạng thái Loading rồi Success (204 No Content) khi đặt lại mật khẩu với token hợp lệ', async () => {
      let capturedPayload: Record<string, unknown> | null = null
      let resolveReset: ((value: [number]) => void) | null = null

      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/auth\/reset-password$/).reply((config) => {
        capturedPayload = JSON.parse(config.data as string) as Record<string, unknown>
        return new Promise<[number]>((resolve) => {
          resolveReset = resolve
        })
      })
      setupDefaultMockHandlers(mock)

      renderWithRouter(['/reset-password?token=one-time-token-xyz'])

      fireEvent.change(await screen.findByTestId('reset-new-password'), {
        target: { value: 'StrongPass@2026' },
      })
      fireEvent.change(screen.getByTestId('reset-confirm-password'), {
        target: { value: 'StrongPass@2026' },
      })

      const submitBtn = screen.getByTestId('reset-password-submit')
      fireEvent.click(submitBtn)

      await waitFor(() => {
        expect(submitBtn.hasAttribute('disabled')).toBe(true)
        expect(submitBtn.textContent).toContain('Đang cập nhật...')
      })

      await act(async () => {
        resolveReset?.([204])
      })

      await waitFor(() => {
        expect(screen.getByTestId('reset-password-success')).toBeTruthy()
      })
      expect(capturedPayload).toEqual({
        token: 'one-time-token-xyz',
        newPassword: 'StrongPass@2026',
      })
      expect(screen.getByTestId('reset-success-login-link').getAttribute('href')).toBe('/login')
    })

    it('hiển thị lỗi RFC 9457 khi server trả về RESET_TOKEN_INVALID_OR_EXPIRED', async () => {
      resetMockServer(mock)
      mock.onPost(/\/api\/v1\/auth\/reset-password$/).reply(400, {
        type: 'https://api.fas.company.com/errors/reset-token-invalid',
        title: 'Invalid or Expired Reset Token',
        status: 400,
        detail: 'Mã đặt lại mật khẩu đã hết hạn (TTL 15 phút) hoặc đã được sử dụng.',
        errorCode: 'RESET_TOKEN_INVALID_OR_EXPIRED',
      })
      setupDefaultMockHandlers(mock)

      renderWithRouter(['/reset-password?token=expired-token-999'])

      fireEvent.change(await screen.findByTestId('reset-new-password'), {
        target: { value: 'StrongPass@2026' },
      })
      fireEvent.change(screen.getByTestId('reset-confirm-password'), {
        target: { value: 'StrongPass@2026' },
      })
      fireEvent.click(screen.getByTestId('reset-password-submit'))

      await waitFor(() => {
        const errBox = screen.getByTestId('reset-password-error')
        expect(errBox.textContent).toBeTruthy()
        expect(errBox.textContent).not.toContain('RESET_TOKEN_INVALID_OR_EXPIRED')
      })
      expect(screen.queryByTestId('reset-password-success')).toBeNull()
    })
  })

  describe('UI-24: STOMP ERROR Frame Forced Logout Banner (SESSION_REVOKED & ROLE_CHANGED)', () => {
    function setupStompErrorBridge() {
      vi.spyOn(stompClientService, 'activate').mockImplementation(() => {
        stompMockHarness.connect()
      })
      vi.spyOn(stompClientService, 'deactivate').mockImplementation(async () => {
        stompMockHarness.disconnect()
      })
      vi.spyOn(stompClientService.getClient(), 'deactivate').mockResolvedValue()
      unsubErrorBridge = stompMockHarness.onError((frame) => {
        stompClientService.getClient().onStompError?.(frame)
      })
    }

    it('cưỡng bức đăng xuất về /login và hiển thị banner khi nhận STOMP ERROR SESSION_REVOKED', async () => {
      setupStompErrorBridge()
      useAuthStore.getState().setSession({
        accessToken: 'active-admin-token',
        refreshToken: 'active-admin-refresh',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 900_000,
        user: { ...mockAdminUser },
      })

      renderWithRouter(['/admin/dashboard'])

      await waitFor(() => {
        expect(screen.getByTestId('admin-shell-layout')).toBeTruthy()
      })

      act(() => {
        stompMockHarness.emitSessionRevoked(
          'Phiên làm việc của bạn đã bị thu hồi do đổi mật khẩu.'
        )
      })

      await waitFor(() => {
        expect(useAuthStore.getState().isAuthenticated).toBe(false)
        expect(screen.getByTestId('identifier-input')).toBeTruthy()
        expect(screen.getByTestId('forced-logout-banner')).toBeTruthy()
      })

      const bannerText = screen.getByTestId('forced-logout-banner').textContent ?? ''
      expect(bannerText).toContain('Phiên làm việc của bạn đã bị thu hồi do đổi mật khẩu.')
    })

    it('cưỡng bức đăng xuất về /login với lý do ROLE_CHANGED và cho phép đóng banner', async () => {
      setupStompErrorBridge()
      useAuthStore.getState().setSession({
        accessToken: 'active-emp-token',
        refreshToken: 'active-emp-refresh',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 900_000,
        user: { ...mockEmployeeUser },
      })

      renderWithRouter(['/employee/dashboard'])

      await waitFor(() => {
        expect(screen.getByTestId('admin-shell-layout')).toBeTruthy()
      })

      act(() => {
        stompMockHarness.emitRoleChanged(
          'Vai trò phân quyền vừa chuyển từ EMPLOYEE sang HR_MANAGER. Vui lòng đăng nhập lại.'
        )
      })

      await waitFor(() => {
        expect(useAuthStore.getState().isAuthenticated).toBe(false)
        expect(screen.getByTestId('identifier-input')).toBeTruthy()
        expect(screen.getByTestId('forced-logout-banner')).toBeTruthy()
      })

      const banner = screen.getByTestId('forced-logout-banner')
      expect(banner.textContent).toContain('Phân quyền tài khoản vừa thay đổi')
      expect(banner.textContent).toContain(
        'Vai trò phân quyền vừa chuyển từ EMPLOYEE sang HR_MANAGER. Vui lòng đăng nhập lại.'
      )

      fireEvent.click(screen.getByLabelText('Đóng thông báo'))
      await waitFor(() => {
        expect(screen.queryByTestId('forced-logout-banner')).toBeNull()
      })
    })
  })

  describe('CODE-REV-06: LoginView kiểm tra quyền route from theo vai trò', () => {
    it('chuyển về trang mặc định của EMPLOYEE khi from trỏ tới route /admin/kiosks không được phép', async () => {
      mock.onPost('/api/v1/auth/login').reply(200, {
        success: true,
        data: {
          accessToken: 'emp-token',
          refreshToken: 'emp-refresh',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 900_000,
          user: { ...mockEmployeeUser },
        },
      })

      renderWithRouter([{ pathname: '/login', state: { from: { pathname: '/admin/kiosks' } } }])

      fireEvent.change(screen.getByTestId('identifier-input'), {
        target: { value: 'emp01@company.com' },
      })
      fireEvent.change(screen.getByTestId('password-input'), {
        target: { value: 'Secret123!' },
      })
      fireEvent.click(screen.getByTestId('login-submit-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('employee-dashboard-view')).toBeTruthy()
      })
    })
  })

  describe('UXE-05 & UXE-13: ARIA error linking & LoginView password toggle', () => {
    it('ForgotPasswordForm gắn aria-invalid và aria-describedby trỏ tới forgot-password-error khi lỗi', async () => {
      renderWithRouter(['/forgot-password'])

      fireEvent.click(screen.getByTestId('forgot-password-submit'))

      await waitFor(() => {
        expect(screen.getByTestId('forgot-password-error')).toBeTruthy()
      })
      const emailInput = screen.getByTestId('forgot-email-input')
      expect(emailInput.getAttribute('aria-invalid')).toBe('true')
      expect(emailInput.getAttribute('aria-describedby')).toBe('forgot-password-error')
    })

    it('ResetPasswordForm gắn aria-invalid và aria-describedby trỏ tới reset-password-error khi lỗi', async () => {
      renderWithRouter(['/reset-password?token=valid-token'])

      fireEvent.change(screen.getByTestId('reset-new-password'), {
        target: { value: 'short' },
      })
      fireEvent.click(screen.getByTestId('reset-password-submit'))

      await waitFor(() => {
        expect(screen.getByTestId('reset-password-error')).toBeTruthy()
      })
      const pwdInput = screen.getByTestId('reset-new-password')
      expect(pwdInput.getAttribute('aria-invalid')).toBe('true')
      expect(pwdInput.getAttribute('aria-describedby')).toBe('reset-password-error')
    })

    it('LoginView có nút hiện/ẩn mật khẩu chuyển đổi type giữa password và text', () => {
      renderWithRouter(['/login'])

      const passwordInput = screen.getByTestId('password-input') as HTMLInputElement
      expect(passwordInput.type).toBe('password')

      const toggleBtn = screen.getByRole('button', { name: 'Hiện mật khẩu' })
      fireEvent.click(toggleBtn)
      expect(passwordInput.type).toBe('text')

      const hideBtn = screen.getByRole('button', { name: 'Ẩn mật khẩu' })
      fireEvent.click(hideBtn)
      expect(passwordInput.type).toBe('password')
    })
  })
})
