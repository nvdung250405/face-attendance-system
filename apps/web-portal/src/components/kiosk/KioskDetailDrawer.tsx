/**
 * KioskDetailDrawer: Slide-over right drawer hiển thị thông tin cấu hình & kết nối Kiosk [UI-12, FR-20].
 * Không gọi shadow endpoint /health; đồng bộ trạng thái ACTIVE_ONLINE | ACTIVE_OFFLINE | INACTIVE.
 */

import React from 'react'
import {
  Monitor,
  Activity,
  Clock,
  Layers,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Settings2,
  Building2,
} from 'lucide-react'
import { DetailDrawer } from '@/components/ui/DetailDrawer'
import { Badge, Button } from '@/components/ui'
import { isPingStale } from '@/store/kioskRegistryStore'
import { formatDateTime, formatRelativeTime } from '@/utils/date'
import { getKioskStatusLabel } from '@/constants/domainLabels'
import type { KioskItemResponse, KioskStatus } from '@/types'

export interface KioskDetailDrawerProps {
  isOpen: boolean
  onClose: () => void
  kiosk: KioskItemResponse | null
  onReissueToken?: (kiosk: KioskItemResponse) => void
  onConfigure?: (kiosk: KioskItemResponse) => void
}

const STATUS_BADGE_CONFIG: Record<
  KioskStatus,
  { label: string; variant: 'success' | 'warning' | 'danger'; icon: React.ReactNode }
> = {
  ACTIVE_ONLINE: {
    label: getKioskStatusLabel('ACTIVE_ONLINE'),
    variant: 'success',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />,
  },
  ACTIVE_OFFLINE: {
    label: getKioskStatusLabel('ACTIVE_OFFLINE'),
    variant: 'warning',
    icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />,
  },
  INACTIVE: {
    label: getKioskStatusLabel('INACTIVE'),
    variant: 'danger',
    icon: <XCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />,
  },
}

export const KioskDetailDrawer: React.FC<KioskDetailDrawerProps> = ({
  isOpen,
  onClose,
  kiosk,
  onReissueToken,
  onConfigure,
}) => {
  if (!kiosk) {
    return (
      <DetailDrawer
        isOpen={isOpen}
        onClose={onClose}
        title="Chi tiết Trạm Kiosk"
        size="lg"
        data-testid="kiosk-detail-drawer"
      >
        <div className="py-12 text-center text-slate-600">
          Chưa chọn trạm Kiosk nào để kiểm tra.
        </div>
      </DetailDrawer>
    )
  }

  const kioskCode = kiosk.id || kiosk.kioskId || '—'
  const stale = kiosk.status !== 'INACTIVE' && isPingStale(kiosk.lastPingAt)
  const statusConfig = STATUS_BADGE_CONFIG[kiosk.status] || {
    label: getKioskStatusLabel(kiosk.status),
    variant: 'info' as const,
    icon: <Activity className="w-3.5 h-3.5 text-slate-600 shrink-0" />,
  }

  const renderBadge = () => {
    if (stale) {
      return (
        <Badge
          variant="warning"
          dot
          data-testid="kiosk-status-badge"
          title="Không nhận được nhịp tim ping từ trạm trong hơn 5 phút"
        >
          MẤT TÍN HIỆU &gt; 5P
        </Badge>
      )
    }
    return (
      <Badge
        variant={statusConfig.variant}
        icon={statusConfig.icon}
        data-testid="kiosk-status-badge"
      >
        {statusConfig.label}
      </Badge>
    )
  }

  const drawerFooter = (
    <div className="flex items-center justify-between w-full gap-3">
      {onConfigure ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid={`drawer-configure-kiosk-btn-${kioskCode}`}
          onClick={() => onConfigure(kiosk)}
          leftIcon={<Settings2 size={14} />}
        >
          Cấu hình trạm
        </Button>
      ) : (
        <span />
      )}

      <div className="flex items-center gap-2">
        {onReissueToken && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-testid={`drawer-reissue-token-btn-${kioskCode}`}
            onClick={() => onReissueToken(kiosk)}
            leftIcon={<KeyRound size={14} />}
            title="Xoay vòng Secret Token"
          >
            Xoay vòng Token
          </Button>
        )}
        <Button type="button" variant="primary" size="sm" onClick={onClose}>
          Đóng
        </Button>
      </div>
    </div>
  )

  return (
    <DetailDrawer
      isOpen={isOpen}
      onClose={onClose}
      title={kioskCode}
      description={kiosk.locationName || kiosk.location || 'Vị trí lắp đặt chưa thiết lập'}
      badge={renderBadge()}
      size="lg"
      footer={drawerFooter}
      data-testid="kiosk-detail-drawer"
    >
      <div className="space-y-6">
        {/* Section 1: Định danh & Cơ sở */}
        <section aria-labelledby="kiosk-general-info-heading" className="space-y-3">
          <h2
            id="kiosk-general-info-heading"
            className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5"
          >
            <Monitor className="w-4 h-4 text-indigo-600 shrink-0" />
            Định danh &amp; Cơ sở trực thuộc
          </h2>

          <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Mã trạm (Kiosk ID)</span>
              <span className="font-mono font-bold text-xs text-slate-900">{kioskCode}</span>
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Cơ sở (Site)</span>
              <span className="font-semibold text-xs text-slate-900 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                {kiosk.siteName || `Site #${kiosk.siteId}`}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Vị trí lắp đặt</span>
              <span className="text-xs text-slate-700 truncate block" title={kiosk.locationName}>
                {kiosk.locationName || kiosk.location || '—'}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Ping gần nhất</span>
              <div className="flex items-center gap-1.5 text-xs text-slate-800">
                <Clock className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span>{formatRelativeTime(kiosk.lastPingAt)}</span>
                {kiosk.lastPingAt && (
                  <span className="text-[10px] text-slate-500">
                    ({formatDateTime(kiosk.lastPingAt)})
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Chính sách bộ đệm ngoại tuyến & Trạng thái */}
        <section aria-labelledby="kiosk-cache-heading" className="space-y-3">
          <h2
            id="kiosk-cache-heading"
            className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5"
          >
            <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
            Chính sách Bộ đệm Ngoại tuyến &amp; Đồng bộ
          </h2>

          <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200/80 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold text-indigo-900">
                Offline Cache TTL (Giới hạn chạy ngoại tuyến)
              </div>
              <p className="text-[11px] text-indigo-700 mt-0.5 leading-relaxed">
                Kiosk sẽ tự khóa cục bộ khi bộ nhớ đệm ngoại tuyến hết hạn
                nếu mất kết nối máy chủ vượt quá ngưỡng này.
              </p>
            </div>
            <div
              data-testid="kiosk-offline-ttl-value"
              className="text-xl font-mono font-extrabold text-indigo-800 px-3 py-1 bg-white rounded-lg border border-indigo-200 shadow-2xs shrink-0"
            >
              {kiosk.offlineCacheTtlHours ?? 24}h
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">
                Xung đột hàng đợi ngoại tuyến (DLQ)
              </span>
              <span className="text-xs text-slate-700">
                Số bản ghi chấm công ngoại tuyến đang chờ HR xử lý xung đột
              </span>
            </div>
            {(kiosk.dlqCount ?? 0) > 0 ? (
              <Badge
                variant="danger"
                icon={<AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />}
                data-testid="kiosk-detail-dlq-badge"
              >
                {kiosk.dlqCount} xung đột
              </Badge>
            ) : (
              <Badge
                variant="success"
                icon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                data-testid="kiosk-detail-dlq-badge"
              >
                0 xung đột
              </Badge>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200/80 text-xs">
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Địa chỉ IP</span>
              <span className="font-mono font-semibold text-slate-900">
                {kiosk.ipAddress || 'Chưa ghi nhận'}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">Phiên bản ứng dụng</span>
              <span className="font-mono font-semibold text-slate-900">
                {kiosk.appVersion || 'PySide6 Edge Kiosk'}
              </span>
            </div>
          </div>
        </section>
      </div>
    </DetailDrawer>
  )
}
