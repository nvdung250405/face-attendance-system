import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Modal } from '@/components/ui/modal'
import { DetailDrawer } from '@/components/ui/DetailDrawer'
import { DirtyConfirmDialogHost } from '@/components/ui/dirty-confirm-dialog-host'
import { SiteFormDrawer } from '@/components/organization/SiteFormDrawer'
import { DepartmentFormDrawer } from '@/components/organization/DepartmentFormDrawer'
import { useDirtyConfirmStore } from '@/store/dirtyConfirmStore'

describe('useDirtyFormGuard & isDirty close guard (WEB-EVAL-10, UXE-21)', () => {
  afterEach(() => {
    useDirtyConfirmStore.getState().cancel()
    vi.restoreAllMocks()
  })

  it('Modal gọi onClose ngay khi isDirty=false mà không mở dialog xác nhận', () => {
    const onClose = vi.fn()

    render(
      <>
        <Modal isOpen={true} onClose={onClose} title="Biểu mẫu" isDirty={false}>
          <div>Nội dung</div>
        </Modal>
        <DirtyConfirmDialogHost />
      </>
    )

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('dirty-confirm-discard-btn')).toBeNull()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Modal mở Radix DirtyConfirmDialogHost và chặn đóng nếu người dùng bấm Hủy khi isDirty=true', () => {
    const onClose = vi.fn()

    render(
      <>
        <Modal isOpen={true} onClose={onClose} title="Biểu mẫu" isDirty={true}>
          <div>Nội dung</div>
        </Modal>
        <DirtyConfirmDialogHost />
      </>
    )

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByTestId('dirty-confirm-cancel-btn')).toBeTruthy()
    expect(screen.getByTestId('dirty-confirm-discard-btn')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('dirty-confirm-cancel-btn'))
    expect(screen.queryByTestId('dirty-confirm-cancel-btn')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('DetailDrawer mở DirtyConfirmDialogHost và gọi onClose khi người dùng xác nhận Bỏ thay đổi', () => {
    const onClose = vi.fn()

    render(
      <>
        <DetailDrawer isOpen={true} onClose={onClose} title="Chi tiết" isDirty={true}>
          <div>Nội dung</div>
        </DetailDrawer>
        <DirtyConfirmDialogHost />
      </>
    )

    fireEvent.click(screen.getByTestId('detail-drawer-close-btn'))
    expect(screen.getByTestId('dirty-confirm-discard-btn')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('dirty-confirm-discard-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('SiteFormDrawer bảo vệ nút Hủy khi biểu mẫu đang dirty', () => {
    const onClose = vi.fn()

    render(
      <>
        <SiteFormDrawer
          isOpen={true}
          mode="create"
          onClose={onClose}
          onSuccess={vi.fn()}
        />
        <DirtyConfirmDialogHost />
      </>
    )

    fireEvent.change(screen.getByTestId('site-name-input'), {
      target: { value: 'Cơ sở mới' },
    })
    fireEvent.click(screen.getByTestId('site-form-cancel'))

    expect(screen.getByTestId('dirty-confirm-discard-btn')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('dirty-confirm-discard-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('DepartmentFormDrawer bảo vệ nút Hủy khi biểu mẫu đang dirty', () => {
    const onClose = vi.fn()

    render(
      <>
        <DepartmentFormDrawer
          isOpen={true}
          mode="create"
          sites={[]}
          onClose={onClose}
          onSuccess={vi.fn()}
        />
        <DirtyConfirmDialogHost />
      </>
    )

    fireEvent.change(screen.getByTestId('department-name-input'), {
      target: { value: 'Phòng mới' },
    })
    fireEvent.click(screen.getByTestId('department-form-cancel'))

    expect(screen.getByTestId('dirty-confirm-discard-btn')).toBeTruthy()
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('dirty-confirm-discard-btn'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
