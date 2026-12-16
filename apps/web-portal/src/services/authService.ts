/**
 * Dịch vụ Xác thực Phiên & Hồ sơ Người dùng (AuthService)
 * (openapi.yaml: POST /api/v1/auth/login, GET /api/v1/auth/me).
 */

import { apiClient } from './apiClient'
import { normalizeApiError } from './errorNormalizer'
import {
  unwrapApiResponse,
  type ApiResponse,
  type AuthSession,
  type AuthTokenResponse,
  type LoginRequest,
  type UserProfile,
} from '@/types'

export function normalizeUserProfile(raw: UserProfile): UserProfile {
  const employmentStatus =
    raw.employmentStatus ??
    (raw.status === 'SUSPENDED' || raw.status === 'TERMINATED' ? raw.status : 'ACTIVE')
  const biometricStatus =
    raw.biometricStatus ?? (raw.hasBiometric ? 'ENROLLED' : 'NOT_CONSENTED')
  return {
    ...raw,
    siteId: raw.siteId ?? 1,
    employmentStatus,
    biometricStatus,
    status: raw.status ?? employmentStatus,
    department: raw.department ?? raw.departmentName ?? undefined,
    hasBiometric: raw.hasBiometric ?? biometricStatus === 'ENROLLED',
    hasPin: Boolean(raw.hasPin),
  }
}

export class AuthService {
  async login(requestBody: LoginRequest): Promise<AuthSession> {
    try {
      const response = await apiClient.post<ApiResponse<AuthTokenResponse> | AuthTokenResponse>(
        '/api/v1/auth/login',
        requestBody
      )
      const data = unwrapApiResponse(response.data)
      if (!data || !data.accessToken || !data.user) {
        throw new Error('Dữ liệu phản hồi xác thực không hợp lệ.')
      }

      const expiresSeconds = data.expiresInSeconds ?? data.expiresIn ?? 900
      return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        tokenType: 'Bearer',
        expiresAt: Date.now() + expiresSeconds * 1000,
        user: normalizeUserProfile(data.user),
      }
    } catch (error) {
      throw normalizeApiError(error)
    }
  }

  async getMe(): Promise<UserProfile> {
    try {
      const response = await apiClient.get<ApiResponse<UserProfile> | UserProfile>(
        '/api/v1/auth/me'
      )
      const profile = unwrapApiResponse(response.data)
      if (!profile || typeof profile !== 'object' || !('id' in profile)) {
        throw new Error('Dữ liệu hồ sơ người dùng không hợp lệ.')
      }
      return normalizeUserProfile(profile)
    } catch (error) {
      throw normalizeApiError(error)
    }
  }
}

export const authService = new AuthService()
