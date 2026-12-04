const assert = require('node:assert/strict');
const { chromium } = require(process.env.PANEL_PLAYWRIGHT_PATH);

const base = 'http://127.0.0.1:3000';
const cards = '[data-photo-grid] a[data-media-id]';
const fixtureCount = 5160;
const fixturePassword = 'MediaAudit2026Only';

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await page.addInitScript(() => {
      window.auditFeedFinished = false;
      window.addEventListener('media-feed-exhausted', () => { window.auditFeedFinished = true; });
    });
    await page.goto(base + '/setup');
    await page.locator('#name').fill('Browser Audit');
    await page.locator('#email').fill('browser-audit@example.invalid');
    await page.locator('#password').fill(fixturePassword);
    await page.locator('#confirmPassword').fill(fixturePassword);
    await Promise.all([
      page.waitForURL(/\/admin(?:\/|$)/, { timeout: 60_000 }),
      page.getByRole('button', { name: 'Create super admin' }).click(),
    ]);
    const session = await page.request.get(base + '/api/auth/session');
    assert.equal(session.ok(), true);
    assert.equal((await session.json()).user?.role, 'superadmin');

    const pages = [];
    page.on('response', response => {
      if (new URL(response.url()).pathname === '/api/media/grid-page') pages.push(response.status());
    });
    const start = Date.now();
    await page.goto(base + '/grid');
    await page.waitForFunction(({ selector, count }) =>
      window.auditFeedFinished && document.querySelectorAll(selector).length === count,
    { selector: cards, count: fixtureCount }, { timeout: 100_000 });
    assert(pages.length > 1 && pages.every(status => status === 200));
    const allIds = await page.locator(cards).evaluateAll(links => links.map(link => link.dataset.mediaId));
    assert.equal(new Set(allIds).size, fixtureCount);
    console.log({ loadedCards: allIds.length, pageRequests: pages.length, loadMs: Date.now() - start });

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight - scrollY < 5);
    assert(await page.locator(cards).last().evaluate(link => {
      const rect = link.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight + 2;
    }));

    const id = allIds[Math.floor(fixtureCount * 0.7)];
    const anchor = page.locator(`${cards}[data-media-id="${id}"]`);
    await anchor.evaluate(link => link.scrollIntoView({ block: 'center' }));
    await page.waitForFunction(selector => {
      const link = document.querySelector(selector);
      return link && !link.hasAttribute('data-media-dormant-link') &&
        link.querySelector('img')?.complete && link.querySelector('img')?.naturalWidth > 0;
    }, `${cards}[data-media-id="${id}"]`, { timeout: 45_000 });
    await anchor.evaluate(link => Promise.allSettled(link.closest('[data-media-grid-layout-group]')
      .getAnimations({ subtree: true }).map(animation => animation.finished)));
    const anchorTop = await anchor.evaluate(link => link.getBoundingClientRect().top);
    await Promise.all([
      page.waitForURL(url => url.pathname.endsWith('/' + id)),
      anchor.click(),
    ]);
    await page.goBack();
    await page.waitForURL(url => url.pathname === '/grid');
    await page.waitForFunction(({ selector, top }) => {
      const link = document.querySelector(selector);
      return link && Math.abs(link.getBoundingClientRect().top - top) <= 4 &&
        !document.documentElement.dataset.mediaScrollRestoring;
    }, { selector: `${cards}[data-media-id="${id}"]`, top: anchorTop }, { timeout: 50_000 });
    console.log({ reachedBottom: true, signedIn: true, restoredDeepCard: true });
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error.message); process.exitCode = 1; });
