/**
 * AdminHolidaysLeaveView: Quản lý Lịch Ngày lễ & Bản ghi Nghỉ phép [UI-08, FR-12].
 * Export cả named + default export để tương thích lazy import trong AppRoutes.tsx.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { Calendar, CalendarOff, Plus, RotateCw, AlertTriangle } from 'lucide-react'
import { Button, DestructiveConfirmDialog, FilterToolbar, toast } from '@/components/ui'
import { useUrlFilterState } from '@/hooks'
import {
  CancelLeaveModal,
  HolidayFormModal,
  HolidayTable,
  LeaveRecordFormModal,
  LeaveRecordTable,
} from '@/components/holidays'
import { holidayLeaveService } from '@/services/holidayLeaveService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { isDateInLockedPeriod, usePayrollPeriodStore } from '@/store/payrollPeriodStore'
import type { EmployeeItem, Holiday, LeaveRecord, SiteItem } from '@/types'

const HOLIDAYS_LEAVE_FILTER_DEFAULTS = {
  tab: 'holidays',
  page: '0',
}

export const AdminHolidaysLeaveView: React.FC = () => {
  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: HOLIDAYS_LEAVE_FILTER_DEFAULTS,
  })
  const activeTab: 'holidays' | 'leave' = urlState.tab === 'leave' ? 'leave' : 'holidays'
  const leavePage = Math.max(0, Number(urlState.page) || 0)

  const periods = usePayrollPeriodStore((s) => s.periods)
  const ensurePeriodsLoaded = usePayrollPeriodStore((s) => s.ensurePeriodsLoaded)

  const [sites, setSites] = useState<SiteItem[]>([])
  const [employees, setEmployees] = useState<EmployeeItem[]>([])
  const hasLoadedEmployeesRef = useRef(false)

  // Tab Ngày lễ
  const currentYear = new Date().getFullYear()
  const [holidayYear, setHolidayYear] = useState<number>(currentYear)
  const [holidaySiteId, setHolidaySiteId] = useState<string>('')
  const [holidays, setHolidays] = useState<Holiday[]>([])
  const [isLoadingHolidays, setIsLoadingHolidays] = useState(true)
  const [holidaysError, setHolidaysError] = useState<string | null>(null)
  const [isHolidayModalOpen, setIsHolidayModalOpen] = useState(false)
  const [editingHoliday, setEditingHoliday] = useState<Holiday | null>(null)
  const [holidayToDelete, setHolidayToDelete] = useState<Holiday | null>(null)
  const [deletingHolidayId, setDeletingHolidayId] = useState<number | null>(null)
  const [deleteHolidayError, setDeleteHolidayError] = useState<string | null>(null)

  // Tab Nghỉ phép
  const [leaveSiteId, setLeaveSiteId] = useState<string>('')
  const [leaveUserId, setLeaveUserId] = useState<string>('')
  const [leaveFromDate, setLeaveFromDate] = useState<string>('')
  const [leaveToDate, setLeaveToDate] = useState<string>('')
  const [leaveRecords, setLeaveRecords] = useState<LeaveRecord[]>([])
  const [leavePageSize, setLeavePageSize] = useState(20)
  const [leaveTotalElements, setLeaveTotalElements] = useState(0)
  const [leaveTotalPages, setLeaveTotalPages] = useState(1)
  const [isLoadingLeave, setIsLoadingLeave] = useState(false)
  const [leaveError, setLeaveError] = useState<string | null>(null)
  const [isLeaveFormOpen, setIsLeaveFormOpen] = useState(false)
  const [leaveToCancel, setLeaveToCancel] = useState<LeaveRecord | null>(null)

  const sitesMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites])
  const employeesMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees])

  useEffect(() => {
    void ensurePeriodsLoaded(holidayYear)
    void siteDepartmentService.listSites().then(setSites).catch(() => {})
  }, [holidayYear, ensurePeriodsLoaded])

  useEffect(() => {
    if (activeTab !== 'leave' || hasLoadedEmployeesRef.current) return
    hasLoadedEmployeesRef.current = true
    void adminEmployeeService
      .getAllEmployees()
      .then(setEmployees)
      .catch(() => {
        hasLoadedEmployeesRef.current = false
      })
  }, [activeTab])

  const loadHolidays = useCallback(async () => {
    try {
      setIsLoadingHolidays(true)
      setHolidaysError(null)
      const list = await holidayLeaveService.getHolidays({
        year: holidayYear,
        siteId: holidaySiteId ? Number(holidaySiteId) : undefined,
      })
      setHolidays(list)
    } catch (err) {
      setHolidaysError(normalizeApiError(err).message)
    } finally {
      setIsLoadingHolidays(false)
    }
  }, [holidayYear, holidaySiteId])

  const loadLeaveRecords = useCallback(async () => {
    try {
      setIsLoadingLeave(true)
      setLeaveError(null)
      const pageRes = await holidayLeaveService.getLeaveRecords({
        siteId: leaveSiteId ? Number(leaveSiteId) : undefined,
        userId: leaveUserId ? Number(leaveUserId) : undefined,
        fromDate: leaveFromDate || undefined,
        toDate: leaveToDate || undefined,
        page: leavePage,
        size: leavePageSize,
      })
      setLeaveRecords(pageRes.content || [])
      setLeaveTotalElements(pageRes.totalElements ?? 0)
      setLeaveTotalPages(Math.max(1, pageRes.totalPages ?? 1))
    } catch (err) {
      setLeaveError(normalizeApiError(err).message)
    } finally {
      setIsLoadingLeave(false)
    }
  }, [leaveSiteId, leaveUserId, leaveFromDate, leaveToDate, leavePage, leavePageSize])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadHolidays()
    })
    return () => {
      active = false
    }
  }, [loadHolidays])

  useEffect(() => {
    if (activeTab !== 'leave') return
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadLeaveRecords()
    })
    return () => {
      active = false
    }
  }, [activeTab, loadLeaveRecords])

  const confirmDeleteHoliday = async () => {
    if (!holidayToDelete) return
    if (isDateInLockedPeriod(holidayToDelete.holidayDate, periods)) {
      setDeleteHolidayError('Ngày lễ thuộc kỳ công đã CHỐT (LOCKED), không thể xóa.')
      return
    }
    try {
      setDeletingHolidayId(holidayToDelete.id)
      setDeleteHolidayError(null)
      await holidayLeaveService.deleteHoliday(holidayToDelete.id)
      toast.success(`Đã xóa ngày nghỉ lễ "${holidayToDelete.name}".`)
      setHolidayToDelete(null)
      await loadHolidays()
    } catch (err) {
      setDeleteHolidayError(normalizeApiError(err).message)
    } finally {
      setDeletingHolidayId(null)
    }
  }

  return (
    <div className="space-y-6" data-testid="admin-holidays-leave-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Ngày Lễ &amp; Nghỉ Phép</h1>
          <p className="page-subtitle">
            Quản lý lịch nghỉ lễ theo cơ sở và ghi nhận/hủy nghỉ phép tuân thủ No Self-Approval
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              if (activeTab === 'holidays') void loadHolidays()
              else void loadLeaveRecords()
            }}
            data-testid="refresh-holidays-leave-btn"
            leftIcon={<RotateCw className="w-4 h-4" />}
          >
            Làm mới
          </Button>

          {activeTab === 'holidays' ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                setEditingHoliday(null)
                setIsHolidayModalOpen(true)
              }}
              data-testid="open-create-holiday-btn"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Thêm ngày lễ
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => setIsLeaveFormOpen(true)}
              data-testid="open-create-leave-btn"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Ghi nhận nghỉ phép
            </Button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(val) => setFilterValues({ tab: val })}
        className="space-y-5"
      >
        <Tabs.List
          aria-label="Ngày lễ và nghỉ phép"
          className="border-b border-border-subtle flex items-center gap-6"
        >
          <Tabs.Trigger
            value="holidays"
            data-testid="tab-holidays-btn"
            className={`pb-3 text-xs font-bold transition-all flex items-center gap-2 border-b-2 cursor-pointer ${
              activeTab === 'holidays'
                ? 'text-indigo-600 border-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Ngày lễ</span>
            <span className="px-2 py-0.5 rounded-full text-2xs font-bold bg-slate-100 text-slate-600">
              {holidays.length}
            </span>
          </Tabs.Trigger>

          <Tabs.Trigger
            value="leave"
            data-testid="tab-leave-btn"
            className={`pb-3 text-xs font-bold transition-all flex items-center gap-2 border-b-2 cursor-pointer ${
              activeTab === 'leave'
                ? 'text-indigo-600 border-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <CalendarOff className="w-4 h-4" />
            <span>Nghỉ phép</span>
            <span className="px-2 py-0.5 rounded-full text-2xs font-bold bg-slate-100 text-slate-600">
              {leaveTotalElements}
            </span>
          </Tabs.Trigger>
        </Tabs.List>

        {/* Tab 1: Ngày lễ */}
        <Tabs.Content value="holidays" className="space-y-4 focus-visible:outline-hidden">
          <FilterToolbar className="flex-wrap gap-3">
            <FilterToolbar.Select
              value={String(holidayYear)}
              onChange={(val) => setHolidayYear(Number(val))}
              data-testid="holiday-year-select"
              aria-label="Lọc theo năm"
              options={[currentYear - 1, currentYear, currentYear + 1].map((y) => ({
                value: String(y),
                label: `Năm ${y}`,
              }))}
            />
            <FilterToolbar.Select
              value={holidaySiteId}
              onChange={setHolidaySiteId}
              placeholder="Tất cả cơ sở"
              data-testid="holiday-site-filter"
              aria-label="Lọc theo cơ sở"
              options={sites.map((s) => ({
                value: String(s.id),
                label: `${s.siteName} (${s.siteCode})`,
              }))}
            />
            <FilterToolbar.Reset
              visible={Boolean(holidaySiteId) || holidayYear !== currentYear}
              onClick={() => {
                setHolidayYear(currentYear)
                setHolidaySiteId('')
              }}
              label="Đặt lại"
            />
          </FilterToolbar>

          {holidaysError && (
            <div
              role="alert"
              data-testid="holidays-error-alert"
              className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{holidaysError}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadHolidays()}
              >
                Thử lại
              </Button>
            </div>
          )}

          <HolidayTable
            holidays={holidays}
            sitesMap={sitesMap}
            isLoading={isLoadingHolidays}
            deletingId={deletingHolidayId}
            onEdit={(h) => {
              setEditingHoliday(h)
              setIsHolidayModalOpen(true)
            }}
            onDelete={(h) => {
              setDeleteHolidayError(null)
              setHolidayToDelete(h)
            }}
            onCreateNew={() => {
              setEditingHoliday(null)
              setIsHolidayModalOpen(true)
            }}
          />
        </Tabs.Content>

        {/* Tab 2: Nghỉ phép */}
        <Tabs.Content value="leave" className="space-y-4 focus-visible:outline-hidden">
          <FilterToolbar className="flex-wrap gap-3">
            <FilterToolbar.Select
              value={leaveSiteId}
              onChange={(val) => {
                setLeaveSiteId(val)
                setFilterValues({ page: '0' })
              }}
              placeholder="Tất cả cơ sở"
              data-testid="leave-site-filter"
              aria-label="Lọc nghỉ phép theo cơ sở"
              options={sites.map((s) => ({
                value: String(s.id),
                label: `${s.siteName} (${s.siteCode})`,
              }))}
            />

            <FilterToolbar.Select
              value={leaveUserId}
              onChange={(val) => {
                setLeaveUserId(val)
                setFilterValues({ page: '0' })
              }}
              placeholder="Tất cả nhân sự"
              data-testid="leave-employee-filter"
              aria-label="Lọc theo nhân sự"
              options={employees.map((e) => ({
                value: String(e.id),
                label: `${e.employeeCode} — ${e.fullName}`,
              }))}
            />

            <FilterToolbar.DateRange
              from={leaveFromDate}
              to={leaveToDate}
              onFromChange={(val) => {
                setLeaveFromDate(val)
                setFilterValues({ page: '0' })
              }}
              onToChange={(val) => {
                setLeaveToDate(val)
                setFilterValues({ page: '0' })
              }}
              fromDataTestId="leave-from-date"
              toDataTestId="leave-to-date"
              label="Khoảng ngày:"
            />

            <FilterToolbar.Reset
              visible={Boolean(leaveSiteId || leaveUserId || leaveFromDate || leaveToDate)}
              onClick={() => {
                setLeaveSiteId('')
                setLeaveUserId('')
                setLeaveFromDate('')
                setLeaveToDate('')
                setFilterValues({ page: '0' })
              }}
              label="Đặt lại"
            />
          </FilterToolbar>

          {leaveError && (
            <div
              role="alert"
              data-testid="leave-error-alert"
              className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between"
            >
              <span className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{leaveError}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadLeaveRecords()}
              >
                Thử lại
              </Button>
            </div>
          )}

          <LeaveRecordTable
            records={leaveRecords}
            employeesMap={employeesMap}
            isLoading={isLoadingLeave}
            page={leavePage}
            pageSize={leavePageSize}
            totalElements={leaveTotalElements}
            totalPages={leaveTotalPages}
            onPageChange={(newPage) => setFilterValues({ page: String(newPage) })}
            onPageSizeChange={(newSize) => {
              setLeavePageSize(newSize)
              setFilterValues({ page: '0' })
            }}
            onCancelLeave={(rec) => setLeaveToCancel(rec)}
            onCreateNew={() => setIsLeaveFormOpen(true)}
          />
        </Tabs.Content>
      </Tabs.Root>

      <HolidayFormModal
        isOpen={isHolidayModalOpen}
        onClose={() => setIsHolidayModalOpen(false)}
        editingHoliday={editingHoliday}
        sites={sites}
        onCreateHoliday={async (payload) => {
          try {
            await holidayLeaveService.createHoliday(payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onUpdateHoliday={async (id, payload) => {
          try {
            await holidayLeaveService.updateHoliday(id, payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onSuccess={() => void loadHolidays()}
      />

      <DestructiveConfirmDialog
        isOpen={Boolean(holidayToDelete)}
        onClose={() => {
          setHolidayToDelete(null)
          setDeleteHolidayError(null)
        }}
        onConfirm={confirmDeleteHoliday}
        title="Xác nhận xóa ngày nghỉ lễ"
        description={
          holidayToDelete
            ? `Xóa ngày lễ "${holidayToDelete.name}" (${holidayToDelete.holidayDate}) khỏi lịch nghỉ của hệ thống.`
            : undefined
        }
        severity="danger"
        impactItems={[
          'Ngày này sẽ không còn được tính là ngày nghỉ lễ (HOLIDAY) cho các lượt chấm công liên quan.',
          'Thao tác bị chặn nếu ngày lễ thuộc kỳ công đã CHỐT (LOCKED).',
        ]}
        confirmLabel="Xóa ngày lễ"
        isLoading={Boolean(deletingHolidayId)}
        error={deleteHolidayError}
        dataTestId="delete-holiday-dialog"
      />

      <LeaveRecordFormModal
        isOpen={isLeaveFormOpen}
        onClose={() => setIsLeaveFormOpen(false)}
        employees={employees}
        onCreateLeaveRecord={async (payload) => {
          try {
            await holidayLeaveService.createLeaveRecord(payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onSuccess={() => void loadLeaveRecords()}
      />

      <CancelLeaveModal
        isOpen={Boolean(leaveToCancel)}
        onClose={() => setLeaveToCancel(null)}
        record={leaveToCancel}
        employee={leaveToCancel ? employeesMap.get(leaveToCancel.userId) : undefined}
        onCancelLeave={async (id, payload) => {
          try {
            await holidayLeaveService.cancelLeaveRecord(id, payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onSuccess={() => void loadLeaveRecords()}
      />
    </div>
  )
}

export default AdminHolidaysLeaveView
