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
  KeyRound,
  Monitor,
  Settings2,
  Wifi,
  WifiOff,
  PowerOff,
} from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  InAppConfirmDialog,
  InlineErrorBanner,
  PageHeader,
  SearchableCombobox,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import {
  KioskConfigModal,
  KioskRegistrationModal,
  ReissuedTokenDialog,
  KioskKpiCards,
  KioskDetailModal,
} from '@/components/kiosk'
import { getKioskStatusLabel, getKioskStatusMeta, type GlossaryTone } from '@/constants/domainLabels'
import { formatRelativeTime } from '@/utils/date'
import type { KioskItemResponse, KioskStatus } from '@/types'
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
      <PageHeader
        title="Quản lý trạm chấm công"
        subtitle="Đăng ký, cấu hình và theo dõi trạng thái kết nối của các trạm chấm công theo cơ sở."
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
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
          </>
        }
      />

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

      {errorMessage && (
        <InlineErrorBanner
          testId="kiosk-error-banner"
          message={errorMessage}
          onRetry={() => void loadKiosks(false)}
        />
      )}

      {/* KPI */}
      <KioskKpiCards
        totalCount={kiosks.length}
        onlineCount={onlineCount}
        warningCount={warningCount}
        offlineCount={offlineCount}
        isLoading={isLoading}
      />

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
              size="sm"
              searchable={sites.length > 15}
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
      <DataTable
        tableTestId="kiosk-management-table"
        columns={
          [
            {
              key: 'kiosk',
              header: 'Trạm chấm công',
              render: (kiosk) => {
                const kioskCode = kiosk.id || kiosk.kioskId || ''
                return (
                  <EntityCell
                    primary={kioskCode}
                    secondary={kiosk.locationName || kiosk.location || '—'}
                    onClick={() => setSelectedKioskId(kioskCode)}
                    linkTestId={`kiosk-card-${kioskCode}`}
                    ariaLabel={`Xem chi tiết trạm chấm công ${kioskCode}`}
                  />
                )
              },
            },
            {
              key: 'site',
              header: 'Cơ sở',
              render: (kiosk) => {
                const siteLabel =
                  kiosk.siteName || sitesMap.get(kiosk.siteId)?.siteName || `Cơ sở #${kiosk.siteId}`
                return <span className="text-xs font-semibold text-slate-800">{siteLabel}</span>
              },
            },
            {
              key: 'lastPingAt',
              header: 'Tín hiệu gần nhất',
              render: (kiosk) => {
                const stale = kiosk.status !== 'INACTIVE' && isPingStale(kiosk.lastPingAt)
                return (
                  <div className="flex items-center gap-1.5 text-xs text-text-secondary whitespace-nowrap">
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
                )
              },
            },
            {
              key: 'dlqCount',
              header: 'Xung đột ngoại tuyến',
              render: (kiosk) => {
                const kioskCode = kiosk.id || kiosk.kioskId || ''
                return (kiosk.dlqCount ?? 0) > 0 ? (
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
                )
              },
            },
            {
              key: 'status',
              header: 'Trạng thái',
              render: (kiosk) => {
                const kioskCode = kiosk.id || kiosk.kioskId || ''
                const stale = kiosk.status !== 'INACTIVE' && isPingStale(kiosk.lastPingAt)
                const statusMeta = getKioskStatusMeta(kiosk.status)
                const statusVariant = TONE_TO_BADGE_VARIANT[statusMeta.tone]
                const statusIcon = STATUS_ICON[kiosk.status] || (
                  <Wifi className="w-3 h-3" aria-hidden="true" />
                )
                return stale ? (
                  <Badge
                    variant="warning"
                    icon={<AlertTriangle className="w-3 h-3" aria-hidden="true" />}
                    data-testid={`ping-stale-badge-${kioskCode}`}
                    title="Không nhận được tín hiệu kết nối từ trạm trong hơn 5 phút"
                    className="cursor-help"
                  >
                    Mất tín hiệu &gt; 5 phút
                  </Badge>
                ) : (
                  <Badge variant={statusVariant} icon={statusIcon}>
                    {statusMeta.label}
                  </Badge>
                )
              },
            },
          ] as DataTableColumn<KioskItemResponse>[]
        }
        data={filteredKiosks}
        rowKey={(kiosk) => kiosk.id || kiosk.kioskId || ''}
        rowTestId={(kiosk) => `kiosk-row-${kiosk.id || kiosk.kioskId || ''}`}
        onRowClick={(kiosk) => setSelectedKioskId(kiosk.id || kiosk.kioskId || '')}
        isLoading={isLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp danh sách trạm chấm công..."
        emptyState={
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
        }
        renderRowActions={(kiosk) => {
          const kioskCode = kiosk.id || kiosk.kioskId || ''
          return (
            <TableRowActions
              primaryActions={[
                {
                  key: 'configure',
                  kind: 'icon',
                  label: 'Cấu hình',
                  title: 'Cấu hình trạm',
                  ariaLabel: `Cấu hình trạm ${kioskCode}`,
                  icon: <Settings2 className="w-4 h-4" />,
                  dataTestId: `configure-kiosk-btn-${kioskCode}`,
                  onClick: () => setKioskToConfigure(kiosk),
                },
              ]}
              overflowActions={[
                {
                  key: 'reissue',
                  kind: 'button',
                  label: 'Xoay vòng khóa',
                  title: 'Xoay vòng khóa',
                  ariaLabel: `Xoay vòng khóa cho trạm ${kioskCode}`,
                  icon: <KeyRound className="w-4 h-4" />,
                  tone: 'danger',
                  isLoading: isReissuing === kioskCode,
                  disabled: isReissuing === kioskCode,
                  dataTestId: `reissue-token-btn-${kioskCode}`,
                  onClick: () => handleReissueToken(kiosk),
                },
              ]}
              overflowTriggerAriaLabel={`Thao tác khác cho trạm ${kioskCode}`}
              overflowTriggerTestId={`kiosk-actions-menu-${kioskCode}`}
            />
          )
        }}
      />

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

      {/* Modal Chi tiết Trạm Kiosk */}
      <KioskDetailModal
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
      <InAppConfirmDialog
        isOpen={Boolean(kioskToReissue)}
        onClose={() => {
          if (!isReissuing) {
            setKioskToReissue(null)
            setReissueError(null)
          }
        }}
        onConfirm={confirmReissueToken}
        title="Xác nhận xoay vòng khóa"
        message={
          <>
            Bạn có chắc chắn muốn xoay vòng khóa kết nối cho trạm{' '}
            <span className="font-semibold text-slate-900">
              {kioskToReissue?.id || kioskToReissue?.kioskId}
            </span>
            ? Mã cũ sẽ bị thu hồi và kết nối thời gian thực hiện tại của trạm sẽ bị ngắt ngay lập tức.
          </>
        }
        confirmLabel="Xoay vòng khóa"
        confirmVariant="destructive"
        isLoading={Boolean(isReissuing)}
        error={reissueError}
        errorTestId="reissue-error-alert"
        dataTestId="reissue-confirm-dialog"
        confirmTestId="confirm-reissue-btn"
        size="md"
      />
    </div>
  )
}
