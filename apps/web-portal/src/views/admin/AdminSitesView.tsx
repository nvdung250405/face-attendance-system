/**
 * Màn hình Quản lý Cơ sở (AdminSitesView - UI-05, FR-11).
 * Độc quyền vai trò ADMIN. Hỗ trợ đầy đủ 4 trạng thái UI (Loading, Success, Empty, Error RFC 9457),
 * tìm kiếm, lọc trạng thái, phân trang, tạo/chỉnh sửa qua SiteFormDrawer và bật/tắt trạng thái hoạt động.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Building2, CheckCircle2, Edit2, PauseCircle, Plus, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  InlineErrorBanner,
  PageHeader,
  TableRowActions,
  toast,
  type DataTableColumn,
} from '@/components/ui'
import { SiteFormModal } from '@/components/organization'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { queryClient, siteKeys } from '@/services/queryClient'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useUrlFilterState } from '@/hooks'
import type { SiteItem } from '@/types'

type ActiveStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE'

const SITES_URL_DEFAULTS = { keyword: '', activeOnly: 'ALL' }

function normalizeActiveStatus(raw: string): ActiveStatusFilter {
  if (raw === 'ACTIVE' || raw === 'true') return 'ACTIVE'
  if (raw === 'INACTIVE' || raw === 'false') return 'INACTIVE'
  return 'ALL'
}

export const AdminSitesView: React.FC = () => {
  const [sites, setSites] = useState<SiteItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  const { state: urlState, setFilterValues, resetFilters } = useUrlFilterState({
    defaults: SITES_URL_DEFAULTS,
    replaceKeys: ['keyword'],
  })
  const keyword = urlState.keyword
  const statusFilter = normalizeActiveStatus(urlState.activeOnly)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)

  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create')
  const [selectedSite, setSelectedSite] = useState<SiteItem | null>(null)

  const loadSites = useCallback(async () => {
    const activeOnly = statusFilter === 'ACTIVE' ? true : undefined
    return siteDepartmentService.listSites(activeOnly)
  }, [statusFilter])

  const fetchSites = useCallback(async () => {
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const data = await loadSites()
      setSites(data)
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setErrorMessage(apiErr.message || 'Không thể tải danh sách cơ sở.')
    } finally {
      setIsLoading(false)
    }
  }, [loadSites])

  useEffect(() => {
    let active = true
    loadSites()
      .then((data) => {
        if (!active) return
        setSites(data)
        setErrorMessage(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        const apiErr = normalizeApiError(err)
        setErrorMessage(apiErr.message || 'Không thể tải danh sách cơ sở.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [loadSites])

  const filteredSites = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return sites.filter((site) => {
      if (statusFilter === 'ACTIVE' && !site.isActive) return false
      if (statusFilter === 'INACTIVE' && site.isActive) return false
      if (!q) return true
      return (
        site.siteCode.toLowerCase().includes(q) ||
        site.siteName.toLowerCase().includes(q) ||
        site.timezone.toLowerCase().includes(q)
      )
    })
  }, [sites, keyword, statusFilter])

  const totalElements = filteredSites.length
  const totalPages = Math.max(1, Math.ceil(totalElements / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const paginatedSites = useMemo(() => {
    const start = safePage * pageSize
    return filteredSites.slice(start, start + pageSize)
  }, [filteredSites, safePage, pageSize])

  const hasActiveFilters = Boolean(keyword.trim() || statusFilter !== 'ALL')

  const handleResetFilters = () => {
    resetFilters()
    setPage(0)
  }

  const handleOpenCreate = () => {
    setSelectedSite(null)
    setDrawerMode('create')
    setIsDrawerOpen(true)
  }

  const handleOpenEdit = (site: SiteItem) => {
    setSelectedSite(site)
    setDrawerMode('edit')
    setIsDrawerOpen(true)
  }

  const handleToggleActive = async (site: SiteItem) => {
    if (togglingId === site.id) return
    setTogglingId(site.id)
    try {
      const updated = await siteDepartmentService.patchSite(site.id, {
        isActive: !site.isActive,
      })
      setSites((prev) => prev.map((s) => (s.id === site.id ? updated : s)))
      void queryClient.invalidateQueries({ queryKey: siteKeys.all })
      toast.success(
        updated.isActive
          ? `Đã kích hoạt cơ sở ${updated.siteName}.`
          : `Đã tạm ngưng cơ sở ${updated.siteName}.`
      )
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      toast.error(apiErr.message || 'Không thể cập nhật trạng thái cơ sở.')
    } finally {
      setTogglingId(null)
    }
  }

  const handleDrawerSuccess = (saved: SiteItem) => {
    void queryClient.invalidateQueries({ queryKey: siteKeys.all })
    toast.success(
      drawerMode === 'create'
        ? `Đã tạo cơ sở ${saved.siteName} (${saved.siteCode}).`
        : `Đã cập nhật cơ sở ${saved.siteName}.`
    )
    void fetchSites()
  }

  const siteColumns: DataTableColumn<SiteItem>[] = [
    {
      key: 'site',
      header: 'Cơ sở',
      render: (site) => (
        <EntityCell
          primary={site.siteName}
          secondary={site.siteCode}
          onClick={() => handleOpenEdit(site)}
          ariaLabel={`Chỉnh sửa cơ sở ${site.siteName}`}
        />
      ),
    },
    {
      key: 'timezone',
      header: 'Múi giờ',
      render: (site) => (
        <span className="font-mono text-xs text-text-secondary">{site.timezone}</span>
      ),
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (site) =>
        site.isActive ? (
          <Badge variant="success" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
            Đang hoạt động
          </Badge>
        ) : (
          <Badge variant="neutral" icon={<XCircle className="w-3.5 h-3.5" />}>
            Ngừng hoạt động
          </Badge>
        ),
    },
  ]

  return (
    <div className="space-y-6" data-testid="admin-sites-view">
      <PageHeader
        title="Quản lý cơ sở"
        subtitle="Cấu hình danh sách chi nhánh, múi giờ chuẩn và trạng thái hoạt động toàn hệ thống"
        actions={
          <Button
            id="btn-add-site"
            data-testid="btn-add-site"
            variant="primary"
            size="md"
            onClick={handleOpenCreate}
            leftIcon={<Plus size={16} strokeWidth={2.2} className="shrink-0" />}
            className="shrink-0"
          >
            Thêm cơ sở
          </Button>
        }
      />

      {errorMessage && (
        <InlineErrorBanner
          testId="sites-error-alert"
          message={errorMessage}
          onRetry={() => void fetchSites()}
        />
      )}

      <FilterToolbar className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <FilterToolbar.Search
          id="sites-search-input"
          data-testid="sites-search-input"
          value={keyword}
          onChange={(val) => {
            setFilterValues({ keyword: val })
            setPage(0)
          }}
          placeholder="Tìm theo mã cơ sở, tên cơ sở hoặc múi giờ..."
          className="flex-1"
        />
        <FilterToolbar.Select
          id="sites-status-filter"
          data-testid="sites-status-filter"
          aria-label="Lọc theo trạng thái hoạt động"
          value={statusFilter}
          onChange={(val) => {
            setFilterValues({ activeOnly: val })
            setPage(0)
          }}
          options={[
            { value: 'ALL', label: 'Mọi trạng thái' },
            { value: 'ACTIVE', label: 'Đang hoạt động' },
            { value: 'INACTIVE', label: 'Ngừng hoạt động' },
          ]}
        />
        <FilterToolbar.Reset
          visible={hasActiveFilters}
          onClick={handleResetFilters}
          data-testid="sites-reset-filters"
        />
      </FilterToolbar>

      <DataTable
        tableTestId="sites-table"
        columns={siteColumns}
        data={paginatedSites}
        rowKey={(site) => site.id}
        rowTestId={(site) => `site-row-${site.id}`}
        onRowClick={handleOpenEdit}
        isLoading={isLoading}
        skeletonRows={4}
        loadingLabel="Đang tải danh sách cơ sở..."
        emptyState={
          <EmptyState
            dataTestId="sites-empty-state"
            icon={<Building2 className="w-6 h-6" />}
            title="Chưa có cơ sở nào phù hợp"
            description={
              hasActiveFilters
                ? 'Không tìm thấy cơ sở nào khớp với từ khóa hoặc bộ lọc hiện tại.'
                : 'Hãy thêm cơ sở đầu tiên để bắt đầu gán phòng ban, nhân sự và trạm chấm công.'
            }
            action={
              hasActiveFilters ? (
                <Button type="button" variant="secondary" size="sm" onClick={handleResetFilters}>
                  Đặt lại bộ lọc
                </Button>
              ) : (
                <Button type="button" variant="primary" size="sm" onClick={handleOpenCreate}>
                  Thêm cơ sở
                </Button>
              )
            }
          />
        }
        renderRowActions={(site) => (
          <TableRowActions
            primaryActions={[
              {
                key: 'edit',
                kind: 'icon',
                label: 'Sửa',
                title: 'Chỉnh sửa cơ sở',
                ariaLabel: `Chỉnh sửa cơ sở ${site.siteName}`,
                icon: <Edit2 className="w-4 h-4" />,
                dataTestId: `site-edit-btn-${site.id}`,
                onClick: () => handleOpenEdit(site),
              },
              {
                key: 'toggle',
                kind: 'icon',
                label: site.isActive ? 'Tạm ngưng' : 'Kích hoạt',
                title: site.isActive ? 'Tạm ngưng cơ sở' : 'Kích hoạt cơ sở',
                ariaLabel: `${site.isActive ? 'Tạm ngưng' : 'Kích hoạt'} cơ sở ${site.siteName}`,
                icon: site.isActive ? (
                  <PauseCircle className="w-4 h-4" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                ),
                tone: site.isActive ? 'danger' : 'default',
                disabled: togglingId === site.id,
                dataTestId: `site-toggle-btn-${site.id}`,
                onClick: () => void handleToggleActive(site),
              },
            ]}
          />
        )}
        pagination={{
          page: safePage,
          pageSize,
          totalElements,
          totalPages,
          onPageChange: setPage,
          onPageSizeChange: (nextSize) => {
            setPageSize(nextSize)
            setPage(0)
          },
          itemLabel: 'cơ sở',
        }}
      />

      <SiteFormModal
        isOpen={isDrawerOpen}
        mode={drawerMode}
        initialData={selectedSite}
        onClose={() => setIsDrawerOpen(false)}
        onSaveSite={async (payload, editingId) => {
          try {
            return editingId != null
              ? await siteDepartmentService.updateSite(editingId, payload)
              : await siteDepartmentService.createSite(payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onSuccess={handleDrawerSuccess}
      />
    </div>
  )
}

export default AdminSitesView
