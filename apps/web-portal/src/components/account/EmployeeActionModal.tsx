/**
 * Hộp thoại Xác nhận Tác vụ Quản trị Tài khoản Nhân sự (UI-04, ADR-0007):
 * - Đặt lại mật khẩu / PIN (ResetCredentialsRequest: PASSWORD | PIN | BOTH)
 * - Chuyển trạng thái làm việc (UpdateEmploymentStatusRequest: ACTIVE | SUSPENDED | TERMINATED,
 *   kèm terminatedDate bắt buộc khi TERMINATED và reason)
 * - Rào chắn SoD: HR_MANAGER chỉ thao tác được với role === EMPLOYEE; chặn tự đình chỉ/nghỉ việc chính mình;
 *   cảnh báo LAST_ADMIN_CANNOT_BE_DEMOTED.
 */

import React, { useState } from 'react'
import { KeyRound, CheckCircle2, Ban, AlertCircle } from 'lucide-react'
import { Button, Input, Label, Modal, SearchableCombobox } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { formatLocalDateISO } from '@/utils/date'
import type { PendingConfirmAction } from '@/views/admin/hooks/useEmployeeManagement'
import type {
  CredentialResetType,
  EmploymentStatus,
  ResetCredentialsRequest,
  UpdateEmploymentStatusRequest,
} from '@/types'

interface EmployeeActionModalProps {
  pendingAction: PendingConfirmAction | null
  actionLoadingId: number | null
  actionError: string | null
  activeAdminCount: number
  onClose: () => void
  onConfirmReset: (request: ResetCredentialsRequest) => void
  onConfirmStatus: (request: UpdateEmploymentStatusRequest) => void
}

interface ActionModalInnerProps {
  pendingAction: PendingConfirmAction
  actionLoadingId: number | null
  actionError: string | null
  activeAdminCount: number
  onClose: () => void
  onConfirmReset: (request: ResetCredentialsRequest) => void
  onConfirmStatus: (request: UpdateEmploymentStatusRequest) => void
}

const ActionModalInner: React.FC<ActionModalInnerProps> = ({
  pendingAction,
  actionLoadingId,
  actionError,
  activeAdminCount,
  onClose,
  onConfirmReset,
  onConfirmStatus,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const { type, employee } = pendingAction

  const [resetType, setResetType] = useState<CredentialResetType>('PASSWORD')
  const [newPin, setNewPin] = useState('')

  const [targetStatus, setTargetStatus] = useState<'SUSPENDED' | 'TERMINATED'>('SUSPENDED')
  const [terminatedDate, setTerminatedDate] = useState(() => formatLocalDateISO())
  const [reason, setReason] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const isReset = type === 'RESET_CREDENTIALS'
  const isTerminated = employee.employmentStatus === 'TERMINATED'
  const isReactivate = employee.employmentStatus === 'SUSPENDED'

  const isSelf = currentUser?.id === employee.id
  const sodBlockedForHr = currentUser?.role === 'HR_MANAGER' && employee.role !== 'EMPLOYEE'
  const isLastActiveAdmin =
    !isReset &&
    !isReactivate &&
    employee.role === 'ADMIN' &&
    employee.employmentStatus === 'ACTIVE' &&
    activeAdminCount <= 1

  const isActionBlocked =
    sodBlockedForHr ||
    (!isReset && (isTerminated || isSelf || isLastActiveAdmin))

  const handleConfirmClick = () => {
    setLocalError(null)
    if (isActionBlocked) return

    if (isReset) {
      if ((resetType === 'PIN' || resetType === 'BOTH') && newPin.trim()) {
        if (!/^\d{6}$/.test(newPin.trim())) {
          setLocalError('Mã PIN mới phải gồm đúng 6 chữ số.')
          return
        }
      }
      onConfirmReset({
        resetType,
        ...((resetType === 'PIN' || resetType === 'BOTH') && newPin.trim()
          ? { newPin: newPin.trim() }
          : {}),
      })
      return
    }

    const nextStatus: EmploymentStatus = isReactivate ? 'ACTIVE' : targetStatus
    if (nextStatus === 'TERMINATED' && !terminatedDate.trim()) {
      setLocalError('Vui lòng chọn ngày nghỉ việc khi chuyển sang Đã nghỉ việc.')
      return
    }

    onConfirmStatus({
      employmentStatus: nextStatus,
      ...(nextStatus === 'TERMINATED' ? { terminatedDate: terminatedDate.trim() } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    })
  }

  const combinedError = localError || actionError

  return (
    <Modal
      isOpen
      onClose={onClose}
      dataTestId="confirm-action-modal"
      title={
        isReset
          ? 'Đặt lại mật khẩu / mã PIN'
          : isReactivate
            ? 'Kích hoạt lại tài khoản'
            : isTerminated
              ? 'Không thể kích hoạt lại'
              : 'Thay đổi trạng thái làm việc'
      }
      icon={
        isReset ? (
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <KeyRound size={20} strokeWidth={2} />
          </div>
        ) : isReactivate ? (
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle2 size={20} strokeWidth={2} />
          </div>
        ) : (
          <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <Ban size={20} strokeWidth={2} />
          </div>
        )
      }
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            type="button"
            variant="secondary"
            data-testid="btn-cancel-action"
            onClick={onClose}
            disabled={Boolean(actionLoadingId)}
          >
            Hủy
          </Button>
          <Button
            type="button"
            data-testid="btn-confirm-action"
            variant={isReset || isReactivate ? 'primary' : 'destructive'}
            disabled={isActionBlocked}
            isLoading={Boolean(actionLoadingId)}
            onClick={handleConfirmClick}
          >
            {isReset
              ? 'Xác nhận đặt lại'
              : isReactivate
                ? 'Kích hoạt lại'
                : 'Cập nhật trạng thái'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs text-slate-600">
        {sodBlockedForHr && (
          <div
            data-testid="sod-violation-guard"
            className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-medium flex items-start gap-2"
          >
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>
              Vi phạm nguyên tắc phân tách nhiệm vụ: Quản lý nhân sự chỉ được phép đặt lại thông tin đăng nhập hoặc đổi trạng thái cho tài khoản Nhân viên.
            </span>
          </div>
        )}

        {!isReset && isSelf && (
          <div
            data-testid="self-status-guard"
            className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-medium flex items-start gap-2"
          >
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>Không thể tự đình chỉ hoặc chấm dứt hợp đồng đối với chính tài khoản đang đăng nhập.</span>
          </div>
        )}

        {isLastActiveAdmin && (
          <div
            data-testid="last-admin-status-guard"
            className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg font-medium flex items-start gap-2"
          >
            <AlertCircle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <span>
              Tài khoản này là Quản trị viên Hệ thống đang hoạt động duy nhất, không thể hạ cấp hoặc ngừng kích hoạt.
            </span>
          </div>
        )}

        {combinedError && (
          <div
            role="alert"
            aria-live="assertive"
            className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-medium"
          >
            {combinedError}
          </div>
        )}

        {isReset ? (
          <div className="space-y-3">
            <p className="text-sm">
              Đặt lại thông tin xác thực cho{' '}
              <strong className="text-slate-900">{employee.fullName}</strong> (
              <span className="font-mono text-slate-800">{employee.employeeCode}</span>). Toàn bộ phiên đăng nhập hiện tại sẽ bị thu hồi.
            </p>

            <div className="space-y-1.5">
              <Label htmlFor="reset-type-select" className="text-xs font-semibold text-slate-700">
                Loại thông tin cần đặt lại
              </Label>
              <SearchableCombobox
                id="reset-type-select"
                data-testid="reset-type-select"
                value={resetType}
                onChange={(val) => setResetType(val as CredentialResetType)}
                options={[
                  { value: 'PASSWORD', label: 'Chỉ đặt lại mật khẩu' },
                  { value: 'PIN', label: 'Chỉ đặt lại mã PIN' },
                  { value: 'BOTH', label: 'Đặt lại cả mật khẩu và mã PIN' },
                ]}
                searchable={false}
                clearable={false}
                disabled={sodBlockedForHr || Boolean(actionLoadingId)}
              />
            </div>

            {(resetType === 'PASSWORD' || resetType === 'BOTH') && (
              <div
                data-testid="reset-password-email-notice"
                className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs leading-relaxed"
              >
                Hệ thống sẽ thu hồi mật khẩu hiện tại và tự động xếp hàng gửi liên kết đặt lại mật khẩu một lần (hiệu lực 15 phút) đến email công vụ{' '}
                <strong className="font-semibold">{employee.email}</strong>.
              </div>
            )}

            {(resetType === 'PIN' || resetType === 'BOTH') && (
              <Input
                id="reset-new-pin-input"
                data-testid="reset-new-pin-input"
                type="password"
                inputMode="numeric"
                label="Mã PIN mới (Tùy chọn — đúng 6 chữ số)"
                hint="Để trống nếu muốn xóa trắng mã PIN hiện tại của nhân sự."
                value={newPin}
                maxLength={6}
                disabled={sodBlockedForHr || Boolean(actionLoadingId)}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Để trống để xóa PIN hoặc nhập 6 chữ số"
              />
            )}
          </div>
        ) : isTerminated ? (
          <p className="text-sm text-rose-700">
            Tài khoản của <strong className="text-slate-900">{employee.fullName}</strong> đang ở trạng thái{' '}
            <span className="font-mono font-semibold">TERMINATED</span> và không thể kích hoạt lại.
          </p>
        ) : isReactivate ? (
          <div className="space-y-3">
            <p className="text-sm">
              Kích hoạt lại tài khoản đang tạm đình chỉ của{' '}
              <strong className="text-slate-900">{employee.fullName}</strong> (
              <span className="font-mono text-slate-800">{employee.employeeCode}</span>).
            </p>
            <Input
              id="status-reason-input"
              data-testid="status-reason-input"
              label="Lý do kích hoạt lại (Tùy chọn)"
              value={reason}
              maxLength={500}
              disabled={Boolean(actionLoadingId)}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ghi chú quyết định mở lại tài khoản..."
            />
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm">
              Cập nhật trạng thái làm việc cho{' '}
              <strong className="text-slate-900">{employee.fullName}</strong> (
              <span className="font-mono text-slate-800">{employee.employeeCode}</span>):
            </p>

            <div className="space-y-1.5">
              <Label
                htmlFor="deactivation-status-select"
                className="block text-xs font-semibold text-slate-700"
              >
                Trạng thái mục tiêu
              </Label>
              <SearchableCombobox
                id="deactivation-status-select"
                data-testid="deactivation-status-select"
                value={targetStatus}
                onChange={(val) => setTargetStatus(val as 'SUSPENDED' | 'TERMINATED')}
                options={[
                  { value: 'SUSPENDED', label: 'Tạm đình chỉ (SUSPENDED — có thể mở lại)' },
                  { value: 'TERMINATED', label: 'Nghỉ việc (TERMINATED — hủy mẫu sinh trắc sau 20 ngày)' },
                ]}
                searchable={false}
                clearable={false}
                disabled={isActionBlocked || Boolean(actionLoadingId)}
              />
            </div>

            {targetStatus === 'TERMINATED' && (
              <Input
                id="terminated-date-input"
                data-testid="terminated-date-input"
                type="date"
                label={
                  <>
                    Ngày nghỉ việc <span className="text-status-danger">*</span>
                  </>
                }
                value={terminatedDate}
                disabled={isActionBlocked || Boolean(actionLoadingId)}
                onChange={(e) => setTerminatedDate(e.target.value)}
              />
            )}

            <Input
              id="status-reason-input"
              data-testid="status-reason-input"
              label="Lý do thay đổi trạng thái (Tùy chọn)"
              value={reason}
              maxLength={500}
              disabled={isActionBlocked || Boolean(actionLoadingId)}
              onChange={(e) => setReason(e.target.value)}
              placeholder="VD: Hoàn tất thủ tục bàn giao nghỉ việc"
            />
          </div>
        )}
      </div>
    </Modal>
  )
}

export const EmployeeActionModal: React.FC<EmployeeActionModalProps> = ({
  pendingAction,
  actionLoadingId,
  actionError,
  activeAdminCount,
  onClose,
  onConfirmReset,
  onConfirmStatus,
}) => {
  if (!pendingAction) return null
  return (
    <ActionModalInner
      key={`${pendingAction.type}-${pendingAction.employee.id}`}
      pendingAction={pendingAction}
      actionLoadingId={actionLoadingId}
      actionError={actionError}
      activeAdminCount={activeAdminCount}
      onClose={onClose}
      onConfirmReset={onConfirmReset}
      onConfirmStatus={onConfirmStatus}
    />
  )
}
