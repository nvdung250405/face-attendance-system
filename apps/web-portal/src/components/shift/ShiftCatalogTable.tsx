import React, { useMemo } from 'react'
import { CheckCircle2, Clock, Edit2, PauseCircle, PlayCircle, XCircle } from 'lucide-react'
import {
  Badge,
  DataTable,
  EmptyState,
  EntityCell,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import { isOvernightShift } from '@/utils/date'
import type { ShiftItem, Weekday } from '@/types'

const WEEKDAY_LABELS: Record<Weekday, string> = {
  MON: 'T2',
  TUE: 'T3',
  WED: 'T4',
  THU: 'T5',
  FRI: 'T6',
  SAT: 'T7',
  SUN: 'CN',
}

export interface ShiftCatalogTableProps {
  shifts: ShiftItem[]
  isLoadingShifts: boolean
  isAdjustmentLocked: boolean
  togglingShiftId?: number | null
  onEditShift: (shift: ShiftItem) => void
  onToggleShiftActive: (shift: ShiftItem) => void
}

export const ShiftCatalogTable: React.FC<ShiftCatalogTableProps> = ({
  shifts,
  isLoadingShifts,
  isAdjustmentLocked,
  togglingShiftId,
  onEditShift,
  onToggleShiftActive,
}) => {
  const columns = useMemo<DataTableColumn<ShiftItem>[]>(
    () => [
      {
        key: 'shift',
        header: 'Ca làm việc',
        render: (shift) => {
          const displayName = shift.shiftName || shift.name || shift.shiftCode
          return (
            <EntityCell
              primary={displayName}
              secondary={shift.shiftCode}
              onClick={!isAdjustmentLocked ? () => onEditShift(shift) : undefined}
              ariaLabel={`Chỉnh sửa ca ${displayName}`}
            />
          )
        },
      },
      {
        key: 'timeRange',
        header: 'Khung giờ',
        render: (shift) => (
          <div className="inline-flex items-center gap-1.5 flex-wrap text-text-secondary text-xs">
            <span className="inline-flex items-center gap-1 font-mono">
              <Clock className="w-3.5 h-3.5 text-text-tertiary shrink-0" aria-hidden="true" />
              <span>
                {shift.startTime} - {shift.endTime}
              </span>
            </span>
            {(Boolean(shift.isOvernight) ||
              isOvernightShift(shift.startTime, shift.endTime)) && (
              <span
                data-testid={`overnight-badge-${shift.id}`}
                className="inline-flex items-center px-1.5 py-0.5 rounded text-2xs font-semibold bg-purple-50 text-purple-700 border border-purple-200 shrink-0"
                title="Ca làm việc qua đêm (kết thúc vào ngày hôm sau)"
              >
                +1 ngày
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'workingDays',
        header: 'Ngày áp dụng',
        render: (shift) => {
          const workingDays = Array.isArray(shift.workingDays) ? shift.workingDays : []
          if (workingDays.length === 0) {
            return <span className="text-slate-600 text-2xs">—</span>
          }
          return (
            <div className="flex flex-wrap gap-1">
              {workingDays.map((day) => (
                <span
                  key={day}
                  className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-2xs font-semibold"
                >
                  {WEEKDAY_LABELS[day] || day}
                </span>
              ))}
            </div>
          )
        },
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (shift) => (
          <Badge
            variant={shift.isActive ? 'success' : 'neutral'}
            icon={
              shift.isActive ? (
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              ) : (
                <XCircle className="w-3 h-3" aria-hidden="true" />
              )
            }
          >
            {shift.isActive ? 'Đang áp dụng' : 'Tạm dừng'}
          </Badge>
        ),
      },
    ],
    [isAdjustmentLocked, onEditShift]
  )

  return (
    <DataTable
      columns={columns}
      data={shifts}
      rowKey={(shift) => shift.id}
      rowTestId={(shift) => `shift-row-${shift.id}`}
      rowClassName={() => 'group'}
      isLoading={isLoadingShifts}
      loadingLabel="Đang tải danh mục ca..."
      emptyState={
        <EmptyState
          title="Chưa có ca làm việc nào"
          description='Bấm "Thêm ca mới" để thiết lập khung giờ làm việc.'
        />
      }
      renderRowActions={(shift) => (
        <TableRowActions
          primaryActions={[
            {
              key: 'edit',
              kind: 'icon',
              label: 'Sửa',
              title: isAdjustmentLocked
                ? 'Kỳ công đã chốt — không thể chỉnh sửa ca'
                : 'Sửa thông tin ca',
              ariaLabel: `Sửa ca ${shift.shiftName || shift.shiftCode}`,
              icon: <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />,
              disabled: isAdjustmentLocked,
              dataTestId: `edit-shift-btn-${shift.id}`,
              onClick: () => onEditShift(shift),
            },
            {
              key: 'toggle-active',
              kind: 'icon',
              label: shift.isActive ? 'Tạm dừng' : 'Kích hoạt',
              title: shift.isActive ? 'Tạm dừng ca làm việc' : 'Kích hoạt ca làm việc',
              ariaLabel: shift.isActive
                ? `Tạm dừng ca ${shift.shiftName || shift.shiftCode}`
                : `Kích hoạt ca ${shift.shiftName || shift.shiftCode}`,
              icon: shift.isActive ? (
                <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" />
              ),
              disabled: isAdjustmentLocked || togglingShiftId === shift.id,
              isLoading: togglingShiftId === shift.id,
              dataTestId: `toggle-shift-active-btn-${shift.id}`,
              onClick: () => onToggleShiftActive(shift),
            },
          ]}
        />
      )}
    />
  )
}
