import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type MockAdapter from 'axios-mock-adapter'
import { apiClient } from '@/services/apiClient'
import { complianceAdminService } from '@/services/complianceAdminService'
import { shiftAdminService } from '@/services/shiftAdminService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import {
  createMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
  mockKioskList,
  mockEmployeeList,
  mockShiftList,
  mockEmployeeShiftAssignments,
} from '@tests/mocks'

describe('Remaining Services Coverage (complianceAdminService, shiftAdminService, adminEmployeeService)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    mock = setupDefaultMockHandlers(createMockServer(apiClient))
  })

  afterEach(() => {
    restoreMockServer(mock)
    vi.restoreAllMocks()
  })

  describe('complianceAdminService', () => {
    it('getDpoAuditLogs calls GET /api/v1/dpo/audit-logs with criteria and adapts items', async () => {
      const page = await complianceAdminService.getDpoAuditLogs({
        action: 'BIOMETRIC_ENROLL',
        from: '2026-10-01T00:00:00Z',
        to: '2026-10-31T23:59:59Z',
        page: 0,
        size: 10,
        sort: 'createdAt,desc',
      })

      expect(page.content.length).toBeGreaterThan(0)
      const req = mock.history.get.find((r) => r.url === '/api/v1/dpo/audit-logs')
      expect(req?.params).toEqual({
        action: 'BIOMETRIC_ENROLL',
        from: '2026-10-01T00:00:00Z',
        to: '2026-10-31T23:59:59Z',
        page: 0,
        size: 10,
        sort: 'createdAt,desc',
      })
    })

    it('getDpoConsents calls GET /api/v1/dpo/consents and returns PaginatedList', async () => {
      const list = await complianceAdminService.getDpoConsents({
        userId: 1,
        consentVersion: 'v1.0-2026',
        page: 0,
        size: 15,
        sort: 'consentSignedAt,desc',
      })

      expect(Array.isArray(list)).toBe(true)
      expect(list.length).toBeGreaterThan(0)
      expect(list.page).toBe(0)
      expect(list.size).toBe(15)
      const req = mock.history.get.find((r) => r.url === '/api/v1/dpo/consents')
      expect(req?.params).toEqual({
        userId: 1,
        consentVersion: 'v1.0-2026',
        page: 0,
        size: 15,
        sort: 'consentSignedAt,desc',
      })
    })

    it('getDpoConsentWithdrawals and getConsentWithdrawals call GET /api/v1/dpo/consent-withdrawals', async () => {
      const list = await complianceAdminService.getDpoConsentWithdrawals({
        pendingOnly: true,
        page: 0,
        size: 20,
        sort: 'withdrawnAt,desc',
      })
      const aliasList = await complianceAdminService.getConsentWithdrawals({ pendingOnly: false })

      expect(Array.isArray(list)).toBe(true)
      expect(Array.isArray(aliasList)).toBe(true)
      expect(mock.history.get.filter((r) => r.url === '/api/v1/dpo/consent-withdrawals')).toHaveLength(2)
    })

    it('getDpoRetentionSchedule and getRetentionSchedule call GET /api/v1/dpo/retention-schedule', async () => {
      const list = await complianceAdminService.getDpoRetentionSchedule({
        page: 0,
        size: 25,
        sort: 'purgeDueDate,asc',
      })
      const aliasList = await complianceAdminService.getRetentionSchedule()

      expect(Array.isArray(list)).toBe(true)
      expect(list.size).toBe(25)
      expect(list[0]?.pendingPurgeTemplatesCount).toBe(3)
      expect(Array.isArray(aliasList)).toBe(true)
      expect(mock.history.get.filter((r) => r.url === '/api/v1/dpo/retention-schedule')).toHaveLength(2)
    })

    it('getKiosks, registerKiosk, updateKiosk (PUT), rotateKioskSecret cover kiosk lifecycle', async () => {
      const kiosks = await complianceAdminService.getKiosks({
        siteId: 1,
        status: 'ACTIVE_ONLINE',
      })
      expect(kiosks).toHaveLength(mockKioskList.length)
      expect(mock.history.get.find((r) => r.url === '/api/v1/admin/kiosks')?.params).toEqual({
        siteId: 1,
        status: 'ACTIVE_ONLINE',
      })

      const reg = await complianceAdminService.registerKiosk({
        id: 'KIOSK-DN-01',
        siteId: 2,
        locationName: 'Sảnh Tầng 2 Đà Nẵng',
        offlineCacheTtlHours: 48,
      })
      expect(reg.kiosk.id).toBe('KIOSK-DN-01')
      expect(reg.kiosk.dlqCount).toBe(0)
      expect(reg.kioskSecret).toBeTruthy()

      await expect(
        complianceAdminService.registerKiosk({
          id: 'KIOSK-HN-01',
          siteId: 1,
          locationName: 'Trùng mã',
        })
      ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' })

      const updated = await complianceAdminService.updateKiosk('KIOSK-HN-01', {
        siteId: 2,
        locationName: 'Sảnh Mới',
        isActive: false,
        offlineCacheTtlHours: 72,
      })
      expect(updated.locationName).toBe('Sảnh Mới')
      expect(updated.isActive).toBe(false)
      expect(mock.history.put.find((r) => r.url === '/api/v1/admin/kiosks/KIOSK-HN-01')).toBeDefined()

      const rotated = await complianceAdminService.rotateKioskSecret('KIOSK-HN-01')
      expect(rotated.kioskSecret).toBe('rotated-kiosk-secret-mock-token')
      expect(
        mock.history.post.find((r) => r.url === '/api/v1/admin/kiosks/KIOSK-HN-01/rotate-secret')
      ).toBeDefined()
    })
  })

  describe('shiftAdminService', () => {
    it('getShifts, createShift, replaceShift (PUT), patchShift (PATCH), updateShift dispatch', async () => {
      const shifts = await shiftAdminService.getShifts({ activeOnly: true })
      expect(shifts).toHaveLength(mockShiftList.length)
      expect(mock.history.get.find((r) => r.url === '/api/v1/admin/shifts')?.params).toEqual({
        activeOnly: true,
      })

      const created = await shiftAdminService.createShift({
        shiftCode: 'CA_TOI',
        shiftName: 'Ca Tối',
        startTime: '18:00',
        endTime: '22:00',
        workingDays: ['MON', 'TUE', 'WED'],
        gracePeriodMinutes: 10,
        maxPairingWindowHours: 12,
        isOvernight: false,
        isActive: true,
      })
      expect(created.shiftCode).toBe('CA_TOI')
      expect(created.startTime).toBe('18:00')

      const replaced = await shiftAdminService.replaceShift(1, {
        shiftCode: 'CA_SANG',
        shiftName: 'Ca Sáng Cập Nhật',
        startTime: '08:00',
        endTime: '17:30',
        workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      })
      expect(replaced.shiftName).toBe('Ca Sáng Cập Nhật')
      expect(mock.history.put.find((r) => r.url === '/api/v1/admin/shifts/1')).toBeDefined()

      const patched = await shiftAdminService.patchShift(1, {
        isActive: false,
        gracePeriodMinutes: 20,
      })
      expect(patched.isActive).toBe(false)
      expect(mock.history.patch.find((r) => r.url === '/api/v1/admin/shifts/1')).toBeDefined()

      // updateShift routes to PUT when full fields present, PATCH otherwise
      await shiftAdminService.updateShift(1, { shiftName: 'Ca Sáng Patch' })
      await shiftAdminService.updateShift(1, {
        shiftCode: 'CA_SANG',
        shiftName: 'Ca Sáng Put',
        startTime: '08:00',
        endTime: '17:00',
        workingDays: ['MON'],
      })
      expect(mock.history.patch.filter((r) => r.url === '/api/v1/admin/shifts/1')).toHaveLength(2)
      expect(mock.history.put.filter((r) => r.url === '/api/v1/admin/shifts/1')).toHaveLength(2)
    })

    it('getEmployeeShifts (paginated), assignShift, assignShiftBatch, removeShiftAssignment (DELETE)', async () => {
      const page = await shiftAdminService.getEmployeeShifts({
        userId: 1,
        shiftId: 1,
        siteId: 1,
        page: 0,
        size: 10,
        sort: 'effectiveFrom,desc',
      })
      expect(page.content).toHaveLength(mockEmployeeShiftAssignments.length)
      expect(mock.history.get.find((r) => r.url === '/api/v1/admin/employee-shifts')?.params).toEqual({
        userId: 1,
        shiftId: 1,
        siteId: 1,
        page: 0,
        size: 10,
        sort: 'effectiveFrom,desc',
      })

      const single = await shiftAdminService.assignShift({
        userId: 1,
        shiftId: 1,
        effectiveFrom: '2026-11-01',
      })
      expect(single.userId).toBe(1)

      const batch = await shiftAdminService.assignShiftBatch({
        userIds: [1, 3],
        shiftId: 1,
        effectiveFrom: '2026-11-01',
        effectiveTo: '2026-11-30',
      })
      expect(batch).toHaveLength(2)
      expect(batch[0].employeeId).toBe(1)

      const patchedShift = await shiftAdminService.updateEmployeeShift(501, {
        effectiveTo: '2026-12-31',
      })
      expect(patchedShift.effectiveTo).toBe('2026-12-31')
      expect(
        mock.history.patch.find((r) => r.url === '/api/v1/admin/employee-shifts/501')
      ).toBeDefined()

      await expect(shiftAdminService.removeShiftAssignment(501)).resolves.toBeUndefined()
      expect(
        mock.history.delete.find((r) => r.url === '/api/v1/admin/employee-shifts/501')
      ).toBeDefined()
    })
  })

  describe('adminEmployeeService', () => {
    it('getEmployeeById, updateEmployee (PUT), updateEmployeeStatus (PATCH), resetCredentials', async () => {
      const emp = await adminEmployeeService.getEmployeeById(1)
      expect(emp.id).toBe(mockEmployeeList[0].id)
      expect(emp.hasBiometric).toBe(true)

      const updated = await adminEmployeeService.updateEmployee(1, {
        fullName: 'Ngô Văn Dũng (Updated)',
        email: 'dung.updated@company.com',
        siteId: 2,
        allowedSiteIds: [1, 2],
        departmentId: 4,
      })
      expect(updated.fullName).toBe('Ngô Văn Dũng (Updated)')
      expect(mock.history.put.find((r) => r.url === '/api/v1/admin/employees/1')).toBeDefined()

      const terminated = await adminEmployeeService.updateEmployeeStatus(1, {
        employmentStatus: 'TERMINATED',
        terminatedDate: '2026-12-01',
        reason: 'Nghỉ việc theo nguyện vọng',
      })
      expect(terminated.employmentStatus).toBe('TERMINATED')
      expect(terminated.terminatedDate).toBe('2026-12-01')

      const resetRes = await adminEmployeeService.resetCredentials(1, {
        resetType: 'PIN',
        newPin: '654321',
      })
      expect(resetRes).toBeDefined()
      expect(
        mock.history.post.find((r) => r.url === '/api/v1/admin/employees/1/credentials/reset')
      ).toBeDefined()
    })

    it('bulkImportEmployees (success + 400 BulkImportValidationProblem) and downloadImportTemplate', async () => {
      const file = new File(['employeeCode,fullName\nNV-300,Test User\n'], 'import.csv', {
        type: 'text/csv',
      })
      const okRes = await adminEmployeeService.bulkImportEmployees(file)
      expect(okRes.importedCount).toBeGreaterThan(0)

      mock.resetHandlers()
      mock.onPost(/\/api\/v1\/admin\/employees\/import$/).reply(400, {
        type: 'https://problem.fas.enterprise/errors/bulk-import-validation',
        title: 'Bulk Import Validation Failed',
        status: 400,
        detail: 'Lỗi kiểm định tệp nhập hàng loạt',
        code: 'BULK_IMPORT_VALIDATION_FAILED',
        rowErrors: [{ rowNumber: 3, field: 'employeeCode', reason: 'Trùng mã nhân sự' }],
      })
      setupDefaultMockHandlers(mock)

      await expect(adminEmployeeService.bulkImportEmployees(file)).rejects.toMatchObject({
        statusCode: 400,
        rowErrors: [{ rowNumber: 3, field: 'employeeCode', reason: 'Trùng mã nhân sự' }],
      })

      const csvTpl = await adminEmployeeService.downloadImportTemplate('csv')
      expect(csvTpl.filename).toBe('employee-import-template.csv')
      expect(csvTpl.blob).toBeInstanceOf(Blob)
      expect(await csvTpl.blob.text()).toBe(
        'employeeCode,fullName,email,siteCode,departmentCode,role\n'
      )

      const xlsxTpl = await adminEmployeeService.downloadImportTemplate('xlsx')
      expect(xlsxTpl.filename).toBe('employee-import-template.xlsx')
    })

    it('getAllEmployees fetches multiple pages when totalPages > 1', async () => {
      mock.resetHandlers()
      mock.onGet(/\/api\/v1\/admin\/employees$/).reply((config) => {
        const page = Number(config.params?.page ?? 0)
        return [
          200,
          {
            success: true,
            code: 'OK',
            message: 'OK',
            data: {
              content: [mockEmployeeList[page % mockEmployeeList.length]],
              page,
              size: 100,
              totalElements: 2,
              totalPages: 2,
              first: page === 0,
              last: page === 1,
            },
          },
        ]
      })
      setupDefaultMockHandlers(mock)

      const all = await adminEmployeeService.getAllEmployees({ employmentStatus: 'ACTIVE' })
      expect(all).toHaveLength(2)
      expect(mock.history.get.filter((r) => r.url === '/api/v1/admin/employees')).toHaveLength(2)
    })
  })
})
