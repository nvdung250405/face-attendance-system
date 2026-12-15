import React, { useMemo } from 'react'
import { CheckCircle2, RefreshCw, RotateCcw, Search, UserCheck } from 'lucide-react'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  EntityCell,
  FilterToolbar,
  Input,
  SearchableCombobox,
  type DataTableColumn,
  type SearchableComboboxOption,
} from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import { getConsentPurposeLabel } from '@/constants/domainLabels'
import type { DpoConsentAuditItem } from '@/types'

interface DpoConsentsTableProps {
  dpoConsents: DpoConsentAuditItem[]
  isConsentsLoading: boolean
  filterUserId?: string
  onChangeFilterUserId?: (val: string) => void
  userOptions?: SearchableComboboxOption[]
  filterConsentVersion?: string
  onChangeFilterConsentVersion?: (val: string) => void
  onFilterSubmit?: (e: React.FormEvent) => void
  onResetFilter?: () => void
  page?: number
  pageSize?: number
  totalElements?: number
  totalPages?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onRefresh?: () => void
}

export const DpoConsentsTable: React.FC<DpoConsentsTableProps> = ({
  dpoConsents,
  isConsentsLoading,
  filterUserId = '',
  onChangeFilterUserId,
  userOptions = [],
  filterConsentVersion = '',
  onChangeFilterConsentVersion,
  onFilterSubmit,
  onResetFilter,
  page = 0,
  pageSize = 20,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}) => {
  const effectiveTotal = totalElements ?? dpoConsents.length
  const effectiveTotalPages = totalPages ?? Math.max(1, Math.ceil(effectiveTotal / pageSize))

  const columns = useMemo<DataTableColumn<DpoConsentAuditItem>[]>(
    () => [
      {
        key: 'employee',
        header: 'Nhân sự',
        render: (item) => {
          const clientIp = item.clientIp ?? item.ipAddress
          const secondary = [item.employeeCode, clientIp].filter(Boolean).join(' • ')
          return <EntityCell primary={item.fullName} secondary={secondary} />
        },
      },
      {
        key: 'purpose',
        header: 'Mục đích',
        cellClassName: 'whitespace-nowrap',
        render: (item) => {
          const isReEnroll = item.sessionPurpose === 'RE_ENROLL'
          return (
            <Badge
              variant={isReEnroll ? 'warning' : 'info'}
              icon={
                isReEnroll ? (
                  <RefreshCw className="w-3 h-3 shrink-0" />
                ) : (
                  <UserCheck className="w-3 h-3 shrink-0" />
                )
              }
            >
              {getConsentPurposeLabel(item.sessionPurpose)}
            </Badge>
          )
        },
      },
      {
        key: 'consentVersion',
        header: 'Phiên bản điều khoản',
        cellClassName: 'font-mono text-xs text-text-secondary',
        render: (item) => item.consentVersion,
      },
      {
        key: 'signedAt',
        header: 'Thời điểm đồng thuận',
        cellClassName: 'text-xs text-text-secondary whitespace-nowrap font-mono',
        render: (item) => formatDateTime(item.consentSignedAt || item.agreedAt),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        cellClassName: 'whitespace-nowrap',
        render: () => (
          <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3 shrink-0" />}>
            Đã đồng thuận
          </Badge>
        ),
      },
    ],
    []
  )

  return (
    <div className="space-y-4">
      {onFilterSubmit && (
        <form onSubmit={onFilterSubmit} data-testid="dpo-consents-filter-form">
          <FilterToolbar className="items-end">
            <div className="w-full sm:w-56">
              <label
                htmlFor="consents-filter-user-id"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Nhân sự
              </label>
              <SearchableCombobox
                id="consents-filter-user-id"
                data-testid="consents-filter-user-id-combobox"
                size="sm"
                value={filterUserId}
                onChange={(val) => onChangeFilterUserId?.(val)}
                options={userOptions}
                placeholder="Chọn nhân sự..."
                emptyText="Không tìm thấy nhân sự phù hợp"
                aria-label="Nhân sự"
              />
            </div>

            <div className="w-full sm:w-48">
              <label
                htmlFor="consents-filter-version"
                className="block text-xs font-semibold text-slate-600 mb-1"
              >
                Phiên bản điều khoản
              </label>
              <Input
                type="text"
                inputSize="sm"
                id="consents-filter-version"
                data-testid="consents-filter-version-input"
                placeholder="VD: v1.0-2026"
                value={filterConsentVersion}
                maxLength={50}
                onChange={(e) => onChangeFilterConsentVersion?.(e.target.value)}
                className="h-9 px-3 text-xs border-slate-200 text-slate-800 shadow-2xs"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                data-testid="consents-search-btn"
                leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
                className="w-auto h-9"
              >
                Tìm kiếm
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="consents-reset-btn"
                onClick={onResetFilter}
                leftIcon={<RotateCcw className="w-3.5 h-3.5 shrink-0" />}
                className="w-auto h-9"
              >
                Đặt lại
              </Button>
            </div>
          </FilterToolbar>
        </form>
      )}

      <DataTable
        columns={columns}
        data={dpoConsents}
        rowKey={(item) => item.id}
        rowTestId={(item) => `dpo-consent-row-${item.id}`}
        tableTestId="dpo-consents-table"
        isLoading={isConsentsLoading}
        skeletonRows={5}
        loadingLabel="Đang nạp hồ sơ cam kết..."
        headerSlot={
          <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
            <h2 className="text-sm font-bold text-slate-900">
              Danh sách ký cam kết đồng thuận
            </h2>
            <p className="text-xs text-slate-500">
              Lưu trữ bằng chứng đồng thuận theo quy định tại Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP
            </p>
          </div>
        }
        emptyState={
          <EmptyState
            dataTestId="dpo-consents-empty-state"
            title="Chưa có dữ liệu cam kết điện tử nào"
            description="Hồ sơ đồng thuận của nhân sự sẽ hiển thị tại đây."
            action={
              <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
                Tải lại dữ liệu
              </Button>
            }
          />
        }
        pagination={{
          page,
          pageSize,
          totalElements: effectiveTotal,
          totalPages: effectiveTotalPages,
          onPageChange: onPageChange ?? (() => {}),
          onPageSizeChange,
          pageSizeOptions: [10, 20, 50, 100],
          itemLabel: 'hồ sơ',
        }}
      />
    </div>
  )
}
