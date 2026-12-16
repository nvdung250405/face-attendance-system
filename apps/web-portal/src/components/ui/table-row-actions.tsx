import React from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { MoreHorizontal } from 'lucide-react'
import { Button, type ButtonProps } from './button'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'
import { cn } from '@/utils/cn'

export interface RowActionItem {
  key: string
  label: string
  kind: 'icon' | 'button'
  icon?: React.ReactNode
  onClick: () => void
  disabled?: boolean
  title?: string
  ariaLabel?: string
  variant?: ButtonProps['variant']
  tone?: 'default' | 'danger'
  dataTestId?: string
  isLoading?: boolean
}

export interface TableRowActionsProps {
  primaryActions?: RowActionItem[]
  overflowActions?: RowActionItem[]
  statusFallback?: React.ReactNode
  overflowTriggerAriaLabel?: string
  overflowTriggerTestId?: string
}

export const TableRowActions: React.FC<TableRowActionsProps> = ({
  primaryActions = [],
  overflowActions = [],
  statusFallback,
  overflowTriggerAriaLabel = 'Thêm thao tác',
  overflowTriggerTestId,
}) => {
  if (primaryActions.length === 0 && overflowActions.length === 0) {
    return statusFallback ? <>{statusFallback}</> : null
  }

  return (
    <div className="inline-flex items-center justify-end gap-1">
      {primaryActions.map((action) => {
        if (action.kind === 'icon') {
          const iconButton = (
            <Button
              type="button"
              variant={action.variant ?? 'ghost'}
              size="icon"
              disabled={action.disabled}
              isLoading={action.isLoading}
              aria-label={action.ariaLabel ?? action.label}
              data-testid={action.dataTestId}
              onClick={(e) => {
                e.stopPropagation()
                action.onClick()
              }}
              className={cn(
                'text-slate-600 hover:text-slate-900',
                action.tone === 'danger' &&
                  'text-rose-600 hover:text-rose-700 hover:bg-rose-50'
              )}
            >
              {action.icon}
            </Button>
          )

          return (
            <Tooltip key={action.key}>
              <TooltipTrigger asChild>
                {action.disabled ? (
                  /* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Radix Tooltip cần wrapper nhận focus bàn phím khi nút thao tác bị disabled */
                  <span tabIndex={0} className="inline-flex">
                    {iconButton}
                  </span>
                ) : (
                  iconButton
                )}
              </TooltipTrigger>
              <TooltipContent>{action.title ?? action.label}</TooltipContent>
            </Tooltip>
          )
        }

          return (
            <Button
              key={action.key}
              type="button"
              size="sm"
              variant={
                action.variant ?? (action.tone === 'danger' ? 'destructive' : 'outline')
              }
              disabled={action.disabled}
              isLoading={action.isLoading}
              title={action.title}
              aria-label={action.ariaLabel ?? action.label}
              data-testid={action.dataTestId}
              onClick={(e) => {
                e.stopPropagation()
                action.onClick()
              }}
            >
              {action.icon}
              {action.label}
            </Button>
          )
        })}

        {overflowActions.length > 0 && (
          <DropdownMenuPrimitive.Root>
            <DropdownMenuPrimitive.Trigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={overflowTriggerAriaLabel}
                data-testid={overflowTriggerTestId}
                onClick={(e) => e.stopPropagation()}
                className="text-slate-600 hover:text-slate-900"
              >
                <MoreHorizontal className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuPrimitive.Trigger>
            <DropdownMenuPrimitive.Portal>
              <DropdownMenuPrimitive.Content
                align="end"
                sideOffset={4}
                onClick={(e) => e.stopPropagation()}
                className="z-50 min-w-[180px] rounded-xl border border-border-subtle bg-white p-1 shadow-lg text-xs animate-in fade-in-0 zoom-in-95 duration-100"
              >
                {overflowActions.map((item) => (
                  <DropdownMenuPrimitive.Item
                    key={item.key}
                    disabled={item.disabled || item.isLoading}
                    title={item.title}
                    data-testid={item.dataTestId}
                    onSelect={() => {
                      if (!item.disabled && !item.isLoading) {
                        item.onClick()
                      }
                    }}
                    className={cn(
                      'flex items-center gap-2 rounded-lg px-2.5 py-2 max-sm:min-h-[44px] outline-hidden cursor-pointer select-none transition-colors',
                      item.tone === 'danger'
                        ? 'text-rose-700 focus:bg-rose-50 focus:text-rose-800'
                        : 'text-slate-700 focus:bg-slate-100 focus:text-slate-900',
                      (item.disabled || item.isLoading) && 'opacity-50 cursor-not-allowed'
                    )}
                  >
                    {item.icon && <span className="shrink-0">{item.icon}</span>}
                    <span>{item.label}</span>
                  </DropdownMenuPrimitive.Item>
                ))}
              </DropdownMenuPrimitive.Content>
            </DropdownMenuPrimitive.Portal>
          </DropdownMenuPrimitive.Root>
        )}
      </div>
  )
}
