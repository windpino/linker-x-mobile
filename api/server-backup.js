import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const ADMIN_APP_NAME = 'vercel-server-backup-admin';
const PLATFORM_ADMIN_UIDS = new Set(['BL1Rp07y5CXPIVJhhiiajfgljN63']);
const PLATFORM_ADMIN_GOOGLE_EMAILS = new Set(['windpino@gmail.com']);

const ALLOWED_SETTINGS_KEYS = new Set([
  'autoBackupCycle',
  'lastAutoBackupDate',
  'lastAutoBackupTime',
  'lastBackupDate',
  'lastBackupTime',
  'lastBackupId',
  'lastBackupSize',
  'keepDays'
]);

const ALLOWED_CYCLES = new Set(['manual', 'daily', 'weekly', 'monthly']);
const MAX_CHUNKS_PER_WRITE = 4;
const MAX_CHUNK_BATCH_BYTES = 2500000;
const MAX_LOAD_CHUNKS_COUNT = 8;

class BackupApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getAdminInstances() {
  const existing = getApps().find((a) => a.name === ADMIN_APP_NAME);
  if (existing) {
    return { adminAuth: getAuth(existing), adminDb: getFirestore(existing) };
  }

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
  } else if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    const app = initializeApp(
      { projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-linker-auth' },
      ADMIN_APP_NAME
    );
    return { adminAuth: getAuth(app), adminDb: getFirestore(app) };
  }

  if (!serviceAccount) return null;
  const app = initializeApp({ credential: cert(serviceAccount) }, ADMIN_APP_NAME);
  return { adminAuth: getAuth(app), adminDb: getFirestore(app) };
}

const isActive = (data) => data?.status === 'active';

function validateId(v, maxLen = 100, label = '식별자') {
  const s = String(v || '').trim();
  const re = new RegExp(`^[A-Za-z0-9_-]{1,${maxLen}}$`);
  if (!re.test(s)) {
    throw new BackupApiError(400, 'invalid-argument', `잘못된 ${label}입니다.`);
  }
  return s;
}

function isPlatformSuperAdmin(uid, platformData, decoded, account) {
  const email = String(decoded?.email || account?.email || '').toLowerCase().trim();
  const isVerifiedGoogleSuper =
    PLATFORM_ADMIN_GOOGLE_EMAILS.has(email) &&
    decoded?.email_verified === true &&
    account?.emailVerified === true;
  const hasClaim =
    decoded?.superAdmin === true ||
    decoded?.platform_admin === true ||
    decoded?.role === 'super_admin';
  return (
    PLATFORM_ADMIN_UIDS.has(uid) ||
    isVerifiedGoogleSuper ||
    hasClaim ||
    (isActive(platformData) && ['super_admin', 'platform_admin'].includes(platformData.role))
  );
}

async function resolveBackupAccess(adminDb, account, decoded, companyId, requireAdmin = false) {
  const cid = validateId(companyId, 100, '회원사 식별자');
  const uid = account?.uid || decoded?.uid;
  if (!uid) {
    throw new BackupApiError(401, 'unauthenticated', '로그인이 필요합니다.');
  }

  const [mSnap, cSnap, pSnap] = await Promise.all([
    adminDb.doc(`authz/${uid}/companies/${cid}`).get(),
    adminDb.doc(`companies/${cid}`).get(),
    adminDb.doc(`platformAccess/${uid}`).get()
  ]);

  const companyData = cSnap.exists ? cSnap.data() : null;
  if (!isActive(companyData)) {
    throw new BackupApiError(403, 'permission-denied', '활성 상태의 회원사가 아닙니다.');
  }

  const isSuper = isPlatformSuperAdmin(uid, pSnap.exists ? pSnap.data() : null, decoded, account);
  if (isSuper) {
    return { uid, cid, role: 'platform_admin', isAdmin: true };
  }

  const memData = mSnap.exists ? mSnap.data() : null;
  if (!isActive(memData) || memData.companyId !== cid) {
    throw new BackupApiError(403, 'permission-denied', '해당 회원사의 백업에 접근할 권한이 없습니다.');
  }

  const role = memData.role;
  const isAdmin = role === 'tenant_admin';
  if (!['tenant_admin', 'tenant_staff'].includes(role)) {
    throw new BackupApiError(403, 'permission-denied', '백업 접근 권한이 없습니다.');
  }

  if (requireAdmin && !isAdmin) {
    throw new BackupApiError(403, 'permission-denied', '서버 백업 저장·삭제·설정 변경은 관리자만 가능합니다.');
  }

  return { uid, cid, role, isAdmin };
}

function sanitizeBackupMetadata(raw, backupId, companyId) {
  const meta = raw && typeof raw === 'object' ? raw : {};
  const recordCounts = meta.recordCounts && typeof meta.recordCounts === 'object' ? meta.recordCounts : {};
  const cleanCounts = {};
  for (const [k, v] of Object.entries(recordCounts)) {
    if (/^[A-Za-z0-9_]{1,50}$/.test(k)) {
      const n = Number(v);
      cleanCounts[k] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    }
  }
  const chunkCount = Math.max(0, Math.floor(Number(meta.chunkCount) || 0));
  const sizeBytes = Math.max(0, Math.floor(Number(meta.sizeBytes) || 0));
  const totalCount = Math.max(0, Math.floor(Number(meta.totalCount) || 0));
  return {
    id: backupId,
    title: String(meta.title || `백업 (${meta.date || ''})`).slice(0, 200),
    memo: String(meta.memo || '').slice(0, 500),
    createdAt: String(meta.createdAt || new Date().toISOString()).slice(0, 64),
    date: String(meta.date || '').slice(0, 20),
    time: String(meta.time || '').slice(0, 30),
    creator: String(meta.creator || '관리자').slice(0, 100),
    creatorId: String(meta.creatorId || 'admin').slice(0, 100),
    cycleType: String(meta.cycleType || 'manual').slice(0, 30),
    recordCounts: cleanCounts,
    totalCount,
    sizeBytes,
    sizeFormatted: String(meta.sizeFormatted || '0 B').slice(0, 40),
    isChunked: Boolean(meta.isChunked),
    chunkCount,
    companyId
  };
}

function toListEntry(docId, raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  return {
    id: d.id || docId,
    title: d.title || `백업 (${d.date || ''})`,
    memo: d.memo || '',
    createdAt: d.createdAt || '',
    date: d.date || '',
    time: d.time || '',
    creator: d.creator || '관리자',
    creatorId: d.creatorId || '',
    cycleType: d.cycleType || 'manual',
    recordCounts: d.recordCounts || {},
    totalCount: Number(d.totalCount) || 0,
    sizeBytes: Number(d.sizeBytes) || 0,
    sizeFormatted: d.sizeFormatted || '0 B',
    isChunked: Boolean(d.isChunked),
    chunkCount: Number(d.chunkCount) || 0
  };
}

function sanitizeSettingsPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BackupApiError(400, 'invalid-argument', '올바른 백업 설정 객체가 필요합니다.');
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!ALLOWED_SETTINGS_KEYS.has(k)) continue;
    if (k === 'autoBackupCycle') {
      const cycle = String(v || 'daily');
      if (!ALLOWED_CYCLES.has(cycle)) {
        throw new BackupApiError(400, 'invalid-argument', '지원하지 않는 백업 주기입니다.');
      }
      out[k] = cycle;
    } else if (k === 'keepDays') {
      const days = Math.floor(Number(v));
      if (Number.isFinite(days) && days >= 1 && days <= 3650) {
        out[k] = days;
      }
    } else if (v === null || v === undefined) {
      out[k] = null;
    } else {
      out[k] = String(v).slice(0, 120);
    }
  }
  return out;
}

export async function handleServerBackupRequest(adminDb, account, decoded, body) {
  const payload = body && typeof body === 'object' ? body : {};
  const action = String(payload.action || '').trim();

  if (!action) {
    throw new BackupApiError(400, 'invalid-argument', '요청 action이 누락되었습니다.');
  }

  if (action === 'list') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, false);
    const snap = await adminDb.collection(`companies/${cid}/serverBackups`).get();
    const backups = snap.empty
      ? []
      : snap.docs.map((docSnap) => toListEntry(docSnap.id, docSnap.data()));
    backups.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return { ok: true, backups };
  }

  if (action === 'getSettings') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, false);
    const snap = await adminDb.doc(`companies/${cid}/settings/backupSettings`).get();
    return { ok: true, settings: snap.exists ? snap.data() : null };
  }

  if (action === 'saveSettings') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, true);
    const settings = sanitizeSettingsPayload(payload.settings);
    if (Object.keys(settings).length > 0) {
      await adminDb.doc(`companies/${cid}/settings/backupSettings`).set(settings, { merge: true });
    }
    return { ok: true, settings };
  }

  if (action === 'saveChunks') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, true);
    const backupId = validateId(payload.backupId, 120, '백업 식별자');
    const chunks = Array.isArray(payload.chunks) ? payload.chunks : [];
    if (chunks.length === 0) {
      throw new BackupApiError(400, 'invalid-argument', '저장할 백업 청크가 없습니다.');
    }
    if (chunks.length > MAX_CHUNKS_PER_WRITE) {
      throw new BackupApiError(400, 'invalid-argument', `한 번에 최대 ${MAX_CHUNKS_PER_WRITE}개 청크까지 저장할 수 있습니다.`);
    }

    let totalBytes = 0;
    const prepared = chunks.map((ch) => {
      const idx = Math.floor(Number(ch?.chunkIndex));
      if (!Number.isFinite(idx) || idx < 0 || idx > 10000) {
        throw new BackupApiError(400, 'invalid-argument', '올바르지 않은 청크 인덱스입니다.');
      }
      const content = typeof ch?.content === 'string' ? ch.content : '';
      const bytes = Buffer.byteLength(content, 'utf8');
      totalBytes += bytes;
      if (totalBytes > MAX_CHUNK_BATCH_BYTES) {
        throw new BackupApiError(413, 'resource-exhausted', '청크 전송 크기가 허용 한도를 초과했습니다.');
      }
      return {
        ref: adminDb.doc(`companies/${cid}/serverBackups/${backupId}/chunks/${String(idx)}`),
        data: { chunkIndex: idx, content }
      };
    });

    const batch = adminDb.batch();
    for (const item of prepared) {
      batch.set(item.ref, item.data);
    }
    await batch.commit();
    return { ok: true, savedCount: prepared.length };
  }

  if (action === 'finalizeBackup') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, true);
    const backupId = validateId(payload.backupId, 120, '백업 식별자');
    const metadata = sanitizeBackupMetadata(payload.metadata, backupId, cid);

    await adminDb.doc(`companies/${cid}/serverBackups/${backupId}`).set({
      ...metadata,
      data: null
    });

    await adminDb.doc(`companies/${cid}/settings/backupSettings`).set({
      lastBackupDate: metadata.date,
      lastBackupTime: metadata.time,
      lastBackupId: backupId,
      lastBackupSize: metadata.sizeFormatted
    }, { merge: true }).catch(() => {});

    return { ok: true, backup: toListEntry(backupId, metadata) };
  }

  if (action === 'loadBackupMeta') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, false);
    const backupId = validateId(payload.backupId, 120, '백업 식별자');
    const snap = await adminDb.doc(`companies/${cid}/serverBackups/${backupId}`).get();
    if (!snap.exists) {
      throw new BackupApiError(404, 'not-found', '해당 백업 파일을 서버에서 찾을 수 없습니다.');
    }
    const meta = snap.data() || {};
    return {
      ok: true,
      exists: true,
      metadata: toListEntry(snap.id, meta),
      data: !meta.isChunked && meta.data ? meta.data : null
    };
  }

  if (action === 'loadBackupChunks') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, false);
    const backupId = validateId(payload.backupId, 120, '백업 식별자');
    const startIndex = Math.max(0, Math.floor(Number(payload.startIndex) || 0));
    const count = Math.min(MAX_LOAD_CHUNKS_COUNT, Math.max(1, Math.floor(Number(payload.count) || 4)));

    const refs = [];
    for (let i = startIndex; i < startIndex + count; i++) {
      refs.push(adminDb.doc(`companies/${cid}/serverBackups/${backupId}/chunks/${String(i)}`));
    }

    const snaps = typeof adminDb.getAll === 'function'
      ? await adminDb.getAll(...refs)
      : await Promise.all(refs.map((r) => r.get()));

    let chunks = snaps
      .filter((s) => s && s.exists)
      .map((s) => {
        const d = s.data() || {};
        return {
          chunkIndex: Number(d.chunkIndex ?? s.id),
          content: typeof d.content === 'string' ? d.content : ''
        };
      });

    // Sparse/legacy chunk fallback on first request when doc IDs aren't numeric indices
    if (chunks.length === 0 && startIndex === 0) {
      const colSnap = await adminDb.collection(`companies/${cid}/serverBackups/${backupId}/chunks`).get();
      if (!colSnap.empty) {
        chunks = colSnap.docs
          .map((d) => {
            const val = d.data() || {};
            return {
              chunkIndex: Number(val.chunkIndex ?? d.id),
              content: typeof val.content === 'string' ? val.content : ''
            };
          })
          .sort((a, b) => a.chunkIndex - b.chunkIndex);
        return { ok: true, chunks, fallbackAll: true };
      }
    }

    chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
    return { ok: true, chunks };
  }

  if (action === 'deleteBackup') {
    const { cid } = await resolveBackupAccess(adminDb, account, decoded, payload.companyId, true);
    const backupId = validateId(payload.backupId, 120, '백업 식별자');
    const backupRef = adminDb.doc(`companies/${cid}/serverBackups/${backupId}`);
    const snap = await backupRef.get();
    if (!snap.exists) {
      return { ok: true, deleted: false };
    }

    const meta = snap.data() || {};
    if (meta.isChunked) {
      const chunksSnap = await adminDb.collection(`companies/${cid}/serverBackups/${backupId}/chunks`).get();
      const docs = chunksSnap.docs;
      const DEL_BATCH_SIZE = 100;
      for (let i = 0; i < docs.length; i += DEL_BATCH_SIZE) {
        const batch = adminDb.batch();
        docs.slice(i, i + DEL_BATCH_SIZE).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }

    await backupRef.delete();
    return { ok: true, deleted: true };
  }

  throw new BackupApiError(400, 'invalid-argument', `지원하지 않는 백업 요청(${action})입니다.`);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'POST 요청만 지원됩니다.' });
  }

  const authHeader = String(req.headers?.authorization || '');
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return res.status(401).json({ ok: false, code: 'unauthenticated', error: '로그인이 필요합니다.' });
  }

  const instances = getAdminInstances();
  if (!instances) {
    return res.status(503).json({
      ok: false,
      code: 'unavailable',
      error: '서버 관리자 인증키(FIREBASE_SERVICE_ACCOUNT_JSON)가 설정되지 않았습니다.'
    });
  }

  try {
    const { adminAuth, adminDb } = instances;
    const decoded = await adminAuth.verifyIdToken(idToken);
    const account = await adminAuth.getUser(decoded.uid);
    if (account.disabled || !account.emailVerified || decoded.email_verified !== true) {
      return res.status(403).json({ ok: false, code: 'permission-denied', error: '이메일 인증이 필요합니다.' });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }

    const result = await handleServerBackupRequest(adminDb, account, decoded, body);
    return res.status(200).json(result);
  } catch (err) {
    const status = err instanceof BackupApiError ? err.status : 500;
    const code = err instanceof BackupApiError ? err.code : 'internal';
    const message = err?.message || '서버 백업 처리 중 오류가 발생했습니다.';
    if (status >= 500) {
      console.error('[api/server-backup] error:', err);
    }
    return res.status(status).json({ ok: false, code, error: message });
  }
}
