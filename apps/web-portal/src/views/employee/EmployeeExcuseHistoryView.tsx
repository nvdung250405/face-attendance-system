/**
 * EmployeeExcuseHistoryView: Màn hình Danh Sách & Theo Dõi Đơn Giải Trình Công Của Nhân Viên (UI-16, FR-15).
 *
 * - Hỗ trợ lọc trạng thái, tìm kiếm, phân trang (GET /employee/excuse-requests).
 * - Gửi đơn giải trình ADJUST_PUNCH hoặc MISSING_PUNCH qua SubmitExcuseModal
 *   (tải danh sách lượt chấm công từ attendanceService.getMyAttendance).
 * - Xem chi tiết đơn qua ExcuseDetailDrawer khi bấm dòng hoặc EntityCell.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  FileQuestion,
  RotateCw,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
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
import { getExcuseStatusLabel, getExcuseTypeLabel, getPunchTypeLabel } from '@/constants/domainLabels'
import { useUrlFilterState } from '@/hooks'
import { excuseService } from '@/services/excuseService'
import { attendanceService } from '@/services/attendanceService'
import { normalizeApiError } from '@/services/errorNormalizer'
import {
  SubmitExcuseModal,
  ExcuseDetailDrawer,
  type ExcusePunchOption,
} from '@/components/excuse'
import { formatDate, formatDateTime, formatTime, toHanoiDateISO } from '@/utils/date'
import { sanitizePlainText } from '@/utils/security'
import type { ExcuseRequestItem, ExcuseRequestStatus } from '@/types'

const DEFAULT_EXCUSE_FILTERS = {
  keyword: '',
  status: 'ALL',
  page: '0',
}

const REPLACE_EXCUSE_KEYS: Array<keyof typeof DEFAULT_EXCUSE_FILTERS> = ['keyword']

export const EmployeeExcuseHistoryView: React.FC = () => {
  const [requests, setRequests] = useState<ExcuseRequestItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false)
  const [punchOptions, setPunchOptions] = useState<ExcusePunchOption[]>([])
  const [selectedRequest, setSelectedRequest] = useState<ExcuseRequestItem | null>(null)

  const {
    state: urlFilters,
    setFilterValues,
    resetFilters: resetUrlFilters,
  } = useUrlFilterState({
    defaults: DEFAULT_EXCUSE_FILTERS,
    replaceKeys: REPLACE_EXCUSE_KEYS,
  })
  const keyword = urlFilters.keyword
  const selectedStatus = (urlFilters.status as ExcuseRequestStatus | 'ALL') || 'ALL'

  const page = Math.max(0, Number(urlFilters.page) || 0)
  const [totalPages, setTotalPages] = useState(1)
  const [totalElements, setTotalElements] = useState(0)

  const handleOpenSubmitModal = async () => {
    setIsSubmitModalOpen(true)
    try {
      const res = await attendanceService.getMyAttendance({
        page: 0,
        size: 30,
        sort: 'punchTimestamp,desc',
      })
      const opts: ExcusePunchOption[] = (res?.content || []).map((log) => {
        const dateIso = log.workDate || toHanoiDateISO(log.punchTimestamp)
        const timeStr = formatTime(log.punchTimestamp)
        const typeLabel = getPunchTypeLabel(log.punchType)
        return {
          logId: log.id,
          label: `${dateIso} — ${typeLabel} (${timeStr})`,
          punchTime: timeStr,
          date: dateIso,
          punchType: log.punchType,
        }
      })
      setPunchOptions(opts)
    } catch {
      setPunchOptions([])
    }
  }

  const fetchMyExcuses = useCallback(
    async (targetPage = 0, statusFilter: ExcuseRequestStatus | 'ALL' = selectedStatus) => {
      setIsLoading(true)
      setErrorMessage(null)
      try {
        const res = await excuseService.getMyExcuseRequests({
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          page: targetPage,
          size: 10,
          sort: 'createdAt,desc',
        })
        setRequests(res.content || [])
        setTotalPages(res.totalPages || 1)
        setTotalElements(res.totalElements || 0)
      } catch (err: unknown) {
        const errorObj = normalizeApiError(err)
        setErrorMessage(errorObj.message || 'Không thể tải danh sách đơn giải trình.')
      } finally {
        setIsLoading(false)
      }
    },
    [selectedStatus]
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMyExcuses(page, selectedStatus)
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchMyExcuses, page, selectedStatus])

  const filteredRequests = useMemo(() => {
    const kw = keyword.toLowerCase().trim()
    if (!kw) return requests
    return requests.filter((item) => {
      return (
        item.reason?.toLowerCase().includes(kw) ||
        item.targetDate?.includes(kw) ||
        String(item.id).includes(kw)
      )
    })
  }, [requests, keyword])

  const renderStatusBadge = (status: ExcuseRequestStatus) => {
    const label = getExcuseStatusLabel(status)
    switch (status) {
      case 'PENDING':
        return (
          <Badge variant="warning" icon={<Clock className="w-3 h-3 shrink-0" />}>
            {label}
          </Badge>
        )
      case 'APPROVED':
        return (
          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}>
            {label}
          </Badge>
        )
      case 'REJECTED':
        return (
          <Badge variant="danger" icon={<XCircle className="w-3 h-3 shrink-0" />}>
            {label}
          </Badge>
        )
    }
  }

  const columns = useMemo<DataTableColumn<ExcuseRequestItem>[]>(
    () => [
      {
        key: 'excuse',
        header: 'Đơn giải trình',
        render: (item) => (
          <EntityCell
            primary={`#${item.id}`}
            secondary={sanitizePlainText(item.reason) || getPunchTypeLabel(item.punchType)}
            secondaryMono={false}
            onClick={() => setSelectedRequest(item)}
            ariaLabel={`Xem chi tiết đơn giải trình #${item.id}`}
          />
        ),
      },
      {
        key: 'excuseType',
        header: 'Loại đơn',
        cellClassName: 'whitespace-nowrap text-xs',
        render: (item) => (
          <div>
            <div className="font-semibold text-text-primary">
              {getExcuseTypeLabel(item.excuseType)}
            </div>
            <div className="text-2xs text-text-secondary">
              {getPunchTypeLabel(item.punchType)}
            </div>
          </div>
        ),
      },
      {
        key: 'targetDate',
        header: 'Ngày công',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap font-mono tabular-nums',
        render: (item) => (item.targetDate ? formatDate(item.targetDate) : '—'),
      },
      {
        key: 'requestedPunchTimestamp',
        header: 'Giờ đề xuất',
        cellClassName: 'font-mono text-emerald-700 font-semibold whitespace-nowrap tabular-nums text-xs',
        render: (item) =>
          item.requestedPunchTimestamp ? formatDateTime(item.requestedPunchTimestamp) : '—',
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: (item) => renderStatusBadge(item.status),
      },
    ],
    []
  )

  return (
    <div data-testid="employee-excuse-history-view" className="space-y-6">
      <PageHeader
        testId="employee-excuse-history-header"
        title="Đơn giải trình của tôi"
        subtitle={
          <>
            Theo dõi tiến độ phê duyệt đơn điều chỉnh công và bổ sung lượt thiếu (Tổng:{' '}
            <span className="font-semibold text-text-primary">{totalElements}</span> đơn).
          </>
        }
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => void fetchMyExcuses(page, selectedStatus)}
              disabled={isLoading}
              className="gap-1.5"
            >
              <RotateCw className={`w-4 h-4 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Làm mới</span>
            </Button>

            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => void handleOpenSubmitModal()}
              data-testid="create-excuse-btn"
              className="gap-1.5"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Gửi đơn giải trình</span>
            </Button>
          </>
        }
      />

      {errorMessage && (
        <InlineErrorBanner
          message={errorMessage}
          onRetry={() => void fetchMyExcuses(page, selectedStatus)}
        />
      )}

      <FilterToolbar>
        <FilterToolbar.Search
          value={keyword}
          onChange={(val) => setFilterValues({ keyword: val }, { replace: true })}
          placeholder="Lọc trên trang hiện tại (lý do, ngày công, mã đơn)..."
          aria-label="Lọc trên trang hiện tại theo lý do, ngày công, mã đơn"
          maxLength={100}
        />
        <FilterToolbar.Select
          value={selectedStatus}
          onChange={(val) => setFilterValues({ status: val, page: '0' })}
          options={[
            { value: 'ALL', label: 'Tất cả trạng thái' },
            { value: 'PENDING', label: getExcuseStatusLabel('PENDING') },
            { value: 'APPROVED', label: getExcuseStatusLabel('APPROVED') },
            { value: 'REJECTED', label: getExcuseStatusLabel('REJECTED') },
          ]}
        />
        <FilterToolbar.ActiveCount
          count={(keyword.trim() ? 1 : 0) + (selectedStatus !== 'ALL' ? 1 : 0)}
        />
        <FilterToolbar.Reset
          onClick={() => resetUrlFilters()}
          visible={Boolean(keyword.trim() || selectedStatus !== 'ALL')}
        />
      </FilterToolbar>

      <DataTable
        columns={columns}
        data={filteredRequests}
        rowKey={(item) => item.id}
        tableTestId="employee-excuses-table"
        isLoading={isLoading}
        skeletonRows={5}
        loadingLabel="Đang tải danh sách đơn giải trình..."
        onRowClick={(item) => setSelectedRequest(item)}
        emptyState={
          <EmptyState
            icon={<FileQuestion className="w-6 h-6" />}
            title="Chưa có đơn giải trình nào"
            description="Khi bạn cần điều chỉnh giờ công hoặc bổ sung lượt thiếu, hãy nộp đơn tại đây để bộ phận nhân sự phê duyệt."
            action={
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleOpenSubmitModal()}
                className="gap-1.5"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Gửi đơn giải trình</span>
              </Button>
            }
          />
        }
        pagination={{
          page,
          pageSize: 10,
          totalElements,
          totalPages,
          onPageChange: (newPage) => setFilterValues({ page: String(newPage) }),
          itemLabel: 'đơn',
        }}
      />

      <SubmitExcuseModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        punchOptions={punchOptions}
        onSubmitExcuse={(payload) => excuseService.submitExcuseRequest(payload)}
        onSuccess={() => void fetchMyExcuses(0, selectedStatus)}
      />

      <ExcuseDetailDrawer
        isOpen={Boolean(selectedRequest)}
        onClose={() => setSelectedRequest(null)}
        request={selectedRequest}
      />
    </div>
  )
}
