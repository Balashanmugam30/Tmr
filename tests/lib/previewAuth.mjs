import assert from 'node:assert/strict';

const PRODUCTION_HOSTS = new Set(['tmraicarcare.com', 'www.tmraicarcare.com']);

function isLoopbackHost(hostname) {
  const host = hostname.toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

function isProductionHost(host) {
  const normalized = String(host || '')
    .toLowerCase()
    .replace(/\.+$/, '');
  return (
    PRODUCTION_HOSTS.has(normalized) || normalized.endsWith('.tmraicarcare.com')
  );
}

/**
 * Extracts all known preview secrets and derived tokens from environment variables for redaction.
 */
export function getEnvPreviewSecrets(env = process.env) {
  const raw = [
    env?.VERCEL_BYPASS_TOKEN,
    env?.VERCEL_AUTOMATION_BYPASS_SECRET,
    env?.VERCEL_SHARE_URL,
  ].filter((v) => typeof v === 'string' && v.length > 0);
  const derived = [];
  if (env?.VERCEL_SHARE_URL) {
    try {
      const shareToken = new URL(env.VERCEL_SHARE_URL).searchParams.get('_vercel_share');
      if (shareToken) {
        derived.push(shareToken, encodeURIComponent(shareToken));
      }
    } catch {
      // Ignore malformed share URL during redaction extraction
    }
  }
  return [...new Set([...raw, ...derived])];
}

/**
 * Redacts preview bypass credentials, cookies, and _vercel_share tokens from diagnostic text.
 */
export function redactSecrets(input, secrets = []) {
  let out = String(input ?? '');
  out = out.replace(/([?&]_vercel_share=)[^&\s"']+/gi, '$1[REDACTED]');
  out = out.replace(/("?(?:x-vercel-protection-bypass|_vercel_jwt)"?\s*[:=]\s*")[^"]+(")/gi, '$1[REDACTED]$2');
  out = out.replace(/(\b_vercel_jwt\s*[:=]\s*)[^;\s"',}]+/gi, '$1[REDACTED]');
  out = out.replace(/(\bx-vercel-protection-bypass\s*[:=]\s*)[^\s"',}]+/gi, '$1[REDACTED]');
  for (const secret of secrets) {
    if (secret && typeof secret === 'string' && secret.length >= 6) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

/**
 * Validates that a target base URL is an authorized non-production origin safe for preview auth.
 */
export function assertSafePreviewTarget(baseUrl, options = {}) {
  const { allowCredentialedAuth = false } = options;
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error(`Invalid preview URL: ${redactSecrets(baseUrl)}`);
  }

  if (parsed.searchParams.has('_vercel_share')) {
    throw new Error(
      'BASE_URL must not contain _vercel_share query parameters; pass credentials via VERCEL_SHARE_URL or VERCEL_BYPASS_TOKEN.'
    );
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (allowCredentialedAuth) {
    if (isProductionHost(host)) {
      throw new Error(`Refusing to attach preview credentials to production host: ${host}`);
    }
    const loopback = isLoopbackHost(host);
    if (parsed.protocol !== 'https:' && !loopback) {
      throw new Error(`Refusing to transmit preview credentials over non-HTTPS origin: ${parsed.origin}`);
    }
    if (!loopback && !host.endsWith('.vercel.app') && !options.allowCustomPreviewOrigin) {
      throw new Error(`Refusing preview credentials for unauthorized remote host: ${host}`);
    }
  }

  return parsed.origin;
}

/**
 * Initializes isolated preview authentication on a Playwright BrowserContext WITHOUT setting
 * context-wide extraHTTPHeaders (which would leak bypass secrets to third-party origins or redirects).
 */
export async function authenticatePreviewContext(context, baseUrl, options = {}) {
  const bypassToken =
    options.bypassToken ??
    process.env.VERCEL_BYPASS_TOKEN ??
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET ??
    '';
  const shareUrl = options.shareUrl ?? process.env.VERCEL_SHARE_URL ?? '';
  const hasCredentials = Boolean(bypassToken || shareUrl);
  const authorizedOrigin = assertSafePreviewTarget(baseUrl, {
    allowCredentialedAuth: hasCredentials,
    allowCustomPreviewOrigin: Boolean(options.allowCustomPreviewOrigin),
  });

  if (!hasCredentials) {
    return {
      mode: 'public',
      authorizedOrigin,
      cookieEstablished: false,
      routeInstalled: false,
    };
  }

  const secrets = getEnvPreviewSecrets({
    VERCEL_BYPASS_TOKEN: bypassToken,
    VERCEL_SHARE_URL: shareUrl,
  });
  let cookieEstablished = false;
  let routeInstalled = false;

  if (shareUrl) {
    let parsedShare;
    try {
      parsedShare = new URL(shareUrl);
    } catch {
      throw new Error('Invalid VERCEL_SHARE_URL provided.');
    }
    if (parsedShare.origin !== authorizedOrigin) {
      throw new Error(
        `VERCEL_SHARE_URL origin (${parsedShare.origin}) must match authorized preview origin (${authorizedOrigin}).`
      );
    }

    // Bootstrap via APIRequestContext (shares cookies with BrowserContext, does NOT warm HTML/image caches in a tab)
    try {
      const resp = await context.request.get(shareUrl, {
        maxRedirects: 0,
        failOnStatusCode: false,
      });
      const status = resp.status();
      if (status >= 300 && status < 400) {
        const location = resp.headers()['location'];
        if (location) {
          const redirectUrl = new URL(location, authorizedOrigin);
          if (redirectUrl.origin !== authorizedOrigin) {
            throw new Error(
              `Blocked cross-origin redirect from share auth bootstrap to ${redirectUrl.origin}`
            );
          }
          await context.request.get(redirectUrl.toString(), {
            maxRedirects: 0,
            failOnStatusCode: false,
          });
        }
      }
      const cookies = await context.cookies(authorizedOrigin);
      cookieEstablished = cookies.some((c) => c.name === '_vercel_jwt' || c.name.includes('vercel'));
    } catch (err) {
      throw new Error(`Preview share authentication failed: ${redactSecrets(err?.message || err, secrets)}`);
    }
  }

  if (bypassToken) {
    try {
      const bootstrapResp = await context.request.get(`${authorizedOrigin}/`, {
        headers: {
          'x-vercel-protection-bypass': bypassToken,
          'x-vercel-set-bypass-cookie': 'true',
        },
        maxRedirects: 0,
        failOnStatusCode: false,
      });

      const status = bootstrapResp.status();
      if (status >= 300 && status < 400) {
        const location = bootstrapResp.headers()['location'];
        if (location) {
          const redirectUrl = new URL(location, authorizedOrigin);
          if (redirectUrl.origin !== authorizedOrigin) {
            throw new Error(
              `Blocked cross-origin redirect during bypass bootstrap to ${redirectUrl.origin}`
            );
          }
          await context.request.get(redirectUrl.toString(), {
            headers: {
              'x-vercel-protection-bypass': bypassToken,
              'x-vercel-set-bypass-cookie': 'true',
            },
            maxRedirects: 0,
            failOnStatusCode: false,
          });
        }
      }

      const cookies = await context.cookies(authorizedOrigin);
      cookieEstablished = cookies.some((c) => c.name === '_vercel_jwt' || c.name.includes('vercel'));
    } catch (err) {
      throw new Error(`Preview bypass bootstrap failed: ${redactSecrets(err?.message || err, secrets)}`);
    }

    // Install strict same-origin header handler ONLY if cookie wasn't set or fallback is explicitly requested
    const needRouteHeader = options.forceOriginScopedHeaderRoute || !cookieEstablished;
    if (needRouteHeader) {
      await context.route('**/*', async (route) => {
        const req = route.request();
        let reqOrigin = '';
        try {
          reqOrigin = new URL(req.url()).origin;
        } catch {
          await route.fallback();
          return;
        }

        // Strict origin boundary: third-party hosts & external redirects never receive bypass credentials
        if (reqOrigin !== authorizedOrigin) {
          await route.fallback();
          return;
        }

        try {
          const headers = { ...req.headers() };
          assert.equal(reqOrigin, authorizedOrigin);
          headers['x-vercel-protection-bypass'] = bypassToken;
          if (!cookieEstablished) {
            headers['x-vercel-set-bypass-cookie'] = 'true';
          }
          // maxRedirects: 0 ensures 3xx cross-origin redirects NEVER forward the bypass header
          const response = await route.fetch({ headers, maxRedirects: 0 });
          await route.fulfill({ response });
        } catch {
          await route.fallback();
        }
      });
      routeInstalled = true;
    }
  }

  return {
    mode: bypassToken ? (cookieEstablished && !routeInstalled ? 'bypass-cookie' : 'bypass-origin-scoped') : 'share-cookie',
    authorizedOrigin,
    cookieEstablished,
    routeInstalled,
  };
}
