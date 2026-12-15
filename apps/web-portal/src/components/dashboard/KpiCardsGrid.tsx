/**
 * KpiCardsGrid: Lưới 4 Thẻ Chỉ Số KPI Chấm Công Thời Gian Thực (GET /api/v1/admin/dashboard/summary)
 * [UI-02, FR-14].
 */

import React from 'react'
import { Users, CheckCircle2, Clock, UserX } from 'lucide-react'
import { KpiCard, KpiCardGrid } from '@/components/ui'
import type { DashboardSummary } from '@/types'

export interface DashboardStatsLike extends DashboardSummary {
  readonly presentCount?: number
  readonly totalEmployees?: number
}

export interface KpiCardsGridProps {
  stats: DashboardStatsLike
  isLoading?: boolean
}

export const KpiCardsGrid: React.FC<KpiCardsGridProps> = ({ stats, isLoading = false }) => {
  const totalEmployees = stats.totalActiveEmployees ?? stats.totalEmployees ?? 0
  const checkedInCount = stats.checkedInCount ?? stats.presentCount ?? 0
  const lateCount = stats.lateCount ?? 0
  const onTimeCount = stats.onTimeCount ?? Math.max(0, checkedInCount - lateCount)
  const absentCount = stats.absentCount ?? Math.max(0, totalEmployees - checkedInCount)

  const presentPercentage =
    totalEmployees > 0 ? Math.round((checkedInCount / totalEmployees) * 100) : 0

  return (
    <div className="space-y-3" data-testid="kpi-cards-grid">
      <KpiCardGrid>
        <KpiCard
          label="Tổng số nhân sự"
          value={totalEmployees}
          valueTestId="kpi-total-employees"
          tone="neutral"
          isLoading={isLoading}
          icon={<Users size={20} strokeWidth={2} />}
          subtitle={
            <>
              Nghỉ phép:{' '}
              <span className="font-semibold text-slate-700">{stats.onLeaveCount ?? 0}</span>
            </>
          }
        />

        <KpiCard
          label="Đã có mặt"
          value={checkedInCount}
          valueTestId="kpi-present-count"
          tone="success"
          isLoading={isLoading}
          icon={<CheckCircle2 size={20} strokeWidth={2} />}
          badge={
            <span
              data-testid="kpi-present-percentage"
              className="inline-flex items-center text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-xs"
            >
              {presentPercentage}%
            </span>
          }
          subtitle={
            <>
              Đúng giờ: <span className="font-semibold text-slate-800">{onTimeCount}</span> lượt
            </>
          }
        />

        <KpiCard
          label="Đi muộn"
          value={lateCount}
          valueTestId="kpi-late-count"
          tone="warning"
          isLoading={isLoading}
          icon={<Clock size={20} strokeWidth={2} />}
          subtitle={
            <>
              Thiếu lượt ra:{' '}
              <span className="font-semibold text-slate-700">{stats.incompleteCount ?? 0}</span>
            </>
          }
        />

        <KpiCard
          label="Chưa đến"
          value={absentCount}
          valueTestId="kpi-absent-count"
          tone="danger"
          isLoading={isLoading}
          icon={<UserX size={20} strokeWidth={2} />}
          subtitle={
            <>
              Xung đột ngoại tuyến mở:{' '}
              <span className="font-semibold text-slate-700">{stats.openDlqCount ?? 0}</span>
            </>
          }
        />
      </KpiCardGrid>
    </div>
  )
}
