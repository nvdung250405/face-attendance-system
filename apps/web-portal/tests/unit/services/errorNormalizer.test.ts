import { describe, it, expect } from 'vitest'
import { AxiosError, AxiosHeaders } from 'axios'
import { isNormalizedApiError, normalizeApiError } from '@/services/errorNormalizer'
import {
  ATTENDANCE_STATUS_META,
  BIOMETRIC_STATUS_META,
  CAPTURE_SOURCE_META,
  CONFLICT_RESOLUTION_META,
  CONFLICT_STATUS_META,
  CONSENT_PURPOSE_META,
  CREDENTIAL_RESET_TYPE_META,
  DLQ_FAILURE_CODE_META,
  DSR_STATUS_META,
  DSR_TYPE_META,
  EMPLOYMENT_STATUS_META,
  ERROR_CODE_MESSAGES,
  EXCUSE_STATUS_META,
  EXCUSE_TYPE_META,
  KIOSK_STATUS_META,
  LEAVE_STATUS_META,
  LEAVE_TYPE_META,
  NOTIFICATION_EVENT_TYPE_META,
  PAYROLL_PERIOD_STATUS_META,
  POSE_TYPE_META,
  PUNCH_TYPE_META,
  USER_ROLE_META,
  WEEKDAY_META,
  WITHDRAWAL_STATUS_META,
} from '@/constants/domainLabels'

describe('errorNormalizer - Chuẩn hóa lỗi API (TASK-WEB-023)', () => {
  it('1. Chuẩn hóa lỗi mạng (Network Error / No response)', () => {
    const error = new AxiosError('Network Error', 'ERR_NETWORK')
    const normalized = normalizeApiError(error)

    expect(normalized.statusCode).toBe(0)
    expect(normalized.code).toBe('NETWORK_ERROR')
    expect(normalized.isNetworkError).toBe(true)
    expect(normalized.message).toContain('Không thể kết nối')
  })

  it('2. Chuẩn hóa lỗi Timeout (ECONNABORTED)', () => {
    const error = new AxiosError('Timeout', 'ECONNABORTED')
    const normalized = normalizeApiError(error)

    expect(normalized.code).toBe('TIMEOUT_ERROR')
    expect(normalized.isNetworkError).toBe(true)
    expect(normalized.message).toContain('Hết thời gian chờ')
  })

  it('3. Chuẩn hóa lỗi HTTP 400 Bad Request kèm chi tiết từng trường', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError(
      'Request failed with status code 400',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 400,
        statusText: 'Bad Request',
        headers,
        config: { headers },
        data: {
          code: 'VALIDATION_FAILED',
          message: 'Dữ liệu không hợp lệ',
          details: {
            employeeCode: 'Mã nhân viên không đúng định dạng NV-xxxx',
            email: 'Email không hợp lệ',
          },
        },
      }
    )

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(400)
    expect(normalized.code).toBe('VALIDATION_FAILED')
    expect(normalized.fieldErrors.employeeCode).toBe('Mã nhân viên không đúng định dạng NV-xxxx')
    expect(normalized.fieldErrors.email).toBe('Email không hợp lệ')
  })

  it('3b. Chuẩn hóa lỗi RFC 7807/9457 invalidParams (field/property -> reason/message)', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError(
      'Request failed with status code 400',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 400,
        statusText: 'Bad Request',
        headers,
        config: { headers },
        data: {
          code: 'INVALID_REQUEST_PARAMETERS',
          message: 'Dữ liệu không hợp lệ theo chuẩn RFC 7807',
          invalidParams: [
            { field: 'employeeCode', reason: 'Mã nhân viên đã tồn tại' },
            { property: 'email', message: 'Email không hợp lệ' },
          ],
        },
      }
    )

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(400)
    expect(normalized.fieldErrors.employeeCode).toBe('Mã nhân viên đã tồn tại')
    expect(normalized.fieldErrors.email).toBe('Email không hợp lệ')
  })

  it('3c. Chuẩn hóa đầy đủ trường RFC 9457 ProblemDetails (detail, title, type, invalidParams với pointer)', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError(
      'Request failed with status code 422',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 422,
        statusText: 'Unprocessable Entity',
        headers,
        config: { headers },
        data: {
          type: 'https://api.fas.vn/errors/unprocessable-entity',
          title: 'Unprocessable Entity',
          detail: 'Dữ liệu không đáp ứng quy chuẩn nghiệp vụ của hệ thống',
          invalidParams: [
            { pointer: '#/reason', reason: 'Lý do giải trình không được để trống' },
            { name: 'attendanceDate', message: 'Ngày chấm công không hợp lệ' },
          ],
        },
      }
    )

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(422)
    expect(normalized.title).toBe('Unprocessable Entity')
    expect(normalized.detail).toBe('Dữ liệu không đáp ứng quy chuẩn nghiệp vụ của hệ thống')
    expect(normalized.type).toBe('https://api.fas.vn/errors/unprocessable-entity')
    expect(normalized.fieldErrors.reason).toBe('Lý do giải trình không được để trống')
    expect(normalized.fieldErrors.attendanceDate).toBe('Ngày chấm công không hợp lệ')
    expect(normalized.message).toBe('Dữ liệu không đáp ứng quy chuẩn nghiệp vụ của hệ thống.')
  })

  it('4. Chuẩn hóa lỗi HTTP 401 Unauthorized', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 401,
      statusText: 'Unauthorized',
      headers,
      config: { headers },
      data: {
        code: 'TOKEN_EXPIRED',
        message: 'Token đã hết hạn',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(401)
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.UNAUTHORIZED)
  })

  it('5. Chuẩn hóa lỗi HTTP 403 Forbidden', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 403,
      statusText: 'Forbidden',
      headers,
      config: { headers },
      data: {},
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(403)
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.ACCESS_DENIED)
  })

  it('6. Chuẩn hóa lỗi HTTP 409 Trùng mã nhân sự / Email', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers,
      config: { headers },
      data: {
        code: 'EMPLOYEE_CODE_EXISTS',
        message: 'Mã nhân viên đã tồn tại',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(409)
    expect(normalized.fieldErrors.employeeCode).toBeDefined()
  })

  it('7. Chuẩn hóa lỗi HTTP 409 Chồng lấn phân ca kèm gợi ý khoảng trống', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers,
      config: { headers },
      data: {
        code: 'SHIFT_OVERLAP_CONFLICT',
        message: 'Trùng lịch phân ca',
        suggestedStartDate: '2026-11-01',
        suggestedEndDate: '2026-11-30',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(409)
    expect(normalized.overlapConflict).toBeDefined()
    expect(normalized.overlapConflict?.suggestedStartDate).toBe('2026-11-01')
    expect(normalized.overlapConflict?.suggestedEndDate).toBe('2026-11-30')
  })

  it('8. Chuẩn hóa lỗi HTTP 500 Internal Server Error', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Server Error', 'ERR_BAD_RESPONSE', undefined, undefined, {
      status: 500,
      statusText: 'Internal Server Error',
      headers,
      config: { headers },
      data: {},
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(500)
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.INTERNAL_SERVER_ERROR)
  })

  it('9. Chuẩn hóa lỗi Javascript Error thông thường', () => {
    const error = new Error('Lỗi logic client')
    const normalized = normalizeApiError(error)

    expect(normalized.statusCode).toBe(0)
    expect(normalized.code).toBe('CLIENT_ERROR')
    if (import.meta.env.DEV) {
      expect(normalized.message).toBe('Lỗi logic client')
    } else {
      expect(normalized.message).toBe('Đã xảy ra lỗi không xác định tại giao diện.')
    }
  })

  it('10. Che giấu chi tiết lỗi cơ sở dữ liệu trên HTTP 500 khi không ở chế độ DEV (F-SPEC-06)', () => {
    const originalDev = import.meta.env.DEV
    try {
      import.meta.env.DEV = false

      const headers = new AxiosHeaders()
      const error = new AxiosError('Internal Error', 'ERR_BAD_RESPONSE', undefined, undefined, {
        status: 500,
        statusText: 'Internal Server Error',
        headers,
        config: { headers },
        data: {
          detail: 'org.postgresql.util.PSQLException: Connection reset by peer',
          message: 'Internal SQL Error',
        },
      })

      const normalized = normalizeApiError(error)
      expect(normalized.statusCode).toBe(500)
      expect(normalized.message).toBe(ERROR_CODE_MESSAGES.INTERNAL_SERVER_ERROR)
      expect(normalized.detail).toBe('org.postgresql.util.PSQLException: Connection reset by peer')
    } finally {
      import.meta.env.DEV = originalDev
    }
  })

  it('11. Trích xuất rowErrors từ BulkImportValidationProblem (422)', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Unprocessable Entity', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 422,
      statusText: 'Unprocessable Entity',
      headers,
      config: { headers },
      data: {
        code: 'BULK_IMPORT_VALIDATION_FAILED',
        detail: 'Tệp nhập nhân sự có 2 dòng không hợp lệ.',
        rowErrors: [
          { rowNumber: 2, field: 'email', reason: 'Email không đúng định dạng' },
          { rowNumber: 5, field: 'siteCode', reason: 'Mã cơ sở không tồn tại' },
        ],
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(422)
    expect(normalized.code).toBe('BULK_IMPORT_VALIDATION_FAILED')
    expect(normalized.rowErrors).toEqual([
      { rowNumber: 2, field: 'email', reason: 'Email không đúng định dạng' },
      { rowNumber: 5, field: 'siteCode', reason: 'Mã cơ sở không tồn tại' },
    ])
  })

  it('12. Trích xuất unresolvedItems từ PayrollPeriodUnresolvedItemsProblem (409)', () => {
    const headers = new AxiosHeaders()
    const error = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers,
      config: { headers },
      data: {
        code: 'PAYROLL_PERIOD_UNRESOLVED_ITEMS',
        pendingExcuses: 3,
        incompleteLogs: 2,
        openConflicts: 1,
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(409)
    expect(normalized.code).toBe('PAYROLL_PERIOD_UNRESOLVED_ITEMS')
    expect(normalized.unresolvedItems).toEqual({
      pendingExcuses: 3,
      incompleteLogs: 2,
      openConflicts: 1,
    })
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.PAYROLL_PERIOD_UNRESOLVED_ITEMS)
  })

  it('13. Chuẩn hóa RATE_LIMITED (429) kèm header Retry-After -> retryAfterSeconds', () => {
    const headers = new AxiosHeaders({ 'retry-after': '45' })
    const error = new AxiosError('Too Many Requests', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 429,
      statusText: 'Too Many Requests',
      headers,
      config: { headers },
      data: {
        code: 'RATE_LIMITED',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.statusCode).toBe(429)
    expect(normalized.code).toBe('RATE_LIMITED')
    expect(normalized.retryAfterSeconds).toBe(45)
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.RATE_LIMITED)
  })

  it('14. Chuẩn hóa các mã lỗi SoD & Governance (SELF_APPROVAL_FORBIDDEN, SOD_VIOLATION, LAST_ADMIN_CANNOT_BE_DEMOTED)', () => {
    const makeCodeError = (status: number, code: string) =>
      new AxiosError('Error', 'ERR_BAD_REQUEST', undefined, undefined, {
        status,
        statusText: 'Error',
        headers: new AxiosHeaders(),
        config: { headers: new AxiosHeaders() },
        data: { code },
      })

    const selfApproval = normalizeApiError(makeCodeError(403, 'SELF_APPROVAL_FORBIDDEN'))
    expect(selfApproval.code).toBe('SELF_APPROVAL_FORBIDDEN')
    expect(selfApproval.message).toContain('tự phê duyệt')
    expect(selfApproval.message).not.toContain('(SoD)')

    const sodViolation = normalizeApiError(makeCodeError(403, 'SOD_VIOLATION'))
    expect(sodViolation.code).toBe('SOD_VIOLATION')
    expect(sodViolation.message).toContain('tách biệt nhiệm vụ')
    expect(sodViolation.message).not.toContain('(SoD)')

    const lastAdmin = normalizeApiError(makeCodeError(409, 'LAST_ADMIN_CANNOT_BE_DEMOTED'))
    expect(lastAdmin.code).toBe('LAST_ADMIN_CANNOT_BE_DEMOTED')
    expect(lastAdmin.message).toContain('quản trị viên')
    expect(lastAdmin.message).not.toContain('(ADMIN)')
  })

  it('15. Allowlist-first precedence: ưu tiên OPENAPI_ERROR_CODE_MESSAGES trước raw server detail/message (WEB-EVAL-01)', () => {
    const error = new AxiosError('Conflict', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 409,
      statusText: 'Conflict',
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: {
        code: 'PERIOD_LOCKED',
        detail: 'Raw Java exception: Period 2026-11 is locked in table payroll_periods',
        message: 'Internal lock error',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.message).toBe(ERROR_CODE_MESSAGES.PERIOD_LOCKED)
    expect(normalized.message).not.toContain('Raw Java exception')
  })

  it('16. Không lộ mã HTTP status (${status}) trong thông điệp mặc định (WEB-EVAL-01)', () => {
    const error = new AxiosError('Teapot', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 418,
      statusText: "I'm a teapot",
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: {
        message: 'Raw server text',
      },
    })

    const normalized = normalizeApiError(error)
    expect(normalized.message).toBe('Đã xảy ra lỗi. Vui lòng thử lại.')
    expect(normalized.message).not.toContain('418')
    expect(normalized.message).not.toContain('Raw server text')
  })

  it('17. Không lộ error.message hoặc raw string error khi ngoài DEV (WEB-EVAL-01)', () => {
    const originalDev = import.meta.env.DEV
    try {
      import.meta.env.DEV = false

      const errObj = normalizeApiError(new Error('SQL syntax error near SELECT *'))
      expect(errObj.message).toBe('Đã xảy ra lỗi không xác định tại giao diện.')
      expect(errObj.message).not.toContain('SQL')

      const strErr = normalizeApiError('Uncaught TypeError: undefined is not a function')
      expect(strErr.message).toBe('Đã xảy ra lỗi không mong muốn.')
      expect(strErr.message).not.toContain('TypeError')
    } finally {
      import.meta.env.DEV = originalDev
    }
  })

  it('18. Idempotency guard: isNormalizedApiError & bảo toàn lỗi đã chuẩn hóa khi gọi lại normalizeApiError (WEB-EVAL-20)', () => {
    expect(isNormalizedApiError(null)).toBe(false)
    expect(isNormalizedApiError({})).toBe(false)
    expect(isNormalizedApiError(new Error('plain'))).toBe(false)

    const rawErr = new AxiosError('Forbidden', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 403,
      statusText: 'Forbidden',
      headers: new AxiosHeaders(),
      config: { headers: new AxiosHeaders() },
      data: {
        code: 'SELF_APPROVAL_FORBIDDEN',
        invalidParams: [{ field: 'approverId', reason: 'Không được tự duyệt' }],
      },
    })

    const first = normalizeApiError(rawErr)
    expect(isNormalizedApiError(first)).toBe(true)

    const second = normalizeApiError(first)
    expect(second).toBe(first)
    expect(second.code).toBe('SELF_APPROVAL_FORBIDDEN')
    expect(second.statusCode).toBe(403)
    expect(second.fieldErrors.approverId).toBe('Không được tự duyệt')
  })

  it('19. Trích xuất requestId theo thứ tự ưu tiên data.requestId ?? headers[x-request-id] (SYNC-08)', () => {
    const headersWithId = new AxiosHeaders({ 'x-request-id': 'hdr-req-999' })

    const errWithBodyRequestId = new AxiosError('Bad Request', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 400,
      statusText: 'Bad Request',
      headers: headersWithId,
      config: { headers: headersWithId },
      data: {
        code: 'VALIDATION_FAILED',
        requestId: 'body-req-123',
      },
    })
    expect(normalizeApiError(errWithBodyRequestId).requestId).toBe('body-req-123')

    const errWithHeaderOnly = new AxiosError('Server Error', 'ERR_BAD_RESPONSE', undefined, undefined, {
      status: 500,
      statusText: 'Internal Server Error',
      headers: headersWithId,
      config: { headers: headersWithId },
      data: {
        code: 'INTERNAL_SERVER_ERROR',
      },
    })
    expect(normalizeApiError(errWithHeaderOnly).requestId).toBe('hdr-req-999')
  })

  it('20. Display Glossary có đủ 23 nhóm danh mục (kể cả pose_types) và 33 mã lỗi chuẩn ui-ux.yaml', () => {
    const groups = [
      USER_ROLE_META,
      EMPLOYMENT_STATUS_META,
      BIOMETRIC_STATUS_META,
      ATTENDANCE_STATUS_META,
      PUNCH_TYPE_META,
      CAPTURE_SOURCE_META,
      POSE_TYPE_META,
      EXCUSE_TYPE_META,
      EXCUSE_STATUS_META,
      LEAVE_TYPE_META,
      LEAVE_STATUS_META,
      WEEKDAY_META,
      CONFLICT_STATUS_META,
      CONFLICT_RESOLUTION_META,
      DLQ_FAILURE_CODE_META,
      PAYROLL_PERIOD_STATUS_META,
      KIOSK_STATUS_META,
      DSR_TYPE_META,
      DSR_STATUS_META,
      CONSENT_PURPOSE_META,
      WITHDRAWAL_STATUS_META,
      CREDENTIAL_RESET_TYPE_META,
      NOTIFICATION_EVENT_TYPE_META,
    ]
    expect(groups).toHaveLength(23)
    expect(Object.keys(POSE_TYPE_META)).toEqual(['FRONTAL', 'LEFT_TILT', 'RIGHT_TILT'])
    expect(Object.keys(ERROR_CODE_MESSAGES)).toHaveLength(33)
    expect(USER_ROLE_META.DPO.label).not.toContain('(DPO)')
    expect(ERROR_CODE_MESSAGES.COOLDOWN_ACTIVE).not.toContain('120 giây')
    expect(ERROR_CODE_MESSAGES.OTP_INVALID).not.toContain('Mã OTP')
  })
})
