import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Plus, Search, Trash2, Printer, Save, Wallet, BookOpen, RefreshCw, X, Calendar, ChevronUp, ChevronDown, Lock } from 'lucide-react';
import { format } from 'date-fns';
import WindowModal from './WindowModal';
import PartnerSearchInput from './PartnerSearchInput';
import ConfirmDialogModal, { useConfirmDialog } from './common/ConfirmDialogModal';
import { matchesInitialSound, convertEnToKo } from '../utils/koreanUtils';
import { getStaffWarehouse, isMainWarehouse } from '../utils/warehouseUtils';
import {
  allocateUniqueNumericId,
  computePartnerDayInvoiceNavigation,
  isPureDepositSalesInvoice,
  isInvoiceOwnedByUser,
  isOtherStaffInvoiceLocked,
  resolveInvoiceIssuerMeta,
  resolveInvoiceForDateNavigation,
  resolveDefaultOutboundWarehouse,
  resolveDefaultInboundWarehouse,
  isOrderDeliveryInvoice,
  selectOwnDirectInvoiceForPartner
} from '../utils/orderWarehouseUtils';
import './PurchaseInvoice.css';
import './SalesManagementCommon.css';
import { addDays, DateNavButton } from '../utils/dateNavigationUtils';
import { saveBundle } from '../utils/bundleSyncManager';
import { withoutSecrets } from '../auth/sanitize';
import {
  resolvePartnerProductPrice,
  resolveAutoItemPrice,
  upsertPartnerSpecialPrices
} from '../utils/specialPriceUtils';
import { getMobileSettings } from '../utils/mobileSettings';
import { printMobileReceipt } from '../utils/receiptPrinter';
import { buildSalesInvoiceReceiptData } from '../utils/thermalPrinter/escposRaster';
import { printReceiptData, classifyPrinterError } from '../utils/thermalPrinter/bluetoothPrinter';

const SalesInvoice = ({ onClose, products, partners, staffList, onSave, salesInvoices = [], editingInvoice = null, onOpenLedger, onOpenDepositSlip, onDeleteInvoice, onPrintTaxInvoice, zIndex, selectedDate, currentUser, warehouses = [], specialPrices = [], setSpecialPrices, inventory = [], warnNoStock = true, saveMode = 'auto', themeColor: propThemeColor }) => {
  const { confirm: openConfirm, dialogProps: confirmDialogProps } = useConfirmDialog();
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showReceiptSignature, setShowReceiptSignature] = useState(() => {
    try {
      const ms = getMobileSettings();
      return ms.showReceiptSignature !== false;
    } catch {
      return true;
    }
  });
  const [defaultReceiptPrinter, setDefaultReceiptPrinter] = useState(() => {
    try {
      return getMobileSettings().defaultReceiptPrinter || null;
    } catch {
      return null;
    }
  });
  const [btPrintState, setBtPrintState] = useState({ status: 'idle', title: '', message: '', code: '', bytesSent: 0 });
  const [specialPriceToast, setSpecialPriceToast] = useState('');
  const [focusedPriceItemId, setFocusedPriceItemId] = useState(null);
  const specialPricesRef = useRef(specialPrices);
  specialPricesRef.current = specialPrices;
  const specialPriceToastTimerRef = useRef(null);
  const pendingItemSaveRef = useRef(null);
  const itemSaveTimerRef = useRef(null);
  const autoSaveSeqRef = useRef(0);
  const handleAutoSaveRef = useRef(null);

  useEffect(() => {
    const handleSettingsChange = (e) => {
      if (e.detail && typeof e.detail.showReceiptSignature !== 'undefined') {
        setShowReceiptSignature(e.detail.showReceiptSignature !== false);
      }
      if (e.detail && typeof e.detail.defaultReceiptPrinter !== 'undefined') {
        setDefaultReceiptPrinter(e.detail.defaultReceiptPrinter || null);
      }
    };
    window.addEventListener('linkerx_mobile_settings_changed', handleSettingsChange);
    return () => window.removeEventListener('linkerx_mobile_settings_changed', handleSettingsChange);
  }, []);

  const companyInfo = (() => {
    try {
      const cid = currentUser?.companyId;
      if (!cid) return {};
      const raw = localStorage.getItem(`systemSettings_${cid}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed.company || parsed || {};
      }
    } catch (e) {}
    return {};
  })();
  const mainWH = resolveDefaultOutboundWarehouse({ warehouses });
  
  // Resolve user's assigned warehouse (vehicle or warehouse) safely
  const userWH = resolveDefaultInboundWarehouse({ currentUser, staffList, warehouses }) || getStaffWarehouse(currentUser?.name, staffList, warehouses, currentUser);

  const staffWH = currentUser?.warehouse || (staffList.find(s => s.name === currentUser?.name)?.warehouse) || '통영';

  // Show ALL staff's active invoices for the same (partner, date) so navigation displays 2/1, 2/2, 3/3 across staff.
  const mySalesInvoices = useMemo(
    () => (salesInvoices || []).filter(inv => inv && inv.isDeleted !== true && inv.status !== 'deleted'),
    [salesInvoices]
  );

  // Theme color state
  const themeColor = propThemeColor || '#3b82f6';

  // Track which invoice in the day's stack we are looking at
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [partnerDayInvoices, setPartnerDayInvoices] = useState([]);
  const [pendingNewInvoice, setPendingNewInvoice] = useState(null);

  const [saveStatus, setSaveStatus] = useState(''); // 'saving', 'saved', ''
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showDateVehicle, setShowDateVehicle] = useState(false); // 날짜와 차량 선택 가리기/펼치기 (기본값: 가리기)
  const [searchType, setSearchType] = useState('name'); // 'name', 'abbr', 'code', 'all'

  // ─── 컬럼 너비 (localStorage 복원) ───
  const COL_STORAGE_KEY = 'salesInvoice_colWidths';
  const DEFAULT_COL_WIDTHS = { name: 160, spec: 90, qty: 70, stock: 80, price: 110, supply: 110, tax: 90, total: 110, del: 44 };
  const [colWidths, setColWidths] = useState(() => {
    try {
      const saved = localStorage.getItem(COL_STORAGE_KEY);
      return saved ? { ...DEFAULT_COL_WIDTHS, ...JSON.parse(saved) } : { ...DEFAULT_COL_WIDTHS };
    } catch { return { ...DEFAULT_COL_WIDTHS }; }
  });

  const resizingCol = useRef(null);   // 현재 드래그 중인 열 key
  const resizeStartX = useRef(0);     // 드래그 시작 X
  const resizeStartW = useRef(0);     // 드래그 시작 시 열 너비
  const tableRef = useRef(null);

  const MIN_COL_W = 40;

  const onResizeMouseDown = useCallback((e, colKey) => {
    e.preventDefault();
    resizingCol.current = colKey;
    resizeStartX.current = e.clientX;
    resizeStartW.current = colWidths[colKey];

    const onMove = (mv) => {
      const delta = mv.clientX - resizeStartX.current;
      const newW = Math.max(MIN_COL_W, resizeStartW.current + delta);
      setColWidths(prev => ({ ...prev, [resizingCol.current]: newW }));
    };

    const onUp = () => {
      setColWidths(prev => {
        const next = { ...prev };
        localStorage.setItem(COL_STORAGE_KEY, JSON.stringify(next));
        return next;
      });
      resizingCol.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [colWidths]);

  const getInitialPaymentList = (inv) => {
    if (Array.isArray(inv?.paymentList) && inv.paymentList.length > 0) {
      return inv.paymentList;
    }
    const hasPayment = (Number(inv?.receivedAmount) > 0) || (Number(inv?.discount) > 0) ||
      (inv?.payments && (inv.payments.cash > 0 || inv.payments.account > 0 || inv.payments.card > 0 || inv.payments.bill > 0));
    if (hasPayment) {
      return [{
        id: inv?.id ? Number(inv.id) : Date.now(),
        date: inv?.date || format(new Date(), 'yyyy-MM-dd'),
        cash: Number(inv?.payments?.cash) || 0,
        account: Number(inv?.payments?.account) || 0,
        card: Number(inv?.payments?.card) || 0,
        bill: Number(inv?.payments?.bill) || 0,
        totalAmount: Number(inv?.receivedAmount) || 0,
        discount: Number(inv?.discount) || 0,
        memo: inv?.memo || (inv?.isDepositOnly ? '입금전표' : '수금'),
        createdAt: inv?.createdAt || new Date().toISOString(),
        creator: inv?.creator || '시스템'
      }];
    }
    return [];
  };

  const [invoiceData, setInvoiceData] = useState(() => {
    if (editingInvoice) {
      const initialPayments = editingInvoice.payments || { cash: 0, account: 0, card: 0, bill: 0 };
      const initialPaymentList = getInitialPaymentList(editingInvoice);
      const issuerMeta = resolveInvoiceIssuerMeta(editingInvoice, { staffList, warehouses, mainWH });
      const rawItems = editingInvoice.items;
      const safeItems = Array.isArray(rawItems) ? rawItems : (rawItems && typeof rawItems === 'object' ? Object.values(rawItems) : []);
      return {
        ...editingInvoice,
        manager: issuerMeta.manager || editingInvoice.manager || currentUser?.name || '',
        warehouse: editingInvoice.warehouse || issuerMeta.warehouse || userWH,
        creator: issuerMeta.creatorLabel || editingInvoice.creator || currentUser?.name || '시스템',
        issueSource: editingInvoice.issueSource || (isOrderDeliveryInvoice(editingInvoice) ? 'order_delivery' : 'direct_sales'),
        items: safeItems,
        payments: initialPayments,
        paymentList: initialPaymentList
      };
    }
    return {
      id: Date.now(),
      date: (() => {
        if (selectedDate && typeof selectedDate === 'string') return selectedDate;
        const d = (selectedDate instanceof Date && !isNaN(selectedDate.getTime())) ? selectedDate : new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })(),
      partner: '',
      warehouse: userWH,
      manager: currentUser?.name || staffList[0]?.name || '',
      items: [],
      receivedAmount: 0,
      payments: { cash: 0, account: 0, card: 0, bill: 0 },
      paymentList: [],
      discount: 0,
      issueSource: 'direct_sales',
      skipAutoTransfer: false,
      autoTransferFrom: null,
      creator: currentUser?.name || '시스템',
      creatorUid: currentUser?.authUid || '',
      creatorUserId: currentUser?.userId || ''
    };
  });

  const currentPartner = partners.find(p => p.name === invoiceData.partner);
  const hideAmount = currentPartner?.hideAmountInInvoice || false;

  const isOtherStaffLocked = isOtherStaffInvoiceLocked({
    invoice: invoiceData,
    currentUser,
    savedInvoices: mySalesInvoices
  });
  const activeIssuerMeta = resolveInvoiceIssuerMeta(invoiceData, { staffList, warehouses, mainWH });

  const isDepositOnly = Boolean(
    invoiceData?.isDepositOnly ||
    (!invoiceData?.items?.length && (invoiceData?.receivedAmount > 0 || invoiceData?.memo === '입금전표' || invoiceData?.type === 'deposit'))
  );

  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingPaymentSlipId, setEditingPaymentSlipId] = useState(null);
  const [tempPaymentState, setTempPaymentState] = useState(null);

  const launchSeparateDepositSlip = () => {
    if (onOpenDepositSlip) {
      onOpenDepositSlip({
        partner: invoiceData.partner || '',
        date: invoiceData.date || todayStr,
        manager: invoiceData.manager || currentUser?.name || '',
        warehouse: invoiceData.warehouse || userWH,
        isEdit: false
      });
    }
  };

  const editingInvoicePropRef = useRef(null);
  const editingInvoiceIdRef = useRef(editingInvoice?.id || null);

  useEffect(() => {
    if (editingInvoice) {
      if (editingInvoicePropRef.current === editingInvoice && String(editingInvoiceIdRef.current) === String(editingInvoice.id)) {
        return;
      }
      editingInvoicePropRef.current = editingInvoice;
      editingInvoiceIdRef.current = editingInvoice.id;

      const rawItems = editingInvoice.items;
      const safeItems = Array.isArray(rawItems) ? rawItems : (rawItems && typeof rawItems === 'object' ? Object.values(rawItems) : []);
      const isAlreadySaved = salesInvoices.some(si => String(si.id) === String(editingInvoice.id));
      const isDep = Boolean(
        editingInvoice.isDepositOnly || 
        (!safeItems.length && (editingInvoice.receivedAmount > 0 || editingInvoice.memo === '입금전표' || editingInvoice.type === 'deposit'))
      );
      const initialPayments = editingInvoice.payments || { cash: 0, account: 0, card: 0, bill: 0 };
      const initialPaymentList = getInitialPaymentList(editingInvoice);
      let nextData = { 
        ...editingInvoice, 
        items: safeItems,
        payments: initialPayments,
        paymentList: initialPaymentList,
        isDepositOnly: isDep,
        issueSource: editingInvoice.issueSource || (isOrderDeliveryInvoice(editingInvoice) ? 'order_delivery' : 'direct_sales'),
        memo: isDep ? (editingInvoice.memo || '입금전표') : (editingInvoice.memo || '')
      };
      
      if (!isAlreadySaved) {
        const targetMgr = currentUser?.name || editingInvoice.manager || '';
        nextData = {
          ...nextData,
          manager: targetMgr,
          warehouse: editingInvoice.warehouse || userWH || getStaffWarehouse(targetMgr, staffList, warehouses, currentUser),
          creator: currentUser?.name || editingInvoice.creator || '시스템',
          creatorUid: editingInvoice.creatorUid || currentUser?.authUid || '',
          creatorUserId: editingInvoice.creatorUserId || currentUser?.userId || ''
        };
      }
      setInvoiceData(nextData);
      if (!isDep && nextData.partner && (nextData.isFromOrder || !isAlreadySaved)) {
        setPendingNewInvoice(nextData);
      } else {
        setPendingNewInvoice(null);
      }

      if (isDep && editingInvoice.partner) {
        setEditingPaymentSlipId(initialPaymentList[0]?.id || null);
        const slip = initialPaymentList[0] || {};
        const slipTotal = (Number(slip.totalAmount) || 0) + (Number(slip.discount) || 0);
        const currentPayTotal = (Number(editingInvoice.receivedAmount) || 0) + (Number(editingInvoice.discount) || 0);
        const targetTotal = slipTotal > 0 ? slipTotal : (currentPayTotal > 0 ? currentPayTotal : 0);
        setTempPaymentState({
          date: editingInvoice.date || format(new Date(), 'yyyy-MM-dd'),
          targetTotal: targetTotal,
          payments: {
            cash: Number(editingInvoice.payments?.cash || slip.cash) || 0,
            account: Number(editingInvoice.payments?.account || slip.account) || 0,
            card: Number(editingInvoice.payments?.card || slip.card) || 0,
            bill: Number(editingInvoice.payments?.bill || slip.bill) || 0
          },
          discount: Number(editingInvoice.discount || slip.discount) || 0,
          memo: editingInvoice.memo || '입금전표'
        });
        setIsPaymentModalOpen(true);
      }

    } else {
      editingInvoicePropRef.current = null;
      editingInvoiceIdRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingInvoice, currentUser, userWH]);

  useEffect(() => {
    if (!pendingNewInvoice) return;
    const curPartner = String(invoiceData?.partner || '').trim();
    const curDate = String(invoiceData?.date || '').trim();
    if (
      String(pendingNewInvoice.partner || '').trim() !== curPartner ||
      String(pendingNewInvoice.date || '').trim() !== curDate
    ) {
      setPendingNewInvoice(null);
      return;
    }
    const alreadySaved = mySalesInvoices.some(
      (inv) => !isPureDepositSalesInvoice(inv) && String(inv.id) === String(pendingNewInvoice.id)
    );
    if (alreadySaved) {
      setPendingNewInvoice(null);
      return;
    }
    if (String(invoiceData?.id) === String(pendingNewInvoice.id) && invoiceData !== pendingNewInvoice) {
      setPendingNewInvoice(invoiceData);
    }
  }, [invoiceData, mySalesInvoices, pendingNewInvoice]);

  const dayNav = useMemo(
    () => computePartnerDayInvoiceNavigation({
      savedInvoices: mySalesInvoices,
      partner: invoiceData.partner,
      date: invoiceData.date,
      currentInvoice: invoiceData,
      pendingDraft: pendingNewInvoice
    }),
    [mySalesInvoices, invoiceData.partner, invoiceData.date, invoiceData.id, pendingNewInvoice]
  );

  useEffect(() => {
    setPartnerDayInvoices(dayNav.slots);
    setCurrentIndex(dayNav.slotIndex);
  }, [salesInvoices, invoiceData.id, invoiceData.partner, invoiceData.date, invoiceData.items?.length, editingInvoice, pendingNewInvoice?.id]);

  const productByIdMap = useMemo(() => {
    const map = new Map();
    (products || []).forEach(p => {
      if (p && p.id !== undefined && p.id !== null) map.set(String(p.id).trim(), p);
    });
    return map;
  }, [products]);

  const productByNameMap = useMemo(() => {
    const map = new Map();
    (products || []).forEach(p => {
      const nameKey = String(p?.name || '').trim();
      if (nameKey && !map.has(nameKey)) map.set(nameKey, p);
    });
    return map;
  }, [products]);

  const partnerSpecialPriceIndex = useMemo(() => {
    const byProductId = new Map();
    const byProductName = new Map();
    const cleanPartnerName = String(invoiceData.partner || '').trim();
    const partnerId = currentPartner?.id !== undefined && currentPartner?.id !== null ? String(currentPartner.id).trim() : '';
    if (!cleanPartnerName && !partnerId) return { byProductId, byProductName };

    const scoreMapId = new Map();
    const scoreMapName = new Map();

    (specialPrices || []).forEach((sp, idx) => {
      if (!sp) return;
      const spPartnerId = sp.partnerId !== undefined && sp.partnerId !== null ? String(sp.partnerId).trim() : '';
      const spPartnerName = String(sp.partnerName || '').trim();
      const partnerMatch = (partnerId && spPartnerId) ? spPartnerId === partnerId : Boolean(cleanPartnerName && spPartnerName && spPartnerName === cleanPartnerName);
      if (!partnerMatch) return;
      const ts = Date.parse(sp.updatedAt || sp.createdAt || '') || 0;
      const score = ts > 0 ? ts : idx;

      const spProdId = sp.productId !== undefined && sp.productId !== null ? String(sp.productId).trim() : '';
      const spProdName = String(sp.productName || '').trim();
      if (spProdId && (!byProductId.has(spProdId) || score >= scoreMapId.get(spProdId))) {
        byProductId.set(spProdId, sp);
        scoreMapId.set(spProdId, score);
      }
      if (spProdName && (!byProductName.has(spProdName) || score >= scoreMapName.get(spProdName))) {
        byProductName.set(spProdName, sp);
        scoreMapName.set(spProdName, score);
      }
    });

    return { byProductId, byProductName };
  }, [invoiceData.partner, currentPartner?.id, specialPrices]);

  // Calculate previous outstanding balance for the current partner
  const getPreviousBalance = () => {
    if (!invoiceData.partner || !currentPartner) return 0;
    return Number(currentPartner.receivables || 0);
  };

  const previousBalance = getPreviousBalance();
  const currentItems = Array.isArray(invoiceData.items) ? invoiceData.items : [];
  const totalAmount = currentItems.reduce((sum, item) => sum + (Number(item?.total) || 0), 0);
  const totalQty = currentItems.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0);
  const finalBalance = previousBalance + totalAmount - (Number(invoiceData.receivedAmount) || 0) - (Number(invoiceData.discount) || 0);
  const outstandingBalance = totalAmount - (Number(invoiceData.receivedAmount) || 0) - (Number(invoiceData.discount) || 0);

  const handleClearAllItems = async () => {
    const confirmed = await openConfirm({
      title: '품목 전체 삭제 확인',
      message: '품목전체를 삭제하시겠습니까?',
      confirmText: '삭제',
      cancelText: '취소',
      variant: 'danger'
    });
    if (!confirmed) return;
    
    // 기존에 저장된 전표인 경우 Firebase 서버 삭제 완료 후 화면 초기화
    const idToDelete = (currentIndex >= 0 && (partnerDayInvoices[currentIndex]?.id || partnerDayInvoices[currentIndex]?._docId || partnerDayInvoices[currentIndex]?.docId)) || invoiceData.id || invoiceData._docId || invoiceData.docId;
    const isSavedInvoice = Boolean(idToDelete && (salesInvoices || []).some(si => si && (String(si.id) === String(idToDelete) || String(si._docId || '') === String(idToDelete) || String(si.docId || '') === String(idToDelete))));
    if (isSavedInvoice && onDeleteInvoice) {
      const ok = await onDeleteInvoice(idToDelete);
      if (ok === false) return;
    }
    
    // 현재 화면의 품목 및 결제 정보 초기화
    setInvoiceData(prev => ({
      ...prev,
      id: Date.now(),
      items: [],
      receivedAmount: 0,
      payments: { cash: 0, account: 0, card: 0, bill: 0 },
      discount: 0,
      creator: currentUser?.name || '시스템'
    }));
    setPendingNewInvoice(null);
    setCurrentIndex(-1);
  };

  // Sync partner stack when date or partner changes is handled by the effect above
  // (lines 49-57) to ensure currentIndex is also updated correctly.

  const [searchItem, setSearchItem] = useState('');
  const [showProductSuggestions, setShowProductSuggestions] = useState(false);
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(0);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [productSelectedIndex, setProductSelectedIndex] = useState(-1);
  const productSearchRef = useRef(null);
  const productInputRef = useRef(null);
  const qtyInputRef = useRef(null);
  const productListRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (productSearchRef.current && !productSearchRef.current.contains(e.target)) {
        setShowProductSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handleCloseMenu = () => setIsMenuOpen(false);
    const timer = setTimeout(() => {
      document.addEventListener('click', handleCloseMenu);
    }, 10);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleCloseMenu);
    };
  }, [isMenuOpen]);

  const matchQty = searchItem.match(/\s*(\d+)$/);
  const searchQty = matchQty ? parseInt(matchQty[1], 10) : 1;
  const baseSearch = (matchQty && matchQty.index > 0 ? searchItem.substring(0, matchQty.index) : searchItem).trim();
  const cleanSearch = baseSearch;
  const convertedSearch = convertEnToKo(cleanSearch);

  const productSuggestions = cleanSearch
    ? (products || []).filter(p => {
        if (searchType === 'abbr') {
          return (p.abbreviation && matchesInitialSound(p.abbreviation, cleanSearch)) ||
                 matchesInitialSound(p.name, cleanSearch);
        }
        if (searchType === 'code') {
          return (p.barcode && String(p.barcode).includes(cleanSearch)) ||
                 (p.code && String(p.code).includes(cleanSearch));
        }
        const matchesOriginal = matchesInitialSound(p.name, cleanSearch) ||
          (p.abbreviation && matchesInitialSound(p.abbreviation, cleanSearch));
          
        const matchesConverted = convertedSearch && (
          matchesInitialSound(p.name, convertedSearch) ||
          (p.abbreviation && matchesInitialSound(p.abbreviation, convertedSearch))
        );
        
        return matchesOriginal || matchesConverted;
      })
    : [];

  useEffect(() => {
    setProductSelectedIndex(productSuggestions.length > 0 ? 0 : -1);
  }, [searchItem, showProductSuggestions]);

  useEffect(() => {
    if (productSelectedIndex !== -1 && productListRef.current) {
      const activeItem = productListRef.current.children[productSelectedIndex];
      if (activeItem) {
        activeItem.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [productSelectedIndex]);

  // ─── 재고 조회 헬퍼 함수 ───
  const getStockQty = (productId, warehouse) => {
    if (!productId || !warehouse) return null;
    
    // 1. 품목 리스트에서 해당 품목의 기초 재고 확인
    const product = products?.find(p => String(p.id) === String(productId));
    if (!product) return 0;
    const initialStock = Number(product.initialStock) || 0;
    
    // 2. inventory 객체에서 창고 및 품목 이름 기준으로 재고 변동량 확인
    let displayStock = 0;
    if (inventory && typeof inventory === 'object' && !Array.isArray(inventory)) {
      if (inventory[warehouse]) {
        displayStock = Number(inventory[warehouse][product.name]) || 0;
      }
    }
    
    // 3. 실제 현재고 = 기초재고 + 재고변동량 (매출, 매입, 이동, 조정 누적)
    return initialStock + displayStock;
  };

  const getStockBadge = (qty) => {
    if (qty === null) return { color: '#94a3b8', bg: '#f8fafc', label: null };
    if (qty < 0)      return { color: '#dc2626', bg: '#fff1f2', label: '⚠ 음수 재고' };
    if (qty === 0)    return { color: '#ef4444', bg: '#fef2f2', label: '⚠ 재고 없음' };
    if (qty <= 5)     return { color: '#f59e0b', bg: '#fffbeb', label: '⚠ 재고 부족' };
    return              { color: '#10b981', bg: '#f0fdf4', label: null };
  };

  const getProductDefaultPrice = (prod) => {
    return resolvePartnerProductPrice(
      prod,
      invoiceData?.partner,
      specialPricesRef.current,
      partners,
      products,
      salesInvoices
    ).price;
  };

  const hasSpecialPricePermission = () => {
    if (!currentUser) return false;
    if (currentUser.role === 'admin' || currentUser.role === 'super_admin' || currentUser.userId === 'admin' || currentUser.isAdmin) {
      return true;
    }
    if (currentUser.permissions?.['특별단가관리'] || currentUser.permissions?.특별단가관리) {
      return true;
    }
    const staff = staffList.find(s => s.userId === currentUser.userId || s.name === currentUser.name);
    if (staff && (staff.allowSpecialPriceSave || staff.permissions?.['특별단가관리'] || staff.permissions?.특별단가관리)) {
      return true;
    }
    if (currentUser.allowSpecialPriceSave) {
      return true;
    }
    return false;
  };

  const todayStr = format(new Date(), 'yyyy-MM-dd');

  const canIssuePastDateSlip = (() => {
    if (currentUser?.role === 'super_admin' || currentUser?.userId === 'admin') return true;
    const staff = (staffList || []).find(s => 
      (currentUser?.userId && s.userId === currentUser.userId) ||
      (currentUser?.id && String(s.id) === String(currentUser.id)) ||
      (currentUser?.name && s.name === currentUser.name)
    ) || currentUser;
    if (staff?.allowPastDateSlip !== undefined) return Boolean(staff.allowPastDateSlip);
    if (currentUser?.allowPastDateSlip !== undefined) return Boolean(currentUser.allowPastDateSlip);
    if (staff?.permissions?.['과거일자 전표발행'] !== undefined) return Boolean(staff.permissions['과거일자 전표발행']);
    if (currentUser?.permissions?.['과거일자 전표발행'] !== undefined) return Boolean(currentUser.permissions['과거일자 전표발행']);
    if (currentUser?.role === 'admin') return true;
    return false;
  })();

  const canIssuePastDateDeposit = (() => {
    if (currentUser?.role === 'super_admin' || currentUser?.userId === 'admin') return true;
    const staff = (staffList || []).find(s => 
      (currentUser?.userId && s.userId === currentUser.userId) ||
      (currentUser?.id && String(s.id) === String(currentUser.id)) ||
      (currentUser?.name && s.name === currentUser.name)
    ) || currentUser;
    if (staff?.allowPastDateDeposit !== undefined) return Boolean(staff.allowPastDateDeposit);
    if (currentUser?.allowPastDateDeposit !== undefined) return Boolean(currentUser.allowPastDateDeposit);
    if (staff?.permissions?.['과거일자 입금전표발행'] !== undefined) return Boolean(staff.permissions['과거일자 입금전표발행']);
    if (currentUser?.permissions?.['과거일자 입금전표발행'] !== undefined) return Boolean(currentUser.permissions['과거일자 입금전표발행']);
    if (currentUser?.role === 'admin') return true;
    return false;
  })();

  const showSpecialPriceNotice = (changedRecords) => {
    if (!Array.isArray(changedRecords) || changedRecords.length === 0) return;
    const first = changedRecords[0];
    const msg = changedRecords.length === 1
      ? `[${first.partnerName}] ${first.productName} 특별단가 ${Number(first.specialPrice).toLocaleString()}원 저장됨`
      : `[${first.partnerName}] 외 ${changedRecords.length}건 특별단가 저장됨`;
    setSpecialPriceToast(msg);
    if (specialPriceToastTimerRef.current) clearTimeout(specialPriceToastTimerRef.current);
    specialPriceToastTimerRef.current = setTimeout(() => setSpecialPriceToast(''), 3000);
  };

  const persistModifiedSpecialPrices = async (entries = [], sourceName = '매출전표') => {
    const companyId = currentUser?.companyId;
    if (!companyId || !Array.isArray(entries) || entries.length === 0) return;

    const { nextList, changedRecords } = upsertPartnerSpecialPrices({
      specialPrices: specialPricesRef.current || [],
      entries,
      partners,
      products,
      companyId,
      actorName: currentUser?.name || '시스템',
      sourceName
    });

    if (changedRecords.length === 0) return;

    specialPricesRef.current = nextList;
    if (typeof setSpecialPrices === 'function') {
      setSpecialPrices(nextList);
    }

    try {
      localStorage.setItem(`specialPrices_${companyId}`, JSON.stringify(nextList));
      if (currentUser?.isStaff && currentUser?.userId) {
        localStorage.setItem(`specialPrices_staff_${currentUser.userId}`, JSON.stringify(nextList));
      }
    } catch {}

    showSpecialPriceNotice(changedRecords);

    try {
      await saveBundle(companyId, 'specialPrices', withoutSecrets(nextList));
    } catch (err) {
      console.error(`Error saving special price from ${sourceName}:`, err);
    }
  };

  const handleSelectProduct = (prod) => {
    setSelectedProduct(prod);
    setSearchItem(prod.name);
    setPrice(getProductDefaultPrice(prod));
    setShowProductSuggestions(false);
    // Focus quantity input and select all text
    setTimeout(() => {
      if (qtyInputRef.current) {
        qtyInputRef.current.focus();
        qtyInputRef.current.select();
      }
    }, 10);
  };

  const handleClearProduct = () => {
    setSearchItem('');
    setSelectedProduct(null);
    setPrice(0);
    setShowProductSuggestions(false);
  };

  const handleAutoSave = async (updatedInv) => {
    // 수주로부터 전송되어 와서 아직 사용자가 [전표저장]을 누르지 않은 신규 전표는 자동저장하지 않음
    if (updatedInv?.isFromOrder || invoiceData?.isFromOrder) {
      return;
    }
    if (isOtherStaffLocked || isOtherStaffInvoiceLocked({ invoice: updatedInv, currentUser, savedInvoices: mySalesInvoices })) {
      return;
    }
    if (!canIssuePastDateSlip && updatedInv?.date && updatedInv.date < todayStr && (!editingInvoice || updatedInv.date !== editingInvoice.date)) {
      alert('과거일자 전표발행 권한이 없습니다. 당일 또는 미래일자만 발행할 수 있습니다.');
      return;
    }
    const seq = ++autoSaveSeqRef.current;
    const saved = await onSave(updatedInv, true);
    if (saved && saved.id && seq === autoSaveSeqRef.current && !pendingItemSaveRef.current) {
      setInvoiceData(prev => ({ ...prev, ...saved, items: saved.items || prev.items }));
    }
  };
  handleAutoSaveRef.current = handleAutoSave;

  const cancelPendingItemAutoSave = useCallback(() => {
    if (itemSaveTimerRef.current) {
      clearTimeout(itemSaveTimerRef.current);
      itemSaveTimerRef.current = null;
    }
    pendingItemSaveRef.current = null;
  }, []);

  const flushPendingItemAutoSave = useCallback(() => {
    if (itemSaveTimerRef.current) {
      clearTimeout(itemSaveTimerRef.current);
      itemSaveTimerRef.current = null;
    }
    const pendingInv = pendingItemSaveRef.current;
    if (!pendingInv) return;
    pendingItemSaveRef.current = null;
    if (typeof handleAutoSaveRef.current === 'function') {
      void handleAutoSaveRef.current(pendingInv);
    }
  }, []);

  const scheduleItemAutoSave = useCallback((updatedInv) => {
    pendingItemSaveRef.current = updatedInv;
    if (itemSaveTimerRef.current) {
      clearTimeout(itemSaveTimerRef.current);
    }
    itemSaveTimerRef.current = setTimeout(() => {
      itemSaveTimerRef.current = null;
      const toSave = pendingItemSaveRef.current;
      if (!toSave) return;
      pendingItemSaveRef.current = null;
      if (typeof handleAutoSaveRef.current === 'function') {
        void handleAutoSaveRef.current(toSave);
      }
    }, 800);
  }, []);

  useEffect(() => {
    return () => {
      flushPendingItemAutoSave();
    };
  }, [flushPendingItemAutoSave]);

  const handleCloseModal = useCallback(() => {
    flushPendingItemAutoSave();
    if (typeof onClose === 'function') onClose();
  }, [flushPendingItemAutoSave, onClose]);

  const handleManualSave = async () => {
    cancelPendingItemAutoSave();
    if (isSaving) return;
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 저장/수정할 수 없습니다.');
      return;
    }
    if (!invoiceData.partner) {
      alert('거래처를 선택해주세요.');
      return;
    }
    if (!canIssuePastDateSlip && invoiceData?.date && invoiceData.date < todayStr && (!editingInvoice || invoiceData.date !== editingInvoice.date)) {
      alert('과거일자 전표발행 권한이 없습니다. 당일 또는 미래일자만 발행할 수 있습니다.');
      return;
    }
    const hasItems = Array.isArray(invoiceData.items) && invoiceData.items.length > 0;
    if (!hasItems && !isDepositOnly) {
      alert('품목을 1개 이상 추가해주세요.');
      return;
    }

    setIsSaving(true);
    try {
      // 특별단가 자동 저장: 단가가 수정된 품목만 해당 거래처 특별단가로 일괄 기억
      if (invoiceData.partner && Array.isArray(invoiceData.items)) {
        const entries = invoiceData.items
          .map(item => {
            const prod = products?.find(p => String(p.id) === String(item.productId) || p.name === item.name);
            return (prod && item.price !== undefined && item.price !== null)
              ? { partner: invoiceData.partner, product: prod, newPrice: item.price }
              : null;
          })
          .filter(Boolean);
        if (entries.length > 0) {
          void persistModifiedSpecialPrices(entries, '매출전표');
        }
      }

      const saveInv = { ...invoiceData };
      await onSave(saveInv, false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleBrowseDate = (deltaDays) => {
    flushPendingItemAutoSave();
    const targetDate = addDays(invoiceData.date, deltaDays);
    if (!targetDate) return;
    setPendingNewInvoice(null);
    if (!invoiceData.partner) {
      setInvoiceData(prev => ({ ...prev, date: targetDate }));
      return;
    }
    const res = resolveInvoiceForDateNavigation({
      targetDate,
      partner: invoiceData.partner,
      savedInvoices: mySalesInvoices,
      currentUser,
      userWH,
      staffList,
      warehouses,
      mainWH,
      fallbackId: allocateUniqueNumericId(salesInvoices, Date.now())
    });
    setInvoiceData(res.invoice);
  };

  const handleDirectDateChange = async (newDate) => {
    flushPendingItemAutoSave();
    if (!newDate || newDate === invoiceData.date) return;
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 일자를 변경할 수 없습니다.');
      return;
    }
    if (!canIssuePastDateSlip && newDate < todayStr) {
      alert('과거일자 전표발행 권한이 없습니다.');
      return;
    }
    const isSavedCurrent = mySalesInvoices.some(
      si => si && (
        String(si.id) === String(invoiceData.id) ||
        (invoiceData._docId && String(si._docId || '') === String(invoiceData._docId))
      )
    );
    if (isSavedCurrent) {
      const confirmed = await openConfirm({
        title: '전표 일자 변경 확인',
        message: `이미 저장된 전표의 일자를\n${invoiceData.date} → ${newDate} 로 변경하시겠습니까?\n\n(단순 날짜별 조회는 ◀ / ▶ 화살표를 사용하세요.)`,
        confirmText: '일자 변경',
        cancelText: '취소'
      });
      if (!confirmed) return;
      const updatedInvoice = { ...invoiceData, date: newDate };
      setInvoiceData(updatedInvoice);
      await handleAutoSave(updatedInvoice);
      return;
    }
    setInvoiceData(prev => ({ ...prev, date: newDate }));
  };

  const handleNewInvoice = () => {
    flushPendingItemAutoSave();
    if (invoiceData.partner) {
      const reuseDraftId =
        pendingNewInvoice &&
        String(pendingNewInvoice.partner || '').trim() === String(invoiceData.partner || '').trim() &&
        String(pendingNewInvoice.date || '').trim() === String(invoiceData.date || '').trim() &&
        !mySalesInvoices.some((inv) => String(inv.id) === String(pendingNewInvoice.id))
          ? pendingNewInvoice.id
          : allocateUniqueNumericId(salesInvoices, Date.now());
      const freshDraft = {
        ...invoiceData,
        id: reuseDraftId,
        items: [],
        receivedAmount: 0,
        payments: { cash: 0, account: 0, card: 0, bill: 0 },
        paymentList: [],
        discount: 0,
        salesOrderId: null,
        orderId: null,
        isFromOrder: false,
        issueSource: 'direct_sales',
        skipAutoTransfer: false,
        autoTransferFrom: null,
        creator: currentUser?.name || '시스템',
        creatorUid: currentUser?.authUid || '',
        creatorUserId: currentUser?.userId || '',
        manager: currentUser?.name || staffList[0]?.name || '',
        warehouse: userWH
      };
      setPendingNewInvoice(freshDraft);
      setInvoiceData(freshDraft);
    } else {
      setPendingNewInvoice(null);
      setInvoiceData({
        ...invoiceData,
        id: allocateUniqueNumericId(salesInvoices, Date.now()),
        partner: '',
        items: [],
        receivedAmount: 0,
        payments: { cash: 0, account: 0, card: 0, bill: 0 },
        paymentList: [],
        discount: 0,
        salesOrderId: null,
        orderId: null,
        isFromOrder: false,
        issueSource: 'direct_sales',
        skipAutoTransfer: false,
        autoTransferFrom: null,
        creator: currentUser?.name || '시스템',
        creatorUid: currentUser?.authUid || '',
        creatorUserId: currentUser?.userId || '',
        manager: currentUser?.name || staffList[0]?.name || '',
        warehouse: userWH
      });
      setCurrentIndex(-1);
    }
  };

  const handleSavePaymentModal = async () => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 수정할 수 없습니다.');
      return;
    }
    if (!invoiceData.partner) {
      alert('거래처를 먼저 선택해주세요.');
      return;
    }
    const paymentsObj = tempPaymentState?.payments || { cash: 0, account: 0, card: 0, bill: 0 };
    const slipCash = Number(paymentsObj.cash) || 0;
    const slipAccount = Number(paymentsObj.account) || 0;
    const slipCard = Number(paymentsObj.card) || 0;
    const slipBill = Number(paymentsObj.bill) || 0;
    const slipTotal = slipCash + slipAccount + slipCard + slipBill;
    const slipDiscount = Number(tempPaymentState?.discount) || 0;
    const slipDate = tempPaymentState?.date || invoiceData.date;
    const slipMemo = tempPaymentState?.memo || (isDepositOnly ? '입금전표' : '수금');

    if (slipTotal <= 0 && slipDiscount <= 0) {
      alert('수금액 또는 할인 금액을 1원 이상 입력해주세요.');
      return;
    }

    if (!canIssuePastDateDeposit && slipDate < todayStr) {
      alert('과거일자 입금전표발행 권한이 없습니다. 당일 또는 미래일자만 발행할 수 있습니다.');
      return;
    }

    const currentList = Array.isArray(invoiceData.paymentList) ? [...invoiceData.paymentList] : [];
    let nextList = [];

    if (editingPaymentSlipId) {
      nextList = currentList.map(item => {
        if (item.id === editingPaymentSlipId) {
          return {
            ...item,
            date: slipDate,
            cash: slipCash,
            account: slipAccount,
            card: slipCard,
            bill: slipBill,
            totalAmount: slipTotal,
            discount: slipDiscount,
            memo: slipMemo,
            updatedAt: new Date().toISOString()
          };
        }
        return item;
      });
      if (!nextList.some(item => item.id === editingPaymentSlipId)) {
        nextList.push({
          id: editingPaymentSlipId,
          date: slipDate,
          cash: slipCash,
          account: slipAccount,
          card: slipCard,
          bill: slipBill,
          totalAmount: slipTotal,
          discount: slipDiscount,
          memo: slipMemo,
          createdAt: new Date().toISOString(),
          creator: currentUser?.name || '시스템'
        });
      }
    } else {
      const newSlip = {
        id: Date.now(),
        date: slipDate,
        cash: slipCash,
        account: slipAccount,
        card: slipCard,
        bill: slipBill,
        totalAmount: slipTotal,
        discount: slipDiscount,
        memo: slipMemo,
        createdAt: new Date().toISOString(),
        creator: currentUser?.name || '시스템'
      };
      nextList = [...currentList, newSlip];
    }

    const aggregatedPayments = {
      cash: nextList.reduce((sum, p) => sum + (p.cash || 0), 0),
      account: nextList.reduce((sum, p) => sum + (p.account || 0), 0),
      card: nextList.reduce((sum, p) => sum + (p.card || 0), 0),
      bill: nextList.reduce((sum, p) => sum + (p.bill || 0), 0),
    };
    const aggregatedReceived = nextList.reduce((sum, p) => sum + (p.totalAmount || 0), 0);
    const aggregatedDiscount = nextList.reduce((sum, p) => sum + (p.discount || 0), 0);
    const currentItems = Array.isArray(invoiceData.items) ? invoiceData.items : [];
    const isDep = currentItems.length === 0 || invoiceData.isDepositOnly;

    const updatedInvoice = {
      ...invoiceData,
      items: currentItems,
      paymentList: nextList,
      payments: aggregatedPayments,
      receivedAmount: aggregatedReceived,
      discount: aggregatedDiscount,
      totalAmount: currentItems.reduce((sum, item) => sum + (Number(item?.total) || 0), 0),
      isDepositOnly: isDep,
      memo: isDep ? (invoiceData.memo || '입금전표') : (invoiceData.memo || '')
    };

    setInvoiceData(updatedInvoice);
    setIsPaymentModalOpen(false);
    setEditingPaymentSlipId(null);

    await handleAutoSave(updatedInvoice);

    if (isDep) {
      alert(`[입금전표] ${invoiceData.partner} 거래처에 입금(${slipTotal.toLocaleString()}원)이 정상적으로 발행 및 저장되었습니다.`);
    } else {
      alert(`[수금전표] ${invoiceData.partner} 거래처에 수금(${slipTotal.toLocaleString()}원)이 정상적으로 등록되었습니다.`);
    }
  };

  const handleDeletePaymentSlip = async (slipId) => {
    const confirmed = await openConfirm({
      title: '입금/수금 전표 삭제 확인',
      message: '해당 입금/수금 전표 내역을 삭제하시겠습니까?',
      confirmText: '삭제',
      cancelText: '취소',
      variant: 'danger'
    });
    if (!confirmed) return;
    const currentList = Array.isArray(invoiceData.paymentList) ? invoiceData.paymentList : [];
    const nextList = currentList.filter(p => p.id !== slipId);

    const hasNoItems = !invoiceData.items || invoiceData.items.length === 0;

    // 품목도 없고(입금전표), 남은 입금내역도 전혀 없다면 -> 전표 자체를 완전 삭제 처리!
    if (hasNoItems && nextList.length === 0) {
      const idToDelete = invoiceData.id || invoiceData._docId || invoiceData.docId;
      if (idToDelete && onDeleteInvoice) {
        const ok = await onDeleteInvoice(idToDelete);
        if (ok === false) return;
      }
      onClose && onClose();
      return;
    }

    const aggregatedPayments = {
      cash: nextList.reduce((sum, p) => sum + (p.cash || 0), 0),
      account: nextList.reduce((sum, p) => sum + (p.account || 0), 0),
      card: nextList.reduce((sum, p) => sum + (p.card || 0), 0),
      bill: nextList.reduce((sum, p) => sum + (p.bill || 0), 0),
    };
    const aggregatedReceived = nextList.reduce((sum, p) => sum + (p.totalAmount || 0), 0);
    const aggregatedDiscount = nextList.reduce((sum, p) => sum + (p.discount || 0), 0);

    const updatedInvoice = {
      ...invoiceData,
      paymentList: nextList,
      payments: aggregatedPayments,
      receivedAmount: aggregatedReceived,
      discount: aggregatedDiscount,
    };

    setInvoiceData(updatedInvoice);
    await handleAutoSave(updatedInvoice);
  };

  const handleAddItem = async () => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 품목을 추가할 수 없습니다.');
      return;
    }
    if (!invoiceData.partner) {
      alert('거래처가 등록되지 않았습니다.');
      return;
    }
    if (!selectedProduct) return;

    if (!qty || qty <= 0) {
      alert('수량을 1개 이상 입력해주세요.');
      return;
    }

    // ─── 재고 확인 (warnNoStock 설정이 켜져 있을 때만) ───
    if (warnNoStock) {
      const currentWarehouse = invoiceData.warehouse;
      const stockQty = getStockQty(selectedProduct.id, currentWarehouse) || 0;

      if (qty > stockQty) {
        const confirmed = await openConfirm({
          title: '재고 부족 확인',
          message: '재고가 부족합니다. 그래도 추가할까요?',
          confirmText: '추가 진행',
          cancelText: '취소',
          variant: 'primary'
        });
        if (!confirmed) return;
      }
    }

    const { price: finalPrice, isBoxApplied } = resolveAutoItemPrice({
      product: selectedProduct,
      partner: invoiceData.partner,
      specialPrices: specialPricesRef.current,
      partners,
      products,
      salesInvoices,
      qty,
      manualPrice: price
    });
    const isBox = isBoxApplied;
    
    const isTaxFree = selectedProduct.taxType === '면세';
    const itemTotal = Math.floor(qty * finalPrice);
    const itemSupplyValue = isTaxFree ? itemTotal : Math.floor(itemTotal / 1.1);
    const itemTax = isTaxFree ? 0 : itemTotal - itemSupplyValue;

    const newItem = {
      id: Date.now(),
      productId: selectedProduct.id,
      name: selectedProduct.name,
      spec: selectedProduct.spec,
      qty: qty,
      innerQty: selectedProduct.innerQty,
      isBox: isBox,
      price: finalPrice,
      taxType: selectedProduct.taxType || '과세',
      supplyValue: itemSupplyValue,
      tax: itemTax,
      total: itemTotal
    };

    // 특별단가 자동 저장: 수정된 단가만 해당 거래처 특별단가로 기억
    void persistModifiedSpecialPrices(
      [{ partner: invoiceData.partner, product: selectedProduct, newPrice: finalPrice }],
      '매출전표'
    );
    
    const updatedInvoice = { ...invoiceData, items: [...invoiceData.items, newItem] };
    setInvoiceData(updatedInvoice);
    handleAutoSave(updatedInvoice);
    
    setSearchItem(''); setQty(1); setPrice(0); setSelectedProduct(null);
    // Focus back to product search for next item
    setTimeout(() => productInputRef.current?.focus(), 10);
  };

  const handleUpdateItemPrice = (itemId, val) => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 단가를 변경할 수 없습니다.');
      return;
    }
    const cleanVal = val.replace(/[^0-9]/g, '');
    const newPrice = cleanVal === '' ? 0 : Number(cleanVal);
    
    const updatedItems = (invoiceData.items || []).map(item => {
      if (item.id === itemId) {
        const product = products?.find(p => String(p.id) === String(item.productId));
        const isTaxFree = item.taxType === '면세' || product?.taxType === '면세';
        const total = Math.floor(item.qty * newPrice);
        const supplyValue = isTaxFree ? total : Math.floor(total / 1.1);
        const tax = isTaxFree ? 0 : total - supplyValue;
        return {
          ...item,
          price: newPrice,
          supplyValue,
          tax,
          total
        };
      }
      return item;
    });
    
    const updatedInvoice = { ...invoiceData, items: updatedItems };
    setInvoiceData(updatedInvoice);
    scheduleItemAutoSave(updatedInvoice);
  };

  const handleItemPriceBlur = (item) => {
    setFocusedPriceItemId(null);
    flushPendingItemAutoSave();
    if (isOtherStaffLocked) return;
    if (!item || !invoiceData?.partner) return;
    const product = productByIdMap.get(String(item.productId || '').trim()) || productByNameMap.get(String(item.name || '').trim());
    if (!product) return;
    const numPrice = Number(item.price);
    if (isNaN(numPrice) || numPrice < 0) return;
    void persistModifiedSpecialPrices(
      [{ partner: invoiceData.partner, product, newPrice: numPrice }],
      '매출전표'
    );
  };

  const handleItemQtyBlur = () => {
    flushPendingItemAutoSave();
  };

  const handleUpdateItemQty = (itemId, val) => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 수량을 변경할 수 없습니다.');
      return;
    }
    const cleanVal = String(val).replace(/[^0-9]/g, '');
    const newQty = cleanVal === '' ? 0 : Number(cleanVal);
    
    const updatedItems = (invoiceData.items || []).map(item => {
      if (item.id === itemId) {
        const product = productByIdMap.get(String(item.productId || '').trim());
        const isTaxFree = item.taxType === '면세' || product?.taxType === '면세';
        const total = Math.floor(newQty * (item.price || 0));
        const supplyValue = isTaxFree ? total : Math.floor(total / 1.1);
        const tax = isTaxFree ? 0 : total - supplyValue;
        return {
          ...item,
          qty: newQty,
          supplyValue,
          tax,
          total
        };
      }
      return item;
    });

    const updatedInvoice = { ...invoiceData, items: updatedItems };
    setInvoiceData(updatedInvoice);
    scheduleItemAutoSave(updatedInvoice);
  };

  const handleDeleteItem = async (itemId) => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 삭제할 수 없습니다.');
      return;
    }
    const updatedItems = (invoiceData.items || []).filter(i => i.id !== itemId);
    if (updatedItems.length === 0) {
      const idToDelete = (currentIndex >= 0 && (partnerDayInvoices[currentIndex]?.id || partnerDayInvoices[currentIndex]?._docId || partnerDayInvoices[currentIndex]?.docId)) || invoiceData.id || invoiceData._docId || invoiceData.docId;
      const isSavedInvoice = Boolean(idToDelete && (salesInvoices || []).some(si => si && (String(si.id) === String(idToDelete) || String(si._docId || '') === String(idToDelete) || String(si.docId || '') === String(idToDelete))));
      if (isSavedInvoice && onDeleteInvoice) {
        const ok = await onDeleteInvoice(idToDelete);
        if (ok === false) return;
      }
      if (currentIndex > 0) {
        const prevIdx = currentIndex - 1;
        const prevInv = partnerDayInvoices[prevIdx];
        if (prevInv) {
          setInvoiceData({ ...prevInv });
          setCurrentIndex(prevIdx);
        }
      } else {
        setInvoiceData({
          ...invoiceData,
          id: Date.now(),
          items: [],
          receivedAmount: 0,
          payments: { cash: 0, account: 0, card: 0, bill: 0 },
          discount: 0,
          creator: currentUser?.name || '시스템'
        });
        setCurrentIndex(-1);
      }
    } else {
      const updatedInvoice = { ...invoiceData, items: updatedItems };
      setInvoiceData(updatedInvoice);
      handleAutoSave(updatedInvoice);
    }
  };

  const handleQuickAddProduct = (prod, customQty = 1) => {
    if (isOtherStaffLocked) {
      alert('타 직원이 발행한 전표는 조회 전용으로 품목을 추가할 수 없습니다.');
      return;
    }
    if (!invoiceData.partner) {
      alert('거래처를 먼저 선택해주세요.');
      return;
    }
    const finalQty = Number(customQty) > 0 ? Number(customQty) : 1;
    const finalPrice = getProductDefaultPrice(prod);
    const isTaxFree = prod.taxType === '면세';
    const itemTotal = Math.floor(finalQty * finalPrice);
    const itemSupplyValue = isTaxFree ? itemTotal : Math.floor(itemTotal / 1.1);
    const itemTax = isTaxFree ? 0 : itemTotal - itemSupplyValue;

    const existingIndex = (invoiceData.items || []).findIndex(it => String(it.productId) === String(prod.id));
    let updatedItems;
    if (existingIndex >= 0) {
      updatedItems = invoiceData.items.map((it, idx) => {
        if (idx === existingIndex) {
          const newQ = it.qty + finalQty;
          const newTot = Math.floor(newQ * it.price);
          const newSup = isTaxFree ? newTot : Math.floor(newTot / 1.1);
          const newTax = isTaxFree ? 0 : newTot - newSup;
          return { ...it, qty: newQ, total: newTot, supplyValue: newSup, tax: newTax };
        }
        return it;
      });
    } else {
      const newItem = {
        id: Date.now(),
        productId: prod.id,
        name: prod.name,
        spec: prod.spec || '',
        qty: finalQty,
        price: finalPrice,
        taxType: prod.taxType || '과세',
        supplyValue: itemSupplyValue,
        tax: itemTax,
        total: itemTotal,
        isBox: false
      };
      updatedItems = [...(invoiceData.items || []), newItem];
    }

    const updatedInvoice = { ...invoiceData, items: updatedItems };
    setInvoiceData(updatedInvoice);
    handleAutoSave(updatedInvoice);

    setSearchItem('');
    setSelectedProduct(null);
    setShowProductSuggestions(false);
  };

  // Note: Auto-syncing of payments removed as per user request to only process on 'Confirm'

  const handlePaymentChange = (type, value) => {
    const cleanStr = String(value).replace(/[^0-9]/g, '');
    const val = cleanStr === '' ? 0 : Number(cleanStr);

    setTempPaymentState(prev => {
      if (!prev) return prev;
      const defaultTarget = (previousBalance > 0 ? previousBalance : 0) + (totalAmount > 0 ? totalAmount : 0);
      const target = (prev.targetTotal !== undefined)
        ? prev.targetTotal
        : defaultTarget;

      if (type === 'cash') {
        const others = (Number(prev.payments?.account) || 0) + 
                       (Number(prev.payments?.card) || 0) + 
                       (Number(prev.payments?.bill) || 0) + 
                       (Number(prev.discount) || 0);
        return {
          ...prev,
          targetTotal: val + others,
          payments: {
            ...(prev.payments || {}),
            cash: val
          }
        };
      }

      if (type === 'discount') {
        const others = (Number(prev.payments?.account) || 0) + 
                       (Number(prev.payments?.card) || 0) + 
                       (Number(prev.payments?.bill) || 0);
        const newCash = Math.max(0, target - val - others);
        return {
          ...prev,
          discount: val,
          payments: {
            ...(prev.payments || {}),
            cash: newCash
          }
        };
      }

      const newPayments = {
        ...(prev.payments || {}),
        [type]: val
      };
      const others = (Number(newPayments.account) || 0) + 
                     (Number(newPayments.card) || 0) + 
                     (Number(newPayments.bill) || 0);
      const curDiscount = Number(prev.discount) || 0;
      newPayments.cash = Math.max(0, target - curDiscount - others);

      return {
        ...prev,
        payments: newPayments
      };
    });
  };

  return (
    <>
      <style>{`
        .sales-header { background-color: ${themeColor} !important; border-top: none !important; }
        .invoice-title svg { color: white !important; }
        .window-modal-title { border-bottom: 2px solid ${themeColor} !important; }
        .form-group input:focus, .form-group select:focus, .partner-input:focus { border-color: ${themeColor} !important; box-shadow: 0 0 0 3px ${themeColor}20 !important; }

        /* 매출전표 반응형 레이아웃 */
        .sales-invoice-scroll-wrapper {
          overflow-x: hidden !important;
          overflow-y: auto;
          min-width: 0;
          flex: 1;
        }
        .sales-invoice-inner {
          min-width: auto !important;
          width: 100% !important;
          display: flex;
          flex-direction: column;
          height: 100%;
        }
        /* 헤더 필드 4칸 반응형 그리드 */
        .invoice-main-fields-responsive {
          display: grid;
          grid-template-columns: repeat(4, minmax(140px, 1fr));
          gap: 12px 20px;
          background-color: #ffffff;
          padding: 16px 20px;
          border-radius: 12px;
          border: 1px solid #e2e8f0;
        }
        /* 품목 검색 그리드 반응형 */
        .item-search-grid-responsive {
          display: grid;
          grid-template-columns: minmax(100px, 3.5fr) minmax(55px, 1fr) minmax(75px, 1.2fr) auto;
          gap: 6px;
          align-items: flex-end;
        }
        /* 요약 카드 너비 제한 */
        .invoice-body-flex {
          display: flex;
          gap: 12px;
          background-color: #ffffff;
          align-items: flex-start;
          padding: 8px 12px 12px 12px !important;
        }
        .invoice-body-flex > .invoice-left-part {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .invoice-body-flex > .invoice-summary-card {
          flex-shrink: 0;
          width: 260px;
          min-width: 220px;
          padding: 12px !important;
          border: 1px solid #cbd5e1 !important;
          background-color: #f8fafc !important;
          border-radius: 8px !important;
        }
        .invoice-table-container {
          max-height: 480px;
          overflow-y: auto;
          border: 1px solid #e2e8f0;
          border-radius: 6px;
        }
        .invoice-table th, .invoice-table td {
          padding: 6px 8px !important;
          font-size: 0.82rem !important;
        }
      `}</style>
      <WindowModal 
        title={isDepositOnly ? "💰 입금전표 발행" : "매출전표"} 
        onClose={handleCloseModal} 
        width="100%" 
        height="100%"
        zIndex={zIndex}
        contentPadding="0"
        noScroll={true}
      >
        <div className="mobile-work-page" style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          width: '100%',
          overflow: 'hidden',
          backgroundColor: '#ffffff',
          position: 'relative'
        }}>
          <div className="mobile-work-toolbar" style={{
            flexShrink: 0,
            padding: '8px 10px',
            backgroundColor: 'var(--lx-m-panel)',
            borderBottom: '1px solid var(--lx-m-line)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}>
            {/* Row 1: [ 메뉴 ] + [ 거래처 검색 ] + [ 상하 화살표 가리기/펼치기 ] */}
            {specialPriceToast && (
              <div
                data-testid="sales-invoice-special-price-toast"
                style={{
                  backgroundColor: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  padding: '6px 10px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: 700
                }}
              >
                {specialPriceToast}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
              {/* [ 메뉴 ] Dropdown */}
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setIsMenuOpen(prev => !prev)}
                  style={{
                    height: '34px',
                    padding: '0 10px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    fontSize: '0.82rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                  }}
                >
                  메뉴
                </button>
                {isMenuOpen && (
                  <div 
                    style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      marginTop: '4px',
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
                      zIndex: 10000,
                      minWidth: '150px',
                      padding: '6px 0',
                      display: 'flex',
                      flexDirection: 'column'
                    }}
                  >
                    <button
                      onClick={() => { setIsMenuOpen(false); handleNewInvoice(); }}
                      style={{ padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600, color: '#1e293b', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <RefreshCw size={14} color="#3b82f6" /> 새전표
                    </button>
                    {onOpenLedger && (
                      <button
                        onClick={() => { setIsMenuOpen(false); onOpenLedger(invoiceData.partner, invoiceData.date); }}
                        style={{ padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600, color: '#1e293b', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                      >
                        <BookOpen size={14} color="#059669" /> 원장조회
                      </button>
                    )}
                    <button
                      onClick={() => { setIsMenuOpen(false); launchSeparateDepositSlip(); }}
                      style={{ padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600, color: '#1e293b', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <Wallet size={14} color="#10b981" /> 입금전표 발행
                    </button>
                    <button
                      onClick={() => { setIsMenuOpen(false); setShowReceiptModal(true); }}
                      style={{ padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600, color: '#1e293b', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <Printer size={14} color="#64748b" /> 영수증 출력
                    </button>
                    {dayNav.totalCount >= 1 && (
                      <div style={{ borderTop: '1px solid #f1f5f9', padding: '6px 14px', fontSize: '0.78rem', color: '#64748b', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span>당일 전표: {dayNav.label}</span>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            disabled={!dayNav.canGoPrev}
                            onClick={() => {
                              if (!dayNav.canGoPrev) return;
                              const prev = dayNav.slots[dayNav.slotIndex - 1];
                              if (prev) {
                                const meta = resolveInvoiceIssuerMeta(prev, { staffList, warehouses, mainWH });
                                setInvoiceData({ ...prev, manager: meta.manager || prev.manager, warehouse: meta.warehouse || prev.warehouse, creator: meta.creatorLabel || prev.creator });
                              }
                            }}
                            style={{ padding: '2px 6px', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff', cursor: !dayNav.canGoPrev ? 'not-allowed' : 'pointer' }}
                          >◀</button>
                          <button
                            type="button"
                            disabled={!dayNav.canGoNext}
                            onClick={() => {
                              if (!dayNav.canGoNext) return;
                              const nxt = dayNav.slots[dayNav.slotIndex + 1];
                              if (nxt) {
                                const meta = resolveInvoiceIssuerMeta(nxt, { staffList, warehouses, mainWH });
                                setInvoiceData({ ...nxt, manager: meta.manager || nxt.manager, warehouse: meta.warehouse || nxt.warehouse, creator: meta.creatorLabel || nxt.creator });
                              }
                            }}
                            style={{ padding: '2px 6px', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff', cursor: !dayNav.canGoNext ? 'not-allowed' : 'pointer' }}
                          >▶</button>
                        </div>
                      </div>
                    )}
                    <div style={{ borderTop: '1px solid #f1f5f9', marginTop: '4px' }}>
                      <button
                        disabled={isOtherStaffLocked}
                        onClick={async () => {
                          setIsMenuOpen(false);
                          if (isOtherStaffLocked) {
                            alert('타 직원이 발행한 전표는 조회 전용으로 삭제할 수 없습니다.');
                            return;
                          }
                          const confirmed = await openConfirm({
                            title: '전표 삭제 확인',
                            message: '현재 전표를 완전히 삭제하시겠습니까?',
                            confirmText: '삭제',
                            cancelText: '취소',
                            variant: 'danger'
                          });
                          if (!confirmed) return;
                          const idToDelete = (currentIndex >= 0 && (partnerDayInvoices[currentIndex]?.id || partnerDayInvoices[currentIndex]?._docId || partnerDayInvoices[currentIndex]?.docId)) || invoiceData.id || invoiceData._docId || invoiceData.docId;
                          const isSavedInvoice = Boolean(idToDelete && (salesInvoices || []).some(si => si && (String(si.id) === String(idToDelete) || String(si._docId || '') === String(idToDelete) || String(si.docId || '') === String(idToDelete))));
                          if (isSavedInvoice && onDeleteInvoice) {
                            const ok = await onDeleteInvoice(idToDelete);
                            if (ok !== false) {
                              onClose && onClose();
                            }
                          } else {
                            onClose && onClose();
                          }
                        }}
                        style={{ width: '100%', padding: '8px 14px', background: 'none', border: 'none', textAlign: 'left', fontSize: '0.82rem', fontWeight: 600, color: isOtherStaffLocked ? '#94a3b8' : '#ef4444', cursor: isOtherStaffLocked ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: isOtherStaffLocked ? 0.55 : 1 }}
                      >
                        <Trash2 size={14} color="#ef4444" /> 전표 삭제
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* [ 거래처 검색 ] (메뉴 바로 뒤로 배치, flex: 1) */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <PartnerSearchInput 
                  partners={partners} 
                  currentUser={currentUser}
                  typeFilter="매출처"
                  value={invoiceData.partner} 
                  nameOnly={true}
                  hideReceivables={true}
                  placeholder="거래처 검색..."
                  onChange={(val) => {
                    if (isOtherStaffLocked) {
                      setInvoiceData(prev => ({
                        ...prev,
                        id: allocateUniqueNumericId(salesInvoices, Date.now()),
                        partner: val,
                        items: [],
                        receivedAmount: 0,
                        payments: { cash: 0, account: 0, card: 0, bill: 0 },
                        paymentList: [],
                        discount: 0,
                        salesOrderId: null,
                        orderId: null,
                        isFromOrder: false,
                        issueSource: 'direct_sales',
                        skipAutoTransfer: false,
                        autoTransferFrom: null,
                        creator: currentUser?.name || '시스템',
                        creatorUid: currentUser?.authUid || '',
                        creatorUserId: currentUser?.userId || '',
                        manager: currentUser?.name || staffList[0]?.name || '',
                        warehouse: userWH
                      }));
                      return;
                    }
                    const updatedInvoice = { ...invoiceData, partner: val };
                    setInvoiceData(updatedInvoice);
                    if (updatedInvoice.items && updatedInvoice.items.length > 0) {
                      handleAutoSave(updatedInvoice);
                    }
                  }} 
                  onSelect={(partner) => {
                    setPendingNewInvoice(null);
                    const { allStack, existingDirectInvoice } = selectOwnDirectInvoiceForPartner({
                      savedInvoices: mySalesInvoices,
                      partner: partner.name,
                      clientId: String(partner.clientId || partner._docId || partner.id || ''),
                      date: invoiceData.date,
                      currentUser
                    });
                    if (existingDirectInvoice && !editingInvoice) {
                      const meta = resolveInvoiceIssuerMeta(existingDirectInvoice, { staffList, warehouses, mainWH });
                      setInvoiceData({
                        ...existingDirectInvoice,
                        manager: meta.manager || existingDirectInvoice.manager,
                        warehouse: meta.warehouse || existingDirectInvoice.warehouse,
                        creator: meta.creatorLabel || existingDirectInvoice.creator
                      });
                    } else {
                      const targetMgr = currentUser?.name || invoiceData.manager;
                      const freshDraft = {
                        ...invoiceData,
                        id: allocateUniqueNumericId(salesInvoices, Date.now()),
                        partner: partner.name,
                        manager: targetMgr,
                        warehouse: userWH,
                        items: [],
                        receivedAmount: 0,
                        payments: { cash: 0, account: 0, card: 0, bill: 0 },
                        paymentList: [],
                        discount: 0,
                        salesOrderId: null,
                        orderId: null,
                        isFromOrder: false,
                        issueSource: 'direct_sales',
                        skipAutoTransfer: false,
                        autoTransferFrom: null,
                        creator: currentUser?.name || '시스템',
                        creatorUid: currentUser?.authUid || '',
                        creatorUserId: currentUser?.userId || ''
                      };
                      if (allStack.length > 0 && !editingInvoice) {
                        setPendingNewInvoice(freshDraft);
                      }
                      setInvoiceData(freshDraft);
                    }
                    productInputRef.current?.focus();
                  }}
                  autoFocus={!invoiceData.partner}
                />
              </div>

              {invoiceData.partner && dayNav.totalCount > 0 && (
                <div style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '2px',
                  height: '34px',
                  padding: '0 6px',
                  borderRadius: '6px',
                  backgroundColor: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  color: '#1e40af',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  flexShrink: 0,
                  whiteSpace: 'nowrap'
                }}>
                  <button
                    type="button"
                    disabled={!dayNav.canGoPrev}
                    onClick={() => {
                      if (!dayNav.canGoPrev) return;
                      const prev = dayNav.slots[dayNav.slotIndex - 1];
                      if (prev) {
                        const meta = resolveInvoiceIssuerMeta(prev, { staffList, warehouses, mainWH });
                        setInvoiceData({ ...prev, manager: meta.manager || prev.manager, warehouse: meta.warehouse || prev.warehouse, creator: meta.creatorLabel || prev.creator });
                      }
                    }}
                    style={{ background: 'none', border: 'none', padding: '0 3px', cursor: !dayNav.canGoPrev ? 'not-allowed' : 'pointer', color: !dayNav.canGoPrev ? '#93c5fd' : '#1d4ed8', fontWeight: 900 }}
                  >◀</button>
                  <span>{dayNav.label}</span>
                  <button
                    type="button"
                    disabled={!dayNav.canGoNext}
                    onClick={() => {
                      if (!dayNav.canGoNext) return;
                      const nxt = dayNav.slots[dayNav.slotIndex + 1];
                      if (nxt) {
                        const meta = resolveInvoiceIssuerMeta(nxt, { staffList, warehouses, mainWH });
                        setInvoiceData({ ...nxt, manager: meta.manager || nxt.manager, warehouse: meta.warehouse || nxt.warehouse, creator: meta.creatorLabel || nxt.creator });
                      }
                    }}
                    style={{ background: 'none', border: 'none', padding: '0 3px', cursor: !dayNav.canGoNext ? 'not-allowed' : 'pointer', color: !dayNav.canGoNext ? '#93c5fd' : '#1d4ed8', fontWeight: 900 }}
                  >▶</button>
                </div>
              )}

              {invoiceData.partner && !isDepositOnly && (
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: '28px',
                  padding: '0 7px',
                  borderRadius: '6px',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  backgroundColor: isOrderDeliveryInvoice(invoiceData) ? '#ecfdf5' : '#f1f5f9',
                  color: isOrderDeliveryInvoice(invoiceData) ? '#047857' : '#475569',
                  border: isOrderDeliveryInvoice(invoiceData) ? '1px solid #a7f3d0' : '1px solid #cbd5e1'
                }}>
                  {isOrderDeliveryInvoice(invoiceData) ? '수주납품' : '직접매출'}
                </span>
              )}

              {/* [ 가리기/펼치기 버튼 ] (작게 오른쪽 끝에 상하화살표로) */}
              <button
                type="button"
                onClick={() => setShowDateVehicle(prev => !prev)}
                style={{
                  height: '34px',
                  width: '34px',
                  padding: 0,
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: showDateVehicle ? '#38bdf8' : '#ffffff',
                  color: showDateVehicle ? '#ffffff' : '#0f172a',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                  boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                }}
                title={showDateVehicle ? "일자/차량설정 접기" : `일자/차량설정 펼치기 (${invoiceData.date})`}
              >
                {showDateVehicle ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>

            {isOtherStaffLocked && (
              <div style={{
                backgroundColor: '#fffbeb',
                border: '1px solid #fcd34d',
                borderRadius: '6px',
                padding: '6px 8px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                color: '#92400e',
                fontSize: '0.73rem',
                fontWeight: 700
              }}>
                <Lock size={13} style={{ flexShrink: 0 }} />
                <span>타 직원 발행 전표 (발행: {activeIssuerMeta.creatorLabel} · 창고: {activeIssuerMeta.warehouse}) — 조회 전용입니다.</span>
              </div>
            )}

            {/* Collapsible Date Navigation & Vehicle Selection (기본값: 가리기) */}
            {showDateVehicle && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '6px 8px',
                backgroundColor: '#0f172a',
                borderRadius: '8px',
                border: '1px solid #334155',
                boxSizing: 'border-box'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1 }}>
                  <DateNavButton
                    direction="prev"
                    title="이전 날짜 전표 조회 (현재 전표는 변경되지 않음)"
                    onClick={() => handleBrowseDate(-1)}
                  />
                  <input 
                    type="date"
                    value={invoiceData.date}
                    min={!canIssuePastDateSlip ? todayStr : undefined}
                    disabled={isOtherStaffLocked}
                    onChange={(e) => {
                      const newDate = e.target.value;
                      if (!newDate) return;
                      void handleDirectDateChange(newDate);
                    }}
                    style={{
                      border: '1px solid #cbd5e1',
                      borderRadius: '6px',
                      padding: '4px 6px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: isOtherStaffLocked ? '#94a3b8' : '#0f172a',
                      backgroundColor: isOtherStaffLocked ? '#f1f5f9' : '#ffffff',
                      cursor: isOtherStaffLocked ? 'not-allowed' : 'pointer',
                      height: '34px',
                      textAlign: 'center',
                      outline: 'none',
                      flex: 1
                    }}
                  />
                  <DateNavButton
                    direction="next"
                    title="다음 날짜 전표 조회 (현재 전표는 변경되지 않음)"
                    onClick={() => handleBrowseDate(1)}
                  />
                </div>

                <select
                  value={invoiceData.warehouse}
                  disabled={isOtherStaffLocked}
                  onChange={(e) => {
                    if (isOtherStaffLocked) return;
                    const updatedInvoice = { ...invoiceData, warehouse: e.target.value };
                    setInvoiceData(updatedInvoice);
                    if (updatedInvoice.items?.length > 0) handleAutoSave(updatedInvoice);
                  }}
                  style={{
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    padding: '4px 8px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    color: isOtherStaffLocked ? '#64748b' : '#0f172a',
                    backgroundColor: isOtherStaffLocked ? '#f1f5f9' : '#ffffff',
                    cursor: isOtherStaffLocked ? 'not-allowed' : 'pointer',
                    height: '34px',
                    maxWidth: '150px',
                    outline: 'none'
                  }}
                >
                  {warehouses.map((w, idx) => (
                    <option key={w.id || idx} value={w.name}>
                      [{w.code || idx + 1}] {w.name}
                    </option>
                  ))}
                  {invoiceData.warehouse && !warehouses.some(w => w.name === invoiceData.warehouse) && (
                    <option value={invoiceData.warehouse}>{invoiceData.warehouse}</option>
                  )}
                </select>
              </div>
            )}

            {/* Row 3: [ 상품명 ▼ ] [ 상품 입력 (오렌지 테두리) ] [ 🔍 ] */}
            <div style={{ position: 'relative', width: '100%' }} ref={productSearchRef}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
                <select
                  value={searchType}
                  onChange={(e) => setSearchType(e.target.value)}
                  style={{
                    height: '36px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    padding: '0 6px',
                    color: '#1e293b',
                    outline: 'none',
                    flexShrink: 0
                  }}
                >
                  <option value="name">상품명</option>
                  <option value="abbr">초성</option>
                  <option value="code">바코드</option>
                  <option value="all">전체</option>
                </select>

                <div style={{ flex: 1, position: 'relative' }}>
                  <input
                    ref={productInputRef}
                    type="text"
                    lang="ko"
                    autoComplete="off"
                    disabled={isOtherStaffLocked}
                    placeholder={isOtherStaffLocked ? "타 직원 전표 (조회 전용)" : "상품 입력"}
                    value={searchItem}
                    onChange={(e) => {
                      if (isOtherStaffLocked) return;
                      setSearchItem(e.target.value);
                      setSelectedProduct(null);
                      setShowProductSuggestions(true);
                    }}
                    onFocus={() => !isOtherStaffLocked && searchItem && setShowProductSuggestions(true)}
                    onKeyDown={(e) => {
                      if (isOtherStaffLocked) return;
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setProductSelectedIndex(prev => (prev < productSuggestions.length - 1 ? prev + 1 : prev));
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setProductSelectedIndex(prev => (prev > 0 ? prev - 1 : 0));
                      } else if (e.key === 'Enter') {
                        if (showProductSuggestions && productSelectedIndex >= 0 && productSelectedIndex < productSuggestions.length) {
                          e.preventDefault();
                          handleQuickAddProduct(productSuggestions[productSelectedIndex], searchQty);
                        } else if (productSuggestions.length === 1) {
                          e.preventDefault();
                          handleQuickAddProduct(productSuggestions[0], searchQty);
                        }
                      } else if (e.key === 'Escape') {
                        setShowProductSuggestions(false);
                      }
                    }}
                    style={{
                      width: '100%',
                      height: '36px',
                      border: `2px solid ${isOtherStaffLocked ? '#cbd5e1' : '#f97316'}`,
                      borderRadius: '6px',
                      padding: '0 10px',
                      fontSize: '0.86rem',
                      fontWeight: 700,
                      color: isOtherStaffLocked ? '#94a3b8' : '#0f172a',
                      backgroundColor: isOtherStaffLocked ? '#f1f5f9' : '#ffffff',
                      cursor: isOtherStaffLocked ? 'not-allowed' : 'text',
                      boxSizing: 'border-box',
                      outline: 'none',
                      boxShadow: '0 0 0 1px rgba(249, 115, 22, 0.2)'
                    }}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (searchItem.trim()) {
                      setShowProductSuggestions(true);
                    } else {
                      productInputRef.current?.focus();
                    }
                  }}
                  style={{
                    height: '36px',
                    width: '38px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    cursor: 'pointer',
                    flexShrink: 0,
                    boxShadow: '0 1px 2px rgba(0,0,0,0.1)'
                  }}
                >
                  <Search size={16} color="#0f172a" />
                </button>
              </div>

              {/* Autocomplete Suggestions Dropdown */}
              {!isOtherStaffLocked && showProductSuggestions && productSuggestions.length > 0 && (
                <div
                  ref={productListRef}
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 9999,
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
                    maxHeight: '220px',
                    overflowY: 'auto',
                    marginTop: '4px'
                  }}
                >
                  {productSuggestions.map((p, idx) => {
                    const sq = getStockQty(p.id, invoiceData.warehouse);
                    const badge = getStockBadge(sq);
                    const defaultP = getProductDefaultPrice(p);
                    return (
                      <div
                        key={p.id || idx}
                        onMouseDown={() => handleQuickAddProduct(p, searchQty)}
                        onMouseEnter={() => setProductSelectedIndex(idx)}
                        style={{
                          padding: '8px 12px',
                          cursor: 'pointer',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          borderBottom: '1px solid #f1f5f9',
                          backgroundColor: idx === productSelectedIndex ? '#fef3c7' : '#ffffff'
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1, paddingRight: '8px' }}>
                          <div style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0f172a' }}>{p.name}</div>
                          {p.spec && <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{p.spec}</div>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          {sq !== null && (
                            <span style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: '10px',
                              backgroundColor: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.color}30`
                            }}>
                              재고 {sq}
                            </span>
                          )}
                          <span style={{ fontSize: '0.82rem', fontWeight: 800, color: themeColor }}>
                            {(defaultP || 0).toLocaleString()}원
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* TABLE HEADER (flexShrink: 0) */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            backgroundColor: '#1e293b',
            color: '#cbd5e1',
            padding: '4px 6px',
            fontSize: '0.74rem',
            fontWeight: 700,
            flexShrink: 0,
            userSelect: 'none'
          }}>
            <div style={{ width: '32px', textAlign: 'center', color: '#eab308' }}>순번</div>
            <div style={{ flex: 1, paddingLeft: '4px' }}>상품명</div>
            <div style={{ width: '74px', textAlign: 'right' }}>단가</div>
            <div style={{ width: '46px', textAlign: 'right' }}>수량</div>
            <div style={{ width: '85px', textAlign: 'right', paddingRight: '4px' }}>금액</div>
            <div style={{ width: '28px', textAlign: 'center' }}>
              <button
                type="button"
                onClick={handleClearAllItems}
                title="전체 삭제"
                style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 0 }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>

          {/* ITEM LIST (flex: 1, minHeight: 0, overflowY: 'auto') */}
          <div style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            backgroundColor: '#f8fafc'
          }}>
            {(!invoiceData.items || invoiceData.items.length === 0) ? (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                minHeight: '120px',
                color: '#94a3b8',
                fontSize: '0.82rem',
                padding: '20px'
              }}>
                <div>등록된 품목이 없습니다.</div>
                <div style={{ fontSize: '0.74rem', marginTop: '4px', color: '#cbd5e1' }}>상단 검색창에서 상품을 입력하여 추가하세요.</div>
              </div>
            ) : (
              invoiceData.items.map((item, idx) => (
                <div 
                  key={item.id || idx}
                  style={{
                    borderBottom: '1px solid #e2e8f0',
                    backgroundColor: idx % 2 === 1 ? '#f8fafc' : '#ffffff',
                    padding: '3px 6px'
                  }}
                >
                  {/* Line 1: 순번(노란색) + 상품명 + 삭제버튼 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px', lineHeight: 1.15 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                      <span style={{ color: '#eab308', fontWeight: 900, fontSize: '0.92rem', width: '24px', textAlign: 'center', flexShrink: 0 }}>
                        {idx + 1}
                      </span>
                      <span style={{ fontWeight: 700, fontSize: '0.86rem', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </span>
                      {item.spec && (
                        <span style={{ fontSize: '0.72rem', color: '#64748b', flexShrink: 0 }}>
                          ({item.spec})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={isOtherStaffLocked}
                      onClick={() => handleDeleteItem(item.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: isOtherStaffLocked ? 'not-allowed' : 'pointer',
                        color: '#ef4444',
                        opacity: isOtherStaffLocked ? 0.3 : 1,
                        padding: '2px 4px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {/* Line 2: 우측 정렬 단가, 수량, 금액 */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', marginTop: '2px', lineHeight: 1.15 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                      {(() => {
                        const rowProd = productByIdMap.get(String(item.productId || '').trim()) || productByNameMap.get(String(item.name || '').trim());
                        const spRec = (rowProd?.id !== undefined && rowProd?.id !== null && partnerSpecialPriceIndex.byProductId.get(String(rowProd.id).trim()))
                          || (rowProd?.name && partnerSpecialPriceIndex.byProductName.get(String(rowProd.name).trim()))
                          || (item.productId !== undefined && item.productId !== null && partnerSpecialPriceIndex.byProductId.get(String(item.productId).trim()))
                          || (item.name && partnerSpecialPriceIndex.byProductName.get(String(item.name).trim()))
                          || null;
                        const isSpRow = Boolean(
                          rowProd &&
                          invoiceData.partner && (
                            (spRec && spRec.specialPrice !== undefined && spRec.specialPrice !== null && spRec.specialPrice !== '' && !Number.isNaN(Number(spRec.specialPrice))) ||
                            Number(item.price) !== Number(rowProd.salesPriceSingle ?? rowProd.salesPrice ?? 0)
                          )
                        );
                        return (
                          <>
                            <span style={{ fontSize: '0.72rem', color: isSpRow ? '#1d4ed8' : '#64748b', fontWeight: isSpRow ? 800 : 400 }}>
                              {isSpRow ? '특가:' : '단가:'}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              readOnly={isOtherStaffLocked}
                              disabled={isOtherStaffLocked}
                              value={focusedPriceItemId === item.id
                                ? (item.price === 0 ? '' : String(item.price ?? ''))
                                : (item.price !== undefined && item.price !== null ? Number(item.price).toLocaleString() : '')}
                              onFocus={(e) => {
                                setFocusedPriceItemId(item.id);
                                e.target.select();
                              }}
                              onChange={(e) => handleUpdateItemPrice(item.id, e.target.value)}
                              onBlur={() => handleItemPriceBlur(item)}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                              style={{
                                width: '74px',
                                height: '22px',
                                boxSizing: 'border-box',
                                textAlign: 'right',
                                padding: '1px 4px',
                                border: isSpRow ? '1px solid #60a5fa' : '1px solid #cbd5e1',
                                borderRadius: '4px',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                                color: isOtherStaffLocked ? '#94a3b8' : (isSpRow ? '#1e40af' : '#0f172a'),
                                backgroundColor: isOtherStaffLocked ? '#f1f5f9' : (isSpRow ? '#eff6ff' : '#ffffff'),
                                cursor: isOtherStaffLocked ? 'not-allowed' : 'text',
                                outline: 'none'
                              }}
                            />
                          </>
                        );
                      })()}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>수량:</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        readOnly={isOtherStaffLocked}
                        disabled={isOtherStaffLocked}
                        value={item.qty !== undefined && item.qty !== null ? item.qty : ''}
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => handleUpdateItemQty(item.id, e.target.value)}
                        onBlur={handleItemQtyBlur}
                        style={{
                          width: '46px',
                          height: '22px',
                          boxSizing: 'border-box',
                          textAlign: 'right',
                          padding: '1px 4px',
                          border: '1px solid #cbd5e1',
                          borderRadius: '4px',
                          fontSize: '0.8rem',
                          fontWeight: 700,
                          color: isOtherStaffLocked ? '#94a3b8' : '#0f172a',
                          backgroundColor: isOtherStaffLocked ? '#f1f5f9' : '#ffffff',
                          cursor: isOtherStaffLocked ? 'not-allowed' : 'text',
                          outline: 'none'
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '3px', minWidth: '85px', justifyContent: 'flex-end' }}>
                      <span style={{ fontSize: '0.88rem', fontWeight: 900, color: '#0f172a' }}>
                        {(Number(item.total) || 0).toLocaleString()}
                      </span>
                      <span style={{ fontSize: '0.72rem', color: '#64748b' }}>원</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* SUMMARY ROW (flexShrink: 0) */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '3px',
            backgroundColor: '#0f172a',
            color: '#ffffff',
            padding: '7px 12px',
            flexShrink: 0,
            boxSizing: 'border-box'
          }}>
            {/* 1행: [합계] · 총수량 ---------------- 합계금액 */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span style={{
                  backgroundColor: '#10b981',
                  color: '#ffffff',
                  padding: '2px 7px',
                  borderRadius: '4px',
                  fontWeight: 800,
                  fontSize: '0.8rem',
                  letterSpacing: '0.5px',
                  whiteSpace: 'nowrap'
                }}>
                  [합계]
                </span>
                <span style={{ fontSize: '0.82rem', color: '#cbd5e1', whiteSpace: 'nowrap' }}>
                  총수량: <strong style={{ color: '#38bdf8' }}>{totalQty}</strong>
                </span>
              </div>
              <span style={{ fontSize: '1.05rem', fontWeight: 900, color: '#ffffff', whiteSpace: 'nowrap' }}>
                {totalAmount.toLocaleString()}원
              </span>
            </div>

            {/* 2행: 미수금 (하단에 줄바꿈 없이 깔끔하게 분리 표시) */}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '1px solid rgba(255, 255, 255, 0.1)',
              paddingTop: '3px',
              marginTop: '1px'
            }}>
              <span style={{ fontSize: '0.74rem', color: '#94a3b8', fontWeight: 700, whiteSpace: 'nowrap' }}>
                거래처 총 미수금:
              </span>
              <span style={{ fontSize: '0.88rem', fontWeight: 900, color: '#fbbf24', letterSpacing: '-0.2px', whiteSpace: 'nowrap' }}>
                {finalBalance.toLocaleString()}원
              </span>
            </div>
          </div>

          {/* BOTTOM ACTION BAR (flexShrink: 0) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: '6px',
            padding: '8px 10px',
            backgroundColor: '#f1f5f9',
            borderTop: '1px solid #cbd5e1',
            flexShrink: 0,
            boxSizing: 'border-box'
          }}>
            <button
              type="button"
              onClick={handleNewInvoice}
              style={{
                height: '42px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontSize: '0.8rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
              }}
            >
              <FileText size={15} color="#3b82f6" /> 새전표
            </button>

            <button
              type="button"
              onClick={launchSeparateDepositSlip}
              style={{
                height: '42px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontSize: '0.8rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
              }}
            >
              <Wallet size={15} color="#10b981" /> 입금
            </button>

            <button
              type="button"
              onClick={() => setShowReceiptModal(true)}
              style={{
                height: '42px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontSize: '0.8rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
              }}
            >
              <Printer size={15} color="#64748b" /> 영수증
            </button>

            <button
              type="button"
              disabled={isSaving || isOtherStaffLocked}
              className="mobile-primary-action"
              onClick={handleManualSave}
              style={{
                height: '42px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: (isSaving || isOtherStaffLocked) ? '#94a3b8' : themeColor,
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '4px',
                cursor: (isSaving || isOtherStaffLocked) ? 'not-allowed' : 'pointer',
                opacity: isOtherStaffLocked ? 0.6 : 1,
                boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
              }}
            >
              <Save size={15} /> {isSaving ? '저장중' : (isOtherStaffLocked ? '조회전용' : '전표저장')}
            </button>
          </div>


        </div>
      </WindowModal>

      {/* 영수증 미리보기 모달 및 모바일 프린터 직접 인쇄 (화면 표시 & 출력) */}
      {showReceiptModal && createPortal(
        <div className="receipt-print-portal">
          <div className="receipt-modal-overlay" onClick={() => setShowReceiptModal(false)}>
            <div className="receipt-modal-card" onClick={(e) => e.stopPropagation()}>
              {/* 상단 툴바 (인쇄 시 숨김) */}
              <div className="receipt-modal-header receipt-modal-no-print">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 800, fontSize: '15px' }}>
                  <Printer size={18} color="#38bdf8" />
                  <span>거래명세표(전표) 영수증 미리보기</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    disabled={btPrintState.status === 'printing'}
                    onClick={async () => {
                      if (!defaultReceiptPrinter) {
                        window.print();
                        return;
                      }
                      const partnerObj = (partners || []).find(p => p.name === invoiceData.partner || String(p.id) === String(invoiceData.partnerId)) || {};
                      setBtPrintState({
                        status: 'printing',
                        title: '블루투스 프린터 전송 중',
                        message: `저장된 프린터(${defaultReceiptPrinter.name})에 연결하여 58mm 전표 데이터를 보내고 있습니다...`,
                        code: '',
                        bytesSent: 0
                      });
                      try {
                        const receiptPayload = buildSalesInvoiceReceiptData({
                          invoiceData,
                          companyInfo,
                          partnerObj,
                          previousBalance,
                          finalBalance,
                          showReceiptSignature
                        });
                        const res = await printReceiptData(receiptPayload, defaultReceiptPrinter);
                        setBtPrintState({
                          status: 'transmitted',
                          title: '프린터로 데이터 전송 완료',
                          message: `${res.printerName}로 인쇄 데이터(${res.bytesSent.toLocaleString()} bytes)를 전송했습니다. 실제 종이에 출력되었는지 확인해 주세요.`,
                          code: '',
                          bytesSent: res.bytesSent
                        });
                      } catch (err) {
                        const classified = classifyPrinterError(err);
                        setBtPrintState({
                          status: 'error',
                          title: classified.title,
                          message: classified.message,
                          code: classified.code,
                          bytesSent: 0
                        });
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      backgroundColor: btPrintState.status === 'printing' ? '#64748b' : '#0284c7',
                      color: '#ffffff',
                      border: 'none',
                      padding: '6px 12px',
                      borderRadius: '6px',
                      fontWeight: 700,
                      fontSize: '13px',
                      cursor: btPrintState.status === 'printing' ? 'wait' : 'pointer'
                    }}
                  >
                    <Printer size={15} />
                    <span>{btPrintState.status === 'printing' ? '전송 중...' : (defaultReceiptPrinter ? '58mm 인쇄' : '프린터 출력')}</span>
                  </button>
                  <button
                    onClick={() => {
                      setBtPrintState({ status: 'idle', title: '', message: '', code: '', bytesSent: 0 });
                      setShowReceiptModal(false);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    <X size={20} />
                  </button>
                </div>
              </div>

              {/* 블루투스 58mm 인쇄 상태/오류 배너 (인쇄 시 숨김) */}
              <div className="receipt-modal-no-print" style={{ padding: '6px 14px 0 14px' }}>
                {!defaultReceiptPrinter ? (
                  <div style={{ fontSize: '11.5px', color: '#475569', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '6px 10px' }}>
                    58mm 블루투스 직접 출력: <strong>[모바일 환경설정 → 전표 프린터]</strong>에서 기본 프린터를 저장하면 바로 출력됩니다.
                  </div>
                ) : btPrintState.status === 'idle' ? (
                  <div style={{ fontSize: '11.5px', color: '#15803d', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '6px', padding: '6px 10px' }}>
                    기본 전표 프린터 연결 대상: <strong>{defaultReceiptPrinter.name}</strong> (58mm 한글 래스터)
                  </div>
                ) : btPrintState.status === 'printing' ? (
                  <div style={{ fontSize: '12px', color: '#1d4ed8', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', padding: '8px 10px', fontWeight: 700 }}>
                    {btPrintState.message}
                  </div>
                ) : btPrintState.status === 'transmitted' ? (
                  <div style={{ fontSize: '12px', color: '#1d4ed8', backgroundColor: '#eff6ff', border: '1px solid #93c5fd', borderRadius: '6px', padding: '8px 10px' }}>
                    <div style={{ fontWeight: 800 }}>✓ {btPrintState.title}</div>
                    <div style={{ marginTop: '2px', color: '#334155' }}>{btPrintState.message}</div>
                  </div>
                ) : (
                  <div style={{ fontSize: '12px', color: '#991b1b', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '8px 10px' }}>
                    <div style={{ fontWeight: 800 }}>⚠ [{btPrintState.code}] {btPrintState.title}</div>
                    <div style={{ marginTop: '2px', color: '#b91c1c' }}>{btPrintState.message}</div>
                  </div>
                )}
              </div>

              {/* 영수증 본문 (스크롤 가능 / 인쇄 영역) */}
              <div className="receipt-scroll-body">
                <div className="print-statement" style={{ maxWidth: '480px', margin: '0 auto', color: '#0f172a', fontFamily: '-apple-system, BlinkMacSystemFont, "Malgun Gothic", "맑은 고딕", sans-serif' }}>
                  
                  {/* 1. Header Title & Date */}
                  <div style={{ marginBottom: '10px' }}>
                    <h1 style={{ textAlign: 'center', fontSize: '22px', fontWeight: '900', letterSpacing: '4px', margin: '0 0 8px 0', borderBottom: '2px solid #0f172a', paddingBottom: '6px' }}>
                      거래명세표(전표)
                    </h1>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' }}>
                      <div>
                        <strong>일 자 :</strong> <span>{invoiceData.date}</span>
                      </div>
                      <div style={{ color: '#64748b' }}>
                        전표번호 : {invoiceData.id || '-'}
                      </div>
                    </div>
                  </div>

                  {/* 2. 기본 정보: 공급받는자 & 공급자 */}
                  {(() => {
                    const partnerObj = (partners || []).find(p => p.name === invoiceData.partner || String(p.id) === String(invoiceData.partnerId)) || {};
                    return (
                      <table className="print-info-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '11px' }}>
                        <tbody>
                          <tr>
                            <th style={{ width: '4%', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', textAlign: 'center', padding: '4px 2px' }} rowSpan="4">
                              공<br/>급<br/>받<br/>는<br/>자
                            </th>
                            <th style={{ width: '16%', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>상호(거래처명)</th>
                            <td style={{ width: '30%', border: '1px solid #cbd5e1', padding: '4px 6px', fontWeight: '800' }}>
                              {partnerObj.name || invoiceData.partner || '-'} <span style={{ fontSize: '10px', fontWeight: 'normal', color: '#64748b' }}>귀하</span>
                            </td>
                            <th style={{ width: '4%', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', textAlign: 'center', padding: '4px 2px' }} rowSpan="4">
                              공<br/>급<br/>자
                            </th>
                            <th style={{ width: '16%', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>상호(회사명)</th>
                            <td style={{ width: '30%', border: '1px solid #cbd5e1', padding: '4px 6px', fontWeight: '800' }}>
                              {companyInfo.companyName || companyInfo.name || '본사'}
                            </td>
                          </tr>
                          <tr>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>대표자</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {partnerObj.ceo || partnerObj.representative || partnerObj.owner || '-'}
                            </td>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>대표자</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {companyInfo.representative || companyInfo.ceo || '-'}
                            </td>
                          </tr>
                          <tr>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>전화번호</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {partnerObj.phone || partnerObj.mobile || partnerObj.tel || '-'}
                            </td>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>전화번호</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {companyInfo.phone || companyInfo.tel || '-'}
                            </td>
                          </tr>
                          <tr>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>사업자번호</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {partnerObj.businessNo || partnerObj.businessNumber || partnerObj.bizNo || '-'}
                            </td>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }}>사업자번호</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {companyInfo.bizNumber || companyInfo.businessNo || '-'}
                            </td>
                          </tr>
                          <tr>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }} colSpan="2">업태 / 종목</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {[partnerObj.businessType || partnerObj.uptae, partnerObj.businessItem || partnerObj.jongmok].filter(Boolean).join(' / ') || '-'}
                            </td>
                            <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '4px 6px', textAlign: 'center' }} colSpan="2">업태 / 종목</th>
                            <td style={{ border: '1px solid #cbd5e1', padding: '4px 6px' }}>
                              {[companyInfo.businessType, companyInfo.businessCategory || companyInfo.businessItem].filter(Boolean).join(' / ') || '-'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    );
                  })()}

                  {/* 3. 품목 / 수량 / 단가 / 금액 목록 */}
                  <table className="print-item-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '11.5px' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#f1f5f9', borderTop: '2px solid #334155', borderBottom: '1px solid #cbd5e1' }}>
                        <th style={{ padding: '6px 8px', textAlign: 'left', width: '45%' }}>품목</th>
                        <th style={{ padding: '6px 4px', textAlign: 'center', width: '15%' }}>수량</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right', width: '20%' }}>단가</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right', width: '20%' }}>금액</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(invoiceData.items || []).map((item, idx) => (
                        <tr key={item.id || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                          <td style={{ padding: '6px 8px', textAlign: 'left', fontWeight: '600' }}>
                            {item.name}
                            {item.spec && <span style={{ fontSize: '10.5px', color: '#64748b', marginLeft: '4px' }}>({item.spec})</span>}
                          </td>
                          <td style={{ padding: '6px 4px', textAlign: 'center' }}>
                            {item.isBox ? `1박스 (${item.qty})` : item.qty}
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                            {(Number(item.price) || 0).toLocaleString()}
                          </td>
                          <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: '700' }}>
                            {(Number(item.total) || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ backgroundColor: '#f8fafc', borderTop: '2px solid #334155', borderBottom: '2px solid #334155' }}>
                        <td style={{ padding: '7px 8px', fontWeight: '800', textAlign: 'left' }}>합 계</td>
                        <td style={{ padding: '7px 4px', fontWeight: '800', textAlign: 'center' }}>
                          {(invoiceData.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0)}
                        </td>
                        <td style={{ padding: '7px 8px', textAlign: 'right', fontSize: '11px', color: '#64748b' }}>공급가 총계</td>
                        <td style={{ padding: '7px 8px', fontWeight: '900', textAlign: 'right', fontSize: '13.5px', color: '#0f172a' }}>
                          {totalAmount.toLocaleString()}원
                        </td>
                      </tr>
                    </tfoot>
                  </table>

                  {/* 4. 입금합계 및 입금종류별 합계금액, 전미수/입금합계/현미수 */}
                  <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '8px 10px', marginBottom: '8px', backgroundColor: '#ffffff' }}>
                    {/* 4-1. 입금종류별 합계금액 */}
                    <div style={{ marginBottom: '6px' }}>
                      <div style={{ fontSize: '10.5px', fontWeight: '800', color: '#475569', marginBottom: '4px' }}>
                        ■ 입금 내역 (입금종류별)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', textAlign: 'center' }}>
                        <div style={{ border: '1px solid #e2e8f0', borderRadius: '5px', padding: '4px 2px', backgroundColor: '#f8fafc' }}>
                          <span style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>현금</span>
                          <span style={{ fontSize: '11.5px', fontWeight: '700' }}>{(invoiceData.payments?.cash || 0).toLocaleString()}원</span>
                        </div>
                        <div style={{ border: '1px solid #e2e8f0', borderRadius: '5px', padding: '4px 2px', backgroundColor: '#f8fafc' }}>
                          <span style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>계좌</span>
                          <span style={{ fontSize: '11.5px', fontWeight: '700' }}>{(invoiceData.payments?.account || 0).toLocaleString()}원</span>
                        </div>
                        <div style={{ border: '1px solid #e2e8f0', borderRadius: '5px', padding: '4px 2px', backgroundColor: '#f8fafc' }}>
                          <span style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>카드</span>
                          <span style={{ fontSize: '11.5px', fontWeight: '700' }}>{(invoiceData.payments?.card || 0).toLocaleString()}원</span>
                        </div>
                        <div style={{ border: '1px solid #e2e8f0', borderRadius: '5px', padding: '4px 2px', backgroundColor: '#f8fafc' }}>
                          <span style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>어음</span>
                          <span style={{ fontSize: '11.5px', fontWeight: '700' }}>{(invoiceData.payments?.bill || 0).toLocaleString()}원</span>
                        </div>
                      </div>
                    </div>

                    {/* 4-2. 전미수, 입금합계, 현미수 순 정산 바 */}
                    <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '6px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', textAlign: 'center' }}>
                      <div style={{ padding: '5px 4px', backgroundColor: '#f8fafc', borderRadius: '5px', border: '1px solid #e2e8f0' }}>
                        <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#475569', marginBottom: '2px' }}>전미수</span>
                        <span style={{ fontSize: '12.5px', fontWeight: '800', color: '#1e293b' }}>
                          {previousBalance.toLocaleString()}원
                        </span>
                      </div>
                      <div style={{ padding: '5px 4px', backgroundColor: '#f0fdf4', borderRadius: '5px', border: '1px solid #bbf7d0' }}>
                        <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#15803d', marginBottom: '2px' }}>입금합계</span>
                        <span style={{ fontSize: '12.5px', fontWeight: '800', color: '#16a34a' }}>
                          {(invoiceData.receivedAmount || 0).toLocaleString()}원
                        </span>
                      </div>
                      <div style={{ padding: '5px 4px', backgroundColor: '#fef2f2', borderRadius: '5px', border: '1px solid #fecaca' }}>
                        <span style={{ display: 'block', fontSize: '10.5px', fontWeight: '700', color: '#b91c1c', marginBottom: '2px' }}>현미수</span>
                        <span style={{ fontSize: '12.5px', fontWeight: '900', color: '#dc2626' }}>
                          {finalBalance.toLocaleString()}원
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 5. 서명란 (모바일 설정에 따라 토글) */}
                  {showReceiptSignature && (
                    <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', backgroundColor: '#ffffff' }}>
                      <div style={{ fontSize: '11px', color: '#475569' }}>
                        상기 물품을 정히 영수(인수)함.
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: '700' }}>
                        <span>인수자 :</span>
                        <span style={{ display: 'inline-block', width: '100px', borderBottom: '1px solid #334155', textAlign: 'center', color: '#94a3b8', fontSize: '11px' }}>
                          ( 서 명 )
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="print-footer" style={{ marginTop: '10px', textAlign: 'center', fontSize: '11px', color: '#64748b' }}>
                    <p style={{ margin: 0 }}>감사합니다. 귀사의 일익 번창하심을 기원합니다.</p>
                  </div>
                </div>
              </div>

              {/* 하단 툴바 (인쇄 시 숨김) */}
              <div className="receipt-modal-footer receipt-modal-no-print">
                <button
                  disabled={btPrintState.status === 'printing'}
                  onClick={async () => {
                    if (!defaultReceiptPrinter) {
                      window.print();
                      return;
                    }
                    const partnerObj = (partners || []).find(p => p.name === invoiceData.partner || String(p.id) === String(invoiceData.partnerId)) || {};
                    setBtPrintState({
                      status: 'printing',
                      title: '블루투스 프린터 전송 중',
                      message: `저장된 프린터(${defaultReceiptPrinter.name})에 연결하여 58mm 전표 데이터를 보내고 있습니다...`,
                      code: '',
                      bytesSent: 0
                    });
                    try {
                      const receiptPayload = buildSalesInvoiceReceiptData({
                        invoiceData,
                        companyInfo,
                        partnerObj,
                        previousBalance,
                        finalBalance,
                        showReceiptSignature
                      });
                      const res = await printReceiptData(receiptPayload, defaultReceiptPrinter);
                      setBtPrintState({
                        status: 'transmitted',
                        title: '프린터로 데이터 전송 완료',
                        message: `${res.printerName}로 인쇄 데이터(${res.bytesSent.toLocaleString()} bytes)를 전송했습니다. 실제 종이에 출력되었는지 확인해 주세요.`,
                        code: '',
                        bytesSent: res.bytesSent
                      });
                    } catch (err) {
                      const classified = classifyPrinterError(err);
                      setBtPrintState({
                        status: 'error',
                        title: classified.title,
                        message: classified.message,
                        code: classified.code,
                        bytesSent: 0
                      });
                    }
                  }}
                  style={{
                    flex: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    backgroundColor: btPrintState.status === 'printing' ? '#64748b' : '#0284c7',
                    color: '#ffffff',
                    border: 'none',
                    padding: '11px',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: btPrintState.status === 'printing' ? 'wait' : 'pointer'
                  }}
                >
                  <Printer size={18} />
                  <span>
                    {btPrintState.status === 'printing'
                      ? '프린터 전송 중...'
                      : (defaultReceiptPrinter ? `58mm 인쇄 (${defaultReceiptPrinter.name})` : '영수증 인쇄 (프린터 출력)')}
                  </span>
                </button>
                {defaultReceiptPrinter && (
                  <button
                    onClick={() => window.print()}
                    style={{
                      flex: 0.9,
                      backgroundColor: '#e2e8f0',
                      color: '#334155',
                      border: 'none',
                      padding: '11px 8px',
                      borderRadius: '8px',
                      fontWeight: 700,
                      fontSize: '12.5px',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    브라우저 인쇄
                  </button>
                )}
                <button
                  onClick={() => {
                    setBtPrintState({ status: 'idle', title: '', message: '', code: '', bytesSent: 0 });
                    setShowReceiptModal(false);
                  }}
                  style={{
                    flex: 1,
                    backgroundColor: '#64748b',
                    color: '#ffffff',
                    border: 'none',
                    padding: '11px',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: 'pointer'
                  }}
                >
                  닫기
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      
      {/* Hidden Print Layout (거래명세표(전표) 영수증 인쇄) */}
      <div className="print-only-container">
        <div className="print-statement" style={{ maxWidth: '800px', margin: '0 auto', color: '#1e293b' }}>
          
          {/* 1. Header Title & Date */}
          <div className="print-header" style={{ marginBottom: '10px' }}>
            <h1 style={{ textAlign: 'center', fontSize: '26px', fontWeight: '900', letterSpacing: '4px', margin: '0 0 10px 0', borderBottom: '2px solid #000', paddingBottom: '8px' }}>
              거래명세표(전표)
            </h1>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '13px' }}>
              <div>
                <strong>일 자 :</strong> <span>{invoiceData.date}</span>
              </div>
              <div style={{ color: '#64748b' }}>
                전표번호 : {invoiceData.id || '-'}
              </div>
            </div>
          </div>

          {/* 2. 기본 정보: 공급받는자 & 공급자 */}
          {(() => {
            const partnerObj = (partners || []).find(p => p.name === invoiceData.partner || String(p.id) === String(invoiceData.partnerId)) || {};
            return (
              <table className="print-info-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '12px' }}>
                <tbody>
                  <tr>
                    <th style={{ width: '3%', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', textAlign: 'center', padding: '4px 2px' }} rowSpan="4">
                      공<br/>급<br/>받<br/>는<br/>자
                    </th>
                    <th style={{ width: '15%', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>상호(거래처명)</th>
                    <td style={{ width: '32%', border: '1px solid #cbd5e1', padding: '5px 8px', fontWeight: '800' }}>
                      {partnerObj.name || invoiceData.partner || '-'} <span style={{ fontSize: '11px', fontWeight: 'normal', color: '#64748b' }}>귀하</span>
                    </td>
                    <th style={{ width: '3%', backgroundColor: '#f1f5f9', border: '1px solid #cbd5e1', textAlign: 'center', padding: '4px 2px' }} rowSpan="4">
                      공<br/>급<br/>자
                    </th>
                    <th style={{ width: '15%', backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>상호(회사명)</th>
                    <td style={{ width: '32%', border: '1px solid #cbd5e1', padding: '5px 8px', fontWeight: '800' }}>
                      {companyInfo.companyName || companyInfo.name || '본사'}
                    </td>
                  </tr>
                  <tr>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>대표자</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {partnerObj.ceo || partnerObj.representative || partnerObj.owner || '-'}
                    </td>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>대표자</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {companyInfo.representative || companyInfo.ceo || '-'}
                    </td>
                  </tr>
                  <tr>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>전화번호</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {partnerObj.phone || partnerObj.mobile || partnerObj.tel || '-'}
                    </td>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>전화번호</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {companyInfo.phone || companyInfo.tel || '-'}
                    </td>
                  </tr>
                  <tr>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>사업자번호</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {partnerObj.businessNo || partnerObj.businessNumber || partnerObj.bizNo || '-'}
                    </td>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }}>사업자번호</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {companyInfo.bizNumber || companyInfo.businessNo || '-'}
                    </td>
                  </tr>
                  <tr>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }} colSpan="2">업태 / 종목</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {[partnerObj.businessType || partnerObj.uptae, partnerObj.businessItem || partnerObj.jongmok].filter(Boolean).join(' / ') || '-'}
                    </td>
                    <th style={{ backgroundColor: '#f8fafc', border: '1px solid #cbd5e1', padding: '5px 8px', textAlign: 'center' }} colSpan="2">업태 / 종목</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '5px 8px' }}>
                      {[companyInfo.businessType, companyInfo.businessCategory || companyInfo.businessItem].filter(Boolean).join(' / ') || '-'}
                    </td>
                  </tr>
                </tbody>
              </table>
            );
          })()}

          {/* 3. 품목 / 수량 / 단가 / 금액 목록 */}
          <table className="print-item-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '13px' }}>
            <thead>
              <tr style={{ backgroundColor: '#f1f5f9', borderTop: '2px solid #334155', borderBottom: '1px solid #cbd5e1' }}>
                <th style={{ padding: '7px 10px', textAlign: 'left', width: '45%' }}>품목</th>
                <th style={{ padding: '7px 6px', textAlign: 'center', width: '15%' }}>수량</th>
                <th style={{ padding: '7px 10px', textAlign: 'right', width: '20%' }}>단가</th>
                <th style={{ padding: '7px 10px', textAlign: 'right', width: '20%' }}>금액</th>
              </tr>
            </thead>
            <tbody>
              {(invoiceData.items || []).map((item, idx) => (
                <tr key={item.id || idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '7px 10px', textAlign: 'left', fontWeight: '600' }}>
                    {item.name}
                    {item.spec && <span style={{ fontSize: '11px', color: '#64748b', marginLeft: '6px' }}>({item.spec})</span>}
                  </td>
                  <td style={{ padding: '7px 6px', textAlign: 'center' }}>
                    {item.isBox ? `1박스 (${item.qty})` : item.qty}
                  </td>
                  <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                    {(Number(item.price) || 0).toLocaleString()}
                  </td>
                  <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: '700' }}>
                    {(Number(item.total) || 0).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ backgroundColor: '#f8fafc', borderTop: '2px solid #334155', borderBottom: '2px solid #334155' }}>
                <td style={{ padding: '8px 10px', fontWeight: '800', textAlign: 'left' }}>합 계</td>
                <td style={{ padding: '8px 6px', fontWeight: '800', textAlign: 'center' }}>
                  {(invoiceData.items || []).reduce((acc, it) => acc + (Number(it.qty) || 0), 0)}
                </td>
                <td style={{ padding: '8px 10px', textAlign: 'right', fontSize: '12px', color: '#64748b' }}>공급가액 총계</td>
                <td style={{ padding: '8px 10px', fontWeight: '900', textAlign: 'right', fontSize: '15px', color: '#0f172a' }}>
                  {totalAmount.toLocaleString()}원
                </td>
              </tr>
            </tfoot>
          </table>

          {/* 4. 입금합계 및 입금종류별 합계금액, 전미수/입금합계/현미수 */}
          <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '10px 14px', marginBottom: '10px', backgroundColor: '#ffffff' }}>
            {/* 4-1. 입금종류별 합계금액 */}
            <div style={{ marginBottom: '8px' }}>
              <div style={{ fontSize: '11px', fontWeight: '800', color: '#475569', marginBottom: '5px' }}>
                ■ 입금 내역 (입금종류별)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', textAlign: 'center' }}>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 4px', backgroundColor: '#f8fafc' }}>
                  <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>현금</span>
                  <span style={{ fontSize: '13px', fontWeight: '700' }}>{(invoiceData.payments?.cash || 0).toLocaleString()}원</span>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 4px', backgroundColor: '#f8fafc' }}>
                  <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>계좌</span>
                  <span style={{ fontSize: '13px', fontWeight: '700' }}>{(invoiceData.payments?.account || 0).toLocaleString()}원</span>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 4px', backgroundColor: '#f8fafc' }}>
                  <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>카드</span>
                  <span style={{ fontSize: '13px', fontWeight: '700' }}>{(invoiceData.payments?.card || 0).toLocaleString()}원</span>
                </div>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 4px', backgroundColor: '#f8fafc' }}>
                  <span style={{ display: 'block', fontSize: '11px', color: '#64748b' }}>어음</span>
                  <span style={{ fontSize: '13px', fontWeight: '700' }}>{(invoiceData.payments?.bill || 0).toLocaleString()}원</span>
                </div>
              </div>
            </div>

            {/* 4-2. 전미수, 입금합계, 현미수 순 정산 바 */}
            <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '8px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', textAlign: 'center' }}>
              <div style={{ padding: '6px', backgroundColor: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                <span style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#475569', marginBottom: '2px' }}>전미수</span>
                <span style={{ fontSize: '14px', fontWeight: '800', color: '#1e293b' }}>
                  {previousBalance.toLocaleString()}원
                </span>
              </div>
              <div style={{ padding: '6px', backgroundColor: '#f0fdf4', borderRadius: '6px', border: '1px solid #bbf7d0' }}>
                <span style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#15803d', marginBottom: '2px' }}>입금합계</span>
                <span style={{ fontSize: '14px', fontWeight: '800', color: '#16a34a' }}>
                  {(invoiceData.receivedAmount || 0).toLocaleString()}원
                </span>
              </div>
              <div style={{ padding: '6px', backgroundColor: '#fef2f2', borderRadius: '6px', border: '1px solid #fecaca' }}>
                <span style={{ display: 'block', fontSize: '11px', fontWeight: '700', color: '#b91c1c', marginBottom: '2px' }}>현미수</span>
                <span style={{ fontSize: '14px', fontWeight: '900', color: '#dc2626' }}>
                  {finalBalance.toLocaleString()}원
                </span>
              </div>
            </div>
          </div>

          {/* 5. 서명란 (모바일 설정에 따라 토글) */}
          {showReceiptSignature && (
            <div style={{ border: '1px solid #cbd5e1', borderRadius: '8px', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', backgroundColor: '#ffffff' }}>
              <div style={{ fontSize: '12px', color: '#475569' }}>
                상기 물품을 정히 영수(인수)함.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: '700' }}>
                <span>인수자 :</span>
                <span style={{ display: 'inline-block', width: '120px', borderBottom: '1px solid #334155', textAlign: 'center', color: '#94a3b8', fontSize: '11px' }}>
                  ( 서 명 )
                </span>
              </div>
            </div>
          )}

          <div className="print-footer" style={{ marginTop: '14px', textAlign: 'center', fontSize: '12px', color: '#64748b' }}>
            <p style={{ margin: 0 }}>감사합니다. 귀사의 일익 번창하심을 기원합니다.</p>
          </div>
        </div>
      </div>
      <ConfirmDialogModal {...confirmDialogProps} />
    </>
  );
};

export default SalesInvoice;
