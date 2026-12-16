import React, { useMemo } from 'react'
import { PlusCircle, MinusCircle, RefreshCw } from 'lucide-react'
import { Badge, Button, Modal } from '@/components/ui'
import { formatDateTime } from '@/utils/date'
import type { AuditLogItem } from '@/types'

interface AuditDiffModalProps {
  selectedLogDetail: AuditLogItem | null
  onClose: () => void
}

interface DiffRow {
  key: string
  oldVal: unknown
  newVal: unknown
  type: 'ADDED' | 'REMOVED' | 'MODIFIED' | 'UNCHANGED'
}

function parseJsonOrObject(val: unknown): Record<string, unknown> | null {
  if (!val) return null
  if (typeof val === 'object') {
    return val as Record<string, unknown>
  }
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val)
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

function formatDiffValue(val: unknown): string {
  if (val === undefined || val === null) return '—'
  if (typeof val === 'boolean') return val ? 'true' : 'false'
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}

export const AuditDiffModal: React.FC<AuditDiffModalProps> = ({
  selectedLogDetail,
  onClose,
}) => {
  const diffRows = useMemo<DiffRow[]>(() => {
    if (!selectedLogDetail) return []
    const oldObj = parseJsonOrObject(selectedLogDetail.beforeState ?? selectedLogDetail.oldValues)
    const newObj = parseJsonOrObject(selectedLogDetail.afterState ?? selectedLogDetail.newValues)

    if (!oldObj && !newObj) return []

    const allKeys = Array.from(
      new Set([...Object.keys(oldObj || {}), ...Object.keys(newObj || {})])
    )

    return allKeys.map((key) => {
      const hasOld = oldObj !== null && Object.prototype.hasOwnProperty.call(oldObj, key)
      const hasNew = newObj !== null && Object.prototype.hasOwnProperty.call(newObj, key)
      const oldVal = hasOld ? oldObj[key] : undefined
      const newVal = hasNew ? newObj[key] : undefined

      if (hasOld && !hasNew) {
        return { key, oldVal, newVal, type: 'REMOVED' }
      }
      if (!hasOld && hasNew) {
        return { key, oldVal, newVal, type: 'ADDED' }
      }
      if (JSON.stringify(oldVal) !== JSON.stringify(newVal)) {
        return { key, oldVal, newVal, type: 'MODIFIED' }
      }
      return { key, oldVal, newVal, type: 'UNCHANGED' }
    })
  }, [selectedLogDetail])

  return (
    <Modal
      isOpen={Boolean(selectedLogDetail)}
      onClose={onClose}
      size="xl"
      dataTestId="audit-diff-modal"
      title={selectedLogDetail ? `Chi tiết kiểm toán #${selectedLogDetail.id}` : ''}
      description="Đối chiếu so sánh thay đổi dữ liệu cấu hình và trạng thái hệ thống"
      badge={
        selectedLogDetail ? (
          <Badge variant="neutral">{selectedLogDetail.action}</Badge>
        ) : undefined
      }
      footer={
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {selectedLogDetail && (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200/80">
            <div>
              <span className="font-semibold text-slate-500 block">Thời điểm:</span>{' '}
              <span className="font-mono text-slate-800 font-medium">
                {formatDateTime(selectedLogDetail.createdAt || selectedLogDetail.timestamp)}
              </span>
            </div>
            <div>
              <span className="font-semibold text-slate-500 block">Người thực hiện:</span>{' '}
              <span className="font-semibold text-slate-800">
                {selectedLogDetail.actorEmail ||
                  selectedLogDetail.actor ||
                  selectedLogDetail.actorUsername ||
                  '—'}
              </span>
            </div>
            <div>
              <span className="font-semibold text-slate-500 block">Tài nguyên:</span>{' '}
              <span
                className="font-mono text-slate-800 font-medium truncate block"
                title={
                  selectedLogDetail.targetResource ||
                  selectedLogDetail.target ||
                  selectedLogDetail.resource ||
                  '—'
                }
              >
                {selectedLogDetail.targetResource ||
                  selectedLogDetail.target ||
                  selectedLogDetail.resource ||
                  '—'}
              </span>
            </div>
          </div>

          {diffRows.length > 0 && (
            <div className="space-y-2">
              <span className="font-semibold text-slate-700">So sánh thay đổi dữ liệu:</span>
              <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                <table className="w-full text-left text-xs" data-testid="audit-diff-table">
                  <thead>
                    <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600 font-bold text-xs">
                      <th scope="col" className="py-2.5 px-3">Trường dữ liệu</th>
                      <th scope="col" className="py-2.5 px-3">Giá trị trước</th>
                      <th scope="col" className="py-2.5 px-3">Giá trị sau</th>
                      <th scope="col" className="py-2.5 px-3 text-center">Phân loại</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {diffRows.map((row) => (
                      <tr
                        key={row.key}
                        data-testid={`diff-row-${row.key}`}
                        className={
                          row.type === 'ADDED'
                            ? 'bg-emerald-50/70 hover:bg-emerald-50'
                            : row.type === 'REMOVED'
                              ? 'bg-rose-50/70 hover:bg-rose-50'
                              : row.type === 'MODIFIED'
                                ? 'bg-amber-50/40 hover:bg-amber-50/70'
                                : 'bg-white hover:bg-slate-50/50'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                          {row.key}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-600 max-w-[200px] break-all">
                          {row.type === 'REMOVED' || row.type === 'MODIFIED' ? (
                            <span className="p-1 rounded bg-rose-100/80 text-rose-800 font-medium line-through">
                              {formatDiffValue(row.oldVal)}
                            </span>
                          ) : (
                            formatDiffValue(row.oldVal)
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 max-w-[200px] break-all">
                          {row.type === 'ADDED' || row.type === 'MODIFIED' ? (
                            <span className="p-1 rounded bg-emerald-100/80 text-emerald-800 font-medium">
                              {formatDiffValue(row.newVal)}
                            </span>
                          ) : (
                            formatDiffValue(row.newVal)
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {row.type === 'ADDED' && (
                            <Badge
                              variant="success"
                              icon={<PlusCircle className="w-3 h-3 shrink-0" />}
                            >
                              Thêm mới
                            </Badge>
                          )}
                          {row.type === 'REMOVED' && (
                            <Badge
                              variant="danger"
                              icon={<MinusCircle className="w-3 h-3 shrink-0" />}
                            >
                              Đã xóa
                            </Badge>
                          )}
                          {row.type === 'MODIFIED' && (
                            <Badge
                              variant="warning"
                              icon={<RefreshCw className="w-3 h-3 shrink-0" />}
                            >
                              Thay đổi
                            </Badge>
                          )}
                          {row.type === 'UNCHANGED' && (
                            <Badge variant="neutral">Giữ nguyên</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(selectedLogDetail.beforeState || selectedLogDetail.oldValues) &&
            (() => {
              const rawOld: unknown =
                selectedLogDetail.beforeState ?? selectedLogDetail.oldValues
              return (
                <div className="space-y-1">
                  <span className="font-semibold text-slate-500">Giá trị trước thay đổi:</span>
                  <pre className="p-2.5 bg-rose-50/60 text-rose-900 border border-rose-200 rounded-lg text-xs overflow-x-auto font-mono">
                    {typeof rawOld === 'string' ? rawOld : JSON.stringify(rawOld, null, 2)}
                  </pre>
                </div>
              )
            })()}

          {(selectedLogDetail.afterState || selectedLogDetail.newValues) &&
            (() => {
              const rawNew: unknown =
                selectedLogDetail.afterState ?? selectedLogDetail.newValues
              return (
                <div className="space-y-1">
                  <span className="font-semibold text-slate-500">Giá trị mới cập nhật:</span>
                  <pre className="p-2.5 bg-emerald-50 text-emerald-900 border border-emerald-200 rounded-lg text-xs overflow-x-auto font-mono">
                    {typeof rawNew === 'string' ? rawNew : JSON.stringify(rawNew, null, 2)}
                  </pre>
                </div>
              )
            })()}
        </div>
      )}
    </Modal>
  )
}
