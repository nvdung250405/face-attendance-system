/**
 * Hộp thoại Nhập Hàng loạt Hồ sơ Nhân sự từ .xlsx / .csv (UI-04, FR-22).
 * - Hỗ trợ tải tệp mẫu .xlsx / .csv.
 * - Kiểm tra kích thước <= 5 MB và phần mở rộng hợp lệ trước khi tải lên.
 * - Hiển thị bảng lỗi chi tiết từng dòng (400 BulkImportValidationProblem -> rowErrors)
 *   và cảnh báo SoD khi HR_MANAGER cố nhập vai trò khác EMPLOYEE.
 */

import React, { useState, useRef } from 'react'
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Button, Input, Modal, toast } from '@/components/ui'
import { useAuthStore } from '@/store/authStore'
import type {
  BulkImportEmployeesResponse,
  BulkImportRowError,
  EmployeeImportTemplateFormat,
} from '@/types'

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024

export interface BulkImportEmployeesModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (result: BulkImportEmployeesResponse) => void
  onDownloadTemplate?: (
    format: EmployeeImportTemplateFormat
  ) => Promise<{ blob: Blob; filename: string }>
  onBulkImport?: (file: File) => Promise<BulkImportEmployeesResponse>
}

export const BulkImportEmployeesModal: React.FC<BulkImportEmployeesModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onDownloadTemplate,
  onBulkImport,
}) => {
  const userRole = useAuthStore((s) => s.user?.role)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [downloadingFormat, setDownloadingFormat] =
    useState<EmployeeImportTemplateFormat | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<BulkImportRowError[]>([])
  const [importResult, setImportResult] = useState<BulkImportEmployeesResponse | null>(null)

  const resetState = () => {
    setSelectedFile(null)
    setErrorMessage(null)
    setRowErrors([])
    setImportResult(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  const handleClose = () => {
    if (isImporting) return
    resetState()
    onClose()
  }

  const handleDownloadTemplate = async (format: EmployeeImportTemplateFormat) => {
    if (downloadingFormat) return
    setDownloadingFormat(format)
    try {
      if (!onDownloadTemplate) {
        throw new Error('Không tìm thấy hàm xử lý tải tệp mẫu.')
      }
      const { blob, filename } = await onDownloadTemplate(format)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      const apiErr = err as { message?: string }
      setErrorMessage(apiErr.message || 'Không thể tải tệp mẫu nhập nhân sự.')
    } finally {
      setDownloadingFormat(null)
    }
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null)
    setRowErrors([])
    setImportResult(null)
    const file = e.target.files?.[0] ?? null
    if (!file) {
      setSelectedFile(null)
      return
    }
    const lowerName = file.name.toLowerCase()
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
      setSelectedFile(null)
      setErrorMessage('Chỉ hỗ trợ tệp định dạng .xlsx hoặc .csv.')
      return
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setSelectedFile(null)
      setErrorMessage('Kích thước tệp vượt quá giới hạn tối đa 5 MB.')
      return
    }
    setSelectedFile(file)
  }

  const handleSubmit = async () => {
    if (!selectedFile || isImporting) return
    setIsImporting(true)
    setErrorMessage(null)
    setRowErrors([])
    try {
      if (!onBulkImport) {
        throw new Error('Không tìm thấy hàm xử lý nhập hàng loạt nhân sự.')
      }
      const result = await onBulkImport(selectedFile)
      setImportResult(result)
      toast.success(`Đã nhập thành công ${result.importedCount} hồ sơ nhân sự.`)
      onSuccess(result)
    } catch (err: unknown) {
      const apiErr = err as { message?: string; rowErrors?: BulkImportRowError[] }
      setErrorMessage(apiErr.message || 'Nhập hàng loạt thất bại. Toàn bộ giao dịch đã được hoàn tác.')
      if (apiErr.rowErrors && apiErr.rowErrors.length > 0) {
        setRowErrors(apiErr.rowErrors)
      }
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      size="xl"
      dataTestId="bulk-import-employees-modal"
      title="Nhập hàng loạt hồ sơ nhân sự"
      description="Tải lên tệp .xlsx hoặc .csv (tối đa 5 MB, <= 1.000 dòng, xử lý nguyên tử all-or-nothing)"
      icon={
        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-brand-primary flex items-center justify-center shrink-0">
          <FileSpreadsheet size={20} />
        </div>
      }
      footer={
        <div className="flex items-center justify-end gap-3 w-full">
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isImporting}
            data-testid="bulk-import-close-btn"
          >
            {importResult ? 'Đóng' : 'Hủy'}
          </Button>
          {!importResult && (
            <Button
              type="button"
              variant="primary"
              onClick={() => void handleSubmit()}
              disabled={!selectedFile}
              isLoading={isImporting}
              loadingText="Đang kiểm định & nhập..."
              data-testid="bulk-import-submit-btn"
              leftIcon={<Upload size={16} />}
            >
              Tải lên &amp; Nhập dữ liệu
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        {userRole === 'HR_MANAGER' && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 leading-relaxed">
            <span className="font-semibold">Phân quyền nhập liệu:</span> Quản lý nhân sự chỉ được phép nhập nhân sự có vai trò Nhân viên. Nếu tệp chứa vai trò khác, hệ thống sẽ từ chối.
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-slate-800">Tải tệp mẫu chuẩn</p>
            <p className="text-slate-500 mt-0.5">
              Bao gồm các cột: employeeCode, fullName, email, siteCode, departmentCode, role.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={downloadingFormat === 'xlsx'}
              disabled={downloadingFormat !== null || isImporting}
              onClick={() => void handleDownloadTemplate('xlsx')}
              data-testid="download-template-xlsx"
              leftIcon={<Download size={14} />}
            >
              Mẫu .xlsx
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              isLoading={downloadingFormat === 'csv'}
              disabled={downloadingFormat !== null || isImporting}
              onClick={() => void handleDownloadTemplate('csv')}
              data-testid="download-template-csv"
              leftIcon={<Download size={14} />}
            >
              Mẫu .csv
            </Button>
          </div>
        </div>

        {!importResult && (
          <div className="space-y-2">
            <label
              htmlFor="bulk-import-file-input"
              className="block font-semibold text-slate-700"
            >
              Chọn tệp dữ liệu (.xlsx / .csv)
            </label>
            <Input
              ref={fileInputRef}
              id="bulk-import-file-input"
              data-testid="bulk-import-file-input"
              type="file"
              accept=".xlsx,.csv"
              disabled={isImporting}
              onChange={handleFileChange}
              className="h-auto min-h-0 border-0 p-0 text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border file:border-slate-200 file:text-xs file:font-semibold file:bg-white file:text-slate-700 hover:file:bg-slate-50 cursor-pointer"
            />
            {selectedFile && (
              <p className="text-slate-600 font-medium">
                Đã chọn: <span className="font-mono text-slate-900">{selectedFile.name}</span> (
                {(selectedFile.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>
        )}

        {importResult && (
          <div
            data-testid="bulk-import-success"
            role="status"
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 space-y-1.5"
          >
            <div className="flex items-center gap-2 font-semibold text-sm">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>Nhập hàng loạt thành công {importResult.importedCount} nhân sự</span>
            </div>
            <p>
              Tệp <span className="font-mono font-semibold">{importResult.fileName}</span> đã được xử lý nguyên tử. Nhân viên mới sẽ nhận liên kết kích hoạt mật khẩu qua email.
            </p>
          </div>
        )}

        {errorMessage && (
          <div
            data-testid="bulk-import-error"
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {rowErrors.length > 0 && (
          <div className="border border-rose-200 rounded-xl overflow-hidden" data-testid="bulk-import-row-errors">
            <div className="px-3.5 py-2 bg-rose-50 border-b border-rose-200 font-semibold text-rose-800">
              Chi tiết lỗi từng dòng ({rowErrors.length} lỗi)
            </div>
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500 uppercase">
                    <th scope="col" className="py-2 px-3">
                      Dòng
                    </th>
                    <th scope="col" className="py-2 px-3">
                      Trường
                    </th>
                    <th scope="col" className="py-2 px-3">
                      Lý do
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rowErrors.map((err, idx) => (
                    <tr key={`${err.rowNumber}-${err.field}-${idx}`}>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                        #{err.rowNumber}
                      </td>
                      <td className="py-2 px-3 font-mono text-rose-700">{err.field}</td>
                      <td className="py-2 px-3 text-slate-700">{err.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
