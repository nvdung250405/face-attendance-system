/**
 * AdminKioskManagementView: Màn hình Quản trị Trạm Kiosk theo Cơ sở (ADMIN only) [UI-12, FR-20].
 * - Loại bỏ nhánh DPO read-only dư thừa.
 * - Đồng bộ trạng thái ACTIVE_ONLINE | ACTIVE_OFFLINE | INACTIVE và STOMP /topic/kiosk-status.
 * - Gắn KioskConfigModal (PUT /admin/kiosks/{id}) và rotateKioskSecret (POST /admin/kiosks/{id}/rotate-secret).
 */

import React, { useEffect, useMemo, useRef } from 'react'
import { useUrlFilterState } from '@/hooks'
import {
  RefreshCw,
  Plus,
  AlertTriangle,
  CheckCircle2,
  Monitor,
  Settings2,
  Wifi,
  WifiOff,
  PowerOff,
} from 'lucide-react'
import {
  Badge,
  Button,
  EmptyState,
  FilterToolbar,
  InlineErrorBanner,
  SearchableCombobox,
  TableSkeleton,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui'
import {
  KioskConfigModal,
  KioskRegistrationModal,
  ReissuedTokenDialog,
  KioskKpiCards,
  KioskDetailDrawer,
} from '@/components/kiosk'
import { getKioskStatusLabel, getKioskStatusMeta, type GlossaryTone } from '@/constants/domainLabels'
import { formatRelativeTime } from '@/utils/date'
import type { KioskStatus } from '@/types'
import { useAdminKioskManagement } from './hooks/useAdminKioskManagement'

const URL_FILTER_DEFAULTS = {
  status: 'ALL',
}

const VALID_KIOSK_STATUSES = ['ALL', 'ACTIVE_ONLINE', 'ACTIVE_OFFLINE', 'INACTIVE'] as const

const TONE_TO_BADGE_VARIANT: Record<GlossaryTone, 'success' | 'warning' | 'danger' | 'info' | 'neutral'> = {
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  info: 'info',
  neutral: 'neutral',
}

const STATUS_ICON: Record<KioskStatus, React.ReactNode> = {
  ACTIVE_ONLINE: <Wifi className="w-3 h-3" aria-hidden="true" />,
  ACTIVE_OFFLINE: <WifiOff className="w-3 h-3" aria-hidden="true" />,
  INACTIVE: <PowerOff className="w-3 h-3" aria-hidden="true" />,
}

export const AdminKioskManagementView: React.FC = () => {
  const {
    kiosks,
    isConnected,
    isPingStale,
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
  } = useAdminKioskManagement()

  const { state: urlState, setFilterValues } = useUrlFilterState({
    defaults: URL_FILTER_DEFAULTS,
  })
  const siteOptions = useMemo(
    () =>
      sites.map((s) => ({
        value: String(s.id),
        label: `${s.siteName} (${s.siteCode})`,
      })),
    [sites]
  )
  const didMountRef = useRef(false)

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true
      if (
        (VALID_KIOSK_STATUSES as readonly string[]).includes(urlState.status) &&
        urlState.status !== statusFilter
      ) {
        setStatusFilter(urlState.status as 'ALL' | KioskStatus)
      }
      return
    }
    setFilterValues({
      status: statusFilter,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter])

  return (
    <div className="space-y-6" data-testid="admin-kiosk-management-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="page-title">Quản lý trạm chấm công</h1>
          <p className="page-subtitle">
            Đăng ký, cấu hình và theo dõi trạng thái kết nối của các trạm chấm công theo cơ sở.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void loadKiosks(false)}
            leftIcon={<RefreshCw size={15} />}
            title="Làm mới"
          >
            Làm mới
          </Button>

          <Button
            type="button"
            variant="primary"
            size="md"
            data-testid="open-register-kiosk-btn"
            onClick={() => setIsRegisterModalOpen(true)}
            leftIcon={<Plus size={16} />}
          >
            Đăng ký trạm
          </Button>
        </div>
      </div>

      {!isConnected && (
        <InlineErrorBanner
          tone="warning"
          testId="kiosk-stomp-warning-banner"
          message="Mất kết nối kênh cập nhật thời gian thực. Trạng thái trạm chấm công có thể chưa được cập nhật tức thì."
        />
      )}

      {/* Cảnh báo Trạm chấm công Mất Ping > 5 Phút */}
      {staleKiosks.length > 0 && (
        <div
          role="alert"
          data-testid="stale-ping-warning-banner"
          className="p-4 rounded-xl bg-amber-50/90 border border-amber-300 text-amber-950 text-sm flex items-start gap-3 shadow-xs animate-in fade-in duration-200"
        >
          <div className="w-8 h-8 rounded-lg bg-amber-200 text-amber-800 flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
          <div className="space-y-1">
            <h3 className="font-bold text-amber-900">
              Cảnh báo: Có {staleKiosks.length} trạm chấm công mất tín hiệu quá 5 phút
            </h3>
            <p className="text-xs text-amber-800 leading-relaxed">
              Các trạm chấm công sau không gửi tín hiệu kiểm tra kết nối trong hơn 5 phút:{' '}
              <strong className="font-mono text-amber-950">
                {staleKiosks.map((k) => k.id || k.kioskId).join(', ')}
              </strong>
              . Vui lòng kiểm tra kết nối mạng nội bộ hoặc dịch vụ tại điểm đặt máy.
            </p>
          </div>
        </div>
      )}

      {/* KPI */}
      <KioskKpiCards
        totalCount={kiosks.length}
        onlineCount={onlineCount}
        warningCount={warningCount}
        offlineCount={offlineCount}
      />

      {errorMessage && (
        <InlineErrorBanner
          testId="kiosk-error-banner"
          message={errorMessage}
          onRetry={() => void loadKiosks(false)}
        />
      )}

      {/* Filter Toolbar */}
      <FilterToolbar className="justify-between">
        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <FilterToolbar.Search
            id="search-kiosk-input"
            data-testid="search-kiosk-input"
            maxLength={100}
            value={searchKeyword}
            onChange={setSearchKeyword}
            placeholder="Tìm theo mã trạm, vị trí, cơ sở..."
            className="w-full sm:w-64"
          />

          <div className="w-full sm:w-56">
            <SearchableCombobox
              id="filter-kiosk-site-select"
              data-testid="filter-kiosk-site-select"
              value={siteIdFilter}
              onChange={setSiteIdFilter}
              placeholder="Tất cả cơ sở"
              aria-label="Lọc theo cơ sở"
              options={siteOptions}
            />
          </div>

          <FilterToolbar.Select
            id="filter-kiosk-status-select"
            data-testid="filter-kiosk-status-select"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ALL', label: 'Tất cả trạng thái' },
              { value: 'ACTIVE_ONLINE', label: getKioskStatusLabel('ACTIVE_ONLINE') },
              { value: 'ACTIVE_OFFLINE', label: getKioskStatusLabel('ACTIVE_OFFLINE') },
              { value: 'INACTIVE', label: getKioskStatusLabel('INACTIVE') },
            ]}
            className="w-full sm:w-auto"
          />

          <FilterToolbar.Reset
            visible={Boolean(searchKeyword || siteIdFilter || statusFilter !== 'ALL')}
            onClick={() => {
              setSearchKeyword('')
              setSiteIdFilter('')
              setStatusFilter('ALL')
            }}
            data-testid="reset-kiosk-filter-btn"
            label="Đặt lại"
          />
        </div>

        <span className="text-xs text-text-secondary self-end sm:self-auto font-medium">
          Hiển thị <span className="font-semibold text-text-primary">{filteredKiosks.length}</span> /{' '}
          <span className="font-semibold text-text-primary">{kiosks.length}</span> trạm chấm công
        </span>
      </FilterToolbar>

      {/* Table */}
      <div className="card-surface overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="kiosk-management-table">
            <thead>
              <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                <th
                  scope="col"
                  className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
                >
                  Mã Trạm
                </th>
                <th scope="col" className="py-3 px-4">
                  Cơ Sở
                </th>
                <th scope="col" className="py-3 px-4">
                  Vị Trí Lắp Đặt
                </th>
                <th scope="col" className="py-3 px-4">
                  Thời Hạn Ngoại Tuyến
                </th>
                <th scope="col" className="py-3 px-4">
                  Tín Hiệu Gần Nhất
                </th>
                <th scope="col" className="py-3 px-4">
                  Xung Đột Ngoại Tuyến
                </th>
                <th scope="col" className="py-3 px-4">
                  Trạng Thái
                </th>
                <th
                  scope="col"
                  className="py-3 px-4 text-right md:sticky md:right-0 bg-slate-50/95 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-20"
                >
                  Thao Tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {isLoading ? (
                <TableSkeleton
                  columns={8}
                  rows={5}
                  hasActionColumn={true}
                  ariaLabel="Đang nạp danh sách trạm chấm công..."
                />
              ) : filteredKiosks.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-4">
                    <EmptyState
                      icon={<Monitor size={24} />}
                      title={
                        kiosks.length === 0
                          ? 'Chưa có trạm chấm công nào được đăng ký'
                          : 'Không tìm thấy trạm chấm công nào phù hợp với bộ lọc'
                      }
                      description={
                        kiosks.length === 0
                          ? 'Bấm "Đăng ký trạm" để thiết lập trạm đầu tiên.'
                          : 'Thử thay đổi từ khóa hoặc điều kiện lọc.'
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredKiosks.map((kiosk) => {
                  const kioskCode = kiosk.id || kiosk.kioskId || ''
                  const stale = kiosk.status !== 'INACTIVE' && isPingStale(kiosk.lastPingAt)
                  const statusMeta = getKioskStatusMeta(kiosk.status)
                  const statusVariant = TONE_TO_BADGE_VARIANT[statusMeta.tone]
                  const statusIcon = STATUS_ICON[kiosk.status] || (
                    <Wifi className="w-3 h-3" aria-hidden="true" />
                  )
                  const siteLabel =
                    kiosk.siteName || sitesMap.get(kiosk.siteId)?.siteName || `Cơ sở #${kiosk.siteId}`

                  return (
                    <tr
                      key={kioskCode}
                      data-testid={`kiosk-row-${kioskCode}`}
                      onClick={() => setSelectedKioskId(kioskCode)}
                      className="hover:bg-slate-50/80 group transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 font-mono font-bold text-xs text-text-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap">
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          data-testid={`kiosk-card-${kioskCode}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            setSelectedKioskId(kioskCode)
                          }}
                          className="h-auto min-h-0 p-0 text-left font-mono font-bold text-xs text-indigo-600 hover:text-indigo-800"
                          title="Xem chi tiết trạm chấm công"
                        >
                          {kioskCode}
                        </Button>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-slate-800">
                        {siteLabel}
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary">
                        <span
                          className="truncate max-w-[200px] block"
                          title={kiosk.locationName || kiosk.location}
                        >
                          {kiosk.locationName || kiosk.location || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-700">
                        {kiosk.offlineCacheTtlHours ?? 24} giờ
                      </td>
                      <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              stale
                                ? 'bg-amber-500 ring-2 ring-amber-200'
                                : kiosk.status === 'ACTIVE_ONLINE'
                                  ? 'bg-emerald-500 ring-2 ring-emerald-200'
                                  : 'bg-slate-400'
                            }`}
                          />
                          <span>{formatRelativeTime(kiosk.lastPingAt)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {(kiosk.dlqCount ?? 0) > 0 ? (
                          <Badge
                            variant="danger"
                            icon={<AlertTriangle className="w-3 h-3" aria-hidden="true" />}
                            data-testid={`kiosk-dlq-badge-${kioskCode}`}
                          >
                            {kiosk.dlqCount} xung đột
                          </Badge>
                        ) : (
                          <Badge
                            variant="success"
                            icon={<CheckCircle2 className="w-3 h-3" aria-hidden="true" />}
                            data-testid={`kiosk-dlq-badge-${kioskCode}`}
                          >
                            0 xung đột
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {stale ? (
                          <Badge
                            variant="warning"
                            icon={<AlertTriangle className="w-3 h-3" aria-hidden="true" />}
                            data-testid={`ping-stale-badge-${kioskCode}`}
                            title="Không nhận được nhịp tim ping từ trạm trong hơn 5 phút"
                            className="cursor-help"
                          >
                            MẤT TÍN HIỆU &gt; 5P
                          </Badge>
                        ) : (
                          <Badge variant={statusVariant} icon={statusIcon}>
                            {statusMeta.label}
                          </Badge>
                        )}
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap md:sticky md:right-0 bg-white group-hover:bg-slate-50 shadow-[-6px_0_10px_-4px_rgba(0,0,0,0.06)] z-10"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid={`configure-kiosk-btn-${kioskCode}`}
                            onClick={() => setKioskToConfigure(kiosk)}
                            leftIcon={<Settings2 className="w-3.5 h-3.5" />}
                          >
                            Cấu hình
                          </Button>

                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            aria-label={`Xoay vòng Secret Token cho trạm ${kioskCode}`}
                            data-testid={`reissue-token-btn-${kioskCode}`}
                            onClick={() => handleReissueToken(kiosk)}
                            isLoading={isReissuing === kioskCode}
                            disabled={isReissuing === kioskCode}
                            title="Xoay vòng Secret Token"
                          >
                            Xoay vòng Token
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Đăng ký Kiosk Mới */}
      <KioskRegistrationModal
        isOpen={isRegisterModalOpen}
        onClose={() => setIsRegisterModalOpen(false)}
        sites={sites}
        onRegisterKiosk={handleRegisterKiosk}
        onSuccess={() => {
          void loadKiosks(false)
        }}
      />

      {/* Modal Cấu hình Kiosk (PUT /admin/kiosks/{id}) */}
      <KioskConfigModal
        isOpen={Boolean(kioskToConfigure)}
        onClose={() => setKioskToConfigure(null)}
        kiosk={kioskToConfigure}
        sites={sites}
        onUpdateKiosk={handleUpdateKiosk}
        onSuccess={() => {
          void loadKiosks(false)
        }}
      />

      {/* Modal Hiển thị Secret Token Cấp Lại */}
      <ReissuedTokenDialog
        reissuedTokenKiosk={reissuedTokenKiosk}
        onClose={() => {
          if (reissuedTokenKiosk) {
            clearSecretToken(reissuedTokenKiosk.kioskId)
          }
          setReissuedTokenKiosk(null)
        }}
      />

      {/* Drawer Chi tiết Trạm Kiosk */}
      <KioskDetailDrawer
        isOpen={!!activeKiosk}
        onClose={() => setSelectedKioskId(null)}
        kiosk={activeKiosk}
        onReissueToken={handleReissueToken}
        onConfigure={(k) => {
          setSelectedKioskId(null)
          setKioskToConfigure(k)
        }}
      />

      {/* Dialog Xác nhận Xoay vòng Secret Token */}
      <Dialog
        open={!!kioskToReissue}
        onOpenChange={(open) => {
          if (!open && !isReissuing) {
            setKioskToReissue(null)
            setReissueError(null)
          }
        }}
      >
        <DialogContent className="sm:max-w-md" data-testid="reissue-confirm-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              <span>Xác nhận xoay vòng Secret Token</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 mt-1">
              Bạn có chắc chắn muốn xoay vòng Secret Token cho trạm{' '}
              <span className="font-semibold text-slate-900">
                {kioskToReissue?.id || kioskToReissue?.kioskId}
              </span>
              ? Mã cũ sẽ bị thu hồi và kết nối thời gian thực hiện tại của trạm sẽ bị ngắt ngay lập tức.
            </DialogDescription>
          </DialogHeader>
          {reissueError && (
            <div
              role="alert"
              data-testid="reissue-error-alert"
              className="mt-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs"
            >
              {reissueError}
            </div>
          )}
          <DialogFooter className="mt-4 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!!isReissuing}
              onClick={() => {
                setKioskToReissue(null)
                setReissueError(null)
              }}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              data-testid="confirm-reissue-btn"
              isLoading={!!isReissuing}
              disabled={!!isReissuing}
              onClick={confirmReissueToken}
            >
              Xoay vòng Token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
