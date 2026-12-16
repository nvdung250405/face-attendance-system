/**
 * LiveAttendanceTable: Bảng dữ liệu chấm công trực tiếp thời gian thực [UI-02, UI-03].
 */

import React, { useState, useMemo } from 'react'
import {
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  Input,
  SearchableCombobox,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import { AttendanceStatusBadge } from '@/components/attendance'
import {
  getAttendanceStatusLabel,
  getCaptureSourceLabel,
  getPunchTypeLabel,
} from '@/constants/domainLabels'
import { formatTime } from '@/utils/date'
import { useDebounce } from '@/hooks'
import {
  ScanFace,
  Lock,
  Search,
  CalendarCheck,
  UserCheck,
  RotateCcw,
  X,
  Edit3,
  FileCheck2,
} from 'lucide-react'
import type { AttendanceRecord } from '@/types'

export interface LiveAttendanceTableProps {
  title?: string
  records: AttendanceRecord[]
  isLoading?: boolean
  isConnected?: boolean
  highlightedRecordId?: number | null
  showFilters?: boolean
  onRowClick?: (record: AttendanceRecord) => void
  onEditRecord?: (record: AttendanceRecord) => void
  selectedRecordIds?: number[]
  onToggleSelectRecord?: (recordId: number) => void
  onToggleSelectAll?: () => void
  /** @deprecated Telemetry columns moved to AttendanceDetailModal per UI-02/UI-03 */
  showTelemetryColumns?: boolean
}

export { AttendanceStatusBadge } from '@/components/attendance'

const resolveRecordId = (record: AttendanceRecord): number => record.id ?? record.recordId ?? 0

function renderCaptureSource(source?: string) {
  if (
    source === 'KIOSK_FACE' ||
    source === 'VERIFICATION_FACE' ||
    source === 'FACE_MATCH' ||
    source === 'ARCFACE_512D'
  ) {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
        <ScanFace size={15} className="text-indigo-600 shrink-0" />
        <span>{getCaptureSourceLabel('KIOSK_FACE')}</span>
      </span>
    )
  }
  if (source === 'HR_MANUAL' || source === 'MANUAL_HR' || source === 'HR_OVERRIDE') {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
        <UserCheck size={15} className="text-blue-600 shrink-0" />
        <span>{getCaptureSourceLabel('HR_MANUAL')}</span>
      </span>
    )
  }
  if (source === 'EXCUSE_APPROVED') {
    return (
      <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
        <FileCheck2 size={15} className="text-emerald-600 shrink-0" />
        <span>{getCaptureSourceLabel('EXCUSE_APPROVED')}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
      <Lock size={15} className="text-amber-600 shrink-0" />
      <span>{getCaptureSourceLabel('KIOSK_PIN')}</span>
    </span>
  )
}

export const LiveAttendanceTable: React.FC<LiveAttendanceTableProps> = ({
  title = 'Sự kiện chấm công trực tiếp',
  records,
  isLoading = false,
  highlightedRecordId = null,
  showFilters = true,
  onRowClick,
  onEditRecord,
  selectedRecordIds,
  onToggleSelectRecord,
  onToggleSelectAll,
}) => {
  const [filterKeyword, setFilterKeyword] = useState('')
  const debouncedKeyword = useDebounce(filterKeyword, 350)
  const [filterDepartment, setFilterDepartment] = useState('')
  const [filterStatus, setFilterStatus] = useState('')

  const isCrudMode = Boolean(onToggleSelectRecord || onEditRecord)

  const departments = useMemo(() => {
    return Array.from(
      new Set(records.map((r) => r.departmentName ?? r.department).filter(Boolean) as string[])
    )
  }, [records])

  const filteredRecords = useMemo(() => {
    const q = debouncedKeyword.toLowerCase().trim()
    return records.filter((rec) => {
      if (q) {
        const matchCode = (rec.employeeCode || '').toLowerCase().includes(q)
        const matchName = (rec.fullName || '').toLowerCase().includes(q)
        if (!matchCode && !matchName) return false
      }
      const dept = rec.departmentName ?? rec.department ?? ''
      if (filterDepartment && dept !== filterDepartment) {
        return false
      }
      if (filterStatus && rec.status !== filterStatus) {
        return false
      }
      return true
    })
  }, [records, debouncedKeyword, filterDepartment, filterStatus])

  const displayRows = useMemo(() => filteredRecords.slice(0, 100), [filteredRecords])
  const isFiltering = Boolean(filterKeyword || filterDepartment || filterStatus)

  const columns = useMemo<DataTableColumn<AttendanceRecord>[]>(() => {
    const baseTimeCol: DataTableColumn<AttendanceRecord> = {
      key: 'punchTimestamp',
      header: 'Giờ chấm',
      headerClassName: `sticky ${
        onToggleSelectRecord ? 'left-11' : 'left-0'
      } z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]`,
      cellClassName: `font-mono font-bold text-xs text-slate-900 whitespace-nowrap sticky ${
        onToggleSelectRecord ? 'left-11' : 'left-0'
      } z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]`,
      render: (record) => formatTime(record.punchTimestamp),
    }

    const entityCol: DataTableColumn<AttendanceRecord> = {
      key: 'employee',
      header: 'Nhân sự',
      cellClassName: 'whitespace-nowrap',
      render: (record) => (
        <EntityCell
          primary={record.fullName || '—'}
          secondary={record.employeeCode || `#${record.userId}`}
          onClick={onRowClick ? () => onRowClick(record) : undefined}
          ariaLabel={`Xem chi tiết chấm công của ${record.fullName || record.employeeCode || record.userId}`}
        />
      ),
    }

    const departmentCol: DataTableColumn<AttendanceRecord> = {
      key: 'department',
      header: 'Phòng ban',
      cellClassName: 'text-xs text-slate-600 whitespace-nowrap',
      render: (record) => {
        const departmentLabel = record.departmentName ?? record.department ?? '—'
        return (
          <span className="truncate max-w-52 block" title={departmentLabel}>
            {departmentLabel}
          </span>
        )
      },
    }

    const punchTypeCol: DataTableColumn<AttendanceRecord> = {
      key: 'punchType',
      header: 'Loại lượt',
      cellClassName: 'text-xs whitespace-nowrap',
      render: (record) => (
        <span
          className={`inline-block px-2.5 py-0.5 rounded-full text-2xs font-semibold border shrink-0 ${
            record.punchType === 'CHECK_IN'
              ? 'bg-indigo-50 text-indigo-700 border-indigo-200/70'
              : 'bg-slate-100 text-slate-700 border-slate-200'
          }`}
        >
          {getPunchTypeLabel(record.punchType)}
        </span>
      ),
    }

    const captureSourceCol: DataTableColumn<AttendanceRecord> = {
      key: 'captureSource',
      header: 'Phương thức',
      cellClassName: 'text-xs whitespace-nowrap',
      render: (record) => renderCaptureSource(record.captureSource ?? record.verificationMethod),
    }

    const statusCol: DataTableColumn<AttendanceRecord> = {
      key: 'status',
      header: 'Trạng thái',
      cellClassName: 'whitespace-nowrap',
      render: (record) => (
        <AttendanceStatusBadge status={record.status} lateMinutes={record.lateMinutes} />
      ),
    }

    const kioskCol: DataTableColumn<AttendanceRecord> = {
      key: 'kioskId',
      header: 'Trạm chấm công',
      cellClassName: 'font-mono text-xs text-slate-500 whitespace-nowrap',
      render: (record) => (
        <span className="truncate max-w-52 block" title={record.kioskId || '—'}>
          {record.kioskId || '—'}
        </span>
      ),
    }

    if (isCrudMode) {
      // UI-03: ["Giờ chấm", "Nhân sự", "Loại lượt", "Phương thức", "Trạng thái", "Trạm chấm công"] + Thao tác
      return [baseTimeCol, entityCol, punchTypeCol, captureSourceCol, statusCol, kioskCol]
    }

    // UI-02: ["Giờ chấm", "Nhân sự", "Phòng ban", "Loại lượt", "Trạng thái", "Trạm chấm công"]
    return [baseTimeCol, entityCol, departmentCol, punchTypeCol, statusCol, kioskCol]
  }, [isCrudMode, onRowClick, onToggleSelectRecord])

  const headerSlot = (
    <div className="px-6 py-4.5 border-b border-slate-200/80 bg-linear-to-r from-slate-50/90 via-white to-slate-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-base font-bold text-slate-900 tracking-tight">{title}</h2>
        <span className="text-xs text-slate-500 font-medium">
          {isFiltering
            ? `(${filteredRecords.length} / ${records.length} sự kiện)`
            : `(${records.length} sự kiện gần nhất)`}
        </span>
      </div>

      {showFilters && (
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-48 sm:w-60 focus-within:w-68 transition-all">
            <Input
              type="text"
              inputSize="sm"
              data-testid="live-search-input"
              aria-label="Tìm kiếm lượt điểm danh"
              placeholder="Tìm theo Mã NV, Họ tên..."
              maxLength={100}
              value={filterKeyword}
              onChange={(e) => setFilterKeyword(e.target.value)}
              leftIcon={<Search size={14} className="shrink-0" />}
              rightIcon={
                filterKeyword ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setFilterKeyword('')}
                    aria-label="Xóa từ khóa tìm kiếm"
                    className="h-5 w-5 p-0 text-slate-600 hover:text-slate-800 rounded-sm"
                  >
                    <X size={13} className="shrink-0" />
                  </Button>
                ) : undefined
              }
              className="text-xs text-slate-800 placeholder:text-slate-500"
            />
          </div>

          {departments.length > 0 && (
            <div className="w-full sm:w-auto min-w-[160px]">
              <SearchableCombobox
                data-testid="live-filter-department"
                aria-label="Lọc theo phòng ban"
                size="sm"
                searchable={false}
                clearable={false}
                value={filterDepartment}
                onChange={setFilterDepartment}
                options={[
                  { value: '', label: 'Tất cả phòng ban' },
                  ...departments.map((dept) => ({ value: dept, label: dept })),
                ]}
              />
            </div>
          )}

          <div className="w-full sm:w-auto min-w-[160px]">
            <SearchableCombobox
              data-testid="live-filter-status"
              aria-label="Lọc theo trạng thái điểm danh"
              size="sm"
              searchable={false}
              clearable={false}
              value={filterStatus}
              onChange={setFilterStatus}
              options={[
                { value: '', label: 'Tất cả trạng thái' },
                { value: 'ON_TIME', label: getAttendanceStatusLabel('ON_TIME') },
                { value: 'LATE', label: getAttendanceStatusLabel('LATE') },
                { value: 'EARLY_LEAVE', label: getAttendanceStatusLabel('EARLY_LEAVE') },
                { value: 'OVERTIME', label: getAttendanceStatusLabel('OVERTIME') },
                { value: 'INCOMPLETE', label: getAttendanceStatusLabel('INCOMPLETE') },
                { value: 'ANOMALOUS', label: getAttendanceStatusLabel('ANOMALOUS') },
              ]}
            />
          </div>

          {(filterKeyword || filterDepartment || filterStatus) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="live-clear-filters-btn"
              onClick={() => {
                setFilterKeyword('')
                setFilterDepartment('')
                setFilterStatus('')
              }}
              title="Đặt lại tất cả bộ lọc"
              className="h-9 gap-1 text-indigo-600 hover:text-indigo-800 border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/70 shrink-0"
            >
              <RotateCcw size={12} className="shrink-0" />
              <span>Đặt lại</span>
            </Button>
          )}
        </div>
      )}
    </div>
  )

  return (
    <DataTable<AttendanceRecord>
      columns={columns}
      data={displayRows}
      rowKey={(record) => resolveRecordId(record)}
      rowTestId={(record) => `attendance-row-${resolveRecordId(record)}`}
      rowClassName={(record) => {
        const recId = resolveRecordId(record)
        const isHighlighted = highlightedRecordId === recId
        const isSelected = selectedRecordIds?.includes(recId)
        return isHighlighted
          ? 'bg-emerald-50/90 ring-2 ring-emerald-400 ring-inset animate-pulse'
          : isSelected
            ? 'bg-indigo-50/50'
            : 'hover:bg-indigo-50/25'
      }}
      isLoading={isLoading && records.length === 0}
      skeletonRows={6}
      loadingLabel="Đang nạp dữ liệu chấm công..."
      emptyState={
        <EmptyState
          icon={<CalendarCheck size={24} strokeWidth={1.5} className="shrink-0" />}
          title="Chưa có lượt điểm danh nào phù hợp"
          description="Dữ liệu sẽ xuất hiện tự động ngay khi có nhân viên chấm công tại trạm."
        />
      }
      onRowClick={onRowClick}
      selectable={
        onToggleSelectRecord
          ? {
              selectedIds: selectedRecordIds ?? [],
              onToggleRow: (id) => onToggleSelectRecord(Number(id)),
              onToggleAll: () => onToggleSelectAll?.(),
              getRowLabel: (record) =>
                record.fullName || record.employeeCode || String(resolveRecordId(record)),
              selectAllTestId: 'select-all-attendance-checkbox',
              rowCheckboxTestId: (record) =>
                `select-record-checkbox-${resolveRecordId(record)}`,
            }
          : undefined
      }
      renderRowActions={
        onEditRecord
          ? (record) => {
              const recId = resolveRecordId(record)
              return (
                <TableRowActions
                  primaryActions={[
                    {
                      key: 'edit',
                      label: 'Sửa',
                      kind: 'button',
                      icon: <Edit3 size={13} className="shrink-0" />,
                      onClick: () => onEditRecord(record),
                      dataTestId: `adjust-record-btn-${recId}`,
                      ariaLabel: `Điều chỉnh bản ghi điểm danh của ${
                        record.fullName || record.employeeCode || recId
                      }`,
                      title: 'Điều chỉnh giờ công / trạng thái',
                    },
                  ]}
                />
              )
            }
          : undefined
      }
      headerSlot={headerSlot}
      tableTestId="live-attendance-table"
      containerTestId="live-attendance-card"
      maxHeightClassName="max-h-140 overflow-y-auto"
    />
  )
}
