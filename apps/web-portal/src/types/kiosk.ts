/**
 * Hợp đồng dữ liệu Trạm Kiosk & Trạng thái Trực tuyến (openapi.yaml, stomp-websocket.yaml, FR-20).
 */

export type KioskStatus = 'ACTIVE_ONLINE' | 'ACTIVE_OFFLINE' | 'INACTIVE'

export interface KioskItem {
  readonly id: string
  readonly siteId: number
  readonly siteName?: string
  readonly locationName: string
  readonly isActive: boolean
  readonly status: KioskStatus
  readonly lastPingAt?: string | null
  readonly offlineCacheTtlHours: number
  readonly dlqCount: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly kioskId?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly name?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  readonly location?: string
  readonly ipAddress?: string
  readonly appVersion?: string
  readonly isOnline?: boolean
}

export type KioskItemResponse = KioskItem

export interface RegisterKioskRequest {
  id?: string
  siteId: number
  locationName: string
  offlineCacheTtlHours?: number
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  kioskId?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  name?: string
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  location?: string
}

export interface KioskStatusEvent {
  readonly eventType?: 'KIOSK_STATUS_CHANGED' | string
  readonly kioskId: string
  readonly siteId: number
  readonly status: KioskStatus
  readonly lastPingAt?: string | null
  readonly dlqCount?: number | null
}

export interface KioskUpdateRequest {
  siteId: number
  locationName: string
  isActive: boolean
  offlineCacheTtlHours: number
}

export interface RegisterKioskResponse {
  kiosk: KioskItem
  kioskSecret: string // Bí mật hiển thị một lần duy nhất trong RAM
  /** @deprecated Alias tương thích tạm thời tới Wave 2/3 */
  secretToken?: string
}
