import React from 'react'
import { cn } from '@/utils/cn'

export interface SkipLinkProps {
  href?: string
  label?: string
  className?: string
  testId?: string
}

/**
 * Liên kết ẩn hiện khi nhấn Tab ở đầu trang giúp người dùng bàn phím nhảy tới vùng nội dung chính.
 */
export const SkipLink: React.FC<SkipLinkProps> = ({
  href = '#main-content',
  label = 'Bỏ qua đến nội dung chính',
  className,
  testId = 'skip-to-main-link',
}) => {
  return (
    <a
      href={href}
      data-testid={testId}
      className={cn(
        'sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-brand-primary focus:text-white focus:font-semibold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-primary',
        className
      )}
    >
      {label}
    </a>
  )
}
