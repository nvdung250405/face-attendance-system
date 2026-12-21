import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { parse } from 'yaml'
import {
  mockAdminAttendancePageResponse,
  mockAdminUser,
  mockAttendanceCalendarResponse,
  mockAttendanceModificationHistory,
  mockAuditLogsPaginatedResponse,
  mockBulkImportEmployeesSuccess,
  mockConsentSubmitSuccess,
  mockCreateDataSubjectRequestSuccess,
  mockCreateEmployeeSuccess,
  mockDashboardSummary,
  mockDataSubjectRequestsPageResponse,
  mockDepartmentList,
  mockDpoConsentsPaginatedResponse,
  mockDpoConsentWithdrawalsPaginatedResponse,
  mockDpoUser,
  mockEmployeeAttendancePageResponse,
  mockEmployeeShiftsPageResponse,
  mockEmployeeUser,
  mockExcuseRequestsPageResponse,
  mockForgotPasswordSuccess,
  mockHolidayList,
  mockHrUser,
  mockKiosksResponse,
  mockLatestConsentWithdrawal,
  mockLeaveRecordsPageResponse,
  mockLoginInvalidCredentials,
  mockLoginSuccessAdmin,
  mockLoginSuccessDpo,
  mockLoginSuccessEmployee,
  mockLoginSuccessHr,
  mockMarkAsReadResponse,
  mockNotificationsPageResponse,
  mockOfflineSyncConflictsPageResponse,
  mockPaginatedEmployees,
  mockPayrollPeriods,
  mockPinStatus,
  mockRegisterKioskSuccess,
  mockResetCredentialsSuccess,
  mockRetentionSchedulePaginatedResponse,
  mockShiftList,
  mockSiteList,
  mockTokenRefreshExpired,
  mockTokenRefreshSuccess,
  mockUnreadNotificationCount,
  mockWithdrawConsentSuccess,
} from '../mocks/fixtures'

type SchemaObject = {
  $ref?: string
  allOf?: SchemaObject[]
  nullable?: boolean
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  enum?: unknown[]
  required?: string[]
  properties?: Record<string, SchemaObject>
  items?: SchemaObject
  additionalProperties?: boolean | SchemaObject
}

interface OpenApiSpec {
  paths: Record<
    string,
    Record<
      string,
      {
        responses?: Record<
          string,
          {
            content?: Record<string, { schema?: SchemaObject }>
          }
        >
      }
    >
  >
  components: {
    schemas: Record<string, SchemaObject>
  }
}

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const openApiPath = path.resolve(currentDir, '../../../../docs/design/contracts/openapi.yaml')
const mockApiPath = path.resolve(currentDir, '../../../../tests/web-portal/fixtures/mockApi.ts')
const spec = parse(fs.readFileSync(openApiPath, 'utf-8')) as OpenApiSpec

interface MockPage {
  route: (pattern: string, handler: (...args: never[]) => unknown) => Promise<void> | void
}

async function loadSetupMockApi(): Promise<
  (page: MockPage, options?: { role?: string }) => Promise<void>
> {
  const source = fs.readFileSync(mockApiPath, 'utf-8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const dataUrl = `data:text/javascript;base64,${Buffer.from(outputText, 'utf-8').toString('base64')}`
  const mod = (await import(/* @vite-ignore */ dataUrl)) as {
    setupMockApi: (page: MockPage, options?: { role?: string }) => Promise<void>
  }
  return mod.setupMockApi
}

function resolveRef(ref: string): SchemaObject {
  if (!ref.startsWith('#/components/schemas/')) {
    throw new Error(`Unsupported $ref: ${ref}`)
  }
  const name = ref.slice('#/components/schemas/'.length)
  const resolved = spec.components.schemas[name]
  if (!resolved) {
    throw new Error(`Schema not found for $ref: ${ref}`)
  }
  return resolved
}

function getEndpointSchema(
  apiPath: string,
  method: 'get' | 'post' | 'put' | 'patch' | 'delete',
  statusCode: string,
  contentType = 'application/json'
): SchemaObject {
  const pathItem = spec.paths[apiPath]
  if (!pathItem) {
    throw new Error(`OpenAPI path not found: ${apiPath}`)
  }
  const operation = pathItem[method]
  if (!operation) {
    throw new Error(`OpenAPI method not found: ${method.toUpperCase()} ${apiPath}`)
  }
  const response = operation.responses?.[statusCode]
  const schema = response?.content?.[contentType]?.schema
  if (!schema) {
    throw new Error(
      `OpenAPI schema not found: ${method.toUpperCase()} ${apiPath} [${statusCode}] (${contentType})`
    )
  }
  return schema
}

function validateValue(
  value: unknown,
  schema: SchemaObject,
  location: string,
  errors: string[]
): void {
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref)
    if (value === null && schema.nullable) {
      return
    }
    validateValue(value, resolved, location, errors)
    return
  }

  if (value === null) {
    if (schema.nullable) {
      return
    }
    errors.push(`${location}: expected non-null value, got null`)
    return
  }

  if (schema.allOf) {
    for (const part of schema.allOf) {
      validateValue(value, part, location, errors)
    }
    return
  }

  if (schema.enum) {
    if (!schema.enum.includes(value)) {
      errors.push(
        `${location}: value ${JSON.stringify(value)} is not in enum [${schema.enum.join(', ')}]`
      )
    }
  }

  switch (schema.type) {
    case 'string':
      if (typeof value !== 'string') {
        errors.push(`${location}: expected string, got ${typeof value}`)
      }
      break
    case 'boolean':
      if (typeof value !== 'boolean') {
        errors.push(`${location}: expected boolean, got ${typeof value}`)
      }
      break
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        errors.push(`${location}: expected integer, got ${JSON.stringify(value)}`)
      }
      break
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        errors.push(`${location}: expected number, got ${JSON.stringify(value)}`)
      }
      break
    case 'array':
      if (!Array.isArray(value)) {
        errors.push(`${location}: expected array, got ${typeof value}`)
        return
      }
      if (schema.items) {
        value.forEach((item, index) => {
          validateValue(item, schema.items as SchemaObject, `${location}[${index}]`, errors)
        })
      }
      break
    case 'object': {
      if (typeof value !== 'object' || Array.isArray(value) || value === null) {
        errors.push(`${location}: expected object, got ${Array.isArray(value) ? 'array' : typeof value}`)
        return
      }
      const record = value as Record<string, unknown>
      if (schema.required) {
        for (const requiredKey of schema.required) {
          if (!(requiredKey in record) || record[requiredKey] === undefined) {
            errors.push(`${location}.${requiredKey}: missing required field`)
          }
        }
      }
      if (schema.properties) {
        for (const [propKey, propSchema] of Object.entries(schema.properties)) {
          if (propKey in record && record[propKey] !== undefined) {
            validateValue(record[propKey], propSchema, `${location}.${propKey}`, errors)
          }
        }
      }
      break
    }
    default:
      break
  }
}

function assertMatchesSchema(value: unknown, schema: SchemaObject, label: string): void {
  const errors: string[] = []
  validateValue(value, schema, label, errors)
  expect(errors, `OpenAPI contract drift for ${label}:\n${errors.join('\n')}`).toEqual([])
}

interface CapturedResponse {
  status: number
  body: unknown
}

async function createMockApiInvoker() {
  const routes: Array<{
    pattern: string
    handler: (route: {
      request: () => { url: () => string; method: () => string; postDataJSON: () => unknown }
      fulfill: (resp: { status?: number; contentType?: string; body?: string }) => Promise<void>
    }) => Promise<void> | void
  }> = []

  const fakePage = {
    route: async (
      pattern: string,
      handler: (route: {
        request: () => { url: () => string; method: () => string; postDataJSON: () => unknown }
        fulfill: (resp: { status?: number; contentType?: string; body?: string }) => Promise<void>
      }) => Promise<void> | void
    ) => {
      routes.push({ pattern, handler })
    },
  } as unknown as MockPage

  const setupMockApi = await loadSetupMockApi()
  await setupMockApi(fakePage, { role: 'ADMIN' })
  const apiRoute = routes.find((r) => r.pattern.includes('/api/v1/'))
  if (!apiRoute) {
    throw new Error('setupMockApi did not register /api/v1/** route handler')
  }

  return async (
    method: string,
    apiPath: string,
    postData?: unknown
  ): Promise<CapturedResponse> => {
    let captured: CapturedResponse = { status: 0, body: null }
    await apiRoute.handler({
      request: () => ({
        url: () => `http://localhost:3000${apiPath}`,
        method: () => method.toUpperCase(),
        postDataJSON: () => postData ?? null,
      }),
      fulfill: async (resp) => {
        captured = {
          status: resp.status ?? 200,
          body: resp.body ? JSON.parse(resp.body) : null,
        }
      },
    })
    return captured
  }
}

describe('Web Portal OpenAPI Consumer Contract Parity (PDCT)', () => {
  describe('apps/web-portal/tests/mocks/fixtures/**', () => {
    it('matches auth/login, refresh, forgot-password, and ProblemDetails schemas', () => {
      const loginSchema = getEndpointSchema('/api/v1/auth/login', 'post', '200')
      assertMatchesSchema(mockLoginSuccessAdmin.data, loginSchema, 'mockLoginSuccessAdmin.data')
      assertMatchesSchema(mockLoginSuccessHr.data, loginSchema, 'mockLoginSuccessHr.data')
      assertMatchesSchema(mockLoginSuccessDpo.data, loginSchema, 'mockLoginSuccessDpo.data')
      assertMatchesSchema(
        mockLoginSuccessEmployee.data,
        loginSchema,
        'mockLoginSuccessEmployee.data'
      )

      const userSchema = { $ref: '#/components/schemas/UserProfile' }
      assertMatchesSchema(mockAdminUser, userSchema, 'mockAdminUser')
      assertMatchesSchema(mockHrUser, userSchema, 'mockHrUser')
      assertMatchesSchema(mockDpoUser, userSchema, 'mockDpoUser')
      assertMatchesSchema(mockEmployeeUser, userSchema, 'mockEmployeeUser')

      const refreshSchema = getEndpointSchema('/api/v1/auth/refresh', 'post', '200')
      assertMatchesSchema(
        { ...mockTokenRefreshSuccess.data, user: mockEmployeeUser },
        refreshSchema,
        'mockTokenRefreshSuccess.data (+user)'
      )

      const forgotSchema = getEndpointSchema('/api/v1/auth/forgot-password', 'post', '202')
      assertMatchesSchema(mockForgotPasswordSuccess, forgotSchema, 'mockForgotPasswordSuccess')

      const problemSchema = { $ref: '#/components/schemas/ProblemDetails' }
      assertMatchesSchema(
        { ...mockLoginInvalidCredentials, code: 'UNAUTHORIZED' },
        problemSchema,
        'mockLoginInvalidCredentials (normalized code)'
      )
      assertMatchesSchema(
        { ...mockTokenRefreshExpired, code: 'UNAUTHORIZED' },
        problemSchema,
        'mockTokenRefreshExpired (normalized code)'
      )
    })

    it('matches admin/sites, admin/departments, admin/shifts, holidays, leaves, and payroll-periods', () => {
      assertMatchesSchema(
        mockSiteList,
        getEndpointSchema('/api/v1/admin/sites', 'get', '200'),
        'mockSiteList'
      )
      assertMatchesSchema(
        mockDepartmentList,
        getEndpointSchema('/api/v1/admin/departments', 'get', '200'),
        'mockDepartmentList'
      )
      assertMatchesSchema(
        mockShiftList,
        getEndpointSchema('/api/v1/admin/shifts', 'get', '200'),
        'mockShiftList'
      )
      assertMatchesSchema(
        mockEmployeeShiftsPageResponse.data,
        getEndpointSchema('/api/v1/admin/employee-shifts', 'get', '200'),
        'mockEmployeeShiftsPageResponse.data'
      )
      assertMatchesSchema(
        mockHolidayList,
        getEndpointSchema('/api/v1/admin/holidays', 'get', '200'),
        'mockHolidayList'
      )
      assertMatchesSchema(
        mockLeaveRecordsPageResponse.data,
        getEndpointSchema('/api/v1/admin/leave-records', 'get', '200'),
        'mockLeaveRecordsPageResponse.data'
      )
      assertMatchesSchema(
        mockPayrollPeriods,
        getEndpointSchema('/api/v1/admin/payroll-periods', 'get', '200'),
        'mockPayrollPeriods'
      )
      assertMatchesSchema(
        mockPinStatus,
        getEndpointSchema('/api/v1/employee/pin', 'get', '200'),
        'mockPinStatus'
      )
    })

    it('matches admin/employees, admin/kiosks, admin/attendance, excuses, and offline-sync-conflicts', () => {
      assertMatchesSchema(
        mockPaginatedEmployees,
        getEndpointSchema('/api/v1/admin/employees', 'get', '200'),
        'mockPaginatedEmployees'
      )
      assertMatchesSchema(
        mockCreateEmployeeSuccess.data,
        getEndpointSchema('/api/v1/admin/employees', 'post', '201'),
        'mockCreateEmployeeSuccess.data'
      )
      assertMatchesSchema(
        mockResetCredentialsSuccess.data,
        getEndpointSchema('/api/v1/admin/employees/{id}/credentials/reset', 'post', '200'),
        'mockResetCredentialsSuccess.data'
      )
      assertMatchesSchema(
        mockBulkImportEmployeesSuccess.data,
        getEndpointSchema('/api/v1/admin/employees/import', 'post', '201'),
        'mockBulkImportEmployeesSuccess.data'
      )
      assertMatchesSchema(
        mockKiosksResponse.data,
        getEndpointSchema('/api/v1/admin/kiosks', 'get', '200'),
        'mockKiosksResponse.data'
      )
      assertMatchesSchema(
        mockRegisterKioskSuccess.data,
        getEndpointSchema('/api/v1/admin/kiosks', 'post', '201'),
        'mockRegisterKioskSuccess.data'
      )
      assertMatchesSchema(
        mockAdminAttendancePageResponse.data,
        getEndpointSchema('/api/v1/admin/attendance', 'get', '200'),
        'mockAdminAttendancePageResponse.data'
      )
      assertMatchesSchema(
        mockEmployeeAttendancePageResponse.data,
        getEndpointSchema('/api/v1/employee/attendance', 'get', '200'),
        'mockEmployeeAttendancePageResponse.data'
      )
      assertMatchesSchema(
        mockAttendanceCalendarResponse.data,
        getEndpointSchema('/api/v1/employee/attendance/calendar', 'get', '200'),
        'mockAttendanceCalendarResponse.data'
      )
      assertMatchesSchema(
        mockAttendanceModificationHistory,
        getEndpointSchema('/api/v1/admin/attendance/{id}/history', 'get', '200'),
        'mockAttendanceModificationHistory'
      )
      assertMatchesSchema(
        mockDashboardSummary,
        getEndpointSchema('/api/v1/admin/dashboard/summary', 'get', '200'),
        'mockDashboardSummary'
      )
      assertMatchesSchema(
        mockExcuseRequestsPageResponse.data,
        getEndpointSchema('/api/v1/admin/excuse-requests', 'get', '200'),
        'mockExcuseRequestsPageResponse.data'
      )
      assertMatchesSchema(
        mockOfflineSyncConflictsPageResponse.data,
        getEndpointSchema('/api/v1/admin/offline-sync-conflicts', 'get', '200'),
        'mockOfflineSyncConflictsPageResponse.data'
      )
    })

    it('matches dpo/consents, dpo/retention-schedule, consent, DSR, audit-logs, and notifications', () => {
      assertMatchesSchema(
        mockDpoConsentsPaginatedResponse,
        getEndpointSchema('/api/v1/dpo/consents', 'get', '200'),
        'mockDpoConsentsPaginatedResponse'
      )
      assertMatchesSchema(
        mockDpoConsentWithdrawalsPaginatedResponse,
        getEndpointSchema('/api/v1/dpo/consent-withdrawals', 'get', '200'),
        'mockDpoConsentWithdrawalsPaginatedResponse'
      )
      assertMatchesSchema(
        mockRetentionSchedulePaginatedResponse,
        getEndpointSchema('/api/v1/dpo/retention-schedule', 'get', '200'),
        'mockRetentionSchedulePaginatedResponse'
      )
      assertMatchesSchema(
        mockDataSubjectRequestsPageResponse.data,
        getEndpointSchema('/api/v1/dpo/data-requests', 'get', '200'),
        'mockDataSubjectRequestsPageResponse.data'
      )
      assertMatchesSchema(
        mockCreateDataSubjectRequestSuccess.data,
        getEndpointSchema('/api/v1/employee/data-requests', 'post', '201'),
        'mockCreateDataSubjectRequestSuccess.data'
      )
      assertMatchesSchema(
        mockAuditLogsPaginatedResponse,
        getEndpointSchema('/api/v1/admin/audit-logs', 'get', '200'),
        'mockAuditLogsPaginatedResponse'
      )
      assertMatchesSchema(
        mockConsentSubmitSuccess.data,
        getEndpointSchema('/api/v1/employee/consent', 'post', '201'),
        'mockConsentSubmitSuccess.data'
      )
      assertMatchesSchema(
        mockWithdrawConsentSuccess.data,
        getEndpointSchema('/api/v1/employee/consent/withdraw', 'post', '200'),
        'mockWithdrawConsentSuccess.data'
      )
      assertMatchesSchema(
        mockLatestConsentWithdrawal,
        getEndpointSchema('/api/v1/employee/consent/withdrawal', 'get', '200'),
        'mockLatestConsentWithdrawal'
      )
      assertMatchesSchema(
        mockNotificationsPageResponse.data,
        getEndpointSchema('/api/v1/notifications', 'get', '200'),
        'mockNotificationsPageResponse.data'
      )
      assertMatchesSchema(
        mockUnreadNotificationCount.data,
        getEndpointSchema('/api/v1/notifications/unread-count', 'get', '200'),
        'mockUnreadNotificationCount.data'
      )
      assertMatchesSchema(
        mockMarkAsReadResponse.data,
        getEndpointSchema('/api/v1/notifications/{id}/read', 'patch', '200'),
        'mockMarkAsReadResponse.data'
      )
    })
  })

  describe('tests/web-portal/fixtures/mockApi.ts', () => {
    it('matches OpenAPI schemas across all 13 critical endpoint groups', async () => {
      const invoke = await createMockApiInvoker()

      const cases: Array<{
        label: string
        method: 'get' | 'post'
        apiPath: string
        postData?: unknown
        statusCode?: string
      }> = [
        {
          label: 'auth/login',
          method: 'post',
          apiPath: '/api/v1/auth/login',
          postData: { identifier: 'staging-admin@fas.company.com', password: 'ValidPassword@123' },
        },
        { label: 'admin/sites', method: 'get', apiPath: '/api/v1/admin/sites' },
        { label: 'admin/departments', method: 'get', apiPath: '/api/v1/admin/departments' },
        { label: 'admin/shifts', method: 'get', apiPath: '/api/v1/admin/shifts' },
        { label: 'admin/employees', method: 'get', apiPath: '/api/v1/admin/employees' },
        { label: 'admin/kiosks', method: 'get', apiPath: '/api/v1/admin/kiosks' },
        { label: 'admin/attendance', method: 'get', apiPath: '/api/v1/admin/attendance' },
        { label: 'admin/excuse-requests', method: 'get', apiPath: '/api/v1/admin/excuse-requests' },
        { label: 'admin/payroll-periods', method: 'get', apiPath: '/api/v1/admin/payroll-periods' },
        {
          label: 'admin/offline-sync-conflicts',
          method: 'get',
          apiPath: '/api/v1/admin/offline-sync-conflicts',
        },
        { label: 'dpo/consents', method: 'get', apiPath: '/api/v1/dpo/consents' },
        {
          label: 'dpo/retention-schedule',
          method: 'get',
          apiPath: '/api/v1/dpo/retention-schedule',
        },
        { label: 'notifications', method: 'get', apiPath: '/api/v1/notifications' },
      ]

      const allErrors: string[] = []
      for (const tc of cases) {
        const res = await invoke(tc.method, tc.apiPath, tc.postData)
        const envelope = res.body as { data?: unknown }
        const payload = envelope && typeof envelope === 'object' && 'data' in envelope ? envelope.data : res.body
        const schema = getEndpointSchema(tc.apiPath, tc.method, tc.statusCode ?? '200')
        const errors: string[] = []
        validateValue(payload, schema, `mockApi:${tc.label}`, errors)
        allErrors.push(...errors)
      }

      expect(allErrors, `mockApi.ts OpenAPI contract drift:\n${allErrors.join('\n')}`).toEqual([])
    })
  })
})
