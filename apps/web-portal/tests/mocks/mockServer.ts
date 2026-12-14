/**
 * Bộ Khung Mock Client Interceptor & API Contract Harness (openapi.yaml - 81 Web OpenAPI operations).
 *
 * Cung cấp trình giả lập phản hồi HTTP Axios để phục vụ kiểm thử đơn vị, kiểm thử tích hợp
 * và kiểm thử các kịch bản ngoại lệ (Network Error, Timeout, Refresh Token Mutex Queue, Conflict 409).
 */

import MockAdapter from 'axios-mock-adapter'
import type { AxiosInstance, AxiosRequestConfig } from 'axios'
import { apiClient } from '@/services/apiClient'
import {
  mockAdminAttendancePageResponse,
  mockAdminUser,
  mockAttendanceCalendarResponse,
  mockAttendanceModificationHistory,
  mockAttendanceRecords,
  mockAuditLogsPaginatedResponse,
  mockBulkImportEmployeesSuccess,
  mockChangePasswordSuccess,
  mockConsentSubmitSuccess,
  mockCreatedDataSubjectRequest,
  mockCreateEmployeeSuccess,
  mockDashboardSummary,
  mockDataSubjectRequestsPageResponse,
  mockDepartmentList,
  mockDpoConsentsPaginatedResponse,
  mockDpoConsentWithdrawalsPaginatedResponse,
  mockDpoUser,
  mockEmployeeAttendancePageResponse,
  mockEmployeeShiftAssignments,
  mockEmployeeShiftsPageResponse,
  mockEmployeeUser,
  mockExcuseRequests,
  mockExcuseRequestsPageResponse,
  mockForgotPasswordSuccess,
  mockHolidayList,
  mockHrUser,
  mockKioskList,
  mockLatestConsentWithdrawal,
  mockLeaveRecords,
  mockLeaveRecordsPageResponse,
  mockLoginInvalidCredentials,
  mockLoginSuccessAdmin,
  mockLoginSuccessDpo,
  mockLoginSuccessEmployee,
  mockLoginSuccessHr,
  mockMarkAsReadResponse,
  mockNotificationsPageResponse,
  mockOfflineSyncConflicts,
  mockOfflineSyncConflictsPageResponse,
  mockPaginatedEmployees,
  mockPayrollPeriods,
  mockPinStatus,
  mockRegisterKioskSuccess,
  mockResetCredentialsSuccess,
  mockRetentionSchedulePaginatedResponse,
  mockShiftList,
  mockSiteList,
  mockTokenRefreshSuccess,
  mockUnreadNotificationCount,
  mockWithdrawConsentSuccess,
} from './fixtures'

export interface MockServerOptions {
  delayResponse?: number
  onNoMatch?: 'passthrough' | 'throwException'
}

export type MockHttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete'

function apiPath(pathPattern: string): RegExp {
  return new RegExp(`^(?:https?:\\/\\/[^/]+)?(?:\\/api\\/v1)?${pathPattern}(?:\\?.*)?$`)
}

function ok<T>(data: T, message = 'Thành công', code = 'OK') {
  return {
    success: true as const,
    code,
    message,
    data,
    timestamp: new Date().toISOString(),
  }
}

function parseBody<T = Record<string, unknown>>(config: AxiosRequestConfig): Partial<T> {
  if (!config.data) return {}
  if (typeof config.data === 'string') {
    try {
      return JSON.parse(config.data) as Partial<T>
    } catch {
      return {}
    }
  }
  return config.data as Partial<T>
}

function extractId(url: string | undefined, pattern: RegExp): string | null {
  if (!url) return null
  const match = url.match(pattern)
  return match?.[1] ?? null
}

function registerMethodMock(mock: MockAdapter, matcher: string | RegExp, method: MockHttpMethod) {
  switch (method) {
    case 'post':
      return mock.onPost(matcher)
    case 'put':
      return mock.onPut(matcher)
    case 'patch':
      return mock.onPatch(matcher)
    case 'delete':
      return mock.onDelete(matcher)
    default:
      return mock.onGet(matcher)
  }
}

/**
 * Khởi tạo MockAdapter bọc quanh Axios Client
 */
export function createMockServer(
  client: AxiosInstance = apiClient,
  options: MockServerOptions = { delayResponse: 0, onNoMatch: 'passthrough' }
): MockAdapter {
  return new MockAdapter(client, {
    delayResponse: options.delayResponse ?? 0,
    onNoMatch: options.onNoMatch ?? 'passthrough',
  })
}

/**
 * Thiết lập bộ mock handlers mặc định bao phủ đủ 81 Web OpenAPI operations
 */
export function setupDefaultMockHandlers(mock: MockAdapter): MockAdapter {
  // ---------------------------------------------------------------------------
  // 1. AUTH (7 operations)
  // ---------------------------------------------------------------------------
  mock.onPost(apiPath('\\/auth\\/login')).reply((config) => {
    try {
      const body = parseBody<{ identifier?: string; email?: string; username?: string; password?: string }>(config)
      const identifier = String(body.identifier || body.email || body.username || '').toLowerCase()

      if (body.password === 'WrongPassword' || body.password === 'invalid') {
        return [401, mockLoginInvalidCredentials]
      }
      if (identifier.includes('admin')) return [200, mockLoginSuccessAdmin]
      if (identifier.includes('dpo')) return [200, mockLoginSuccessDpo]
      if (identifier.includes('hr')) return [200, mockLoginSuccessHr]
      return [200, mockLoginSuccessEmployee]
    } catch {
      return [400, { success: false, code: 'BAD_REQUEST', message: 'Payload không hợp lệ' }]
    }
  })

  mock.onPost(apiPath('\\/auth\\/refresh')).reply((config) => {
    try {
      const body = parseBody<{ refreshToken?: string }>(config)
      if (body.refreshToken === 'expired-token' || body.refreshToken === '') {
        return [
          401,
          {
            success: false,
            code: 'REFRESH_TOKEN_EXPIRED',
            message: 'Refresh token không hợp lệ',
          },
        ]
      }
      return [200, mockTokenRefreshSuccess]
    } catch {
      return [401, { success: false, code: 'UNAUTHORIZED', message: 'Yêu cầu làm mới không hợp lệ' }]
    }
  })

  mock.onPost(apiPath('\\/auth\\/logout')).reply(204)

  mock.onGet(apiPath('\\/auth\\/me')).reply((config) => {
    const auth = String(config.headers?.Authorization ?? '').toLowerCase()
    if (auth.includes('admin')) return [200, ok(mockAdminUser)]
    if (auth.includes('dpo')) return [200, ok(mockDpoUser)]
    if (auth.includes('emp')) return [200, ok(mockEmployeeUser)]
    return [200, ok(mockHrUser)]
  })

  mock.onPost(apiPath('\\/auth\\/change-password')).reply(200, mockChangePasswordSuccess)
  mock.onPost(apiPath('\\/auth\\/forgot-password')).reply(202, mockForgotPasswordSuccess)
  mock.onPost(apiPath('\\/auth\\/reset-password')).reply(204)

  // ---------------------------------------------------------------------------
  // 2. NOTIFICATIONS (4 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/notifications\\/unread-count')).reply(200, mockUnreadNotificationCount)
  mock.onPatch(apiPath('\\/notifications\\/(\\d+)\\/read')).reply(200, mockMarkAsReadResponse)
  mock.onPost(apiPath('\\/notifications\\/read-all')).reply(204)
  mock.onGet(apiPath('\\/notifications')).reply(200, mockNotificationsPageResponse)

  // ---------------------------------------------------------------------------
  // 3. EMPLOYEE SELF-SERVICE (12 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/employee\\/attendance\\/calendar')).reply(200, mockAttendanceCalendarResponse)
  mock.onGet(apiPath('\\/employee\\/attendance')).reply(200, mockEmployeeAttendancePageResponse)

  mock.onGet(apiPath('\\/employee\\/excuse-requests')).reply(200, mockExcuseRequestsPageResponse)
  mock.onPost(apiPath('\\/employee\\/excuse-requests')).reply((config) => {
    const body = parseBody(config)
    return [
      201,
      ok({
        ...mockExcuseRequests[0],
        id: 99,
        userId: mockEmployeeUser.id,
        excuseType: body.excuseType ?? 'ADJUST_PUNCH',
        attendanceLogId: body.attendanceLogId ?? null,
        targetDate: body.targetDate ?? '2026-10-14',
        punchType: body.punchType ?? 'CHECK_IN',
        requestedPunchTimestamp: body.requestedPunchTimestamp ?? null,
        reason: body.reason ?? 'Giải trình công cá nhân',
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      }),
    ]
  })

  mock.onGet(apiPath('\\/employee\\/pin')).reply(200, ok(mockPinStatus))
  mock.onPost(apiPath('\\/employee\\/pin\\/reset')).reply(200, ok(mockPinStatus))
  mock.onPost(apiPath('\\/employee\\/pin')).reply(200, ok(mockPinStatus))

  mock.onPost(apiPath('\\/employee\\/consent\\/withdraw')).reply(200, mockWithdrawConsentSuccess)
  mock.onGet(apiPath('\\/employee\\/consent\\/withdrawal')).reply(200, ok(mockLatestConsentWithdrawal))
  mock.onPost(apiPath('\\/employee\\/consent')).reply(201, mockConsentSubmitSuccess)

  mock.onGet(apiPath('\\/employee\\/data-requests')).reply(200, mockDataSubjectRequestsPageResponse)
  mock.onPost(apiPath('\\/employee\\/data-requests')).reply(
    201,
    ok(mockCreatedDataSubjectRequest, 'Đã tiếp nhận yêu cầu dữ liệu cá nhân', 'CREATED')
  )

  // ---------------------------------------------------------------------------
  // 4. ORG & CALENDAR (23 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/sites')).reply(200, ok(mockSiteList))
  mock.onPost(apiPath('\\/admin\\/sites')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockSiteList[0], id: 3, ...body })]
  })
  mock.onPut(apiPath('\\/admin\\/sites\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/sites\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockSiteList[0], id, ...body })]
  })
  mock.onPatch(apiPath('\\/admin\\/sites\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/sites\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockSiteList[0], id, ...body })]
  })

  mock.onGet(apiPath('\\/admin\\/departments')).reply(200, ok(mockDepartmentList))
  mock.onPost(apiPath('\\/admin\\/departments')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockDepartmentList[0], id: 10, ...body })]
  })
  mock.onPut(apiPath('\\/admin\\/departments\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/departments\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockDepartmentList[0], id, ...body })]
  })
  mock.onPatch(apiPath('\\/admin\\/departments\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/departments\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockDepartmentList[0], id, ...body })]
  })

  mock.onGet(apiPath('\\/admin\\/shifts')).reply(200, ok(mockShiftList))
  mock.onPost(apiPath('\\/admin\\/shifts')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockShiftList[0], id: 10, ...body })]
  })
  mock.onPut(apiPath('\\/admin\\/shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/shifts\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockShiftList[0], id, ...body })]
  })
  mock.onPatch(apiPath('\\/admin\\/shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/shifts\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockShiftList[0], id, ...body })]
  })

  mock.onPost(apiPath('\\/admin\\/employee-shifts\\/batch')).reply((config) => {
    const body = parseBody<{ userIds?: number[]; shiftId?: number; effectiveFrom?: string; effectiveTo?: string | null }>(config)
    const userIds = Array.isArray(body.userIds) && body.userIds.length > 0 ? body.userIds : [1042]
    const items = userIds.map((userId, index) => ({
      ...mockEmployeeShiftAssignments[0],
      id: 100 + index,
      userId,
      shiftId: body.shiftId ?? 1,
      effectiveFrom: body.effectiveFrom ?? '2026-01-01',
      effectiveTo: body.effectiveTo ?? null,
    }))
    return [201, ok(items)]
  })
  mock.onGet(apiPath('\\/admin\\/employee-shifts')).reply(200, mockEmployeeShiftsPageResponse)
  mock.onPost(apiPath('\\/admin\\/employee-shifts')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockEmployeeShiftAssignments[0], id: 99, ...body })]
  })
  mock.onPatch(apiPath('\\/admin\\/employee-shifts\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employee-shifts\/(\d+)/) ?? 1)
    const body = parseBody<{ effectiveTo?: string | null }>(config)
    const existing =
      mockEmployeeShiftAssignments.find((es) => es.id === id) ?? mockEmployeeShiftAssignments[0]
    const nextEffectiveTo = body.effectiveTo ?? null
    return [
      200,
      ok({
        ...existing,
        id,
        effectiveTo: nextEffectiveTo,
        effectiveEndDate: nextEffectiveTo,
      }),
    ]
  })
  mock.onDelete(apiPath('\\/admin\\/employee-shifts\\/(\\d+)')).reply(204)

  mock.onGet(apiPath('\\/admin\\/holidays')).reply(200, ok(mockHolidayList))
  mock.onPost(apiPath('\\/admin\\/holidays')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockHolidayList[0], id: 10, ...body })]
  })
  mock.onPut(apiPath('\\/admin\\/holidays\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/holidays\/(\d+)/) ?? 1)
    const body = parseBody(config)
    return [200, ok({ ...mockHolidayList[0], id, ...body })]
  })
  mock.onDelete(apiPath('\\/admin\\/holidays\\/(\\d+)')).reply(204)

  mock.onPatch(apiPath('\\/admin\\/leave-records\\/(\\d+)\\/cancel')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/leave-records\/(\d+)\/cancel/) ?? 1)
    return [200, ok({ ...mockLeaveRecords[0], id, status: 'CANCELLED' })]
  })
  mock.onGet(apiPath('\\/admin\\/leave-records')).reply(200, mockLeaveRecordsPageResponse)
  mock.onPost(apiPath('\\/admin\\/leave-records')).reply((config) => {
    const body = parseBody(config)
    return [201, ok({ ...mockLeaveRecords[0], id: 10, ...body })]
  })

  // ---------------------------------------------------------------------------
  // 5. ATTENDANCE, EXCUSES, DLQ, PAYROLL & REPORTS (15 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/dashboard\\/summary')).reply(200, ok(mockDashboardSummary))

  mock.onGet(apiPath('\\/admin\\/attendance\\/(\\d+)\\/history')).reply(
    200,
    ok(mockAttendanceModificationHistory)
  )
  mock.onPatch(apiPath('\\/admin\\/attendance\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/attendance\/(\d+)/) ?? mockAttendanceRecords[0].id)
    const body = parseBody(config)
    const existing = mockAttendanceRecords.find((r) => r.id === id) ?? mockAttendanceRecords[0]
    return [200, ok({ ...existing, ...body })]
  })
  mock.onGet(apiPath('\\/admin\\/attendance')).reply(200, mockAdminAttendancePageResponse)
  mock.onPost(apiPath('\\/admin\\/attendance')).reply((config) => {
    const body = parseBody(config)
    return [
      201,
      ok({
        ...mockAttendanceRecords[0],
        id: 99999,
        captureSource: 'HR_MANUAL',
        ...body,
      }),
    ]
  })

  mock.onPost(apiPath('\\/admin\\/excuse-requests\\/(\\d+)\\/approve')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/excuse-requests\/(\d+)\/approve/) ?? 1)
    return [
      200,
      ok({
        ...mockExcuseRequests[0],
        id,
        status: 'APPROVED',
        decidedBy: mockHrUser.id,
        decidedAt: new Date().toISOString(),
      }),
    ]
  })
  mock.onPost(apiPath('\\/admin\\/excuse-requests\\/(\\d+)\\/reject')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/excuse-requests\/(\d+)\/reject/) ?? 1)
    const body = parseBody<{ rejectionReason?: string }>(config)
    return [
      200,
      ok({
        ...mockExcuseRequests[0],
        id,
        status: 'REJECTED',
        rejectionReason: body.rejectionReason ?? 'Không đủ căn cứ',
        decidedBy: mockHrUser.id,
        decidedAt: new Date().toISOString(),
      }),
    ]
  })
  mock.onGet(apiPath('\\/admin\\/excuse-requests')).reply(200, mockExcuseRequestsPageResponse)

  mock.onPost(apiPath('\\/admin\\/offline-sync-conflicts\\/(\\d+)\\/resolve')).reply((config) => {
    const id = Number(
      extractId(config.url, /\/admin\/offline-sync-conflicts\/(\d+)\/resolve/) ?? 1
    )
    const body = parseBody<{ resolution?: string; resolutionNote?: string }>(config)
    return [
      200,
      ok({
        ...mockOfflineSyncConflicts[0],
        id,
        status: body.resolution ?? 'RESOLVED_MANUAL',
        resolutionNote: body.resolutionNote ?? null,
        resolvedBy: mockHrUser.id,
        resolvedAt: new Date().toISOString(),
      }),
    ]
  })
  mock.onGet(apiPath('\\/admin\\/offline-sync-conflicts')).reply(
    200,
    mockOfflineSyncConflictsPageResponse
  )

  mock.onPost(apiPath('\\/admin\\/payroll-periods\\/([^/]+)\\/lock')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)\/lock/) ?? '2026-10'
    const [y, m] = period.split('-').map(Number)
    return [
      200,
      ok({
        ...mockPayrollPeriods[0],
        periodYear: y || 2026,
        periodMonth: m || 10,
        status: 'LOCKED',
        lockedBy: mockHrUser.id,
        lockedAt: new Date().toISOString(),
      }),
    ]
  })
  mock.onPost(apiPath('\\/admin\\/payroll-periods\\/([^/]+)\\/unlock')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)\/unlock/) ?? '2026-09'
    const [y, m] = period.split('-').map(Number)
    const body = parseBody<{ unlockReason?: string }>(config)
    return [
      200,
      ok({
        ...mockPayrollPeriods[1],
        periodYear: y || 2026,
        periodMonth: m || 9,
        status: 'OPEN',
        unlockedBy: mockAdminUser.id,
        unlockedAt: new Date().toISOString(),
        unlockReason: body.unlockReason ?? 'Mở khóa điều chỉnh',
      }),
    ]
  })
  mock.onGet(apiPath('\\/admin\\/payroll-periods\\/([^/]+)')).reply((config) => {
    const period = extractId(config.url, /\/admin\/payroll-periods\/([^/]+)/) ?? '2026-10'
    const [y, m] = period.split('-').map(Number)
    const match =
      mockPayrollPeriods.find((p) => p.periodYear === y && p.periodMonth === m) ??
      mockPayrollPeriods[0]
    return [200, ok(match)]
  })
  mock.onGet(apiPath('\\/admin\\/payroll-periods')).reply(200, ok(mockPayrollPeriods))

  mock.onGet(apiPath('\\/admin\\/reports\\/export')).reply(
    200,
    new Blob(['mock-xlsx-binary'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    { 'content-disposition': 'attachment; filename="attendance-report-mock.xlsx"' }
  )

  // ---------------------------------------------------------------------------
  // 6. USERS, KIOSKS & AUDIT LOGS (14 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/admin\\/employees\\/import\\/template')).reply((config) => {
    const format = config.params?.format === 'csv' ? 'csv' : 'xlsx'
    return [
      200,
      new Blob(['employeeCode,fullName,email,siteCode,departmentCode,role\n'], {
        type:
          format === 'csv'
            ? 'text/csv;charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      { 'content-disposition': `attachment; filename="employee-import-template.${format}"` },
    ]
  })
  mock.onPost(apiPath('\\/admin\\/employees\\/import')).reply(201, mockBulkImportEmployeesSuccess)
  mock.onPost(apiPath('\\/admin\\/employees\\/(\\d+)\\/credentials\\/reset')).reply(
    200,
    mockResetCredentialsSuccess
  )
  mock.onPatch(apiPath('\\/admin\\/employees\\/(\\d+)\\/status')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)\/status/) ?? 1)
    const body = parseBody<{ employmentStatus?: string; terminatedDate?: string | null }>(config)
    const emp = mockPaginatedEmployees.content.find((e) => e.id === id) ?? mockPaginatedEmployees.content[0]
    return [
      200,
      ok({
        ...emp,
        employmentStatus: body.employmentStatus ?? emp.employmentStatus,
        terminatedDate: body.terminatedDate ?? emp.terminatedDate,
      }),
    ]
  })
  mock.onPut(apiPath('\\/admin\\/employees\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)/) ?? 1)
    const body = parseBody(config)
    const emp = mockPaginatedEmployees.content.find((e) => e.id === id) ?? mockPaginatedEmployees.content[0]
    return [200, ok({ ...emp, ...body })]
  })
  mock.onGet(apiPath('\\/admin\\/employees\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/employees\/(\d+)/) ?? 1)
    const emp = mockPaginatedEmployees.content.find((e) => e.id === id) ?? mockPaginatedEmployees.content[0]
    return [200, ok(emp)]
  })
  mock.onGet(apiPath('\\/admin\\/employees')).reply(200, ok(mockPaginatedEmployees))
  mock.onPost(apiPath('\\/admin\\/employees')).reply(201, mockCreateEmployeeSuccess)

  mock.onPatch(apiPath('\\/admin\\/users\\/(\\d+)\\/role')).reply((config) => {
    const id = Number(extractId(config.url, /\/admin\/users\/(\d+)\/role/) ?? 1)
    const body = parseBody<{ role?: string }>(config)
    const emp = mockPaginatedEmployees.content.find((e) => e.id === id) ?? mockPaginatedEmployees.content[0]
    return [200, ok({ ...emp, role: body.role ?? emp.role })]
  })

  mock.onPost(apiPath('\\/admin\\/kiosks\\/([^/]+)\\/rotate-secret')).reply((config) => {
    const id = extractId(config.url, /\/admin\/kiosks\/([^/]+)\/rotate-secret/) ?? 'KIOSK-HN-01'
    const kiosk = mockKioskList.find((k) => k.id === id) ?? mockKioskList[0]
    return [
      200,
      ok({
        kiosk,
        kioskSecret: 'rotated-kiosk-secret-mock-token',
      }),
    ]
  })
  mock.onPut(apiPath('\\/admin\\/kiosks\\/([^/]+)')).reply((config) => {
    const id = extractId(config.url, /\/admin\/kiosks\/([^/]+)/) ?? 'KIOSK-HN-01'
    const body = parseBody(config)
    const kiosk = mockKioskList.find((k) => k.id === id) ?? mockKioskList[0]
    return [200, ok({ ...kiosk, ...body })]
  })
  mock.onGet(apiPath('\\/admin\\/kiosks')).reply(200, ok(mockKioskList))
  mock.onPost(apiPath('\\/admin\\/kiosks')).reply((config) => {
    const body = parseBody<{
      id?: string
      siteId?: number
      locationName?: string
      offlineCacheTtlHours?: number
    }>(config)
    const requestedId = body.id?.trim()
    if (requestedId && mockKioskList.some((k) => k.id === requestedId)) {
      return [
        409,
        {
          type: 'CONFLICT',
          title: 'CONFLICT',
          code: 'CONFLICT',
          status: 409,
          detail: `Mã trạm Kiosk ${requestedId} đã tồn tại trong hệ thống.`,
        },
      ]
    }
    const base = mockRegisterKioskSuccess.data
    const resolvedId = requestedId || base.kiosk.id
    return [
      201,
      ok({
        ...base,
        kiosk: {
          ...base.kiosk,
          id: resolvedId,
          kioskId: resolvedId,
          siteId: body.siteId ?? base.kiosk.siteId,
          locationName: body.locationName ?? base.kiosk.locationName,
          offlineCacheTtlHours: body.offlineCacheTtlHours ?? base.kiosk.offlineCacheTtlHours,
          dlqCount: 0,
        },
      }),
    ]
  })

  mock.onGet(apiPath('\\/admin\\/audit-logs')).reply(200, ok(mockAuditLogsPaginatedResponse))

  // ---------------------------------------------------------------------------
  // 7. DPO COMPLIANCE (6 operations)
  // ---------------------------------------------------------------------------
  mock.onGet(apiPath('\\/dpo\\/consents')).reply(200, ok(mockDpoConsentsPaginatedResponse))
  mock.onGet(apiPath('\\/dpo\\/retention-schedule')).reply(
    200,
    ok(mockRetentionSchedulePaginatedResponse)
  )
  mock.onGet(apiPath('\\/dpo\\/consent-withdrawals')).reply(
    200,
    ok(mockDpoConsentWithdrawalsPaginatedResponse)
  )
  mock.onPatch(apiPath('\\/dpo\\/data-requests\\/(\\d+)')).reply((config) => {
    const id = Number(extractId(config.url, /\/dpo\/data-requests\/(\d+)/) ?? 1)
    const body = parseBody<{ status?: string; reviewNote?: string }>(config)
    const existing = mockDataSubjectRequestsPageResponse.data.content.find((r) => r.id === id) ??
      mockCreatedDataSubjectRequest
    return [
      200,
      ok({
        ...existing,
        status: body.status ?? existing.status,
        reviewNote: body.reviewNote ?? existing.reviewNote,
        handledBy: mockDpoUser.id,
        respondedAt: new Date().toISOString(),
      }),
    ]
  })
  mock.onGet(apiPath('\\/dpo\\/data-requests')).reply(200, mockDataSubjectRequestsPageResponse)
  mock.onGet(apiPath('\\/dpo\\/audit-logs')).reply(200, ok(mockAuditLogsPaginatedResponse))

  return mock
}

/**
 * Helper mô phỏng lỗi mất mạng (Network Error)
 */
export function mockNetworkError(
  mock: MockAdapter,
  matcher: string | RegExp = /.*/,
  method: MockHttpMethod = 'get'
): void {
  registerMethodMock(mock, matcher, method).networkError()
}

/**
 * Helper mô phỏng lỗi quá thời gian chờ (Timeout ECONNABORTED)
 */
export function mockTimeout(
  mock: MockAdapter,
  matcher: string | RegExp = /.*/,
  method: MockHttpMethod = 'get'
): void {
  registerMethodMock(mock, matcher, method).timeout()
}

/**
 * Helper mô phỏng lỗi máy chủ (500 Internal Server Error / 503 Service Unavailable)
 */
export function mockServerError(
  mock: MockAdapter,
  matcher: string | RegExp = /.*/,
  method: MockHttpMethod = 'get',
  statusCode: number = 500,
  message: string = 'Máy chủ nội bộ gặp sự cố'
): void {
  const payload = {
    type: 'https://problem.fas.enterprise/errors/internal-server-error',
    title: 'Server Error',
    status: statusCode,
    detail: message,
    code: `HTTP_${statusCode}`,
    message,
    timestamp: new Date().toISOString(),
  }
  registerMethodMock(mock, matcher, method).reply(statusCode, payload)
}

/**
 * Helper mô phỏng lỗi xung đột dữ liệu (HTTP 409 Conflict)
 */
export function mockConflictError(
  mock: MockAdapter,
  matcher: string | RegExp = /.*/,
  method: MockHttpMethod = 'post',
  conflictData: {
    code?: string
    message?: string
    details?: Record<string, string>
    suggestedStartDate?: string
    suggestedEndDate?: string
  } = {}
): void {
  const detail = conflictData.message || 'Xung đột dữ liệu'
  const payload = {
    type: 'https://problem.fas.enterprise/errors/conflict',
    title: 'Conflict',
    status: 409,
    detail,
    success: false,
    code: conflictData.code || 'CONFLICT',
    message: detail,
    details: conflictData.details,
    suggestedStartDate: conflictData.suggestedStartDate,
    suggestedEndDate: conflictData.suggestedEndDate,
    timestamp: new Date().toISOString(),
  }
  registerMethodMock(mock, matcher, method).reply(409, payload)
}

/**
 * Dọn sạch toàn bộ mock handlers nhưng vẫn duy trì adapter
 */
export function resetMockServer(mock: MockAdapter): void {
  mock.reset()
}

/**
 * Khôi phục Axios Client về trạng thái ban đầu (gỡ bỏ adapter)
 */
export function restoreMockServer(mock: MockAdapter): void {
  mock.restore()
}
