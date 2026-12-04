const assert = require('node:assert/strict');
const { chromium, webkit } = require(process.env.PANEL_PLAYWRIGHT_PATH);

const base = 'http://127.0.0.1:3000';
const cards = '[data-photo-grid] a[data-media-id]';
const fixtureCount = 5160;
const fixturePassword = 'MediaAudit2026Only';

const mobile = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

async function auditGridPosters(page, allIds) {
  for (const fixture of [1291, 2581, 4387]) {
    const id = String(fixture).padStart(12, '0');
    const selector = `${cards}[data-media-id="${id}"]`;
    const card = page.locator(selector);
    const expectedPath = `/favicons/audit/card-${fixture}.png`;
    await Promise.all([
      page.waitForRequest(request => {
        const url = new URL(request.url());
        return request.resourceType() === 'image' &&
          (url.searchParams.get('url') ?? url.pathname) === expectedPath;
      }, { timeout: 15_000 }),
      card.evaluate(element => window.scrollBy({
        top: element.getBoundingClientRect().top - innerHeight - 350,
        behavior: 'instant',
      })),
    ]);
    const requestedAheadPx = await card.evaluate(element =>
      Math.round(element.getBoundingClientRect().top - innerHeight));
    assert(requestedAheadPx > 0, `Poster ${id} was already in view at request time`);

    const firstScrollTime = await card.evaluate(element => {
      const start = performance.now();
      window.scrollBy({ top: element.getBoundingClientRect().top - 96, behavior: 'instant' });
      return start;
    });
    const index = allIds.indexOf(id);
    const nearbyCards = allIds.slice(index - 30, index + 45)
      .map(nearbyId => `${cards}[data-media-id="${nearbyId}"]`).join(',');
    const decoded = await page.waitForFunction(({ nearbyCards, selector, firstScrollTime }) => {
      const target = document.querySelector(selector);
      const targetImage = target?.querySelector('img');
      const visible = [...document.querySelectorAll(nearbyCards)].filter(element => {
        const rect = element.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight;
      });
      if (!visible.includes(target) || targetImage?.fetchPriority !== 'high' ||
        !visible.every(element => {
          const image = element.querySelector('img');
          return image?.complete && image.naturalWidth > 0;
        })) return false;
      return { visibleCards: visible.length, viewportReadyMs: Math.round(performance.now() - firstScrollTime) };
    }, { nearbyCards, selector, firstScrollTime }, { timeout: 12_000 });
    console.log({ fixture, requestedAheadPx, ...(await decoded.jsonValue()) });
    await decoded.dispose();
  }
}

async function auditGridImageRecovery(page) {
  const selector = `${cards}[data-media-id="000000003200"]`;
  const imagePath = '/favicons/audit/card-3200.png';
  const card = page.locator(selector);
  const matchesImage = url => (url.searchParams.get('url') ?? url.pathname) === imagePath;
  const droppedRoutes = new Set();
  function failInitialRequests(route) {
    const { pathname } = new URL(route.request().url());
    droppedRoutes.add(pathname);
    return route.fulfill({ status: 503 });
  }

  await page.route(matchesImage, failInitialRequests);
  try {
    await card.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await card.locator('img.opacity-0').waitFor({ state: 'attached', timeout: 15_000 });
    assert(droppedRoutes.has('/_next/image') && droppedRoutes.has(imagePath));
  } finally {
    await page.unroute(matchesImage, failInitialRequests);
  }

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.locator(`${selector}[data-media-dormant-link]`).waitFor({ state: 'attached' });
  await card.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForFunction(({ selector, imagePath }) => {
    const image = document.querySelector(selector)?.querySelector('img');
    if (!image?.complete || !image.naturalWidth) return false;
    const source = new URL(image.currentSrc);
    return source.pathname === '/_next/image' && source.searchParams.get('url') === imagePath;
  }, { selector, imagePath }, { timeout: 15_000 });
  console.log({ optimizedImageRecoveredAfterBothRoutesFailed: true });
}

async function auditTouchScroll(page, client) {
  const { x, y, distance } = await page.evaluate(() => {
    const frames = [];
    const startedAt = performance.now();
    const initialY = scrollY;
    const selected = () => [...document.querySelectorAll('[data-media-preview-selected="true"]')]
      .map(element => element.closest('[data-media-id]')?.dataset.mediaId).sort().join(',');
    const initialSelection = selected();
    let touchMoves = 0;
    const countTouchMove = () => { touchMoves++; };
    window.addEventListener('touchmove', countTouchMove, { passive: true });
    let pendingFrame;
    const sample = time => {
      frames.push(time);
      pendingFrame = requestAnimationFrame(sample);
    };
    pendingFrame = requestAnimationFrame(sample);
    window.auditFinishTouchScroll = () => {
      cancelAnimationFrame(pendingFrame);
      window.removeEventListener('touchmove', countTouchMove);
      delete window.auditFinishTouchScroll;
      return {
        movedPx: scrollY - initialY,
        maxFrameGapMs: Math.round(Math.max(0, ...frames.slice(1)
          .map((time, index) => time - frames[index]))),
        longFrames: performance.getEntriesByType('long-animation-frame')
          .filter(frame => frame.startTime >= startedAt).length,
        preservedSelection: selected() === initialSelection,
        touchMoves,
      };
    };
    return { x: innerWidth / 2, y: innerHeight * 0.8, distance: innerHeight * 0.5 };
  });
  let result;
  try {
    await client.send('Input.synthesizeScrollGesture', {
      x, y, yDistance: -distance, speed: 1000, preventFling: true, gestureSourceType: 'touch',
    });
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
  } finally {
    result = await page.evaluate(() => window.auditFinishTouchScroll());
  }
  console.log({ touchScrollAfterBack: result });
  assert(result.touchMoves > 0 && result.movedPx >= distance * 0.7,
    'A vertical touch scroll must advance the grid');
  assert(result.preservedSelection, 'A vertical scroll must preserve Smart Preview selection');
}

async function auditRepeatedGridNavigation(page, allIds, pageRequests) {
  let navigationCycles = 0;
  const initialRequests = pageRequests.length;
  const client = await page.context().newCDPSession(page);
  const readTiming = async () => {
    const { metrics } = await client.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  };
  try {
    await client.send('Performance.enable');
    for (const depth of [0.7, 0.35, 0.85, 0.35, 0.85, 0.7]) {
      const id = allIds[Math.floor(allIds.length * depth)];
      const selector = `${cards}[data-media-id="${id}"]`;
      const anchor = page.locator(selector);
      await anchor.evaluate(link => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForFunction(selector => {
        const link = document.querySelector(selector);
        const image = link?.querySelector('img');
        return image?.complete && image.naturalWidth > 0 &&
          link.getBoundingClientRect().top >= 0;
      }, selector, { timeout: 15_000 });
      await anchor.evaluate(link => Promise.allSettled(link.closest('[data-media-grid-layout-group]')
        .getAnimations({ subtree: true }).filter(animation => animation.animationName === 'media-grid-enter')
        .map(animation => animation.finished)));
      const anchorTop = await anchor.evaluate(link => link.getBoundingClientRect().top);
      await Promise.all([page.waitForURL(url => url.pathname === `/${id}`), anchor.click()]);
      await page.locator(cards).first().waitFor({ state: 'attached' });
      const backStart = await page.evaluate(() => performance.now());
      const backStarted = Date.now();
      await page.goBack();
      await page.waitForURL(url => url.pathname === '/grid');
      const restored = await page.waitForFunction(({ selector, top }) => {
        const link = document.querySelector(selector);
        const image = link?.querySelector('img');
        if (!image?.complete || !image.naturalWidth ||
          document.documentElement.dataset.mediaScrollRestoring) return false;
        const error = Math.abs(link.getBoundingClientRect().top - top);
        return error <= 4 ? { error } : false;
      }, { selector, top: anchorTop }, { timeout: 25_000 }).catch(async error => {
        const current = await page.evaluate(selector => {
          const link = document.querySelector(selector);
          const image = link?.querySelector('img');
          return {
            scrollY, anchorTop: link?.getBoundingClientRect().top,
            dormant: link?.hasAttribute('data-media-dormant-link'),
            imageComplete: image?.complete, imageWidth: image?.naturalWidth,
            restoring: document.documentElement.dataset.mediaScrollRestoring,
            historyRestoration: history.scrollRestoration,
          };
        }, selector);
        console.error({ depth, expectedAnchorTop: anchorTop, current });
        throw error;
      });
      const { error: anchorErrorPx } = await restored.jsonValue();
      await restored.dispose();
      const backMs = Date.now() - backStarted;

      const beforeScroll = await readTiming();
      const scroll = await page.evaluate(async ({ cards, backStart }) => {
        const gaps = [];
        const initialY = scrollY;
        const scrollStart = performance.now();
        let lastFrame = scrollStart;
        for (let index = 0; index < 12; index++) {
          window.scrollBy({ top: 96, behavior: 'instant' });
          const frame = await new Promise(requestAnimationFrame);
          gaps.push(frame - lastFrame);
          lastFrame = frame;
        }
        await new Promise(requestAnimationFrame);
        const longest = phase => phase.sort((a, b) => b.duration - a.duration).slice(0, 2)
          .map(frame => ({
            durationMs: Math.round(frame.duration),
            blockingMs: Math.round(frame.blockingDuration),
            layoutMs: frame.styleAndLayoutStart > 0
              ? Math.round(frame.startTime + frame.duration - frame.styleAndLayoutStart) : 0,
            scripts: frame.scripts.slice().sort((a, b) => b.duration - a.duration).slice(0, 2)
              .map(script => ({
                invoker: script.invoker, functionName: script.sourceFunctionName,
                file: script.sourceURL?.split('/').pop(), position: script.sourceCharPosition,
                durationMs: Math.round(script.duration),
                forcedLayoutMs: Math.round(script.forcedStyleAndLayoutDuration),
              })),
          }));
        const longFrames = performance.getEntriesByType('long-animation-frame');
        return {
          movedPx: scrollY - initialY,
          maxFrameGapMs: Math.round(Math.max(...gaps)),
          cardImages: document.querySelectorAll(`${cards} img`).length,
          cardVideos: document.querySelectorAll(`${cards} video`).length,
          activeEntrances: document.getAnimations().filter(animation =>
            animation.animationName === 'media-grid-enter' && animation.playState === 'running').length,
          longBackFrames: longest(longFrames.filter(frame =>
            frame.startTime >= backStart && frame.startTime < scrollStart)),
          longScrollFrames: longest(longFrames.filter(frame => frame.startTime >= scrollStart)),
        };
      }, { cards, backStart });
      const afterScroll = await readTiming();
      const scrollCosts = Object.fromEntries(['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration']
        .map(name => [name, Math.round((afterScroll[name] - beforeScroll[name]) * 1000)]));
      assert.equal(scroll.movedPx, 1152, 'Back restoration must release scrolling');
      assert(scroll.cardImages > 0 && scroll.cardImages < 300, 'Grid media window must stay bounded');
      assert(scroll.cardVideos < 24, 'Grid must release distant video previews');
      assert(scroll.activeEntrances < 48, 'Keep entrance work scoped after Back');
      await client.send('HeapProfiler.collectGarbage');
      const { nodes, jsEventListeners } = await client.send('Memory.getDOMCounters');
      const sample = { depth, anchorErrorPx, backMs, ...scroll, scrollCosts, nodes, jsEventListeners };
      navigationCycles++;
      console.log(JSON.stringify({ navigationSample: sample }));
      if (navigationCycles === 6) { await auditTouchScroll(page, client); }
    }
  } finally {
    await client.detach();
  }
  console.log({ navigationCycles,
    gridPageRequestsWhileNavigating: pageRequests.length - initialRequests });
}

async function auditPlayback(page, engine) {
  console.log({ engine, audit: 'buffered video startup' });
  let releaseFullVideo;
  const allowFullVideo = new Promise(resolve => { releaseFullVideo = resolve; });
  const playButton = page.getByRole('button', { name: 'Play video', exact: true });
  const preview = 'video[loop][src="/favicons/audit/preview.mp4"]';
  const spinner = page.getByRole('status', { name: /^(Loading|Buffering) video$/ });

  await page.route('**/favicons/audit/full.mp4', async route => {
    await allowFullVideo;
    await route.continue();
  });
  try {
    await page.goto(base + '/000000000001');
    await page.locator(cards).first().waitFor({ state: 'attached' });
    await page.waitForFunction(selector => {
      const video = document.querySelector(selector);
      return video?.readyState >= 2 && video.currentTime > 0 && !video.paused;
    }, preview, { timeout: 25_000 });
    await Promise.all([
      page.waitForRequest('**/favicons/audit/full.mp4', { timeout: 10_000 }),
      spinner.waitFor({ state: 'visible', timeout: 10_000 }),
      playButton.click(),
    ]);
    assert(await page.locator(preview).isVisible());
    const before = await page.locator(preview).evaluate(video => video.currentTime);
    await page.waitForFunction(({ selector, time }) => {
      const video = document.querySelector(selector);
      return video && Math.abs(video.currentTime - time) > 0.1 && !video.paused;
    }, { selector: preview, time: before }, { timeout: 5000 });
    const releasedAt = Date.now();
    releaseFullVideo();
    await page.waitForFunction(() => {
      const video = document.querySelector('video[controls][src="/favicons/audit/full.mp4"]');
      return video?.readyState >= 2 && video.currentTime > 0.15 && !video.paused;
    }, undefined, { timeout: 20_000 });
    await spinner.waitFor({ state: 'hidden' });
    const playbackAfterReleaseMs = Date.now() - releasedAt;
    const relatedCard = page.locator(cards).first();
    await relatedCard.scrollIntoViewIfNeeded();
    await page.waitForFunction(selector => {
      const card = document.querySelector(selector);
      const image = card?.querySelector('img');
      if (!image?.complete || !image.naturalWidth) return false;
      const source = new URL(image.currentSrc);
      return (source.searchParams.get('url') ?? source.pathname).startsWith('/favicons/audit/card-');
    }, cards, { timeout: 15_000 });
    console.log({ engine, previewMovedWhileBuffering: true, fullVideoPlayed: true,
      playbackAfterReleaseMs, relatedImageLoaded: true });
  } finally {
    releaseFullVideo();
    await page.unroute('**/favicons/audit/full.mp4');
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage(mobile);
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
    await auditGridPosters(page, allIds);
    await auditGridImageRecovery(page);

    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForFunction(() => document.documentElement.scrollHeight - innerHeight - scrollY < 5);
    assert(await page.locator(cards).last().evaluate(link => {
      const rect = link.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight + 2;
    }));

    console.log({ reachedBottom: true, signedIn: true });
    await auditRepeatedGridNavigation(page, allIds, pages);
    const storageState = await page.context().storageState();
    await auditPlayback(page, 'Chrome');
    const webkitBrowser = await webkit.launch();
    try {
      const webkitPage = await webkitBrowser.newPage({ ...mobile, storageState });
      await auditPlayback(webkitPage, 'WebKit');
    } finally {
      await webkitBrowser.close();
    }
  } finally {
    await browser.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
