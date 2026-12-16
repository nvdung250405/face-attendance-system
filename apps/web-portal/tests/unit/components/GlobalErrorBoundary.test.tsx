import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { GlobalErrorBoundary } from '@/components/fallback/GlobalErrorBoundary'

function BombComponent({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Secret internal stack detail')
  }
  return <div data-testid="safe-child">OK</div>
}

describe('GlobalErrorBoundary (WEB-EVAL-03)', () => {
  const originalDev = import.meta.env.DEV

  afterEach(() => {
    import.meta.env.DEV = originalDev
    vi.restoreAllMocks()
  })

  it('ẩn chi tiết lỗi kỹ thuật và không hiển thị "Lỗi hệ thống 500" ngoài DEV', () => {
    import.meta.env.DEV = false
    vi.spyOn(console, 'error').mockImplementation(() => {})

    render(
      <GlobalErrorBoundary>
        <BombComponent shouldThrow={true} />
      </GlobalErrorBoundary>
    )

    expect(screen.getByTestId('global-error-boundary-screen')).toBeDefined()
    expect(screen.getByText('Sự cố hệ thống')).toBeDefined()
    expect(screen.queryByText(/Lỗi hệ thống 500/i)).toBeNull()
    expect(screen.queryByText(/Chi tiết lỗi kỹ thuật/i)).toBeNull()
    expect(screen.queryByText(/Secret internal stack detail/i)).toBeNull()
  })

  it('hiển thị accordion chi tiết lỗi kỹ thuật khi ở chế độ DEV', () => {
    import.meta.env.DEV = true
    vi.spyOn(console, 'error').mockImplementation(() => {})

    render(
      <GlobalErrorBoundary>
        <BombComponent shouldThrow={true} />
      </GlobalErrorBoundary>
    )

    const toggleBtn = screen.getByRole('button', { name: /Chi tiết lỗi kỹ thuật/i })
    expect(toggleBtn).toBeDefined()
    fireEvent.click(toggleBtn)
    expect(screen.getByText(/Secret internal stack detail/i)).toBeDefined()
  })
})
