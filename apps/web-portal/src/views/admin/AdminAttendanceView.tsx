/**
 * AdminAttendanceView: Màn hình Quản lý Chấm công, Điều chỉnh Thủ công & Xuất Báo cáo [UI-03].
 */

import React, { useState, useMemo } from 'react'
import { Lock } from 'lucide-react'
import { Button, toast } from '@/components/ui'
import { PaginationBar } from '@/components/ui/pagination-bar'
import { reportExportService } from '@/services/reportExportService'
import { attendanceService } from '@/services/attendanceService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { formatDateTime } from '@/utils/date'
import { LiveAttendanceTable } from '@/components/dashboard/LiveAttendanceTable'
import { ExportReportModal, type ExportReportOptionsPayload } from '@/components/report'
import {
  AdjustAttendanceModal,
  AttendanceDetailDrawer,
  BulkAdjustAttendanceModal,
  CreateManualAttendanceModal,
  AttendanceFilterToolbar,
  AttendanceHeaderActions,
  AttendanceKpiStrip,
} from '@/components/attendance'
import {
  useAdminAttendanceData,
  resolveAttendanceRecordId,
} from './hooks/useAdminAttendanceData'
import type { AttendanceRecord } from '@/types'

export const AdminAttendanceView: React.FC = () => {
  const {
    summary,
    sites,
    departments,
    employees,
    keyword,
    setKeyword,
    siteId,
    setSiteId,
    departmentId,
    setDepartmentId,
    userId,
    setUserId,
    status,
    setStatus,
    captureSource,
    setCaptureSource,
    fromDate,
    setFromDate,
    toDate,
    setToDate,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalElements,
    totalPages,
    isLoading,
    errorMessage,
    dismissError,
    isLiveEnabled,
    pendingLiveCount,
    flushPendingRecords,
    handleToggleLiveMode,
    highlightedRecordId,
    isConnected,
    displayRecords,
    activeDepartmentName,
    exportableRecords,
    faceRecognitionRatio,
    selectedRecordIds,
    setSelectedRecordIds,
    selectedRecords,
    selectedLockedCount,
    selectedSelfCount,
    isActiveFilterLocked,
    hasActiveFilters,
    handleToggleSelectRecord,
    handleToggleSelectAll,
    handleResetFilters,
    fetchAttendanceData,
    adjustAttendance,
    createManualAttendance,
    loadActiveEmployees,
  } = useAdminAttendanceData()

  const [isExporting, setIsExporting] = useState<boolean>(false)
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false)
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false)
  const [detailRecord, setDetailRecord] = useState<AttendanceRecord | null>(null)
  const [recordToAdjust, setRecordToAdjust] = useState<AttendanceRecord | null>(null)
  const [isBulkAdjustModalOpen, setIsBulkAdjustModalOpen] = useState<boolean>(false)

  const handleExportReport = async (options?: ExportReportOptionsPayload) => {
    setIsExporting(true)
    const exportFormat = options?.format || 'xlsx'
    const now = new Date()
    const currentPeriod =
      options?.period || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const company = options?.companyName || 'CÔNG TY CỔ PHẦN CÔNG NGHỆ FAS'
    const title = options?.reportTitle || 'BÁO CÁO BẢNG CHẤM CÔNG NHÂN SỰ'
    const generatedAt = formatDateTime(now.toISOString())

    const effectiveFrom = options?.fromDate ?? (fromDate || undefined)
    const effectiveTo = options?.toDate ?? (toDate || undefined)
    const effectiveSiteId = options?.siteId ?? (siteId === '' ? undefined : siteId)
    const effectiveDeptId =
      options?.departmentId ?? (departmentId === '' ? undefined : departmentId)
    const effectiveUserId = options?.userId

    try {
      if (exportFormat === 'pdf') {
        const result = reportExportService.generateClientPdfReport({
          companyName: company,
          reportTitle: title,
          period: currentPeriod,
          generatedAt,
          departmentName: activeDepartmentName || 'Toàn bộ phòng ban',
          records: exportableRecords,
          stats: summary
            ? {
                totalEmployees: summary.totalActiveEmployees,
                presentCount: summary.checkedInCount,
                onTimeCount: summary.onTimeCount,
                lateCount: summary.lateCount,
                absentCount: summary.absentCount,
              }
            : undefined,
        })
        reportExportService.triggerDownload(result.blob, result.filename)
        return
      }

      const result = await reportExportService.exportTimesheetReport({
        fromDate: effectiveFrom,
        toDate: effectiveTo,
        siteId: effectiveSiteId,
        departmentId: effectiveDeptId,
        userId: effectiveUserId,
        period: currentPeriod,
      })
      reportExportService.triggerDownload(result.blob, result.filename)
    } catch (err) {
      const apiErr = normalizeApiError(err)
      toast.error(apiErr.message || 'Không thể xuất báo cáo chấm công. Vui lòng thử lại.')
      if (options) {
        throw err
      }
    } finally {
      setIsExporting(false)
    }
  }

  const handlePrintPreview = (opts: {
    companyName: string
    reportTitle: string
    period: string
  }) => {
    reportExportService.printReport({
      companyName: opts.companyName,
      reportTitle: opts.reportTitle,
      period: opts.period,
      generatedAt: formatDateTime(new Date().toISOString()),
      departmentName: activeDepartmentName || 'Toàn bộ phòng ban',
      records: exportableRecords,
      stats: summary
        ? {
            totalEmployees: summary.totalActiveEmployees,
            presentCount: summary.checkedInCount,
            onTimeCount: summary.onTimeCount,
            lateCount: summary.lateCount,
            absentCount: summary.absentCount,
          }
        : undefined,
    })
  }

  const detailIndex = useMemo(() => {
    if (!detailRecord) return -1
    const targetId = resolveAttendanceRecordId(detailRecord)
    return displayRecords.findIndex((r) => resolveAttendanceRecordId(r) === targetId)
  }, [displayRecords, detailRecord])

  return (
    <div className="space-y-6" data-testid="admin-attendance-view">
      <AttendanceHeaderActions
        isConnected={isConnected}
        isLiveEnabled={isLiveEnabled}
        pendingLiveCount={pendingLiveCount}
        isLoading={isLoading}
        isExporting={isExporting}
        selectedCount={selectedRecordIds.length}
        selectedLockedCount={selectedLockedCount}
        selectedSelfCount={selectedSelfCount}
        onToggleLiveMode={handleToggleLiveMode}
        onFlushPending={flushPendingRecords}
        onOpenManualModal={() => setIsManualModalOpen(true)}
        onOpenBulkAdjustModal={() => setIsBulkAdjustModalOpen(true)}
        onRefresh={() => void fetchAttendanceData()}
        onExport={() => void handleExportReport()}
        onOpenExportModal={() => setIsExportModalOpen(true)}
      />

      {(isActiveFilterLocked || selectedLockedCount > 0) && (
        <div
          data-testid="attendance-payroll-locked-banner"
          role="status"
          className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 flex items-start gap-3 text-xs"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-bold">Kỳ công đang ở trạng thái ĐÃ CHỐT</p>
            <p className="text-amber-800 mt-0.5">
              Các bản ghi chấm công thuộc kỳ lương đã chốt không thể điều chỉnh đơn lẻ hoặc hàng loạt.
            </p>
          </div>
        </div>
      )}

      <AttendanceKpiStrip
        summary={summary}
        totalElements={totalElements}
        faceRecognitionRatio={faceRecognitionRatio}
      />

      <AttendanceFilterToolbar
        keyword={keyword}
        siteId={siteId}
        departmentId={departmentId}
        userId={userId}
        status={status}
        captureSource={captureSource}
        fromDate={fromDate}
        toDate={toDate}
        sites={sites}
        departments={departments}
        employees={employees}
        hasActiveFilters={hasActiveFilters}
        onKeywordChange={setKeyword}
        onSiteIdChange={setSiteId}
        onDepartmentIdChange={setDepartmentId}
        onUserIdChange={setUserId}
        onStatusChange={setStatus}
        onCaptureSourceChange={setCaptureSource}
        onFromDateChange={setFromDate}
        onToDateChange={setToDate}
        onResetFilters={handleResetFilters}
      />

      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-sm font-medium flex items-center justify-between gap-2"
        >
          <span>{errorMessage}</span>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void fetchAttendanceData()}
              className="text-xs underline font-semibold text-rose-700 hover:text-rose-900"
            >
              Thử lại
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={dismissError}
              className="text-xs underline font-semibold text-rose-700 hover:text-rose-900"
            >
              Đóng
            </Button>
          </div>
        </div>
      )}

      <div className="space-y-4">
        <LiveAttendanceTable
          records={displayRecords}
          isLoading={isLoading}
          isConnected={isConnected}
          highlightedRecordId={highlightedRecordId}
          showFilters={false}
          onRowClick={(record) => setDetailRecord(record)}
          onEditRecord={(record) => setRecordToAdjust(record)}
          selectedRecordIds={selectedRecordIds}
          onToggleSelectRecord={handleToggleSelectRecord}
          onToggleSelectAll={handleToggleSelectAll}
          showTelemetryColumns={true}
        />

        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[20, 50, 100]}
          itemLabel="lượt điểm danh"
        />
      </div>

      <AttendanceDetailDrawer
        isOpen={Boolean(detailRecord)}
        onClose={() => setDetailRecord(null)}
        record={detailRecord}
        onLoadHistory={attendanceService.getAttendanceHistory}
        onAdjust={(rec) => {
          setDetailRecord(null)
          setRecordToAdjust(rec)
        }}
        hasPrev={detailIndex > 0}
        hasNext={detailIndex >= 0 && detailIndex < displayRecords.length - 1}
        onNavigatePrev={() => {
          if (detailIndex > 0) setDetailRecord(displayRecords[detailIndex - 1])
        }}
        onNavigateNext={() => {
          if (detailIndex >= 0 && detailIndex < displayRecords.length - 1) {
            setDetailRecord(displayRecords[detailIndex + 1])
          }
        }}
      />

      <CreateManualAttendanceModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onLoadEmployees={loadActiveEmployees}
        onSubmitCreate={createManualAttendance}
        onSuccess={() => void fetchAttendanceData()}
      />

      {isExportModalOpen && (
        <ExportReportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          recordsCount={displayRecords.length}
          records={exportableRecords}
          currentPeriod={fromDate ? fromDate.slice(0, 7) : undefined}
          initialFromDate={fromDate}
          initialToDate={toDate}
          initialSiteId={siteId}
          initialDepartmentId={departmentId}
          initialUserId={userId}
          sites={sites}
          departments={departments}
          employees={employees}
          onExport={handleExportReport}
          onPrintPreview={handlePrintPreview}
        />
      )}

      <AdjustAttendanceModal
        isOpen={!!recordToAdjust}
        record={recordToAdjust}
        onClose={() => setRecordToAdjust(null)}
        onSubmitAdjust={adjustAttendance}
        onSuccess={() => {
          void fetchAttendanceData()
        }}
      />

      {isBulkAdjustModalOpen && (
        <BulkAdjustAttendanceModal
          isOpen={isBulkAdjustModalOpen}
          selectedRecords={selectedRecords}
          onClose={() => setIsBulkAdjustModalOpen(false)}
          onSubmitAdjust={adjustAttendance}
          onSuccess={() => {
            setSelectedRecordIds([])
            void fetchAttendanceData()
          }}
        />
      )}
    </div>
  )
}
