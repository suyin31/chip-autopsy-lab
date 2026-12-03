import { expect, type Page, test } from '@playwright/test';

/**
 * SSR and hydration regressions on the landing page:
 * - Bug 1: the server HTML prints real numbers, never a count-up placeholder `0.0%`.
 * - Bug 2: under `prefers-reduced-motion: reduce` the first client render matches the server
 *   (no hydration mismatch from motion-preference branches), at desktop and phone widths.
 */

const HYDRATION_PATTERN = /hydrat|did not match|server rendered|mismatch/i;

async function collectErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || HYDRATION_PATTERN.test(msg.text())) {
      errors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

test('server HTML carries the real example percent, not a 0.0% placeholder', async ({ request }) => {
  const response = await request.get('/');
  expect(response.ok()).toBe(true);
  const html = await response.text();
  const percent = html.match(/data-testid="landing-example-percent"[^>]*>([^<]*)</);
  expect(percent?.[1]).toBe('93.8%');
  expect(html).not.toMatch(/>0\.0%</);
});

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  for (const width of [1440, 390]) {
    test.describe(`landing (${reducedMotion}, ${width} px)`, () => {
      test.use({ reducedMotion, viewport: { width, height: width === 390 ? 844 : 900 } });

      test('hydrates without console errors or hydration warnings', async ({ page }) => {
        const errors = await collectErrors(page);
        await page.goto('/');
        await expect(page.getByTestId('landing-hero')).toBeVisible();
        await page.waitForLoadState('load');
        // Hydration warnings and recoverable errors log right after hydration
        await page.waitForTimeout(1500);
        expect(errors).toEqual([]);
        if (width === 390) {
          const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
          expect(scrollWidth).toBe(390);
        }
      });
    });
  }
}

test.describe('landing percent below the fold (390 px)', () => {
  test.use({ reducedMotion: 'no-preference', viewport: { width: 390, height: 844 } });

  test('keeps the real value until it scrolls into view, then counts up to it', async ({ page }) => {
    await page.goto('/');
    const percent = page.getByTestId('landing-example-percent');
    await expect(percent).toHaveText('93.8%');
    const top = await percent.evaluate((el) => el.getBoundingClientRect().top);
    test.skip(top < 844, 'the example card starts on screen at this height');
    await page.waitForTimeout(800);
    await expect(percent).toHaveText('93.8%');
    await percent.evaluate((el) => {
      const win = window as Window & { __pct?: string[] };
      win.__pct = [];
      const sample = (): void => {
        win.__pct!.push((el.textContent ?? '').trim());
        if (win.__pct!.length < 90) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
      el.scrollIntoView({ block: 'center' });
    });
    await expect(percent).toHaveAttribute('data-settled', 'true');
    await page.waitForTimeout(1600);
    const values = await page.evaluate(() => (window as Window & { __pct?: string[] }).__pct ?? []);
    expect(values.every((v) => /^\d{1,2}\.\d%$/.test(v))).toBe(true);
    expect(new Set(values).size).toBeGreaterThan(3);
    expect(values.at(-1)).toBe('93.8%');
  });
});
