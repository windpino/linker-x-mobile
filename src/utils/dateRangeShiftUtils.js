export const STANDARD_PERIOD_PRESETS = ['하루', '1주일', '1달', '상반기', '후반기', '1년'];

export function parseYmd(dateStr) {
  if (!dateStr) return null;
  const clean = String(dateStr).trim().slice(0, 10).replace(/[./]/g, '-');
  const m = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export function formatYmd(dateObj) {
  if (!dateObj || isNaN(dateObj.getTime())) return '';
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLastDayOfMonth(year, month1Based) {
  return new Date(year, month1Based, 0).getDate();
}

export function addDaysYmd(dateStr, days = 1) {
  const parsed = parseYmd(dateStr);
  if (!parsed) return dateStr || '';
  const dt = new Date(parsed.year, parsed.month - 1, parsed.day);
  dt.setDate(dt.getDate() + Number(days || 0));
  return formatYmd(dt);
}

export function getStandardPresetDateRange(preset, baseDate = new Date()) {
  const dt = baseDate instanceof Date && !isNaN(baseDate.getTime()) ? baseDate : new Date();
  const y = dt.getFullYear();
  const m = dt.getMonth() + 1;
  const today = formatYmd(dt);
  const raw = String(preset || '').trim();

  if (raw === '하루' || raw === '오늘' || raw === 'today') {
    return { startDate: today, endDate: today };
  }
  if (raw === '1주일' || raw === '7일' || raw === '최근 7일' || raw === '최근7일') {
    return { startDate: addDaysYmd(today, -6), endDate: today };
  }
  if (raw === '1달' || raw === '한달' || raw === '당월' || raw === '이번 달' || raw === '이번달' || raw === '1개월') {
    return { startDate: `${y}-${String(m).padStart(2, '0')}-01`, endDate: today };
  }
  if (raw === '상반기' || raw === '전반기') {
    return { startDate: `${y}-01-01`, endDate: `${y}-06-30` };
  }
  if (raw === '후반기' || raw === '하반기') {
    return { startDate: `${y}-07-01`, endDate: `${y}-12-31` };
  }
  if (raw === '1년' || raw === '올해' || raw === '연간') {
    return { startDate: `${y}-01-01`, endDate: `${y}-12-31` };
  }
  return { startDate: `${y}-${String(m).padStart(2, '0')}-01`, endDate: today };
}

function diffDaysInclusive(startParsed, endParsed) {
  const s = new Date(startParsed.year, startParsed.month - 1, startParsed.day).getTime();
  const e = new Date(endParsed.year, endParsed.month - 1, endParsed.day).getTime();
  return Math.round((e - s) / (24 * 60 * 60 * 1000));
}

export function resolveRangeStepMode(startDate, endDate, periodPreset = '') {
  const raw = String(periodPreset || '').trim().toLowerCase().replace(/\s+/g, '');

  if (raw === '하루' || raw === '오늘' || raw === 'today' || raw === 'day' || raw === '1일' || raw === 'daily') {
    return 'day';
  }
  if (raw === '1주일' || raw === '1주' || raw === '7일' || raw === '이번주' || raw === '주간' || raw === 'week' || raw === '7d' || raw === '1week' || raw === 'weekly') {
    return 'week';
  }
  if (raw === '1달' || raw === '한달' || raw === '1개월' || raw === '당월' || raw === '이번달' || raw === '월간' || raw === 'month' || raw === '1m' || raw === '1month' || raw === 'monthly' || /^\d+월$/.test(raw)) {
    return 'month';
  }
  if (raw === '3개월' || raw === '분기' || raw === 'quarter' || raw === '3m' || raw === '3months') {
    return 'quarter';
  }
  if (raw === '상반기' || raw === '하반기' || raw === '전반기' || raw === '후반기' || raw === 'half' || raw === 'half_year' || raw === 'halfyear' || raw === '6개월' || raw === '6m' || raw === '6months') {
    return 'half';
  }
  if (raw === '1년' || raw === '올해' || raw === '연간' || raw === 'year' || raw === '1y' || raw === '1year' || raw === 'yearly') {
    return 'year';
  }

  // Fallback auto-inference from current startDate / endDate range
  const s = parseYmd(startDate);
  const e = parseYmd(endDate);
  if (!s || !e) return 'day';

  const diff = diffDaysInclusive(s, e);
  if (diff === 0) return 'day';

  // Full year
  if (s.year === e.year && s.month === 1 && s.day === 1 && e.month === 12 && e.day === 31) {
    return 'year';
  }
  // Exact half-year (H1 or H2)
  if (s.year === e.year && s.month === 1 && s.day === 1 && e.month === 6 && e.day === 30) {
    return 'half';
  }
  if (s.year === e.year && s.month === 7 && s.day === 1 && e.month === 12 && e.day === 31) {
    return 'half';
  }
  // Full/month-to-date starting on the 1st of the same month
  if (s.year === e.year && s.month === e.month && s.day === 1) {
    return 'month';
  }
  // 1-week window (6 or 7 day span)
  if (diff === 6 || diff === 7) {
    return 'week';
  }

  return 'span';
}

export function getRangeStepLabel(startDate, endDate, periodPreset = '') {
  const mode = resolveRangeStepMode(startDate, endDate, periodPreset);
  switch (mode) {
    case 'day': return '1일';
    case 'week': return '1주일';
    case 'month': return '1개월';
    case 'quarter': return '3개월';
    case 'half': return '반기';
    case 'year': return '1년';
    default: return '기간';
  }
}

export function shiftDateRangeByPreset(startDate, endDate, direction = 1, periodPreset = '') {
  const dir = direction >= 0 ? 1 : -1;
  const s = parseYmd(startDate) || parseYmd(endDate);
  const e = parseYmd(endDate) || s;

  if (!s || !e) {
    return {
      startDate: startDate || '',
      endDate: endDate || '',
      stepMode: 'day',
      nextPreset: periodPreset || ''
    };
  }

  const startStr = formatYmd(new Date(s.year, s.month - 1, s.day));
  const endStr = formatYmd(new Date(e.year, e.month - 1, e.day));
  const stepMode = resolveRangeStepMode(startStr, endStr, periodPreset);
  const rawPreset = String(periodPreset || '').trim();

  if (stepMode === 'day') {
    return {
      startDate: addDaysYmd(startStr, dir),
      endDate: addDaysYmd(endStr, dir),
      stepMode,
      nextPreset: (rawPreset === '오늘' || rawPreset === '하루') ? rawPreset : rawPreset
    };
  }

  if (stepMode === 'week') {
    return {
      startDate: addDaysYmd(startStr, dir * 7),
      endDate: addDaysYmd(endStr, dir * 7),
      stepMode,
      nextPreset: rawPreset
    };
  }

  if (stepMode === 'month') {
    const dt = new Date(s.year, s.month - 1 + dir, 1);
    const nextY = dt.getFullYear();
    const nextM = dt.getMonth() + 1;
    const lastDay = getLastDayOfMonth(nextY, nextM);
    return {
      startDate: `${nextY}-${String(nextM).padStart(2, '0')}-01`,
      endDate: `${nextY}-${String(nextM).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      stepMode,
      nextPreset: rawPreset
    };
  }

  if (stepMode === 'quarter') {
    const startDt = new Date(s.year, s.month - 1 + dir * 3, 1);
    const sy = startDt.getFullYear();
    const sm = startDt.getMonth() + 1;
    const endDt = new Date(sy, sm - 1 + 2, 1);
    const ey = endDt.getFullYear();
    const em = endDt.getMonth() + 1;
    const lastDay = getLastDayOfMonth(ey, em);
    return {
      startDate: `${sy}-${String(sm).padStart(2, '0')}-01`,
      endDate: `${ey}-${String(em).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
      stepMode,
      nextPreset: rawPreset
    };
  }

  if (stepMode === 'half') {
    const isExplicitFirst = rawPreset === '상반기' || rawPreset === '전반기';
    const isExplicitSecond = rawPreset === '하반기' || rawPreset === '후반기';
    const isFirstHalf = isExplicitFirst ? true : (isExplicitSecond ? false : s.month <= 6);
    let nextYear = s.year;
    let nextIsFirst = !isFirstHalf;

    if (dir > 0) {
      if (!isFirstHalf) {
        nextYear += 1;
        nextIsFirst = true;
      } else {
        nextIsFirst = false;
      }
    } else {
      if (isFirstHalf) {
        nextYear -= 1;
        nextIsFirst = false;
      } else {
        nextIsFirst = true;
      }
    }

    let nextPresetLabel = nextIsFirst ? '상반기' : '후반기';
    if (rawPreset === '하반기') {
      nextPresetLabel = nextIsFirst ? '상반기' : '하반기';
    } else if (rawPreset === '전반기') {
      nextPresetLabel = nextIsFirst ? '전반기' : '후반기';
    }

    return {
      startDate: nextIsFirst ? `${nextYear}-01-01` : `${nextYear}-07-01`,
      endDate: nextIsFirst ? `${nextYear}-06-30` : `${nextYear}-12-31`,
      stepMode,
      nextPreset: nextPresetLabel
    };
  }

  if (stepMode === 'year') {
    const nextYear = s.year + dir;
    return {
      startDate: `${nextYear}-01-01`,
      endDate: `${nextYear}-12-31`,
      stepMode,
      nextPreset: rawPreset
    };
  }

  // 'span' — shift by exact range length (inclusive)
  const spanDays = Math.max(1, Math.abs(diffDaysInclusive(s, e)) + 1);
  return {
    startDate: addDaysYmd(startStr, dir * spanDays),
    endDate: addDaysYmd(endStr, dir * spanDays),
    stepMode: 'span',
    nextPreset: rawPreset
  };
}
