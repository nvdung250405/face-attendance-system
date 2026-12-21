import React from 'react'
import { History, CheckCircle2, AlertTriangle, ScanFace } from 'lucide-react'
import { KpiCard, KpiCardGrid } from '@/components/ui'
import type { DashboardSummary } from '@/types'

export interface AttendanceKpiStripProps {
  summary: DashboardSummary | null
  totalElements: number
  faceRecognitionRatio: string
  isLoading?: boolean
}

export const AttendanceKpiStrip: React.FC<AttendanceKpiStripProps> = ({
  summary,
  totalElements,
  faceRecognitionRatio,
  isLoading = false,
}) => {
  return (
    <KpiCardGrid>
      <KpiCard
        label="Lượt chấm công hôm nay"
        value={summary?.checkedInCount ?? totalElements}
        valueTestId="kpi-today-punches"
        tone="neutral"
        isLoading={isLoading}
        icon={<History className="w-5 h-5 shrink-0" />}
        subtitle="Ghi nhận từ các trạm chấm công"
      />

      <KpiCard
        label="Đúng giờ"
        value={summary?.onTimeCount ?? '—'}
        valueTestId="kpi-today-ontime"
        tone="success"
        isLoading={isLoading}
        icon={<CheckCircle2 className="w-5 h-5 shrink-0" />}
        subtitle="Đúng khung giờ ca làm việc"
      />

      <KpiCard
        label="Đi muộn"
        value={summary?.lateCount ?? 0}
        valueTestId="kpi-today-late"
        tone="warning"
        isLoading={isLoading}
        icon={<AlertTriangle className="w-5 h-5 shrink-0" />}
        subtitle="Lượt chấm sau giờ vào ca"
      />

      <KpiCard
        label="Xác thực khuôn mặt"
        value={faceRecognitionRatio}
        valueTestId="kpi-face-ratio"
        tone="info"
        isLoading={isLoading}
        icon={<ScanFace className="w-5 h-5 shrink-0" />}
        subtitle="Tỷ lệ xác thực sinh trắc học"
      />
    </KpiCardGrid>
  )
}
