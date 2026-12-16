import React, { useMemo } from 'react'
import { FilterToolbar, SearchableCombobox } from '@/components/ui'
import {
  getBiometricStatusLabel,
  getEmploymentStatusLabel,
  getUserRoleLabel,
} from '@/constants/domainLabels'
import type {
  BiometricStatus,
  DepartmentItem,
  EmploymentStatus,
  SiteItem,
} from '@/types'

export type BiometricFilterOption = 'ALL' | BiometricStatus

export interface EmployeeFilterToolbarProps {
  keyword: string
  onChangeKeyword: (value: string) => void
  onClearKeyword?: () => void
  siteFilter: string
  onChangeSiteFilter: (value: string) => void
  sites: SiteItem[]
  departmentFilter: string
  onChangeDepartmentFilter: (value: string) => void
  departments: DepartmentItem[]
  statusFilter: 'ALL' | EmploymentStatus
  onChangeStatusFilter: (value: 'ALL' | EmploymentStatus) => void
  roleFilter: string
  onChangeRoleFilter: (value: string) => void
  biometricFilter: BiometricFilterOption
  onChangeBiometricFilter: (value: BiometricFilterOption) => void
  hasActiveFilters: boolean
  onResetFilters: () => void
}

export const EmployeeFilterToolbar: React.FC<EmployeeFilterToolbarProps> = ({
  keyword,
  onChangeKeyword,
  siteFilter,
  onChangeSiteFilter,
  sites,
  departmentFilter,
  onChangeDepartmentFilter,
  departments,
  statusFilter,
  onChangeStatusFilter,
  roleFilter,
  onChangeRoleFilter,
  biometricFilter,
  onChangeBiometricFilter,
  hasActiveFilters,
  onResetFilters,
}) => {
  const siteOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Mọi cơ sở' },
      ...sites.map((site) => ({
        value: String(site.id),
        label: `${site.siteName} (${site.siteCode})`,
      })),
    ],
    [sites]
  )

  return (
    <FilterToolbar className="flex flex-wrap gap-3 items-stretch md:items-center">
      <FilterToolbar.Search
        id="search-input"
        data-testid="search-input"
        aria-label="Tìm kiếm nhân sự"
        value={keyword}
        maxLength={100}
        onChange={onChangeKeyword}
        placeholder="Tìm theo Mã NV, Họ tên, Email..."
        className="flex-1 min-w-[220px]"
      />

      <SearchableCombobox
        id="filter-site"
        data-testid="filter-site"
        aria-label="Lọc theo cơ sở"
        size="sm"
        searchable={sites.length > 15}
        value={siteFilter === 'ALL' ? '' : siteFilter}
        onChange={(val) => onChangeSiteFilter(val || 'ALL')}
        placeholder="Mọi cơ sở"
        className="w-full sm:w-48"
        options={siteOptions}
      />

      <FilterToolbar.Select
        id="filter-department"
        data-testid="filter-department"
        aria-label="Lọc theo phòng ban"
        value={departmentFilter}
        onChange={onChangeDepartmentFilter}
        className="w-full sm:w-48"
        options={[
          { value: 'ALL', label: 'Mọi phòng ban' },
          ...departments.map((dept) => ({
            value: String(dept.id),
            label: dept.departmentName,
          })),
        ]}
      />

      <FilterToolbar.Select
        id="filter-status"
        data-testid="filter-status"
        aria-label="Lọc theo trạng thái làm việc"
        value={statusFilter}
        onChange={(val) => onChangeStatusFilter(val as 'ALL' | EmploymentStatus)}
        className="w-full sm:w-44"
        options={[
          { value: 'ALL', label: 'Mọi trạng thái' },
          { value: 'ACTIVE', label: getEmploymentStatusLabel('ACTIVE') },
          { value: 'SUSPENDED', label: getEmploymentStatusLabel('SUSPENDED') },
          { value: 'TERMINATED', label: getEmploymentStatusLabel('TERMINATED') },
        ]}
      />

      <FilterToolbar.Select
        id="filter-role"
        data-testid="filter-role"
        aria-label="Lọc theo vai trò"
        value={roleFilter}
        onChange={onChangeRoleFilter}
        className="w-full sm:w-48"
        options={[
          { value: 'ALL', label: 'Mọi vai trò' },
          { value: 'EMPLOYEE', label: getUserRoleLabel('EMPLOYEE') },
          { value: 'HR_MANAGER', label: getUserRoleLabel('HR_MANAGER') },
          { value: 'ADMIN', label: getUserRoleLabel('ADMIN') },
          { value: 'DPO', label: getUserRoleLabel('DPO') },
        ]}
      />

      <FilterToolbar.Select
        id="filter-biometric-select"
        data-testid="filter-biometric-select"
        aria-label="Lọc theo trạng thái sinh trắc học"
        value={biometricFilter}
        onChange={(val) => onChangeBiometricFilter(val as BiometricFilterOption)}
        className="w-full sm:w-48"
        options={[
          { value: 'ALL', label: 'Mọi sinh trắc' },
          { value: 'NOT_CONSENTED', label: getBiometricStatusLabel('NOT_CONSENTED') },
          {
            value: 'CONSENTED_PENDING_ENROLL',
            label: getBiometricStatusLabel('CONSENTED_PENDING_ENROLL'),
          },
          { value: 'ENROLLED', label: getBiometricStatusLabel('ENROLLED') },
          { value: 'WITHDRAWN', label: getBiometricStatusLabel('WITHDRAWN') },
        ]}
      />

      <FilterToolbar.Reset
        visible={hasActiveFilters}
        onClick={onResetFilters}
        data-testid="employee-clear-filters-btn"
        className="sm:ml-auto"
      />
    </FilterToolbar>
  )
}
