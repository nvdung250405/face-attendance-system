/**
 * HolidayTable: Bảng danh sách Ngày nghỉ lễ toàn công ty / theo Cơ sở [UI-08, FR-12].
 */

import React, { useMemo, useState } from 'react'
import { Calendar, CheckCircle2, Edit2, Trash2, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  TableRowActions,
  type DataTableColumn,
} from '@/components/ui'
import type { Holiday, SiteItem } from '@/types'

export interface HolidayTableProps {
  holidays: Holiday[]
  sitesMap: Map<number, SiteItem>
  isLoading: boolean
  deletingId?: number | null
  onEdit: (holiday: Holiday) => void
  onDelete: (holiday: Holiday) => void
  onCreateNew?: () => void
}

export const HolidayTable: React.FC<HolidayTableProps> = ({
  holidays,
  sitesMap,
  isLoading,
  deletingId,
  onEdit,
  onDelete,
  onCreateNew,
}) => {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)

  const totalElements = holidays.length
  const totalPages = Math.max(1, Math.ceil(totalElements / Math.max(1, pageSize)))
  const activePage = Math.min(Math.max(0, page), totalPages - 1)

  const displayedHolidays = useMemo(() => {
    const start = activePage * pageSize
    return holidays.slice(start, start + pageSize)
  }, [holidays, activePage, pageSize])

  const columns = useMemo<DataTableColumn<Holiday>[]>(
    () => [
      {
        key: 'holidayDate',
        header: 'Ngày lễ',
        render: (holiday) => (
          <span className="font-mono font-bold text-xs text-indigo-700 whitespace-nowrap">
            {holiday.holidayDate}
          </span>
        ),
      },
      {
        key: 'name',
        header: 'Tên ngày lễ',
        render: (holiday) => (
          <span className="text-xs font-semibold text-slate-900">{holiday.name}</span>
        ),
      },
      {
        key: 'scope',
        header: 'Phạm vi áp dụng',
        render: (holiday) => {
          const site = holiday.siteId != null ? sitesMap.get(holiday.siteId) : undefined
          return holiday.siteId == null ? (
            <Badge variant="info" className="text-2xs">
              Toàn công ty
            </Badge>
          ) : (
            <Badge variant="neutral" className="text-2xs">
              {site ? `${site.siteName} (${site.siteCode})` : `Cơ sở #${holiday.siteId}`}
            </Badge>
          )
        },
      },
      {
        key: 'status',
        header: 'Trạng thái',
        render: (holiday) => (
          <Badge
            variant={holiday.isActive ? 'success' : 'neutral'}
            icon={
              holiday.isActive ? (
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              ) : (
                <XCircle className="w-3 h-3" aria-hidden="true" />
              )
            }
          >
            {holiday.isActive ? 'Đang áp dụng' : 'Ngưng áp dụng'}
          </Badge>
        ),
      },
    ],
    [sitesMap]
  )

  return (
    <DataTable
      containerTestId="holiday-table-container"
      tableTestId="holiday-table"
      columns={columns}
      data={displayedHolidays}
      rowKey={(holiday) => holiday.id}
      rowTestId={(holiday) => `holiday-row-${holiday.id}`}
      isLoading={isLoading}
      loadingLabel="Đang tải ngày nghỉ lễ..."
      emptyState={
        <EmptyState
          icon={<Calendar className="w-6 h-6" />}
          title="Chưa có ngày nghỉ lễ nào"
          description="Thiết lập ngày nghỉ lễ theo năm hoặc theo từng cơ sở để tính công chính xác."
          action={
            onCreateNew ? (
              <Button type="button" variant="primary" size="sm" onClick={onCreateNew}>
                Thêm ngày lễ
              </Button>
            ) : undefined
          }
        />
      }
      renderRowActions={(holiday) => {
        const isDeleting = deletingId === holiday.id
        return (
          <TableRowActions
            primaryActions={[
              {
                key: 'edit',
                kind: 'icon',
                label: 'Sửa',
                title: 'Chỉnh sửa ngày lễ',
                ariaLabel: 'Chỉnh sửa ngày lễ',
                icon: <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />,
                disabled: isDeleting,
                dataTestId: `edit-holiday-btn-${holiday.id}`,
                onClick: () => onEdit(holiday),
              },
              {
                key: 'delete',
                kind: 'icon',
                label: 'Xóa',
                title: 'Xóa ngày lễ',
                ariaLabel: 'Xóa ngày lễ',
                tone: 'danger',
                icon: <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />,
                disabled: isDeleting,
                dataTestId: `delete-holiday-btn-${holiday.id}`,
                onClick: () => onDelete(holiday),
              },
            ]}
          />
        )
      }}
      pagination={
        !isLoading && totalElements > 0
          ? {
              page: activePage,
              pageSize,
              totalElements,
              totalPages,
              onPageChange: setPage,
              onPageSizeChange: (size) => {
                setPageSize(size)
                setPage(0)
              },
              pageSizeOptions: [10, 20, 50],
              itemLabel: 'ngày lễ',
            }
          : undefined
      }
    />
  )
}
