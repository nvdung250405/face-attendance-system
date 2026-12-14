/**
 * KioskRegistryMemoryStore (stomp-websocket.yaml, DTD-WEB-006, DATA-WEB-007, DD-WEB-019).
 *
 * Quản lý danh mục trạm Kiosk và Secret Token thuần túy trong bộ nhớ RAM.
 */

import { create } from 'zustand'
import type { KioskItemResponse, KioskStatus } from '@/types'

export const DEFAULT_PING_WARNING_THRESHOLD_MINUTES = 5

export function isKioskPingStale(
  lastPingAt?: string | null,
  thresholdMinutes = DEFAULT_PING_WARNING_THRESHOLD_MINUTES
): boolean {
  if (!lastPingAt) return true
  const pingTime = new Date(lastPingAt).getTime()
  if (isNaN(pingTime)) return true
  const elapsedMinutes = (Date.now() - pingTime) / (1000 * 60)
  return elapsedMinutes > thresholdMinutes
}

export const isPingStale = isKioskPingStale

export interface KioskRegistryState {
  kiosks: KioskItemResponse[]
  /** Bản đồ lưu Secret Token duy nhất trong RAM (kioskId -> token) */
  secretTokens: Record<string, string>
  selectedKioskId: string | null

  // Actions
  setKiosks: (kiosks: KioskItemResponse[]) => void
  setSelectedKioskId: (kioskId: string | null) => void
  setSecretToken: (kioskId: string, token: string) => void
  clearSecretToken: (kioskId?: string) => void
  getSecretToken: (kioskId: string) => string | null
  updateKioskStatus: (
    kioskId: string,
    status: KioskStatus,
    lastPingAt?: string | null,
    dlqCount?: number | null
  ) => void
  isPingStale: (lastPingAt?: string | null, thresholdMinutes?: number) => boolean
  clearStore: () => void
}

export const useKioskRegistryStore = create<KioskRegistryState>((set, get) => ({
  kiosks: [],
  secretTokens: {},
  selectedKioskId: null,

  setKiosks: (kiosks: KioskItemResponse[]) => {
    set({ kiosks })
  },

  setSelectedKioskId: (kioskId: string | null) => {
    set({ selectedKioskId: kioskId })
  },

  setSecretToken: (kioskId: string, token: string) => {
    set((state) => ({
      secretTokens: {
        ...state.secretTokens,
        [kioskId]: token,
      },
    }))
  },

  clearSecretToken: (kioskId?: string) => {
    set((state) => {
      if (!kioskId) {
        return { secretTokens: {} }
      }
      const rest = { ...state.secretTokens }
      delete rest[kioskId]
      return { secretTokens: rest }
    })
  },

  getSecretToken: (kioskId: string) => {
    return get().secretTokens[kioskId] ?? null
  },

  updateKioskStatus: (
    kioskId: string,
    status: KioskStatus,
    lastPingAt?: string | null,
    dlqCount?: number | null
  ) => {
    set((state) => ({
      kiosks: state.kiosks.map((k) => {
        if (String(k.id) !== kioskId && k.kioskId !== kioskId) return k
        const nextDlqCount =
          typeof dlqCount === 'number' && Number.isFinite(dlqCount) && dlqCount >= 0
            ? Math.floor(dlqCount)
            : k.dlqCount
        return {
          ...k,
          status,
          isActive: status !== 'INACTIVE',
          isOnline: status === 'ACTIVE_ONLINE',
          lastPingAt: lastPingAt ?? k.lastPingAt,
          dlqCount: nextDlqCount,
        }
      }),
    }))
  },

  isPingStale: isKioskPingStale,

  clearStore: () => {
    set({
      kiosks: [],
      secretTokens: {},
      selectedKioskId: null,
    })
  },
}))
