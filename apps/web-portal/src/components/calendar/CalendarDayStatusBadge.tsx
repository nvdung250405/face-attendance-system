/**
 * CalendarDayStatusBadge: Huy hiệu hiển thị đầy đủ 10 trạng thái ngày công chuẩn OpenAPI (UI-14).
 * Tuân thủ WCAG 2.1/2.2 SC 1.4.1 & SC 1.3.3: mỗi trạng thái có biểu tượng (icon), nhãn văn bản
 * và kiểu viền (solid/dashed/dotted/double) phân biệt, không chỉ dựa vào màu sắc.
 */

import React from 'react'
import {
  CheckCircle2,
  Clock,
  LogOut,
  Timer,
  AlertCircle,
  AlertTriangle,
  XCircle,
  MinusCircle,
  Calendar,
  CalendarOff,
} from 'lucide-react'
import { cn } from '@/utils/cn'
import type { CalendarDayStatus, DynamicAttendanceStatus } from '@/types'

export interface CalendarStatusMeta {
  readonly label: string
  readonly shortLabel: string
  readonly icon: React.ComponentType<{ className?: string }>
  readonly badgeClass: string
}

const CALENDAR_STATUS_META: Record<CalendarDayStatus, CalendarStatusMeta> = {
  ON_TIME: {
    label: 'Đúng giờ',
    shortLabel: 'Đúng giờ',
    icon: CheckCircle2,
    badgeClass: 'border-solid border-emerald-300 bg-emerald-50 text-emerald-800',
  },
  LATE: {
    label: 'Đi muộn',
    shortLabel: 'Muộn',
    icon: Clock,
    badgeClass: 'border-solid border-amber-400 bg-amber-50 text-amber-900',
  },
  EARLY_LEAVE: {
    label: 'Về sớm',
    shortLabel: 'Về sớm',
    icon: LogOut,
    badgeClass: 'border-dashed border-orange-400 bg-orange-50 text-orange-900',
  },
  OVERTIME: {
    label: 'Tăng ca',
    shortLabel: 'Tăng ca',
    icon: Timer,
    badgeClass: 'border-solid border-indigo-300 bg-indigo-50 text-indigo-800',
  },
  INCOMPLETE: {
    label: 'Thiếu lượt',
    shortLabel: 'Thiếu lượt',
    icon: AlertCircle,
    badgeClass: 'border-dashed border-amber-500 bg-amber-50/80 text-amber-950',
  },
  ANOMALOUS: {
    label: 'Bất thường',
    shortLabel: 'Bất thường',
    icon: AlertTriangle,
    badgeClass: 'border-double border-2 border-rose-400 bg-rose-50 text-rose-900',
  },
  ABSENT: {
    label: 'Vắng mặt',
    shortLabel: 'Vắng mặt',
    icon: XCircle,
    badgeClass: 'border-solid border-rose-400 bg-rose-50 text-rose-900',
  },
  REST_DAY: {
    label: 'Nghỉ tuần',
    shortLabel: 'Nghỉ tuần',
    icon: MinusCircle,
    badgeClass: 'border-dotted border-slate-400 bg-slate-100 text-slate-700',
  },
  HOLIDAY: {
    label: 'Nghỉ lễ',
    shortLabel: 'Nghỉ lễ',
    icon: Calendar,
    badgeClass: 'border-solid border-sky-300 bg-sky-50 text-sky-900',
  },
  ON_LEAVE: {
    label: 'Nghỉ phép',
    shortLabel: 'Nghỉ phép',
    icon: CalendarOff,
    badgeClass: 'border-dashed border-teal-400 bg-teal-50 text-teal-900',
  },
}

export interface CalendarDayStatusBadgeProps {
  status: DynamicAttendanceStatus
  lateMinutes?: number
  overtimeMinutes?: number
  size?: 'sm' | 'default'
  shortLate?: boolean
  lateFormat?: 'short' | 'standard' | 'verbose'
  className?: string
  'data-testid'?: string
}

export const CalendarDayStatusBadge: React.FC<CalendarDayStatusBadgeProps> = React.memo(
  ({
    status,
    lateMinutes,
    overtimeMinutes,
    size = 'default',
    shortLate = false,
    lateFormat,
    className,
    'data-testid': dataTestId,
  }) => {
    const meta = CALENDAR_STATUS_META[status as CalendarDayStatus] ?? {
      label: status,
      shortLabel: status,
      icon: MinusCircle,
      badgeClass: 'border-solid border-slate-300 bg-slate-100 text-slate-700',
    }

    let text = size === 'sm' ? meta.shortLabel : meta.label
    if (status === 'LATE' && lateMinutes && lateMinutes > 0) {
      if (shortLate || lateFormat === 'short') {
        text = `Muộn ${lateMinutes}p`
      } else if (lateFormat === 'verbose') {
        text = `Đi muộn (${lateMinutes} phút)`
      } else {
        text = `Đi muộn (${lateMinutes}p)`
      }
    } else if (status === 'OVERTIME' && overtimeMinutes && overtimeMinutes > 0) {
      text = size === 'sm' ? `+${overtimeMinutes}p` : `Tăng ca (+${overtimeMinutes}p)`
    }

    const IconComponent = meta.icon
    const iconSize = size === 'sm' ? 'w-3 h-3 shrink-0' : 'w-3.5 h-3.5 shrink-0'

    return (
      <span
        data-testid={dataTestId}
        className={cn(
          'inline-flex items-center gap-1 border font-semibold whitespace-nowrap shrink-0 select-none',
          size === 'sm'
            ? 'rounded-md px-1.5 py-0.5 text-2xs'
            : 'rounded-full px-2.5 py-0.5 text-xs',
          meta.badgeClass,
          className
        )}
      >
        <IconComponent className={iconSize} aria-hidden="true" />
        <span>{text}</span>
      </span>
    )
  }
)

CalendarDayStatusBadge.displayName = 'CalendarDayStatusBadge'
