import React from 'react'
import { Edit2, KeyRound, CheckCircle2, Ban, Shield } from 'lucide-react'
import { TableSkeleton, PaginationBar, EmptyState, Button } from '@/components/ui'
import { EmploymentAndBiometricStatusBadges } from './EmploymentAndBiometricStatusBadges'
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
      return <span className="badge-danger shrink-0">{label}</span>
    case 'HR_MANAGER':
      return <span className="badge-info shrink-0">{label}</span>
    case 'DPO':
      return <span className="badge-warning shrink-0">{label}</span>
    case 'EMPLOYEE':
    default:
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
          {label}
        </span>
      )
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

  return (
    <div className="card-surface overflow-hidden">
      <div className="overflow-x-auto">
        <table
          data-testid="employee-table"
          className="w-full text-left border-collapse text-sm"
        >
          <thead>
            <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th
                scope="col"
                className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
              >
                Mã NV
              </th>
              <th scope="col" className="py-3 px-4">
                Họ và tên
              </th>
              <th scope="col" className="py-3 px-4">
                Email
              </th>
              <th scope="col" className="py-3 px-4">
                Cơ sở / Phòng ban
              </th>
              <th scope="col" className="py-3 px-4">
                Vai trò
              </th>
              <th scope="col" className="py-3 px-4">
                Trạng thái &amp; Sinh trắc
              </th>
              <th
                scope="col"
                className="py-3 px-4 text-right md:sticky md:right-0 bg-slate-50/95 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-20"
              >
                Hành động
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isLoading ? (
              <TableSkeleton
                columns={7}
                rows={5}
                hasActionColumn
                ariaLabel="Đang tải danh sách nhân sự..."
              />
            ) : employees.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-0">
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
                </td>
              </tr>
            ) : (
              employees.map((emp) => {
                const isBusy = actionLoadingId === emp.id
                const isSelf = currentUserId === emp.id
                const sodRestrictedForHr = isHrActor && emp.role !== 'EMPLOYEE'
                const isTerminated = emp.employmentStatus === 'TERMINATED'
                const isSuspended = emp.employmentStatus === 'SUSPENDED'

                const primarySite = siteMap.get(emp.siteId)
                const deptName =
                  emp.departmentName ||
                  (emp.departmentId != null ? deptMap.get(emp.departmentId)?.departmentName : undefined) ||
                  emp.department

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

                return (
                  <tr
                    key={emp.id}
                    data-testid={`employee-row-${emp.id}`}
                    onClick={() => onRowClick?.(emp)}
                    className="table-row-hover group transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-text-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap tabular-nums">
                      {onRowClick ? (
                        <Button
                          type="button"
                          variant="link"
                          onClick={(e) => {
                            e.stopPropagation()
                            onRowClick(emp)
                          }}
                          aria-label={`Xem chi tiết hồ sơ ${emp.fullName} (${emp.employeeCode})`}
                          className="h-auto min-h-0 p-0 font-mono font-bold text-text-primary hover:text-brand-primary no-underline hover:underline"
                        >
                          {emp.employeeCode}
                        </Button>
                      ) : (
                        emp.employeeCode
                      )}
                    </td>

                    <td className="py-3 px-4 font-medium text-text-primary">
                      <span className="truncate max-w-[180px] block" title={emp.fullName}>
                        {emp.fullName}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-text-secondary">
                      <span className="truncate max-w-[190px] block" title={emp.email}>
                        {emp.email}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-text-secondary">
                      <div className="space-y-0.5 max-w-[200px]">
                        <div className="text-xs font-medium text-slate-800 truncate">
                          {primarySite ? `${primarySite.siteName} (${primarySite.siteCode})` : `Site #${emp.siteId}`}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {deptName || 'Chưa phân phòng'}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-4">{renderRoleBadge(emp.role)}</td>

                    <td className="py-3 px-4">
                      <EmploymentAndBiometricStatusBadges
                        employmentStatus={emp.employmentStatus}
                        biometricStatus={emp.biometricStatus}
                      />
                    </td>

                    <td className="py-3 px-4 text-right md:sticky md:right-0 bg-white group-hover:bg-slate-50 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-10 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title="Chỉnh sửa hồ sơ"
                          aria-label={`Sửa hồ sơ ${emp.fullName}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onEdit(emp)
                          }}
                          disabled={isBusy}
                          className="min-w-[44px] min-h-[44px] p-2.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                        >
                          <Edit2 size={16} strokeWidth={2} className="shrink-0" />
                        </Button>

                        {isAdminActor && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={
                              isSelf
                                ? 'Không thể tự đổi vai trò của chính mình'
                                : 'Thay đổi vai trò RBAC'
                            }
                            aria-label={`Đổi vai trò ${emp.fullName}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              onChangeRole(emp)
                            }}
                            disabled={isBusy || isSelf}
                            className="min-w-[44px] min-h-[44px] p-2.5 rounded-lg text-slate-500 hover:text-purple-600 hover:bg-purple-50 disabled:opacity-40"
                          >
                            <Shield size={16} strokeWidth={2} className="shrink-0" />
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title={
                            sodRestrictedForHr
                              ? 'Quản lý nhân sự chỉ được đặt lại mật khẩu/PIN cho tài khoản Nhân viên'
                              : 'Đặt lại mật khẩu / PIN'
                          }
                          aria-label={`Đặt lại thông tin đăng nhập cho ${emp.fullName}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            if (!resetDisabled) {
                              onResetCredentials(emp)
                            }
                          }}
                          disabled={resetDisabled}
                          className="min-w-[44px] min-h-[44px] p-2.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 disabled:opacity-40"
                        >
                          <KeyRound size={16} strokeWidth={2} className="shrink-0" />
                        </Button>

                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          title={toggleTitle}
                          aria-label={`${toggleTitle}: ${emp.fullName}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            if (!toggleDisabled) {
                              onToggleStatus(emp)
                            }
                          }}
                          disabled={toggleDisabled}
                          className={`min-w-[44px] min-h-[44px] p-2.5 rounded-lg disabled:opacity-40 ${
                            isSuspended
                              ? 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'
                              : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50'
                          }`}
                        >
                          {isSuspended ? (
                            <CheckCircle2 size={16} strokeWidth={2} className="shrink-0" />
                          ) : (
                            <Ban size={16} strokeWidth={2} className="shrink-0" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        page={page}
        pageSize={pageSize}
        totalElements={totalElements}
        totalPages={Math.ceil(totalElements / pageSize) || 1}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        pageSizeOptions={[10, 20, 50, 100]}
        itemLabel="nhân sự"
      />
    </div>
  )
}
