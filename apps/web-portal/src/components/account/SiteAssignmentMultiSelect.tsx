/**
 * Bộ chọn Cơ sở Chính (siteId) & Danh sách Cơ sở được Phép chấm công (allowedSiteIds)
 * (UI-04, FR-19).
 */

import React from 'react'
import { Building2 } from 'lucide-react'
import { Checkbox, Label, NativeSelect } from '@/components/ui'
import type { SiteItem } from '@/types'

export interface SiteAssignmentMultiSelectProps {
  sites: SiteItem[]
  siteId: number | ''
  allowedSiteIds: number[]
  onChangeSiteId: (nextSiteId: number) => void
  onChangeAllowedSiteIds: (nextAllowedIds: number[]) => void
  disabled?: boolean
  error?: string
}

export const SiteAssignmentMultiSelect: React.FC<SiteAssignmentMultiSelectProps> = ({
  sites,
  siteId,
  allowedSiteIds,
  onChangeSiteId,
  onChangeAllowedSiteIds,
  disabled = false,
  error,
}) => {
  const activeSites = sites.filter((s) => s.isActive || s.id === siteId)

  const handlePrimaryChange = (value: string) => {
    const nextId = Number(value)
    if (!Number.isFinite(nextId) || nextId <= 0) return
    onChangeSiteId(nextId)
    if (!allowedSiteIds.includes(nextId)) {
      onChangeAllowedSiteIds([...allowedSiteIds, nextId])
    }
  }

  const handleToggleAllowed = (id: number, checked: boolean) => {
    if (id === siteId) return
    if (checked) {
      onChangeAllowedSiteIds(Array.from(new Set([...allowedSiteIds, id])))
    } else {
      onChangeAllowedSiteIds(allowedSiteIds.filter((item) => item !== id))
    }
  }

  return (
    <div className="space-y-3" data-testid="site-assignment-multiselect">
      <div className="space-y-1.5">
        <Label htmlFor="drawer-site-id" className="block text-xs font-semibold text-text-secondary">
          Cơ sở chính (Primary Site) <span className="text-status-danger">*</span>
        </Label>
        <NativeSelect
          id="drawer-site-id"
          data-testid="drawer-site-id"
          value={siteId === '' ? '' : String(siteId)}
          onChange={(e) => handlePrimaryChange(e.target.value)}
          disabled={disabled || activeSites.length === 0}
          hasError={Boolean(error)}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'drawer-site-id-error' : undefined}
        >
          {activeSites.length === 0 ? (
            <option value="">Chưa có cơ sở khả dụng</option>
          ) : (
            activeSites.map((site) => (
              <option key={site.id} value={String(site.id)}>
                {site.siteName} ({site.siteCode})
              </option>
            ))
          )}
        </NativeSelect>
        {error && (
          <p id="drawer-site-id-error" className="text-xs text-status-danger font-medium">
            {error}
          </p>
        )}
      </div>

      {activeSites.length > 0 && (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>Cơ sở được phép chấm công bổ sung (Allowed Sites)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {activeSites.map((site) => {
              const isPrimary = site.id === siteId
              const isChecked = isPrimary || allowedSiteIds.includes(site.id)
              return (
                <Checkbox
                  key={site.id}
                  id={`allowed-site-${site.id}`}
                  data-testid={`allowed-site-checkbox-${site.id}`}
                  checked={isChecked}
                  disabled={disabled || isPrimary}
                  onChange={(e) => handleToggleAllowed(site.id, e.target.checked)}
                  label={
                    <span className="text-xs font-medium text-slate-800">
                      {site.siteName}{' '}
                      <span className="font-mono text-[11px] text-slate-500">
                        ({site.siteCode})
                      </span>
                      {isPrimary && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                          Chính
                        </span>
                      )}
                    </span>
                  }
                />
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
