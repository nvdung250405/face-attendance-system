/**
 * Bộ Chuẩn Hóa Lỗi API (API Error Normalizer - openapi.yaml ProblemDetails, BulkImportValidationProblem,
 * PayrollPeriodUnresolvedItemsProblem).
 *
 * Chuyển đổi các mã lỗi HTTP (400, 401, 403, 404, 409, 422, 423, 429, 5xx) và mã lỗi miền RFC 9457
 * thành thông điệp tiếng Việt thân thiện, phân tách chi tiết fieldErrors, rowErrors, unresolvedItems,
 * và overlapConflict.
 */

import axios, { type AxiosError } from 'axios'
import { ERROR_CODE_MESSAGES } from '@/constants/domainLabels'
import type {
  BulkImportRowError,
  OverlapConflictInfo,
  PayrollPeriodUnresolvedItems,
} from '@/types'

export interface NormalizedApiError {
  statusCode: number
  code: string
  message: string
  title?: string
  detail?: string
  type?: string
  requestId?: string | null
  fieldErrors: Record<string, string>
  overlapConflict?: OverlapConflictInfo
  rowErrors?: BulkImportRowError[]
  unresolvedItems?: PayrollPeriodUnresolvedItems
  retryAfterSeconds?: number
  isNetworkError: boolean
  originalError: unknown
}

interface BackendErrorPayload {
  success?: boolean
  code?: string
  message?: string
  title?: string
  detail?: string
  type?: string
  status?: number
  instance?: string
  requestId?: string | null
  details?: Record<string, string>
  errors?: Record<string, string> | Array<{ field?: string; message?: string }>
  invalidParams?: Array<{
    name?: string
    field?: string
    property?: string
    pointer?: string
    reason?: string
    message?: string
    detail?: string
  }>
  rowErrors?: BulkImportRowError[]
  pendingExcuses?: number
  incompleteLogs?: number
  openConflicts?: number
  overlapInfo?: OverlapConflictInfo
  suggestedStartDate?: string
  suggestedEndDate?: string
}

const OPENAPI_ERROR_CODE_MESSAGES: Record<string, string> = {
  ...ERROR_CODE_MESSAGES,
  SHIFT_OVERLAP: ERROR_CODE_MESSAGES.SHIFT_OVERLAPPING,
}

function extractFieldErrors(data: BackendErrorPayload): Record<string, string> {
  const fieldErrors: Record<string, string> = {}
  if (Array.isArray(data.invalidParams)) {
    data.invalidParams.forEach((param) => {
      let key = param?.field || param?.property || param?.name
      if (!key && param?.pointer) {
        key = param.pointer.replace(/^#?\/?/, '').replace(/\//g, '.')
      }
      const val = param?.reason || param?.message || param?.detail
      if (key && val) {
        fieldErrors[key] = val
      }
    })
  }
  if (data.details && typeof data.details === 'object') {
    Object.entries(data.details).forEach(([key, val]) => {
      if (typeof val === 'string' && !fieldErrors[key]) fieldErrors[key] = val
    })
  } else if (data.errors) {
    if (Array.isArray(data.errors)) {
      data.errors.forEach((item) => {
        if (item?.field && item?.message && !fieldErrors[item.field]) {
          fieldErrors[item.field] = item.message
        }
      })
    } else if (typeof data.errors === 'object') {
      Object.entries(data.errors).forEach(([key, val]) => {
        if (typeof val === 'string' && !fieldErrors[key]) fieldErrors[key] = val
      })
    }
  }
  return fieldErrors
}

function parseRetryAfterSeconds(headers: unknown): number | undefined {
  if (!headers || typeof headers !== 'object') return undefined
  const headerMap = headers as Record<string, unknown>
  const raw = headerMap['retry-after'] ?? headerMap['Retry-After']
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 0) return parsed
  }
  return undefined
}

function extractRequestId(
  data: BackendErrorPayload,
  headers: unknown
): string | null | undefined {
  if (typeof data.requestId === 'string' && data.requestId.trim()) {
    return data.requestId.trim()
  }
  if (headers && typeof headers === 'object') {
    const headerMap = headers as Record<string, unknown>
    const raw = headerMap['x-request-id'] ?? headerMap['X-Request-Id']
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim()
    }
  }
  return data.requestId === null ? null : undefined
}

/**
 * Kiểm tra đối tượng có phải đã là NormalizedApiError hay chưa (tránh chuẩn hóa kép làm mất mã lỗi miền).
 */
export function isNormalizedApiError(error: unknown): error is NormalizedApiError {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as Partial<NormalizedApiError>
  return (
    typeof candidate.statusCode === 'number' &&
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.fieldErrors === 'object' &&
    candidate.fieldErrors !== null &&
    typeof candidate.isNetworkError === 'boolean'
  )
}

/**
 * Chuẩn hóa lỗi từ API Axios hoặc đối tượng lỗi thông thường theo RFC 9457 ProblemDetails
 */
export function normalizeApiError(error: unknown): NormalizedApiError {
  if (isNormalizedApiError(error)) {
    return error
  }

  if (axios.isAxiosError(error)) {
    const axiosErr = error as AxiosError<BackendErrorPayload>

    if (!axiosErr.response) {
      const isTimeout = axiosErr.code === 'ECONNABORTED'
      return {
        statusCode: 0,
        code: isTimeout ? 'TIMEOUT_ERROR' : 'NETWORK_ERROR',
        message: isTimeout
          ? 'Hết thời gian chờ phản hồi từ máy chủ. Vui lòng kiểm tra lại kết nối.'
          : 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra lại mạng.',
        fieldErrors: {},
        isNetworkError: true,
        originalError: error,
      }
    }

    const status = axiosErr.response.status
    const data = axiosErr.response.data || {}
    const title = data.title
    const detail = data.detail
    const type = data.type
    const backendCode =
      data.code ||
      (type && type !== 'about:blank' ? type : undefined) ||
      title ||
      `HTTP_${status}`
    const backendMessage = detail || data.message || ''

    const fieldErrors = extractFieldErrors(data)
    const rowErrors = Array.isArray(data.rowErrors) ? data.rowErrors : undefined

    const hasUnresolvedFields =
      typeof data.pendingExcuses === 'number' ||
      typeof data.incompleteLogs === 'number' ||
      typeof data.openConflicts === 'number'
    const unresolvedItems: PayrollPeriodUnresolvedItems | undefined =
      backendCode === 'PAYROLL_PERIOD_UNRESOLVED_ITEMS' || hasUnresolvedFields
        ? {
            pendingExcuses: Number(data.pendingExcuses ?? 0),
            incompleteLogs: Number(data.incompleteLogs ?? 0),
            openConflicts: Number(data.openConflicts ?? 0),
          }
        : undefined

    let overlapConflict: OverlapConflictInfo | undefined
    if (data.overlapInfo) {
      overlapConflict = data.overlapInfo
    } else if (data.suggestedStartDate || data.suggestedEndDate) {
      overlapConflict = {
        suggestedStartDate: data.suggestedStartDate,
        suggestedEndDate: data.suggestedEndDate,
        message: backendMessage || OPENAPI_ERROR_CODE_MESSAGES.SHIFT_OVERLAPPING,
      }
    }

    const retryAfterSeconds = parseRetryAfterSeconds(axiosErr.response.headers)
    const requestId = extractRequestId(data, axiosErr.response.headers)

    let friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES[backendCode] || ''

    switch (status) {
      case 400:
        if (!friendlyMessage) {
          friendlyMessage = 'Dữ liệu yêu cầu không hợp lệ. Vui lòng kiểm tra lại thông tin nhập.'
        }
        break

      case 401:
        if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.UNAUTHORIZED
        }
        break

      case 403:
        if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.ACCESS_DENIED
        }
        break

      case 404:
        if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.RESOURCE_NOT_FOUND
        }
        break

      case 409:
        if (
          backendCode.includes('EMPLOYEE_CODE_EXISTS') ||
          backendMessage.toLowerCase().includes('mã nhân viên')
        ) {
          fieldErrors.employeeCode =
            fieldErrors.employeeCode || 'Mã nhân sự đã tồn tại trong hệ thống'
          if (!friendlyMessage) friendlyMessage = 'Mã nhân sự đã tồn tại trong hệ thống'
        } else if (
          backendCode.includes('EMAIL_EXISTS') ||
          backendMessage.toLowerCase().includes('email')
        ) {
          fieldErrors.email =
            fieldErrors.email || 'Địa chỉ email đã được sử dụng bởi nhân sự khác'
          if (!friendlyMessage) friendlyMessage = 'Địa chỉ email đã được sử dụng bởi nhân sự khác'
        } else if (
          backendCode.includes('SHIFT_OVERLAP') ||
          backendMessage.toLowerCase().includes('chồng lấn') ||
          overlapConflict
        ) {
          if (!overlapConflict) {
            overlapConflict = {
              message:
                backendMessage ||
                'Lịch phân ca bị chồng lấn với khoảng ngày đã đăng ký trước đó',
            }
          }
          if (!friendlyMessage) friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.SHIFT_OVERLAPPING
        } else if (
          backendCode.includes('PERIOD_LOCKED') ||
          backendMessage.toLowerCase().includes('kỳ công')
        ) {
          if (!friendlyMessage) friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.PERIOD_LOCKED
        } else if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.CONFLICT
        }
        break

      case 422:
        if (!friendlyMessage) {
          friendlyMessage = 'Dữ liệu không đáp ứng quy chuẩn nghiệp vụ của hệ thống.'
        }
        break

      case 423:
        if (!friendlyMessage) {
          friendlyMessage =
            backendCode === 'PIN_LOCKED'
              ? OPENAPI_ERROR_CODE_MESSAGES.PIN_LOCKED
              : 'Tài nguyên hoặc tài khoản đang tạm thời bị khóa.'
        }
        break

      case 429:
        if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.RATE_LIMITED
        }
        break

      case 500:
      case 502:
      case 503:
      case 504:
        if (!friendlyMessage) {
          friendlyMessage = OPENAPI_ERROR_CODE_MESSAGES.INTERNAL_SERVER_ERROR
        }
        break

      default:
        if (!friendlyMessage) {
          friendlyMessage = 'Đã xảy ra lỗi. Vui lòng thử lại.'
        }
    }

    return {
      statusCode: status,
      code: backendCode,
      message: friendlyMessage,
      title,
      detail,
      type,
      requestId,
      fieldErrors,
      overlapConflict,
      rowErrors,
      unresolvedItems,
      retryAfterSeconds,
      isNetworkError: false,
      originalError: error,
    }
  }

  if (error instanceof Error) {
    return {
      statusCode: 0,
      code: 'CLIENT_ERROR',
      message:
        import.meta.env?.DEV && error.message
          ? error.message
          : 'Đã xảy ra lỗi không xác định tại giao diện.',
      fieldErrors: {},
      isNetworkError: false,
      originalError: error,
    }
  }

  return {
    statusCode: 0,
    code: 'UNKNOWN_ERROR',
    message:
      import.meta.env?.DEV && typeof error === 'string' && error
        ? error
        : 'Đã xảy ra lỗi không mong muốn.',
    fieldErrors: {},
    isNetworkError: false,
    originalError: error,
  }
}
