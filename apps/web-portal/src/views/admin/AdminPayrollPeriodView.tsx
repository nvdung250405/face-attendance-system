/**
 * Màn hình Quản lý Kỳ công & Chốt Kỳ Công Phía Quản trị [UI-11, FR-17].
 * - Hiển thị phân rã 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS kèm lối tắt điều hướng.
 * - Dùng SPRUCE DestructiveConfirmDialog cho Khóa / Mở khóa (gửi { unlockReason }).
 */

import React, { useEffect, useRef } from 'react'
import { Lock, Unlock, Calendar, RotateCw, Download, AlertCircle } from 'lucide-react'
import { useUrlFilterState } from '@/hooks'
import {
  Badge,
  Button,
  EmptyState,
  PaginationBar,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  TableSkeleton,
} from '@/components/ui'
import { LockPayrollModal, UnlockPayrollModal } from '@/components/payroll'
import { formatDateTime } from '@/utils/date'
import { useAdminPayrollPeriod } from './hooks/useAdminPayrollPeriod'

const URL_FILTER_DEFAULTS = {
  page: '0',
}

export const AdminPayrollPeriodView: React.FC = () => {
  const {
    isAdmin,
    selectedPeriod,
    isAdjustmentLocked,
    setSelectedPeriod,
    memoizedPeriods,
    selectedYear,
    setSelectedYear,
    isLoading,
    errorMessage,
    page: safePage,
    pageSize,
    totalElements,
    totalPages,
    paginatedPeriods,
    setPage,
    setPageSize,
    periodToLock,
    isLocking,
    lockError,
    lockUnresolvedItems,
    periodToUnlock,
    isUnlocking,
    exportingPeriodId,
    loadPayrollPeriods,
    handleOpenLockModal,
    handleCloseLockModal,
    handleConfirmLockPeriod,
    handleOpenUnlockModal,
    handleCloseUnlockModal,
    handleConfirmUnlockPeriod,
    handleExportPeriodReport,
  } = useAdminPayrollPeriod()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      const parsedPage = Number(urlState.page)
      if (Number.isInteger(parsedPage) && parsedPage > 0) {
        setPage(parsedPage)
      }
      return
    }
    setFilterValues({
      page: String(safePage),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safePage])

  return (
    <div className="space-y-6" data-testid="admin-payroll-period-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">
            Quản Lý &amp; Chốt Kỳ Công
            {isAdjustmentLocked ? (
              <span data-testid="payroll-status-badge-locked" className="sr-only">
                Kỳ đang chọn: ĐÃ KHÓA
              </span>
            ) : (
              <span data-testid="payroll-status-badge-open" className="sr-only">
                Kỳ đang chọn: ĐANG MỞ
              </span>
            )}
          </h1>
          <p className="page-subtitle">
            Chốt bảng công hàng tháng, lan tỏa cờ khóa điều chỉnh và mở lại kỳ công có kiểm toán
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <div className="flex items-center gap-2">
            <label htmlFor="year-select" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
              Năm:
            </label>
            <Select
              value={String(selectedYear)}
              onValueChange={(value) => {
                setSelectedYear(Number(value))
                setPage(0)
              }}
            >
              <SelectTrigger
                id="year-select"
                data-testid="select-payroll-year"
                className="w-32 h-9 min-h-[44px] text-xs font-medium"
              >
                <SelectValue placeholder="Chọn năm" />
              </SelectTrigger>
              <SelectContent>
                {[2024, 2025, 2026, 2027].map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    Năm {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={loadPayrollPeriods}
            data-testid="refresh-payroll-periods-btn"
            title="Làm mới dữ liệu"
            leftIcon={<RotateCw className="w-4 h-4" />}
          >
            Làm mới
          </Button>
        </div>
      </div>

      {/* Cảnh báo Kỳ Đã Chốt */}
      {selectedPeriod && selectedPeriod.status === 'LOCKED' && (
        <div
          data-testid="payroll-locked-active-alert"
          className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 flex items-start gap-3 shadow-xs"
        >
          <div className="p-1.5 rounded-lg bg-amber-200 text-amber-800 mt-0.5 shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="space-y-0.5 text-xs">
            <p className="font-bold text-amber-900">
              Kỳ công {selectedPeriod.periodMonth}/{selectedPeriod.periodYear} ĐÃ ĐƯỢC CHỐT
            </p>
            <p className="text-amber-800 leading-relaxed">
              Kỳ công này đã được chốt bởi{' '}
              <span className="font-semibold">{selectedPeriod.lockedByName || 'Quản trị viên'}</span>
              {selectedPeriod.lockedAt ? ` vào lúc ${formatDateTime(selectedPeriod.lockedAt)}` : ''}.
              Toàn bộ các nút duyệt đơn, phân ca và điều chỉnh công của kỳ này đang bị vô hiệu hóa trên toàn hệ thống.
            </p>
          </div>
        </div>
      )}

      {/* Cảnh báo Lỗi tải dữ liệu */}
      {errorMessage && (
        <div
          role="alert"
          data-testid="payroll-error-alert"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadPayrollPeriods()}
            data-testid="payroll-retry-btn"
          >
            Thử lại
          </Button>
        </div>
      )}

      {/* Bảng Danh Sách Kỳ Công */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4">Kỳ Công</th>
                <th scope="col" className="py-3 px-4">Trạng Thái</th>
                <th scope="col" className="py-3 px-4">Tồn Đọng Chưa Xử Lý</th>
                <th scope="col" className="py-3 px-4">Thông Tin Chốt Kỳ</th>
                <th scope="col" className="py-3 px-4">Thông Tin Mở Lại (Gần nhất)</th>
                <th scope="col" className="py-3 px-4 text-right md:sticky md:right-0 bg-slate-50/95 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-20">
                  Thao Tác Quản Trị
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton columns={6} rows={5} hasActionColumn ariaLabel={`Đang tải danh sách kỳ công năm ${selectedYear}...`} />
              ) : memoizedPeriods.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4">
                    <EmptyState
                      title={`Không có dữ liệu kỳ công nào cho năm ${selectedYear}`}
                      description="Vui lòng chọn năm khác hoặc làm mới dữ liệu."
                    />
                  </td>
                </tr>
              ) : (
                paginatedPeriods.map((period) => {
                  const { isPeriodLocked, isCurrentSelected } = period
                  const totalUnresolved =
                    (period.pendingExcuses ?? 0) +
                    (period.incompleteLogs ?? 0) +
                    (period.openConflicts ?? 0)

                  return (
                    <tr
                      key={period.id}
                      data-testid={`payroll-period-row-${period.id}`}
                      className={`group hover:bg-slate-50/80 transition-colors ${
                        isCurrentSelected ? 'bg-indigo-50/40' : ''
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-text-primary">
                        <div className="flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-brand-primary shrink-0" />
                          <span>
                            Tháng {String(period.periodMonth).padStart(2, '0')}/{period.periodYear}
                          </span>
                          {isCurrentSelected && (
                            <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-brand-primary text-white shrink-0">
                              Đang chọn
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <Badge
                          data-testid={`period-status-badge-${period.id}`}
                          variant={isPeriodLocked ? 'warning' : 'success'}
                          icon={
                            isPeriodLocked ? (
                              <Lock className="w-3 h-3 shrink-0" />
                            ) : (
                              <Unlock className="w-3 h-3 shrink-0" />
                            )
                          }
                        >
                          {isPeriodLocked ? 'ĐÃ CHỐT' : 'ĐANG MỞ'}
                        </Badge>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        {totalUnresolved === 0 ? (
                          <span className="text-emerald-700 font-medium">Sẵn sàng chốt</span>
                        ) : (
                          <div className="flex flex-wrap gap-1 text-2xs font-mono">
                            {period.pendingExcuses > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Giải trình: {period.pendingExcuses}
                              </span>
                            )}
                            {period.incompleteLogs > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200">
                                Thiếu công: {period.incompleteLogs}
                              </span>
                            )}
                            {period.openConflicts > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                                Xung đột đồng bộ: {period.openConflicts}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-text-secondary">
                        {isPeriodLocked ? (
                          <div className="space-y-0.5">
                            <span
                              className="font-semibold text-text-primary block truncate max-w-[200px]"
                              title={period.lockedByName || 'Quản trị viên'}
                            >
                              {period.lockedByName || 'Quản trị viên'}
                            </span>
                            <span className="text-2xs font-mono text-text-muted">
                              {period.lockedAt ? formatDateTime(period.lockedAt) : '—'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-text-secondary">
                        {period.unlockReason ? (
                          <div className="space-y-0.5">
                            <span
                              className="font-semibold text-text-primary block truncate max-w-[200px]"
                              title={period.unlockedByName || 'Quản trị viên'}
                            >
                              {period.unlockedByName || 'Quản trị viên'}
                            </span>
                            <span
                              className="text-2xs text-text-secondary italic block truncate max-w-[200px]"
                              title={period.unlockReason}
                            >
                              &ldquo;{period.unlockReason}&rdquo;
                            </span>
                            <span className="text-2xs font-mono text-text-muted">
                              {period.unlockedAt ? formatDateTime(period.unlockedAt) : ''}
                            </span>
                          </div>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right md:sticky md:right-0 bg-white group-hover:bg-bg-app shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-10 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {!isCurrentSelected && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => setSelectedPeriod(period)}
                              data-testid={`select-period-btn-${period.id}`}
                            >
                              Chọn kỳ này
                            </Button>
                          )}

                          {!isPeriodLocked ? (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenLockModal(period)}
                              data-testid={`lock-period-btn-${period.id}`}
                              leftIcon={<Lock className="w-3.5 h-3.5 shrink-0" />}
                              className="text-amber-800 bg-amber-50 hover:bg-amber-100 border-amber-300 font-bold"
                            >
                              Chốt Kỳ
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenUnlockModal(period)}
                              disabled={!isAdmin}
                              title={
                                !isAdmin
                                  ? 'Chỉ Quản trị viên mới có quyền mở lại kỳ công đã chốt'
                                  : 'Mở lại kỳ công (Bắt buộc nhập lý do)'
                              }
                              data-testid={`unlock-period-btn-${period.id}`}
                              leftIcon={<Unlock className="w-3.5 h-3.5 shrink-0" />}
                              className="text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border-emerald-300 font-bold"
                            >
                              Mở Lại Kỳ
                            </Button>
                          )}

                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => void handleExportPeriodReport(period)}
                            disabled={exportingPeriodId === period.id}
                            title="Xuất bảng công kỳ này"
                            data-testid={`export-period-btn-${period.id}`}
                            leftIcon={<Download className="w-3.5 h-3.5 shrink-0" />}
                          >
                            {exportingPeriodId === period.id ? 'Đang xuất...' : 'Xuất File'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        {!isLoading && totalElements > 0 && (
          <PaginationBar
            page={safePage}
            pageSize={pageSize}
            totalElements={totalElements}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            pageSizeOptions={[10, 20, 50]}
            itemLabel="kỳ công"
          />
        )}
      </div>

      <LockPayrollModal
        period={periodToLock}
        isLocking={isLocking}
        error={lockError}
        unresolvedItems={lockUnresolvedItems}
        onConfirm={handleConfirmLockPeriod}
        onCancel={handleCloseLockModal}
      />

      <UnlockPayrollModal
        period={periodToUnlock}
        isUnlocking={isUnlocking}
        onConfirm={handleConfirmUnlockPeriod}
        onCancel={handleCloseUnlockModal}
      />
    </div>
  )
}
