/**
 * EmployeeExcuseHistoryView: Màn hình Danh Sách & Theo Dõi Đơn Giải Trình Công Của Nhân Viên (UI-16, FR-15).
 *
 * - Hỗ trợ lọc trạng thái, tìm kiếm, phân trang (GET /employee/excuse-requests).
 * - Gửi đơn giải trình ADJUST_PUNCH hoặc MISSING_PUNCH qua SubmitExcuseModal
 *   (tải danh sách lượt chấm công từ attendanceService.getMyAttendance).
 * - Xem chi tiết đơn qua ExcuseDetailDrawer (DOMPurify).
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  FileQuestion,
  RotateCw,
  Plus,
  AlertCircle,
  Calendar,
  MessageSquare,
  Eye,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { Button, TableSkeleton, PaginationBar, Badge, FilterToolbar } from '@/components/ui'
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

  // Bộ lọc tìm kiếm & trạng thái đồng bộ URL (UXE-10)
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

  // Phân trang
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
        const typeLabel = log.punchType === 'CHECK_IN' ? 'Vào ca' : 'Ra ca'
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
    switch (status) {
      case 'PENDING':
        return (
          <Badge variant="warning" className="shrink-0 gap-1">
            <Clock className="w-3 h-3 shrink-0" />
            <span>Chờ duyệt</span>
          </Badge>
        )
      case 'APPROVED':
        return (
          <Badge variant="success" className="shrink-0 gap-1">
            <CheckCircle2 className="w-3 h-3 shrink-0" />
            <span>Đã duyệt</span>
          </Badge>
        )
      case 'REJECTED':
        return (
          <Badge variant="danger" className="shrink-0 gap-1">
            <XCircle className="w-3 h-3 shrink-0" />
            <span>Từ chối</span>
          </Badge>
        )
    }
  }

  return (
    <div data-testid="employee-excuse-history-view" className="space-y-6">
      {/* ── Tiêu đề trang & Tác vụ ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Đơn Giải Trình Công Của Tôi</h1>
          <p className="page-subtitle">
            Theo dõi tiến độ phê duyệt đơn điều chỉnh công và bổ sung lượt thiếu
            (MISSING_PUNCH) (Tổng cộng:{' '}
            <span className="font-semibold text-text-primary">{totalElements}</span> đơn)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void fetchMyExcuses(page, selectedStatus)}
            disabled={isLoading}
            className="gap-1.5"
          >
            <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleOpenSubmitModal()}
            data-testid="create-excuse-btn"
            className="gap-1.5"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Nộp đơn mới</span>
          </Button>
        </div>
      </div>

      {/* Thông báo lỗi nếu có */}
      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-xs flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void fetchMyExcuses(page, selectedStatus)}
          >
            Thử lại
          </Button>
        </div>
      )}

      {/* ── Bộ lọc tìm kiếm & trạng thái ── */}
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
            { value: 'PENDING', label: 'Đơn chờ duyệt' },
            { value: 'APPROVED', label: 'Đơn đã duyệt' },
            { value: 'REJECTED', label: 'Đơn bị từ chối' },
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

      {/* ── Danh sách đơn giải trình ── */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="employee-excuses-table">
            <thead className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th scope="col" className="py-3 px-4">Mã đơn</th>
                <th scope="col" className="py-3 px-4">Loại &amp; Ngày công</th>
                <th scope="col" className="py-3 px-4">Ngày nộp</th>
                <th scope="col" className="py-3 px-4">Giờ đề xuất</th>
                <th scope="col" className="py-3 px-4 max-w-xs">Lý do giải trình</th>
                <th scope="col" className="py-3 px-4">Trạng thái</th>
                <th scope="col" className="py-3 px-4">Phản hồi của HR</th>
                <th scope="col" className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-text-primary">
              {isLoading ? (
                <TableSkeleton columns={8} rows={5} ariaLabel="Đang tải danh sách đơn giải trình..." />
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center">
                    <div className="space-y-3 max-w-sm mx-auto">
                      <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
                        <FileQuestion className="w-6 h-6 shrink-0" />
                      </div>
                      <h3 className="text-sm font-bold text-text-primary">
                        Chưa có đơn giải trình nào
                      </h3>
                      <p className="text-xs text-text-secondary">
                        Khi bạn cần điều chỉnh giờ công hoặc bổ sung lượt thiếu, hãy nộp đơn tại đây
                        để HR phê duyệt.
                      </p>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => void handleOpenSubmitModal()}
                        className="gap-1.5 mt-2"
                      >
                        <Plus className="w-4 h-4 shrink-0" />
                        <span>Nộp đơn giải trình ngay</span>
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRequests.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => setSelectedRequest(item)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-brand-primary tabular-nums">
                      <Button
                        type="button"
                        variant="link"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedRequest(item)
                        }}
                        className="p-0 h-auto min-h-0 font-mono font-bold text-brand-primary"
                      >
                        #{item.id}
                      </Button>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      <div className="font-semibold text-text-primary">
                        {item.excuseType === 'MISSING_PUNCH'
                          ? 'Bổ sung lượt thiếu'
                          : 'Điều chỉnh lượt'}
                      </div>
                      <div className="text-2xs text-text-secondary font-mono">
                        {item.targetDate ? formatDate(item.targetDate) : '—'} •{' '}
                        {item.punchType === 'CHECK_OUT' ? 'Ra ca' : 'Vào ca'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-text-secondary whitespace-nowrap tabular-nums text-xs">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-text-secondary shrink-0" />
                        <span>{formatDateTime(item.createdAt)}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-700 font-semibold whitespace-nowrap tabular-nums text-xs">
                      {item.requestedPunchTimestamp
                        ? formatDateTime(item.requestedPunchTimestamp)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 max-w-xs text-xs">
                      <div className="flex items-start gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-text-secondary shrink-0 mt-0.5" />
                        <span className="line-clamp-2" title={sanitizePlainText(item.reason)}>
                          {sanitizePlainText(item.reason)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4">{renderStatusBadge(item.status)}</td>
                    <td className="py-3 px-4 text-xs max-w-sm">
                      {item.status === 'APPROVED' ? (
                        <div className="text-2xs text-status-success font-medium">
                          Đã duyệt ({formatDateTime(item.decidedAt)})
                        </div>
                      ) : item.status === 'REJECTED' ? (
                        <div className="text-2xs text-status-danger font-medium space-y-0.5">
                          <div
                            className="italic text-slate-600 truncate max-w-[200px]"
                            title={sanitizePlainText(item.rejectionReason)}
                          >
                            Lý do: {sanitizePlainText(item.rejectionReason)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-2xs text-text-secondary">Đang chờ xem xét</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid={`view-excuse-detail-${item.id}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedRequest(item)
                        }}
                        className="gap-1 text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Chi tiết</span>
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={page}
          pageSize={10}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={(newPage) => setFilterValues({ page: String(newPage) })}
          itemLabel="đơn"
        />
      </div>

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
