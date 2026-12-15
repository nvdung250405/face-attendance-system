import React from 'react'
import { RefreshCw, RotateCcw, Search, UserCheck } from 'lucide-react'
import {
  Badge,
  Button,
  EmptyState,
  Input,
  PaginationBar,
  SearchableCombobox,
  TableSkeleton,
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

  return (
    <div className="space-y-4">
      {onFilterSubmit && (
        <form
          onSubmit={onFilterSubmit}
          data-testid="dpo-consents-filter-form"
          className="card-surface p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label
              htmlFor="consents-filter-user-id"
              className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
            >
              Nhân viên
            </label>
            <SearchableCombobox
              id="consents-filter-user-id"
              data-testid="consents-filter-user-id-combobox"
              size="sm"
              value={filterUserId}
              onChange={(val) => onChangeFilterUserId?.(val)}
              options={userOptions}
              placeholder="Chọn nhân viên..."
              emptyText="Không tìm thấy nhân viên phù hợp"
              aria-label="Nhân viên"
            />
          </div>

          <div>
            <label
              htmlFor="consents-filter-version"
              className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1"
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
              className="px-3 py-1.5 text-xs border-slate-200 text-slate-800 shadow-2xs"
            />
          </div>

          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              data-testid="consents-search-btn"
              leftIcon={<Search className="w-3.5 h-3.5 shrink-0" />}
              className="flex-1 h-9"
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
              className="h-9"
            >
              Đặt lại
            </Button>
          </div>
        </form>
      )}

      <div className="card-surface overflow-hidden">
      <div className="px-6 py-4 border-b border-border-subtle bg-slate-50/70">
        <h2 className="text-sm font-bold text-slate-900">
          Danh sách ký cam kết đồng thuận
        </h2>
        <p className="text-xs text-slate-500">
          Lưu trữ bằng chứng đồng thuận theo quy định tại Luật Bảo vệ Dữ liệu Cá nhân số 91/2025/QH15 &amp; Nghị định 356/2025/NĐ-CP
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="dpo-consents-table">
          <thead>
            <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <th
                scope="col"
                className="py-3 px-4 sticky left-0 z-20 bg-slate-50/95 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)]"
              >
                Mã NV
              </th>
              <th scope="col" className="py-3 px-4">
                Họ và tên
              </th>
              <th scope="col" className="py-3 px-4">
                Mục đích phiên
              </th>
              <th scope="col" className="py-3 px-4">
                Phiên bản điều khoản
              </th>
              <th scope="col" className="py-3 px-4">
                Thời điểm ký điện tử
              </th>
              <th scope="col" className="py-3 px-4">
                Địa chỉ IP ký
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isConsentsLoading ? (
              <TableSkeleton columns={6} rows={5} ariaLabel="Đang nạp hồ sơ cam kết..." />
            ) : dpoConsents.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6">
                  <EmptyState
                    dataTestId="dpo-consents-empty-state"
                    title="Chưa có dữ liệu cam kết điện tử nào"
                    description="Hồ sơ đồng thuận của nhân viên sẽ hiển thị tại đây."
                    action={
                      <Button type="button" variant="outline" size="sm" onClick={onRefresh}>
                        Tải lại dữ liệu
                      </Button>
                    }
                  />
                </td>
              </tr>
            ) : (
              dpoConsents.map((item) => {
                const signedAt = item.consentSignedAt || item.agreedAt
                const clientIp = item.clientIp ?? item.ipAddress ?? '—'
                const isReEnroll = item.sessionPurpose === 'RE_ENROLL'

                return (
                  <tr
                    key={item.id}
                    data-testid={`dpo-consent-row-${item.id}`}
                    className="hover:bg-slate-50/80 group transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-xs text-text-primary sticky left-0 z-10 bg-white group-hover:bg-slate-50 shadow-[4px_0_8px_-2px_rgba(0,0,0,0.04)] whitespace-nowrap">
                      {item.employeeCode}
                    </td>
                    <td className="py-3 px-4 font-semibold text-xs text-text-primary">
                      <span className="truncate max-w-[200px] block" title={item.fullName}>
                        {item.fullName}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <Badge variant={isReEnroll ? 'warning' : 'info'} className="gap-1">
                        {isReEnroll ? (
                          <RefreshCw className="w-3 h-3 shrink-0" />
                        ) : (
                          <UserCheck className="w-3 h-3 shrink-0" />
                        )}
                        <span>{getConsentPurposeLabel(item.sessionPurpose)}</span>
                      </Badge>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-text-secondary">
                      {item.consentVersion}
                    </td>
                    <td className="py-3 px-4 text-xs text-text-secondary whitespace-nowrap font-mono">
                      {formatDateTime(signedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-text-muted">{clientIp}</td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        page={page}
        pageSize={pageSize}
        totalElements={effectiveTotal}
        totalPages={effectiveTotalPages}
        onPageChange={onPageChange ?? (() => {})}
        onPageSizeChange={onPageSizeChange}
        pageSizeOptions={[10, 20, 50, 100]}
        itemLabel="hồ sơ"
      />
      </div>
    </div>
  )
}
