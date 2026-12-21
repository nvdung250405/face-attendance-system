/**
 * PayrollPeriodStore (openapi.yaml, DTD-WEB-005, DATA-WEB-006, DD-WEB-006).
 *
 * Quản lý trạng thái kỳ công và cờ khóa điều chỉnh phía Client thuần túy In-Memory.
 */

import { create } from 'zustand'
import { payrollPeriodService } from '@/services/payrollPeriodService'
import { registerSessionCleanupHook } from '@/services/sessionCleanup'
import { getHanoiDateParts } from '@/utils/date'
import type { PayrollPeriodResponse, PayrollPeriodStatus } from '@/types'

export function findLockedPeriodForDate(
  timestampOrDate: string | null | undefined,
  periods: PayrollPeriodResponse[]
): PayrollPeriodResponse | undefined {
  if (!timestampOrDate || periods.length === 0) return undefined
  const parts = getHanoiDateParts(timestampOrDate)
  if (!parts) return undefined
  return periods.find(
    (p) => p.periodYear === parts.year && p.periodMonth === parts.month && p.status === 'LOCKED'
  )
}

export function isDateInLockedPeriod(
  timestampOrDate: string | null | undefined,
  periods: PayrollPeriodResponse[]
): boolean {
  return Boolean(findLockedPeriodForDate(timestampOrDate, periods))
}

export interface PayrollPeriodState {
  selectedPeriod: PayrollPeriodResponse | null
  periods: PayrollPeriodResponse[]
  loadedYears: number[]
  isAdjustmentLocked: boolean
  isLoadingPeriods: boolean
  hasLoadedPeriods: boolean

  // Actions
  setSelectedPeriod: (period: PayrollPeriodResponse | null) => void
  setPeriods: (periods: PayrollPeriodResponse[]) => void
  fetchPeriods: (year?: number) => Promise<void>
  ensurePeriodsLoaded: (year?: number) => Promise<void>
  updatePeriodStatus: (
    periodId: number,
    status: PayrollPeriodStatus,
    lockDetails?: { lockedByName?: string | null; lockedAt?: string | null }
  ) => void
  clearStore: () => void
}

let storeGeneration = 0

export const usePayrollPeriodStore = create<PayrollPeriodState>((set, get) => ({
  selectedPeriod: null,
  periods: [],
  loadedYears: [],
  isAdjustmentLocked: false,
  isLoadingPeriods: false,
  hasLoadedPeriods: false,

  setSelectedPeriod: (period: PayrollPeriodResponse | null) => {
    set({
      selectedPeriod: period,
      isAdjustmentLocked: period?.status === 'LOCKED',
    })
  },

  setPeriods: (periods: PayrollPeriodResponse[]) => {
    const currentSelected = get().selectedPeriod
    let updatedSelected = currentSelected

    if (currentSelected) {
      const matched = periods.find((p) => p.id === currentSelected.id)
      if (matched) {
        updatedSelected = matched
      }
    } else if (periods.length > 0) {
      updatedSelected = periods[0]
    }

    set({
      periods,
      selectedPeriod: updatedSelected,
      isAdjustmentLocked: updatedSelected?.status === 'LOCKED',
      hasLoadedPeriods: true,
    })
  },

  fetchPeriods: async (year?: number) => {
    const targetYear = year ?? getHanoiDateParts(new Date())?.year ?? new Date().getFullYear()
    if (get().isLoadingPeriods) return
    const requestGeneration = storeGeneration
    set({ isLoadingPeriods: true })
    try {
      const data = await payrollPeriodService.getPayrollPeriods({
        year: targetYear,
      })
      if (requestGeneration !== storeGeneration) return
      const fetched = data || []
      const existing = get().periods.filter((p) => p.periodYear !== targetYear)
      const merged = [...existing, ...fetched]
      const nextLoadedYears = Array.from(new Set([...get().loadedYears, targetYear]))
      set({ loadedYears: nextLoadedYears })
      get().setPeriods(merged)
    } catch {
      // Giữ nguyên dữ liệu hiện có nếu lỗi mạng; backend vẫn kiểm tra 409 PERIOD_LOCKED
    } finally {
      if (requestGeneration === storeGeneration) {
        set({ isLoadingPeriods: false })
      }
    }
  },

  ensurePeriodsLoaded: async (year?: number) => {
    const targetYear = year ?? getHanoiDateParts(new Date())?.year ?? new Date().getFullYear()
    const { loadedYears, periods, isLoadingPeriods } = get()
    const hasYearInPeriods = periods.some((p) => p.periodYear === targetYear)
    if (loadedYears.includes(targetYear) || hasYearInPeriods || isLoadingPeriods) return
    await get().fetchPeriods(targetYear)
  },

  updatePeriodStatus: (
    periodId: number,
    status: PayrollPeriodStatus,
    lockDetails?: { lockedByName?: string | null; lockedAt?: string | null }
  ) => {
    set((state) => {
      const updatedPeriods = state.periods.map((p) => {
        if (p.id !== periodId) return p
        return {
          ...p,
          status,
          lockedByName: lockDetails?.lockedByName ?? p.lockedByName,
          lockedAt: lockDetails?.lockedAt ?? p.lockedAt,
        }
      })

      let updatedSelected = state.selectedPeriod
      if (state.selectedPeriod?.id === periodId) {
        updatedSelected = {
          ...state.selectedPeriod,
          status,
          lockedByName: lockDetails?.lockedByName ?? state.selectedPeriod.lockedByName,
          lockedAt: lockDetails?.lockedAt ?? state.selectedPeriod.lockedAt,
        }
      }

      return {
        periods: updatedPeriods,
        selectedPeriod: updatedSelected,
        isAdjustmentLocked: updatedSelected?.status === 'LOCKED',
      }
    })
  },

  clearStore: () => {
    storeGeneration += 1
    set({
      selectedPeriod: null,
      periods: [],
      loadedYears: [],
      isAdjustmentLocked: false,
      isLoadingPeriods: false,
      hasLoadedPeriods: false,
    })
  },
}))

export function useIsAdjustmentLocked(): boolean {
  return usePayrollPeriodStore((state) => state.isAdjustmentLocked)
}

registerSessionCleanupHook(() => {
  usePayrollPeriodStore.getState().clearStore()
})
