/**
 * LeaveRecordTable: Bảng danh sách bản ghi Nghỉ phép có lọc và phân trang [UI-08, FR-12].
 * Áp dụng rào chắn No Self-Approval (ADR-0007): vô hiệu hóa nút Hủy nếu record.userId === currentUser.id.
 */

import React, { useMemo } from 'react'
import { CalendarOff, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import { getLeaveTypeLabel, type EmployeeItem, type LeaveRecord } from '@/types'

export interface LeaveRecordTableProps {
  records: LeaveRecord[]
  employeesMap: Map<number, EmployeeItem>
  isLoading: boolean
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  onCancelLeave: (record: LeaveRecord) => void
  onCreateNew?: () => void
}

export const LeaveRecordTable: React.FC<LeaveRecordTableProps> = ({
  records,
  employeesMap,
  isLoading,
  page,
  pageSize,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onCancelLeave,
  onCreateNew,
}) => {
  const currentUser = useAuthStore((s) => s.user)

  const columns = useMemo<DataTableColumn<LeaveRecord>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự',
        render: (rec) => {
          const emp = employeesMap.get(rec.userId)
          return (
            <EntityCell
              primary={emp?.fullName || `Nhân sự #${rec.userId}`}
              secondary={emp?.employeeCode || `ID: ${rec.userId}`}
            />
          )
        },
      },
      {
        key: 'leaveType',
        header: 'Loại nghỉ phép',
        render: (rec) => (
          <div className="min-w-0">
            <span className="text-xs font-medium text-slate-800 block">
              {getLeaveTypeLabel(rec.leaveType)}
            </span>
            {rec.note && (
              <span className="text-2xs text-slate-500 truncate max-w-[220px] block" title={rec.note}>
                {rec.note}
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'dateRange',
        header: 'Thời gian nghỉ',
        render: (rec) => (
          <span className="font-mono text-xs text-slate-700 whitespace-nowrap">
            {rec.startDate} → {rec.endDate}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (rec) => {
          const isCancelled = rec.status === 'CANCELLED'
          return (
            <Badge
              variant={isCancelled ? 'neutral' : 'success'}
              icon={
                isCancelled ? (
                  <XCircle className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                )
              }
            >
              {isCancelled ? 'Đã hủy' : 'Đang hiệu lực'}
            </Badge>
          )
        },
      },
    ],
    [employeesMap]
  )

  return (
    <DataTable
      containerTestId="leave-record-table-container"
      tableTestId="leave-record-table"
      columns={columns}
      data={records}
      rowKey={(rec) => rec.id}
      rowTestId={(rec) => `leave-row-${rec.id}`}
      isLoading={isLoading}
      loadingLabel="Đang tải danh sách nghỉ phép..."
      emptyState={
        <EmptyState
          icon={<CalendarOff className="w-6 h-6" />}
          title="Chưa có bản ghi nghỉ phép nào"
          description="Ghi nhận lịch nghỉ phép cho nhân viên để tự động đánh dấu trạng thái Nghỉ phép trên bảng công."
          action={
            onCreateNew ? (
              <Button type="button" variant="primary" size="sm" onClick={onCreateNew}>
                Ghi nhận nghỉ phép
              </Button>
            ) : undefined
          }
        />
      }
      renderRowActions={(rec) => {
        const isSelf = currentUser?.id !== undefined && rec.userId === currentUser.id
        const isCancelled = rec.status === 'CANCELLED'
        if (isCancelled) return null
        return (
          <TableRowActions
            primaryActions={[
              {
                key: 'cancel',
                kind: 'button',
                label: 'Hủy phép',
                title: isSelf
                  ? 'Không thể tự hủy nghỉ phép của chính mình'
                  : 'Hủy bản ghi nghỉ phép',
                ariaLabel: 'Hủy phép',
                variant: 'outline',
                tone: 'danger',
                icon: isSelf ? (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                ),
                disabled: isSelf,
                dataTestId: `cancel-leave-btn-${rec.id}`,
                onClick: () => onCancelLeave(rec),
              },
            ]}
          />
        )
      }}
      pagination={
        !isLoading && totalElements > 0
          ? {
              page,
              pageSize,
              totalElements,
              totalPages,
              onPageChange,
              onPageSizeChange,
              pageSizeOptions: [10, 20, 50],
              itemLabel: 'bản ghi nghỉ phép',
            }
          : undefined
      }
    />
  )
}
