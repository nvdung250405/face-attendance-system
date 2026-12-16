/**
 * Khung Nhập liệu Drawer Hồ sơ Nhân sự (UI-04, FR-19, ADR-0007).
 * - Tạo mới (POST /api/v1/admin/employees): sử dụng CreateEmployeeRequest
 *   (employeeCode, fullName, email, siteId, allowedSiteIds, departmentId).
 *   Backend thiết lập password_hash = NULL và gửi email kích hoạt đặt mật khẩu (FR-23).
 *   Không gửi trường role theo nguyên tắc SoD (mặc định EMPLOYEE).
 * - Chỉnh sửa (PUT /api/v1/admin/employees/{id}): sử dụng UpdateEmployeeRequest
 *   (fullName, email, siteId, allowedSiteIds, departmentId).
 */

import React, { useEffect, useState, useMemo } from 'react'
import { AlertCircle, Sparkles } from 'lucide-react'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchableCombobox } from '@/components/ui'
import { SiteAssignmentMultiSelect } from './SiteAssignmentMultiSelect'
import { previewEmployeeCode } from '@/utils/codePreview'
import type {
  DepartmentItem,
  EmployeeItem,
  SiteItem,
  CreateEmployeeRequest,
  UpdateEmployeeRequest,
} from '@/types'

export interface EmployeeFormModalProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  initialData?: EmployeeItem | null
  sites: SiteItem[]
  departments: DepartmentItem[]
  onClose: () => void
  onForceClose?: () => void
  onSuccess: (result: { employee: EmployeeItem }) => void
  onCreateEmployee?: (payload: CreateEmployeeRequest) => Promise<EmployeeItem>
  onUpdateEmployee?: (id: number, payload: UpdateEmployeeRequest) => Promise<EmployeeItem>
}

export type EmployeeDrawerProps = EmployeeFormModalProps

interface DrawerFormProps {
  mode: 'create' | 'edit'
  initialData?: EmployeeItem | null
  sites: SiteItem[]
  departments: DepartmentItem[]
  onClose: () => void
  onForceClose?: () => void
  onSuccess: (result: { employee: EmployeeItem }) => void
  onCreateEmployee?: (payload: CreateEmployeeRequest) => Promise<EmployeeItem>
  onUpdateEmployee?: (id: number, payload: UpdateEmployeeRequest) => Promise<EmployeeItem>
  onDirtyChange: (dirty: boolean) => void
}

const DrawerForm: React.FC<DrawerFormProps> = ({
  mode,
  initialData,
  sites,
  departments,
  onClose,
  onForceClose,
  onSuccess,
  onCreateEmployee,
  onUpdateEmployee,
  onDirtyChange,
}) => {
  const defaultSiteId = useMemo<number | ''>(() => {
    if (initialData?.siteId) return initialData.siteId
    const firstActive = sites.find((s) => s.isActive) ?? sites[0]
    return firstActive ? firstActive.id : ''
  }, [initialData?.siteId, sites])

  const rawAllowedSiteIds = initialData?.allowedSiteIds
  const initialAllowedSiteIds = useMemo<number[]>(() => {
    if (rawAllowedSiteIds && rawAllowedSiteIds.length > 0) {
      return rawAllowedSiteIds
    }
    return defaultSiteId !== '' ? [defaultSiteId] : []
  }, [rawAllowedSiteIds, defaultSiteId])

  const employeeCode = initialData?.employeeCode ?? ''
  const [fullName, setFullName] = useState(initialData?.fullName ?? '')
  const [email, setEmail] = useState(initialData?.email ?? '')
  const [siteId, setSiteId] = useState<number | ''>(defaultSiteId)
  const [allowedSiteIds, setAllowedSiteIds] = useState<number[]>(initialAllowedSiteIds)
  const [departmentId, setDepartmentId] = useState<string>(
    initialData?.departmentId != null ? String(initialData.departmentId) : ''
  )

  const [isLoading, setIsLoading] = useState(false)
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const isAllowedSitesDirty = useMemo(() => {
    if (allowedSiteIds.length !== initialAllowedSiteIds.length) return true
    const sortedCurrent = [...allowedSiteIds].sort((a, b) => a - b)
    const sortedInitial = [...initialAllowedSiteIds].sort((a, b) => a - b)
    return sortedCurrent.some((id, idx) => id !== sortedInitial[idx])
  }, [allowedSiteIds, initialAllowedSiteIds])

  const isDirty =
    fullName !== (initialData?.fullName ?? '') ||
    email !== (initialData?.email ?? '') ||
    siteId !== defaultSiteId ||
    isAllowedSitesDirty ||
    departmentId !== (initialData?.departmentId != null ? String(initialData.departmentId) : '')

  const selectedDeptName = useMemo(() => {
    if (!departmentId) return ''
    return departments.find((d) => String(d.id) === departmentId)?.departmentName ?? ''
  }, [departments, departmentId])

  const previewCode = useMemo(() => previewEmployeeCode(selectedDeptName), [selectedDeptName])

  useEffect(() => {
    onDirtyChange(isDirty)
  }, [isDirty, onDirtyChange])

  const availableDepartments = useMemo(() => {
    return departments.filter((dept) => {
      if (!dept.isActive && String(dept.id) !== departmentId) return false
      if (dept.siteId == null || siteId === '') return true
      return dept.siteId === siteId || String(dept.id) === departmentId
    })
  }, [departments, siteId, departmentId])

  const handleSiteIdChange = (nextSiteId: number) => {
    setSiteId(nextSiteId)
    if (departmentId) {
      const currentDept = departments.find((d) => String(d.id) === departmentId)
      if (currentDept?.siteId != null && currentDept.siteId !== nextSiteId) {
        setDepartmentId('')
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading) return
    setGeneralError(null)
    setFieldErrors({})

    const errs: Record<string, string> = {}

    if (!fullName.trim()) {
      errs.fullName = 'Họ và tên không được để trống'
    } else if (fullName.trim().length > 128) {
      errs.fullName = 'Họ và tên tối đa 128 ký tự'
    }

    if (!email.trim()) {
      errs.email = 'Email không được để trống'
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Email không đúng định dạng'
    }

    if (siteId === '' || !Number.isFinite(Number(siteId))) {
      errs.siteId = 'Vui lòng chọn cơ sở chính cho nhân sự'
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs)
      return
    }

    const numericSiteId = Number(siteId)
    const normalizedAllowedSites = Array.from(new Set([numericSiteId, ...allowedSiteIds]))
    const normalizedDepartmentId = departmentId ? Number(departmentId) : null

    setIsLoading(true)
    try {
      if (mode === 'create') {
        if (!onCreateEmployee) {
          throw new Error('Không tìm thấy hàm xử lý tạo hồ sơ nhân sự.')
        }
        const payload: CreateEmployeeRequest = {
          fullName: fullName.trim(),
          email: email.trim(),
          siteId: numericSiteId,
          allowedSiteIds: normalizedAllowedSites,
          departmentId: normalizedDepartmentId,
        }
        const createdEmployee = await onCreateEmployee(payload)
        if (onForceClose) {
          onForceClose()
        } else {
          onClose()
        }
        onSuccess({ employee: createdEmployee })
        return
      }

      if (initialData) {
        if (!onUpdateEmployee) {
          throw new Error('Không tìm thấy hàm xử lý cập nhật hồ sơ nhân sự.')
        }
        const payload: UpdateEmployeeRequest = {
          fullName: fullName.trim(),
          email: email.trim(),
          siteId: numericSiteId,
          allowedSiteIds: normalizedAllowedSites,
          departmentId: normalizedDepartmentId,
        }
        const updated = await onUpdateEmployee(initialData.id, payload)
        if (onForceClose) {
          onForceClose()
        } else {
          onClose()
        }
        onSuccess({ employee: updated })
      }
    } catch (err: unknown) {
      const apiErr = err as { message?: string; fieldErrors?: Record<string, string> }
      if (apiErr.fieldErrors && Object.keys(apiErr.fieldErrors).length > 0) {
        setFieldErrors(apiErr.fieldErrors)
      }
      setGeneralError(apiErr.message || 'Có lỗi xảy ra khi lưu hồ sơ nhân sự.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      {generalError && (
        <div
          data-testid="employee-form-error"
          role="alert"
          className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2"
        >
          <AlertCircle size={16} className="text-rose-600 shrink-0 mt-0.5" />
          <span>{generalError}</span>
        </div>
      )}

      <form id="employee-form-modal" onSubmit={handleSubmit} className="space-y-4">
        {mode === 'edit' ? (
          <Input
            id="drawer-employee-code"
            data-testid="drawer-employee-code"
            type="text"
            label="Mã nhân viên"
            value={employeeCode}
            maxLength={32}
            disabled
            className="font-mono bg-slate-50 text-text-muted"
          />
        ) : (
          <div
            data-testid="employee-code-preview"
            className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-border-subtle"
          >
            <Sparkles aria-hidden="true" className="w-4 h-4 text-brand-primary shrink-0" />
            <span className="text-xs text-text-secondary">Mã nhân viên dự kiến:</span>
            <span className="text-xs font-mono font-bold text-brand-primary">{previewCode}</span>
          </div>
        )}

        <Input
          id="drawer-full-name"
          data-testid="drawer-full-name"
          type="text"
          label={
            <>
              Họ và tên <span className="text-status-danger">*</span>
            </>
          }
          error={fieldErrors.fullName}
          value={fullName}
          maxLength={128}
          onChange={(e) => setFullName(e.target.value)}
          disabled={isLoading}
          placeholder="VD: Nguyễn Văn A"
        />

        <Input
          id="drawer-email"
          data-testid="drawer-email"
          type="email"
          label={
            <>
              Email công vụ <span className="text-status-danger">*</span>
            </>
          }
          error={fieldErrors.email}
          value={email}
          maxLength={128}
          onChange={(e) => setEmail(e.target.value)}
          disabled={isLoading}
          placeholder="VD: a.nv@company.com"
        />

        <SiteAssignmentMultiSelect
          sites={sites}
          siteId={siteId}
          allowedSiteIds={allowedSiteIds}
          onChangeSiteId={handleSiteIdChange}
          onChangeAllowedSiteIds={setAllowedSiteIds}
          disabled={isLoading}
          error={fieldErrors.siteId}
        />

        <div className="space-y-1.5">
          <Label htmlFor="drawer-department" className="block text-xs font-semibold text-text-secondary">
            Phòng ban
          </Label>
          <SearchableCombobox
            id="drawer-department"
            data-testid="drawer-department"
            value={departmentId}
            onChange={(val) => setDepartmentId(val)}
            options={[
              { value: '', label: 'Chưa gán phòng ban' },
              ...availableDepartments.map((dept) => ({
                value: String(dept.id),
                label: `${dept.departmentName} (${dept.departmentCode})`,
              })),
            ]}
            placeholder="Chưa gán phòng ban"
            searchable={availableDepartments.length > 15}
            disabled={isLoading}
            hasError={Boolean(fieldErrors.departmentId)}
            aria-invalid={fieldErrors.departmentId ? 'true' : undefined}
            aria-describedby={fieldErrors.departmentId ? 'drawer-department-error' : undefined}
          />
          {fieldErrors.departmentId && (
            <p id="drawer-department-error" className="text-xs text-status-danger font-medium">
              {fieldErrors.departmentId}
            </p>
          )}
        </div>
      </form>

      <div className="pt-4 border-t border-border-subtle flex items-center justify-end gap-3">
        <Button
          type="button"
          variant="secondary"
          id="drawer-btn-cancel"
          data-testid="drawer-btn-cancel"
          onClick={onClose}
          disabled={isLoading}
          className="shrink-0"
        >
          Hủy
        </Button>
        <Button
          type="submit"
          form="employee-form-modal"
          id="drawer-btn-submit"
          data-testid="drawer-btn-submit"
          isLoading={isLoading}
          className="shrink-0"
        >
          {mode === 'create' ? 'Tạo nhân sự' : 'Cập nhật hồ sơ'}
        </Button>
      </div>
    </div>
  )
}

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  isOpen,
  mode,
  initialData,
  sites,
  departments,
  onClose,
  onSuccess,
  onCreateEmployee,
  onUpdateEmployee,
}) => {
  const [isDirty, setIsDirty] = useState(false)

  const handleForceClose = () => {
    setIsDirty(false)
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleForceClose}
      size="lg"
      isDirty={isDirty}
      dataTestId="employee-drawer"
      title={mode === 'create' ? 'Tạo mới hồ sơ nhân sự' : 'Chỉnh sửa hồ sơ nhân sự'}
      description={
        mode === 'create'
          ? 'Tài khoản tạo mới mặc định vai trò Nhân viên và nhận email kích hoạt mật khẩu'
          : `Mã NV: ${initialData?.employeeCode ?? ''}`
      }
    >
      <DrawerForm
        key={`${mode}-${initialData?.id ?? 'new'}`}
        mode={mode}
        initialData={initialData}
        sites={sites}
        departments={departments}
        onClose={handleForceClose}
        onForceClose={handleForceClose}
        onCreateEmployee={onCreateEmployee}
        onUpdateEmployee={onUpdateEmployee}
        onSuccess={(res) => {
          setIsDirty(false)
          onSuccess(res)
        }}
        onDirtyChange={setIsDirty}
      />
    </Modal>
  )
}

export const EmployeeDrawer = EmployeeFormModal
