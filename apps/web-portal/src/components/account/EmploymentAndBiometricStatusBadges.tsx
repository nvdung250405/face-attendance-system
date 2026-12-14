/**
 * Huy hiệu Tách bạch Trạng thái Làm việc (employmentStatus) & Trạng thái Sinh trắc học (biometricStatus)
 * (UI-04, WCAG 2.1 AA SC 1.4.1 & 1.3.3 — luôn kết hợp biểu tượng + nhãn chữ, không chỉ dùng màu sắc).
 */

import React from 'react'
import {
  CheckCircle2,
  PauseCircle,
  Ban,
  ScanFace,
  Clock,
  FileWarning,
  ShieldOff,
} from 'lucide-react'
import { Badge } from '@/components/ui'
import type { BiometricStatus, EmploymentStatus } from '@/types'

const EMPLOYMENT_META: Record<
  EmploymentStatus,
  { label: string; variant: 'success' | 'warning' | 'danger'; icon: React.ReactNode }
> = {
  ACTIVE: {
    label: 'Đang làm việc',
    variant: 'success',
    icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  SUSPENDED: {
    label: 'Tạm đình chỉ',
    variant: 'warning',
    icon: <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  TERMINATED: {
    label: 'Đã nghỉ việc',
    variant: 'danger',
    icon: <Ban className="w-3.5 h-3.5" aria-hidden="true" />,
  },
}

const BIOMETRIC_META: Record<
  BiometricStatus,
  { label: string; variant: 'neutral' | 'warning' | 'success' | 'danger'; icon: React.ReactNode }
> = {
  NOT_CONSENTED: {
    label: 'Chưa cam kết',
    variant: 'neutral',
    icon: <FileWarning className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  CONSENTED_PENDING_ENROLL: {
    label: 'Chờ quét mặt',
    variant: 'warning',
    icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  ENROLLED: {
    label: 'Đã đăng ký mặt',
    variant: 'success',
    icon: <ScanFace className="w-3.5 h-3.5" aria-hidden="true" />,
  },
  WITHDRAWN: {
    label: 'Đã rút cam kết',
    variant: 'danger',
    icon: <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />,
  },
}

export const EmploymentStatusBadge: React.FC<{
  status: EmploymentStatus
  className?: string
}> = ({ status, className }) => {
  const meta = EMPLOYMENT_META[status] ?? EMPLOYMENT_META.ACTIVE
  return (
    <Badge
      variant={meta.variant}
      icon={meta.icon}
      data-testid={`employment-status-badge-${status}`}
      className={className}
    >
      {meta.label}
    </Badge>
  )
}

export const BiometricStatusBadge: React.FC<{
  status: BiometricStatus
  className?: string
}> = ({ status, className }) => {
  const meta = BIOMETRIC_META[status] ?? BIOMETRIC_META.NOT_CONSENTED
  return (
    <Badge
      variant={meta.variant}
      icon={meta.icon}
      data-testid={`biometric-status-badge-${status}`}
      className={className}
    >
      {meta.label}
    </Badge>
  )
}

export interface EmploymentAndBiometricStatusBadgesProps {
  employmentStatus: EmploymentStatus
  biometricStatus: BiometricStatus
  direction?: 'row' | 'column'
}

export const EmploymentAndBiometricStatusBadges: React.FC<
  EmploymentAndBiometricStatusBadgesProps
> = ({ employmentStatus, biometricStatus, direction = 'row' }) => {
  return (
    <div
      className={`flex ${
        direction === 'column' ? 'flex-col items-start gap-1.5' : 'flex-wrap items-center gap-1.5'
      }`}
    >
      <EmploymentStatusBadge status={employmentStatus} />
      <BiometricStatusBadge status={biometricStatus} />
    </div>
  )
}
