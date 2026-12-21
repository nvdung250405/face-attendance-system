import React, { useMemo } from 'react'
import { Label, SearchableCombobox } from '@/components/ui'
import type { EmployeeItem } from '@/types'

export interface SingleAssignSectionProps {
  employeeId: number
  onChangeEmployeeId: (employeeId: number) => void
  employees: EmployeeItem[]
  isLoadingEmployees?: boolean
}

export const SingleAssignSection: React.FC<SingleAssignSectionProps> = ({
  employeeId,
  onChangeEmployeeId,
  employees,
  isLoadingEmployees = false,
}) => {
  const employeeOptions = useMemo(
    () =>
      employees.map((emp) => ({
        value: String(emp.id),
        label: `${emp.fullName} (${emp.employeeCode}) - ${emp.departmentName || emp.department || 'Chưa phân ban'}`,
      })),
    [employees]
  )

  const placeholder = isLoadingEmployees
    ? 'Đang tải danh sách nhân sự...'
    : employees.length === 0
      ? 'Không có nhân sự khả dụng'
      : `-- Chọn nhân sự (${employees.length} nhân sự) --`

  return (
    <div className="space-y-1">
      <Label htmlFor="select-assign-employee" className="text-xs font-semibold text-text-secondary">
        Chọn nhân sự áp dụng <span className="text-status-danger">*</span>
      </Label>
      <SearchableCombobox
        id="select-assign-employee"
        data-testid="select-assign-employee"
        size="md"
        searchable={true}
        clearable={false}
        value={employeeId > 0 ? String(employeeId) : ''}
        onChange={(val) => onChangeEmployeeId(val ? Number(val) : 0)}
        options={employeeOptions}
        placeholder={placeholder}
        disabled={isLoadingEmployees || employees.length === 0}
      />
    </div>
  )
}
