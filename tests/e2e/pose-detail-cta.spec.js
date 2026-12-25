// ============================================================
// PoseArt — Pose detail sheet: Start Session stays reachable
// ------------------------------------------------------------
// The sheet's primary action must be on screen and clickable as soon
// as the sheet opens, without scrolling, at every supported viewport,
// and it must not hide the rest of the sheet's content. Couple poses
// are covered separately because they add the validation panel.
// Steps use visible controls (§24).
// ============================================================
import { test, expect } from '@playwright/test';
import { loginViaForm, skipOnboarding } from './helpers.js';

const VIEWPORTS = [
  { name: '320x568', width: 320, height: 568 },
  { name: '390x844', width: 390, height: 844 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: 'landscape-844x390', width: 844, height: 390 },
];

// `last` is the final block of content in the sheet for that kind of pose.
// Neither pose is the app's default selection (scurve-stand).
const POSES = [
  { kind: 'single', name: 'Power Stance', last: '#detail-tip-wrap' },
  { kind: 'couple', name: 'Close Embrace', last: '#solarize-dossier-panel' },
];

async function openPoseSheet(page, vp, pose) {
  // Sign in and skip the intro at a phone size, then switch: on 320x568 the
  // intro's own Skip link is off screen, which is a separate bug.
  await page.setViewportSize({ width: 390, height: 844 });
  await loginViaForm(page);
  await skipOnboarding(page);
  await expect(page.locator('#screen-home.active')).toBeVisible();
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.locator('[data-testid="fab-library"]').click();
  await expect(page.locator('#screen-library.active')).toBeVisible();
  await page.locator('[data-testid="input-pose-search"]').fill(pose.name);
  await page.locator('#search-results .pose-list > *', { hasText: pose.name }).first().click();
  await expect(page.locator('#pose-detail-sheet.visible')).toBeVisible();
  await expect(page.locator('#detail-title')).toHaveText(pose.name);
  await expect(page.locator(pose.last)).toBeAttached();
  // Wait for the slide-in to finish so geometry is final.
  await page.waitForFunction(() => document.getElementById('pose-detail-sheet')
    .getAnimations().every(a => a.playState !== 'running'));
}

// Scroll the way a user does, so a sheet that cannot be scrolled fails.
async function wheelToEnd(page) {
  const box = await page.locator('#pose-detail-sheet .sheet-body').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 5000);
  await page.waitForTimeout(300);
}

test.describe('Pose detail Start Session button @visual', () => {
  for (const pose of POSES) {
    for (const vp of VIEWPORTS) {
      test(`${pose.kind} pose: on screen without scrolling at ${vp.name}`, async ({ page }) => {
        await openPoseSheet(page, vp, pose);
        const s = await page.evaluate(() => {
          const cta = document.querySelector('[data-testid="btn-start-session-detail"]');
          const sheet = document.getElementById('pose-detail-sheet').getBoundingClientRect();
          const r = cta.getBoundingClientRect();
          const y = r.top + r.height / 2;
          const hits = [0.1, 0.5, 0.9].map((f) => {
            const el = document.elementFromPoint(r.left + r.width * f, y);
            return el === cta || cta.contains(el);
          });
          return {
            scrollTop: document.querySelector('#pose-detail-sheet .sheet-body').scrollTop,
            top: r.top, bottom: r.bottom, left: r.left, right: r.right,
            belowButton: sheet.bottom - r.bottom,
            vw: window.innerWidth, vh: window.innerHeight, hits,
          };
        });
        expect(s.scrollTop).toBe(0);
        expect(s.top).toBeGreaterThanOrEqual(0);
        expect(s.bottom).toBeLessThanOrEqual(s.vh);
        expect(s.left).toBeGreaterThanOrEqual(0);
        expect(s.right).toBeLessThanOrEqual(s.vw);
        expect(s.hits).toEqual([true, true, true]);
        // It is the footer: nothing else sits between it and the sheet's edge.
        expect(s.belowButton).toBeLessThanOrEqual(40);
      });

      test(`${pose.kind} pose: rest of the sheet can be scrolled into view at ${vp.name}`, async ({ page }) => {
        await openPoseSheet(page, vp, pose);
        await wheelToEnd(page);
        const s = await page.evaluate((lastSel) => {
          const last = document.querySelector(lastSel).getBoundingClientRect();
          const footer = document.querySelector('#pose-detail-sheet .sheet-cta').getBoundingClientRect();
          const body = document.querySelector('#pose-detail-sheet .sheet-body');
          return { lastHeight: last.height, gap: footer.top - last.bottom, bodyHeight: body.clientHeight };
        }, pose.last);
        expect(s.lastHeight).toBeGreaterThan(0);
        expect(s.gap).toBeGreaterThanOrEqual(0);
        // The scroll area must stay usable, not be squeezed out.
        expect(s.bodyHeight).toBeGreaterThanOrEqual(120);
      });
    }
  }

  test('keyboard users can scroll the pose details', async ({ page }) => {
    await openPoseSheet(page, { width: 320, height: 568 }, POSES[0]);
    const body = page.locator('#pose-detail-sheet .sheet-body');
    for (let i = 0; i < 10; i++) {
      if (await body.evaluate(el => el === document.activeElement)) break;
      await page.keyboard.press('Tab');
    }
    await expect(body).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(() => body.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
  });

  test('opens session setup for the opened pose when clicked', async ({ page }) => {
    await openPoseSheet(page, { width: 390, height: 844 }, POSES[0]);
    await page.locator('[data-testid="btn-start-session-detail"]').click();
    await expect(page.locator('#screen-session-setup.active')).toBeVisible();
    await expect(page.locator('#setup-pose-name')).toHaveText(POSES[0].name);
  });
});
