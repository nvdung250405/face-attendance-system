/**
 * Màn hình Quản lý Danh mục Ca làm việc & Phân ca Nhân sự [UI-07, FR-11].
 */

import React, { useEffect, useRef } from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { useUrlFilterState } from '@/hooks'
import { Calendar, Clock, AlertTriangle, AlertCircle } from 'lucide-react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui'
import {
  WeeklyShiftScheduleView,
  ShiftFormDrawer,
  AssignShiftDrawer,
  ShiftCatalogTable,
  ShiftAssignmentToolbar,
  ShiftAssignmentTable,
  EditShiftAssignmentModal,
  ShiftPayrollLockedBanner,
  ShiftManagementHeader,
} from '@/components/shift'
import { useAdminShiftManagement } from './hooks/useAdminShiftManagement'

const URL_FILTER_DEFAULTS = {
  tab: 'shifts',
  page: '0',
}

export const AdminShiftManagementView: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    assignmentViewMode,
    setAssignmentViewMode,
    isAdjustmentLocked,
    selectedPeriod,
    sites,
    shifts,
    isLoadingShifts,
    shiftsError,
    togglingShiftId,
    shiftsMap,
    assignments,
    assignmentPage,
    setAssignmentPage,
    assignmentPageSize,
    setAssignmentPageSize,
    assignmentTotalElements,
    assignmentTotalPages,
    isLoadingAssignments,
    assignmentsError,
    deletingAssignmentId,
    editingAssignment,
    updatingAssignmentId,
    editAssignmentError,
    employees,
    isLoadingEmployees,
    searchEmployeeKeyword,
    setSearchEmployeeKeyword,
    filterShiftId,
    setFilterShiftId,
    filterSiteId,
    setFilterSiteId,
    isShiftDrawerOpen,
    setIsShiftDrawerOpen,
    editingShift,
    shiftFormData,
    setShiftFormData,
    shiftFormError,
    shiftFieldErrors,
    isSubmittingShift,
    isAssignDrawerOpen,
    setIsAssignDrawerOpen,
    assignFormData,
    setAssignFormData,
    assignFormError,
    assignFieldErrors,
    overlapConflict,
    isSubmittingAssign,
    batchProgressText,
    loadShifts,
    loadAssignments,
    handleOpenCreateShiftDrawer,
    handleOpenEditShiftDrawer,
    handleSaveShift,
    handleToggleShiftActive,
    handleOpenAssignDrawer,
    handleQuickAssign,
    handleSaveAssign,
    handleBatchAssign,
    handleApplySuggestedSlot,
    handleOpenEditAssignmentModal,
    handleCloseEditAssignmentModal,
    handleUpdateAssignmentEffectiveTo,
    handleRemoveAssignment,
    assignmentToDelete,
    setAssignmentToDelete,
    confirmRemoveAssignment,
    filteredAssignments,
  } = useAdminShiftManagement()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      if ((urlState.tab === 'shifts' || urlState.tab === 'assignments') && urlState.tab !== activeTab) {
        setActiveTab(urlState.tab)
      }
      const parsedPage = Number(urlState.page)
      if (Number.isInteger(parsedPage) && parsedPage > 0) {
        setAssignmentPage(parsedPage)
      }
      return
    }
    setFilterValues({
      tab: activeTab,
      page: String(assignmentPage),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, assignmentPage])

  return (
    <div className="space-y-6" data-testid="admin-shift-management-view">
      <ShiftManagementHeader
        isAdjustmentLocked={isAdjustmentLocked}
        activeTab={activeTab}
        onRefresh={() => {
          void loadShifts()
          void loadAssignments()
        }}
        onOpenCreateShift={handleOpenCreateShiftDrawer}
        onOpenAssignShift={handleOpenAssignDrawer}
      />

      {isAdjustmentLocked && <ShiftPayrollLockedBanner selectedPeriod={selectedPeriod} />}

      <Tabs.Root
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as 'shifts' | 'assignments')}
        className="space-y-6"
      >
        <Tabs.List
          aria-label="Quản lý ca làm việc và phân ca"
          className="border-b border-border-subtle flex items-center gap-6"
        >
          <Tabs.Trigger
            value="shifts"
            data-testid="tab-shifts-btn"
            onClick={() => setActiveTab('shifts')}
            className={`pb-3 max-sm:min-h-[44px] max-sm:min-w-[44px] text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'shifts'
                ? 'text-indigo-600 border-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Danh Mục Ca Làm Việc</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'shifts'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {shifts.length}
            </span>
          </Tabs.Trigger>

          <Tabs.Trigger
            value="assignments"
            data-testid="tab-assignments-btn"
            onClick={() => setActiveTab('assignments')}
            className={`pb-3 max-sm:min-h-[44px] max-sm:min-w-[44px] text-xs font-bold transition-all relative flex items-center gap-2 border-b-2 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              activeTab === 'assignments'
                ? 'text-indigo-600 border-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Lịch Phân Ca Nhân Sự</span>
            <span
              className={`px-2 py-0.5 rounded-full text-2xs font-bold ${
                activeTab === 'assignments'
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              {assignmentTotalElements}
            </span>
          </Tabs.Trigger>
        </Tabs.List>

        {/* Tab 1: Danh mục Ca làm việc */}
        <Tabs.Content value="shifts" className="focus-visible:outline-hidden space-y-4">
          {shiftsError && (
            <div
              role="alert"
              data-testid="shifts-error-alert"
              className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex flex-wrap items-center justify-between gap-3"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{shiftsError}</span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadShifts()}
                data-testid="shifts-retry-btn"
              >
                Thử lại
              </Button>
            </div>
          )}
          <ShiftCatalogTable
            shifts={shifts}
            isLoadingShifts={isLoadingShifts}
            isAdjustmentLocked={isAdjustmentLocked}
            togglingShiftId={togglingShiftId}
            onEditShift={handleOpenEditShiftDrawer}
            onToggleShiftActive={handleToggleShiftActive}
          />
        </Tabs.Content>

        {/* Tab 2: Lịch Phân ca Nhân sự */}
        <Tabs.Content value="assignments" className="focus-visible:outline-hidden">
          <div className="space-y-4">
            <ShiftAssignmentToolbar
              assignmentViewMode={assignmentViewMode}
              onChangeViewMode={setAssignmentViewMode}
              searchEmployeeKeyword={searchEmployeeKeyword}
              onChangeSearchKeyword={setSearchEmployeeKeyword}
              filterShiftId={filterShiftId}
              onChangeFilterShiftId={(val) => {
                setFilterShiftId(val)
                setAssignmentPage(0)
              }}
              filterSiteId={filterSiteId}
              onChangeFilterSiteId={(val) => {
                setFilterSiteId(val)
                setAssignmentPage(0)
              }}
              sites={sites}
              shifts={shifts}
              filteredCount={filteredAssignments.length}
              totalCount={assignmentTotalElements}
              onResetFilters={() => {
                setSearchEmployeeKeyword('')
                setFilterShiftId('')
                setFilterSiteId('')
                setAssignmentPage(0)
              }}
            />

            {assignmentsError && (
              <div
                role="alert"
                data-testid="assignments-error-alert"
                className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex flex-wrap items-center justify-between gap-3"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{assignmentsError}</span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void loadAssignments()}
                  data-testid="assignments-retry-btn"
                >
                  Thử lại
                </Button>
              </div>
            )}

            {assignmentViewMode === 'weekly' ? (
              <WeeklyShiftScheduleView
                shifts={shifts}
                assignments={assignments}
                employees={employees}
                isAdjustmentLocked={isAdjustmentLocked}
                onQuickAssign={handleQuickAssign}
                onRemoveAssignment={handleRemoveAssignment}
              />
            ) : (
              <ShiftAssignmentTable
                filteredAssignments={filteredAssignments}
                shiftsMap={shiftsMap}
                isLoadingAssignments={isLoadingAssignments}
                isAdjustmentLocked={isAdjustmentLocked}
                deletingAssignmentId={deletingAssignmentId}
                updatingAssignmentId={updatingAssignmentId}
                onEditAssignment={handleOpenEditAssignmentModal}
                onRemoveAssignment={handleRemoveAssignment}
                page={assignmentPage}
                pageSize={assignmentPageSize}
                totalElements={assignmentTotalElements}
                totalPages={assignmentTotalPages}
                onPageChange={setAssignmentPage}
                onPageSizeChange={(newSize) => {
                  setAssignmentPageSize(newSize)
                  setAssignmentPage(0)
                }}
              />
            )}
          </div>
        </Tabs.Content>
      </Tabs.Root>

      <ShiftFormDrawer
        isOpen={isShiftDrawerOpen}
        onClose={() => setIsShiftDrawerOpen(false)}
        editingShift={editingShift}
        formData={shiftFormData}
        onChangeFormData={setShiftFormData}
        formError={shiftFormError}
        fieldErrors={shiftFieldErrors}
        isSubmitting={isSubmittingShift}
        onSubmit={handleSaveShift}
      />

      <AssignShiftDrawer
        isOpen={isAssignDrawerOpen}
        onClose={() => setIsAssignDrawerOpen(false)}
        formData={assignFormData}
        onChangeFormData={setAssignFormData}
        formError={assignFormError}
        fieldErrors={assignFieldErrors}
        overlapConflict={overlapConflict}
        onApplySuggestedSlot={handleApplySuggestedSlot}
        isSubmitting={isSubmittingAssign}
        onSubmit={handleSaveAssign}
        onSubmitBatch={handleBatchAssign}
        employees={employees}
        shifts={shifts}
        isLoadingEmployees={isLoadingEmployees}
        progressText={batchProgressText}
      />

      <EditShiftAssignmentModal
        isOpen={Boolean(editingAssignment)}
        assignment={editingAssignment}
        isAdjustmentLocked={isAdjustmentLocked}
        isSubmitting={updatingAssignmentId !== null}
        errorMessage={editAssignmentError}
        onClose={handleCloseEditAssignmentModal}
        onSubmit={handleUpdateAssignmentEffectiveTo}
      />

      {/* Dialog Xác nhận Hủy Phân Ca */}
      <Dialog
        open={!!assignmentToDelete}
        onOpenChange={(open) => !open && setAssignmentToDelete(null)}
      >
        <DialogContent className="sm:max-w-md" data-testid="delete-assignment-confirm-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <AlertTriangle className="w-5 h-5 text-rose-500" />
              <span>Xác nhận hủy phân ca</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Bạn có chắc chắn muốn hủy phân ca{' '}
              <span className="font-semibold text-slate-900">{assignmentToDelete?.shiftName}</span>{' '}
              của nhân viên{' '}
              <span className="font-semibold text-slate-900">{assignmentToDelete?.fullName}</span>?
              Thao tác này sẽ gỡ nhân viên khỏi ca làm việc đã chọn.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setAssignmentToDelete(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              isLoading={deletingAssignmentId === assignmentToDelete?.id}
              data-testid="confirm-remove-assignment-btn"
              onClick={confirmRemoveAssignment}
            >
              Hủy phân ca
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
