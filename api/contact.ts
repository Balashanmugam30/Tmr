// Vercel Serverless Function: POST /api/contact
// Hardened Direct Consultation Enquiry System for TMR AI Car Care

export interface EnquiryPayload {
  name?: unknown;
  phone?: unknown;
  vehicle?: unknown;
  service?: unknown;
  message?: unknown;
  honeypot?: unknown;
}

export const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
export const MAX_REQUESTS_PER_WINDOW = 5;
export const MAX_BODY_BYTES = 16 * 1024; // 16 KB
export const UPSTREAM_TIMEOUT_MS = 8000; // 8s per dispatch attempt

export const ALLOWED_SERVICES = [
  'Car Wash & Cleaning',
  'Detailing & Paint Care',
  'Ceramic Coating',
  'PPF & Paint Protection',
  'Sun-Control Films',
  'Car Accessories',
] as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\x00-\x1F\x7F\u0085\u2028\u2029]+/g, ' ').trim();
}

export function sanitizeIdempotencyKey(rawHeader: unknown): string | undefined {
  if (typeof rawHeader !== 'string') return undefined;
  const trimmed = rawHeader.trim();
  if (!trimmed || trimmed.length < 8 || trimmed.length > 256) return undefined;
  // Allow printable ASCII non-whitespace tokens only
  if (!/^[\x21-\x7E]{8,256}$/.test(trimmed)) return undefined;
  return trimmed;
}

function toWellFormedString(value: string): string {
  const anyVal = value as string & { toWellFormed?: () => string };
  if (typeof anyVal.toWellFormed === 'function') {
    return anyVal.toWellFormed();
  }
  return value.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
}

export function extractClientIp(req: any): string {
  const headers = req?.headers || {};
  const xReal = typeof headers['x-real-ip'] === 'string' ? headers['x-real-ip'].trim() : '';
  if (xReal) return xReal;
  const xVercel =
    typeof headers['x-vercel-forwarded-for'] === 'string'
      ? headers['x-vercel-forwarded-for'].split(',')[0]?.trim() || ''
      : '';
  if (xVercel) return xVercel;
  const xff =
    typeof headers['x-forwarded-for'] === 'string'
      ? headers['x-forwarded-for'].split(',')[0]?.trim() || ''
      : '';
  if (xff) return xff;
  return req?.socket?.remoteAddress || '127.0.0.1';
}

export function checkRateLimitInStore(
  store: Map<string, { count: number; resetAt: number }>,
  ip: string,
  now: number
): { allowed: boolean; retryAfterSeconds: number } {
  if (store.size > 500) {
    for (const [key, entry] of store.entries()) {
      if (now > entry.resetAt) store.delete(key);
    }
  }

  const record = store.get(ip);
  if (!record || now > record.resetAt) {
    store.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (record.count >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  record.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export interface ContactHandlerDeps {
  fetchImpl?: typeof fetch;
  nowImpl?: () => number;
  rateLimitStore?: Map<string, { count: number; resetAt: number }>;
  timeoutMs?: number;
  retryDelayMs?: number;
  env?: Record<string, string | undefined>;
}

const defaultRateLimitStore = new Map<string, { count: number; resetAt: number }>();

function setNoStoreHeaders(res: any): void {
  res.setHeader?.('Cache-Control', 'no-store');
  res.setHeader?.('X-Content-Type-Options', 'nosniff');
}

export function createContactHandler(deps: ContactHandlerDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const nowImpl = deps.nowImpl ?? Date.now;
  const rateLimitStore = deps.rateLimitStore ?? defaultRateLimitStore;
  const timeoutMs = deps.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const retryDelayMs = deps.retryDelayMs ?? 300;
  const env = deps.env ?? process.env;

  return async function handler(req: any, res: any) {
    setNoStoreHeaders(res);

    // 1. Method verification
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method Not Allowed' });
    }

    // 2. Enforce JSON Content-Type
    const rawContentType = req.headers?.['content-type'];
    const contentType = Array.isArray(rawContentType)
      ? rawContentType[0]
      : typeof rawContentType === 'string'
        ? rawContentType
        : '';
    if (!/^application\/json(?:\s*;|$)/i.test(contentType.trim())) {
      return res.status(415).json({ error: 'Content-Type must be application/json.' });
    }

    // 3. Bound request payload size BEFORE parsing
    const rawContentLen = req.headers?.['content-length'];
    if (rawContentLen !== undefined) {
      const parsedLen = Number(Array.isArray(rawContentLen) ? rawContentLen[0] : rawContentLen);
      if (Number.isFinite(parsedLen) && parsedLen > MAX_BODY_BYTES) {
        return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
      }
    }
    if (typeof req.body === 'string' && Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
    }
    if (Buffer.isBuffer(req.body) && req.body.byteLength > MAX_BODY_BYTES) {
      return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
    }

    // 4. Rate limiting check by IP
    const clientIp = extractClientIp(req);
    const rateStatus = checkRateLimitInStore(rateLimitStore, clientIp, nowImpl());
    if (!rateStatus.allowed) {
      res.setHeader('Retry-After', String(rateStatus.retryAfterSeconds));
      return res
        .status(429)
        .json({ error: 'Too many requests. Please wait a moment and try again.' });
    }

    // 5. Parse and validate JSON object body safely (malformed JSON -> 400, never 500)
    let parsedRaw: unknown;
    try {
      if (typeof req.body === 'string') {
        parsedRaw = req.body.trim() ? JSON.parse(req.body) : {};
      } else if (Buffer.isBuffer(req.body)) {
        const text = req.body.toString('utf8');
        parsedRaw = text.trim() ? JSON.parse(text) : {};
      } else {
        parsedRaw = req.body ?? {};
      }
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }

    if (!parsedRaw || typeof parsedRaw !== 'object' || Array.isArray(parsedRaw)) {
      return res.status(400).json({ error: 'Invalid enquiry payload.' });
    }

    const body = parsedRaw as EnquiryPayload;
    if (Buffer.byteLength(JSON.stringify(body), 'utf8') > MAX_BODY_BYTES) {
      return res.status(413).json({ error: 'Request payload exceeds maximum allowed size.' });
    }

    const { name, phone, vehicle, service, message, honeypot } = body;

    // 6. Type-safe anti-spam honeypot check
    if (honeypot !== undefined && typeof honeypot !== 'string') {
      return res.status(400).json({ error: 'Invalid enquiry payload.' });
    }
    if (typeof honeypot === 'string' && honeypot.trim().length > 0) {
      return res.status(200).json({ success: true });
    }

    // 7. Server-side validation
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const trimmedPhone = typeof phone === 'string' ? phone.trim() : '';
    const trimmedVehicle = typeof vehicle === 'string' ? vehicle.trim() : '';
    const trimmedService = typeof service === 'string' ? service.trim() : '';
    const trimmedMessage = typeof message === 'string' ? message.trim() : '';

    if (!trimmedName || trimmedName.length < 2 || trimmedName.length > 100) {
      return res.status(400).json({ error: 'Please provide a valid name (2-100 characters).' });
    }

    const phoneDigits = trimmedPhone.replace(/\D/g, '');
    if (!trimmedPhone || phoneDigits.length < 7 || trimmedPhone.length > 25) {
      return res.status(400).json({ error: 'Please provide a valid phone or WhatsApp number.' });
    }

    if (!trimmedVehicle || trimmedVehicle.length < 2 || trimmedVehicle.length > 100) {
      return res
        .status(400)
        .json({ error: 'Please provide a valid vehicle make & model (2-100 characters).' });
    }

    if (
      !trimmedService ||
      !ALLOWED_SERVICES.includes(trimmedService as (typeof ALLOWED_SERVICES)[number])
    ) {
      return res.status(400).json({ error: 'Please select a valid service interest.' });
    }

    if (trimmedMessage.length > 2000) {
      return res
        .status(400)
        .json({ error: 'Message exceeds maximum length of 2000 characters.' });
    }

    // 8. Resend API Key check
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) {
      console.error('[TMR Contact API] RESEND_API_KEY environment variable is not configured.');
      return res.status(500).json({ error: 'Enquiry service temporarily unavailable.' });
    }

    // 9. Format Timestamp in IST (Asia/Kolkata)
    const timestamp = new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'full',
      timeStyle: 'medium',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(nowImpl()));

    const textContent = `TMR AI CAR CARE
DIRECT CONSULTATION ENQUIRY

Name:
${trimmedName}

Phone / WhatsApp:
${trimmedPhone}

Vehicle Make & Model:
${trimmedVehicle}

Service Interest:
${trimmedService}

Message / Specific Requirements:
${trimmedMessage || 'None provided'}

Submitted:
${timestamp}

Source:
https://tmraicarcare.com`;

    const safeNameHtml = escapeHtml(trimmedName);
    const safePhoneHtml = escapeHtml(trimmedPhone);
    const safeTelHref = encodeURIComponent(trimmedPhone.replace(/[^\d+\-()\s]/g, ''));
    const safeVehicleHtml = escapeHtml(trimmedVehicle);
    const safeServiceHtml = escapeHtml(trimmedService);
    const safeMessageHtml = trimmedMessage ? escapeHtml(trimmedMessage) : '<em>None provided</em>';

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>New TMR AI Car Care Enquiry</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0c0c0b; color: #f1eee7; padding: 24px; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background-color: #141413; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 12px; padding: 32px;">
    <div style="border-bottom: 2px solid #FF4B00; padding-bottom: 16px; margin-bottom: 24px;">
      <p style="margin: 0; font-size: 11px; font-weight: 800; letter-spacing: 0.15em; color: #FF4B00; text-transform: uppercase;">DIRECT CONSULTATION ENQUIRY</p>
      <h1 style="margin: 6px 0 0 0; font-size: 24px; font-weight: 900; color: #ffffff; letter-spacing: -0.02em;">TMR AI CAR CARE</h1>
    </div>

    <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; width: 160px; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Customer Name:</td>
        <td style="padding: 10px 0; color: #ffffff; font-weight: 800; font-size: 16px;">${safeNameHtml}</td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Phone / WhatsApp:</td>
        <td style="padding: 10px 0; color: #FF4B00; font-weight: 800; font-size: 16px;">
          <a href="tel:${safeTelHref}" style="color: #FF4B00; text-decoration: none;">${safePhoneHtml}</a>
        </td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Vehicle:</td>
        <td style="padding: 10px 0; color: #ffffff; font-weight: 700;">${safeVehicleHtml}</td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Service Interest:</td>
        <td style="padding: 10px 0; color: #ffffff; font-weight: 700;">${safeServiceHtml}</td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em; vertical-align: top;">Message:</td>
        <td style="padding: 10px 0; color: #e5e5e5; line-height: 1.5; white-space: pre-wrap;">${safeMessageHtml}</td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Submitted:</td>
        <td style="padding: 10px 0; color: #a0a09c; font-size: 13px;">${escapeHtml(timestamp)}</td>
      </tr>
      <tr>
        <td style="padding: 10px 0; color: #888885; font-weight: 700; text-transform: uppercase; font-size: 12px; letter-spacing: 0.05em;">Source:</td>
        <td style="padding: 10px 0; color: #a0a09c; font-size: 13px;">
          <a href="https://tmraicarcare.com" style="color: #FF4B00; text-decoration: none;">https://tmraicarcare.com</a>
        </td>
      </tr>
    </table>

    <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid rgba(255, 255, 255, 0.08); text-align: center;">
      <a href="https://wa.me/${phoneDigits}?text=Hello%20${encodeURIComponent(toWellFormedString(trimmedName))},%20thank%20you%20for%20contacting%20TMR%20AI%20Car%20Care!"
         style="display: inline-block; background-color: #25D366; color: #ffffff; font-weight: 800; font-size: 12px; text-transform: uppercase; letter-spacing: 0.1em; padding: 12px 24px; border-radius: 6px; text-decoration: none;">
        Reply to Customer on WhatsApp →
      </a>
    </div>
  </div>
</body>
</html>`;

    const fromSender = env.RESEND_FROM_EMAIL || 'TMR AI Car Care <enquiry@tmraicarcare.com>';
    const idempotencyKey = sanitizeIdempotencyKey(
      req.headers?.['idempotency-key'] ?? req.headers?.['x-idempotency-key']
    );

    const resendHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };
    if (idempotencyKey) {
      resendHeaders['Idempotency-Key'] = idempotencyKey;
    }

    const resendBody = JSON.stringify({
      from: fromSender,
      to: ['3m.chandramohankandhavelu@gmail.com'],
      subject: `New TMR AI Car Care Enquiry — ${sanitizeHeaderValue(trimmedName)}`,
      text: textContent,
      html: htmlContent,
    });

    // 10. Dispatch via Resend REST API with 8s timeout + single transient retry on 5xx / network failure
    let lastStatus: number | null = null;
    let timedOut = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resendResponse = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: resendHeaders,
          body: resendBody,
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (resendResponse.ok) {
          return res.status(200).json({ success: true });
        }

        lastStatus = resendResponse.status;
        if (lastStatus >= 500 && attempt === 0) {
          if (retryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, retryDelayMs));
          }
          continue;
        }
        break;
      } catch (err: any) {
        clearTimeout(timer);
        if (err?.name === 'AbortError') {
          timedOut = true;
          break;
        }
        if (attempt === 0) {
          if (retryDelayMs > 0) {
            await new Promise((r) => setTimeout(r, retryDelayMs));
          }
          continue;
        }
      }
    }

    if (timedOut) {
      console.error('[TMR Contact API] Upstream Resend dispatch timed out.');
      return res.status(504).json({
        error: 'The enquiry dispatch timed out. Please try again or contact us on WhatsApp directly.',
      });
    }

    console.error('[TMR Contact API] Resend dispatch failed with status:', lastStatus ?? 'network');
    return res.status(502).json({
      error: 'Failed to deliver enquiry notification right now. Please try contacting us via WhatsApp directly.',
    });
  };
}

export default createContactHandler();
