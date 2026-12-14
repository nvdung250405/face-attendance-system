import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
import { apiClient } from '@/services/apiClient'
import { authService } from '@/services/authService'
import type { UserProfile } from '@/types'

describe('authService (WEB-EVAL-06)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('login gọi POST /api/v1/auth/login và chuẩn hóa AuthSession', async () => {
    const mockUser: UserProfile = {
      id: 10,
      employeeCode: 'NV-0010',
      fullName: 'Nguyễn Văn A',
      email: 'nva@company.com',
      role: 'EMPLOYEE',
      siteId: 1,
      employmentStatus: 'ACTIVE',
      biometricStatus: 'ENROLLED',
      departmentName: 'Kỹ thuật',
      hasBiometric: true,
    }

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          accessToken: 'jwt-access',
          refreshToken: 'jwt-refresh',
          expiresInSeconds: 600,
          user: mockUser,
        },
      },
    })

    const session = await authService.login({ identifier: 'nv001', password: 'secret' })

    expect(postSpy).toHaveBeenCalledWith('/api/v1/auth/login', {
      identifier: 'nv001',
      password: 'secret',
    })
    expect(session.accessToken).toBe('jwt-access')
    expect(session.refreshToken).toBe('jwt-refresh')
    expect(session.tokenType).toBe('Bearer')
    expect(session.user.biometricStatus).toBe('ENROLLED')
    expect(session.user.department).toBe('Kỹ thuật')
  })

  it('getMe gọi GET /api/v1/auth/me và chuẩn hóa UserProfile', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        id: 10,
        employeeCode: 'NV-0010',
        fullName: 'Nguyễn Văn A',
        email: 'nva@company.com',
        role: 'EMPLOYEE',
        siteId: 1,
        employmentStatus: 'ACTIVE',
        biometricStatus: 'NOT_CONSENTED',
        hasPin: true,
      },
    })

    const profile = await authService.getMe()

    expect(getSpy).toHaveBeenCalledWith('/api/v1/auth/me')
    expect(profile.id).toBe(10)
    expect(profile.hasPin).toBe(true)
    expect(profile.employmentStatus).toBe('ACTIVE')
  })

  it('chuẩn hóa lỗi API khi login thất bại', async () => {
    const err = new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 401,
      statusText: 'Unauthorized',
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: { code: 'UNAUTHORIZED' },
    })
    vi.spyOn(apiClient, 'post').mockRejectedValueOnce(err)

    await expect(authService.login({ identifier: 'nv001', password: 'wrong' })).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    })
  })
})
