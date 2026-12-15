/**
 * DlqConflictTable: Bảng danh sách xung đột đồng bộ ngoại tuyến (DLQ) [UI-10, FR-04].
 * Thực thi ADR-0007 No Self-Approval (conflict.userId === currentUser.id).
 */

import React from 'react'
import { AlertTriangle, CheckCircle2, Clock, Eye, ScanFace, Lock, ShieldAlert, XCircle } from 'lucide-react'
import { Badge, Button, EmptyState, PaginationBar, TableSkeleton } from '@/components/ui'
import {
  getCaptureSourceLabel,
  getConflictStatusLabel,
  getConflictStatusMeta,
  getDlqFailureCodeLabel,
} from '@/constants/domainLabels'
import { useAuthStore } from '@/store/authStore'
import { formatDateTime } from '@/utils/date'
import type { ConflictStatus, OfflineSyncConflict } from '@/types'

const STATUS_BADGE_STYLE: Record<
  ConflictStatus,
  {
    variant: 'warning' | 'success' | 'neutral'
    icon: React.ComponentType<{ className?: string }>
  }
> = {
  OPEN: { variant: 'warning', icon: Clock },
  RESOLVED_MANUAL: { variant: 'success', icon: CheckCircle2 },
  DISMISSED: { variant: 'neutral', icon: XCircle },
}

export interface DlqConflictTableProps {
  conflicts: OfflineSyncConflict[]
  isLoading: boolean
  page: number
  pageSize: number
  totalElements: number
  totalPages: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  onSelectDetail: (conflict: OfflineSyncConflict) => void
  onResolve: (conflict: OfflineSyncConflict) => void
}

export const DlqConflictTable: React.FC<DlqConflictTableProps> = ({
  conflicts,
  isLoading,
  page,
  pageSize,
  totalElements,
  totalPages,
  onPageChange,
  onPageSizeChange,
  onSelectDetail,
  onResolve,
}) => {
  const currentUser = useAuthStore((s) => s.user)

  return (
    <div className="card-surface overflow-hidden" data-testid="dlq-conflict-table-container">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm" data-testid="dlq-conflict-table">
          <thead>
            <tr className="bg-slate-50/95 sticky top-0 z-10 border-b border-slate-200 text-2xs font-bold text-slate-500 uppercase tracking-wider">
              <th scope="col" className="py-3 px-4">Mã lỗi / Trạm chấm công</th>
              <th scope="col" className="py-3 px-4">Nhân sự</th>
              <th scope="col" className="py-3 px-4">Thời gian chấm công</th>
              <th scope="col" className="py-3 px-4">Nguồn</th>
              <th scope="col" className="py-3 px-4">Mã xung đột</th>
              <th scope="col" className="py-3 px-4">Trạng thái</th>
              <th scope="col" className="py-3 px-4 text-right sticky right-0 bg-slate-50/95 shadow-sm z-20">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {isLoading ? (
              <TableSkeleton columns={7} rows={5} hasActionColumn ariaLabel="Đang tải danh sách xung đột ngoại tuyến..." />
            ) : conflicts.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10">
                  <EmptyState
                    icon={<CheckCircle2 className="w-6 h-6" />}
                    title="Không có xung đột đồng bộ ngoại tuyến nào"
                    description="Mọi bản ghi ngoại tuyến từ trạm chấm công đã được đồng bộ hoặc xử lý."
                  />
                </td>
              </tr>
            ) : (
              conflicts.map((conflict) => {
                const statusStyle = STATUS_BADGE_STYLE[conflict.status] || {
                  variant: 'neutral' as const,
                  icon: Clock,
                }
                const statusLabel =
                  getConflictStatusMeta(conflict.status)?.label ||
                  getConflictStatusLabel(conflict.status)
                const StatusIcon = statusStyle.icon
                const isSelf =
                  currentUser?.id !== undefined && conflict.userId === currentUser.id
                const isOpen = conflict.status === 'OPEN'

                return (
                  <tr
                    key={conflict.id}
                    onClick={() => onSelectDetail(conflict)}
                    data-testid={`dlq-row-${conflict.id}`}
                    className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-4 text-xs">
                      <div>
                        <Button
                          type="button"
                          variant="link"
                          size="sm"
                          data-testid={`dlq-id-link-${conflict.id}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            onSelectDetail(conflict)
                          }}
                          className="h-auto min-h-0 p-0 font-mono font-bold text-xs text-indigo-700"
                        >
                          #{conflict.id}
                        </Button>
                      </div>
                      <div className="text-2xs font-mono text-slate-500">{conflict.kioskId}</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <div className="font-semibold text-slate-900">
                        {conflict.fullName || `Nhân sự #${conflict.userId}`}
                      </div>
                      <div className="text-2xs font-mono text-slate-500">
                        {conflict.employeeCode || `ID: ${conflict.userId}`}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {formatDateTime(conflict.punchTimestamp)}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
                        {conflict.captureSource === 'KIOSK_FACE' ? (
                          <ScanFace className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span>{getCaptureSourceLabel(conflict.captureSource)}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>{getDlqFailureCodeLabel(conflict.failureCode)}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <Badge variant={statusStyle.variant} icon={<StatusIcon className="w-3 h-3 shrink-0" />}>
                        {statusLabel}
                      </Badge>
                    </td>
                    <td
                      className="py-3.5 px-4 text-right sticky right-0 bg-white shadow-sm z-10 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onSelectDetail(conflict)}
                          data-testid={`view-dlq-btn-${conflict.id}`}
                          title="Xem chi tiết xung đột"
                          aria-label={`Xem chi tiết xung đột #${conflict.id}`}
                          className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] border border-slate-200 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                        </Button>

                        {isOpen &&
                          (isSelf ? (
                            <span
                              data-testid={`dlq-self-badge-${conflict.id}`}
                              title="Không thể tự giải tỏa xung đột của chính mình"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-2xs font-semibold"
                            >
                              <ShieldAlert className="w-3 h-3 shrink-0" />
                              <span>Của bạn</span>
                            </span>
                          ) : (
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => onResolve(conflict)}
                              data-testid={`resolve-dlq-btn-${conflict.id}`}
                              className="text-2xs"
                            >
                              Xử lý
                            </Button>
                          ))}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      {!isLoading && totalElements > 0 && (
        <PaginationBar
          page={page}
          pageSize={pageSize}
          totalElements={totalElements}
          totalPages={totalPages}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
          pageSizeOptions={[10, 20, 50]}
          itemLabel="xung đột"
        />
      )}
    </div>
  )
}
