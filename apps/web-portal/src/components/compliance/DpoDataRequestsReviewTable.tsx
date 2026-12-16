/**
 * DpoDataRequestsReviewTable: Bảng thẩm tra Yêu cầu Chủ thể Dữ liệu DSR [UI-13, FR-09].
 * - Tuân thủ SoD (NFR-15): chỉ DPO có quyền ghi (PATCH /api/v1/dpo/data-requests/{id}); ADMIN chỉ đọc.
 * - Hỗ trợ 3 loại DSR: ACCESS, CORRECTION, ERASURE.
 * - Hiển thị DsrSlaWarningBadge (cảnh báo quá hạn / sắp đến hạn 72 giờ).
 */

import React, { useCallback, useMemo, useState } from 'react'
import { Lock, CheckCircle2, Loader2, XCircle, Clock, Search, RotateCcw } from 'lucide-react'
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  InlineErrorBanner,
  SearchableCombobox,
  TableRowActions,
  type DataTableColumn,
  type SearchableComboboxOption,
} from '@/components/ui'
import { DsrSlaWarningBadge } from './DsrSlaWarningBadge'
import { DsrReviewModal } from './DsrReviewModal'
import { useDpoDataRequestReview } from '@/hooks/useDpoDataRequestReview'
import {
  getDsrStatusLabel,
  getDsrStatusMeta,
  getDsrTypeLabel,
  getDsrTypeMeta,
  type GlossaryTone,
} from '@/constants/domainLabels'
import type {
  DataSubjectRequestItem,
  DataSubjectRequestStatus,
  DataSubjectRequestType,
  UpdateDataSubjectRequest,
} from '@/types'

interface DpoDataRequestsReviewTableProps {
  dataRequests: DataSubjectRequestItem[]
  isLoading: boolean
  canEdit?: boolean
  onUpdateStatus?: (id: number, data: UpdateDataSubjectRequest) => Promise<void>
  filterStatus?: DataSubjectRequestStatus | ''
  onChangeFilterStatus?: (status: DataSubjectRequestStatus | '') => void
  filterRequestType?: DataSubjectRequestType | ''
  onChangeFilterRequestType?: (type: DataSubjectRequestType | '') => void
  filterOverdueOnly?: boolean
  onChangeFilterOverdueOnly?: (overdueOnly: boolean) => void
  onFilterSubmit?: (e: React.FormEvent) => void
  onResetFilter?: () => void
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onRefresh?: () => void
}

const TONE_TO_BADGE_VARIANT: Record<GlossaryTone, 'success' | 'info' | 'danger' | 'warning' | 'neutral'> = {
  success: 'success',
  info: 'info',
  danger: 'danger',
  warning: 'warning',
  neutral: 'neutral',
}

function getRequestTypeBadge(type: string): {
  label: string
  variant: 'info' | 'warning' | 'danger' | 'neutral'
} {
  const meta = getDsrTypeMeta(type)
  const mappedVariant = TONE_TO_BADGE_VARIANT[meta.tone]
  return {
    label: meta.label || getDsrTypeLabel(type),
    variant: mappedVariant === 'success' ? 'info' : mappedVariant,
  }
}

function getStatusBadge(status: string): {
  label: string
  variant: 'success' | 'info' | 'danger' | 'warning' | 'neutral'
  icon: React.ReactNode
} {
  const meta = getDsrStatusMeta(status)
  const label = meta.label || getDsrStatusLabel(status)
  switch (status) {
    case 'FULFILLED':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
      }
    case 'IN_PROGRESS':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <Loader2 className="w-3 h-3 shrink-0" />,
      }
    case 'REJECTED':
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <XCircle className="w-3 h-3 shrink-0" />,
      }
    case 'RECEIVED':
    default:
      return {
        label,
        variant: TONE_TO_BADGE_VARIANT[meta.tone],
        icon: <Clock className="w-3 h-3 shrink-0" />,
      }
  }
}

export const DpoDataRequestsReviewTable: React.FC<DpoDataRequestsReviewTableProps> = ({
  dataRequests,
  isLoading,
  canEdit = true,
  onUpdateStatus,
  filterStatus = '',
  onChangeFilterStatus,
  filterRequestType = '',
  onChangeFilterRequestType,
  filterOverdueOnly = false,
  onChangeFilterOverdueOnly,
  onFilterSubmit,
  onResetFilter,
  page = 0,
  pageSize = 20,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  const effectiveTotal = totalElements ?? dataRequests.length
  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(effectiveTotal / pageSize))
  const { updateDataRequestStatus } = useDpoDataRequestReview()

  const [selectedRequest, setSelectedRequest] = useState<DataSubjectRequestItem | null>(null)

  const handleOpenReviewModal = useCallback(
    (item: DataSubjectRequestItem) => {
      if (!canEdit) return
      setSelectedRequest(item)
    },
    [canEdit]
  )

  const handleSubmitReview = async (id: number, payload: UpdateDataSubjectRequest) => {
    if (onUpdateStatus) {
      await onUpdateStatus(id, payload)
    } else {
      await updateDataRequestStatus(id, payload)
    }
  }

  const statusFilterOptions = useMemo<SearchableComboboxOption[]>(
    () => [
      { value: '', label: 'Tất cả trạng thái' },
      { value: 'RECEIVED', label: getDsrStatusLabel('RECEIVED') },
      { value: 'IN_PROGRESS', label: getDsrStatusLabel('IN_PROGRESS') },
      { value: 'FULFILLED', label: getDsrStatusLabel('FULFILLED') },
      { value: 'REJECTED', label: getDsrStatusLabel('REJECTED') },
    ],
    []
  )

  const requestTypeFilterOptions = useMemo<SearchableComboboxOption[]>(
    () => [
      { value: '', label: 'Tất cả loại yêu cầu' },
      { value: 'ACCESS', label: getDsrTypeLabel('ACCESS') },
      { value: 'CORRECTION', label: getDsrTypeLabel('CORRECTION') },
      { value: 'ERASURE', label: getDsrTypeLabel('ERASURE') },
    ],
    []
  )

  const columns = useMemo<DataTableColumn<DataSubjectRequestItem>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự / Mã yêu cầu',
        render: (item) => {
          const empCode =
            item.employeeCode || `NV-${item.userId ?? item.employeeId ?? item.id}`
          return (
            <EntityCell
              primary={item.fullName || empCode}
              secondary={`#${item.id} • ${empCode}`}
              onClick={canEdit ? () => handleOpenReviewModal(item) : undefined}
            />
          )
        },
      },
      {
        key: 'requestType',
        header: 'Loại yêu cầu',
        cellClassName: 'whitespace-nowrap',
        render: (item) => {
          const typeBadge = getRequestTypeBadge(item.requestType)
          return <Badge variant={typeBadge.variant}>{typeBadge.label}</Badge>
        },
      },
      {
        key: 'sla',
        header: 'Hạn xử lý (72 giờ)',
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
          const statusBadge = getStatusBadge(item.status)
          return (
            <Badge variant={statusBadge.variant} icon={statusBadge.icon}>
              {statusBadge.label}
            </Badge>
          )
        },
      },
    ],
    [canEdit, handleOpenReviewModal]
  )

  return (
    <div className="space-y-4">
      {!canEdit && (
        <InlineErrorBanner
          tone="info"
          testId="dsr-readonly-banner"
          message="Chế độ chỉ đọc: Chỉ cán bộ bảo vệ dữ liệu mới có quyền thẩm tra và cập nhật yêu cầu dữ liệu cá nhân."
        />
      )}

      {onFilterSubmit && (
        <form onSubmit={onFilterSubmit} data-testid="dpo-dsr-filter-form">
          <FilterToolbar className="items-end">
            <div className="w-full sm:w-48">
              <label
                htmlFor="dsr-filter-status"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Trạng thái yêu cầu
              </label>
              <SearchableCombobox
                id="dsr-filter-status"
                data-testid="dsr-filter-status-select"
                size="sm"
                searchable={false}
                value={filterStatus}
                onChange={(val) =>
                  onChangeFilterStatus?.(val as DataSubjectRequestStatus | '')
                }
                options={statusFilterOptions}
                placeholder="Tất cả trạng thái"
              />
            </div>

            <div className="w-full sm:w-48">
              <label
                htmlFor="dsr-filter-type"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Loại yêu cầu
              </label>
              <SearchableCombobox
                id="dsr-filter-type"
                data-testid="dsr-filter-type-select"
                size="sm"
                searchable={false}
                value={filterRequestType}
                onChange={(val) =>
                  onChangeFilterRequestType?.(val as DataSubjectRequestType | '')
                }
                options={requestTypeFilterOptions}
                placeholder="Tất cả loại yêu cầu"
              />
            </div>

            <div className="flex items-center h-9">
              <Checkbox
                id="dsr-filter-overdue-only"
                data-testid="dsr-filter-overdue-checkbox"
                checked={filterOverdueOnly}
                onChange={(e) => onChangeFilterOverdueOnly?.(e.target.checked)}
                label="Chỉ mục sắp quá hạn hoặc quá hạn"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-testid="dsr-search-btn"
                leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
                className="w-auto h-9"
              >
                Tìm kiếm
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="dsr-reset-btn"
                onClick={onResetFilter}
                leftIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
                className="w-auto h-9"
              >
                Đặt lại
              </Button>
            </div>
          </FilterToolbar>
        </form>
      )}

      <DataTable
        columns={columns}
        data={dataRequests}
        rowKey={(item) => item.id}
        rowTestId={(item) => `data-request-row-${item.id}`}
        tableTestId="dpo-data-requests-table"
        isLoading={isLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp danh sách yêu cầu quyền dữ liệu..."
        headerSlot={
          <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
            <h2 className="text-sm font-bold text-slate-900">
              Yêu cầu về quyền chủ thể dữ liệu
            </h2>
            <p className="text-xs text-slate-500">
              Thẩm tra và cập nhật kết quả xử lý các yêu cầu liên quan đến thông tin cá nhân và dữ liệu sinh trắc học
            </p>
          </div>
        }
        emptyState={
          <EmptyState
            dataTestId="dpo-dsr-empty-state"
            title="Chưa có yêu cầu quyền chủ thể dữ liệu nào"
            description="Các yêu cầu truy cập, đính chính hoặc xóa dữ liệu từ nhân sự sẽ hiển thị tại đây."
            action={
              <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
                Tải lại dữ liệu
              </Button>
            }
          />
        }
        renderRowActions={(item) => (
          <TableRowActions
            primaryActions={
              canEdit
                ? [
                    {
                      key: 'review',
                      kind: 'button',
                      label: 'Xử lý',
                      variant: 'secondary',
                      onClick: () => handleOpenReviewModal(item),
                      dataTestId: `review-request-btn-${item.id}`,
                    },
                  ]
                : []
            }
            statusFallback={
              <Badge
                variant="neutral"
                icon={<Lock className="w-3 h-3 shrink-0" />}
                data-testid={`dsr-readonly-badge-${item.id}`}
                title="Chỉ cán bộ bảo vệ dữ liệu mới có quyền xử lý yêu cầu này"
              >
                Chỉ đọc
              </Badge>
            }
          />
        )}
        pagination={{
          page,
          pageSize,
          totalElements: effectiveTotal,
          totalPages: effectiveTotalPages,
          onPageChange: onPageChange ?? (() => {}),
          onPageSizeChange,
          pageSizeOptions: [10, 20, 50, 100],
          itemLabel: 'yêu cầu',
        }}
      />

      <DsrReviewModal
        selectedRequest={selectedRequest}
        canEdit={canEdit}
        onClose={() => setSelectedRequest(null)}
        onSubmitReview={handleSubmitReview}
      />
    </div>
  )
}
