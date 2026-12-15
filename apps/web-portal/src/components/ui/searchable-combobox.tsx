import React, { useState, useRef, useEffect, useId, useMemo } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { cn } from '@/utils/cn'

export interface SearchableComboboxOption {
  value: string
  label: string
  description?: string
}

export interface SearchableComboboxProps {
  id?: string
  value: string
  onChange: (value: string) => void
  options: SearchableComboboxOption[]
  placeholder?: string
  emptyText?: string
  disabled?: boolean
  hasError?: boolean
  size?: 'sm' | 'md'
  'aria-label'?: string
  'aria-invalid'?: boolean | 'true' | 'false'
  'aria-describedby'?: string
  'data-testid'?: string
  className?: string
}

export const SearchableCombobox: React.FC<SearchableComboboxProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Tìm và chọn...',
  emptyText = 'Không có kết quả phù hợp',
  disabled = false,
  hasError = false,
  size = 'md',
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  'data-testid': dataTestId = 'searchable-combobox',
  className,
}) => {
  const generatedId = useId()
  const inputId = id || generatedId
  const listboxId = `${inputId}-listbox`

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  )

  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const listboxRef = useRef<HTMLUListElement>(null)

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.description && opt.description.toLowerCase().includes(q))
    )
  }, [options, query])

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const activeEl = listboxRef.current?.querySelector<HTMLElement>(
      `[data-option-index="${activeIndex}"]`
    )
    activeEl?.scrollIntoView?.({ block: 'nearest' })
  }, [isOpen, activeIndex])

  const displayValue = isOpen ? query : selectedOption?.label ?? ''

  const handleSelectOption = (opt: SearchableComboboxOption) => {
    onChange(opt.value)
    setQuery('')
    setIsOpen(false)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        setActiveIndex(0)
      } else if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev + 1) % filteredOptions.length)
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        setActiveIndex(Math.max(0, filteredOptions.length - 1))
      } else if (filteredOptions.length > 0) {
        setActiveIndex((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length)
      }
    } else if (e.key === 'Home') {
      e.preventDefault()
      if (!isOpen) setIsOpen(true)
      setActiveIndex(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      if (!isOpen) setIsOpen(true)
      setActiveIndex(Math.max(0, filteredOptions.length - 1))
    } else if (e.key === 'Enter' && isOpen) {
      e.preventDefault()
      const picked = filteredOptions[activeIndex]
      if (picked) {
        handleSelectOption(picked)
      }
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault()
      setIsOpen(false)
      setQuery('')
    }
  }

  const activeDescendantId =
    isOpen && filteredOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <div className="relative flex items-center">
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendantId}
          aria-label={ariaLabel ?? placeholder}
          aria-invalid={ariaInvalid ?? (hasError ? 'true' : undefined)}
          aria-describedby={ariaDescribedBy}
          data-testid={dataTestId}
          disabled={disabled}
          value={displayValue}
          placeholder={selectedOption ? selectedOption.label : placeholder}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true)
              setActiveIndex(0)
            }
          }}
          onChange={(e) => {
            setQuery(e.target.value)
            setIsOpen(true)
            setActiveIndex(0)
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            'flex w-full border border-border-subtle bg-white transition-colors placeholder:text-slate-500 focus:outline-hidden focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400',
            size === 'sm'
              ? 'h-9 min-h-0 max-sm:min-h-[44px] rounded-lg pl-3 pr-12 py-1.5 text-xs font-medium text-slate-800 shadow-2xs'
              : 'h-10 min-h-[44px] rounded-lg pl-3.5 pr-14 py-2 text-sm text-slate-900',
            hasError && 'border-status-danger focus:border-status-danger focus:ring-status-danger/20'
          )}
        />
        <div className="absolute right-2 flex items-center gap-1">
          {value && !disabled && (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setQuery('')
                setIsOpen(false)
              }}
              aria-label="Xóa lựa chọn"
              data-testid={`${dataTestId}-clear`}
              className="min-w-[24px] min-h-[24px] max-sm:min-w-[44px] max-sm:min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-md focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-primary cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <ChevronDown
            className="w-4 h-4 text-slate-500 pointer-events-none shrink-0"
            aria-hidden="true"
          />
        </div>
      </div>

      {isOpen && !disabled && (
        <ul
          ref={listboxRef}
          id={listboxId}
          role="listbox"
          data-testid={`${dataTestId}-listbox`}
          className="absolute z-50 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border-subtle bg-white p-1 shadow-lg text-sm"
        >
          {filteredOptions.length === 0 ? (
            <li className="px-3 py-2 text-xs text-slate-500">{emptyText}</li>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.value === value
              const isActive = idx === activeIndex
              return (
                <li
                  key={opt.value}
                  id={`${listboxId}-opt-${idx}`}
                  data-option-index={idx}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    handleSelectOption(opt)
                  }}
                  className={cn(
                    'flex flex-col px-3 py-2 rounded-lg cursor-pointer transition-colors',
                    isActive ? 'bg-brand-light text-brand-dark' : 'text-slate-800 hover:bg-slate-50',
                    isSelected && 'font-semibold'
                  )}
                >
                  <span>{opt.label}</span>
                  {opt.description && (
                    <span className="text-xs text-slate-500">{opt.description}</span>
                  )}
                </li>
              )
            })
          )}
        </ul>
      )}
    </div>
  )
}
