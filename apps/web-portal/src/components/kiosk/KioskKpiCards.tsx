import React from 'react'
import { Server, Wifi, AlertTriangle, WifiOff } from 'lucide-react'
import { KpiCard, KpiCardGrid } from '@/components/ui'

export interface KioskKpiCardsProps {
  totalCount: number
  onlineCount: number
  warningCount: number
  offlineCount: number
  isLoading?: boolean
}

export const KioskKpiCards: React.FC<KioskKpiCardsProps> = ({
  totalCount,
  onlineCount,
  warningCount,
  offlineCount,
  isLoading = false,
}) => {
  return (
    <KpiCardGrid>
      <KpiCard
        label="Tổng số trạm"
        value={totalCount}
        valueTestId="kpi-total-kiosks"
        tone="neutral"
        icon={<Server size={18} />}
        subtitle="Tất cả trạm đã đăng ký"
        isLoading={isLoading}
      />

      <KpiCard
        label="Trực tuyến"
        value={onlineCount}
        valueTestId="kpi-online-kiosks"
        tone="success"
        icon={<Wifi size={18} />}
        subtitle="Đang hoạt động"
        isLoading={isLoading}
      />

      <KpiCard
        label="Mất tín hiệu > 5 phút"
        value={warningCount}
        valueTestId="kpi-stale-kiosks"
        tone="warning"
        icon={<AlertTriangle size={18} />}
        subtitle="Chưa nhận tín hiệu kết nối"
        isLoading={isLoading}
      />

      <KpiCard
        label="Ngoại tuyến"
        value={offlineCount}
        valueTestId="kpi-offline-kiosks"
        tone="danger"
        icon={<WifiOff size={18} />}
        subtitle="Gián đoạn kết nối"
        isLoading={isLoading}
      />
    </KpiCardGrid>
  )
}
