export const DEFAULT_SCHEDULE_TYPES_BASE = [
  { name: '입고예정', color: '#10b981' },
  { name: '납품', color: '#3b82f6' },
  { name: '업무지시', color: '#f59e0b' },
  { name: '회식', color: '#ec4899' },
  { name: '휴무일', color: '#ef4444' },
  { name: '기타', color: '#8b5cf6' }
];

const isValidCompanyId = (companyId) => {
  const cid = String(companyId || '').trim();
  return Boolean(cid && cid !== 'default' && cid !== 'default_company');
};

const normalizeTypeColor = (color, fallback = '#3b82f6') => {
  const raw = String(color || '').trim();
  return raw || fallback;
};

export const buildDefaultScheduleTypes = (companyId = '', userId = 'system') => {
  const validCompanyId = isValidCompanyId(companyId) ? String(companyId).trim() : '';
  const safeUserId = String(userId || 'system').trim() || 'system';
  return DEFAULT_SCHEDULE_TYPES_BASE.map((base) => {
    const entry = {
      name: base.name,
      color: base.color,
      userId: safeUserId
    };
    if (validCompanyId) entry.companyId = validCompanyId;
    return entry;
  });
};

export const normalizeScheduleTypes = (types = [], companyId = '') => {
  if (!Array.isArray(types)) return [];
  const validCompanyId = isValidCompanyId(companyId) ? String(companyId).trim() : '';
  const seen = new Set();
  const result = [];

  for (const item of types) {
    if (!item) continue;
    const rawName = typeof item === 'object' ? item.name : item;
    const name = String(rawName || '').trim();
    if (!name || seen.has(name)) continue;

    // Reject explicit foreign-tenant entries
    if (
      typeof item === 'object' &&
      item.companyId &&
      validCompanyId &&
      String(item.companyId).trim() !== validCompanyId
    ) {
      continue;
    }

    seen.add(name);
    const color = typeof item === 'object'
      ? normalizeTypeColor(item.color, '#64748b')
      : '#64748b';
    const userId = typeof item === 'object'
      ? (String(item.userId || '').trim() || 'system')
      : 'system';

    const entry = typeof item === 'object'
      ? { ...item, name, color, userId }
      : { name, color, userId };

    if (validCompanyId) {
      entry.companyId = validCompanyId;
    }
    delete entry.id;
    delete entry._docId;
    result.push(entry);
  }

  return result;
};

export const addScheduleTypeItem = (
  types = [],
  { name, color = '#3b82f6', userId = 'system', companyId = '' } = {}
) => {
  const trimmedName = String(name || '').trim();
  const normalized = normalizeScheduleTypes(types, companyId);
  if (!trimmedName) {
    return { ok: false, error: '일정 유형명을 입력해주세요.', list: normalized };
  }

  if (normalized.some((t) => t.name === trimmedName)) {
    return { ok: false, error: '이미 존재하는 일정 유형입니다.', list: normalized };
  }

  const validCompanyId = isValidCompanyId(companyId) ? String(companyId).trim() : '';
  const newItem = {
    name: trimmedName,
    color: normalizeTypeColor(color, '#3b82f6'),
    userId: String(userId || 'system').trim() || 'system'
  };
  if (validCompanyId) newItem.companyId = validCompanyId;

  return {
    ok: true,
    item: newItem,
    list: [...normalized, newItem]
  };
};

export const updateScheduleTypeItem = (
  types = [],
  originalName,
  { name, color, companyId = '' } = {}
) => {
  const targetOriginal = String(originalName || '').trim();
  const nextName = String(name !== undefined ? name : targetOriginal).trim();
  const normalized = normalizeScheduleTypes(types, companyId);

  if (!targetOriginal) {
    return { ok: false, error: '수정할 일정 유형을 찾을 수 없습니다.', list: normalized };
  }
  if (!nextName) {
    return { ok: false, error: '일정 유형명을 입력해주세요.', list: normalized };
  }

  const targetIdx = normalized.findIndex((t) => t.name === targetOriginal);
  if (targetIdx === -1) {
    return { ok: false, error: '수정할 일정 유형을 찾을 수 없습니다.', list: normalized };
  }

  if (nextName !== targetOriginal && normalized.some((t) => t.name === nextName)) {
    return { ok: false, error: '이미 존재하는 일정 유형입니다.', list: normalized };
  }

  const validCompanyId = isValidCompanyId(companyId) ? String(companyId).trim() : '';
  const prevItem = normalized[targetIdx];
  const updatedItem = {
    ...prevItem,
    name: nextName,
    color: normalizeTypeColor(color !== undefined ? color : prevItem.color, prevItem.color || '#3b82f6')
  };
  if (validCompanyId) updatedItem.companyId = validCompanyId;

  const nextList = normalized.slice();
  nextList[targetIdx] = updatedItem;

  return {
    ok: true,
    item: updatedItem,
    renamed: nextName !== targetOriginal,
    list: nextList
  };
};

export const removeScheduleTypeItem = (
  types = [],
  targetName,
  { companyId = '' } = {}
) => {
  const normalized = normalizeScheduleTypes(types, companyId);
  const name = String(typeof targetName === 'object' ? targetName?.name : targetName || '').trim();

  if (!name) {
    return { ok: false, error: '삭제할 일정 유형을 찾을 수 없습니다.', list: normalized };
  }
  if (normalized.length <= 1) {
    return { ok: false, error: '최소 하나 이상의 일정 유형이 필요합니다.', list: normalized };
  }

  const nextList = normalized.filter((t) => t.name !== name);
  if (nextList.length === normalized.length) {
    return { ok: false, error: '삭제할 일정 유형을 찾을 수 없습니다.', list: normalized };
  }

  return {
    ok: true,
    removedName: name,
    list: nextList
  };
};
