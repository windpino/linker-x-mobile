/**
 * Shared pure utilities for per-user dashboard layout persistence & lock state.
 * Used identically across PC (DesktopApp) and Mobile (App).
 *
 * Behavior:
 * - First-time user (no saved layout): starts unlocked (`isDashboardLocked: false`)
 *   so the user can adjust calendar height/split width and widget sizes/order.
 * - Every layout adjustment (calendar height/width, widget row height, widget order/selection,
 *   mode 1/2/3, sidebar collapse, schedule type filter) automatically persists the user's
 *   final state to user-scoped localStorage (`lx_dash_layout_${companyId}_${userKey}`)
 *   and Firestore (`companies/${companyId}/userDashboardConfig/${userKey}`).
 * - On re-login (same browser or another device with the same account), any saved layout
 *   (`hasSavedLayout: true`) is restored and locked (`isDashboardLocked: true`) automatically.
 */

export const DEFAULT_DASHBOARD_MODES = {
  1: {
    widgets: ['Schedule', 'OrderList', 'Inventory', 'Sales', 'Purchase', 'Warehouses'],
    calendarHeight: 540,
    calendarWidthPercent: 50,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '종합 운영 모드'
  },
  2: {
    widgets: ['Sales', 'OrderList', 'Receivables', 'Inventory', 'Schedule', 'Warehouses'],
    calendarHeight: 480,
    calendarWidthPercent: 45,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '매출·수주 집중 모드'
  },
  3: {
    widgets: ['Inventory', 'Warehouses', 'Purchase', 'OrderList', 'Schedule', 'Sales'],
    calendarHeight: 520,
    calendarWidthPercent: 55,
    widgetRowHeight: 290,
    isDashboardLocked: false,
    hasSavedLayout: false,
    hiddenScheduleTypes: [],
    name: '재고·물류 집중 모드'
  }
};

export const DASHBOARD_LAYOUT_STORAGE_PREFIX = 'lx_dash_layout_';
export const LAST_LOGIN_EMAIL_STORAGE_KEY = 'lx_last_login_email';

export function clampNumber(value, min, max, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function clampCalendarHeight(value, fallback = 540) {
  return clampNumber(value, 240, 1400, fallback);
}

export function clampCalendarWidthPercent(value, fallback = 50) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num * 10) / 10;
  return Math.max(35, Math.min(80, rounded));
}

export function clampWidgetRowHeight(value, fallback = 290) {
  return clampNumber(value, 180, 560, fallback);
}

export function normalizeModeNumber(mode) {
  const num = Number(mode);
  return (num === 1 || num === 2 || num === 3) ? num : 1;
}

function cleanUserKeySegment(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '.' || s === '..' || s.includes('/')) return '';
  return s;
}

/**
 * Resolves the canonical stable per-user layout identifier.
 * Prefers immutable Firebase auth UID (`authUid` / `uid`) so staff profile edits,
 * email/Google sign-in, and SuperAdmin support mode always resolve to one stable key.
 * Falls back to `userId` / `id` / `email` / `name` when UID is absent.
 */
export function resolveDashboardUserId(user) {
  if (!user || typeof user !== 'object') return '';
  const candidates = [
    user.authUid,
    user.uid,
    user.userId,
    user.id,
    user.email,
    user.name
  ];
  for (const c of candidates) {
    const cleaned = cleanUserKeySegment(c);
    if (cleaned) return cleaned;
  }
  return '';
}

/**
 * Returns deduplicated candidate document IDs (canonical first, followed by legacy keys)
 * so previously saved layouts under `userId` or `email` are automatically found and migrated.
 */
export function getDashboardConfigCandidateDocIds(user) {
  if (!user || typeof user !== 'object') return [];
  const raw = [
    user.authUid,
    user.uid,
    user.userId,
    user.legacyId,
    user.id,
    user.email,
    user.name
  ];
  const out = [];
  const seen = new Set();
  for (const c of raw) {
    const cleaned = cleanUserKeySegment(c);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

export function getDashboardLayoutStorageKey(user) {
  if (!user || typeof user !== 'object') return null;
  const companyId = cleanUserKeySegment(user.companyId);
  if (!companyId || companyId === 'default' || companyId === 'default_company') return null;
  const userId = resolveDashboardUserId(user);
  if (!userId) return null;
  return `${DASHBOARD_LAYOUT_STORAGE_PREFIX}${companyId}_${userId}`;
}

export function getDashboardLayoutCandidateKeys(user) {
  if (!user || typeof user !== 'object') return [];
  const companyId = cleanUserKeySegment(user.companyId);
  if (!companyId || companyId === 'default' || companyId === 'default_company') return [];
  return getDashboardConfigCandidateDocIds(user).map(
    (uidKey) => `${DASHBOARD_LAYOUT_STORAGE_PREFIX}${companyId}_${uidKey}`
  );
}

export function loadRememberedLoginEmail(storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage || typeof storage.getItem !== 'function') return '';
  try {
    const raw = storage.getItem(LAST_LOGIN_EMAIL_STORAGE_KEY);
    return typeof raw === 'string' ? raw.trim() : '';
  } catch {
    return '';
  }
}

export function saveRememberedLoginEmail(email, remember = true, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage || typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') return false;
  try {
    const cleaned = String(email || '').trim().toLowerCase();
    if (remember && cleaned && cleaned.includes('@')) {
      storage.setItem(LAST_LOGIN_EMAIL_STORAGE_KEY, cleaned);
      return true;
    }
    if (!remember) {
      storage.removeItem(LAST_LOGIN_EMAIL_STORAGE_KEY);
    }
    return false;
  } catch {
    return false;
  }
}

function sanitizeWidgetsList(rawWidgets, fallbackWidgets) {
  if (!Array.isArray(rawWidgets) || rawWidgets.length === 0) {
    return [...fallbackWidgets];
  }
  const filtered = rawWidgets.filter(id => id && id !== 'Calendar');
  return filtered.length > 0 ? filtered : [...fallbackWidgets];
}

function normalizeModeEntry(entry, modeNum) {
  const m = normalizeModeNumber(modeNum);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  if (!entry || typeof entry !== 'object') return null;

  const hasSavedLayout = Boolean(entry.hasSavedLayout);
  const updatedAt = typeof entry.updatedAt === 'string' ? entry.updatedAt : '';

  return {
    widgets: sanitizeWidgetsList(entry.widgets, fallback.widgets),
    calendarHeight: clampCalendarHeight(entry.calendarHeight, fallback.calendarHeight),
    calendarWidthPercent: clampCalendarWidthPercent(entry.calendarWidthPercent, fallback.calendarWidthPercent),
    widgetRowHeight: clampWidgetRowHeight(entry.widgetRowHeight, fallback.widgetRowHeight),
    isDashboardLocked: hasSavedLayout ? true : Boolean(entry.isDashboardLocked),
    hasSavedLayout,
    hiddenScheduleTypes: Array.isArray(entry.hiddenScheduleTypes) ? [...entry.hiddenScheduleTypes] : [],
    allWidgets: Array.isArray(entry.allWidgets) && entry.allWidgets.length > 0 ? [...entry.allWidgets] : null,
    ...(typeof entry.isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed: entry.isSidebarCollapsed } : {}),
    updatedAt
  };
}

export function normalizeRemoteDashboardConfig(rawData) {
  if (!rawData || typeof rawData !== 'object') return null;
  const unwrapped = (rawData.value && typeof rawData.value === 'object') ? rawData.value : rawData;
  const modes = {};

  if (unwrapped.modes && typeof unwrapped.modes === 'object') {
    for (const m of [1, 2, 3]) {
      const candidate = unwrapped.modes[m] || unwrapped.modes[String(m)];
      const normalized = normalizeModeEntry(candidate, m);
      if (normalized) {
        modes[String(m)] = normalized;
      }
    }
  }

  // Handle legacy dotted field names produced by `['modes.' + currentMode]` writes
  for (const m of [1, 2, 3]) {
    const dotted = unwrapped[`modes.${m}`];
    if (dotted && typeof dotted === 'object') {
      const normalized = normalizeModeEntry(dotted, m);
      if (normalized) {
        const existing = modes[String(m)];
        const exTime = Date.parse(existing?.updatedAt || '') || 0;
        const dotTime = Date.parse(normalized.updatedAt || '') || 0;
        if (!existing || (!existing.hasSavedLayout && normalized.hasSavedLayout) || dotTime >= exTime) {
          modes[String(m)] = normalized;
        }
      }
    }
  }

  // Handle legacy flat top-level fields only when modes['1'] is not already stored
  const hasTopLevelLayoutFields =
    Array.isArray(unwrapped.widgets) ||
    unwrapped.calendarHeight !== undefined ||
    unwrapped.calendarWidthPercent !== undefined ||
    unwrapped.widgetRowHeight !== undefined;

  if (hasTopLevelLayoutFields && !modes['1']) {
    const topMode1 = normalizeModeEntry({
      widgets: unwrapped.widgets,
      calendarHeight: unwrapped.calendarHeight,
      calendarWidthPercent: unwrapped.calendarWidthPercent,
      widgetRowHeight: unwrapped.widgetRowHeight,
      isDashboardLocked: unwrapped.isDashboardLocked,
      hasSavedLayout: unwrapped.hasSavedLayout ?? Boolean(unwrapped.isDashboardLocked),
      hiddenScheduleTypes: unwrapped.hiddenScheduleTypes,
      allWidgets: unwrapped.allWidgets,
      isSidebarCollapsed: unwrapped.isSidebarCollapsed,
      updatedAt: unwrapped.updatedAt
    }, 1);

    if (topMode1) {
      modes['1'] = topMode1;
    }
  }

  const anySavedMode = Object.values(modes).some(entry => entry && entry.hasSavedLayout);
  const hasSavedLayout = Boolean(unwrapped.hasSavedLayout || anySavedMode);
  const activeMode = normalizeModeNumber(unwrapped.activeMode);
  const latestModeTs = Object.values(modes).reduce((maxTs, entry) => {
    const ts = Date.parse(entry?.updatedAt || '') || 0;
    return ts > maxTs ? ts : maxTs;
  }, 0);
  const updatedAt = typeof unwrapped.updatedAt === 'string' && unwrapped.updatedAt
    ? unwrapped.updatedAt
    : (latestModeTs > 0 ? new Date(latestModeTs).toISOString() : '');
  const isSidebarCollapsed = typeof unwrapped.isSidebarCollapsed === 'boolean'
    ? unwrapped.isSidebarCollapsed
    : (typeof modes[String(activeMode)]?.isSidebarCollapsed === 'boolean'
      ? modes[String(activeMode)].isSidebarCollapsed
      : undefined);

  if (Object.keys(modes).length === 0 && !unwrapped.activeMode && !unwrapped.hasSavedLayout && isSidebarCollapsed === undefined) {
    return null;
  }

  return {
    activeMode,
    modes,
    hasSavedLayout,
    ...(typeof isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed } : {}),
    updatedAt
  };
}

export function loadLocalDashboardLayout(user, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  const candidateKeys = getDashboardLayoutCandidateKeys(user);
  if (candidateKeys.length === 0) return null;

  let merged = null;
  let foundCanonical = false;
  const canonicalKey = candidateKeys[0];

  for (let i = 0; i < candidateKeys.length; i++) {
    const key = candidateKeys[i];
    try {
      const raw = storage.getItem(key);
      if (!raw || raw === 'null' || raw === 'undefined') continue;
      const parsed = normalizeRemoteDashboardConfig(JSON.parse(raw));
      if (!parsed) continue;
      if (i === 0) foundCanonical = true;
      merged = merged ? mergeDashboardLayoutBundles(merged, parsed) : parsed;
    } catch {
      // ignore corrupted entry
    }
  }

  // Silently migrate legacy key to canonical key when found under a fallback key
  if (merged && !foundCanonical && canonicalKey && typeof storage.setItem === 'function') {
    try {
      storage.setItem(canonicalKey, JSON.stringify(merged));
    } catch {
      // ignore quota error
    }
  }

  return merged;
}

export function saveLocalDashboardLayout(user, bundle, storage = (typeof localStorage !== 'undefined' ? localStorage : null)) {
  const key = getDashboardLayoutStorageKey(user);
  if (!key || !storage || typeof storage.setItem !== 'function') return false;
  try {
    const normalized = normalizeRemoteDashboardConfig(bundle);
    if (!normalized) return false;
    storage.setItem(key, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function resolveDashboardModeState(savedBundle, mode = 1, inheritedDimensions = null) {
  const m = normalizeModeNumber(mode);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  const normalized = normalizeRemoteDashboardConfig(savedBundle);
  const modeEntry = normalized?.modes?.[String(m)] || null;
  const fallbackSource = modeEntry
    ? null
    : (inheritedDimensions || (normalized?.activeMode ? normalized.modes?.[String(normalized.activeMode)] : null) || null);

  const hasOwnSavedMode = Boolean(modeEntry?.hasSavedLayout);
  const hasSavedLayout = Boolean(hasOwnSavedMode || normalized?.hasSavedLayout);
  const isDashboardLocked = hasSavedLayout ? true : false;
  const isSidebarCollapsed = typeof modeEntry?.isSidebarCollapsed === 'boolean'
    ? modeEntry.isSidebarCollapsed
    : (typeof fallbackSource?.isSidebarCollapsed === 'boolean'
      ? fallbackSource.isSidebarCollapsed
      : (typeof normalized?.isSidebarCollapsed === 'boolean' ? normalized.isSidebarCollapsed : undefined));

  return {
    mode: m,
    widgets: modeEntry?.widgets ? [...modeEntry.widgets] : [...fallback.widgets],
    calendarHeight: clampCalendarHeight(
      modeEntry?.calendarHeight ?? fallbackSource?.calendarHeight,
      fallback.calendarHeight
    ),
    calendarWidthPercent: clampCalendarWidthPercent(
      modeEntry?.calendarWidthPercent ?? fallbackSource?.calendarWidthPercent,
      fallback.calendarWidthPercent
    ),
    widgetRowHeight: clampWidgetRowHeight(
      modeEntry?.widgetRowHeight ?? fallbackSource?.widgetRowHeight,
      fallback.widgetRowHeight
    ),
    isDashboardLocked,
    hasSavedLayout,
    hasOwnSavedMode,
    hiddenScheduleTypes: Array.isArray(modeEntry?.hiddenScheduleTypes)
      ? [...modeEntry.hiddenScheduleTypes]
      : (Array.isArray(fallbackSource?.hiddenScheduleTypes) ? [...fallbackSource.hiddenScheduleTypes] : [...fallback.hiddenScheduleTypes]),
    allWidgets: Array.isArray(modeEntry?.allWidgets) && modeEntry.allWidgets.length > 0 ? [...modeEntry.allWidgets] : null,
    ...(typeof isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed } : {}),
    modeName: fallback.name
  };
}

export function buildDashboardConfigSnapshot({
  existingBundle = null,
  mode = 1,
  state = {},
  isDashboardLocked = true,
  hasSavedLayout = true,
  nowIso = new Date().toISOString()
}) {
  const m = normalizeModeNumber(mode);
  const fallback = DEFAULT_DASHBOARD_MODES[m] || DEFAULT_DASHBOARD_MODES[1];
  const normalizedExisting = normalizeRemoteDashboardConfig(existingBundle);
  const existingModes = normalizedExisting?.modes ? { ...normalizedExisting.modes } : {};
  const prevMode = existingModes[String(m)] || {};

  const widgets = sanitizeWidgetsList(
    state.widgets !== undefined ? state.widgets : prevMode.widgets,
    fallback.widgets
  );
  const calendarHeight = clampCalendarHeight(
    state.calendarHeight !== undefined ? state.calendarHeight : prevMode.calendarHeight,
    fallback.calendarHeight
  );
  const calendarWidthPercent = clampCalendarWidthPercent(
    state.calendarWidthPercent !== undefined ? state.calendarWidthPercent : prevMode.calendarWidthPercent,
    fallback.calendarWidthPercent
  );
  const widgetRowHeight = clampWidgetRowHeight(
    state.widgetRowHeight !== undefined ? state.widgetRowHeight : prevMode.widgetRowHeight,
    fallback.widgetRowHeight
  );
  const hiddenScheduleTypes = Array.isArray(state.hiddenScheduleTypes)
    ? [...state.hiddenScheduleTypes]
    : (Array.isArray(prevMode.hiddenScheduleTypes) ? [...prevMode.hiddenScheduleTypes] : []);
  const allWidgets = Array.isArray(state.allWidgets) && state.allWidgets.length > 0
    ? [...state.allWidgets]
    : (Array.isArray(prevMode.allWidgets) && prevMode.allWidgets.length > 0 ? [...prevMode.allWidgets] : null);
  const isSidebarCollapsed = typeof state.isSidebarCollapsed === 'boolean'
    ? state.isSidebarCollapsed
    : (typeof prevMode.isSidebarCollapsed === 'boolean'
      ? prevMode.isSidebarCollapsed
      : (typeof normalizedExisting?.isSidebarCollapsed === 'boolean' ? normalizedExisting.isSidebarCollapsed : undefined));

  const effectiveHasSaved = Boolean(hasSavedLayout || prevMode.hasSavedLayout || normalizedExisting?.hasSavedLayout);
  const effectiveLocked = Boolean(isDashboardLocked);

  const modeData = {
    widgets,
    calendarHeight,
    calendarWidthPercent,
    widgetRowHeight,
    isDashboardLocked: effectiveLocked,
    hasSavedLayout: effectiveHasSaved,
    hiddenScheduleTypes,
    ...(allWidgets ? { allWidgets } : {}),
    ...(typeof isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed } : {}),
    updatedAt: nowIso
  };

  const nextModes = {
    ...existingModes,
    [String(m)]: modeData
  };

  const bundle = {
    activeMode: m,
    modes: nextModes,
    hasSavedLayout: effectiveHasSaved,
    ...(typeof isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed } : {}),
    updatedAt: nowIso
  };

  const mode1Mirror = nextModes['1'];
  const firestorePayload = {
    activeMode: m,
    modes: nextModes,
    hasSavedLayout: effectiveHasSaved,
    isDashboardLocked: effectiveLocked,
    ...(typeof isSidebarCollapsed === 'boolean' ? { isSidebarCollapsed } : {}),
    updatedAt: nowIso,
    ...(mode1Mirror ? {
      widgets: mode1Mirror.widgets,
      calendarHeight: mode1Mirror.calendarHeight,
      calendarWidthPercent: mode1Mirror.calendarWidthPercent,
      widgetRowHeight: mode1Mirror.widgetRowHeight,
      hiddenScheduleTypes: mode1Mirror.hiddenScheduleTypes,
      ...(mode1Mirror.allWidgets ? { allWidgets: mode1Mirror.allWidgets } : {})
    } : {})
  };

  return {
    bundle,
    firestorePayload,
    modeData
  };
}

export function buildLockedDashboardSnapshot({
  existingBundle = null,
  mode = 1,
  state = {},
  nowIso = new Date().toISOString()
}) {
  return buildDashboardConfigSnapshot({
    existingBundle,
    mode,
    state,
    isDashboardLocked: true,
    hasSavedLayout: true,
    nowIso
  });
}

export function mergeDashboardLayoutBundles(localBundle, remoteRaw) {
  const localNorm = normalizeRemoteDashboardConfig(localBundle);
  const remoteNorm = normalizeRemoteDashboardConfig(remoteRaw);

  if (!localNorm && !remoteNorm) return null;
  if (!localNorm) return remoteNorm;
  if (!remoteNorm) return localNorm;

  const localSaved = Boolean(localNorm.hasSavedLayout);
  const remoteSaved = Boolean(remoteNorm.hasSavedLayout);

  const localTs = Date.parse(localNorm.updatedAt || '') || 0;
  const remoteTs = Date.parse(remoteNorm.updatedAt || '') || 0;

  let preferRemote = false;
  if (remoteSaved && !localSaved) {
    preferRemote = true;
  } else if (localSaved && !remoteSaved) {
    preferRemote = false;
  } else {
    preferRemote = remoteTs >= localTs;
  }

  const mergedModes = {};
  for (const key of ['1', '2', '3']) {
    const lEntry = localNorm.modes?.[key] || null;
    const rEntry = remoteNorm.modes?.[key] || null;
    if (!lEntry && !rEntry) continue;
    if (!lEntry) {
      mergedModes[key] = { ...rEntry };
      continue;
    }
    if (!rEntry) {
      mergedModes[key] = { ...lEntry };
      continue;
    }

    const lSaved = Boolean(lEntry.hasSavedLayout);
    const rSaved = Boolean(rEntry.hasSavedLayout);
    if (rSaved && !lSaved) {
      mergedModes[key] = { ...rEntry };
    } else if (lSaved && !rSaved) {
      mergedModes[key] = { ...lEntry };
    } else {
      const lTime = Date.parse(lEntry.updatedAt || '') || 0;
      const rTime = Date.parse(rEntry.updatedAt || '') || 0;
      mergedModes[key] = (rTime >= lTime) ? { ...rEntry } : { ...lEntry };
    }
  }

  const preferredSidebar = preferRemote
    ? (typeof remoteNorm.isSidebarCollapsed === 'boolean' ? remoteNorm.isSidebarCollapsed : localNorm.isSidebarCollapsed)
    : (typeof localNorm.isSidebarCollapsed === 'boolean' ? localNorm.isSidebarCollapsed : remoteNorm.isSidebarCollapsed);

  return {
    activeMode: preferRemote ? remoteNorm.activeMode : localNorm.activeMode,
    modes: mergedModes,
    hasSavedLayout: Boolean(localSaved || remoteSaved),
    ...(typeof preferredSidebar === 'boolean' ? { isSidebarCollapsed: preferredSidebar } : {}),
    updatedAt: preferRemote ? (remoteNorm.updatedAt || localNorm.updatedAt) : (localNorm.updatedAt || remoteNorm.updatedAt)
  };
}
