/**
 * Chuẩn Fixtures Phản Hồi Xác Thực (Authentication Fixtures - openapi.yaml, FR-19, FR-23).
 */

import type {
  ApiResponse,
  AuthTokenResponse,
  ForgotPasswordResponse,
  TokenResponse,
  UserProfile,
} from '@/types'

export const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'NV-ADM-001',
  fullName: 'Quản Trị Hệ Thống',
  email: 'admin@company.com',
  role: 'ADMIN',
  siteId: 1,
  allowedSiteIds: [1, 2],
  departmentId: 1,
  departmentName: 'Ban Giám Đốc',
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  terminatedDate: null,
  pinLockedUntil: null,
  status: 'ACTIVE',
  department: 'Ban Giám Đốc',
  hasBiometric: true,
  hasPin: true,
  createdAt: '2026-01-01T08:00:00+07:00',
}

export const mockHrUser: UserProfile = {
  id: 101,
  employeeCode: 'NV-HR-001',
  fullName: 'Nguyễn Quản Trị Nhân Sự',
  email: 'hr.manager@company.com',
  role: 'HR_MANAGER',
  siteId: 1,
  allowedSiteIds: [1, 2],
  departmentId: 2,
  departmentName: 'Phòng Nhân sự',
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  terminatedDate: null,
  pinLockedUntil: null,
  status: 'ACTIVE',
  department: 'Phòng Nhân sự',
  hasBiometric: true,
  hasPin: true,
  createdAt: '2026-01-15T08:00:00+07:00',
}

export const mockDpoUser: UserProfile = {
  id: 102,
  employeeCode: 'NV-DPO-001',
  fullName: 'Trần Tuân Thủ DPO',
  email: 'dpo@company.com',
  role: 'DPO',
  siteId: 1,
  allowedSiteIds: [1],
  departmentId: 3,
  departmentName: 'Ban Pháp Chế & DPO',
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  terminatedDate: null,
  pinLockedUntil: null,
  status: 'ACTIVE',
  department: 'Ban Pháp Chế & DPO',
  hasBiometric: true,
  hasPin: true,
  createdAt: '2026-02-01T08:00:00+07:00',
}

export const mockEmployeeUser: UserProfile = {
  id: 1042,
  employeeCode: 'NV-1042',
  fullName: 'Ngô Văn Dũng',
  email: 'dung.nv@company.com',
  role: 'EMPLOYEE',
  siteId: 1,
  allowedSiteIds: [1],
  departmentId: 4,
  departmentName: 'Phòng Kỹ thuật',
  employmentStatus: 'ACTIVE',
  biometricStatus: 'NOT_CONSENTED',
  terminatedDate: null,
  pinLockedUntil: null,
  status: 'PENDING_CONSENT',
  department: 'Phòng Kỹ thuật',
  hasBiometric: false,
  hasPin: false,
  createdAt: '2026-10-01T08:30:00+07:00',
}

export const mockLoginSuccessAdmin: ApiResponse<AuthTokenResponse> = {
  success: true,
  code: 'AUTH_SUCCESS',
  message: 'Đăng nhập thành công',
  data: {
    accessToken: 'mock-access-token-admin-jwt-header.payload.signature',
    refreshToken: 'mock-refresh-token-admin-uuid-0001',
    tokenType: 'Bearer',
    expiresIn: 900,
    expiresInSeconds: 900,
    user: mockAdminUser,
  },
  timestamp: '2026-10-13T08:00:00.000+07:00',
}

export const mockLoginSuccessHr: ApiResponse<AuthTokenResponse> = {
  success: true,
  code: 'AUTH_SUCCESS',
  message: 'Đăng nhập thành công',
  data: {
    accessToken: 'mock-access-token-hr-jwt-header.payload.signature',
    refreshToken: 'mock-refresh-token-hr-uuid-1111',
    tokenType: 'Bearer',
    expiresIn: 900,
    expiresInSeconds: 900,
    user: mockHrUser,
  },
  timestamp: '2026-10-13T08:00:00.000+07:00',
}

export const mockLoginSuccessDpo: ApiResponse<AuthTokenResponse> = {
  success: true,
  code: 'AUTH_SUCCESS',
  message: 'Đăng nhập thành công',
  data: {
    accessToken: 'mock-access-token-dpo-jwt-header.payload.signature',
    refreshToken: 'mock-refresh-token-dpo-uuid-1112',
    tokenType: 'Bearer',
    expiresIn: 900,
    expiresInSeconds: 900,
    user: mockDpoUser,
  },
  timestamp: '2026-10-13T08:00:00.000+07:00',
}

export const mockLoginSuccessEmployee: ApiResponse<AuthTokenResponse> = {
  success: true,
  code: 'AUTH_SUCCESS',
  message: 'Đăng nhập thành công',
  data: {
    accessToken: 'mock-access-token-emp-jwt-header.payload.signature',
    refreshToken: 'mock-refresh-token-emp-uuid-2222',
    tokenType: 'Bearer',
    expiresIn: 900,
    expiresInSeconds: 900,
    user: mockEmployeeUser,
  },
  timestamp: '2026-10-13T08:00:00.000+07:00',
}

export const mockTokenRefreshSuccess: ApiResponse<TokenResponse> = {
  success: true,
  code: 'TOKEN_REFRESHED',
  message: 'Làm mới Access Token thành công',
  data: {
    accessToken: 'mock-new-access-token-jwt-refreshed',
    refreshToken: 'mock-new-refresh-token-uuid-3333',
    tokenType: 'Bearer',
    expiresIn: 900,
    expiresInSeconds: 900,
  },
  timestamp: '2026-10-13T09:00:00.000+07:00',
}

export const mockForgotPasswordSuccess: ForgotPasswordResponse = {
  message: 'Nếu email hợp lệ và tài khoản đang hoạt động, liên kết đặt lại mật khẩu đã được gửi.',
}

export const mockLoginInvalidCredentials = {
  type: 'https://problem.fas.enterprise/errors/unauthorized',
  title: 'Unauthorized',
  status: 401,
  detail: 'Email hoặc mật khẩu không chính xác',
  code: 'AUTH_INVALID_CREDENTIALS',
  message: 'Email hoặc mật khẩu không chính xác',
  timestamp: '2026-10-13T08:00:01.000+07:00',
}

export const mockTokenRefreshExpired = {
  type: 'https://problem.fas.enterprise/errors/unauthorized',
  title: 'Unauthorized',
  status: 401,
  detail: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
  code: 'REFRESH_TOKEN_EXPIRED',
  message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
  timestamp: '2026-10-13T09:00:01.000+07:00',
}
