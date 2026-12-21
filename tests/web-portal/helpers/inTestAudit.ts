import type { Page } from '@playwright/test';

export interface AuditIssue {
  type:
    | 'GLITCH_TEXT'
    | 'HORIZONTAL_OVERFLOW'
    | 'TOUCH_TARGET_TOO_SMALL'
    | 'CONSOLE_ERROR'
    | 'MODAL_LAYOUT_VIOLATION'
    | 'FILTER_HEIGHT_MISMATCH';
  message: string;
}

export interface AuditResult {
  passed: boolean;
  issues: AuditIssue[];
}

export interface ScreenConfig {
  id: string;
  name: string;
  device?: 'desktop' | 'tablet' | 'mobile';
  checks?: {
    noGlitchText?: boolean;
    noHorizontalOverflow?: boolean;
    checkTouchTarget?: boolean;
    visualDiff?: boolean;
  };
}

const GLITCH_PATTERNS = ['Invalid Date', 'undefined', 'null', '[object Object]', 'NaN'];

export async function runAutomatedAudit(page: Page, config: ScreenConfig): Promise<AuditResult> {
  const issues: AuditIssue[] = [];

  // 1. Quét chuỗi lỗi kỹ thuật thô (Anti-Glitch Text Check)
  if (config.checks?.noGlitchText !== false) {
    const rawText = await page.locator('body').innerText().catch(() => '');
    for (const pattern of GLITCH_PATTERNS) {
      if (rawText.includes(pattern)) {
        // Kiểm tra xem có phải chữ hiển thị trên UI thật không (bỏ qua script/hidden nếu có)
        issues.push({
          type: 'GLITCH_TEXT',
          message: `Phát hiện chuỗi lỗi kỹ thuật thô hiển thị trên UI: "${pattern}"`,
        });
      }
    }
  }

  // 2. Kiểm tra tràn viền ngang trên CẢ desktop lẫn mobile (Horizontal Overflow Check)
  if (config.checks?.noHorizontalOverflow !== false) {
    const isOverflowing = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth + 1;
    }).catch(() => false);

    if (isOverflowing) {
      issues.push({
        type: 'HORIZONTAL_OVERFLOW',
        message: `Giao diện bị tràn viền ngang (${config.device ?? 'desktop'}: scrollWidth > window.innerWidth + 1)`,
      });
    }
  }

  // 3. Đo kích thước vùng chạm cảm ứng WCAG 2.1 AA (Tối thiểu 38-44px)
  if (config.checks?.checkTouchTarget !== false && config.device === 'mobile') {
    const smallTargets = await page.evaluate(() => {
      const elements = Array.from(
        document.querySelectorAll('button:not([aria-hidden="true"]), a:not([aria-hidden="true"]), input[type="checkbox"], input[type="radio"]')
      );
      return elements
        .filter((el) => {
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0' || style.pointerEvents === 'none') return false;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) return false;
          if (el.tagName === 'INPUT') return false;

          // Kiểm tra xem phần tử có bị che khuất bởi backdrop modal/drawer hay không
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;
          if (centerX >= 0 && centerY >= 0 && centerX <= window.innerWidth && centerY <= window.innerHeight) {
            const topEl = document.elementFromPoint(centerX, centerY);
            if (topEl && !el.contains(topEl) && !topEl.contains(el)) {
              return false; // Bị che bởi overlay/backdrop
            }
          }

          return rect.width < 38 || rect.height < 38;
        })
        .map((el) => {
          const rect = el.getBoundingClientRect();
          return `${el.tagName}#${el.id || ''}[${el.getAttribute('data-testid') || ''}](${Math.round(rect.width)}x${Math.round(rect.height)})`;
        });
    }).catch(() => [] as string[]);

    if (smallTargets.length > 0) {
      issues.push({
        type: 'TOUCH_TARGET_TOO_SMALL',
        message: `Phát hiện ${smallTargets.length} phần tử tương tác chưa đạt chuẩn kích thước vùng chạm tối thiểu: ${smallTargets.join(', ')}`,
      });
    }
  }

  // 4. Kiểm định hình học mọi [role="dialog"] đang mở (MODAL_LAYOUT_VIOLATION)
  const modalViolations = await page.evaluate(() => {
    const violations: string[] = [];
    const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));

    for (const dialog of dialogs) {
      const style = window.getComputedStyle(dialog);
      const rect = dialog.getBoundingClientRect();
      if (style.display === 'none' || rect.width <= 0 || rect.height <= 0) {
        continue;
      }

      const id = dialog.getAttribute('data-testid') || dialog.id || 'dialog';

      if (style.position !== 'fixed') {
        violations.push(`${id}: position=${style.position} (expected fixed)`);
      }

      if (
        rect.left < -1 ||
        rect.right > window.innerWidth + 1 ||
        rect.top < -1 ||
        rect.bottom > window.innerHeight + 1
      ) {
        violations.push(
          `${id}: ngoài viewport (left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, top=${Math.round(rect.top)}, bottom=${Math.round(rect.bottom)}, vw=${window.innerWidth}, vh=${window.innerHeight})`
        );
      }

      if (dialog.scrollWidth > dialog.clientWidth + 2) {
        violations.push(`${id}: tràn ngang nội bộ (scrollWidth=${dialog.scrollWidth} > clientWidth=${dialog.clientWidth} + 2)`);
      }

      const buttons = Array.from(dialog.querySelectorAll('button'));
      for (const btn of buttons) {
        const btnStyle = window.getComputedStyle(btn);
        const btnRect = btn.getBoundingClientRect();
        if (btnStyle.display === 'none' || btnStyle.visibility === 'hidden' || btnRect.width <= 0 || btnRect.height <= 0) {
          continue;
        }
        if (btnRect.right > rect.right + 1) {
          const btnId = btn.getAttribute('data-testid') || btn.id || btn.textContent?.trim() || 'button';
          violations.push(`${id} -> button[${btnId}] bị cắt mép phải (btnRight=${Math.round(btnRect.right)} > dialogRight=${Math.round(rect.right)} + 1)`);
        }
      }
    }

    return violations;
  }).catch(() => [] as string[]);

  for (const v of modalViolations) {
    issues.push({
      type: 'MODAL_LAYOUT_VIOLATION',
      message: `Vi phạm hình học hộp thoại [role="dialog"]: ${v}`,
    });
  }

  // 5. Kiểm định thước đo thanh lọc trên desktop (FILTER_HEIGHT_MISMATCH)
  if (config.device !== 'mobile') {
    const filterMismatches = await page.evaluate(() => {
      const mismatches: string[] = [];
      const searchRegions = Array.from(document.querySelectorAll('[role="search"]'));

      for (const region of searchRegions) {
        const controls = Array.from(
          region.querySelectorAll(
            'input:not([type="checkbox"]):not([type="radio"]), [role="combobox"], button:not([data-testid$="-clear"])'
          )
        );
        for (const el of controls) {
          const style = window.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          if (style.display === 'none' || style.visibility === 'hidden' || rect.width <= 0 || rect.height <= 0) {
            continue;
          }
          if (Math.abs(rect.height - 36) > 2) {
            const label = el.getAttribute('data-testid') || el.id || el.tagName;
            mismatches.push(`${label} (${Math.round(rect.width)}x${Math.round(rect.height)}px)`);
          }
        }
      }

      return mismatches;
    }).catch(() => [] as string[]);

    if (filterMismatches.length > 0) {
      issues.push({
        type: 'FILTER_HEIGHT_MISMATCH',
        message: `Chiều cao control trong thanh lọc [role="search"] lệch chuẩn 36px (±2px): ${filterMismatches.join(', ')}`,
      });
    }
  }

  return {
    passed: issues.length === 0,
    issues,
  };
}

export function setupConsoleCollector(page: Page): { getErrors: () => string[] } {
  const errors: string[] = [];
  page.on('pageerror', (err) => {
    errors.push(`Page Error: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Bỏ qua các cảnh báo mạng giả lập ECONNREFUSED khi mock WebSocket, hoặc cảnh báo Permissions policy trình duyệt
      if (
        !text.includes('ECONNREFUSED') &&
        !text.includes('WebSocket connection to') &&
        !text.includes('Failed to load resource: the server responded with a status of 401') &&
        !text.includes('Failed to load resource: the server responded with a status of 502') &&
        !text.includes('Permissions policy violation: unload') &&
        !text.includes("EventSource's response has a MIME type")
      ) {
        errors.push(`Console Error: ${text}`);
      }
    }
  });
  return {
    getErrors: () => errors,
  };
}
