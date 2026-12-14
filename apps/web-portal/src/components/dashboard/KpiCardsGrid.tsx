/**
 * KpiCardsGrid: Lưới 4 Thẻ Chỉ Số KPI Chấm Công Thời Gian Thực (GET /api/v1/admin/dashboard/summary)
 * [UI-02, FR-14].
 */

import React from 'react'
import { Users, CheckCircle2, Clock, UserX } from 'lucide-react'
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* Thẻ 1: Tổng Nhân Sự Hoạt Động */}
        <div className="card-surface p-5.5 space-y-3.5 relative overflow-hidden transition-all duration-300 hover:shadow-xl hover:shadow-slate-900/5 hover:-translate-y-0.5 border border-slate-200/80 bg-white rounded-2xl group">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold text-slate-500 uppercase tracking-wider">
              Tổng số nhân sự
            </span>
            <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/20 shadow-xs flex items-center justify-center shrink-0 transition-all duration-300 group-hover:scale-108">
              <Users size={20} strokeWidth={2} />
            </div>
          </div>

          <div>
            <div
              data-testid="kpi-total-employees"
              className="text-3xl font-black font-mono text-slate-900 tracking-tight"
            >
              {isLoading ? (
                <span
                  className="inline-block h-9 w-16 rounded-lg bg-slate-200/80 animate-pulse align-middle"
                  aria-hidden="true"
                />
              ) : (
                totalEmployees
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Nghỉ phép: <span className="font-semibold text-slate-700">{stats.onLeaveCount ?? 0}</span>
            </p>
          </div>
        </div>

        {/* Thẻ 2: Đã Có Mặt (Tỷ lệ %) */}
        <div className="card-surface p-5.5 space-y-3.5 relative overflow-hidden transition-all duration-300 hover:shadow-xl hover:shadow-slate-900/5 hover:-translate-y-0.5 border border-slate-200/80 bg-white rounded-2xl group">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold text-emerald-700 uppercase tracking-wider">
              Đã có mặt
            </span>
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20 shadow-xs flex items-center justify-center shrink-0 transition-all duration-300 group-hover:scale-108">
              <CheckCircle2 size={20} strokeWidth={2} />
            </div>
          </div>

          <div>
            <div className="flex items-baseline gap-2.5">
              <span
                data-testid="kpi-present-count"
                className="text-3xl font-black font-mono text-emerald-600 tracking-tight"
              >
                {isLoading ? (
                  <span
                    className="inline-block h-9 w-16 rounded-lg bg-slate-200/80 animate-pulse align-middle"
                    aria-hidden="true"
                  />
                ) : (
                  checkedInCount
                )}
              </span>
              <span
                data-testid="kpi-present-percentage"
                className="inline-flex items-center text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-xs"
              >
                {presentPercentage}%
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Đúng giờ: <span className="font-semibold text-slate-800">{onTimeCount}</span> lượt
            </p>
          </div>
        </div>

        {/* Thẻ 3: Đi Muộn */}
        <div className="card-surface p-5.5 space-y-3.5 relative overflow-hidden transition-all duration-300 hover:shadow-xl hover:shadow-slate-900/5 hover:-translate-y-0.5 border border-slate-200/80 bg-white rounded-2xl group">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold text-amber-700 uppercase tracking-wider">
              Đi muộn
            </span>
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-500/20 shadow-xs flex items-center justify-center shrink-0 transition-all duration-300 group-hover:scale-108">
              <Clock size={20} strokeWidth={2} />
            </div>
          </div>

          <div>
            <div
              data-testid="kpi-late-count"
              className="text-3xl font-black font-mono text-amber-600 tracking-tight"
            >
              {isLoading ? (
                <span
                  className="inline-block h-9 w-16 rounded-lg bg-slate-200/80 animate-pulse align-middle"
                  aria-hidden="true"
                />
              ) : (
                lateCount
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Thiếu lượt ra:{' '}
              <span className="font-semibold text-slate-700">{stats.incompleteCount ?? 0}</span>
            </p>
          </div>
        </div>

        {/* Thẻ 4: Chưa Đến / Vắng Mặt */}
        <div className="card-surface p-5.5 space-y-3.5 relative overflow-hidden transition-all duration-300 hover:shadow-xl hover:shadow-slate-900/5 hover:-translate-y-0.5 border border-slate-200/80 bg-white rounded-2xl group">
          <div className="flex items-center justify-between">
            <span className="text-2xs font-bold text-rose-700 uppercase tracking-wider">
              Chưa đến
            </span>
            <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-500/20 shadow-xs flex items-center justify-center shrink-0 transition-all duration-300 group-hover:scale-108">
              <UserX size={20} strokeWidth={2} />
            </div>
          </div>

          <div>
            <div
              data-testid="kpi-absent-count"
              className="text-3xl font-black font-mono text-rose-600 tracking-tight"
            >
              {isLoading ? (
                <span
                  className="inline-block h-9 w-16 rounded-lg bg-slate-200/80 animate-pulse align-middle"
                  aria-hidden="true"
                />
              ) : (
                absentCount
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1 font-medium">
              Xung đột ngoại tuyến mở:{' '}
              <span className="font-semibold text-slate-700">{stats.openDlqCount ?? 0}</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
