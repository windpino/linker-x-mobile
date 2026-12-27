export const PRINT_STORAGE_KEYS = {
  orientation: 'salesLedgerPrintOrientation',
  paperSize: 'salesLedgerPrintPaperSize',
  autoFit: 'salesLedgerPrintAutoFit',
  zoom: 'salesLedgerPrintZoom'
};

export const PRINT_PAPER_SIZES = [
  { key: 'A4', label: 'A4 (기본)', widthMm: 210, heightMm: 297, cssKeyword: 'A4', isAuto: false },
  { key: 'auto', label: '프린터 기본 용지 (자동)', widthMm: 210, heightMm: 297, cssKeyword: '', isAuto: true },
  { key: 'A3', label: 'A3', widthMm: 297, heightMm: 420, cssKeyword: 'A3', isAuto: false },
  { key: 'B4', label: 'B4 (JIS)', widthMm: 250, heightMm: 353, cssKeyword: '', isAuto: false },
  { key: 'B5', label: 'B5 (JIS)', widthMm: 176, heightMm: 250, cssKeyword: '', isAuto: false },
  { key: 'Letter', label: 'Letter', widthMm: 215.9, heightMm: 279.4, cssKeyword: 'letter', isAuto: false },
  { key: 'Legal', label: 'Legal', widthMm: 215.9, heightMm: 355.6, cssKeyword: 'legal', isAuto: false },
  { key: 'A5', label: 'A5', widthMm: 148, heightMm: 210, cssKeyword: 'A5', isAuto: false }
];

export function normalizeOrientation(orientation) {
  return orientation === 'portrait' ? 'portrait' : 'landscape';
}

export function getPaperSpec(paperKey = 'A4') {
  return PRINT_PAPER_SIZES.find((item) => item.key === paperKey) || PRINT_PAPER_SIZES[0];
}

export function getPaperLayoutMetrics(paperKey = 'A4', orientation = 'landscape') {
  const safeOrientation = normalizeOrientation(orientation);
  const spec = getPaperSpec(paperKey);
  const isPortrait = safeOrientation === 'portrait';
  const widthMm = isPortrait ? spec.widthMm : spec.heightMm;
  const heightMm = isPortrait ? spec.heightMm : spec.widthMm;

  let marginYMm = 8;
  let marginXMm = 8;
  if (widthMm <= 160) {
    marginYMm = 6;
    marginXMm = 5;
  } else if (isPortrait || widthMm <= 215) {
    marginYMm = 8;
    marginXMm = 6;
  }

  const printableWidthMm = Math.max(80, Number((widthMm - marginXMm * 2).toFixed(1)));
  const printableHeightMm = Math.max(80, Number((heightMm - marginYMm * 2).toFixed(1)));

  let cssPageRule;
  if (spec.isAuto) {
    cssPageRule = `@page { size: ${safeOrientation}; margin: ${marginYMm}mm ${marginXMm}mm; }`;
  } else if (spec.cssKeyword) {
    cssPageRule = `@page { size: ${spec.cssKeyword} ${safeOrientation}; margin: ${marginYMm}mm ${marginXMm}mm; }`;
  } else {
    cssPageRule = `@page { size: ${widthMm}mm ${heightMm}mm; margin: ${marginYMm}mm ${marginXMm}mm; }`;
  }

  const roundedW = Math.round(widthMm);
  const roundedH = Math.round(heightMm);
  const sizeText = `${roundedW}×${roundedH}mm`;
  const orientLabel = isPortrait ? '세로' : '가로';
  const badgeText = spec.isAuto
    ? `프린터 설정 용지 (${orientLabel} · 미리보기 A4 ${sizeText})`
    : `${spec.key} ${orientLabel} (${sizeText})`;

  return {
    key: spec.key,
    label: spec.label,
    isAuto: spec.isAuto,
    orientation: safeOrientation,
    isPortrait,
    widthMm,
    heightMm,
    marginYMm,
    marginXMm,
    printableWidthMm,
    printableHeightMm,
    cssPageRule,
    sizeText,
    badgeText
  };
}

export function computePaperAutoFitScale({
  paperKey = 'A4',
  orientation = 'landscape',
  visibleColCount = 10,
  autoFit = true
} = {}) {
  if (autoFit === false) return 1;
  const metrics = getPaperLayoutMetrics(paperKey, orientation);
  const colCount = Math.max(1, Number(visibleColCount) || 1);
  const widthRatio = metrics.printableWidthMm / 281;
  const colPenalty = colCount > 8 ? Math.max(0.76, 1 - (colCount - 8) * 0.045) : 1;
  const raw = Math.sqrt(widthRatio) * colPenalty;
  return Math.min(1.08, Math.max(0.58, Number(raw.toFixed(3))));
}

export function loadPrintPreferences() {
  const defaults = {
    orientation: 'landscape',
    paperSize: 'A4',
    autoFit: true
  };
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const savedOrientation = localStorage.getItem(PRINT_STORAGE_KEYS.orientation);
    const savedPaperSize = localStorage.getItem(PRINT_STORAGE_KEYS.paperSize);
    const savedAutoFit = localStorage.getItem(PRINT_STORAGE_KEYS.autoFit);

    return {
      orientation: savedOrientation === 'portrait' || savedOrientation === 'landscape'
        ? savedOrientation
        : defaults.orientation,
      paperSize: savedPaperSize && PRINT_PAPER_SIZES.some((item) => item.key === savedPaperSize)
        ? savedPaperSize
        : defaults.paperSize,
      autoFit: savedAutoFit === null ? defaults.autoFit : savedAutoFit !== 'false'
    };
  } catch (e) {
    return defaults;
  }
}

export function savePrintPreferences({ orientation, paperSize, autoFit } = {}) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (orientation === 'portrait' || orientation === 'landscape') {
      localStorage.setItem(PRINT_STORAGE_KEYS.orientation, orientation);
    }
    if (paperSize && PRINT_PAPER_SIZES.some((item) => item.key === paperSize)) {
      localStorage.setItem(PRINT_STORAGE_KEYS.paperSize, paperSize);
    }
    if (typeof autoFit === 'boolean') {
      localStorage.setItem(PRINT_STORAGE_KEYS.autoFit, String(autoFit));
    }
  } catch (e) {}
}
