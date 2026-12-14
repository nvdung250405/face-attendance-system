import React from 'react'
import { AlertCircle, AlertTriangle, Info, RefreshCw } from 'lucide-react'
import { Button } from './button'
import { cn } from '@/utils/cn'

export type InlineErrorBannerTone = 'error' | 'warning' | 'info'

export interface InlineErrorBannerProps {
  message: React.ReactNode
  title?: React.ReactNode
  onRetry?: () => void
  retryLabel?: string
  isRetrying?: boolean
  tone?: InlineErrorBannerTone
  testId?: string
  className?: string
}

const TONE_STYLES: Record<
  InlineErrorBannerTone,
  { container: string; icon: string; retryBtn: string; Icon: typeof AlertCircle }
> = {
  error: {
    container: 'bg-rose-50 border-rose-200 text-rose-800',
    icon: 'text-rose-600',
    retryBtn: 'border-rose-300 text-rose-700 hover:bg-rose-100',
    Icon: AlertCircle,
  },
  warning: {
    container: 'bg-amber-50 border-amber-200 text-amber-900',
    icon: 'text-amber-600',
    retryBtn: 'border-amber-300 text-amber-800 hover:bg-amber-100',
    Icon: AlertTriangle,
  },
  info: {
    container: 'bg-sky-50 border-sky-200 text-sky-900',
    icon: 'text-sky-600',
    retryBtn: 'border-sky-300 text-sky-800 hover:bg-sky-100',
    Icon: Info,
  },
}

/**
 * Biểu ngữ trạng thái hoặc lỗi đặt tại vùng điều kiện đầu trang, kèm nút Thử lại khi cần.
 */
export const InlineErrorBanner: React.FC<InlineErrorBannerProps> = ({
  message,
  title,
  onRetry,
  retryLabel = 'Thử lại',
  isRetrying = false,
  tone = 'error',
  testId = 'inline-error-banner',
  className,
}) => {
  const styles = TONE_STYLES[tone]
  const Icon = styles.Icon
  const role = tone === 'error' ? 'alert' : 'status'
  const ariaLive = tone === 'error' ? 'assertive' : 'polite'

  return (
    <div
      role={role}
      aria-live={ariaLive}
      data-testid={testId}
      className={cn(
        'p-4 rounded-xl border text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3',
        styles.container,
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', styles.icon)} aria-hidden="true" />
        <div className="min-w-0">
          {title && <div className="font-semibold mb-0.5">{title}</div>}
          <div className="text-xs sm:text-sm leading-relaxed">{message}</div>
        </div>
      </div>

      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={isRetrying}
          isLoading={isRetrying}
          className={cn('shrink-0 gap-1.5', styles.retryBtn)}
          leftIcon={!isRetrying ? <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> : undefined}
        >
          {retryLabel}
        </Button>
      )}
    </div>
  )
}
