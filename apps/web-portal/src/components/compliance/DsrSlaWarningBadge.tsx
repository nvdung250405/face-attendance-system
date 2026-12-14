/**
 * DsrSlaWarningBadge: Huy hiệu cảnh báo SLA 72 giờ cho Yêu cầu Chủ thể Dữ liệu (DSR) [UI-13, UI-17].
 */

import React, { useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { Badge } from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { DataSubjectRequestStatus } from '@/types'

export interface DsrSlaWarningBadgeProps {
  dueAt?: string | null
  isOverdue?: boolean
  status: DataSubjectRequestStatus | string
  dataTestId?: string
}

export const DsrSlaWarningBadge: React.FC<DsrSlaWarningBadgeProps> = ({
  dueAt,
  isOverdue,
  status,
  dataTestId,
}) => {
  const [nowMs] = useState<number>(() => Date.now())
  const isTerminal = status === 'FULFILLED' || status === 'REJECTED'

  if (isTerminal) {
    return (
      <Badge
        variant="success"
        icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}
        data-testid={dataTestId}
      >
        Đã xử lý
      </Badge>
    )
  }

  const dueMs = dueAt ? new Date(dueAt).getTime() : Number.NaN
  const remainingMs = Number.isFinite(dueMs) ? dueMs - nowMs : Number.NaN
  const computedOverdue = Boolean(isOverdue) || (Number.isFinite(remainingMs) && remainingMs <= 0)
  const isNearDeadline =
    !computedOverdue && Number.isFinite(remainingMs) && remainingMs <= 24 * 60 * 60 * 1000

  if (computedOverdue) {
    return (
      <Badge
        variant="danger"
        icon={<AlertTriangle className="w-3 h-3 shrink-0" />}
        title={dueAt ? `Quá hạn SLA 72h (Hạn: ${formatDateTime(dueAt)})` : 'Quá hạn SLA 72h'}
        data-testid={dataTestId}
      >
        Quá hạn SLA 72h
      </Badge>
    )
  }

  if (isNearDeadline) {
    const hoursLeft = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)))
    return (
      <Badge
        variant="warning"
        icon={<Clock className="w-3 h-3 shrink-0" />}
        title={dueAt ? `Hạn chót: ${formatDateTime(dueAt)}` : undefined}
        data-testid={dataTestId}
      >
        Còn ~{hoursLeft}h (SLA 72h)
      </Badge>
    )
  }

  return (
    <Badge
      variant="info"
      icon={<Clock className="w-3 h-3 shrink-0" />}
      title={dueAt ? `Hạn chót: ${formatDateTime(dueAt)}` : undefined}
      data-testid={dataTestId}
    >
      {dueAt ? `Hạn: ${formatDateTime(dueAt)}` : 'Trong hạn 72h'}
    </Badge>
  )
}
