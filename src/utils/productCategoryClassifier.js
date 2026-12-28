const PLACEHOLDER_NAMES = new Set([
  '',
  '미분류',
  '미지정',
  '-',
  '없음',
  '선택안함',
  '대분류',
  '중분류',
  '소분류',
  '기본',
  '기본 대분류',
  '기본 중분류',
  '기본 소분류',
  '카테고리'
]);

const WRAPPER_ONLY_NAMES = new Set([
  '전체',
  '전체품목',
  '전체 품목',
  '전체상품',
  '전체 상품',
  'all'
]);

const GENERIC_CATEGORY_NAMES = new Set([
  ...PLACEHOLDER_NAMES,
  ...WRAPPER_ONLY_NAMES,
  '기타'
]);

const DOMAIN_KEYWORD_RULES = [
  {
    key: 'ice',
    productKeywords: [
      '벽돌얼음', '각얼음', '칵테일얼음', '드라이아이스', '아이스팩', '판빙', '얼음', '보냉'
    ],
    categoryRegex: /(얼음|빙|아이스)/i
  },
  {
    key: 'machine_repair',
    productKeywords: [
      '밑밥기계', '밀밥기계', '분쇄기', '수리비', '수리', '기계', '부품', '칼날', '모터'
    ],
    categoryRegex: /(기계|수리|부품|장비|a\/s|기타)/i
  },
  {
    key: 'packaging',
    productKeywords: [
      '아이스박스', '스티로폼', '박스', '봉투', '포장', '테이프', '비닐', '용기', '팩'
    ],
    categoryRegex: /(박스|포장|자재|부자재|용기|기타)/i
  },
  {
    key: 'krill',
    productKeywords: [
      '각크릴', '백크릴', '적크릴', '진크릴', '가공크릴', '블럭크릴', '동원백크릴',
      '크릴a', '크릴', '특a', '특칠', '동소육', '에이', '남극'
    ],
    categoryRegex: /(크릴)/i,
    fallbackCategoryRegex: /(냉동|미끼)/i
  },
  {
    key: 'live_bait',
    productKeywords: [
      '청개비', '습청', '혼무시', '참갯지렁이', '청지렁이', '홍개비', '백개비',
      '민물새우', '호래기', '미꾸라지', '지렁이', '개불', '갯지렁이', '생미끼',
      '생물', '활어', '쏙', '모래무지', '게고동', '고동', '참게', '돌게', '홍합', '바지락'
    ],
    categoryRegex: /(생물|생미끼|지렁이|갯지렁이|활어|충류|개비)/i,
    fallbackCategoryRegex: /(미끼)/i
  },
  {
    key: 'frozen_seafood_bait',
    productKeywords: [
      '깐새우', '짠새우', '새우', '오징어', '고등어살', '고등어', '전갱이', '멸치',
      '꼴뚜기', '곤쟁이', '냉동', '꽁치', '정어리', '갈치', '참돔살', '학꽁치',
      '학공치', '학소', '청어', '빙어', '전어'
    ],
    categoryRegex: /(냉동|새우|해산물|생선|어류|가공미끼|미끼)/i
  },
  {
    key: 'pellet_dough_bait',
    productKeywords: [
      '옥수수경단', '크릴경단', '경단', '감타', '노웰', '글루텐', '떡밥', '옥수수', '어분'
    ],
    categoryRegex: /(경단|떡밥|글루텐|가공미끼|미끼|집어제|파우더|파우다)/i
  },
  {
    key: 'powder_groundbait',
    productKeywords: [
      '파우다', '파우더', '집어제', '감성천하', '감천', '지누', '지천', '극강',
      '체포영장', '자루보리', '마린압맥', '압맥', '압보', '자보', '보리', '빵가루',
      '밑밥', '배합', '원투', '벵에', '참돔', '돌돔', '파워', '집어', '곡물',
      '사료', '해진', '낚여'
    ],
    categoryRegex: /(파우다|파우더|집어제|밑밥|곡물|보리|압맥|배합|사료)/i
  },
  {
    key: 'tackle_accessories',
    productKeywords: [
      '바늘', '원줄', '목줄', '도래', '봉돌', '가위', '집게', '뜰채', '두레박',
      '밑밥통', '주걱', '장갑', '케미', '에기', '루어', '지그헤드', '메탈', '스푼',
      '호스', '기포기', '소품', '채비', '용품', '구슬', '찌멈춤', '수중찌', '막대찌',
      '구멍찌', '웜', '납', '찌', '릴', '낚시대', '낚싯대', '태클', '가방'
    ],
    categoryRegex: /(소품|채비|용품|도구|장비|루어|낚시용품|찌|바늘)/i
  },
  {
    key: 'food_drink',
    productKeywords: [
      '음료', '생수', '커피', '라면', '간식', '식품', '과자', '사탕'
    ],
    categoryRegex: /(음료|식품|간식|편의)/i
  }
];

function norm(val) {
  return String(val || '').trim().toLowerCase();
}

function isPlaceholder(val) {
  return PLACEHOLDER_NAMES.has(norm(val));
}

function isGenericOrPlaceholder(val) {
  return GENERIC_CATEGORY_NAMES.has(norm(val));
}

function splitCategoryTokens(name) {
  return String(name || '')
    .split(/[/·•,()[\]{}|>\s-]+/)
    .map((t) => norm(t))
    .filter((t) => t.length >= 2 && !isGenericOrPlaceholder(t));
}

function tokenizeText(text) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/[()[\]{}<>,./\\:;'"!?~`@#$%^&*+=|_-]+/g, ' ');
  return cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 1);
}

function inferLevel(cat, byId) {
  const explicit = Number(cat?.level);
  if (explicit === 1 || explicit === 2 || explicit === 3) return explicit;
  if (!cat?.parentId) return 1;
  const parent = byId.get(String(cat.parentId));
  if (!parent) return 1;
  const parentLevel = Number(parent.level);
  if (parentLevel === 1 || !parent.parentId) return 2;
  return 3;
}

export function buildCategoryPaths(categories = []) {
  const list = (Array.isArray(categories) ? categories : []).filter(
    (c) => c && !c.isDeleted && String(c.name || '').trim()
  );
  const byId = new Map();
  list.forEach((c) => {
    byId.set(String(c.id), c);
  });

  const paths = list.map((cat) => {
    const chain = [];
    const seen = new Set();
    let curr = cat;
    while (curr && !seen.has(String(curr.id))) {
      seen.add(String(curr.id));
      chain.unshift(curr);
      if (!curr.parentId) break;
      curr = byId.get(String(curr.parentId)) || null;
    }

    const level = inferLevel(cat, byId);
    let categoryLarge = '';
    let categoryMedium = '';
    let categorySmall = '';

    if (chain.length === 1) {
      categoryLarge = String(chain[0].name).trim();
    } else if (chain.length === 2) {
      categoryLarge = String(chain[0].name).trim();
      categoryMedium = String(chain[1].name).trim();
    } else if (chain.length >= 3) {
      categoryLarge = String(chain[0].name).trim();
      categoryMedium = String(chain[1].name).trim();
      categorySmall = String(chain[2].name).trim();
    }

    const category = categorySmall || categoryMedium || categoryLarge || String(cat.name).trim();
    const fullPath = [categoryLarge, categoryMedium, categorySmall].filter(Boolean).join(' > ');

    return {
      id: cat.id,
      name: String(cat.name).trim(),
      level,
      parentId: cat.parentId ?? null,
      order: cat.order ?? 0,
      categoryLarge,
      categoryMedium,
      categorySmall,
      category,
      fullPath
    };
  });

  return paths.sort((a, b) => {
    if (a.categoryLarge !== b.categoryLarge) return a.categoryLarge.localeCompare(b.categoryLarge, 'ko');
    if (a.categoryMedium !== b.categoryMedium) return a.categoryMedium.localeCompare(b.categoryMedium, 'ko');
    return a.categorySmall.localeCompare(b.categorySmall, 'ko');
  });
}

export function getProductCategoryLabel(product) {
  if (!product || typeof product !== 'object') return '미분류';
  const parts = [product.categoryLarge, product.categoryMedium, product.categorySmall]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !isPlaceholder(v));
  if (parts.length > 0) return parts.join(' > ');
  const single = String(product.category || '').trim();
  if (single && !isPlaceholder(single)) return single;
  return '미분류';
}

export function isProductUncategorized(product, validCategoryNamesSet = null) {
  if (!product || typeof product !== 'object') return true;
  const fields = [
    product.categoryLarge,
    product.categoryMedium,
    product.categorySmall,
    product.category
  ]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !isPlaceholder(v));

  if (fields.length === 0) return true;
  if (validCategoryNamesSet && validCategoryNamesSet.size > 0) {
    const anyValid = fields.some((raw) => {
      const normalized = norm(raw);
      if (validCategoryNamesSet.has(normalized)) return true;
      if (raw.includes('>')) {
        return raw.split('>').some((part) => validCategoryNamesSet.has(norm(part)));
      }
      return false;
    });
    return !anyValid;
  }
  return false;
}

/**
 * Returns true if the product is uncategorized, has only placeholder names,
 * or is only assigned to generic buckets like '기타' or wrapper-only '전체품목'/'전체'.
 */
export function isProductNeedsReview(product, validCategoryNamesSet = null) {
  if (isProductUncategorized(product, validCategoryNamesSet)) return true;

  const rawParts = [
    product.categoryLarge,
    product.categoryMedium,
    product.categorySmall,
    product.category
  ]
    .flatMap((v) => String(v || '').split('>'))
    .map((v) => v.trim())
    .filter(Boolean);

  if (rawParts.length === 0) return true;

  const hasSpecific = rawParts.some((part) => !isGenericOrPlaceholder(part));
  return !hasSpecific;
}

function buildValidCategoryPathFromProduct(product, pathsByFull, pathsByLeafName) {
  const parts = [product.categoryLarge, product.categoryMedium, product.categorySmall]
    .map((v) => String(v || '').trim())
    .filter((v) => v && !isPlaceholder(v));
  if (parts.length > 0) {
    const fullKey = norm(parts.join(' > '));
    if (pathsByFull.has(fullKey)) return pathsByFull.get(fullKey);
    const deepest = norm(parts[parts.length - 1]);
    if (pathsByLeafName.has(deepest)) return pathsByLeafName.get(deepest);
  }
  const single = String(product.category || '').trim();
  if (single && !isPlaceholder(single)) {
    const singleKey = norm(single);
    if (pathsByFull.has(singleKey)) return pathsByFull.get(singleKey);
    if (pathsByLeafName.has(singleKey)) return pathsByLeafName.get(singleKey);
  }
  return null;
}

function containsKeyword(haystackLower, tokensSet, kw) {
  const kwLower = norm(kw);
  if (!kwLower) return false;
  if (kwLower.length <= 1) {
    return tokensSet.has(kwLower);
  }
  return haystackLower.includes(kwLower);
}

function pickBestCategoryPath(candidates) {
  if (!candidates || candidates.length === 0) return null;
  return [...candidates].sort((a, b) => {
    if (b.level !== a.level) return b.level - a.level;
    return b.name.length - a.name.length;
  })[0];
}

function toSuggestedObject(cp) {
  if (!cp) return null;
  return {
    categoryLarge: cp.categoryLarge,
    categoryMedium: cp.categoryMedium,
    categorySmall: cp.categorySmall,
    category: cp.category,
    fullPath: cp.fullPath
  };
}

function extractKoreanPrefix(text) {
  const clean = String(text || '')
    .trim()
    .replace(/^[^가-힣a-zA-Z0-9]+/, '');
  const match = clean.match(/^[가-힣]{2,4}/);
  return match ? match[0] : '';
}

export function classifyProductsToCategories({
  products = [],
  categories = [],
  mode = 'needs_review'
} = {}) {
  const categoryPaths = buildCategoryPaths(categories);
  const specificCategoryPaths = categoryPaths.filter(
    (cp) => !isGenericOrPlaceholder(cp.name)
  );
  const validNameSet = new Set(categoryPaths.map((cp) => norm(cp.name)));
  const pathsByFull = new Map();
  const pathsByLeafName = new Map();

  categoryPaths.forEach((cp) => {
    pathsByFull.set(norm(cp.fullPath), cp);
    const leafKey = norm(cp.name);
    if (!pathsByLeafName.has(leafKey) || cp.level > pathsByLeafName.get(leafKey).level) {
      pathsByLeafName.set(leafKey, cp);
    }
  });

  const fallbackEtcCategory =
    categoryPaths.find((cp) => norm(cp.name) === '기타' && cp.level === 1) ||
    categoryPaths.find((cp) => norm(cp.name).includes('기타')) ||
    null;

  const activeProducts = (Array.isArray(products) ? products : []).filter(
    (p) => p && !p.isDeleted
  );

  // Learn token -> category path frequencies from well-classified (non-placeholder, non-기타) products
  const tokenToPathCounts = new Map();
  const manufacturerToPathCounts = new Map();
  if (specificCategoryPaths.length > 0) {
    activeProducts.forEach((p) => {
      if (isProductNeedsReview(p, validNameSet)) return;
      const cp = buildValidCategoryPathFromProduct(p, pathsByFull, pathsByLeafName);
      if (!cp || isGenericOrPlaceholder(cp.name)) return;
      const sourceText = [p.name, p.abbreviation].filter(Boolean).join(' ');
      const uniqueTokens = new Set(tokenizeText(sourceText).filter((t) => t.length >= 2));
      uniqueTokens.forEach((tok) => {
        if (!tokenToPathCounts.has(tok)) tokenToPathCounts.set(tok, new Map());
        const m = tokenToPathCounts.get(tok);
        m.set(cp.fullPath, (m.get(cp.fullPath) || 0) + 1);
      });
      const mfg = norm(p.manufacturer);
      if (mfg && mfg.length >= 2) {
        if (!manufacturerToPathCounts.has(mfg)) manufacturerToPathCounts.set(mfg, new Map());
        const mm = manufacturerToPathCounts.get(mfg);
        mm.set(cp.fullPath, (mm.get(cp.fullPath) || 0) + 1);
      }
    });
  }

  const targetProducts =
    mode === 'all'
      ? activeProducts
      : mode === 'unclassified'
      ? activeProducts.filter((p) => isProductUncategorized(p, validNameSet))
      : activeProducts.filter((p) => isProductNeedsReview(p, validNameSet));

  const proposals = targetProducts.map((product) => {
    const currentLabel = getProductCategoryLabel(product);
    const searchableRaw = [
      product.name,
      product.abbreviation,
      product.spec,
      product.manufacturer,
      product.memo
    ]
      .filter(Boolean)
      .join(' ');
    const searchableLower = norm(searchableRaw);
    const tokens = tokenizeText(searchableRaw);
    const tokensSet = new Set(tokens);

    let suggested = null;
    let confidence = 'none';
    let reason = '미매칭';

    if (categoryPaths.length > 0) {
      // 1. Direct registered category name / split-token match (skipping generic/wrapper nodes)
      const directMatches = specificCategoryPaths.filter((cp) => {
        if (containsKeyword(searchableLower, tokensSet, cp.name)) return true;
        const splitTokens = splitCategoryTokens(cp.name);
        return splitTokens.some((tok) => containsKeyword(searchableLower, tokensSet, tok));
      });
      if (directMatches.length > 0) {
        suggested = pickBestCategoryPath(directMatches);
        confidence = 'high';
        reason = '카테고리명 일치';
      }

      // 2. Domain keyword rule matching (specific -> general fishing-wholesale rules)
      if (!suggested) {
        for (const rule of DOMAIN_KEYWORD_RULES) {
          const hitProduct = rule.productKeywords.some((kw) =>
            containsKeyword(searchableLower, tokensSet, kw)
          );
          if (!hitProduct) continue;

          const specificMatches = specificCategoryPaths.filter((cp) =>
            rule.categoryRegex.test(cp.name)
          );
          if (specificMatches.length > 0) {
            suggested = pickBestCategoryPath(specificMatches);
            confidence = 'medium';
            reason = '키워드 매칭';
            break;
          }

          if (rule.fallbackCategoryRegex) {
            const fallbackMatches = specificCategoryPaths.filter((cp) =>
              rule.fallbackCategoryRegex.test(cp.name)
            );
            if (fallbackMatches.length > 0) {
              suggested = pickBestCategoryPath(fallbackMatches);
              confidence = 'medium';
              reason = '키워드 매칭';
              break;
            }
          }

          // Allow explicit 기타 match only for machine_repair / packaging rules
          if (rule.key === 'machine_repair' || rule.key === 'packaging') {
            const etcMatches = categoryPaths.filter((cp) => rule.categoryRegex.test(cp.name));
            if (etcMatches.length > 0) {
              suggested = pickBestCategoryPath(etcMatches);
              confidence = 'medium';
              reason = '키워드 매칭';
              break;
            }
          }
        }
      }

      // 3. Existing well-classified product token / manufacturer pattern learning
      if (!suggested) {
        const nameTokens = new Set(
          tokenizeText([product.name, product.abbreviation].filter(Boolean).join(' '))
            .filter((t) => t.length >= 2)
        );
        const pathScores = new Map();
        nameTokens.forEach((tok) => {
          const learned = tokenToPathCounts.get(tok);
          if (!learned) return;
          learned.forEach((count, fullPath) => {
            pathScores.set(fullPath, (pathScores.get(fullPath) || 0) + count * Math.min(tok.length, 4));
          });
        });
        const mfg = norm(product.manufacturer);
        if (mfg && manufacturerToPathCounts.has(mfg)) {
          manufacturerToPathCounts.get(mfg).forEach((count, fullPath) => {
            pathScores.set(fullPath, (pathScores.get(fullPath) || 0) + count * 3);
          });
        }
        if (pathScores.size > 0) {
          let bestPath = null;
          let bestScore = 0;
          pathScores.forEach((score, fullPath) => {
            if (score > bestScore) {
              bestScore = score;
              bestPath = fullPath;
            }
          });
          if (bestPath && pathsByFull.has(norm(bestPath))) {
            suggested = pathsByFull.get(norm(bestPath));
            confidence = 'high';
            reason = '기존품목 패턴';
          }
        }
      }
    }

    return {
      productId: product.id,
      name: String(product.name || '').trim(),
      abbreviation: String(product.abbreviation || '').trim(),
      manufacturer: String(product.manufacturer || '').trim(),
      spec: String(product.spec || '').trim(),
      currentLabel,
      suggested: toSuggestedObject(suggested),
      confidence,
      reason,
      selected: Boolean(suggested && suggested.fullPath !== currentLabel)
    };
  });

  // 4. Sibling propagation for remaining unmatched products using matched items' manufacturer / token / Korean prefix
  if (specificCategoryPaths.length > 0 && proposals.some((p) => !p.suggested)) {
    const matchedMfgCounts = new Map();
    const matchedTokenCounts = new Map();
    const matchedPrefixCounts = new Map();

    const bump = (outerMap, key, fullPath) => {
      if (!key) return;
      if (!outerMap.has(key)) outerMap.set(key, new Map());
      const inner = outerMap.get(key);
      inner.set(fullPath, (inner.get(fullPath) || 0) + 1);
    };

    proposals.forEach((prop) => {
      if (!prop.suggested || isGenericOrPlaceholder(prop.suggested.category)) return;
      const fp = prop.suggested.fullPath;
      const mfg = norm(prop.manufacturer);
      if (mfg && mfg.length >= 2) bump(matchedMfgCounts, mfg, fp);

      const toks = tokenizeText([prop.name, prop.abbreviation].filter(Boolean).join(' '))
        .filter((t) => t.length >= 2);
      toks.forEach((tok) => bump(matchedTokenCounts, tok, fp));

      const prefix = extractKoreanPrefix(prop.name);
      if (prefix) bump(matchedPrefixCounts, prefix, fp);
    });

    const pickDominantPath = (scores) => {
      let bestPath = null;
      let bestScore = 0;
      scores.forEach((score, fp) => {
        if (score > bestScore) {
          bestScore = score;
          bestPath = fp;
        }
      });
      return bestPath && pathsByFull.has(norm(bestPath)) ? pathsByFull.get(norm(bestPath)) : null;
    };

    proposals.forEach((prop) => {
      if (prop.suggested) return;
      const scores = new Map();
      const addScores = (outerMap, key, weight) => {
        if (!key || !outerMap.has(key)) return;
        outerMap.get(key).forEach((count, fp) => {
          scores.set(fp, (scores.get(fp) || 0) + count * weight);
        });
      };

      const mfg = norm(prop.manufacturer);
      if (mfg && mfg.length >= 2) addScores(matchedMfgCounts, mfg, 3);

      const toks = tokenizeText([prop.name, prop.abbreviation].filter(Boolean).join(' '))
        .filter((t) => t.length >= 2);
      toks.forEach((tok) => addScores(matchedTokenCounts, tok, Math.min(tok.length, 4)));

      const prefix = extractKoreanPrefix(prop.name);
      if (prefix) addScores(matchedPrefixCounts, prefix, 2);

      if (scores.size > 0) {
        const inferred = pickDominantPath(scores);
        if (inferred) {
          prop.suggested = toSuggestedObject(inferred);
          prop.confidence = 'low';
          prop.reason = '유사품목 추론';
          prop.selected = inferred.fullPath !== prop.currentLabel;
        }
      }
    });
  }

  // Remove internal helper fields before returning? Keep lightweight metadata optional.
  const cleanedProposals = proposals.map(({ abbreviation, manufacturer, ...rest }) => rest);

  const matchedCount = cleanedProposals.filter((p) => Boolean(p.suggested)).length;
  const unmatchedCount = cleanedProposals.length - matchedCount;

  const summaryMap = new Map();
  cleanedProposals.forEach((p) => {
    const label = p.suggested?.fullPath || '미매칭';
    summaryMap.set(label, (summaryMap.get(label) || 0) + 1);
  });
  const byCategorySummary = Array.from(summaryMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => {
      if (a.label === '미매칭') return 1;
      if (b.label === '미매칭') return -1;
      return b.count - a.count;
    });

  return {
    proposals: cleanedProposals,
    matchedCount,
    unmatchedCount,
    totalTargetCount: cleanedProposals.length,
    byCategorySummary,
    fallbackEtcCategory: toSuggestedObject(fallbackEtcCategory)
  };
}

export function applyCategoryProposals({
  products = [],
  proposals = [],
  companyId = '',
  nowIso = new Date().toISOString()
} = {}) {
  const proposalById = new Map();
  (Array.isArray(proposals) ? proposals : []).forEach((prop) => {
    if (!prop || !prop.selected || !prop.suggested) return;
    proposalById.set(String(prop.productId), prop.suggested);
  });

  if (proposalById.size === 0) {
    return { nextProducts: products, updatedCount: 0 };
  }

  let updatedCount = 0;
  const nextProducts = (Array.isArray(products) ? products : []).map((product) => {
    if (!product) return product;
    const nextCat = proposalById.get(String(product.id));
    if (!nextCat) return product;
    updatedCount += 1;
    return {
      ...product,
      categoryLarge: nextCat.categoryLarge || '',
      categoryMedium: nextCat.categoryMedium || '',
      categorySmall: nextCat.categorySmall || '',
      category: nextCat.category || nextCat.categorySmall || nextCat.categoryMedium || nextCat.categoryLarge || '',
      ...(companyId ? { companyId } : {}),
      updatedAt: nowIso
    };
  });

  return { nextProducts, updatedCount };
}

function isUnselectedCategory(val) {
  const n = norm(val);
  return !n || n === '전체' || n === 'all';
}

/**
 * Build a lowercase Set of the selected category name and all of its descendant
 * category names in the category tree. Returns null when no category is selected.
 */
export function buildAllowedCategoryNamesSet({
  categories = [],
  categoryLarge = '전체',
  categoryMedium = '전체',
  categorySmall = '전체'
} = {}) {
  const selLarge = isUnselectedCategory(categoryLarge) ? '' : String(categoryLarge).trim();
  const selMedium = isUnselectedCategory(categoryMedium) ? '' : String(categoryMedium).trim();
  const selSmall = isUnselectedCategory(categorySmall) ? '' : String(categorySmall).trim();

  if (!selLarge && !selMedium && !selSmall) return null;

  const list = (Array.isArray(categories) ? categories : []).filter(
    (c) => c && !c.isDeleted && String(c.name || '').trim()
  );
  const byId = new Map();
  list.forEach((c) => {
    byId.set(String(c.id), c);
  });

  const targetName = selSmall || selMedium || selLarge;
  const targetLevel = selSmall ? 3 : selMedium ? 2 : 1;

  const hasParentName = (node, expectedParentName) => {
    if (!expectedParentName) return true;
    const expectedNorm = norm(expectedParentName);
    let curr = node?.parentId ? byId.get(String(node.parentId)) : null;
    const seen = new Set();
    while (curr && !seen.has(String(curr.id))) {
      seen.add(String(curr.id));
      if (norm(curr.name) === expectedNorm) return true;
      curr = curr.parentId ? byId.get(String(curr.parentId)) : null;
    }
    return false;
  };

  let seedNodes = list.filter((c) => {
    if (norm(c.name) !== norm(targetName)) return false;
    const lvl = inferLevel(c, byId);
    if (lvl !== targetLevel) return false;
    if (selSmall) {
      return hasParentName(c, selMedium) && hasParentName(c, selLarge);
    }
    if (selMedium) {
      return hasParentName(c, selLarge);
    }
    return true;
  });

  if (seedNodes.length === 0) {
    seedNodes = list.filter(
      (c) => norm(c.name) === norm(targetName) && inferLevel(c, byId) === targetLevel
    );
  }
  if (seedNodes.length === 0) {
    seedNodes = list.filter((c) => norm(c.name) === norm(targetName));
  }

  const allowedNames = new Set([norm(targetName)]);
  const visited = new Set();

  const collectDescendants = (parentId) => {
    const pidStr = String(parentId);
    if (visited.has(pidStr)) return;
    visited.add(pidStr);
    list.forEach((c) => {
      if (c.parentId !== null && c.parentId !== undefined && String(c.parentId) === pidStr) {
        allowedNames.add(norm(c.name));
        collectDescendants(c.id);
      }
    });
  };

  seedNodes.forEach((node) => {
    allowedNames.add(norm(node.name));
    collectDescendants(node.id);
  });

  return allowedNames;
}

/**
 * Match a product against `allowedCategoryNames` across categoryLarge,
 * categoryMedium, categorySmall, category, and `>`-separated path segments.
 */
export function matchesProductCategoryHierarchy(product, allowedCategoryNames) {
  if (!allowedCategoryNames || allowedCategoryNames.size === 0) return true;
  if (!product || typeof product !== 'object') return false;

  const fields = [
    product.categoryLarge,
    product.categoryMedium,
    product.categorySmall,
    product.category
  ];

  for (let i = 0; i < fields.length; i++) {
    const raw = String(fields[i] || '').trim();
    if (!raw) continue;
    if (allowedCategoryNames.has(norm(raw))) return true;
    if (raw.includes('>')) {
      const parts = raw.split('>');
      for (let j = 0; j < parts.length; j++) {
        const partNorm = norm(parts[j]);
        if (partNorm && allowedCategoryNames.has(partNorm)) return true;
      }
    }
  }
  return false;
}
