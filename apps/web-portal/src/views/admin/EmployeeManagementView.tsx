/**
 * Màn hình Quản lý Hồ sơ Nhân sự, Nhập Hàng loạt & Phân quyền RBAC (UI-04, FR-05, FR-19, FR-22).
 */

import React, { useEffect, useRef } from 'react'
import { FileSpreadsheet, Plus } from 'lucide-react'
import { Button, InlineErrorBanner, PageHeader } from '@/components/ui'
import { useUrlFilterState } from '@/hooks'
import {
  BulkImportEmployeesModal,
  ChangeRoleModal,
  EmployeeActionModal,
  EmployeeDetailModal,
  EmployeeFormModal,
  EmployeeFilterToolbar,
  EmployeeTable,
} from '@/components/account'
import { useEmployeeManagement } from './hooks/useEmployeeManagement'

const URL_FILTER_DEFAULTS = {
  status: 'ALL',
  page: '0',
}

export const EmployeeManagementView: React.FC = () => {
  const {
    currentUser,
    employees,
    sites,
    departments,
    isLoading,
    errorMessage,
    totalElements,
    page,
    pageSize,
    setPageSize,
    setPage,
    keyword,
    setKeyword,
    siteFilter,
    setSiteFilter,
    departmentFilter,
    setDepartmentFilter,
    statusFilter,
    setStatusFilter,
    roleFilter,
    setRoleFilter,
    biometricFilter,
    setBiometricFilter,
    isDrawerOpen,
    setIsDrawerOpen,
    drawerMode,
    selectedEmployee,
    detailEmployee,
    isDetailDrawerOpen,
    isBulkImportOpen,
    setIsBulkImportOpen,
    roleChangeTarget,
    setRoleChangeTarget,
    actionLoadingId,
    pendingAction,
    setPendingAction,
    actionError,
    setActionError,
    activeAdminCount,
    hasActiveFilters,
    fetchEmployees,
    handleResetFilters,
    handleOpenCreate,
    handleOpenEdit,
    handleOpenDetail,
    handleCloseDetail,
    handleEditFromDetail,
    handleOpenChangeRole,
    handleDrawerSuccess,
    handleRoleChangeSuccess,
    handleCreateEmployee,
    handleUpdateEmployee,
    handleDownloadImportTemplate,
    handleBulkImportEmployees,
    handleUpdateUserRole,
    handleResetCredentials,
    handleToggleStatus,
    handleConfirmReset,
    handleConfirmStatus,
  } = useEmployeeManagement()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      if (urlState.status === 'ACTIVE' || urlState.status === 'TERMINATED') {
        setStatusFilter(urlState.status)
      }
      const parsedPage = Number(urlState.page)
      if (Number.isInteger(parsedPage) && parsedPage > 0) {
        setPage(parsedPage)
      }
      return
    }
    setFilterValues({
      status: statusFilter,
      page: String(page),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, page])

  return (
    <div className="space-y-6" data-testid="employee-management-view">
      {/* ── Tiêu đề & Tác vụ hàng đầu ── */}
      <PageHeader
        title="Hồ sơ nhân sự"
        subtitle="Quản lý danh sách nhân viên, phạm vi cơ sở, nhập hàng loạt và phân quyền tài khoản"
        actions={
          <>
            <Button
              id="btn-bulk-import-employees"
              data-testid="btn-bulk-import-employees"
              variant="secondary"
              size="md"
              onClick={() => setIsBulkImportOpen(true)}
              leftIcon={<FileSpreadsheet size={16} strokeWidth={2} className="shrink-0" />}
              className="shrink-0"
            >
              Nhập hàng loạt
            </Button>
            <Button
              id="btn-add-employee"
              data-testid="btn-add-employee"
              variant="primary"
              size="md"
              onClick={handleOpenCreate}
              leftIcon={<Plus size={16} strokeWidth={2.2} className="shrink-0" />}
              className="shrink-0"
            >
              Thêm nhân viên
            </Button>
          </>
        }
      />

      {/* ── Vùng Cảnh báo Lỗi nếu có ── */}
      {errorMessage && (
        <InlineErrorBanner
          testId="employee-list-error"
          message={errorMessage}
          onRetry={() => void fetchEmployees()}
        />
      )}

      {/* ── Thanh Tìm kiếm & Bộ lọc ── */}
      <EmployeeFilterToolbar
        keyword={keyword}
        onChangeKeyword={(val) => {
          setKeyword(val)
          setPage(0)
        }}
        onClearKeyword={() => {
          setKeyword('')
          setPage(0)
        }}
        siteFilter={siteFilter}
        onChangeSiteFilter={(val) => {
          setSiteFilter(val)
          setDepartmentFilter('ALL')
          setPage(0)
        }}
        sites={sites}
        departmentFilter={departmentFilter}
        onChangeDepartmentFilter={(val) => {
          setDepartmentFilter(val)
          setPage(0)
        }}
        departments={departments}
        statusFilter={statusFilter}
        onChangeStatusFilter={(val) => {
          setStatusFilter(val)
          setPage(0)
        }}
        roleFilter={roleFilter}
        onChangeRoleFilter={(val) => {
          setRoleFilter(val)
          setPage(0)
        }}
        biometricFilter={biometricFilter}
        onChangeBiometricFilter={(val) => {
          setBiometricFilter(val)
          setPage(0)
        }}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
      />

      {/* ── Bảng Dữ liệu Nhân sự ── */}
      <EmployeeTable
        employees={employees}
        sites={sites}
        departments={departments}
        currentUserId={currentUser?.id}
        currentUserRole={currentUser?.role}
        isLoading={isLoading}
        actionLoadingId={actionLoadingId}
        page={page}
        pageSize={pageSize}
        totalElements={totalElements}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        onPageChange={(newPage) => setPage(newPage)}
        onPageSizeChange={(newPageSize) => {
          setPageSize(newPageSize)
          setPage(0)
        }}
        onEdit={handleOpenEdit}
        onChangeRole={handleOpenChangeRole}
        onResetCredentials={handleResetCredentials}
        onToggleStatus={handleToggleStatus}
        onRowClick={handleOpenDetail}
        onCreate={handleOpenCreate}
      />

      {/* ── Modal Chi tiết hồ sơ nhân sự ── */}
      <EmployeeDetailModal
        isOpen={isDetailDrawerOpen}
        employee={detailEmployee}
        sites={sites}
        departments={departments}
        onClose={handleCloseDetail}
        onEdit={handleEditFromDetail}
        onOpenChangeRole={handleOpenChangeRole}
      />

      {/* ── Modal Tạo / Sửa hồ sơ nhân sự ── */}
      <EmployeeFormModal
        isOpen={isDrawerOpen}
        mode={drawerMode}
        initialData={selectedEmployee}
        sites={sites}
        departments={departments}
        onClose={() => setIsDrawerOpen(false)}
        onCreateEmployee={handleCreateEmployee}
        onUpdateEmployee={handleUpdateEmployee}
        onSuccess={handleDrawerSuccess}
      />

      {/* ── Modal Nhập hàng loạt nhân sự (.xlsx / .csv) ── */}
      <BulkImportEmployeesModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onDownloadTemplate={handleDownloadImportTemplate}
        onBulkImport={handleBulkImportEmployees}
        onSuccess={() => {
          void fetchEmployees()
        }}
      />

      {/* ── Modal Thay đổi vai trò RBAC (Độc quyền ADMIN) ── */}
      <ChangeRoleModal
        isOpen={Boolean(roleChangeTarget)}
        employee={roleChangeTarget}
        activeAdminCount={activeAdminCount}
        onClose={() => setRoleChangeTarget(null)}
        onUpdateUserRole={handleUpdateUserRole}
        onSuccess={handleRoleChangeSuccess}
      />

      {/* ── Hộp thoại Xác nhận Tác vụ (Đặt lại mật khẩu/PIN & Đổi trạng thái) ── */}
      <EmployeeActionModal
        pendingAction={pendingAction}
        actionLoadingId={actionLoadingId}
        actionError={actionError}
        activeAdminCount={activeAdminCount}
        onClose={() => {
          if (!actionLoadingId) {
            setPendingAction(null)
            setActionError(null)
          }
        }}
        onConfirmReset={handleConfirmReset}
        onConfirmStatus={handleConfirmStatus}
      />
    </div>
  )
}
