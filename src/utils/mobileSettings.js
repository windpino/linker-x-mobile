/**
 * Linker X - Mobile Dedicated Independent Settings
 * 데스크탑과 완전히 분리되어 모바일 디바이스 환경만 독립적으로 제어합니다.
 */

export const MOBILE_FONT_SCALE_MIN = 80;
export const MOBILE_FONT_SCALE_MAX = 140;
export const MOBILE_FONT_SCALE_STEP = 5;
export const MOBILE_BASE_ROOT_FONT_PERCENT = 112.5;

export const clampFontScale = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 100;
  return Math.min(MOBILE_FONT_SCALE_MAX, Math.max(MOBILE_FONT_SCALE_MIN, Math.round(num)));
};

export const applyMobileFontScale = (scale) => {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const clamped = clampFontScale(scale);
  const effectivePercent = Number(((MOBILE_BASE_ROOT_FONT_PERCENT * clamped) / 100).toFixed(2));
  document.documentElement.style.setProperty('font-size', `${effectivePercent}%`, 'important');
  document.documentElement.style.setProperty('--lx-font-scale', String(clamped / 100));
};

export const DEFAULT_MOBILE_SETTINGS = {
  enableButtonSound: true,       // 모든 모바일 버튼 터치/클릭 시 효과음 사용 (기본 ON)
  soundVolume: 0.15,             // 효과음 볼륨 (0.05 ~ 0.5)
  soundTone: 'pop',             // 효과음 종류: 'pop' (깔끔한 팝), 'click' (타건음), 'chime' (맑은 벨), 'soft' (부드러운 탭)
  enableHaptic: true,           // 모바일 터치 진동(햅틱) 피드백 (기본 ON)
  enableMissRing: true,         // 모바일 기기별 미스링 표시 허용 (슈퍼관리자 기본 비활성화 시 숨김 유지)
  fontScale: 100,               // 모바일 글자 가독성 배율 (%: 80 ~ 140, 5% 단위)
  showMenuIcons: true,          // 드로어 및 퀵메뉴 아이콘(이모지) 표시
  enableCompactMode: false,     // 모바일 고밀도 간편 모드
  showReceiptSignature: true,   // 거래명세표(전표) 영수증 인수자 서명란 표시
  defaultReceiptPrinter: null   // 이 기기에 저장된 기본 58mm 블루투스 전표 프린터
};

const STORAGE_KEY = 'linkerx_mobile_standalone_settings';
const USER_CACHE_PREFIX = 'lx_mobile_settings_';

export const saveUserMobileSettingsCache = (userKey, settings) => {
  if (!userKey || !settings || typeof settings !== 'object') return;
  try {
    const merged = { ...DEFAULT_MOBILE_SETTINGS, ...settings };
    merged.fontScale = clampFontScale(merged.fontScale);
    localStorage.setItem(`${USER_CACHE_PREFIX}${userKey}`, JSON.stringify(merged));
  } catch (e) {
    console.warn('[MobileSettings] Failed to save user cache:', e);
  }
};

export const loadUserMobileSettingsCache = (userKey) => {
  if (!userKey) return null;
  try {
    const raw = localStorage.getItem(`${USER_CACHE_PREFIX}${userKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const merged = { ...DEFAULT_MOBILE_SETTINGS, ...parsed };
    merged.fontScale = clampFontScale(merged.fontScale);
    return merged;
  } catch (e) {
    console.warn('[MobileSettings] Failed to load user cache:', e);
    return null;
  }
};

export const getMobileSettings = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = { ...DEFAULT_MOBILE_SETTINGS, ...JSON.parse(saved) };
      parsed.fontScale = clampFontScale(parsed.fontScale);
      return parsed;
    }
  } catch (e) {
    console.warn('[MobileSettings] Failed to load settings from localStorage:', e);
  }
  return { ...DEFAULT_MOBILE_SETTINGS };
};

export const saveMobileSettings = (newSettings, options = {}) => {
  try {
    const current = getMobileSettings();
    const nowIso = (options?.preserveUpdatedAt || options?.skipRemoteSync) && newSettings?.updatedAt
      ? newSettings.updatedAt
      : new Date().toISOString();
    const merged = { ...current, ...newSettings, updatedAt: nowIso };
    merged.fontScale = clampFontScale(merged.fontScale);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
    applyMobileFontScale(merged.fontScale);
    
    // Broadcast event for live reactivity across all components
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('linkerx_mobile_settings_changed', {
        detail: merged
      }));
      if (!options?.skipRemoteSync) {
        window.dispatchEvent(new CustomEvent('linkerx_mobile_settings_user_edited', {
          detail: merged
        }));
      }
    }
    return merged;
  } catch (e) {
    console.warn('[MobileSettings] Failed to save settings to localStorage:', e);
    return newSettings;
  }
};

export const resetMobileSettings = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
    const resetVal = { ...DEFAULT_MOBILE_SETTINGS, updatedAt: new Date().toISOString() };
    applyMobileFontScale(resetVal.fontScale);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('linkerx_mobile_settings_changed', { detail: resetVal }));
      window.dispatchEvent(new CustomEvent('linkerx_mobile_settings_user_edited', { detail: resetVal }));
    }
    return resetVal;
  } catch (e) {
    console.warn('[MobileSettings] Failed to reset settings:', e);
    return { ...DEFAULT_MOBILE_SETTINGS };
  }
};

export const subscribeMobileSettings = (callback) => {
  if (typeof window === 'undefined') return () => {};

  const handler = (e) => {
    callback(e.detail);
  };

  window.addEventListener('linkerx_mobile_settings_changed', handler);
  return () => {
    window.removeEventListener('linkerx_mobile_settings_changed', handler);
  };
};
