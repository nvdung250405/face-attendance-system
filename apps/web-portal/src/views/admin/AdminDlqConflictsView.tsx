/**
 * AdminDlqConflictsView: Xử lý Lỗi Đồng bộ Ngoại tuyến (DLQ) [UI-10, FR-04].
 * Export cả named + default export để tương thích lazy import trong AppRoutes.tsx.
 */

import React, { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, RotateCw, ShieldCheck } from 'lucide-react'
import { Button, FilterToolbar } from '@/components/ui'
import { useDebounce, useUrlFilterState } from '@/hooks'
import {
  DlqConflictDetailDrawer,
  DlqConflictTable,
  ResolveDlqConflictModal,
} from '@/components/dlq'
import { dlqService } from '@/services/dlqService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useAuthStore } from '@/store/authStore'
import type { ConflictStatus, OfflineSyncConflict, SiteItem } from '@/types'

const DLQ_FILTER_DEFAULTS = {
  status: 'OPEN',
  siteId: '',
  kioskId: '',
  page: '0',
}

const DLQ_REPLACE_KEYS: Array<keyof typeof DLQ_FILTER_DEFAULTS> = ['kioskId']

export const AdminDlqConflictsView: React.FC = () => {
  const currentUser = useAuthStore((s) => s.user)

  const { state: urlState, setFilterValues, resetFilters } = useUrlFilterState({
    defaults: DLQ_FILTER_DEFAULTS,
    replaceKeys: DLQ_REPLACE_KEYS,
  })

  const statusFilter = (urlState.status as ConflictStatus | 'ALL') || 'OPEN'
  const siteIdFilter = urlState.siteId
  const page = Math.max(0, Number(urlState.page) || 0)

  const [sites, setSites] = useState<SiteItem[]>([])
  const [kioskIdInput, setKioskIdInput] = useState<string>(urlState.kioskId)
  const debouncedKioskId = useDebounce(kioskIdInput, 350)

  const [conflicts, setConflicts] = useState<OfflineSyncConflict[]>([])
  const [pageSize, setPageSize] = useState(20)
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [detailTarget, setDetailTarget] = useState<OfflineSyncConflict | null>(null)
  const [resolveTarget, setResolveTarget] = useState<OfflineSyncConflict | null>(null)

  useEffect(() => {
    void siteDepartmentService.listSites().then(setSites).catch(() => {})
  }, [])

  useEffect(() => {
    if (debouncedKioskId !== urlState.kioskId) {
      setFilterValues({ kioskId: debouncedKioskId, page: '0' })
    }
  }, [debouncedKioskId, urlState.kioskId, setFilterValues])

  const loadConflicts = useCallback(async () => {
    try {
      setIsLoading(true)
      setErrorMessage(null)
      const res = await dlqService.getConflicts({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        siteId: siteIdFilter ? Number(siteIdFilter) : undefined,
        kioskId: debouncedKioskId.trim() || undefined,
        page,
        size: pageSize,
      })
      setConflicts(res.content || [])
      setTotalElements(res.totalElements ?? 0)
      setTotalPages(Math.max(1, res.totalPages ?? 1))
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message)
    } finally {
      setIsLoading(false)
    }
  }, [statusFilter, siteIdFilter, debouncedKioskId, page, pageSize])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadConflicts()
    })
    return () => {
      active = false
    }
  }, [loadConflicts])

  return (
    <div className="space-y-6" data-testid="admin-dlq-conflicts-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Lỗi Đồng Bộ Ngoại Tuyến</h1>
          <p className="page-subtitle">
            Đối soát và giải tỏa các lượt chấm công ngoại tuyến xung đột từ Kiosk biên
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => void loadConflicts()}
          isLoading={isLoading}
          data-testid="refresh-dlq-btn"
          leftIcon={<RotateCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />}
        >
          Làm mới
        </Button>
      </div>

      {currentUser?.role === 'ADMIN' && (
        <div
          role="status"
          data-testid="dlq-admin-fallback-notice"
          className="p-3.5 rounded-xl bg-indigo-50/80 border border-indigo-200 text-indigo-900 text-xs flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
          <span>
            Bạn đang thao tác dưới vai trò quản trị kỹ thuật. Mọi quyết định giải tỏa xung đột ngoại tuyến sẽ được ghi nhận vào nhật ký kiểm toán với cờ ghi đè thủ công.
          </span>
        </div>
      )}

      {/* Bộ lọc */}
      <FilterToolbar className="flex-wrap gap-3">
        <FilterToolbar.Select
          value={statusFilter}
          onChange={(val) => {
            setFilterValues({ status: val, page: '0' })
          }}
          data-testid="dlq-status-filter"
          aria-label="Lọc theo trạng thái xung đột"
          options={[
            { value: 'OPEN', label: 'Đang mở' },
            { value: 'RESOLVED_MANUAL', label: 'Đã công nhận' },
            { value: 'DISMISSED', label: 'Đã hủy bỏ' },
            { value: 'ALL', label: 'Tất cả trạng thái' },
          ]}
        />

        <FilterToolbar.Select
          value={siteIdFilter}
          onChange={(val) => {
            setFilterValues({ siteId: val, page: '0' })
          }}
          placeholder="Tất cả cơ sở"
          data-testid="dlq-site-filter"
          aria-label="Lọc theo cơ sở"
          options={sites.map((s) => ({
            value: String(s.id),
            label: `${s.siteName} (${s.siteCode})`,
          }))}
        />

        <FilterToolbar.Search
          value={kioskIdInput}
          onChange={(val) => {
            setKioskIdInput(val)
          }}
          data-testid="dlq-kiosk-filter"
          aria-label="Lọc theo mã Kiosk"
          placeholder="Lọc theo mã Kiosk..."
          className="w-48"
        />

        <FilterToolbar.Reset
          visible={statusFilter !== 'OPEN' || Boolean(siteIdFilter || kioskIdInput)}
          onClick={() => {
            setKioskIdInput('')
            resetFilters()
          }}
          label="Đặt lại"
        />
      </FilterToolbar>

      {/* Error */}
      {errorMessage && (
        <div
          role="alert"
          data-testid="dlq-error-alert"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void loadConflicts()}
            className="underline font-semibold text-rose-700 hover:text-rose-900"
          >
            Thử lại
          </Button>
        </div>
      )}

      {/* Bảng dữ liệu */}
      <DlqConflictTable
        conflicts={conflicts}
        isLoading={isLoading}
        page={page}
        pageSize={pageSize}
        totalElements={totalElements}
        totalPages={totalPages}
        onPageChange={(newPage) => setFilterValues({ page: String(newPage) })}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize)
          setFilterValues({ page: '0' })
        }}
        onSelectDetail={(conflict) => setDetailTarget(conflict)}
        onResolve={(conflict) => setResolveTarget(conflict)}
      />

      {/* Drawer chi tiết */}
      <DlqConflictDetailDrawer
        isOpen={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        conflict={detailTarget}
        onResolve={(conflict) => {
          setDetailTarget(null)
          setResolveTarget(conflict)
        }}
      />

      {/* Modal giải tỏa */}
      <ResolveDlqConflictModal
        isOpen={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        conflict={resolveTarget}
        onSubmitResolve={(conflictId, payload) => dlqService.resolveConflict(conflictId, payload)}
        onSuccess={() => void loadConflicts()}
      />
    </div>
  )
}

export default AdminDlqConflictsView
