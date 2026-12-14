/**
 * Unit Tests cho HolidayLeaveService (openapi.yaml, FR-12).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type MockAdapter from 'axios-mock-adapter'
import { holidayLeaveService } from '@/services/holidayLeaveService'
import {
  createMockServer,
  setupDefaultMockHandlers,
  mockHolidayList,
  mockLeaveRecords,
} from '../../mocks'

describe('HolidayLeaveService (FR-12, openapi.yaml)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = setupDefaultMockHandlers(createMockServer())
  })

  afterEach(() => {
    mock.restore()
  })

  describe('Holidays', () => {
    it('getHolidays gọi GET /api/v1/admin/holidays kèm params year và siteId', async () => {
      const holidays = await holidayLeaveService.getHolidays({ year: 2026, siteId: 1 })
      expect(holidays).toEqual(mockHolidayList)
      expect(mock.history.get[0]?.url).toBe('/api/v1/admin/holidays')
      expect(mock.history.get[0]?.params).toEqual({ year: 2026, siteId: 1 })
    })

    it('createHoliday gửi POST /api/v1/admin/holidays với HolidayRequest', async () => {
      const created = await holidayLeaveService.createHoliday({
        holidayDate: '2026-04-30',
        name: 'Ngày Giải phóng miền Nam',
        siteId: null,
        isActive: true,
      })

      expect(created.holidayDate).toBe('2026-04-30')
      expect(created.name).toBe('Ngày Giải phóng miền Nam')
      expect(mock.history.post[0]?.url).toBe('/api/v1/admin/holidays')
    })

    it('updateHoliday và deleteHoliday gọi đúng PUT và DELETE endpoints', async () => {
      const updated = await holidayLeaveService.updateHoliday(1, {
        holidayDate: '2026-09-02',
        name: 'Lễ Quốc Khánh',
        siteId: null,
        isActive: true,
      })
      expect(updated.id).toBe(1)
      expect(updated.name).toBe('Lễ Quốc Khánh')
      expect(mock.history.put[0]?.url).toBe('/api/v1/admin/holidays/1')

      await holidayLeaveService.deleteHoliday(1)
      expect(mock.history.delete[0]?.url).toBe('/api/v1/admin/holidays/1')
    })

    it('chuẩn hóa lỗi 409 PERIOD_LOCKED khi tạo ngày lễ trong kỳ công đã khóa', async () => {
      mock.resetHandlers()
      mock.onPost('/api/v1/admin/holidays').reply(409, {
        code: 'PERIOD_LOCKED',
      })

      await expect(
        holidayLeaveService.createHoliday({
          holidayDate: '2026-09-02',
          name: 'Lễ Quốc Khánh',
        })
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'PERIOD_LOCKED',
      })
    })
  })

  describe('Leave Records', () => {
    it('getLeaveRecords gọi GET /api/v1/admin/leave-records kèm bộ lọc phân trang', async () => {
      const page = await holidayLeaveService.getLeaveRecords({
        userId: 1042,
        siteId: 1,
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        page: 0,
        size: 20,
      })

      expect(page.content).toEqual(mockLeaveRecords)
      expect(mock.history.get[0]?.url).toBe('/api/v1/admin/leave-records')
      expect(mock.history.get[0]?.params).toEqual({
        userId: 1042,
        siteId: 1,
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        page: 0,
        size: 20,
      })
    })

    it('createLeaveRecord và cancelLeaveRecord gọi đúng POST / PATCH endpoints', async () => {
      const created = await holidayLeaveService.createLeaveRecord({
        userId: 1042,
        leaveType: 'ANNUAL_LEAVE',
        startDate: '2026-11-02',
        endDate: '2026-11-03',
        note: 'Nghỉ phép năm',
      })

      expect(created.leaveType).toBe('ANNUAL_LEAVE')
      expect(created.status).toBe('ACTIVE')
      expect(mock.history.post[0]?.url).toBe('/api/v1/admin/leave-records')

      const cancelled = await holidayLeaveService.cancelLeaveRecord(1, { reason: 'Đi làm lại sớm' })
      expect(cancelled.status).toBe('CANCELLED')
      expect(mock.history.patch[0]?.url).toBe('/api/v1/admin/leave-records/1/cancel')
    })

    it('chuẩn hóa lỗi 403 SELF_APPROVAL_FORBIDDEN khi tự ghi nhận nghỉ phép cho chính mình', async () => {
      mock.resetHandlers()
      mock.onPost('/api/v1/admin/leave-records').reply(403, {
        code: 'SELF_APPROVAL_FORBIDDEN',
      })

      await expect(
        holidayLeaveService.createLeaveRecord({
          userId: 101,
          leaveType: 'SICK_LEAVE',
          startDate: '2026-10-15',
          endDate: '2026-10-15',
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'SELF_APPROVAL_FORBIDDEN',
      })
    })
  })
})
