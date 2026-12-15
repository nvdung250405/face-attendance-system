import * as React from 'react'
import { cn } from '@/utils/cn'

export type KpiCardTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export interface KpiCardProps {
  label: string
  value: React.ReactNode
  valueTestId?: string
  subtitle?: React.ReactNode
  badge?: React.ReactNode
  icon: React.ReactNode
  tone?: KpiCardTone
  isLoading?: boolean
  className?: string
}

const TONE_STYLES: Record<
  KpiCardTone,
  { label: string; iconBox: string; value: string }
> = {
  neutral: {
    label: 'text-slate-500',
    iconBox: 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/20',
    value: 'text-slate-900',
  },
  info: {
    label: 'text-indigo-700',
    iconBox: 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/20',
    value: 'text-indigo-600',
  },
  success: {
    label: 'text-emerald-700',
    iconBox: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20',
    value: 'text-emerald-600',
  },
  warning: {
    label: 'text-amber-700',
    iconBox: 'bg-amber-50 text-amber-600 ring-1 ring-amber-500/20',
    value: 'text-amber-600',
  },
  danger: {
    label: 'text-rose-700',
    iconBox: 'bg-rose-50 text-rose-600 ring-1 ring-rose-500/20',
    value: 'text-rose-600',
  },
}

/**
 * KpiCard: Thẻ chỉ số KPI thống nhất kích thước, padding, hộp icon, cỡ số và skeleton chống CLS.
 */
export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  valueTestId,
  subtitle,
  badge,
  icon,
  tone = 'neutral',
  isLoading = false,
  className,
}) => {
  const styles = TONE_STYLES[tone]

  return (
    <div
      className={cn(
        'card-surface p-5 space-y-3 relative overflow-hidden transition-all duration-200 hover:shadow-md hover:border-slate-300 border border-slate-200/80 bg-white rounded-2xl group',
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={cn(
            'text-2xs font-bold uppercase tracking-wider',
            styles.label
          )}
        >
          {label}
        </span>
        <div
          className={cn(
            'w-10 h-10 rounded-xl shadow-xs flex items-center justify-center shrink-0',
            styles.iconBox
          )}
        >
          {icon}
        </div>
      </div>

      <div>
        <div className="flex items-baseline gap-2.5">
          <div
            data-testid={valueTestId}
            className={cn(
              'text-2xl font-bold font-mono tracking-tight',
              styles.value
            )}
          >
            {isLoading ? (
              <span
                className="inline-block h-9 w-16 rounded-lg bg-slate-200/80 animate-pulse align-middle"
                aria-hidden="true"
              />
            ) : (
              value
            )}
          </div>
          {badge}
        </div>
        {subtitle && (
          <p className="text-xs text-slate-500 mt-1 font-medium">{subtitle}</p>
        )}
      </div>
    </div>
  )
}

export interface KpiCardGridProps {
  children: React.ReactNode
  className?: string
  testId?: string
}

export const KpiCardGrid: React.FC<KpiCardGridProps> = ({
  children,
  className,
  testId,
}) => {
  return (
    <div
      data-testid={testId}
      className={cn('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4', className)}
    >
      {children}
    </div>
  )
}
