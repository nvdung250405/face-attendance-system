/**
 * Unit Tests cho DlqService (OfflineSyncConflict DLQ - openapi.yaml, FR-04).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type MockAdapter from 'axios-mock-adapter'
import { dlqService } from '@/services/dlqService'
import {
  createMockServer,
  setupDefaultMockHandlers,
  mockOfflineSyncConflicts,
} from '../../mocks'

describe('DlqService (FR-04, openapi.yaml)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = setupDefaultMockHandlers(createMockServer())
  })

  afterEach(() => {
    mock.restore()
  })

  it('getConflicts gọi GET /api/v1/admin/offline-sync-conflicts kèm bộ lọc status, kioskId, siteId', async () => {
    const page = await dlqService.getConflicts({
      status: 'OPEN',
      kioskId: 'KIOSK-HN-02',
      siteId: 1,
      page: 0,
      size: 20,
    })

    expect(page.content).toEqual(mockOfflineSyncConflicts)
    expect(mock.history.get[0]?.url).toBe('/api/v1/admin/offline-sync-conflicts')
    expect(mock.history.get[0]?.params).toEqual({
      status: 'OPEN',
      kioskId: 'KIOSK-HN-02',
      siteId: 1,
      page: 0,
      size: 20,
    })
  })

  it('resolveConflict với RESOLVED_MANUAL gửi overridePunchTimestamp và resolutionNote', async () => {
    const resolved = await dlqService.resolveConflict(1, {
      resolution: 'RESOLVED_MANUAL',
      resolutionNote: 'Xác nhận lượt chấm công sau khi mở khóa kỳ',
      overridePunchTimestamp: '2026-10-13T08:30:00+07:00',
    })

    expect(resolved.id).toBe(1)
    expect(resolved.status).toBe('RESOLVED_MANUAL')
    expect(resolved.resolutionNote).toBe('Xác nhận lượt chấm công sau khi mở khóa kỳ')
    expect(mock.history.post[0]?.url).toBe('/api/v1/admin/offline-sync-conflicts/1/resolve')
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({
      resolution: 'RESOLVED_MANUAL',
      resolutionNote: 'Xác nhận lượt chấm công sau khi mở khóa kỳ',
      overridePunchTimestamp: '2026-10-13T08:30:00+07:00',
    })
  })

  it('resolveConflict với DISMISSED không gửi overridePunchTimestamp nếu không truyền', async () => {
    const dismissed = await dlqService.resolveConflict(1, {
      resolution: 'DISMISSED',
      resolutionNote: 'Bản ghi trùng lặp ngoài ca làm việc',
    })

    expect(dismissed.status).toBe('DISMISSED')
    expect(JSON.parse(mock.history.post[0]?.data as string)).toEqual({
      resolution: 'DISMISSED',
      resolutionNote: 'Bản ghi trùng lặp ngoài ca làm việc',
    })
  })

  it('chuẩn hóa lỗi 403 SELF_APPROVAL_FORBIDDEN khi admin tự duyệt xung đột của chính mình', async () => {
    mock.resetHandlers()
    mock.onPost('/api/v1/admin/offline-sync-conflicts/1/resolve').reply(403, {
      code: 'SELF_APPROVAL_FORBIDDEN',
    })

    await expect(
      dlqService.resolveConflict(1, {
        resolution: 'RESOLVED_MANUAL',
        resolutionNote: 'Tự duyệt',
      })
    ).rejects.toMatchObject({
      statusCode: 403,
      code: 'SELF_APPROVAL_FORBIDDEN',
    })
  })
})
