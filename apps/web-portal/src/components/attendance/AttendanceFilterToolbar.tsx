/**
 * AttendanceFilterToolbar: Thanh công cụ lọc dữ liệu chấm công đa chiều [UI-03, FR-16].
 * Sử dụng Site & Department từ siteDepartmentService (loại bỏ danh sách phòng ban tĩnh).
 */

import React, { useMemo } from 'react'
import { FilterToolbar, SearchableCombobox } from '@/components/ui'
import { getAttendanceStatusLabel, getCaptureSourceLabel } from '@/constants/domainLabels'
import type {
  AttendanceLogStatus,
  CaptureSource,
  DepartmentItem,
  EmployeeItem,
  SiteItem,
} from '@/types'

export interface AttendanceFilterToolbarProps {
  siteId: number | ''
  departmentId: number | ''
  userId?: number | ''
  status: AttendanceLogStatus | ''
  captureSource: CaptureSource | ''
  fromDate: string
  toDate: string
  sites: SiteItem[]
  departments: DepartmentItem[]
  employees?: EmployeeItem[]
  hasActiveFilters: boolean
  onSiteIdChange: (value: number | '') => void
  onDepartmentIdChange: (value: number | '') => void
  onUserIdChange?: (value: number | '') => void
  onStatusChange: (value: AttendanceLogStatus | '') => void
  onCaptureSourceChange: (value: CaptureSource | '') => void
  onFromDateChange: (value: string) => void
  onToDateChange: (value: string) => void
  onResetFilters: () => void
}

export const AttendanceFilterToolbar: React.FC<AttendanceFilterToolbarProps> = React.memo(
  ({
    siteId,
    departmentId,
    userId = '',
    status,
    captureSource,
    fromDate,
    toDate,
    sites,
    departments,
    employees = [],
    hasActiveFilters,
    onSiteIdChange,
    onDepartmentIdChange,
    onUserIdChange,
    onStatusChange,
    onCaptureSourceChange,
    onFromDateChange,
    onToDateChange,
    onResetFilters,
  }) => {
    const filteredDepartments = useMemo(() => {
      if (siteId === '') return departments
      return departments.filter((d) => d.siteId == null || d.siteId === siteId)
    }, [departments, siteId])

    const siteOptions = useMemo(
      () =>
        sites.map((s) => ({
          value: String(s.id),
          label: `${s.siteName} (${s.siteCode})`,
        })),
      [sites]
    )

    const employeeOptions = useMemo(
      () =>
        employees.map((emp) => ({
          value: String(emp.id),
          label: `${emp.employeeCode} — ${emp.fullName}`,
          description: emp.departmentName ?? undefined,
        })),
      [employees]
    )

    return (
      <FilterToolbar className="flex-col !items-stretch space-y-3">
        {/* Hàng 1: Nhân sự, Cơ sở (Site), Phòng ban, Trạng thái, Nguồn thu thập */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 items-center">
          <SearchableCombobox
            id="filter-user-combobox"
            data-testid="filter-user-combobox"
            size="sm"
            searchable={true}
            value={userId === '' ? '' : String(userId)}
            onChange={(val) => onUserIdChange?.(val ? Number(val) : '')}
            options={employeeOptions}
            placeholder="Tất cả nhân sự"
            aria-label="Lọc theo nhân sự"
            className="w-full"
          />

          <SearchableCombobox
            id="filter-site-select"
            data-testid="filter-site-select"
            size="sm"
            searchable={sites.length > 15}
            value={siteId === '' ? '' : String(siteId)}
            onChange={(val) => onSiteIdChange(val ? Number(val) : '')}
            options={siteOptions}
            placeholder="Tất cả cơ sở"
            aria-label="Lọc theo cơ sở"
            className="w-full"
          />

          <FilterToolbar.Select
            value={departmentId === '' ? '' : String(departmentId)}
            onChange={(val) => onDepartmentIdChange(val ? Number(val) : '')}
            placeholder="Tất cả phòng ban"
            data-testid="filter-department-select"
            aria-label="Lọc theo phòng ban"
            className="w-full"
            options={filteredDepartments.map((dept) => ({
              value: String(dept.id),
              label: dept.departmentName,
            }))}
          />

          <FilterToolbar.Select
            value={status}
            onChange={(val) => onStatusChange(val as AttendanceLogStatus | '')}
            placeholder="Tất cả trạng thái"
            data-testid="filter-status-select"
            aria-label="Lọc theo trạng thái điểm danh"
            className="w-full"
            options={[
              { value: 'ON_TIME', label: getAttendanceStatusLabel('ON_TIME') },
              { value: 'LATE', label: getAttendanceStatusLabel('LATE') },
              { value: 'EARLY_LEAVE', label: getAttendanceStatusLabel('EARLY_LEAVE') },
              { value: 'OVERTIME', label: getAttendanceStatusLabel('OVERTIME') },
              { value: 'INCOMPLETE', label: getAttendanceStatusLabel('INCOMPLETE') },
              { value: 'ANOMALOUS', label: getAttendanceStatusLabel('ANOMALOUS') },
            ]}
          />

          <FilterToolbar.Select
            value={captureSource}
            onChange={(val) => onCaptureSourceChange(val as CaptureSource | '')}
            placeholder="Tất cả nguồn chấm"
            data-testid="filter-method-select"
            aria-label="Lọc theo nguồn chấm công"
            className="w-full"
            options={[
              { value: 'KIOSK_FACE', label: getCaptureSourceLabel('KIOSK_FACE') },
              { value: 'KIOSK_PIN', label: getCaptureSourceLabel('KIOSK_PIN') },
              { value: 'EXCUSE_APPROVED', label: getCaptureSourceLabel('EXCUSE_APPROVED') },
              { value: 'HR_MANUAL', label: getCaptureSourceLabel('HR_MANUAL') },
            ]}
          />
        </div>

        {/* Hàng 2: Khoảng ngày & Nút Xóa lọc */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
          <FilterToolbar.DateRange
            from={fromDate}
            to={toDate}
            onFromChange={onFromDateChange}
            onToChange={onToDateChange}
            fromDataTestId="filter-from-date"
            toDataTestId="filter-to-date"
            label="Khoảng ngày:"
          />

          <FilterToolbar.Reset
            visible={hasActiveFilters}
            onClick={onResetFilters}
            data-testid="reset-filters-btn"
            label="Đặt lại"
          />
        </div>
      </FilterToolbar>
    )
  }
)

AttendanceFilterToolbar.displayName = 'AttendanceFilterToolbar'
