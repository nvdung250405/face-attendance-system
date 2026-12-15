import React from 'react'
import { Plus, RotateCw } from 'lucide-react'
import { Button, PageHeader } from '@/components/ui'

interface ShiftManagementHeaderProps {
  isAdjustmentLocked: boolean
  activeTab: 'shifts' | 'assignments'
  onRefresh: () => void
  onOpenCreateShift: () => void
  onOpenAssignShift: () => void
}

export const ShiftManagementHeader: React.FC<ShiftManagementHeaderProps> = ({
  isAdjustmentLocked,
  activeTab,
  onRefresh,
  onOpenCreateShift,
  onOpenAssignShift,
}) => {
  return (
    <PageHeader
      title={
        <>
          Ca &amp; Phân ca
          {isAdjustmentLocked && (
            <span data-testid="shift-payroll-locked-badge" className="sr-only">
              Kỳ công đã khóa
            </span>
          )}
        </>
      }
      subtitle="Định nghĩa khung giờ ca kíp và phân bổ lịch làm việc linh hoạt theo từng nhân viên"
      actions={
        <>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={onRefresh}
            data-testid="refresh-shifts-btn"
            title="Làm mới dữ liệu"
            leftIcon={<RotateCw className="w-4 h-4" />}
          >
            Làm mới
          </Button>

          {activeTab === 'shifts' ? (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={onOpenCreateShift}
              data-testid="open-create-shift-drawer-btn"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Thêm ca mới
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={onOpenAssignShift}
              disabled={isAdjustmentLocked}
              data-testid="open-assign-shift-drawer-btn"
              leftIcon={<Plus className="w-4 h-4" />}
            >
              Phân ca nhân sự
            </Button>
          )}
        </>
      }
    />
  )
}
