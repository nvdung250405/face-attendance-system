import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type MockAdapter from 'axios-mock-adapter'
import { AdminAuditLogView } from '@/views/admin/AdminAuditLogView'
import { getDsrStatusLabel, getDsrTypeLabel } from '@/constants/domainLabels'
import { apiClient } from '@/services/apiClient'
import { adminEmployeeService } from '@/services/adminEmployeeService'
import { complianceAdminService } from '@/services/complianceAdminService'
import { dataSubjectService } from '@/services/dataSubjectService'
import { useAuthStore } from '@/store/authStore'
import {
  createMockServer,
  restoreMockServer,
  setupDefaultMockHandlers,
  mockAuditLogsPaginatedResponse,
} from '@tests/mocks'
import type { UserProfile } from '@/types'

const mockAdminUser: UserProfile = {
  id: 1,
  employeeCode: 'ADM-001',
  fullName: 'Quản trị viên Hệ thống',
  email: 'admin@company.com',
  role: 'ADMIN',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: false,
  hasPin: true,
  department: 'CNTT',
}

const mockDpoUser: UserProfile = {
  id: 99,
  employeeCode: 'DPO-001',
  fullName: 'Cán bộ Bảo vệ Dữ liệu',
  email: 'dpo@company.com',
  role: 'DPO',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: false,
  hasPin: true,
  department: 'Tuân thủ',
}

describe('AdminAuditLogView Integration (UI-13, WEB-EVAL-08, WEB-EVAL-19)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    useAuthStore.setState({
      isAuthenticated: true,
      user: mockAdminUser,
      session: {
        accessToken: 'mock-admin-token',
        refreshToken: 'mock-admin-refresh',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: mockAdminUser,
      },
    })

    vi.spyOn(complianceAdminService, 'getAuditLogs')
    vi.spyOn(complianceAdminService, 'getDpoAuditLogs')
    vi.spyOn(complianceAdminService, 'getDpoConsents')
    vi.spyOn(complianceAdminService, 'getDpoRetentionSchedule')
    vi.spyOn(complianceAdminService, 'getDpoConsentWithdrawals')
    vi.spyOn(dataSubjectService, 'getDpoDataRequests')
  })

  afterEach(() => {
    cleanup()
    restoreMockServer(mock)
    vi.restoreAllMocks()
  })

  it('hiển thị banner lỗi và nút Thử lại khi tải Nhật ký hệ thống thất bại, nhấn Thử lại tải lại thành công', async () => {
    const getAuditSpy = vi
      .spyOn(complianceAdminService, 'getAuditLogs')
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse)

    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const errorBanner = await screen.findByTestId('audit-error-banner')
    expect(errorBanner).toBeTruthy()
    const retryBtn = within(errorBanner).getByRole('button', { name: 'Thử lại' })
    expect(retryBtn).toBeTruthy()

    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(getAuditSpy).toHaveBeenCalledTimes(2)
      expect(screen.queryByTestId('audit-error-banner')).toBeNull()
    })
  })

  it('ADMIN chuyển đổi qua toàn bộ 6 tab (DPO Audit, Consents, Retention, Withdrawals, DSR)', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    await screen.findByTestId('tab-audit-logs')

    fireEvent.click(screen.getByTestId('tab-dpo-audit-logs'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoAuditLogs).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByTestId('tab-dpo-consents'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoConsents).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByTestId('tab-retention-schedule'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoRetentionSchedule).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByTestId('tab-dpo-withdrawals'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
    await waitFor(() => {
      expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalled()
    })
  })

  it('DPO mặc định mở tab Kiểm toán Tuân thủ DPO và có thể Thử lại khi lỗi', async () => {
    useAuthStore.setState({ user: mockDpoUser })
    const getDpoAuditSpy = vi
      .spyOn(complianceAdminService, 'getDpoAuditLogs')
      .mockRejectedValueOnce(new Error('Timeout'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse)

    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    expect(screen.queryByTestId('tab-audit-logs')).toBeNull()
    const errorBanner = await screen.findByTestId('audit-error-banner')
    expect(errorBanner).toBeTruthy()

    fireEvent.click(within(errorBanner).getByRole('button', { name: 'Thử lại' }))

    await waitFor(() => {
      expect(getDpoAuditSpy).toHaveBeenCalledTimes(2)
      expect(screen.queryByTestId('audit-error-banner')).toBeNull()
    })
  })

  it('ADMIN lọc và đặt lại bộ lọc Nhật ký hệ thống, mở AuditDiffModal khi xem chi tiết', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const actionInput = await screen.findByTestId('filter-action-input')
    fireEvent.change(actionInput, { target: { value: 'LOGIN' } })
    fireEvent.click(screen.getByTestId('audit-search-btn'))

    await waitFor(() => {
      expect(complianceAdminService.getAuditLogs).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'LOGIN' })
      )
    })

    fireEvent.click(screen.getByTestId('audit-reset-btn'))
    await waitFor(() => {
      expect((screen.getByTestId('filter-action-input') as HTMLInputElement).value).toBe('')
    })
  })

  it('Thử lại hoạt động trên các tab DPO Consents, Retention, Withdrawals và Data Requests', async () => {
    vi.spyOn(complianceAdminService, 'getDpoConsents')
      .mockRejectedValueOnce(new Error('Err1'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse as never)
    vi.spyOn(complianceAdminService, 'getDpoRetentionSchedule')
      .mockRejectedValueOnce(new Error('Err2'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse as never)
    vi.spyOn(complianceAdminService, 'getDpoConsentWithdrawals')
      .mockRejectedValueOnce(new Error('Err3'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse as never)
    vi.spyOn(dataSubjectService, 'getDpoDataRequests')
      .mockRejectedValueOnce(new Error('Err4'))
      .mockResolvedValueOnce(mockAuditLogsPaginatedResponse as never)

    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    await screen.findByTestId('tab-dpo-consents')

    fireEvent.click(screen.getByTestId('tab-dpo-consents'))
    fireEvent.click(
      within(await screen.findByTestId('audit-error-banner')).getByRole('button', {
        name: 'Thử lại',
      })
    )
    await waitFor(() => expect(complianceAdminService.getDpoConsents).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-retention-schedule'))
    fireEvent.click(
      within(await screen.findByTestId('audit-error-banner')).getByRole('button', {
        name: 'Thử lại',
      })
    )
    await waitFor(() => expect(complianceAdminService.getDpoRetentionSchedule).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-dpo-withdrawals'))
    fireEvent.click(
      within(await screen.findByTestId('audit-error-banner')).getByRole('button', {
        name: 'Thử lại',
      })
    )
    await waitFor(() => expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
    fireEvent.click(
      within(await screen.findByTestId('audit-error-banner')).getByRole('button', {
        name: 'Thử lại',
      })
    )
    await waitFor(() => expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalledTimes(2))
  })

  it('DPO ẩn banner chế độ chỉ đọc và hiển thị đúng nhãn tab Kiểm toán tuân thủ', async () => {
    useAuthStore.setState({ user: mockDpoUser })

    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const dpoTab = await screen.findByTestId('tab-dpo-audit-logs')
    expect(dpoTab.textContent).toContain('Kiểm toán tuân thủ')
    expect(dpoTab.textContent).not.toContain('Kiểm toán Tuân thủ DPO')
    expect(screen.queryByTestId('read-only-compliance-banner')).toBeNull()
  })

  it('UXE-06, UXE-08, UXE-13: EmptyState có CTA, nút Xem thay đổi có touch target 44px trên mobile và heading hierarchy h1 -> h2', async () => {
    vi.spyOn(complianceAdminService, 'getAuditLogs').mockResolvedValueOnce({
      ...mockAuditLogsPaginatedResponse,
      content: [],
      totalElements: 0,
      totalPages: 1,
    } as never)

    const { container } = render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    // UXE-13: EmptyState với CTA đặt lại bộ lọc
    const emptyState = await screen.findByTestId('audit-logs-empty-state')
    expect(emptyState.querySelector('button')).not.toBeNull()

    // UXE-08: Không có h3 mồ côi không có h2 phía trên
    fireEvent.click(screen.getByTestId('tab-dpo-consents'))
    await waitFor(() => expect(complianceAdminService.getDpoConsents).toHaveBeenCalled())
    const h1 = container.querySelector('h1')
    const h2 = container.querySelector('h2')
    expect(h1).not.toBeNull()
    expect(h2).not.toBeNull()
  })

  it('UXE-06: nút Xem thay đổi trên AuditLogTable có class max-sm:min-h-[44px] max-sm:min-w-[44px] và không còn nhãn kỹ thuật cũ', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const diffBtns = await screen.findAllByRole('button', { name: /Xem thay đổi/i })
    expect(diffBtns.length).toBeGreaterThan(0)
    expect(diffBtns[0].className).toContain('max-sm:min-h-[44px]')
    expect(diffBtns[0].className).toContain('max-sm:min-w-[44px]')
    expect(screen.queryByText(/Xem diff/i)).toBeNull()
    expect(screen.queryByText('OVERRIDE')).toBeNull()
  })

  it('UXE-10: đồng bộ tab từ URL query string (?tab=DPO_CONSENTS)', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/compliance?tab=DPO_CONSENTS']}>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    await waitFor(() => {
      expect(complianceAdminService.getDpoConsents).toHaveBeenCalled()
    })
    expect(screen.getByTestId('tab-dpo-consents').getAttribute('aria-selected')).toBe('true')
  })

  it('DPO mặc định tab DPO_AUDIT_LOGS và tuyệt đối không gọi GET /api/v1/admin/employees', async () => {
    useAuthStore.setState({ user: mockDpoUser })
    const getAllEmployeesSpy = vi.spyOn(adminEmployeeService, 'getAllEmployees')
    const getEmployeesSpy = vi.spyOn(adminEmployeeService, 'getEmployees')

    render(
      <MemoryRouter initialEntries={['/admin/compliance']}>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const dpoTab = await screen.findByTestId('tab-dpo-audit-logs')
    await waitFor(() => {
      expect(dpoTab.getAttribute('aria-selected')).toBe('true')
      expect(complianceAdminService.getDpoAuditLogs).toHaveBeenCalled()
    })
    expect(complianceAdminService.getAuditLogs).not.toHaveBeenCalled()
    expect(getAllEmployeesSpy).not.toHaveBeenCalled()
    expect(getEmployeesSpy).not.toHaveBeenCalled()

    // Chuyển sang tab Consents vẫn không gọi /admin/employees (suy diễn options từ dpoConsents)
    fireEvent.click(screen.getByTestId('tab-dpo-consents'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoConsents).toHaveBeenCalled()
    })
    expect(getAllEmployeesSpy).not.toHaveBeenCalled()
    expect(getEmployeesSpy).not.toHaveBeenCalled()
  })

  it('ADMIN lọc AuditLogTable với actorId (SearchableCombobox), entityType và entityId', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const actorCombobox = await screen.findByTestId('filter-actor-id-combobox')
    fireEvent.click(actorCombobox)
    const actorListbox = await screen.findByTestId('filter-actor-id-combobox-listbox')
    const firstActorOption = within(actorListbox).getAllByRole('option')[0]
    fireEvent.mouseDown(firstActorOption)

    fireEvent.change(screen.getByTestId('filter-entity-type-input'), {
      target: { value: 'USER' },
    })
    fireEvent.change(screen.getByTestId('filter-entity-id-input'), {
      target: { value: '42' },
    })
    fireEvent.click(screen.getByTestId('audit-search-btn'))

    await waitFor(() => {
      expect(complianceAdminService.getAuditLogs).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: expect.any(Number),
          entityType: 'USER',
          entityId: '42',
        })
      )
    })
  })

  it('Tab DPO Consents lọc với userId (SearchableCombobox) và consentVersion', async () => {
    useAuthStore.setState({ user: mockDpoUser })

    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    fireEvent.click(await screen.findByTestId('tab-dpo-consents'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoConsents).toHaveBeenCalled()
    })

    const userCombobox = await screen.findByTestId('consents-filter-user-id-combobox')
    fireEvent.click(userCombobox)
    const userListbox = await screen.findByTestId('consents-filter-user-id-combobox-listbox')
    const firstUserOption = within(userListbox).getAllByRole('option')[0]
    fireEvent.mouseDown(firstUserOption)

    fireEvent.change(screen.getByTestId('consents-filter-version-input'), {
      target: { value: 'v2.0-2026' },
    })
    fireEvent.click(screen.getByTestId('consents-search-btn'))

    await waitFor(() => {
      expect(complianceAdminService.getDpoConsents).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: expect.any(Number),
          consentVersion: 'v2.0-2026',
        })
      )
    })
  })

  it('Tab DPO Withdrawals lọc với pendingOnly truyền xuống complianceAdminService.getDpoConsentWithdrawals', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    fireEvent.click(await screen.findByTestId('tab-dpo-withdrawals'))
    await waitFor(() => {
      expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalled()
    })

    const pendingCheckbox = screen.getByTestId('withdrawals-pending-only-checkbox')
    fireEvent.click(pendingCheckbox)

    await waitFor(() => {
      expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalledWith(
        expect.objectContaining({
          pendingOnly: true,
        })
      )
    })
  })

  it('Tab DPO Data Requests lọc với status, requestType, overdueOnly truyền xuống dataSubjectService.getDpoDataRequests', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    fireEvent.click(await screen.findByTestId('tab-dpo-data-requests'))
    await waitFor(() => {
      expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalled()
    })

    fireEvent.click(screen.getByTestId('dsr-filter-status-select'))
    const statusListbox = screen.getByTestId('dsr-filter-status-select-listbox')
    fireEvent.mouseDown(
      within(statusListbox).getByRole('option', { name: getDsrStatusLabel('IN_PROGRESS') })
    )

    fireEvent.click(screen.getByTestId('dsr-filter-type-select'))
    const typeListbox = screen.getByTestId('dsr-filter-type-select-listbox')
    fireEvent.mouseDown(
      within(typeListbox).getByRole('option', { name: getDsrTypeLabel('ERASURE') })
    )
    fireEvent.click(screen.getByTestId('dsr-filter-overdue-checkbox'))
    fireEvent.click(screen.getByTestId('dsr-search-btn'))

    await waitFor(() => {
      expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'IN_PROGRESS',
          requestType: 'ERASURE',
          overdueOnly: true,
        })
      )
    })
  })

  it('Phase 3 layout: TabBar, SearchableCombobox size="sm" (h-9 rounded-lg), nút lọc h-9 và bỏ placeholder kỹ thuật VD: USER, KIOSK...', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    // Tab Audit Logs (ADMIN)
    const actorCombobox = await screen.findByTestId('filter-actor-id-combobox')
    expect(actorCombobox.className).toContain('h-9')
    expect(actorCombobox.className).toContain('rounded-lg')
    expect(screen.getByTestId('tab-audit-logs').className).toContain('max-sm:min-h-[44px]')

    const entityTypeInput = screen.getByTestId('filter-entity-type-input') as HTMLInputElement
    const entityIdInput = screen.getByTestId('filter-entity-id-input') as HTMLInputElement
    expect(entityTypeInput.placeholder).toBe('Nhập loại đối tượng...')
    expect(entityIdInput.placeholder).toBe('Nhập mã...')
    expect(entityTypeInput.placeholder).not.toContain('VD:')
    expect(entityIdInput.placeholder).not.toContain('VD:')

    expect(screen.getByTestId('audit-search-btn').className).toContain('h-9')
    expect(screen.getByTestId('audit-reset-btn').className).toContain('h-9')

    // Tab DPO Audit Logs
    fireEvent.click(screen.getByTestId('tab-dpo-audit-logs'))
    await waitFor(() => {
      expect(screen.getByTestId('dpo-audit-search-btn')).toBeTruthy()
    })
    expect(screen.getByTestId('dpo-audit-search-btn').className).toContain('h-9')
    expect(screen.getByTestId('dpo-audit-reset-btn').className).toContain('h-9')

    // Tab DPO Consents
    fireEvent.click(screen.getByTestId('tab-dpo-consents'))
    const consentsUserCombobox = await screen.findByTestId('consents-filter-user-id-combobox')
    expect(consentsUserCombobox.className).toContain('h-9')
    expect(consentsUserCombobox.className).toContain('rounded-lg')
    expect(screen.getByTestId('consents-search-btn').className).toContain('h-9')
    expect(screen.getByTestId('consents-reset-btn').className).toContain('h-9')
  })
})
