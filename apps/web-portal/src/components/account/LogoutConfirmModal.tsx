import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { InAppConfirmDialog } from '@/components/ui/in-app-confirm-dialog'

export interface LogoutConfirmModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirmLogout?: () => Promise<void>
}

export const LogoutConfirmModal: React.FC<LogoutConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirmLogout,
}) => {
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const navigate = useNavigate()

  const handleConfirmLogout = async () => {
    setIsLoggingOut(true)
    try {
      await onConfirmLogout?.()
      onClose()
      navigate('/login', { replace: true })
    } catch {
      onClose()
      navigate('/login', { replace: true })
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <InAppConfirmDialog
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={handleConfirmLogout}
      title="Xác nhận đăng xuất"
      message="Bạn có chắc muốn đăng xuất khỏi tài khoản này?"
      cancelLabel="Ở lại"
      confirmLabel="Đăng xuất"
      cancelVariant="secondary"
      confirmVariant="destructive"
      isLoading={isLoggingOut}
      loadingText="Đang đăng xuất..."
      closeOnOverlayClick
      dataTestId="logout-confirm-modal"
      cancelId="btn-cancel-logout"
      cancelTestId="btn-cancel-logout"
      confirmId="btn-confirm-logout"
      confirmTestId="btn-confirm-logout"
      icon={
        <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0 shadow-xs">
          <LogOut size={20} strokeWidth={2.25} aria-hidden="true" />
        </div>
      }
    />
  )
}

