/**
 * Nguồn chân lý duy nhất ánh xạ 100% mã định danh từ OpenAPI & STOMP sang nhãn tiếng Việt
 * theo `docs/design/contracts/ui-ux.yaml` (§1 display_glossary: 23 nhóm + 33 mã lỗi).
 * Tuyệt đối không hiển thị raw enum, mã kỹ thuật hoặc tiếng Anh trong ngoặc đơn bên cạnh nhãn.
 */

import type {
  BiometricStatus,
  CalendarDayStatus,
  CaptureSource,
  ConflictResolution,
  ConflictStatus,
  CredentialResetType,
  DataSubjectRequestStatus,
  DataSubjectRequestType,
  EmploymentStatus,
  ExcuseRequestStatus,
  ExcuseType,
  KioskStatus,
  LeaveStatus,
  LeaveType,
  NotificationEventType,
  PayrollPeriodStatus,
  PoseType,
  PunchType,
  SessionPurpose,
  UserRole,
  Weekday,
} from '@/types'

export type GlossaryTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger'

export interface GlossaryEntry {
  readonly label: string
  readonly tone: GlossaryTone
  readonly iconIntent: string
}

function toLabelMap<K extends string>(
  meta: Record<K, GlossaryEntry>
): Record<K, string> {
  return Object.fromEntries(
    Object.entries(meta).map(([key, entry]) => [key, (entry as GlossaryEntry).label])
  ) as Record<K, string>
}

function lookupMeta(
  meta: Record<string, GlossaryEntry>,
  value: string | null | undefined,
  fallback: GlossaryEntry
): GlossaryEntry {
  if (!value) {
    return { label: 'Không xác định', tone: 'neutral', iconIntent: 'help_circle' }
  }
  return meta[value] ?? fallback
}

// 1. user_roles
export const USER_ROLE_META: Record<UserRole, GlossaryEntry> = {
  EMPLOYEE: { label: 'Nhân viên', tone: 'neutral', iconIntent: 'user' },
  HR_MANAGER: { label: 'Quản lý nhân sự', tone: 'info', iconIntent: 'users' },
  DPO: { label: 'Cán bộ bảo vệ dữ liệu', tone: 'warning', iconIntent: 'shield_check' },
  ADMIN: { label: 'Quản trị hệ thống', tone: 'danger', iconIntent: 'key_shield' },
}
export const USER_ROLE_LABELS = toLabelMap(USER_ROLE_META)

// 2. employment_statuses
export const EMPLOYMENT_STATUS_META: Record<EmploymentStatus, GlossaryEntry> = {
  ACTIVE: { label: 'Đang làm việc', tone: 'success', iconIntent: 'check_circle' },
  SUSPENDED: { label: 'Tạm khóa', tone: 'warning', iconIntent: 'pause_circle' },
  TERMINATED: { label: 'Đã nghỉ việc', tone: 'neutral', iconIntent: 'user_off' },
}
export const EMPLOYMENT_STATUS_LABELS = toLabelMap(EMPLOYMENT_STATUS_META)

// 3. biometric_statuses
export const BIOMETRIC_STATUS_META: Record<BiometricStatus, GlossaryEntry> = {
  NOT_CONSENTED: { label: 'Chưa đồng thuận', tone: 'neutral', iconIntent: 'document_pending' },
  CONSENTED_PENDING_ENROLL: {
    label: 'Chờ đăng ký khuôn mặt',
    tone: 'info',
    iconIntent: 'camera_pending',
  },
  ENROLLED: { label: 'Đã đăng ký khuôn mặt', tone: 'success', iconIntent: 'face_verified' },
  WITHDRAWN: { label: 'Đã rút đồng thuận', tone: 'warning', iconIntent: 'shield_off' },
}
export const BIOMETRIC_STATUS_LABELS = toLabelMap(BIOMETRIC_STATUS_META)

// 4. attendance_statuses
export const ATTENDANCE_STATUS_META: Record<CalendarDayStatus, GlossaryEntry> = {
  ON_TIME: { label: 'Đúng giờ', tone: 'success', iconIntent: 'check_circle' },
  LATE: { label: 'Đi muộn', tone: 'warning', iconIntent: 'clock_late' },
  EARLY_LEAVE: { label: 'Về sớm', tone: 'warning', iconIntent: 'exit_early' },
  OVERTIME: { label: 'Tăng ca', tone: 'info', iconIntent: 'clock_plus' },
  INCOMPLETE: { label: 'Thiếu lượt chấm công', tone: 'danger', iconIntent: 'alert_circle' },
  ANOMALOUS: { label: 'Bất thường cần rà soát', tone: 'warning', iconIntent: 'flag' },
  ABSENT: { label: 'Vắng mặt', tone: 'danger', iconIntent: 'x_circle' },
  REST_DAY: { label: 'Ngày nghỉ theo lịch', tone: 'neutral', iconIntent: 'calendar_off' },
  HOLIDAY: { label: 'Ngày lễ', tone: 'info', iconIntent: 'calendar_star' },
  ON_LEAVE: { label: 'Nghỉ phép', tone: 'info', iconIntent: 'calendar_check' },
}
export const ATTENDANCE_STATUS_LABELS = toLabelMap(ATTENDANCE_STATUS_META)

// 5. punch_types
export const PUNCH_TYPE_META: Record<PunchType, GlossaryEntry> = {
  CHECK_IN: { label: 'Vào ca', tone: 'info', iconIntent: 'arrow_in' },
  CHECK_OUT: { label: 'Tan ca', tone: 'neutral', iconIntent: 'arrow_out' },
}
export const PUNCH_TYPE_LABELS = toLabelMap(PUNCH_TYPE_META)

// 6. capture_sources
export const CAPTURE_SOURCE_META: Record<CaptureSource, GlossaryEntry> = {
  KIOSK_FACE: { label: 'Khuôn mặt tại trạm', tone: 'success', iconIntent: 'face_scan' },
  KIOSK_PIN: { label: 'Mã PIN tại trạm', tone: 'info', iconIntent: 'keypad' },
  EXCUSE_APPROVED: { label: 'Từ đơn giải trình', tone: 'info', iconIntent: 'file_check' },
  HR_MANUAL: { label: 'Điều chỉnh bởi nhân sự', tone: 'warning', iconIntent: 'edit_manual' },
}
export const CAPTURE_SOURCE_LABELS = toLabelMap(CAPTURE_SOURCE_META)

// 7. pose_types
export const POSE_TYPE_META: Record<PoseType, GlossaryEntry> = {
  FRONTAL: { label: 'Nhìn thẳng', tone: 'info', iconIntent: 'face_front' },
  LEFT_TILT: { label: 'Nghiêng nhẹ sang trái', tone: 'info', iconIntent: 'face_left' },
  RIGHT_TILT: { label: 'Nghiêng nhẹ sang phải', tone: 'info', iconIntent: 'face_right' },
}
export const POSE_TYPE_LABELS = toLabelMap(POSE_TYPE_META)

// 8. excuse_types
export const EXCUSE_TYPE_META: Record<ExcuseType, GlossaryEntry> = {
  ADJUST_PUNCH: { label: 'Điều chỉnh giờ chấm công', tone: 'info', iconIntent: 'clock_edit' },
  MISSING_PUNCH: { label: 'Bổ sung lượt chấm công thiếu', tone: 'warning', iconIntent: 'clock_add' },
}
export const EXCUSE_TYPE_LABELS = toLabelMap(EXCUSE_TYPE_META)

// 9. excuse_statuses
export const EXCUSE_STATUS_META: Record<ExcuseRequestStatus, GlossaryEntry> = {
  PENDING: { label: 'Chờ duyệt', tone: 'warning', iconIntent: 'hourglass' },
  APPROVED: { label: 'Đã duyệt', tone: 'success', iconIntent: 'check_circle' },
  REJECTED: { label: 'Từ chối', tone: 'danger', iconIntent: 'x_circle' },
}
export const EXCUSE_STATUS_LABELS = toLabelMap(EXCUSE_STATUS_META)

// 10. leave_types
export const LEAVE_TYPE_META: Record<LeaveType, GlossaryEntry> = {
  ANNUAL_LEAVE: { label: 'Nghỉ phép năm', tone: 'info', iconIntent: 'calendar_check' },
  SICK_LEAVE: { label: 'Nghỉ ốm', tone: 'warning', iconIntent: 'medical' },
  UNPAID_LEAVE: { label: 'Nghỉ không lương', tone: 'neutral', iconIntent: 'calendar_minus' },
  MATERNITY_LEAVE: { label: 'Nghỉ thai sản', tone: 'info', iconIntent: 'heart' },
  SPECIAL_LEAVE: {
    label: 'Nghỉ việc riêng hưởng lương',
    tone: 'info',
    iconIntent: 'calendar_star',
  },
  OTHER: { label: 'Khác', tone: 'neutral', iconIntent: 'tag' },
}
export const LEAVE_TYPE_LABELS = toLabelMap(LEAVE_TYPE_META)

// 11. leave_statuses
export const LEAVE_STATUS_META: Record<LeaveStatus, GlossaryEntry> = {
  ACTIVE: { label: 'Đang hiệu lực', tone: 'success', iconIntent: 'check_circle' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral', iconIntent: 'x_circle' },
}
export const LEAVE_STATUS_LABELS = toLabelMap(LEAVE_STATUS_META)

// 12. weekdays
export const WEEKDAY_META: Record<Weekday, GlossaryEntry> = {
  MON: { label: 'Thứ 2', tone: 'neutral', iconIntent: 'calendar_day' },
  TUE: { label: 'Thứ 3', tone: 'neutral', iconIntent: 'calendar_day' },
  WED: { label: 'Thứ 4', tone: 'neutral', iconIntent: 'calendar_day' },
  THU: { label: 'Thứ 5', tone: 'neutral', iconIntent: 'calendar_day' },
  FRI: { label: 'Thứ 6', tone: 'neutral', iconIntent: 'calendar_day' },
  SAT: { label: 'Thứ 7', tone: 'neutral', iconIntent: 'calendar_day' },
  SUN: { label: 'Chủ nhật', tone: 'neutral', iconIntent: 'calendar_day' },
}
export const WEEKDAY_LABELS = toLabelMap(WEEKDAY_META)

// 13. conflict_statuses
export const CONFLICT_STATUS_META: Record<ConflictStatus, GlossaryEntry> = {
  OPEN: { label: 'Chờ xử lý', tone: 'danger', iconIntent: 'alert_triangle' },
  RESOLVED_MANUAL: { label: 'Đã ghi nhận thủ công', tone: 'success', iconIntent: 'check_circle' },
  DISMISSED: { label: 'Đã bỏ qua', tone: 'neutral', iconIntent: 'minus_circle' },
}
export const CONFLICT_STATUS_LABELS = toLabelMap(CONFLICT_STATUS_META)

// 14. conflict_resolutions
export const CONFLICT_RESOLUTION_META: Record<ConflictResolution, GlossaryEntry> = {
  RESOLVED_MANUAL: { label: 'Ghi nhận vào bảng công', tone: 'success', iconIntent: 'check_circle' },
  DISMISSED: { label: 'Bỏ qua bản ghi lỗi', tone: 'neutral', iconIntent: 'minus_circle' },
}
export const CONFLICT_RESOLUTION_LABELS = toLabelMap(CONFLICT_RESOLUTION_META)

// 15. dlq_failure_codes
export const DLQ_FAILURE_CODE_META: Record<string, GlossaryEntry> = {
  PERIOD_LOCKED: { label: 'Kỳ công đã chốt', tone: 'warning', iconIntent: 'lock' },
  ACCOUNT_TERMINATED: { label: 'Nhân viên đã nghỉ việc', tone: 'neutral', iconIntent: 'user_off' },
  ACCOUNT_SUSPENDED: {
    label: 'Tài khoản đang tạm khóa',
    tone: 'warning',
    iconIntent: 'pause_circle',
  },
  CLOCK_SKEW_EXCEEDED: {
    label: 'Lệch đồng hồ trạm chấm công',
    tone: 'danger',
    iconIntent: 'clock_alert',
  },
  PIN_VERIFIER_STALE: {
    label: 'Mã PIN đã thay đổi khi ngoại tuyến',
    tone: 'warning',
    iconIntent: 'key_alert',
  },
  PIN_LOCKED_WINDOW: {
    label: 'Lượt chấm rơi vào thời gian khóa mã PIN',
    tone: 'danger',
    iconIntent: 'lock',
  },
  COOLDOWN_ACTIVE: {
    label: 'Trùng lượt chấm trong 2 phút',
    tone: 'warning',
    iconIntent: 'clock_cooldown',
  },
  VALIDATION_FAILED: {
    label: 'Dữ liệu bản ghi không hợp lệ',
    tone: 'danger',
    iconIntent: 'alert_circle',
  },
  DEFAULT_FALLBACK: {
    label: 'Lỗi đồng bộ ngoại tuyến',
    tone: 'danger',
    iconIntent: 'alert_circle',
  },
}
export const DLQ_FAILURE_CODE_LABELS: Record<string, string> = toLabelMap(DLQ_FAILURE_CODE_META)

// 16. payroll_period_statuses
export const PAYROLL_PERIOD_STATUS_META: Record<PayrollPeriodStatus, GlossaryEntry> = {
  OPEN: { label: 'Đang mở', tone: 'success', iconIntent: 'unlock' },
  LOCKED: { label: 'Đã chốt', tone: 'neutral', iconIntent: 'lock' },
}
export const PAYROLL_PERIOD_STATUS_LABELS = toLabelMap(PAYROLL_PERIOD_STATUS_META)

// 17. kiosk_statuses
export const KIOSK_STATUS_META: Record<KioskStatus, GlossaryEntry> = {
  ACTIVE_ONLINE: { label: 'Đang hoạt động', tone: 'success', iconIntent: 'wifi_on' },
  ACTIVE_OFFLINE: { label: 'Mất tín hiệu', tone: 'danger', iconIntent: 'wifi_off' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'neutral', iconIntent: 'power_off' },
}
export const KIOSK_STATUS_LABELS = toLabelMap(KIOSK_STATUS_META)

// 18. dsr_types
export const DSR_TYPE_META: Record<DataSubjectRequestType, GlossaryEntry> = {
  ACCESS: { label: 'Trích xuất dữ liệu cá nhân', tone: 'info', iconIntent: 'download' },
  CORRECTION: { label: 'Chỉnh sửa thông tin cá nhân', tone: 'info', iconIntent: 'edit' },
  ERASURE: { label: 'Xóa dữ liệu sinh trắc học', tone: 'danger', iconIntent: 'trash' },
}
export const DSR_TYPE_LABELS = toLabelMap(DSR_TYPE_META)

// 19. dsr_statuses
export const DSR_STATUS_META: Record<DataSubjectRequestStatus, GlossaryEntry> = {
  RECEIVED: { label: 'Đã tiếp nhận', tone: 'info', iconIntent: 'inbox' },
  IN_PROGRESS: { label: 'Đang xử lý', tone: 'warning', iconIntent: 'loader' },
  FULFILLED: { label: 'Đã hoàn tất', tone: 'success', iconIntent: 'check_circle' },
  REJECTED: { label: 'Từ chối', tone: 'danger', iconIntent: 'x_circle' },
}
export const DSR_STATUS_LABELS = toLabelMap(DSR_STATUS_META)

// 20. consent_purposes
export const CONSENT_PURPOSE_META: Record<SessionPurpose, GlossaryEntry> = {
  INITIAL_ENROLL: { label: 'Đăng ký khuôn mặt lần đầu', tone: 'info', iconIntent: 'camera_add' },
  RE_ENROLL: { label: 'Cập nhật lại khuôn mặt', tone: 'info', iconIntent: 'camera_refresh' },
}
export const CONSENT_PURPOSE_LABELS = toLabelMap(CONSENT_PURPOSE_META)

// 21. withdrawal_statuses
export type WithdrawalStatus = 'PENDING_DISPOSAL' | 'DISPOSED'
export const WITHDRAWAL_STATUS_META: Record<WithdrawalStatus, GlossaryEntry> = {
  PENDING_DISPOSAL: {
    label: 'Đang chờ xóa dữ liệu trong 7 ngày',
    tone: 'warning',
    iconIntent: 'hourglass',
  },
  DISPOSED: {
    label: 'Đã xóa vĩnh viễn dữ liệu sinh trắc học',
    tone: 'neutral',
    iconIntent: 'check_circle',
  },
}
export const WITHDRAWAL_STATUS_LABELS = toLabelMap(WITHDRAWAL_STATUS_META)

// 22. credential_reset_types
export const CREDENTIAL_RESET_TYPE_META: Record<CredentialResetType, GlossaryEntry> = {
  PASSWORD: { label: 'Đặt lại mật khẩu đăng nhập', tone: 'info', iconIntent: 'mail_key' },
  PIN: { label: 'Đặt lại mã PIN chấm công', tone: 'info', iconIntent: 'keypad' },
  BOTH: {
    label: 'Đặt lại mật khẩu và mã PIN',
    tone: 'warning',
    iconIntent: 'shield_refresh',
  },
}
export const CREDENTIAL_RESET_TYPE_LABELS = toLabelMap(CREDENTIAL_RESET_TYPE_META)

// 23. notification_event_types
export const NOTIFICATION_EVENT_TYPE_META: Record<NotificationEventType, GlossaryEntry> = {
  ACCOUNT_CREATED: { label: 'Tài khoản mới được tạo', tone: 'info', iconIntent: 'user_plus' },
  SESSION_REVOKED: { label: 'Phiên đăng nhập đã bị thu hồi', tone: 'warning', iconIntent: 'logout' },
  PIN_LOCKED: { label: 'Mã PIN chấm công tạm khóa', tone: 'danger', iconIntent: 'lock' },
  EXCUSE_REQUEST_DECIDED: {
    label: 'Kết quả duyệt đơn giải trình',
    tone: 'info',
    iconIntent: 'file_check',
  },
  CONSENT_WITHDRAWN: {
    label: 'Đã ghi nhận rút đồng thuận',
    tone: 'warning',
    iconIntent: 'shield_off',
  },
  PAYROLL_PERIOD_LOCKED: { label: 'Kỳ công tháng đã được chốt', tone: 'neutral', iconIntent: 'lock' },
  DATA_REQUEST_UPDATED: {
    label: 'Cập nhật yêu cầu dữ liệu cá nhân',
    tone: 'info',
    iconIntent: 'shield_check',
  },
  DSR_SLA_WARNING: {
    label: 'Yêu cầu dữ liệu cá nhân sắp quá hạn',
    tone: 'danger',
    iconIntent: 'clock_alert',
  },
  OFFLINE_SYNC_CONFLICT_RESOLVED: {
    label: 'Bản ghi ngoại tuyến đã được xử lý',
    tone: 'success',
    iconIntent: 'check_circle',
  },
}
export const NOTIFICATION_EVENT_TYPE_LABELS = toLabelMap(NOTIFICATION_EVENT_TYPE_META)

// 24. error_code_messages (33 mã chuẩn RFC 9457 / STOMP)
export const ERROR_CODE_META: Record<string, GlossaryEntry> = {
  COOLDOWN_ACTIVE: {
    label: 'Bạn vừa chấm công gần đây. Vui lòng đợi đủ 2 phút trước khi chấm lại.',
    tone: 'warning',
    iconIntent: 'clock_cooldown',
  },
  PERIOD_LOCKED: {
    label:
      'Kỳ công tháng này đã chốt nên không thể thay đổi dữ liệu. Liên hệ quản trị hệ thống nếu cần mở khóa.',
    tone: 'warning',
    iconIntent: 'lock',
  },
  PAYROLL_PERIOD_UNRESOLVED_ITEMS: {
    label: 'Chưa thể chốt kỳ công vì vẫn còn mục tồn đọng cần xử lý hết trước khi khóa.',
    tone: 'warning',
    iconIntent: 'alert_triangle',
  },
  SELF_APPROVAL_FORBIDDEN: {
    label:
      'Bạn không thể tự phê duyệt hoặc tự điều chỉnh dữ liệu của chính mình. Vui lòng chuyển người có thẩm quyền khác xử lý.',
    tone: 'danger',
    iconIntent: 'shield_alert',
  },
  SOD_VIOLATION: {
    label:
      'Tài khoản của bạn không có thẩm quyền thực hiện thao tác này theo quy định tách biệt nhiệm vụ.',
    tone: 'danger',
    iconIntent: 'shield_off',
  },
  PIN_LOCKED: {
    label:
      'Mã PIN đã tạm khóa 15 phút do nhập sai nhiều lần. Vui lòng chờ hết thời gian khóa hoặc đặt lại mã PIN trên cổng cá nhân.',
    tone: 'danger',
    iconIntent: 'lock',
  },
  PIN_INVALID: {
    label: 'Mã nhân viên hoặc mã PIN chưa đúng. Vui lòng kiểm tra và nhập lại.',
    tone: 'danger',
    iconIntent: 'x_circle',
  },
  OTP_LOCKED: {
    label: 'Trạm tạm khóa nhập mã xác nhận 15 phút do thử sai quá nhiều lần. Vui lòng thử lại sau.',
    tone: 'danger',
    iconIntent: 'lock',
  },
  OTP_ALREADY_USED: {
    label: 'Mã xác nhận này đã được sử dụng. Vui lòng tạo mã mới trên cổng cá nhân.',
    tone: 'warning',
    iconIntent: 'alert_circle',
  },
  OTP_EXPIRED: {
    label: 'Mã xác nhận đã hết hạn 48 giờ. Vui lòng tạo mã mới trên cổng cá nhân.',
    tone: 'warning',
    iconIntent: 'clock_alert',
  },
  OTP_INVALID: {
    label: 'Mã xác nhận 6 chữ số không đúng. Vui lòng kiểm tra lại trên cổng cá nhân.',
    tone: 'danger',
    iconIntent: 'x_circle',
  },
  KIOSK_UNAUTHORIZED: {
    label:
      'Trạm chấm công chưa được xác thực hợp lệ. Vui lòng liên hệ bộ phận kỹ thuật kiểm tra khóa trạm.',
    tone: 'danger',
    iconIntent: 'shield_alert',
  },
  SHIFT_IN_USE: {
    label: 'Ca làm việc này đang được phân cho nhân sự nên không thể ngừng sử dụng. Hãy kết thúc phân ca trước.',
    tone: 'warning',
    iconIntent: 'alert_circle',
  },
  SHIFT_OVERLAPPING: {
    label:
      'Khoảng thời gian phân ca bị trùng với ca hiện có của nhân viên. Vui lòng chọn ngày hiệu lực nối tiếp.',
    tone: 'warning',
    iconIntent: 'calendar_alert',
  },
  EXCUSE_WINDOW_EXPIRED: {
    label: 'Đã quá thời hạn gửi đơn giải trình cho ngày công này. Vui lòng liên hệ bộ phận nhân sự để được hỗ trợ.',
    tone: 'warning',
    iconIntent: 'clock_alert',
  },
  EXCUSE_ALREADY_PENDING: {
    label: 'Đã có một đơn giải trình đang chờ duyệt cho lượt chấm công này.',
    tone: 'warning',
    iconIntent: 'hourglass',
  },
  LAST_ADMIN_CANNOT_BE_DEMOTED: {
    label: 'Không thể hạ quyền hoặc khóa quản trị viên hoạt động cuối cùng của hệ thống.',
    tone: 'danger',
    iconIntent: 'shield_alert',
  },
  RATE_LIMITED: {
    label: 'Bạn gửi yêu cầu quá nhiều lần trong thời gian ngắn. Vui lòng thử lại sau ít phút.',
    tone: 'warning',
    iconIntent: 'clock_alert',
  },
  RESET_TOKEN_INVALID_OR_EXPIRED: {
    label: 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi liên kết mới.',
    tone: 'danger',
    iconIntent: 'link_off',
  },
  VALIDATION_FAILED: {
    label: 'Một số thông tin chưa hợp lệ. Vui lòng kiểm tra các trường được đánh dấu lỗi và thử lại.',
    tone: 'danger',
    iconIntent: 'alert_circle',
  },
  UNAUTHORIZED: {
    label: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
    tone: 'warning',
    iconIntent: 'logout',
  },
  ACCESS_DENIED: {
    label: 'Bạn không có quyền truy cập trang hoặc thao tác này.',
    tone: 'danger',
    iconIntent: 'shield_off',
  },
  RESOURCE_NOT_FOUND: {
    label: 'Không tìm thấy thông tin bạn yêu cầu hoặc mục này đã bị gỡ bỏ.',
    tone: 'neutral',
    iconIntent: 'search_off',
  },
  CONFLICT: {
    label: 'Dữ liệu bị trùng hoặc đã thay đổi trước đó. Vui lòng tải lại trang và thử lại.',
    tone: 'warning',
    iconIntent: 'alert_triangle',
  },
  INTERNAL_SERVER_ERROR: {
    label: 'Hệ thống đang gặp sự cố tạm thời. Vui lòng thử lại sau hoặc liên hệ quản trị viên kèm mã yêu cầu.',
    tone: 'danger',
    iconIntent: 'server_error',
  },
  OFFLINE_CACHE_EXPIRED: {
    label:
      'Trạm mất kết nối máy chủ quá thời gian cho phép nên tạm ngưng chấm công ngoại tuyến. Vui lòng liên hệ bộ phận kỹ thuật.',
    tone: 'danger',
    iconIntent: 'wifi_off',
  },
  CLOCK_ROLLBACK_DETECTED: {
    label:
      'Đồng hồ thiết bị có dấu hiệu sai lệch. Trạm tạm ngưng chấm công cho tới khi đồng bộ lại thời gian với máy chủ.',
    tone: 'danger',
    iconIntent: 'clock_alert',
  },
  SESSION_REVOKED: {
    label: 'Phiên đăng nhập của bạn đã kết thúc do thay đổi bảo mật. Vui lòng đăng nhập lại để tiếp tục.',
    tone: 'warning',
    iconIntent: 'logout',
  },
  ROLE_CHANGED: {
    label: 'Quyền tài khoản của bạn vừa được cập nhật. Vui lòng đăng nhập lại để áp dụng quyền mới.',
    tone: 'info',
    iconIntent: 'shield_refresh',
  },
  KIOSK_DEACTIVATED: {
    label: 'Trạm chấm công này đã bị ngừng kích hoạt từ hệ thống quản trị.',
    tone: 'danger',
    iconIntent: 'power_off',
  },
  KIOSK_SECRET_ROTATED: {
    label: 'Khóa kết nối của trạm vừa được xoay vòng. Vui lòng cập nhật cấu hình trạm mới.',
    tone: 'warning',
    iconIntent: 'key_alert',
  },
  UNAUTHORIZED_TOPIC: {
    label: 'Tài khoản không có quyền nhận cập nhật thời gian thực cho mục này.',
    tone: 'danger',
    iconIntent: 'shield_off',
  },
  FORBIDDEN_SITE_SCOPE: {
    label: 'Tài khoản hoặc thiết bị không thuộc phạm vi cơ sở được phép truy cập dữ liệu này.',
    tone: 'danger',
    iconIntent: 'shield_off',
  },
}
export const ERROR_CODE_MESSAGES: Record<string, string> = toLabelMap(ERROR_CODE_META)

// ── Helpers trả GlossaryEntry & nhãn tiếng Việt ─────────────────────────────

export function getUserRoleMeta(role?: string | null): GlossaryEntry {
  return lookupMeta(USER_ROLE_META, role, { label: 'Vai trò khác', tone: 'neutral', iconIntent: 'user' })
}
export function getUserRoleLabel(role?: string | null): string {
  return getUserRoleMeta(role).label
}

export function getEmploymentStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(EMPLOYMENT_STATUS_META, status, {
    label: 'Trạng thái khác',
    tone: 'neutral',
    iconIntent: 'user',
  })
}
export function getEmploymentStatusLabel(status?: string | null): string {
  return getEmploymentStatusMeta(status).label
}

export function getBiometricStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(BIOMETRIC_STATUS_META, status, {
    label: 'Trạng thái sinh trắc học khác',
    tone: 'neutral',
    iconIntent: 'document_pending',
  })
}
export function getBiometricStatusLabel(status?: string | null): string {
  return getBiometricStatusMeta(status).label
}

export function getAttendanceStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(ATTENDANCE_STATUS_META, status, {
    label: 'Trạng thái công khác',
    tone: 'neutral',
    iconIntent: 'flag',
  })
}
export function getAttendanceStatusLabel(status?: string | null): string {
  return getAttendanceStatusMeta(status).label
}

export function getPunchTypeMeta(punchType?: string | null): GlossaryEntry {
  return lookupMeta(PUNCH_TYPE_META, punchType, {
    label: 'Lượt chấm công',
    tone: 'neutral',
    iconIntent: 'arrow_in',
  })
}
export function getPunchTypeLabel(punchType?: string | null): string {
  return getPunchTypeMeta(punchType).label
}

export function getCaptureSourceMeta(source?: string | null): GlossaryEntry {
  const normalized =
    source === 'VERIFICATION_PIN'
      ? 'KIOSK_PIN'
      : source === 'VERIFICATION_FACE'
        ? 'KIOSK_FACE'
        : source === 'MANUAL'
          ? 'HR_MANUAL'
          : source
  return lookupMeta(CAPTURE_SOURCE_META, normalized, {
    label: 'Khuôn mặt tại trạm',
    tone: 'neutral',
    iconIntent: 'face_scan',
  })
}
export function getCaptureSourceLabel(source?: string | null): string {
  return getCaptureSourceMeta(source).label
}

export function getPoseTypeMeta(pose?: string | null): GlossaryEntry {
  return lookupMeta(POSE_TYPE_META, pose, {
    label: 'Nhìn thẳng',
    tone: 'info',
    iconIntent: 'face_front',
  })
}
export function getPoseTypeLabel(pose?: string | null): string {
  return getPoseTypeMeta(pose).label
}

export function getExcuseTypeMeta(excuseType?: string | null): GlossaryEntry {
  return lookupMeta(EXCUSE_TYPE_META, excuseType, {
    label: 'Giải trình chấm công',
    tone: 'info',
    iconIntent: 'clock_edit',
  })
}
export function getExcuseTypeLabel(excuseType?: string | null): string {
  return getExcuseTypeMeta(excuseType).label
}

export function getExcuseStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(EXCUSE_STATUS_META, status, {
    label: 'Chờ duyệt',
    tone: 'neutral',
    iconIntent: 'hourglass',
  })
}
export function getExcuseStatusLabel(status?: string | null): string {
  return getExcuseStatusMeta(status).label
}

export function getLeaveTypeMeta(leaveType?: string | null): GlossaryEntry {
  return lookupMeta(LEAVE_TYPE_META, leaveType, {
    label: 'Khác',
    tone: 'neutral',
    iconIntent: 'tag',
  })
}
export function getLeaveTypeLabel(leaveType?: string | null): string {
  return getLeaveTypeMeta(leaveType).label
}

export function getLeaveStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(LEAVE_STATUS_META, status, {
    label: 'Đang hiệu lực',
    tone: 'neutral',
    iconIntent: 'check_circle',
  })
}
export function getLeaveStatusLabel(status?: string | null): string {
  return getLeaveStatusMeta(status).label
}

export function getWeekdayMeta(weekday?: string | null): GlossaryEntry {
  return lookupMeta(WEEKDAY_META, weekday, {
    label: 'Ngày trong tuần',
    tone: 'neutral',
    iconIntent: 'calendar_day',
  })
}
export function getWeekdayLabel(weekday?: string | null): string {
  return getWeekdayMeta(weekday).label
}

export function getConflictStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(CONFLICT_STATUS_META, status, {
    label: 'Chờ xử lý',
    tone: 'neutral',
    iconIntent: 'alert_triangle',
  })
}
export function getConflictStatusLabel(status?: string | null): string {
  return getConflictStatusMeta(status).label
}

export function getConflictResolutionMeta(resolution?: string | null): GlossaryEntry {
  return lookupMeta(CONFLICT_RESOLUTION_META, resolution, {
    label: 'Ghi nhận vào bảng công',
    tone: 'neutral',
    iconIntent: 'check_circle',
  })
}
export function getConflictResolutionLabel(resolution?: string | null): string {
  return getConflictResolutionMeta(resolution).label
}

export function getDlqFailureCodeMeta(failureCode?: string | null): GlossaryEntry {
  return lookupMeta(DLQ_FAILURE_CODE_META, failureCode, DLQ_FAILURE_CODE_META.DEFAULT_FALLBACK)
}
export function getDlqFailureCodeLabel(failureCode?: string | null): string {
  return getDlqFailureCodeMeta(failureCode).label
}

export function getPayrollPeriodStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(PAYROLL_PERIOD_STATUS_META, status, {
    label: 'Đang mở',
    tone: 'neutral',
    iconIntent: 'unlock',
  })
}
export function getPayrollPeriodStatusLabel(status?: string | null): string {
  return getPayrollPeriodStatusMeta(status).label
}

export function getKioskStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(KIOSK_STATUS_META, status, {
    label: 'Trạng thái thiết bị khác',
    tone: 'neutral',
    iconIntent: 'power_off',
  })
}
export function getKioskStatusLabel(status?: string | null): string {
  return getKioskStatusMeta(status).label
}

export function getDsrTypeMeta(requestType?: string | null): GlossaryEntry {
  return lookupMeta(DSR_TYPE_META, requestType, {
    label: 'Yêu cầu dữ liệu cá nhân',
    tone: 'info',
    iconIntent: 'download',
  })
}
export function getDsrTypeLabel(requestType?: string | null): string {
  return getDsrTypeMeta(requestType).label
}

export function getDsrStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(DSR_STATUS_META, status, {
    label: 'Đã tiếp nhận',
    tone: 'neutral',
    iconIntent: 'inbox',
  })
}
export function getDsrStatusLabel(status?: string | null): string {
  return getDsrStatusMeta(status).label
}

export function getConsentPurposeMeta(purpose?: string | null): GlossaryEntry {
  return lookupMeta(CONSENT_PURPOSE_META, purpose, {
    label: 'Đăng ký khuôn mặt lần đầu',
    tone: 'info',
    iconIntent: 'camera_add',
  })
}
export function getConsentPurposeLabel(purpose?: string | null): string {
  return getConsentPurposeMeta(purpose).label
}

export function getWithdrawalStatusMeta(status?: string | null): GlossaryEntry {
  return lookupMeta(WITHDRAWAL_STATUS_META, status, {
    label: 'Đang chờ xóa dữ liệu trong 7 ngày',
    tone: 'warning',
    iconIntent: 'hourglass',
  })
}
export function getWithdrawalStatusLabel(status?: string | null): string {
  return getWithdrawalStatusMeta(status).label
}

export function getCredentialResetTypeMeta(resetType?: string | null): GlossaryEntry {
  return lookupMeta(CREDENTIAL_RESET_TYPE_META, resetType, {
    label: 'Đặt lại thông tin đăng nhập',
    tone: 'info',
    iconIntent: 'mail_key',
  })
}
export function getCredentialResetTypeLabel(resetType?: string | null): string {
  return getCredentialResetTypeMeta(resetType).label
}

export function getNotificationEventTypeMeta(eventType?: string | null): GlossaryEntry {
  return lookupMeta(NOTIFICATION_EVENT_TYPE_META, eventType, {
    label: 'Thông báo hệ thống',
    tone: 'info',
    iconIntent: 'bell',
  })
}
export function getNotificationEventTypeLabel(eventType?: string | null): string {
  return getNotificationEventTypeMeta(eventType).label
}
