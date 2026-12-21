/**
 * Component Tests cho DestructiveConfirmDialog (SPRUCE 2-step confirmation, Esc close + focus restore).
 */

import React, { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DestructiveConfirmDialog } from '@/components/ui/DestructiveConfirmDialog'

describe('DestructiveConfirmDialog (SPRUCE 2-Step Confirmation)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('hiển thị impactItems và yêu cầu hoàn thành cả checkbox lẫn cụm từ xác nhận trước khi mở nút confirm', () => {
    const onConfirm = vi.fn()
    render(
      <DestructiveConfirmDialog
        isOpen={true}
        onClose={vi.fn()}
        onConfirm={onConfirm}
        title="Xác nhận xóa dữ liệu sinh trắc học"
        description="Thao tác này sẽ thu hồi toàn bộ vector khuôn mặt."
        impactItems={[
          'Xóa vĩnh viễn 3 vector ArcFace 512D.',
          'Ghi nhận sự kiện vào nhật ký kiểm toán DPO.',
        ]}
        requireAcknowledgeCheckbox={true}
        confirmationPhrase="ERASURE-1042"
        confirmLabel="Xác nhận tiêu hủy"
      />
    )

    expect(screen.getByRole('dialog')).toBeDefined()
    expect(screen.getByText('Tóm tắt tác động hệ thống:')).toBeDefined()
    expect(screen.getByText('Xóa vĩnh viễn 3 vector ArcFace 512D.')).toBeDefined()
    expect(screen.getByText('Ghi nhận sự kiện vào nhật ký kiểm toán DPO.')).toBeDefined()

    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận tiêu hủy' }) as HTMLButtonElement
    const ackCheckbox = screen.getByRole('checkbox') as HTMLInputElement
    const phraseInput = screen.getByPlaceholderText('ERASURE-1042') as HTMLInputElement

    // Ban đầu nút xác nhận bị khóa
    expect(confirmBtn.disabled).toBe(true)

    // Bước 1: chỉ tích checkbox -> vẫn khóa vì chưa nhập cụm từ
    fireEvent.click(ackCheckbox)
    expect(ackCheckbox.checked).toBe(true)
    expect(confirmBtn.disabled).toBe(true)

    // Bước 2: nhập cụm từ chưa khớp -> vẫn khóa
    fireEvent.change(phraseInput, { target: { value: 'ERASURE' } })
    expect(confirmBtn.disabled).toBe(true)

    // Nhập chính xác cụm từ -> mở khóa và kích hoạt onConfirm
    fireEvent.change(phraseInput, { target: { value: 'ERASURE-1042' } })
    expect(confirmBtn.disabled).toBe(false)

    fireEvent.click(confirmBtn)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('hiển thị thông báo lỗi với role="alert" và khóa đóng dialog khi isLoading=true', () => {
    const onClose = vi.fn()
    render(
      <DestructiveConfirmDialog
        isOpen={true}
        onClose={onClose}
        onConfirm={vi.fn()}
        title="Khóa kỳ công"
        isLoading={true}
        error="Không thể khóa kỳ công do còn đơn chờ duyệt."
      />
    )

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Không thể khóa kỳ công do còn đơn chờ duyệt.')

    const cancelBtn = screen.getByRole('button', { name: 'Hủy bỏ' }) as HTMLButtonElement
    expect(cancelBtn.disabled).toBe(true)
    fireEvent.click(cancelBtn)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('đóng bằng phím Escape và khôi phục tiêu điểm (focus restore) về nút kích hoạt ban đầu', async () => {
    const TriggerHarness: React.FC = () => {
      const [open, setOpen] = useState(false)
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Mở hộp thoại nguy hiểm
          </button>
          <DestructiveConfirmDialog
            isOpen={open}
            onClose={() => setOpen(false)}
            onConfirm={vi.fn()}
            title="Xác nhận rút cam kết"
            impactItems={['Xóa mẫu khuôn mặt sau 7 ngày.']}
          />
        </div>
      )
    }

    render(<TriggerHarness />)

    const triggerBtn = screen.getByRole('button', { name: 'Mở hộp thoại nguy hiểm' })
    triggerBtn.focus()
    expect(document.activeElement).toBe(triggerBtn)

    fireEvent.click(triggerBtn)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toBeDefined()

    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(document.activeElement).toBe(triggerBtn)
    })
  })
})
