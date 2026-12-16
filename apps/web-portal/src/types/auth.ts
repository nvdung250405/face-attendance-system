/**
 * Hợp đồng dữ liệu Xác thực, Vai trò, Khôi phục mật khẩu & Hồ sơ Người dùng
 * (openapi.yaml, stomp-websocket.yaml, DATA-WEB-001).
 */

export type UserRole = 'EMPLOYEE' | 'HR_MANAGER' | 'DPO' | 'ADMIN'
export type EmploymentStatus = 'ACTIVE' | 'SUSPENDED' | 'TERMINATED'
export type BiometricStatus =
  | 'NOT_CONSENTED'
  | 'CONSENTED_PENDING_ENROLL'
  | 'ENROLLED'
  | 'WITHDRAWN'

/** @deprecated Giữ tương thích tạm thời cho các view/test chưa chuyển đổi sang EmploymentStatus */
export type UserStatus = EmploymentStatus | 'PENDING_CONSENT'

export type ForcedLogoutReason = 'SESSION_REVOKED' | 'ROLE_CHANGED'

export interface ForcedLogoutBanner {
  readonly reason: ForcedLogoutReason
  readonly message: string
  readonly occurredAt: string
}

export interface UserProfile {
  readonly id: number
  readonly employeeCode: string
  readonly fullName: string
  readonly email: string
  readonly role: UserRole
  readonly siteId: number
  readonly allowedSiteIds?: number[]
  readonly departmentId?: number | null
  readonly departmentName?: string | null
  readonly employmentStatus: EmploymentStatus
  readonly biometricStatus: BiometricStatus
  readonly terminatedDate?: string | null
  readonly pinLockedUntil?: string | null
  readonly mustChangePassword?: boolean
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly status?: UserStatus
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly department?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly hasBiometric?: boolean
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly hasPin?: boolean
  readonly createdAt?: string
}

export interface AuthSession {
  accessToken: string
  refreshToken?: string
  tokenType: 'Bearer'
  expiresAt: number // Unix timestamp (milliseconds)
  user: UserProfile
}

export interface LoginRequest {
  identifier: string
  password: string
  /** @deprecated Alias tương thích tạm thời cho mock/test cũ */
  username?: string
  /** @deprecated Alias tương thích tạm thời cho mock/test cũ */
  email?: string
}

export interface AuthTokenResponse {
  accessToken: string
  refreshToken?: string
  tokenType: string
  expiresIn?: number // seconds
  expiresInSeconds?: number // seconds (openapi.yaml)
  user: UserProfile
}

export type LoginResponse = AuthTokenResponse

export interface TokenResponse {
  accessToken: string
  refreshToken?: string
  tokenType: string
  expiresIn?: number // seconds
  expiresInSeconds?: number // seconds (openapi.yaml)
}

export interface ChangePasswordRequest {
  currentPassword?: string
  oldPassword?: string
  newPassword: string
}

export interface ForgotPasswordRequest {
  email: string
}

export interface ForgotPasswordResponse {
  message: string
}

export interface ResetPasswordRequest {
  token: string
  newPassword: string
}
