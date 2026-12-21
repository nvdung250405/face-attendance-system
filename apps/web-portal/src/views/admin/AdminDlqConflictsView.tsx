/**
 * AdminDlqConflictsView: Xử lý Lỗi Đồng bộ Ngoại tuyến (DLQ) [UI-10, FR-04].
 * Export cả named + default export để tương thích lazy import trong AppRoutes.tsx.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RotateCw } from 'lucide-react'
import { Button, FilterToolbar, InlineErrorBanner, PageHeader, SearchableCombobox } from '@/components/ui'
import { getConflictStatusLabel } from '@/constants/domainLabels'
import { useUrlFilterState } from '@/hooks'
import {
  DlqConflictDetailModal,
  DlqConflictTable,
  ResolveDlqConflictModal,
} from '@/components/dlq'
import { dlqService } from '@/services/dlqService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { complianceAdminService } from '@/services/complianceAdminService'
import { useAuthStore } from '@/store/authStore'
import { normalizeApiError } from '@/services/errorNormalizer'
import type { ConflictStatus, KioskItem, OfflineSyncConflict, SiteItem } from '@/types'

const DLQ_FILTER_DEFAULTS = {
  status: 'OPEN',
  siteId: '',
  kioskId: '',
  page: '0',
}

export const AdminDlqConflictsView: React.FC = () => {
  const { state: urlState, setFilterValues, resetFilters } = useUrlFilterState({
    defaults: DLQ_FILTER_DEFAULTS,
  })

  const role = useAuthStore((s) => s.user?.role)
  const statusFilter = (urlState.status as ConflictStatus | 'ALL') || 'OPEN'
  const siteIdFilter = urlState.siteId
  const kioskIdFilter = urlState.kioskId
  const page = Math.max(0, Number(urlState.page) || 0)

  const [sites, setSites] = useState<SiteItem[]>([])
  const [kiosks, setKiosks] = useState<KioskItem[]>([])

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
    if (role !== 'ADMIN') return
    void complianceAdminService.getKiosks().then(setKiosks).catch(() => {})
  }, [role])

  const siteOptions = useMemo(
    () =>
      sites.map((s) => ({
        value: String(s.id),
        label: `${s.siteName} (${s.siteCode})`,
      })),
    [sites]
  )

  const kioskOptions = useMemo(() => {
    const map = new Map<string, { value: string; label: string; description?: string }>()
    if (role === 'ADMIN') {
      for (const k of kiosks) {
        const code = k.id || k.kioskId || ''
        if (!code) continue
        map.set(code, {
          value: code,
          label: k.locationName ? `${code} — ${k.locationName}` : code,
          description: k.siteName,
        })
      }
    }
    for (const c of conflicts) {
      if (c.kioskId && !map.has(c.kioskId)) {
        map.set(c.kioskId, { value: c.kioskId, label: c.kioskId })
      }
    }
    return Array.from(map.values())
  }, [role, kiosks, conflicts])

  const loadConflicts = useCallback(async () => {
    try {
      setIsLoading(true)
      setErrorMessage(null)
      const res = await dlqService.getConflicts({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        siteId: siteIdFilter ? Number(siteIdFilter) : undefined,
        kioskId: kioskIdFilter.trim() || undefined,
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
  }, [statusFilter, siteIdFilter, kioskIdFilter, page, pageSize])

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
      <PageHeader
        title="Lỗi đồng bộ ngoại tuyến"
        subtitle="Đối soát và xử lý các lượt chấm công ngoại tuyến chưa đồng bộ từ trạm chấm công."
        actions={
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
        }
      />

      {/* Error */}
      {errorMessage && (
        <InlineErrorBanner
          testId="dlq-error-alert"
          message={errorMessage}
          onRetry={() => void loadConflicts()}
        />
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
            { value: 'OPEN', label: getConflictStatusLabel('OPEN') },
            { value: 'RESOLVED_MANUAL', label: getConflictStatusLabel('RESOLVED_MANUAL') },
            { value: 'DISMISSED', label: getConflictStatusLabel('DISMISSED') },
            { value: 'ALL', label: 'Tất cả trạng thái' },
          ]}
        />

        <div className="w-full sm:w-56">
          <SearchableCombobox
            id="dlq-site-filter"
            data-testid="dlq-site-filter"
            size="sm"
            searchable={sites.length > 15}
            value={siteIdFilter}
            onChange={(val) => {
              setFilterValues({ siteId: val, page: '0' })
            }}
            placeholder="Tất cả cơ sở"
            aria-label="Lọc theo cơ sở"
            options={siteOptions}
          />
        </div>

        <div className="w-full sm:w-56">
          <SearchableCombobox
            id="dlq-kiosk-filter"
            data-testid="dlq-kiosk-filter"
            size="sm"
            searchable={kiosks.length > 15}
            value={kioskIdFilter}
            onChange={(val) => {
              setFilterValues({ kioskId: val, page: '0' })
            }}
            placeholder="Tất cả trạm chấm công"
            aria-label="Lọc theo mã trạm chấm công"
            options={kioskOptions}
          />
        </div>

        <FilterToolbar.Reset
          visible={statusFilter !== 'OPEN' || Boolean(siteIdFilter || kioskIdFilter)}
          onClick={() => {
            resetFilters()
          }}
          label="Đặt lại"
        />
      </FilterToolbar>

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

      {/* Modal chi tiết */}
      <DlqConflictDetailModal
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
