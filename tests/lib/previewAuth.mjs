import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const VERCEL_METADATA_CACHE = new Map();

const PRODUCTION_HOSTS = new Set([
  'tmraicarcare.com',
  'www.tmraicarcare.com',
  'tmraicarcare.vercel.app',
  'tmraicarcare-balashanmugam-ss-projects-171c4097.vercel.app',
  'tmraicarcare-git-main-balashanmugam-ss-projects-171c4097.vercel.app',
]);
const TMR_VERCEL_PROJECT_NAME = 'tmraicarcare';
const TMR_VERCEL_PREVIEW_HOST_RE = /^tmraicarcare-(?!git-main-)[a-z0-9-]+-balashanmugam-ss-projects-171c4097\.vercel\.app$/;

export function isLoopbackHost(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/\.+$/, '');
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

function isAuthorizedTmrPreviewHost(host) {
  const normalized = String(host || '')
    .toLowerCase()
    .replace(/\.+$/, '');
  if (isProductionHost(normalized)) return false;
  return TMR_VERCEL_PREVIEW_HOST_RE.test(normalized);
}

/**
 * Verifies deployment metadata confirms the origin belongs strictly to the non-production
 * `tmraicarcare` Vercel preview deployment (never production or an unrelated project).
 */
export function assertAuthorizedVercelDeploymentMetadata(origin, metadata, authorizedProject = TMR_VERCEL_PROJECT_NAME) {
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new Error(`Invalid preview origin for metadata verification: ${redactSecrets(origin)}`);
  }
  const host = parsedOrigin.hostname.toLowerCase().replace(/\.+$/, '');
  if (!metadata || typeof metadata !== 'object') {
    throw new Error(`Missing Vercel deployment metadata for credentialed preview host: ${host}`);
  }
  const projectName = String(metadata.name || metadata.projectName || '').trim();
  const target = String(metadata.target || 'preview').toLowerCase();
  if (projectName !== authorizedProject) {
    throw new Error(`Refusing preview credentials: deployment project "${projectName || 'unknown'}" does not match "${authorizedProject}"`);
  }
  if (target === 'production') {
    throw new Error(`Refusing preview credentials on production target deployment for host: ${host}`);
  }
  const knownHosts = new Set(
    [metadata.url, ...(Array.isArray(metadata.aliases) ? metadata.aliases : [])]
      .filter(Boolean)
      .map((u) => {
        try {
          return new URL(String(u).startsWith('http') ? String(u) : `https://${u}`).hostname.toLowerCase().replace(/\.+$/, '');
        } catch {
          return String(u).toLowerCase().replace(/\.+$/, '');
        }
      })
  );
  if (knownHosts.size === 0 || !knownHosts.has(host)) {
    throw new Error(`Refusing preview credentials: host ${host} is absent from verified deployment metadata`);
  }
  return true;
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

const RFC_DNS_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

/**
 * Redacts preview bypass credentials, cookies, and _vercel_share tokens from diagnostic text.
 */
export function redactSecrets(input, secrets = getEnvPreviewSecrets()) {
  let out = String(input ?? '');
  out = out.replace(/((?:[?&]|^|\b)_vercel_share=)[^&\s"']+/gi, '$1[REDACTED]');
  out = out.replace(
    /((["']?)(?:x-vercel-protection-bypass|_vercel_jwt)\2\s*[:=]\s*(["']))(?:(?!\3)[^])+\3/gi,
    '$1[REDACTED]$3'
  );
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
    if (loopback) {
      if (!options.allowSyntheticLoopbackTest) {
        throw new Error(
          `Refusing to forward real preview credentials to loopback origin (${parsed.origin}); set allowSyntheticLoopbackTest=true only with synthetic non-env test credentials.`
        );
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Refusing unsupported loopback protocol: ${parsed.protocol}`);
      }
      return parsed.origin;
    }

    if (parsed.protocol !== 'https:') {
      throw new Error(`Refusing to transmit preview credentials over non-HTTPS origin: ${parsed.origin}`);
    }

    const explicitOrigin = options.authorizedPreviewOrigin
      ? new URL(options.authorizedPreviewOrigin).origin
      : process.env.AUTHORIZED_PREVIEW_ORIGIN
        ? new URL(process.env.AUTHORIZED_PREVIEW_ORIGIN).origin
        : '';

    if (explicitOrigin && parsed.origin === explicitOrigin) {
      return parsed.origin;
    }

    if (!isAuthorizedTmrPreviewHost(host) && !options.allowCustomPreviewOrigin) {
      throw new Error(
        `Refusing preview credentials for unauthorized or non-TMR Vercel host: ${host}`
      );
    }
  }

  return parsed.origin;
}

async function getWithTransientRetry(requestCtx, url, reqOptions, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await requestCtx.get(url, reqOptions);
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || err);
      const isTransient = /ECONNRESET|ETIMEDOUT|ECONNABORTED|EPIPE|EAI_AGAIN|socket hang up|Timeout\s+\d+ms\s+exceeded/i.test(msg);
      if (!isTransient || attempt === maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 150 * attempt));
    }
  }
  throw lastErr;
}

async function bootstrapOriginChecked(requestCtx, requestUrl, authorizedOrigin, headers, label) {
  const fetchOpts = {
    ...(headers ? { headers } : {}),
    maxRedirects: 0,
    failOnStatusCode: false,
    timeout: 15000,
  };
  const resp = await getWithTransientRetry(requestCtx, requestUrl, fetchOpts);
  const status = resp.status();
  if (status >= 300 && status < 400) {
    const location = resp.headers()['location'];
    if (location) {
      const redirectUrl = new URL(location, authorizedOrigin);
      if (redirectUrl.origin !== authorizedOrigin) {
        throw new Error(`Blocked cross-origin redirect from ${label} to ${redirectUrl.origin}`);
      }
      await getWithTransientRetry(requestCtx, redirectUrl.toString(), fetchOpts);
    }
  }
}

/**
 * Fetches deployment metadata via `vercel inspect <hostname> --json` using an injected or default process runner.
 * Only allows strictly validated DNS hostnames (zero shell metacharacters).
 */
export async function inspectVercelDeploymentViaCli(origin, runner = execFileAsync) {
  let host;
  try {
    host = new URL(origin).hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    throw new Error(`Invalid preview origin for Vercel inspection: ${redactSecrets(origin)}`);
  }
  if (!RFC_DNS_HOST_RE.test(host)) {
    throw new Error(`Refusing Vercel inspection for malformed hostname: ${host}`);
  }
  if (VERCEL_METADATA_CACHE.has(host) && runner === execFileAsync) {
    return VERCEL_METADATA_CACHE.get(host);
  }
  const cmd = process.platform === 'win32' ? 'vercel.cmd' : 'vercel';
  const { stdout } = await runner(cmd, ['inspect', host, '--json'], {
    timeout: 15000,
    windowsHide: true,
    ...(process.platform === 'win32' ? { shell: true } : {}),
  });
  const parsed = JSON.parse(String(stdout || '').trim());
  if (runner === execFileAsync) {
    VERCEL_METADATA_CACHE.set(host, parsed);
  }
  return parsed;
}

/**
 * Initializes isolated preview authentication on a Playwright BrowserContext WITHOUT setting
 * context-wide extraHTTPHeaders (which would leak bypass secrets to third-party origins or redirects).
 */
export async function authenticatePreviewContext(context, baseUrl, options = {}) {
  const envBypass =
    process.env.VERCEL_BYPASS_TOKEN ??
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET ??
    '';
  const envShare = process.env.VERCEL_SHARE_URL ?? '';
  const bypassToken = options.bypassToken ?? envBypass;
  const shareUrl = options.shareUrl ?? envShare;
  const hasCredentials = Boolean(bypassToken || shareUrl);
  const usingEnvSecret =
    (options.bypassToken === undefined && Boolean(envBypass)) ||
    (options.shareUrl === undefined && Boolean(envShare));

  let candidateHost = '';
  try {
    candidateHost = new URL(baseUrl).hostname;
  } catch {
    // assertSafePreviewTarget throws descriptive error below
  }
  if (hasCredentials && isLoopbackHost(candidateHost) && usingEnvSecret) {
    throw new Error(
      'Refusing to forward real environment Vercel credentials to a loopback origin.'
    );
  }

  const authorizedOrigin = assertSafePreviewTarget(baseUrl, {
    allowCredentialedAuth: hasCredentials,
    allowCustomPreviewOrigin: Boolean(options.allowCustomPreviewOrigin),
    allowSyntheticLoopbackTest: Boolean(options.allowSyntheticLoopbackTest),
    authorizedPreviewOrigin: options.authorizedPreviewOrigin,
  });

  if (hasCredentials && options.deploymentMetadata) {
    assertAuthorizedVercelDeploymentMetadata(
      authorizedOrigin,
      options.deploymentMetadata,
      options.authorizedProjectName || TMR_VERCEL_PROJECT_NAME
    );
  } else if (hasCredentials && !isLoopbackHost(candidateHost)) {
    const metadataVerifier =
      typeof options.verifyVercelMetadata === 'function'
        ? options.verifyVercelMetadata
        : options.inspectVercelDeployment || process.env.VERIFY_VERCEL_METADATA === '1'
          ? (orig) => inspectVercelDeploymentViaCli(orig)
          : null;
    if (metadataVerifier) {
      const meta = await metadataVerifier(authorizedOrigin);
      assertAuthorizedVercelDeploymentMetadata(
        authorizedOrigin,
        meta,
        options.authorizedProjectName || TMR_VERCEL_PROJECT_NAME
      );
      if (
        process.env.VERCEL_VERIFIED_DEPLOYMENT_ID &&
        meta?.id !== process.env.VERCEL_VERIFIED_DEPLOYMENT_ID
      ) {
        throw new Error(
          `Deployment ID mismatch for ${authorizedOrigin}: expected ${process.env.VERCEL_VERIFIED_DEPLOYMENT_ID}, got ${meta?.id || 'unknown'}`
        );
      }
    } else if (
      !/^dpl_[A-Za-z0-9]+$/.test(process.env.VERCEL_VERIFIED_DEPLOYMENT_ID || '') ||
      Boolean(options.allowCustomPreviewOrigin) ||
      !TMR_VERCEL_PREVIEW_HOST_RE.test(candidateHost.toLowerCase())
    ) {
      throw new Error(
        `Refusing remote preview credentials for ${authorizedOrigin} without verified non-production deployment metadata (deploymentMetadata/verifyVercelMetadata/inspectVercelDeployment).`
      );
    }
  }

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
      await bootstrapOriginChecked(context.request, shareUrl, authorizedOrigin, undefined, 'share auth bootstrap');
      const cookies = await context.cookies(authorizedOrigin);
      cookieEstablished = cookies.some((c) => c.name === '_vercel_jwt' || c.name.includes('vercel'));
    } catch (err) {
      throw new Error(`Preview share authentication failed: ${redactSecrets(err?.message || err, secrets)}`);
    }
  }

  if (bypassToken) {
    try {
      await bootstrapOriginChecked(
        context.request,
        `${authorizedOrigin}/`,
        authorizedOrigin,
        {
          'x-vercel-protection-bypass': bypassToken,
          'x-vercel-set-bypass-cookie': 'true',
        },
        'bypass bootstrap'
      );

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

/**
 * Establishes strict host-only preview cookies (_vercel_jwt / vercel session cookies)
 * using an ephemeral APIRequestContext so external CDP consumers (e.g. Google Lighthouse)
 * never receive context-wide extraHTTPHeaders or cross-origin credentials.
 */
export async function resolveOriginScopedPreviewCookies(requestApi, baseUrl, options = {}) {
  const envBypass =
    process.env.VERCEL_BYPASS_TOKEN ??
    process.env.VERCEL_AUTOMATION_BYPASS_SECRET ??
    '';
  const envShare = process.env.VERCEL_SHARE_URL ?? '';
  const bypassToken = options.bypassToken ?? envBypass;
  const shareUrl = options.shareUrl ?? envShare;
  const hasCredentials = Boolean(bypassToken || shareUrl);
  const usingEnvSecret =
    (options.bypassToken === undefined && Boolean(envBypass)) ||
    (options.shareUrl === undefined && Boolean(envShare));

  let candidateHost = '';
  try {
    candidateHost = new URL(baseUrl).hostname;
  } catch {
    // assertSafePreviewTarget validates below
  }
  if (hasCredentials && isLoopbackHost(candidateHost) && usingEnvSecret) {
    throw new Error('Refusing preview credentials against loopback target.');
  }

  const authorizedOrigin = assertSafePreviewTarget(baseUrl, {
    allowCredentialedAuth: hasCredentials,
    allowCustomPreviewOrigin: Boolean(options.allowCustomPreviewOrigin),
    allowSyntheticLoopbackTest: Boolean(options.allowSyntheticLoopbackTest),
    authorizedPreviewOrigin: options.authorizedPreviewOrigin,
  });

  if (!hasCredentials) {
    return { authorizedOrigin, cookies: [] };
  }

  if (options.deploymentMetadata) {
    assertAuthorizedVercelDeploymentMetadata(
      authorizedOrigin,
      options.deploymentMetadata,
      options.authorizedProjectName || TMR_VERCEL_PROJECT_NAME
    );
  } else if (!isLoopbackHost(candidateHost)) {
    const metadataVerifier =
      typeof options.verifyVercelMetadata === 'function'
        ? options.verifyVercelMetadata
        : options.inspectVercelDeployment !== false
          ? (orig) => inspectVercelDeploymentViaCli(orig)
          : null;
    if (metadataVerifier) {
      const meta = await metadataVerifier(authorizedOrigin);
      assertAuthorizedVercelDeploymentMetadata(
        authorizedOrigin,
        meta,
        options.authorizedProjectName || TMR_VERCEL_PROJECT_NAME
      );
      if (
        process.env.VERCEL_VERIFIED_DEPLOYMENT_ID &&
        meta?.id !== process.env.VERCEL_VERIFIED_DEPLOYMENT_ID
      ) {
        throw new Error(
          `Deployment ID mismatch for ${authorizedOrigin}: expected ${process.env.VERCEL_VERIFIED_DEPLOYMENT_ID}, got ${meta?.id || 'unknown'}`
        );
      }
    } else {
      throw new Error(
        `Refusing preview cookie bootstrap for unverified non-loopback host ${candidateHost}. Provide deploymentMetadata, verifyVercelMetadata, or keep inspectVercelDeployment enabled.`
      );
    }
  }

  const secrets = getEnvPreviewSecrets({
    VERCEL_BYPASS_TOKEN: bypassToken,
    VERCEL_SHARE_URL: shareUrl,
  });
  const reqCtx = await requestApi.newContext();
  try {
    if (shareUrl) {
      let parsedShare;
      try {
        parsedShare = new URL(shareUrl);
      } catch {
        throw new Error('Invalid VERCEL_SHARE_URL provided.');
      }
      if (parsedShare.origin !== authorizedOrigin) {
        throw new Error(`VERCEL_SHARE_URL origin (${parsedShare.origin}) mismatches ${authorizedOrigin}`);
      }
      await bootstrapOriginChecked(reqCtx, shareUrl, authorizedOrigin, undefined, 'share auth bootstrap');
    }

    if (bypassToken) {
      await bootstrapOriginChecked(
        reqCtx,
        `${authorizedOrigin}/`,
        authorizedOrigin,
        {
          'x-vercel-protection-bypass': bypassToken,
          'x-vercel-set-bypass-cookie': 'true',
        },
        'bypass bootstrap'
      );
    }

    const state = await reqCtx.storageState();
    const targetHost = new URL(authorizedOrigin).hostname.toLowerCase();
    const isHttps = authorizedOrigin.startsWith('https://');
    const cookies = (state.cookies || [])
      .filter((c) => {
        const dom = String(c.domain || '').replace(/^\./, '').toLowerCase();
        const secureOk = !isHttps || c.secure !== false;
        return dom === targetHost && secureOk && (c.name === '_vercel_jwt' || c.name.includes('vercel'));
      })
      .map((c) => {
        const { domain: _ignoredDomain, path: _ignoredPath, ...rest } = c;
        return {
          ...rest,
          url: authorizedOrigin,
        };
      });

    if (cookies.length === 0) {
      throw new Error(`Origin-scoped _vercel_jwt cookie was not issued for ${authorizedOrigin}`);
    }
    return { authorizedOrigin, cookies };
  } catch (err) {
    throw new Error(`Lighthouse preview auth failed: ${redactSecrets(err?.message || err, secrets)}`);
  } finally {
    await reqCtx.dispose();
  }
}
