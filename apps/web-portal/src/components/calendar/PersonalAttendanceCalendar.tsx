/**
 * PersonalAttendanceCalendar: Lưới Lịch Chấm công Cá nhân 7 Cột & Bảng Lượt Quẹt Phân Trang (UI-14).
 *
 * - Sử dụng AttendanceService.getMyAttendanceCalendar({ year, month }) và
 *   AttendanceService.getMyAttendance({ fromDate, toDate, page, size, sort }).
 * - Hiển thị đầy đủ 10 trạng thái ngày công chuẩn OpenAPI kèm icon + nhãn + kiểu viền (WCAG SC 1.4.1 & 1.3.3).
 * - Bao gồm đủ 4 trạng thái UI (Loading, Success, Empty, Error) và xuất CSV chống Formula Injection.
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { usePersonalAttendanceCalendar } from '@/hooks/usePersonalAttendanceCalendar'
import { useAuthStore } from '@/store/authStore'
import { formatLocalDateISO, formatTime } from '@/utils/date'
import {
  AttendanceDayDetailDrawer,
  type OpenExcuseFromDayPayload,
} from './AttendanceDayDetailDrawer'
import { SubmitExcuseModal, type ExcusePunchOption } from '@/components/excuse/SubmitExcuseModal'
import {
  WORK_STATUS_SET,
  formatShortTime,
  getMonthDateRange,
  toDrawerRecord,
  type CalendarCell,
} from './PersonalCalendarHelpers'
import { PersonalCalendarToolbar } from './PersonalCalendarToolbar'
import { PersonalCalendarGrid } from './PersonalCalendarGrid'
import { PersonalAttendanceLogsTable } from './PersonalAttendanceLogsTable'
import type {
  AttendanceCalendarDay,
  AttendanceCalendarResponse,
  AttendanceLog,
  ExcuseType,
  PersonalAttendanceDayRecord,
  PunchType,
} from '@/types'

export interface PersonalAttendanceCalendarProps {
  initialMonth?: number
  initialYear?: number
  onExport?: (month: number, year: number) => void
}

export const PersonalAttendanceCalendar: React.FC<PersonalAttendanceCalendarProps> = ({
  initialMonth,
  initialYear,
  onExport,
}) => {
  const user = useAuthStore((s) => s.user)
  const { fetchCalendarData, fetchMyLogsPage, exportPersonalCsv, submitExcuseRequest } =
    usePersonalAttendanceCalendar()

  const today = useMemo(() => new Date(), [])
  const [currentYear, setCurrentYear] = useState<number>(initialYear || today.getFullYear())
  const [currentMonth, setCurrentMonth] = useState<number>(initialMonth || today.getMonth() + 1)
  const [viewMode, setViewMode] = useState<'grid' | 'agenda'>('grid')

  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [calendarData, setCalendarData] = useState<AttendanceCalendarResponse | null>(null)

  const [logsPage, setLogsPage] = useState<number>(0)
  const [logsPageSize] = useState<number>(10)
  const [logs, setLogs] = useState<AttendanceLog[]>([])
  const [logsTotalPages, setLogsTotalPages] = useState<number>(1)
  const [logsTotalElements, setLogsTotalElements] = useState<number>(0)
  const [isLoadingLogs, setIsLoadingLogs] = useState<boolean>(true)
  const [logsError, setLogsError] = useState<string | null>(null)

  const [selectedDay, setSelectedDay] = useState<
    (PersonalAttendanceDayRecord & Partial<AttendanceCalendarDay>) | null
  >(null)
  const [selectedDayLogs, setSelectedDayLogs] = useState<AttendanceLog[]>([])
  const [isLoadingDayLogs, setIsLoadingDayLogs] = useState<boolean>(false)
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false)

  const [isExcuseModalOpen, setIsExcuseModalOpen] = useState<boolean>(false)
  const [excuseSeed, setExcuseSeed] = useState<{
    excuseType: ExcuseType
    punchType?: PunchType
    attendanceLogId?: number
    currentPunchTime?: string
  }>({ excuseType: 'ADJUST_PUNCH' })

  const { fromDate, toDate } = useMemo(
    () => getMonthDateRange(currentYear, currentMonth),
    [currentYear, currentMonth]
  )

  const fetchCalendar = useCallback(async (m: number, y: number) => {
    setIsLoading(true)
    setCalendarError(null)
    try {
      const data = await fetchCalendarData(m, y)
      setCalendarData(data)
    } catch (err: unknown) {
      setCalendarError(
        err instanceof Error && err.message ? err.message : 'Không thể tải lịch chấm công tháng này.'
      )
      setCalendarData(null)
    } finally {
      setIsLoading(false)
    }
  }, [fetchCalendarData])

  const fetchMonthLogs = useCallback(
    async (targetPage: number) => {
      setIsLoadingLogs(true)
      setLogsError(null)
      try {
        const res = await fetchMyLogsPage({
          fromDate,
          toDate,
          page: targetPage,
          size: logsPageSize,
          sort: 'punchTimestamp,desc',
        })
        setLogs(res.content || [])
        setLogsTotalPages(res.totalPages || 1)
        setLogsTotalElements(res.totalElements || 0)
        setLogsPage(res.page ?? targetPage)
      } catch (err: unknown) {
        setLogsError(
          err instanceof Error && err.message
            ? err.message
            : 'Không thể tải danh sách lượt chấm công.'
        )
        setLogs([])
      } finally {
        setIsLoadingLogs(false)
      }
    },
    [fetchMyLogsPage, fromDate, toDate, logsPageSize]
  )

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchCalendar(currentMonth, currentYear)
    }, 0)
    return () => clearTimeout(timer)
  }, [currentMonth, currentYear, fetchCalendar])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchMonthLogs(0)
    }, 0)
    return () => clearTimeout(timer)
  }, [fetchMonthLogs])

  const handleRefreshAll = () => {
    void fetchCalendar(currentMonth, currentYear)
    void fetchMonthLogs(logsPage)
  }

  const handlePrevMonth = () => {
    if (currentMonth === 1) {
      setCurrentMonth(12)
      setCurrentYear((y) => y - 1)
    } else {
      setCurrentMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    if (currentMonth === 12) {
      setCurrentMonth(1)
      setCurrentYear((y) => y + 1)
    } else {
      setCurrentMonth((m) => m + 1)
    }
  }

  const handleCurrentMonth = () => {
    setCurrentMonth(today.getMonth() + 1)
    setCurrentYear(today.getFullYear())
  }

  const dayMap = useMemo(() => {
    const map = new Map<string, AttendanceCalendarDay>()
    for (const day of calendarData?.days ?? []) {
      map.set(day.workDate, day)
    }
    return map
  }, [calendarData])

  const calendarDays = useMemo<CalendarCell[]>(() => {
    const firstDay = new Date(currentYear, currentMonth - 1, 1)
    const lastDay = new Date(currentYear, currentMonth, 0)
    const totalDays = lastDay.getDate()
    const firstDayOfWeek = (firstDay.getDay() + 6) % 7

    const cells: CalendarCell[] = []

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({
        dateStr: `prev-${i}`,
        dayNum: 0,
        isCurrentMonth: false,
        isToday: false,
        isWeekend: false,
      })
    }

    const todayStr = formatLocalDateISO(today)

    for (let d = 1; d <= totalDays; d++) {
      const dateObj = new Date(currentYear, currentMonth - 1, d)
      const dateStr = formatLocalDateISO(dateObj)
      const dow = dateObj.getDay()
      cells.push({
        dateStr,
        dayNum: d,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
        isWeekend: dow === 0 || dow === 6,
        day: dayMap.get(dateStr),
      })
    }

    return cells
  }, [currentYear, currentMonth, dayMap, today])

  const handleSelectDay = async (dayItem?: AttendanceCalendarDay, dateStr?: string) => {
    const targetDate = dayItem?.workDate || dateStr
    if (!targetDate) return

    if (dayItem) {
      setSelectedDay(toDrawerRecord(dayItem))
    } else {
      setSelectedDay({
        date: targetDate,
        workDate: targetDate,
        dayStatus: 'REST_DAY',
        status: 'REST_DAY',
        checkInAt: null,
        checkOutAt: null,
        checkIn: null,
        checkOut: null,
      })
    }

    setIsDrawerOpen(true)
    setIsLoadingDayLogs(true)
    try {
      const res = await fetchMyLogsPage({
        fromDate: targetDate,
        toDate: targetDate,
        page: 0,
        size: 20,
        sort: 'punchTimestamp,asc',
      })
      setSelectedDayLogs(res.content || [])
    } catch {
      setSelectedDayLogs(logs.filter((l) => l.workDate === targetDate))
    } finally {
      setIsLoadingDayLogs(false)
    }
  }

  const handleExportCsv = () => {
    if (onExport) {
      onExport(currentMonth, currentYear)
      return
    }

    const exportRecords: PersonalAttendanceDayRecord[] = (calendarData?.days ?? []).map((d) => ({
      date: d.workDate,
      checkIn: formatShortTime(d.checkInAt) || null,
      checkOut: formatShortTime(d.checkOutAt) || null,
      status: d.dayStatus,
      lateMinutes: d.lateMinutes,
      overtimeMinutes: d.overtimeMinutes,
      holidayName: d.holidayName,
      leaveType: d.leaveType,
    }))

    exportPersonalCsv(currentMonth, currentYear, exportRecords, {
      fullName: user?.fullName || 'Nhân Viên',
      employeeCode: user?.employeeCode || 'NV-0000',
      department: user?.departmentName || user?.department || 'Chung',
    })
  }

  const summary = useMemo(() => {
    const days = calendarData?.days ?? []
    let workDays = 0
    let onTimeDays = 0
    let lateDays = 0
    let nonWorkDays = 0

    for (const d of days) {
      if (WORK_STATUS_SET.has(d.dayStatus)) {
        workDays += 1
      }
      if (d.dayStatus === 'ON_TIME') {
        onTimeDays += 1
      } else if (d.dayStatus === 'LATE') {
        lateDays += 1
      } else if (
        d.dayStatus === 'REST_DAY' ||
        d.dayStatus === 'HOLIDAY' ||
        d.dayStatus === 'ON_LEAVE'
      ) {
        nonWorkDays += 1
      }
    }
    return { workDays, onTimeDays, lateDays, nonWorkDays }
  }, [calendarData])

  const drawerPunchOptions: ExcusePunchOption[] = useMemo(() => {
    return selectedDayLogs.map((log) => ({
      logId: log.id,
      label: `${log.punchType === 'CHECK_IN' ? 'Vào ca' : 'Ra ca'} (${formatTime(log.punchTimestamp)})`,
      punchTime: formatTime(log.punchTimestamp),
      date: log.workDate,
      punchType: log.punchType,
    }))
  }, [selectedDayLogs])

  const handleOpenExcuseFromDrawer = (payloadOrDate: OpenExcuseFromDayPayload | string) => {
    if (typeof payloadOrDate === 'string') {
      setExcuseSeed({ excuseType: 'ADJUST_PUNCH' })
    } else {
      setExcuseSeed({
        excuseType: payloadOrDate.excuseType,
        punchType: payloadOrDate.punchType,
        attendanceLogId: payloadOrDate.attendanceLogId ?? undefined,
        currentPunchTime: payloadOrDate.currentPunchTime,
      })
    }
    setIsExcuseModalOpen(true)
  }

  const hasCalendarDays = (calendarData?.days?.length ?? 0) > 0

  return (
    <div data-testid="personal-attendance-calendar" className="space-y-6">
      <div className="card-surface p-5 sm:p-6 space-y-5">
        <PersonalCalendarToolbar
          currentMonth={currentMonth}
          currentYear={currentYear}
          viewMode={viewMode}
          isLoading={isLoading}
          summary={summary}
          onPrevMonth={handlePrevMonth}
          onNextMonth={handleNextMonth}
          onCurrentMonth={handleCurrentMonth}
          onChangeViewMode={setViewMode}
          onRefreshAll={handleRefreshAll}
          onExportCsv={handleExportCsv}
        />

        <PersonalCalendarGrid
          isLoading={isLoading}
          calendarError={calendarError}
          hasCalendarDays={hasCalendarDays}
          currentMonth={currentMonth}
          currentYear={currentYear}
          viewMode={viewMode}
          calendarDays={calendarDays}
          selectedDateStr={selectedDay?.workDate || selectedDay?.date}
          onRefreshAll={handleRefreshAll}
          onSelectDay={(dayItem, dateStr) => void handleSelectDay(dayItem, dateStr)}
        />
      </div>

      <PersonalAttendanceLogsTable
        currentMonth={currentMonth}
        currentYear={currentYear}
        fromDate={fromDate}
        toDate={toDate}
        logs={logs}
        logsPage={logsPage}
        logsPageSize={logsPageSize}
        logsTotalElements={logsTotalElements}
        logsTotalPages={logsTotalPages}
        isLoadingLogs={isLoadingLogs}
        logsError={logsError}
        onFetchMonthLogs={(nextPage) => void fetchMonthLogs(nextPage)}
      />

      <AttendanceDayDetailDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        record={selectedDay}
        dayLogs={selectedDayLogs}
        isLoadingLogs={isLoadingDayLogs}
        onOpenExcuseModal={handleOpenExcuseFromDrawer}
      />

      <SubmitExcuseModal
        isOpen={isExcuseModalOpen}
        onClose={() => setIsExcuseModalOpen(false)}
        defaultExcuseType={excuseSeed.excuseType}
        defaultPunchType={excuseSeed.punchType}
        attendanceLogId={excuseSeed.attendanceLogId ?? drawerPunchOptions[0]?.logId}
        punchOptions={drawerPunchOptions}
        attendanceDate={selectedDay?.workDate || selectedDay?.date}
        currentPunchTime={excuseSeed.currentPunchTime ?? drawerPunchOptions[0]?.punchTime}
        onSubmitExcuse={submitExcuseRequest}
        onSuccess={handleRefreshAll}
      />
    </div>
  )
}
