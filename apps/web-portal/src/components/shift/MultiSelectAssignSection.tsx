import React, { useState, useMemo } from 'react'
import { Search } from 'lucide-react'
import { Button, Checkbox, Input, NativeSelect } from '@/components/ui'
import { useDebounce } from '@/hooks/useDebounce'
import type { EmployeeItem } from '@/types'

export interface MultiSelectAssignSectionProps {
  employees: EmployeeItem[]
  departments: string[]
  selectedEmployeeIds: number[]
  onToggleEmployee: (id: number) => void
  onSelectAll: (ids: number[]) => void
  onDeselectAll: () => void
}

export const MultiSelectAssignSection: React.FC<MultiSelectAssignSectionProps> = ({
  employees,
  departments,
  selectedEmployeeIds,
  onToggleEmployee,
  onSelectAll,
  onDeselectAll,
}) => {
  const [searchKeyword, setSearchKeyword] = useState<string>('')
  const debouncedSearch = useDebounce(searchKeyword, 350)
  const [deptFilter, setDeptFilter] = useState<string>('')

  const filteredMultiEmployees = useMemo(() => {
    return employees.filter((emp) => {
      if ((emp.employmentStatus ?? emp.status) === 'TERMINATED') return false
      if (deptFilter && (emp.departmentName ?? emp.department)?.trim() !== deptFilter) return false
      if (debouncedSearch.trim()) {
        const kw = debouncedSearch.trim().toLowerCase()
        const matchName = emp.fullName?.toLowerCase().includes(kw)
        const matchCode = emp.employeeCode?.toLowerCase().includes(kw)
        const matchEmail = emp.email?.toLowerCase().includes(kw)
        if (!matchName && !matchCode && !matchEmail) return false
      }
      return true
    })
  }, [employees, deptFilter, debouncedSearch])

  const handleSelectAllFiltered = () => {
    onSelectAll(filteredMultiEmployees.map((e) => e.id))
  }

  return (
    <div className="space-y-2.5 bg-slate-50/80 p-3.5 rounded-xl border border-slate-200">
      <div className="flex items-center justify-between">
        <label
          htmlFor="search-multi-employee-input"
          className="text-xs font-semibold text-text-secondary"
        >
          Danh sách nhân sự áp dụng <span className="text-status-danger">*</span>
        </label>
        <span
          data-testid="multi-selected-count"
          className="text-2xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200 shrink-0"
        >
          Đã chọn {selectedEmployeeIds.length} / {filteredMultiEmployees.length} nhân sự
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <Input
          id="search-multi-employee-input"
          type="text"
          inputSize="sm"
          maxLength={100}
          value={searchKeyword}
          onChange={(e) => setSearchKeyword(e.target.value)}
          placeholder="Tìm theo tên, mã NV..."
          data-testid="search-multi-employee-input"
          leftIcon={<Search className="w-3.5 h-3.5 text-slate-600" />}
          className="text-xs rounded-lg"
        />
        <NativeSelect
          aria-label="Lọc nhân sự theo phòng ban"
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          data-testid="filter-multi-dept-select"
          className="h-9 min-h-0 max-sm:min-h-[44px] px-3 py-1.5 text-xs rounded-lg cursor-pointer"
        >
          <option value="">-- Tất cả phòng ban --</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={handleSelectAllFiltered}
            data-testid="select-all-filtered-btn"
            className="h-auto min-h-0 p-0 text-2xs font-semibold text-indigo-600 hover:text-indigo-800 underline"
          >
            Chọn tất cả ({filteredMultiEmployees.length})
          </Button>
          <span className="text-slate-300">|</span>
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={onDeselectAll}
            data-testid="deselect-all-btn"
            className="h-auto min-h-0 p-0 text-2xs font-semibold text-slate-500 hover:text-slate-700 underline"
          >
            Bỏ chọn tất cả
          </Button>
        </div>
      </div>

      <div className="max-h-40 overflow-y-auto bg-white rounded-xl border border-border-subtle divide-y divide-slate-100 p-1">
        {filteredMultiEmployees.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600">
            Không tìm thấy nhân sự nào phù hợp
          </div>
        ) : (
          filteredMultiEmployees.map((emp) => {
            const isChecked = selectedEmployeeIds.includes(emp.id)
            return (
              <div
                key={emp.id}
                className={`px-3 py-1 rounded-lg text-xs transition-colors ${
                  isChecked ? 'bg-indigo-50/70 text-indigo-950 font-medium' : 'hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Checkbox
                  checked={isChecked}
                  onChange={() => onToggleEmployee(emp.id)}
                  data-testid={`checkbox-employee-${emp.id}`}
                  label={
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex-1 min-w-0">
                        <span
                          className="font-semibold truncate max-w-[200px] inline-block align-middle"
                          title={emp.fullName}
                        >
                          {emp.fullName}
                        </span>{' '}
                        <span className="text-slate-500 font-mono text-2xs">({emp.employeeCode})</span>
                      </div>
                      <span className="text-2xs text-slate-500 shrink-0 font-normal">
                        {emp.departmentName || emp.department || 'Chưa phân ban'}
                      </span>
                    </div>
                  }
                />
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
