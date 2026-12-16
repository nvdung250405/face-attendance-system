import React, { useMemo } from 'react'
import { List, CalendarDays, Search, X, RotateCcw } from 'lucide-react'
import { Button, Input, SearchableCombobox } from '@/components/ui'
import type { EmployeeItem, ShiftItem, SiteItem } from '@/types'

export interface ShiftAssignmentToolbarProps {
  assignmentViewMode: 'table' | 'weekly'
  onChangeViewMode: (mode: 'table' | 'weekly') => void
  searchEmployeeKeyword: string
  onChangeSearchKeyword: (val: string) => void
  filterUserId: string
  onChangeFilterUserId: (val: string) => void
  filterShiftId: string
  onChangeFilterShiftId: (val: string) => void
  filterSiteId: string
  onChangeFilterSiteId: (val: string) => void
  employees: EmployeeItem[]
  sites: SiteItem[]
  shifts: ShiftItem[]
  filteredCount: number
  totalCount: number
  onResetFilters?: () => void
}

export const ShiftAssignmentToolbar: React.FC<ShiftAssignmentToolbarProps> = ({
  assignmentViewMode,
  onChangeViewMode,
  searchEmployeeKeyword,
  onChangeSearchKeyword,
  filterUserId,
  onChangeFilterUserId,
  filterShiftId,
  onChangeFilterShiftId,
  filterSiteId,
  onChangeFilterSiteId,
  employees,
  sites,
  shifts,
  filteredCount,
  totalCount,
  onResetFilters,
}) => {
  const hasActiveFilters = Boolean(
    searchEmployeeKeyword || filterUserId || filterShiftId || filterSiteId
  )

  const siteOptions = useMemo(
    () =>
      sites.map((site) => ({
        value: String(site.id),
        label: site.siteCode ? `${site.siteName} (${site.siteCode})` : site.siteName,
      })),
    [sites]
  )

  const employeeOptions = useMemo(
    () =>
      employees.map((emp) => ({
        value: String(emp.id),
        label: `${emp.fullName} (${emp.employeeCode})`,
        description: emp.departmentName ?? undefined,
      })),
    [employees]
  )

  const shiftOptions = useMemo(
    () =>
      shifts.map((s) => ({
        value: String(s.id),
        label: `${s.shiftName || s.name} (${s.shiftCode})`,
      })),
    [shifts]
  )

  const handleReset = () => {
    if (onResetFilters) {
      onResetFilters()
    } else {
      onChangeSearchKeyword('')
      onChangeFilterUserId('')
      onChangeFilterShiftId('')
      onChangeFilterSiteId('')
    }
  }

  return (
    <div className="card-surface p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
        {/* Toggle Chế độ xem: Bảng vs Lịch tuần */}
        <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-border-subtle shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChangeViewMode('table')}
            data-testid="view-mode-table"
            className={`h-auto min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              assignmentViewMode === 'table'
                ? 'bg-white text-brand-primary shadow-2xs font-bold hover:bg-white hover:text-brand-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-transparent'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>Dạng bảng</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChangeViewMode('weekly')}
            data-testid="view-mode-weekly"
            className={`h-auto min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              assignmentViewMode === 'weekly'
                ? 'bg-white text-brand-primary shadow-2xs font-bold hover:bg-white hover:text-brand-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-transparent'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5 shrink-0" />
            <span>Lịch tuần</span>
          </Button>
        </div>

        {/* Tìm kiếm theo tên / mã nhân viên */}
        {assignmentViewMode === 'table' && (
          <div className="w-full sm:w-56">
            <Input
              type="text"
              inputSize="sm"
              maxLength={100}
              value={searchEmployeeKeyword}
              onChange={(e) => onChangeSearchKeyword(e.target.value)}
              data-testid="search-assigned-employee-input"
              aria-label="Tìm kiếm nhân viên theo mã hoặc họ tên"
              placeholder="Mã NV hoặc Họ tên..."
              leftIcon={<Search className="w-4 h-4 shrink-0" />}
              rightIcon={
                searchEmployeeKeyword ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    data-testid="search-assigned-employee-clear"
                    onClick={() => onChangeSearchKeyword('')}
                    className="h-auto w-auto min-h-0 p-0.5 text-slate-600 hover:text-slate-800 hover:bg-transparent"
                    title="Xóa tìm kiếm"
                    aria-label="Xóa tìm kiếm"
                  >
                    <X className="w-3.5 h-3.5 shrink-0" />
                  </Button>
                ) : undefined
              }
              className="text-xs rounded-lg shadow-2xs"
            />
          </div>
        )}

        {/* Lọc theo Nhân sự (userId - server-side) */}
        {assignmentViewMode === 'table' && (
          <div className="w-full sm:w-56">
            <SearchableCombobox
              id="filter-assigned-user-select"
              data-testid="filter-assigned-user-select"
              size="sm"
              searchable={true}
              value={filterUserId}
              onChange={onChangeFilterUserId}
              options={employeeOptions}
              placeholder="Tất cả nhân sự"
              aria-label="Lọc theo nhân sự"
            />
          </div>
        )}

        {/* Lọc theo Cơ sở (siteId) */}
        {assignmentViewMode === 'table' && (
          <div className="w-full sm:w-52">
            <SearchableCombobox
              id="filter-assigned-site-select"
              data-testid="filter-assigned-site-select"
              size="sm"
              searchable={sites.length > 15}
              value={filterSiteId}
              onChange={onChangeFilterSiteId}
              options={siteOptions}
              placeholder="Tất cả cơ sở"
              aria-label="Lọc theo cơ sở"
            />
          </div>
        )}

        {/* Lọc theo ca làm việc */}
        {assignmentViewMode === 'table' && (
          <div className="w-full sm:w-52">
            <SearchableCombobox
              id="filter-assigned-shift-select"
              data-testid="filter-assigned-shift-select"
              size="sm"
              searchable={shifts.length > 15}
              value={filterShiftId}
              onChange={onChangeFilterShiftId}
              options={shiftOptions}
              placeholder="Tất cả ca làm việc"
              aria-label="Lọc theo ca làm việc"
            />
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 self-end sm:self-auto">
        {assignmentViewMode === 'table' && hasActiveFilters && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleReset}
            data-testid="shift-assignment-reset-btn"
            leftIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
            className="h-9 text-xs font-semibold text-slate-700 hover:text-slate-900 border border-slate-200 shadow-2xs shrink-0 cursor-pointer"
          >
            Đặt lại
          </Button>
        )}

        {assignmentViewMode === 'table' && (
          <span className="text-xs text-text-secondary font-medium">
            Hiển thị <span className="font-semibold text-text-primary">{filteredCount}</span> /{' '}
            <span className="font-semibold text-text-primary">{totalCount}</span> lịch phân ca
          </span>
        )}
      </div>
    </div>
  )
}
