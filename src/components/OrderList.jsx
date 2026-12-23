import React, { useState } from 'react';
import { List, ShoppingCart, Users, Search, Trash2, Edit3, CheckCircle2, FileText, Calendar, Phone, Check, ArrowLeftRight, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import WindowModal from './WindowModal';
import ConfirmDialogModal, { useConfirmDialog } from './common/ConfirmDialogModal';
import { addDays, DateNavButton, formatMonthDay } from '../utils/dateNavigationUtils';
import { playMenuClickSound, playLoadSound, playUnloadSound } from '../utils/audio';
import {
  getMainWarehouseName,
  isMainWarehouseName,
  resolveUserOwnWarehouse,
  resolveActiveSummaryWarehouse,
  getProductWarehouseCurrentStock,
  computeOrderSummaryDiff,
  resolveOrderTargetWarehouse,
  resolveOrderOutWarehouse,
  resolveOrderItemOutWarehouse,
  shouldTransferStockOnLoad,
  isOwnWarehouseSelected,
  applyOrderWarehouseChange,
  applyOrderInWarehouseChange,
  getWarehouseSelectOptions,
  resolveOrderItemCategoryByLevel,
  filterDisplayedOrdersByCategory,
  computeVisibleCategoryTotals,
  isSalesOrderInvoicedOrCompleted,
  allocateUniqueNumericId
} from '../utils/orderWarehouseUtils';

const OrderList = ({ 
  onClose, 
  salesOrders = [], 
  salesInvoices = [],
  selectedDate, 
  staffList = [], 
  warehouses = [],
  products = [], 
  categories = [],
  partners = [],
  onEditOrder, 
  onDeleteOrder, 
  onTransferToInvoice, 
  onAddPartialOrder,
  onUpdateOrder,
  currentUser, 
  inventory = {}, 
  onMoveStock,
  onRevertAutoMoveStock,
  onToggleOrderItemsLoad,
  initialSelectedStaff,
  initialStatusFilter = 'all',
  initialTab = 'list',
  onOpenInventoryMismatch,
  onOpenInventoryTransfer
}) => {
  const isSim = new URLSearchParams(window.location.search).get('mode') === 'sim';
  const isMobileView = true;
  const { confirm: openConfirm, dialogProps: confirmDialogProps } = useConfirmDialog();

  const mainWH = getMainWarehouseName(warehouses);

  // 로그인한 사용자의 배정 창고
  const loggedInWarehouse = React.useMemo(() => {
    return resolveUserOwnWarehouse({ currentUser, staffList, warehouses });
  }, [currentUser, staffList, warehouses]);

  const getProductStockInWarehouse = React.useCallback((productName, whName) => {
    return getProductWarehouseCurrentStock({
      productName,
      warehouseName: whName,
      products,
      inventory,
      warehouses
    });
  }, [inventory, products, warehouses]);

  const getWarehousesForProduct = React.useCallback((productName) => {
    const prod = products.find(p => p.name === productName || p.abbreviation === productName);
    const designated = prod?.warehouse || mainWH || '본사창고';

    const list = (warehouses || []).map(w => {
      const whName = typeof w === 'string' ? w : w.name;
      const stock = getProductStockInWarehouse(productName, whName);
      return {
        name: whName,
        stock,
        isDesignated: whName === designated,
        isVehicle: typeof w === 'object' ? !!w.isVehicle : whName.startsWith('[차량]')
      };
    });

    list.sort((a, b) => {
      const aHasStock = !a.isVehicle && a.stock > 0;
      const bHasStock = !b.isVehicle && b.stock > 0;
      if (aHasStock && !bHasStock) return -1;
      if (!aHasStock && bHasStock) return 1;
      if (aHasStock && bHasStock) {
        if (a.isDesignated && !b.isDesignated) return -1;
        if (!a.isDesignated && b.isDesignated) return 1;
        return (b.stock || 0) - (a.stock || 0);
      }
      if (!a.isVehicle && b.isVehicle) return -1;
      if (a.isVehicle && !b.isVehicle) return 1;
      if (a.isDesignated && !b.isDesignated) return -1;
      if (!a.isDesignated && b.isDesignated) return 1;
      return (b.stock || 0) - (a.stock || 0);
    });

    const withStock = list.filter(w => !w.isVehicle && w.stock > 0);
    const designatedStock = getProductStockInWarehouse(productName, designated);
    const recommended = (designatedStock > 0 || withStock.length === 0) ? designated : withStock[0].name;

    return { allWarehouses: list, warehousesWithStock: withStock, designated, recommended, designatedStock };
  }, [warehouses, getProductStockInWarehouse, products, mainWH]);

  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'super_admin' || currentUser?.userId === 'admin';
  const canSelectOtherStaff = isAdmin || currentUser?.viewOtherWarehouseOrders === true;
  const [selectedStaff, setSelectedStaff] = useState(() => {
    if (initialSelectedStaff && initialSelectedStaff !== 'all') return initialSelectedStaff;
    if (initialTab === 'summary' && currentUser?.name) return currentUser.name;
    if (!canSelectOtherStaff && currentUser?.name) return currentUser.name;
    if (canSelectOtherStaff && initialTab === 'summary' && currentUser?.name) return currentUser.name;
    if (canSelectOtherStaff) return 'all';
    if (currentUser?.name) return currentUser.name;
    return 'all';
  });

  const activeCurrentWarehouse = React.useMemo(() => {
    return resolveActiveSummaryWarehouse({
      selectedStaff,
      currentUser,
      staffList,
      warehouses
    });
  }, [selectedStaff, currentUser, staffList, warehouses]);

  React.useEffect(() => {
    if (initialSelectedStaff) {
      setSelectedStaff(initialSelectedStaff);
    }
  }, [initialSelectedStaff]);

  const [processedItems, setProcessedItems] = useState({}); // { "orderId-itemIdx": true } (in-flight optimistic overlay)
  const pendingLoadSeqRef = React.useRef({}); // { "orderId-itemIdx": number }
  const [stockFeedback, setStockFeedback] = useState({}); // { "orderId-itemIdx": "재고: 123" }
  const stockOverrides = React.useRef({}); // 창고별 품목 재고 연속 클릭 오차 방지용 세션 캐시
  React.useEffect(() => {
    stockOverrides.current = {};
  }, [inventory]);
  const [activeTab, setActiveTab] = useState(initialTab || 'list');
  const [printConfig, setPrintConfig] = useState(null); // { order, copies: 1 }
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'waiting'); // 'all', 'waiting', 'completed'

  React.useEffect(() => {
    if (activeTab === 'summary' && currentUser?.name && selectedStaff === 'all' && (!initialSelectedStaff || initialSelectedStaff === 'all')) {
      setSelectedStaff(currentUser.name);
    }
  }, [activeTab, currentUser, selectedStaff, initialSelectedStaff]);

  React.useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  React.useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);
  
  const [dateStr, setDateStr] = useState(() => {
    const d = selectedDate || new Date();
    if (typeof d === 'string') return d.split('T')[0];
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const summaryDateInputRef = React.useRef(null);
  const openSummaryDatePicker = () => {
    const el = summaryDateInputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {}
    }
    el.focus();
    el.click();
  };

  React.useEffect(() => {
    if (selectedDate) {
      if (typeof selectedDate === 'string') {
        setDateStr(selectedDate.split('T')[0]);
      } else {
        setDateStr(`${selectedDate.getFullYear()}-${String(selectedDate.getMonth() + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`);
      }
    }
  }, [selectedDate]);

  const isOrderCompleted = React.useCallback(
    (o) => isSalesOrderInvoicedOrCompleted(o, salesInvoices),
    [salesInvoices]
  );

  // 각 거래처별 품목 리스트 접기/펼치기 상태 (기본값: false, 즉 모두 펼쳐진 상태)
  const [collapsedOrders, setCollapsedOrders] = useState({});

  const toggleOrderCollapse = (orderId, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setCollapsedOrders(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };

  const getCategoryColor = (category) => {
    if (!category) return '#64748b';
    if (category === '미등록상품') return '#ef4444';
    if (category === '기타') return '#64748b';
    
    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f43f5e', '#84cc16'];
    let hash = 0;
    for (let i = 0; i < category.length; i++) {
      hash = category.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  const getCategoryBadgeStyle = (category) => {
    const cat = String(category || '기타');
    if (cat.includes('생물미끼')) {
      return { bg: 'rgba(16, 185, 129, 0.22)', border: '#10b981', color: '#34d399' };
    }
    if (cat.includes('크릴')) {
      return { bg: 'rgba(239, 68, 68, 0.22)', border: '#ef4444', color: '#f87171' };
    }
    if (cat.includes('파우다') || cat.includes('파우더')) {
      return { bg: 'rgba(245, 158, 11, 0.22)', border: '#f59e0b', color: '#fbbf24' };
    }
    if (cat.includes('미끼')) {
      return { bg: 'rgba(6, 182, 212, 0.22)', border: '#06b6d4', color: '#22d3ee' };
    }
    if (cat.includes('미등록상품')) {
      return { bg: 'rgba(244, 63, 94, 0.25)', border: '#f43f5e', color: '#f43f5e' };
    }
    const colors = [
      { bg: 'rgba(59, 130, 246, 0.22)', border: '#3b82f6', color: '#60a5fa' },
      { bg: 'rgba(168, 85, 247, 0.22)', border: '#a855f7', color: '#c084fc' },
      { bg: 'rgba(236, 72, 153, 0.22)', border: '#ec4899', color: '#f472b6' },
      { bg: 'rgba(20, 184, 166, 0.22)', border: '#14b8a6', color: '#2dd4bf' }
    ];
    let hash = 0;
    for (let i = 0; i < cat.length; i++) hash = cat.charCodeAt(i) + ((hash << 5) - hash);
    return colors[Math.abs(hash) % colors.length];
  };

  const getCategoryBarStyle = (category) => {
    const cat = String(category || '기타');
    if (cat.includes('생물미끼')) {
      return { barBg: '#ecfdf5', border: '#a7f3d0', text: '#065f46', badgeBg: '#10b981', badgeColor: '#ffffff' };
    }
    if (cat.includes('크릴')) {
      return { barBg: '#fef2f2', border: '#fecaca', text: '#991b1b', badgeBg: '#ef4444', badgeColor: '#ffffff' };
    }
    if (cat.includes('파우다') || cat.includes('파우더')) {
      return { barBg: '#fffbeb', border: '#fde68a', text: '#92400e', badgeBg: '#f59e0b', badgeColor: '#ffffff' };
    }
    if (cat.includes('미끼')) {
      return { barBg: '#ecfeff', border: '#a5f3fc', text: '#0e7490', badgeBg: '#06b6d4', badgeColor: '#ffffff' };
    }
    if (cat.includes('미등록상품')) {
      return { barBg: '#fff1f2', border: '#fecdd3', text: '#9f1239', badgeBg: '#f43f5e', badgeColor: '#ffffff' };
    }
    const palettes = [
      { barBg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', badgeBg: '#3b82f6', badgeColor: '#ffffff' },
      { barBg: '#faf5ff', border: '#ddd6fe', text: '#6d28d9', badgeBg: '#8b5cf6', badgeColor: '#ffffff' },
      { barBg: '#fdf2f8', border: '#fbcfe8', text: '#be185d', badgeBg: '#ec4899', badgeColor: '#ffffff' },
      { barBg: '#f0fdfa', border: '#99f6e4', text: '#0f766e', badgeBg: '#14b8a6', badgeColor: '#ffffff' }
    ];
    let hash = 0;
    for (let i = 0; i < cat.length; i++) hash = cat.charCodeAt(i) + ((hash << 5) - hash);
    return palettes[Math.abs(hash) % palettes.length];
  };

  const parseOrderItems = React.useCallback((text, orderOutWh = null) => {
    if (!text) return [];
    const tokens = text.trim().split(/[\s\n]+/);
    const defaultOut = orderOutWh || mainWH;
    return tokens.map((token, idx) => {
      const match = token.match(/^(.+?)(\d+)$/);
      if (match) {
        const nameOrAbbr = match[1];
        const qty = parseInt(match[2], 10);
        const product = (products || []).find(p => p.name === nameOrAbbr || p.abbreviation === nameOrAbbr);
        return {
          id: idx,
          raw: token,
          category: product ? (product.category || '기타') : '미등록상품',
          name: product?.name || nameOrAbbr,
          qty: qty,
          outWarehouse: defaultOut,
          inWarehouse: loggedInWarehouse
        };
      }
      return { id: idx, raw: token, category: '알 수 없음', name: token, qty: 0, outWarehouse: defaultOut, inWarehouse: loggedInWarehouse };
    });
  }, [products, mainWH, loggedInWarehouse]);

  const resolvedPartners = React.useMemo(() => {
    if (Array.isArray(partners) && partners.length > 0) return partners;
    try {
      const companyId = currentUser?.companyId || 'default';
      const saved = localStorage.getItem(`bundle_partners_${companyId}`) || localStorage.getItem(`partners_${companyId}`);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return [];
  }, [partners, currentUser?.companyId]);

  // 거래처 순번(sortOrder / sequence) 기준 정렬 맵 생성
  const partnerSortRankMap = React.useMemo(() => {
    const parseSeq = (s) => {
      const parts = String(s).split('-');
      if (parts.length >= 2) {
        const p0 = parseInt(parts[0], 10);
        const p1 = parseInt(parts[1], 10);
        return [isNaN(p0) ? 999999 : p0, isNaN(p1) ? 999999 : p1];
      }
      const num = parseInt(s, 10);
      return [isNaN(num) ? 999999 : num, 0];
    };

    const sorted = [...(resolvedPartners || [])].sort((a, b) => {
      if (a.hideOrderInfo && !b.hideOrderInfo) return 1;
      if (!a.hideOrderInfo && b.hideOrderInfo) return -1;

      const hasSortA = a.sortOrder !== undefined && a.sortOrder !== null && !isNaN(Number(a.sortOrder));
      const hasSortB = b.sortOrder !== undefined && b.sortOrder !== null && !isNaN(Number(b.sortOrder));
      if (hasSortA && hasSortB && Number(a.sortOrder) !== Number(b.sortOrder)) {
        return Number(a.sortOrder) - Number(b.sortOrder);
      }

      const seqA = String(a.sequence || '');
      const seqB = String(b.sequence || '');
      const isBlankA = !seqA || seqA === '-';
      const isBlankB = !seqB || seqB === '-';
      if (isBlankA && isBlankB) return 0;
      if (isBlankA) return 1;
      if (isBlankB) return -1;

      const [a0, a1] = parseSeq(seqA);
      const [b0, b1] = parseSeq(seqB);
      if (a0 !== b0) return a0 - b0;
      if (a1 !== b1) return a1 - b1;

      return seqA.localeCompare(seqB, undefined, { numeric: true, sensitivity: 'base' });
    });

    const byName = new Map();
    const byId = new Map();
    sorted.forEach((p, idx) => {
      const rank = idx + 1;
      if (p.id !== undefined && p.id !== null) byId.set(String(p.id), rank);
      if (p.name) byName.set(String(p.name).trim(), rank);
    });
    return { byName, byId };
  }, [resolvedPartners]);

  const getOrderPartnerRank = React.useCallback((order) => {
    if (!order) return 999999;
    if (order.partnerId !== undefined && order.partnerId !== null) {
      const r = partnerSortRankMap.byId.get(String(order.partnerId));
      if (r !== undefined) return r;
    }
    if (order.partner) {
      const r = partnerSortRankMap.byName.get(String(order.partner).trim());
      if (r !== undefined) return r;
    }
    return 999999;
  }, [partnerSortRankMap]);

  // [성능 최적화 및 렌더링 폭탄 방지] staffOrders 및 필터링 결과 메모이제이션 (거래처 순번대로 정렬)
  const staffOrders = React.useMemo(() => {
    const staffObj = staffList.find(s => s.name === selectedStaff);
    const targetWarehouse = (selectedStaff === currentUser?.name ? loggedInWarehouse : null) || staffObj?.warehouse;

    return (salesOrders || [])
      .filter(o => {
        const oDate = o.date || o.orderDate;
        const isToday = !dateStr || oDate === dateStr || (typeof oDate === 'string' && oDate.startsWith(dateStr));
        const isStaffUnassigned = !o.manager || o.manager === '알 수 없음' || o.manager === '-' || o.manager === '미지정';
        const matchesStaff = selectedStaff === 'all' || 
          o.manager === selectedStaff || 
          o.creator === selectedStaff || 
          (targetWarehouse && (o.inWarehouse === targetWarehouse || o.warehouse === targetWarehouse)) ||
          isStaffUnassigned;
        return isToday && matchesStaff;
      })
      .sort((a, b) => {
        const rankA = getOrderPartnerRank(a);
        const rankB = getOrderPartnerRank(b);
        if (rankA !== rankB) return rankA - rankB;
        return Number(a.id || 0) - Number(b.id || 0);
      });
  }, [salesOrders, dateStr, selectedStaff, loggedInWarehouse, staffList, currentUser, getOrderPartnerRank]);

  const handleToggleAllOrders = (shouldCollapse) => {
    const next = {};
    staffOrders.forEach(o => {
      next[o.id] = shouldCollapse;
    });
    setCollapsedOrders(next);
  };

  const totalOrderCount = staffOrders.length;
  const completedOrderCount = React.useMemo(() => staffOrders.filter(isOrderCompleted).length, [staffOrders, isOrderCompleted]);
  const waitingOrderCount = React.useMemo(() => staffOrders.filter(o => !isOrderCompleted(o) && o.status !== '취소').length, [staffOrders, isOrderCompleted]);

  const filteredOrders = React.useMemo(() => {
    return staffOrders.filter(o => {
      if (statusFilter === 'waiting') return !isOrderCompleted(o) && o.status !== '취소';
      if (statusFilter === 'completed') return isOrderCompleted(o);
      return true;
    });
  }, [staffOrders, statusFilter, isOrderCompleted]);

  // 카테고리 집계 기준: 'large' (대분류), 'medium' (중분류), 'small' (소분류)
  // 기본값은 소분류('small'), 이후 변경값은 localStorage(v2 키)로 기억
  const [categoryLevel, setCategoryLevel] = useState(() => {
    try {
      return localStorage.getItem('order_list_category_level_v2') || 'small';
    } catch {
      return 'small';
    }
  });
  const [selectedCategory, setSelectedCategory] = useState('all');

  const getItemCategoryByLevel = React.useCallback((item, level = categoryLevel) => {
    return resolveOrderItemCategoryByLevel({ item, products, categories, level });
  }, [products, categories, categoryLevel]);

  const getOrderDisplayItems = React.useCallback((order) => {
    if (!order) return [];
    const isCompleted = isOrderCompleted(order);
    const linkedInvoice = isCompleted
      ? (salesInvoices || []).find(inv =>
          inv && (
            (order.salesInvoiceId && inv.id && String(inv.id) === String(order.salesInvoiceId)) ||
            (order.id && inv.salesOrderId && String(inv.salesOrderId) === String(order.id)) ||
            (order.id && inv.orderId && String(inv.orderId) === String(order.id))
          )
        )
      : null;
    const baseDisplayItems = (order.items && Array.isArray(order.items) && order.items.length > 0)
      ? order.items
      : parseOrderItems(order.itemsText);
    if (isCompleted && linkedInvoice && Array.isArray(linkedInvoice.items) && linkedInvoice.items.length > 0) {
      return linkedInvoice.items.map((invItem, idx) => {
        const prod = (products || []).find(p => p.name === invItem.name || p.abbreviation === invItem.name);
        const prevItem = baseDisplayItems.find(bi => bi && bi.name === invItem.name);
        return {
          ...prevItem,
          id: invItem.id ?? idx,
          name: invItem.name,
          category: prod?.category || prevItem?.category || '기타',
          categoryLarge: prod?.categoryLarge || prevItem?.categoryLarge || '',
          categoryMedium: prod?.categoryMedium || prevItem?.categoryMedium || '',
          categorySmall: prod?.categorySmall || prevItem?.categorySmall || '',
          qty: Number(invItem.qty || 0),
          price: Number(invItem.price || 0),
          outWarehouse: invItem.outWarehouse || prevItem?.outWarehouse || order.outWarehouse || mainWH,
          inWarehouse: invItem.inWarehouse || prevItem?.inWarehouse || linkedInvoice.warehouse || order.inWarehouse,
          loaded: true
        };
      });
    }
    return baseDisplayItems;
  }, [isOrderCompleted, salesInvoices, parseOrderItems, products, mainWH]);

  const availableCategories = React.useMemo(() => {
    const set = new Set();
    filteredOrders.forEach(order => {
      const items = getOrderDisplayItems(order);
      items.forEach(it => {
        const cat = getItemCategoryByLevel(it, categoryLevel);
        if (cat) set.add(cat);
      });
    });
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b, 'ko'));
    return ['all', ...sorted];
  }, [filteredOrders, getOrderDisplayItems, getItemCategoryByLevel, categoryLevel]);

  const effectiveSelectedCategory = (selectedCategory !== 'all' && availableCategories.includes(selectedCategory))
    ? selectedCategory
    : 'all';

  React.useEffect(() => {
    if (selectedCategory !== 'all' && !availableCategories.includes(selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [selectedCategory, availableCategories]);

  // 카테고리 필터가 적용된 실제 표시 주문 목록
  const displayedOrders = React.useMemo(() => {
    return filterDisplayedOrdersByCategory({
      orders: filteredOrders,
      selectedCategory: effectiveSelectedCategory,
      getOrderItems: getOrderDisplayItems,
      getItemCategory: (item) => getItemCategoryByLevel(item, categoryLevel)
    });
  }, [filteredOrders, effectiveSelectedCategory, getOrderDisplayItems, getItemCategoryByLevel, categoryLevel]);

  // 카테고리별 품목 합계 (실제로 거래처별 화면에 표시되는 displayedOrders 기준)
  const categoryTotals = React.useMemo(() => {
    return computeVisibleCategoryTotals({
      displayedOrders,
      getOrderItems: getOrderDisplayItems,
      getItemCategory: (item) => getItemCategoryByLevel(item, categoryLevel),
      isItemLoaded: (order, item, itemIdx) => {
        if (isOrderCompleted(order)) return true;
        const key = `${order.id}-${itemIdx}`;
        return key in processedItems ? Boolean(processedItems[key]) : Boolean(item.loaded);
      }
    });
  }, [displayedOrders, getOrderDisplayItems, getItemCategoryByLevel, categoryLevel, isOrderCompleted, processedItems]);

  const hasTotals = Object.keys(categoryTotals).length > 0;

  const handleOrderWarehouseChange = (order, newWarehouse) => {
    if (isOrderCompleted(order)) return;
    const parsedFallback = parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    const { outWarehouse, items } = applyOrderWarehouseChange(order, newWarehouse, parsedFallback, warehouses);
    if (onUpdateOrder) {
      onUpdateOrder(order.id, { outWarehouse, items });
    }
  };

  const handleWarehouseChange = (order, itemIdx, newWarehouse) => {
    if (isOrderCompleted(order)) {
      alert('이미 납품 완료된 수주입니다.');
      return;
    }
    const currentItems = (order.items && Array.isArray(order.items) && order.items.length > 0)
      ? [...order.items]
      : parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    if (!currentItems[itemIdx]) return;
    const key = `${order.id}-${itemIdx}`;
    const isProcessed = key in processedItems ? Boolean(processedItems[key]) : Boolean(currentItems[itemIdx].loaded);
    if (isProcessed) {
      alert('이미 상차 완료된 품목입니다. 출고창고를 변경하려면 먼저 상차를 취소해주세요.');
      return;
    }
    currentItems[itemIdx] = {
      ...currentItems[itemIdx],
      outWarehouse: newWarehouse
    };
    if (onUpdateOrder) {
      onUpdateOrder(order.id, { items: currentItems });
    }
  };

  const handleOrderInWarehouseChange = (order, newInWarehouse) => {
    if (isOrderCompleted(order)) {
      alert('이미 납품 완료된 수주입니다.');
      return;
    }
    const parsedFallback = parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    const { inWarehouse, items } = applyOrderInWarehouseChange(order, newInWarehouse, parsedFallback, warehouses);
    if (onUpdateOrder) {
      onUpdateOrder(order.id, { inWarehouse, items });
    }
  };

  const handleItemInWarehouseChange = (order, itemIdx, newInWarehouse) => {
    if (isOrderCompleted(order)) {
      alert('이미 납품 완료된 수주입니다.');
      return;
    }
    const currentItems = (order.items && Array.isArray(order.items) && order.items.length > 0)
      ? [...order.items]
      : parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    if (!currentItems[itemIdx]) return;
    const key = `${order.id}-${itemIdx}`;
    const isProcessed = key in processedItems ? Boolean(processedItems[key]) : Boolean(currentItems[itemIdx].loaded);
    if (isProcessed) {
      alert('이미 상차 완료된 품목입니다. 상차창고를 변경하려면 먼저 상차를 취소해주세요.');
      return;
    }
    currentItems[itemIdx] = {
      ...currentItems[itemIdx],
      inWarehouse: newInWarehouse
    };
    if (onUpdateOrder) {
      onUpdateOrder(order.id, { items: currentItems });
    }
  };

  // 품목 합계 창에서 품목 클릭 시 해당 품목 전체 일괄 상차/상차풀기 핸들러
  const handleBatchToggleProduct = (targetCategory, targetItemName) => {
    const matchingItems = [];
    displayedOrders.forEach(order => {
      if (isOrderCompleted(order)) return;
      const items = getOrderDisplayItems(order);

      items.forEach((item, itemIdx) => {
        const itemCat = getItemCategoryByLevel(item, categoryLevel);
        const name = item.name || item.raw;
        if (name === targetItemName && (!targetCategory || itemCat === targetCategory)) {
          const key = `${order.id}-${itemIdx}`;
          const isLoaded = key in processedItems ? Boolean(processedItems[key]) : Boolean(item.loaded);
          matchingItems.push({ order, item, itemIdx, key, isLoaded });
        }
      });
    });

    if (matchingItems.length === 0) return;

    // 전체 상차 여부 확인: 이미 전부 상차되었으면 전체 풀기, 하나라도 미상차면 전체 상차
    const allLoaded = matchingItems.every(m => m.isLoaded);
    const targetLoadState = !allLoaded;

    if (targetLoadState) {
      playLoadSound();
    } else {
      playUnloadSound();
    }

    const newProcessed = { ...processedItems };
    const batchChanges = [];
    const keySeqs = new Map();

    matchingItems.forEach(({ order, item, itemIdx, key, isLoaded }) => {
      if (isLoaded === targetLoadState) return;

      const parsedItems = (order.items && Array.isArray(order.items) && order.items.length > 0)
        ? order.items
        : parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
      const targetItem = parsedItems[itemIdx] || item;

      const outWarehouse = targetLoadState
        ? resolveOrderItemOutWarehouse({ order, item: targetItem, warehouses })
        : (targetItem.outWarehouse || resolveOrderItemOutWarehouse({ order, item: targetItem, warehouses }));
      const inWarehouse = targetLoadState
        ? resolveOrderTargetWarehouse({ order, item: targetItem, currentUser, staffList, warehouses })
        : (targetItem.inWarehouse || resolveOrderTargetWarehouse({ order, item: targetItem, currentUser, staffList, warehouses }));

      newProcessed[key] = targetLoadState;
      const nextSeq = (pendingLoadSeqRef.current[key] || 0) + 1;
      pendingLoadSeqRef.current[key] = nextSeq;
      keySeqs.set(key, nextSeq);

      batchChanges.push({
        orderId: order.id,
        itemIdx,
        targetLoaded: targetLoadState,
        outWarehouse,
        inWarehouse,
        itemName: targetItem.name || item.name,
        qty: Number(targetItem.qty ?? item.qty ?? 0),
        orderDate: order.date,
        parsedItems,
        skipStockTransfer: true
      });
    });

    if (batchChanges.length === 0) return;
    setProcessedItems(newProcessed);

    if (onToggleOrderItemsLoad) {
      Promise.resolve(onToggleOrderItemsLoad(batchChanges)).finally(() => {
        setProcessedItems(prev => {
          const next = { ...prev };
          let mutated = false;
          keySeqs.forEach((seq, k) => {
            if (pendingLoadSeqRef.current[k] === seq && k in next) {
              delete next[k];
              mutated = true;
            }
          });
          return mutated ? next : prev;
        });
      });
      return;
    }

    // Fallback when onToggleOrderItemsLoad is not provided (check-only, no stock movement)
    const orderUpdates = new Map();
    batchChanges.forEach((ch) => {
      let currentItems = orderUpdates.get(ch.orderId);
      if (!currentItems) {
        currentItems = [...ch.parsedItems];
        orderUpdates.set(ch.orderId, currentItems);
      }
      currentItems[ch.itemIdx] = {
        ...currentItems[ch.itemIdx],
        loaded: ch.targetLoaded,
        outWarehouse: ch.outWarehouse,
        inWarehouse: ch.inWarehouse,
        transferredOnLoad: false
      };
    });
    orderUpdates.forEach((updatedItems, orderId) => {
      onUpdateOrder(orderId, { items: updatedItems });
    });
  };



  const handleItemMove = (order, item, itemIdx) => {
    if (isOrderCompleted(order)) return;
    const key = `${order.id}-${itemIdx}`;
    const currentItems = (order.items && Array.isArray(order.items) && order.items.length > 0) ? order.items : parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    const targetItem = currentItems[itemIdx] || item;

    // 로컬 옵티미스틱 상태 우선 판별
    const currentlyLoaded = key in processedItems ? Boolean(processedItems[key]) : Boolean(targetItem?.loaded);
    const isNowLoaded = !currentlyLoaded;

    // 0. 즉시 사운드 분기: 상차 시 playLoadSound(), 상차 풀기 시 playUnloadSound()
    if (isNowLoaded) {
      playLoadSound();
    } else {
      playUnloadSound();
    }

    // 창고 명칭 안전 확보 (취소 시에는 상차 당시 기록된 창고를 우선 복원)
    const outWarehouse = isNowLoaded
      ? resolveOrderItemOutWarehouse({ order, item: targetItem, warehouses })
      : (targetItem?.outWarehouse || resolveOrderItemOutWarehouse({ order, item: targetItem, warehouses }));
    const inWarehouse = isNowLoaded
      ? resolveOrderTargetWarehouse({ order, item: targetItem, currentUser, staffList, warehouses })
      : (targetItem?.inWarehouse || resolveOrderTargetWarehouse({ order, item: targetItem, currentUser, staffList, warehouses }));
    const needsTransfer = shouldTransferStockOnLoad(outWarehouse, inWarehouse, warehouses);
    const wasTransferred = targetItem?.transferredOnLoad !== undefined
      ? Boolean(targetItem.transferredOnLoad)
      : needsTransfer;

    // 1. 로컬 상태 즉시 변경 (0ms 딜레이 없이 UI 색상 및 체크 즉시 전환)
    const nextSeq = (pendingLoadSeqRef.current[key] || 0) + 1;
    pendingLoadSeqRef.current[key] = nextSeq;
    setProcessedItems(prev => ({ ...prev, [key]: isNowLoaded }));

    const prod = products.find(p => p.name === item.name || p.abbreviation === item.name);
    const initialStock = prod?.initialStock || 0;
    const qtyNum = Number(targetItem?.qty ?? item.qty ?? 0);

    const showFeedback = (msg) => {
      setStockFeedback(prev => ({ ...prev, [key]: msg }));
      setTimeout(() => {
        setStockFeedback(prev => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }, 2500);
    };

    if (onToggleOrderItemsLoad) {
      showFeedback(isNowLoaded ? '상차 확인 완료' : '상차 확인 취소');
      Promise.resolve(
        onToggleOrderItemsLoad([{
          orderId: order.id,
          itemIdx,
          targetLoaded: isNowLoaded,
          outWarehouse,
          inWarehouse,
          itemName: targetItem?.name || item.name,
          qty: qtyNum,
          orderDate: order.date,
          parsedItems: currentItems,
          skipStockTransfer: true
        }])
      ).finally(() => {
        setProcessedItems(prev => {
          if (pendingLoadSeqRef.current[key] === nextSeq && key in prev) {
            const next = { ...prev };
            delete next[key];
            return next;
          }
          return prev;
        });
      });
      return;
    }

    // Fallback when onToggleOrderItemsLoad is not provided (check-only, no stock movement)
    const updatedItems = [...currentItems];
    updatedItems[itemIdx] = {
      ...updatedItems[itemIdx],
      loaded: isNowLoaded,
      outWarehouse,
      inWarehouse,
      transferredOnLoad: false
    };
    showFeedback(isNowLoaded ? '상차 확인 완료' : '상차 확인 취소');

    onUpdateOrder(order.id, { items: updatedItems });
  };

  const handleShowStock = (e, order, item, itemIdx) => {
    if (e && e.stopPropagation) e.stopPropagation();
    const key = `${order.id}-${itemIdx}`;
    const outWarehouse = resolveOrderItemOutWarehouse({ order, item, warehouses });
    const stockCacheKey = `${outWarehouse}_${item.name}`;
    const cachedStock = stockOverrides.current[stockCacheKey];
    const prod = products.find(p => p.name === item.name || p.abbreviation === item.name);
    const initialStock = prod?.initialStock || 0;
    const currentStock = cachedStock !== undefined 
      ? cachedStock 
      : (initialStock + (inventory[outWarehouse]?.[item.name] !== undefined ? inventory[outWarehouse][item.name] : (inventory['본사창고']?.[item.name] || 0)));
    setStockFeedback(prev => ({ ...prev, [key]: `재고: ${currentStock.toLocaleString()}개` }));
    setTimeout(() => {
      setStockFeedback(prev => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 2500);
  };

  // 납품 완료 및 전표 화면 즉시 전송 핸들러
  const handleTransferOrderToInvoice = async (order) => {
    playMenuClickSound();
    const isCompleted = isOrderCompleted(order);

    // [납품완료 상태] 수정 불가 및 대기 복귀 차단
    if (isCompleted) {
      return;
    }

    const allItems = (order.items && Array.isArray(order.items) && order.items.length > 0) ? order.items : parseOrderItems(order.itemsText, order.outWarehouse || mainWH);
    const checkedEntries = allItems.map((item, idx) => ({
      item,
      idx,
      isChecked: `${order.id}-${idx}` in processedItems ? Boolean(processedItems[`${order.id}-${idx}`]) : Boolean(item.loaded)
    }));
    const checkedItems = checkedEntries.filter(entry => entry.isChecked).map(entry => entry.item);
    const unloadedItems = checkedEntries.filter(entry => !entry.isChecked).map(entry => entry.item);

    const outWH = resolveOrderOutWarehouse({ order, warehouses });
    const inWH = resolveOrderTargetWarehouse({ order, currentUser, staffList, warehouses });
    const isOwnWhMode = !shouldTransferStockOnLoad(outWH, inWH, warehouses);
    const hadLoadedItems = checkedItems.length > 0;

    // 1. 본인창고 선택 시 상차 없이 바로 본인창고 매출전표로 전송 가능, 타창고 출고 시 상차 품목 필요
    if (!hadLoadedItems && !isOwnWhMode) {
      alert('상차 완료된 품목이 없습니다.\n상차할 품목을 먼저 터치하여 체크한 후 [납품 완료]를 눌러주세요.');
      return;
    }

    const itemsToTransfer = hadLoadedItems ? checkedItems : allItems;
    const checkedOrderItemIndices = hadLoadedItems
      ? checkedEntries.filter(entry => entry.isChecked).map(entry => entry.idx)
      : allItems.map((_, idx) => idx);
    const remainingForOrder = hadLoadedItems ? unloadedItems : [];
    const shouldSkipAutoTransfer = isOwnWhMode || hadLoadedItems;

    const invoiceItems = itemsToTransfer.map((item, idx) => {
      const product = products.find(p => p.name === item.name || p.abbreviation === item.name);
      const price = item.price !== undefined ? item.price : (product?.salesPriceSingle || product?.salesPrice || 0);
      const isTaxFree = product?.taxType === '면세';
      const qtyNum = Number(item.qty || 0);
      const itemTotal = qtyNum * price;
      const itemSupplyValue = isTaxFree ? itemTotal : Math.floor(itemTotal / 1.1);
      const itemTax = isTaxFree ? 0 : itemTotal - itemSupplyValue;
      const itemOutWh = resolveOrderItemOutWarehouse({ order, item, warehouses });
      const itemInWh = resolveOrderTargetWarehouse({ order, item, currentUser, staffList, warehouses });

      return {
        id: Date.now() + idx,
        productId: product?.id,
        name: item.name,
        spec: product?.spec || '',
        qty: qtyNum,
        price: price,
        taxType: product?.taxType || '과세',
        supplyValue: itemSupplyValue,
        tax: itemTax,
        total: itemTotal,
        outWarehouse: !shouldTransferStockOnLoad(itemOutWh, itemInWh, warehouses) ? itemInWh : itemOutWh,
        inWarehouse: itemInWh
      };
    });

    // 주의: 여기서 수주 상태를 바로 '완료'로 변경하지 않습니다!
    // 전표 등록 화면에서 사용자가 [저장] 버튼을 눌러야만 실제 전표가 저장되고 수주도 완료 상태로 전환됩니다.
    // 저장을 안 누르고 창을 닫으면 납품완료가 안 된 것(대기)으로 유지됩니다.

    // 2. 매출 전표 화면으로 상차 품목만 전송 (항상 새 매출전표 ID 발급, 미상차 품목은 remainingOrderItems로 전달)
    if (onTransferToInvoice) {
      const newInvoiceId = allocateUniqueNumericId(salesInvoices, Date.now());
      onTransferToInvoice({
        ...order,
        id: newInvoiceId,
        salesInvoiceId: undefined,
        isCompleted: undefined,
        completedAt: undefined,
        status: undefined,
        orderId: order.id,
        salesOrderId: order.id,
        partner: order.partner,
        date: order.date,
        manager: order.manager || currentUser?.name || '미지정',
        warehouse: inWH,
        outWarehouse: isOwnWhMode ? inWH : outWH,
        inWarehouse: inWH,
        skipAutoTransfer: shouldSkipAutoTransfer,
        autoTransferFrom: shouldSkipAutoTransfer ? null : outWH,
        items: invoiceItems,
        receivedAmount: 0,
        payments: { cash: 0, account: 0, card: 0, bill: 0 },
        discount: 0,
        isFromOrder: true,
        checkedOrderItemIndices,
        remainingOrderItems: remainingForOrder
      });
    }

    // Clear processed states for this order
    setProcessedItems(prev => {
      const next = { ...prev };
      allItems.forEach((_, idx) => delete next[`${order.id}-${idx}`]);
      return next;
    });
  };

  const handleTransferCheckedItems = handleTransferOrderToInvoice;

  const handleCreatePartialOrder = (order) => {
    const allItems = order.items || parseOrderItems(order.itemsText);
    const unloadedItems = allItems.filter((item, idx) => !(`${order.id}-${idx}` in processedItems ? processedItems[`${order.id}-${idx}`] : item.loaded));

    if (unloadedItems.length === 0) {
      alert('모두 상차 처리되어 미상차 품목이 없습니다.');
      return;
    }

    const newItemsText = unloadedItems.map(i => i.raw || (i.name + String(i.qty))).join(' ');
    
    const partialOrder = {
      ...order,
      id: Date.now(),
      itemsText: newItemsText,
      items: undefined
    };

    if (onAddPartialOrder) {
      onAddPartialOrder(partialOrder);
    }
  };

  return (
    <WindowModal 
      title={isMobileView ? (activeTab === 'list' ? '배송순서' : '상차') : '수주 목록 및 현황'} 
      onClose={onClose} 
      width="1150px"
      contentPadding={isMobileView ? "0" : undefined}
      noScroll={isMobileView}
    >
      <div className="mobile-work-page" style={isMobileView ? {
        height: '100%', 
        maxHeight: '100%',
        flex: '1 1 0%',
        minHeight: 0,
        display: 'flex', 
        flexDirection: 'column', 
        overflow: 'hidden', 
        background: '#f8fafc' 
      } : {}}>
        {/* Dynamic Header section */}
        <div className="account-header mobile-work-toolbar" style={isMobileView ? {
          display: 'flex', 
          flexDirection: 'column', 
          gap: '8px', 
          padding: '10px 12px 8px 12px', 
          background: '#ffffff', 
          borderBottom: '1px solid #e2e8f0',
          flexShrink: 0
        } : {}}>
        {!isMobileView && (
          <div className="acc-title-section">
            <h2 className="acc-title">
              <List color="#3b82f6" size={24} />
              수주 목록 및 현황
            </h2>
          </div>
        )}
        
        {/* Mobile View Top Filter Bar */}
        {isMobileView ? (
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', width: '100%' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '2px',
              background: '#f8fafc',
              padding: '5px 8px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1'
            }}>
              <DateNavButton direction="prev" onClick={() => setDateStr(addDays(dateStr, -1))} size={11} style={{ width: '18px', height: '18px', background: '#ffffff', border: '1px solid #cbd5e1', color: '#1e293b' }} />
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '45px', padding: '0 4px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', pointerEvents: 'none', userSelect: 'none' }}>
                  {formatMonthDay(dateStr)}
                </span>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => e.target.value && setDateStr(e.target.value)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    opacity: 0,
                    cursor: 'pointer'
                  }}
                />
              </div>
              <DateNavButton direction="next" onClick={() => setDateStr(addDays(dateStr, 1))} size={11} style={{ width: '18px', height: '18px', background: '#ffffff', border: '1px solid #cbd5e1', color: '#1e293b' }} />
            </div>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '6px', 
              background: '#f8fafc', 
              padding: '6px 10px', 
              borderRadius: '8px', 
              border: '1px solid #cbd5e1',
              flex: 1,
              justifyContent: 'space-between'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <Users size={14} color="#3b82f6" />
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#64748b', whiteSpace: 'nowrap' }}>
                  담당:
                </span>
              </div>
              <select 
                value={selectedStaff} 
                onChange={(e) => setSelectedStaff(e.target.value)}
                disabled={!canSelectOtherStaff}
                style={{ 
                  border: 'none', 
                  background: 'transparent', 
                  fontSize: '0.82rem', 
                  fontWeight: 700, 
                  color: '#1e293b', 
                  outline: 'none', 
                  cursor: !canSelectOtherStaff ? 'default' : 'pointer',
                  opacity: !canSelectOtherStaff ? 0.8 : 1,
                  maxWidth: '150px'
                }}
              >
                {canSelectOtherStaff && <option value="all">전체 직원</option>}
                {currentUser?.name && !staffList.some(s => s.name === currentUser.name) && (
                  <option value={currentUser.name}>
                    {currentUser.name}{loggedInWarehouse ? ` (${loggedInWarehouse})` : ''}
                  </option>
                )}
                {staffList.filter(s => canSelectOtherStaff || s.name === currentUser?.name).map(s => (
                  <option key={s.id} value={s.name}>
                    {s.name}{s.warehouse && s.warehouse !== '-' ? ` (${s.warehouse})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div className="acc-actions" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              background: '#f8fafc',
              padding: '4px 8px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0'
            }}>
              <Calendar size={14} color="#3b82f6" />
              <DateNavButton direction="prev" onClick={() => setDateStr(addDays(dateStr, -1))} size={12} style={{ width: '20px', height: '20px' }} />
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '45px', padding: '0 4px' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#1e293b', pointerEvents: 'none', userSelect: 'none' }}>
                  {formatMonthDay(dateStr)}
                </span>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => e.target.value && setDateStr(e.target.value)}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    opacity: 0,
                    cursor: 'pointer'
                  }}
                />
              </div>
              <DateNavButton direction="next" onClick={() => setDateStr(addDays(dateStr, 1))} size={12} style={{ width: '20px', height: '20px' }} />
            </div>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '8px', 
              background: '#f8fafc', 
              padding: '6px 12px', 
              borderRadius: '8px', 
              border: '1px solid #e2e8f0',
              justifyContent: 'space-between'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Users size={14} color="#94a3b8" />
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>
                  담당자:
                </span>
              </div>
              <select 
                value={selectedStaff} 
                onChange={(e) => setSelectedStaff(e.target.value)}
                disabled={!canSelectOtherStaff}
                style={{ 
                  border: 'none', 
                  background: 'transparent', 
                  fontSize: '0.82rem', 
                  fontWeight: 700, 
                  color: '#3b82f6', 
                  outline: 'none', 
                  cursor: !canSelectOtherStaff ? 'default' : 'pointer',
                  opacity: !canSelectOtherStaff ? 0.8 : 1
                }}
              >
                {canSelectOtherStaff && <option value="all">전체 직원</option>}
                {currentUser?.name && !staffList.some(s => s.name === currentUser.name) && (
                  <option value={currentUser.name}>
                    {currentUser.name}{loggedInWarehouse ? ` (${loggedInWarehouse})` : ''}
                  </option>
                )}
                {staffList.filter(s => canSelectOtherStaff || s.name === currentUser?.name).map(s => (
                  <option key={s.id} value={s.name}>
                    {s.name}{s.warehouse && s.warehouse !== '-' ? ` (${s.warehouse})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Mobile Navigation Tabs */}
        {isMobileView && (
          <div style={{ 
            display: 'flex', 
            background: '#f1f5f9', 
            padding: '2px', 
            borderRadius: '10px', 
            border: '1px solid #e2e8f0',
            width: '100%'
          }}>
            <button 
              onClick={() => setActiveTab('summary')}
              style={{
                flex: 1,
                padding: '8px 4px',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: activeTab === 'summary' ? '#ffffff' : '#64748b',
                backgroundColor: activeTab === 'summary' ? '#2563eb' : 'transparent',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                transition: 'all 0.2s',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                whiteSpace: 'nowrap'
              }}
            >
              <List size={14} />
              상차품목합계
            </button>
            <button 
              onClick={() => setActiveTab('list')}
              style={{
                flex: 1,
                padding: '8px 4px',
                fontSize: '0.8rem',
                fontWeight: 700,
                color: activeTab === 'list' ? '#ffffff' : '#64748b',
                backgroundColor: activeTab === 'list' ? '#2563eb' : 'transparent',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                transition: 'all 0.2s',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                whiteSpace: 'nowrap'
              }}
            >
              <ShoppingCart size={14} />
              배송순서 ({displayedOrders.length})
            </button>
          </div>
        )}
      </div>

      <div className="purchase-modal-body" style={{ 
        padding: isMobileView ? '8px 8px 0 8px' : '20px', 
        display: isMobileView ? 'flex' : 'grid', 
        flexDirection: isMobileView ? 'column' : undefined,
        flex: isMobileView ? '1 1 0%' : undefined,
        minHeight: isMobileView ? 0 : undefined,
        maxHeight: isMobileView ? 'none' : undefined,
        gridTemplateColumns: isMobileView ? undefined : '380px 1fr', 
        gap: isMobileView ? '8px' : '20px',
        backgroundColor: isMobileView ? '#f8fafc' : 'transparent',
        overflow: isMobileView ? 'hidden' : undefined,
        boxSizing: 'border-box'
      }}>
        {/* Left Column - Category Totals Summary (Hidden on Mobile when list tab is active) */}
        {(!isMobileView || activeTab === 'summary') && (
          <div style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: isMobileView ? '8px' : '20px',
            flex: isMobileView ? 1 : undefined,
            minHeight: isMobileView ? 0 : undefined,
            overflow: isMobileView ? 'hidden' : undefined
          }}>
            <div style={{ 
              backgroundColor: isMobileView ? '#ffffff' : '#1e3a8a', 
              color: isMobileView ? '#1e293b' : 'white', 
              padding: isMobileView ? '12px' : '20px', 
              borderRadius: '16px', 
              height: isMobileView ? '100%' : 'fit-content', 
              display: isMobileView ? 'flex' : 'block',
              flexDirection: isMobileView ? 'column' : undefined,
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
              border: isMobileView ? '1px solid #e2e8f0' : 'none',
              overflow: isMobileView ? 'hidden' : undefined
            }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px', flexShrink: 0 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <span style={{ color: isMobileView ? '#1e293b' : '#fff', whiteSpace: 'nowrap' }}>카테고리별 품목 합계</span>
                  <div style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '2px',
                    padding: '2px 4px',
                    borderRadius: '7px',
                    backgroundColor: isMobileView ? '#f1f5f9' : 'rgba(15, 23, 42, 0.42)',
                    border: isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(147, 197, 253, 0.28)',
                    flexShrink: 0
                  }}>
                    <button
                      type="button"
                      onClick={() => setDateStr(prev => addDays(prev, -1))}
                      aria-label="이전 날짜"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '20px',
                        height: '20px',
                        padding: 0,
                        border: 'none',
                        borderRadius: '4px',
                        backgroundColor: 'transparent',
                        color: isMobileView ? '#475569' : '#cbd5e1',
                        cursor: 'pointer'
                      }}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span
                      onClick={openSummaryDatePicker}
                      title="날짜 클릭 시 달력 열기"
                      style={{
                        position: 'relative',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '2px 4px',
                        fontWeight: 700,
                        fontSize: '0.72rem',
                        color: isMobileView ? '#1e293b' : '#f8fafc',
                        whiteSpace: 'nowrap',
                        cursor: 'pointer',
                        fontVariantNumeric: 'tabular-nums'
                      }}
                    >
                      {dateStr}
                      <input
                        ref={summaryDateInputRef}
                        type="date"
                        value={dateStr}
                        onChange={(e) => { if (e.target.value) setDateStr(e.target.value); }}
                        aria-label="합계 기준 날짜 선택"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          opacity: 0,
                          cursor: 'pointer',
                          border: 'none',
                          padding: 0
                        }}
                      />
                    </span>
                    <button
                      type="button"
                      onClick={() => setDateStr(prev => addDays(prev, 1))}
                      aria-label="다음 날짜"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '20px',
                        height: '20px',
                        padding: 0,
                        border: 'none',
                        borderRadius: '4px',
                        backgroundColor: 'transparent',
                        color: isMobileView ? '#475569' : '#cbd5e1',
                        cursor: 'pointer'
                      }}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  backgroundColor: isMobileView ? '#f8fafc' : 'rgba(255,255,255,0.08)',
                  padding: '4px 8px',
                  borderRadius: '7px',
                  border: isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.12)'
                }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700, color: isMobileView ? '#475569' : '#93c5fd', whiteSpace: 'nowrap', flexShrink: 0 }}>
                    분류 기준:
                  </span>
                  <select
                    value={categoryLevel}
                    onChange={(e) => {
                      const newLevel = e.target.value;
                      setCategoryLevel(newLevel);
                      try { localStorage.setItem('order_list_category_level_v2', newLevel); } catch {}
                      setSelectedCategory('all');
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      padding: '2px 6px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      borderRadius: '5px',
                      border: isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.25)',
                      backgroundColor: isMobileView ? '#ffffff' : 'rgba(0,0,0,0.3)',
                      color: isMobileView ? '#0f172a' : '#ffffff',
                      outline: 'none'
                    }}
                  >
                    <option value="large">대분류별 집계</option>
                    <option value="medium">중분류별 집계</option>
                    <option value="small">소분류별 집계</option>
                  </select>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  {activeCurrentWarehouse ? (
                    <span style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '2px 6px',
                      borderRadius: '4px',
                      backgroundColor: isMobileView ? '#eff6ff' : 'rgba(255,255,255,0.2)',
                      color: isMobileView ? '#2563eb' : '#fff',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      창고: {activeCurrentWarehouse}
                    </span>
                  ) : <span />}
                  {onOpenInventoryTransfer && (
                    <button
                      type="button"
                      onClick={() => onOpenInventoryTransfer(dateStr)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '3px',
                        padding: '3px 7px',
                        borderRadius: '6px',
                        border: '1px solid #2563eb',
                        backgroundColor: '#eff6ff',
                        color: '#1d4ed8',
                        fontSize: '0.68rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0
                      }}
                      title="재고이동 메뉴 열기"
                    >
                      <ArrowLeftRight size={11} /> 재고이동
                    </button>
                  )}
                </div>
                {availableCategories.length > 2 && (
                  <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '2px' }}>
                    {availableCategories.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        style={{
                          padding: '2px 8px',
                          fontSize: '0.7rem',
                          fontWeight: effectiveSelectedCategory === cat ? 800 : 600,
                          borderRadius: '12px',
                          cursor: 'pointer',
                          border: effectiveSelectedCategory === cat ? '1px solid #2563eb' : '1px solid #cbd5e1',
                          backgroundColor: effectiveSelectedCategory === cat ? '#2563eb' : '#ffffff',
                          color: effectiveSelectedCategory === cat ? '#ffffff' : '#475569'
                        }}
                      >
                        {cat === 'all' ? '전체' : cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {hasTotals && (
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '5px 10px',
                  marginBottom: '8px',
                  borderRadius: '8px',
                  backgroundColor: isMobileView ? '#f1f5f9' : 'rgba(15, 23, 42, 0.25)',
                  border: isMobileView ? '1px solid #e2e8f0' : '1px solid rgba(255,255,255,0.12)',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  flexShrink: 0
                }}>
                  <span style={{ color: isMobileView ? '#475569' : '#cbd5e1' }}>품목명</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ minWidth: '44px', textAlign: 'right', color: isMobileView ? '#0369a1' : '#7dd3fc' }}>현재고</span>
                    <span style={{ minWidth: '40px', textAlign: 'right', color: isMobileView ? '#b45309' : '#fde68a' }}>주문</span>
                    <span style={{ minWidth: '44px', textAlign: 'right', color: isMobileView ? '#0f172a' : '#f8fafc' }}>최종</span>
                  </div>
                </div>
              )}
              {hasTotals ? (() => {
                const uniqueStockSeen = new Set();
                let grandStockSum = 0;
                let grandOrderSum = 0;
                Object.values(categoryTotals).forEach((catItems) => {
                  Object.entries(catItems).forEach(([pName, d]) => {
                    grandOrderSum += (d.totalQty || 0);
                    if (!uniqueStockSeen.has(pName)) {
                      uniqueStockSeen.add(pName);
                      grandStockSum += getProductStockInWarehouse(pName, activeCurrentWarehouse);
                    }
                  });
                });
                const grandSummary = computeOrderSummaryDiff(grandStockSum, grandOrderSum);
                const grandDiffColor = grandSummary.diff < 0 ? '#dc2626' : (grandSummary.diff > 0 ? '#2563eb' : '#475569');

                return (
                <div className="order-category-summary-scroll" style={{ 
                  display: 'flex', 
                  flexDirection: 'column', 
                  gap: '10px', 
                  flex: isMobileView ? 1 : undefined,
                  minHeight: isMobileView ? 0 : undefined,
                  maxHeight: isMobileView ? undefined : '600px', 
                  overflowY: 'auto', 
                  WebkitOverflowScrolling: 'touch',
                  paddingRight: '6px',
                  touchAction: 'pan-y',
                  paddingBottom: isMobileView ? '80px' : '20px',
                  overscrollBehavior: 'contain',
                  scrollbarWidth: 'thin',
                  scrollbarColor: isMobileView ? 'rgba(100, 116, 139, 0.65) rgba(241, 245, 249, 0.85)' : 'rgba(147, 197, 253, 0.78) rgba(15, 23, 42, 0.35)'
                }}>
                  <>
                  {Object.entries(categoryTotals).sort(([catA], [catB]) => {
                    if (catA === '미등록상품') return 1;
                    if (catB === '미등록상품') return -1;
                    if (catA === '기타') return 1;
                    if (catB === '기타') return -1;
                    return catA.localeCompare(catB, 'ko');
                  }).map(([category, items]) => {
                    const catBarStyle = getCategoryBarStyle(category);
                    const categoryTotalQty = Object.values(items).reduce((acc, curr) => acc + (curr.totalQty || 0), 0);
                    const categoryStockSum = Object.keys(items).reduce((acc, pName) => acc + getProductStockInWarehouse(pName, activeCurrentWarehouse), 0);
                    const catDiffInfo = computeOrderSummaryDiff(categoryStockSum, categoryTotalQty);
                    const catDiffColor = catDiffInfo.diff < 0 ? '#fecaca' : (catDiffInfo.diff > 0 ? '#dbeafe' : '#f1f5f9');

                    return (
                      <div key={category} style={{
                        backgroundColor: 'var(--lx-m-panel)',
                        borderRadius: '14px',
                        border: `1px solid ${catBarStyle.border}`,
                        borderLeft: `5px solid ${catBarStyle.badgeBg}`,
                        overflow: 'hidden',
                        boxShadow: 'var(--lx-m-shadow)',
                        flexShrink: 0
                      }}>
                        {/* 카테고리 합계 헤더 (품목 행과 확연히 구분되는 다크 카테고리 띠) */}
                        <div className="mobile-work-row order-category-summary-header" style={{
                          padding: '8px 10px',
                          backgroundColor: '#1d4ed8',
                          backgroundImage: 'linear-gradient(90deg, #2563eb 0%, #1e40af 100%)',
                          borderBottom: `2px solid ${catBarStyle.badgeBg}`,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '6px'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                            <span style={{
                              fontSize: '0.74rem',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              backgroundColor: catBarStyle.badgeBg,
                              color: '#ffffff',
                              fontWeight: 800,
                              whiteSpace: 'nowrap'
                            }}>
                              {category}
                            </span>
                            <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.14)', color: '#e2e8f0', fontWeight: 700, whiteSpace: 'nowrap' }}>
                              {Object.keys(items).length}종 합계
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                            <span style={{ minWidth: '44px', textAlign: 'right', fontSize: '0.76rem', fontWeight: 800, color: categoryStockSum < 0 ? '#fecaca' : '#e0f2fe' }}>
                              {categoryStockSum.toLocaleString()}
                            </span>
                            <span style={{ minWidth: '40px', textAlign: 'right', fontSize: '0.76rem', fontWeight: 800, color: '#fde68a' }}>
                              {categoryTotalQty.toLocaleString()}
                            </span>
                            <span style={{
                              minWidth: '44px',
                              textAlign: 'right',
                              fontSize: '0.78rem',
                              fontWeight: 900,
                              color: catDiffColor,
                              backgroundColor: 'rgba(15, 23, 42, 0.28)',
                              padding: '1px 5px',
                              borderRadius: '4px'
                            }}>
                              {catDiffInfo.diff.toLocaleString()}
                            </span>
                          </div>
                        </div>

                        {/* 품목 리스트 (앞 아이콘/번호 없음, 클릭 시 반전 체크만) */}
                        <div>
                          {Object.entries(items).map(([name, data], idx) => {
                            const isAllLoaded = data.loadedQty >= data.totalQty && data.totalQty > 0;
                            const isPartiallyLoaded = data.loadedQty > 0 && data.loadedQty < data.totalQty;
                            const currentStock = getProductStockInWarehouse(name, activeCurrentWarehouse);
                            const diffInfo = computeOrderSummaryDiff(currentStock, data.totalQty);
                            const diffColor = isAllLoaded
                              ? (diffInfo.diff < 0 ? '#fca5a5' : (diffInfo.diff > 0 ? '#93c5fd' : '#e2e8f0'))
                              : (diffInfo.diff < 0 ? '#dc2626' : (diffInfo.diff > 0 ? '#2563eb' : '#475569'));
                            const diffBg = isAllLoaded
                              ? (diffInfo.diff < 0 ? 'rgba(220, 38, 38, 0.35)' : (diffInfo.diff > 0 ? 'rgba(37, 99, 235, 0.35)' : 'rgba(255,255,255,0.16)'))
                              : (diffInfo.diff < 0 ? '#fef2f2' : (diffInfo.diff > 0 ? '#eff6ff' : '#f1f5f9'));
                            const diffBorder = isAllLoaded
                              ? '1px solid rgba(255,255,255,0.35)'
                              : (diffInfo.diff < 0 ? '1px solid #fecaca' : (diffInfo.diff > 0 ? '1px solid #bfdbfe' : '1px solid #cbd5e1'));

                            return (
                              <div
                                key={name}
                                className="order-category-product-row"
                                onClick={() => handleBatchToggleProduct(category, name)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '6px',
                                  padding: '10px 10px',
                                  borderBottom: idx === Object.keys(items).length - 1 ? 'none' : '1px solid var(--lx-m-line)',
                                  backgroundColor: isAllLoaded ? '#1e293b' : (isPartiallyLoaded ? '#eff6ff' : '#ffffff'),
                                  color: isAllLoaded ? '#ffffff' : '#0f172a',
                                  cursor: 'pointer',
                                  transition: 'all 0.15s ease'
                                }}
                                title={`${name} | 현재고(${activeCurrentWarehouse}): ${currentStock.toLocaleString()} | 주문: ${data.totalQty.toLocaleString()} | 최종(차액): ${diffInfo.diff.toLocaleString()}`}
                              >
                                <span className="mobile-work-long-label" style={{
                                  fontWeight: 800,
                                  color: isAllLoaded ? '#ffffff' : '#0f172a',
                                  fontSize: '0.94rem',
                                  lineHeight: 1.3,
                                  flex: 1,
                                  minWidth: 0
                                }}>
                                  {name}
                                </span>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
                                  <span style={{
                                    minWidth: '44px',
                                    textAlign: 'right',
                                    fontSize: '0.86rem',
                                    fontWeight: 800,
                                    color: currentStock < 0
                                      ? (isAllLoaded ? '#fca5a5' : '#dc2626')
                                      : (isAllLoaded ? '#bae6fd' : '#0369a1')
                                  }}>
                                    {currentStock.toLocaleString()}
                                  </span>
                                  <span style={{
                                    minWidth: '40px',
                                    textAlign: 'right',
                                    fontSize: '0.86rem',
                                    fontWeight: 800,
                                    color: isAllLoaded ? '#fde68a' : '#b45309'
                                  }}>
                                    {isPartiallyLoaded ? `${data.loadedQty}/${data.totalQty}` : data.totalQty.toLocaleString()}
                                  </span>
                                  <span style={{
                                    minWidth: '44px',
                                    textAlign: 'center',
                                    padding: '2px 5px',
                                    borderRadius: '6px',
                                    backgroundColor: diffBg,
                                    border: diffBorder,
                                    fontSize: '0.86rem',
                                    fontWeight: 900,
                                    color: diffColor
                                  }}>
                                    {diffInfo.diff.toLocaleString()}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 10px',
                    borderRadius: '12px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    flexShrink: 0
                  }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>
                      전체 합계 ({uniqueStockSeen.size}종)
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontVariantNumeric: 'tabular-nums' }}>
                      <span style={{ minWidth: '44px', textAlign: 'right', fontSize: '0.82rem', fontWeight: 800, color: '#0369a1' }}>
                        {grandStockSum.toLocaleString()}
                      </span>
                      <span style={{ minWidth: '40px', textAlign: 'right', fontSize: '0.82rem', fontWeight: 800, color: '#b45309' }}>
                        {grandOrderSum.toLocaleString()}
                      </span>
                      <span style={{ minWidth: '44px', textAlign: 'right', fontSize: '0.86rem', fontWeight: 900, color: grandDiffColor }}>
                        {grandSummary.diff.toLocaleString()}
                      </span>
                    </div>
                  </div>
                  {isMobileView && <div style={{ height: '140px', flexShrink: 0, width: '100%', pointerEvents: 'none' }} />}
                  </>
                </div>
                );
              })() : (
                <div style={{ textAlign: 'center', padding: '20px 0', color: isMobileView ? '#94a3b8' : 'rgba(255,255,255,0.4)', fontSize: '0.8rem' }}>수주 내역이 없습니다.</div>
              )}
            </div>
          </div>
        )}

        {/* Right Column - Orders List (Hidden on Mobile when summary tab is active) */}
        {(!isMobileView || activeTab === 'list') && (
          <div style={{ 
            display: 'flex', 
            flexDirection: 'column', 
            gap: isMobileView ? '8px' : '16px',
            flex: isMobileView ? '1 1 0%' : undefined,
            minHeight: isMobileView ? 0 : undefined,
            maxHeight: isMobileView ? '100%' : undefined,
            overflow: isMobileView ? 'hidden' : undefined
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', flexShrink: 0 }}>
              {!isMobileView && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px', color: 'inherit' }}>
                    <ShoppingCart size={18} color="#3b82f6" />
                    {selectedStaff === 'all' ? '전체 수주 목록' : `${selectedStaff}님의 수주 목록`}
                  </div>
                </div>
              )}
              
              {/* Category Filter Pills */}
              {availableCategories.length > 2 && (
                <div style={{
                  display: 'flex',
                  gap: '5px',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  width: '100%',
                  padding: '2px 0'
                }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#64748b', marginRight: '2px' }}>
                    카테고리:
                  </span>
                  {availableCategories.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      style={{
                        padding: '3px 9px',
                        fontSize: '0.72rem',
                        fontWeight: effectiveSelectedCategory === cat ? 800 : 600,
                        borderRadius: '12px',
                        cursor: 'pointer',
                        border: effectiveSelectedCategory === cat ? '1px solid #3b82f6' : '1px solid #cbd5e1',
                        backgroundColor: effectiveSelectedCategory === cat ? '#3b82f6' : '#ffffff',
                        color: effectiveSelectedCategory === cat ? '#ffffff' : '#475569'
                      }}
                    >
                      {cat === 'all' ? '전체 카테고리' : cat}
                    </button>
                  ))}
                </div>
              )}

              {/* Status Filter Buttons + Expand/Collapse All */}
              <div className="loading-status-filters" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', width: isMobileView ? '100%' : 'auto' }}>
                <button
                  onClick={() => setStatusFilter('all')}
                  style={{
                    flex: isMobileView ? 1 : 'none',
                    padding: '7px 8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    border: statusFilter === 'all' ? '1px solid #3b82f6' : (isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.1)'),
                    backgroundColor: statusFilter === 'all' ? '#3b82f6' : (isMobileView ? '#ffffff' : '#1e293b'),
                    color: statusFilter === 'all' ? '#ffffff' : (isMobileView ? '#475569' : '#94a3b8')
                  }}
                >
                  전체 ({totalOrderCount})
                </button>
                <button
                  onClick={() => setStatusFilter('waiting')}
                  style={{
                    flex: isMobileView ? 1 : 'none',
                    padding: '7px 8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    border: statusFilter === 'waiting' ? '1px solid #f59e0b' : (isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.1)'),
                    backgroundColor: statusFilter === 'waiting' ? '#f59e0b' : (isMobileView ? '#ffffff' : '#1e293b'),
                    color: statusFilter === 'waiting' ? '#ffffff' : (isMobileView ? '#475569' : '#94a3b8')
                  }}
                >
                  대기 ({waitingOrderCount})
                </button>
                <button
                  onClick={() => setStatusFilter('completed')}
                  style={{
                    flex: isMobileView ? 1 : 'none',
                    padding: '7px 8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    border: statusFilter === 'completed' ? '1px solid #10b981' : (isMobileView ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.1)'),
                    backgroundColor: statusFilter === 'completed' ? '#10b981' : (isMobileView ? '#ffffff' : '#1e293b'),
                    color: statusFilter === 'completed' ? '#ffffff' : (isMobileView ? '#475569' : '#94a3b8')
                  }}
                >
                  완료 ({completedOrderCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const allCollapsed = displayedOrders.length > 0 && displayedOrders.every(o => Boolean(collapsedOrders[o.id]));
                    handleToggleAllOrders(!allCollapsed);
                  }}
                  style={{
                    padding: '7px 10px',
                    fontSize: '0.8rem',
                    fontWeight: 800,
                    borderRadius: '6px',
                    cursor: 'pointer',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#059669',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                  title={displayedOrders.length > 0 && displayedOrders.every(o => Boolean(collapsedOrders[o.id])) ? "모든 거래처 품목 펼치기" : "모든 거래처 품목 접기"}
                >
                  {displayedOrders.length > 0 && displayedOrders.every(o => Boolean(collapsedOrders[o.id])) ? '+ 모두펼침' : '− 모두접기'}
                </button>
              </div>
            </div>

            <div style={{ 
              display: 'flex', 
              flexDirection: 'column', 
              gap: '12px', 
              flex: isMobileView ? '1 1 0%' : undefined,
              minHeight: isMobileView ? 0 : undefined,
              maxHeight: isMobileView ? undefined : '650px', 
              overflowY: 'auto', 
              WebkitOverflowScrolling: 'touch',
              paddingRight: '4px',
              touchAction: 'pan-y',
              paddingBottom: isMobileView ? '80px' : '20px',
              overscrollBehavior: 'contain'
            }}>
              {displayedOrders.length > 0 ? (
                <>
                {displayedOrders.map((order, oIdx) => {
                  const isCompleted = isOrderCompleted(order);
                  const displayItems = getOrderDisplayItems(order);
                  const totalQty = displayItems.reduce((acc, item) => acc + (Number(item.qty) || 0), 0);
                  const partnerObj = (partners || []).find(p => p.name === order.partner || String(p.id) === String(order.partnerId));
                  const phone = partnerObj?.phone || partnerObj?.tel || partnerObj?.mobile || '';
                  const isCollapsed = Boolean(collapsedOrders[order.id]);
                  const isOrderFullyLoaded = isCompleted || (displayItems.length > 0 && displayItems.every((item, iIdx) => {
                    const key = `${order.id}-${iIdx}`;
                    return key in processedItems ? Boolean(processedItems[key]) : Boolean(item.loaded);
                  }));

                  if (isMobileView) {
                    return (
                      <div key={order.id} style={{ 
                        borderRadius: '16px', 
                        backgroundColor: '#ffffff', 
                        border: '1px solid #e2e8f0', 
                        position: 'relative',
                        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
                        marginBottom: '10px',
                        overflow: 'hidden',
                        flexShrink: 0
                      }}>
                        {/* 1. Header (거래처명 영역: 품목 리스트와 명확히 구분되는 배경색) */}
                        <div className="loading-order-card-header" style={{
                          padding: '9px 12px', 
                          backgroundColor: isCompleted ? '#d1fae5' : '#dbeafe', 
                          borderBottom: isCollapsed ? 'none' : (isCompleted ? '1.5px solid #6ee7b7' : '1.5px solid #93c5fd'),
                          borderTopLeftRadius: '15px',
                          borderTopRightRadius: '15px',
                          borderBottomLeftRadius: isCollapsed ? '15px' : 0,
                          borderBottomRightRadius: isCollapsed ? '15px' : 0,
                          display: 'flex', 
                          alignItems: 'center', 
                          justifyContent: 'space-between',
                          gap: '6px'
                        }}>
                          <div className="loading-order-card-identity"
                            onClick={(e) => toggleOrderCollapse(order.id, e)}
                            style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', minWidth: 0, flexGrow: 1, cursor: 'pointer' }}
                          >
                            {/* -, + 보이기/가리기 버튼 */}
                            <button
                              type="button"
                              onClick={(e) => toggleOrderCollapse(order.id, e)}
                              style={{
                                width: '22px',
                                height: '22px',
                                borderRadius: '6px',
                                backgroundColor: '#ffffff',
                                border: '1px solid #cbd5e1',
                                color: '#475569',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '0.95rem',
                                fontWeight: 900,
                                cursor: 'pointer',
                                padding: 0,
                                flexShrink: 0,
                                lineHeight: 1
                              }}
                              title={isCollapsed ? "품목리스트 보이기 (+)" : "품목리스트 가리기 (-)"}
                            >
                              {isCollapsed ? '+' : '−'}
                            </button>

                            <span style={{
                              minWidth: '24px',
                              height: '22px',
                              padding: '0 6px',
                              borderRadius: '6px',
                              backgroundColor: '#2563eb',
                              color: '#ffffff',
                              fontSize: '0.8rem',
                              fontWeight: 800,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}>
                              {oIdx + 1}
                            </span>

                            <span style={{ flex: '0 1 auto', minWidth: 0, fontWeight: 800, fontSize: '1.05rem', lineHeight: 1.25, color: '#0f172a', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                              {order.partner}
                            </span>

                            <div
                              onClick={(e) => e.stopPropagation()}
                              title={isCompleted ? '납품 완료(전표발행)된 주문서는 날짜를 변경할 수 없습니다' : '날짜를 클릭해 달력에서 변경'}
                              style={{
                                position: 'relative',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '2px 7px',
                                borderRadius: '6px',
                                backgroundColor: '#ffffff',
                                border: '1px solid #cbd5e1',
                                flexShrink: 0,
                                cursor: isCompleted ? 'default' : 'pointer'
                              }}
                            >
                              <Calendar size={11} color="#64748b" />
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap', pointerEvents: 'none' }}>
                                {order.date}
                              </span>
                              {!isCompleted && (
                                <input
                                  type="date"
                                  value={order.date || ''}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    try { e.currentTarget.showPicker?.(); } catch {}
                                  }}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    if (e.target.value && onUpdateOrder) {
                                      onUpdateOrder(order.id, { date: e.target.value });
                                    }
                                  }}
                                  style={{
                                    position: 'absolute',
                                    inset: 0,
                                    width: '100%',
                                    height: '100%',
                                    opacity: 0,
                                    cursor: 'pointer'
                                  }}
                                />
                              )}
                            </div>

                            {isCollapsed && (
                              <span style={{
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                color: '#2563eb',
                                backgroundColor: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                padding: '2px 7px',
                                borderRadius: '8px',
                                flexShrink: 0,
                                whiteSpace: 'nowrap'
                              }}>
                                {displayItems.length}건 ({totalQty}개)
                              </span>
                            )}

                            {phone && (
                              <a 
                                href={`tel:${phone}`}
                                onClick={(e) => e.stopPropagation()}
                                style={{ color: '#2563eb', display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginLeft: '2px', flexShrink: 0 }}
                                title={`전화: ${phone}`}
                              >
                                <Phone size={13} />
                              </a>
                            )}
                          </div>

                          <div className="loading-order-card-actions" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <button 
                              type="button"
                              disabled={isCompleted}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isCompleted) handleTransferOrderToInvoice(order);
                              }}
                              style={{ 
                                display: 'inline-flex', 
                                alignItems: 'center', 
                                gap: '4px', 
                                padding: '4px 9px', 
                                borderRadius: '7px', 
                                fontSize: '0.74rem', 
                                fontWeight: 800, 
                                backgroundColor: isCompleted ? '#059669' : '#ffffff',
                                color: isCompleted ? '#ffffff' : '#059669', 
                                border: isCompleted ? '1px solid #059669' : '1px solid #10b981', 
                                cursor: isCompleted ? 'default' : 'pointer',
                                boxShadow: isCompleted ? '0 2px 6px rgba(5,150,105,0.35)' : 'none',
                                transition: 'all 0.15s ease'
                              }}
                              title={isCompleted ? '납품 완료(전표발행)된 주문서는 수정할 수 없습니다' : '매출전표 발행 (납품)'}
                            >
                              <CheckCircle2 size={12} color={isCompleted ? '#ffffff' : '#059669'} /> {isCompleted ? '납품 완료' : '납품'}
                            </button>
                            {isCompleted ? (
                              <button
                                type="button"
                                disabled
                                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'not-allowed', padding: '3px', display: 'flex', alignItems: 'center' }}
                                title="납품 완료(전표발행)된 주문서는 수정할 수 없습니다"
                              >
                                <Lock size={14} />
                              </button>
                            ) : (
                              <button 
                                onClick={(e) => { e.stopPropagation(); onEditOrder(order); }}
                                style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '3px', display: 'flex', alignItems: 'center' }}
                                title="수정"
                              >
                                <Edit3 size={14} />
                              </button>
                            )}
                            <button 
                              onClick={async (e) => {
                                e.stopPropagation();
                                const confirmed = await openConfirm({
                                  title: '수주 삭제 확인',
                                  message: '선택한 수주서를 삭제하시겠습니까?',
                                  confirmText: '삭제',
                                  cancelText: '취소',
                                  variant: 'danger'
                                });
                                if (confirmed) onDeleteOrder(order.id);
                              }}
                              style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '3px', display: 'flex', alignItems: 'center' }}
                              title="삭제"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        {/* 2. Items List (Foldable when isCollapsed is false) */}
                        {!isCollapsed && (() => {
                          // 카테고리별 묶음 생성 (원래 품목 인덱스 유지)
                          const categoryGroups = [];
                          const catMap = new Map();
                          displayItems.forEach((item, originalIdx) => {
                            const cat = item.category || '기타';
                            if (!catMap.has(cat)) {
                              const group = { category: cat, items: [] };
                              catMap.set(cat, group);
                              categoryGroups.push(group);
                            }
                            catMap.get(cat).items.push({ item, originalIdx });
                          });

                          return (
                            <div style={{ backgroundColor: '#ffffff', padding: '0' }}>
                              {displayItems.length === 0 ? (
                                <div style={{ padding: '12px', fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center' }}>
                                  등록된 수주 품목이 없습니다.
                                </div>
                              ) : null}

                              {categoryGroups.map((group, gIdx) => {
                                const catStyle = getCategoryBarStyle(group.category);

                                return (
                                  <div key={group.category || gIdx}>
                                    {/* 카테고리 묶음 헤더 (카테고리 bar 색상: bar 배경색과 카테고리 색상 적용) */}
                                    <div style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      padding: '6px 12px',
                                      backgroundColor: catStyle.barBg,
                                      borderBottom: `1px solid ${catStyle.border}`,
                                      borderTop: gIdx > 0 ? `1px solid ${catStyle.border}` : 'none'
                                    }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span style={{
                                          fontSize: '0.74rem',
                                          padding: '2px 8px',
                                          borderRadius: '5px',
                                          backgroundColor: catStyle.badgeBg,
                                          color: catStyle.badgeColor,
                                          fontWeight: 800,
                                          lineHeight: 1.2
                                        }}>
                                          {group.category}
                                        </span>
                                        <span style={{ fontSize: '0.74rem', color: catStyle.text, fontWeight: 700 }}>
                                          ({group.items.length}개 품목)
                                        </span>
                                      </div>
                                      <span style={{ fontSize: '0.74rem', fontWeight: 800, color: catStyle.text }}>
                                        {group.items.reduce((sum, { item }) => sum + (Number(item.qty) || 0), 0).toLocaleString()}개
                                      </span>
                                    </div>

                                    {/* 묶음 내 품목 리스트 */}
                                    {group.items.map(({ item, originalIdx }, itemIdx) => {
                                      const key = `${order.id}-${originalIdx}`;
                                      const isProcessed = key in processedItems ? Boolean(processedItems[key]) : Boolean(item.loaded);
                                      const feedback = stockFeedback[key];
                                      const isLastInOrder = gIdx === categoryGroups.length - 1 && itemIdx === group.items.length - 1;

                                      return (
                                        <div 
                                          key={originalIdx}
                                          onClick={() => { if (!isCompleted) handleItemMove(order, item, originalIdx); }}
                                          style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '8px',
                                            padding: '9px 12px',
                                            borderBottom: isLastInOrder ? 'none' : (isProcessed ? '1px solid #34d399' : '1px solid #f1f5f9'),
                                            borderLeft: isProcessed ? '6px solid #34d399' : '6px solid transparent',
                                            backgroundColor: isProcessed ? '#065f46' : '#ffffff',
                                            color: isProcessed ? '#ffffff' : '#0f172a',
                                            cursor: isCompleted ? 'default' : 'pointer',
                                            position: 'relative',
                                            transition: 'all 0.15s ease'
                                          }}
                                        >
                                          {/* 1) 품목 번호 / 체크 */}
                                          <span style={{ width: '20px', fontSize: '0.84rem', fontWeight: 800, color: isProcessed ? '#6ee7b7' : '#64748b', textAlign: 'center', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                                            {isProcessed ? <Check size={15} color="#6ee7b7" strokeWidth={3.5} /> : (originalIdx + 1)}
                                          </span>

                                          {/* 2) 품목명 (클릭 시 반전 표시) */}
                                          <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
                                            <span 
                                              style={{
                                                fontWeight: 800,
                                                color: isProcessed ? '#ffffff' : '#0f172a',
                                                fontSize: '1.02rem',
                                                lineHeight: 1.3,
                                                minWidth: 0,
                                                wordBreak: 'keep-all',
                                                overflowWrap: 'anywhere',
                                                cursor: 'pointer'
                                              }}
                                            >
                                              {item.name}
                                            </span>
                                          </div>

                                          {/* 3) 수량 박스 */}
                                          <div style={{
                                            minWidth: '36px',
                                            height: '28px',
                                            padding: '0 8px',
                                            borderRadius: '7px',
                                            backgroundColor: isProcessed ? 'rgba(255,255,255,0.18)' : '#f8fafc',
                                            border: isProcessed ? '1px solid rgba(255,255,255,0.45)' : '1px solid #cbd5e1',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: isProcessed ? '#ffffff' : '#0f172a',
                                            fontWeight: 800,
                                            fontSize: '0.96rem',
                                            flexShrink: 0
                                          }}>
                                            {item.qty}
                                          </div>

                                          {/* 4) 재고불일치 버튼 + 상단 말풍선 */}
                                          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                onOpenInventoryMismatch && onOpenInventoryMismatch(resolveOrderItemOutWarehouse({ order, item, warehouses }), item.name);
                                              }}
                                              style={{
                                                border: '1px solid rgba(245, 158, 11, 0.5)',
                                                backgroundColor: 'rgba(245, 158, 11, 0.15)',
                                                color: '#d97706',
                                                padding: '3px 7px',
                                                borderRadius: '5px',
                                                fontSize: '0.74rem',
                                                fontWeight: 800,
                                                cursor: 'pointer',
                                                whiteSpace: 'nowrap',
                                                flexShrink: 0
                                              }}
                                              title="재고불일치"
                                            >
                                              재고불일치
                                            </button>

                                            {/* Temporary Stock Feedback Toast (재고불일치 버튼 바로 위 말풍선) */}
                                            {feedback && (
                                              <div style={{ 
                                                position: 'absolute', 
                                                bottom: 'calc(100% + 7px)', 
                                                right: 0, 
                                                backgroundColor: '#090d16', 
                                                color: '#38bdf8', 
                                                padding: '5px 12px', 
                                                borderRadius: '8px', 
                                                fontSize: '0.94rem', 
                                                fontWeight: 900, 
                                                whiteSpace: 'nowrap', 
                                                zIndex: 100, 
                                                border: '2px solid #38bdf8', 
                                                boxShadow: '0 6px 18px rgba(0,0,0,0.65), 0 0 12px rgba(56, 189, 248, 0.45)', 
                                                pointerEvents: 'none',
                                                letterSpacing: '-0.3px'
                                              }}>
                                                {feedback}
                                                {/* 말풍선 아래 꼬리침 */}
                                                <div style={{
                                                  position: 'absolute',
                                                  bottom: '-6px',
                                                  right: '20px',
                                                  width: 0,
                                                  height: 0,
                                                  borderLeft: '6px solid transparent',
                                                  borderRight: '6px solid transparent',
                                                  borderTop: '6px solid #38bdf8'
                                                }} />
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })}

                              {order.memo && (
                                <div style={{ padding: '6px 12px 8px 12px', fontSize: '0.78rem', color: '#dc2626', backgroundColor: '#fef2f2', borderTop: '1px dashed #fecaca' }}>
                                  <span style={{ fontWeight: 700 }}>[메모]</span> {order.memo}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  );
                }

                  return (
                    <div key={order.id} style={{ 
                      border: '1px solid #e2e8f0', 
                      borderRadius: '16px', 
                      backgroundColor: '#ffffff', 
                      overflow: 'hidden', 
                      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.04)',
                      marginBottom: isMobileView ? '12px' : '0',
                      flexShrink: 0
                    }}>
                      <div style={{ 
                        padding: isMobileView ? '12px 14px' : '16px', 
                        borderBottom: '1px solid #f1f5f9', 
                        display: 'flex', 
                        flexDirection: isMobileView ? 'column' : 'row',
                        alignItems: isMobileView ? 'stretch' : 'center',
                        gap: '10px'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: 1 }}>
                          <button
                            type="button"
                            onClick={(e) => toggleOrderCollapse(order.id, e)}
                            style={{
                              width: '22px',
                              height: '22px',
                              borderRadius: '6px',
                              backgroundColor: isCollapsed ? '#ffffff' : '#f0fdf4',
                              border: '1px solid #86efac',
                              color: '#059669',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.95rem',
                              fontWeight: 900,
                              cursor: 'pointer',
                              padding: 0,
                              flexShrink: 0
                            }}
                            title={isCollapsed ? "품목리스트 펼치기 (+)" : "품목리스트 접기 (-)"}
                          >
                            {isCollapsed ? '+' : '−'}
                          </button>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#64748b' }}>{oIdx + 1}.</span>
                          <div 
                            onClick={(e) => toggleOrderCollapse(order.id, e)}
                            style={{ fontWeight: 800, fontSize: isMobileView ? '1rem' : '1.1rem', color: '#1e293b', cursor: 'pointer' }}
                          >
                            {order.partner}
                          </div>
                          {isOrderCompleted(order) ? (
                            <span style={{ 
                              fontSize: '0.68rem', 
                              fontWeight: 800, 
                              backgroundColor: '#ecfdf5', 
                              color: '#10b981', 
                              border: '1px solid #a7f3d0', 
                              padding: '2px 7px', 
                              borderRadius: '6px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px'
                            }}>
                              <CheckCircle2 size={11} /> 완료
                            </span>
                          ) : (
                            <span style={{ 
                              fontSize: '0.68rem', 
                              fontWeight: 800, 
                              backgroundColor: '#fffbeb', 
                              color: '#f59e0b', 
                              border: '1px solid #fde68a', 
                              padding: '2px 7px', 
                              borderRadius: '6px' 
                            }}>
                              대기
                            </span>
                          )}
                          {order.memo?.includes('MALL') && (
                            <span style={{ 
                              fontSize: '0.6rem', 
                              backgroundColor: '#eff6ff', 
                              color: '#2563eb', 
                              padding: '2px 6px', 
                              borderRadius: '4px', 
                              fontWeight: 800,
                              border: '1px solid #bfdbfe',
                              marginLeft: '4px'
                            }}>MALL</span>
                          )}
                          
                          <div
                            onClick={(e) => e.stopPropagation()}
                            title={isCompleted ? '납품 완료(전표발행)된 주문서는 날짜를 변경할 수 없습니다' : '날짜를 클릭해 달력에서 변경'}
                            style={{ 
                              position: 'relative',
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '6px', 
                              marginLeft: isMobileView ? '0' : '12px', 
                              padding: '4px 10px', 
                              background: '#f8fafc', 
                              borderRadius: '8px', 
                              border: '1px solid #e2e8f0',
                              cursor: isCompleted ? 'default' : 'pointer',
                              flexShrink: 0
                            }}
                          >
                            <Calendar size={12} color="#64748b" />
                            <span style={{
                              fontSize: '0.78rem',
                              fontWeight: 600,
                              color: '#1e293b',
                              whiteSpace: 'nowrap',
                              pointerEvents: 'none'
                            }}>
                              {order.date}
                            </span>
                            {!isCompleted && (
                              <input 
                                type="date" 
                                value={order.date || ''} 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  try { e.currentTarget.showPicker?.(); } catch {}
                                }}
                                onChange={(e) => {
                                  e.stopPropagation();
                                  if (e.target.value && onUpdateOrder) {
                                    onUpdateOrder(order.id, { date: e.target.value });
                                  }
                                }}
                                style={{ 
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  opacity: 0,
                                  cursor: 'pointer'
                                }}
                              />
                            )}
                          </div>
                        </div>
                        
                        {/* Action buttons row on mobile */}
                        <div style={{ 
                          display: 'flex', 
                          gap: '6px',
                          justifyContent: isMobileView ? 'space-between' : 'flex-end',
                          flexWrap: 'wrap'
                        }}>
                          {!isCompleted && onTransferToInvoice && (
                            <button 
                              onClick={() => handleTransferCheckedItems(order)}
                              style={{ 
                                color: '#fff', 
                                background: '#10b981', 
                                border: '1px solid #059669',
                                padding: '6px 12px', 
                                fontSize: '0.72rem', 
                                fontWeight: 700, 
                                gap: '4px',
                                flex: isMobileView ? 1 : 'none',
                                justifyContent: 'center',
                                display: 'flex',
                                alignItems: 'center',
                                borderRadius: '6px',
                                cursor: 'pointer'
                              }}
                            >
                              <FileText size={13} /> 전표전송
                            </button>
                          )}
                          {isCompleted ? (
                            <button
                              type="button"
                              disabled
                              title="납품 완료(전표발행)된 주문서는 수정할 수 없습니다"
                              style={{ 
                                color: '#94a3b8', 
                                background: '#f1f5f9',
                                border: '1px solid #cbd5e1',
                                borderRadius: '6px',
                                width: '32px',
                                height: '32px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'not-allowed'
                              }}
                            >
                              <Lock size={14} />
                            </button>
                          ) : (
                            <button 
                              onClick={() => onEditOrder(order)} 
                              style={{ 
                                color: '#60a5fa', 
                                background: isMobileView ? 'rgba(59,130,246,0.1)' : '#eff6ff',
                                border: 'none',
                                borderRadius: '6px',
                                width: '32px',
                                height: '32px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer'
                              }}
                            >
                              <Edit3 size={15} />
                            </button>
                          )}
                          <button 
                            onClick={async () => {
                              const confirmed = await openConfirm({
                                title: '수주 삭제 확인',
                                message: '선택한 수주서를 삭제하시겠습니까?',
                                confirmText: '삭제',
                                cancelText: '취소',
                                variant: 'danger'
                              });
                              if (confirmed) onDeleteOrder(order.id);
                            }} 
                            style={{ 
                              color: '#f87171', 
                              background: isMobileView ? 'rgba(239,68,68,0.1)' : '#fee2e2',
                              border: 'none',
                              borderRadius: '6px',
                              width: '32px',
                              height: '32px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer'
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                      
                      {/* Print Settings Row */}
                      {printConfig && printConfig.order.id === order.id && (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px', padding: '8px 16px', backgroundColor: '#f1f5f9', borderTop: '1px solid #e2e8f0' }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>인쇄 매수:</span>
                          <select 
                            value={printConfig.copies} 
                            onChange={(e) => setPrintConfig({ ...printConfig, copies: Number(e.target.value) })}
                            style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1' }}
                          >
                            <option value={1}>1장 (수주서)</option>
                            <option value={2}>2장 (공급자용/공급받는자용)</option>
                            <option value={3}>3장 (보관용 포함)</option>
                          </select>
                          <button 
                            onClick={() => {
                              setTimeout(() => {
                                const container = document.querySelector('.print-only-container');
                                if (!container) return;
                                
                                const printContents = container.innerHTML;
                                const printWindow = window.open('', '_blank', 'width=900,height=800');
                                
                                printWindow.document.write(`
                                  <html>
                                    <head>
                                      <title>수주서 인쇄</title>
                                      <style>
                                        @media print {
                                          @page { margin: 10mm; }
                                        }
                                        body { 
                                          font-family: "Malgun Gothic", "맑은 고딕", sans-serif; 
                                          margin: 0; 
                                          padding: 20px; 
                                          background-color: white;
                                          color: black;
                                        }
                                        .print-statement { 
                                          page-break-after: always; 
                                          padding: 20px; 
                                          box-sizing: border-box; 
                                          width: 100%; 
                                          max-width: 800px; 
                                          margin: 0 auto; 
                                        }
                                        .print-item-table { 
                                          width: 100%; 
                                          border-collapse: collapse; 
                                          margin-bottom: 20px; 
                                        }
                                        .print-item-table th, .print-item-table td { 
                                          border: 1px solid #cbd5e1; 
                                          padding: 8px; 
                                        }
                                        .print-item-table th { 
                                          background-color: #f1f5f9; 
                                          -webkit-print-color-adjust: exact; 
                                          color-adjust: exact;
                                        }
                                      </style>
                                    </head>
                                    <body>
                                      ${printContents}
                                    </body>
                                  </html>
                                `);
                                printWindow.document.close();
                                printWindow.focus();
                                
                                setTimeout(() => {
                                  printWindow.print();
                                }, 300);
                              }, 50);
                            }}
                            style={{ backgroundColor: '#3b82f6', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            인쇄 시작
                          </button>
                          <button 
                            onClick={() => setPrintConfig(null)}
                            style={{ backgroundColor: '#94a3b8', color: '#fff', border: 'none', padding: '6px 16px', borderRadius: '4px', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            취소
                          </button>
                        </div>
                      )}
                      
                      {/* Mobile Header Row / Desktop Action Row end */}

                      {!isCollapsed && (
                        <div style={{ padding: isMobileView ? '12px' : '16px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', fontSize: '0.8rem', color: '#64748b', flexWrap: 'wrap', gap: '4px' }}>
                          <span>{isMobileView ? '' : '출고: '}{order.outWarehouse} → {isMobileView ? '' : '입고: '}{order.inWarehouse}</span>
                          <span style={{ fontWeight: 700, color: '#2563eb' }}>{isMobileView ? '' : '담당: '}{order.manager}</span>
                        </div>

                        {/* Hide header row on mobile */}
                        {!isMobileView && (
                          <div style={{ display: 'grid', gridTemplateColumns: '100px 120px 1fr 100px 100px', gap: '12px', padding: '8px 12px', backgroundColor: '#f8fafc', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 700, color: '#475569', marginBottom: '8px', alignItems: 'center' }}>
                            <span style={{ whiteSpace: 'nowrap' }}>No. (체크)</span>
                            <span style={{ whiteSpace: 'nowrap' }}>카테고리</span>
                            <span style={{ whiteSpace: 'nowrap' }}>품목명</span>
                            <span style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>수량</span>
                            <span style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>창고 이동</span>
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: isMobileView ? '6px' : '4px' }}>
                          {(order.items || parsedItems).map((item, iIdx) => {
                            const key = `${order.id}-${iIdx}`;
                            const isProcessed = key in processedItems ? Boolean(processedItems[key]) : Boolean(item.loaded);
                            const feedback = stockFeedback[key];
                            
                            if (isMobileView) {
                              return (
                                <div key={iIdx} onClick={() => handleItemMove(order, item, iIdx)} style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '9px 11px',
                                  backgroundColor: isProcessed ? '#1e293b' : '#f8fafc',
                                  border: isProcessed ? '1px solid #0f172a' : '1px solid #e2e8f0',
                                  borderRadius: '8px',
                                  cursor: 'pointer',
                                  transition: 'all 0.18s ease',
                                  position: 'relative',
                                  boxShadow: isProcessed ? '0 2px 6px rgba(15,23,42,0.15)' : 'none'
                                }}>
                                  {/* Left part: Checkbox + Category + Product Name */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1, minWidth: 0 }}>
                                    <input 
                                      type="checkbox" 
                                      checked={!!isProcessed} 
                                      onChange={() => handleItemMove(order, item, iIdx)} 
                                      onClick={(e) => e.stopPropagation()} 
                                      style={{ cursor: 'pointer', width: '16px', height: '16px', flexShrink: 0 }} 
                                    />
                                    <span style={{ 
                                      fontSize: '0.72rem', 
                                      padding: '2px 6px', 
                                      borderRadius: '4px', 
                                      backgroundColor: isProcessed ? 'rgba(255, 255, 255, 0.12)' : ((item.category || '기타') === '미등록상품' ? '#fee2e2' : '#e2e8f0'), 
                                      color: isProcessed ? '#93c5fd' : getCategoryColor(item.category || '기타'), 
                                      fontWeight: 800,
                                      flexShrink: 0,
                                      whiteSpace: 'nowrap'
                                    }}>
                                      {item.category || '기타'}
                                    </span>
                                    <span 
                                      onClick={(e) => handleShowStock(e, order, item, iIdx)}
                                      title="클릭 시 재고 확인"
                                      style={{ 
                                        fontWeight: 800, 
                                        color: isProcessed ? '#94a3b8' : '#1e293b', 
                                        fontSize: '1.02rem',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        textDecoration: isProcessed ? 'line-through' : 'none'
                                      }}
                                    >
                                      {item.name}
                                    </span>
                                  </div>

                                  {/* Right part: Quantity + Status Badge + Stock Button */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                    <span style={{ fontWeight: 800, color: isProcessed ? '#fbbf24' : '#2563eb', fontSize: '1.02rem', whiteSpace: 'nowrap' }}>
                                      {item.qty.toLocaleString()}개
                                    </span>
                                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                                      {isProcessed ? (
                                        <span 
                                          style={{ fontSize: '0.78rem', backgroundColor: '#10b981', color: '#ffffff', padding: '3px 7px', borderRadius: '4px', fontWeight: 800, whiteSpace: 'nowrap', cursor: 'pointer' }}
                                          onClick={(e) => { e.stopPropagation(); handleItemMove(order, item, iIdx); }}
                                          title="상차 취소"
                                        >
                                          완료
                                        </span>
                                      ) : (
                                        <span 
                                          style={{ fontSize: '0.78rem', border: '1px solid #3b82f6', backgroundColor: '#eff6ff', color: '#2563eb', padding: '3px 6px', borderRadius: '4px', fontWeight: 800, whiteSpace: 'nowrap', cursor: 'pointer' }}
                                          onClick={(e) => { e.stopPropagation(); handleItemMove(order, item, iIdx); }}
                                        >
                                          상차
                                        </span>
                                      )}
                                      <span 
                                        style={{ fontSize: '0.78rem', border: isProcessed ? '1px solid #475569' : '1px solid #cbd5e1', backgroundColor: isProcessed ? 'rgba(255,255,255,0.08)' : '#ffffff', color: isProcessed ? '#cbd5e1' : '#64748b', padding: '3px 6px', borderRadius: '4px', fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer' }}
                                        onClick={(e) => handleShowStock(e, order, item, iIdx)}
                                        title="재고 상태 확인"
                                      >
                                        재고
                                      </span>
                                      <span 
                                        style={{ fontSize: '0.78rem', border: '1px solid #f59e0b', backgroundColor: isProcessed ? 'rgba(245,158,11,0.1)' : '#fffbeb', color: '#d97706', padding: '3px 6px', borderRadius: '4px', fontWeight: 700, whiteSpace: 'nowrap', cursor: 'pointer' }}
                                        onClick={(e) => { e.stopPropagation(); onOpenInventoryMismatch && onOpenInventoryMismatch(order.outWarehouse, item.name); }}
                                      >
                                        불일치
                                      </span>
                                    </div>
                                  </div>
                                  
                                  {feedback && (
                                    <div style={{ 
                                      position: 'absolute', 
                                      bottom: 'calc(100% + 7px)', 
                                      right: 0, 
                                      backgroundColor: '#090d16', 
                                      color: '#38bdf8', 
                                      padding: '5px 12px', 
                                      borderRadius: '8px', 
                                      fontSize: '0.94rem', 
                                      fontWeight: 900, 
                                      whiteSpace: 'nowrap', 
                                      zIndex: 100, 
                                      border: '2px solid #38bdf8', 
                                      boxShadow: '0 6px 18px rgba(0,0,0,0.65), 0 0 12px rgba(56, 189, 248, 0.45)', 
                                      pointerEvents: 'none',
                                      letterSpacing: '-0.3px'
                                    }}>
                                      {feedback}
                                      <div style={{
                                        position: 'absolute',
                                        bottom: '-6px',
                                        right: '18px',
                                        width: 0,
                                        height: 0,
                                        borderLeft: '6px solid transparent',
                                        borderRight: '6px solid transparent',
                                        borderTop: '6px solid #38bdf8'
                                      }} />
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            return (
                              <div key={iIdx} onClick={() => handleItemMove(order, item, iIdx)} style={{ display: 'grid', gridTemplateColumns: '100px 120px 1fr 100px 100px', gap: '12px', padding: '8px 12px', borderBottom: '1px solid #f1f5f9', fontSize: '0.9rem', cursor: 'pointer', backgroundColor: isProcessed ? '#f0fdf4' : 'transparent', transition: 'all 0.2s', position: 'relative', alignItems: 'center' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  <span style={{ color: '#94a3b8' }}>{iIdx + 1}</span>
                                  <input type="checkbox" checked={!!isProcessed} onChange={() => handleItemMove(order, item, iIdx)} onClick={(e) => e.stopPropagation()} style={{ cursor: 'pointer' }} />
                                </div>
                                <span style={{ color: getCategoryColor(item.category || '기타'), fontWeight: 600 }}>{item.category || '기타'}</span>
                                <span style={{ fontWeight: 700, color: (item.category || '기타') === '미등록상품' ? '#ef4444' : (isProcessed ? '#94a3b8' : '#1e293b'), textDecoration: isProcessed ? 'line-through' : 'none', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  {item.name}
                                  <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>
                                    (출고창고 재고: {(() => {
                                      const prod = products.find(p => p.name === item.name || p.abbreviation === item.name);
                                      const initialStock = prod?.initialStock || 0;
                                      const itemOutWh = resolveOrderItemOutWarehouse({ order, item, warehouses });
                                      const currentStock = initialStock + (inventory[itemOutWh]?.[item.name] || 0);
                                      return currentStock.toLocaleString();
                                    })()}개)
                                  </span>
                                </span>
                                <span style={{ textAlign: 'right', fontWeight: 800, color: '#1e293b' }}>{item.qty.toLocaleString()}</span>
                                <div style={{ textAlign: 'center', position: 'relative' }}>
                                    <div style={{ display: 'flex', gap: '4px', justifyContent: 'center', alignItems: 'center' }}>
                                      {isProcessed ? (
                                        <CheckCircle2 
                                          size={18} 
                                          color="#22c55e" 
                                          style={{ cursor: 'pointer' }}
                                          onClick={(e) => { e.stopPropagation(); handleItemMove(order, item, iIdx); }}
                                          title="상차 취소"
                                        />
                                      ) : (
                                        <span 
                                          style={{ fontSize: '0.7rem', color: '#3b82f6', border: '1px solid #3b82f6', padding: '2px 4px', borderRadius: '4px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                          onClick={(e) => { e.stopPropagation(); handleItemMove(order, item, iIdx); }}
                                        >
                                          상차
                                        </span>
                                      )}
                                      <span 
                                        style={{ fontSize: '0.7rem', color: '#f59e0b', border: '1px solid #f59e0b', padding: '2px 4px', borderRadius: '4px', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                        onClick={(e) => { e.stopPropagation(); onOpenInventoryMismatch && onOpenInventoryMismatch(order.outWarehouse, item.name); }}
                                      >
                                        불일치
                                      </span>
                                    </div>
                                  {feedback && <div style={{ position: 'absolute', top: '-25px', right: '0', backgroundColor: '#1e293b', color: '#fff', padding: '2px 8px', borderRadius: '4px', fontSize: '0.75rem', whiteSpace: 'nowrap', zIndex: 10 }}>{feedback}</div>}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          {order.memo ? <div style={{ fontSize: '0.82rem', color: '#ef4444', fontStyle: 'italic' }}><span style={{ fontWeight: 700 }}>[메모]</span> {order.memo}</div> : <div />}
                          <div style={{ fontSize: '0.95rem', fontWeight: 800, color: isMobileView ? '#1e293b' : '#1e3a8a' }}>합계 수량: <span style={{ color: '#2563eb', fontSize: '1.1rem' }}>{totalQty.toLocaleString()}</span></div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              {isMobileView && <div style={{ height: '160px', flexShrink: 0, width: '100%', pointerEvents: 'none' }} />}
              </>
              ) : (
                <div style={{ textAlign: 'center', padding: '100px 0', color: '#64748b', border: isMobileView ? '2px dashed #cbd5e1' : '2px dashed #f1f5f9', borderRadius: '16px', backgroundColor: isMobileView ? '#ffffff' : 'transparent' }}>수주 내역이 없습니다.</div>
              )}
            </div>
          </div>
        )}
      </div>
      </div>

      {/* Print Only Container (Hidden from main UI, used as a template) */}
      {printConfig && (
        <div className="print-only-container" style={{ display: 'none' }}>
          {Array.from({ length: printConfig.copies }).map((_, i) => (
            <div key={i} className="print-statement">
              <div className="print-header">
                <h1 style={{ textAlign: 'center', fontSize: '24px', marginBottom: '20px' }}>
                  수 주 서 
                  <span style={{ fontSize: '14px', marginLeft: '10px', color: '#64748b' }}>
                    ({i === 0 ? (printConfig.copies === 1 ? '수주서' : '공급자 보관용') : i === 1 ? '공급받는자용' : '기타 보관용'})
                  </span>
                </h1>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px', borderBottom: '2px solid #1e293b', paddingBottom: '10px' }}>
                  <div>
                    <div style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '8px' }}>수주일자: {printConfig.order.date}</div>
                    <div style={{ fontSize: '16px' }}>거래처: <span style={{ fontWeight: 'bold', fontSize: '18px' }}>{printConfig.order.partner}</span> 귀하</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div>담당자: {printConfig.order.manager}</div>
                    <div>출고/입고: {printConfig.order.outWarehouse} / {printConfig.order.inWarehouse}</div>
                  </div>
                </div>
              </div>
              <table className="print-item-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '20px' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f1f5f9' }}>
                    <th style={{ border: '1px solid #cbd5e1', padding: '8px', width: '50px' }}>No</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '8px' }}>품목명</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '8px', width: '100px' }}>수량</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '8px', width: '150px' }}>합계</th>
                  </tr>
                </thead>
                <tbody>
                  {(printConfig.order.items || parseOrderItems(printConfig.order.itemsText)).map((item, idx) => {
                    const itemPrice = item.price || (() => {
                      const prod = products.find(p => p.name === item.name || p.abbreviation === item.name);
                      return prod ? (prod.salesPriceSingle || prod.salesPrice || 0) : 0;
                    })();
                    const total = itemPrice * item.qty;
                    return (
                      <tr key={idx}>
                        <td style={{ border: '1px solid #cbd5e1', padding: '8px', textAlign: 'center' }}>{idx + 1}</td>
                        <td style={{ border: '1px solid #cbd5e1', padding: '8px', fontWeight: 'bold' }}>{item.name}</td>
                        <td style={{ border: '1px solid #cbd5e1', padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>{item.qty.toLocaleString()}</td>
                        <td style={{ border: '1px solid #cbd5e1', padding: '8px', textAlign: 'right', fontWeight: 'bold' }}>{total.toLocaleString()}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #1e293b', paddingTop: '10px', fontSize: '16px' }}>
                <div>비고: {printConfig.order.memo}</div>
                <div style={{ fontWeight: 'bold', display: 'flex', flexDirection: 'column', gap: '4px', textAlign: 'right' }}>
                  <div>총 수주수량: {(printConfig.order.items || parseOrderItems(printConfig.order.itemsText)).reduce((sum, it) => sum + it.qty, 0).toLocaleString()}</div>
                  <div>총 합계금액: {(printConfig.order.items || parseOrderItems(printConfig.order.itemsText)).reduce((sum, it) => {
                    const price = it.price || (() => {
                      const prod = products.find(p => p.name === it.name || p.abbreviation === it.name);
                      return prod ? (prod.salesPriceSingle || prod.salesPrice || 0) : 0;
                    })();
                    return sum + (price * it.qty);
                  }, 0).toLocaleString()}원</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <style>{`
        .loading-status-filters > button { white-space: nowrap; }

        @media (max-width: 390px) {
          .loading-order-card-header { flex-wrap: wrap; }
          .loading-order-card-identity { flex-basis: 100%; }
          .loading-order-card-actions { margin-inline-start: auto; }
        }

        /* Mobile specific overrides for OrderList */
        @media (max-width: 768px) {
          .mobile-work-page > .account-header {
            border-radius: 0 !important;
          }

          .mobile-work-page > .purchase-modal-body {
            padding: 8px 8px 0 8px !important;
            gap: 8px !important;
            background-color: #f8fafc !important;
            flex: 1 1 0% !important;
            min-height: 0 !important;
            height: auto !important;
            max-height: none !important;
            overflow: hidden !important;

            display: flex !important;
            flex-direction: column !important;
            min-height: 0 !important;
            box-sizing: border-box !important;
          }
          
          
          /* Custom ultra-thin webkit scrollbar */
          ::-webkit-scrollbar {
            width: 4px !important;
            height: 4px !important;
          }
          ::-webkit-scrollbar-track {
            background: transparent !important;
          }
          ::-webkit-scrollbar-thumb {
            background: rgba(255, 255, 255, 0.15) !important;
            border-radius: 2px !important;
          }
          ::-webkit-scrollbar-thumb:hover {
            background: rgba(255, 255, 255, 0.3) !important;
          }
        }
      `}</style>
      <ConfirmDialogModal {...confirmDialogProps} />
    </WindowModal>
  );
};

export default OrderList;
