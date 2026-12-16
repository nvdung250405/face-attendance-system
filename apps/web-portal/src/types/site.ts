/**
 * Hợp đồng dữ liệu Cơ sở (Site), Phòng ban (Department) & Phân trang chuẩn OpenAPI
 * (FR-11, openapi.yaml).
 */

export interface PageMeta {
  readonly page: number
  readonly size: number
  readonly totalElements: number
  readonly totalPages: number
  readonly first: boolean
  readonly last: boolean
}

export interface PagedResponse<T> extends PageMeta {
  readonly content: T[]
}

export interface SiteItem {
  readonly id: number
  readonly siteCode: string
  readonly siteName: string
  readonly timezone: string
  readonly isActive: boolean
}

export interface SitePayload {
  siteCode?: string
  siteName: string
  timezone: string
  isActive?: boolean
}

export interface SitePatchPayload {
  siteName?: string
  timezone?: string
  isActive?: boolean
}

export interface DepartmentItem {
  readonly id: number
  readonly departmentCode: string
  readonly departmentName: string
  readonly siteId?: number | null
  readonly isActive: boolean
}

export interface DepartmentPayload {
  departmentCode?: string
  departmentName: string
  siteId?: number | null
  isActive?: boolean
}

export interface DepartmentPatchPayload {
  departmentName?: string
  siteId?: number | null
  isActive?: boolean
}
