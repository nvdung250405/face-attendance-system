import * as React from 'react'
import { cn } from '@/utils/cn'

export interface EmptyStateProps {
  icon?: React.ReactNode
  title: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  headingLevel?: 'h2' | 'h3' | 'h4'
  className?: string
  dataTestId?: string
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  headingLevel = 'h3',
  className,
  dataTestId = 'empty-state',
}) => {
  const Heading = headingLevel
  return (
    <div
      data-testid={dataTestId}
      className={cn(
        'flex flex-col items-center justify-center p-8 sm:p-12 text-center max-w-md mx-auto',
        className
      )}
    >
      {icon && (
        <div
          aria-hidden="true"
          className="w-12 h-12 rounded-full bg-slate-100 text-slate-500 flex items-center justify-center mb-3.5 shrink-0"
        >
          {icon}
        </div>
      )}
      <Heading className="text-sm font-bold text-slate-800 leading-snug">{title}</Heading>
      {description && (
        <p className="text-xs text-slate-500 mt-1.5 leading-relaxed max-w-sm">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}
