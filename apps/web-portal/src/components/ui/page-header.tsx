import * as React from 'react'
import { cn } from '@/utils/cn'

export interface PageHeaderProps {
  title: React.ReactNode
  subtitle?: React.ReactNode
  actions?: React.ReactNode
  className?: string
  testId?: string
}

/**
 * PageHeader: Khung tiêu đề đầu trang chuẩn duy nhất cho toàn bộ Web Portal.
 * - Chỉ chứa <h1> (Sentence case), phụ đề <= 120 ký tự và khe actions gồm các nút đồng cỡ size="md".
 * - Không đặt bộ lọc (date, site, department, year) lên hàng tiêu đề.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  actions,
  className,
  testId,
}) => {
  return (
    <div
      data-testid={testId}
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-4',
        className
      )}
    >
      <div className="min-w-0">
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>
      )}
    </div>
  )
}
