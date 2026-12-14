/**
 * AdminAuditLogView: Màn hình Nhật ký Kiểm toán & Tuân thủ DPO [UI-13].
 * - Thực thi SoD (NFR-15): DPO có quyền ghi độc quyền trên DSR & xem /dpo/audit-logs chỉ đọc;
 *   ADMIN xem toàn bộ /admin/audit-logs và các tab tuân thủ/DSR ở chế độ chỉ đọc.
 */

import React, { useEffect, useRef } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import {
  ShieldCheck,
  FileText,
  Trash2,
  History,
  UserX,
  ClipboardList,
  ShieldAlert,
  RefreshCw,
} from 'lucide-react'
import { Button } from '@/components/ui'
import { useUrlFilterState } from '@/hooks'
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

const URL_FILTER_DEFAULTS = {
  tab: 'AUDIT_LOGS',
  page: '0',
}

export const AdminAuditLogView: React.FC = () => {
  const {
    canViewAuditLogs,
    canViewDpoAuditLogs,
    canEditDataRequests,
    activeTab,
    auditLogs,
    isAuditLoading,
    auditTotal,
    page,
    pageSize,
    totalPages,
    filterAction,
    setFilterAction,
    filterEmail,
    setFilterEmail,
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
    loadDpoConsentWithdrawals,
    dpoDataRequests,
    isDataRequestsLoading,
    dataRequestsPage,
    dataRequestsPageSize,
    dataRequestsTotal,
    dataRequestsTotalPages,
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
  } = useAdminAuditLog()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      const requestedTab = urlState.tab as ComplianceTab
      if (VALID_COMPLIANCE_TABS.includes(requestedTab) && requestedTab !== activeTab) {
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
      <div>
        <h1 className="page-title">Nhật ký Kiểm toán &amp; Tuân thủ DPO</h1>
        <p className="page-subtitle">
          Tra cứu toàn diện các sự kiện hệ thống, cam kết Informed Consent, yêu cầu DSR và lịch tiêu hủy dữ liệu sinh trắc học (Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP)
        </p>
      </div>

      {/* Banner SoD / Chế độ truy cập */}
      <div
        role="status"
        data-testid="read-only-compliance-banner"
        className="p-4 rounded-xl bg-slate-100 border border-border-subtle flex items-center justify-between gap-4 text-xs sm:text-sm text-text-secondary shadow-2xs"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
          <div>
            <span className="font-semibold text-text-primary">
              {canEditDataRequests
                ? 'Không gian Cán bộ Bảo vệ Dữ liệu'
                : 'Chế độ Kiểm toán & Giám sát Chỉ Đọc'}
            </span>
            <span className="hidden md:inline text-text-secondary text-xs ml-2">
              {canEditDataRequests
                ? '— Nhật ký kiểm toán bất biến; bạn có quyền xử lý các Yêu cầu Dữ liệu Cá nhân.'
                : '— Toàn bộ nhật ký kiểm toán mang tính bất biến; thao tác xử lý yêu cầu dữ liệu thuộc thẩm quyền độc quyền của Cán bộ Bảo vệ Dữ liệu.'}
            </span>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-white text-slate-700 border border-border-subtle shrink-0 shadow-2xs">
          {canEditDataRequests ? 'DPO' : 'CHỈ ĐỌC'}
        </span>
      </div>

      {/* Tabs */}
      <Tabs.Root
        value={activeTab}
        onValueChange={(val) => handleTabChange(val as ComplianceTab)}
        className="space-y-6"
      >
        <Tabs.List
          aria-label="Các danh mục kiểm toán và tuân thủ DPO"
          className="flex border-b border-border-subtle gap-6 overflow-x-auto"
        >
          {canViewAuditLogs && (
            <Tabs.Trigger
              value="AUDIT_LOGS"
              data-testid="tab-audit-logs"
              onClick={() => handleTabChange('AUDIT_LOGS')}
              className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                activeTab === 'AUDIT_LOGS'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <History className="w-4 h-4 shrink-0" />
              <span>Nhật ký Hệ thống</span>
              <span
                className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                  activeTab === 'AUDIT_LOGS'
                    ? 'bg-indigo-50 text-indigo-600'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {auditTotal}
              </span>
            </Tabs.Trigger>
          )}

          {canViewDpoAuditLogs && (
            <Tabs.Trigger
              value="DPO_AUDIT_LOGS"
              data-testid="tab-dpo-audit-logs"
              onClick={() => handleTabChange('DPO_AUDIT_LOGS')}
              className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
                activeTab === 'DPO_AUDIT_LOGS'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Kiểm toán Tuân thủ DPO</span>
              <span
                className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                  activeTab === 'DPO_AUDIT_LOGS'
                    ? 'bg-indigo-50 text-indigo-600'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {dpoAuditTotal}
              </span>
            </Tabs.Trigger>
          )}

          <Tabs.Trigger
            value="DPO_CONSENTS"
            data-testid="tab-dpo-consents"
            onClick={() => handleTabChange('DPO_CONSENTS')}
            className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'DPO_CONSENTS'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Hồ sơ Cam kết DPO</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'DPO_CONSENTS'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {consentsTotal || dpoConsents.length}
            </span>
          </Tabs.Trigger>

          <Tabs.Trigger
            value="RETENTION_SCHEDULE"
            data-testid="tab-retention-schedule"
            onClick={() => handleTabChange('RETENTION_SCHEDULE')}
            className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'RETENTION_SCHEDULE'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>Lịch Tiêu hủy 20 Ngày</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'RETENTION_SCHEDULE'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {retentionTotal || retentionItems.length}
            </span>
          </Tabs.Trigger>

          <Tabs.Trigger
            value="DPO_WITHDRAWALS"
            data-testid="tab-dpo-withdrawals"
            onClick={() => handleTabChange('DPO_WITHDRAWALS')}
            className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'DPO_WITHDRAWALS'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <UserX className="w-4 h-4 shrink-0" />
            <span>Rút Cam Kết</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'DPO_WITHDRAWALS'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {withdrawalsTotal || dpoWithdrawals.length}
            </span>
          </Tabs.Trigger>

          <Tabs.Trigger
            value="DPO_DATA_REQUESTS"
            data-testid="tab-dpo-data-requests"
            onClick={() => handleTabChange('DPO_DATA_REQUESTS')}
            className={`pb-3 text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'DPO_DATA_REQUESTS'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span>Yêu Cầu Dữ Liệu (DSR)</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'DPO_DATA_REQUESTS'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {dataRequestsTotal || dpoDataRequests.length}
            </span>
          </Tabs.Trigger>
        </Tabs.List>

        {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            data-testid="audit-error-banner"
            className="p-4 bg-rose-50 text-rose-700 text-sm rounded-xl border border-rose-200 flex items-center justify-between gap-3"
          >
            <span>{errorMessage}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="audit-retry-btn"
              onClick={handleRetry}
              className="shrink-0 gap-1.5 border-rose-300 text-rose-700 hover:bg-rose-100"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Thử lại</span>
            </Button>
          </div>
        )}

        {/* TAB 1: NHẬT KÝ KIỂM TOÁN HỆ THỐNG (ADMIN ONLY) */}
        {canViewAuditLogs && (
          <Tabs.Content value="AUDIT_LOGS" className="focus-visible:outline-hidden">
            <AuditLogTable
              filterAction={filterAction}
              onChangeFilterAction={setFilterAction}
              filterEmail={filterEmail}
              onChangeFilterEmail={setFilterEmail}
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
