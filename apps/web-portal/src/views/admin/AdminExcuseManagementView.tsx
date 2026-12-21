/**
 * AdminExcuseManagementView: Màn hình Phê Duyệt & Quản Trị Đơn Giải Trình Công [UI-09, FR-15].
 * - Gắn ExcuseDetailDrawer khi nhấp vào dòng hoặc nút Chi tiết.
 * - Thực thi rào chắn ADR-0007 No Self-Approval: ẩn/vô hiệu hóa Duyệt & Từ chối khi excuse.userId === currentUser.id.
 * - Gửi { note } khi phê duyệt và { rejectionReason } khi từ chối.
 */

import React, { useEffect, useMemo, useRef } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { useUrlFilterState } from '@/hooks'
import {
  FileQuestion,
  RotateCw,
  CheckCircle2,
  XCircle,
  Clock,
  Check,
  X,
  Calendar,
  Lock,
  ShieldAlert,
} from 'lucide-react'
import {
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  Badge,
  FilterToolbar,
  InlineErrorBanner,
  PageHeader,
  SearchableCombobox,
  TabBarList,
  TabBarTrigger,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import {
  ApproveExcuseModal,
  ExcuseDetailModal,
  RejectExcuseModal,
} from '@/components/excuse'
import { isDateInLockedPeriod } from '@/store/payrollPeriodStore'
import {
  getExcuseStatusLabel,
  getExcuseStatusMeta,
  getExcuseTypeLabel,
  getPunchTypeLabel,
} from '@/constants/domainLabels'
import { formatDateTime } from '@/utils/date'
import { useAdminExcuseManagement } from './hooks/useAdminExcuseManagement'
import type { ExcuseRequestItem } from '@/types'

const URL_FILTER_DEFAULTS = {
  status: 'PENDING',
  page: '0',
}

const VALID_EXCUSE_STATUSES = ['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const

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
  const siteOptions = useMemo(
    () =>
      sites.map((s) => ({
        value: String(s.id),
        label: `${s.siteName} (${s.siteCode})`,
      })),
    [sites]
  )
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

  const columns = useMemo<DataTableColumn<ExcuseRequestItem>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự / Đơn',
        render: (item) => (
          <EntityCell
            primary={item.fullName || `Nhân sự #${item.userId}`}
            secondary={`#${item.id} • ${item.employeeCode || `ID: ${item.userId}`}`}
            onClick={() => setDetailTarget(item)}
            ariaLabel={`Xem chi tiết đơn #${item.id}`}
          />
        ),
      },
      {
        key: 'typeAndDate',
        header: 'Loại & Ngày công',
        render: (item) => (
          <div className="text-xs whitespace-nowrap">
            <div className="flex items-center gap-1.5 font-medium text-slate-800">
              <Badge variant={item.excuseType === 'MISSING_PUNCH' ? 'info' : 'neutral'} className="text-2xs">
                {getExcuseTypeLabel(item.excuseType)}
              </Badge>
              <span className="text-2xs text-slate-500 font-mono">
                {getPunchTypeLabel(item.punchType)}
              </span>
            </div>
            <div className="text-2xs text-slate-500 flex items-center gap-1 mt-1 font-mono">
              <Calendar className="w-3 h-3 text-text-muted shrink-0" aria-hidden="true" />
              <span>{item.targetDate || formatDateTime(item.createdAt)}</span>
            </div>
          </div>
        ),
      },
      {
        key: 'requestedTime',
        header: 'Giờ đề xuất',
        render: (item) => (
          <span className="font-mono text-xs font-semibold text-emerald-700 whitespace-nowrap tabular-nums">
            {item.requestedPunchTimestamp ? formatDateTime(item.requestedPunchTimestamp) : '--'}
          </span>
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (item) => {
          const statusMeta = getExcuseStatusMeta(item.status)
          const statusIcon =
            item.status === 'APPROVED' ? (
              <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : item.status === 'REJECTED' ? (
              <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
            ) : (
              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
            )
          return (
            <Badge variant={statusMeta.tone} icon={statusIcon} className="shrink-0">
              {getExcuseStatusLabel(item.status)}
            </Badge>
          )
        },
      },
    ],
    [setDetailTarget]
  )

  return (
    <div data-testid="admin-excuse-management-view" className="space-y-6">
      {/* ── Tiêu đề trang & Tác vụ ── */}
      <PageHeader
        title="Duyệt giải trình"
        subtitle={
          <>
            Tiếp nhận, phê duyệt hoặc từ chối giải trình chấm công (Tổng cộng:{' '}
            <span className="font-semibold text-text-primary">{totalElements}</span> đơn)
          </>
        }
        actions={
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
        }
      />

      {errorMessage && (
        <InlineErrorBanner
          message={errorMessage}
          onRetry={() => void fetchExcuseRequests(page, selectedStatus)}
          testId="excuse-error-alert"
        />
      )}

      {hasLockedPeriodNotice && (
        <div
          data-testid="excuse-payroll-locked-banner"
          role="status"
          className="p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-amber-900 flex items-start gap-3 text-xs"
        >
          <Lock className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
          <div>
            <p className="font-bold">Có kỳ công đang ở trạng thái đã chốt</p>
            <p className="text-amber-800 mt-0.5">
              Các đơn giải trình thuộc kỳ lương đã chốt sẽ bị vô hiệu hóa nút Duyệt và Từ chối để bảo toàn dữ liệu bảng công.
            </p>
          </div>
        </div>
      )}

      {/* ── Tabs Lọc Trạng Thái ── */}
      <Tabs.Root
        value={selectedStatus}
        onValueChange={(v) => setSelectedStatus(v as 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL')}
        className="space-y-6"
      >
        <TabBarList aria-label="Lọc đơn giải trình theo trạng thái">
          <TabBarTrigger
            id="tab-pending"
            testId="tab-pending"
            value="PENDING"
            label="Chờ xử lý"
            icon={<Clock className="w-4 h-4 shrink-0" />}
            count={pendingCount > 0 && selectedStatus !== 'PENDING' ? pendingCount : undefined}
            isActive={selectedStatus === 'PENDING'}
          />
          <TabBarTrigger
            id="tab-approved"
            testId="tab-approved"
            value="APPROVED"
            label="Đã phê duyệt"
            icon={<CheckCircle2 className="w-4 h-4 shrink-0" />}
            isActive={selectedStatus === 'APPROVED'}
          />
          <TabBarTrigger
            id="tab-rejected"
            testId="tab-rejected"
            value="REJECTED"
            label="Đã từ chối"
            icon={<XCircle className="w-4 h-4 shrink-0" />}
            isActive={selectedStatus === 'REJECTED'}
          />
          <TabBarTrigger
            id="tab-all"
            testId="tab-all"
            value="ALL"
            label="Tất cả đơn"
            isActive={selectedStatus === 'ALL'}
          />
        </TabBarList>

        <Tabs.Content
          value={selectedStatus}
          id="excuse-requests-panel"
          aria-labelledby={`tab-${selectedStatus.toLowerCase()}`}
          className="space-y-6 focus-visible:outline-hidden"
        >
          {/* Bộ lọc Cơ sở & Phòng ban */}
      <FilterToolbar className="flex-wrap gap-3">
        <div className="w-full sm:w-56">
          <SearchableCombobox
            id="excuse-site-filter"
            data-testid="excuse-site-filter"
            size="sm"
            searchable={sites.length > 15}
            value={siteId}
            onChange={(val) => {
              setSiteId(val)
              setDepartmentId('')
              setPage(0)
            }}
            placeholder="Tất cả cơ sở"
            aria-label="Lọc theo cơ sở"
            options={siteOptions}
          />
        </div>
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
      <DataTable
        tableTestId="admin-excuses-table"
        columns={columns}
        data={requests}
        rowKey={(item) => item.id}
        rowTestId={(item) => `excuse-row-${item.id}`}
        rowClassName={() => 'group'}
        onRowClick={(item) => setDetailTarget(item)}
        isLoading={isLoading}
        loadingLabel="Đang tải danh sách đơn giải trình..."
        emptyState={
          <EmptyState
            icon={<FileQuestion className="w-6 h-6 shrink-0" />}
            title="Không có đơn giải trình nào"
            description={`Không có đơn nào thuộc trạng thái ${selectedStatus === 'ALL' ? 'toàn bộ' : getExcuseStatusLabel(selectedStatus).toLowerCase()}.`}
          />
        }
        renderRowActions={(item) => {
          const isSelf = currentUser?.id !== undefined && item.userId === currentUser.id
          const isRowLocked = isDateInLockedPeriod(
            item.targetDate || item.originalPunchTimestamp || item.createdAt,
            periods
          )

          if (item.status !== 'PENDING') {
            return (
              <span className="text-2xs text-text-muted">
                {item.decidedByName ? `Bởi ${item.decidedByName}` : 'Đã xử lý'}
              </span>
            )
          }

          if (isSelf) {
            return (
              <span
                data-testid={`self-approval-badge-${item.id}`}
                title="Bạn không thể tự duyệt đơn giải trình của chính mình"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-2xs font-semibold"
              >
                <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>Đơn của bạn</span>
              </span>
            )
          }

          return (
            <TableRowActions
              primaryActions={[
                {
                  key: 'approve',
                  kind: 'button',
                  label: 'Duyệt',
                  ariaLabel: `Phê duyệt đơn giải trình của ${item.fullName}`,
                  title: isRowLocked ? 'Kỳ công của ngày này đã bị chốt' : undefined,
                  variant: 'primary',
                  icon: <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
                  disabled: isRowLocked,
                  dataTestId: `approve-btn-${item.id}`,
                  onClick: () => {
                    setApproveError(null)
                    setApproveTarget(item)
                  },
                },
                {
                  key: 'reject',
                  kind: 'button',
                  label: 'Từ chối',
                  ariaLabel: `Từ chối đơn giải trình của ${item.fullName}`,
                  title: isRowLocked ? 'Kỳ công của ngày này đã bị chốt' : undefined,
                  variant: 'outline',
                  tone: 'danger',
                  icon: <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
                  disabled: isRowLocked,
                  dataTestId: `reject-btn-${item.id}`,
                  onClick: () => {
                    setRejectTarget(item)
                    setRejectError(null)
                  },
                },
              ]}
            />
          )
        }}
        pagination={{
          page,
          pageSize,
          totalElements,
          totalPages,
          onPageChange: (newPage) => void fetchExcuseRequests(newPage, selectedStatus, pageSize),
          onPageSizeChange: (newPageSize) => {
            setPageSize(newPageSize)
            void fetchExcuseRequests(0, selectedStatus, newPageSize)
          },
          pageSizeOptions: [10, 20, 50, 100],
          itemLabel: 'đơn',
        }}
      />
        </Tabs.Content>
      </Tabs.Root>

      {/* ── Modal Chi Tiết Đơn Giải Trình ── */}
      <ExcuseDetailModal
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
