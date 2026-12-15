import { useState, useEffect, useCallback, useMemo } from 'react'
import { toast } from '@/components/ui'
import { normalizeApiError } from '@/services/errorNormalizer'
import { useDebounce } from '@/hooks/useDebounce'
import { useKioskRegistryStore } from '@/store/kioskRegistryStore'
import { useStompClient } from '@/services/hooks/useStompClient'
import { complianceAdminService } from '@/services/complianceAdminService'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import type { KioskConfigPayload } from '@/components/kiosk/KioskConfigModal'
import type {
  KioskItemResponse,
  KioskStatus,
  RegisterKioskRequest,
  RegisterKioskResponse,
  SiteItem,
} from '@/types'

export function useAdminKioskManagement() {
  const kiosks = useKioskRegistryStore((s) => s.kiosks)
  const isPingStale = useKioskRegistryStore((s) => s.isPingStale)
  const setKiosks = useKioskRegistryStore((s) => s.setKiosks)
  const selectedKioskId = useKioskRegistryStore((s) => s.selectedKioskId)
  const setSelectedKioskId = useKioskRegistryStore((s) => s.setSelectedKioskId)

  const updateKioskStatus = useKioskRegistryStore((s) => s.updateKioskStatus)
  const setSecretToken = useKioskRegistryStore((s) => s.setSecretToken)
  const clearSecretToken = useKioskRegistryStore((s) => s.clearSecretToken)
  const clearStore = useKioskRegistryStore((s) => s.clearStore)

  const { subscribe, isConnected } = useStompClient()

  useEffect(() => {
    const handleStatusEvent = (message: { body: string }) => {
      try {
        const payload = JSON.parse(message.body) as {
          kioskId?: string
          id?: string
          status?: KioskStatus
          lastPingAt?: string
          dlqCount?: number
        }
        const targetId = payload.id || payload.kioskId
        if (targetId && payload.status) {
          updateKioskStatus(targetId, payload.status, payload.lastPingAt, payload.dlqCount)
        }
      } catch (err) {
        if (import.meta.env.DEV) {
          console.error('[useAdminKioskManagement] Lỗi phân tích thông điệp kênh trạng thái:', err)
        }
      }
    }

    const sub = subscribe('/topic/kiosk-status', handleStatusEvent)
    return () => {
      sub.unsubscribe()
    }
  }, [subscribe, updateKioskStatus])

  const [sites, setSites] = useState<SiteItem[]>([])
  const [siteIdFilter, setSiteIdFilter] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false)
  const [kioskToConfigure, setKioskToConfigure] = useState<KioskItemResponse | null>(null)
  const [kioskToReissue, setKioskToReissue] = useState<KioskItemResponse | null>(null)
  const [reissueError, setReissueError] = useState<string | null>(null)

  const [searchKeyword, setSearchKeyword] = useState<string>('')
  const debouncedSearch = useDebounce(searchKeyword, 350)
  const [statusFilter, setStatusFilter] = useState<string>('ALL')

  const [reissuedTokenKiosk, setReissuedTokenKiosk] = useState<{
    kioskId: string
    token: string
  } | null>(null)
  const [isReissuing, setIsReissuing] = useState<string | null>(null)

  const sitesMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites])

  useEffect(() => {
    void siteDepartmentService.listSites().then(setSites).catch(() => {})
  }, [])

  const loadKiosks = useCallback(
    async (isSilent: boolean | unknown = false) => {
      const silent = typeof isSilent === 'boolean' ? isSilent : false
      try {
        if (!silent) setIsLoading(true)
        setErrorMessage(null)
        const data = await complianceAdminService.getKiosks({
          siteId: siteIdFilter ? Number(siteIdFilter) : undefined,
          status: statusFilter !== 'ALL' ? (statusFilter as KioskStatus) : undefined,
        })
        setKiosks(data)
      } catch (err) {
        const error = normalizeApiError(err)
        if (!silent) setErrorMessage(error.message || 'Không thể tải danh sách trạm chấm công.')
      } finally {
        if (!silent) setIsLoading(false)
      }
    },
    [setKiosks, siteIdFilter, statusFilter]
  )

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadKiosks(false)
    })

    const intervalId = window.setInterval(() => {
      void loadKiosks(true)
    }, 15000)

    return () => {
      active = false
      window.clearInterval(intervalId)
      clearStore()
    }
  }, [loadKiosks, clearStore])

  const handleReissueToken = (kiosk: KioskItemResponse) => {
    setReissueError(null)
    setKioskToReissue(kiosk)
  }

  const confirmReissueToken = async () => {
    if (!kioskToReissue) return
    const kiosk = kioskToReissue
    const targetId = kiosk.id || kiosk.kioskId || ''
    setReissueError(null)

    try {
      setIsReissuing(targetId)
      const result = await complianceAdminService.rotateKioskSecret(targetId)
      const secret = result?.kioskSecret || result?.secretToken || ''

      if (secret) {
        setSecretToken(targetId, secret)
        setReissuedTokenKiosk({
          kioskId: targetId,
          token: secret,
        })
        setKioskToReissue(null)
        toast.success(`Đã xoay vòng khóa kết nối cho trạm ${targetId} thành công.`)
      } else {
        const msg = 'Máy chủ không trả về khóa kết nối mới. Vui lòng thử lại.'
        setReissueError(msg)
        toast.error(msg)
      }
    } catch (err) {
      const error = normalizeApiError(err)
      const msg = error.message || 'Không thể xoay vòng khóa kết nối cho trạm chấm công.'
      setReissueError(msg)
      toast.error(msg)
    } finally {
      setIsReissuing(null)
    }
  }

  const handleRegisterKiosk = useCallback(
    async (payload: RegisterKioskRequest): Promise<RegisterKioskResponse> => {
      try {
        return await complianceAdminService.registerKiosk(payload)
      } catch (err) {
        throw normalizeApiError(err)
      }
    },
    []
  )

  const handleUpdateKiosk = useCallback(
    async (kioskId: string, payload: KioskConfigPayload): Promise<void> => {
      try {
        await complianceAdminService.updateKiosk(kioskId, payload)
      } catch (err) {
        throw normalizeApiError(err)
      }
    },
    []
  )

  const { staleKiosks, onlineCount, warningCount, offlineCount } = useMemo(() => {
    const stale: KioskItemResponse[] = []
    let online = 0
    let warning = 0
    let offline = 0

    for (const k of kiosks) {
      const isStale = k.status !== 'INACTIVE' && isPingStale(k.lastPingAt)
      if (isStale) stale.push(k)
      if (k.status === 'ACTIVE_ONLINE' && !isStale) online++
      if (isStale) warning++
      if (k.status === 'ACTIVE_OFFLINE' || k.status === 'INACTIVE') offline++
    }
    return { staleKiosks: stale, onlineCount: online, warningCount: warning, offlineCount: offline }
  }, [kiosks, isPingStale])

  const activeKiosk = useMemo(() => {
    if (!selectedKioskId) return null
    return kiosks.find((k) => k.id === selectedKioskId || k.kioskId === selectedKioskId) || null
  }, [kiosks, selectedKioskId])

  const filteredKiosks = useMemo(() => {
    return kiosks.filter((k) => {
      if (statusFilter !== 'ALL' && k.status !== statusFilter) return false
      if (siteIdFilter && String(k.siteId) !== siteIdFilter) return false
      if (debouncedSearch.trim()) {
        const kw = debouncedSearch.trim().toLowerCase()
        const siteName = k.siteId ? sitesMap.get(k.siteId)?.siteName?.toLowerCase() || '' : ''
        return (
          (k.id || '').toLowerCase().includes(kw) ||
          (k.kioskId || '').toLowerCase().includes(kw) ||
          (k.locationName || k.location || k.name || '').toLowerCase().includes(kw) ||
          siteName.includes(kw)
        )
      }
      return true
    })
  }, [kiosks, statusFilter, siteIdFilter, debouncedSearch, sitesMap])

  return {
    kiosks,
    isConnected,
    isPingStale,
    selectedKioskId,
    setSelectedKioskId,
    clearSecretToken,
    sites,
    sitesMap,
    siteIdFilter,
    setSiteIdFilter,
    isLoading,
    errorMessage,
    isRegisterModalOpen,
    setIsRegisterModalOpen,
    kioskToConfigure,
    setKioskToConfigure,
    kioskToReissue,
    setKioskToReissue,
    reissueError,
    setReissueError,
    searchKeyword,
    setSearchKeyword,
    statusFilter,
    setStatusFilter,
    reissuedTokenKiosk,
    setReissuedTokenKiosk,
    isReissuing,
    loadKiosks,
    handleReissueToken,
    confirmReissueToken,
    handleRegisterKiosk,
    handleUpdateKiosk,
    staleKiosks,
    onlineCount,
    warningCount,
    offlineCount,
    activeKiosk,
    filteredKiosks,
  }
}
