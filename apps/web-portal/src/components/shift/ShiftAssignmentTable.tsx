import React, { useState, useMemo } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import {
  DataTable,
  EmptyState,
  EntityCell,
  TableRowActions,
  type DataTableColumn,
  type RowActionItem,
} from '@/components/ui'
import { isOvernightShift } from '@/utils/date'
import type { EmployeeShiftAssignment, ShiftItem } from '@/types'

export interface ShiftAssignmentTableProps {
  filteredAssignments: EmployeeShiftAssignment[]
  shiftsMap: Map<number, ShiftItem>
  isLoadingAssignments: boolean
  isAdjustmentLocked: boolean
  deletingAssignmentId?: number | null
  updatingAssignmentId?: number | null
  onEditAssignment?: (assignment: EmployeeShiftAssignment) => void
  onRemoveAssignment: (assignment: EmployeeShiftAssignment) => void
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (newPage: number) => void
  onPageSizeChange?: (newPageSize: number) => void
}

export const ShiftAssignmentTable: React.FC<ShiftAssignmentTableProps> = ({
  filteredAssignments,
  shiftsMap,
  isLoadingAssignments,
  isAdjustmentLocked,
  deletingAssignmentId,
  updatingAssignmentId,
  onEditAssignment,
  onRemoveAssignment,
  page,
  pageSize,
  totalElements: serverTotalElements,
  totalPages: serverTotalPages,
  onPageChange,
  onPageSizeChange,
}) => {
  const [localPage, setLocalPage] = useState(0)
  const [localPageSize, setLocalPageSize] = useState(10)

  const currentPage = page !== undefined ? page : localPage
  const currentPageSize = pageSize !== undefined ? pageSize : localPageSize
  const handlePageChange = onPageChange || setLocalPage
  const handlePageSizeChange = onPageSizeChange || setLocalPageSize

  const totalElements = serverTotalElements ?? filteredAssignments.length
  const totalPages =
    serverTotalPages ?? Math.max(1, Math.ceil(totalElements / Math.max(1, currentPageSize)))
  const activePage = Math.min(Math.max(0, currentPage), Math.max(0, totalPages - 1))

  const displayedAssignments = useMemo(() => {
    if (page !== undefined) return filteredAssignments
    const start = activePage * currentPageSize
    return filteredAssignments.slice(start, start + currentPageSize)
  }, [filteredAssignments, page, activePage, currentPageSize])

  const columns = useMemo<DataTableColumn<EmployeeShiftAssignment>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự',
        render: (item) => (
          <EntityCell
            primary={item.fullName || `Nhân sự #${item.userId}`}
            secondary={item.employeeCode || `ID: ${item.userId}`}
          />
        ),
      },
      {
        key: 'shift',
        header: 'Ca áp dụng',
        render: (item) => {
          const matchedShift = shiftsMap.get(item.shiftId)
          const shiftName = item.shiftName || matchedShift?.shiftName || `Ca #${item.shiftId}`
          const shiftCode = item.shiftCode || matchedShift?.shiftCode
          return (
            <div className="text-xs">
              <span
                className="font-semibold text-text-secondary truncate max-w-[200px] inline-block align-middle"
                title={shiftName}
              >
                {shiftName}
              </span>
              {shiftCode && (
                <span className="ml-1 text-2xs font-mono text-indigo-600 font-bold shrink-0">
                  ({shiftCode})
                </span>
              )}
            </div>
          )
        },
      },
      {
        key: 'timeRange',
        header: 'Khung giờ',
        render: (item) => {
          const matchedShift = shiftsMap.get(item.shiftId)
          return (
            <div className="inline-flex items-center gap-1.5 flex-wrap text-text-secondary text-xs font-mono">
              <span>
                {matchedShift ? `${matchedShift.startTime} - ${matchedShift.endTime}` : 'Theo ca'}
              </span>
              {matchedShift &&
                (Boolean(matchedShift.isOvernight) ||
                  isOvernightShift(matchedShift.startTime, matchedShift.endTime)) && (
                  <span
                    data-testid={`overnight-badge-${item.id}`}
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-2xs font-semibold bg-purple-50 text-purple-700 border border-purple-200 shrink-0"
                    title="Ca làm việc qua đêm (kết thúc vào ngày hôm sau)"
                  >
                    +1 ngày
                  </span>
                )}
            </div>
          )
        },
      },
      {
        key: 'effectiveRange',
        header: 'Hiệu lực',
        render: (item) => {
          const from = item.effectiveFrom || item.effectiveStartDate || '—'
          const to = item.effectiveTo || item.effectiveEndDate || 'Vô thời hạn'
          return (
            <span className="font-mono text-text-secondary text-xs whitespace-nowrap">
              {from} → {to}
            </span>
          )
        },
      },
    ],
    [shiftsMap]
  )

  return (
    <DataTable
      columns={columns}
      data={displayedAssignments}
      rowKey={(item) => item.id}
      rowTestId={(item) => `assignment-row-${item.id}`}
      isLoading={isLoadingAssignments}
      loadingLabel="Đang tải lịch phân ca..."
      emptyState={
        <EmptyState
          title="Không có lịch phân ca nào phù hợp"
          description='Bấm "Phân ca nhân sự" để tạo lịch mới.'
        />
      }
      renderRowActions={(item) => {
        const actions: RowActionItem[] = []
        if (onEditAssignment) {
          actions.push({
            key: 'edit',
            kind: 'icon',
            label: 'Sửa',
            title: 'Chỉnh sửa ngày kết thúc hiệu lực',
            ariaLabel: 'Chỉnh sửa ngày kết thúc hiệu lực',
            icon: <Pencil className="w-3.5 h-3.5" aria-hidden="true" />,
            disabled:
              isAdjustmentLocked ||
              updatingAssignmentId === item.id ||
              deletingAssignmentId === item.id,
            dataTestId: `edit-assignment-btn-${item.id}`,
            onClick: () => onEditAssignment(item),
          })
        }
        actions.push({
          key: 'remove',
          kind: 'icon',
          label: 'Hủy phân ca',
          title: 'Hủy lịch phân ca',
          ariaLabel: 'Hủy lịch phân ca',
          tone: 'danger',
          icon: <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />,
          disabled:
            isAdjustmentLocked ||
            deletingAssignmentId === item.id ||
            updatingAssignmentId === item.id,
          dataTestId: `remove-assignment-btn-${item.id}`,
          onClick: () => onRemoveAssignment(item),
        })
        return <TableRowActions primaryActions={actions} />
      }}
      pagination={
        !isLoadingAssignments && totalElements > 0
          ? {
              page: activePage,
              pageSize: currentPageSize,
              totalElements,
              totalPages,
              onPageChange: handlePageChange,
              onPageSizeChange: handlePageSizeChange,
              pageSizeOptions: [10, 20, 50],
              itemLabel: 'lịch phân ca',
            }
          : undefined
      }
    />
  )
}
