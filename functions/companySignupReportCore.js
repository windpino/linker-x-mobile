/**
 * Pure server-side aggregation core for Linker X SuperAdmin "회원사 가입 리포트".
 * Zero Firebase SDK dependencies so both Cloud Functions and unit/emulator tests share exact logic.
 *
 * All date/period calculations use KST (Asia/Seoul, UTC+9).
 */

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

export const EXCLUDED_SYSTEM_COMPANY_IDS = new Set([
  'linker_x_hq',
  'system',
  'hq',
  'platform',
  'pending'
]);

const VALID_REQUEST_STATUSES = new Set(['pending', 'approved', 'rejected']);
const STATUS_PRIORITY = {
  approved: 4,
  pending: 3,
  rejected: 2
};

/**
 * Parse Firestore Timestamp / Date / epoch ms / ISO-8601 / YYYY-MM-DD into UTC epoch ms.
 * Returns null if missing, empty, or unreliable. Never guesses or falls back to Date.now().
 */
export function parseTimestampToMs(raw) {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    // Heuristic guard: year 1970..2999 in ms (~0..32503680000000)
    if (raw > 32503680000000) return null;
    return raw;
  }

  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  if (typeof raw === 'object') {
    if (typeof raw.toMillis === 'function') {
      try {
        const ms = raw.toMillis();
        return Number.isFinite(ms) ? ms : null;
      } catch {
        return null;
      }
    }
    const sec = raw._seconds ?? raw.seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      const ns = typeof (raw._nanoseconds ?? raw.nanoseconds) === 'number'
        ? (raw._nanoseconds ?? raw.nanoseconds)
        : 0;
      return Math.floor(sec * 1000 + ns / 1e6);
    }
    return null;
  }

  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;

    // Date-only YYYY-MM-DD is interpreted in KST start-of-day
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (dateOnlyMatch) {
      const y = Number(dateOnlyMatch[1]);
      const m = Number(dateOnlyMatch[2]);
      const d = Number(dateOnlyMatch[3]);
      if (!isValidCalendarYmd(y, m, d)) return null;
      const ms = Date.parse(`${s}T00:00:00.000+09:00`);
      return Number.isFinite(ms) ? ms : null;
    }

    // Require timezone designator or explicit time for ISO-like strings; avoid ambiguous plain text
    if (!/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(s)) {
      return null;
    }
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(s);
    const normalized = hasTz ? s.replace(' ', 'T') : `${s.replace(' ', 'T')}+09:00`;
    const ms = Date.parse(normalized);
    if (!Number.isFinite(ms)) return null;
    const year = new Date(ms + KST_OFFSET_MS).getUTCFullYear();
    if (year < 2000 || year > 2100) return null;
    return ms;
  }

  return null;
}

function isValidCalendarYmd(y, m, d) {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

/**
 * Convert UTC epoch ms to KST 'YYYY-MM-DD'.
 */
export function toKstDateKey(ms) {
  const kst = new Date(ms + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Convert UTC epoch ms to 'YYYY-MM-DD HH:mm:ss KST'.
 */
export function formatKstDateTime(ms) {
  const kst = new Date(ms + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  const ss = String(kst.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss} KST`;
}

function parseKstDateKeyToUtcNoon(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!isValidCalendarYmd(y, mo, d)) return null;
  return Date.UTC(y, mo - 1, d, 12, 0, 0);
}

function addDaysToKstKey(dateKey, deltaDays) {
  const noon = parseKstDateKeyToUtcNoon(dateKey);
  if (noon === null) throw new Error(`유효하지 않은 날짜 형식입니다: ${dateKey}`);
  const dt = new Date(noon + deltaDays * DAY_MS);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Resolve report date range in KST.
 */
export function resolveReportDateRange({ preset = '30d', startDate, endDate, granularity = 'auto', nowMs = Date.now() } = {}) {
  const safePreset = ['30d', '90d', 'custom'].includes(preset) ? preset : '30d';
  const todayKst = toKstDateKey(nowMs);

  let resolvedStart = '';
  let resolvedEnd = '';

  if (safePreset === '30d') {
    resolvedEnd = todayKst;
    resolvedStart = addDaysToKstKey(todayKst, -29);
  } else if (safePreset === '90d') {
    resolvedEnd = todayKst;
    resolvedStart = addDaysToKstKey(todayKst, -89);
  } else {
    if (!startDate || !endDate) {
      throw new Error('직접 선택 기간의 시작일과 종료일을 모두 입력해 주세요.');
    }
    const startNoon = parseKstDateKeyToUtcNoon(startDate);
    const endNoon = parseKstDateKeyToUtcNoon(endDate);
    if (startNoon === null || endNoon === null) {
      throw new Error('날짜 형식이 올바르지 않습니다 (YYYY-MM-DD).');
    }
    if (startNoon > endNoon) {
      throw new Error('시작일은 종료일보다 늦을 수 없습니다.');
    }
    resolvedStart = String(startDate).trim();
    resolvedEnd = String(endDate).trim();
  }

  const startUtcMs = Date.parse(`${resolvedStart}T00:00:00.000+09:00`);
  const endUtcMs = Date.parse(`${resolvedEnd}T23:59:59.999+09:00`);
  const spanDays = Math.round((parseKstDateKeyToUtcNoon(resolvedEnd) - parseKstDateKeyToUtcNoon(resolvedStart)) / DAY_MS) + 1;

  if (spanDays > MAX_RANGE_DAYS) {
    throw new Error(`조회 기간은 최대 ${MAX_RANGE_DAYS}일까지 선택할 수 있습니다.`);
  }

  const resolvedGranularity = granularity === 'daily' || granularity === 'weekly'
    ? granularity
    : (spanDays <= 45 ? 'daily' : 'weekly');

  return {
    preset: safePreset,
    startDate: resolvedStart,
    endDate: resolvedEnd,
    startUtcMs,
    endUtcMs,
    spanDays,
    granularity: resolvedGranularity
  };
}

/**
 * Generate contiguous KST daily or Monday-Sunday weekly buckets clipped to [startDate, endDate].
 */
export function buildTimeBuckets(startDate, endDate, granularity = 'daily') {
  const buckets = [];
  if (granularity === 'daily') {
    let cur = startDate;
    while (cur <= endDate) {
      buckets.push({
        key: cur,
        label: cur.slice(5), // MM-DD
        rangeLabel: cur,
        startKey: cur,
        endKey: cur,
        newCompanies: 0,
        newRequests: 0
      });
      cur = addDaysToKstKey(cur, 1);
    }
    return buckets;
  }

  // Weekly buckets: Monday..Sunday in KST, clipped to [startDate, endDate]
  let cur = startDate;
  while (cur <= endDate) {
    const noonDt = new Date(parseKstDateKeyToUtcNoon(cur));
    const dayOfWeek = noonDt.getUTCDay(); // 0=Sun..6=Sat
    const daysUntilSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
    let bucketEnd = addDaysToKstKey(cur, daysUntilSunday);
    if (bucketEnd > endDate) bucketEnd = endDate;

    buckets.push({
      key: `${cur}_${bucketEnd}`,
      label: `${cur.slice(5)}~${bucketEnd.slice(5)}`,
      rangeLabel: `${cur} ~ ${bucketEnd}`,
      startKey: cur,
      endKey: bucketEnd,
      newCompanies: 0,
      newRequests: 0
    });

    cur = addDaysToKstKey(bucketEnd, 1);
  }
  return buckets;
}

/**
 * Identify demo, test, sample, or HQ management records that must be excluded from tenant KPIs.
 */
export function isDemoOrHqRecord(docId, data = {}) {
  const lowerId = String(docId || '').trim().toLowerCase();
  if (lowerId && EXCLUDED_SYSTEM_COMPANY_IDS.has(lowerId)) return true;
  if (lowerId.startsWith('demo_') || lowerId.startsWith('test_') || lowerId.startsWith('sample_')) return true;
  if (data?.isDemo === true || data?.isTest === true || data?.demo === true) return true;
  const typeLower = String(data?.type || '').trim().toLowerCase();
  if (['hq', 'platform', 'demo', 'test'].includes(typeLower)) return true;
  if (String(data?.environment || '').trim().toLowerCase() === 'test') return true;
  return false;
}

function getRequestDedupKey(reqDoc) {
  const rawCid = String(reqDoc.companyId || '').trim();
  if (rawCid && rawCid.toLowerCase() !== 'pending') {
    return `cid:${rawCid.toLowerCase()}`;
  }
  const digitsBiz = String(reqDoc.profile?.businessNo || '').replace(/[^0-9]/g, '');
  if (digitsBiz.length >= 5) {
    return `biz:${digitsBiz}`;
  }
  const compName = String(reqDoc.profile?.companyName || '').trim().toLowerCase();
  if (compName) {
    return `name:${compName}`;
  }
  return `doc:${reqDoc.id}`;
}

function pickCanonicalRequest(group) {
  return [...group].sort((a, b) => {
    const pa = STATUS_PRIORITY[a.status] || 0;
    const pb = STATUS_PRIORITY[b.status] || 0;
    if (pb !== pa) return pb - pa;
    const ta = parseTimestampToMs(a.createdAt);
    const tb = parseTimestampToMs(b.createdAt);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return String(a.id || '').localeCompare(String(b.id || ''));
  })[0];
}

/**
 * Aggregate real company registrations & new-company signup requests.
 * Excludes staff/partner joins, existing-company links, duplicate company requests,
 * homepage inquiries, and demo/HQ records. Never emits PII.
 */
export function aggregateCompanySignupReport({
  companies = [],
  signupRequests = [],
  existingCompanyCreatedAtMap = new Map(),
  existingCompanyMetaMap = new Map(),
  range,
  missingCompanyCreatedAtFieldCount = 0,
  missingRequestCreatedAtFieldCount = 0,
  queriedAtMs = Date.now()
}) {
  const buckets = buildTimeBuckets(range.startDate, range.endDate, range.granularity);
  const bucketByDateKey = new Map();
  for (const b of buckets) {
    let cur = b.startKey;
    while (cur <= b.endKey) {
      bucketByDateKey.set(cur, b);
      cur = addDaysToKstKey(cur, 1);
    }
  }

  let demoOrHqExcluded = 0;
  let undatedCompaniesCount = Math.max(0, Number(missingCompanyCreatedAtFieldCount) || 0);
  let newCompaniesInPeriod = 0;
  const channelCounts = new Map();

  // 1. Unique companyId aggregation
  const seenCompanyIds = new Set();
  for (const comp of companies) {
    const cid = String(comp.id || '').trim();
    if (!cid || seenCompanyIds.has(cid)) continue;
    seenCompanyIds.add(cid);

    if (isDemoOrHqRecord(cid, comp)) {
      demoOrHqExcluded++;
      continue;
    }

    const createdMs = parseTimestampToMs(comp.createdAt);
    if (createdMs === null) {
      undatedCompaniesCount++;
      continue;
    }

    if (createdMs >= range.startUtcMs && createdMs <= range.endUtcMs) {
      newCompaniesInPeriod++;
      const kstKey = toKstDateKey(createdMs);
      const bucket = bucketByDateKey.get(kstKey);
      if (bucket) {
        bucket.newCompanies++;
      }

      const rawChannel = typeof comp.signupChannel === 'string' && comp.signupChannel.trim()
        ? comp.signupChannel.trim()
        : (typeof comp.signupSource === 'string' && comp.signupSource.trim()
            ? comp.signupSource.trim()
            : '');
      if (rawChannel) {
        channelCounts.set(rawChannel, (channelCounts.get(rawChannel) || 0) + 1);
      }
    }
  }

  // 2. Filter new-company signupRequests (tenant_admin creation requests only)
  let existingJoinRequestsExcluded = 0;
  let duplicateRequestsExcluded = 0;
  let undatedRequestsCount = Math.max(0, Number(missingRequestCreatedAtFieldCount) || 0);
  let undatedApprovedRequestsCount = 0;
  let unclassifiedStatusCount = 0;

  const eligibleRequests = [];
  const seenReqDocIds = new Set();

  for (const r of signupRequests) {
    const rid = String(r.id || '').trim();
    if (!rid || seenReqDocIds.has(rid)) continue;
    seenReqDocIds.add(rid);

    const reqCid = String(r.companyId || '').trim();
    const hasConcreteCid = Boolean(reqCid && reqCid.toLowerCase() !== 'pending');
    const compMeta = hasConcreteCid ? existingCompanyMetaMap.get(reqCid) : null;

    if (r.isDemo === true || r.isTest === true || (hasConcreteCid && isDemoOrHqRecord(reqCid, compMeta || {}))) {
      demoOrHqExcluded++;
      continue;
    }

    // Staff & partner requests are never new company signups
    if (r.role !== 'tenant_admin') {
      existingJoinRequestsExcluded++;
      continue;
    }

    // Explicit existing-company link markers
    if (r.mode === 'link_existing' || r.requestType === 'existing_company' || r.isExistingCompany === true) {
      existingJoinRequestsExcluded++;
      continue;
    }

    // If targeting a concrete company created strictly before this request (> 60s), it's joining an existing company
    if (hasConcreteCid) {
      const compCreatedMs = existingCompanyCreatedAtMap.get(reqCid);
      const reqCreatedMs = parseTimestampToMs(r.createdAt);
      if (compCreatedMs !== undefined && compCreatedMs !== null && reqCreatedMs !== null && compCreatedMs < reqCreatedMs - 60_000) {
        existingJoinRequestsExcluded++;
        continue;
      }
    }

    eligibleRequests.push(r);
  }

  // 3. Deduplicate repeated new-company requests for the same company
  const grouped = new Map();
  for (const r of eligibleRequests) {
    const key = getRequestDedupKey(r);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(r);
  }

  const canonicalRequests = [];
  for (const group of grouped.values()) {
    if (group.length > 1) {
      duplicateRequestsExcluded += group.length - 1;
    }
    canonicalRequests.push(pickCanonicalRequest(group));
  }

  // 4. Compute request metrics
  let currentPendingRequests = 0;
  let newCompanyRequestsInPeriod = 0;
  let approvedNewCompanyRequestsInPeriod = 0;

  const statusCounts = {
    pending: 0,
    approved: 0,
    rejected: 0,
    unclassified: 0
  };

  for (const r of canonicalRequests) {
    const statusValid = VALID_REQUEST_STATUSES.has(r.status);
    if (!statusValid) {
      unclassifiedStatusCount++;
    } else if (r.status === 'pending') {
      currentPendingRequests++;
    }

    const createdMs = parseTimestampToMs(r.createdAt);
    if (createdMs === null) {
      undatedRequestsCount++;
    } else if (createdMs >= range.startUtcMs && createdMs <= range.endUtcMs) {
      newCompanyRequestsInPeriod++;
      const kstKey = toKstDateKey(createdMs);
      const bucket = bucketByDateKey.get(kstKey);
      if (bucket) {
        bucket.newRequests++;
      }

      if (statusValid) {
        statusCounts[r.status]++;
      } else {
        statusCounts.unclassified++;
      }
    }

    if (r.status === 'approved') {
      const approvedMs = parseTimestampToMs(r.approvedAt);
      if (approvedMs === null) {
        undatedApprovedRequestsCount++;
      } else if (approvedMs >= range.startUtcMs && approvedMs <= range.endUtcMs) {
        approvedNewCompanyRequestsInPeriod++;
      }
    }
  }

  const requestStatusDistribution = [
    { key: 'pending', label: '승인 대기', count: statusCounts.pending },
    { key: 'approved', label: '승인 완료', count: statusCounts.approved },
    { key: 'rejected', label: '반려', count: statusCounts.rejected }
  ];
  if (statusCounts.unclassified > 0) {
    requestStatusDistribution.push({
      key: 'unclassified',
      label: '집계 불가 (상태 미확인)',
      count: statusCounts.unclassified
    });
  }

  const signupChannels = channelCounts.size > 0
    ? Array.from(channelCounts.entries())
        .map(([channel, count]) => ({ channel, count }))
        .sort((a, b) => b.count - a.count)
    : null;

  return {
    meta: {
      timezone: 'Asia/Seoul',
      timezoneLabel: '한국 시간(KST, UTC+9)',
      preset: range.preset,
      startDate: range.startDate,
      endDate: range.endDate,
      spanDays: range.spanDays,
      granularity: range.granularity,
      queriedAt: formatKstDateTime(queriedAtMs),
      queriedAtIso: new Date(queriedAtMs).toISOString(),
      basis: {
        newCompanies: '고유 회사 ID 기준 · 회사 등록일(createdAt) KST 범위 집계',
        newRequests: '신규 개설 대표 신청(중복 제거) · 신청일(createdAt) KST 범위 집계',
        approvedRequests: '신규 개설 승인 · 승인일(approvedAt) KST 범위 집계',
        currentPending: '기간 필터와 무관한 현재 시점 전체 승인 대기 건수'
      },
      excludedDescription: '직원 합류·거래처 연결·기존 회사 합류·중복 신청·홈페이지 도입 문의·데모 및 본사 관리용 데이터 제외'
    },
    kpis: {
      newCompaniesInPeriod,
      newCompanyRequestsInPeriod,
      approvedNewCompanyRequestsInPeriod,
      currentPendingRequests
    },
    dataQuality: {
      undatedCompaniesCount,
      undatedRequestsCount,
      undatedApprovedRequestsCount,
      unclassifiedStatusCount,
      duplicateRequestsExcluded,
      existingJoinRequestsExcluded,
      demoOrHqExcluded
    },
    trend: buckets,
    requestStatusDistribution,
    signupChannels
  };
}
