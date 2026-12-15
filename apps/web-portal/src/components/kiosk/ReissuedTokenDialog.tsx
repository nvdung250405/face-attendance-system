import React, { useState, useRef, useEffect } from 'react'
import { Modal } from '@/components/ui/modal'
import { Button } from '@/components/ui'
import { Check, Copy } from 'lucide-react'

export interface ReissuedTokenDialogProps {
  reissuedTokenKiosk: { kioskId: string; token: string } | null
  onClose: () => void
}

export const ReissuedTokenDialog: React.FC<ReissuedTokenDialogProps> = ({
  reissuedTokenKiosk,
  onClose,
}) => {
  const [copiedToken, setCopiedToken] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const handleCopy = () => {
    if (reissuedTokenKiosk?.token) {
      navigator.clipboard.writeText(reissuedTokenKiosk.token)
      setCopiedToken(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopiedToken(false), 2000)
    }
  }

  const handleClose = () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    setCopiedToken(false)
    onClose()
  }

  return (
    <Modal
      isOpen={Boolean(reissuedTokenKiosk)}
      onClose={handleClose}
      size="md"
      closeOnOverlayClick={false}
      showCloseButton={false}
      title="Cấp lại khóa kết nối thành công"
      description={
        reissuedTokenKiosk
          ? `Khóa kết nối mới của trạm chấm công ${reissuedTokenKiosk.kioskId}`
          : undefined
      }
      dataTestId="reissued-token-dialog"
      footer={
        <div className="flex justify-end w-full">
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-testid="close-reissued-token-modal-btn"
            onClick={handleClose}
          >
            Tôi đã lưu khóa an toàn
          </Button>
        </div>
      }
    >
      {reissuedTokenKiosk && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed">
            Khóa kết nối mới của trạm <strong>{reissuedTokenKiosk.kioskId}</strong> chỉ hiển thị duy nhất một lần. Sau khi đóng hộp thoại này, bạn không thể xem lại khóa này.
          </div>

          <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
            <code
              data-testid="reissued-token-value"
              className="font-mono text-xs font-bold text-indigo-600 break-all select-all"
            >
              {reissuedTokenKiosk.token}
            </code>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              leftIcon={copiedToken ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              className="shrink-0"
            >
              {copiedToken ? 'Đã chép' : 'Sao chép'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
