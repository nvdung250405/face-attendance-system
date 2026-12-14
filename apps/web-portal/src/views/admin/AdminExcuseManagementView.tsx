/**
 * AdminExcuseManagementView: Màn hình Phê Duyệt & Quản Trị Đơn Giải Trình Công [UI-09, FR-15].
 * - Gắn ExcuseDetailDrawer khi nhấp vào dòng hoặc nút Chi tiết.
 * - Thực thi rào chắn ADR-0007 No Self-Approval: ẩn/vô hiệu hóa Duyệt & Từ chối khi excuse.userId === currentUser.id.
 * - Gửi { note } khi phê duyệt và { rejectionReason } khi từ chối.
 */

import React, { useEffect, useRef } from 'react'
import { useUrlFilterState } from '@/hooks'
import {
  FileQuestion,
  RotateCw,
  CheckCircle2,
  XCircle,
  Clock,
  Check,
  X,
  AlertCircle,
  Calendar,
  User,
  MessageSquare,
  Lock,
  Eye,
  ShieldAlert,
} from 'lucide-react'
import {
  Button,
  EmptyState,
  TableSkeleton,
  PaginationBar,
  Badge,
  FilterToolbar,
} from '@/components/ui'
import {
  ApproveExcuseModal,
  ExcuseDetailDrawer,
  RejectExcuseModal,
} from '@/components/excuse'
import { isDateInLockedPeriod } from '@/store/payrollPeriodStore'
import { formatDateTime } from '@/utils/date'
import { sanitizePlainText } from '@/utils/security'
import { useAdminExcuseManagement } from './hooks/useAdminExcuseManagement'

const URL_FILTER_DEFAULTS = {
  status: 'PENDING',
  page: '0',
}

const VALID_EXCUSE_STATUSES = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const

const STATUS_LABELS: Record<string, string> = {
  ALL: 'toàn bộ',
  PENDING: 'chờ duyệt',
  APPROVED: 'đã duyệt',
  REJECTED: 'đã từ chối',
}

export const AdminExcuseManagementView: React.FC = () => {
  const {
    currentUser,
    periods,
    requests,
    isLoading,
    errorMessage,
    sites,
    filteredDepartments,
    siteId,
    setSiteId,
    departmentId,
    setDepartmentId,
    selectedStatus,
    setSelectedStatus,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    totalElements,
    detailTarget,
    setDetailTarget,
    approveTarget,
    setApproveTarget,
    approveError,
    setApproveError,
    isProcessingApprove,
    rejectTarget,
    setRejectTarget,
    rejectError,
    setRejectError,
    isProcessingReject,
    pendingCount,
    hasLockedPeriodNotice,
    isDetailSelf,
    isDetailLocked,
    fetchExcuseRequests,
    handleConfirmApprove,
    handleConfirmReject,
  } = useAdminExcuseManagement()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      if (
        (VALID_EXCUSE_STATUSES as readonly string[]).includes(urlState.status) &&
        urlState.status !== selectedStatus
      ) {
        setSelectedStatus(urlState.status as 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED')
      }
      const parsedPage = Number(urlState.page)
      if (Number.isInteger(parsedPage) && parsedPage > 0) {
        setPage(parsedPage)
      }
      return
    }
    setFilterValues({
      status: selectedStatus,
      page: String(page),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStatus, page])

  return (
    <div data-testid="admin-excuse-management-view" className="space-y-6">
      {/* ── Tiêu đề trang & Tác vụ ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="page-title">Quản Lý &amp; Duyệt Đơn Giải Trình Công</h1>
          <p className="page-subtitle">
            Tiếp nhận, kiểm tra và ra quyết định phê duyệt hoặc từ chối giải trình chấm công của nhân sự
            (Tổng cộng: <span className="font-semibold text-text-primary">{totalElements}</span> đơn)
          </p>
        </div>

        <div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={() => void fetchExcuseRequests(page, selectedStatus)}
            disabled={isLoading}
            className="gap-1.5"
          >
            <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </Button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-xs flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void fetchExcuseRequests(page, selectedStatus)}
            className="text-xs underline font-semibold text-rose-700 hover:text-rose-900 shrink-0"
          >
            Thử lại
          </Button>
        </div>
      )}

      {hasLockedPeriodNotice && (
        <div
          data-testid="excuse-payroll-locked-banner"
          role="status"
          className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 flex items-start gap-3 text-xs"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-bold">Có kỳ công đang ở trạng thái ĐÃ CHỐT</p>
            <p className="text-amber-800 mt-0.5">
              Các đơn giải trình thuộc kỳ lương đã chốt sẽ bị vô hiệu hóa nút Duyệt và Từ chối để bảo toàn dữ liệu bảng công.
            </p>
          </div>
        </div>
      )}

      {/* ── Tabs Lọc Trạng Thái ── */}
      <div
        role="tablist"
        aria-label="Lọc đơn giải trình theo trạng thái"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          const tabs: Array<'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'> = [
            'PENDING',
            'APPROVED',
            'REJECTED',
            'ALL',
          ]
          const currentIndex = tabs.indexOf(selectedStatus)
          if (currentIndex === -1) return
          e.preventDefault()
          const nextIndex =
            e.key === 'ArrowRight'
              ? (currentIndex + 1) % tabs.length
              : (currentIndex - 1 + tabs.length) % tabs.length
          const nextStatus = tabs[nextIndex]
          setSelectedStatus(nextStatus)
          const nextTabId = `tab-${nextStatus.toLowerCase()}`
          document.getElementById(nextTabId)?.focus()
        }}
        className="flex border-b border-border-subtle gap-2 text-xs font-semibold"
      >
        <Button
          id="tab-pending"
          type="button"
          variant="ghost"
          role="tab"
          aria-selected={selectedStatus === 'PENDING'}
          aria-controls="excuse-requests-panel"
          tabIndex={selectedStatus === 'PENDING' ? 0 : -1}
          onClick={() => setSelectedStatus('PENDING')}
          data-testid="tab-pending"
          className={`h-auto min-h-0 rounded-none pb-3 px-4 flex items-center gap-2 border-b-2 transition-colors hover:bg-transparent ${
            selectedStatus === 'PENDING'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          <Clock className="w-4 h-4 shrink-0" />
          <span>Chờ xử lý</span>
          {pendingCount > 0 && selectedStatus !== 'PENDING' && (
            <span className="px-1.5 py-0.2 rounded-full bg-amber-100 text-amber-800 text-2xs">
              {pendingCount}
            </span>
          )}
        </Button>

        <Button
          id="tab-approved"
          type="button"
          variant="ghost"
          role="tab"
          aria-selected={selectedStatus === 'APPROVED'}
          aria-controls="excuse-requests-panel"
          tabIndex={selectedStatus === 'APPROVED' ? 0 : -1}
          onClick={() => setSelectedStatus('APPROVED')}
          data-testid="tab-approved"
          className={`h-auto min-h-0 rounded-none pb-3 px-4 flex items-center gap-2 border-b-2 transition-colors hover:bg-transparent ${
            selectedStatus === 'APPROVED'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Đã phê duyệt</span>
        </Button>

        <Button
          id="tab-rejected"
          type="button"
          variant="ghost"
          role="tab"
          aria-selected={selectedStatus === 'REJECTED'}
          aria-controls="excuse-requests-panel"
          tabIndex={selectedStatus === 'REJECTED' ? 0 : -1}
          onClick={() => setSelectedStatus('REJECTED')}
          data-testid="tab-rejected"
          className={`h-auto min-h-0 rounded-none pb-3 px-4 flex items-center gap-2 border-b-2 transition-colors hover:bg-transparent ${
            selectedStatus === 'REJECTED'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          <XCircle className="w-4 h-4 shrink-0" />
          <span>Đã từ chối</span>
        </Button>

        <Button
          id="tab-all"
          type="button"
          variant="ghost"
          role="tab"
          aria-selected={selectedStatus === 'ALL'}
          aria-controls="excuse-requests-panel"
          tabIndex={selectedStatus === 'ALL' ? 0 : -1}
          onClick={() => setSelectedStatus('ALL')}
          data-testid="tab-all"
          className={`h-auto min-h-0 rounded-none pb-3 px-4 flex items-center gap-2 border-b-2 transition-colors hover:bg-transparent ${
            selectedStatus === 'ALL'
              ? 'border-brand-primary text-brand-primary'
              : 'border-transparent text-text-secondary hover:text-text-primary'
          }`}
        >
          <span>Tất cả đơn</span>
        </Button>
      </div>

      {/* Bộ lọc Cơ sở & Phòng ban */}
      <FilterToolbar className="flex-wrap gap-3">
        <FilterToolbar.Select
          value={siteId}
          onChange={(val) => {
            setSiteId(val)
            setDepartmentId('')
            setPage(0)
          }}
          placeholder="Tất cả cơ sở"
          data-testid="excuse-site-filter"
          aria-label="Lọc theo cơ sở"
          options={sites.map((s) => ({
            value: String(s.id),
            label: `${s.siteName} (${s.siteCode})`,
          }))}
        />
        <FilterToolbar.Select
          value={departmentId}
          onChange={(val) => {
            setDepartmentId(val)
            setPage(0)
          }}
          placeholder="Tất cả phòng ban"
          data-testid="excuse-department-filter"
          aria-label="Lọc theo phòng ban"
          options={filteredDepartments.map((d) => ({
            value: String(d.id),
            label: d.departmentName,
          }))}
        />
        <FilterToolbar.Reset
          visible={Boolean(siteId || departmentId)}
          onClick={() => {
            setSiteId('')
            setDepartmentId('')
            setPage(0)
          }}
          label="Đặt lại"
        />
      </FilterToolbar>

      {/* ── Bảng Dữ Liệu Đơn Giải Trình ── */}
      <div
        id="excuse-requests-panel"
        role="tabpanel"
        aria-labelledby={`tab-${selectedStatus.toLowerCase()}`}
        className="card-surface overflow-hidden"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="admin-excuses-table">
            <thead className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-2xs font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th scope="col" className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95">
                  Mã đơn
                </th>
                <th scope="col" className="py-3 px-4">
                  Nhân sự
                </th>
                <th scope="col" className="py-3 px-4">
                  Loại / Ngày công
                </th>
                <th scope="col" className="py-3 px-4">
                  Giờ gốc / Đề xuất
                </th>
                <th scope="col" className="py-3 px-4 max-w-xs">
                  Lý do giải trình
                </th>
                <th scope="col" className="py-3 px-4">
                  Trạng thái
                </th>
                <th scope="col" className="py-3 px-4 text-right md:sticky md:right-0 z-20 bg-slate-50/95">
                  Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle text-text-primary">
              {isLoading ? (
                <TableSkeleton
                  columns={7}
                  rows={5}
                  hasActionColumn
                  ariaLabel="Đang tải danh sách đơn giải trình..."
                />
              ) : requests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10">
                    <EmptyState
                      icon={<FileQuestion className="w-6 h-6 shrink-0" />}
                      title="Không có đơn giải trình nào"
                      description={`Không có đơn nào thuộc trạng thái ${STATUS_LABELS[selectedStatus] || 'đã chọn'}.`}
                    />
                  </td>
                </tr>
              ) : (
                requests.map((item) => {
                  const isSelf = currentUser?.id !== undefined && item.userId === currentUser.id
                  const isRowLocked = isDateInLockedPeriod(
                    item.targetDate || item.originalPunchTimestamp || item.createdAt,
                    periods
                  )

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setDetailTarget(item)}
                      data-testid={`excuse-row-${item.id}`}
                      className="group hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-brand-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 whitespace-nowrap tabular-nums">
                        <Button
                          type="button"
                          variant="link"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDetailTarget(item)
                          }}
                          className="p-0 h-auto min-h-0 font-mono font-bold text-brand-primary"
                        >
                          #{item.id}
                        </Button>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-text-primary truncate max-w-52" title={item.fullName || ''}>
                          {item.fullName || `Nhân sự #${item.userId}`}
                        </div>
                        <div className="text-2xs text-text-secondary flex items-center gap-1">
                          <User className="w-3 h-3 text-text-muted shrink-0" />
                          <span className="font-mono tabular-nums">
                            {item.employeeCode || `ID: ${item.userId}`}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-slate-800">
                          <Badge variant={item.excuseType === 'MISSING_PUNCH' ? 'info' : 'neutral'} className="text-2xs">
                            {item.excuseType === 'MISSING_PUNCH' ? 'Bổ sung công' : 'Sửa giờ công'}
                          </Badge>
                          <span className="text-2xs text-slate-500 font-mono">
                            {item.punchType === 'CHECK_OUT' ? 'RA' : 'VÀO'}
                          </span>
                        </div>
                        <div className="text-2xs text-slate-500 flex items-center gap-1 mt-1 font-mono">
                          <Calendar className="w-3 h-3 text-text-muted shrink-0" />
                          <span>{item.targetDate || formatDateTime(item.createdAt)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap tabular-nums">
                        <div className="text-slate-500 text-2xs">
                          Gốc: {item.originalPunchTimestamp ? formatDateTime(item.originalPunchTimestamp) : '—'}
                        </div>
                        <div className="text-emerald-700 font-semibold">
                          Đề xuất:{' '}
                          {item.requestedPunchTimestamp
                            ? formatDateTime(item.requestedPunchTimestamp)
                            : '--'}
                        </div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-start gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 text-text-muted shrink-0 mt-0.5" />
                          <span className="line-clamp-2 text-xs" title={sanitizePlainText(item.reason)}>
                            {sanitizePlainText(item.reason)}
                          </span>
                        </div>
                        {item.rejectionReason && (
                          <div
                            className="text-2xs text-status-danger italic mt-1 line-clamp-1"
                            title={sanitizePlainText(item.rejectionReason)}
                          >
                            Từ chối: {sanitizePlainText(item.rejectionReason)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.status === 'PENDING' && (
                          <Badge
                            variant="warning"
                            icon={<Clock className="w-3 h-3 shrink-0" />}
                            className="shrink-0"
                          >
                            Chờ duyệt
                          </Badge>
                        )}
                        {item.status === 'APPROVED' && (
                          <Badge
                            variant="success"
                            icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}
                            className="shrink-0"
                          >
                            Đã duyệt
                          </Badge>
                        )}
                        {item.status === 'REJECTED' && (
                          <Badge
                            variant="danger"
                            icon={<XCircle className="w-3 h-3 shrink-0" />}
                            className="shrink-0"
                          >
                            Từ chối
                          </Badge>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-right md:sticky md:right-0 z-10 bg-white group-hover:bg-slate-50 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Xem chi tiết đơn #${item.id}`}
                            data-testid={`view-excuse-btn-${item.id}`}
                            onClick={() => setDetailTarget(item)}
                            className="px-2 py-1 text-xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Button>

                          {item.status === 'PENDING' ? (
                            isSelf ? (
                              <span
                                data-testid={`self-approval-badge-${item.id}`}
                                title="Bạn không thể tự duyệt đơn giải trình của chính mình"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-2xs font-semibold"
                              >
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                                <span>Đơn của bạn</span>
                              </span>
                            ) : (
                              <>
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  aria-label={`Phê duyệt đơn giải trình của ${item.fullName}`}
                                  disabled={isRowLocked}
                                  title={
                                    isRowLocked
                                      ? 'Kỳ công của ngày này đã bị chốt'
                                      : undefined
                                  }
                                  onClick={() => {
                                    setApproveError(null)
                                    setApproveTarget(item)
                                  }}
                                  data-testid={`approve-btn-${item.id}`}
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1 py-1 px-2.5 text-xs shrink-0"
                                >
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>Duyệt</span>
                                </Button>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  aria-label={`Từ chối đơn giải trình của ${item.fullName}`}
                                  disabled={isRowLocked}
                                  title={
                                    isRowLocked
                                      ? 'Kỳ công của ngày này đã bị chốt'
                                      : undefined
                                  }
                                  onClick={() => {
                                    setRejectTarget(item)
                                    setRejectError(null)
                                  }}
                                  data-testid={`reject-btn-${item.id}`}
                                  className="text-status-danger hover:bg-rose-50 border-rose-200 gap-1 py-1 px-2.5 text-xs shrink-0"
                                >
                                  <X className="w-3.5 h-3.5 shrink-0" />
                                  <span>Từ chối</span>
                                </Button>
                              </>
                            )
                          ) : (
                            <span className="text-2xs text-text-muted">
                              {item.decidedByName ? `Bởi ${item.decidedByName}` : 'Đã xử lý'}
                            </span>
                          )}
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
          page={page}
          pageSize={pageSize}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={(newPage) => void fetchExcuseRequests(newPage, selectedStatus, pageSize)}
          onPageSizeChange={(newPageSize) => {
            setPageSize(newPageSize)
            void fetchExcuseRequests(0, selectedStatus, newPageSize)
          }}
          pageSizeOptions={[10, 20, 50, 100]}
          itemLabel="đơn"
        />
      </div>

      {/* ── Drawer Chi Tiết Đơn Giải Trình (của web-ui-employee) ── */}
      <ExcuseDetailDrawer
        isOpen={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        request={detailTarget}
        isProcessing={isProcessingApprove || isProcessingReject}
        onApprove={
          detailTarget &&
          detailTarget.status === 'PENDING' &&
          !isDetailSelf &&
          !isDetailLocked
            ? (req) => {
                setDetailTarget(null)
                setApproveError(null)
                setApproveTarget(req)
              }
            : undefined
        }
        onReject={
          detailTarget &&
          detailTarget.status === 'PENDING' &&
          !isDetailSelf &&
          !isDetailLocked
            ? (req) => {
                setDetailTarget(null)
                setRejectError(null)
                setRejectTarget(req)
              }
            : undefined
        }
      />

      {/* ── Modal Phê Duyệt Đơn ── */}
      <ApproveExcuseModal
        target={approveTarget}
        isProcessing={isProcessingApprove}
        error={approveError}
        onConfirm={handleConfirmApprove}
        onCancel={() => {
          setApproveTarget(null)
          setApproveError(null)
        }}
      />

      {/* ── Modal Từ Chối Đơn ── */}
      <RejectExcuseModal
        target={rejectTarget}
        isProcessing={isProcessingReject}
        error={rejectError}
        onConfirm={handleConfirmReject}
        onCancel={() => setRejectTarget(null)}
      />
    </div>
  )
}
