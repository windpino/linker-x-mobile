export const QWERTY_TO_HANGUL = {
  q: 'ㅂ', Q: 'ㅃ', w: 'ㅈ', W: 'ㅉ', e: 'ㄷ', E: 'ㄸ',
  r: 'ㄱ', R: 'ㄲ', t: 'ㅅ', T: 'ㅆ', y: 'ㅛ', Y: 'ㅛ',
  u: 'ㅕ', U: 'ㅕ', i: 'ㅑ', I: 'ㅑ', o: 'ㅐ', O: 'ㅒ',
  p: 'ㅔ', P: 'ㅖ', a: 'ㅁ', A: 'ㅁ', s: 'ㄴ', S: 'ㄴ',
  d: 'ㅇ', D: 'ㅇ', f: 'ㄹ', F: 'ㄹ', g: 'ㅎ', G: 'ㅎ',
  h: 'ㅗ', H: 'ㅗ', j: 'ㅓ', J: 'ㅓ', k: 'ㅏ', K: 'ㅏ',
  l: 'ㅣ', L: 'ㅣ', z: 'ㅋ', Z: 'ㅋ', x: 'ㅌ', X: 'ㅌ',
  c: 'ㅊ', C: 'ㅊ', v: 'ㅍ', V: 'ㅍ', b: 'ㅠ', B: 'ㅠ',
  n: 'ㅜ', N: 'ㅜ', m: 'ㅡ', M: 'ㅡ'
};

export const CHO_LIST = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
export const JUNG_LIST = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
export const JONG_LIST = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

const COMPLEX_VOWELS = {
  'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ',
  'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ',
  'ㅡㅣ': 'ㅢ'
};

const COMPLEX_JONGS = {
  'ㄱㅅ': 'ㄳ',
  'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ',
  'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ',
  'ㅂㅅ': 'ㅄ'
};

const DECOMPOSE_JONGS = {
  'ㄳ': ['ㄱ', 'ㅅ'],
  'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'],
  'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'], 'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'], 'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'],
  'ㅄ': ['ㅂ', 'ㅅ']
};

const makeSyllable = (cho, jung, jong) => {
  const choIdx = CHO_LIST.indexOf(cho);
  const jungIdx = JUNG_LIST.indexOf(jung);
  const jongIdx = JONG_LIST.indexOf(jong || '');

  if (choIdx !== -1 && jungIdx !== -1 && jongIdx !== -1) {
    return String.fromCharCode(44032 + (choIdx * 588) + (jungIdx * 28) + jongIdx);
  }
  return cho + jung + (jong || '');
};

export const decomposeHangul = (str) => {
  const jamos = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 44032 && code <= 55203) {
      const offset = code - 44032;
      const choIdx = Math.floor(offset / 588);
      const jungIdx = Math.floor((offset % 588) / 28);
      const jongIdx = offset % 28;

      jamos.push(CHO_LIST[choIdx]);
      jamos.push(JUNG_LIST[jungIdx]);

      if (jongIdx > 0) {
        const jong = JONG_LIST[jongIdx];
        if (DECOMPOSE_JONGS[jong]) {
          jamos.push(...DECOMPOSE_JONGS[jong]);
        } else {
          jamos.push(jong);
        }
      }
    } else {
      jamos.push(str[i]);
    }
  }
  return jamos;
};

export const assembleJamos = (jamos) => {
  let result = '';
  let i = 0;
  let guard = 0;

  while (i < jamos.length && guard < 10000) {
    guard++;
    const prevI = i;
    const char = jamos[i];

    if (CHO_LIST.indexOf(char) === -1) {
      result += char;
      i++;
      continue;
    }

    const cho = char;
    i++;

    if (i >= jamos.length) {
      result += cho;
      break;
    }

    const nextChar = jamos[i];
    if (JUNG_LIST.indexOf(nextChar) === -1) {
      result += cho;
      continue;
    }

    let jung = nextChar;
    i++;

    if (i < jamos.length) {
      const combinedVowel = COMPLEX_VOWELS[jung + jamos[i]];
      if (combinedVowel) {
        jung = combinedVowel;
        i++;
      }
    }

    if (i >= jamos.length) {
      result += makeSyllable(cho, jung, '');
      break;
    }

    const jongCandidate = jamos[i];
    if (JONG_LIST.indexOf(jongCandidate) === -1) {
      result += makeSyllable(cho, jung, '');
      continue;
    }

    let hasVowelFollowing = false;
    if (i + 1 < jamos.length && JUNG_LIST.indexOf(jamos[i + 1]) !== -1) {
      hasVowelFollowing = true;
    }

    if (hasVowelFollowing) {
      result += makeSyllable(cho, jung, '');
      continue;
    }

    let jong = jongCandidate;
    i++;

    if (i < jamos.length) {
      const secondJongCandidate = jamos[i];
      if (JONG_LIST.indexOf(secondJongCandidate) !== -1) {
        const combinedJong = COMPLEX_JONGS[jong + secondJongCandidate];

        let hasVowelFollowingSecond = false;
        if (i + 1 < jamos.length && JUNG_LIST.indexOf(jamos[i + 1]) !== -1) {
          hasVowelFollowingSecond = true;
        }

        if (hasVowelFollowingSecond) {
          result += makeSyllable(cho, jung, jong);
          continue;
        } else if (combinedJong) {
          jong = combinedJong;
          i++;
        } else {
          result += makeSyllable(cho, jung, jong);
          continue;
        }
      }
    }

    result += makeSyllable(cho, jung, jong);
    if (i <= prevI) i++;
  }

  return result;
};

export const combineInitialAndVowel = (val) => {
  if (!val) return '';
  const jamos = decomposeHangul(val);
  return assembleJamos(jamos);
};

export const getChosung = (str) => {
  if (!str) return '';
  let res = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 44032 && code <= 55203) {
      const choIdx = Math.floor((code - 44032) / 588);
      res += CHO_LIST[choIdx];
    } else {
      res += str[i];
    }
  }
  return res;
};

export const isChosungOnly = (str) => {
  if (!str) return false;
  return str.split('').every(ch => CHO_LIST.includes(ch) || ch === ' ' || !isNaN(Number(ch)));
};

/**
 * Converts newly typed English QWERTY keys in Korean mode while preserving
 * pre-existing ASCII characters and ALWAYS composing adjacent Hangul jamo
 * immediately (fixing decomposed typing such as 'ㅅㅜㄹㅣㅂㅣ' until Spacebar).
 */
export const normalizeBulkKoreanInput = ({
  value,
  prevValue = '',
  selectionStart = null,
  insertedText = '',
  isKoreanMode = true,
  type = 'string',
  convertEnToKoFn
}) => {
  if (type === 'number' || type === 'boolean' || !value) {
    return { value: value || '', selectionStart };
  }

  const converter = typeof convertEnToKoFn === 'function' ? convertEnToKoFn : (s) => s;

  if (
    isKoreanMode &&
    insertedText &&
    /[a-zA-Z]/.test(insertedText) &&
    typeof selectionStart === 'number' &&
    selectionStart >= insertedText.length &&
    value.slice(selectionStart - insertedText.length, selectionStart) === insertedText
  ) {
    const prefix = value.slice(0, selectionStart - insertedText.length);
    const suffix = value.slice(selectionStart);
    const convertedInsert = converter(insertedText);
    const combinedMid = combineInitialAndVowel(prefix + convertedInsert);
    return {
      value: combinedMid + suffix,
      selectionStart: combinedMid.length
    };
  }

  let nextVal = value;
  if (isKoreanMode && /[a-zA-Z]/.test(value) && (!prevValue || !/[a-zA-Z]/.test(prevValue))) {
    nextVal = converter(value);
  }
  nextVal = combineInitialAndVowel(nextVal);

  const nextSelectionStart =
    typeof selectionStart === 'number'
      ? Math.max(0, Math.min(nextVal.length, selectionStart - (value.length - nextVal.length)))
      : nextVal.length;

  return {
    value: nextVal,
    selectionStart: nextSelectionStart
  };
};
