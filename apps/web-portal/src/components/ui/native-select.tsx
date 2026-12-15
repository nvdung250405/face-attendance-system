import * as React from 'react'
import { cn } from '@/utils/cn'

export interface NativeSelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  selectSize?: 'sm' | 'md'
  hasError?: boolean
  isError?: boolean
}

const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, selectSize = 'md', hasError = false, isError = false, children, ...props }, ref) => {
    const isInvalid = Boolean(hasError || isError)

    return (
      <select
        data-slot="native-select"
        aria-invalid={isInvalid ? 'true' : undefined}
        className={cn(
          'flex w-full rounded-lg border border-border-subtle bg-white text-text-primary transition-colors focus:outline-hidden focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-text-muted disabled:border-slate-200',
          selectSize === 'sm'
            ? 'h-9 min-h-0 max-sm:min-h-[44px] px-3 py-1.5 text-xs font-medium shadow-2xs'
            : 'h-10 min-h-[44px] px-3.5 py-2 text-sm',
          isInvalid &&
            'border-status-danger text-rose-900 focus:border-status-danger focus:ring-status-danger/20',
          className
        )}
        ref={ref}
        {...props}
      >
        {children}
      </select>
    )
  }
)
NativeSelect.displayName = 'NativeSelect'

export { NativeSelect }
