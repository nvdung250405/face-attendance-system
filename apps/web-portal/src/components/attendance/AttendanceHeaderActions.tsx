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
import { Button } from '@/components/ui'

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
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div>
        <div className="flex items-center gap-3">
          <h1 className="page-title flex items-center gap-3">
            <span>Bảng Chấm Công HR Trực Tiếp</span>
            <span data-testid="hr-stomp-status-badge" className="sr-only">
              {isConnected ? 'Kiosk Live' : 'Mất kết nối'}
            </span>
          </h1>
        </div>
        <p className="page-subtitle">
          Theo dõi sự kiện quét thẻ thời gian thực từ các trạm Kiosk, điều chỉnh công và kết xuất báo cáo
        </p>
      </div>

      <div className="flex items-center flex-wrap gap-2.5">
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
          {isLiveEnabled ? 'Trực tiếp: BẬT' : 'Tạm dừng Live'}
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

        {selectedCount > 0 && (
          <Button
            type="button"
            onClick={onOpenBulkAdjustModal}
            disabled={selectedLockedCount > 0 || selectedSelfCount > 0}
            title={
              selectedSelfCount > 0
                ? 'Không thể tự điều chỉnh bản ghi của chính mình'
                : selectedLockedCount > 0
                  ? `Có ${selectedLockedCount} bản ghi thuộc kỳ công đã chốt`
                  : undefined
            }
            data-testid="bulk-adjust-trigger-btn"
            variant="primary"
            size="md"
            leftIcon={<Users className="w-3.5 h-3.5 shrink-0" />}
            className="bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            Chỉnh sửa hàng loạt ({selectedCount})
          </Button>
        )}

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
            {isExporting ? 'Đang xuất...' : 'Xuất Báo Cáo'}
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
      </div>
    </div>
  )
}
