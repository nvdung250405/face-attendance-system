import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
import { apiClient } from '@/services/apiClient'
import { shiftAdminService } from '@/services/shiftAdminService'

describe('ShiftAdminService - Batch Assign Shifts (openapi.yaml)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('1. assignShiftBatch gọi POST /api/v1/admin/employee-shifts/batch và trả về danh sách EmployeeShiftAssignment', async () => {
    const mockAssignments = [
      {
        id: 501,
        userId: 101,
        employeeCode: 'NV-101',
        fullName: 'Nguyễn Văn Nam',
        shiftId: 1,
        shiftCode: 'CA_SANG',
        shiftName: 'Ca Sáng Hành Chính',
        effectiveFrom: '2026-03-01',
        effectiveTo: '2026-03-31',
        createdAt: '2026-03-01T08:00:00Z',
      },
      {
        id: 502,
        userId: 102,
        employeeCode: 'NV-102',
        fullName: 'Trần Văn Bình',
        shiftId: 1,
        shiftCode: 'CA_SANG',
        shiftName: 'Ca Sáng Hành Chính',
        effectiveFrom: '2026-03-01',
        effectiveTo: '2026-03-31',
        createdAt: '2026-03-01T08:00:00Z',
      },
    ]

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        code: 'SHIFT_ASSIGN_BATCH_SUCCESS',
        message: 'Phân ca hàng loạt hoàn tất',
        data: mockAssignments,
      },
    })

    const result = await shiftAdminService.assignShiftBatch({
      userIds: [101, 102],
      shiftId: 1,
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-03-31',
    })

    expect(postSpy).toHaveBeenCalledWith('/api/v1/admin/employee-shifts/batch', {
      userIds: [101, 102],
      shiftId: 1,
      effectiveFrom: '2026-03-01',
      effectiveTo: '2026-03-31',
    })

    expect(result).toHaveLength(2)
    expect(result[0].id).toBe(501)
    expect(result[0].employeeId).toBe(101)
    expect(result[0].effectiveStartDate).toBe('2026-03-01')
    expect(result[1].employeeCode).toBe('NV-102')
  })

  it('2. assignShiftBatch chuẩn hóa effectiveTo = null khi bỏ trống', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        success: true,
        data: [],
      },
    })

    const result = await shiftAdminService.assignShiftBatch({
      userIds: [201],
      shiftId: 5,
      effectiveFrom: '2026-05-01',
    })

    expect(postSpy).toHaveBeenCalledWith('/api/v1/admin/employee-shifts/batch', {
      userIds: [201],
      shiftId: 5,
      effectiveFrom: '2026-05-01',
      effectiveTo: null,
    })
    expect(result).toEqual([])
  })

  it('3. assignShiftBatch ném lỗi chuẩn hóa khi backend trả 409 SHIFT_OVERLAPPING (batch nguyên tử)', async () => {
    vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('409 SHIFT_OVERLAPPING'))

    await expect(
      shiftAdminService.assignShiftBatch({
        userIds: [101, 102],
        shiftId: 1,
        effectiveFrom: '2026-03-01',
        effectiveTo: '2026-03-31',
      })
    ).rejects.toMatchObject({
      message: '409 SHIFT_OVERLAPPING',
    })
  })

  it('4. updateEmployeeShift gọi PATCH /api/v1/admin/employee-shifts/{id} với effectiveTo hoặc null (SYNC-04)', async () => {
    const patchSpy = vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 501,
          userId: 101,
          shiftId: 1,
          effectiveFrom: '2026-03-01',
          effectiveTo: '2026-06-30',
        },
      },
    })

    const updated = await shiftAdminService.updateEmployeeShift(501, {
      effectiveTo: '2026-06-30',
    })
    expect(patchSpy).toHaveBeenCalledWith('/api/v1/admin/employee-shifts/501', {
      effectiveTo: '2026-06-30',
    })
    expect(updated.effectiveTo).toBe('2026-06-30')
    expect(updated.effectiveEndDate).toBe('2026-06-30')

    patchSpy.mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          id: 501,
          userId: 101,
          shiftId: 1,
          effectiveFrom: '2026-03-01',
          effectiveTo: null,
        },
      },
    })
    const cleared = await shiftAdminService.updateEmployeeShift(501, { effectiveTo: null })
    expect(patchSpy).toHaveBeenCalledWith('/api/v1/admin/employee-shifts/501', {
      effectiveTo: null,
    })
    expect(cleared.effectiveTo).toBeNull()
  })

  it('5. updateEmployeeShift chuẩn hóa 409 PERIOD_LOCKED và SHIFT_OVERLAPPING (SYNC-04)', async () => {
    const headers = new AxiosHeaders()
    vi.spyOn(apiClient, 'patch').mockRejectedValueOnce(
      new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        statusText: 'Conflict',
        headers,
        config: { headers },
        data: { code: 'PERIOD_LOCKED' },
      })
    )

    await expect(
      shiftAdminService.updateEmployeeShift(501, { effectiveTo: '2026-03-15' })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'PERIOD_LOCKED',
    })

    vi.spyOn(apiClient, 'patch').mockRejectedValueOnce(
      new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 409,
        statusText: 'Conflict',
        headers,
        config: { headers },
        data: { code: 'SHIFT_OVERLAPPING' },
      })
    )

    await expect(
      shiftAdminService.updateEmployeeShift(501, { effectiveTo: '2026-07-31' })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'SHIFT_OVERLAPPING',
    })
  })
})
