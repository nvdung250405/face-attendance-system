import type { UserRole } from '@/types/auth'

export type NavGroup = 'admin' | 'self'

export interface RouteNavigationMeta {
  to: string
  navLabel: string
  breadcrumb: string
  pageTitle: string
  roles?: UserRole[]
  group?: NavGroup
  showInSidebar?: boolean
}

export const ALL_AUTHENTICATED_ROLES: UserRole[] = [
  'EMPLOYEE',
  'HR_MANAGER',
  'DPO',
  'ADMIN',
]

export const APP_TITLE_SUFFIX = 'Hệ thống Điểm danh Khuôn mặt'

export const ROUTE_NAVIGATION_META: RouteNavigationMeta[] = [
  // ── Public / Auth Routes ───────────────────────────────────────────────────
  {
    to: '/login',
    navLabel: 'Đăng nhập',
    breadcrumb: 'Đăng nhập',
    pageTitle: 'Đăng nhập Cổng Web',
    showInSidebar: false,
  },
  {
    to: '/forgot-password',
    navLabel: 'Quên mật khẩu',
    breadcrumb: 'Quên mật khẩu',
    pageTitle: 'Khôi phục mật khẩu',
    showInSidebar: false,
  },
  {
    to: '/reset-password',
    navLabel: 'Đặt lại mật khẩu',
    breadcrumb: 'Đặt lại mật khẩu',
    pageTitle: 'Đặt lại mật khẩu mới',
    showInSidebar: false,
  },
  {
    to: '/unauthorized',
    navLabel: 'Không có quyền truy cập',
    breadcrumb: 'Không có quyền truy cập',
    pageTitle: 'Không có quyền truy cập (403)',
    showInSidebar: false,
  },

  // ── Nhóm Quản trị / Tuân thủ ───────────────────────────────────────────────
  {
    to: '/admin/dashboard',
    navLabel: 'Bảng điều khiển Live',
    breadcrumb: 'Bảng điều khiển Live',
    pageTitle: 'Bảng điều khiển Live',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/attendance',
    navLabel: 'Chấm công & Báo cáo',
    breadcrumb: 'Chấm công & Báo cáo',
    pageTitle: 'Chấm công & Báo cáo',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/employees',
    navLabel: 'Hồ sơ nhân sự',
    breadcrumb: 'Hồ sơ nhân sự',
    pageTitle: 'Hồ sơ nhân sự',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/sites',
    navLabel: 'Quản lý cơ sở (Sites)',
    breadcrumb: 'Quản lý cơ sở (Sites)',
    pageTitle: 'Quản lý cơ sở (Sites)',
    roles: ['ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/departments',
    navLabel: 'Phòng ban',
    breadcrumb: 'Phòng ban',
    pageTitle: 'Phòng ban',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/shifts',
    navLabel: 'Ca & Phân ca',
    breadcrumb: 'Ca & Phân ca',
    pageTitle: 'Ca & Phân ca',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/holidays-leave',
    navLabel: 'Ngày lễ & Nghỉ phép',
    breadcrumb: 'Ngày lễ & Nghỉ phép',
    pageTitle: 'Ngày lễ & Nghỉ phép',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/excuse-requests',
    navLabel: 'Duyệt giải trình',
    breadcrumb: 'Duyệt giải trình',
    pageTitle: 'Duyệt giải trình',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/offline-sync-conflicts',
    navLabel: 'Lỗi đồng bộ ngoại tuyến (DLQ)',
    breadcrumb: 'Lỗi đồng bộ ngoại tuyến (DLQ)',
    pageTitle: 'Lỗi đồng bộ ngoại tuyến (DLQ)',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/payroll-periods',
    navLabel: 'Chốt kỳ công',
    breadcrumb: 'Chốt kỳ công',
    pageTitle: 'Chốt kỳ công',
    roles: ['HR_MANAGER', 'ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/kiosks',
    navLabel: 'Quản lý Kiosk',
    breadcrumb: 'Quản lý Kiosk',
    pageTitle: 'Quản lý Kiosk',
    roles: ['ADMIN'],
    group: 'admin',
    showInSidebar: true,
  },
  {
    to: '/admin/compliance',
    navLabel: 'Kiểm toán & Tuân thủ DPO',
    breadcrumb: 'Kiểm toán & Tuân thủ DPO',
    pageTitle: 'Kiểm toán & Tuân thủ DPO',
    roles: ['ADMIN', 'DPO'],
    group: 'admin',
    showInSidebar: true,
  },

  // ── Nhóm Tự phục vụ Cá nhân ────────────────────────────────────────────────
  {
    to: '/employee/dashboard',
    navLabel: 'Bảng công của tôi',
    breadcrumb: 'Bảng công của tôi',
    pageTitle: 'Bảng công của tôi',
    roles: ALL_AUTHENTICATED_ROLES,
    group: 'self',
    showInSidebar: true,
  },
  {
    to: '/employee/consent',
    navLabel: 'Sinh trắc học, OTP & Mã PIN',
    breadcrumb: 'Sinh trắc học, OTP & Mã PIN',
    pageTitle: 'Sinh trắc học, OTP & Mã PIN',
    roles: ALL_AUTHENTICATED_ROLES,
    group: 'self',
    showInSidebar: true,
  },
  {
    to: '/employee/excuse-requests',
    navLabel: 'Đơn giải trình của tôi',
    breadcrumb: 'Đơn giải trình của tôi',
    pageTitle: 'Đơn giải trình của tôi',
    roles: ALL_AUTHENTICATED_ROLES,
    group: 'self',
    showInSidebar: true,
  },
  {
    to: '/employee/data-requests',
    navLabel: 'Yêu cầu dữ liệu cá nhân (DSR)',
    breadcrumb: 'Yêu cầu dữ liệu cá nhân (DSR)',
    pageTitle: 'Yêu cầu dữ liệu cá nhân (DSR)',
    roles: ALL_AUTHENTICATED_ROLES,
    group: 'self',
    showInSidebar: true,
  },
]

export const BREADCRUMB_MAP: Record<string, string> = Object.fromEntries(
  ROUTE_NAVIGATION_META.map((item) => [item.to, item.breadcrumb])
)

export function getRouteMeta(pathname: string): RouteNavigationMeta | undefined {
  return ROUTE_NAVIGATION_META.find((item) => item.to === pathname)
}

export function getPageTitleForPath(pathname: string): string {
  const meta = getRouteMeta(pathname)
  const baseTitle = meta?.pageTitle ?? 'Không tìm thấy trang'
  return `${baseTitle} | ${APP_TITLE_SUFFIX}`
}
