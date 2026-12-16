import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import {
  formatLocalDateISO,
  toHanoiDateISO,
  toHanoiDateTimeLocal,
  fromHanoiDateTimeLocalToISO,
} from '@/utils/date'
import {
  usePayrollPeriodStore,
  findLockedPeriodForDate,
} from '@/store/payrollPeriodStore'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { attendanceService } from '@/services/attendanceService'
import { excuseService } from '@/services/excuseService'
import { complianceAdminService } from '@/services/complianceAdminService'
import { AdjustAttendanceModal } from '@/components/attendance/AdjustAttendanceModal'
import { AttendanceDayDetailDrawer } from '@/components/calendar/AttendanceDayDetailDrawer'
import { SubmitExcuseModal } from '@/components/excuse/SubmitExcuseModal'
import { ApproveExcuseModal } from '@/components/excuse/ApproveExcuseModal'
import { RejectExcuseModal } from '@/components/excuse/RejectExcuseModal'
import { EmployeeTable } from '@/components/account/EmployeeTable'
import { EmployeeActionModal } from '@/components/account/EmployeeActionModal'
import { DpoDataRequestsReviewTable } from '@/components/compliance/DpoDataRequestsReviewTable'
import { AdminKioskManagementView } from '@/views/admin/AdminKioskManagementView'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { useAuthStore } from '@/store/authStore'
import type {
  AttendanceRecord,
  DataSubjectRequestItem,
  EmployeeItem,
  ExcuseRequestItem,
  PayrollPeriodResponse,
} from '@/types'

const renderUi = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)

describe('GAP Fixes Verification Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    usePayrollPeriodStore.getState().clearStore()
  })

  describe('1. Asia/Ho_Chi_Minh Timezone & LOCKED Period Guards', () => {
    it('chuyển đổi chính xác ngày giờ sang Asia/Ho_Chi_Minh (+07:00) qua ranh giới nửa đêm UTC', () => {
      // 2026-04-30T18:00:00.000Z == 2026-05-01 01:00:00+07:00
      const utcCrossMidnight = '2026-04-30T18:00:00.000Z'
      expect(formatLocalDateISO(new Date(utcCrossMidnight))).toBe('2026-05-01')
      expect(toHanoiDateISO(utcCrossMidnight)).toBe('2026-05-01')
      expect(toHanoiDateTimeLocal(utcCrossMidnight)).toBe('2026-05-01T01:00')
      expect(fromHanoiDateTimeLocalToISO('2026-05-01T01:00')).toBe('2026-04-30T18:00:00.000Z')
    })

    it('findLockedPeriodForDate xác định tháng/năm theo múi giờ Asia/Ho_Chi_Minh', () => {
      const periods: PayrollPeriodResponse[] = [
        {
          id: 1,
          periodYear: 2026,
          periodMonth: 4,
          status: 'OPEN',
          pendingExcuses: 0,
          incompleteLogs: 0,
          openConflicts: 0,
          createdAt: '2026-04-01T00:00:00Z',
        },
        {
          id: 2,
          periodYear: 2026,
          periodMonth: 5,
          status: 'LOCKED',
          pendingExcuses: 0,
          incompleteLogs: 0,
          openConflicts: 0,
          createdAt: '2026-05-01T00:00:00Z',
        },
      ]
      // 2026-04-30T18:00:00Z là 01:00 ngày 01/05/2026 tại VN -> thuộc tháng 5 (LOCKED)
      expect(findLockedPeriodForDate('2026-04-30T18:00:00.000Z', periods)?.id).toBe(2)
      expect(findLockedPeriodForDate('2026-04-30T16:59:59.000Z', periods)).toBeUndefined()
    })

    it('ensurePeriodsLoaded tải bổ sung kỳ công cho năm mới được truy vấn mà không ghi đè năm cũ', async () => {
      const spy = vi
        .spyOn(payrollPeriodService, 'getPayrollPeriods')
        .mockImplementation(async (criteria) => {
          const year = criteria?.year
          return [
            {
              id: year === 2025 ? 10 : 20,
              periodYear: year || 2026,
              periodMonth: 12,
              status: year === 2025 ? 'LOCKED' : 'OPEN',
              pendingExcuses: 0,
              incompleteLogs: 0,
              openConflicts: 0,
              createdAt: `${year ?? 2026}-12-01T00:00:00Z`,
            },
          ]
        })

      await usePayrollPeriodStore.getState().ensurePeriodsLoaded(2026)
      await usePayrollPeriodStore.getState().ensurePeriodsLoaded(2025)

      expect(spy).toHaveBeenCalledTimes(2)
      const periods = usePayrollPeriodStore.getState().periods
      expect(periods.some((p) => p.periodYear === 2026)).toBe(true)
      expect(periods.some((p) => p.periodYear === 2025 && p.status === 'LOCKED')).toBe(true)
    })

    it('AdjustAttendanceModal chặn submit khi chỉnh sửa punchDateTime sang kỳ công đã LOCKED', async () => {
      usePayrollPeriodStore.getState().setPeriods([
        {
          id: 1,
          periodYear: 2026,
          periodMonth: 4,
          status: 'LOCKED',
          pendingExcuses: 0,
          incompleteLogs: 0,
          openConflicts: 0,
          createdAt: '2026-04-01T00:00:00Z',
        },
        {
          id: 2,
          periodYear: 2026,
          periodMonth: 5,
          status: 'OPEN',
          pendingExcuses: 0,
          incompleteLogs: 0,
          openConflicts: 0,
          createdAt: '2026-05-01T00:00:00Z',
        },
      ])
      const adjustSpy = vi.spyOn(attendanceService, 'adjustAttendance')

      const record: AttendanceRecord = {
        id: 101,
        userId: 1,
        recordId: 101,
        employeeId: 1,
        employeeCode: 'NV-001',
        fullName: 'Nguyễn Văn A',
        departmentName: 'Kỹ thuật',
        department: 'Kỹ thuật',
        captureSource: 'KIOSK_FACE',
        punchType: 'CHECK_IN',
        punchTimestamp: '2026-05-10T01:30:00.000Z', // 08:30+07:00 (OPEN)
        siteTimezone: 'Asia/Ho_Chi_Minh',
        workDate: '2026-05-10',
        status: 'LATE',
        lateMinutes: 30,
        overtimeMinutes: 0,
        isOfflineSync: false,
        verificationMethod: 'KIOSK_FACE',
        kioskId: 'KIOSK-01',
      }

      renderUi(
        <AdjustAttendanceModal
          isOpen={true}
          onClose={vi.fn()}
          record={record}
          onSuccess={vi.fn()}
        />
      )

      const dtInput = screen.getByTestId('punch-datetime-input') as HTMLInputElement
      expect(dtInput.value).toBe('2026-05-10T08:30')

      fireEvent.change(screen.getByTestId('adjust-reason-input'), {
        target: { value: 'Điều chỉnh giờ công hợp lệ cho nhân viên' },
      })
      // Chuyển ngày sang tháng 4 (LOCKED)
      fireEvent.change(dtInput, { target: { value: '2026-04-15T08:00' } })

      const submitBtn = screen.getByTestId('submit-adjust-btn') as HTMLButtonElement
      expect(submitBtn.disabled).toBe(true)
      expect(adjustSpy).not.toHaveBeenCalled()
    })
  })

  describe('2. Excuse & Self-Service Views', () => {
    it('AttendanceDayDetailDrawer hiển thị nút giải trình cho trạng thái ANOMALOUS', () => {
      const onOpenExcuse = vi.fn()
      renderUi(
        <AttendanceDayDetailDrawer
          isOpen={true}
          onClose={vi.fn()}
          onOpenExcuseModal={onOpenExcuse}
          record={{
            date: '2026-12-01',
            status: 'ANOMALOUS',
            checkIn: '08:00:00',
            checkOut: null,
          }}
          dayLogs={[
            {
              id: 501,
              userId: 1,
              employeeCode: 'NV-01',
              fullName: 'Test User',
              captureSource: 'KIOSK_FACE',
              punchType: 'CHECK_IN',
              punchTimestamp: '2026-12-01T08:00:00+07:00',
              siteTimezone: 'Asia/Ho_Chi_Minh',
              workDate: '2026-12-01',
              status: 'ANOMALOUS',
              lateMinutes: 0,
              overtimeMinutes: 0,
              isOfflineSync: false,
            },
          ]}
        />
      )

      const btn = screen.getByTestId('open-excuse-btn')
      expect(btn).toBeTruthy()
      fireEvent.click(btn)
      expect(onOpenExcuse).toHaveBeenCalledWith(
        expect.objectContaining({
          date: '2026-12-01',
          excuseType: 'ADJUST_PUNCH',
          attendanceLogId: 501,
        })
      )
    })

    it('SubmitExcuseModal cho phép chọn lượt Vào ca / Ra ca và chặn ngày quá 30 ngày', async () => {
      const todayIso = formatLocalDateISO(new Date())
      const submitSpy = vi.spyOn(excuseService, 'submitExcuseRequest').mockResolvedValueOnce({
        id: 1,
        userId: 1,
        employeeCode: 'NV-01',
        fullName: 'Test User',
        excuseType: 'ADJUST_PUNCH',
        attendanceLogId: 202,
        targetDate: todayIso,
        punchType: 'CHECK_OUT',
        requestedPunchTimestamp: null,
        originalPunchTimestamp: `${todayIso}T17:30:00+07:00`,
        reason: 'Quên quẹt ra ca',
        status: 'PENDING',
        rejectionReason: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: `${todayIso}T18:00:00+07:00`,
      })

      renderUi(
        <SubmitExcuseModal
          isOpen={true}
          onClose={vi.fn()}
          attendanceLogId={101}
          onSubmitExcuse={excuseService.submitExcuseRequest}
          punchOptions={[
            { logId: 101, label: 'Vào ca (08:00)', punchTime: '08:00', date: todayIso, punchType: 'CHECK_IN' },
            { logId: 202, label: 'Ra ca (17:30)', punchTime: '17:30', date: todayIso, punchType: 'CHECK_OUT' },
          ]}
        />
      )

      fireEvent.click(screen.getByTestId('excuse-punch-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Ra ca (17:30)' }))
      fireEvent.change(screen.getByTestId('excuse-reason-input'), {
        target: { value: 'Hệ thống nhận diện lỗi khi ra ca' },
      })
      fireEvent.click(screen.getByTestId('submit-excuse-btn'))

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledWith(
          expect.objectContaining({ attendanceLogId: 202 })
        )
      })
    })

    it('SubmitExcuseModal vô hiệu hóa gửi đơn khi ngày chấm công quá 30 ngày', () => {
      renderUi(
        <SubmitExcuseModal
          isOpen={true}
          onClose={vi.fn()}
          attendanceLogId={101}
          attendanceDate="2020-01-01"
        />
      )

      expect(screen.getByTestId('excuse-expired-notice')).toBeTruthy()
      const btn = screen.getByTestId('submit-excuse-btn') as HTMLButtonElement
      expect(btn.disabled).toBe(true)
    })

    it('ApproveExcuseModal và RejectExcuseModal hiển thị cả originalPunchTimestamp và requestedPunchTimestamp', () => {
      const target: ExcuseRequestItem = {
        id: 55,
        userId: 10,
        employeeCode: 'NV-010',
        fullName: 'Trần Thị B',
        excuseType: 'ADJUST_PUNCH',
        attendanceLogId: 900,
        targetDate: '2026-12-01',
        punchType: 'CHECK_IN',
        originalPunchTimestamp: '2026-12-01T01:45:00.000Z',
        requestedPunchTimestamp: '2026-12-01T01:00:00.000Z',
        reason: 'Kẹt xe',
        status: 'PENDING',
        rejectionReason: null,
        decidedBy: null,
        decidedAt: null,
        createdAt: '2026-12-01T02:00:00.000Z',
      }

      const { unmount } = render(
        <ApproveExcuseModal
          target={target}
          isProcessing={false}
          error={null}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      )
      expect(screen.getByTestId('approve-original-timestamp')).toBeTruthy()
      expect(screen.getByTestId('approve-requested-timestamp')).toBeTruthy()
      unmount()

      renderUi(
        <RejectExcuseModal
          target={target}
          isProcessing={false}
          error={null}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      )
      expect(screen.getByTestId('reject-original-timestamp')).toBeTruthy()
      expect(screen.getByTestId('reject-requested-timestamp')).toBeTruthy()
    })
  })

  describe('3. Employee Lifecycle, DSR & Kiosk Token UX', () => {
    it('EmployeeTable khóa nút chuyển trạng thái đối với TERMINATED và cho phép kích hoạt SUSPENDED', async () => {
      const onToggle = vi.fn()
      const employees: EmployeeItem[] = [
        {
          id: 1,
          employeeCode: 'NV-1',
          fullName: 'Đã Nghỉ',
          email: 'a@x.com',
          role: 'EMPLOYEE',
          siteId: 1,
          employmentStatus: 'TERMINATED',
          biometricStatus: 'WITHDRAWN',
          status: 'TERMINATED',
          hasBiometric: false,
          hasPin: false,
          createdAt: '2026-01-01T00:00:00Z',
        },
        {
          id: 2,
          employeeCode: 'NV-2',
          fullName: 'Tạm Khóa',
          email: 'b@x.com',
          role: 'EMPLOYEE',
          siteId: 1,
          employmentStatus: 'SUSPENDED',
          biometricStatus: 'NOT_CONSENTED',
          status: 'SUSPENDED',
          hasBiometric: false,
          hasPin: false,
          createdAt: '2026-01-01T00:00:00Z',
        },
      ]

      renderUi(
        <EmployeeTable
          employees={employees}
          sites={[{ id: 1, siteCode: 'HN', siteName: 'Hà Nội', timezone: 'Asia/Ho_Chi_Minh', isActive: true }]}
          departments={[]}
          currentUserRole="ADMIN"
          isLoading={false}
          actionLoadingId={null}
          totalElements={2}
          page={0}
          pageSize={10}
          onPageChange={vi.fn()}
          onPageSizeChange={vi.fn()}
          onEdit={vi.fn()}
          onChangeRole={vi.fn()}
          onResetCredentials={vi.fn()}
          onToggleStatus={onToggle}
        />
      )

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-1'), {
        button: 0,
        ctrlKey: false,
      })
      const terminatedBtn = await screen.findByTestId('employee-toggle-btn-1')
      expect(terminatedBtn.getAttribute('aria-disabled')).toBe('true')
      fireEvent.pointerDown(document.body)

      fireEvent.pointerDown(screen.getByTestId('employee-actions-menu-2'), {
        button: 0,
        ctrlKey: false,
      })
      const suspendedBtn = await screen.findByTestId('employee-toggle-btn-2')
      expect(suspendedBtn.getAttribute('aria-disabled')).toBeNull()
      fireEvent.click(suspendedBtn)
      expect(onToggle).toHaveBeenCalledWith(employees[1])
    })

    it('EmployeeActionModal cho phép chọn SUSPENDED hoặc TERMINATED khi vô hiệu hóa ACTIVE', () => {
      const onConfirmStatus = vi.fn()
      const activeEmp: EmployeeItem = {
        id: 3,
        employeeCode: 'NV-3',
        fullName: 'Đang Làm',
        email: 'c@x.com',
        role: 'EMPLOYEE',
        siteId: 1,
        employmentStatus: 'ACTIVE',
        biometricStatus: 'ENROLLED',
        status: 'ACTIVE',
        hasBiometric: true,
        hasPin: true,
        createdAt: '2026-01-01T00:00:00Z',
      }

      renderUi(
        <EmployeeActionModal
          pendingAction={{ type: 'TOGGLE_STATUS', employee: activeEmp }}
          actionLoadingId={null}
          actionError={null}
          activeAdminCount={1}
          onClose={vi.fn()}
          onConfirmReset={vi.fn()}
          onConfirmStatus={onConfirmStatus}
        />
      )

      fireEvent.click(screen.getByTestId('deactivation-status-select'))
      fireEvent.mouseDown(
        screen.getByRole('option', { name: 'Tạm đình chỉ (SUSPENDED — có thể mở lại)' })
      )
      fireEvent.click(screen.getByTestId('btn-confirm-action'))
      expect(onConfirmStatus).toHaveBeenCalledWith({ employmentStatus: 'SUSPENDED' })
    })

    it('DpoDataRequestsReviewTable chặn chuyển trạng thái DSR terminal và bắt buộc ghi chú khi REJECTED', async () => {
      const onUpdate = vi.fn()
      const requests: DataSubjectRequestItem[] = [
        {
          id: 1,
          userId: 1,
          employeeId: 1,
          employeeCode: 'NV-1',
          fullName: 'User One',
          requestType: 'ACCESS',
          description: 'Yêu cầu truy cập dữ liệu',
          status: 'FULFILLED',
          dueAt: '2026-12-31T00:00:00Z',
          createdAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 2,
          userId: 2,
          employeeId: 2,
          employeeCode: 'NV-2',
          fullName: 'User Two',
          requestType: 'CORRECTION',
          description: 'Yêu cầu đính chính thông tin',
          status: 'RECEIVED',
          dueAt: '2026-12-31T00:00:00Z',
          createdAt: '2026-12-01T00:00:00Z',
        },
      ]

      renderUi(
        <DpoDataRequestsReviewTable
          dataRequests={requests}
          isLoading={false}
          onUpdateStatus={onUpdate}
        />
      )

      // 1. Terminal FULFILLED -> disabled
      fireEvent.click(screen.getByTestId('review-request-btn-1'))
      expect(screen.getByTestId('dsr-terminal-notice')).toBeTruthy()
      expect((screen.getByTestId('request-status-select') as HTMLSelectElement).disabled).toBe(true)
      expect((screen.getByTestId('submit-review-btn') as HTMLButtonElement).disabled).toBe(true)
      fireEvent.click(screen.getByTestId('cancel-review-btn'))

      // 2. RECEIVED -> REJECTED without reviewNote -> error
      fireEvent.click(screen.getByTestId('review-request-btn-2'))
      fireEvent.click(screen.getByTestId('request-status-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Từ chối' }))
      fireEvent.click(screen.getByTestId('submit-review-btn'))

      await waitFor(() => {
        expect(screen.getByText('Vui lòng nhập lý do từ chối yêu cầu dữ liệu.')).toBeTruthy()
      })
      expect(onUpdate).not.toHaveBeenCalled()
    })

    it('AdminKioskManagementView giữ dialog mở và hiển thị lỗi khi rotateKioskSecret thiếu kioskSecret', async () => {
      useAuthStore.setState({
        user: {
          id: 1,
          employeeCode: 'ADM-1',
          fullName: 'Admin',
          email: 'admin@x.com',
          role: 'ADMIN',
          siteId: 1,
          employmentStatus: 'ACTIVE',
          biometricStatus: 'NOT_CONSENTED',
          status: 'ACTIVE',
          hasBiometric: false,
          hasPin: true,
          createdAt: '2026-01-01T00:00:00Z',
        },
        session: {
          accessToken: 'token',
          tokenType: 'Bearer',
          expiresAt: Date.now() + 3600000,
          user: {
            id: 1,
            employeeCode: 'ADM-1',
            fullName: 'Admin',
            email: 'admin@x.com',
            role: 'ADMIN',
            siteId: 1,
            employmentStatus: 'ACTIVE',
            biometricStatus: 'NOT_CONSENTED',
            status: 'ACTIVE',
            hasBiometric: false,
            hasPin: true,
            createdAt: '2026-01-01T00:00:00Z',
          },
        },
        isAuthenticated: true,
      })

      vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValueOnce([
        { id: 1, siteCode: 'HN', siteName: 'Hà Nội', timezone: 'Asia/Ho_Chi_Minh', isActive: true },
      ])
      vi.spyOn(complianceAdminService, 'getKiosks').mockResolvedValueOnce([
        {
          id: 'KIOSK-TEST-07',
          siteId: 1,
          locationName: 'Lobby',
          isActive: true,
          offlineCacheTtlHours: 24,
          dlqCount: 0,
          kioskId: 'KIOSK-TEST-07',
          location: 'Lobby',
          status: 'ACTIVE_ONLINE',
          lastPingAt: new Date().toISOString(),
        },
      ])
      vi.spyOn(complianceAdminService, 'rotateKioskSecret').mockResolvedValueOnce({
        kiosk: {
          id: 'KIOSK-TEST-07',
          siteId: 1,
          locationName: 'Lobby',
          isActive: true,
          offlineCacheTtlHours: 24,
          dlqCount: 0,
          kioskId: 'KIOSK-TEST-07',
          location: 'Lobby',
          status: 'ACTIVE_ONLINE',
        },
        kioskSecret: '',
      })

      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('kiosk-actions-menu-KIOSK-TEST-07')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('kiosk-actions-menu-KIOSK-TEST-07'), {
        button: 0,
        ctrlKey: false,
      })
      fireEvent.click(await screen.findByTestId('reissue-token-btn-KIOSK-TEST-07'))
      fireEvent.click(screen.getByTestId('confirm-reissue-btn'))

      await waitFor(() => {
        expect(screen.getByTestId('reissue-confirm-dialog')).toBeTruthy()
        expect(screen.getByTestId('reissue-error-alert')).toBeTruthy()
      })
    })
  })
})
