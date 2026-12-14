/**
 * Từ điển nhãn tiếng Việt tập trung cho các enum miền nghiệp vụ (CODE-REV-02, SRS.Glossary).
 * Không hiển thị raw enum hoặc mã kỹ thuật trực tiếp lên giao diện/thông báo người dùng.
 */

import type {
  DataSubjectRequestType,
  EmploymentStatus,
  ExcuseType,
  KioskStatus,
  PunchType,
  UserRole,
} from '@/types'

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  EMPLOYEE: 'Nhân viên',
  HR_MANAGER: 'Quản lý Nhân sự',
  DPO: 'Cán bộ Bảo vệ Dữ liệu (DPO)',
  ADMIN: 'Quản trị viên Hệ thống',
}

export const EMPLOYMENT_STATUS_LABELS: Record<EmploymentStatus, string> = {
  ACTIVE: 'Đang làm việc',
  SUSPENDED: 'Tạm đình chỉ',
  TERMINATED: 'Đã nghỉ việc',
}

export const KIOSK_STATUS_LABELS: Record<KioskStatus, string> = {
  ACTIVE_ONLINE: 'Đang trực tuyến',
  ACTIVE_OFFLINE: 'Mất kết nối',
  INACTIVE: 'Ngừng hoạt động',
}

export const EXCUSE_TYPE_LABELS: Record<ExcuseType, string> = {
  ADJUST_PUNCH: 'Điều chỉnh giờ chấm công',
  MISSING_PUNCH: 'Bổ sung lượt chấm công thiếu',
}

export const PUNCH_TYPE_LABELS: Record<PunchType, string> = {
  CHECK_IN: 'Vào ca',
  CHECK_OUT: 'Ra ca',
}

export const DSR_TYPE_LABELS: Record<DataSubjectRequestType, string> = {
  ACCESS: 'Quyền truy cập dữ liệu',
  CORRECTION: 'Quyền đính chính dữ liệu',
  ERASURE: 'Quyền yêu cầu xóa dữ liệu',
}

export const DLQ_FAILURE_CODE_LABELS: Record<string, string> = {
  PERIOD_LOCKED: 'Kỳ công đã khóa',
  DUPLICATE_PUNCH: 'Chấm công trùng lặp',
  USER_NOT_ACTIVE: 'Nhân sự không hoạt động',
  USER_NOT_FOUND: 'Không tìm thấy nhân sự',
  INVALID_TIMESTAMP: 'Thời gian chấm công không hợp lệ',
  OFFLINE_CACHE_EXPIRED: 'Bộ nhớ đệm ngoại tuyến hết hạn',
  KIOSK_INACTIVE: 'Thiết bị Kiosk đã ngừng hoạt động',
  CONSENT_REQUIRED: 'Chưa có đồng ý sinh trắc học',
  CONSENT_WITHDRAWN: 'Đã rút đồng ý sinh trắc học',
}

function lookupLabel(
  labels: Record<string, string>,
  value: string | null | undefined,
  fallback: string
): string {
  if (!value) return 'Không xác định'
  return labels[value] ?? fallback
}

export function getUserRoleLabel(role?: string | null): string {
  return lookupLabel(USER_ROLE_LABELS, role, 'Vai trò khác')
}

export function getEmploymentStatusLabel(status?: string | null): string {
  return lookupLabel(EMPLOYMENT_STATUS_LABELS, status, 'Trạng thái khác')
}

export function getKioskStatusLabel(status?: string | null): string {
  return lookupLabel(KIOSK_STATUS_LABELS, status, 'Trạng thái thiết bị khác')
}

export function getExcuseTypeLabel(excuseType?: string | null): string {
  return lookupLabel(EXCUSE_TYPE_LABELS, excuseType, 'Giải trình chấm công')
}

export function getPunchTypeLabel(punchType?: string | null): string {
  return lookupLabel(PUNCH_TYPE_LABELS, punchType, 'Lượt chấm công')
}

export function getDsrTypeLabel(requestType?: string | null): string {
  return lookupLabel(DSR_TYPE_LABELS, requestType, 'Yêu cầu dữ liệu cá nhân')
}

export function getDlqFailureCodeLabel(failureCode?: string | null): string {
  return lookupLabel(DLQ_FAILURE_CODE_LABELS, failureCode, 'Lỗi đồng bộ ngoại tuyến')
}
