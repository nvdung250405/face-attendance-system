/**
 * Custom hook quản lý trạng thái và tác vụ nghiệp vụ quản trị hồ sơ nhân sự
 * (UI-04, FR-05, FR-19, FR-22, ADR-0007).
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { useDebounce } from '@/hooks'
import { useAuthStore } from '@/store/authStore'
import { toast } from '@/components/ui'
import type {
  CreateEmployeeRequest,
  DepartmentItem,
  EmployeeImportTemplateFormat,
  EmployeeItem,
  EmployeeSearchCriteria,
  EmploymentStatus,
  ResetCredentialsRequest,
  SiteItem,
  UpdateEmployeeRequest,
  UpdateEmploymentStatusRequest,
  UserRole,
} from '@/types'
import { normalizeApiError } from '@/services/errorNormalizer'
import { getEmploymentStatusLabel, getUserRoleLabel } from '@/constants/domainLabels'
import type { BiometricFilterOption } from '@/components/account/EmployeeFilterToolbar'

export interface PendingConfirmAction {
  type: 'RESET_CREDENTIALS' | 'TOGGLE_STATUS'
  employee: EmployeeItem
}

const RESET_TYPE_LABELS: Record<string, string> = {
  PASSWORD: 'mật khẩu',
  PIN: 'mã PIN',
  BOTH: 'mật khẩu và mã PIN',
}

export const useEmployeeManagement = () => {
  const currentUser = useAuthStore((s) => s.user)

  // Danh sách & Phân trang
  const [employees, setEmployees] = useState<EmployeeItem[]>([])
  const [sites, setSites] = useState<SiteItem[]>([])
  const [departments, setDepartments] = useState<DepartmentItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [totalElements, setTotalElements] = useState(0)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)

  // Bộ lọc (debounce 350ms cho từ khóa)
  const [keyword, setKeyword] = useState('')
  const debouncedKeyword = useDebounce(keyword, 350)
  const [siteFilter, setSiteFilter] = useState('ALL')
  const [departmentFilter, setDepartmentFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmploymentStatus>('ALL')
  const [roleFilter, setRoleFilter] = useState<string>('ALL')
  const [biometricFilter, setBiometricFilter] = useState<BiometricFilterOption>('ALL')

  // Drawer Form State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create')
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeItem | null>(null)

  // Detail Drawer State
  const [detailEmployee, setDetailEmployee] = useState<EmployeeItem | null>(null)
  const [isDetailDrawerOpen, setIsDetailDrawerOpen] = useState(false)

  // Bulk Import & Change Role Modals
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false)
  const [roleChangeTarget, setRoleChangeTarget] = useState<EmployeeItem | null>(null)

  // Tác vụ Đặt lại mật khẩu/PIN & Đổi trạng thái
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingConfirmAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Tải danh mục Cơ sở (Sites) & Phòng ban (Departments) động
  useEffect(() => {
    let active = true
    Promise.all([siteDepartmentService.listSites(), siteDepartmentService.listDepartments()])
      .then(([siteList, deptList]) => {
        if (!active) return
        setSites(siteList)
        setDepartments(deptList)
      })
      .catch(() => {
        // Không chặn danh sách nhân sự nếu API tổ chức tạm lỗi
      })
    return () => {
      active = false
    }
  }, [])

  const loadEmployees = useCallback(async () => {
    const criteria: EmployeeSearchCriteria = {
      page,
      size: pageSize,
      search: debouncedKeyword.trim() || undefined,
      siteId: siteFilter !== 'ALL' ? Number(siteFilter) : undefined,
      departmentId: departmentFilter !== 'ALL' ? Number(departmentFilter) : undefined,
      employmentStatus: statusFilter !== 'ALL' ? statusFilter : undefined,
      biometricStatus: biometricFilter !== 'ALL' ? biometricFilter : undefined,
      role: roleFilter !== 'ALL' ? (roleFilter as UserRole) : undefined,
    }
    return adminEmployeeService.getEmployees(criteria)
  }, [
    page,
    pageSize,
    debouncedKeyword,
    siteFilter,
    departmentFilter,
    statusFilter,
    roleFilter,
    biometricFilter,
  ])

  // Tải danh sách nhân sự theo bộ lọc OpenAPI 1:1
  const fetchEmployees = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await loadEmployees()
      setEmployees(data.content || [])
      setTotalElements(data.totalElements || 0)
      setErrorMessage(null)
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setErrorMessage(apiErr.message || 'Không thể tải danh mục hồ sơ nhân sự.')
    } finally {
      setIsLoading(false)
    }
  }, [loadEmployees])

  useEffect(() => {
    let active = true
    loadEmployees()
      .then((data) => {
        if (!active) return
        setEmployees(data.content || [])
        setTotalElements(data.totalElements || 0)
        setErrorMessage(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        const apiErr = normalizeApiError(err)
        setErrorMessage(apiErr.message || 'Không thể tải danh mục hồ sơ nhân sự.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [loadEmployees])

  const [globalActiveAdminCount, setGlobalActiveAdminCount] = useState<number | null>(null)

  const pageActiveAdminCount = useMemo(() => {
    return employees.filter(
      (emp) => emp.role === 'ADMIN' && emp.employmentStatus === 'ACTIVE'
    ).length
  }, [employees])

  const activeAdminCount = globalActiveAdminCount ?? pageActiveAdminCount

  const hasActiveFilters = Boolean(
    keyword.trim() ||
      siteFilter !== 'ALL' ||
      departmentFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      roleFilter !== 'ALL' ||
      biometricFilter !== 'ALL'
  )

  const handleResetFilters = () => {
    setKeyword('')
    setSiteFilter('ALL')
    setDepartmentFilter('ALL')
    setStatusFilter('ALL')
    setRoleFilter('ALL')
    setBiometricFilter('ALL')
    setPage(0)
  }

  const handleOpenCreate = () => {
    setSelectedEmployee(null)
    setDrawerMode('create')
    setIsDrawerOpen(true)
  }

  const handleOpenEdit = (emp: EmployeeItem) => {
    setSelectedEmployee(emp)
    setDrawerMode('edit')
    setIsDrawerOpen(true)
  }

  const handleOpenDetail = useCallback((emp: EmployeeItem) => {
    setDetailEmployee(emp)
    setIsDetailDrawerOpen(true)
  }, [])

  const handleCloseDetail = useCallback(() => {
    setIsDetailDrawerOpen(false)
    setDetailEmployee(null)
  }, [])

  const handleEditFromDetail = useCallback((emp: EmployeeItem) => {
    setIsDetailDrawerOpen(false)
    setDetailEmployee(null)
    setSelectedEmployee(emp)
    setDrawerMode('edit')
    setIsDrawerOpen(true)
  }, [])

  const handleOpenChangeRole = useCallback(
    (emp: EmployeeItem) => {
      if (currentUser?.role !== 'ADMIN') {
        toast.error('Chỉ Quản trị viên mới có quyền phân quyền vai trò.')
        return
      }
      setIsDetailDrawerOpen(false)
      setRoleChangeTarget(emp)
      if (emp.role === 'ADMIN' && emp.employmentStatus === 'ACTIVE') {
        void adminEmployeeService
          .getEmployees({ role: 'ADMIN', employmentStatus: 'ACTIVE', page: 0, size: 1 })
          .then((res) => {
            if (typeof res?.totalElements === 'number') {
              setGlobalActiveAdminCount(res.totalElements)
            }
          })
          .catch(() => {
            // Giữ fallback hiện tại nếu truy vấn đếm tổng gặp lỗi tạm thời
          })
      }
    },
    [currentUser?.role]
  )

  const handleDrawerSuccess = (result: { employee: EmployeeItem }) => {
    toast.success(
      drawerMode === 'create'
        ? `Đã tạo hồ sơ nhân sự ${result.employee.fullName} (${result.employee.employeeCode}).`
        : `Đã cập nhật hồ sơ ${result.employee.fullName}.`
    )
    void fetchEmployees()
    if (currentUser && result.employee.id === currentUser.id) {
      useAuthStore.getState().updateUser({
        fullName: result.employee.fullName,
        email: result.employee.email,
        siteId: result.employee.siteId,
        allowedSiteIds: result.employee.allowedSiteIds,
        departmentId: result.employee.departmentId,
        departmentName: result.employee.departmentName,
      })
    }
  }

  const handleRoleChangeSuccess = (updated: EmployeeItem) => {
    toast.success(`Đã cập nhật vai trò của ${updated.fullName} thành ${getUserRoleLabel(updated.role)}.`)
    void fetchEmployees()
  }

  const handleCreateEmployee = useCallback(async (payload: CreateEmployeeRequest) => {
    try {
      return await adminEmployeeService.createEmployee(payload)
    } catch (err: unknown) {
      throw normalizeApiError(err)
    }
  }, [])

  const handleUpdateEmployee = useCallback(
    async (id: number, payload: UpdateEmployeeRequest) => {
      try {
        return await adminEmployeeService.updateEmployee(id, payload)
      } catch (err: unknown) {
        throw normalizeApiError(err)
      }
    },
    []
  )

  const handleDownloadImportTemplate = useCallback(
    async (format: EmployeeImportTemplateFormat) => {
      try {
        return await adminEmployeeService.downloadImportTemplate(format)
      } catch (err: unknown) {
        throw normalizeApiError(err)
      }
    },
    []
  )

  const handleBulkImportEmployees = useCallback(async (file: File) => {
    try {
      return await adminEmployeeService.bulkImportEmployees(file)
    } catch (err: unknown) {
      throw normalizeApiError(err)
    }
  }, [])

  const handleUpdateUserRole = useCallback(async (id: number, role: UserRole) => {
    try {
      return await adminEmployeeService.updateUserRole(id, role)
    } catch (err: unknown) {
      throw normalizeApiError(err)
    }
  }, [])

  // SoD Guard: HR_MANAGER chỉ được reset credentials cho EMPLOYEE
  const handleResetCredentials = (emp: EmployeeItem) => {
    if (currentUser?.role === 'HR_MANAGER' && emp.role !== 'EMPLOYEE') {
      toast.error(
        'Quản lý nhân sự chỉ được đặt lại thông tin đăng nhập cho tài khoản Nhân viên.'
      )
      return
    }
    setActionError(null)
    setPendingAction({ type: 'RESET_CREDENTIALS', employee: emp })
  }

  // SoD Guard: chặn tự đình chỉ/nghỉ việc chính mình và HR_MANAGER chỉ được đổi trạng thái EMPLOYEE
  const handleToggleStatus = (emp: EmployeeItem) => {
    if (currentUser?.id === emp.id) {
      toast.error('Không thể tự đình chỉ hoặc chấm dứt hợp đồng của chính tài khoản đang đăng nhập.')
      return
    }
    if (currentUser?.role === 'HR_MANAGER' && emp.role !== 'EMPLOYEE') {
      toast.error(
        'Quản lý nhân sự chỉ được đổi trạng thái làm việc cho tài khoản Nhân viên.'
      )
      return
    }
    setActionError(null)
    setPendingAction({ type: 'TOGGLE_STATUS', employee: emp })
    if (emp.role === 'ADMIN' && emp.employmentStatus === 'ACTIVE') {
      void adminEmployeeService
        .getEmployees({ role: 'ADMIN', employmentStatus: 'ACTIVE', page: 0, size: 1 })
        .then((res) => {
          if (typeof res?.totalElements === 'number') {
            setGlobalActiveAdminCount(res.totalElements)
          }
        })
        .catch(() => {
          // Giữ fallback hiện tại nếu truy vấn đếm tổng gặp lỗi tạm thời
        })
    }
  }

  const handleConfirmReset = async (request: ResetCredentialsRequest) => {
    if (!pendingAction || pendingAction.type !== 'RESET_CREDENTIALS') return
    const { employee } = pendingAction
    setActionLoadingId(employee.id)
    setActionError(null)
    try {
      const res = await adminEmployeeService.resetCredentials(employee.id, request)
      setPendingAction(null)
      const resetLabel = RESET_TYPE_LABELS[res.resetType] ?? 'thông tin đăng nhập'
      const revokedSuffix = res.sessionsRevoked ? ' và thu hồi toàn bộ phiên đăng nhập' : ''
      const emailNotice = res.passwordResetEmailQueued
        ? ' Hệ thống đã xếp hàng gửi email đặt lại mật khẩu nội bộ.'
        : ''
      toast.success(`Đã đặt lại ${resetLabel} cho ${employee.fullName}${revokedSuffix}.${emailNotice}`)
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setActionError(apiErr.message || 'Không thể đặt lại thông tin đăng nhập.')
    } finally {
      setActionLoadingId(null)
    }
  }

  const handleConfirmStatus = async (request: UpdateEmploymentStatusRequest) => {
    if (!pendingAction || pendingAction.type !== 'TOGGLE_STATUS') return
    const { employee } = pendingAction
    setActionLoadingId(employee.id)
    setActionError(null)
    try {
      const updated = await adminEmployeeService.updateEmployeeStatus(employee.id, request)
      setPendingAction(null)
      toast.success(
        `Đã cập nhật trạng thái của ${updated.fullName} thành ${getEmploymentStatusLabel(updated.employmentStatus)}.`
      )
      await fetchEmployees()
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setActionError(apiErr.message || 'Không thể cập nhật trạng thái làm việc.')
    } finally {
      setActionLoadingId(null)
    }
  }

  return {
    currentUser,
    employees,
    sites,
    departments,
    isLoading,
    errorMessage,
    totalElements,
    page,
    pageSize,
    setPageSize,
    setPage,
    keyword,
    setKeyword,
    siteFilter,
    setSiteFilter,
    departmentFilter,
    setDepartmentFilter,
    statusFilter,
    setStatusFilter,
    roleFilter,
    setRoleFilter,
    biometricFilter,
    setBiometricFilter,
    isDrawerOpen,
    setIsDrawerOpen,
    drawerMode,
    selectedEmployee,
    detailEmployee,
    isDetailDrawerOpen,
    isBulkImportOpen,
    setIsBulkImportOpen,
    roleChangeTarget,
    setRoleChangeTarget,
    actionLoadingId,
    pendingAction,
    setPendingAction,
    actionError,
    setActionError,
    activeAdminCount,
    hasActiveFilters,
    fetchEmployees,
    handleResetFilters,
    handleOpenCreate,
    handleOpenEdit,
    handleOpenDetail,
    handleCloseDetail,
    handleEditFromDetail,
    handleOpenChangeRole,
    handleDrawerSuccess,
    handleRoleChangeSuccess,
    handleCreateEmployee,
    handleUpdateEmployee,
    handleDownloadImportTemplate,
    handleBulkImportEmployees,
    handleUpdateUserRole,
    handleResetCredentials,
    handleToggleStatus,
    handleConfirmReset,
    handleConfirmStatus,
  }
}
