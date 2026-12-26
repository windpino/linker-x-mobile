import { auth } from '../firebase';

const API_ENDPOINT = '/api/server-backup';
const CHUNK_CHAR_LIMIT = 200000;
const UPLOAD_BATCH_SIZE = 3;
const DOWNLOAD_BATCH_SIZE = 4;

/**
 * Call /api/server-backup with Firebase ID token authentication.
 * Retries once with a force-refreshed token on HTTP 401.
 */
async function callServerBackupApi(action, payload = {}, retryAuth = true) {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('로그인이 필요합니다. 다시 로그인한 뒤 시도해 주세요.');
  }

  let token = '';
  try {
    token = await user.getIdToken(!retryAuth);
  } catch (err) {
    throw new Error('인증 토큰을 가져오지 못했습니다: ' + (err?.message || String(err)));
  }

  const res = await fetch(API_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ action, ...payload })
  });

  if (res.status === 401 && retryAuth) {
    return callServerBackupApi(action, payload, false);
  }

  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = null;
  }

  if (!res.ok || !data || data.ok === false) {
    const serverMsg = data?.error?.message || data?.error || data?.message;
    throw new Error(serverMsg || `서버 백업 요청에 실패했습니다. (HTTP ${res.status})`);
  }

  return data;
}

/**
 * Format bytes to readable string (e.g. 1.2 MB, 450 KB)
 */
export const formatBytes = (bytes, decimals = 1) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

/**
 * Extract summary statistics of ERP entities
 */
export const extractRecordCounts = (data) => {
  if (!data || typeof data !== 'object') return { total: 0 };
  const counts = {
    partners: Array.isArray(data.partners) ? data.partners.length : 0,
    products: Array.isArray(data.products) ? data.products.length : 0,
    salesInvoices: Array.isArray(data.salesInvoices) ? data.salesInvoices.length : 0,
    purchaseInvoices: Array.isArray(data.purchaseInvoices) ? data.purchaseInvoices.length : 0,
    salesOrders: Array.isArray(data.salesOrders) ? data.salesOrders.length : 0,
    purchaseOrders: Array.isArray(data.purchaseOrders) ? data.purchaseOrders.length : 0,
    quotations: Array.isArray(data.quotations) ? data.quotations.length : 0,
    inventoryTransfers: Array.isArray(data.inventoryTransferHistory) ? data.inventoryTransferHistory.length : 0,
    inventoryAdjustments: Array.isArray(data.inventoryAdjustments) ? data.inventoryAdjustments.length : 0,
    stockTransferRequests: Array.isArray(data.stockTransferRequests) ? data.stockTransferRequests.length : 0,
    returnRequests: Array.isArray(data.returnRequests) ? data.returnRequests.length : 0,
    actionLogs: Array.isArray(data.actionLogs) ? data.actionLogs.length : 0,
    schedules: Array.isArray(data.schedules) ? data.schedules.length : 0,
    warehouses: Array.isArray(data.warehouses) ? data.warehouses.length : 0,
    accounts: Array.isArray(data.accounts) ? data.accounts.length : 0
  };
  const total = Object.values(counts).reduce((acc, c) => acc + c, 0);
  return { ...counts, total };
};

/**
 * Save full ERP backup to server via /api/server-backup.
 * Splits payload into 200,000-char chunks (~350-550KB UTF-8) and uploads 3 chunks per request.
 */
export const saveServerBackup = async (companyId, backupData, options = {}) => {
  if (!companyId) throw new Error('회원사 식별자(companyId)가 누락되었습니다.');
  if (!backupData || typeof backupData !== 'object') throw new Error('백업할 데이터가 올바르지 않습니다.');

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const todayStr = `${y}-${m}-${d}`;
  const timeStr = now.toLocaleTimeString('ko-KR', { hour12: false });
  const backupId = `bk_${y}${m}${d}_${now.getTime()}`;

  const counts = extractRecordCounts(backupData);
  const jsonStr = JSON.stringify(backupData);
  const sizeBytes = new Blob([jsonStr]).size;
  const sizeFormatted = formatBytes(sizeBytes);

  const isChunked = true;
  const totalChunks = Math.max(1, Math.ceil(jsonStr.length / CHUNK_CHAR_LIMIT));

  const metadata = {
    id: backupId,
    title: options.title || `정기 서버 백업 (${todayStr} ${timeStr})`,
    memo: options.memo || '',
    createdAt: now.toISOString(),
    date: todayStr,
    time: timeStr,
    creator: options.creator || '관리자',
    creatorId: options.creatorId || 'admin',
    cycleType: options.cycleType || 'manual',
    recordCounts: counts,
    totalCount: counts.total,
    sizeBytes,
    sizeFormatted,
    isChunked,
    chunkCount: totalChunks,
    companyId
  };

  for (let i = 0; i < totalChunks; i += UPLOAD_BATCH_SIZE) {
    const end = Math.min(i + UPLOAD_BATCH_SIZE, totalChunks);
    const chunks = [];
    for (let j = i; j < end; j++) {
      chunks.push({
        chunkIndex: j,
        content: jsonStr.slice(j * CHUNK_CHAR_LIMIT, (j + 1) * CHUNK_CHAR_LIMIT)
      });
    }
    await callServerBackupApi('saveChunks', {
      companyId,
      backupId,
      chunks
    });
    if (typeof options.onProgress === 'function') {
      try {
        options.onProgress(end, totalChunks);
      } catch {
        // ignore progress callback error
      }
    }
  }

  await callServerBackupApi('finalizeBackup', {
    companyId,
    backupId,
    metadata
  });

  return {
    ...metadata,
    success: true
  };
};

/**
 * Fetch list of all server backups (metadata only for speed)
 */
export const fetchServerBackups = async (companyId, options = {}) => {
  if (!companyId) return [];
  try {
    const res = await callServerBackupApi('list', { companyId });
    const list = Array.isArray(res.backups) ? res.backups : [];
    list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return list;
  } catch (err) {
    console.error('[ServerBackup] Fetch list error:', err);
    if (options.throwOnError) throw err;
    return [];
  }
};

/**
 * Load full backup payload from server (recombining chunks in batches)
 */
export const loadServerBackupData = async (companyId, backupId, options = {}) => {
  if (!companyId || !backupId) throw new Error('백업 식별자가 누락되었습니다.');

  const metaRes = await callServerBackupApi('loadBackupMeta', { companyId, backupId });
  const meta = metaRes.metadata || {};
  if (!meta.isChunked && metaRes.data) {
    return metaRes.data;
  }

  const expectedCount = Math.max(0, Number(meta.chunkCount) || 0);
  const collected = [];
  let startIndex = 0;

  while (true) {
    const chunkRes = await callServerBackupApi('loadBackupChunks', {
      companyId,
      backupId,
      startIndex,
      count: DOWNLOAD_BATCH_SIZE
    });
    const batch = Array.isArray(chunkRes.chunks) ? chunkRes.chunks : [];
    if (batch.length === 0) break;

    collected.push(...batch);
    if (typeof options.onProgress === 'function' && expectedCount > 0) {
      try {
        options.onProgress(Math.min(collected.length, expectedCount), expectedCount);
      } catch {
        // ignore progress callback error
      }
    }

    if (chunkRes.fallbackAll) break;
    startIndex += DOWNLOAD_BATCH_SIZE;
    if (expectedCount > 0 && startIndex >= expectedCount) break;
    if (batch.length < DOWNLOAD_BATCH_SIZE && expectedCount === 0) break;
  }

  if (collected.length === 0) {
    throw new Error('백업 데이터 청크를 불러올 수 없습니다.');
  }

  collected.sort((a, b) => Number(a.chunkIndex) - Number(b.chunkIndex));
  const fullJsonStr = collected.map((c) => c.content || '').join('');
  return JSON.parse(fullJsonStr);
};

/**
 * Delete a server backup
 */
export const deleteServerBackup = async (companyId, backupId) => {
  if (!companyId || !backupId) return false;
  await callServerBackupApi('deleteBackup', { companyId, backupId });
  return true;
};

/**
 * Get company auto-backup settings
 */
export const getBackupSettings = async (companyId) => {
  const defaultSettings = {
    autoBackupCycle: 'daily',
    lastAutoBackupDate: null,
    lastAutoBackupTime: null,
    keepDays: 90
  };

  if (!companyId) return defaultSettings;

  try {
    const res = await callServerBackupApi('getSettings', { companyId });
    if (res.settings && typeof res.settings === 'object') {
      const merged = { ...defaultSettings, ...res.settings };
      try {
        localStorage.setItem(`backupSettings_${companyId}`, JSON.stringify(merged));
      } catch {
        // ignore storage quota errors
      }
      return merged;
    }
  } catch (e) {
    console.warn('[ServerBackup] getBackupSettings error:', e);
  }

  try {
    const local = localStorage.getItem(`backupSettings_${companyId}`);
    if (local) return { ...defaultSettings, ...JSON.parse(local) };
  } catch {
    // ignore parse error
  }

  return defaultSettings;
};

/**
 * Save company auto-backup settings
 */
export const saveBackupSettings = async (companyId, settings) => {
  if (!companyId) return;
  try {
    await callServerBackupApi('saveSettings', { companyId, settings });
    try {
      localStorage.setItem(`backupSettings_${companyId}`, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  } catch (e) {
    console.error('[ServerBackup] saveBackupSettings error:', e);
    throw e;
  }
};

/**
 * Check if auto-backup is due and execute if required
 */
export const checkAndRunAutoBackup = async (companyId, fullData, currentUser) => {
  if (!companyId || !fullData || !currentUser) return null;

  try {
    const settings = await getBackupSettings(companyId);
    const cycle = settings.autoBackupCycle || 'daily';
    if (cycle === 'manual') return null;

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const todayStr = `${y}-${m}-${d}`;
    const lastDate = settings.lastAutoBackupDate;

    let isDue = false;

    if (!lastDate) {
      isDue = true;
    } else if (cycle === 'daily') {
      isDue = todayStr !== lastDate;
    } else if (cycle === 'weekly') {
      const last = new Date(lastDate);
      const diffDays = Math.floor((now.getTime() - last.getTime()) / (1000 * 60 * 60 * 24));
      isDue = diffDays >= 7;
    } else if (cycle === 'monthly') {
      const lastMonth = lastDate.slice(0, 7);
      const currentMonth = `${y}-${m}`;
      isDue = currentMonth !== lastMonth;
    }

    if (isDue) {
      console.log(`[ServerBackup] Automatic ${cycle} backup triggered for company ${companyId}`);
      const res = await saveServerBackup(companyId, fullData, {
        title: `[자동 정기 백업] ${todayStr} (${cycle === 'daily' ? '매일' : cycle === 'weekly' ? '매주' : '매월'})`,
        memo: '시스템 주기별 자동 백업',
        creator: '시스템 (자동백업)',
        creatorId: 'system',
        cycleType: cycle
      });

      await saveBackupSettings(companyId, {
        ...settings,
        lastAutoBackupDate: todayStr,
        lastAutoBackupTime: now.toLocaleTimeString('ko-KR', { hour12: false })
      });

      return res;
    }
  } catch (err) {
    console.warn('[ServerBackup] Auto backup check error:', err);
  }
  return null;
};
