import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { getPageTitleForPath } from '@/constants/navigation'

/**
 * Đồng bộ `document.title` theo route hiện hành (WCAG 2.4.2 Page Titled).
 */
export function useDocumentTitle(customTitle?: string) {
  const { pathname } = useLocation()

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.title = customTitle || getPageTitleForPath(pathname)
  }, [pathname, customTitle])
}
