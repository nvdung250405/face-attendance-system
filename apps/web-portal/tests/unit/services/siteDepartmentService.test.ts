/**
 * Unit Tests cho SiteDepartmentService (openapi.yaml, FR-11).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type MockAdapter from 'axios-mock-adapter'
import { siteDepartmentService } from '@/services/siteDepartmentService'
import { createMockServer, setupDefaultMockHandlers, mockSiteList, mockDepartmentList } from '../../mocks'

describe('SiteDepartmentService (FR-11, openapi.yaml)', () => {
  let mock: MockAdapter

  beforeEach(() => {
    mock = setupDefaultMockHandlers(createMockServer())
  })

  afterEach(() => {
    mock.restore()
  })

  describe('Sites CRUD', () => {
    it('listSites lấy danh sách cơ sở và hỗ trợ bộ lọc activeOnly', async () => {
      const sites = await siteDepartmentService.listSites(true)
      expect(sites).toEqual(mockSiteList)
      expect(mock.history.get[0]?.url).toBe('/api/v1/admin/sites')
      expect(mock.history.get[0]?.params).toEqual({ activeOnly: true })
    })

    it('createSite gửi POST /api/v1/admin/sites với SitePayload', async () => {
      const created = await siteDepartmentService.createSite({
        siteCode: 'SITE-DN',
        siteName: 'Chi nhánh Đà Nẵng',
        timezone: 'Asia/Ho_Chi_Minh',
        isActive: true,
      })

      expect(created.siteCode).toBe('SITE-DN')
      expect(created.siteName).toBe('Chi nhánh Đà Nẵng')
      expect(mock.history.post[0]?.url).toBe('/api/v1/admin/sites')
    })

    it('updateSite gửi PUT /api/v1/admin/sites/{id}', async () => {
      const updated = await siteDepartmentService.updateSite(1, {
        siteCode: 'SITE-HN',
        siteName: 'Trụ sở Hà Nội - Cập nhật',
        timezone: 'Asia/Ho_Chi_Minh',
        isActive: true,
      })

      expect(updated.id).toBe(1)
      expect(updated.siteName).toBe('Trụ sở Hà Nội - Cập nhật')
      expect(mock.history.put[0]?.url).toBe('/api/v1/admin/sites/1')
    })

    it('patchSite gửi PATCH /api/v1/admin/sites/{id} để bật/tắt trạng thái', async () => {
      const patched = await siteDepartmentService.patchSite(2, { isActive: false })
      expect(patched.id).toBe(2)
      expect(patched.isActive).toBe(false)
      expect(mock.history.patch[0]?.url).toBe('/api/v1/admin/sites/2')
    })

    it('chuẩn hóa lỗi 403 SOD_VIOLATION khi HR_MANAGER cố tạo Site', async () => {
      mock.resetHandlers()
      mock.onPost('/api/v1/admin/sites').reply(403, {
        code: 'SOD_VIOLATION',
        detail: 'Chỉ ADMIN mới được phép tạo cơ sở mới.',
      })

      await expect(
        siteDepartmentService.createSite({
          siteCode: 'SITE-TEST',
          siteName: 'Test',
          timezone: 'Asia/Ho_Chi_Minh',
        })
      ).rejects.toMatchObject({
        statusCode: 403,
        code: 'SOD_VIOLATION',
      })
    })
  })

  describe('Departments CRUD', () => {
    it('listDepartments lấy danh sách phòng ban kèm bộ lọc siteId và activeOnly', async () => {
      const departments = await siteDepartmentService.listDepartments({ siteId: 1, activeOnly: true })
      expect(departments.length).toBe(mockDepartmentList.length)
      expect(mock.history.get[0]?.url).toBe('/api/v1/admin/departments')
      expect(mock.history.get[0]?.params).toEqual({ siteId: 1, activeOnly: true })
    })

    it('createDepartment gửi POST /api/v1/admin/departments', async () => {
      const created = await siteDepartmentService.createDepartment({
        departmentCode: 'QA',
        departmentName: 'Đảm bảo chất lượng',
        siteId: 1,
        isActive: true,
      })

      expect(created.departmentCode).toBe('QA')
      expect(mock.history.post[0]?.url).toBe('/api/v1/admin/departments')
    })

    it('updateDepartment và patchDepartment gọi đúng PUT/PATCH endpoints', async () => {
      const updated = await siteDepartmentService.updateDepartment(4, {
        departmentCode: 'ENG',
        departmentName: 'Phòng Kỹ thuật Phần mềm',
        siteId: 1,
        isActive: true,
      })
      expect(updated.id).toBe(4)
      expect(updated.departmentName).toBe('Phòng Kỹ thuật Phần mềm')
      expect(mock.history.put[0]?.url).toBe('/api/v1/admin/departments/4')

      const patched = await siteDepartmentService.patchDepartment(4, { isActive: false })
      expect(patched.id).toBe(4)
      expect(patched.isActive).toBe(false)
      expect(mock.history.patch[0]?.url).toBe('/api/v1/admin/departments/4')
    })
  })
})
