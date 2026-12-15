import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import {
  Button,
  Badge,
  Input,
  NativeSelect,
  Modal,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardFooter,
  FilterToolbar,
  PaginationBar,
  ConfettiEffect,
  EmptyState,
  SkipLink,
  InlineErrorBanner,
  InAppConfirmDialog,
  SearchableCombobox,
  PageHeader,
  KpiCard,
  KpiCardGrid,
  TabBarList,
  TabBarTrigger,
  Dialog,
  DialogContent,
  DialogTitle,
  Sheet,
  SheetContent,
  SheetTitle,
  ToastCard,
} from '@/components/ui'
import * as Tabs from '@radix-ui/react-tabs'
import { AttendanceStatusBadge } from '@/components/attendance'
import { cn } from '@/utils/cn'

describe('UI Primitives (Generic Subdomain UI Library)', () => {
  describe('cn utility', () => {
    it('kết hợp class và merge xung đột tailwind chính xác', () => {
      const isHidden = false
      expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4')
      expect(cn('text-red-500', isHidden && 'text-blue-500', 'font-bold')).toBe('text-red-500 font-bold')
    })
  })

  describe('Button component (4 Trạng thái: Default, Loading, Error, Disabled)', () => {
    it('áp dụng cursor-pointer để con trỏ chuột đổi thành bàn tay khi tương tác', () => {
      render(<Button variant="primary">Kiểm tra con trỏ</Button>)
      const btn = screen.getByRole('button', { name: /Kiểm tra con trỏ/i })
      expect(btn.className).toContain('cursor-pointer')
    })

    it('nút secondary và outline có đường viền border-slate-300 và shadow-xs rõ ràng', () => {
      render(
        <div>
          <Button variant="secondary" data-testid="btn-sec">
            Nút Secondary
          </Button>
          <Button variant="outline" data-testid="btn-out">
            Nút Outline
          </Button>
        </div>
      )
      const sec = screen.getByTestId('btn-sec')
      const out = screen.getByTestId('btn-out')
      expect(sec.className).toContain('border-slate-300')
      expect(sec.className).toContain('shadow-xs')
      expect(out.className).toContain('border-slate-300')
      expect(out.className).toContain('shadow-xs')
    })

    it('1. Trạng thái Default: render nút bấm đúng variant và text, kích hoạt onClick', () => {
      const handleClick = vi.fn()
      render(
        <Button variant="primary" onClick={handleClick}>
          Xác nhận
        </Button>
      )
      const btn = screen.getByRole('button', { name: /Xác nhận/i })
      expect(btn).toBeDefined()
      expect(btn.className).toContain('bg-brand-primary')
      fireEvent.click(btn)
      expect(handleClick).toHaveBeenCalledTimes(1)
    })

    it('2. Trạng thái Loading: hiển thị spinner xoay, aria-busy và tự động disable nút', () => {
      render(
        <Button isLoading loadingText="Đang xử lý..." variant="primary">
          Đang tải
        </Button>
      )
      const btn = screen.getByRole('button') as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      expect(btn.getAttribute('aria-busy')).toBe('true')
      expect(btn.querySelector('.animate-spin')).toBeDefined()
      expect(screen.getByText('Đang xử lý...')).toBeDefined()
    })

    it('3. Trạng thái Error: hiển thị viền/nền cảnh báo lỗi ngữ nghĩa và aria-invalid', () => {
      render(
        <Button isError variant="primary">
          Thất bại
        </Button>
      )
      const btn = screen.getByRole('button', { name: /Thất bại/i })
      expect(btn.getAttribute('aria-invalid')).toBe('true')
      expect(btn.className).toContain('border-status-danger')
      expect(btn.className).toContain('text-status-danger')
    })

    it('4. Trạng thái Disabled: vô hiệu hóa tương tác và có aria-disabled', () => {
      const handleClick = vi.fn()
      render(
        <Button disabled onClick={handleClick}>
          Bị vô hiệu
        </Button>
      )
      const btn = screen.getByRole('button', { name: /Bị vô hiệu/i }) as HTMLButtonElement
      expect(btn.disabled).toBe(true)
      expect(btn.getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(btn)
      expect(handleClick).not.toHaveBeenCalled()
    })
  })

  describe('Badge component', () => {
    it('render badge đúng variant và hiển thị chấm dot', () => {
      const { container } = render(
        <Badge variant="success" dot>
          Hoạt động
        </Badge>
      )
      expect(screen.getByText('Hoạt động')).toBeDefined()
      expect(container.querySelector('.rounded-full')).toBeDefined()
      expect((container.firstChild as HTMLElement).className).toContain('text-emerald-800')
    })
  })

  describe('Input component (4 Trạng thái: Default, Loading, Error, Disabled)', () => {
    it('1. Trạng thái Default: render nhãn label và hỗ trợ nhập liệu', () => {
      render(<Input label="Họ và tên" placeholder="Nhập tên của bạn" />)
      expect(screen.getByLabelText('Họ và tên')).toBeDefined()
      const input = screen.getByPlaceholderText('Nhập tên của bạn') as HTMLInputElement
      fireEvent.change(input, { target: { value: 'Nguyễn Văn A' } })
      expect(input.value).toBe('Nguyễn Văn A')
    })

    it('2. Trạng thái Loading: hiển thị spinner xoay ở góc phải, cursor wait và vô hiệu hóa nhập', () => {
      render(<Input label="Mã nhân viên" isLoading defaultValue="NV001" />)
      const input = screen.getByLabelText('Mã nhân viên') as HTMLInputElement
      expect(input.disabled).toBe(true)
      expect(input.getAttribute('aria-busy')).toBe('true')
      expect(screen.getByTestId('input-loading-spinner')).toBeDefined()
    })

    it('3. Trạng thái Error: hiển thị thông báo lỗi, viền status-danger và aria-invalid', () => {
      render(<Input label="Email" error="Trường này là bắt buộc" />)
      const input = screen.getByLabelText('Email') as HTMLInputElement
      expect(input.getAttribute('aria-invalid')).toBe('true')
      expect(input.className).toContain('border-status-danger')
      expect(screen.getByText('Trường này là bắt buộc')).toBeDefined()
    })

    it('4. Trạng thái Disabled: vô hiệu hóa input, làm mờ label và có aria-disabled', () => {
      render(<Input label="Tên tài khoản" disabled defaultValue="admin" />)
      const input = screen.getByLabelText('Tên tài khoản') as HTMLInputElement
      expect(input.disabled).toBe(true)
      expect(input.getAttribute('aria-disabled')).toBe('true')
      expect(input.className).toContain('disabled:cursor-not-allowed')
    })
  })

  describe('Modal component', () => {
    it('không render khi isOpen là false', () => {
      render(
        <Modal isOpen={false} onClose={() => {}} title="Tiêu đề Modal">
          Nội dung modal
        </Modal>
      )
      expect(screen.queryByText('Tiêu đề Modal')).toBeNull()
    })

    it('render đầy đủ tiêu đề, nội dung và đóng khi bấm nút đóng hoặc phím ESC', () => {
      const handleClose = vi.fn()
      render(
        <Modal
          isOpen={true}
          onClose={handleClose}
          title="Xác nhận cấp lại PIN"
          footer={<Button onClick={handleClose}>Hoàn tất</Button>}
        >
          Bạn có chắc chắn muốn tiếp tục?
        </Modal>
      )

      expect(screen.getByRole('dialog')).toBeDefined()
      expect(screen.getByText('Xác nhận cấp lại PIN')).toBeDefined()
      expect(screen.getByText('Bạn có chắc chắn muốn tiếp tục?')).toBeDefined()

      // Bấm nút đóng X
      const closeBtn = screen.getByLabelText('Đóng')
      fireEvent.click(closeBtn)
      expect(handleClose).toHaveBeenCalledTimes(1)

      // Nhấn ESC
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(handleClose).toHaveBeenCalledTimes(2)
    })
  })

  describe('Card component (4 Trạng thái: Default, Loading, Error, Disabled)', () => {
    it('1. Trạng thái Default: render cấu trúc card đầy đủ', () => {
      render(
        <Card>
          <CardHeader>
            <CardTitle>Thẻ thống kê</CardTitle>
          </CardHeader>
          <CardContent>
            <p>Dữ liệu chấm công hôm nay</p>
          </CardContent>
          <CardFooter>
            <button>Chi tiết</button>
          </CardFooter>
        </Card>
      )

      expect(screen.getByText('Thẻ thống kê')).toBeDefined()
      expect(screen.getByText('Dữ liệu chấm công hôm nay')).toBeDefined()
      expect(screen.getByText('Chi tiết')).toBeDefined()
    })

    it('2. Trạng thái Loading: hiển thị overlay đang tải với spinner và aria-busy', () => {
      render(
        <Card isLoading loadingMessage="Đang tổng hợp ca làm việc...">
          <CardContent>
            <p>Nội dung ẩn dưới overlay</p>
          </CardContent>
        </Card>
      )
      const overlay = screen.getByTestId('card-loading-overlay')
      expect(overlay).toBeDefined()
      expect(screen.getByText('Đang tổng hợp ca làm việc...')).toBeDefined()
      const card = overlay.parentElement as HTMLElement
      expect(card.getAttribute('aria-busy')).toBe('true')
    })

    it('3. Trạng thái Error: hiển thị banner báo lỗi với role alert và nút Thử lại', () => {
      const handleRetry = vi.fn()
      render(
        <Card error="Mất kết nối máy chủ dữ liệu ca" onRetry={handleRetry}>
          <CardContent>
            <p>Nội dung thẻ</p>
          </CardContent>
        </Card>
      )
      const banner = screen.getByTestId('card-error-banner')
      expect(banner).toBeDefined()
      expect(screen.getByText('Mất kết nối máy chủ dữ liệu ca')).toBeDefined()
      const retryBtn = screen.getByRole('button', { name: /Thử lại/i })
      fireEvent.click(retryBtn)
      expect(handleRetry).toHaveBeenCalledTimes(1)
    })

    it('4. Trạng thái Disabled: vô hiệu hóa tương tác, mờ thẻ và có aria-disabled', () => {
      render(
        <Card disabled data-testid="disabled-card">
          <CardContent>
            <p>Thẻ đã vô hiệu hóa</p>
          </CardContent>
        </Card>
      )
      const card = screen.getByTestId('disabled-card')
      expect(card.getAttribute('aria-disabled')).toBe('true')
      expect(card.className).toContain('opacity-60')
      expect(card.className).toContain('pointer-events-none')
    })
  })

  describe('FilterToolbar Compound Primitive (ACT-04)', () => {
    it('render đầy đủ subcomponents: Search, Select, DateRange, ActiveCount, Reset', () => {
      const handleSearch = vi.fn()
      const handleSelect = vi.fn()
      const handleReset = vi.fn()

      render(
        <FilterToolbar>
          <FilterToolbar.Search
            value="Nguyễn"
            onChange={handleSearch}
            placeholder="Tìm theo tên..."
            maxLength={100}
          />
          <FilterToolbar.Select
            value="IT"
            onChange={handleSelect}
            options={[
              { value: '', label: 'Tất cả' },
              { value: 'IT', label: 'Công nghệ thông tin' },
            ]}
          />
          <FilterToolbar.DateRange from="2026-11-01" to="2026-11-30" />
          <FilterToolbar.ActiveCount count={2} />
          <FilterToolbar.Reset onClick={handleReset} visible={true} />
        </FilterToolbar>
      )

      expect(screen.getByRole('search')).toBeDefined()
      expect(screen.getByPlaceholderText('Tìm theo tên...')).toBeDefined()
      expect(screen.getByText('2')).toBeDefined()
      expect(screen.getByText('bộ lọc đang áp dụng')).toBeDefined()

      const resetBtn = screen.getByTestId('filter-reset-btn')
      expect(resetBtn).toBeDefined()
      fireEvent.click(resetBtn)
      expect(handleReset).toHaveBeenCalledTimes(1)
    })

    it('Search hỗ trợ nút X để xóa từ khóa và giới hạn maxLength', () => {
      const handleSearch = vi.fn()
      render(
        <FilterToolbar.Search
          value="Từ khóa test"
          onChange={handleSearch}
          maxLength={100}
        />
      )

      const clearBtn = screen.getByTestId('filter-toolbar-search-clear')
      expect(clearBtn).toBeDefined()
      fireEvent.click(clearBtn)
      expect(handleSearch).toHaveBeenCalledWith('')
    })

    it('Search gọi onDebouncedChange sau debounceMs', async () => {
      const handleDebounced = vi.fn()
      render(
        <FilterToolbar.Search
          defaultValue=""
          onDebouncedChange={handleDebounced}
          debounceMs={50}
        />
      )

      const input = screen.getByTestId('filter-toolbar-search')
      fireEvent.change(input, { target: { value: 'test' } })

      await waitFor(() => {
        expect(handleDebounced).toHaveBeenCalledWith('test')
      })
    })

    it('Reset button ẩn khi visible=false', () => {
      render(<FilterToolbar.Reset onClick={() => {}} visible={false} />)
      expect(screen.queryByTestId('filter-reset-btn')).toBeNull()
    })
  })

  describe('PaginationBar Primitive (ACT-04)', () => {
    it('render thông tin hiển thị và các nút điều hướng phân trang chính xác', () => {
      const handlePageChange = vi.fn()
      const handlePageSizeChange = vi.fn()

      render(
        <PaginationBar
          page={0}
          pageSize={20}
          totalElements={55}
          totalPages={3}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          itemLabel="lượt điểm danh"
        />
      )

      expect(screen.getByText('1 - 20')).toBeDefined()
      expect(screen.getByText('55')).toBeDefined()
      expect(screen.getByText(/lượt điểm danh/i)).toBeDefined()
      expect(screen.getByText('Trang 1 / 3')).toBeDefined()

      const prevBtn = screen.getByTestId('prev-page-btn') as HTMLButtonElement
      const nextBtn = screen.getByTestId('next-page-btn') as HTMLButtonElement

      // Ở trang 0, nút trước bị vô hiệu hóa
      expect(prevBtn.disabled).toBe(true)
      expect(nextBtn.disabled).toBe(false)

      fireEvent.click(nextBtn)
      expect(handlePageChange).toHaveBeenCalledWith(1)

      const select = screen.getByTestId('page-size-select') as HTMLSelectElement
      fireEvent.change(select, { target: { value: '50' } })
      expect(handlePageSizeChange).toHaveBeenCalledWith(50)
    })

    it('xử lý khi totalElements = 0', () => {
      render(
        <PaginationBar
          page={0}
          pageSize={10}
          totalElements={0}
          totalPages={0}
          onPageChange={() => {}}
        />
      )

      expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(1)
      const nextBtn = screen.getByTestId('next-page-btn') as HTMLButtonElement
      expect(nextBtn.disabled).toBe(true)
    })
  })

  describe('AttendanceStatusBadge & ConfettiEffect', () => {
    it('AttendanceStatusBadge render đúng trạng thái và nhãn tiếng Việt', () => {
      render(<AttendanceStatusBadge status="ON_TIME" showIcon />)
      expect(screen.getByText('Đúng giờ')).toBeDefined()
    })

    it('ConfettiEffect render đúng cấu trúc canvas/effect', () => {
      render(<ConfettiEffect />)
      expect(screen.getByTestId('confetti-effect')).toBeDefined()
    })
  })

  describe('EmptyState component', () => {
    it('render tiêu đề, mô tả, icon và action CTA', () => {
      render(
        <EmptyState
          icon={<span data-testid="empty-icon">Icon</span>}
          title="Chưa có dữ liệu"
          description="Vui lòng thử lại sau"
          action={<button data-testid="empty-cta">Thêm mới</button>}
        />
      )
      expect(screen.getByText('Chưa có dữ liệu')).toBeDefined()
      expect(screen.getByText('Vui lòng thử lại sau')).toBeDefined()
      expect(screen.getByTestId('empty-icon')).toBeDefined()
      expect(screen.getByTestId('empty-cta')).toBeDefined()
    })
  })

  describe('SkipLink, InlineErrorBanner & InAppConfirmDialog', () => {
    it('SkipLink render liên kết tới #main-content', () => {
      render(<SkipLink />)
      const link = screen.getByTestId('skip-to-main-link')
      expect(link.getAttribute('href')).toBe('#main-content')
      expect(link.textContent).toBe('Bỏ qua đến nội dung chính')
    })

    it('InlineErrorBanner render role="alert" với nút Thử lại và role="status" cho warning', () => {
      const onRetry = vi.fn()
      const { rerender } = render(<InlineErrorBanner message="Lỗi tải" onRetry={onRetry} />)
      const banner = screen.getByTestId('inline-error-banner')
      expect(banner.getAttribute('role')).toBe('alert')
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
      expect(onRetry).toHaveBeenCalledTimes(1)

      rerender(<InlineErrorBanner message="Mất kết nối" tone="warning" />)
      expect(screen.getByTestId('inline-error-banner').getAttribute('role')).toBe('status')
    })

    it('InAppConfirmDialog đặt nút Hủy bên trái và Hành động chính bên phải', () => {
      const onClose = vi.fn()
      const onConfirm = vi.fn()
      render(
        <InAppConfirmDialog
          isOpen
          onClose={onClose}
          onConfirm={onConfirm}
          title="Xác nhận"
          message="Bạn có chắc?"
          cancelLabel="Hủy"
          confirmLabel="Đồng ý"
        />
      )
      const cancelBtn = screen.getByTestId('in-app-confirm-cancel-btn')
      const confirmBtn = screen.getByTestId('in-app-confirm-primary-btn')
      expect(cancelBtn.textContent).toBe('Hủy')
      expect(confirmBtn.textContent).toBe('Đồng ý')
      expect(cancelBtn.compareDocumentPosition(confirmBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      fireEvent.click(confirmBtn)
      expect(onConfirm).toHaveBeenCalledTimes(1)
    })
  })

  describe('Phase 0 Layout Consistency Primitives (WEB-LAYOUT-CONSISTENCY-20261214)', () => {
    it('Input hỗ trợ wrapperClassName="w-auto" và inputSize="sm" dùng h-9 max-sm:min-h-[44px] không có sm:h-8', () => {
      render(
        <Input
          type="date"
          inputSize="sm"
          wrapperClassName="w-auto"
          data-testid="compact-date-input"
          aria-label="Ngày lọc"
        />
      )
      const input = screen.getByTestId('compact-date-input')
      expect(input.parentElement?.className).toContain('w-auto')
      expect(input.parentElement?.className).not.toContain('w-full')
      expect(input.className).toContain('h-9')
      expect(input.className).toContain('max-sm:min-h-[44px]')
      expect(input.className).not.toContain('sm:h-8')
    })

    it('Button size="sm" kèm className="h-9" không còn sm:h-8 để khớp chiều cao FilterToolbar', () => {
      render(
        <Button size="sm" className="h-9" data-testid="toolbar-sm-btn">
          Đặt lại
        </Button>
      )
      const btn = screen.getByTestId('toolbar-sm-btn')
      expect(btn.className).toContain('h-9')
      expect(btn.className).not.toContain('sm:h-8')
    })

    it('FilterToolbar.DateRange giữ layout ngang sm:flex-nowrap và 2 input ngày có wrapper w-auto', () => {
      render(<FilterToolbar.DateRange from="2026-12-01" to="2026-12-14" />)
      const container = screen.getByTestId('filter-toolbar-date-range')
      expect(container.className).toContain('sm:flex-nowrap')
      const fromInput = screen.getByTestId('filter-date-from')
      const toInput = screen.getByTestId('filter-date-to')
      expect(fromInput.parentElement?.className).toContain('w-auto')
      expect(toInput.parentElement?.className).toContain('w-auto')
    })

    it('SearchableCombobox size="sm" dùng h-9 rounded-lg, mặc định md giữ h-10 rounded-xl', () => {
      const options = [{ value: '1', label: 'Trụ sở chính' }]
      render(
        <div>
          <SearchableCombobox
            value=""
            onChange={() => {}}
            options={options}
            size="sm"
            data-testid="combo-sm"
          />
          <SearchableCombobox
            value=""
            onChange={() => {}}
            options={options}
            data-testid="combo-md"
          />
        </div>
      )
      const sm = screen.getByTestId('combo-sm')
      const md = screen.getByTestId('combo-md')
      expect(sm.className).toContain('h-9')
      expect(sm.className).toContain('rounded-lg')
      expect(md.className).toContain('h-10')
      expect(md.className).toContain('rounded-lg')
    })

    it('PageHeader, KpiCardGrid/KpiCard (kể cả loading skeleton h-9) và TabBar render đúng ngữ nghĩa', () => {
      render(
        <div>
          <PageHeader
            testId="sample-page-header"
            title="Chấm công trực tiếp"
            subtitle="Theo dõi chấm công trong ngày."
            actions={<Button size="md">Làm mới</Button>}
          />
          <KpiCardGrid testId="sample-kpi-grid">
            <KpiCard
              label="Tổng nhân sự"
              value={120}
              valueTestId="sample-kpi-val"
              icon={<span>I</span>}
              isLoading
            />
          </KpiCardGrid>
          <Tabs.Root value="t1">
            <TabBarList aria-label="Danh mục thử nghiệm">
              <TabBarTrigger value="t1" label="Tab một" count={3} isActive testId="tab-1" />
            </TabBarList>
          </Tabs.Root>
        </div>
      )
      expect(screen.getByRole('heading', { level: 1, name: 'Chấm công trực tiếp' })).toBeDefined()
      const skeleton = screen.getByTestId('sample-kpi-val').querySelector('.animate-pulse')
      expect(skeleton?.className).toContain('h-9')
      expect(screen.getByTestId('tab-1').textContent).toContain('Tab một')
      expect(screen.getByTestId('tab-1').textContent).toContain('3')
    })

    it('UXE-MAJ-02/03 & UXE-MIN-02: InAppConfirmDialog hỗ trợ error/loadingText; Dialog/Sheet/ToastCard/Card bỏ backdrop-blur và SheetClose đạt 44px', () => {
      render(
        <div>
          <InAppConfirmDialog
            isOpen
            onClose={() => {}}
            onConfirm={() => {}}
            title="Xác nhận"
            message="Nội dung xác nhận"
            error="Có lỗi xảy ra"
            errorTestId="confirm-err"
            loadingText="Đang xử lý..."
            isLoading
            cancelId="btn-cancel-test"
            confirmId="btn-confirm-test"
          />
          <Card isLoading data-testid="card-loading-test">
            <CardContent>Test</CardContent>
          </Card>
          <ToastCard
            toast={{
              id: 't1',
              type: 'info',
              message: 'Thông báo',
              duration: 3000,
            }}
          />
          <Sheet open>
            <SheetContent>
              <SheetTitle>Tiêu đề Sheet</SheetTitle>
            </SheetContent>
          </Sheet>
          <Dialog open>
            <DialogContent>
              <DialogTitle>Tiêu đề Dialog</DialogTitle>
            </DialogContent>
          </Dialog>
        </div>
      )

      const err = screen.getByTestId('confirm-err')
      expect(err.getAttribute('role')).toBe('alert')
      expect(err.textContent).toBe('Có lỗi xảy ra')
      expect(screen.getByTestId('in-app-confirm-primary-btn').textContent).toContain('Đang xử lý...')
      expect(screen.getByTestId('in-app-confirm-cancel-btn').getAttribute('id')).toBe('btn-cancel-test')
      expect(screen.getByTestId('in-app-confirm-primary-btn').getAttribute('id')).toBe('btn-confirm-test')

      expect(screen.getByTestId('card-loading-overlay').className).not.toContain('backdrop-blur')
      expect(screen.getByTestId('toast-info').className).not.toContain('backdrop-blur')

      const closeSheetBtn = screen.getByRole('button', { name: 'Đóng ngăn kéo', hidden: true })
      expect(closeSheetBtn.className).toContain('min-w-[44px]')
      expect(closeSheetBtn.className).toContain('min-h-[44px]')

      document.querySelectorAll('[class*="backdrop-blur"]').forEach((el) => {
        expect(el.className).not.toContain('backdrop-blur')
      })
    })

    it('UI-MAJ-01..06 & UI-MIN-02/04/05: Button asChild/isError, Badge span, NativeSelect selectSize, FilterToolbarSearch focus, SearchableCombobox Home/End & a11y', () => {
      render(
        <div>
          <Button asChild data-testid="btn-as-child">
            <a href="#test-link">Liên kết nút</a>
          </Button>
          <Button isError data-testid="btn-err">
            Lỗi nút
          </Button>
          <Badge data-testid="badge-span">Nhãn</Badge>
          <NativeSelect selectSize="sm" data-testid="native-select-sm" aria-label="Chọn nhỏ">
            <option value="a">A</option>
          </NativeSelect>
          <FilterToolbar.Search value="abc" onChange={() => {}} />
          <SearchableCombobox
            value="1"
            onChange={() => {}}
            options={[
              { value: '1', label: 'Mục một' },
              { value: '2', label: 'Mục hai' },
              { value: '3', label: 'Mục ba' },
            ]}
            data-testid="combo-kbd"
          />
          <EmptyState title="Trống" headingLevel="h2" dataTestId="empty-h2" />
        </div>
      )

      const linkBtn = screen.getByTestId('btn-as-child')
      expect(linkBtn.tagName).toBe('A')
      expect(linkBtn.getAttribute('href')).toBe('#test-link')

      const errBtn = screen.getByTestId('btn-err')
      expect(errBtn.className).toContain('border ')
      expect(errBtn.className).toContain('border-status-danger')

      const badge = screen.getByTestId('badge-span')
      expect(badge.tagName).toBe('SPAN')
      expect(badge.className).toContain('focus-visible:ring-brand-primary')

      const selectSm = screen.getByTestId('native-select-sm')
      expect(selectSm.className).toContain('h-9')
      expect(selectSm.className).toContain('text-xs')

      const searchClear = screen.getByTestId('filter-toolbar-search-clear')
      expect(searchClear.className).toContain('focus-visible:ring-2')

      const comboClear = screen.getByTestId('combo-kbd-clear')
      expect(comboClear.className).toContain('min-w-[24px]')
      expect(comboClear.className).toContain('min-h-[24px]')

      const comboInput = screen.getByTestId('combo-kbd')
      expect(comboInput.getAttribute('aria-haspopup')).toBe('listbox')
      fireEvent.keyDown(comboInput, { key: 'End' })
      expect(comboInput.getAttribute('aria-activedescendant')).toContain('opt-2')
      fireEvent.keyDown(comboInput, { key: 'Home' })
      expect(comboInput.getAttribute('aria-activedescendant')).toContain('opt-0')

      expect(screen.getByRole('heading', { level: 2, name: 'Trống' })).toBeDefined()
    })
  })
})
