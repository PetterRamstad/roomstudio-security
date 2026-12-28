import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { fixtureReport } from '../src/test/fixture';

const ROUTES = [
  { hash: '#/', title: 'Overview | RoomStudio Security' },
  { hash: '#/findings', title: 'Findings | RoomStudio Security' },
  { hash: '#/findings/RS-001', title: 'RS-001 | RoomStudio Security' },
  { hash: '#/pipeline', title: 'Pipeline | RoomStudio Security' },
  { hash: '#/threat-model', title: 'Threat model | RoomStudio Security' },
  { hash: '#/current-threats', title: 'Current threats | RoomStudio Security' },
  { hash: '#/methodology', title: 'Methodology | RoomStudio Security' },
  { hash: '#/no-such-page', title: 'Page not found | RoomStudio Security' },
];

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/** Records console errors, uncaught exceptions and failed or 4xx/5xx requests. */
function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  page.on('dialog', (d) => {
    problems.push(`dialog opened: ${d.message()}`);
    void d.dismiss();
  });
  return problems;
}

async function open(page: Page, hash: string) {
  await page.goto(`./${hash}`);
  await expect(page.locator('.site-footer time')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
}

/**
 * Jumps to the bottom of the page so every scroll-reveal card has faded in before axe looks.
 * One jump is enough: reveal.ts shows every card that has been scrolled to or past.
 */
async function revealEverything(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('.reveal:not(.is-visible)')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700); // the reveal transition is 0.6 s
}

for (const width of [1024, 390]) {
  for (const route of ROUTES) {
    test(`${route.hash} has no horizontal overflow at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, route.hash);
      await revealEverything(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}

for (const route of ROUTES) {
  test(`${route.hash} loads cleanly and has no axe violations`, async ({ page }) => {
    const problems = watchForProblems(page);
    await open(page, route.hash);
    await expect(page).toHaveTitle(route.title);
    await revealEverything(page);
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    const summary = results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
    expect(summary).toEqual([]);
    expect(problems).toEqual([]);
  });
}

test('Tab from the top reaches the skip link, then the nav, then main content', async ({ page }) => {
  await open(page, '#/');
  const where = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return 'body';
      if (el.classList.contains('skip-link')) return 'skip';
      if (el.closest('nav')) return 'nav';
      if (el.closest('main')) return 'main';
      if (el.closest('header')) return 'header';
      return 'other';
    });

  await page.keyboard.press('Tab');
  expect(await where()).toBe('skip');

  const seen: string[] = [];
  for (let i = 0; i < 20 && !seen.includes('main'); i++) {
    await page.keyboard.press('Tab');
    seen.push(await where());
  }
  expect(seen).toContain('nav');
  expect(seen).toContain('main');
  expect(seen.indexOf('nav')).toBeLessThan(seen.indexOf('main'));
  expect(seen.slice(0, seen.indexOf('nav')).every((s) => s === 'header')).toBe(true);
});

test('the skip link moves focus to main content without changing the route', async ({ page }) => {
  await open(page, '#/pipeline');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('main');
  expect(new URL(page.url()).hash).toBe('#/pipeline');
});

test('the data-flow diagram zooms and pans with the keyboard', async ({ page }) => {
  await open(page, '#/threat-model');
  const region = page.getByRole('region', { name: /Data-flow diagram, scrollable/ });
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(page.locator('.diagram__img')).toHaveCSS('transform', /matrix\(1\.5, 0, 0, 1\.5/);
  await region.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

for (const hash of ['#/methodology', '#/pipeline', '#/']) {
  test(`${hash}: cards scrolled past in one jump are revealed, not left hidden`, async ({ page }) => {
    await open(page, hash);
    // A jump (End key, scrollTo, an anchor) can carry a card from below the viewport to above it
    // without it ever intersecting, so the observer alone would never reveal it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('.reveal:not(.is-visible)')).toHaveCount(0);
  });
}

test('the footer button pauses and plays the moving background (WCAG 2.2.2)', async ({ page }) => {
  // Keep adaptive quality from ever judging the frames: with software WebGL it may otherwise
  // fall back to a still frame and hide the button mid-test. Count animation frames as well.
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0;
    const raf = window.requestAnimationFrame.bind(window);
    const w = window as unknown as { __frames: number; __raf: typeof requestAnimationFrame };
    w.__frames = 0;
    w.__raf = raf; // uncounted, for the test's own waits
    window.requestAnimationFrame = (cb) => {
      w.__frames += 1;
      return raf(cb);
    };
  });
  const problems = watchForProblems(page);
  await open(page, '#/methodology');
  await expect(page.locator('canvas.bg-canvas.is-live')).toHaveCount(1);
  const button = page.getByRole('contentinfo').getByRole('button', { name: 'Pause background' });
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  const frames = () => page.evaluate(() => (window as unknown as { __frames: number }).__frames);
  // Two animation frames, without counting them: anything scheduled before the sample has run.
  const settle = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const raf = (window as unknown as { __raf: typeof requestAnimationFrame }).__raf;
          raf(() => raf(() => resolve()));
        }),
    );
  // Reveal the cards first: their scroll handling also uses animation frames.
  await revealEverything(page);

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await settle();
  const paused = await frames();
  await page.waitForTimeout(500);
  expect(await frames()).toBe(paused);

  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(frames).toBeGreaterThan(paused);
  expect(problems).toEqual([]);
});

test('the pause button is absent with reduced motion, because nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '#/');
  await expect(page.locator('canvas.bg-canvas.is-live')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Pause background' })).toHaveCount(0);
});

test.describe('with a report that tries to leak or inject', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/data/report.json', (route) => route.fulfill({ json: fixtureReport() }));
  });

  test('a withheld finding shows only id, severity and status', async ({ page }) => {
    const problems = watchForProblems(page);
    for (const hash of ['#/', '#/findings', '#/findings/RS-002']) {
      await open(page, hash);
      const text = await page.locator('main').innerText();
      expect(text).not.toContain('SECRET');
      expect(text).not.toContain('test_secret_name');
      // Its found date is a detail too, in visible text or the charts' hidden tables.
      expect(await page.locator('main').textContent()).not.toContain('2026-12-18');
      // The whole document too: attributes, the head and the footer, not only visible text.
      const html = await page.content();
      for (const secret of ['SECRET', 'test_secret_name', 'secret-advisory', '2026-12-18']) {
        expect(html, `${hash} leaks ${secret}`).not.toContain(secret);
      }
    }
    await expect(page.getByRole('heading', { level: 1, name: 'RS-002' })).toBeVisible();
    await expect(page.getByText('Details withheld until fixed')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('HTML in a finding body renders as text and never runs', async ({ page }) => {
    const problems = watchForProblems(page);
    await open(page, '#/findings/RS-003');
    await expect(page.getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    await expect(page.getByText(/<script>alert\(1\)<\/script>/)).toBeVisible();
    expect(await page.locator('main script, main img[src="x"]').count()).toBe(0);
    expect(problems).toEqual([]);
  });

  test('populated pipeline and threat model pages have no axe violations', async ({ page }) => {
    // Add the statuses the base fixture lacks: an informational Scorecard chip and a hypothesis under review.
    const report = fixtureReport();
    report.pipeline.push({
      id: 'scorecard',
      name: 'OpenSSF Scorecard',
      category: 'supply-chain',
      status: 'info',
      summary: 'Score 7.4 out of 10 across 3 checks.',
      counts: { score: 7.4, checks: 3 },
      gate: 'report-only',
      details_url: 'https://github.com/PetterRamstad/roomstudio-security/actions',
    });
    report.hypotheses[1]!.status = 'under-review';
    await page.route('**/data/report.json', (route) => route.fulfill({ json: report }));
    for (const hash of ['#/pipeline', '#/threat-model', '#/findings/RS-001']) {
      await open(page, hash);
      await revealEverything(page);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations.map((v) => `${hash} ${v.id}`)).toEqual([]);
    }
    await open(page, '#/pipeline');
    await expect(page.locator('.chip--info')).toHaveText('Score 7.4 of 10');
    await open(page, '#/threat-model');
    await expect(page.locator('.chip--hyp-under-review')).toHaveText('Under review');
  });
});
