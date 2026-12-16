import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'

export interface UseUrlFilterStateOptions<T extends Record<string, string>> {
  defaults: T
  replaceKeys?: Array<keyof T>
}

/**
 * Đồng bộ trạng thái bộ lọc / tab / phân trang lên URL query string (UXE-05 / UXE-10).
 * - `replace: false` cho chuyển tab/trang để giữ lịch sử Back/Forward.
 * - `replace: true` cho các key nhập liệu tìm kiếm (`replaceKeys`) để tránh làm loãng lịch sử.
 */
export function useUrlFilterState<T extends Record<string, string>>({
  defaults,
  replaceKeys = [],
}: UseUrlFilterStateOptions<T>) {
  const [searchParams, setSearchParams] = useSearchParams()

  const state = useMemo(() => {
    const result = { ...defaults }
    ;(Object.keys(defaults) as Array<keyof T>).forEach((key) => {
      const paramValue = searchParams.get(String(key))
      if (paramValue !== null) {
        result[key] = paramValue as T[keyof T]
      }
    })
    return result
  }, [defaults, searchParams])

  const setFilterValues = useCallback(
    (patch: Partial<T>, options?: { replace?: boolean }) => {
      const keys = Object.keys(patch) as Array<keyof T>
      const shouldReplace =
        options?.replace ??
        (keys.length > 0 && keys.every((k) => replaceKeys.includes(k)))

      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          keys.forEach((key) => {
            const val = patch[key]
            const defVal = defaults[key]
            if (val === undefined || val === '' || val === defVal) {
              next.delete(String(key))
            } else {
              next.set(String(key), String(val))
            }
          })
          return next
        },
        { replace: shouldReplace }
      )
    },
    [defaults, replaceKeys, setSearchParams]
  )

  const resetFilters = useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        Object.keys(defaults).forEach((key) => {
          next.delete(key)
        })
        return next
      },
      { replace: false }
    )
  }, [defaults, setSearchParams])

  return { state, setFilterValues, resetFilters }
}
