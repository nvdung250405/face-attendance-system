import React from 'react'
import {
  RotateCw,
  Download,
  Radio,
  SlidersHorizontal,
  Pause,
  Users,
  PlusCircle,
} from 'lucide-react'
import { Button, PageHeader, Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui'

export interface AttendanceHeaderActionsProps {
  isConnected: boolean
  isLiveEnabled: boolean
  pendingLiveCount: number
  isLoading: boolean
  isExporting: boolean
  selectedCount: number
  selectedLockedCount: number
  selectedSelfCount: number
  onToggleLiveMode: () => void
  onFlushPending: () => void
  onOpenManualModal: () => void
  onOpenBulkAdjustModal: () => void
  onRefresh: () => void
  onExport: () => void
  onOpenExportModal: () => void
}

export const AttendanceHeaderActions: React.FC<AttendanceHeaderActionsProps> = ({
  isConnected,
  isLiveEnabled,
  pendingLiveCount,
  isLoading,
  isExporting,
  selectedCount,
  selectedLockedCount,
  selectedSelfCount,
  onToggleLiveMode,
  onFlushPending,
  onOpenManualModal,
  onOpenBulkAdjustModal,
  onRefresh,
  onExport,
  onOpenExportModal,
}) => {
  const bulkDisabledReason =
    selectedSelfCount > 0
      ? 'Không thể tự điều chỉnh bản ghi của chính mình. Hãy bỏ chọn dòng của bạn.'
      : selectedLockedCount > 0
        ? `Có ${selectedLockedCount} bản ghi thuộc kỳ công đã chốt. Hãy bỏ chọn trước khi chỉnh sửa hàng loạt.`
        : undefined

  return (
    <PageHeader
      title={
        <span className="flex items-center gap-3">
          <span>Chấm công &amp; Báo cáo</span>
          <span data-testid="hr-stomp-status-badge" className="sr-only">
            {isConnected ? 'Trực tuyến' : 'Mất kết nối'}
          </span>
        </span>
      }
      subtitle="Theo dõi chấm công thời gian thực, điều chỉnh công và xuất báo cáo."
      actions={
        <>
          <Button
            type="button"
            onClick={onToggleLiveMode}
            data-testid="toggle-live-mode-btn"
            variant={isLiveEnabled ? 'secondary' : 'ghost'}
            size="md"
            leftIcon={
              isLiveEnabled ? (
                <Radio className="w-3.5 h-3.5 animate-pulse text-emerald-600 shrink-0" />
              ) : (
                <Pause className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )
            }
          >
            {isLiveEnabled ? 'Trực tiếp: BẬT' : 'Tạm dừng trực tiếp'}
          </Button>

          {!isLiveEnabled && pendingLiveCount > 0 && (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={onFlushPending}
              data-testid="flush-pending-btn"
              className="gap-1.5 bg-indigo-50/90 text-indigo-700 border-indigo-200 hover:bg-indigo-100"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-600" />
              </span>
              <span>+{pendingLiveCount} bản ghi mới</span>
            </Button>
          )}

          <Button
            type="button"
            onClick={onOpenManualModal}
            data-testid="open-create-manual-attendance-btn"
            variant="outline"
            size="md"
            leftIcon={<PlusCircle className="w-3.5 h-3.5 shrink-0" />}
          >
            Bổ sung công
          </Button>

          {selectedCount > 0 &&
            (bulkDisabledReason ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Radix Tooltip cần wrapper nhận focus bàn phím khi nút Chỉnh sửa hàng loạt bị disabled */}
                  <span tabIndex={0} className="inline-flex" data-testid="bulk-adjust-disabled-tooltip-trigger">
                    <Button
                      type="button"
                      onClick={onOpenBulkAdjustModal}
                      disabled
                      data-testid="bulk-adjust-trigger-btn"
                      variant="primary"
                      size="md"
                      leftIcon={<Users className="w-3.5 h-3.5 shrink-0" />}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white"
                    >
                      Chỉnh sửa hàng loạt ({selectedCount})
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{bulkDisabledReason}</TooltipContent>
              </Tooltip>
            ) : (
              <Button
                type="button"
                onClick={onOpenBulkAdjustModal}
                data-testid="bulk-adjust-trigger-btn"
                variant="primary"
                size="md"
                leftIcon={<Users className="w-3.5 h-3.5 shrink-0" />}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                Chỉnh sửa hàng loạt ({selectedCount})
              </Button>
            ))}

          <Button
            type="button"
            onClick={onRefresh}
            data-testid="refresh-attendance-btn"
            variant="secondary"
            size="md"
            leftIcon={
              <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            }
          >
            Làm mới
          </Button>

          <div className="flex items-center rounded-xl bg-indigo-600 shadow-xs overflow-hidden shrink-0">
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={onExport}
              disabled={isExporting}
              data-testid="export-attendance-report-btn"
              leftIcon={<Download className="w-3.5 h-3.5 shrink-0" />}
              className="rounded-none bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {isExporting ? 'Đang xuất...' : 'Xuất báo cáo'}
            </Button>

            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={onOpenExportModal}
              disabled={isExporting}
              data-testid="open-export-modal-btn"
              aria-label="Tùy chọn xuất báo cáo Excel / PDF"
              title="Tùy chọn xuất báo cáo Excel / PDF"
              className="rounded-none px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white border-l border-white/20"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            </Button>
          </div>
        </>
      }
    />
  )
}
