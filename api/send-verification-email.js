import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { generateVerificationEmailHtml, generateVerificationEmailPlainText } from '../functions/emailTemplates.js';
import { buildClickableVerificationLink, resolveSafeAppOrigin, deliverVerificationEmail, isCustomMailTransportConfigured } from '../functions/emailDelivery.js';

const DEFAULT_ORIGIN = 'https://linker-x-mobile.vercel.app';
const ADMIN_APP_NAME = 'vercel-email-admin';

function getAdminAuthInstance() {
  const existing = getApps().find((a) => a.name === ADMIN_APP_NAME);
  if (existing) return getAuth(existing);

  let serviceAccount = null;
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
      return null;
    }
  } else if (
    process.env.FIREBASE_PROJECT_ID &&
    process.env.FIREBASE_CLIENT_EMAIL &&
    process.env.FIREBASE_PRIVATE_KEY
  ) {
    serviceAccount = {
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: String(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n')
    };
  }

  if (!serviceAccount) return null;
  const app = initializeApp({ credential: cert(serviceAccount) }, ADMIN_APP_NAME);
  return getAuth(app);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  if (!isCustomMailTransportConfigured()) {
    return res.status(200).json({
      ok: false,
      status: 'not_configured',
      reason: 'MAIL_TRANSPORT_NOT_CONFIGURED'
    });
  }

  const authHeader = String(req.headers?.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token' });
  }

  const adminAuth = getAdminAuthInstance();
  if (!adminAuth) {
    return res.status(503).json({
      ok: false,
      status: 'not_configured',
      reason: 'FIREBASE_ADMIN_NOT_CONFIGURED'
    });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const user = await adminAuth.getUser(decoded.uid);
    if (user.disabled || !user.email) {
      return res.status(403).json({ ok: false, error: 'Account is disabled or missing email' });
    }
    if (user.emailVerified === true) {
      return res.status(200).json({ ok: true, status: 'already_verified' });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        body = {};
      }
    }
    body = body && typeof body === 'object' ? body : {};

    const safeTarget = body.signupTarget === 'existing_tenant' ? 'existing_tenant' : 'new_tenant';
    const safeOrigin = resolveSafeAppOrigin(body.origin, DEFAULT_ORIGIN);
    const actionCodeSettings = {
      url: `${safeOrigin}/?emailVerified=1&signupTarget=${safeTarget}`,
      handleCodeInApp: true
    };

    const rawLink = await adminAuth.generateEmailVerificationLink(user.email, actionCodeSettings);
    const clickableLink = buildClickableVerificationLink(rawLink, {
      origin: body.origin,
      signupTarget: safeTarget,
      defaultOrigin: DEFAULT_ORIGIN
    });

    const html = generateVerificationEmailHtml({
      link: clickableLink,
      email: user.email,
      assetBaseUrl: safeOrigin
    });
    const text = generateVerificationEmailPlainText({
      link: clickableLink,
      email: user.email
    });

    const delivery = await deliverVerificationEmail({
      to: user.email,
      subject: '[링커엑스] 이메일 주소를 확인해 주세요',
      html,
      text
    });

    if (!delivery.sent) {
      return res.status(503).json({
        ok: false,
        status: 'not_configured',
        reason: delivery.reason
      });
    }

    return res.status(200).json({
      ok: true,
      status: 'sent',
      provider: delivery.provider
    });
  } catch (err) {
    console.error('[send-verification-email] Error:', err?.code || err?.message || 'unknown');
    return res.status(500).json({
      ok: false,
      error: 'Failed to process verification email request'
    });
  }
}
