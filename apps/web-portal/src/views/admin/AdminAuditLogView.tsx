/**
 * AdminAuditLogView: Màn hình Nhật ký Kiểm toán & Tuân thủ DPO [UI-13].
 * - Thực thi SoD (NFR-15): DPO có quyền ghi độc quyền trên DSR & xem /dpo/audit-logs chỉ đọc;
 *   ADMIN xem toàn bộ /admin/audit-logs và các tab tuân thủ/DSR ở chế độ chỉ đọc.
 */

import React, { useEffect, useMemo, useRef } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import {
  ShieldCheck,
  FileText,
  Trash2,
  History,
  UserX,
  ClipboardList,
  ShieldAlert,
} from 'lucide-react'
import { InlineErrorBanner, PageHeader, TabBarList, TabBarTrigger } from '@/components/ui'
import { useUrlFilterState } from '@/hooks'
import { useAuthStore } from '@/store/authStore'
import {
  AuditLogTable,
  DpoComplianceAuditLogTable,
  DpoConsentsTable,
  RetentionScheduleTable,
  DpoConsentWithdrawalsTable,
  DpoDataRequestsReviewTable,
  AuditDiffModal,
} from '@/components/compliance'
import { useAdminAuditLog, type ComplianceTab } from './hooks/useAdminAuditLog'

export { type ComplianceTab }

const VALID_COMPLIANCE_TABS: ComplianceTab[] = [
  'AUDIT_LOGS',
  'DPO_AUDIT_LOGS',
  'DPO_CONSENTS',
  'RETENTION_SCHEDULE',
  'DPO_WITHDRAWALS',
  'DPO_DATA_REQUESTS',
]

export const AdminAuditLogView: React.FC = () => {
  const role = useAuthStore((s) => s.user?.role)
  const canViewAuditLogsByRole = role === 'ADMIN'

  const urlDefaults = useMemo(
    () => ({
      tab: canViewAuditLogsByRole ? 'AUDIT_LOGS' : 'DPO_AUDIT_LOGS',
      page: '0',
    }),
    [canViewAuditLogsByRole]
  )

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: urlDefaults,
  })

  const requestedUrlTab = urlState.tab as ComplianceTab
  const initialTab = VALID_COMPLIANCE_TABS.includes(requestedUrlTab)
    ? requestedUrlTab
    : undefined

  const {
    canViewAuditLogs,
    canViewDpoAuditLogs,
    canEditDataRequests,
    activeTab,
    actorOptions,
    consentUserOptions,
    auditLogs,
    isAuditLoading,
    auditTotal,
    page,
    pageSize,
    totalPages,
    filterAction,
    setFilterAction,
    filterActorId,
    setFilterActorId,
    filterEntityType,
    setFilterEntityType,
    filterEntityId,
    setFilterEntityId,
    filterStartDate,
    setFilterStartDate,
    filterEndDate,
    setFilterEndDate,
    dpoAuditLogs,
    isDpoAuditLoading,
    dpoAuditTotal,
    dpoAuditPage,
    dpoAuditPageSize,
    dpoAuditTotalPages,
    dpoFilterAction,
    setDpoFilterAction,
    dpoFilterFrom,
    setDpoFilterFrom,
    dpoFilterTo,
    setDpoFilterTo,
    dpoConsents,
    isConsentsLoading,
    consentsPage,
    consentsPageSize,
    consentsTotal,
    consentsTotalPages,
    consentsFilterUserId,
    setConsentsFilterUserId,
    consentsFilterVersion,
    setConsentsFilterVersion,
    loadDpoConsents,
    retentionItems,
    isRetentionLoading,
    retentionPage,
    retentionPageSize,
    retentionTotal,
    retentionTotalPages,
    loadRetentionSchedule,
    dpoWithdrawals,
    isWithdrawalsLoading,
    withdrawalsPage,
    withdrawalsPageSize,
    withdrawalsTotal,
    withdrawalsTotalPages,
    withdrawalsPendingOnly,
    loadDpoConsentWithdrawals,
    dpoDataRequests,
    isDataRequestsLoading,
    dataRequestsPage,
    dataRequestsPageSize,
    dataRequestsTotal,
    dataRequestsTotalPages,
    dsrFilterStatus,
    setDsrFilterStatus,
    dsrFilterRequestType,
    setDsrFilterRequestType,
    dsrFilterOverdueOnly,
    setDsrFilterOverdueOnly,
    loadDpoDataRequests,
    errorMessage,
    selectedLogDetail,
    setSelectedLogDetail,
    loadAuditLogs,
    loadDpoAuditLogs,
    handleUpdateDataRequest,
    handleTabChange,
    handleFilterSubmit,
    handleResetFilter,
    handleDpoAuditFilterSubmit,
    handleDpoAuditResetFilter,
    handleConsentsFilterSubmit,
    handleConsentsResetFilter,
    handleToggleWithdrawalsPendingOnly,
    handleDsrFilterSubmit,
    handleDsrResetFilter,
  } = useAdminAuditLog(initialTab)

  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      const requestedTab = urlState.tab as ComplianceTab
      if (
        VALID_COMPLIANCE_TABS.includes(requestedTab) &&
        requestedTab !== activeTab &&
        (requestedTab !== 'AUDIT_LOGS' || canViewAuditLogs)
      ) {
        handleTabChange(requestedTab)
      }
      return
    }
    setFilterValues({
      tab: activeTab,
      page: String(page),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, page])

  const handleRetry = () => {
    switch (activeTab) {
      case 'AUDIT_LOGS':
        void loadAuditLogs(page, pageSize)
        break
      case 'DPO_AUDIT_LOGS':
        void loadDpoAuditLogs(dpoAuditPage, dpoAuditPageSize)
        break
      case 'DPO_CONSENTS':
        void loadDpoConsents(consentsPage, consentsPageSize)
        break
      case 'RETENTION_SCHEDULE':
        void loadRetentionSchedule(retentionPage, retentionPageSize)
        break
      case 'DPO_WITHDRAWALS':
        void loadDpoConsentWithdrawals(withdrawalsPage, withdrawalsPageSize)
        break
      case 'DPO_DATA_REQUESTS':
        void loadDpoDataRequests(dataRequestsPage, dataRequestsPageSize)
        break
    }
  }

  return (
    <div className="space-y-6" data-testid="admin-audit-log-view">
      {/* Tiêu đề trang */}
      <PageHeader
        title="Kiểm toán & Tuân thủ"
        subtitle="Giám sát nhật ký kiểm toán, hồ sơ đồng thuận, lịch tiêu hủy và yêu cầu dữ liệu cá nhân."
      />

      {/* Chỉ hiển thị biểu ngữ chế độ chỉ đọc khi người dùng không có quyền xử lý yêu cầu dữ liệu */}
      {!canEditDataRequests && (
        <div
          role="status"
          data-testid="read-only-compliance-banner"
          className="p-4 rounded-xl bg-slate-100 border border-border-subtle flex items-center justify-between gap-4 text-xs sm:text-sm text-text-secondary shadow-2xs"
        >
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <span className="font-semibold text-text-primary">
                Chế độ kiểm toán &amp; giám sát chỉ đọc
              </span>
              <span className="hidden md:inline text-text-secondary text-xs ml-2">
                — Toàn bộ nhật ký kiểm toán mang tính bất biến; thao tác xử lý yêu cầu dữ liệu thuộc thẩm quyền độc quyền của Cán bộ Bảo vệ Dữ liệu.
              </span>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-white text-slate-700 border border-border-subtle shrink-0 shadow-2xs">
            CHỈ ĐỌC
          </span>
        </div>
      )}

      {/* Tabs */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(val) => handleTabChange(val as ComplianceTab)}
        className="space-y-6"
      >
        <TabBarList aria-label="Các danh mục kiểm toán và tuân thủ">
          {canViewAuditLogs && (
            <TabBarTrigger
              value="AUDIT_LOGS"
              testId="tab-audit-logs"
              onClick={() => handleTabChange('AUDIT_LOGS')}
              isActive={activeTab === 'AUDIT_LOGS'}
              icon={<History className="w-4 h-4" />}
              label="Nhật ký hệ thống"
              count={auditTotal}
            />
          )}

          {canViewDpoAuditLogs && (
            <TabBarTrigger
              value="DPO_AUDIT_LOGS"
              testId="tab-dpo-audit-logs"
              onClick={() => handleTabChange('DPO_AUDIT_LOGS')}
              isActive={activeTab === 'DPO_AUDIT_LOGS'}
              icon={<ShieldAlert className="w-4 h-4" />}
              label="Kiểm toán tuân thủ"
              count={dpoAuditTotal}
            />
          )}

          <TabBarTrigger
            value="DPO_CONSENTS"
            testId="tab-dpo-consents"
            onClick={() => handleTabChange('DPO_CONSENTS')}
            isActive={activeTab === 'DPO_CONSENTS'}
            icon={<FileText className="w-4 h-4" />}
            label="Hồ sơ đồng thuận"
            count={consentsTotal || dpoConsents.length}
          />

          <TabBarTrigger
            value="RETENTION_SCHEDULE"
            testId="tab-retention-schedule"
            onClick={() => handleTabChange('RETENTION_SCHEDULE')}
            isActive={activeTab === 'RETENTION_SCHEDULE'}
            icon={<Trash2 className="w-4 h-4" />}
            label="Lịch tiêu hủy 20 ngày"
            count={retentionTotal || retentionItems.length}
          />

          <TabBarTrigger
            value="DPO_WITHDRAWALS"
            testId="tab-dpo-withdrawals"
            onClick={() => handleTabChange('DPO_WITHDRAWALS')}
            isActive={activeTab === 'DPO_WITHDRAWALS'}
            icon={<UserX className="w-4 h-4" />}
            label="Rút đồng thuận"
            count={withdrawalsTotal || dpoWithdrawals.length}
          />

          <TabBarTrigger
            value="DPO_DATA_REQUESTS"
            testId="tab-dpo-data-requests"
            onClick={() => handleTabChange('DPO_DATA_REQUESTS')}
            isActive={activeTab === 'DPO_DATA_REQUESTS'}
            icon={<ClipboardList className="w-4 h-4" />}
            label="Yêu cầu dữ liệu cá nhân"
            count={dataRequestsTotal || dpoDataRequests.length}
          />
        </TabBarList>

        {errorMessage && (
          <InlineErrorBanner
            testId="audit-error-banner"
            message={errorMessage}
            onRetry={handleRetry}
          />
        )}

        {/* TAB 1: NHẬT KÝ KIỂM TOÁN HỆ THỐNG (ADMIN ONLY) */}
        {canViewAuditLogs && (
          <Tabs.Content value="AUDIT_LOGS" className="focus-visible:outline-hidden">
            <AuditLogTable
              filterAction={filterAction}
              onChangeFilterAction={setFilterAction}
              filterActorId={filterActorId}
              onChangeFilterActorId={setFilterActorId}
              actorOptions={actorOptions}
              filterEntityType={filterEntityType}
              onChangeFilterEntityType={setFilterEntityType}
              filterEntityId={filterEntityId}
              onChangeFilterEntityId={setFilterEntityId}
              filterStartDate={filterStartDate}
              onChangeFilterStartDate={setFilterStartDate}
              filterEndDate={filterEndDate}
              onChangeFilterEndDate={setFilterEndDate}
              onFilterSubmit={handleFilterSubmit}
              onResetFilter={handleResetFilter}
              auditLogs={auditLogs}
              isAuditLoading={isAuditLoading}
              auditTotal={auditTotal}
              page={page}
              pageSize={pageSize}
              totalPages={totalPages}
              onPageChange={(newPage) => void loadAuditLogs(newPage, pageSize)}
              onPageSizeChange={(newSize) => void loadAuditLogs(0, newSize)}
              onSelectLogDetail={setSelectedLogDetail}
            />
          </Tabs.Content>
        )}

        {/* TAB 1B: KIỂM TOÁN TUÂN THỦ DPO (/dpo/audit-logs) */}
        {canViewDpoAuditLogs && (
          <Tabs.Content value="DPO_AUDIT_LOGS" className="focus-visible:outline-hidden">
            <DpoComplianceAuditLogTable
              filterAction={dpoFilterAction}
              onChangeFilterAction={setDpoFilterAction}
              filterFrom={dpoFilterFrom}
              onChangeFilterFrom={setDpoFilterFrom}
              filterTo={dpoFilterTo}
              onChangeFilterTo={setDpoFilterTo}
              onFilterSubmit={handleDpoAuditFilterSubmit}
              onResetFilter={handleDpoAuditResetFilter}
              logs={dpoAuditLogs}
              isLoading={isDpoAuditLoading}
              totalElements={dpoAuditTotal}
              page={dpoAuditPage}
              pageSize={dpoAuditPageSize}
              totalPages={dpoAuditTotalPages}
              onPageChange={(newPage) => void loadDpoAuditLogs(newPage, dpoAuditPageSize)}
              onPageSizeChange={(newSize) => void loadDpoAuditLogs(0, newSize)}
              onSelectLogDetail={setSelectedLogDetail}
            />
          </Tabs.Content>
        )}

        {/* TAB 2: HỒ SƠ CAM KẾT DPO */}
        <Tabs.Content value="DPO_CONSENTS" className="focus-visible:outline-hidden">
          <DpoConsentsTable
            dpoConsents={dpoConsents}
            isConsentsLoading={isConsentsLoading}
            filterUserId={consentsFilterUserId}
            onChangeFilterUserId={setConsentsFilterUserId}
            userOptions={consentUserOptions}
            filterConsentVersion={consentsFilterVersion}
            onChangeFilterConsentVersion={setConsentsFilterVersion}
            onFilterSubmit={handleConsentsFilterSubmit}
            onResetFilter={handleConsentsResetFilter}
            page={consentsPage}
            pageSize={consentsPageSize}
            totalElements={consentsTotal}
            totalPages={consentsTotalPages}
            onPageChange={(newPage) => void loadDpoConsents(newPage, consentsPageSize)}
            onPageSizeChange={(newSize) => void loadDpoConsents(0, newSize)}
            onRefresh={() => void loadDpoConsents(consentsPage, consentsPageSize)}
          />
        </Tabs.Content>

        {/* TAB 3: LỊCH TIÊU HỦY DỮ LIỆU SINH TRẮC 20 NGÀY */}
        <Tabs.Content value="RETENTION_SCHEDULE" className="focus-visible:outline-hidden">
          <RetentionScheduleTable
            retentionItems={retentionItems}
            isRetentionLoading={isRetentionLoading}
            page={retentionPage}
            pageSize={retentionPageSize}
            totalElements={retentionTotal}
            totalPages={retentionTotalPages}
            onPageChange={(newPage) => void loadRetentionSchedule(newPage, retentionPageSize)}
            onPageSizeChange={(newSize) => void loadRetentionSchedule(0, newSize)}
            onRefresh={() => void loadRetentionSchedule(retentionPage, retentionPageSize)}
          />
        </Tabs.Content>

        {/* TAB 4: DANH SÁCH RÚT CAM KẾT DPO */}
        <Tabs.Content value="DPO_WITHDRAWALS" className="focus-visible:outline-hidden">
          <DpoConsentWithdrawalsTable
            dpoWithdrawals={dpoWithdrawals}
            isWithdrawalsLoading={isWithdrawalsLoading}
            pendingOnly={withdrawalsPendingOnly}
            onChangePendingOnly={handleToggleWithdrawalsPendingOnly}
            page={withdrawalsPage}
            pageSize={withdrawalsPageSize}
            totalElements={withdrawalsTotal}
            totalPages={withdrawalsTotalPages}
            onPageChange={(newPage) => void loadDpoConsentWithdrawals(newPage, withdrawalsPageSize)}
            onPageSizeChange={(newSize) => void loadDpoConsentWithdrawals(0, newSize)}
            onRefresh={() => void loadDpoConsentWithdrawals(withdrawalsPage, withdrawalsPageSize)}
          />
        </Tabs.Content>

        {/* TAB 5: YÊU CẦU QUYỀN CHỦ THỂ DỮ LIỆU (DSR) */}
        <Tabs.Content value="DPO_DATA_REQUESTS" className="focus-visible:outline-hidden">
          <DpoDataRequestsReviewTable
            dataRequests={dpoDataRequests}
            isLoading={isDataRequestsLoading}
            canEdit={canEditDataRequests}
            onUpdateStatus={handleUpdateDataRequest}
            filterStatus={dsrFilterStatus}
            onChangeFilterStatus={setDsrFilterStatus}
            filterRequestType={dsrFilterRequestType}
            onChangeFilterRequestType={setDsrFilterRequestType}
            filterOverdueOnly={dsrFilterOverdueOnly}
            onChangeFilterOverdueOnly={setDsrFilterOverdueOnly}
            onFilterSubmit={handleDsrFilterSubmit}
            onResetFilter={handleDsrResetFilter}
            page={dataRequestsPage}
            pageSize={dataRequestsPageSize}
            totalElements={dataRequestsTotal}
            totalPages={dataRequestsTotalPages}
            onPageChange={(newPage) => void loadDpoDataRequests(newPage, dataRequestsPageSize)}
            onPageSizeChange={(newSize) => void loadDpoDataRequests(0, newSize)}
            onRefresh={() => void loadDpoDataRequests(dataRequestsPage, dataRequestsPageSize)}
          />
        </Tabs.Content>
      </Tabs.Root>

      {/* Modal Chi Tiết Diff */}
      <AuditDiffModal
        selectedLogDetail={selectedLogDetail}
        onClose={() => setSelectedLogDetail(null)}
      />
    </div>
  )
}
