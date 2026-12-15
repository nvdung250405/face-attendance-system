import React from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Calendar as CalendarIcon,
  CheckCircle2,
  AlertTriangle,
  MinusCircle,
  RotateCw,
  LayoutGrid,
  List,
} from 'lucide-react'
import { Button } from '@/components/ui'
import { CalendarDayStatusBadge } from './CalendarDayStatusBadge'
import { ALL_CALENDAR_STATUSES } from './PersonalCalendarHelpers'

export interface PersonalCalendarToolbarProps {
  currentMonth: number
  currentYear: number
  viewMode: 'grid' | 'agenda'
  isLoading: boolean
  summary: {
    workDays: number
    onTimeDays: number
    lateDays: number
    nonWorkDays: number
  }
  onPrevMonth: () => void
  onNextMonth: () => void
  onCurrentMonth: () => void
  onChangeViewMode: (mode: 'grid' | 'agenda') => void
  onRefreshAll: () => void
  onExportCsv: () => void
}

export const PersonalCalendarToolbar: React.FC<PersonalCalendarToolbarProps> = ({
  currentMonth,
  currentYear,
  viewMode,
  isLoading,
  summary,
  onPrevMonth,
  onNextMonth,
  onCurrentMonth,
  onChangeViewMode,
  onRefreshAll,
  onExportCsv,
}) => {
  return (
    <>
      {/* ── Toolbar Lịch & Nút Chức năng ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border-subtle">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600">
            <CalendarIcon className="w-5 h-5 shrink-0" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-text-primary tracking-tight">
              Bảng công cá nhân tháng {currentMonth}/{currentYear}
            </h2>
            <p className="text-xs text-text-secondary">
              Theo dõi lịch sử chấm công theo 10 trạng thái ngày công chuẩn và lượt chấm công chi tiết
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          <div className="flex items-center rounded-xl border border-border-subtle bg-white shadow-2xs p-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onPrevMonth}
              data-testid="calendar-prev-month-btn"
              title="Tháng trước"
              aria-label="Tháng trước"
              className="h-auto w-auto p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-slate-100 transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              onClick={onCurrentMonth}
              data-testid="calendar-today-btn"
              className="h-auto min-h-0 px-2.5 py-1 text-xs font-semibold text-text-secondary hover:text-brand-600 hover:bg-transparent transition-colors shrink-0"
            >
              Hôm nay
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onNextMonth}
              data-testid="calendar-next-month-btn"
              title="Tháng sau"
              aria-label="Tháng sau"
              className="h-auto w-auto p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-slate-100 transition-colors shrink-0"
            >
              <ChevronRight className="w-4 h-4 shrink-0" />
            </Button>
          </div>

          <div className="flex items-center rounded-xl border border-border-subtle bg-white shadow-2xs p-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onChangeViewMode('grid')}
              data-testid="calendar-view-grid-btn"
              title="Chế độ xem lưới"
              aria-label="Chế độ xem lưới"
              className={`h-auto w-auto p-1.5 rounded-lg transition-colors shrink-0 ${
                viewMode === 'grid'
                  ? 'bg-brand-50 text-brand-600 font-bold hover:bg-brand-50 hover:text-brand-600'
                  : 'text-text-secondary hover:text-text-primary hover:bg-slate-100'
              }`}
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onChangeViewMode('agenda')}
              data-testid="calendar-view-agenda-btn"
              title="Chế độ xem danh sách"
              aria-label="Chế độ xem danh sách"
              className={`h-auto w-auto p-1.5 rounded-lg transition-colors shrink-0 ${
                viewMode === 'agenda'
                  ? 'bg-brand-50 text-brand-600 font-bold hover:bg-brand-50 hover:text-brand-600'
                  : 'text-text-secondary hover:text-text-primary hover:bg-slate-100'
              }`}
            >
              <List className="w-4 h-4 shrink-0" />
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onRefreshAll}
            data-testid="calendar-refresh-btn"
            title="Tải lại dữ liệu"
            aria-label="Tải lại dữ liệu"
            className="h-auto w-auto p-2 rounded-xl border-border-subtle bg-white text-text-secondary hover:text-text-primary hover:bg-slate-50 transition-colors shadow-2xs shrink-0"
          >
            <RotateCw className={`w-4 h-4 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
          </Button>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={onExportCsv}
            data-testid="calendar-export-csv-btn"
            className="gap-2 shrink-0"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>Xuất bảng công (.CSV)</span>
          </Button>
        </div>
      </div>

      {/* ── Thanh Tóm Tắt Chỉ Số Tháng (Summary Bar) ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-50 border border-border-subtle flex flex-col justify-between">
          <span className="text-xs text-text-secondary font-medium">Ngày có ghi nhận công</span>
          <span data-testid="kpi-total-work-days" className="text-xl font-bold text-text-primary mt-1">
            {isLoading ? (
              <span
                className="inline-block h-7 w-10 rounded-md bg-slate-200/80 animate-pulse align-middle"
                aria-hidden="true"
              />
            ) : (
              summary.workDays
            )}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200/80 flex flex-col justify-between">
          <span className="text-xs text-emerald-800 font-medium flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-status-success shrink-0" />
            <span>Đúng giờ</span>
          </span>
          <span data-testid="kpi-total-ontime-days" className="text-xl font-bold text-status-success mt-1">
            {isLoading ? (
              <span
                className="inline-block h-7 w-10 rounded-md bg-slate-200/80 animate-pulse align-middle"
                aria-hidden="true"
              />
            ) : (
              summary.onTimeDays
            )}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80 flex flex-col justify-between">
          <span className="text-xs text-amber-800 font-medium flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>Đi muộn</span>
          </span>
          <span data-testid="kpi-total-late-days" className="text-xl font-bold text-amber-700 mt-1">
            {isLoading ? (
              <span
                className="inline-block h-7 w-10 rounded-md bg-slate-200/80 animate-pulse align-middle"
                aria-hidden="true"
              />
            ) : (
              summary.lateDays
            )}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 border border-border-subtle flex flex-col justify-between">
          <span className="text-xs text-text-secondary font-medium flex items-center gap-1">
            <MinusCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Nghỉ tuần / Lễ / Phép</span>
          </span>
          <span className="text-xl font-bold text-slate-700 mt-1">
            {isLoading ? (
              <span
                className="inline-block h-7 w-10 rounded-md bg-slate-200/80 animate-pulse align-middle"
                aria-hidden="true"
              />
            ) : (
              summary.nonWorkDays
            )}
          </span>
        </div>
      </div>

      {/* ── Chú giải đầy đủ 10 trạng thái ngày công (WCAG 1.4.1 / 1.3.3) ── */}
      <div
        data-testid="calendar-status-legend"
        className="flex flex-wrap items-center gap-1.5 p-3 rounded-xl bg-slate-50/80 border border-border-subtle"
      >
        <span className="text-2xs font-bold uppercase tracking-wider text-text-secondary mr-1.5">
          Chú giải (10 trạng thái):
        </span>
        {ALL_CALENDAR_STATUSES.map((st) => (
          <CalendarDayStatusBadge key={st} status={st} size="sm" />
        ))}
      </div>
    </>
  )
}
