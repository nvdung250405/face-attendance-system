import React from 'react'
import { Checkbox } from './checkbox'
import { PaginationBar, type PaginationBarProps } from './pagination-bar'
import { TableSkeleton } from './table-skeleton'
import { cn } from '@/utils/cn'

export interface DataTableColumn<T> {
  key: string
  header: React.ReactNode
  render: (row: T, index: number) => React.ReactNode
  headerClassName?: string
  cellClassName?: string
  align?: 'left' | 'center' | 'right'
}

export interface DataTableSelectableConfig<T> {
  selectedIds: Array<string | number>
  onToggleRow: (id: string | number) => void
  onToggleAll: () => void
  getRowLabel?: (row: T) => string
  selectAllTestId?: string
  rowCheckboxTestId?: (row: T) => string
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  data: T[]
  rowKey: (row: T) => string | number
  rowTestId?: (row: T) => string
  rowClassName?: (row: T) => string
  isLoading?: boolean
  skeletonRows?: number
  loadingLabel?: string
  emptyState: React.ReactNode
  onRowClick?: (row: T) => void
  selectable?: DataTableSelectableConfig<T>
  renderRowActions?: (row: T) => React.ReactNode
  actionsColumnLabel?: string
  pagination?: PaginationBarProps
  headerSlot?: React.ReactNode
  tableTestId?: string
  containerTestId?: string
  maxHeightClassName?: string
}

const ALIGN_CLASS: Record<'left' | 'center' | 'right', string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
}

export function DataTable<T>({
  columns,
  data,
  rowKey,
  rowTestId,
  rowClassName,
  isLoading = false,
  skeletonRows = 5,
  loadingLabel = 'Đang tải dữ liệu...',
  emptyState,
  onRowClick,
  selectable,
  renderRowActions,
  actionsColumnLabel = 'Thao tác',
  pagination,
  headerSlot,
  tableTestId,
  containerTestId,
  maxHeightClassName,
}: DataTableProps<T>) {
  const totalColumns =
    columns.length + (selectable ? 1 : 0) + (renderRowActions ? 1 : 0)

  const allSelected =
    Boolean(selectable) &&
    data.length > 0 &&
    data.every((row) => selectable!.selectedIds.includes(rowKey(row)))

  const someSelected =
    Boolean(selectable) &&
    data.length > 0 &&
    !allSelected &&
    data.some((row) => selectable!.selectedIds.includes(rowKey(row)))

  return (
    <div
      data-testid={containerTestId}
      className="card-surface overflow-hidden"
    >
      {headerSlot}
      <div className={cn('overflow-x-auto', maxHeightClassName)}>
        <table data-testid={tableTestId} className="w-full text-left border-collapse">
          <thead className="bg-slate-50 border-b border-border-subtle text-2xs font-bold text-slate-500 uppercase tracking-wider">
            <tr>
              {selectable && (
                <th scope="col" className="w-11 px-4 py-3 text-center">
                  <div className="flex items-center justify-center">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={selectable.onToggleAll}
                      aria-label="Chọn tất cả dòng trên trang"
                      data-testid={selectable.selectAllTestId ?? 'data-table-select-all'}
                    />
                  </div>
                </th>
              )}
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'px-4 py-3 whitespace-nowrap',
                    ALIGN_CLASS[col.align ?? 'left'],
                    col.headerClassName
                  )}
                >
                  {col.header}
                </th>
              ))}
              {renderRowActions && (
                <th
                  scope="col"
                  className="px-4 py-3 whitespace-nowrap text-right md:sticky md:right-0 md:border-l md:border-border-subtle bg-slate-50 z-10"
                >
                  {actionsColumnLabel}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isLoading ? (
              <TableSkeleton
                columns={totalColumns}
                rows={skeletonRows}
                hasActionColumn={Boolean(renderRowActions)}
                ariaLabel={loadingLabel}
              />
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={totalColumns} className="p-0">
                  {emptyState}
                </td>
              </tr>
            ) : (
              data.map((row, idx) => {
                const key = rowKey(row)
                const isSelected = Boolean(selectable?.selectedIds.includes(key))
                const rowLabel = selectable?.getRowLabel?.(row) ?? String(key)

                return (
                  <tr
                    key={key}
                    data-testid={rowTestId?.(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'group transition-colors',
                      onRowClick && 'cursor-pointer hover:bg-slate-50',
                      !onRowClick && 'hover:bg-slate-50/70',
                      isSelected && 'bg-brand-light/40',
                      rowClassName?.(row)
                    )}
                  >
                    {selectable && (
                      <td
                        className="w-11 px-4 py-3 text-center align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center">
                          <Checkbox
                            checked={isSelected}
                            onChange={() => selectable.onToggleRow(key)}
                            aria-label={`Chọn ${rowLabel}`}
                            data-testid={
                              selectable.rowCheckboxTestId?.(row) ?? `data-table-select-${key}`
                            }
                          />
                        </div>
                      </td>
                    )}
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={cn(
                          'px-4 py-3 text-xs text-slate-700 align-middle',
                          ALIGN_CLASS[col.align ?? 'left'],
                          col.cellClassName
                        )}
                      >
                        {col.render(row, idx)}
                      </td>
                    ))}
                    {renderRowActions && (
                      <td
                        className={cn(
                          'px-4 py-3 text-right align-middle md:sticky md:right-0 md:border-l md:border-border-subtle z-10',
                          isSelected ? 'bg-brand-light/40' : 'bg-white group-hover:bg-slate-50'
                        )}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {renderRowActions(row)}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      {pagination && <PaginationBar {...pagination} />}
    </div>
  )
}
