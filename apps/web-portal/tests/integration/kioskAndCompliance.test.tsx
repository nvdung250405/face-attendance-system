/**
 * Integration & Unit Tests cho Module Quản trị Trạm Kiosk & Tuân thủ DPO
 * (DD-WEB-019, DD-WEB-022, UXD-WEB-008, UXD-WEB-009, BLD-WEB-021, TASK-WEB-027).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import type MockAdapter from 'axios-mock-adapter'
import { KioskRegistrationModal } from '@/components/kiosk/KioskRegistrationModal'
import { ReissuedTokenDialog } from '@/components/kiosk/ReissuedTokenDialog'
import { KioskKpiCards } from '@/components/kiosk/KioskKpiCards'
import { DpoComplianceAuditLogTable } from '@/components/compliance/DpoComplianceAuditLogTable'
import { AdminKioskManagementView } from '@/views/admin/AdminKioskManagementView'
import { AdminAuditLogView } from '@/views/admin/AdminAuditLogView'
import { apiClient } from '@/services/apiClient'
import { useAuthStore } from '@/store/authStore'
import { useKioskRegistryStore } from '@/store/kioskRegistryStore'
import { complianceAdminService } from '@/services/complianceAdminService'
import { normalizeApiError } from '@/services/errorNormalizer'
import { dataSubjectService } from '@/services/dataSubjectService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { createMockServer, restoreMockServer, setupDefaultMockHandlers } from '@tests/mocks'
import { mockSiteList } from '@tests/mocks/fixtures'
import type {
  UserProfile,
  KioskItemResponse,
  AuditLogItem,
  DpoConsentAuditItem,
  DpoConsentWithdrawalItem,
  RetentionScheduleItem,
  DataSubjectRequestItem,
  PageResponse,
} from '@/types'

const renderUi = (ui: React.ReactElement) => render(<TooltipProvider>{ui}</TooltipProvider>)

const toPaginatedArray = <T,>(items: T[]): T[] & PageResponse<T> =>
  Object.assign([...items], {
    content: items,
    totalElements: items.length,
    totalPages: 1,
    page: 0,
    size: 20,
    first: true,
    last: true,
  })

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const mockStompSubscribe = vi.fn((_topic?: string, _cb?: unknown) => ({ unsubscribe: vi.fn() }))
let mockStompConnected = true

vi.mock('@/services/hooks/useStompClient', () => ({
  useStompClient: () => ({
    status: mockStompConnected ? 'CONNECTED' : 'DISCONNECTED',
    isConnected: mockStompConnected,
    connect: vi.fn(),
    disconnect: vi.fn(),
    subscribe: mockStompSubscribe,
  }),
}))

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
  department: 'Khối CNTT & An ninh',
}

const mockDpoUser: UserProfile = {
  id: 99,
  employeeCode: 'DPO-001',
  fullName: 'Cán bộ Bảo vệ Dữ liệu (DPO)',
  email: 'dpo@company.com',
  role: 'DPO',
  siteId: 1,
  employmentStatus: 'ACTIVE',
  biometricStatus: 'ENROLLED',
  status: 'ACTIVE',
  hasBiometric: false,
  hasPin: true,
  department: 'Ban Pháp chế & Tuân thủ',
}

const mockKiosks: KioskItemResponse[] = [
  {
    id: 'KSK-HQ-LOBBY-01',
    kioskId: 'KSK-HQ-LOBBY-01',
    siteId: 1,
    siteName: 'Trụ sở Chính',
    name: 'Kiosk Sảnh Chính Tòa A',
    locationName: 'Tầng 1 - Sảnh chính HQ',
    location: 'Tầng 1 - Sảnh chính HQ',
    isActive: true,
    offlineCacheTtlHours: 72,
    dlqCount: 0,
    ipAddress: '192.168.10.101',
    status: 'ACTIVE_ONLINE',
    lastPingAt: new Date(Date.now() - 60 * 1000).toISOString(), // 1 phút trước (Khỏe mạnh)
    appVersion: 'v2.4.0',
  },
  {
    id: 'KSK-F1-GATE-02',
    kioskId: 'KSK-F1-GATE-02',
    siteId: 1,
    siteName: 'Trụ sở Chính',
    name: 'Kiosk Cổng Phụ Xưởng 1',
    locationName: 'Cổng 2B - Khu công nghiệp Sài Đồng',
    location: 'Cổng 2B - Khu công nghiệp Sài Đồng',
    isActive: true,
    offlineCacheTtlHours: 48,
    dlqCount: 3,
    ipAddress: '192.168.20.102',
    status: 'ACTIVE_ONLINE',
    lastPingAt: new Date(Date.now() - 12 * 60 * 1000).toISOString(), // 12 phút trước (> 5 phút -> Ping Stale)
    appVersion: 'v2.3.9',
  },
  {
    id: 'KSK-F2-CANTEEN-03',
    kioskId: 'KSK-F2-CANTEEN-03',
    siteId: 2,
    siteName: 'Chi nhánh HCM',
    name: 'Kiosk Nhà Ăn Khu B',
    locationName: 'Tầng 2 - Canteen',
    location: 'Tầng 2 - Canteen',
    isActive: false,
    offlineCacheTtlHours: 24,
    dlqCount: 0,
    ipAddress: '192.168.20.103',
    status: 'INACTIVE',
    lastPingAt: '2026-09-01T10:00:00Z',
    appVersion: 'v2.3.5',
  },
]

const mockAuditLogs: AuditLogItem[] = [
  {
    id: 101,
    createdAt: '2026-10-14T09:30:00Z',
    actorId: 1,
    actorEmail: 'admin@company.com',
    action: 'KIOSK_REGISTERED',
    entityType: 'KIOSK',
    entityId: 'KSK-HQ-LOBBY-01',
    isFallbackOverride: false,
    targetResource: 'KIOSK:KSK-HQ-LOBBY-01',
    ipAddress: '10.0.1.50',
    newValues: { kioskId: 'KSK-HQ-LOBBY-01', location: 'Tầng 1 HQ' },
  },
  {
    id: 102,
    createdAt: '2026-10-14T10:15:00Z',
    actorId: 1042,
    actorEmail: 'emp1042@company.com',
    action: 'CONSENT_WITHDRAWN',
    entityType: 'BIOMETRIC_PROFILE',
    entityId: 'EMP-1042',
    isFallbackOverride: false,
    targetResource: 'BIOMETRIC_PROFILE:EMP-1042',
    ipAddress: '192.168.1.15',
    oldValues: { biometricConsent: true },
    newValues: { biometricConsent: false, retentionDeadlineDays: 7 },
  },
]

const mockConsents: DpoConsentAuditItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeId: 1042,
    employeeCode: 'EMP-1042',
    fullName: 'Nguyễn Văn A',
    sessionPurpose: 'INITIAL_ENROLL',
    consentVersion: 'v2.1',
    consentSignedAt: '2026-01-15T08:00:00Z',
    agreedAt: '2026-01-15T08:00:00Z',
    ipAddress: '192.168.1.50',
    status: 'REVOKED',
  },
  {
    id: 2,
    userId: 1088,
    employeeId: 1088,
    employeeCode: 'EMP-1088',
    fullName: 'Trần Thị B',
    sessionPurpose: 'INITIAL_ENROLL',
    consentVersion: 'v2.1',
    consentSignedAt: '2026-02-10T09:00:00Z',
    agreedAt: '2026-02-10T09:00:00Z',
    ipAddress: '192.168.1.88',
    status: 'ACTIVE',
  },
]

const mockRetentionItems: RetentionScheduleItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeId: 1042,
    employeeCode: 'EMP-1042',
    fullName: 'Nguyễn Văn A',
    terminatedDate: '2026-10-14',
    resignedAt: '2026-10-14T10:15:00Z',
    purgeDueDate: '2026-11-03',
    scheduledDestructionDate: '2026-10-21T10:15:00Z',
    pendingPurgeTemplatesCount: 3,
    status: 'SCHEDULED',
  },
]

const mockWithdrawals: DpoConsentWithdrawalItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeId: 1042,
    employeeCode: 'EMP-1042',
    fullName: 'Nguyễn Văn A',
    withdrawnAt: '2026-10-14T09:00:00Z',
    biometricDisposalDueAt: '2026-11-03T09:00:00Z',
    status: 'PENDING_DISPOSAL',
    reason: 'Chuyển sang phương thức điểm danh thẻ từ',
  },
]

const mockDataRequests: DataSubjectRequestItem[] = [
  {
    id: 1,
    userId: 1042,
    employeeId: 1042,
    employeeCode: 'EMP-1042',
    fullName: 'Nguyễn Văn A',
    requestType: 'ACCESS',
    description: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
    detail: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
    status: 'RECEIVED',
    dueAt: '2026-10-04T08:30:00Z',
    createdAt: '2026-10-01T08:30:00Z',
    submittedAt: '2026-10-01T08:30:00Z',
  },
]

describe('Module Quản trị Trạm Kiosk & Tuân thủ DPO (TASK-WEB-027)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    vi.restoreAllMocks()
    mockStompConnected = true
    mock = createMockServer(apiClient)
    setupDefaultMockHandlers(mock)
    localStorage.clear()
    sessionStorage.clear()
    window.alert = vi.fn()
    useKioskRegistryStore.getState().clearStore()

    // Default Auth là ADMIN
    useAuthStore.setState({
      session: {
        accessToken: 'mock-admin-access-token',
        refreshToken: 'mock-admin-refresh-token',
        tokenType: 'Bearer',
        expiresAt: Date.now() + 3600000,
        user: { ...mockAdminUser },
      },
      user: { ...mockAdminUser },
      isAuthenticated: true,
      isInitialized: true,
    })

    // Mock service default responses
    vi.spyOn(siteDepartmentService, 'listSites').mockResolvedValue(mockSiteList)
    vi.spyOn(complianceAdminService, 'getKiosks').mockResolvedValue(mockKiosks)
    vi.spyOn(complianceAdminService, 'getAuditLogs').mockResolvedValue({
      content: mockAuditLogs,
      totalElements: mockAuditLogs.length,
      totalPages: 1,
      page: 0,
      size: 20,
      first: true,
      last: true,
    })
    vi.spyOn(complianceAdminService, 'getDpoAuditLogs').mockResolvedValue({
      content: mockAuditLogs,
      totalElements: mockAuditLogs.length,
      totalPages: 1,
      page: 0,
      size: 20,
      first: true,
      last: true,
    })
    vi.spyOn(complianceAdminService, 'getDpoConsents').mockResolvedValue(
      toPaginatedArray(mockConsents)
    )
    vi.spyOn(complianceAdminService, 'getDpoRetentionSchedule').mockResolvedValue(
      toPaginatedArray(mockRetentionItems)
    )
    vi.spyOn(complianceAdminService, 'getDpoConsentWithdrawals').mockResolvedValue(
      toPaginatedArray(mockWithdrawals)
    )
    vi.spyOn(dataSubjectService, 'getDpoDataRequests').mockResolvedValue(
      toPaginatedArray(mockDataRequests)
    )
    vi.spyOn(dataSubjectService, 'updateDataRequestStatus').mockImplementation(async (id, data) => ({
      id,
      userId: 1042,
      employeeId: 1042,
      employeeCode: 'EMP-1042',
      fullName: 'Nguyễn Văn A',
      requestType: 'ACCESS',
      description: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
      detail: 'Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.',
      status: data.status,
      dueAt: '2026-10-04T08:30:00Z',
      createdAt: '2026-10-01T08:30:00Z',
      submittedAt: '2026-10-01T08:30:00Z',
      respondedAt: new Date().toISOString(),
      handledAt: new Date().toISOString(),
      handledBy: 99,
      reviewNote: data.reviewNote ?? data.response ?? data.adminNote ?? null,
      response: data.reviewNote ?? data.response ?? data.adminNote ?? null,
      adminNote: data.reviewNote ?? data.response ?? data.adminNote ?? null,
    }))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    restoreMockServer(mock)
    localStorage.clear()
    sessionStorage.clear()
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 1. KioskRegistrationModal Tests (DD-WEB-019 - Secret Token 1 lần trên RAM)
  // ────────────────────────────────────────────────────────────────────────────
  describe('1. KioskRegistrationModal (Đăng ký Kiosk & Secret Token RAM)', () => {
    it('không hiển thị khi isOpen = false', () => {
      const { container } = render(
        <KioskRegistrationModal isOpen={false} sites={mockSiteList} onClose={vi.fn()} onSuccess={vi.fn()} />
      )
      expect(container.firstChild).toBeNull()
    })

    it('hiển thị form nhập thông tin Kiosk theo id/siteId/locationName/offlineCacheTtlHours', () => {
      renderUi(
        <KioskRegistrationModal
          isOpen={true}
          sites={mockSiteList}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onRegisterKiosk={(req) =>
            complianceAdminService.registerKiosk(req).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      expect(screen.getByText('Đăng ký trạm chấm công mới')).toBeTruthy()
      expect(screen.queryByText(/Secret Token/i)).toBeNull()
      expect(screen.getByTestId('kiosk-id-input')).toBeTruthy()
      expect(screen.getByTestId('kiosk-site-select')).toBeTruthy()
      expect(screen.getByTestId('kiosk-location-input')).toBeTruthy()
      expect(screen.getByTestId('kiosk-ttl-input')).toBeTruthy()
      expect((screen.getByTestId('kiosk-ttl-input') as HTMLInputElement).max).toBe('168')
      expect((screen.getByTestId('submit-register-kiosk-btn') as HTMLButtonElement).disabled).toBe(true)
    })

    it('đăng ký Kiosk thành công: gửi id hợp lệ, lưu Secret Token vào Zustand RAM, KHÔNG lưu vào Local/SessionStorage', async () => {
      const mockNewToken = 'ksk_sec_ram_abc123456789xyz'
      const mockRegister = vi.spyOn(complianceAdminService, 'registerKiosk').mockResolvedValue({
        kiosk: {
          id: 'KSK-TEST-01',
          kioskId: 'KSK-TEST-01',
          siteId: mockSiteList[0].id,
          locationName: 'Phòng Lab QA',
          isActive: true,
          status: 'ACTIVE_ONLINE',
          offlineCacheTtlHours: 48,
          dlqCount: 0,
          lastPingAt: new Date().toISOString(),
        },
        kioskSecret: mockNewToken,
        secretToken: mockNewToken,
      })

      const onSuccessMock = vi.fn()
      renderUi(
        <KioskRegistrationModal
          isOpen={true}
          sites={mockSiteList}
          onClose={vi.fn()}
          onSuccess={onSuccessMock}
          onRegisterKiosk={(req) =>
            complianceAdminService.registerKiosk(req).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      fireEvent.change(screen.getByTestId('kiosk-id-input'), {
        target: { value: 'ksk-test-01' },
      })
      fireEvent.click(screen.getByTestId('kiosk-site-select'))
      fireEvent.mouseDown(
        screen.getByRole('option', {
          name: `${mockSiteList[0].siteName} (${mockSiteList[0].siteCode})`,
        })
      )
      fireEvent.change(screen.getByTestId('kiosk-location-input'), {
        target: { value: 'Phòng Lab QA' },
      })
      fireEvent.change(screen.getByTestId('kiosk-ttl-input'), {
        target: { value: '48' },
      })

      fireEvent.click(screen.getByTestId('submit-register-kiosk-btn'))

      await waitFor(() => {
        expect(mockRegister).toHaveBeenCalledWith({
          id: 'KSK-TEST-01',
          siteId: mockSiteList[0].id,
          locationName: 'Phòng Lab QA',
          offlineCacheTtlHours: 48,
        })
        expect(screen.getByTestId('secret-token-value')).toBeTruthy()
      })

      expect(screen.getByTestId('secret-token-value').textContent).toContain(mockNewToken)
      expect(screen.getByText(/LƯU Ý BẢO MẬT BẮT BUỘC/i)).toBeTruthy()
      expect(screen.getByText(/CHỈ ĐƯỢC HIỂN THỊ DUY NHẤT 1 LẦN/i)).toBeTruthy()

      // Token lưu trên RAM store, tuyệt đối không lưu localStorage/sessionStorage
      expect(useKioskRegistryStore.getState().secretTokens['KSK-TEST-01']).toBe(mockNewToken)
      expect(localStorage.getItem('kiosk_token')).toBeNull()
      expect(sessionStorage.getItem('kiosk_token')).toBeNull()

      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: vi.fn().mockResolvedValue(undefined),
        },
        writable: true,
        configurable: true,
      })
      fireEvent.click(screen.getByTestId('copy-token-btn'))
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(mockNewToken)
    })

    it('nút Hủy gọi callback onClose', async () => {
      const handleClose = vi.fn()
      renderUi(
        <KioskRegistrationModal
          isOpen={true}
          sites={mockSiteList}
          onClose={handleClose}
          onSuccess={vi.fn()}
        />
      )

      fireEvent.click(screen.getByTestId('cancel-kiosk-btn'))
      expect(handleClose).toHaveBeenCalled()
    })

    it('validate regex mã Kiosk, chặn offlineCacheTtlHours > 168 và hiển thị lỗi 409 CONFLICT', async () => {
      const registerSpy = vi.spyOn(complianceAdminService, 'registerKiosk').mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            status: 409,
            detail: 'Mã trạm Kiosk KSK-HQ-LOBBY-01 đã tồn tại.',
            errorCode: 'CONFLICT',
          },
        },
      })

      renderUi(
        <KioskRegistrationModal
          isOpen={true}
          sites={mockSiteList}
          onClose={vi.fn()}
          onSuccess={vi.fn()}
          onRegisterKiosk={(req) =>
            complianceAdminService.registerKiosk(req).catch((e) => {
              throw normalizeApiError(e)
            })
          }
        />
      )

      // Regex không hợp lệ (quá ngắn)
      fireEvent.change(screen.getByTestId('kiosk-id-input'), { target: { value: 'AB' } })
      fireEvent.change(screen.getByTestId('kiosk-location-input'), { target: { value: 'Sảnh A' } })
      fireEvent.click(screen.getByTestId('submit-register-kiosk-btn'))
      expect(screen.getAllByText(/Mã trạm chấm công phải dài 3–64 ký tự/i).length).toBeGreaterThanOrEqual(1)
      expect(registerSpy).not.toHaveBeenCalled()

      // TTL vượt 168 giờ
      fireEvent.change(screen.getByTestId('kiosk-id-input'), { target: { value: 'KSK-HQ-LOBBY-01' } })
      fireEvent.change(screen.getByTestId('kiosk-ttl-input'), { target: { value: '200' } })
      fireEvent.click(screen.getByTestId('submit-register-kiosk-btn'))
      expect(screen.getAllByText(/1 đến 168 giờ/i).length).toBeGreaterThanOrEqual(1)
      expect(registerSpy).not.toHaveBeenCalled()

      // Trùng mã Kiosk -> 409 CONFLICT
      fireEvent.change(screen.getByTestId('kiosk-ttl-input'), { target: { value: '24' } })
      fireEvent.click(screen.getByTestId('submit-register-kiosk-btn'))
      await waitFor(() => {
        expect(registerSpy).toHaveBeenCalledWith({
          id: 'KSK-HQ-LOBBY-01',
          siteId: mockSiteList[0].id,
          locationName: 'Sảnh A',
          offlineCacheTtlHours: 24,
        })
        expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(1)
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 2. AdminKioskManagementView Tests (Cảnh báo Ping Stale, Token RAM)
  // ────────────────────────────────────────────────────────────────────────────
  describe('2. AdminKioskManagementView (Màn hình Quản lý Trạm Kiosk)', () => {
    it('render danh sách trạm Kiosk và thẻ KPI tổng quan', async () => {
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText('Quản lý trạm chấm công')).toBeTruthy()
      })
      expect(screen.queryByTestId('kiosk-stomp-warning-banner')).toBeNull()

      // KPI cards: 3 total, 1 ACTIVE_ONLINE healthy, 1 stale (>5m), 1 INACTIVE
      expect(screen.getByTestId('kpi-total-kiosks').textContent).toBe('3')
      expect(screen.getByTestId('kpi-online-kiosks').textContent).toBe('1')
      expect(screen.getByTestId('kpi-stale-kiosks').textContent).toBe('1')
      expect(screen.getByTestId('kpi-offline-kiosks').textContent).toBe('1')

      expect(screen.getByText('Tầng 1 - Sảnh chính HQ')).toBeTruthy()
      expect(screen.getByText('Cổng 2B - Khu công nghiệp Sài Đồng')).toBeTruthy()
      expect(screen.getByText('Tầng 2 - Canteen')).toBeTruthy()
      expect(screen.getByTestId('kiosk-dlq-badge-KSK-HQ-LOBBY-01').textContent).toContain('0 xung đột')
      expect(screen.getByTestId('kiosk-dlq-badge-KSK-F1-GATE-02').textContent).toContain('3 xung đột')
    })

    it('hiển thị cảnh báo mất kết nối thời gian thực khi STOMP ngắt kết nối', async () => {
      mockStompConnected = false
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      const banner = await screen.findByTestId('kiosk-stomp-warning-banner')
      expect(banner.getAttribute('role')).toBe('status')
      expect(banner.textContent).toContain('Mất kết nối kênh cập nhật thời gian thực')
    })

    it('phát hiện và cảnh báo trạm Kiosk mất Ping quá 5 phút theo DD-WEB-019', async () => {
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('stale-ping-warning-banner')).toBeTruthy()
      })

      const banner = screen.getByTestId('stale-ping-warning-banner')
      expect(banner.textContent).toContain('Cảnh báo: Có')
      expect(banner.textContent).toContain('KSK-F1-GATE-02')
      expect(screen.getByTestId('ping-stale-badge-KSK-F1-GATE-02').textContent).toContain('Mất tín hiệu > 5 phút')
      expect(screen.queryByText(/Mất Ping/i)).toBeNull()
      expect(screen.queryByText(/MẤT TÍN HIỆU > 5P/)).toBeNull()

      const siteCombobox = screen.getByTestId('filter-kiosk-site-select')
      expect(siteCombobox.className).toContain('h-9')
      expect(siteCombobox.className).toContain('rounded-lg')
    })

    it('vai trò ADMIN: hiển thị nút Đăng ký mới và nút Xoay vòng Token', async () => {
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('open-register-kiosk-btn')).toBeTruthy()
      })

      expect(screen.getByText('Đăng ký trạm')).toBeTruthy()
      fireEvent.pointerDown(screen.getByTestId('kiosk-actions-menu-KSK-HQ-LOBBY-01'), {
        button: 0,
        ctrlKey: false,
      })
      const reissueBtn = await screen.findByTestId('reissue-token-btn-KSK-HQ-LOBBY-01')
      expect(reissueBtn).toBeTruthy()
      expect(reissueBtn.getAttribute('title')).toContain('Xoay vòng khóa')
      expect(screen.queryByText(/Secret Token/i)).toBeNull()
    })

    it('xoay vòng Secret Token cho Kiosk qua rotateKioskSecret và lưu token mới trên RAM', async () => {
      const mockRotatedToken = 'ksk_rotated_ram_token_999'
      const rotateSpy = vi.spyOn(complianceAdminService, 'rotateKioskSecret').mockResolvedValue({
        kiosk: mockKiosks[0],
        kioskSecret: mockRotatedToken,
        secretToken: mockRotatedToken,
      })

      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('kiosk-actions-menu-KSK-HQ-LOBBY-01')).toBeTruthy()
      })

      fireEvent.pointerDown(screen.getByTestId('kiosk-actions-menu-KSK-HQ-LOBBY-01'), {
        button: 0,
        ctrlKey: false,
      })
      fireEvent.click(await screen.findByTestId('reissue-token-btn-KSK-HQ-LOBBY-01'))

      const confirmBtn = await screen.findByTestId('confirm-reissue-btn')
      fireEvent.click(confirmBtn)

      await waitFor(() => {
        expect(rotateSpy).toHaveBeenCalledWith('KSK-HQ-LOBBY-01')
        expect(screen.getByTestId('reissued-token-value')).toBeTruthy()
      })

      expect(screen.getByTestId('reissued-token-value').textContent).toContain(mockRotatedToken)
      expect(useKioskRegistryStore.getState().secretTokens['KSK-HQ-LOBBY-01']).toBe(mockRotatedToken)
      expect(localStorage.getItem('kiosk_token')).toBeNull()
      expect(sessionStorage.getItem('kiosk_token')).toBeNull()

      fireEvent.click(screen.getByTestId('close-reissued-token-modal-btn'))
      expect(screen.queryByTestId('reissued-token-value')).toBeNull()
    })

    it('dọn sạch RAM store khi component unmount', async () => {
      useKioskRegistryStore.getState().setSecretToken('TEMP_KEY', 'temp_val')
      expect(useKioskRegistryStore.getState().secretTokens['TEMP_KEY']).toBe('temp_val')

      const { unmount } = render(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      unmount()
      expect(useKioskRegistryStore.getState().secretTokens).toEqual({})
    })

    it('mở KioskDetailDrawer khi click vào thẻ/dòng trạm Kiosk và hiển thị thông tin cấu hình & Offline Cache TTL', async () => {
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('kiosk-card-KSK-HQ-LOBBY-01')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('kiosk-card-KSK-HQ-LOBBY-01'))

      await waitFor(() => {
        expect(screen.getByTestId('kiosk-detail-drawer')).toBeTruthy()
      })

      expect(screen.getByTestId('kiosk-status-badge')).toBeTruthy()
      expect(screen.getByTestId('kiosk-offline-ttl-value').textContent).toBe('72h')
      expect(screen.getByText('192.168.10.101')).toBeTruthy()
      expect(screen.getByText('v2.4.0')).toBeTruthy()

      fireEvent.click(screen.getByTestId('detail-drawer-close-btn'))
      await waitFor(() => {
        expect(useKioskRegistryStore.getState().selectedKioskId).toBeNull()
      })
    })

    it('cập nhật trạng thái trạm Kiosk tức thời trong RAM qua STOMP topic /topic/kiosk-status', async () => {
      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('kpi-online-kiosks').textContent).toBe('1')
        expect(screen.getByTestId('kpi-offline-kiosks').textContent).toBe('1')
      })

      act(() => {
        useKioskRegistryStore.getState().updateKioskStatus('KSK-HQ-LOBBY-01', 'ACTIVE_OFFLINE')
      })

      await waitFor(() => {
        expect(screen.getByTestId('kpi-online-kiosks').textContent).toBe('0')
        expect(screen.getByTestId('kpi-offline-kiosks').textContent).toBe('2')
      })

      act(() => {
        useKioskRegistryStore.getState().updateKioskStatus('KSK-HQ-LOBBY-01', 'ACTIVE_ONLINE')
      })
      await waitFor(() => {
        expect(screen.getByTestId('kpi-online-kiosks').textContent).toBe('1')
        expect(screen.getByTestId('kpi-offline-kiosks').textContent).toBe('1')
      })
    })

    it('đăng ký lắng nghe STOMP topic /topic/kiosk-status khi màn hình được khởi tạo', async () => {
      let capturedTopic = ''
      let capturedCallback: ((msg: { body: string }) => void) | undefined = undefined

      mockStompSubscribe.mockImplementation((topic?: string, cb?: unknown) => {
        capturedTopic = topic || ''
        capturedCallback = cb as (msg: { body: string }) => void
        return {
          unsubscribe: vi.fn(),
        }
      })

      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(mockStompSubscribe).toHaveBeenCalled()
      })
      expect(capturedTopic).toBe('/topic/kiosk-status')

      act(() => {
        capturedCallback?.({
          body: JSON.stringify({
            kioskId: 'KSK-HQ-LOBBY-01',
            status: 'ACTIVE_OFFLINE',
            lastPingAt: new Date().toISOString(),
            dlqCount: 5,
          }),
        })
      })

      await waitFor(() => {
        const kiosk = useKioskRegistryStore.getState().kiosks.find((k) => k.id === 'KSK-HQ-LOBBY-01')
        expect(kiosk?.status).toBe('ACTIVE_OFFLINE')
        expect(kiosk?.dlqCount).toBe(5)
        expect(screen.getByTestId('kiosk-dlq-badge-KSK-HQ-LOBBY-01').textContent).toContain('5 xung đột')
      })

      // Mở KioskDetailDrawer kiểm tra dlqCount đồng bộ
      fireEvent.click(screen.getByTestId('kiosk-card-KSK-HQ-LOBBY-01'))
      await waitFor(() => {
        expect(screen.getByTestId('kiosk-detail-dlq-badge').textContent).toContain('5 xung đột')
      })
    })

    it('mở KioskConfigModal, gửi PUT /admin/kiosks/{id} và cập nhật dòng trạm Kiosk trên bảng', async () => {
      const updateSpy = vi.spyOn(complianceAdminService, 'updateKiosk')

      renderUi(
        <MemoryRouter>
          <AdminKioskManagementView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('configure-kiosk-btn-KSK-HQ-LOBBY-01')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('configure-kiosk-btn-KSK-HQ-LOBBY-01'))

      await waitFor(() => {
        expect(screen.getByTestId('kiosk-config-modal')).toBeTruthy()
      })

      const updatedKiosks: KioskItemResponse[] = mockKiosks.map((k) =>
        k.id === 'KSK-HQ-LOBBY-01'
          ? {
              ...k,
              locationName: 'Tầng 1 - Cổng VIP Mới',
              location: 'Tầng 1 - Cổng VIP Mới',
              offlineCacheTtlHours: 96,
            }
          : k
      )
      vi.mocked(complianceAdminService.getKiosks).mockResolvedValueOnce(updatedKiosks)

      fireEvent.change(screen.getByTestId('kiosk-config-location-input'), {
        target: { value: 'Tầng 1 - Cổng VIP Mới' },
      })
      fireEvent.change(screen.getByTestId('kiosk-config-ttl-input'), {
        target: { value: '96' },
      })

      fireEvent.click(screen.getByTestId('submit-kiosk-config-btn'))

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith(
          'KSK-HQ-LOBBY-01',
          expect.objectContaining({
            siteId: 1,
            locationName: 'Tầng 1 - Cổng VIP Mới',
            isActive: true,
            offlineCacheTtlHours: 96,
          })
        )
      })

      const putCalls = mock.history.put.filter((req) =>
        req.url?.includes('/admin/kiosks/KSK-HQ-LOBBY-01')
      )
      expect(putCalls.length).toBeGreaterThanOrEqual(1)

      await waitFor(() => {
        expect(screen.queryByTestId('kiosk-config-modal')).toBeNull()
        expect(screen.getByText('Tầng 1 - Cổng VIP Mới')).toBeTruthy()
      })
    })
  })

  // ────────────────────────────────────────────────────────────────────────────
  // 3. AdminAuditLogView Tests (Audit Logs, DPO Consents, Retention 20 ngày)
  // ────────────────────────────────────────────────────────────────────────────
  describe('3. AdminAuditLogView (Tra cứu Kiểm toán & Tuân thủ DPO)', () => {
    it('hiển thị nhãn Chế độ Chỉ đọc và đủ 6 Tab chức năng cho ADMIN', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByText('Kiểm toán & Tuân thủ')).toBeTruthy()
      })

      // Banner chỉ đọc
      expect(screen.getByTestId('read-only-compliance-banner').textContent).toContain(
        'Chế độ kiểm toán & giám sát chỉ đọc'
      )

      // 6 Tabs
      expect(screen.getByTestId('tab-audit-logs')).toBeTruthy()
      expect(screen.getByTestId('tab-dpo-audit-logs')).toBeTruthy()
      expect(screen.getByTestId('tab-dpo-consents')).toBeTruthy()
      expect(screen.getByTestId('tab-retention-schedule')).toBeTruthy()
      expect(screen.getByTestId('tab-retention-schedule').textContent).toContain('Lịch tiêu hủy 20 ngày')
      expect(screen.getByTestId('tab-dpo-withdrawals')).toBeTruthy()
      expect(screen.getByTestId('tab-dpo-data-requests')).toBeTruthy()
    })

    it('Tab 1: hiển thị bộ lọc kiểm toán và tải danh sách Audit Logs', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('filter-action-input')).toBeTruthy()
      })

      expect(screen.getByTestId('filter-actor-id-combobox')).toBeTruthy()
      expect(screen.getByTestId('filter-entity-type-input')).toBeTruthy()
      expect(screen.getByTestId('filter-entity-id-input')).toBeTruthy()
      expect(screen.getByTestId('filter-start-date-input')).toBeTruthy()
      expect(screen.getByTestId('filter-end-date-input')).toBeTruthy()
      expect(screen.getByTestId('audit-search-btn')).toBeTruthy()

      // Kiểm tra dữ liệu bảng
      await waitFor(() => {
        expect(screen.getByText('admin@company.com')).toBeTruthy()
      })
      expect(screen.getByText('KIOSK:KSK-HQ-LOBBY-01')).toBeTruthy()
      expect(screen.getByText('emp1042@company.com')).toBeTruthy()

      // Lọc theo form
      fireEvent.change(screen.getByTestId('filter-entity-type-input'), {
        target: { value: 'KIOSK' },
      })
      fireEvent.click(screen.getByTestId('audit-search-btn'))

      await waitFor(() => {
        expect(complianceAdminService.getAuditLogs).toHaveBeenCalledWith(
          expect.objectContaining({
            entityType: 'KIOSK',
          })
        )
      })
    })

    it('Tab 1: xem chi tiết diff thay đổi JSON khi bấm Xem thay đổi', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getAllByText('Xem thay đổi')[0]).toBeTruthy()
      })
      expect(screen.queryByText(/Xem diff/i)).toBeNull()
      expect(screen.queryByText('OVERRIDE')).toBeNull()

      // Bấm Xem thay đổi
      fireEvent.click(screen.getAllByText('Xem thay đổi')[0])

      await waitFor(() => {
        expect(screen.getByText(/Chi tiết Kiểm toán #/i)).toBeTruthy()
      })

      expect(screen.getByText(/Giá trị mới cập nhật:/i)).toBeTruthy()
    })

    it('Tab 2: chuyển sang tab DPO Consents và hiển thị bảng hồ sơ cam kết', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('tab-dpo-consents')).toBeTruthy()
      })

      // Click tab DPO Consents
      fireEvent.click(screen.getByTestId('tab-dpo-consents'))

      await waitFor(() => {
        expect(complianceAdminService.getDpoConsents).toHaveBeenCalled()
        expect(screen.getByText(/EMP-1042/)).toBeTruthy()
      })

      expect(screen.getByText('Danh sách ký cam kết đồng thuận')).toBeTruthy()
      expect(screen.getByText('Nguyễn Văn A')).toBeTruthy()
      expect(screen.getAllByText('Đăng ký khuôn mặt lần đầu').length).toBeGreaterThanOrEqual(2)
      expect(screen.getByText(/EMP-1088/)).toBeTruthy()
    })

    it('Tab 3: chuyển sang tab Retention Schedule và hiển thị lịch tiêu hủy 20 ngày theo NĐ 356/2025', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('tab-retention-schedule')).toBeTruthy()
      })

      // Click tab Retention Schedule
      fireEvent.click(screen.getByTestId('tab-retention-schedule'))

      await waitFor(() => {
        expect(complianceAdminService.getDpoRetentionSchedule).toHaveBeenCalled()
        expect(screen.getByText(/EMP-1042/)).toBeTruthy()
      })

      expect(screen.getByText('Lịch trình tiêu hủy vector sinh trắc học (20 ngày)')).toBeTruthy()
      expect(screen.getByText('Hạn xóa sinh trắc học (20 ngày)')).toBeTruthy()
      expect(screen.getByText(/3 mẫu/)).toBeTruthy()
      expect(screen.getByText('Đang chờ xóa')).toBeTruthy()
    })

    it('Tab 4: chuyển sang tab DPO Withdrawals và hiển thị bảng rút cam kết với hạn tiêu hủy 7 ngày', async () => {
      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('tab-dpo-withdrawals')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('tab-dpo-withdrawals'))

      await waitFor(() => {
        expect(complianceAdminService.getDpoConsentWithdrawals).toHaveBeenCalled()
        expect(screen.getByText('EMP-1042')).toBeTruthy()
      })

      expect(screen.getByTestId('dpo-consent-withdrawals-table')).toBeTruthy()
      expect(screen.getByText('Danh sách rút cam kết đồng thuận')).toBeTruthy()
      expect(screen.queryByText(/Quy định Tiêu hủy khi Rút Đồng thuận/i)).toBeNull()
      expect(screen.getByText('Hạn xóa dữ liệu (7 ngày)')).toBeTruthy()
      expect(screen.getByText('Nguyễn Văn A')).toBeTruthy()
      expect(screen.getByText('Đang chờ xóa dữ liệu trong 7 ngày')).toBeTruthy()
    })

    it('vai trò DPO: ẩn tab Nhật ký Kiểm toán (Audit Logs), không gọi getAuditLogs và mặc định mở DPO Audit Logs', async () => {
      useAuthStore.setState({
        user: { ...mockDpoUser },
        isAuthenticated: true,
      })

      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(complianceAdminService.getDpoAuditLogs).toHaveBeenCalled()
      })

      expect(complianceAdminService.getAuditLogs).not.toHaveBeenCalled()
      expect(screen.queryByTestId('tab-audit-logs')).toBeNull()
      expect(screen.getByTestId('tab-dpo-audit-logs')).toBeTruthy()
      expect(screen.getByTestId('tab-dpo-consents')).toBeTruthy()
    })

    it('Tab 5 (DPO): chuyển sang tab DPO Data Requests và xử lý yêu cầu quyền chủ thể dữ liệu (DSR)', async () => {
      useAuthStore.setState({
        user: { ...mockDpoUser },
        isAuthenticated: true,
      })

      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await waitFor(() => {
        expect(screen.getByTestId('tab-dpo-data-requests')).toBeTruthy()
      })

      fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))

      await waitFor(() => {
        expect(dataSubjectService.getDpoDataRequests).toHaveBeenCalled()
        expect(screen.getByTestId('data-request-row-1')).toBeTruthy()
      })

      expect(screen.getByTestId('dpo-data-requests-table')).toBeTruthy()
      expect(screen.getByText('Yêu cầu về quyền chủ thể dữ liệu')).toBeTruthy()
      expect(screen.getByText('Nhân sự / Mã yêu cầu')).toBeTruthy()
      expect(screen.getByText('Hạn xử lý (72 giờ)')).toBeTruthy()
      expect(screen.getByText('Trạng thái')).toBeTruthy()
      expect(screen.getByText('#1 • EMP-1042')).toBeTruthy()
      expect(screen.getByTestId('dsr-filter-status-select').className).toContain('h-9')
      expect(screen.getByTestId('dsr-filter-type-select').className).toContain('h-9')
      expect(screen.getByTestId('dsr-search-btn').className).toContain('h-9')
      expect(screen.getByTestId('dsr-reset-btn').className).toContain('h-9')

      // Mở modal xử lý (quyền DPO) và kiểm tra nội dung chi tiết DSR trong DsrReviewModal
      fireEvent.click(screen.getByTestId('review-request-btn-1'))

      await waitFor(() => {
        expect(screen.getByTestId('request-status-select')).toBeTruthy()
      })
      expect(
        screen.getByText('Yêu cầu trích xuất toàn bộ dữ liệu điểm danh tháng 09/2026.')
      ).toBeTruthy()

      fireEvent.click(screen.getByTestId('request-status-select'))
      fireEvent.mouseDown(screen.getByRole('option', { name: 'Đã hoàn tất' }))
      fireEvent.change(screen.getByTestId('request-response-input'), {
        target: { value: 'Đã xuất file điểm danh gửi qua email.' },
      })

      fireEvent.click(screen.getByTestId('submit-review-btn'))

      await waitFor(() => {
        expect(dataSubjectService.updateDataRequestStatus).toHaveBeenCalledWith(
          1,
          expect.objectContaining({
            status: 'FULFILLED',
            reviewNote: 'Đã xuất file điểm danh gửi qua email.',
          })
        )
      })
    })

    it('UXE-13, UXE-14, UXE-16: EmptyState có CTA trên các bảng DPO, không lộ sessionPurpose và dùng <Badge>', async () => {
      vi.spyOn(complianceAdminService, 'getDpoConsents').mockResolvedValueOnce(toPaginatedArray([]))
      vi.spyOn(complianceAdminService, 'getDpoRetentionSchedule').mockResolvedValueOnce(toPaginatedArray([]))
      vi.spyOn(complianceAdminService, 'getDpoConsentWithdrawals').mockResolvedValueOnce(toPaginatedArray([]))
      vi.spyOn(dataSubjectService, 'getDpoDataRequests').mockResolvedValueOnce(toPaginatedArray([]))

      useAuthStore.setState({
        user: { ...mockDpoUser },
        isAuthenticated: true,
      })

      renderUi(
        <MemoryRouter>
          <AdminAuditLogView />
        </MemoryRouter>
      )

      await screen.findByTestId('tab-dpo-consents')
      fireEvent.click(screen.getByTestId('tab-dpo-consents'))
      const consentsEmpty = await screen.findByTestId('dpo-consents-empty-state')
      expect(consentsEmpty.querySelector('button')).not.toBeNull()
      expect(screen.queryByText(/sessionPurpose/)).toBeNull()

      fireEvent.click(screen.getByTestId('tab-retention-schedule'))
      const retentionEmpty = await screen.findByTestId('retention-empty-state')
      expect(retentionEmpty.querySelector('button')).not.toBeNull()

      fireEvent.click(screen.getByTestId('tab-dpo-withdrawals'))
      const withdrawalsEmpty = await screen.findByTestId('withdrawals-empty-state')
      expect(withdrawalsEmpty.querySelector('button')).not.toBeNull()

      fireEvent.click(screen.getByTestId('tab-dpo-data-requests'))
      const dsrEmpty = await screen.findByTestId('dpo-dsr-empty-state')
      expect(dsrEmpty.querySelector('button')).not.toBeNull()
    })

    it('UXE-31: ReissuedTokenDialog không đóng khi click overlay bên ngoài', () => {
      const onClose = vi.fn()
      renderUi(
        <ReissuedTokenDialog
          reissuedTokenKiosk={{ kioskId: 'KSK-01', token: 'secret-123' }}
          onClose={onClose}
        />
      )
      const dialog = screen.getByRole('dialog')
      fireEvent.pointerDown(document.body)
      expect(dialog).toBeTruthy()
      expect(onClose).not.toHaveBeenCalled()
    })

    it('DpoComplianceAuditLogTable hiển thị Người dùng # thay cho User # khi thiếu email', () => {
      renderUi(
        <DpoComplianceAuditLogTable
          logs={[
            {
              id: 501,
              action: 'CONSENT_SIGNED',
              actorId: 42,
              entityType: 'CONSENT',
              entityId: '12',
              createdAt: '2026-09-10T08:00:00Z',
              isFallbackOverride: false,
            },
          ]}
          isLoading={false}
          filterAction=""
          onChangeFilterAction={vi.fn()}
          filterFrom=""
          onChangeFilterFrom={vi.fn()}
          filterTo=""
          onChangeFilterTo={vi.fn()}
          onFilterSubmit={vi.fn()}
          onResetFilter={vi.fn()}
          page={0}
          pageSize={20}
          totalElements={1}
          totalPages={1}
          onPageChange={vi.fn()}
          onPageSizeChange={vi.fn()}
          onSelectLogDetail={vi.fn()}
        />
      )
      expect(screen.getByText('Người dùng #42')).toBeTruthy()
      expect(screen.queryByText(/User #/)).toBeNull()
    })

    it('KioskKpiCards hiển thị skeleton .animate-pulse khi isLoading={true}', () => {
      const { container } = render(
        <KioskKpiCards
          totalCount={0}
          onlineCount={0}
          warningCount={0}
          offlineCount={0}
          isLoading={true}
        />
      )
      expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThanOrEqual(4)
    })
  })
})
