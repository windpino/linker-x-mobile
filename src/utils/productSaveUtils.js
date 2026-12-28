import { withoutSecrets } from '../auth/sanitize.js';
import {
  isCompanyAdminIdentity,
  isStaffSyncFallbackAllowedError
} from './tenantAdminUtils.js';

/**
 * Checks whether the current session user has write permission for products/categories.
 * Honors representative / tenant_admin flags as well as authorized tenant_staff capabilities.
 */
export function hasProductWritePermission(
  currentUser,
  companyId = currentUser?.companyId,
  canWriteBundleFn = null,
  colName = 'products'
) {
  if (!currentUser) return false;
  if (isCompanyAdminIdentity(currentUser)) return true;
  if (
    ['super_admin', 'admin', 'tenant_admin'].includes(currentUser.role) ||
    currentUser.authRole === 'tenant_admin' ||
    currentUser.isTenantAdmin === true ||
    currentUser.isCompanyAdmin === true ||
    currentUser.isMasterAdmin === true ||
    currentUser.isRepresentative === true ||
    currentUser.userId === 'admin' ||
    currentUser.allowAllEditDelete === true
  ) {
    return true;
  }
  if (companyId && typeof canWriteBundleFn === 'function') {
    return Boolean(canWriteBundleFn(companyId, colName));
  }
  return false;
}

/**
 * Builds a sanitized single-product payload for create, edit, or force-new clone flows.
 */
export function buildSanitizedProductSavePayload(
  companyId,
  editingProduct,
  productData,
  forceNew = false,
  sanitizer = withoutSecrets,
  actorName = ''
) {
  const isCreatingNew = forceNew === true || !editingProduct;
  if (
    !isCreatingNew &&
    editingProduct?.companyId &&
    companyId &&
    String(editingProduct.companyId) !== String(companyId)
  ) {
    throw new Error('다른 회원사의 품목은 수정할 수 없습니다.');
  }
  const rawId = isCreatingNew
    ? (productData?.id && !editingProduct ? productData.id : Date.now())
    : editingProduct.id;
  const productId = String(rawId);
  const numericOrStrId = /^\d+$/.test(productId) ? Number(productId) : productId;
  const nowIso = new Date().toISOString();

  const previousName = !isCreatingNew ? String(editingProduct?.name || '').trim() : '';
  const newName = String(productData?.name ?? editingProduct?.name ?? '').trim();
  const nameChanged = !isCreatingNew && Boolean(previousName) && Boolean(newName) && previousName !== newName;

  const existingHistory = Array.isArray(editingProduct?.nameHistory)
    ? editingProduct.nameHistory
    : [];
  const nextNameHistory = nameChanged
    ? [
        ...existingHistory,
        {
          previousName,
          newName,
          changedAt: nowIso,
          changedBy: String(actorName || '').trim() || '담당자',
          companyId: String(companyId)
        }
      ]
    : (isCreatingNew ? [] : existingHistory);

  const merged = {
    ...(isCreatingNew ? {} : editingProduct),
    ...(productData || {}),
    id: numericOrStrId,
    companyId: String(companyId),
    nameHistory: nextNameHistory,
    updatedAt: nowIso
  };

  return {
    finalData: sanitizer(merged),
    productId,
    isCreatingNew,
    nameChanged,
    previousName,
    newName
  };
}

/**
 * Returns a tenant-filtered, secret-sanitized product list after inserting or updating a product.
 */
export function upsertProductInList(
  companyId,
  currentProducts,
  finalData,
  isCreatingNew,
  filterFn,
  sanitizer = withoutSecrets
) {
  const baseList = filterFn(
    companyId,
    'products',
    Array.isArray(currentProducts) ? currentProducts : []
  );
  const targetIdStr = String(finalData?.id ?? '');
  let matched = false;
  const nextRaw = isCreatingNew
    ? [...baseList, finalData]
    : baseList.map(p => {
        if (String(p?.id ?? '') === targetIdStr) {
          matched = true;
          return finalData;
        }
        return p;
      });
  if (!isCreatingNew && !matched) {
    nextRaw.push(finalData);
  }
  return sanitizer(filterFn(companyId, 'products', nextRaw));
}

async function persistCollectionBundle({
  colName,
  companyId,
  nextList,
  setList,
  currentUser,
  saveBundleFn,
  setLocalBundleFn,
  canWriteBundleFn,
  prepareSessionScopeFn,
  filterFn,
  sanitizer = withoutSecrets
}) {
  if (!companyId || companyId === 'default' || companyId === 'default_company') {
    throw new Error('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
  }

  const safeNextList = sanitizer(
    filterFn(companyId, colName, Array.isArray(nextList) ? nextList : [])
  );

  if (
    canWriteBundleFn &&
    !canWriteBundleFn(companyId, colName) &&
    currentUser &&
    String(currentUser.companyId) === String(companyId) &&
    hasProductWritePermission(currentUser, companyId, null, colName) &&
    typeof prepareSessionScopeFn === 'function'
  ) {
    await prepareSessionScopeFn(currentUser);
  }

  try {
    await saveBundleFn(companyId, colName, safeNextList);
    if (typeof setList === 'function') setList(safeNextList);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(`${colName}_${companyId}`, JSON.stringify(safeNextList));
      } catch {}
    }
    return { ok: true, syncedRemotely: true, list: safeNextList };
  } catch (err) {
    if (isStaffSyncFallbackAllowedError(err)) {
      if (typeof setList === 'function') setList(safeNextList);
      if (typeof setLocalBundleFn === 'function') {
        try {
          setLocalBundleFn(companyId, colName, safeNextList);
        } catch {}
      }
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(`${colName}_${companyId}`, JSON.stringify(safeNextList));
        } catch {}
      }
      return { ok: true, syncedRemotely: false, syncError: err, list: safeNextList };
    }
    throw err;
  }
}

export async function persistProductsCollection({
  companyId,
  nextProducts,
  setProducts,
  currentUser,
  saveBundleFn,
  setLocalBundleFn,
  canWriteBundleFn,
  prepareSessionScopeFn,
  filterFn,
  sanitizer = withoutSecrets
}) {
  return persistCollectionBundle({
    colName: 'products',
    companyId,
    nextList: nextProducts,
    setList: setProducts,
    currentUser,
    saveBundleFn,
    setLocalBundleFn,
    canWriteBundleFn,
    prepareSessionScopeFn,
    filterFn,
    sanitizer
  });
}

export async function persistCategoriesCollection({
  companyId,
  nextCategories,
  setCategories,
  currentUser,
  saveBundleFn,
  setLocalBundleFn,
  canWriteBundleFn,
  prepareSessionScopeFn,
  filterFn,
  sanitizer = withoutSecrets
}) {
  return persistCollectionBundle({
    colName: 'categories',
    companyId,
    nextList: nextCategories,
    setList: setCategories,
    currentUser,
    saveBundleFn,
    setLocalBundleFn,
    canWriteBundleFn,
    prepareSessionScopeFn,
    filterFn,
    sanitizer
  });
}

/**
 * Applies showInMall override entries (Map or plain object) to a product list.
 */
export function applyMallExposureOverrides(
  products,
  overrides,
  companyId,
  nowIso = new Date().toISOString(),
  sanitizer = withoutSecrets
) {
  const overrideMap =
    overrides instanceof Map
      ? overrides
      : new Map(Object.entries(overrides || {}));
  if (overrideMap.size === 0) {
    return Array.isArray(products) ? products : [];
  }
  const list = (Array.isArray(products) ? products : []).map((p) => {
    const key = String(p?.id ?? '');
    if (!overrideMap.has(key)) return p;
    return sanitizer({
      ...p,
      showInMall: Boolean(overrideMap.get(key)),
      ...(companyId ? { companyId } : {}),
      updatedAt: nowIso
    });
  });
  return list;
}

/**
 * Coalesces rapid collection updates behind a debounce window and serializes
 * in-flight async writes so fast checkbox toggles render instantly with minimal writes.
 */
export function createDebouncedCollectionPersister({
  debounceMs = 350,
  persistFn,
  onError
} = {}) {
  let timer = null;
  let hasPending = false;
  let latestPayload = undefined;
  let inFlightPromise = null;
  let queuedAfterFlight = false;

  const runPersist = async () => {
    if (inFlightPromise) {
      queuedAfterFlight = true;
      return inFlightPromise;
    }
    if (!hasPending) return undefined;

    hasPending = false;
    const payload = latestPayload;
    latestPayload = undefined;

    inFlightPromise = (async () => {
      try {
        return await persistFn(payload);
      } catch (err) {
        if (typeof onError === 'function') {
          onError(err, payload);
        }
        return undefined;
      } finally {
        inFlightPromise = null;
        if (queuedAfterFlight || hasPending) {
          queuedAfterFlight = false;
          if (hasPending) {
            void runPersist();
          }
        }
      }
    })();

    return inFlightPromise;
  };

  const schedule = (payload) => {
    latestPayload = payload;
    hasPending = true;
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      void runPersist();
    }, debounceMs);
  };

  const flush = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (inFlightPromise) {
      if (hasPending) queuedAfterFlight = true;
      return inFlightPromise;
    }
    if (!hasPending) return Promise.resolve(undefined);
    return runPersist();
  };

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    hasPending = false;
    latestPayload = undefined;
    queuedAfterFlight = false;
  };

  return {
    schedule,
    flush,
    cancel,
    hasPending: () => hasPending || timer !== null || inFlightPromise !== null
  };
}
