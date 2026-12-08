/**
 * Pure normalization helpers shared between Desktop and Mobile SuperAdmin
 * so 회원사 관리 renders the exact same authoritative company dataset and ordering.
 */

export function normalizeTimestampValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '' : val.toISOString();
  }
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      try {
        const d = val.toDate();
        return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : '';
      } catch {
        return '';
      }
    }
    const sec = val._seconds ?? val.seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      const ns = Number(val._nanoseconds ?? val.nanoseconds ?? 0);
      return new Date(sec * 1000 + Math.floor(ns / 1e6)).toISOString();
    }
  }
  return '';
}

export function normalizePlatformCompany(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cid = String(raw.id || raw.companyId || '').trim();
  if (!cid || raw.status === 'deleted') return null;

  const name = String(raw.name || raw.companyName || cid).trim();
  const repEmail = String(raw.representativeEmail || '').trim();
  const bizEmail = String(raw.businessContactEmail || '').trim();
  const email = String(raw.email || repEmail || bizEmail || '').trim();
  const contact = String(raw.managerContact || raw.contact || raw.phone || '').trim();
  const createdAt = normalizeTimestampValue(raw.createdAt);
  const updatedAt = normalizeTimestampValue(raw.updatedAt);

  return {
    ...raw,
    id: cid,
    companyId: cid,
    name,
    companyName: String(raw.companyName || name).trim(),
    ceo: String(raw.ceo || '').trim(),
    businessNo: String(raw.businessNo || raw.bizNum || '').trim(),
    email,
    representativeEmail: repEmail || email,
    businessContactEmail: bizEmail || email,
    contact,
    managerContact: contact,
    category: String(raw.category || '회원사').trim(),
    status: String(raw.status || 'active').trim() || 'active',
    plan: String(raw.plan || '').trim(),
    expiryDate: normalizeTimestampValue(raw.expiryDate) || String(raw.expiryDate || '').trim(),
    trialStartDate: normalizeTimestampValue(raw.trialStartDate) || String(raw.trialStartDate || '').trim(),
    trialEndDate: normalizeTimestampValue(raw.trialEndDate) || String(raw.trialEndDate || '').trim(),
    monthlyFee: Number.isFinite(Number(raw.monthlyFee)) ? Number(raw.monthlyFee) : 0,
    createdAt,
    updatedAt
  };
}

export function normalizePlatformCompaniesList(rawList = []) {
  const map = new Map();
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const norm = normalizePlatformCompany(item);
    if (!norm) continue;
    const prev = map.get(norm.id);
    if (!prev) {
      map.set(norm.id, norm);
    } else {
      const prevTime = Date.parse(prev.updatedAt || prev.createdAt || '') || 0;
      const nextTime = Date.parse(norm.updatedAt || norm.createdAt || '') || 0;
      map.set(norm.id, nextTime >= prevTime ? { ...prev, ...norm } : { ...norm, ...prev });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const tA = Date.parse(a.createdAt || '') || 0;
    const tB = Date.parse(b.createdAt || '') || 0;
    if (tA !== tB) return tB - tA;
    return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
  });
}
