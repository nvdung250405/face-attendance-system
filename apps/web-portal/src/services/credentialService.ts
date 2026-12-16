/**
 * Dịch vụ Thông tin Xác thực, Khôi phục Mật khẩu & Quản lý PIN
 * (openapi.yaml, FR-05, FR-19, FR-23).
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type ChangePasswordRequest,
  type ChangePasswordResponse,
  type ForgotPasswordRequest,
  type ForgotPasswordResponse,
  type ResetPasswordRequest,
  type SetupPinRequest,
  type ResetPinRequest,
  type PinStatusResponse,
} from '@/types'

export interface SetPinPayload {
  currentPin?: string | null
  newPin: string
}

export interface SelfResetPinPayload {
  accountPassword: string
  newPin: string
}

export interface EmployeePinStatus extends PinStatusResponse {
  readonly pinConfigured?: boolean
  readonly isLocked?: boolean
  readonly pinLockedUntil?: string | null
  readonly pinUpdatedAt?: string | null
}

function normalizePinStatus(raw: Partial<EmployeePinStatus> | undefined): EmployeePinStatus {
  const pinConfigured = Boolean(raw?.pinConfigured ?? raw?.hasPin ?? false)
  return {
    hasPin: Boolean(raw?.hasPin ?? pinConfigured),
    pinConfigured,
    isLocked: Boolean(raw?.isLocked ?? false),
    pinLockedUntil: raw?.pinLockedUntil ?? null,
    pinUpdatedAt: raw?.pinUpdatedAt ?? null,
    message: raw?.message,
  }
}

export class CredentialService {
  /**
   * Đổi mật khẩu tự nguyện (POST /api/v1/auth/change-password)
   */
  async changePassword(data: ChangePasswordRequest): Promise<ChangePasswordResponse> {
    try {
      const payload = {
        currentPassword: data.currentPassword || data.oldPassword,
        newPassword: data.newPassword,
      }
      const response = await apiClient.post<
        ApiResponse<ChangePasswordResponse> | ChangePasswordResponse
      >('/api/v1/auth/change-password', payload)
      const unwrapped = response.data ? unwrapApiResponse(response.data) : undefined
      return (
        unwrapped || {
          message:
            'Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi.',
          sessionsRevoked: true,
        }
      )
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Yêu cầu gửi liên kết đặt lại mật khẩu / kích hoạt tài khoản qua email (POST /api/v1/auth/forgot-password)
   */
  async forgotPassword(data: ForgotPasswordRequest): Promise<ForgotPasswordResponse> {
    try {
      const response = await apiClient.post<
        ApiResponse<ForgotPasswordResponse> | ForgotPasswordResponse
      >('/api/v1/auth/forgot-password', { email: data.email.trim() })
      const unwrapped = unwrapApiResponse(response.data)
      return (
        unwrapped || {
          message:
            'Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.',
        }
      )
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Xác nhận token một lần (TTL 15 phút) để đặt mật khẩu mới (POST /api/v1/auth/reset-password)
   */
  async resetPassword(data: ResetPasswordRequest): Promise<void> {
    try {
      await apiClient.post('/api/v1/auth/reset-password', {
        token: data.token.trim(),
        newPassword: data.newPassword,
      })
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Xem trạng thái cấu hình và khóa mã PIN 6 chữ số cá nhân (GET /api/v1/employee/pin)
   */
  async getPinStatus(): Promise<EmployeePinStatus> {
    try {
      const response = await apiClient.get<ApiResponse<EmployeePinStatus> | EmployeePinStatus>(
        '/api/v1/employee/pin'
      )
      return normalizePinStatus(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Thiết lập mới hoặc đổi mã PIN 6 chữ số cá nhân (POST /api/v1/employee/pin)
   */
  async setOrChangePin(data: SetPinPayload): Promise<EmployeePinStatus> {
    try {
      const payload: { currentPin?: string; newPin: string } = {
        newPin: data.newPin,
      }
      if (data.currentPin) {
        payload.currentPin = data.currentPin
      }
      const response = await apiClient.post<ApiResponse<EmployeePinStatus> | EmployeePinStatus>(
        '/api/v1/employee/pin',
        payload
      )
      return normalizePinStatus(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  /**
   * Thiết lập mã PIN dự phòng (hỗ trợ cả SetupPinRequest cũ và SetPinPayload OpenAPI)
   */
  async setupPin(data: SetupPinRequest | SetPinPayload): Promise<EmployeePinStatus> {
    const newPin = 'newPin' in data && data.newPin ? data.newPin : (data as SetupPinRequest).pin
    const currentPin = 'currentPin' in data ? data.currentPin : undefined
    return this.setOrChangePin({ currentPin, newPin })
  }

  /**
   * Tự đặt lại mã PIN dự phòng bằng mật khẩu tài khoản (POST /api/v1/employee/pin/reset)
   */
  async resetPin(data: SelfResetPinPayload | ResetPinRequest): Promise<EmployeePinStatus> {
    try {
      const accountPassword =
        'accountPassword' in data ? data.accountPassword : data.currentPassword
      const response = await apiClient.post<ApiResponse<EmployeePinStatus> | EmployeePinStatus>(
        '/api/v1/employee/pin/reset',
        {
          accountPassword,
          newPin: data.newPin,
        }
      )
      return normalizePinStatus(unwrapApiResponse(response.data))
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const credentialService = new CredentialService()
