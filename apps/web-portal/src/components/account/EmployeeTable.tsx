import React from 'react'
import { Edit2, KeyRound, CheckCircle2, Ban, Shield } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  TableRowActions,
  type DataTableColumn,
  type RowActionItem,
} from '@/components/ui'
import {
  BiometricStatusBadge,
  EmploymentStatusBadge,
} from './EmploymentAndBiometricStatusBadges'
import { getUserRoleLabel } from '@/constants/domainLabels'
import type { DepartmentItem, EmployeeItem, SiteItem, UserRole } from '@/types'

interface EmployeeTableProps {
  employees: EmployeeItem[]
  sites: SiteItem[]
  departments: DepartmentItem[]
  currentUserId?: number
  currentUserRole?: UserRole
  isLoading: boolean
  actionLoadingId: number | null
  page: number
  pageSize: number
  totalElements: number
  hasActiveFilters?: boolean
  onResetFilters?: () => void
  onPageChange: (newPage: number) => void
  onPageSizeChange?: (newPageSize: number) => void
  onEdit: (emp: EmployeeItem) => void
  onChangeRole: (emp: EmployeeItem) => void
  onResetCredentials: (emp: EmployeeItem) => void
  onToggleStatus: (emp: EmployeeItem) => void
  onCreate?: () => void
  onRowClick?: (emp: EmployeeItem) => void
}

const renderRoleBadge = (role: UserRole) => {
  const label = getUserRoleLabel(role)
  switch (role) {
    case 'ADMIN':
      return <Badge variant="danger" className="shrink-0">{label}</Badge>
    case 'HR_MANAGER':
      return <Badge variant="info" className="shrink-0">{label}</Badge>
    case 'DPO':
      return <Badge variant="warning" className="shrink-0">{label}</Badge>
    case 'EMPLOYEE':
    default:
      return <Badge variant="default" className="shrink-0">{label}</Badge>
  }
}

export const EmployeeTable: React.FC<EmployeeTableProps> = ({
  employees,
  sites,
  departments,
  currentUserId,
  currentUserRole,
  isLoading,
  actionLoadingId,
  page,
  pageSize,
  totalElements,
  hasActiveFilters = false,
  onResetFilters,
  onPageChange,
  onPageSizeChange,
  onEdit,
  onChangeRole,
  onResetCredentials,
  onToggleStatus,
  onCreate,
  onRowClick,
}) => {
  const siteMap = new Map(sites.map((s) => [s.id, s]))
  const deptMap = new Map(departments.map((d) => [d.id, d]))
  const isAdminActor = currentUserRole === 'ADMIN'
  const isHrActor = currentUserRole === 'HR_MANAGER'

  const columns: DataTableColumn<EmployeeItem>[] = [
    {
      key: 'employee',
      header: 'Nhân sự',
      render: (emp) => (
        <EntityCell
          primary={emp.fullName}
          secondary={emp.employeeCode}
          onClick={onRowClick ? () => onRowClick(emp) : undefined}
          ariaLabel={`Xem chi tiết hồ sơ ${emp.fullName} (${emp.employeeCode})`}
          linkTestId={`employee-detail-link-${emp.id}`}
        />
      ),
    },
    {
      key: 'organization',
      header: 'Cơ sở / Phòng ban',
      render: (emp) => {
        const primarySite = siteMap.get(emp.siteId)
        const deptName =
          emp.departmentName ||
          (emp.departmentId != null ? deptMap.get(emp.departmentId)?.departmentName : undefined) ||
          emp.department
        return (
          <div className="space-y-0.5 max-w-[220px]">
            <div className="text-xs font-medium text-slate-800 truncate">
              {primarySite
                ? `${primarySite.siteName} (${primarySite.siteCode})`
                : emp.siteId != null
                  ? `Cơ sở #${emp.siteId}`
                  : 'Chưa gắn cơ sở'}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {deptName || 'Chưa phân phòng'}
            </div>
          </div>
        )
      },
    },
    {
      key: 'role',
      header: 'Vai trò',
      render: (emp) => renderRoleBadge(emp.role),
    },
    {
      key: 'employmentStatus',
      header: 'Trạng thái làm việc',
      render: (emp) => <EmploymentStatusBadge status={emp.employmentStatus} />,
    },
    {
      key: 'biometricStatus',
      header: 'Sinh trắc học',
      render: (emp) => <BiometricStatusBadge status={emp.biometricStatus} />,
    },
  ]

  const renderRowActions = (emp: EmployeeItem) => {
    const isBusy = actionLoadingId === emp.id
    const isSelf = currentUserId === emp.id
    const sodRestrictedForHr = isHrActor && emp.role !== 'EMPLOYEE'
    const isTerminated = emp.employmentStatus === 'TERMINATED'
    const isSuspended = emp.employmentStatus === 'SUSPENDED'

    const resetDisabled = isBusy || sodRestrictedForHr
    const toggleDisabled = isBusy || isTerminated || isSelf || sodRestrictedForHr

    const toggleTitle = isTerminated
      ? 'Đã nghỉ việc — không thể kích hoạt lại'
      : isSelf
        ? 'Không thể tự đình chỉ hoặc chấm dứt tài khoản của chính mình'
        : sodRestrictedForHr
          ? 'Quản lý nhân sự chỉ được đổi trạng thái cho tài khoản Nhân viên'
          : isSuspended
            ? 'Kích hoạt lại'
            : 'Đình chỉ / Nghỉ việc'

    const primaryActions: RowActionItem[] = [
      {
        key: 'edit',
        kind: 'icon',
        label: 'Chỉnh sửa hồ sơ',
        title: 'Chỉnh sửa hồ sơ',
        ariaLabel: `Sửa hồ sơ ${emp.fullName}`,
        icon: <Edit2 size={16} strokeWidth={2} className="shrink-0" />,
        disabled: isBusy,
        dataTestId: `employee-edit-btn-${emp.id}`,
        onClick: () => onEdit(emp),
      },
    ]

    const overflowActions: RowActionItem[] = [
      ...(isAdminActor
        ? [
            {
              key: 'change-role',
              kind: 'button' as const,
              label: 'Đổi vai trò',
              title: isSelf ? 'Không thể tự đổi vai trò của chính mình' : 'Thay đổi vai trò',
              ariaLabel: `Đổi vai trò ${emp.fullName}`,
              icon: <Shield size={15} strokeWidth={2} className="shrink-0" />,
              disabled: isBusy || isSelf,
              dataTestId: `employee-role-btn-${emp.id}`,
              onClick: () => onChangeRole(emp),
            },
          ]
        : []),
      {
        key: 'reset-credentials',
        kind: 'button',
        label: 'Đặt lại mật khẩu / PIN',
        title: sodRestrictedForHr
          ? 'Quản lý nhân sự chỉ được đặt lại mật khẩu/PIN cho tài khoản Nhân viên'
          : 'Đặt lại mật khẩu / PIN',
        ariaLabel: `Đặt lại thông tin đăng nhập cho ${emp.fullName}`,
        icon: <KeyRound size={15} strokeWidth={2} className="shrink-0" />,
        disabled: resetDisabled,
        dataTestId: `employee-reset-btn-${emp.id}`,
        onClick: () => {
          if (!resetDisabled) {
            onResetCredentials(emp)
          }
        },
      },
      {
        key: 'toggle-status',
        kind: 'button',
        label: isSuspended ? 'Kích hoạt lại' : 'Đổi trạng thái',
        title: toggleTitle,
        ariaLabel: `${toggleTitle}: ${emp.fullName}`,
        icon: isSuspended ? (
          <CheckCircle2 size={15} strokeWidth={2} className="shrink-0" />
        ) : (
          <Ban size={15} strokeWidth={2} className="shrink-0" />
        ),
        tone: isSuspended ? 'default' : 'danger',
        disabled: toggleDisabled,
        dataTestId: `employee-toggle-btn-${emp.id}`,
        onClick: () => {
          if (!toggleDisabled) {
            onToggleStatus(emp)
          }
        },
      },
    ]

    return (
      <TableRowActions
        primaryActions={primaryActions}
        overflowActions={overflowActions}
        overflowTriggerAriaLabel={`Thao tác khác cho ${emp.fullName}`}
        overflowTriggerTestId={`employee-actions-menu-${emp.id}`}
      />
    )
  }

  return (
    <DataTable
      tableTestId="employee-table"
      columns={columns}
      data={employees}
      rowKey={(emp) => emp.id}
      rowTestId={(emp) => `employee-row-${emp.id}`}
      onRowClick={onRowClick}
      isLoading={isLoading}
      skeletonRows={5}
      loadingLabel="Đang tải danh sách nhân sự..."
      renderRowActions={renderRowActions}
      emptyState={
        <EmptyState
          dataTestId="employee-empty-state"
          title="Không tìm thấy hồ sơ nhân sự nào"
          description={
            hasActiveFilters
              ? 'Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc.'
              : 'Chưa có hồ sơ nhân sự nào trên hệ thống.'
          }
          action={
            hasActiveFilters && onResetFilters ? (
              <Button type="button" variant="secondary" size="sm" onClick={onResetFilters}>
                Đặt lại bộ lọc
              </Button>
            ) : !hasActiveFilters && onCreate ? (
              <Button type="button" variant="primary" size="sm" onClick={onCreate}>
                Thêm nhân sự
              </Button>
            ) : undefined
          }
        />
      }
      pagination={{
        page,
        pageSize,
        totalElements,
        totalPages: Math.ceil(totalElements / pageSize) || 1,
        onPageChange,
        onPageSizeChange,
        pageSizeOptions: [10, 20, 50, 100],
        itemLabel: 'nhân sự',
      }}
    />
  )
}
