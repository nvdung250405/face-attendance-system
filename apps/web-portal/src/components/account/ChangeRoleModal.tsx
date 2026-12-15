/**
 * Hộp thoại Thay đổi Vai trò RBAC Độc lập (ChangeRoleModal - UI-04, ADR-0007).
 * - Độc quyền ADMIN (PATCH /api/v1/admin/users/{id}/role).
 * - Chặn tự hạ cấp bản thân và chặn hạ cấp ADMIN ACTIVE cuối cùng (LAST_ADMIN_CANNOT_BE_DEMOTED).
 */

import React, { useState } from 'react'
import { AlertCircle, Shield } from 'lucide-react'
import { Button, Label, Modal, NativeSelect } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { getUserRoleLabel } from '@/constants/domainLabels'
import type { EmployeeItem, UserRole } from '@/types'

const ROLE_OPTIONS: Array<{ value: UserRole; label: string; description: string }> = [
  {
    value: 'EMPLOYEE',
    label: getUserRoleLabel('EMPLOYEE'),
    description: 'Truy cập không gian tự phục vụ cá nhân (chấm công, giải trình, sinh trắc học, DSR).',
  },
  {
    value: 'HR_MANAGER',
    label: getUserRoleLabel('HR_MANAGER'),
    description: 'Quản trị nhân sự, ca làm việc, ngày lễ/nghỉ phép, giải trình, kỳ công.',
  },
  {
    value: 'ADMIN',
    label: getUserRoleLabel('ADMIN'),
    description: 'Toàn quyền cấu hình hệ thống, cơ sở, trạm chấm công và phân quyền vai trò.',
  },
  {
    value: 'DPO',
    label: getUserRoleLabel('DPO'),
    description: 'Giám sát nhật ký tuân thủ và xử lý yêu cầu quyền chủ thể dữ liệu.',
  },
]

export interface ChangeRoleModalProps {
  isOpen: boolean
  employee: EmployeeItem | null
  activeAdminCount: number
  onClose: () => void
  onSuccess: (updated: EmployeeItem) => void
  onUpdateUserRole?: (id: number, role: UserRole) => Promise<EmployeeItem>
}

interface ChangeRoleInnerProps {
  employee: EmployeeItem
  activeAdminCount: number
  onClose: () => void
  onSuccess: (updated: EmployeeItem) => void
  onUpdateUserRole?: (id: number, role: UserRole) => Promise<EmployeeItem>
}

const ChangeRoleInner: React.FC<ChangeRoleInnerProps> = ({
  employee,
  activeAdminCount,
  onClose,
  onSuccess,
  onUpdateUserRole,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const [selectedRole, setSelectedRole] = useState<UserRole>(employee.role)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const isAdminActor = currentUser?.role === 'ADMIN'
  const isSelf = currentUser?.id === employee.id
  const isLastActiveAdmin =
    employee.role === 'ADMIN' &&
    employee.employmentStatus === 'ACTIVE' &&
    activeAdminCount <= 1
  const wouldDemoteLastAdmin = isLastActiveAdmin && selectedRole !== 'ADMIN'
  const wouldSelfDemote = isSelf && selectedRole !== employee.role

  const isSubmitDisabled =
    !isAdminActor ||
    selectedRole === employee.role ||
    wouldDemoteLastAdmin ||
    wouldSelfDemote

  const handleConfirm = async () => {
    if (isSubmitting || isSubmitDisabled) return
    setIsSubmitting(true)
    setErrorMessage(null)
    try {
      if (!onUpdateUserRole) {
        throw new Error('Không tìm thấy hàm xử lý cập nhật vai trò người dùng.')
      }
      const updated = await onUpdateUserRole(employee.id, selectedRole)
      onClose()
      onSuccess(updated)
    } catch (err: unknown) {
      const apiErr = err as { message?: string }
      setErrorMessage(apiErr.message || 'Không thể cập nhật vai trò người dùng.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const selectedMeta = ROLE_OPTIONS.find((item) => item.value === selectedRole)

  return (
    <div className="space-y-4 text-xs">
      {!isAdminActor && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Chỉ Quản trị viên mới có quyền thay đổi vai trò người dùng.</span>
        </div>
      )}

      {isSelf && (
        <div
          data-testid="change-role-self-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>Không thể tự thay đổi hoặc tự hạ cấp vai trò của chính tài khoản đang đăng nhập.</span>
        </div>
      )}

      {isLastActiveAdmin && (
        <div
          data-testid="change-role-last-admin-guard"
          className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Đây là tài khoản Quản trị viên đang hoạt động duy nhất. Hệ thống không cho phép hạ cấp tài khoản này.
          </span>
        </div>
      )}

      {errorMessage && (
        <div
          data-testid="change-role-error"
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
        <div className="text-slate-500">Nhân sự mục tiêu</div>
        <div className="text-sm font-bold text-slate-900">
          {employee.fullName}{' '}
          <span className="font-mono text-xs text-brand-primary">({employee.employeeCode})</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="change-role-select" className="block text-xs font-semibold text-slate-700">
          Vai trò mới <span className="text-status-danger">*</span>
        </Label>
        <NativeSelect
          id="change-role-select"
          data-testid="change-role-select"
          value={selectedRole}
          disabled={!isAdminActor || isSelf || isSubmitting}
          onChange={(e) => setSelectedRole(e.target.value as UserRole)}
        >
          {ROLE_OPTIONS.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              disabled={isLastActiveAdmin && opt.value !== 'ADMIN'}
            >
              {opt.label}
            </option>
          ))}
        </NativeSelect>
        {selectedMeta && <p className="text-slate-600 leading-relaxed">{selectedMeta.description}</p>}
      </div>

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-600">
        Sau khi đổi vai trò thành công, toàn bộ phiên đăng nhập hiện tại của nhân sự này sẽ bị thu hồi ngay lập tức.
      </div>

      <div className="pt-3 border-t border-border-subtle flex items-center justify-end gap-3">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={isSubmitting}
          data-testid="change-role-cancel-btn"
        >
          Hủy
        </Button>
        <Button
          type="button"
          variant="primary"
          onClick={() => void handleConfirm()}
          disabled={isSubmitDisabled}
          isLoading={isSubmitting}
          loadingText="Đang cập nhật..."
          data-testid="change-role-confirm-btn"
        >
          Lưu vai trò mới
        </Button>
      </div>
    </div>
  )
}

export const ChangeRoleModal: React.FC<ChangeRoleModalProps> = ({
  isOpen,
  employee,
  activeAdminCount,
  onClose,
  onSuccess,
  onUpdateUserRole,
}) => {
  return (
    <Modal
      isOpen={isOpen && Boolean(employee)}
      onClose={onClose}
      dataTestId="change-role-modal"
      title="Phân quyền vai trò"
      description="Thay đổi vai trò truy cập hệ thống (độc quyền Quản trị viên)"
      icon={
        <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
          <Shield size={20} />
        </div>
      }
    >
      {employee && (
        <ChangeRoleInner
          key={`${employee.id}-${employee.role}`}
          employee={employee}
          activeAdminCount={activeAdminCount}
          onClose={onClose}
          onSuccess={onSuccess}
          onUpdateUserRole={onUpdateUserRole}
        />
      )}
    </Modal>
  )
}
