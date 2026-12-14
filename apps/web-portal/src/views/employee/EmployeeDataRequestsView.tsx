/**
 * EmployeeDataRequestsView: Màn hình Yêu cầu Chủ thể Dữ liệu Cá nhân DSR (UI-17, FR-09).
 *
 * - Hỗ trợ đầy đủ 3 loại DSR chuẩn OpenAPI: ACCESS, CORRECTION, ERASURE.
 * - Tạo yêu cầu mới qua CreateDsrModal (components/consent/CreateDsrModal.tsx).
 * - Hiển thị hạn SLA 72 giờ (dueAt), huy hiệu cảnh báo quá hạn (isOverdue / <24h),
 *   phản hồi reviewNote từ DPO và đủ 4 trạng thái UI (Loading, Success, Empty, Error).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { RefreshCw, Plus, Clock, FileCheck2, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import {
  Button,
  InlineErrorBanner,
  TableSkeleton,
  FilterToolbar,
  PaginationBar,
  EmptyState,
} from '@/components/ui'
import { DsrSlaWarningBadge } from '@/components/compliance'
import { CreateDsrModal } from '@/components/consent'
import { getDsrStatusLabel, getDsrTypeLabel } from '@/constants/domainLabels'
import { useUrlFilterState } from '@/hooks'
import { dataSubjectService } from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { formatDateTime } from '@/utils/date'
import { sanitizePlainText } from '@/utils/security'
import type {
  DataSubjectRequestStatus,
  DataSubjectRequestItem,
} from '@/types'

const STATUS_STYLE_MAP: Record<DataSubjectRequestStatus, { className: string; icon: React.ReactNode }> = {
  RECEIVED: {
    className: 'badge-warning',
    icon: <Clock className="w-3 h-3 shrink-0" />,
  },
  IN_PROGRESS: {
    className: 'badge-info',
    icon: <Loader2 className="w-3 h-3 shrink-0" />,
  },
  FULFILLED: {
    className: 'badge-success',
    icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  },
  REJECTED: {
    className: 'badge-danger',
    icon: <XCircle className="w-3 h-3 shrink-0" />,
  },
}

const DEFAULT_DSR_FILTERS = {
  keyword: '',
  status: 'ALL',
  page: '0',
}

const REPLACE_DSR_KEYS: Array<keyof typeof DEFAULT_DSR_FILTERS> = ['keyword']

export const EmployeeDataRequestsView: React.FC = () => {
  const [requests, setRequests] = useState<DataSubjectRequestItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false)

  // Bộ lọc & phân trang đồng bộ URL (UXE-10)
  const {
    state: urlFilters,
    setFilterValues,
    resetFilters: resetUrlFilters,
  } = useUrlFilterState({
    defaults: DEFAULT_DSR_FILTERS,
    replaceKeys: REPLACE_DSR_KEYS,
  })

  const page = Math.max(0, Number(urlFilters.page) || 0)
  const [totalPages, setTotalPages] = useState(1)
  const [totalElements, setTotalElements] = useState(0)

  const keyword = urlFilters.keyword
  const statusFilter = urlFilters.status || 'ALL'

  const loadRequests = useCallback(async (targetPage = 0) => {
    try {
      setIsLoading(true)
      setErrorMessage(null)
      const data = await dataSubjectService.getEmployeeDataRequests({
        page: targetPage,
        size: 10,
        sort: 'createdAt,desc',
      })
      setRequests(data)
      setTotalPages(data.totalPages ?? 1)
      setTotalElements(data.totalElements ?? data.length)
    } catch (err) {
      const error = normalizeApiError(err)
      setErrorMessage(error.message || 'Không thể tải danh sách yêu cầu dữ liệu.')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadRequests(page)
    }, 0)
    return () => clearTimeout(timer)
  }, [loadRequests, page])

  const filteredRequests = useMemo(() => {
    return requests.filter((item) => {
      const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter
      const kw = keyword.toLowerCase().trim()
      const desc = item.description ?? item.details ?? ''
      const note = item.reviewNote ?? item.adminNote ?? ''
      const typeLabel = getDsrTypeLabel(item.requestType)
      const matchesKeyword =
        !kw ||
        desc.toLowerCase().includes(kw) ||
        typeLabel.toLowerCase().includes(kw) ||
        note.toLowerCase().includes(kw) ||
        String(item.id).includes(kw)
      return matchesStatus && matchesKeyword
    })
  }, [requests, statusFilter, keyword])

  return (
    <div data-testid="employee-data-requests-view" className="space-y-6">
      {/* ── Tiêu đề trang & Tác vụ hàng đầu ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Yêu cầu dữ liệu cá nhân</h1>
          <p className="page-subtitle">
            Thực thi quyền truy cập, chỉnh sửa và xóa dữ liệu cá nhân (thời hạn xử lý 72 giờ).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadRequests(page)}
            disabled={isLoading}
            className="flex items-center gap-2 shrink-0"
          >
            <RefreshCw size={15} className={`shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="open-create-dsr-modal-btn"
            onClick={() => setIsCreateModalOpen(true)}
            className="flex items-center gap-1.5 shrink-0"
          >
            <Plus size={16} className="shrink-0" />
            <span>Tạo yêu cầu dữ liệu</span>
          </Button>
        </div>
      </div>

      {/* ── Bộ lọc tìm kiếm & trạng thái ── */}
      <FilterToolbar>
        <FilterToolbar.Search
          value={keyword}
          onChange={(val) => setFilterValues({ keyword: val }, { replace: true })}
          placeholder="Lọc trên trang hiện tại (nội dung, loại yêu cầu, phản hồi)..."
          aria-label="Lọc trên trang hiện tại theo nội dung, loại yêu cầu, phản hồi"
          maxLength={100}
        />
        <FilterToolbar.Select
          value={statusFilter}
          onChange={(val) => setFilterValues({ status: val, page: '0' })}
          options={[
            { value: 'ALL', label: 'Tất cả trạng thái' },
            { value: 'RECEIVED', label: getDsrStatusLabel('RECEIVED') },
            { value: 'IN_PROGRESS', label: getDsrStatusLabel('IN_PROGRESS') },
            { value: 'FULFILLED', label: getDsrStatusLabel('FULFILLED') },
            { value: 'REJECTED', label: getDsrStatusLabel('REJECTED') },
          ]}
        />
        <FilterToolbar.ActiveCount
          count={(keyword.trim() ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0)}
        />
        <FilterToolbar.Reset
          onClick={() => resetUrlFilters()}
          visible={Boolean(keyword.trim() || statusFilter !== 'ALL')}
        />
      </FilterToolbar>

      {/* ── Bảng Lịch Sử Yêu Cầu (4 trạng thái: Loading / Error / Empty / Success) ── */}
      <div className="card-surface overflow-hidden">
        {errorMessage && (
          <InlineErrorBanner
            testId="dsr-error-banner"
            message={errorMessage}
            onRetry={() => void loadRequests(page)}
            className="rounded-none border-x-0 border-t-0"
          />
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm" data-testid="data-requests-table">
            <thead className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th
                  scope="col"
                  className="py-3 px-4 font-semibold sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
                >
                  Mã YC
                </th>
                <th scope="col" className="py-3 px-4 font-semibold">Loại Yêu Cầu</th>
                <th scope="col" className="py-3 px-4 font-semibold">Nội Dung Chi Tiết</th>
                <th scope="col" className="py-3 px-4 font-semibold">Thời Điểm Gửi</th>
                <th scope="col" className="py-3 px-4 font-semibold">Hạn xử lý 72h</th>
                <th scope="col" className="py-3 px-4 font-semibold">Trạng Thái</th>
                <th scope="col" className="py-3 px-4 font-semibold">Phản hồi xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton columns={7} rows={5} ariaLabel="Đang nạp dữ liệu yêu cầu..." />
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      dataTestId="dsr-empty-state"
                      icon={<FileCheck2 className="w-6 h-6" />}
                      title="Bạn chưa gửi yêu cầu dữ liệu cá nhân nào"
                      description="Bạn có thể gửi yêu cầu truy cập, chỉnh sửa hoặc xóa dữ liệu để Cán bộ bảo vệ dữ liệu xử lý trong vòng 72 giờ."
                      action={
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => setIsCreateModalOpen(true)}
                          className="gap-1.5"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Tạo yêu cầu đầu tiên</span>
                        </Button>
                      }
                    />
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-text-secondary">
                    <p className="font-semibold text-text-secondary">
                      Không tìm thấy yêu cầu dữ liệu cá nhân nào phù hợp
                    </p>
                    <p className="text-xs mt-1">Thử thay đổi bộ lọc tìm kiếm hoặc trạng thái.</p>
                  </td>
                </tr>
              ) : (
                filteredRequests.map((item) => {
                  const statusStyle = STATUS_STYLE_MAP[item.status] || {
                    className: 'badge-info',
                    icon: <Clock className="w-3 h-3 shrink-0" />,
                  }
                  const statusLabel = getDsrStatusLabel(item.status)
                  const descriptionText = sanitizePlainText(
                    item.description || item.details || item.reason || ''
                  )
                  const reviewNoteText = sanitizePlainText(
                    item.reviewNote || item.adminNote || item.responseSummary || ''
                  )
                  const respondedAt = item.respondedAt || item.handledAt || item.completedAt

                  return (
                    <tr
                      key={item.id}
                      data-testid={`data-request-row-${item.id}`}
                      className="table-row-hover group transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-xs text-text-secondary whitespace-nowrap tabular-nums sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]">
                        #{item.id}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-semibold text-text-primary text-xs">
                          {getDsrTypeLabel(item.requestType)}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 max-w-xs truncate text-text-secondary text-xs"
                        title={descriptionText}
                      >
                        {descriptionText || '—'}
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap tabular-nums">
                        {formatDateTime(item.createdAt || item.submittedAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <DsrSlaWarningBadge
                          dueAt={item.dueAt}
                          isOverdue={item.isOverdue}
                          status={item.status}
                          dataTestId={`dsr-sla-badge-${item.id}`}
                        />
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`${statusStyle.className} inline-flex items-center gap-1 shrink-0`}>
                          {statusStyle.icon}
                          <span>{statusLabel}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs max-w-sm">
                        {reviewNoteText ? (
                          <div className="space-y-0.5">
                            <p
                              className="text-text-primary font-medium truncate max-w-sm"
                              title={reviewNoteText}
                            >
                              {reviewNoteText}
                            </p>
                            {respondedAt && (
                              <p className="text-[11px] text-text-secondary whitespace-nowrap tabular-nums">
                                Xử lý lúc: {formatDateTime(respondedAt)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-text-secondary italic">Chưa có phản hồi</span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          pageSize={10}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={(nextPage) => setFilterValues({ page: String(nextPage) })}
          itemLabel="yêu cầu"
        />
      </div>

      {/* Modal tạo yêu cầu DSR mới */}
      <CreateDsrModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={(created) => {
          setRequests((prev) => [created, ...prev])
          setTotalElements((prev) => prev + 1)
        }}
      />
    </div>
  )
}
