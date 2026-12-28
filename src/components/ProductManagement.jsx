import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Package, Printer, Download, Search, Plus, Edit2, Trash2, Tag, Grid, Settings, Check, Save, X, Sparkles } from 'lucide-react';
import WindowModal from './WindowModal';
import ProductRegistration from './ProductRegistration';
import ProductCategoryModal from './ProductCategoryModal';
import ProductCategoryAutoClassifyModal from './ProductCategoryAutoClassifyModal';
import ProductSettingsModal from './ProductSettingsModal';
import { applyCategoryProposals } from '../utils/productCategoryClassifier';
import { exportToExcel } from '../utils/excelUtils';
import { saveBundle, setLocalBundle, filterBundleListForCompany } from '../utils/bundleSyncManager';
import { canWriteBundle, prepareSessionScope } from '../auth/sessionScope';
import { withoutSecrets } from '../auth/sanitize';
import {
  hasProductWritePermission,
  buildSanitizedProductSavePayload,
  upsertProductInList,
  persistProductsCollection,
  applyMallExposureOverrides,
  createDebouncedCollectionPersister
} from '../utils/productSaveUtils';
import HelpTooltip from './common/HelpTooltip';
import './Product.css';

const DEFAULT_COLUMNS = {
  photo: true,
  categoryLarge: true,
  categoryMedium: true,
  categorySmall: true,
  name: true,
  abbreviation: true,
  spec: true,
  innerQty: true,
  showInMall: true,
  optimalStock: true,
  initialStock: true,
  salesPrice: true,
  purchasePrice: true,
  barcode: true,
  memo: true,
  management: true
};

const ProductManagement = ({ onClose, products, setProducts, categories, setCategories, onOpenBulk, currentUser, warehouses = [], onProductNameChanged }) => {
  const isMobile = true;
  const isSavingProductRef = useRef(false);
  const [mallOverrides, setMallOverrides] = useState({});
  const mallOverridesRef = useRef({});
  const latestProductsRef = useRef(products);
  const currentUserRef = useRef(currentUser);
  const setProductsRef = useRef(setProducts);
  const mallPersisterRef = useRef(null);

  useEffect(() => {
    latestProductsRef.current = products;
  }, [products]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    setProductsRef.current = setProducts;
  }, [setProducts]);

  if (!mallPersisterRef.current) {
    mallPersisterRef.current = createDebouncedCollectionPersister({
      debounceMs: 350,
      persistFn: async () => {
        const flushingEntries = { ...mallOverridesRef.current };
        const entryKeys = Object.keys(flushingEntries);
        if (entryKeys.length === 0) return;

        const user = currentUserRef.current;
        const companyId = user?.companyId;
        const prevProducts = latestProductsRef.current;
        const nowIso = new Date().toISOString();
        const nextProducts = applyMallExposureOverrides(
          prevProducts,
          flushingEntries,
          companyId,
          nowIso,
          withoutSecrets
        );
        const safeNextProducts = withoutSecrets(
          filterBundleListForCompany(companyId, 'products', nextProducts)
        );

        latestProductsRef.current = safeNextProducts;
        if (typeof setProductsRef.current === 'function') {
          setProductsRef.current(safeNextProducts);
        }
        try {
          setLocalBundle(companyId, 'products', safeNextProducts);
        } catch {}
        try {
          localStorage.setItem(`products_${companyId}`, JSON.stringify(safeNextProducts));
        } catch {}

        try {
          await persistProductsCollection({
            companyId,
            nextProducts: safeNextProducts,
            setProducts: null,
            currentUser: user,
            saveBundleFn: saveBundle,
            setLocalBundleFn: setLocalBundle,
            canWriteBundleFn: canWriteBundle,
            prepareSessionScopeFn: prepareSessionScope,
            filterFn: filterBundleListForCompany,
            sanitizer: withoutSecrets
          });
          const nextOverrides = { ...mallOverridesRef.current };
          let changed = false;
          for (const key of entryKeys) {
            if (nextOverrides[key] === flushingEntries[key]) {
              delete nextOverrides[key];
              changed = true;
            }
          }
          if (changed) {
            mallOverridesRef.current = nextOverrides;
            setMallOverrides(nextOverrides);
          }
        } catch (err) {
          latestProductsRef.current = prevProducts;
          if (typeof setProductsRef.current === 'function') {
            setProductsRef.current(prevProducts);
          }
          try {
            setLocalBundle(companyId, 'products', prevProducts);
          } catch {}
          try {
            localStorage.setItem(`products_${companyId}`, JSON.stringify(prevProducts));
          } catch {}
          const nextOverrides = { ...mallOverridesRef.current };
          for (const key of entryKeys) {
            if (nextOverrides[key] === flushingEntries[key]) {
              delete nextOverrides[key];
            }
          }
          mallOverridesRef.current = nextOverrides;
          setMallOverrides(nextOverrides);
          console.error('Mall exposure update error:', err);
          alert('몰 노출 상태 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
        }
      }
    });
  }

  useEffect(() => {
    return () => {
      mallPersisterRef.current?.flush();
    };
  }, []);

  const getEffectiveShowInMall = useCallback((product) => {
    const key = String(product?.id ?? '');
    return Object.prototype.hasOwnProperty.call(mallOverrides, key)
      ? Boolean(mallOverrides[key])
      : product?.showInMall !== false;
  }, [mallOverrides]);

  const handleCloseModal = useCallback(() => {
    mallPersisterRef.current?.flush();
    if (typeof onClose === 'function') onClose();
  }, [onClose]);

  const [colWidths, setColWidths] = useState({
    photo: 80,
    categoryLarge: 100,
    categoryMedium: 100,
    categorySmall: 100,
    name: 200,
    spec: 100,
    innerQty: 90,
    showInMall: 100,
    optimalStock: 100,
    initialStock: 100,
    salesPrice: 140,
    purchasePrice: 120,
    barcode: 150,
    memo: 200,
    management: 100
  });

  const resizingCol = useRef(null);
  const resizeStartX = useRef(0);
  const resizeStartW = useRef(0);
  const MIN_COL_W = 40;

  const onResizeMouseDown = useCallback((e, colKey) => {
    e.preventDefault();
    resizingCol.current = colKey;
    resizeStartX.current = e.clientX;
    resizeStartW.current = colWidths[colKey] || 100;

    const onMove = (mv) => {
      const delta = mv.clientX - resizeStartX.current;
      const newW = Math.max(MIN_COL_W, resizeStartW.current + delta);
      setColWidths(prev => ({ ...prev, [resizingCol.current]: newW }));
    };

    const onUp = () => {
      resizingCol.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [colWidths]);
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isAutoClassifyOpen, setIsAutoClassifyOpen] = useState(false);
  const [classifyNotice, setClassifyNotice] = useState(null);
  const [editingProduct, setEditingProduct] = useState(null);
  const [selectedLargeId, setSelectedLargeId] = useState('전체');
  const [selectedMediumId, setSelectedMediumId] = useState('전체');
  const [selectedSmallId, setSelectedSmallId] = useState('전체');
  const [searchTerm, setSearchTerm] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 50;
  const [editedStocks, setEditedStocks] = useState({});

  const handleSearch = () => {
    setHasSearched(true);
    setCurrentPage(1);
  };

  // Reset pagination to page 1 on filter/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedLargeId, selectedMediumId, selectedSmallId]);
  
  const [visibleColumns, setVisibleColumns] = useState(() => {
    const saved = localStorage.getItem('product_mgmt_columns');
    if (saved) {
      const parsed = JSON.parse(saved);
      // Merge: keep saved preferences but ensure new default keys are included
      return { ...DEFAULT_COLUMNS, ...parsed };
    }
    return DEFAULT_COLUMNS;
  });

  useEffect(() => {
    localStorage.setItem('product_mgmt_columns', JSON.stringify(visibleColumns));
  }, [visibleColumns]);
  
  

  const toggleColumn = (col) => {
    setVisibleColumns(prev => ({ ...prev, [col]: !prev[col] }));
  };

  const hasWritePermission = () =>
    hasProductWritePermission(currentUser, currentUser?.companyId, canWriteBundle, 'products');

  const handleInlineUpdate = async (id, field, value) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    if (field === 'showInMall') {
      const nextOverrides = {
        ...mallOverridesRef.current,
        [String(id)]: Boolean(value)
      };
      mallOverridesRef.current = nextOverrides;
      setMallOverrides(nextOverrides);
      mallPersisterRef.current?.schedule({ type: 'single', id: String(id) });
      return;
    }
    try {
      const product = (products || []).find(p => String(p.id) === String(id));
      if (!product) return;

      const companyId = currentUser?.companyId;
      const updatedProduct = withoutSecrets({ ...product, [field]: value, companyId, updatedAt: new Date().toISOString() });
      const nextProducts = (products || []).map(p => String(p.id) === String(id) ? updatedProduct : p);
      await persistProductsCollection({
        companyId,
        nextProducts,
        setProducts,
        currentUser,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      });
    } catch (err) {
      console.error('Product inline update error:', err);
      alert('품목 정보 수정 중 오류가 발생했습니다: ' + (err?.message || ''));
    }
  };

  const handleStockChange = (productId, field, value) => {
    const cleanValue = value.replace(/[^0-9]/g, '');
    const numValue = Math.max(0, parseInt(cleanValue, 10) || 0);
    setEditedStocks(prev => ({
      ...prev,
      [productId]: {
        ...prev[productId],
        [field]: numValue
      }
    }));
  };

  const handleSaveEditedStocks = async () => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    if (Object.keys(editedStocks).length === 0) {
      alert('변경 사항이 없습니다.');
      return;
    }
    
    try {
      const companyId = currentUser?.companyId;
      const updatedMap = new Map();
      const nowIso = new Date().toISOString();

      Object.entries(editedStocks).forEach(([id, changes]) => {
        const product = (products || []).find(p => String(p.id) === String(id));
        if (!product) return;

        const updatedProduct = withoutSecrets({
          ...product,
          ...changes,
          companyId,
          updatedAt: nowIso
        });
        updatedMap.set(String(id), updatedProduct);
      });

      const nextProducts = (products || []).map(p => updatedMap.get(String(p.id)) || p);
      const persistRes = await persistProductsCollection({
        companyId,
        nextProducts,
        setProducts,
        currentUser,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      });
      setEditedStocks({});
      if (!persistRes.syncedRemotely) {
        alert('재고 수량이 현재 화면에는 반영되었으나 서버 동기화에 실패했습니다: ' + (persistRes.syncError?.message || '연결을 확인해 주세요.'));
      } else {
        alert('재고 수량 변경사항이 성공적으로 저장되었습니다.');
      }
    } catch (err) {
      console.error('Error saving edited stocks:', err);
      alert('재고 수량 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
    }
  };

  const handleAddProduct = () => {
    setEditingProduct(null);
    setIsRegistrationOpen(true);
  };

  const handleEditProduct = (product) => {
    mallPersisterRef.current?.flush();
    setEditingProduct({
      ...product,
      showInMall: getEffectiveShowInMall(product)
    });
    setIsRegistrationOpen(true);
  };

  const handleSaveProduct = async (productData, forceNew = false) => {
    if (isSavingProductRef.current) return;
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    isSavingProductRef.current = true;
    try {
      const companyId = currentUser?.companyId;
      const actorName = currentUser?.name || currentUser?.userId || '담당자';
      const { finalData, isCreatingNew, nameChanged, previousName, newName } = buildSanitizedProductSavePayload(
        companyId,
        editingProduct,
        productData,
        forceNew,
        withoutSecrets,
        actorName
      );
      const nextProducts = upsertProductInList(
        companyId,
        products,
        finalData,
        isCreatingNew,
        filterBundleListForCompany,
        withoutSecrets
      );
      const persistRes = await persistProductsCollection({
        companyId,
        nextProducts,
        setProducts,
        currentUser,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      });
      if (!persistRes.syncedRemotely) {
        alert('현재 화면에는 반영되었으나 서버 동기화에 실패했습니다: ' + (persistRes.syncError?.message || '네트워크 또는 권한을 확인해 주세요.'));
      } else {
        alert(isCreatingNew ? '신규 품목이 등록되었습니다.' : (nameChanged ? '품목 정보가 수정되었습니다. (기존 발행 전표·주문서의 스냅샷 품목명은 유지됩니다.)' : '품목 정보가 수정되었습니다.'));
      }
      if (nameChanged && typeof onProductNameChanged === 'function') {
        await onProductNameChanged({
          productId: finalData.id,
          previousName,
          newName,
          newSpec: finalData.spec
        });
      }
      setEditingProduct(null);
      setIsRegistrationOpen(false);
    } catch (err) {
      console.error('Product save error:', err);
      alert('품목 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
    } finally {
      isSavingProductRef.current = false;
    }
  };

  const handleDeleteProduct = async (id) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    if (!window.confirm('정말 삭제하시겠습니까?')) return;
    try {
      const companyId = currentUser?.companyId;
      const nextProducts = (products || []).filter(p => String(p.id) !== String(id));
      const persistRes = await persistProductsCollection({
        companyId,
        nextProducts,
        setProducts,
        currentUser,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      });
      if (!persistRes.syncedRemotely) {
        alert('현재 목록에서는 삭제되었으나 서버 동기화에 실패했습니다: ' + (persistRes.syncError?.message || '연결을 확인해 주세요.'));
      }
    } catch (err) {
      console.error('Product delete error:', err);
      alert('품목 삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
    }
  };

  const handleExcelExport = () => {
    const dataToExport = products.map(p => ({
      '카테고리': p.category,
      '상품명': p.name,
      '줄임말': p.abbreviation,
      '규격': p.spec,
      '내품수량': p.innerQty,
      '몰노출': getEffectiveShowInMall(p) ? 'Y' : 'N',
      '적정재고': p.optimalStock,
      '기초재고': p.initialStock || 0,
      '매출가': p.salesPrice,
      '매입가': p.purchasePrice,
      '낱개바코드': p.singleBarcode,
      '박스바코드': p.boxBarcode,
      '매출가(낱개)': p.salesPriceSingle || p.salesPrice || 0,
      '매출가(박스)': p.salesPriceBox || 0
    }));
    exportToExcel(dataToExport, '품목리스트');
  };

  // Precompute allowed descendant category names to avoid O(N * M) tree traversal in the filter loop
  const allowedCategoryNames = useMemo(() => {
    let activeCatId = null;
    if (selectedSmallId !== '전체') {
      activeCatId = selectedSmallId;
    } else if (selectedMediumId !== '전체') {
      activeCatId = selectedMediumId;
    } else if (selectedLargeId !== '전체') {
      activeCatId = selectedLargeId;
    }
    
    if (!activeCatId) return null;
    
    const allowedNames = new Set();
    const visited = new Set();
    
    const getDescendants = (parentId) => {
      const parentIdStr = String(parentId);
      if (visited.has(parentIdStr)) return;
      visited.add(parentIdStr);
      
      categories.forEach(c => {
        if (c.parentId && String(c.parentId) === parentIdStr) {
          allowedNames.add(c.name.trim().toLowerCase());
          getDescendants(c.id);
        }
      });
    };
    
    const activeCat = categories.find(c => String(c.id) === String(activeCatId));
    if (activeCat) {
      allowedNames.add(activeCat.name.trim().toLowerCase());
      getDescendants(activeCat.id);
      return allowedNames;
    }
    return null;
  }, [selectedLargeId, selectedMediumId, selectedSmallId, categories]);

  // Memoize filtered products list
  const filteredProducts = useMemo(() => {
    if (!hasSearched) return [];
    const term = searchTerm.trim().toLowerCase();
    
    return products.filter(p => {
      const matchesSearch = !term ||
        p.name.toLowerCase().includes(term) ||
        (p.abbreviation && p.abbreviation.toLowerCase().includes(term)) ||
        (p.categoryLarge && p.categoryLarge.toLowerCase().includes(term)) ||
        (p.categoryMedium && p.categoryMedium.toLowerCase().includes(term)) ||
        (p.categorySmall && p.categorySmall.toLowerCase().includes(term)) ||
        (p.singleBarcode && p.singleBarcode.toLowerCase().includes(term)) ||
        (p.boxBarcode && p.boxBarcode.toLowerCase().includes(term));
      
      if (!matchesSearch) return false;
      
      if (allowedCategoryNames) {
        const pLarge = (p.categoryLarge || '').trim().toLowerCase();
        const pMedium = (p.categoryMedium || '').trim().toLowerCase();
        const pSmall = (p.categorySmall || '').trim().toLowerCase();
        const pCat = (p.category || '').trim().toLowerCase();
        
        const hasMatchingPathPart = pCat.split('>').some(part => allowedCategoryNames.has(part.trim().toLowerCase()));
        
        return allowedCategoryNames.has(pLarge) || 
               allowedCategoryNames.has(pMedium) || 
               allowedCategoryNames.has(pSmall) || 
               allowedCategoryNames.has(pCat) || 
               hasMatchingPathPart;
      }
      
      return true;
    });
  }, [products, searchTerm, allowedCategoryNames, hasSearched]);

  // Slice to paginate products for 60fps DOM rendering performance
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredProducts.slice(start, start + itemsPerPage);
  }, [filteredProducts, currentPage, itemsPerPage]);

  const totalItems = filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

  // Determine pagination buttons
  const pageNumbers = useMemo(() => {
    const maxPageButtons = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxPageButtons / 2));
    let endPage = Math.min(totalPages, startPage + maxPageButtons - 1);
    
    if (endPage - startPage + 1 < maxPageButtons) {
      startPage = Math.max(1, endPage - maxPageButtons + 1);
    }
    
    const pages = [];
    for (let i = startPage; i <= endPage; i++) {
      pages.push(i);
    }
    return pages;
  }, [currentPage, totalPages]);

  const allInMallChecked = filteredProducts.length > 0 && filteredProducts.every(p => getEffectiveShowInMall(p));

  const handleToggleAllMallExposure = (checked) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    const nextVal = Boolean(checked);
    const nextOverrides = { ...mallOverridesRef.current };
    filteredProducts.forEach((p) => {
      nextOverrides[String(p.id)] = nextVal;
    });
    mallOverridesRef.current = nextOverrides;
    setMallOverrides(nextOverrides);
    mallPersisterRef.current?.schedule({ type: 'bulk', count: filteredProducts.length });
  };

  const handleApplyAutoClassify = async (proposals) => {
    if (!hasWritePermission()) {
      setClassifyNotice({ type: 'error', text: '마스터 데이터의 수정/삭제 권한이 없습니다.' });
      return;
    }
    try {
      const companyId = currentUser?.companyId;
      const { nextProducts, updatedCount } = applyCategoryProposals({
        products,
        proposals,
        companyId
      });
      if (updatedCount === 0) {
        setIsAutoClassifyOpen(false);
        return;
      }
      const persistRes = await persistProductsCollection({
        companyId,
        nextProducts,
        setProducts,
        currentUser,
        saveBundleFn: saveBundle,
        setLocalBundleFn: setLocalBundle,
        canWriteBundleFn: canWriteBundle,
        prepareSessionScopeFn: prepareSessionScope,
        filterFn: filterBundleListForCompany,
        sanitizer: withoutSecrets
      });
      setIsAutoClassifyOpen(false);
      setHasSearched(true);
      setClassifyNotice(
        persistRes.syncedRemotely
          ? { type: 'success', text: `총 ${updatedCount}개 품목의 카테고리 분류가 저장되었습니다.` }
          : { type: 'error', text: `화면에 ${updatedCount}건 반영되었으나 서버 동기화에 실패했습니다.` }
      );
    } catch (err) {
      console.error('Mobile auto classify save error:', err);
      setClassifyNotice({ type: 'error', text: `카테고리 일괄 저장 오류: ${err?.message || ''}` });
    }
  };

  return (
    <>
      <WindowModal title="품목 등록/관리" onClose={handleCloseModal} width="1100px" contentPadding="0" noScroll>
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1, minHeight: 0 }}>
          {/* Header & Filters Section */}
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #e2e8f0', backgroundColor: '#fff', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {classifyNotice && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  padding: '6px 10px',
                  borderRadius: '8px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  backgroundColor: classifyNotice.type === 'error' ? '#fef2f2' : '#ecfdf5',
                  border: `1px solid ${classifyNotice.type === 'error' ? '#fecaca' : '#a7f3d0'}`,
                  color: classifyNotice.type === 'error' ? '#b91c1c' : '#047857'
                }}
              >
                <span>{classifyNotice.text}</span>
                <button type="button" onClick={() => setClassifyNotice(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex' }}>
                  <X size={14} />
                </button>
              </div>
            )}
            {/* Top Bar: Title & Main Action */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <div style={{ width: '32px', height: '32px', borderRadius: '8px', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Package color="#3b82f6" size={18} strokeWidth={2.5} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#1e293b', margin: 0, lineHeight: 1.2, whiteSpace: 'nowrap' }}>
                      품목 등록/관리
                    </h2>
                    <HelpTooltip
                      title="품목 등록 및 재고 관리"
                      text="상품 정보·단가를 등록하고 대/중/소분류 및 검색으로 빠르게 조회·수정합니다."
                      size={14}
                    />
                  </div>
                  <p style={{ fontSize: '0.72rem', color: '#64748b', margin: 0 }}>
                    총 <strong style={{ color: '#3b82f6' }}>{filteredProducts.length}</strong>개 품목
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '6px' }}>
                {Object.keys(editedStocks).length > 0 && (
                  <button 
                    onClick={handleSaveEditedStocks}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '4px',
                      padding: '6px 10px', borderRadius: '6px', border: 'none',
                      backgroundColor: '#10b981', color: 'white', fontSize: '0.75rem',
                      fontWeight: 700, cursor: 'pointer'
                    }}
                  >
                    <Save size={13} /> 저장
                  </button>
                )}
                <button 
                  onClick={handleAddProduct}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '4px',
                    padding: '6px 12px', borderRadius: '8px', border: 'none',
                    backgroundColor: '#3b82f6', color: 'white', fontSize: '0.78rem',
                    fontWeight: 700, cursor: 'pointer', boxShadow: '0 2px 4px rgba(59, 130, 246, 0.25)'
                  }}
                >
                  <Plus size={14} strokeWidth={2.5} /> 품목 추가
                </button>
              </div>
            </div>

            {/* Category Filters (2x2 Grid on Mobile) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: '#f8fafc', padding: '4px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', whiteSpace: 'nowrap' }}>대분류</span>
                <select
                  value={selectedLargeId}
                  onChange={(e) => {
                    setSelectedLargeId(e.target.value);
                    setSelectedMediumId('전체');
                    setSelectedSmallId('전체');
                    setHasSearched(true);
                  }}
                  style={{ width: '100%', border: 'none', background: 'transparent', fontSize: '0.75rem', fontWeight: 600, color: '#1e293b', outline: 'none', cursor: 'pointer' }}
                >
                  <option value="전체">전체</option>
                  {categories.filter(c => String(c.level) === '1' || !c.parentId).sort((a,b) => (a.order||0) - (b.order||0)).map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: selectedLargeId === '전체' ? '#f1f5f9' : '#f8fafc', padding: '4px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: selectedLargeId === '전체' ? '#94a3b8' : '#64748b', whiteSpace: 'nowrap' }}>중분류</span>
                <select
                  disabled={selectedLargeId === '전체'}
                  value={selectedMediumId}
                  onChange={(e) => {
                    setSelectedMediumId(e.target.value);
                    setSelectedSmallId('전체');
                    setHasSearched(true);
                  }}
                  style={{ width: '100%', border: 'none', background: 'transparent', fontSize: '0.75rem', fontWeight: 600, color: selectedLargeId === '전체' ? '#94a3b8' : '#1e293b', outline: 'none', cursor: selectedLargeId === '전체' ? 'not-allowed' : 'pointer' }}
                >
                  <option value="전체">전체</option>
                  {categories.filter(c => String(c.level) === '2' && String(c.parentId) === String(selectedLargeId)).sort((a,b) => (a.order||0) - (b.order||0)).map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: selectedMediumId === '전체' ? '#f1f5f9' : '#f8fafc', padding: '4px 8px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: selectedMediumId === '전체' ? '#94a3b8' : '#64748b', whiteSpace: 'nowrap' }}>소분류</span>
                <select
                  disabled={selectedMediumId === '전체'}
                  value={selectedSmallId}
                  onChange={(e) => {
                    setSelectedSmallId(e.target.value);
                    setHasSearched(true);
                  }}
                  style={{ width: '100%', border: 'none', background: 'transparent', fontSize: '0.75rem', fontWeight: 600, color: selectedMediumId === '전체' ? '#94a3b8' : '#1e293b', outline: 'none', cursor: selectedMediumId === '전체' ? 'not-allowed' : 'pointer' }}
                >
                  <option value="전체">전체</option>
                  {categories.filter(c => String(c.level) === '3' && String(c.parentId) === String(selectedMediumId)).sort((a,b) => (a.order||0) - (b.order||0)).map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>

              <button 
                onClick={() => setIsCategoryModalOpen(true)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '4px',
                  padding: '4px 8px', borderRadius: '6px', border: '1px solid #bfdbfe',
                  backgroundColor: '#eff6ff', color: '#2563eb', fontSize: '0.75rem',
                  fontWeight: 700, cursor: 'pointer'
                }}
              >
                <Plus size={13} strokeWidth={2.5} /> 카테고리 관리
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!hasWritePermission()) {
                    setClassifyNotice({ type: 'error', text: '마스터 데이터의 수정/삭제 권한이 없습니다.' });
                    return;
                  }
                  setIsAutoClassifyOpen(true);
                }}
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
                  padding: '6px 10px', borderRadius: '6px', border: '1px solid #a5b4fc',
                  backgroundColor: '#eef2ff', color: '#4338ca', fontSize: '0.76rem',
                  fontWeight: 700, cursor: 'pointer'
                }}
              >
                <Sparkles size={13} /> 카테고리 자동분류
              </button>
            </div>

            {/* Search Bar */}
            <div style={{ display: 'flex', gap: '6px', width: '100%' }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input 
                  type="text" 
                  placeholder="상품명, 카테고리, 바코드 검색..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearch();
                  }}
                  style={{
                    width: '100%', padding: '8px 12px 8px 34px',
                    borderRadius: '8px', border: '1px solid #cbd5e1',
                    fontSize: '0.82rem', outline: 'none', boxSizing: 'border-box',
                    backgroundColor: '#f8fafc'
                  }}
                />
                {searchTerm && (
                  <button 
                    onClick={() => setSearchTerm('')}
                    style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '2px' }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button 
                onClick={handleSearch}
                style={{
                  display: 'flex', alignItems: 'center', gap: '4px',
                  padding: '0 14px', borderRadius: '8px', border: 'none',
                  backgroundColor: '#3b82f6', color: 'white', fontSize: '0.8rem',
                  fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
                  boxShadow: '0 2px 4px rgba(59, 130, 246, 0.25)'
                }}
              >
                <Search size={14} strokeWidth={2.5} /> 검색
              </button>
            </div>

            {/* Utility Bar: Print, Excel, Settings */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button 
                  onClick={() => window.print()}
                  style={{ padding: '4px 8px', fontSize: '0.72rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#475569', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
                >
                  <Printer size={12} /> 인쇄
                </button>
              </div>

              <button 
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                style={{ padding: '4px 8px', fontSize: '0.72rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#475569', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer' }}
              >
                <Settings size={12} /> 설정
              </button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 'clamp(8px, 2vw, 24px)', paddingTop: '16px' }}>
            {isMobile ? (
              <div className="product-card-list" style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', padding: '4px' }}>
                {paginatedProducts.map(product => (
                  <div key={product.id} style={{
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    position: 'relative'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ fontWeight: '700', fontSize: '0.95rem', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {product.photos && product.photos.length > 0 ? (
                          <img src={product.photos[0]} alt={product.name} style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '4px' }} />
                        ) : product.photo ? (
                          <img src={product.photo} alt={product.name} style={{ width: '32px', height: '32px', objectFit: 'cover', borderRadius: '4px' }} />
                        ) : (
                          <Package size={24} color="#cbd5e1" />
                        )}
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                            <span>{product.name}</span>
                            {Array.isArray(product.nameHistory) && product.nameHistory.length > 0 && (
                              <span
                                title={product.nameHistory.map((h) => `${h.previousName} → ${h.newName} (${String(h.changedAt || '').slice(0, 10)})`).join('\n')}
                                style={{ fontSize: '0.64rem', fontWeight: 700, color: '#1d4ed8', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '0 5px', borderRadius: '999px', whiteSpace: 'nowrap' }}
                              >
                                명칭이력 {product.nameHistory.length}
                              </span>
                            )}
                          </div>
                          {product.abbreviation && <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{product.abbreviation}</span>}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button className="icon-btn" onClick={() => handleEditProduct(product)} style={{ padding: '4px' }}><Edit2 size={16} /></button>
                        <button className="icon-btn" onClick={() => handleDeleteProduct(product.id)} style={{ padding: '4px' }}><Trash2 size={16} /></button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '0.8rem', color: '#475569' }}>
                      <div>
                        <span style={{ color: '#94a3b8', marginRight: '6px' }}>분류:</span>
                        <span className="prod-badge" style={{ backgroundColor: '#f1f5f9', color: '#475569', padding: '2px 6px', borderRadius: '4px', marginRight: '4px', fontSize: '0.7rem' }}>{product.categoryLarge || '-'}</span>
                        <span className="prod-badge" style={{ backgroundColor: '#eff6ff', color: '#3b82f6', padding: '2px 6px', borderRadius: '4px', marginRight: '4px', fontSize: '0.7rem' }}>{product.categoryMedium || '-'}</span>
                        <span className="prod-badge" style={{ backgroundColor: '#f5f3ff', color: '#8b5cf6', padding: '2px 6px', borderRadius: '4px', fontSize: '0.7rem' }}>{product.categorySmall || '-'}</span>
                      </div>
                      <div><span style={{ color: '#94a3b8', marginRight: '6px' }}>규격:</span>{product.spec || '-'} (내품: {product.innerQty || '-'})</div>
                      <div>
                        <span style={{ color: '#94a3b8', marginRight: '6px' }}>매출가:</span>
                        {product.isBoxOnly ? (
                          <span>{(product.salesPriceBox || 0).toLocaleString()}원(박스)</span>
                        ) : (
                          <span>{(product.salesPriceSingle || product.salesPrice || 0).toLocaleString()}원 / {(product.salesPriceBox || 0).toLocaleString()}원(박스)</span>
                        )}
                      </div>
                      <div><span style={{ color: '#94a3b8', marginRight: '6px' }}>매입가:</span>{product.purchasePrice?.toLocaleString()}원</div>
                    </div>
                  </div>
                ))}
                {filteredProducts.length === 0 && (
                  <div style={{
                    textAlign: 'center', padding: '40px 16px', color: '#94a3b8',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px',
                    backgroundColor: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1',
                    margin: '12px 0'
                  }}>
                    <div style={{
                      width: '44px', height: '44px', borderRadius: '50%',
                      backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center',
                      justifyContent: 'center', marginBottom: '2px'
                    }}>
                      <Search size={22} color="#3b82f6" strokeWidth={2} />
                    </div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#475569' }}>
                      {!hasSearched ? '검색어를 입력하거나 검색 버튼을 눌러주세요' : (searchTerm ? `'${searchTerm}' 검색 결과가 없습니다.` : '조회된 품목이 없습니다.')}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#94a3b8', lineHeight: 1.4 }}>
                      {!hasSearched ? (
                        <button
                          onClick={() => { setHasSearched(true); setCurrentPage(1); }}
                          style={{
                            marginTop: '6px',
                            padding: '6px 14px',
                            backgroundColor: '#3b82f6',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '6px',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          전체 품목 조회하기
                        </button>
                      ) : (
                        '상단의 \'+ 품목 추가\' 버튼으로 새로운 상품을 등록하고 관리하세요.'
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="product-table-container">
                <table className="product-table" style={{ tableLayout: 'fixed', width: '100%' }}>
                  <thead>
                    <tr>
                      {[
                        { key: 'photo', label: '사진', visible: visibleColumns.photo, align: 'center' },
                        { key: 'categoryLarge', label: '대분류', visible: visibleColumns.categoryLarge, align: 'left' },
                        { key: 'categoryMedium', label: '중분류', visible: visibleColumns.categoryMedium, align: 'left' },
                        { key: 'categorySmall', label: '소분류', visible: visibleColumns.categorySmall, align: 'left' },
                        { key: 'name', label: '상품명', visible: visibleColumns.name, align: 'left' },
                        { key: 'spec', label: '규격', visible: visibleColumns.spec, align: 'left' },
                        { key: 'innerQty', label: '내품수량', visible: visibleColumns.innerQty, align: 'center' },
                        { 
                          key: 'showInMall', 
                          label: (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                              <span style={{ fontSize: '0.72rem', color: '#64748b' }}>몰 노출</span>
                              <input 
                                type="checkbox" 
                                checked={allInMallChecked}
                                onChange={(e) => handleToggleAllMallExposure(e.target.checked)}
                                style={{ width: '15px', height: '15px', cursor: 'pointer' }}
                                onClick={e => e.stopPropagation()}
                                title="전체 선택/해제"
                              />
                            </div>
                          ),
                          visible: visibleColumns.showInMall, 
                          align: 'center' 
                        },
                        { key: 'optimalStock', label: '적정재고', visible: visibleColumns.optimalStock, align: 'center' },
                        { key: 'initialStock', label: '기초재고', visible: visibleColumns.initialStock, align: 'center' },
                        { key: 'salesPrice', label: '매출가(낱/박)', visible: visibleColumns.salesPrice, align: 'right' },
                        { key: 'purchasePrice', label: '매입가', visible: visibleColumns.purchasePrice, align: 'right' },
                        { key: 'barcode', label: '바코드', visible: visibleColumns.barcode, align: 'left' },
                        { key: 'memo', label: '상품 설명', visible: visibleColumns.memo, align: 'left' },
                      ].filter(col => col.visible).map(col => (
                        <th 
                          key={col.key} 
                          style={{ 
                            width: (colWidths[col.key] || 100) + 'px', 
                            position: 'relative', 
                            userSelect: 'none',
                            textAlign: col.align === 'center' ? 'center' : col.align === 'right' ? 'right' : 'left'
                          }}
                        >
                          {col.label}
                          <span
                            onMouseDown={(e) => onResizeMouseDown(e, col.key)}
                            style={{
                              position: 'absolute', right: 0, top: 0, bottom: 0,
                              width: '6px', cursor: 'col-resize',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              zIndex: 2,
                            }}
                            title={`${typeof col.label === 'string' ? col.label : '몰 노출'} 너비 조절`}
                          >
                            <span style={{
                              display: 'block', width: '0px', height: '100%',
                              borderLeft: '1px dotted #cbd5e1',
                            }} />
                          </span>
                        </th>
                      ))}
                      <th style={{ width: colWidths.management + 'px', position: 'relative', userSelect: 'none', textAlign: 'center' }}>
                        관리
                        <span
                          onMouseDown={(e) => onResizeMouseDown(e, 'management')}
                          style={{
                            position: 'absolute', right: 0, top: 0, bottom: 0,
                            width: '6px', cursor: 'col-resize',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            zIndex: 2,
                          }}
                          title="관리 너비 조절"
                        >
                          <span style={{
                            display: 'block', width: '0px', height: '100%',
                            borderLeft: '1px dotted #cbd5e1',
                          }} />
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedProducts.map(product => {
                      const getCellStyle = (colKey, extra = {}) => {
                        const w = (colWidths[colKey] || 100) + 'px';
                        return {
                          width: w,
                          maxWidth: w,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          verticalAlign: 'middle',
                          ...extra
                        };
                      };

                      return (
                        <tr key={product.id}>
                          {visibleColumns.photo && (
                            <td style={getCellStyle('photo', { textAlign: 'center' })}>
                              <div className="prod-photo-cell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                                {product.photos && product.photos.length > 0 ? (
                                  <img src={product.photos[0]} alt={product.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'cover', borderRadius: '4px' }} />
                                ) : product.photo ? (
                                  <img src={product.photo} alt={product.name} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'cover', borderRadius: '4px' }} />
                                ) : (
                                  <Package size={20} color="#cbd5e1" />
                                )}
                              </div>
                            </td>
                          )}
                          {visibleColumns.categoryLarge && (
                            <td style={getCellStyle('categoryLarge')}><span className="prod-badge" style={{ backgroundColor: '#f1f5f9', color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', maxWidth: '100%' }}>{product.categoryLarge || '-'}</span></td>
                          )}
                          {visibleColumns.categoryMedium && (
                            <td style={getCellStyle('categoryMedium')}><span className="prod-badge" style={{ backgroundColor: '#eff6ff', color: '#3b82f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', maxWidth: '100%' }}>{product.categoryMedium || '-'}</span></td>
                          )}
                          {visibleColumns.categorySmall && (
                            <td style={getCellStyle('categorySmall')}><span className="prod-badge" style={{ backgroundColor: '#f5f3ff', color: '#8b5cf6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block', maxWidth: '100%' }}>{product.categorySmall || '-'}</span></td>
                          )}
                          {visibleColumns.name && (
                            <td style={getCellStyle('name')}>
                              <div className="prod-name-cell" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                                  <span className="main-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{product.name}</span>
                                  {Array.isArray(product.nameHistory) && product.nameHistory.length > 0 && (
                                    <span
                                      title={product.nameHistory.map((h) => `${h.previousName} → ${h.newName} (${String(h.changedAt || '').slice(0, 10)})`).join('\n')}
                                      style={{ fontSize: '0.66rem', fontWeight: 700, color: '#1d4ed8', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', padding: '0 5px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                                    >
                                      명칭이력 {product.nameHistory.length}
                                    </span>
                                  )}
                                </div>
                                {visibleColumns.abbreviation && product.abbreviation && <span className="sub-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block', fontSize: '0.8rem', color: '#64748b' }}>{product.abbreviation}</span>}
                              </div>
                            </td>
                          )}
                          {visibleColumns.spec && <td style={getCellStyle('spec')}>{product.spec || '-'}</td>}
                          {visibleColumns.innerQty && <td style={getCellStyle('innerQty', { textAlign: 'center' })}>{product.innerQty || 1}</td>}
                          {visibleColumns.showInMall && (
                            <td style={getCellStyle('showInMall', { textAlign: 'center' })}>
                              <input 
                                type="checkbox" 
                                checked={getEffectiveShowInMall(product)} 
                                onChange={(e) => handleInlineUpdate(product.id, 'showInMall', e.target.checked)}
                                style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                              />
                            </td>
                          )}
                          {visibleColumns.optimalStock && (
                            <td style={getCellStyle('optimalStock', { textAlign: 'center' })}>
                              <input 
                                type="text" 
                                lang="ko"
                                inputMode="numeric"
                                value={editedStocks[product.id]?.optimalStock !== undefined ? editedStocks[product.id].optimalStock : (product.optimalStock || 0)}
                                onChange={(e) => handleStockChange(product.id, 'optimalStock', e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSaveEditedStocks()}
                                style={{ 
                                  width: '100%', 
                                  textAlign: 'center', 
                                  padding: '4px', 
                                  borderRadius: '4px', 
                                  border: editedStocks[product.id]?.optimalStock !== undefined ? '1px solid #10b981' : '1px solid #e2e8f0', 
                                  backgroundColor: editedStocks[product.id]?.optimalStock !== undefined ? '#f0fdf4' : 'white',
                                  fontSize: '0.85rem' 
                                }}
                              />
                            </td>
                          )}
                          {visibleColumns.initialStock && (
                            <td style={getCellStyle('initialStock', { textAlign: 'center' })}>
                              <input 
                                type="text" 
                                lang="ko"
                                inputMode="numeric"
                                value={editedStocks[product.id]?.initialStock !== undefined ? editedStocks[product.id].initialStock : (product.initialStock || 0)}
                                onChange={(e) => handleStockChange(product.id, 'initialStock', e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSaveEditedStocks()}
                                style={{ 
                                  width: '100%', 
                                  textAlign: 'center', 
                                  padding: '4px', 
                                  borderRadius: '4px', 
                                  border: editedStocks[product.id]?.initialStock !== undefined ? '1px solid #10b981' : '1px solid #e2e8f0', 
                                  backgroundColor: editedStocks[product.id]?.initialStock !== undefined ? '#f0fdf4' : 'white',
                                  fontSize: '0.85rem' 
                                }}
                              />
                            </td>
                          )}
                          {visibleColumns.salesPrice && (
                            <td style={getCellStyle('salesPrice', { textAlign: 'right' })}>
                              {product.isBoxOnly ? (
                                <div style={{ fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(product.salesPriceBox || 0).toLocaleString()}원(박스)</div>
                              ) : (
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  <div style={{ fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(product.salesPriceSingle || product.salesPrice || 0).toLocaleString()}원</div>
                                  <div style={{ fontSize: '0.75rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{(product.salesPriceBox || 0).toLocaleString()}원(박스)</div>
                                </div>
                              )}
                            </td>
                          )}
                          {visibleColumns.purchasePrice && (
                            <td style={getCellStyle('purchasePrice', { textAlign: 'right', color: '#64748b' })}>{product.purchasePrice.toLocaleString()}원</td>
                          )}
                          {visibleColumns.barcode && (
                            <td style={getCellStyle('barcode')}>
                              <div style={{ fontSize: '0.75rem', color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{product.singleBarcode || '-'} (낱개)</div>
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{product.boxBarcode || '-'} (박스)</div>
                              </div>
                            </td>
                          )}
                          {visibleColumns.memo && (
                            <td style={getCellStyle('memo')}>
                              <div style={{ fontSize: '0.8rem', color: '#475569', width: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={product.memo}>
                                {product.memo || '-'}
                              </div>
                            </td>
                          )}
                          <td style={getCellStyle('management', { textAlign: 'center' })}>
                            <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
                              <button className="icon-btn" onClick={() => handleEditProduct(product)}><Edit2 size={16} /></button>
                              <button className="icon-btn" onClick={() => handleDeleteProduct(product.id)}><Trash2 size={16} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan="12" style={{ textAlign: 'center', padding: '60px 0', color: '#64748b' }}>
                        <Search size={48} style={{ opacity: 0.2, marginBottom: '12px', color: '#3b82f6' }} />
                        <p style={{ fontWeight: 600 }}>
                          {!hasSearched ? '검색어를 입력하거나 검색 버튼을 눌러주세요.' : (searchTerm ? `'${searchTerm}'에 해당하는 검색 결과가 없습니다.` : '조회된 품목이 없습니다.')}
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            )}
          </div>
          
          {/* Beautiful Pagination Bar */}
          {totalItems > 0 && (
            <div className="prod-pagination">
              <div className="prod-pagination-info">
                전체 <b>{totalItems}</b>개 품목 중 <b>{Math.min(totalItems, (currentPage - 1) * itemsPerPage + 1)}-{Math.min(totalItems, currentPage * itemsPerPage)}</b> 표시
              </div>
              <div className="prod-pagination-controls">
                <button 
                  className="prod-page-btn" 
                  onClick={() => setCurrentPage(1)} 
                  disabled={currentPage === 1}
                  title="첫 페이지"
                >
                  &lt;&lt;
                </button>
                <button 
                  className="prod-page-btn" 
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} 
                  disabled={currentPage === 1}
                  title="이전 페이지"
                >
                  &lt;
                </button>
                
                {pageNumbers.map(page => (
                  <button 
                    key={page}
                    className={`prod-page-btn ${currentPage === page ? 'active' : ''}`}
                    onClick={() => setCurrentPage(page)}
                  >
                    {page}
                  </button>
                ))}
                
                <button 
                  className="prod-page-btn" 
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} 
                  disabled={currentPage === totalPages}
                  title="다음 페이지"
                >
                  &gt;
                </button>
                <button 
                  className="prod-page-btn" 
                  onClick={() => setCurrentPage(totalPages)} 
                  disabled={currentPage === totalPages}
                  title="마지막 페이지"
                >
                  &gt;&gt;
                </button>
              </div>
              <div style={{ width: '150px', textAlign: 'right', fontWeight: 600 }}>
                페이지당 {itemsPerPage}개씩 보기
              </div>
            </div>
          )}
        </div>
      </WindowModal>

      {isRegistrationOpen && (
        <ProductRegistration 
          onClose={() => setIsRegistrationOpen(false)}
          onSave={handleSaveProduct}
          onOpenCategoryModal={() => setIsCategoryModalOpen(true)}
          categories={categories}
          initialData={editingProduct}
          warehouses={warehouses}
        />
      )}

      {isCategoryModalOpen && (
        <ProductCategoryModal 
          onClose={() => setIsCategoryModalOpen(false)}
          categories={categories}
          setCategories={setCategories}
          currentUser={currentUser}
        />
      )}

      <ProductCategoryAutoClassifyModal
        isOpen={isAutoClassifyOpen}
        onClose={() => setIsAutoClassifyOpen(false)}
        products={products}
        categories={categories}
        onApply={handleApplyAutoClassify}
      />

      {isSettingsOpen && (
        <ProductSettingsModal
          onClose={() => setIsSettingsOpen(false)}
          initialVisibleColumns={visibleColumns}
          onSave={(newCols) => {
            setVisibleColumns(newCols);
            setIsSettingsOpen(false);
          }}
        />
      )}
    </>
  );
};

export default ProductManagement;
