import * as React from 'react'
import { Check, Minus } from 'lucide-react'
import { cn } from '@/utils/cn'

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  description?: React.ReactNode
  error?: string
  indeterminate?: boolean
}

const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, label, description, error, indeterminate = false, id, disabled, checked, ...props }, ref) => {
    const generatedId = React.useId()
    const inputId = id || generatedId
    const errorId = `${inputId}-error`
    const inputRef = React.useRef<HTMLInputElement | null>(null)

    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement)

    React.useEffect(() => {
      if (inputRef.current) {
        inputRef.current.indeterminate = Boolean(indeterminate)
      }
    }, [indeterminate])

    const isIndeterminate = Boolean(indeterminate) && !checked

    return (
      <div className="flex flex-col gap-1 select-none">
        <label
          htmlFor={inputId}
          className={cn(
            'inline-flex items-start gap-2.5 min-h-[24px] max-sm:min-h-[44px] py-1 cursor-pointer group',
            disabled && 'cursor-not-allowed opacity-60'
          )}
        >
          <div className="relative flex items-center justify-center shrink-0 mt-0.5">
            <input
              type="checkbox"
              id={inputId}
              ref={inputRef}
              disabled={disabled}
              checked={checked}
              aria-checked={indeterminate ? 'mixed' : undefined}
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? errorId : undefined}
              className="peer sr-only"
              {...props}
            />
            <div
              className={cn(
                'w-5 h-5 rounded-md border border-slate-300 bg-white transition-all duration-150 flex items-center justify-center',
                'peer-focus-visible:ring-2 peer-focus-visible:ring-brand-primary peer-focus-visible:ring-offset-2',
                'peer-checked:bg-brand-primary peer-checked:border-brand-primary peer-checked:text-white peer-checked:[&_svg]:opacity-100',
                isIndeterminate && 'bg-brand-primary border-brand-primary text-white',
                'peer-hover:border-slate-400 group-hover:border-brand-400',
                disabled && 'bg-slate-100 border-slate-200 peer-checked:bg-slate-400',
                error && 'border-status-danger',
                className
              )}
            >
              {isIndeterminate ? (
                <Minus className="w-3.5 h-3.5 stroke-[3] text-white" />
              ) : (
                <Check className="w-3.5 h-3.5 stroke-[3] opacity-0 transition-opacity text-white" />
              )}
            </div>
          </div>
          {(label || description) && (
            <div className="flex flex-col">
              {label && (
                <span className="text-sm font-semibold text-text-primary leading-tight">
                  {label}
                </span>
              )}
              {description && (
                <span className="text-xs text-text-secondary mt-0.5 leading-normal">
                  {description}
                </span>
              )}
            </div>
          )}
        </label>
        {error && (
          <span id={errorId} role="alert" className="text-xs text-status-danger font-medium ml-7">
            {error}
          </span>
        )}
      </div>
    )
  }
)
Checkbox.displayName = 'Checkbox'

export { Checkbox }
