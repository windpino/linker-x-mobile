/**
 * Shared Email Delivery & Direct Clickable Verification Link Builder
 * Security rule: NEVER log raw verification links, oobCodes, or HTML/text email bodies.
 */

export const ALLOWED_APP_ORIGINS = new Set([
  'https://linker-x-project.vercel.app',
  'https://linker-x-mobile.vercel.app',
  'https://lx-mobile.vercel.app',
  'https://linker-x-homepage.vercel.app',
  'https://link-x-6606e.firebaseapp.com'
]);

/**
 * Resolves a requested origin against the production allowlist.
 * Strictly blocks localhost, 127.0.0.1, or untrusted external domains.
 */
export function resolveSafeAppOrigin(
  requestedOrigin,
  defaultOrigin = 'https://linker-x-project.vercel.app'
) {
  const safeDefault = ALLOWED_APP_ORIGINS.has(defaultOrigin)
    ? defaultOrigin
    : 'https://linker-x-project.vercel.app';
  if (!requestedOrigin || typeof requestedOrigin !== 'string') return safeDefault;
  try {
    const parsed = new URL(requestedOrigin);
    if (ALLOWED_APP_ORIGINS.has(parsed.origin)) {
      return parsed.origin;
    }
  } catch {}
  return safeDefault;
}

/**
 * Extracts Firebase oobCode from a generated verification link and constructs
 * a direct in-app clickable URL:
 *   `${safeOrigin}/?mode=verifyEmail&oobCode=${oobCode}&signupTarget=${safeTarget}`
 */
export function buildClickableVerificationLink(
  rawFirebaseLink,
  { origin, signupTarget, defaultOrigin } = {}
) {
  const safeOrigin = resolveSafeAppOrigin(origin, defaultOrigin);
  const safeTarget = signupTarget === 'existing_tenant' ? 'existing_tenant' : 'new_tenant';
  if (!rawFirebaseLink || typeof rawFirebaseLink !== 'string') return rawFirebaseLink;
  try {
    const parsed = new URL(rawFirebaseLink);
    const oobCode = parsed.searchParams.get('oobCode');
    if (oobCode) {
      return `${safeOrigin}/?mode=verifyEmail&oobCode=${encodeURIComponent(oobCode)}&signupTarget=${encodeURIComponent(safeTarget)}`;
    }
  } catch {}
  return rawFirebaseLink;
}

/**
 * Returns true when either Resend API or SMTP credentials are configured.
 */
export function isCustomMailTransportConfigured(
  env = typeof process !== 'undefined' ? process.env : {}
) {
  const resendApiKey = env?.RESEND_API_KEY ? String(env.RESEND_API_KEY).trim() : '';
  if (resendApiKey) return true;
  const smtpUser = env?.SMTP_USER ? String(env.SMTP_USER).trim() : '';
  const smtpPass = env?.SMTP_PASS ? String(env.SMTP_PASS).trim() : '';
  return Boolean(smtpUser && smtpPass);
}

/**
 * Delivers custom HTML + plaintext verification email via Resend or SMTP (nodemailer).
 * Returns `{ sent: true, provider, id }` or `{ sent: false, reason }`.
 */
export async function deliverVerificationEmail({ to, subject, html, text }) {
  const cleanTo = typeof to === 'string' ? to.trim() : '';
  if (!cleanTo || !subject || !html) {
    return { sent: false, reason: 'INVALID_EMAIL_PAYLOAD' };
  }

  const resendApiKey = typeof process !== 'undefined' && process.env?.RESEND_API_KEY
    ? String(process.env.RESEND_API_KEY).trim()
    : '';
  if (resendApiKey) {
    const from = (process.env.MAIL_FROM && String(process.env.MAIL_FROM).trim()) ||
      '링커엑스 <onboarding@resend.dev>';
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from,
        to: [cleanTo],
        subject,
        html,
        text: text || undefined
      })
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Resend delivery failed (${response.status}): ${errText.slice(0, 200)}`);
    }
    const payload = await response.json().catch(() => ({}));
    return { sent: true, provider: 'resend', id: payload?.id || null };
  }

  const smtpUser = typeof process !== 'undefined' && process.env?.SMTP_USER
    ? String(process.env.SMTP_USER).trim()
    : '';
  const smtpPass = typeof process !== 'undefined' && process.env?.SMTP_PASS
    ? String(process.env.SMTP_PASS).trim()
    : '';

  if (smtpUser && smtpPass) {
    const { default: nodemailer } = await import('nodemailer');
    const host = (process.env.SMTP_HOST && String(process.env.SMTP_HOST).trim()) || 'smtp.gmail.com';
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = (process.env.SMTP_SECURE ?? 'true') !== 'false';
    const from = (process.env.MAIL_FROM && String(process.env.MAIL_FROM).trim()) ||
      `링커엑스 <${smtpUser}>`;

    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user: smtpUser, pass: smtpPass }
    });

    const info = await transporter.sendMail({
      from,
      to: cleanTo,
      subject,
      html,
      text: text || undefined
    });
    return { sent: true, provider: 'smtp', id: info?.messageId || null };
  }

  return { sent: false, reason: 'MAIL_TRANSPORT_NOT_CONFIGURED' };
}
