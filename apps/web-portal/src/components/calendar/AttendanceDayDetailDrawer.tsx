/**
 * AttendanceDayDetailModal (alias AttendanceDayDetailDrawer): Centered Modal (xl) chi tiết ngày chấm công (UI-14).
 * Hiển thị đầy đủ 10 trạng thái ngày công, chi tiết vào/ra, ngày lễ/nghỉ phép,
 * danh sách lượt quẹt thực tế từ GET /employee/attendance và nút gửi đơn giải trình
 * ADJUST_PUNCH hoặc MISSING_PUNCH.
 */

import React from 'react'
import {
  Calendar,
  MapPin,
  ScanFace,
  KeyRound,
  AlertTriangle,
  FileEdit,
  PlusCircle,
  WifiOff,
} from 'lucide-react'
import { Modal, Button } from '@/components/ui'
import { getCaptureSourceLabel, getPunchTypeLabel } from '@/constants/domainLabels'
import { formatDate, formatTime } from '@/utils/date'
import { CalendarDayStatusBadge } from './CalendarDayStatusBadge'
import {
  getLeaveTypeLabel,
  type AttendanceCalendarDay,
  type AttendanceLog,
  type ExcuseType,
  type PersonalAttendanceDayRecord,
  type PunchType,
} from '@/types'

export interface OpenExcuseFromDayPayload {
  date: string
  excuseType: ExcuseType
  punchType?: PunchType
  attendanceLogId?: number | null
  currentPunchTime?: string
}

export interface AttendanceDayDetailModalProps {
  isOpen: boolean
  onClose: () => void
  record: (PersonalAttendanceDayRecord & Partial<AttendanceCalendarDay>) | null
  dayLogs?: AttendanceLog[]
  isLoadingLogs?: boolean
  onOpenExcuseModal?: (payloadOrDate: OpenExcuseFromDayPayload | string) => void
}

export type AttendanceDayDetailDrawerProps = AttendanceDayDetailModalProps

function formatDayTime(val?: string | null): string {
  if (!val) return '--:--:--'
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(val.trim())) return val.trim()
  return formatTime(val)
}

export const AttendanceDayDetailModal: React.FC<AttendanceDayDetailModalProps> = ({
  isOpen,
  onClose,
  record,
  dayLogs = [],
  isLoadingLogs = false,
  onOpenExcuseModal,
}) => {
  if (!isOpen || !record) return null

  const workDate = record.workDate || record.date
  const dayStatus = record.dayStatus || record.status
  const checkInDisplay = formatDayTime(record.checkInAt ?? record.checkIn)
  const checkOutDisplay = formatDayTime(record.checkOutAt ?? record.checkOut)
  const hasCheckIn = Boolean(record.checkInAt ?? record.checkIn)
  const hasCheckOut = Boolean(record.checkOutAt ?? record.checkOut)

  const checkInLog = dayLogs.find((l) => l.punchType === 'CHECK_IN')
  const checkOutLog = dayLogs.find((l) => l.punchType === 'CHECK_OUT')
  const primaryLog = checkInLog ?? checkOutLog ?? dayLogs[0]
  const effectiveCaptureSource: string =
    primaryLog?.captureSource ?? record.verificationMethod ?? 'KIOSK_FACE'
  const effectiveKioskId = primaryLog?.kioskId ?? record.kioskId

  const canExcuse =
    dayStatus !== 'REST_DAY' && dayStatus !== 'HOLIDAY' && dayStatus !== 'ON_LEAVE'

  const triggerExcuse = (
    excuseType: ExcuseType,
    punchType?: PunchType,
    log?: AttendanceLog
  ) => {
    if (!onOpenExcuseModal) return
    onOpenExcuseModal({
      date: workDate,
      excuseType,
      punchType: punchType ?? log?.punchType ?? (!hasCheckIn ? 'CHECK_IN' : 'CHECK_OUT'),
      attendanceLogId: excuseType === 'ADJUST_PUNCH' ? (log?.id ?? record.checkInLogId ?? record.checkOutLogId ?? null) : null,
      currentPunchTime: log ? formatTime(log.punchTimestamp) : undefined,
    })
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      dataTestId="attendance-day-detail-drawer"
      closeButtonAriaLabel="Đóng chi tiết ngày"
      icon={
        <span className="p-1.5 rounded-lg bg-brand-50 text-brand-600 shrink-0 inline-flex">
          <Calendar className="w-4 h-4 shrink-0" />
        </span>
      }
      title={
        record.dayOfWeek
          ? `${record.dayOfWeek}, ${formatDate(workDate)}`
          : formatDate(workDate)
      }
      description="Chi tiết lượt điểm danh trong ngày"
      footer={
        <div className="w-full flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            data-testid="drawer-footer-close-btn"
          >
            Đóng chi tiết
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
            {/* Trạng thái tổng quan */}
            <div className="p-4 rounded-xl bg-slate-50 border border-border-subtle flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs text-text-secondary block font-medium">
                  Trạng thái ngày công
                </span>
                <span className="text-sm font-bold text-text-primary mt-0.5 block truncate">
                  {record.holidayName
                    ? `Lễ: ${record.holidayName}`
                    : record.leaveType
                      ? `Nghỉ phép: ${getLeaveTypeLabel(record.leaveType)}`
                      : record.shiftCode || 'Lịch làm việc tiêu chuẩn'}
                </span>
              </div>
              <div className="shrink-0">
                <CalendarDayStatusBadge
                  status={dayStatus}
                  lateMinutes={record.lateMinutes}
                  overtimeMinutes={record.overtimeMinutes}
                  lateFormat="verbose"
                />
              </div>
            </div>

            {/* Chi tiết quẹt thẻ Vào & Ra */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                Tổng hợp giờ Vào / Ra
              </h4>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-border-subtle bg-white shadow-2xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-secondary">Giờ vào</span>
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  </div>
                  <div
                    data-testid="drawer-check-in-time"
                    className="text-lg font-extrabold font-mono text-text-primary"
                  >
                    {checkInDisplay}
                  </div>
                  <span className="text-2xs text-text-muted block">
                    {hasCheckIn ? 'Đã ghi nhận vào ca' : 'Chưa có lượt vào'}
                  </span>
                </div>

                <div className="p-3.5 rounded-xl border border-border-subtle bg-white shadow-2xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-text-secondary">Giờ ra</span>
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                  </div>
                  <div
                    data-testid="drawer-check-out-time"
                    className="text-lg font-extrabold font-mono text-text-primary"
                  >
                    {checkOutDisplay}
                  </div>
                  <span className="text-2xs text-text-muted block">
                    {hasCheckOut ? 'Đã ghi nhận ra ca' : 'Chưa có lượt ra'}
                  </span>
                </div>
              </div>
            </div>

            {/* Thông số ca & phương thức */}
            <div className="space-y-2.5 p-4 rounded-xl border border-border-subtle bg-slate-50 text-xs text-text-secondary">
              {record.lateMinutes != null && record.lateMinutes > 0 && (
                <div className="flex items-center justify-between text-amber-800">
                  <span className="font-medium">Thời gian đi muộn:</span>
                  <span className="font-bold">+{record.lateMinutes} phút</span>
                </div>
              )}

              {record.overtimeMinutes != null && record.overtimeMinutes > 0 && (
                <div className="flex items-center justify-between text-indigo-800">
                  <span className="font-medium">Thời gian tăng ca:</span>
                  <span className="font-bold">+{record.overtimeMinutes} phút</span>
                </div>
              )}

              <div className="flex items-center justify-between">
                <span className="font-medium flex items-center gap-1.5">
                  {effectiveCaptureSource === 'KIOSK_PIN' ||
                  effectiveCaptureSource === 'VERIFICATION_PIN' ? (
                    <KeyRound className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <ScanFace className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                  )}
                  Nguồn ghi nhận:
                </span>
                <span className="font-semibold text-text-primary">
                  {getCaptureSourceLabel(effectiveCaptureSource)}
                </span>
              </div>

              {effectiveKioskId && (
                <div className="flex items-center justify-between pt-1">
                  <span className="font-medium flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    Trạm chấm công:
                  </span>
                  <span
                    className="font-semibold text-text-primary font-mono truncate max-w-[200px] block"
                    title={effectiveKioskId}
                  >
                    {effectiveKioskId}
                  </span>
                </div>
              )}
            </div>

            {/* Danh sách từng lượt quẹt thực tế trong ngày (từ GET /employee/attendance) */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                Chi tiết từng lượt chấm công
              </h4>

              {isLoadingLogs ? (
                <div className="p-3 rounded-xl border border-border-subtle bg-slate-50 text-xs text-text-muted">
                  Đang tải lượt chấm công trong ngày...
                </div>
              ) : dayLogs.length === 0 ? (
                <div className="p-3 rounded-xl border border-border-subtle bg-slate-50 text-xs text-text-muted">
                  Không có bản ghi lượt chấm công chi tiết trong ngày này.
                </div>
              ) : (
                <div className="space-y-2">
                  {dayLogs.map((log) => (
                    <div
                      key={log.id}
                      data-testid={`drawer-punch-log-${log.id}`}
                      className="p-3 rounded-xl border border-border-subtle bg-white flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-text-primary">
                          <span>{getPunchTypeLabel(log.punchType)}</span>
                          <span className="font-mono text-brand-700">
                            {formatTime(log.punchTimestamp)}
                          </span>
                          {log.isOfflineSync && (
                            <span
                              className="inline-flex items-center gap-1 text-2xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                              title="Đồng bộ từ bộ nhớ ngoại tuyến trạm chấm công"
                            >
                              <WifiOff className="w-3 h-3" />
                              Offline
                            </span>
                          )}
                        </div>
                        <div className="text-2xs text-text-muted truncate">
                          {getCaptureSourceLabel(log.captureSource)}
                          {log.kioskId ? ` • ${log.kioskId}` : ''}
                        </div>
                      </div>

                      {onOpenExcuseModal && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => triggerExcuse('ADJUST_PUNCH', log.punchType, log)}
                          data-testid={`adjust-punch-btn-${log.id}`}
                          className="shrink-0 text-2xs h-8 px-2.5 gap-1"
                        >
                          <FileEdit className="w-3 h-3" />
                          <span>Sửa giờ</span>
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Cảnh báo & Nút nộp đơn giải trình ADJUST_PUNCH / MISSING_PUNCH */}
            {canExcuse && onOpenExcuseModal && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs text-amber-900">
                <div className="flex items-center gap-2 font-bold text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                  <span>Cần giải trình công?</span>
                </div>
                <p className="text-amber-800 leading-relaxed">
                  Bạn có thể gửi đơn điều chỉnh lượt chấm công hiện có hoặc bổ sung
                  lượt bị thiếu trong vòng 30 ngày.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {dayLogs.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => triggerExcuse('ADJUST_PUNCH', primaryLog?.punchType, primaryLog)}
                      data-testid="open-excuse-btn"
                      className="text-xs gap-1.5"
                    >
                      <FileEdit className="w-3.5 h-3.5" />
                      <span>Giải trình sửa giờ</span>
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      triggerExcuse('MISSING_PUNCH', !hasCheckIn ? 'CHECK_IN' : 'CHECK_OUT')
                    }
                    data-testid="open-missing-excuse-btn"
                    className="text-xs gap-1.5 bg-white border-amber-300 text-amber-900 hover:bg-amber-100/60"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Bổ sung lượt thiếu</span>
                  </Button>
                </div>
              </div>
            )}
      </div>
    </Modal>
  )
}

export const AttendanceDayDetailDrawer = AttendanceDayDetailModal
