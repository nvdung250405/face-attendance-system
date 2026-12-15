/**
 * Màn hình Quản lý Kỳ công & Chốt Kỳ Công Phía Quản trị [UI-11, FR-17].
 * - Hiển thị phân rã 409 PAYROLL_PERIOD_UNRESOLVED_ITEMS kèm lối tắt điều hướng.
 * - Dùng SPRUCE DestructiveConfirmDialog cho Khóa / Mở khóa (gửi { unlockReason }).
 */

import React, { useEffect, useMemo, useRef } from 'react'
import { Lock, Unlock, Calendar, RotateCw, Download, CheckCircle2 } from 'lucide-react'
import { useUrlFilterState } from '@/hooks'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  FilterToolbar,
  InlineErrorBanner,
  PageHeader,
  TableRowActions,
  type DataTableColumn,
  type RowActionItem,
} from '@/components/ui'
import { LockPayrollModal, UnlockPayrollModal } from '@/components/payroll'
import { getPayrollPeriodStatusLabel } from '@/constants/domainLabels'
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

  type PayrollPeriodRow = (typeof paginatedPeriods)[number]

  const columns = useMemo<DataTableColumn<PayrollPeriodRow>[]>(
    () => [
      {
        key: 'period',
        header: 'Kỳ công',
        render: (period) => (
          <div className="flex items-center gap-2 font-mono font-bold text-text-primary">
            <Calendar className="w-4 h-4 text-brand-primary shrink-0" aria-hidden="true" />
            <span>
              Tháng {String(period.periodMonth).padStart(2, '0')}/{period.periodYear}
            </span>
            {period.isCurrentSelected && (
              <span className="px-2 py-0.5 rounded-full text-2xs font-semibold bg-brand-primary text-white shrink-0">
                Đang chọn
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (period) => (
          <Badge
            data-testid={`period-status-badge-${period.id}`}
            variant={period.isPeriodLocked ? 'warning' : 'success'}
            icon={
              period.isPeriodLocked ? (
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <Unlock className="w-3 h-3 shrink-0" aria-hidden="true" />
              )
            }
          >
            {getPayrollPeriodStatusLabel(period.status)}
          </Badge>
        ),
      },
      {
        key: 'unresolved',
        header: 'Tồn đọng',
        render: (period) => {
          const totalUnresolved =
            (period.pendingExcuses ?? 0) +
            (period.incompleteLogs ?? 0) +
            (period.openConflicts ?? 0)
          if (totalUnresolved === 0) {
            return <span className="text-emerald-700 font-medium text-xs">Sẵn sàng chốt</span>
          }
          return (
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
          )
        },
      },
      {
        key: 'lockAndReopenInfo',
        header: 'Thông tin chốt / mở lại',
        render: (period) => {
          const hasLockInfo = period.isPeriodLocked
          const hasUnlockInfo = Boolean(period.unlockReason)
          if (!hasLockInfo && !hasUnlockInfo) {
            return <span className="text-text-muted text-xs">—</span>
          }
          return (
            <div className="space-y-1 text-xs text-text-secondary">
              {hasLockInfo && (
                <div>
                  <span
                    className="font-semibold text-text-primary block truncate max-w-[220px]"
                    title={period.lockedByName || 'Quản trị viên'}
                  >
                    Chốt: {period.lockedByName || 'Quản trị viên'}
                  </span>
                  <span className="text-2xs font-mono text-text-muted">
                    {period.lockedAt ? formatDateTime(period.lockedAt) : '—'}
                  </span>
                </div>
              )}
              {hasUnlockInfo && (
                <div>
                  <span
                    className="font-semibold text-text-primary block truncate max-w-[220px]"
                    title={period.unlockedByName || 'Quản trị viên'}
                  >
                    Mở lại: {period.unlockedByName || 'Quản trị viên'}
                  </span>
                  <span
                    className="text-2xs text-text-secondary italic block truncate max-w-[220px]"
                    title={period.unlockReason || ''}
                  >
                    &ldquo;{period.unlockReason}&rdquo;
                  </span>
                  {period.unlockedAt && (
                    <span className="text-2xs font-mono text-text-muted">
                      {formatDateTime(period.unlockedAt)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        },
      },
    ],
    []
  )

  return (
    <div className="space-y-6" data-testid="admin-payroll-period-view">
      {/* Header */}
      <PageHeader
        title={
          <>
            Chốt kỳ công
            {isAdjustmentLocked ? (
              <span data-testid="payroll-status-badge-locked" className="sr-only">
                Kỳ đang chọn: ĐÃ KHÓA
              </span>
            ) : (
              <span data-testid="payroll-status-badge-open" className="sr-only">
                Kỳ đang chọn: ĐANG MỞ
              </span>
            )}
          </>
        }
        subtitle="Chốt bảng công hàng tháng, lan tỏa cờ khóa điều chỉnh và mở lại kỳ công có kiểm toán"
        actions={
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={loadPayrollPeriods}
            data-testid="refresh-payroll-periods-btn"
            title="Làm mới dữ liệu"
            leftIcon={<RotateCw className="w-4 h-4" />}
          >
            Làm mới
          </Button>
        }
      />

      {/* Cảnh báo Lỗi tải dữ liệu */}
      {errorMessage && (
        <InlineErrorBanner
          message={errorMessage}
          onRetry={() => void loadPayrollPeriods()}
          testId="payroll-error-alert"
        />
      )}

      <FilterToolbar className="flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="year-select" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
            Năm:
          </label>
          <FilterToolbar.Select
            id="year-select"
            data-testid="select-payroll-year"
            aria-label="Chọn năm kỳ công"
            value={String(selectedYear)}
            onChange={(value) => {
              setSelectedYear(Number(value))
              setPage(0)
            }}
            className="w-32"
            options={[2024, 2025, 2026, 2027].map((y) => ({
              value: String(y),
              label: `Năm ${y}`,
            }))}
          />
        </div>
      </FilterToolbar>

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

      {/* Bảng Danh Sách Kỳ Công */}
      <DataTable
        columns={columns}
        data={memoizedPeriods.length === 0 ? [] : paginatedPeriods}
        rowKey={(period) => period.id}
        rowTestId={(period) => `payroll-period-row-${period.id}`}
        rowClassName={(period) => `group ${period.isCurrentSelected ? 'bg-indigo-50/40' : ''}`}
        isLoading={isLoading}
        loadingLabel={`Đang tải danh sách kỳ công năm ${selectedYear}...`}
        emptyState={
          <EmptyState
            title={`Không có dữ liệu kỳ công nào cho năm ${selectedYear}`}
            description="Vui lòng chọn năm khác hoặc làm mới dữ liệu."
          />
        }
        renderRowActions={(period) => {
          const primaryAction: RowActionItem = !period.isPeriodLocked
            ? {
                key: 'lock',
                kind: 'button',
                label: 'Chốt kỳ',
                variant: 'outline',
                icon: <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
                dataTestId: `lock-period-btn-${period.id}`,
                onClick: () => handleOpenLockModal(period),
              }
            : {
                key: 'unlock',
                kind: 'button',
                label: 'Mở khóa kỳ',
                variant: 'outline',
                disabled: !isAdmin,
                title: !isAdmin
                  ? 'Chỉ Quản trị viên mới có quyền mở lại kỳ công đã chốt'
                  : 'Mở lại kỳ công (Bắt buộc nhập lý do)',
                icon: <Unlock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
                dataTestId: `unlock-period-btn-${period.id}`,
                onClick: () => handleOpenUnlockModal(period),
              }

          const overflowActions: RowActionItem[] = [
            {
              key: 'export',
              kind: 'button',
              label: exportingPeriodId === period.id ? 'Đang xuất...' : 'Xuất bảng công',
              title: 'Xuất bảng công kỳ này',
              icon: <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
              disabled: exportingPeriodId === period.id,
              dataTestId: `export-period-btn-${period.id}`,
              onClick: () => void handleExportPeriodReport(period),
            },
          ]

          if (!period.isCurrentSelected) {
            overflowActions.push({
              key: 'select',
              kind: 'button',
              label: 'Chọn kỳ này',
              icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
              dataTestId: `select-period-btn-${period.id}`,
              onClick: () => setSelectedPeriod(period),
            })
          }

          return (
            <TableRowActions
              primaryActions={[primaryAction]}
              overflowActions={overflowActions}
              overflowTriggerTestId={`period-overflow-btn-${period.id}`}
              overflowTriggerAriaLabel={`Thêm thao tác kỳ công tháng ${period.periodMonth}/${period.periodYear}`}
            />
          )
        }}
        pagination={
          !isLoading && totalElements > 0
            ? {
                page: safePage,
                pageSize,
                totalElements,
                totalPages,
                onPageChange: setPage,
                onPageSizeChange: setPageSize,
                pageSizeOptions: [10, 20, 50],
                itemLabel: 'kỳ công',
              }
            : undefined
        }
      />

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
