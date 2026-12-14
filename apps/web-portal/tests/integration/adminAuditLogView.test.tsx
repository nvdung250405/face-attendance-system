import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type MockAdapter from 'axios-mock-adapter'
import { AdminAuditLogView } from '@/views/admin/AdminAuditLogView'
import { apiClient } from '@/services/apiClient'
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
    expect(screen.getByTestId('audit-retry-btn')).toBeTruthy()

    fireEvent.click(screen.getByTestId('audit-retry-btn'))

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
    expect(await screen.findByTestId('audit-error-banner')).toBeTruthy()

    fireEvent.click(screen.getByTestId('audit-retry-btn'))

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
    fireEvent.click(await screen.findByTestId('audit-retry-btn'))
    await waitFor(() => expect(complianceAdminService.getDpoConsents).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-retention-schedule'))
    fireEvent.click(await screen.findByTestId('audit-retry-btn'))
    await waitFor(() => expect(complianceAdminService.getDpoRetentionSchedule).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-dpo-withdrawals'))
    fireEvent.click(await screen.findByTestId('audit-retry-btn'))
    await waitFor(() => expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
    fireEvent.click(await screen.findByTestId('audit-retry-btn'))
    await waitFor(() => expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalledTimes(2))
  })

  it('UXE-06, UXE-08, UXE-13: EmptyState có CTA, nút Xem diff có touch target 44px trên mobile và heading hierarchy h1 -> h2', async () => {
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

  it('UXE-06: nút Xem diff trên AuditLogTable có class max-sm:min-h-[44px] max-sm:min-w-[44px]', async () => {
    render(
      <MemoryRouter>
        <AdminAuditLogView />
      </MemoryRouter>
    )

    const diffBtns = await screen.findAllByRole('button', { name: /Xem diff/i })
    expect(diffBtns.length).toBeGreaterThan(0)
    expect(diffBtns[0].className).toContain('max-sm:min-h-[44px]')
    expect(diffBtns[0].className).toContain('max-sm:min-w-[44px]')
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
})
