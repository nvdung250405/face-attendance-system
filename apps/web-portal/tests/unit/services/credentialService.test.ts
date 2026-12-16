/**
 * Unit Tests cho CredentialService (openapi.yaml, FR-05, FR-19, FR-23).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type MockAdapter from 'axios-mock-adapter'
import { credentialService } from '@/services/credentialService'
import { createMockServer, setupDefaultMockHandlers, mockForgotPasswordSuccess } from '../../mocks'

describe('CredentialService (FR-05, FR-19, FR-23)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = setupDefaultMockHandlers(createMockServer())
  })

  afterEach(() => {
    mock.restore()
  })

  it('forgotPassword cắt khoảng trắng email và gọi POST /api/v1/auth/forgot-password', async () => {
    const res = await credentialService.forgotPassword({ email: '  user@company.com  ' })
    expect(res).toEqual(mockForgotPasswordSuccess)
    expect(mock.history.post[0]?.url).toBe('/api/v1/auth/forgot-password')
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({
      email: 'user@company.com',
    })
  })

  it('resetPassword gọi POST /api/v1/auth/reset-password với token đã trim và newPassword', async () => {
    await expect(
      credentialService.resetPassword({
        token: '  reset-token-abc  ',
        newPassword: 'StrongPassword@2026',
      })
    ).resolves.toBeUndefined()

    expect(mock.history.post[0]?.url).toBe('/api/v1/auth/reset-password')
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({
      token: 'reset-token-abc',
      newPassword: 'StrongPassword@2026',
    })
  })

  it('resetPassword chuẩn hóa lỗi 400 RESET_TOKEN_INVALID_OR_EXPIRED', async () => {
    mock.resetHandlers()
    mock.onPost('/api/v1/auth/reset-password').reply(400, {
      code: 'RESET_TOKEN_INVALID_OR_EXPIRED',
    })

    await expect(
      credentialService.resetPassword({
        token: 'expired-token',
        newPassword: 'StrongPassword@2026',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'RESET_TOKEN_INVALID_OR_EXPIRED',
    })
  })

  it('getPinStatus gọi GET /api/v1/employee/pin và chuẩn hóa EmployeePinStatus', async () => {
    const status = await credentialService.getPinStatus()
    expect(status.hasPin).toBe(true)
    expect(status.pinConfigured).toBe(true)
    expect(status.isLocked).toBe(false)
    expect(mock.history.get[0]?.url).toBe('/api/v1/employee/pin')
  })

  it('setOrChangePin thiết lập mới khi không có currentPin và đổi PIN khi có currentPin', async () => {
    await credentialService.setOrChangePin({ newPin: '135790' })
    expect(mock.history.post[0]?.url).toBe('/api/v1/employee/pin')
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({ newPin: '135790' })

    await credentialService.setOrChangePin({ currentPin: '135790', newPin: '246810' })
    expect(JSON.parse(mock.history.post[1]?.data as string)).toEqual({
      currentPin: '135790',
      newPin: '246810',
    })
  })

  it('resetPin gọi POST /api/v1/employee/pin/reset với accountPassword hoặc currentPassword', async () => {
    const res1 = await credentialService.resetPin({
      accountPassword: 'MyPassword@1',
      newPin: '654321',
    })
    expect(res1.hasPin).toBe(true)
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({
      accountPassword: 'MyPassword@1',
      newPin: '654321',
    })

    await credentialService.resetPin({
      currentPassword: 'LegacyPassword@1',
      newPin: '998877',
    })
    expect(JSON.parse(mock.history.post[1]?.data as string)).toEqual({
      accountPassword: 'LegacyPassword@1',
      newPin: '998877',
    })
  })

  it('setOrChangePin chuẩn hóa lỗi 423 PIN_LOCKED', async () => {
    mock.resetHandlers()
    mock.onPost('/api/v1/employee/pin').reply(423, {
      code: 'PIN_LOCKED',
    })

    await expect(
      credentialService.setOrChangePin({ currentPin: '000000', newPin: '112233' })
    ).rejects.toMatchObject({
      statusCode: 423,
      code: 'PIN_LOCKED',
    })
  })
})
