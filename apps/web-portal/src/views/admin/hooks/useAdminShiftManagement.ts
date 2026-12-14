/**
 * Custom hook quản lý toàn bộ trạng thái nghiệp vụ ca kíp và phân ca nhân sự [UI-07, FR-11].
 * - Hỗ trợ workingDays: Weekday[] & maxPairingWindowHours.
 * - Dùng PUT /api/v1/admin/shifts/{id} khi chỉnh sửa toàn phần, PATCH khi bật/tắt trạng thái.
 * - Hỗ trợ phân trang & lọc theo siteId trên GET /api/v1/admin/employee-shifts.
 * - Dùng EmployeeShiftAssignment[] từ assignShiftBatch.
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from '@/components/ui'
import { shiftAdminService } from '@/services/shiftAdminService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import { useDebounce } from '@/hooks/useDebounce'
import { previewShiftCode } from '@/utils/codePreview'
import { formatLocalDateISO } from '@/utils/date'
import type {
  AssignShiftRequest,
  CreateShiftRequest,
  EmployeeItem,
  EmployeeShiftAssignment,
  OverlapConflictInfo,
  ShiftItem,
  SiteItem,
  UpdateShiftRequest,
  Weekday,
} from '@/types'
import { normalizeApiError } from '@/services/errorNormalizer'

const DEFAULT_WORKING_DAYS: Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI']

export const useAdminShiftManagement = () => {
  const [activeTab, setActiveTab] = useState<'shifts' | 'assignments'>('shifts')
  const [assignmentViewMode, setAssignmentViewMode] = useState<'table' | 'weekly'>('table')

  const isAdjustmentLocked = usePayrollPeriodStore((state) => state.isAdjustmentLocked)
  const selectedPeriod = usePayrollPeriodStore((state) => state.selectedPeriod)

  // Danh mục cơ sở (Site)
  const [sites, setSites] = useState<SiteItem[]>([])

  // Danh mục ca
  const [shifts, setShifts] = useState<ShiftItem[]>([])
  const [activeOnlyFilter, setActiveOnlyFilter] = useState<boolean>(false)
  const [isLoadingShifts, setIsLoadingShifts] = useState<boolean>(true)
  const [togglingShiftId, setTogglingShiftId] = useState<number | null>(null)

  const shiftsMap = useMemo(() => {
    return new Map<number, ShiftItem>(shifts.map((s) => [s.id, s]))
  }, [shifts])

  // Danh sách phân ca (phân trang từ Backend)
  const [assignments, setAssignments] = useState<EmployeeShiftAssignment[]>([])
  const [assignmentPage, setAssignmentPage] = useState<number>(0)
  const [assignmentPageSize, setAssignmentPageSize] = useState<number>(20)
  const [assignmentTotalElements, setAssignmentTotalElements] = useState<number>(0)
  const [assignmentTotalPages, setAssignmentTotalPages] = useState<number>(1)
  const [isLoadingAssignments, setIsLoadingAssignments] = useState<boolean>(false)
  const [deletingAssignmentId, setDeletingAssignmentId] = useState<number | null>(null)
  const [editingAssignment, setEditingAssignment] = useState<EmployeeShiftAssignment | null>(null)
  const [updatingAssignmentId, setUpdatingAssignmentId] = useState<number | null>(null)
  const [editAssignmentError, setEditAssignmentError] = useState<string | null>(null)

  // Danh sách nhân sự phục vụ phân ca
  const [employees, setEmployees] = useState<EmployeeItem[]>([])
  const [isLoadingEmployees, setIsLoadingEmployees] = useState<boolean>(false)

  // Bộ lọc lịch phân ca
  const [searchEmployeeKeyword, setSearchEmployeeKeyword] = useState<string>('')
  const debouncedEmployeeKeyword = useDebounce(searchEmployeeKeyword, 350)
  const [filterUserId, setFilterUserId] = useState<string>('')
  const [filterShiftId, setFilterShiftId] = useState<string>('')
  const [filterSiteId, setFilterSiteId] = useState<string>('')

  // Trạng thái Drawer Ca làm việc (Tạo mới / Chỉnh sửa)
  const [isShiftDrawerOpen, setIsShiftDrawerOpen] = useState<boolean>(false)
  const [editingShift, setEditingShift] = useState<ShiftItem | null>(null)
  const [shiftFormData, setShiftFormData] = useState<CreateShiftRequest>({
    shiftCode: '',
    shiftName: '',
    startTime: '08:00',
    endTime: '17:30',
    workingDays: DEFAULT_WORKING_DAYS,
    gracePeriodMinutes: 15,
    maxPairingWindowHours: 16,
    isOvernight: false,
    isActive: true,
  })
  const [shiftFormError, setShiftFormError] = useState<string | null>(null)
  const [isSubmittingShift, setIsSubmittingShift] = useState<boolean>(false)

  // Trạng thái Drawer Phân ca nhân sự
  const [isAssignDrawerOpen, setIsAssignDrawerOpen] = useState<boolean>(false)
  const [assignFormData, setAssignFormData] = useState<AssignShiftRequest>({
    userId: 0,
    shiftId: 0,
    effectiveFrom: '',
    effectiveTo: '',
  })
  const [assignFormError, setAssignFormError] = useState<string | null>(null)
  const [overlapConflict, setOverlapConflict] = useState<OverlapConflictInfo | null>(null)
  const [isSubmittingAssign, setIsSubmittingAssign] = useState<boolean>(false)
  const [batchProgressText, setBatchProgressText] = useState<string | null>(null)
  const [shiftFieldErrors, setShiftFieldErrors] = useState<Record<string, string>>({})
  const [assignFieldErrors, setAssignFieldErrors] = useState<Record<string, string>>({})
  const [shiftsError, setShiftsError] = useState<string | null>(null)
  const [assignmentsError, setAssignmentsError] = useState<string | null>(null)

  const loadSites = useCallback(async () => {
    try {
      const list = await siteDepartmentService.listSites()
      setSites(list)
    } catch {
      // Không chặn UI chính nếu danh sách cơ sở lỗi nhẹ
    }
  }, [])

  const loadShifts = useCallback(async () => {
    try {
      setIsLoadingShifts(true)
      setShiftsError(null)
      const data = await shiftAdminService.getShifts(
        activeOnlyFilter ? { activeOnly: true } : undefined
      )
      setShifts(data || [])
    } catch (err) {
      const error = normalizeApiError(err)
      const msg = error.message || 'Không thể tải danh sách ca làm việc.'
      setShiftsError(msg)
    } finally {
      setIsLoadingShifts(false)
    }
  }, [activeOnlyFilter])

  const loadAssignments = useCallback(async () => {
    try {
      setIsLoadingAssignments(true)
      setAssignmentsError(null)
      const pageRes = await shiftAdminService.getEmployeeShifts({
        userId: filterUserId ? Number(filterUserId) : undefined,
        shiftId: filterShiftId ? Number(filterShiftId) : undefined,
        siteId: filterSiteId ? Number(filterSiteId) : undefined,
        page: assignmentViewMode === 'weekly' ? 0 : assignmentPage,
        size: assignmentViewMode === 'weekly' ? 100 : assignmentPageSize,
      })
      setAssignments(pageRes.content || [])
      setAssignmentTotalElements(pageRes.totalElements ?? pageRes.content?.length ?? 0)
      setAssignmentTotalPages(Math.max(1, pageRes.totalPages ?? 1))
    } catch (err) {
      const error = normalizeApiError(err)
      const msg = error.message || 'Không thể tải lịch phân ca nhân sự.'
      setAssignmentsError(msg)
    } finally {
      setIsLoadingAssignments(false)
    }
  }, [filterUserId, filterShiftId, filterSiteId, assignmentPage, assignmentPageSize, assignmentViewMode])

  const loadEmployees = useCallback(async (): Promise<EmployeeItem[]> => {
    try {
      setIsLoadingEmployees(true)
      const list = await adminEmployeeService.getAllEmployees()
      setEmployees(list)
      return list
    } catch {
      toast.warning('Không thể nạp danh sách nhân sự phục vụ phân ca. Vui lòng thử lại.')
      return []
    } finally {
      setIsLoadingEmployees(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) {
        void Promise.allSettled([loadSites(), loadEmployees()])
      }
    })
    return () => {
      active = false
    }
  }, [loadSites, loadEmployees])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadShifts()
    })
    return () => {
      active = false
    }
  }, [loadShifts])

  useEffect(() => {
    if (activeTab !== 'assignments') return
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadAssignments()
    })
    return () => {
      active = false
    }
  }, [activeTab, loadAssignments])

  // ── Thao tác Danh mục Ca ───────────────────────────────────────────────────

  const handleOpenCreateShiftDrawer = () => {
    setEditingShift(null)
    setShiftFormData({
      shiftCode: '',
      shiftName: '',
      startTime: '08:00',
      endTime: '17:30',
      workingDays: DEFAULT_WORKING_DAYS,
      gracePeriodMinutes: 15,
      maxPairingWindowHours: 16,
      isOvernight: false,
      isActive: true,
    })
    setShiftFormError(null)
    setShiftFieldErrors({})
    setIsShiftDrawerOpen(true)
  }

  const handleOpenEditShiftDrawer = (shift: ShiftItem) => {
    setEditingShift(shift)
    setShiftFormData({
      shiftCode: shift.shiftCode,
      shiftName: shift.shiftName || shift.name || '',
      startTime: shift.startTime,
      endTime: shift.endTime,
      workingDays:
        Array.isArray(shift.workingDays) && shift.workingDays.length > 0
          ? shift.workingDays
          : DEFAULT_WORKING_DAYS,
      gracePeriodMinutes: shift.gracePeriodMinutes,
      maxPairingWindowHours: shift.maxPairingWindowHours ?? 16,
      isOvernight: shift.isOvernight ?? false,
      isActive: shift.isActive,
    })
    setShiftFormError(null)
    setShiftFieldErrors({})
    setIsShiftDrawerOpen(true)
  }

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault()
    setShiftFormError(null)
    setShiftFieldErrors({})

    const trimmedName = shiftFormData.shiftName.trim()
    if (!trimmedName) {
      setShiftFormError('Tên ca làm việc không được để trống.')
      setShiftFieldErrors({ shiftName: 'Tên ca làm việc không được để trống.' })
      return
    }
    if (shiftFormData.startTime === shiftFormData.endTime) {
      setShiftFormError('Giờ kết thúc ca phải khác giờ bắt đầu ca.')
      setShiftFieldErrors({ endTime: 'Giờ kết thúc ca phải khác giờ bắt đầu ca.' })
      return
    }
    if (!shiftFormData.workingDays || shiftFormData.workingDays.length === 0) {
      setShiftFormError('Vui lòng chọn ít nhất 1 ngày làm việc trong tuần.')
      setShiftFieldErrors({ workingDays: 'Vui lòng chọn ít nhất 1 ngày làm việc.' })
      return
    }

    const pairingHours = Number(shiftFormData.maxPairingWindowHours ?? 16)
    if (Number.isNaN(pairingHours) || pairingHours < 8 || pairingHours > 20) {
      setShiftFormError('Cửa sổ ghép cặp công phải nằm trong khoảng 8 đến 20 giờ.')
      setShiftFieldErrors({ maxPairingWindowHours: 'Giá trị hợp lệ từ 8 đến 20 giờ.' })
      return
    }

    const resolvedCode = (
      shiftFormData.shiftCode?.trim() ||
      editingShift?.shiftCode ||
      previewShiftCode(trimmedName, shiftFormData.startTime, shiftFormData.endTime)
    ).toUpperCase()

    try {
      setIsSubmittingShift(true)
      if (editingShift) {
        const updateData: UpdateShiftRequest = {
          shiftCode: resolvedCode,
          shiftName: trimmedName,
          startTime: shiftFormData.startTime,
          endTime: shiftFormData.endTime,
          workingDays: shiftFormData.workingDays,
          gracePeriodMinutes: Number(shiftFormData.gracePeriodMinutes ?? 15),
          maxPairingWindowHours: pairingHours,
          isOvernight: shiftFormData.isOvernight ?? false,
          isActive: shiftFormData.isActive ?? true,
        }
        await shiftAdminService.replaceShift(editingShift.id, updateData)
        toast.success(`Đã cập nhật ca ${trimmedName} thành công!`)
      } else {
        const createData: CreateShiftRequest = {
          shiftCode: resolvedCode,
          shiftName: trimmedName,
          startTime: shiftFormData.startTime,
          endTime: shiftFormData.endTime,
          workingDays: shiftFormData.workingDays,
          gracePeriodMinutes: Number(shiftFormData.gracePeriodMinutes ?? 15),
          maxPairingWindowHours: pairingHours,
          isOvernight: shiftFormData.isOvernight ?? false,
          isActive: true,
        }
        await shiftAdminService.createShift(createData)
        toast.success('Đã tạo mới ca làm việc thành công!')
      }
      setIsShiftDrawerOpen(false)
      await loadShifts()
    } catch (err) {
      const error = normalizeApiError(err)
      setShiftFormError(error.message || 'Lưu ca làm việc thất bại.')
      if (error.fieldErrors) {
        setShiftFieldErrors(error.fieldErrors)
      }
    } finally {
      setIsSubmittingShift(false)
    }
  }

  const handleToggleShiftActive = async (shift: ShiftItem) => {
    try {
      setTogglingShiftId(shift.id)
      await shiftAdminService.patchShift(shift.id, { isActive: !shift.isActive })
      toast.success(
        `Đã ${!shift.isActive ? 'kích hoạt' : 'vô hiệu hóa'} ca ${shift.shiftName || shift.name || shift.shiftCode}.`
      )
      await loadShifts()
    } catch (err) {
      const error = normalizeApiError(err)
      toast.error(error.message || 'Không thể đổi trạng thái ca.')
    } finally {
      setTogglingShiftId(null)
    }
  }

  // ── Thao tác Phân ca & Kiểm tra Chồng lấn ──────────────────────────────────

  const handleOpenAssignDrawer = async () => {
    if (isAdjustmentLocked) {
      toast.warning('Kỳ công hiện tại đang bị khóa. Không thể thực hiện phân ca mới.')
      return
    }
    let currentEmployees = employees
    if (currentEmployees.length === 0) {
      currentEmployees = await loadEmployees()
    }
    const today = formatLocalDateISO(new Date())
    setAssignFormData({
      userId: currentEmployees[0]?.id || 0,
      shiftId: shifts[0]?.id || 0,
      effectiveFrom: today,
      effectiveTo: today,
    })
    setAssignFormError(null)
    setAssignFieldErrors({})
    setOverlapConflict(null)
    setIsAssignDrawerOpen(true)
  }

  const handleQuickAssign = (userId: number, dateStr: string) => {
    if (isAdjustmentLocked) {
      toast.warning('Kỳ công hiện tại đang bị khóa. Không thể thực hiện phân ca mới.')
      return
    }
    setAssignFormData({
      userId,
      shiftId: shifts[0]?.id || 0,
      effectiveFrom: dateStr,
      effectiveTo: dateStr,
    })
    setAssignFormError(null)
    setAssignFieldErrors({})
    setOverlapConflict(null)
    setIsAssignDrawerOpen(true)
  }

  const checkClientSideOverlap = (
    userId: number,
    startDateStr: string,
    endDateStr: string
  ): OverlapConflictInfo | null => {
    const existing = assignments.filter((a) => a.userId === userId || a.employeeId === userId)
    const newStart = new Date(startDateStr).getTime()
    const newEnd = endDateStr ? new Date(endDateStr).getTime() : Infinity

    for (const item of existing) {
      const startStr = item.effectiveFrom || item.effectiveStartDate || ''
      const endStr = item.effectiveTo ?? item.effectiveEndDate
      const curStart = new Date(startStr).getTime()
      const curEnd = endStr ? new Date(endStr).getTime() : Infinity

      if (newStart <= curEnd && newEnd >= curStart) {
        let suggestedStartFormatted: string | undefined
        let suggestedEndFormatted: string | undefined

        if (Number.isFinite(curEnd)) {
          const nextDay = new Date(curEnd + 24 * 60 * 60 * 1000)
          const durationDays = Number.isFinite(newEnd)
            ? Math.max(0, Math.round((newEnd - newStart) / (24 * 60 * 60 * 1000)))
            : 0
          const suggestedEnd = new Date(nextDay.getTime() + durationDays * 24 * 60 * 60 * 1000)

          suggestedStartFormatted = formatLocalDateISO(nextDay)
          suggestedEndFormatted = formatLocalDateISO(suggestedEnd)
        }

        const dateRangeText = endStr ? `${startStr} đến ${endStr}` : `từ ${startStr} (Vô thời hạn)`

        return {
          conflictingAssignmentId: item.id,
          suggestedStartDate: suggestedStartFormatted,
          suggestedEndDate: suggestedEndFormatted,
          message: `Lịch phân ca bị chồng lấn với ca ${item.shiftName || `#${item.shiftId}`} (${dateRangeText}).`,
        }
      }
    }
    return null
  }

  const handleSaveAssign = async (e: React.FormEvent) => {
    e.preventDefault()
    setAssignFormError(null)
    setAssignFieldErrors({})
    setOverlapConflict(null)

    if (!assignFormData.userId) {
      setAssignFormError('Vui lòng chọn nhân sự được phân ca.')
      setAssignFieldErrors({ userId: 'Vui lòng chọn nhân sự được phân ca.' })
      return
    }
    if (!assignFormData.shiftId) {
      setAssignFormError('Vui lòng chọn ca làm việc áp dụng.')
      setAssignFieldErrors({ shiftId: 'Vui lòng chọn ca làm việc áp dụng.' })
      return
    }
    if (!assignFormData.effectiveFrom) {
      setAssignFormError('Vui lòng nhập ngày bắt đầu hiệu lực.')
      setAssignFieldErrors({
        effectiveFrom: 'Vui lòng nhập ngày bắt đầu hiệu lực.',
      })
      return
    }
    if (assignFormData.effectiveTo && assignFormData.effectiveFrom > assignFormData.effectiveTo) {
      setAssignFormError('Ngày bắt đầu không được lớn hơn ngày kết thúc.')
      setAssignFieldErrors({ effectiveFrom: 'Ngày bắt đầu không được lớn hơn ngày kết thúc.' })
      return
    }

    const clientConflict = checkClientSideOverlap(
      assignFormData.userId,
      assignFormData.effectiveFrom,
      assignFormData.effectiveTo ?? ''
    )
    if (clientConflict) {
      setOverlapConflict(clientConflict)
      setAssignFormError(clientConflict.message || 'Lịch phân ca bị chồng lấn khoảng ngày.')
      return
    }

    try {
      setIsSubmittingAssign(true)
      await shiftAdminService.assignShift({
        ...assignFormData,
        effectiveTo: assignFormData.effectiveTo || null,
      })
      toast.success('Phân ca cho nhân sự thành công!')
      setIsAssignDrawerOpen(false)
      await loadAssignments()
    } catch (err) {
      const error = normalizeApiError(err)
      if (error.fieldErrors) {
        setAssignFieldErrors(error.fieldErrors)
      }
      if (error.statusCode === 409 || error.overlapConflict) {
        const conflict = error.overlapConflict || {
          message: error.message || 'Lịch phân ca bị chồng lấn thời gian.',
        }
        setOverlapConflict(conflict)
        setAssignFormError(conflict.message || 'Lịch phân ca bị chồng lấn khoảng ngày hiệu lực.')
      } else {
        setAssignFormError(error.message || 'Phân ca thất bại. Vui lòng thử lại.')
      }
    } finally {
      setIsSubmittingAssign(false)
    }
  }

  const handleBatchAssign = async (params: {
    mode: 'department' | 'multi' | 'single'
    userIds: number[]
    shiftId: number
    effectiveFrom: string
    effectiveTo: string
    departmentName?: string
  }) => {
    setAssignFormError(null)
    setAssignFieldErrors({})
    setOverlapConflict(null)

    if (params.userIds.length === 0) {
      setAssignFormError('Vui lòng chọn ít nhất 1 nhân sự để phân ca.')
      return
    }
    if (!params.shiftId) {
      setAssignFormError('Vui lòng chọn ca làm việc áp dụng.')
      setAssignFieldErrors({ shiftId: 'Vui lòng chọn ca làm việc áp dụng.' })
      return
    }
    if (!params.effectiveFrom) {
      setAssignFormError('Vui lòng nhập ngày bắt đầu hiệu lực.')
      return
    }
    if (params.effectiveTo && params.effectiveFrom > params.effectiveTo) {
      setAssignFormError('Ngày bắt đầu không được lớn hơn ngày kết thúc.')
      return
    }

    try {
      setIsSubmittingAssign(true)
      setBatchProgressText(`Đang xử lý phân ca hàng loạt cho ${params.userIds.length} nhân sự...`)

      const created = await shiftAdminService.assignShiftBatch({
        userIds: params.userIds,
        shiftId: params.shiftId,
        effectiveFrom: params.effectiveFrom,
        effectiveTo: params.effectiveTo || null,
      })

      toast.success(`Đã phân ca thành công cho ${created.length} nhân sự!`)
      setIsAssignDrawerOpen(false)
      await loadAssignments()
    } catch (err) {
      const error = normalizeApiError(err)
      if (error.statusCode === 409 || error.overlapConflict) {
        const conflict = error.overlapConflict || {
          message: error.message || 'Có nhân sự bị chồng lấn lịch phân ca.',
        }
        setOverlapConflict(conflict)
        setAssignFormError(conflict.message || error.message)
      } else {
        setAssignFormError(error.message || 'Phân ca hàng loạt thất bại.')
      }
      if (error.fieldErrors) {
        setAssignFieldErrors(error.fieldErrors)
      }
    } finally {
      setIsSubmittingAssign(false)
      setBatchProgressText(null)
    }
  }

  const handleApplySuggestedSlot = () => {
    if (overlapConflict?.suggestedStartDate && overlapConflict?.suggestedEndDate) {
      setAssignFormData((prev) => ({
        ...prev,
        effectiveFrom: overlapConflict.suggestedStartDate!,
        effectiveTo: overlapConflict.suggestedEndDate!,
      }))
      setOverlapConflict(null)
      setAssignFormError(null)
    }
  }

  const handleOpenEditAssignmentModal = (assignment: EmployeeShiftAssignment) => {
    if (isAdjustmentLocked) {
      toast.warning('Kỳ công hiện tại đang bị khóa. Không thể chỉnh sửa ngày kết thúc phân ca.')
      return
    }
    setEditAssignmentError(null)
    setEditingAssignment(assignment)
  }

  const handleCloseEditAssignmentModal = () => {
    setEditingAssignment(null)
    setEditAssignmentError(null)
  }

  const handleUpdateAssignmentEffectiveTo = async (
    assignmentId: number,
    effectiveTo: string | null
  ): Promise<boolean> => {
    if (isAdjustmentLocked) {
      setEditAssignmentError('Kỳ công hiện tại đang bị khóa. Không thể chỉnh sửa phân ca.')
      return false
    }

    const target =
      editingAssignment?.id === assignmentId
        ? editingAssignment
        : assignments.find((a) => a.id === assignmentId)
    const effectiveFrom = target?.effectiveFrom || target?.effectiveStartDate || ''
    if (effectiveTo !== null && effectiveFrom && effectiveTo < effectiveFrom) {
      setEditAssignmentError('Ngày kết thúc hiệu lực phải lớn hơn hoặc bằng ngày bắt đầu hiệu lực.')
      return false
    }

    try {
      setUpdatingAssignmentId(assignmentId)
      setEditAssignmentError(null)
      await shiftAdminService.updateEmployeeShift(assignmentId, { effectiveTo })
      toast.success('Đã cập nhật ngày kết thúc hiệu lực phân ca thành công!')
      setEditingAssignment(null)
      await loadAssignments()
      return true
    } catch (err) {
      const error = normalizeApiError(err)
      let msg = error.message || 'Cập nhật ngày kết thúc phân ca thất bại.'
      if (error.code === 'PERIOD_LOCKED') {
        msg = error.message || 'Kỳ công đã chốt, không thể chỉnh sửa phân ca.'
      } else if (error.code === 'SHIFT_OVERLAPPING' || error.statusCode === 409) {
        msg =
          error.overlapConflict?.message ||
          error.message ||
          'Ngày kết thúc mới gây chồng lấn với lịch phân ca khác.'
      }
      setEditAssignmentError(msg)
      return false
    } finally {
      setUpdatingAssignmentId(null)
    }
  }

  const [assignmentToDelete, setAssignmentToDelete] = useState<EmployeeShiftAssignment | null>(null)

  const handleRemoveAssignment = (assignment: EmployeeShiftAssignment) => {
    if (isAdjustmentLocked) {
      toast.warning('Kỳ công hiện tại đang bị khóa. Không thể gỡ bỏ phân ca.')
      return
    }
    setAssignmentToDelete(assignment)
  }

  const confirmRemoveAssignment = async () => {
    if (!assignmentToDelete) return
    const assignment = assignmentToDelete

    try {
      setDeletingAssignmentId(assignment.id)
      await shiftAdminService.removeShiftAssignment(assignment.id)
      setAssignmentToDelete(null)
      toast.success('Đã hủy phân ca thành công.')
      await loadAssignments()
    } catch (err) {
      const error = normalizeApiError(err)
      toast.error(error.message || 'Không thể hủy phân ca.')
    } finally {
      setDeletingAssignmentId(null)
    }
  }

  const filteredAssignments = useMemo(() => {
    const kw = debouncedEmployeeKeyword.trim().toLowerCase()
    if (!kw) return assignments
    return assignments.filter(
      (a) =>
        (a.fullName || '').toLowerCase().includes(kw) ||
        (a.employeeCode || '').toLowerCase().includes(kw)
    )
  }, [assignments, debouncedEmployeeKeyword])

  return {
    activeTab,
    setActiveTab,
    assignmentViewMode,
    setAssignmentViewMode,
    isAdjustmentLocked,
    selectedPeriod,
    sites,
    shifts,
    activeOnlyFilter,
    setActiveOnlyFilter,
    isLoadingShifts,
    shiftsError,
    togglingShiftId,
    shiftsMap,
    assignments,
    assignmentPage,
    setAssignmentPage,
    assignmentPageSize,
    setAssignmentPageSize,
    assignmentTotalElements,
    assignmentTotalPages,
    isLoadingAssignments,
    assignmentsError,
    deletingAssignmentId,
    editingAssignment,
    updatingAssignmentId,
    editAssignmentError,
    employees,
    isLoadingEmployees,
    searchEmployeeKeyword,
    setSearchEmployeeKeyword,
    filterUserId,
    setFilterUserId,
    filterShiftId,
    setFilterShiftId,
    filterSiteId,
    setFilterSiteId,
    isShiftDrawerOpen,
    setIsShiftDrawerOpen,
    editingShift,
    shiftFormData,
    setShiftFormData,
    shiftFormError,
    shiftFieldErrors,
    isSubmittingShift,
    isAssignDrawerOpen,
    setIsAssignDrawerOpen,
    assignFormData,
    setAssignFormData,
    assignFormError,
    assignFieldErrors,
    overlapConflict,
    isSubmittingAssign,
    batchProgressText,
    loadShifts,
    loadAssignments,
    loadEmployees,
    handleOpenCreateShiftDrawer,
    handleOpenEditShiftDrawer,
    handleSaveShift,
    handleToggleShiftActive,
    handleOpenAssignDrawer,
    handleQuickAssign,
    handleSaveAssign,
    handleBatchAssign,
    handleApplySuggestedSlot,
    handleOpenEditAssignmentModal,
    handleCloseEditAssignmentModal,
    handleUpdateAssignmentEffectiveTo,
    handleRemoveAssignment,
    assignmentToDelete,
    setAssignmentToDelete,
    confirmRemoveAssignment,
    filteredAssignments,
  }
}
