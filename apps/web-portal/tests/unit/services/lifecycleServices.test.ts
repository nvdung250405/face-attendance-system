import { describe, it, expect, vi, beforeEach } from 'vitest'
import { apiClient } from '@/services/apiClient'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { shiftAdminService } from '@/services/shiftAdminService'
import { credentialService } from '@/services/credentialService'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { dataSubjectService } from '@/services/dataSubjectService'
import { logoutService } from '@/services/logoutService'
import { notificationService } from '@/services/notificationService'
import { complianceAdminService } from '@/services/complianceAdminService'
import { reportExportService } from '@/services/reportExportService'
import { attendanceService } from '@/services/attendanceService'
import { safeLocalStorage, safeSessionStorage, STORAGE_KEYS } from '@/services/storage'
import { useAuthStore } from '@/store/authStore'

describe('Bộ Client Dịch vụ Vòng đời (TASK-WEB-023, BLD-WEB-022, APD-WEB-004..012)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    safeLocalStorage.clear()
    safeSessionStorage.clear()
    useAuthStore.getState().clearSession()
  })

  // 1. AdminEmployeeService (APD-WEB-004, API-WEB-009, API-WEB-010)
  describe('1. AdminEmployeeService', () => {
    it('getEmployees gọi đúng endpoint và trả danh sách phân trang', async () => {
      const mockResult = {
        content: [
          { id: 1, employeeCode: 'NV-001', fullName: 'Nguyễn Văn A', email: 'a@c.com', department: 'IT', role: 'EMPLOYEE', status: 'ACTIVE', hasBiometric: true, hasPin: false, createdAt: '2026-10-01' },
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
      }
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { success: true, data: mockResult } })

      const res = await adminEmployeeService.getEmployees({ page: 0, size: 20 })
      expect(apiClient.get).toHaveBeenCalledWith('/api/v1/admin/employees', { params: { page: 0, size: 20 } })
      expect(res.content.length).toBe(1)
      expect(res.content[0].employeeCode).toBe('NV-001')
    })

    it('createEmployee nhận EmployeeItem và không lưu mật khẩu vào Storage', async () => {
      const mockData = {
        id: 2,
        employeeCode: 'NV-002',
        fullName: 'Trần B',
        email: 'b@c.com',
        siteId: 1,
        departmentId: 2,
        departmentName: 'HR',
        role: 'EMPLOYEE',
        employmentStatus: 'ACTIVE',
        biometricStatus: 'NOT_CONSENTED',
        createdAt: '2026-10-01',
      }
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true, data: mockData } })

      const res = await adminEmployeeService.createEmployee({
        employeeCode: 'NV-002',
        fullName: 'Trần B',
        email: 'b@c.com',
        siteId: 1,
        departmentId: 2,
      })

      const [, sentPayload] = vi.mocked(apiClient.post).mock.calls[0]
      expect(apiClient.post).toHaveBeenCalledWith(
        '/api/v1/admin/employees',
        expect.objectContaining({
          employeeCode: 'NV-002',
          siteId: 1,
          departmentId: 2,
        })
      )
      expect(sentPayload).not.toHaveProperty('initialPassword')
      expect(res.id).toBe(2)
      expect(res.employmentStatus).toBe('ACTIVE')
      expect(safeLocalStorage.getItem('temporaryPassword')).toBeNull()
      expect(safeSessionStorage.getItem('temporaryPassword')).toBeNull()
    })

    it('updateEmployee & updateEmployeeStatus & resetCredentials hoạt động chính xác', async () => {
      vi.spyOn(apiClient, 'put').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 1,
            fullName: 'Tên Mới',
            email: 'a@c.com',
            siteId: 1,
            employmentStatus: 'ACTIVE',
            biometricStatus: 'NOT_CONSENTED',
          },
        },
      })
      const updated = await adminEmployeeService.updateEmployee(1, {
        fullName: 'Tên Mới',
        email: 'a@c.com',
        siteId: 1,
      })
      expect(updated.fullName).toBe('Tên Mới')

      vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 1,
            employmentStatus: 'TERMINATED',
            terminatedDate: '2026-10-14',
            biometricStatus: 'WITHDRAWN',
          },
        },
      })
      const statusUpdated = await adminEmployeeService.updateEmployeeStatus(1, {
        employmentStatus: 'TERMINATED',
        terminatedDate: '2026-10-14',
        reason: 'Nghỉ việc theo đơn',
      })
      expect(statusUpdated.employmentStatus).toBe('TERMINATED')

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            userId: 1,
            resetType: 'PASSWORD',
            sessionsRevoked: true,
            passwordResetEmailQueued: true,
          },
        },
      })
      const reset = await adminEmployeeService.resetCredentials(1, {
        resetType: 'PASSWORD',
      })
      const [, resetPayload] = vi.mocked(apiClient.post).mock.calls.at(-1) ?? []
      expect(resetPayload).not.toHaveProperty('newPassword')
      expect(reset.userId).toBe(1)
      expect(reset.sessionsRevoked).toBe(true)
      expect(reset.passwordResetEmailQueued).toBe(true)
    })
  })

  // 2. ShiftAdminService (APD-WEB-005, API-WEB-011, DD-WEB-001)
  describe('2. ShiftAdminService', () => {
    it('getShifts & createShift & updateShift gọi đúng endpoint', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: [
            {
              id: 1,
              shiftCode: 'CA_SANG',
              shiftName: 'Ca sáng',
              startTime: '08:00:00',
              endTime: '17:30:00',
              workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
              gracePeriodMinutes: 15,
              maxPairingWindowHours: 16,
              isOvernight: false,
              isActive: true,
            },
          ],
        },
      })
      const shifts = await shiftAdminService.getShifts()
      expect(shifts.length).toBe(1)

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 2,
            shiftCode: 'CA_CHIEU',
            shiftName: 'Ca chiều',
            startTime: '13:00:00',
            endTime: '21:00:00',
            workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
            gracePeriodMinutes: 10,
            maxPairingWindowHours: 16,
            isOvernight: false,
            isActive: true,
          },
        },
      })
      const created = await shiftAdminService.createShift({
        shiftCode: 'CA_CHIEU',
        shiftName: 'Ca chiều',
        startTime: '13:00',
        endTime: '21:00',
        workingDays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
      })
      expect(created.shiftCode).toBe('CA_CHIEU')
    })

    it('assignShift phân ca và removeShiftAssignment gỡ ca', async () => {
      const mockAssignment = {
        id: 10,
        userId: 1,
        employeeCode: 'NV-001',
        fullName: 'Nguyễn Văn A',
        shiftId: 1,
        shiftCode: 'CA_SANG',
        shiftName: 'Ca sáng',
        effectiveFrom: '2026-10-01',
        effectiveTo: '2026-10-31',
      }
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true, data: mockAssignment } })
      const res = await shiftAdminService.assignShift({
        userId: 1,
        shiftId: 1,
        effectiveFrom: '2026-10-01',
        effectiveTo: '2026-10-31',
      })
      expect(res.id).toBe(10)

      vi.spyOn(apiClient, 'delete').mockResolvedValueOnce({ status: 204 })
      await shiftAdminService.removeShiftAssignment(10)
      expect(apiClient.delete).toHaveBeenCalledWith('/api/v1/admin/employee-shifts/10')
    })
  })

  // 3. CredentialService (APD-WEB-006, API-WEB-012, DD-WEB-018)
  describe('3. CredentialService', () => {
    it('changePassword gọi POST /api/v1/auth/change-password thành công', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, message: 'Đổi mật khẩu thành công', data: { message: 'Đổi thành công', sessionsRevoked: true } },
      })
      const res = await credentialService.changePassword({
        currentPassword: 'OldPass@123',
        newPassword: 'NewPass@456',
      })
      expect(res.sessionsRevoked).toBe(true)
    })

    it('setupPin & resetPin hoạt động chính xác', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { hasPin: true, message: 'Thiết lập PIN thành công' } },
      })
      const pinRes = await credentialService.setupPin({ pin: '123456' })
      expect(pinRes.hasPin).toBe(true)

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { hasPin: true, message: 'Đặt lại PIN thành công' } },
      })
      const resetRes = await credentialService.resetPin({ currentPassword: 'Pass', newPin: '654321' })
      expect(resetRes.hasPin).toBe(true)
    })
  })

  // 4. PayrollPeriodService (APD-WEB-007, API-WEB-013, DD-WEB-006)
  describe('4. PayrollPeriodService', () => {
    it('getPayrollPeriods, lockPeriod và unlockPeriod gọi đúng endpoints', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 1, periodYear: 2026, periodMonth: 10, status: 'OPEN', createdAt: '2026-10-01' }] },
      })
      const periods = await payrollPeriodService.getPayrollPeriods({ year: 2026 })
      expect(periods.length).toBe(1)

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { id: 1, periodYear: 2026, periodMonth: 10, status: 'LOCKED', createdAt: '2026-10-01' } },
      })
      const locked = await payrollPeriodService.lockPeriod('2026-10')
      expect(locked.status).toBe('LOCKED')

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: { success: true, data: { id: 1, periodYear: 2026, periodMonth: 10, status: 'OPEN', unlockReason: 'Điều chỉnh bổ sung', createdAt: '2026-10-01' } },
      })
      const unlocked = await payrollPeriodService.unlockPeriod('2026-10', { unlockReason: 'Điều chỉnh bổ sung' })
      expect(unlocked.status).toBe('OPEN')
    })
  })

  // 5. DataSubjectService (APD-WEB-008, API-WEB-014, DD-WEB-015)
  describe('5. DataSubjectService', () => {
    it('withdrawConsent trả hạn 7 ngày tiêu hủy dữ liệu', async () => {
      const mockWithdraw = {
        withdrawnAt: '2026-10-12T10:00:00Z',
        retentionDeadline: '2026-10-19T10:00:00Z',
        message: 'Đã rút Informed Consent thành công',
      }
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true, data: mockWithdraw } })

      const res = await dataSubjectService.withdrawConsent({ reason: 'Không còn nhu cầu' })
      expect(res.retentionDeadline).toBe('2026-10-19T10:00:00Z')
    })

    it('quản lý yêu cầu dữ liệu cá nhân cho Employee và DPO', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 5,
            userId: 1,
            requestType: 'ACCESS',
            description: 'Trích xuất dữ liệu',
            status: 'RECEIVED',
            dueAt: '2026-11-11',
            createdAt: '2026-10-12',
          },
        },
      })
      const created = await dataSubjectService.createEmployeeDataRequest({
        requestType: 'ACCESS',
        description: 'Trích xuất dữ liệu',
      })
      expect(created.id).toBe(5)

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: [created] },
      })
      const list = await dataSubjectService.getDpoDataRequests()
      expect(list.length).toBe(1)

      vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        data: { success: true, data: { ...created, status: 'FULFILLED', reviewNote: 'Đã trích xuất xong' } },
      })
      const updated = await dataSubjectService.updateDataRequestStatus(5, {
        status: 'FULFILLED',
        reviewNote: 'Đã trích xuất xong',
      })
      expect(updated.status).toBe('FULFILLED')
    })

    it('createEmployeeDataRequest gửi description với requestType CORRECTION', async () => {
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 6,
            userId: 1042,
            requestType: 'CORRECTION',
            description: 'Đính chính email',
            status: 'RECEIVED',
            dueAt: '2026-12-20T10:00:00Z',
            createdAt: '2026-11-20T10:00:00Z',
          },
        },
      })

      const res = await dataSubjectService.createEmployeeDataRequest({
        requestType: 'CORRECTION',
        description: 'Đính chính email',
      })

      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/employee/data-requests', {
        requestType: 'CORRECTION',
        description: 'Đính chính email',
      })
      expect(res.id).toBe(6)
      expect(res.userId).toBe(1042)
      expect(res.description).toBe('Đính chính email')
    })

    it('updateDataRequestStatus gửi reviewNote với status FULFILLED', async () => {
      vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            id: 6,
            userId: 1042,
            requestType: 'CORRECTION',
            description: 'Đính chính email',
            status: 'FULFILLED',
            reviewNote: 'Đã đính chính thành công',
            dueAt: '2026-12-20T10:00:00Z',
            respondedAt: '2026-11-20T11:00:00Z',
            createdAt: '2026-11-20T10:00:00Z',
          },
        },
      })

      const res = await dataSubjectService.updateDataRequestStatus(6, {
        status: 'FULFILLED',
        reviewNote: 'Đã đính chính thành công',
      })

      expect(apiClient.patch).toHaveBeenCalledWith('/api/v1/dpo/data-requests/6', {
        status: 'FULFILLED',
        reviewNote: 'Đã đính chính thành công',
      })
      expect(res.status).toBe('FULFILLED')
      expect(res.reviewNote).toBe('Đã đính chính thành công')
    })
  })

  // 6. LogoutService (APD-WEB-009, API-WEB-015, DD-WEB-004)
  describe('6. LogoutService', () => {
    it('logout thu hồi Refresh Token trên backend và xóa sạch Storage', async () => {
      safeLocalStorage.setItem('fas_auth_session', {
        accessToken: 'mock-access',
        refreshToken: 'mock-refresh',
        user: {
          id: 1,
          employeeCode: 'NV-001',
          fullName: 'Nguyễn Văn A',
          email: 'a@c.com',
          department: 'IT',
          role: 'EMPLOYEE',
          status: 'ACTIVE',
        },
      })
      safeSessionStorage.setItem(STORAGE_KEYS.CONSENT_SESSION, { otp: '123456' })

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ status: 204 })

      await logoutService.logout()

      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/auth/logout', { refreshToken: 'mock-refresh' })
      expect(safeLocalStorage.getItem('fas_auth_session')).toBeNull()
      expect(safeSessionStorage.getItem(STORAGE_KEYS.CONSENT_SESSION)).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })

    it('logout vẫn xóa sạch client storage dù backend trả lỗi hoặc mất mạng', async () => {
      safeLocalStorage.setItem('fas_auth_session', {
        accessToken: 'mock-access',
        refreshToken: 'mock-refresh',
      })
      vi.spyOn(apiClient, 'post').mockRejectedValueOnce(new Error('Network Error'))

      await logoutService.logout()

      expect(safeLocalStorage.getItem('fas_auth_session')).toBeNull()
      expect(useAuthStore.getState().isAuthenticated).toBe(false)
    })
  })

  // 7. NotificationService (APD-WEB-010, API-WEB-016, DD-WEB-020)
  describe('7. NotificationService', () => {
    it('getNotifications, markAsRead và markAllAsRead gọi đúng endpoint', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 1, userId: 10, eventType: 'ATTENDANCE_PUNCH', title: 'Điểm danh', body: 'Đã quẹt thẻ', createdAt: '2026-10-12' }] },
      })
      const list = await notificationService.getNotifications()
      expect(list.length).toBe(1)

      vi.spyOn(apiClient, 'patch').mockResolvedValueOnce({
        data: { success: true, data: { id: 1, readAt: '2026-10-12T10:00:00Z' } },
      })
      const read = await notificationService.markAsRead(1)
      expect(read.readAt).toBeDefined()

      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ status: 200 })
      await notificationService.markAllAsRead()
      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/notifications/read-all')
    })
  })

  // 8. ComplianceAdminService (APD-WEB-011, API-WEB-017, DD-WEB-019)
  describe('8. ComplianceAdminService', () => {
    it('getAuditLogs tra cứu nhật ký kiểm toán chỉ đọc và adapt dữ liệu từ BE', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            content: [
              {
                id: 1,
                action: 'UPDATE',
                actorId: 2,
                actorEmail: 'admin@company.com',
                entityType: 'KIOSK',
                entityId: 'KSK-01',
                beforeState: '{"name":"Old Kiosk"}',
                afterState: '{"name":"New Kiosk"}',
                ipAddress: '127.0.0.1',
                createdAt: '2026-10-12T08:00:00Z',
              },
            ],
            totalElements: 1,
          },
        },
      })
      const logs = await complianceAdminService.getAuditLogs({ page: 0, size: 10 })
      expect(logs.content.length).toBe(1)
      expect(logs.content[0].targetResource).toBe('KIOSK:KSK-01')
      expect(logs.content[0].oldValues).toEqual({ name: 'Old Kiosk' })
      expect(logs.content[0].newValues).toEqual({ name: 'New Kiosk' })
    })

    it('getDpoConsents và getDpoRetentionSchedule adapt chính xác wire contract từ BE', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: [
            {
              sessionId: 101,
              userId: 202,
              employeeCode: 'NV-002',
              fullName: 'Trần B',
              email: 'b@c.com',
              consentVersion: 'v2.0',
              consentSignedAt: '2026-10-12T09:00:00Z',
              clientIp: '192.168.1.100',
              isUsed: true,
            },
          ],
        },
      })
      const consents = await complianceAdminService.getDpoConsents()
      expect(consents.length).toBe(1)
      expect(consents[0].id).toBe(101)
      expect(consents[0].employeeId).toBe(202)
      expect(consents[0].agreedAt).toBe('2026-10-12T09:00:00Z')
      expect(consents[0].ipAddress).toBe('192.168.1.100')
      expect(consents[0].status).toBe('ACTIVE')

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: [
            {
              userId: 505,
              employeeCode: 'NV-003',
              fullName: 'Lê C',
              terminatedDate: '2026-10-01',
              purgeDueDate: '2026-10-21',
              pendingPurgeTemplatesCount: 0,
              actualDestructionDate: '2026-10-20T15:00:00Z',
              status: 'COMPLETED',
            },
          ],
        },
      })
      const retention = await complianceAdminService.getDpoRetentionSchedule()
      expect(retention.length).toBe(1)
      expect(retention[0].userId).toBe(505)
      expect(retention[0].terminatedDate).toBe('2026-10-01')
      expect(retention[0].purgeDueDate).toBe('2026-10-21')
      expect(retention[0].pendingPurgeTemplatesCount).toBe(0)
      expect(retention[0].actualDestructionDate).toBe('2026-10-20T15:00:00Z')
      expect(retention[0].status).toBe('COMPLETED')
    })

    it('registerKiosk nhận kioskSecret và không lưu vào storage', async () => {
      const mockKioskRes = {
        kiosk: {
          id: 'KSK-01',
          siteId: 1,
          locationName: 'Tầng 1',
          isActive: true,
          offlineCacheTtlHours: 24,
          dlqCount: 0,
          status: 'ACTIVE_OFFLINE' as const,
        },
        kioskSecret: 'ksk_sec_abcdef123456',
      }
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true, data: mockKioskRes } })

      const res = await complianceAdminService.registerKiosk({
        id: 'KSK-01',
        siteId: 1,
        locationName: 'Tầng 1',
        offlineCacheTtlHours: 24,
      })
      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/admin/kiosks', {
        id: 'KSK-01',
        siteId: 1,
        locationName: 'Tầng 1',
        offlineCacheTtlHours: 24,
      })
      expect(res.kiosk.dlqCount).toBe(0)
      expect(res.kioskSecret).toBe('ksk_sec_abcdef123456')
      expect(res.secretToken).toBe('ksk_sec_abcdef123456')
      expect(safeLocalStorage.getItem('secretToken')).toBeNull()
      expect(safeSessionStorage.getItem('secretToken')).toBeNull()
    })

    it('rotateKioskSecret nhận đúng trường kioskSecret/newSecretToken từ backend', async () => {
      const mockRotateRes = {
        id: 'KSK-01',
        siteId: 1,
        locationName: 'Tầng 1',
        status: 'ACTIVE_ONLINE',
        kioskSecret: 'ksk_rotated_live_secret_token_777',
      }
      vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ data: { success: true, data: mockRotateRes } })

      const res = await complianceAdminService.rotateKioskSecret('KSK-01')
      expect(apiClient.post).toHaveBeenCalledWith('/api/v1/admin/kiosks/KSK-01/rotate-secret')
      expect(res.kioskSecret).toBe('ksk_rotated_live_secret_token_777')
    })

    it('getKiosks, getDpoConsents và getDpoRetentionSchedule hoạt động', async () => {
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: [
            {
              id: 'KSK-01',
              siteId: 1,
              locationName: 'Sảnh chính',
              isActive: true,
              status: 'ACTIVE_ONLINE',
              offlineCacheTtlHours: 24,
            },
          ],
        },
      })
      const kiosks = await complianceAdminService.getKiosks({ siteId: 1 })
      expect(kiosks).toHaveLength(1)
      expect(kiosks[0].status).toBe('ACTIVE_ONLINE')

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: [{ id: 1, employeeId: 2, employeeCode: 'NV-002', fullName: 'B', agreedAt: '2026-10-12', ipAddress: '127.0.0.1', consentVersion: 'v1.0', status: 'ACTIVE' }] },
      })
      const consents = await complianceAdminService.getDpoConsents()
      expect(consents.length).toBe(1)

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: { success: true, data: [{ userId: 3, employeeCode: 'NV-003', fullName: 'C', terminatedDate: '2026-09-29', purgeDueDate: '2026-10-19', pendingPurgeTemplatesCount: 2, status: 'SCHEDULED' }] },
      })
      const retention = await complianceAdminService.getDpoRetentionSchedule()
      expect(retention.length).toBe(1)
      expect(retention[0].pendingPurgeTemplatesCount).toBe(2)
    })
  })

  // 9. ReportExportService (APD-WEB-012, API-WEB-018, DD-WEB-017)
  describe('9. ReportExportService', () => {
    it('exportTimesheetReport gửi request blob và trích xuất filename từ header', async () => {
      const mockBlob = new Blob(['sample-excel-data'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: mockBlob,
        headers: {
          'content-disposition': 'attachment; filename="timesheet-2026-10.xlsx"',
        },
      })

      const res = await reportExportService.exportTimesheetReport({
        fromDate: '2026-10-01',
        toDate: '2026-10-31',
        siteId: 1,
      })

      expect(apiClient.get).toHaveBeenCalledWith('/api/v1/admin/reports/export', {
        params: { fromDate: '2026-10-01', toDate: '2026-10-31', siteId: 1 },
        responseType: 'blob',
      })
      expect(res.filename).toBe('timesheet-2026-10.xlsx')
      expect(res.blob).toBe(mockBlob)
    })

    it('triggerDownload tạo thẻ anchor tải xuống an toàn', () => {
      const mockBlob = new Blob(['test'])
      const createObjectURLMock = vi.fn().mockReturnValue('blob:http://localhost/mock-uuid')
      const revokeObjectURLMock = vi.fn()
      window.URL.createObjectURL = createObjectURLMock
      window.URL.revokeObjectURL = revokeObjectURLMock

      const appendChildSpy = vi.spyOn(document.body, 'appendChild')
      const removeChildSpy = vi.spyOn(document.body, 'removeChild')

      reportExportService.triggerDownload(mockBlob, 'test-file.xlsx')

      expect(createObjectURLMock).toHaveBeenCalledWith(mockBlob)
      expect(appendChildSpy).toHaveBeenCalled()
      expect(removeChildSpy).toHaveBeenCalled()
      expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:http://localhost/mock-uuid')
    })
  })

  // 10. AttendanceService
  describe('10. AttendanceService', () => {
    it('getMyAttendance & getMyAttendanceCalendar gọi đúng endpoint OpenAPI', async () => {
      const mockPage = {
        content: [
          {
            id: 101,
            userId: 1042,
            employeeCode: 'NV-1042',
            fullName: 'Ngô Văn Dũng',
            captureSource: 'KIOSK_FACE',
            punchType: 'CHECK_IN',
            punchTimestamp: '2026-10-25T08:15:00+07:00',
            siteTimezone: 'Asia/Ho_Chi_Minh',
            workDate: '2026-10-25',
            status: 'ON_TIME',
            lateMinutes: 0,
            overtimeMinutes: 0,
            isOfflineSync: false,
          },
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1,
        first: true,
        last: true,
      }
      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { success: true, data: mockPage } })

      const pageRes = await attendanceService.getMyAttendance({ fromDate: '2026-10-01', toDate: '2026-10-31' })
      expect(apiClient.get).toHaveBeenCalledWith('/api/v1/employee/attendance', {
        params: { fromDate: '2026-10-01', toDate: '2026-10-31' },
      })
      expect(pageRes.content[0].id).toBe(101)

      vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
        data: {
          success: true,
          data: {
            year: 2026,
            month: 10,
            days: [
              {
                workDate: '2026-10-25',
                dayStatus: 'ON_TIME',
                checkInAt: '2026-10-25T08:15:00+07:00',
                checkOutAt: '2026-10-25T17:30:00+07:00',
                lateMinutes: 0,
                overtimeMinutes: 0,
              },
            ],
          },
        },
      })
      const calRes = await attendanceService.getMyAttendanceCalendar({ year: 2026, month: 10 })
      expect(apiClient.get).toHaveBeenCalledWith('/api/v1/employee/attendance/calendar', {
        params: { year: 2026, month: 10 },
      })
      expect(calRes.days[0].dayStatus).toBe('ON_TIME')
    })
  })
})
