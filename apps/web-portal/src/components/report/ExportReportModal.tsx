/**
 * Hộp thoại Xuất Báo Cáo Bảng Công Excel/PDF [UI-03, FR-18].
 * Đồng bộ tham số query OpenAPI GET /api/v1/admin/reports/export:
 * { fromDate, toDate, siteId, departmentId, userId }.
 */

import React, { useMemo, useState } from 'react'
import {
  FileSpreadsheet,
  FileText,
  Printer,
  X,
  Building2,
  AlertCircle,
  Download,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button, Input, Label, NativeSelect, SearchableCombobox } from '@/components/ui'
import { useDirtyFormGuard } from '@/hooks'
import { normalizeApiError } from '@/services/errorNormalizer'
import type { AttendanceReportItem, DepartmentItem, EmployeeItem, SiteItem } from '@/types'

export interface ExportReportOptionsPayload {
  format: 'xlsx' | 'pdf'
  companyName: string
  reportTitle: string
  period: string
  fromDate?: string
  toDate?: string
  siteId?: number
  departmentId?: number
  userId?: number
}

export interface ExportReportModalProps {
  isOpen: boolean
  onClose: () => void
  recordsCount: number
  records: AttendanceReportItem[]
  currentPeriod?: string
  currentDepartment?: string
  initialFromDate?: string
  initialToDate?: string
  initialSiteId?: number | ''
  initialDepartmentId?: number | ''
  initialUserId?: number | ''
  sites?: SiteItem[]
  departments?: DepartmentItem[]
  employees?: EmployeeItem[]
  onExport: (options: ExportReportOptionsPayload) => Promise<void>
  onPrintPreview?: (options: {
    companyName: string
    reportTitle: string
    period: string
  }) => void
}

export const ExportReportModal: React.FC<ExportReportModalProps> = ({
  isOpen,
  onClose,
  recordsCount,
  currentPeriod,
  initialFromDate = '',
  initialToDate = '',
  initialSiteId = '',
  initialDepartmentId = '',
  initialUserId = '',
  sites = [],
  departments = [],
  employees = [],
  onExport,
  onPrintPreview,
}) => {
  const now = new Date()
  const defaultPeriod =
    currentPeriod || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`

  const [format, setFormat] = useState<'xlsx' | 'pdf'>('xlsx')
  const [companyName, setCompanyName] = useState('CÔNG TY CỔ PHẦN CÔNG NGHỆ FAS')
  const [reportTitle, setReportTitle] = useState('BÁO CÁO BẢNG CHẤM CÔNG NHÂN SỰ')
  const [fromDate, setFromDate] = useState(initialFromDate)
  const [toDate, setToDate] = useState(initialToDate)
  const [siteId, setSiteId] = useState<string>(initialSiteId === '' ? '' : String(initialSiteId))
  const [departmentId, setDepartmentId] = useState<string>(
    initialDepartmentId === '' ? '' : String(initialDepartmentId)
  )
  const [userId, setUserId] = useState<string>(initialUserId === '' ? '' : String(initialUserId))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const employeeOptions = useMemo(
    () =>
      employees.map((emp) => ({
        value: String(emp.id),
        label: `${emp.employeeCode} — ${emp.fullName}`,
        description: emp.departmentName ?? undefined,
      })),
    [employees]
  )

  const isDirty =
    format !== 'xlsx' ||
    fromDate !== initialFromDate ||
    toDate !== initialToDate ||
    siteId !== (initialSiteId === '' ? '' : String(initialSiteId)) ||
    departmentId !== (initialDepartmentId === '' ? '' : String(initialDepartmentId)) ||
    userId !== (initialUserId === '' ? '' : String(initialUserId))
  const { confirmClose } = useDirtyFormGuard({ isDirty, isOpen })
  const handleRequestClose = () => confirmClose(onClose)

  const filteredDepartments = useMemo(() => {
    if (!siteId) return departments
    const numericSite = Number(siteId)
    return departments.filter((d) => d.siteId == null || d.siteId === numericSite)
  }, [departments, siteId])

  if (!isOpen) return null

  const derivedPeriod = fromDate ? fromDate.slice(0, 7) : defaultPeriod

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!companyName.trim()) {
      setErrorMessage('Vui lòng nhập tên công ty hiển thị trên báo cáo.')
      return
    }

    if (fromDate && toDate && fromDate > toDate) {
      setErrorMessage('Ngày bắt đầu không được lớn hơn ngày kết thúc.')
      return
    }

    const parsedUserId = userId.trim() ? Number(userId.trim()) : undefined
    if (parsedUserId !== undefined && (!Number.isInteger(parsedUserId) || parsedUserId <= 0)) {
      setErrorMessage('Mã nhân sự phải là số nguyên dương.')
      return
    }

    try {
      setIsSubmitting(true)
      await onExport({
        format,
        companyName: companyName.trim(),
        reportTitle: reportTitle.trim() || 'BÁO CÁO BẢNG CHẤM CÔNG NHÂN SỰ',
        period: derivedPeriod,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        siteId: siteId ? Number(siteId) : undefined,
        departmentId: departmentId ? Number(departmentId) : undefined,
        userId: parsedUserId,
      })
      onClose()
    } catch (err) {
      setErrorMessage(normalizeApiError(err).message || 'Không thể xuất báo cáo. Vui lòng thử lại.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handlePrint = () => {
    if (onPrintPreview) {
      onPrintPreview({
        companyName: companyName.trim(),
        reportTitle: reportTitle.trim() || 'BÁO CÁO BẢNG CHẤM CÔNG NHÂN SỰ',
        period: derivedPeriod,
      })
    }
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) handleRequestClose()
      }}
    >
      <DialogContent
        data-testid="export-report-modal"
        hideCloseButton
        className="card-surface w-full max-w-lg bg-white shadow-2xl rounded-3xl border border-slate-200/80 space-y-5 p-6 animate-in zoom-in-95 duration-150 max-h-[85vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border-subtle">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-primary flex items-center justify-center">
              {format === 'xlsx' ? (
                <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
              ) : (
                <FileText className="w-5 h-5 text-rose-600" />
              )}
            </div>
            <div>
              <DialogTitle className="text-sm font-bold text-text-primary">
                Xuất Báo Cáo Bảng Công
              </DialogTitle>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleRequestClose}
            aria-label="Đóng"
            className="p-1.5 text-text-tertiary hover:text-text-primary hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {errorMessage && (
          <div
            data-testid="export-modal-error"
            className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-status-danger text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleConfirm} className="space-y-4">
          {/* Chọn định dạng */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-text-secondary">
              Định dạng tệp xuất <span className="text-status-danger">*</span>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label
                data-testid="format-option-xlsx"
                className={`p-3 rounded-2xl border cursor-pointer flex items-center gap-3 transition-all ${
                  format === 'xlsx'
                    ? 'border-emerald-500 bg-emerald-50/50 shadow-xs'
                    : 'border-border-subtle hover:bg-slate-50'
                }`}
              >
                <span className="sr-only">
                  <Input
                    type="radio"
                    name="exportFormat"
                    value="xlsx"
                    data-testid="export-format-xlsx"
                    checked={format === 'xlsx'}
                    onChange={() => setFormat('xlsx')}
                  />
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-text-primary">Excel Spreadsheet</div>
                  <div className="text-2xs text-text-secondary">Tệp .xlsx chuẩn máy chủ</div>
                </div>
              </label>

              <label
                data-testid="format-option-pdf"
                className={`p-3 rounded-2xl border cursor-pointer flex items-center gap-3 transition-all ${
                  format === 'pdf'
                    ? 'border-rose-500 bg-rose-50/50 shadow-xs'
                    : 'border-border-subtle hover:bg-slate-50'
                }`}
              >
                <span className="sr-only">
                  <Input
                    type="radio"
                    name="exportFormat"
                    value="pdf"
                    data-testid="export-format-pdf"
                    checked={format === 'pdf'}
                    onChange={() => setFormat('pdf')}
                  />
                </span>
                <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-text-primary">Tài liệu PDF</div>
                  <div className="text-2xs text-text-secondary">Tệp .pdf / Bản in trang trọng</div>
                </div>
              </label>
            </div>
          </div>

          {/* Khoảng ngày lọc */}
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="export-from-date"
              type="date"
              data-testid="export-from-date-input"
              label="Từ ngày"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <Input
              id="export-to-date"
              type="date"
              data-testid="export-to-date-input"
              label="Đến ngày"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          {/* Cơ sở & Phòng ban */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="export-site-select" className="text-xs font-semibold text-text-secondary block">
                Cơ sở
              </label>
              <NativeSelect
                id="export-site-select"
                data-testid="export-site-select"
                value={siteId}
                onChange={(e) => {
                  setSiteId(e.target.value)
                  setDepartmentId('')
                }}
                className="text-xs rounded-xl p-2.5"
              >
                <option value="">Tất cả cơ sở</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.siteName}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="export-dept-select" className="text-xs font-semibold text-text-secondary block">
                Phòng ban
              </label>
              <NativeSelect
                id="export-dept-select"
                data-testid="export-department-select"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="text-xs rounded-xl p-2.5"
              >
                <option value="">Tất cả phòng ban</option>
                {filteredDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.departmentName}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          {/* Tùy chọn userId & Tên công ty */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="export-user-id" className="text-xs font-semibold text-text-secondary block">
                Nhân sự (tùy chọn)
              </Label>
              <SearchableCombobox
                id="export-user-id"
                data-testid="export-user-combobox"
                value={userId}
                onChange={setUserId}
                options={employeeOptions}
                placeholder="Tất cả nhân sự (tùy chọn)"
                aria-label="Chọn nhân sự xuất báo cáo"
                disabled={isSubmitting}
              />
            </div>

            <Input
              id="export-company-name"
              type="text"
              data-testid="export-company-name-input"
              label={
                <span className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-text-tertiary" />
                  <span>Tên công ty</span>
                </span>
              }
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="VD: CÔNG TY CỔ PHẦN CÔNG NGHỆ FAS..."
            />
          </div>

          <Input
            id="export-report-title"
            type="text"
            data-testid="export-report-title-input"
            label={
              <span className="flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-text-tertiary" />
                <span>Tiêu đề báo cáo</span>
              </span>
            }
            value={reportTitle}
            onChange={(e) => setReportTitle(e.target.value)}
            placeholder="VD: BÁO CÁO BẢNG CHẤM CÔNG NHÂN SỰ..."
          />

          {/* Thông tin số lượng bản ghi */}
          <div className="p-3 bg-slate-50 rounded-xl border border-border-subtle flex items-center justify-between text-2xs text-text-secondary">
            <span>Số bản ghi trên trang hiện tại:</span>
            <span className="font-bold font-mono text-text-primary text-xs" data-testid="export-records-count">
              {recordsCount} bản ghi
            </span>
          </div>

          {/* Nút hành động */}
          <div className="pt-2 flex items-center justify-between gap-3">
            {onPrintPreview ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handlePrint}
                data-testid="print-preview-btn"
                leftIcon={<Printer className="w-3.5 h-3.5" />}
                title="Xem trước & In báo cáo"
              >
                Xem bản in
              </Button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleRequestClose}
                data-testid="cancel-export-btn"
              >
                Hủy
              </Button>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSubmitting}
                disabled={isSubmitting}
                data-testid="confirm-export-btn"
                leftIcon={<Download className="w-4 h-4 shrink-0" />}
              >
                {isSubmitting ? 'Đang xuất tệp...' : 'Tải Xuống Báo Cáo'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
