import React, { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from './dialog'
import { cn } from '@/utils/cn'
import { useDirtyFormGuard } from '@/hooks/useDirtyFormGuard'

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full'

export interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title?: React.ReactNode
  description?: React.ReactNode
  icon?: React.ReactNode
  badge?: React.ReactNode
  headerActions?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  size?: ModalSize
  closeOnOverlayClick?: boolean
  showCloseButton?: boolean
  closeButtonAriaLabel?: string
  isDirty?: boolean
  dirtyConfirmMessage?: string
  dataTestId?: string
  className?: string
  contentClassName?: string
}

const sizeStyles: Record<ModalSize, string> = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-lg',
  xl: 'sm:max-w-2xl',
  full: 'sm:max-w-4xl',
}

/**
 * Modal Component chuẩn hóa kế thừa từ shadcn Dialog và Radix UI Primitive.
 * Tự động quản lý Focus trap, phím ESC, Portal và Scroll lock.
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  icon,
  badge,
  headerActions,
  children,
  footer,
  size = 'md',
  closeOnOverlayClick = true,
  showCloseButton = true,
  closeButtonAriaLabel = 'Đóng',
  isDirty = false,
  dirtyConfirmMessage,
  dataTestId,
  className,
  contentClassName,
}) => {
  const previouslyFocusedRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  const { confirmClose } = useDirtyFormGuard({
    isDirty,
    isOpen,
    confirmMessage: dirtyConfirmMessage,
  })

  useLayoutEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const active = document.activeElement
      previouslyFocusedRef.current = active instanceof HTMLElement ? active : null
    }
    wasOpenRef.current = isOpen
  }, [isOpen])

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          confirmClose(onClose)
        }
      }}
    >
      <DialogContent
        data-testid={dataTestId}
        hideCloseButton={!showCloseButton || Boolean(headerActions)}
        {...(!description ? { 'aria-describedby': undefined } : {})}
        className={cn(
          'p-0 sm:p-0 max-sm:p-0 gap-0 sm:gap-0 overflow-hidden sm:max-h-[88vh] flex flex-col sm:flex sm:flex-col sm:overflow-hidden',
          sizeStyles[size],
          className
        )}
        onOpenAutoFocus={() => {
          if (!previouslyFocusedRef.current && document.activeElement instanceof HTMLElement) {
            previouslyFocusedRef.current = document.activeElement
          }
        }}
        onCloseAutoFocus={(event) => {
          const prev = previouslyFocusedRef.current
          previouslyFocusedRef.current = null
          if (prev && prev.isConnected) {
            event.preventDefault()
            prev.focus()
          }
        }}
        onPointerDownOutside={(e) => {
          if (!closeOnOverlayClick) {
            e.preventDefault()
          }
        }}
      >
        {(title || icon || description || badge || headerActions) ? (
          <DialogHeader className="px-6 py-4 border-b border-border-subtle bg-slate-50/60 flex flex-row items-center justify-between text-left gap-3 shrink-0 pr-12">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {icon && <div className="shrink-0">{icon}</div>}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  {title ? (
                    <DialogTitle className="leading-snug break-words">{title}</DialogTitle>
                  ) : (
                    <DialogTitle className="sr-only">Hộp thoại</DialogTitle>
                  )}
                  {badge && <div className="shrink-0">{badge}</div>}
                </div>
                {description && (
                  <DialogDescription className="mt-1">
                    {description}
                  </DialogDescription>
                )}
              </div>
            </div>
            {headerActions && (
              <div className="flex items-center gap-1.5 shrink-0">{headerActions}</div>
            )}
          </DialogHeader>
        ) : (
          <DialogTitle className="sr-only">Hộp thoại</DialogTitle>
        )}

        {headerActions && showCloseButton && (
          <button
            type="button"
            onClick={() => confirmClose(onClose)}
            aria-label={closeButtonAriaLabel}
            className="absolute right-3.5 top-3.5 rounded-xl p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 cursor-pointer"
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        )}

        <div className={cn('px-6 py-4 overflow-y-auto flex-1 text-slate-700', contentClassName)}>
          {children}
        </div>

        {footer && (
          <DialogFooter className="px-6 py-4 border-t border-border-subtle bg-slate-50/40 shrink-0">
            {footer}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
