import * as React from 'react'
import * as Tabs from '@radix-ui/react-tabs'
import { cn } from '@/utils/cn'

export interface TabBarListProps {
  'aria-label': string
  children: React.ReactNode
  className?: string
}

/**
 * TabBarList: Thanh tab chuẩn dùng chung cho các không gian đa tab (UI-07, UI-08, UI-13).
 */
export const TabBarList: React.FC<TabBarListProps> = ({
  'aria-label': ariaLabel,
  children,
  className,
}) => {
  return (
    <Tabs.List
      aria-label={ariaLabel}
      className={cn(
        'flex items-center gap-6 py-1 border-b border-border-subtle overflow-x-auto',
        className
      )}
    >
      {children}
    </Tabs.List>
  )
}

export interface TabBarTriggerProps {
  id?: string
  value: string
  label: string
  icon?: React.ReactNode
  count?: number
  isActive: boolean
  onClick?: () => void
  testId?: string
  className?: string
}

export const TabBarTrigger: React.FC<TabBarTriggerProps> = ({
  id,
  value,
  label,
  icon,
  count,
  isActive,
  onClick,
  testId,
  className,
}) => {
  return (
    <Tabs.Trigger
      id={id}
      value={value}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'pb-3 max-sm:min-h-[44px] text-xs font-bold whitespace-nowrap transition-all relative flex items-center gap-2 border-b-2 shrink-0 cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-primary',
        isActive
          ? 'text-brand-primary border-brand-primary'
          : 'border-transparent text-slate-500 hover:text-slate-800',
        className
      )}
    >
      {icon && <span className="shrink-0">{icon}</span>}
      <span>{label}</span>
      {typeof count === 'number' && (
        <span
          className={cn(
            'px-2 py-0.5 rounded-full text-2xs font-bold',
            isActive ? 'bg-brand-light text-brand-primary' : 'bg-slate-100 text-slate-600'
          )}
        >
          {count}
        </span>
      )}
    </Tabs.Trigger>
  )
}
