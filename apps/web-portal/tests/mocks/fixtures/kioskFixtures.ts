/**
 * Fixtures cho Quản lý Trạm Kiosk (openapi.yaml, stomp-websocket.yaml, FR-20).
 */

import type { ApiResponse, KioskItemResponse, RegisterKioskResponse } from '@/types'

const now = Date.now()

export const mockKioskList: KioskItemResponse[] = [
  {
    id: 'KIOSK-HN-01',
    siteId: 1,
    siteName: 'Trụ sở Hà Nội',
    locationName: 'Trạm Kiosk Sảnh Chính Tầng 1',
    isActive: true,
    status: 'ACTIVE_ONLINE',
    lastPingAt: new Date(now - 1 * 60 * 1000).toISOString(),
    offlineCacheTtlHours: 24,
    dlqCount: 0,
    kioskId: 'KIOSK-HN-01',
    name: 'Trạm Kiosk Sảnh Chính Tầng 1',
    location: 'Tòa nhà văn phòng Hà Nội - Sảnh A',
    ipAddress: '192.168.1.101',
    appVersion: 'v2.0.4',
    isOnline: true,
  },
  {
    id: 'KIOSK-HN-02',
    siteId: 1,
    siteName: 'Trụ sở Hà Nội',
    locationName: 'Trạm Kiosk Cổng Sau Kho Vận',
    isActive: true,
    status: 'ACTIVE_OFFLINE',
    lastPingAt: new Date(now - 12 * 60 * 1000).toISOString(),
    offlineCacheTtlHours: 48,
    dlqCount: 2,
    kioskId: 'KIOSK-HN-02',
    name: 'Trạm Kiosk Cổng Sau Kho Vận',
    location: 'Khu vực Kho Vận Tầng B1',
    ipAddress: '192.168.1.102',
    appVersion: 'v2.0.3',
    isOnline: false,
  },
  {
    id: 'KIOSK-HCM-01',
    siteId: 2,
    siteName: 'Chi nhánh TP.HCM',
    locationName: 'Trạm Kiosk Chi nhánh HCM',
    isActive: false,
    status: 'INACTIVE',
    lastPingAt: new Date(now - 2 * 24 * 3600 * 1000).toISOString(),
    offlineCacheTtlHours: 24,
    dlqCount: 0,
    kioskId: 'KIOSK-HCM-01',
    name: 'Trạm Kiosk Chi nhánh HCM',
    location: 'Văn phòng Quận 1 - Tầng 5',
    ipAddress: '192.168.10.50',
    appVersion: 'v2.0.2',
    isOnline: false,
  },
]

export const mockKiosksResponse: ApiResponse<KioskItemResponse[]> = {
  success: true,
  code: 'OK',
  message: 'Lấy danh sách trạm Kiosk thành công',
  data: mockKioskList,
  timestamp: new Date().toISOString(),
}

export const mockRegisterKioskSuccess: ApiResponse<RegisterKioskResponse> = {
  success: true,
  code: 'CREATED',
  message: 'Đăng ký trạm Kiosk mới thành công',
  data: {
    kiosk: {
      id: 'KIOSK-DN-01',
      siteId: 2,
      siteName: 'Chi nhánh TP.HCM',
      locationName: 'Trạm Kiosk Tầng 2 - Đà Nẵng',
      isActive: true,
      status: 'ACTIVE_OFFLINE',
      lastPingAt: null,
      offlineCacheTtlHours: 24,
      dlqCount: 0,
      kioskId: 'KIOSK-DN-01',
      name: 'Trạm Kiosk Đà Nẵng',
      location: 'Tòa nhà Hải Châu - Tầng 2',
      ipAddress: '192.168.20.10',
      appVersion: 'v2.0.4',
      isOnline: false,
    },
    kioskSecret: 'kiosk-secret-token-uuid-9f8a7b6c5d4e3f2a1b0c',
    secretToken: 'kiosk-secret-token-uuid-9f8a7b6c5d4e3f2a1b0c',
  },
  timestamp: new Date().toISOString(),
}
