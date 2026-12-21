import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.BOOTSTRAP_ADMIN_EMAIL || 'admin@fas.com';
const ADMIN_PASSWORD = process.env.BOOTSTRAP_ADMIN_PASSWORD || 'Admin@123456';

test.describe('FAS Web Portal — Live Full-Stack E2E (0 Mock API)', () => {
  test('Đăng nhập thật, tạo cơ sở tự cấp mã SITE-* và kiểm tra chấm công thực từ Kiosk', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: Array<{ url: string; status: number }> = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Bỏ qua cảnh báo Permissions-Policy nội bộ của Chromium đối với sockjs-client
        if (!text.includes('Permissions policy violation: unload')) {
          consoleErrors.push(text);
        }
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 500) {
        serverErrors.push({ url: res.url(), status: res.status() });
      }
    });

    // 1. Đăng nhập thật tại /login qua Nginx Proxy -> Spring Boot Backend -> PostgreSQL
    await page.goto('/login');
    await expect(page.getByTestId('identifier-input')).toBeVisible();
    await page.getByTestId('identifier-input').fill(ADMIN_EMAIL);
    await page.getByTestId('password-input').fill(ADMIN_PASSWORD);

    const [loginResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST'
      ),
      page.getByTestId('login-submit-btn').click(),
    ]);
    expect(loginResponse.status()).toBe(200);
    await page.waitForURL('**/admin/dashboard', { timeout: 15000 });

    // 2. Điều hướng SPA sang /admin/sites qua Sidebar -> mở modal thêm cơ sở -> xác nhận tự cấp mã
    await page.locator('[data-testid="sidebar"] a[href="/admin/sites"]').click();
    await page.waitForURL('**/admin/sites', { timeout: 15000 });
    await expect(page.getByTestId('admin-sites-view')).toBeVisible();
    await page.getByTestId('btn-add-site').click();

    const modal = page.getByTestId('site-form-drawer');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('site-code-preview')).toBeVisible();
    await expect(page.getByTestId('site-code-input')).toHaveCount(0);

    const uniqueSuffix = Date.now().toString(36).toUpperCase();
    const siteName = `Co So Live ${uniqueSuffix}`;
    await page.getByTestId('site-name-input').fill(siteName);

    const [createSiteResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/admin/sites') && res.request().method() === 'POST'
      ),
      page.getByTestId('site-form-submit').click(),
    ]);
    expect(createSiteResponse.status()).toBe(201);
    const createdSite = (await createSiteResponse.json()) as {
      id: number;
      siteCode: string;
      siteName: string;
    };
    expect(createdSite.siteCode).toMatch(/^SITE-/);

    const sitesTable = page.getByTestId('sites-table');
    await expect(sitesTable).toContainText(siteName);
    await expect(sitesTable).toContainText(createdSite.siteCode);

    // 3. Điều hướng SPA sang /admin/attendance -> xác nhận dữ liệu chấm công thật từ Backend & SearchableCombobox
    await page.locator('[data-testid="sidebar"] a[href="/admin/attendance"]').click();
    await page.waitForURL('**/admin/attendance', { timeout: 15000 });
    await expect(page.getByTestId('admin-attendance-view')).toBeVisible();

    const attendanceTable = page.getByTestId('live-attendance-table');
    await expect(attendanceTable).toBeVisible();
    await expect(page.locator('[data-testid^="attendance-row-"]').first()).toBeVisible({
      timeout: 15000,
    });

    // Thao tác SearchableCombobox lọc theo cơ sở vừa tạo rồi xóa bộ lọc
    const siteCombobox = page.getByTestId('filter-site-select');
    await expect(siteCombobox).toBeVisible();
    await siteCombobox.click();
    const siteListbox = page.getByTestId('filter-site-select-listbox');
    await expect(siteListbox).toBeVisible();
    await siteListbox.getByRole('option', { name: new RegExp(createdSite.siteCode) }).click();

    await expect(page.getByTestId('filter-site-select-clear')).toBeVisible();
    await page.getByTestId('filter-site-select-clear').click();
    await expect(page.locator('[data-testid^="attendance-row-"]').first()).toBeVisible({
      timeout: 15000,
    });

    // 4. Khẳng định 0 console.error, 0 pageerror, 0 response >= 500 trong suốt phiên
    expect(consoleErrors, `Console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join(' | ')}`).toEqual([]);
    expect(serverErrors, `Server 5xx errors: ${JSON.stringify(serverErrors)}`).toEqual([]);
  });
});
