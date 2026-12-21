/**
 * EmployeeDataRequestsView: Màn hình Yêu cầu Chủ thể Dữ liệu Cá nhân DSR (UI-17, FR-09).
 *
 * - Hỗ trợ đầy đủ 3 loại DSR chuẩn OpenAPI: ACCESS, CORRECTION, ERASURE.
 * - Tạo yêu cầu mới qua CreateDsrModal (components/consent/CreateDsrModal.tsx).
 * - Bấm dòng hoặc EntityCell mở DsrDetailModal để xem tiến độ & phản hồi DPO.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { RefreshCw, Plus, Clock, FileCheck2, CheckCircle2, XCircle, Loader2 } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  InlineErrorBanner,
  PageHeader,
  type DataTableColumn,
} from '@/components/ui'
import { DsrSlaWarningBadge } from '@/components/compliance'
import { CreateDsrModal, DsrDetailModal } from '@/components/consent'
import { getDsrStatusLabel, getDsrStatusMeta, getDsrTypeLabel } from '@/constants/domainLabels'
import { useUrlFilterState } from '@/hooks'
import { dataSubjectService } from '@/services/dataSubjectService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { formatDateTime } from '@/utils/date'
import { sanitizePlainText } from '@/utils/security'
import type {
  DataSubjectRequestStatus,
  DataSubjectRequestItem,
} from '@/types'

const STATUS_ICON_MAP: Record<DataSubjectRequestStatus, React.ReactNode> = {
  RECEIVED: <Clock className="w-3 h-3 shrink-0" />,
  IN_PROGRESS: <Loader2 className="w-3 h-3 shrink-0" />,
  FULFILLED: <CheckCircle2 className="w-3 h-3 shrink-0" />,
  REJECTED: <XCircle className="w-3 h-3 shrink-0" />,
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
  const [selectedRequest, setSelectedRequest] = useState<DataSubjectRequestItem | null>(null)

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

  const columns = useMemo<DataTableColumn<DataSubjectRequestItem>[]>(
    () => [
      {
        key: 'request',
        header: 'Yêu cầu',
        render: (item) => {
          const descriptionText = sanitizePlainText(
            item.description || item.details || item.reason || ''
          )
          return (
            <EntityCell
              primary={`#${item.id}`}
              secondary={descriptionText || '—'}
              secondaryMono={false}
              onClick={() => setSelectedRequest(item)}
              ariaLabel={`Xem chi tiết yêu cầu #${item.id}`}
            />
          )
        },
      },
      {
        key: 'requestType',
        header: 'Loại yêu cầu',
        cellClassName: 'whitespace-nowrap font-semibold text-text-primary text-xs',
        render: (item) => getDsrTypeLabel(item.requestType),
      },
      {
        key: 'createdAt',
        header: 'Ngày gửi',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap tabular-nums font-mono',
        render: (item) => formatDateTime(item.createdAt || item.submittedAt),
      },
      {
        key: 'dueAt',
        header: 'Hạn phản hồi (72 giờ)',
        cellClassName: 'whitespace-nowrap',
        render: (item) => (
          <DsrSlaWarningBadge
            dueAt={item.dueAt}
            isOverdue={item.isOverdue}
            status={item.status}
            dataTestId={`dsr-sla-badge-${item.id}`}
          />
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: (item) => {
          const statusMeta = getDsrStatusMeta(item.status)
          const statusIcon =
            STATUS_ICON_MAP[item.status] ?? <Clock className="w-3 h-3 shrink-0" />
          return (
            <Badge variant={statusMeta.tone} icon={statusIcon}>
              {statusMeta.label}
            </Badge>
          )
        },
      },
    ],
    []
  )

  return (
    <div data-testid="employee-data-requests-view" className="space-y-6">
      <PageHeader
        testId="employee-data-requests-header"
        title="Yêu cầu dữ liệu cá nhân"
        subtitle="Thực thi quyền truy cập, chỉnh sửa và xóa dữ liệu cá nhân (thời hạn xử lý 72 giờ)."
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void loadRequests(page)}
              disabled={isLoading}
              className="flex items-center gap-2 shrink-0"
            >
              <RefreshCw size={16} className={`shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="md"
              data-testid="open-create-dsr-modal-btn"
              onClick={() => setIsCreateModalOpen(true)}
              className="flex items-center gap-1.5 shrink-0"
            >
              <Plus size={16} className="shrink-0" />
              <span>Tạo yêu cầu mới</span>
            </Button>
          </>
        }
      />

      {errorMessage && (
        <InlineErrorBanner
          testId="dsr-error-banner"
          message={errorMessage}
          onRetry={() => void loadRequests(page)}
        />
      )}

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

      <DataTable
        columns={columns}
        data={filteredRequests}
        rowKey={(item) => item.id}
        rowTestId={(item) => `data-request-row-${item.id}`}
        tableTestId="data-requests-table"
        isLoading={isLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp dữ liệu yêu cầu..."
        onRowClick={(item) => setSelectedRequest(item)}
        emptyState={
          requests.length === 0 ? (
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
                  <span>Tạo yêu cầu mới</span>
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="Không tìm thấy yêu cầu dữ liệu cá nhân nào phù hợp"
              description="Thử thay đổi bộ lọc tìm kiếm hoặc trạng thái."
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => resetUrlFilters()}
                >
                  Đặt lại bộ lọc
                </Button>
              }
            />
          )
        }
        pagination={{
          page,
          pageSize: 10,
          totalElements,
          totalPages,
          onPageChange: (nextPage) => setFilterValues({ page: String(nextPage) }),
          itemLabel: 'yêu cầu',
        }}
      />

      <CreateDsrModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={(created) => {
          setRequests((prev) => [created, ...prev])
          setTotalElements((prev) => prev + 1)
        }}
      />

      <DsrDetailModal
        request={selectedRequest}
        onClose={() => setSelectedRequest(null)}
      />
    </div>
  )
}
