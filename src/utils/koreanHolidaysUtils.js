const FIXED_SOLAR_HOLIDAYS = {
  '01-01': '신정',
  '03-01': '삼일절',
  '05-05': '어린이날',
  '06-06': '현충일',
  '08-15': '광복절',
  '10-03': '개천절',
  '10-09': '한글날',
  '12-25': '성탄절'
};

// 대체공휴일 자동 적용 대상(현충일·신정 제외)
const SUBSTITUTE_ELIGIBLE_SOLAR_MD = ['03-01', '05-05', '08-15', '10-03', '10-09', '12-25'];

// 2024~2030 음력 공휴일·대체공휴일·법정 선거일 매핑
const YEARLY_SPECIAL_HOLIDAYS = {
  2024: {
    '2024-02-09': { name: '설날 연휴', isSubstitute: false },
    '2024-02-10': { name: '설날', isSubstitute: false },
    '2024-02-11': { name: '설날 연휴', isSubstitute: false },
    '2024-02-12': { name: '대체공휴일(설날)', isSubstitute: true },
    '2024-04-10': { name: '국회의원선거', isSubstitute: false },
    '2024-05-06': { name: '대체공휴일(어린이날)', isSubstitute: true },
    '2024-05-15': { name: '부처님오신날', isSubstitute: false },
    '2024-09-16': { name: '추석 연휴', isSubstitute: false },
    '2024-09-17': { name: '추석', isSubstitute: false },
    '2024-09-18': { name: '추석 연휴', isSubstitute: false }
  },
  2025: {
    '2025-01-28': { name: '설날 연휴', isSubstitute: false },
    '2025-01-29': { name: '설날', isSubstitute: false },
    '2025-01-30': { name: '설날 연휴', isSubstitute: false },
    '2025-03-03': { name: '대체공휴일(삼일절)', isSubstitute: true },
    '2025-05-05': { name: '어린이날·부처님오신날', isSubstitute: false },
    '2025-05-06': { name: '대체공휴일', isSubstitute: true },
    '2025-06-03': { name: '대통령선거', isSubstitute: false },
    '2025-10-05': { name: '추석 연휴', isSubstitute: false },
    '2025-10-06': { name: '추석', isSubstitute: false },
    '2025-10-07': { name: '추석 연휴', isSubstitute: false },
    '2025-10-08': { name: '대체공휴일(추석)', isSubstitute: true }
  },
  2026: {
    '2026-02-16': { name: '설날 연휴', isSubstitute: false },
    '2026-02-17': { name: '설날', isSubstitute: false },
    '2026-02-18': { name: '설날 연휴', isSubstitute: false },
    '2026-03-02': { name: '대체공휴일(삼일절)', isSubstitute: true },
    '2026-05-24': { name: '부처님오신날', isSubstitute: false },
    '2026-05-25': { name: '대체공휴일(부처님오신날)', isSubstitute: true },
    '2026-06-03': { name: '지방선거', isSubstitute: false },
    '2026-08-17': { name: '대체공휴일(광복절)', isSubstitute: true },
    '2026-09-24': { name: '추석 연휴', isSubstitute: false },
    '2026-09-25': { name: '추석', isSubstitute: false },
    '2026-09-26': { name: '추석 연휴', isSubstitute: false },
    '2026-10-05': { name: '대체공휴일(개천절)', isSubstitute: true }
  },
  2027: {
    '2027-02-06': { name: '설날 연휴', isSubstitute: false },
    '2027-02-07': { name: '설날', isSubstitute: false },
    '2027-02-08': { name: '설날 연휴', isSubstitute: false },
    '2027-02-09': { name: '대체공휴일(설날)', isSubstitute: true },
    '2027-05-13': { name: '부처님오신날', isSubstitute: false },
    '2027-08-16': { name: '대체공휴일(광복절)', isSubstitute: true },
    '2027-10-04': { name: '대체공휴일(개천절)', isSubstitute: true },
    '2027-10-11': { name: '대체공휴일(한글날)', isSubstitute: true },
    '2027-09-14': { name: '추석 연휴', isSubstitute: false },
    '2027-09-15': { name: '추석', isSubstitute: false },
    '2027-09-16': { name: '추석 연휴', isSubstitute: false },
    '2027-12-27': { name: '대체공휴일(성탄절)', isSubstitute: true }
  },
  2028: {
    '2028-01-26': { name: '설날 연휴', isSubstitute: false },
    '2028-01-27': { name: '설날', isSubstitute: false },
    '2028-01-28': { name: '설날 연휴', isSubstitute: false },
    '2028-04-12': { name: '국회의원선거', isSubstitute: false },
    '2028-05-02': { name: '부처님오신날', isSubstitute: false },
    '2028-10-02': { name: '추석 연휴', isSubstitute: false },
    '2028-10-03': { name: '추석·개천절', isSubstitute: false },
    '2028-10-04': { name: '추석 연휴', isSubstitute: false },
    '2028-10-05': { name: '대체공휴일(추석·개천절)', isSubstitute: true }
  },
  2029: {
    '2029-02-12': { name: '설날 연휴', isSubstitute: false },
    '2029-02-13': { name: '설날', isSubstitute: false },
    '2029-02-14': { name: '설날 연휴', isSubstitute: false },
    '2029-05-07': { name: '대체공휴일(어린이날)', isSubstitute: true },
    '2029-05-20': { name: '부처님오신날', isSubstitute: false },
    '2029-05-21': { name: '대체공휴일(부처님오신날)', isSubstitute: true },
    '2029-09-21': { name: '추석 연휴', isSubstitute: false },
    '2029-09-22': { name: '추석', isSubstitute: false },
    '2029-09-23': { name: '추석 연휴', isSubstitute: false },
    '2029-09-24': { name: '대체공휴일(추석)', isSubstitute: true }
  },
  2030: {
    '2030-02-02': { name: '설날 연휴', isSubstitute: false },
    '2030-02-03': { name: '설날', isSubstitute: false },
    '2030-02-04': { name: '설날 연휴', isSubstitute: false },
    '2030-02-05': { name: '대체공휴일(설날)', isSubstitute: true },
    '2030-05-06': { name: '대체공휴일(어린이날)', isSubstitute: true },
    '2030-05-09': { name: '부처님오신날', isSubstitute: false },
    '2030-09-11': { name: '추석 연휴', isSubstitute: false },
    '2030-09-12': { name: '추석', isSubstitute: false },
    '2030-09-13': { name: '추석 연휴', isSubstitute: false }
  }
};

function toYmd(dateOrYmd) {
  if (!dateOrYmd) return '';
  if (typeof dateOrYmd === 'string') {
    const clean = dateOrYmd.trim().slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : '';
  }
  if (dateOrYmd instanceof Date && !Number.isNaN(dateOrYmd.getTime())) {
    const y = dateOrYmd.getFullYear();
    const m = String(dateOrYmd.getMonth() + 1).padStart(2, '0');
    const d = String(dateOrYmd.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function buildAutoSubstituteMap(year) {
  const map = {};
  for (const md of SUBSTITUTE_ELIGIBLE_SOLAR_MD) {
    const [mStr, dStr] = md.split('-');
    const dt = new Date(year, Number(mStr) - 1, Number(dStr));
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) {
      const next = new Date(dt);
      do {
        next.setDate(next.getDate() + 1);
      } while (
        next.getDay() === 0 ||
        next.getDay() === 6 ||
        FIXED_SOLAR_HOLIDAYS[`${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`]
      );
      const ymd = toYmd(next);
      map[ymd] = { name: `대체공휴일(${FIXED_SOLAR_HOLIDAYS[md]})`, isSubstitute: true };
    }
  }
  return map;
}

const autoSubstituteCache = new Map();

export function getKoreanHoliday(dateOrYmd) {
  const ymd = toYmd(dateOrYmd);
  if (!ymd) return null;
  const year = Number(ymd.slice(0, 4));
  const md = ymd.slice(5, 10);

  const yearTable = YEARLY_SPECIAL_HOLIDAYS[year];
  if (yearTable && yearTable[ymd]) {
    return yearTable[ymd];
  }

  if (FIXED_SOLAR_HOLIDAYS[md]) {
    return { name: FIXED_SOLAR_HOLIDAYS[md], isSubstitute: false };
  }

  // 매핑 테이블 밖 연도는 양력 법정공휴일 대체공휴일을 자동 계산
  if (!yearTable && Number.isInteger(year)) {
    let autoMap = autoSubstituteCache.get(year);
    if (!autoMap) {
      autoMap = buildAutoSubstituteMap(year);
      autoSubstituteCache.set(year, autoMap);
    }
    if (autoMap[ymd]) return autoMap[ymd];
  }

  return null;
}

export function getKoreanHolidayName(dateOrYmd) {
  const holiday = getKoreanHoliday(dateOrYmd);
  return holiday ? holiday.name : '';
}
