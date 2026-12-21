/**
 * Axios Base HTTP Client & Request Interceptor (APD-WEB-001, BLD-WEB-009, architecture.md).
 * Tự động gán Bearer Token từ RAM Zustand, tiêm X-Request-Id / X-Correlation-Id (UUIDv4),
 * bật withCredentials cho HttpOnly Refresh Token cookie và xác thực baseURL trước khi khởi tạo.
 */

import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'

import { AUTH_STORAGE_KEY } from './storage'
import { attachTokenRefreshInterceptor } from './tokenRefreshInterceptor'
import { clearLocalSession } from './sessionCleanup'
import { useAuthStore } from '@/store/authStore'

export { AUTH_STORAGE_KEY }
export const DEFAULT_TIMEOUT_MS = 10000 // 10.0 giây theo SLA đặc tả DD-WEB-008

/**
 * Sinh chuỗi UUIDv4 phục vụ truy vết X-Request-Id / X-Correlation-Id (architecture.md).
 */
export function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

/**
 * Trích xuất an toàn Access Token từ In-Memory State (Zustand RAM - SEC-002, SEC-02)
 * Nghiêm cấm fallback sang SafeLocalStorage nhằm triệt tiêu nguy cơ rò rỉ qua DOM XSS.
 */
export function getStoredAccessToken(): string | null {
  try {
    return useAuthStore.getState().session?.accessToken || null
  } catch {
    return null
  }
}

/**
 * Giải quyết và xác thực baseURL hợp lệ.
 * Ném lỗi rõ ràng nếu thiếu cấu hình baseURL (Done when criterion).
 */
export function resolveBaseUrl(explicitUrl?: string): string {
  if (explicitUrl !== undefined) {
    if (typeof explicitUrl !== 'string' || explicitUrl.trim() === '') {
      throw new Error('ApiClient initialization failed: VITE_API_BASE_URL is missing or empty')
    }
    return explicitUrl.trim()
  }

  const envUrl = import.meta.env?.VITE_API_BASE_URL
  if (!envUrl || typeof envUrl !== 'string' || envUrl.trim() === '') {
    throw new Error('ApiClient initialization failed: VITE_API_BASE_URL is missing or empty')
  }
  return envUrl.trim()
}

/**
 * Cài đặt Request Interceptor tự động tiêm Bearer Token và X-Request-Id / X-Correlation-Id
 */
export function attachRequestInterceptor(instance: AxiosInstance): number {
  return instance.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
      // Chuẩn hóa đường dẫn: Tránh lặp lại /api/v1 khi baseURL đã chứa /api/v1
      if (
        config.url &&
        config.baseURL &&
        config.baseURL.endsWith('/api/v1') &&
        config.url.startsWith('/api/v1')
      ) {
        config.url = config.url.slice('/api/v1'.length) || '/'
      }

      if (!config.headers['X-Request-Id']) {
        config.headers['X-Request-Id'] = generateUuidV4()
      }
      if (!config.headers['X-Correlation-Id']) {
        config.headers['X-Correlation-Id'] = generateUuidV4()
      }

      const token = getStoredAccessToken()
      if (token && !config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${token}`
      }
      return config
    },
    (error) => Promise.reject(error)
  )
}

/**
 * Factory tạo Axios Instance có gắn Request Interceptor
 */
export function createApiClient(
  customBaseUrl?: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): AxiosInstance {
  const baseURL = resolveBaseUrl(customBaseUrl)
  const client = axios.create({
    baseURL,
    timeout: timeoutMs,
    withCredentials: true,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, application/problem+json',
    },
  })

  attachRequestInterceptor(client)
  attachTokenRefreshInterceptor(client, {
    onSessionExpired: clearLocalSession,
  })
  return client
}

/**
 * Instance Axios mặc định sử dụng xuyên suốt Cổng Web Portal
 */
export const apiClient: AxiosInstance = createApiClient()
