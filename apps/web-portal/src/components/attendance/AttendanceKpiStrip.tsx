import React from 'react'
import { History, CheckCircle2, AlertTriangle, ScanFace } from 'lucide-react'
import type { DashboardSummary } from '@/types'

export interface AttendanceKpiStripProps {
  summary: DashboardSummary | null
  totalElements: number
  faceRecognitionRatio: string
}

export const AttendanceKpiStrip: React.FC<AttendanceKpiStripProps> = ({
  summary,
  totalElements,
  faceRecognitionRatio,
}) => {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <div className="card-surface p-4.5 space-y-3 relative overflow-hidden transition-all duration-200 hover:shadow-md hover:border-slate-300 group">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-bold text-slate-500 uppercase tracking-wider">
            Lượt quẹt hôm nay
          </span>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/15 flex items-center justify-center shrink-0">
            <History className="w-4.5 h-4.5 shrink-0" />
          </div>
        </div>
        <div>
          <div
            data-testid="kpi-today-punches"
            className="text-2xl font-extrabold font-mono text-slate-900 tracking-tight"
          >
            {summary?.checkedInCount ?? totalElements}
          </div>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Ghi nhận từ các máy trạm biên
          </p>
        </div>
      </div>

      <div className="card-surface p-4.5 space-y-3 relative overflow-hidden transition-all duration-200 hover:shadow-md hover:border-slate-300 group">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-bold text-emerald-700 uppercase tracking-wider">
            Đúng giờ
          </span>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/15 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4.5 h-4.5 shrink-0" />
          </div>
        </div>
        <div>
          <div
            data-testid="kpi-today-ontime"
            className="text-2xl font-extrabold font-mono text-emerald-600 tracking-tight"
          >
            {summary?.onTimeCount ?? '—'}
          </div>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Đúng khung giờ ca làm việc
          </p>
        </div>
      </div>

      <div className="card-surface p-4.5 space-y-3 relative overflow-hidden transition-all duration-200 hover:shadow-md hover:border-slate-300 group">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-bold text-amber-700 uppercase tracking-wider">
            Đi muộn
          </span>
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-500/15 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4.5 h-4.5 shrink-0" />
          </div>
        </div>
        <div>
          <div
            data-testid="kpi-today-late"
            className="text-2xl font-extrabold font-mono text-amber-600 tracking-tight"
          >
            {summary?.lateCount ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Lượt quẹt sau mốc bắt đầu ca
          </p>
        </div>
      </div>

      <div className="card-surface p-4.5 space-y-3 relative overflow-hidden transition-all duration-200 hover:shadow-md hover:border-slate-300 group">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-bold text-indigo-700 uppercase tracking-wider">
            Xác thực khuôn mặt
          </span>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/15 flex items-center justify-center shrink-0">
            <ScanFace className="w-4.5 h-4.5 shrink-0" />
          </div>
        </div>
        <div>
          <div
            data-testid="kpi-face-ratio"
            className="text-2xl font-extrabold font-mono text-indigo-600 tracking-tight"
          >
            {faceRecognitionRatio}
          </div>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Tỷ lệ xác thực sinh trắc học
          </p>
        </div>
      </div>
    </div>
  )
}
