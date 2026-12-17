import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium, request as pwRequest } from 'playwright';
import {
  assertAuthorizedVercelDeploymentMetadata,
  assertSafePreviewTarget,
  authenticatePreviewContext,
  getEnvPreviewSecrets,
  inspectVercelDeploymentViaCli,
  redactSecrets,
  resolveOriginScopedPreviewCookies,
} from './lib/previewAuth.mjs';

const SYNTHETIC_BYPASS_TOKEN = 'synthetic-test-bypass-token-not-real';

function listenServer(handler, host) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, host, () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

test('assertSafePreviewTarget rejects production domains, aliases, unrelated Vercel projects, loopback without test opt-in, and inline _vercel_share URLs', () => {
  for (const prodUrl of [
    'https://tmraicarcare.com',
    'https://tmraicarcare.com.',
    'https://staging.tmraicarcare.com',
    'https://www.tmraicarcare.com/',
    'https://tmraicarcare.vercel.app',
    'https://tmraicarcare-balashanmugam-ss-projects-171c4097.vercel.app',
    'https://tmraicarcare-git-main-balashanmugam-ss-projects-171c4097.vercel.app',
  ]) {
    assert.throws(() => assertSafePreviewTarget(prodUrl, { allowCredentialedAuth: true }), `Should reject ${prodUrl}`);
  }

  for (const badHost of [
    'http://tmraicarcare-abc123-balashanmugam-ss-projects-171c4097.vercel.app',
    'https://other-project-abc.vercel.app',
    'https://tmraicarcare-evil.vercel.app',
    'https://example.com',
    'http://127.0.0.1:4173',
    'http://localhost:4173',
  ]) {
    assert.throws(() => assertSafePreviewTarget(badHost, { allowCredentialedAuth: true }), `Should reject ${badHost}`);
  }

  assert.throws(() =>
    assertSafePreviewTarget('https://tmraicarcare-abc123-balashanmugam-ss-projects-171c4097.vercel.app/?_vercel_share=leakme', {
      allowCredentialedAuth: false,
    })
  );

  assert.equal(
    assertSafePreviewTarget('https://tmraicarcare-9y7kc4hx7-balashanmugam-ss-projects-171c4097.vercel.app/', {
      allowCredentialedAuth: true,
    }),
    'https://tmraicarcare-9y7kc4hx7-balashanmugam-ss-projects-171c4097.vercel.app'
  );
  assert.equal(
    assertSafePreviewTarget('http://127.0.0.1:4173', {
      allowCredentialedAuth: true,
      allowSyntheticLoopbackTest: true,
    }),
    'http://127.0.0.1:4173'
  );
});

test('assertAuthorizedVercelDeploymentMetadata enforces TMR project identity and non-production target', () => {
  const validPreview = 'https://tmraicarcare-go2sb2i6n-balashanmugam-ss-projects-171c4097.vercel.app';
  assert.equal(
    assertAuthorizedVercelDeploymentMetadata(validPreview, {
      name: 'tmraicarcare',
      target: 'preview',
      url: validPreview,
    }),
    true
  );

  assert.throws(() =>
    assertAuthorizedVercelDeploymentMetadata(validPreview, {
      name: 'unrelated-project',
      target: 'preview',
      url: validPreview,
    }),
    /does not match/
  );
  assert.throws(() =>
    assertAuthorizedVercelDeploymentMetadata(validPreview, {
      name: 'tmraicarcare',
      target: 'production',
      url: validPreview,
    }),
    /production target/
  );
  assert.throws(() =>
    assertAuthorizedVercelDeploymentMetadata(validPreview, {
      name: 'tmraicarcare',
      target: 'preview',
      url: 'https://tmraicarcare-different-balashanmugam-ss-projects-171c4097.vercel.app',
    }),
    /absent from verified deployment metadata/
  );
});

test('redactSecrets strips bypass secrets, JSON-quoted headers, _vercel_jwt cookies, and _vercel_share parameters', () => {
  const shareUrl = 'https://tmr-abc.vercel.app/?_vercel_share=share%2Fsecret123';
  const envSecrets = getEnvPreviewSecrets({
    VERCEL_AUTOMATION_BYPASS_SECRET: SYNTHETIC_BYPASS_TOKEN,
    VERCEL_SHARE_URL: shareUrl,
  });
  const dirty = JSON.stringify({
    url: shareUrl,
    headers: { 'x-vercel-protection-bypass': SYNTHETIC_BYPASS_TOKEN },
    cookie: '_vercel_jwt=synthetic-jwt-cookie-value; Path=/',
    rawShareToken: 'share/secret123',
  });
  const clean = redactSecrets(dirty, envSecrets);
  assert.equal(clean.includes('secret123'), false);
  assert.equal(clean.includes('share/secret123'), false);
  assert.equal(clean.includes('synthetic-jwt-cookie-value'), false);
  assert.equal(clean.includes(SYNTHETIC_BYPASS_TOKEN), false);
  assert.ok(clean.includes('[REDACTED]'));
});

test('authenticatePreviewContext isolates bypass credentials from external resources and cross-origin redirects', async () => {
  const externalLogs = [];
  const previewLogs = [];

  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  };
  const makeExternalHandler = () => (req, res) => {
    externalLogs.push({
      method: req.method,
      url: req.url,
      bypass: req.headers['x-vercel-protection-bypass'] || null,
      setCookieHdr: req.headers['x-vercel-set-bypass-cookie'] || null,
      cookie: req.headers['cookie'] || null,
    });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (req.url === '/style.css') {
      res.writeHead(200, { ...cors, 'Content-Type': 'text/css' });
      res.end('body { color: #fff; }');
      return;
    }
    if (req.url === '/pixel.png') {
      res.writeHead(200, { ...cors, 'Content-Type': 'image/png' });
      res.end(Buffer.from('89504e470d0a1a0a', 'hex'));
      return;
    }
    if (req.url === '/ext.js') {
      res.writeHead(200, { ...cors, 'Content-Type': 'application/javascript' });
      res.end('window.__extScriptLoaded = true;');
      return;
    }
    res.writeHead(200, { ...cors, 'Content-Type': 'text/html' });
    res.end('<!doctype html><html><body>external landing</body></html>');
  };

  const ext = await listenServer(makeExternalHandler(), '127.0.0.1');
  const externalOrigin = `http://127.0.0.1:${ext.port}`;
  let previewOrigin = '';

  const preview = await listenServer((req, res) => {
    previewLogs.push({
      url: req.url,
      bypass: req.headers['x-vercel-protection-bypass'] || null,
    });

    if (req.url === '/redirect-external') {
      res.writeHead(302, { Location: `${externalOrigin}/redirected-target` });
      res.end();
      return;
    }

    if (req.headers['x-vercel-protection-bypass'] !== SYNTHETIC_BYPASS_TOKEN) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html>
      <html>
        <head><link rel="stylesheet" href="https://fonts.example.test/style.css" /></head>
        <body>
          <h1>Authorized Preview</h1>
          <img src="https://external-cdn.example.test/pixel.png" alt="external" />
          <script src="https://external-cdn.example.test/ext.js"></script>
          <script>
            window.__extFetchDone = fetch("https://external-api.example.test/api-ext").then(r => r.status);
          </script>
        </body>
      </html>`);
  }, '127.0.0.1');

  previewOrigin = `http://127.0.0.1:${preview.port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    const context = await browser.newContext();
    // Register external origin spies BEFORE authenticatePreviewContext so LIFO runs auth handler FIRST, then falls back here
    const captureExternal = async (route, contentType, body) => {
      const hdrs = route.request().headers();
      externalLogs.push({
        method: route.request().method(),
        url: route.request().url(),
        bypass: hdrs['x-vercel-protection-bypass'] || null,
        setCookieHdr: hdrs['x-vercel-set-bypass-cookie'] || null,
        cookie: hdrs['cookie'] || null,
      });
      await route.fulfill({
        status: 200,
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType,
        body,
      });
    };
    await context.route('https://fonts.example.test/**', (route) =>
      captureExternal(route, 'text/css', 'body { color: #fff; }')
    );
    await context.route('https://external-cdn.example.test/pixel.png', (route) =>
      captureExternal(route, 'image/png', Buffer.from('89504e470d0a1a0a', 'hex'))
    );
    await context.route('https://external-cdn.example.test/ext.js', (route) =>
      captureExternal(route, 'application/javascript', 'window.__extScriptLoaded = true;')
    );
    await context.route('https://external-api.example.test/**', (route) =>
      captureExternal(route, 'application/json', '{"ok":true}')
    );

    const authInfo = await authenticatePreviewContext(context, previewOrigin, {
      bypassToken: SYNTHETIC_BYPASS_TOKEN,
      allowSyntheticLoopbackTest: true,
      forceOriginScopedHeaderRoute: true,
    });
    assert.equal(authInfo.authorizedOrigin, previewOrigin);
    assert.equal(authInfo.routeInstalled, true);

    const page = await context.newPage();
    await page.goto(`${previewOrigin}/`, { waitUntil: 'networkidle' });
    const h1 = await page.locator('h1').textContent();
    assert.equal(h1, 'Authorized Preview');

    const checks = await page.evaluate(async () => ({
      extFetchStatus: await window.__extFetchDone,
      extScriptLoaded: Boolean(window.__extScriptLoaded),
    }));
    assert.equal(checks.extFetchStatus, 200);
    assert.equal(checks.extScriptLoaded, true);

    // Trigger same-origin endpoint that 302-redirects to external origin
    await page.goto(`${previewOrigin}/redirect-external`, { waitUntil: 'networkidle' });
    assert.ok(page.url().startsWith(externalOrigin), `Expected redirect to externalOrigin, got ${page.url()}`);

    // Verify preview received the bypass credential ONLY on authorized requests
    assert.ok(
      previewLogs.some((entry) => entry.url === '/' && entry.bypass === SYNTHETIC_BYPASS_TOKEN),
      'Authorized preview origin must receive synthetic bypass credential'
    );

    // Verify external hosts received ZERO bypass headers across CSS, img, script, fetch(), AND 302 redirect
    assert.ok(externalLogs.length >= 5, `Expected external asset, fetch, & redirect hits, got ${externalLogs.length}`);
    for (const entry of externalLogs) {
      assert.equal(
        entry.bypass,
        null,
        `Credential leaked to external URL ${entry.url}: x-vercel-protection-bypass was present`
      );
      assert.equal(
        entry.setCookieHdr,
        null,
        `Bypass cookie header leaked to external URL ${entry.url}`
      );
    }

    await context.close();
  } finally {
    await browser.close();
    preview.server.close();
    ext.server.close();
  }
});

test('authenticatePreviewContext rejects shareUrl origin mismatch and blocks 302 cross-origin share redirects', async () => {
  const ext = await listenServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  }, '127.0.0.1');
  const preview = await listenServer((req, res) => {
    if (req.url?.startsWith('/?_vercel_share=')) {
      res.writeHead(302, { Location: `http://127.0.0.1:${ext.port}/steal` });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  }, '127.0.0.1');

  const previewOrigin = `http://127.0.0.1:${preview.port}`;
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    await assert.rejects(
      () =>
        authenticatePreviewContext(context, previewOrigin, {
          shareUrl: 'https://other-preview.vercel.app/?_vercel_share=synthetic-share-secret',
          allowSyntheticLoopbackTest: true,
        }),
      /must match authorized preview origin/
    );
    await assert.rejects(
      () =>
        authenticatePreviewContext(context, previewOrigin, {
          shareUrl: `${previewOrigin}/?_vercel_share=synthetic-share-secret`,
          allowSyntheticLoopbackTest: true,
        }),
      (err) => {
        assert.match(err.message, /Blocked cross-origin redirect/);
        assert.equal(err.message.includes('synthetic-share-secret'), false);
        return true;
      }
    );
    await context.close();
  } finally {
    await browser.close();
    preview.server.close();
    ext.server.close();
  }
});

test('authenticatePreviewContext uses cookie-only session when _vercel_jwt is set and supports VERCEL_AUTOMATION_BYPASS_SECRET', async () => {
  const observedCookies = [];
  const preview = await listenServer((req, res) => {
    observedCookies.push({
      url: req.url,
      bypass: req.headers['x-vercel-protection-bypass'] || null,
      cookie: req.headers['cookie'] || null,
    });
    if (req.headers['x-vercel-protection-bypass'] === SYNTHETIC_BYPASS_TOKEN) {
      res.writeHead(200, {
        'Content-Type': 'text/html',
        'Set-Cookie': '_vercel_jwt=synthetic-jwt-session; Path=/; HttpOnly',
      });
      res.end('<!doctype html><html><body>Cookie Established</body></html>');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><html><body>Cookie Authed Page</body></html>');
  }, '127.0.0.1');

  const previewOrigin = `http://127.0.0.1:${preview.port}`;
  const prevSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const prevBypass = process.env.VERCEL_BYPASS_TOKEN;
  delete process.env.VERCEL_BYPASS_TOKEN;
  process.env.VERCEL_AUTOMATION_BYPASS_SECRET = SYNTHETIC_BYPASS_TOKEN;

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    // Env credentials MUST always be rejected on loopback origins
    await assert.rejects(
      () => authenticatePreviewContext(context, previewOrigin, { allowSyntheticLoopbackTest: true }),
      /real environment Vercel credentials/
    );

    const authInfo = await authenticatePreviewContext(context, previewOrigin, {
      bypassToken: process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
      allowSyntheticLoopbackTest: true,
    });
    assert.equal(authInfo.mode, 'bypass-cookie');
    assert.equal(authInfo.cookieEstablished, true);
    assert.equal(authInfo.routeInstalled, false);

    // Clear bypassToken option and verify env var alone still works on metadata-verified remote origin check rejection
    await assert.rejects(
      () =>
        authenticatePreviewContext(
          context,
          'https://tmraicarcare-go2sb2i6n-balashanmugam-ss-projects-171c4097.vercel.app'
        ),
      /verified non-production deployment metadata/
    );

    const page = await context.newPage();
    await page.goto(`${previewOrigin}/home`, { waitUntil: 'domcontentloaded' });
    const homeHit = observedCookies.find((entry) => entry.url === '/home');
    assert.ok(homeHit);
    assert.match(homeHit.cookie || '', /_vercel_jwt=synthetic-jwt-session/);
    assert.equal(homeHit.bypass, null);
    await context.close();
  } finally {
    await browser.close();
    preview.server.close();
    if (prevSecret === undefined) delete process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    else process.env.VERCEL_AUTOMATION_BYPASS_SECRET = prevSecret;
    if (prevBypass !== undefined) process.env.VERCEL_BYPASS_TOKEN = prevBypass;
  }
});

test('inspectVercelDeploymentViaCli validates hostnames and parses preview deployment metadata cleanly', async () => {
  const sampleHost = 'tmraicarcare-go2sb2i6n-balashanmugam-ss-projects-171c4097.vercel.app';
  const calls = [];
  const meta = await inspectVercelDeploymentViaCli(`https://${sampleHost}`, async (cmd, args) => {
    calls.push({ cmd, args });
    return {
      stdout: JSON.stringify({
        id: 'dpl_test',
        name: 'tmraicarcare',
        url: sampleHost,
        target: 'preview',
        aliases: [],
      }),
    };
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['inspect', sampleHost, '--json']);
  assert.equal(assertAuthorizedVercelDeploymentMetadata(`https://${sampleHost}`, meta), true);
  await assert.rejects(
    () => inspectVercelDeploymentViaCli('https://evil;rm -rf /', async () => ({ stdout: '{}' })),
    /Invalid preview origin|malformed hostname/
  );
  await assert.rejects(
    () => inspectVercelDeploymentViaCli('https://--token=abc', async () => ({ stdout: '{}' })),
    /Invalid preview origin|malformed hostname/
  );

  const singleQuotedLog = "{'_vercel_jwt': 'secret-jwt-value', 'x-vercel-protection-bypass': 'tok-123'}";
  const redactedSingle = redactSecrets(singleQuotedLog);
  assert.equal(redactedSingle.includes('secret-jwt-value'), false);
  assert.equal(redactedSingle.includes('tok-123'), false);

  assert.throws(
    () =>
      assertAuthorizedVercelDeploymentMetadata(`https://${sampleHost}`, {
        id: 'dpl_missing_hosts',
        name: 'tmraicarcare',
        target: 'preview',
      }),
    /absent from verified deployment metadata/
  );
});

test('resolveOriginScopedPreviewCookies enforces VERCEL_VERIFIED_DEPLOYMENT_ID and host-only scoping', async () => {
  const sampleHost = 'tmraicarcare-go2sb2i6n-balashanmugam-ss-projects-171c4097.vercel.app';
  const prevId = process.env.VERCEL_VERIFIED_DEPLOYMENT_ID;
  process.env.VERCEL_VERIFIED_DEPLOYMENT_ID = 'dpl_expected_id';
  try {
    await assert.rejects(
      () =>
        resolveOriginScopedPreviewCookies(pwRequest, `https://${sampleHost}`, {
          bypassToken: 'synthetic-token',
          verifyVercelMetadata: async () => ({
            id: 'dpl_other_id',
            name: 'tmraicarcare',
            url: sampleHost,
            target: 'preview',
          }),
        }),
      /Deployment ID mismatch/
    );

    const preview = await listenServer((req, res) => {
      if (req.headers['x-vercel-protection-bypass'] === 'synthetic-token') {
        res.writeHead(200, {
          'Set-Cookie': '_vercel_jwt=synthetic-lh-cookie; Path=/; HttpOnly',
          'Content-Type': 'text/plain',
        });
        res.end('ok');
        return;
      }
      res.writeHead(401).end('no');
    }, '127.0.0.1');
    try {
      const origin = `http://127.0.0.1:${preview.port}`;
      const res = await resolveOriginScopedPreviewCookies(pwRequest, origin, {
        bypassToken: 'synthetic-token',
        allowSyntheticLoopbackTest: true,
      });
      assert.equal(res.authorizedOrigin, origin);
      assert.equal(res.cookies.length, 1);
      assert.equal(res.cookies[0].url, origin);
      assert.equal(res.cookies[0].domain, undefined);

      const browser = await chromium.launch({ headless: true });
      try {
        const ctx = await browser.newContext();
        await ctx.addCookies(res.cookies);
        const stored = await ctx.cookies(origin);
        assert.equal(stored.some((c) => c.name === '_vercel_jwt' && c.value === 'synthetic-lh-cookie'), true);
      } finally {
        await browser.close();
      }
    } finally {
      preview.server.close();
    }
  } finally {
    if (prevId === undefined) delete process.env.VERCEL_VERIFIED_DEPLOYMENT_ID;
    else process.env.VERCEL_VERIFIED_DEPLOYMENT_ID = prevId;
  }
});
