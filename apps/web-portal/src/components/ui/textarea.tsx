import * as React from 'react'
import { cn } from '@/utils/cn'

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean
  isError?: boolean
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, hasError = false, isError = false, ...props }, ref) => {
    const isInvalid = Boolean(hasError || isError)

    return (
      <textarea
        data-slot="textarea"
        aria-invalid={isInvalid ? 'true' : undefined}
        className={cn(
          'flex min-h-[80px] w-full rounded-lg border border-border-subtle bg-white px-3.5 py-2 text-sm text-text-primary transition-colors placeholder:text-text-muted focus:outline-hidden focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-text-muted disabled:border-slate-200',
          isInvalid &&
            'border-status-danger text-rose-900 focus:border-status-danger focus:ring-status-danger/20',
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Textarea.displayName = 'Textarea'

export { Textarea }
