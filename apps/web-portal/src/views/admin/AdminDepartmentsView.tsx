/**
 * Màn hình Quản lý Phòng ban (AdminDepartmentsView - UI-06, FR-11).
 * Dành cho HR_MANAGER và ADMIN. Hỗ trợ đầy đủ 4 trạng thái UI (Loading, Success, Empty, Error RFC 9457),
 * tìm kiếm, lọc theo cơ sở & trạng thái, phân trang, tạo/chỉnh sửa qua DepartmentFormDrawer và bật/tắt trạng thái.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { CheckCircle2, Edit2, Network, Plus, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  EmptyState,
  FilterToolbar,
  InlineErrorBanner,
  PaginationBar,
  SearchableCombobox,
  Switch,
  TableSkeleton,
  toast,
} from '@/components/ui'
import { DepartmentFormDrawer } from '@/components/organization'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useUrlFilterState } from '@/hooks'
import type { DepartmentItem, SiteItem } from '@/types'

type ActiveStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE'

const DEPARTMENTS_URL_DEFAULTS = { keyword: '', siteId: 'ALL', activeOnly: 'ALL' }

function normalizeActiveStatus(raw: string): ActiveStatusFilter {
  if (raw === 'ACTIVE' || raw === 'true') return 'ACTIVE'
  if (raw === 'INACTIVE' || raw === 'false') return 'INACTIVE'
  return 'ALL'
}

export const AdminDepartmentsView: React.FC = () => {
  const [departments, setDepartments] = useState<DepartmentItem[]>([])
  const [sites, setSites] = useState<SiteItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  const { state: urlState, setFilterValues, resetFilters } = useUrlFilterState({
    defaults: DEPARTMENTS_URL_DEFAULTS,
    replaceKeys: ['keyword'],
  })
  const keyword = urlState.keyword
  const siteFilter = urlState.siteId || 'ALL'
  const statusFilter = normalizeActiveStatus(urlState.activeOnly)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)

  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit'>('create')
  const [selectedDepartment, setSelectedDepartment] = useState<DepartmentItem | null>(null)

  const siteLookup = useMemo(() => {
    const map = new Map<number, SiteItem>()
    sites.forEach((site) => map.set(site.id, site))
    return map
  }, [sites])

  const siteOptions = useMemo(
    () => [
      { value: 'ALL', label: 'Mọi cơ sở' },
      { value: 'GLOBAL', label: 'Dùng chung toàn hệ thống' },
      ...sites.map((site) => ({
        value: String(site.id),
        label: `${site.siteName} (${site.siteCode})`,
      })),
    ],
    [sites]
  )

  const loadDepartmentsAndSites = useCallback(async () => {
    const siteIdNum =
      siteFilter !== 'ALL' && siteFilter !== 'GLOBAL' ? Number(siteFilter) : undefined
    const activeOnly = statusFilter === 'ACTIVE' ? true : undefined
    return Promise.all([
      siteDepartmentService.listDepartments({
        siteId: siteIdNum,
        activeOnly,
      }),
      siteDepartmentService.listSites(),
    ])
  }, [siteFilter, statusFilter])

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setErrorMessage(null)
    try {
      const [deptList, siteList] = await loadDepartmentsAndSites()
      setDepartments(deptList)
      setSites(siteList)
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      setErrorMessage(apiErr.message || 'Không thể tải danh sách phòng ban.')
    } finally {
      setIsLoading(false)
    }
  }, [loadDepartmentsAndSites])

  useEffect(() => {
    let active = true
    loadDepartmentsAndSites()
      .then(([deptList, siteList]) => {
        if (!active) return
        setDepartments(deptList)
        setSites(siteList)
        setErrorMessage(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        const apiErr = normalizeApiError(err)
        setErrorMessage(apiErr.message || 'Không thể tải danh sách phòng ban.')
      })
      .finally(() => {
        if (active) setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [loadDepartmentsAndSites])

  const filteredDepartments = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return departments.filter((dept) => {
      if (siteFilter === 'GLOBAL' && dept.siteId != null) return false
      if (siteFilter !== 'ALL' && siteFilter !== 'GLOBAL' && dept.siteId !== Number(siteFilter)) {
        return false
      }
      if (statusFilter === 'ACTIVE' && !dept.isActive) return false
      if (statusFilter === 'INACTIVE' && dept.isActive) return false
      if (!q) return true
      const siteName = dept.siteId != null ? siteLookup.get(dept.siteId)?.siteName ?? '' : ''
      return (
        dept.departmentCode.toLowerCase().includes(q) ||
        dept.departmentName.toLowerCase().includes(q) ||
        siteName.toLowerCase().includes(q)
      )
    })
  }, [departments, keyword, siteFilter, statusFilter, siteLookup])

  const totalElements = filteredDepartments.length
  const totalPages = Math.max(1, Math.ceil(totalElements / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const paginatedDepartments = useMemo(() => {
    const start = safePage * pageSize
    return filteredDepartments.slice(start, start + pageSize)
  }, [filteredDepartments, safePage, pageSize])

  const hasActiveFilters = Boolean(
    keyword.trim() || siteFilter !== 'ALL' || statusFilter !== 'ALL'
  )

  const handleResetFilters = () => {
    resetFilters()
    setPage(0)
  }

  const handleOpenCreate = () => {
    setSelectedDepartment(null)
    setDrawerMode('create')
    setIsDrawerOpen(true)
  }

  const handleOpenEdit = (dept: DepartmentItem) => {
    setSelectedDepartment(dept)
    setDrawerMode('edit')
    setIsDrawerOpen(true)
  }

  const handleToggleActive = async (dept: DepartmentItem) => {
    if (togglingId === dept.id) return
    setTogglingId(dept.id)
    try {
      const updated = await siteDepartmentService.patchDepartment(dept.id, {
        isActive: !dept.isActive,
      })
      setDepartments((prev) => prev.map((d) => (d.id === dept.id ? updated : d)))
      toast.success(
        updated.isActive
          ? `Đã kích hoạt phòng ban ${updated.departmentName}.`
          : `Đã tạm ngưng phòng ban ${updated.departmentName}.`
      )
    } catch (err: unknown) {
      const apiErr = normalizeApiError(err)
      toast.error(apiErr.message || 'Không thể cập nhật trạng thái phòng ban.')
    } finally {
      setTogglingId(null)
    }
  }

  const handleDrawerSuccess = (saved: DepartmentItem) => {
    toast.success(
      drawerMode === 'create'
        ? `Đã tạo phòng ban ${saved.departmentName} (${saved.departmentCode}).`
        : `Đã cập nhật phòng ban ${saved.departmentName}.`
    )
    void fetchData()
  }

  return (
    <div className="space-y-6" data-testid="admin-departments-view">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Phòng ban</h1>
          <p className="page-subtitle text-slate-600">
            Quản lý cơ cấu phòng ban, liên kết cơ sở trực thuộc và trạng thái sử dụng
          </p>
        </div>
        <Button
          id="btn-add-department"
          data-testid="btn-add-department"
          variant="primary"
          size="md"
          onClick={handleOpenCreate}
          leftIcon={<Plus size={16} strokeWidth={2.2} className="shrink-0" />}
          className="shrink-0"
        >
          Thêm phòng ban
        </Button>
      </div>

      {errorMessage && (
        <InlineErrorBanner
          testId="departments-error-alert"
          message={errorMessage}
          onRetry={() => void fetchData()}
        />
      )}

      <FilterToolbar className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <FilterToolbar.Search
          id="departments-search-input"
          data-testid="departments-search-input"
          value={keyword}
          onChange={(val) => {
            setFilterValues({ keyword: val })
            setPage(0)
          }}
          placeholder="Tìm theo mã phòng ban, tên phòng ban..."
          className="flex-1"
        />
        <SearchableCombobox
          id="departments-site-filter"
          data-testid="departments-site-filter"
          aria-label="Lọc theo cơ sở"
          value={siteFilter === 'ALL' ? '' : siteFilter}
          onChange={(val) => {
            setFilterValues({ siteId: val || 'ALL' })
            setPage(0)
          }}
          placeholder="Mọi cơ sở"
          className="w-full md:w-56"
          options={siteOptions}
        />
        <FilterToolbar.Select
          id="departments-status-filter"
          data-testid="departments-status-filter"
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
          data-testid="departments-reset-filters"
        />
      </FilterToolbar>

      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table
            data-testid="departments-table"
            className="w-full text-left border-collapse text-sm"
          >
            <thead>
              <tr className="bg-slate-50/95 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th scope="col" className="py-3 px-4">
                  Mã phòng ban
                </th>
                <th scope="col" className="py-3 px-4">
                  Tên phòng ban
                </th>
                <th scope="col" className="py-3 px-4">
                  Cơ sở trực thuộc
                </th>
                <th scope="col" className="py-3 px-4">
                  Trạng thái
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Hành động
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton
                  columns={5}
                  rows={4}
                  hasActionColumn
                  ariaLabel="Đang tải danh sách phòng ban..."
                />
              ) : paginatedDepartments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-0">
                    <EmptyState
                      dataTestId="departments-empty-state"
                      icon={<Network className="w-6 h-6" />}
                      title="Chưa có phòng ban nào phù hợp"
                      description={
                        hasActiveFilters
                          ? 'Không tìm thấy phòng ban nào khớp với từ khóa hoặc bộ lọc hiện tại.'
                          : 'Hãy thêm phòng ban đầu tiên để tổ chức hồ sơ nhân sự.'
                      }
                      action={
                        hasActiveFilters ? (
                          <Button type="button" variant="secondary" size="sm" onClick={handleResetFilters}>
                            Đặt lại bộ lọc
                          </Button>
                        ) : (
                          <Button type="button" variant="primary" size="sm" onClick={handleOpenCreate}>
                            Thêm phòng ban
                          </Button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                paginatedDepartments.map((dept) => {
                  const site = dept.siteId != null ? siteLookup.get(dept.siteId) : undefined
                  return (
                    <tr
                      key={dept.id}
                      data-testid={`department-row-${dept.id}`}
                      className="table-row-hover"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-text-primary whitespace-nowrap">
                        {dept.departmentCode}
                      </td>
                      <td className="py-3 px-4 font-medium text-text-primary">
                        {dept.departmentName}
                      </td>
                      <td className="py-3 px-4 text-text-secondary">
                        {site ? (
                          <span>
                            {site.siteName}{' '}
                            <span className="font-mono text-xs text-slate-600">
                              ({site.siteCode})
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500 italic">Dùng chung toàn hệ thống</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {dept.isActive ? (
                          <Badge
                            variant="success"
                            icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                          >
                            Đang hoạt động
                          </Badge>
                        ) : (
                          <Badge
                            variant="neutral"
                            icon={<XCircle className="w-3.5 h-3.5" />}
                          >
                            Ngừng hoạt động
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <Switch
                            aria-label={`Chuyển trạng thái phòng ban ${dept.departmentName}`}
                            checked={dept.isActive}
                            disabled={togglingId === dept.id}
                            onChange={() => void handleToggleActive(dept)}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Chỉnh sửa phòng ban ${dept.departmentName}`}
                            onClick={() => handleOpenEdit(dept)}
                            leftIcon={<Edit2 className="w-4 h-4" />}
                          >
                            Sửa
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

        <PaginationBar
          page={safePage}
          pageSize={pageSize}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={setPage}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize)
            setPage(0)
          }}
          itemLabel="phòng ban"
        />
      </div>

      <DepartmentFormDrawer
        isOpen={isDrawerOpen}
        mode={drawerMode}
        initialData={selectedDepartment}
        sites={sites}
        onClose={() => setIsDrawerOpen(false)}
        onSaveDepartment={async (payload, editingId) => {
          try {
            return editingId != null
              ? await siteDepartmentService.updateDepartment(editingId, payload)
              : await siteDepartmentService.createDepartment(payload)
          } catch (err) {
            throw normalizeApiError(err)
          }
        }}
        onSuccess={handleDrawerSuccess}
      />
    </div>
  )
}

export default AdminDepartmentsView
