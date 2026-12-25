// ============================================================
// PoseArt — Pose detail sheet: Start Session stays reachable
// ------------------------------------------------------------
// The sheet's primary action must be on screen and clickable as soon
// as the sheet opens, without scrolling, at every supported viewport,
// and it must not hide the end of the instructions or tip.
// All steps use visible controls (§24).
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

async function openFirstPoseSheet(page, vp) {
  // Sign in and skip the intro at a phone size, then switch: on 320x568 and
  // landscape the intro's own buttons are off screen, which is a separate bug.
  await page.setViewportSize({ width: 390, height: 844 });
  await loginViaForm(page);
  await skipOnboarding(page);
  await expect(page.locator('#screen-home.active')).toBeVisible();
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.locator('[data-testid="fab-library"]').click();
  await expect(page.locator('#screen-library.active')).toBeVisible();
  await page.locator('[data-testid="input-pose-search"]').fill('standing');
  await page.locator('#search-results .pose-list > *').first().click();
  await expect(page.locator('#pose-detail-sheet.visible')).toBeVisible();
  // Wait for the slide-in to finish so geometry is final.
  await page.waitForFunction(() => {
    const el = document.getElementById('pose-detail-sheet');
    return el.getAnimations().every(a => a.playState !== 'running');
  });
}

test.describe('Pose detail Start Session button @visual', () => {
  for (const vp of VIEWPORTS) {
    test(`is on screen without scrolling at ${vp.name}`, async ({ page }) => {
      await openFirstPoseSheet(page, vp);

      const state = await page.evaluate(() => {
        const cta = document.querySelector('[data-testid="btn-start-session-detail"]');
        const body = document.querySelector('#pose-detail-sheet .sheet-body');
        const r = cta.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          bodyScrollTop: body.scrollTop,
          top: r.top, bottom: r.bottom, left: r.left, right: r.right,
          vw: window.innerWidth, vh: window.innerHeight,
          receivesClick: top === cta || cta.contains(top),
        };
      });
      expect(state.bodyScrollTop).toBe(0);
      expect(state.top).toBeGreaterThanOrEqual(0);
      expect(state.bottom).toBeLessThanOrEqual(state.vh);
      expect(state.left).toBeGreaterThanOrEqual(0);
      expect(state.right).toBeLessThanOrEqual(state.vw);
      expect(state.receivesClick).toBe(true);
    });

    test(`does not cover the end of the content at ${vp.name}`, async ({ page }) => {
      await openFirstPoseSheet(page, vp);

      const gap = await page.evaluate(() => {
        const body = document.querySelector('#pose-detail-sheet .sheet-body');
        body.scrollTop = body.scrollHeight;
        const tip = document.getElementById('detail-tip-wrap').getBoundingClientRect();
        const cta = document.querySelector('[data-testid="btn-start-session-detail"]').getBoundingClientRect();
        return { gap: cta.top - tip.bottom, bodyHeight: body.clientHeight };
      });
      expect(gap.gap).toBeGreaterThanOrEqual(0);
      // The scroll area must stay usable, not be squeezed out by the button.
      expect(gap.bodyHeight).toBeGreaterThanOrEqual(120);
    });
  }

  test('opens session setup for the pose when clicked', async ({ page }) => {
    await openFirstPoseSheet(page, { width: 390, height: 844 });
    const name = (await page.locator('#detail-title').textContent()).trim();
    await page.locator('[data-testid="btn-start-session-detail"]').click();
    await expect(page.locator('#screen-session-setup.active')).toBeVisible();
    await expect(page.locator('#setup-pose-name')).toHaveText(name);
  });
});
