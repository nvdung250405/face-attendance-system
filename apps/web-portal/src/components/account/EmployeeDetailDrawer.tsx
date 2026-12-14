/**
 * EmployeeDetailDrawer: Ngăn Trượt Xem Chi Tiết Hồ Sơ Nhân Sự (UI-04, FR-19).
 * Hiển thị tách bạch employmentStatus, biometricStatus, siteId/allowedSiteIds,
 * departmentName, trạng thái khóa PIN và liên kết mở ChangeRoleModal (chỉ ADMIN).
 */

import React from 'react'
import {
  ScanFace,
  Lock,
  Building2,
  Shield,
  Edit3,
  ArrowRightLeft,
  Mail,
} from 'lucide-react'
import { DetailDrawer } from '@/components/ui/DetailDrawer'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/store/authStore'
import { formatDate, formatDateTime } from '@/utils/date'
import {
  BiometricStatusBadge,
  EmploymentStatusBadge,
} from './EmploymentAndBiometricStatusBadges'
import type { DepartmentItem, EmployeeItem, SiteItem, UserProfile, UserRole } from '@/types'

export interface EmployeeDetailDrawerProps {
  isOpen: boolean
  onClose: () => void
  employee: EmployeeItem | UserProfile | null
  sites?: SiteItem[]
  departments?: DepartmentItem[]
  onEdit?: (employee: EmployeeItem) => void
  onOpenChangeRole?: (employee: EmployeeItem) => void
}

const ROLE_LABELS: Record<UserRole, { label: string; badgeClass: string }> = {
  ADMIN: {
    label: 'Quản trị viên (ADMIN)',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  HR_MANAGER: {
    label: 'Quản lý Nhân sự (HR_MANAGER)',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  EMPLOYEE: {
    label: 'Nhân viên (EMPLOYEE)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  DPO: {
    label: 'Cán bộ Bảo vệ Dữ liệu (DPO)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
}

export const EmployeeDetailDrawer: React.FC<EmployeeDetailDrawerProps> = ({
  isOpen,
  onClose,
  employee,
  sites = [],
  departments = [],
  onEdit,
  onOpenChangeRole,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const isAdminActor = currentUser?.role === 'ADMIN'

  if (!employee) {
    return (
      <DetailDrawer
        isOpen={isOpen}
        onClose={onClose}
        title="Hồ sơ nhân sự"
        size="lg"
        data-testid="employee-detail-drawer"
      >
        <div className="py-12 text-center text-slate-600">
          Không có thông tin nhân sự được chọn.
        </div>
      </DetailDrawer>
    )
  }

  const siteMap = new Map(sites.map((s) => [s.id, s]))
  const deptMap = new Map(departments.map((d) => [d.id, d]))
  const primarySite = siteMap.get(employee.siteId)
  const deptName =
    employee.departmentName ||
    (employee.departmentId != null ? deptMap.get(employee.departmentId)?.departmentName : undefined) ||
    employee.department ||
    'Chưa phân phòng'

  const allowedSiteNames = (employee.allowedSiteIds ?? [employee.siteId]).map((id) => {
    const s = siteMap.get(id)
    return s ? `${s.siteName} (${s.siteCode})` : `Site #${id}`
  })

  const roleMeta = ROLE_LABELS[employee.role] || {
    label: employee.role,
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-200',
  }

  const pinLockedLabel = employee.pinLockedUntil
    ? formatDateTime(employee.pinLockedUntil)
    : null

  return (
    <DetailDrawer
      isOpen={isOpen}
      onClose={onClose}
      title={employee.fullName}
      description={`Mã nhân viên: ${employee.employeeCode} • ${deptName}`}
      size="lg"
      data-testid="employee-detail-drawer"
      badge={<EmploymentStatusBadge status={employee.employmentStatus} />}
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          {onEdit ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onEdit(employee as EmployeeItem)}
              data-testid="employee-detail-edit-btn"
              leftIcon={<Edit3 className="w-3.5 h-3.5" />}
              className="border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            >
              Chỉnh sửa hồ sơ
            </Button>
          ) : (
            <span />
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            data-testid="employee-detail-close-btn"
          >
            Đóng
          </Button>
        </div>
      }
    >
      <div className="space-y-5 text-left">
        {/* ── Khối 1: Thông tin nhân sự tổng quan ── */}
        <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-brand-primary/10 text-brand-primary flex items-center justify-center font-bold text-base border border-brand-primary/20 shrink-0">
              {employee.fullName
                .split(' ')
                .slice(-2)
                .map((n) => n[0])
                .join('')
                .toUpperCase()}
            </div>
            <div className="space-y-0.5 min-w-0 flex-1">
              <h3 className="text-sm font-bold text-slate-900 truncate">{employee.fullName}</h3>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                <Mail size={13} className="shrink-0 text-slate-600" />
                <span>{employee.email}</span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-500 text-2xs block">Mã nhân viên</span>
              <span className="font-mono font-semibold text-brand-primary">
                {employee.employeeCode}
              </span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Phòng ban</span>
              <span className="font-medium text-slate-800">{deptName}</span>
            </div>
            {employee.terminatedDate && (
              <div className="col-span-2">
                <span className="text-slate-500 text-2xs block">Ngày nghỉ việc</span>
                <span className="font-mono font-semibold text-rose-700">
                  {formatDate(employee.terminatedDate)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* ── Khối 2: Phạm vi Cơ sở (Sites) ── */}
        <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200 space-y-2.5">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>Phạm vi cơ sở chấm công</span>
          </h4>
          <div className="text-xs space-y-1">
            <div>
              <span className="text-slate-500">Cơ sở chính: </span>
              <span className="font-semibold text-slate-900">
                {primarySite
                  ? `${primarySite.siteName} (${primarySite.siteCode})`
                  : `Site #${employee.siteId}`}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Cơ sở được phép: </span>
              <span className="text-slate-800">{allowedSiteNames.join(', ')}</span>
            </div>
          </div>
        </div>

        {/* ── Khối 3: Sinh trắc học & Mã PIN ── */}
        <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <ScanFace className="w-3.5 h-3.5 text-indigo-600" />
            <span>Sinh trắc học &amp; Xác thực dự phòng</span>
          </h4>

          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">Trạng thái sinh trắc</span>
            <BiometricStatusBadge status={employee.biometricStatus} />
          </div>

          <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/80">
            <span className="text-slate-500 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-amber-600" />
              <span>Khóa mã PIN dự phòng</span>
            </span>
            <span className="font-medium text-slate-800">
              {pinLockedLabel ? `Mốc khóa tới ${pinLockedLabel}` : 'Bình thường'}
            </span>
          </div>
        </div>

        {/* ── Khối 4: Vai trò & Quyền hạn (ADMIN mới được mở ChangeRoleModal) ── */}
        <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-purple-600" />
              <span>Vai trò &amp; Quyền hạn</span>
            </h4>

            {isAdminActor && onOpenChangeRole && currentUser?.id !== employee.id && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="employee-role-switch-btn"
                onClick={() => onOpenChangeRole(employee as EmployeeItem)}
                className="h-auto max-sm:min-h-[44px] max-sm:min-w-[44px] p-0 text-xs font-semibold text-brand-primary hover:bg-transparent hover:text-brand-dark flex items-center gap-1"
              >
                <ArrowRightLeft size={13} />
                <span>Đổi vai trò</span>
              </Button>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">Vai trò hiện hành</span>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${roleMeta.badgeClass}`}
            >
              {roleMeta.label}
            </span>
          </div>
        </div>
      </div>
    </DetailDrawer>
  )
}
