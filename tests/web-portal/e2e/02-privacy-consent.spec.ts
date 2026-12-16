import { test, expect, type Page } from '@playwright/test';
import { setupMockApi } from '../fixtures/mockApi';

/**
 * FAS Privacy & Informed Consent Compliance Test Suite
 * Decree 13/2023 & Decree 356/2025 Verification
 * Dual-Mode: Live Staging or Mock API for fast CI.
 */

const PASSWORD = 'Staging@FAS2026!';
const isCI = !!process.env.CI;

async function navigateViaSidebar(page: Page, href: string) {
  const sidebar = page.locator('[data-testid="sidebar"]');
  await sidebar.waitFor({ state: 'attached', timeout: 5000 });
  if ((await sidebar.getAttribute('data-collapsed')) === 'true') {
    const mobileMenuBtn = page.locator('#header-mobile-menu');
    if (await mobileMenuBtn.isVisible()) {
      await mobileMenuBtn.click();
      await expect(sidebar).toHaveAttribute('data-collapsed', 'false');
    }
  }
  await page.locator(`aside a[href="${href}"]`).click();
}

test.describe('FAS — Privacy & Informed Consent Compliance', () => {
  test.beforeEach(async ({ page }) => {
    if (isCI || process.env.USE_MOCK === 'true') {
      await setupMockApi(page);
      await page.route('**/api/v1/auth/login', async (route) => {
        const postData = route.request().postDataJSON() as Record<string, unknown> | null;
        if (postData?.identifier && !postData.username && !postData.email) {
          await route.fallback({
            postData: JSON.stringify({
              ...postData,
              username: postData.identifier,
              email: postData.identifier,
            }),
          });
          return;
        }
        await route.fallback();
      });
    }
  });

  // ============================================================================
  // 1. PERSONA: PENDING_CONSENT (intern.hung@fas.company.com)
  // ============================================================================
  test.describe('1. PENDING_CONSENT: intern.hung@fas.company.com', () => {
    test('TC-PRIV-01: Quy trình Ký cam kết dữ liệu Nghị định 13/2023, cổng cuộn đáy (scroll-to-bottom gate), mã OTP & QR kích hoạt Kiosk', async ({ page }) => {
      // Step 1: Login as intern.hung
      await page.goto('/login');
      await page.fill('#identifier-input', 'intern.hung@fas.company.com');
      await page.fill('#password-input', PASSWORD);
      await page.click('button[type="submit"]');

      // Directed to employee portal
      await page.waitForURL(/.*\/employee\/.*/, { timeout: 10000 });

      // Navigate to /employee/consent via SPA sidebar to preserve RAM-only session
      await navigateViaSidebar(page, '/employee/consent');
      await page.waitForURL(/.*\/employee\/consent/, { timeout: 10000 });

      // Verify page title and Law 91/2025/QH15 + Decree 356/2025/ND-CP legal notice banner
      await expect(page.getByRole('heading', { name: /sinh trắc học & mã pin/i })).toBeVisible();
      await expect(page.getByText(/91\/2025\/QH15|356\/2025\/NĐ-CP/i).first()).toBeVisible();

      // Verify biometric status is currently Chưa kích hoạt
      await expect(page.locator('[data-testid="biometric-status-inactive"]')).toBeVisible();

      // Open Consent Modal if not already open
      const openModalBtn = page.locator('[data-testid="open-consent-modal-btn"]');
      if (await openModalBtn.isVisible()) {
        await openModalBtn.click();
      }

      // Verify Modal Title & Terms Container
      const consentModal = page.locator('[data-testid="consent-modal"]');
      await expect(consentModal).toBeVisible({ timeout: 5000 });
      await expect(
        consentModal.getByRole('heading', { name: /chấp thuận thu thập & xử lý dữ liệu sinh trắc học/i })
      ).toBeVisible();

      const termsContainer = page.locator('[data-testid="terms-container"]');
      await expect(termsContainer).toBeVisible();
      await expect(termsContainer).toContainText('91/2025/QH15');

      // Verify initial state: Checkbox and Submit button are DISABLED before scrolling
      const checkbox = page.locator('[data-testid="consent-agreement-checkbox"]');
      const submitBtn = page.locator('[data-testid="submit-consent-btn"]');

      await expect(checkbox).toBeDisabled();
      await expect(submitBtn).toBeDisabled();

      // Scroll terms container to bottom (simulating user reading the agreement)
      await termsContainer.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        el.dispatchEvent(new Event('scroll'));
      });

      // After scrolling to bottom, Checkbox must become ENABLED
      await expect(checkbox).toBeEnabled({ timeout: 5000 });
      await checkbox.check({ force: true });
      await expect(checkbox).toBeChecked();

      // Submit button must now be ENABLED
      await expect(submitBtn).toBeEnabled();

      // Click submit to sign digitally
      await submitBtn.click();

      // Verify transition to OTP / QR display step
      await expect(
        consentModal.getByRole('heading', { name: /mã xác nhận kích hoạt tại trạm chấm công/i })
      ).toBeVisible({ timeout: 10000 });
      await expect(page.getByRole('button', { name: /sao chép mã xác nhận/i })).toBeVisible();

      // Verify OTP container displays 6-digit PIN
      const otpElement = page.locator('[data-testid="otp-display-box"]');
      if (await otpElement.isVisible()) {
        const otpText = await otpElement.textContent();
        expect(otpText?.replace(/\s+/g, '')).toMatch(/^\d{6}$/);
      } else {
        await expect(page.getByText(/839\s*201|\d{6}/).first()).toBeVisible();
      }
    });
  });

  // ============================================================================
  // 2. PERSONA: CONSENT_WITHDRAWN (worker.thao@fas.company.com)
  // ============================================================================
  test.describe('2. CONSENT_WITHDRAWN: worker.thao@fas.company.com', () => {
    test('TC-PRIV-02: Vô hiệu hóa sinh trắc học và cho phép mã PIN dự phòng', async ({ page }) => {
      if (isCI || process.env.USE_MOCK === 'true') {
        await page.route('**/api/v1/employee/pin', async (route) => {
          if (route.request().method() === 'GET') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                success: true,
                code: 'OK',
                data: {
                  pinConfigured: true,
                  hasPin: true,
                  isLocked: false,
                  failedAttempts: 0,
                  maxAttempts: 5,
                },
              }),
            });
            return;
          }
          await route.fallback();
        });
      }

      // Step 1: Login as worker.thao
      await page.goto('/login');
      await page.fill('#identifier-input', 'worker.thao@fas.company.com');
      await page.fill('#password-input', PASSWORD);
      await page.click('button[type="submit"]');

      await page.waitForURL(/.*\/employee\/.*/, { timeout: 10000 });

      // Navigate to /employee/consent via SPA sidebar
      await navigateViaSidebar(page, '/employee/consent');
      await page.waitForURL(/.*\/employee\/consent/, { timeout: 10000 });

      // Verify biometric status card shows Chưa đồng thuận (domainLabels NOT_CONSENTED)
      const bioStatus = page.locator('[data-testid="biometric-status-inactive"]');
      await expect(bioStatus).toBeVisible();
      await expect(bioStatus).toHaveText('Chưa đồng thuận');

      // Verify Fallback PIN card is active and configured
      const pinCardTitle = page.getByRole('heading', { name: 'Mã PIN dự phòng (6 chữ số)' });
      await expect(pinCardTitle).toBeVisible();
      await expect(page.getByText('Đã thiết lập')).toBeVisible();
    });

    test('TC-PRIV-03: Trạm Kiosk — Xác thực mã PIN dự phòng cho nhân viên đã rút đồng thuận (worker.thao)', async ({ page }) => {
      await page.goto('/login');
      // Verify worker.thao CAN authenticate via Fallback PIN at Kiosk endpoint
      const result = await page.evaluate(async () => {
        const res = await fetch('/api/v1/kiosk/verify-pin', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Kiosk-Id': 'KIOSK-HN-HQ-01',
            'X-Kiosk-Secret': 'staging-kiosk-token-hn01',
          },
          body: JSON.stringify({
            employeeCode: 'STG-OPS-004',
            pin: '123456',
          }),
        });
        return {
          status: res.status,
          body: await res.json(),
        };
      });
      expect(result.status).toBe(200);
      expect(result.body.code).toBe('PIN_VERIFIED');
      expect(result.body.data.employeeCode).toBe('STG-OPS-004');
    });
  });

  // ============================================================================
  // 3. PERSONA: DPO Governance (dpo.officer@fas.company.com)
  // ============================================================================
  test.describe('3. DPO Governance: dpo.officer@fas.company.com', () => {
    test('TC-PRIV-04: Kiểm tra Nhật ký kiểm toán, Hồ sơ cam kết và Lịch tiêu hủy sinh trắc học 20 ngày (Nghị định 356/2025)', async ({ page }) => {
      // Step A: Login as DPO officer
      await page.goto('/login');
      await page.fill('#identifier-input', 'dpo.officer@fas.company.com');
      await page.fill('#password-input', PASSWORD);
      await page.click('button[type="submit"]');

      await page.waitForURL(/.*\/admin\/.*/, { timeout: 10000 });

      // Navigate to /admin/compliance via SPA sidebar
      await navigateViaSidebar(page, '/admin/compliance');
      await page.waitForURL(/.*\/admin\/compliance/, { timeout: 10000 });

      await expect(page.getByRole('heading', { name: /kiểm toán & tuân thủ/i })).toBeVisible();

      // Verify Tab: Hồ sơ đồng thuận DPO
      const consentsTab = page.locator('[data-testid="tab-dpo-consents"]');
      await expect(consentsTab).toBeVisible();
      await consentsTab.click();

      const consentsTable = page.locator('[data-testid="dpo-consents-table"]');
      await expect(consentsTable).toBeVisible({ timeout: 5000 });

      // Verify Tab: Lịch tiêu hủy sinh trắc học 20 ngày (Luật 91/2025/QH15 & NĐ 356/2025/NĐ-CP)
      const retentionTab = page.locator('[data-testid="tab-retention-schedule"]');
      await expect(retentionTab).toBeVisible();
      await retentionTab.click();

      const retentionTable = page.locator('[data-testid="retention-schedule-table"]');
      await expect(retentionTable).toBeVisible({ timeout: 5000 });

      // Verify STG-OPS-005 (Trần Đình Tuấn - terminated employee) has scheduled 20-day disposal
      await expect(retentionTable.getByText(/STG-OPS-005|Trần Đình Tuấn/i).first()).toBeVisible();
    });
  });
});
