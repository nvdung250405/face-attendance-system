/**
 * AttendanceDetailModal (alias AttendanceDetailDrawer): Centered Modal (xl)
 * Hiển thị chi tiết bản ghi chấm công (Master-Detail Pattern):
 * - Mã Kiosk, Phương thức thu thập (KIOSK_FACE / KIOSK_PIN / EXCUSE_APPROVED / HR_MANUAL)
 * - Độ tin cậy nhận diện, Phòng ban, Tăng ca & Đi muộn
 * - Đối chiếu thời gian Raw UTC vs Localized (GMT+7)
 * - Chuỗi lịch sử chỉnh sửa bất biến qua AttendanceHistoryTimeline (GET /api/v1/admin/attendance/{id}/history)
 */

import React from 'react'
import {
  Clock,
  User,
  ScanFace,
  Lock,
  UserCheck,
  Edit3,
  History,
  ChevronLeft,
  ChevronRight,
  HardDrive,
  AlertTriangle,
  FileCheck2,
  ShieldAlert,
} from 'lucide-react'
import { Modal, Button, Badge } from '@/components/ui'
import { AttendanceStatusBadge } from '@/components/attendance/AttendanceStatusBadge'
import { AttendanceHistoryTimeline } from '@/components/attendance/AttendanceHistoryTimeline'
import { useAuthStore } from '@/store/authStore'
import { getCaptureSourceLabel, getPunchTypeLabel } from '@/constants/domainLabels'
import { formatDateTime, formatRelativeTime } from '@/utils/date'
import type {
  AttendanceModificationHistory,
  AttendanceRecord,
  AttendanceStatus,
  VerificationMethod,
} from '@/types'

export interface AttendanceRecordDetail extends AttendanceRecord {
  readonly confidenceScore?: number
  readonly rawUtcTimestamp?: string
  readonly offlineSynced?: boolean
  readonly adjustmentNote?: string
  readonly adjustedBy?: string
  readonly adjustedAt?: string
  readonly previousStatus?: AttendanceStatus
  readonly previousTimestamp?: string
}

export interface AttendanceDetailModalProps {
  isOpen: boolean
  onClose: () => void
  record: AttendanceRecord | AttendanceRecordDetail | null
  onAdjust?: (record: AttendanceRecord) => void
  onNavigatePrev?: () => void
  onNavigateNext?: () => void
  hasPrev?: boolean
  hasNext?: boolean
  onLoadHistory?: (attendanceLogId: number) => Promise<AttendanceModificationHistory[]>
}

export type AttendanceDetailDrawerProps = AttendanceDetailModalProps

function formatRawUtc(punchTimestamp?: string, rawUtcTimestamp?: string): string {
  if (!punchTimestamp) return '—'
  if (rawUtcTimestamp) return rawUtcTimestamp
  try {
    return new Date(punchTimestamp).toISOString()
  } catch {
    return punchTimestamp
  }
}

export const AttendanceDetailModal: React.FC<AttendanceDetailModalProps> = ({
  isOpen,
  onClose,
  record,
  onAdjust,
  onNavigatePrev,
  onNavigateNext,
  hasPrev = false,
  hasNext = false,
  onLoadHistory,
}) => {
  const currentUser = useAuthStore((s) => s.user)
  const detail = record as AttendanceRecordDetail | null
  const detailId = detail ? (detail.id ?? detail.recordId ?? null) : null
  const rawUtcString = formatRawUtc(detail?.punchTimestamp, detail?.rawUtcTimestamp)

  if (!detail) {
    return (
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title="Chi tiết lượt chấm công"
        size="xl"
        dataTestId="attendance-detail-drawer-empty"
      >
        <div className="py-12 text-center text-slate-600">
          Không có dữ liệu bản ghi được chọn.
        </div>
      </Modal>
    )
  }

  const captureSource: string | undefined = detail.captureSource ?? detail.verificationMethod
  const departmentLabel = detail.departmentName ?? detail.department
  const isOfflineSynced = Boolean(detail.isOfflineSync ?? detail.offlineSynced)
  const isSelfRecord = currentUser?.id !== undefined && detail.userId === currentUser.id

  const renderVerificationMethod = (method?: VerificationMethod | string) => {
    switch (method) {
      case 'KIOSK_FACE':
      case 'ARCFACE_512D':
      case 'VERIFICATION_FACE':
      case 'FACE_MATCH':
        return (
          <div className="flex items-center gap-2 text-indigo-700">
            <ScanFace className="w-4 h-4 shrink-0 text-indigo-600" />
            <span className="font-semibold">{getCaptureSourceLabel('KIOSK_FACE')}</span>
          </div>
        )
      case 'KIOSK_PIN':
      case 'PIN':
      case 'VERIFICATION_PIN':
      case 'FALLBACK_PIN':
        return (
          <div className="flex items-center gap-2 text-amber-700">
            <Lock className="w-4 h-4 shrink-0 text-amber-600" />
            <span className="font-semibold">{getCaptureSourceLabel('KIOSK_PIN')}</span>
          </div>
        )
      case 'EXCUSE_APPROVED':
        return (
          <div className="flex items-center gap-2 text-emerald-700">
            <FileCheck2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span className="font-semibold">{getCaptureSourceLabel('EXCUSE_APPROVED')}</span>
          </div>
        )
      case 'HR_MANUAL':
      case 'MANUAL_HR':
      case 'HR_OVERRIDE':
        return (
          <div className="flex items-center gap-2 text-purple-700">
            <UserCheck className="w-4 h-4 shrink-0 text-purple-600" />
            <span className="font-semibold">{getCaptureSourceLabel('HR_MANUAL')}</span>
          </div>
        )
      default:
        return (
          <span className="font-semibold text-slate-700">
            {method ? getCaptureSourceLabel(method) : 'Chưa xác định'}
          </span>
        )
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Bản ghi #${detailId ?? '—'}`}
      description={`Mã NV: ${detail.employeeCode || '—'} • ${departmentLabel || 'Chưa phân phòng'}`}
      badge={<AttendanceStatusBadge status={detail.status} />}
      size="xl"
      dataTestId="attendance-detail-drawer"
      headerActions={
        (onNavigatePrev || onNavigateNext) && (
          <div className="flex items-center gap-1 mr-2 border border-slate-200 rounded-lg p-0.5 bg-white">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onNavigatePrev}
              disabled={!hasPrev}
              aria-label="Bản ghi trước"
              data-testid="drawer-nav-prev"
              className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onNavigateNext}
              disabled={!hasNext}
              aria-label="Bản ghi kế tiếp"
              data-testid="drawer-nav-next"
              className="p-1 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        )
      }
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          {onAdjust ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSelfRecord}
              title={
                isSelfRecord
                  ? 'Không thể tự điều chỉnh bản ghi của chính mình'
                  : undefined
              }
              onClick={() => onAdjust(detail)}
              data-testid="drawer-adjust-btn"
              leftIcon={<Edit3 className="w-3.5 h-3.5" />}
              className="border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            >
              Hiệu chỉnh bản ghi
            </Button>
          ) : (
            <span />
          )}

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            data-testid="drawer-close-btn"
          >
            Đóng
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {isSelfRecord && onAdjust && (
          <div
            role="status"
            data-testid="drawer-self-approval-notice"
            className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Đây là bản ghi chấm công của chính bạn. Theo quy định kiểm soát độc lập, bạn
              không thể tự hiệu chỉnh.
            </span>
          </div>
        )}

        {/* Khối 1: Thông tin Nhân viên & Lượt quẹt */}
        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <User className="w-3.5 h-3.5 text-slate-600" />
            <span>Thông tin nhân sự</span>
          </h4>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-slate-500 text-2xs block">Họ và tên</span>
              <span className="font-bold text-slate-900">{detail.fullName || '—'}</span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Mã nhân viên</span>
              <span className="font-mono font-semibold text-indigo-600">
                {detail.employeeCode || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Phòng ban</span>
              <span className="text-slate-800 font-medium">{departmentLabel || '—'}</span>
            </div>
            <div>
              <span className="text-slate-500 text-2xs block">Loại lượt chấm công</span>
              <span className="font-semibold text-slate-900">
                {getPunchTypeLabel(detail.punchType)}
              </span>
            </div>
          </div>
        </div>

        {/* Khối 2: Thời gian & Múi giờ */}
        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-600" />
            <span>Thời gian & Đối chiếu múi giờ</span>
          </h4>

          <div className="space-y-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-white border border-slate-200">
              <span className="text-2xs text-slate-500 block font-medium">
                Giờ địa phương ({detail.siteTimezone || 'Asia/Ho_Chi_Minh'}):
              </span>
              <div className="flex items-baseline justify-between mt-0.5">
                <span className="font-bold text-sm text-slate-900 font-mono">
                  {formatDateTime(detail.punchTimestamp)}
                </span>
                <span className="text-2xs text-slate-500">
                  {formatRelativeTime(detail.punchTimestamp)}
                </span>
              </div>
            </div>

            <div className="p-2.5 rounded-lg bg-slate-100/70 border border-slate-200/60 font-mono text-2xs">
              <div className="flex items-center justify-between text-slate-500">
                <span className="font-sans font-medium">Mốc thời gian chuẩn quốc tế (UTC):</span>
                <span className="text-slate-600">Giờ chuẩn máy chủ</span>
              </div>
              <span className="text-slate-800 font-semibold mt-0.5 block break-all">
                {rawUtcString}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <span className="text-2xs text-slate-500 block">Thời gian đi muộn</span>
                <span
                  className={`font-semibold ${
                    detail.lateMinutes > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {detail.lateMinutes > 0 ? `${detail.lateMinutes} phút` : 'Đúng giờ (0 phút)'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-slate-200">
                <span className="text-2xs text-slate-500 block">Làm thêm giờ</span>
                <span className="font-semibold text-slate-800">
                  {detail.overtimeMinutes > 0 ? `+${detail.overtimeMinutes} phút` : '0 phút'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Khối 3: Trạm chấm công & Phương thức xác thực */}
        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-slate-600" />
            <span>Trạm chấm công & Phương thức xác thực</span>
          </h4>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200">
              <div>
                <span className="text-2xs text-slate-500 block">Trạm chấm công</span>
                <span className="font-mono font-bold text-slate-900">
                  {detail.kioskId || 'Ghi nhận không qua trạm'}
                </span>
              </div>
              <Badge variant="neutral" className="text-2xs">
                {getCaptureSourceLabel(captureSource)}
              </Badge>
            </div>

            <div className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-1">
              <span className="text-2xs text-slate-500 block">Nguồn thu thập</span>
              {renderVerificationMethod(captureSource)}
            </div>

            {detail.confidenceScore != null && (
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-white border border-slate-200">
                <span className="text-2xs text-slate-500 font-medium">Độ tin cậy nhận diện</span>
                <span className="font-mono font-semibold text-xs text-slate-900">
                  {detail.confidenceScore <= 1
                    ? `${Math.round(detail.confidenceScore * 100)}%`
                    : `${Math.round(detail.confidenceScore)}%`}
                </span>
              </div>
            )}

            {isOfflineSynced && (
              <div className="flex items-center gap-2 p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-2xs">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>Bản ghi được đồng bộ từ bộ nhớ ngoại tuyến của trạm chấm công.</span>
              </div>
            )}
          </div>
        </div>

        {/* Khối 4: Chuỗi lịch sử chỉnh sửa bất biến */}
        <div className="bg-slate-50/80 rounded-xl p-4 border border-slate-200/80 space-y-3">
          <h4 className="text-2xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-slate-600" />
            <span>Lịch sử hiệu chỉnh</span>
          </h4>

          <AttendanceHistoryTimeline
            attendanceLogId={detailId}
            enabled={isOpen}
            onLoadHistory={onLoadHistory}
          />
        </div>
      </div>
    </Modal>
  )
}

export const AttendanceDetailDrawer = AttendanceDetailModal
