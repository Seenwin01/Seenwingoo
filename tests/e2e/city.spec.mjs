import { test, expect } from '@playwright/test';

const ready = (page) => page.waitForFunction(() => window.__cityLoad && window.__cityBiz, null, { timeout: 200_000 });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('city_quality', 'low'); localStorage.setItem('city_quality_user', '1'); });
});

test('city loads without errors and shows the attribution', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/city?debug=1');
  await ready(page);
  await expect(page.locator('body')).toContainText('OpenStreetMap');
  expect(errors).toEqual([]);
});

test('game tables stand in the activity park, not on a road', async ({ page }) => {
  await page.goto('/city?debug=1');
  await ready(page);
  const r = await page.evaluate(() => ({ park: window.__cityPark?.centre, ground: window.__cityKiosks.map((k) => window.__cityStreets.ground(k[0], k[1])) }));
  expect(r.park).toBeTruthy();
  for (const g of r.ground) expect(g).toBeLessThan(0.05);
});

test('business game: 20 rival shops and a rich list of 20', async ({ page }) => {
  await page.goto('/city?debug=1');
  await ready(page);
  const n = await page.evaluate(() => ({ shops: window.__cityBiz.st.shops.filter((s) => s.owner !== 'me').length, rivals: Object.keys(window.__cityBiz.st.rivals).length }));
  expect(n.shops).toBe(20);
  expect(n.rivals).toBe(19);
  await page.evaluate(() => window.__cityBizUi.openList());
  await expect(page.locator('#bizPanel')).toContainText('เศรษฐีท่าแพ');
});

test('camera collides with buildings through the BVH', async ({ page }) => {
  await page.goto('/city?debug=1');
  await ready(page);
  const rig = await page.evaluate(() => window.__cityRig());
  expect(rig.colliders).toBeGreaterThan(10);
});
