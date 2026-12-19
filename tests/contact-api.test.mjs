import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

let createContactHandler;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmr-contact-api-'));
const builtModulePath = path.join(tmpDir, 'contact.mjs');

test.before(async () => {
  await esbuild.build({
    entryPoints: [path.resolve(process.cwd(), 'api/contact.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: builtModulePath,
  });
  const mod = await import(pathToFileURL(builtModulePath).href);
  createContactHandler = mod.createContactHandler;
});

test.after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function createMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: null,
    setHeader(name, value) {
      headers[String(name).toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function validBody(overrides = {}) {
  return {
    name: 'Arjun Kumar',
    phone: '+91 98765 43210',
    vehicle: 'BMW M340i',
    service: 'Ceramic Coating',
    message: 'Interested in 10H package.',
    honeypot: '',
    ...overrides,
  };
}

function createReq(overrides = {}) {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': '203.0.113.10',
      ...(overrides.headers || {}),
    },
    body: overrides.body !== undefined ? overrides.body : validBody(),
    socket: { remoteAddress: '203.0.113.10' },
    ...overrides,
    headers: {
      'content-type': 'application/json',
      'x-real-ip': '203.0.113.10',
      ...(overrides.headers || {}),
    },
  };
}

test('rejects non-POST methods with 405 and Allow header', async () => {
  const handler = createContactHandler({ env: { RESEND_API_KEY: 're_test_key' } });
  const res = createMockRes();
  await handler(createReq({ method: 'GET' }), res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, 'POST');
});

test('enforces application/json Content-Type with 415', async () => {
  const handler = createContactHandler({ env: { RESEND_API_KEY: 're_test_key' } });
  const res = createMockRes();
  await handler(
    createReq({ headers: { 'content-type': 'text/plain', 'x-real-ip': '203.0.113.11' } }),
    res
  );
  assert.equal(res.statusCode, 415);
});

test('rejects oversized Content-Length and oversized raw string body with 413', async () => {
  const handler = createContactHandler({ env: { RESEND_API_KEY: 're_test_key' } });
  const res1 = createMockRes();
  await handler(
    createReq({ headers: { 'content-length': '99999' } }),
    res1
  );
  assert.equal(res1.statusCode, 413);

  const res2 = createMockRes();
  await handler(
    createReq({ body: 'a'.repeat(20000) }),
    res2
  );
  assert.equal(res2.statusCode, 413);
});

test('returns 400 (never 500) on malformed JSON string or array body', async () => {
  const handler = createContactHandler({ env: { RESEND_API_KEY: 're_test_key' } });
  const res1 = createMockRes();
  await handler(createReq({ body: '{invalid-json' }), res1);
  assert.equal(res1.statusCode, 400);

  const res2 = createMockRes();
  await handler(createReq({ body: ['not-an-object'] }), res2);
  assert.equal(res2.statusCode, 400);
});

test('handles non-string honeypot safely (400) and silently traps filled bot honeypot with 0 Resend calls', async () => {
  let fetchCalls = 0;
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_test_key' },
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    },
  });

  const resNonStr = createMockRes();
  await handler(createReq({ body: validBody({ honeypot: { malicious: true } }) }), resNonStr);
  assert.equal(resNonStr.statusCode, 400);
  assert.equal(fetchCalls, 0);

  const resBot = createMockRes();
  await handler(createReq({ body: validBody({ honeypot: 'http://spam.example' }) }), resBot);
  assert.equal(resBot.statusCode, 200);
  assert.deepEqual(resBot.body, { success: true });
  assert.equal(fetchCalls, 0);
});

test('validates name, phone, vehicle, service enum, and message length', async () => {
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_test_key' },
    rateLimitStore: new Map(),
  });
  const cases = [
    validBody({ name: 'A' }),
    validBody({ phone: '123' }),
    validBody({ phone: 'abc' }),
    validBody({ vehicle: 'X' }),
    validBody({ service: 'Unsupported Service' }),
    validBody({ message: 'x'.repeat(2005) }),
  ];
  for (let i = 0; i < cases.length; i += 1) {
    const res = createMockRes();
    await handler(
      createReq({ headers: { 'x-real-ip': `198.51.100.${i + 1}` }, body: cases[i] }),
      res
    );
    assert.equal(res.statusCode, 400, `Expected 400 for validation case ${i}`);
  }
});

test('returns 500 without leaking secrets when RESEND_API_KEY is absent', async () => {
  const handler = createContactHandler({ env: {}, rateLimitStore: new Map() });
  const res = createMockRes();
  await handler(createReq(), res);
  assert.equal(res.statusCode, 500);
  assert.equal(/RESEND_API_KEY|re_/.test(JSON.stringify(res.body)), false);
});

test('escapes HTML, sanitizes header injection, and forwards Idempotency-Key on successful dispatch', async () => {
  let capturedInit = null;
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_dummy_secret_value' },
    rateLimitStore: new Map(),
    fetchImpl: async (_url, init) => {
      capturedInit = init;
      return new Response(JSON.stringify({ id: 'email_123' }), { status: 200 });
    },
  });

  const res = createMockRes();
  await handler(
    createReq({
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'idempotency-key': 'tmr-enq-12345678-abcd',
        'x-real-ip': '192.0.2.50',
      },
      body: validBody({
        name: 'Vikram\r\nBcc: evil@attacker.test',
        message: '<script>alert(1)</script>',
      }),
    }),
    res
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { success: true });
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(capturedInit.headers['Idempotency-Key'], 'tmr-enq-12345678-abcd');

  const payload = JSON.parse(capturedInit.body);
  assert.equal(/[\r\n]/.test(payload.subject), false, 'Header injection characters must be stripped from subject');
  assert.equal(payload.html.includes('<script>alert(1)</script>'), false);
  assert.ok(payload.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('retries once cleanly on transient 502 while keeping same Idempotency-Key; does not retry on 422', async () => {
  const keysSeen = [];
  let attempt = 0;
  const handlerRetryOk = createContactHandler({
    env: { RESEND_API_KEY: 're_test' },
    rateLimitStore: new Map(),
    retryDelayMs: 0,
    fetchImpl: async (_url, init) => {
      attempt += 1;
      keysSeen.push(init.headers['Idempotency-Key']);
      if (attempt === 1) return new Response(JSON.stringify({ message: 'bad gateway' }), { status: 502 });
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    },
  });

  const resOk = createMockRes();
  await handlerRetryOk(
    createReq({ headers: { 'idempotency-key': 'tmr-enq-retry-999999' } }),
    resOk
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(attempt, 2);
  assert.deepEqual(keysSeen, ['tmr-enq-retry-999999', 'tmr-enq-retry-999999']);

  let clientErrAttempts = 0;
  const handlerNoRetry422 = createContactHandler({
    env: { RESEND_API_KEY: 're_test' },
    rateLimitStore: new Map(),
    retryDelayMs: 0,
    fetchImpl: async () => {
      clientErrAttempts += 1;
      return new Response(JSON.stringify({ message: 'validation error' }), { status: 422 });
    },
  });
  const res422 = createMockRes();
  await handlerNoRetry422(createReq(), res422);
  assert.equal(res422.statusCode, 502);
  assert.equal(clientErrAttempts, 1);
});

test('returns 504 on upstream Resend timeout', async () => {
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_test' },
    rateLimitStore: new Map(),
    timeoutMs: 25,
    retryDelayMs: 0,
    fetchImpl: (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });
  const res = createMockRes();
  await handler(createReq(), res);
  assert.equal(res.statusCode, 504);
});

test('enforces per-IP rate limit with Retry-After header and window reset', async () => {
  let now = 10_000;
  const store = new Map();
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_test' },
    rateLimitStore: store,
    nowImpl: () => now,
    fetchImpl: async () => new Response(JSON.stringify({ id: 'ok' }), { status: 200 }),
  });

  for (let i = 0; i < 5; i += 1) {
    const res = createMockRes();
    await handler(createReq({ headers: { 'x-real-ip': '198.51.100.77' } }), res);
    assert.equal(res.statusCode, 200);
  }

  const resBlocked = createMockRes();
  await handler(createReq({ headers: { 'x-real-ip': '198.51.100.77' } }), resBlocked);
  assert.equal(resBlocked.statusCode, 429);
  assert.ok(Number(resBlocked.headers['retry-after']) >= 1);

  // Separate IP succeeds cleanly
  const resOtherIp = createMockRes();
  await handler(createReq({ headers: { 'x-real-ip': '198.51.100.88' } }), resOtherIp);
  assert.equal(resOtherIp.statusCode, 200);

  // Window resets after 61 seconds
  now += 61_000;
  const resReset = createMockRes();
  await handler(createReq({ headers: { 'x-real-ip': '198.51.100.77' } }), resReset);
  assert.equal(resReset.statusCode, 200);
});

test('sets nosniff header, drops tainted Idempotency-Key, and handles lone UTF-16 surrogates safely', async () => {
  let capturedHeaders = null;
  const handler = createContactHandler({
    env: { RESEND_API_KEY: 're_test' },
    rateLimitStore: new Map(),
    fetchImpl: async (_url, init) => {
      capturedHeaders = init.headers;
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    },
  });

  const res = createMockRes();
  await handler(
    createReq({
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'bad\r\nkey-with-crlf',
      },
      body: {
        name: 'Aarav \uD800 Kumar',
        phone: '+91 98765 43210',
        vehicle: 'BMW M3',
        service: 'Ceramic Coating',
        message: 'Safe surrogate check',
      },
    }),
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(capturedHeaders?.['Idempotency-Key'], undefined);
});
