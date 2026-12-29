// The accessibility audit's checks (ROADMAP P7-03; docs/adr/0057). Owner decision 20 December
// 2026: WCAG 2.2 level AA, every screen except the dev-only 3D test page.
//
// Each screen state gets:
// - axe-core with the WCAG 2.0, 2.1 and 2.2 A and AA rules (contrast, names, roles, landmarks,
//   target size and the rest axe can judge);
// - reflow (1.4.10): at 320 CSS px wide, the same as 400% zoom on a 1280 px screen, nothing scrolls
//   sideways except content that needs two dimensions (tables and the like, marked data-scroll-x);
// - focus visible (2.4.7) and not hidden (2.4.11): every element the Tab key reaches shows a focus
//   ring and is not covered by something else;
// - zoom never blocked (1.4.4): the viewport tag does not stop pinch zoom.
// Keyboard-only use of the auction itself is covered by the two-season browser test.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

export type Finding = {
  screen: string;
  rule: string;
  impact: string;
  where: string[];
  help: string;
};
export const findings: Finding[] = [];

/** axe-core over the page (or one part of it), WCAG A and AA. */
export async function axe(page: Page, screen: string, include?: string): Promise<Finding[]> {
  // From the top: a page scrolled part of the way has buttons passing under the sticky bar, which axe
  // takes for small ones. focusRing checks that nothing stays covered when focused.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250); // colours have finished changing
  let b = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  if (include) b = b.include(include);
  const r = await b.analyze();
  const found = r.violations.map((v) => ({
    screen,
    rule: v.id,
    impact: v.impact ?? '',
    where: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')}: ${n.failureSummary ?? ''}`),
    help: v.help,
  }));
  findings.push(...found);
  return found;
}

/** Sideways scrolling at 320 px wide, outside regions allowed to scroll (data-scroll-x). */
export async function reflow(page: Page, screen: string): Promise<Finding[]> {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.waitForTimeout(150);
  const wide = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 1)
      out.push(`page is ${document.documentElement.scrollWidth}px wide`);
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
      if (el.closest('[data-scroll-x]')) continue;
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        r.right > window.innerWidth + 1 &&
        getComputedStyle(el).position !== 'fixed'
      )
        out.push(
          `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.dataset.testid ? `[data-testid=${el.dataset.testid}]` : ''} ends at ${Math.round(r.right)}px: ${(el.textContent ?? '').trim().slice(0, 40)}`,
        );
    }
    return out.slice(0, 8);
  });
  if (size) await page.setViewportSize(size);
  const found = wide.length
    ? [
        {
          screen,
          rule: 'reflow-320',
          impact: 'serious',
          where: wide,
          help: 'Content fits 320 CSS px without sideways scrolling (1.4.10)',
        },
      ]
    : [];
  findings.push(...found);
  return found;
}

/** Tab through the page: each stop shows a focus indicator and is not covered. */
export async function focusRing(page: Page, screen: string, stops = 40): Promise<Finding[]> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  const bad: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < stops; i++) {
    await page.keyboard.press('Tab');
    const look = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const id = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}[${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}]`;
        const s = getComputedStyle(el);
        const ring =
          (s.outlineStyle !== 'none' && Number.parseFloat(s.outlineWidth) >= 1) ||
          (s.boxShadow !== 'none' && s.boxShadow !== '') ||
          el.matches(':focus-visible') === false; // focus not shown on purpose only without :focus-visible
        const b = el.getBoundingClientRect();
        const cx = Math.min(Math.max(b.left + b.width / 2, 0), window.innerWidth - 1);
        const cy = Math.min(Math.max(b.top + b.height / 2, 0), window.innerHeight - 1);
        const top = document.elementFromPoint(cx, cy);
        const covered = top !== null && top !== el && !el.contains(top) && !top.contains(el);
        // A visually hidden element (a skip link before focus) has no size; skip it.
        return { id, ring, covered: covered && b.width > 1, onScreen: b.width > 1 };
      });
    let r = await look();
    if (r?.covered) {
      // A live list may have moved since the key was pressed: focus it again and look once more. What
      // is really covered still is.
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      r = await look();
    }
    if (!r) continue;
    if (seen.has(r.id)) break; // wrapped round
    seen.add(r.id);
    if (r.onScreen && !r.ring) bad.push(`${r.id}: no focus indicator`);
    if (r.covered) bad.push(`${r.id}: covered by another element when focused`);
  }
  const found = bad.length
    ? [
        {
          screen,
          rule: 'focus-visible',
          impact: 'serious',
          where: bad.slice(0, 8),
          help: 'Keyboard focus is visible and not hidden (2.4.7, 2.4.11)',
        },
      ]
    : [];
  findings.push(...found);
  return found;
}

/** All checks for one screen state. */
export async function audit(page: Page, screen: string): Promise<void> {
  await axe(page, screen);
  await reflow(page, screen);
  await focusRing(page, screen);
}

export async function zoomAllowed(page: Page): Promise<void> {
  const content = (await page.locator('meta[name=viewport]').getAttribute('content')) ?? '';
  expect(content).not.toMatch(/user-scalable\s*=\s*(no|0)/);
  const max = /maximum-scale\s*=\s*([\d.]+)/.exec(content);
  if (max) expect(Number(max[1])).toBeGreaterThanOrEqual(5);
}

export function report(): string {
  if (!findings.length) return 'no findings';
  return findings
    .map((f) => `[${f.screen}] ${f.rule} (${f.impact}): ${f.help}\n  ${f.where.join('\n  ')}`)
    .join('\n');
}
