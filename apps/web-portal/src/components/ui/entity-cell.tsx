import React from 'react'
import { Button } from './button'
import { cn } from '@/utils/cn'

export interface EntityCellProps {
  primary: React.ReactNode
  secondary?: React.ReactNode
  onClick?: () => void
  ariaLabel?: string
  linkTestId?: string
  secondaryMono?: boolean
  badge?: React.ReactNode
  className?: string
}

export const EntityCell: React.FC<EntityCellProps> = ({
  primary,
  secondary,
  onClick,
  ariaLabel,
  linkTestId,
  secondaryMono = true,
  badge,
  className,
}) => {
  return (
    <div className={cn('flex flex-col min-w-0', className)}>
      <div className="flex items-center gap-1.5 min-w-0">
        {onClick ? (
          <Button
            type="button"
            variant="link"
            onClick={(e) => {
              e.stopPropagation()
              onClick()
            }}
            title={typeof primary === 'string' ? primary : undefined}
            aria-label={ariaLabel}
            data-testid={linkTestId}
            className="h-auto min-h-0 p-0 text-xs font-semibold text-slate-900 hover:text-brand-primary justify-start truncate max-w-[220px]"
          >
            <span className="truncate block">{primary}</span>
          </Button>
        ) : (
          <span
            title={typeof primary === 'string' ? primary : undefined}
            className="text-xs font-semibold text-slate-900 truncate max-w-[220px]"
          >
            {primary}
          </span>
        )}
        {badge && <span className="shrink-0">{badge}</span>}
      </div>
      {secondary !== undefined && secondary !== null && secondary !== '' && (
        <span
          title={typeof secondary === 'string' ? secondary : undefined}
          className={cn(
            'text-2xs text-slate-500 truncate max-w-[240px]',
            secondaryMono && 'font-mono'
          )}
        >
          {secondary}
        </span>
      )}
    </div>
  )
}
