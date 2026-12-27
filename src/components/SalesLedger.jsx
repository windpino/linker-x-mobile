import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Printer, Download, Search, RotateCw, Settings, X, ChevronDown } from 'lucide-react';
import WindowModal from './WindowModal';
import { matchesInitialSound } from '../utils/koreanUtils';
import { exportToExcel } from '../utils/excelUtils';
import { addDays, DateNavButton, DateRangeWithArrows, formatMonthDay } from '../utils/dateNavigationUtils';
import { formatSalesLedgerItemName } from '../utils/logisticsReturnUtils';
import {
  buildDualPartnerNameSet,
  isPurchaseFromDualPartner,
  extractPurchaseInvoiceItems,
  extractPurchaseInvoicePayments,
  calculateDualPartnerPriorPayables,
  listPartnersWithNegativeSales,
  previewNegativeSalesConversion
} from '../utils/dualPartnerLedgerUtils';
import {
  MOBILE_SALES_LEDGER_COLUMNS,
  getDefaultVisibleColumns,
  getVisibleColumnCount,
  getHiddenColumnCount,
  toggleVisibleColumn,
  loadSalesLedgerVisibleColumns,
  saveSalesLedgerVisibleColumns
} from '../utils/salesLedgerColumnsUtils';
import {
  PRINT_PAPER_SIZES,
  getPaperLayoutMetrics,
  computePaperAutoFitScale,
  loadPrintPreferences,
  savePrintPreferences
} from '../utils/printPaperUtils';

const SalesLedger = ({ 
  onClose, 
  salesInvoices = [], 
  purchaseInvoices = [],
  partners = [], 
  onOpenInvoice, 
  onOpenPurchaseInvoice = null,
  onConvertNegativeSalesToPurchases = null,
  currentUser, 
  onUpdateInvoice, 
  zIndex, 
  initialPartner = '', 
  initialDate = '',
  staffList = [],
  warehouses = [],
  categories = [],
  products = []
}) => {
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [searchText, setSearchText] = useState('');
  const [selectedPartner, setSelectedPartner] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showDailySubtotal, setShowDailySubtotal] = useState(false);
  const [includeDualPurchases, setIncludeDualPurchases] = useState(true);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertTargetPartner, setConvertTargetPartner] = useState('');
  const [isConvertingNeg, setIsConvertingNeg] = useState(false);
  const [convertNotice, setConvertNotice] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const searchRef = useRef(null);

  // 표시 항목(컬럼) 가리기/보이기 설정
  const [visibleColumns, setVisibleColumns] = useState(() =>
    loadSalesLedgerVisibleColumns(currentUser, MOBILE_SALES_LEDGER_COLUMNS, 'mobile')
  );
  const [isColSettingsOpen, setIsColSettingsOpen] = useState(false);
  const colSettingsRef = useRef(null);

  // 인쇄 방향 / 용지 크기 / 용지 자동 맞춤 설정 (기본: A4 가로 + 자동 맞춤 ON)
  const initialPrintPrefs = useMemo(() => loadPrintPreferences(), []);
  const [printOrientation, setPrintOrientation] = useState(initialPrintPrefs.orientation);
  const [printPaperSize, setPrintPaperSize] = useState(initialPrintPrefs.paperSize);
  const [printAutoFit, setPrintAutoFit] = useState(initialPrintPrefs.autoFit);
  const [isPrintMenuOpen, setIsPrintMenuOpen] = useState(false);
  const printMenuRef = useRef(null);

  useEffect(() => {
    const handlePrintPrefsMessage = (e) => {
      const data = e?.data;
      if (!data || data.type !== 'salesLedgerPrintPrefsChanged') return;
      if (data.orientation === 'portrait' || data.orientation === 'landscape') {
        setPrintOrientation(data.orientation);
      }
      if (data.paperSize && PRINT_PAPER_SIZES.some((p) => p.key === data.paperSize)) {
        setPrintPaperSize(data.paperSize);
      }
      if (typeof data.autoFit === 'boolean') {
        setPrintAutoFit(data.autoFit);
      }
    };
    window.addEventListener('message', handlePrintPrefsMessage);
    return () => window.removeEventListener('message', handlePrintPrefsMessage);
  }, []);
  const containerRef = useRef(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 0;
      if (w > 0) setContainerWidth((prev) => (Math.abs(prev - w) >= 1 ? w : prev));
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const isCompactWidth = containerWidth > 0 && containerWidth < 400;
  const colMetrics = useMemo(() => {
    const px = isCompactWidth ? 5 : 8;
    const dateW = isCompactWidth ? 36 : 42;
    const priceW = isCompactWidth ? 58 : 68;
    const qtyW = isCompactWidth ? 38 : 46;
    const amountW = isCompactWidth ? 68 : 80;
    const balanceW = isCompactWidth ? 66 : 78;
    return { px, dateW, priceW, qtyW, amountW, balanceW };
  }, [isCompactWidth]);

  useEffect(() => {
    setVisibleColumns(loadSalesLedgerVisibleColumns(currentUser, MOBILE_SALES_LEDGER_COLUMNS, 'mobile'));
  }, [currentUser?.companyId, currentUser?.userId, currentUser?.uid, currentUser?.authUid]);

  const handleToggleColumn = useCallback((colKey) => {
    setVisibleColumns((prev) => {
      const { next, blocked } = toggleVisibleColumn(prev, colKey, MOBILE_SALES_LEDGER_COLUMNS);
      if (blocked) return prev;
      saveSalesLedgerVisibleColumns(currentUser, next, MOBILE_SALES_LEDGER_COLUMNS, 'mobile');
      return next;
    });
  }, [currentUser]);

  const handleShowAllColumns = useCallback(() => {
    const allVisible = getDefaultVisibleColumns(MOBILE_SALES_LEDGER_COLUMNS);
    setVisibleColumns(allVisible);
    saveSalesLedgerVisibleColumns(currentUser, allVisible, MOBILE_SALES_LEDGER_COLUMNS, 'mobile');
  }, [currentUser]);

  const handleResetColumns = useCallback(() => {
    const defaults = getDefaultVisibleColumns(MOBILE_SALES_LEDGER_COLUMNS);
    setVisibleColumns(defaults);
    saveSalesLedgerVisibleColumns(currentUser, defaults, MOBILE_SALES_LEDGER_COLUMNS, 'mobile');
  }, [currentUser]);

  const visibleColumnCount = useMemo(
    () => getVisibleColumnCount(visibleColumns, MOBILE_SALES_LEDGER_COLUMNS),
    [visibleColumns]
  );
  const hiddenColumnCount = useMemo(
    () => getHiddenColumnCount(visibleColumns, MOBILE_SALES_LEDGER_COLUMNS),
    [visibleColumns]
  );

  useEffect(() => {
    const handleClick = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
      if (colSettingsRef.current && !colSettingsRef.current.contains(e.target)) {
        setIsColSettingsOpen(false);
      }
      if (printMenuRef.current && !printMenuRef.current.contains(e.target)) {
        setIsPrintMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => {
    if (initialPartner) {
      const cleanPartner = typeof initialPartner === 'object' ? (initialPartner?.name || '') : String(initialPartner || '');
      setSelectedPartner(cleanPartner.trim());
      setSearchText(cleanPartner.trim());
    } else {
      setSelectedPartner('');
      setSearchText('');
    }

    if (initialDate) {
      const parts = initialDate.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10);
        const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
        const lastDayDate = new Date(year, month, 0);
        const lastDay = `${year}-${String(month).padStart(2, '0')}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
        setStartDate(firstDay);
        setEndDate(lastDay);
      }
    } else {
      const today = new Date();
      const formatStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      setStartDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`);
      setEndDate(formatStr(today));
    }
  }, [initialPartner, initialDate]);

  // 거래처 자동완성 목록
  const uniquePartners = [...new Set(
    (partners || []).map(p => p.name).concat((salesInvoices || []).map(inv => inv.partner)).filter(Boolean)
  )];
  const cleanSearch = searchText.trim();
  const suggestions = cleanSearch
    ? uniquePartners.filter(name => matchesInitialSound(name, cleanSearch))
    : uniquePartners.slice(0, 30);

  // 전표 내 품목 추출
  const getMatchingInvoiceItems = (inv) => {
    if (inv.isDepositOnly || inv.type === 'deposit' || inv.slipType === '입금전표') {
      return [];
    }
    if (!inv.items || inv.items.length === 0) {
      if (Number(inv.totalAmount || 0) > 0) {
        return [{ name: '매출', total: inv.totalAmount || 0, qty: 1, price: inv.totalAmount || 0 }];
      }
      return [];
    }
    return inv.items;
  };

  const isAdmin = Boolean(
    currentUser?.role === 'super_admin' ||
    currentUser?.role === 'admin' ||
    currentUser?.role === 'owner' ||
    currentUser?.role === 'representative' ||
    currentUser?.role === 'ceo' ||
    currentUser?.role === 'company' ||
    currentUser?.isCompanyAdmin === true ||
    currentUser?.isMasterAdmin === true ||
    currentUser?.isTenantAdmin === true ||
    currentUser?.authRole === 'tenant_admin' ||
    currentUser?.jobTitle === '대표' ||
    currentUser?.jobTitle === '대표자' ||
    currentUser?.jobTitle === '대표이사' ||
    currentUser?.userId === 'admin' ||
    currentUser?.allowAllEditDelete === true
  );

  const dualPartnerNameSet = useMemo(() => buildDualPartnerNameSet(partners), [partners]);
  const negativeSalesPartners = useMemo(() => {
    if (!onConvertNegativeSalesToPurchases) return [];
    return listPartnersWithNegativeSales({ salesInvoices, purchaseInvoices });
  }, [onConvertNegativeSalesToPurchases, salesInvoices, purchaseInvoices]);

  const convertPreview = useMemo(() => {
    if (!convertModalOpen || !convertTargetPartner) return null;
    return previewNegativeSalesConversion({
      salesInvoices,
      purchaseInvoices,
      targetPartnerName: convertTargetPartner
    });
  }, [convertModalOpen, convertTargetPartner, salesInvoices, purchaseInvoices]);

  const openConvertModal = () => {
    if (negativeSalesPartners.length === 0) return;
    const preferred =
      negativeSalesPartners.find((p) => p.partnerName === '낚시야부산점') ||
      (selectedPartner ? negativeSalesPartners.find((p) => p.partnerName === selectedPartner) : null) ||
      negativeSalesPartners[0];
    setConvertTargetPartner(preferred?.partnerName || '');
    setConvertModalOpen(true);
  };

  const handleConfirmConvertNegativeSales = async () => {
    if (!onConvertNegativeSalesToPurchases || !convertTargetPartner || isConvertingNeg) return;
    setIsConvertingNeg(true);
    try {
      const res = await onConvertNegativeSalesToPurchases(convertTargetPartner);
      setConvertModalOpen(false);
      if (res && res.convertedInvoices > 0) {
        setConvertNotice({
          type: 'success',
          text: `[${convertTargetPartner}] ${res.convertedInvoices}건 (${Number(res.convertedAmount || 0).toLocaleString()}원)을 매입으로 전환·상계했습니다.`
        });
      } else {
        setConvertNotice({
          type: 'info',
          text: `[${convertTargetPartner}] 전환할 마이너스 내역이 없습니다.`
        });
      }
    } catch (err) {
      setConvertNotice({
        type: 'error',
        text: `전환 오류: ${err?.message || '알 수 없는 오류'}`
      });
    } finally {
      setIsConvertingNeg(false);
    }
  };

  // 1. 전기 이월액 계산 (혼합 거래처 매입 상계 포함)
  let carriedForward = 0;
  const partnerObj = (partners || []).find(p => p.name === selectedPartner);
  const initialBase = partnerObj ? Number(partnerObj.initialReceivables || partnerObj.receivablesBase || 0) : 0;

  const priorInvoices = (salesInvoices || []).filter(inv => {
    if (!inv.date || inv.date >= startDate) return false;
    if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
    return true;
  });
  const priorSales = priorInvoices.reduce((sum, inv) => {
    const items = getMatchingInvoiceItems(inv);
    return sum + items.reduce((s, item) => s + (item.total || 0), 0);
  }, 0);
  const priorReceived = priorInvoices.reduce((sum, inv) => sum + (Number(inv.receivedAmount || 0) + Number(inv.discount || 0)), 0);
  const priorDualPayables = (includeDualPurchases && dualPartnerNameSet.size > 0 && Array.isArray(purchaseInvoices))
    ? calculateDualPartnerPriorPayables({
        purchaseInvoices,
        dualPartnerNameSet,
        startDate,
        partnerMatcher: selectedPartner ? (inv) => (inv.partner || '').trim() === selectedPartner.trim() : null
      })
    : 0;
  carriedForward = initialBase + priorSales - priorDualPayables - priorReceived;

  // 2. 조회 기간 내 데이터 필터링 및 일자별 그룹화
  const currentInvoices = (salesInvoices || [])
    .filter(inv => {
      if (!inv.date || inv.date < startDate || inv.date > endDate) return false;
      if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : (Number(a.id) || 0);
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : (Number(b.id) || 0);
      return timeA - timeB;
    });

  const currentDualPurchases = (includeDualPurchases && dualPartnerNameSet.size > 0 && Array.isArray(purchaseInvoices))
    ? purchaseInvoices
        .filter(inv => {
          if (!inv || !inv.date || inv.date < startDate || inv.date > endDate) return false;
          if (!isPurchaseFromDualPartner(inv, dualPartnerNameSet)) return false;
          if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
          return true;
        })
        .sort((a, b) => {
          if (a.date !== b.date) return a.date.localeCompare(b.date);
          const timeA = a.createdAt ? new Date(a.createdAt).getTime() : (Number(a.id) || 0);
          const timeB = b.createdAt ? new Date(b.createdAt).getTime() : (Number(b.id) || 0);
          return timeA - timeB;
        })
    : [];

  const invoicesByDate = {};
  const purchasesByDate = {};
  const allDateKeys = new Set();
  currentInvoices.forEach(inv => {
    allDateKeys.add(inv.date);
    if (!invoicesByDate[inv.date]) invoicesByDate[inv.date] = [];
    invoicesByDate[inv.date].push(inv);
  });
  currentDualPurchases.forEach(pinv => {
    allDateKeys.add(pinv.date);
    if (!purchasesByDate[pinv.date]) purchasesByDate[pinv.date] = [];
    purchasesByDate[pinv.date].push(pinv);
  });

  const rows = [];
  let runningBalance = carriedForward;
  let totalSales = 0;
  let totalPurchases = 0;
  let totalReceived = 0;

  const sortedDates = Array.from(allDateKeys).sort();
  sortedDates.forEach(dateStr => {
    const dayInvoices = invoicesByDate[dateStr] || [];
    const dayPurchases = purchasesByDate[dateStr] || [];
    const dayRows = [];

    let dayTotalQty = 0;
    let dayTotalAmount = 0;
    let dayTotalReceived = 0;
    let dayTotalPurchaseOffset = 0;

    dayInvoices.forEach(inv => {
      const partner = (partners || []).find(p => p.name === inv.partner);
      const partnerBankAccount = partner ? partner.bankAccount : '';
      const invManager = String(inv.manager || partner?.manager || inv.creator || '').trim();

      // A. 매출 품목
      const items = getMatchingInvoiceItems(inv);
      items.forEach((item, idx) => {
        const itemTotal = Number(item.total || 0);
        const itemQty = Number(item.qty || 0);
        runningBalance += itemTotal;
        dayTotalQty += itemQty;
        dayTotalAmount += itemTotal;
        totalSales += itemTotal;

        const isReturnInv = Boolean(inv.type === 'return' || inv.isReturn === true);
        const rawName = item.productNameSnapshot || item.name || '품목';
        const returnReason = isReturnInv ? String(item.returnReason || inv.returnReason || '').trim() : '';

        dayRows.push({
          rowType: 'sale',
          invoiceId: inv.id,
          invObj: inv,
          date: dateStr,
          manager: invManager,
          partner: inv.partner,
          name: formatSalesLedgerItemName(inv, item),
          rawName,
          isReturn: isReturnInv,
          returnReason,
          spec: item.spec || '',
          qty: itemQty,
          price: Number(item.price || 0),
          total: itemTotal,
          balance: runningBalance
        });
      });

      // B. 입금 내역
      const paymentsList = [];
      if (inv.payments) {
        if (inv.payments.cash > 0) paymentsList.push({ type: 'cash', amount: inv.payments.cash, label: '입금(현금)' });
        if (inv.payments.account > 0) {
          const rawAcc = inv.selectedAccount || inv.paymentList?.[0]?.selectedAccount || partnerBankAccount || inv.accountInfo || inv.bankAccount || '';
          const accText = (rawAcc && rawAcc !== '선택안함' && rawAcc !== '-') ? String(rawAcc).trim() : '';
          paymentsList.push({ type: 'account', amount: inv.payments.account, label: accText ? `입금(통장) ${accText}` : '입금(통장)', spec: '' });
        }
        if (inv.payments.card > 0) paymentsList.push({ type: 'card', amount: inv.payments.card, label: '입금(카드)' });
        if (inv.payments.bill > 0) paymentsList.push({ type: 'bill', amount: inv.payments.bill, label: '입금(어음)' });
      }
      if (paymentsList.length === 0 && (Number(inv.receivedAmount || 0) > 0)) {
        paymentsList.push({ type: 'cash', amount: Number(inv.receivedAmount || 0), label: '입금(현금)' });
      }

      paymentsList.forEach(pm => {
        runningBalance -= pm.amount;
        dayTotalReceived += pm.amount;
        totalReceived += pm.amount;

        dayRows.push({
          rowType: 'payment',
          invoiceId: inv.id,
          invObj: inv,
          date: dateStr,
          manager: invManager,
          partner: inv.partner,
          name: pm.label,
          qty: 0,
          price: 0,
          total: 0,
          received: pm.amount,
          balance: runningBalance
        });
      });

      // C. 할인
      if (Number(inv.discount || 0) > 0) {
        const disc = Number(inv.discount);
        runningBalance -= disc;
        dayTotalReceived += disc;
        totalReceived += disc;

        dayRows.push({
          rowType: 'discount',
          invoiceId: inv.id,
          invObj: inv,
          date: dateStr,
          manager: invManager,
          partner: inv.partner,
          name: '할인(DC)',
          qty: 0,
          price: 0,
          total: 0,
          received: disc,
          balance: runningBalance
        });
      }
    });

    // D. 혼합 거래처 매입 / 지급 / 매입할인 상계
    dayPurchases.forEach(pinv => {
      const partner = (partners || []).find(p => p.name === pinv.partner);
      const invManager = String(pinv.manager || partner?.manager || pinv.creator || '').trim();
      const pItems = extractPurchaseInvoiceItems(pinv);
      pItems.forEach(item => {
        const itemQty = Number(item.qty || 0);
        const itemTotal = Number(item.total ?? (itemQty * (Number(item.price) || 0)));
        const rawName = item.productNameSnapshot || item.name || '매입';
        runningBalance -= itemTotal;
        dayTotalPurchaseOffset += itemTotal;
        totalPurchases += itemTotal;

        dayRows.push({
          rowType: 'purchase',
          isPurchaseRow: true,
          invoiceId: pinv.id,
          invObj: pinv,
          date: dateStr,
          manager: invManager,
          partner: pinv.partner,
          name: `[매입] ${rawName}`,
          rawName,
          spec: item.spec || '',
          qty: itemQty,
          price: Number(item.price || 0),
          total: 0,
          received: itemTotal,
          balance: runningBalance
        });
      });

      extractPurchaseInvoicePayments(pinv).forEach(pm => {
        const amt = Number(pm.amount || 0);
        if (amt <= 0) return;
        runningBalance += amt;
        dayTotalPurchaseOffset -= amt;
        totalPurchases -= amt;
        dayRows.push({
          rowType: 'purchasePayment',
          isPurchaseRow: true,
          invoiceId: pinv.id,
          invObj: pinv,
          date: dateStr,
          manager: invManager,
          partner: pinv.partner,
          name: `[지급] ${pm.label}`,
          rawName: pm.label,
          qty: 0,
          price: 0,
          total: amt,
          received: 0,
          balance: runningBalance
        });
      });

      if (Number(pinv.discount || 0) > 0) {
        const disc = Number(pinv.discount);
        runningBalance += disc;
        dayTotalPurchaseOffset -= disc;
        totalPurchases -= disc;
        dayRows.push({
          rowType: 'purchaseDiscount',
          isPurchaseRow: true,
          invoiceId: pinv.id,
          invObj: pinv,
          date: dateStr,
          manager: invManager,
          partner: pinv.partner,
          name: '[매입할인] 할인(DC)',
          rawName: '매입할인(DC)',
          qty: 0,
          price: 0,
          total: disc,
          received: 0,
          balance: runningBalance
        });
      }
    });

    if (dayRows.length > 0) {
      rows.push(...dayRows);

      // 일계 체크 시 해당 날짜 끝에 일계 행 추가
      if (showDailySubtotal) {
        rows.push({
          rowType: 'subtotal',
          date: dateStr,
          name: dayTotalPurchaseOffset !== 0 ? '【 일계 (매입상계 포함) 】' : '【 일계 】',
          qty: dayTotalQty,
          total: dayTotalAmount,
          received: dayTotalReceived + dayTotalPurchaseOffset,
          balance: runningBalance
        });
      }
    }
  });

  const balance = carriedForward + totalSales - totalPurchases - totalReceived;

  // 일자 표시: YYYY-MM-DD -> MM.DD (월.일만 표기)
  const formatShortDate = (dateStr) => {
    if (!dateStr) return '';
    return formatMonthDay(dateStr);
  };

  const handleExcelExport = () => {
    const dataToExport = rows.map(r => {
      const rowObj = {};
      if (visibleColumns.date !== false) rowObj['일자'] = r.date;
      if (visibleColumns.manager !== false) rowObj['담당직원'] = r.manager || '';
      if (visibleColumns.partner !== false) rowObj['거래처'] = r.partner || selectedPartner || '';
      if (visibleColumns.name !== false) rowObj['구분/상품명'] = r.name;
      if (visibleColumns.spec !== false) rowObj['규격'] = r.spec || '';
      if (visibleColumns.price !== false) rowObj['단가'] = r.price || '';
      if (visibleColumns.qty !== false) rowObj['수량'] = r.qty || '';
      if (visibleColumns.total !== false) rowObj['금액'] = r.total || '';
      if (visibleColumns.received !== false) rowObj['입금액'] = r.received || '';
      if (visibleColumns.balance !== false) rowObj['잔액'] = r.balance || '';
      return rowObj;
    });
    exportToExcel(dataToExport, `매출원장_${selectedPartner || '전체'}_${startDate}_${endDate}`);
  };

  const handlePrint = (
    targetOrientation = printOrientation,
    targetPaperSize = printPaperSize,
    targetAutoFit = printAutoFit
  ) => {
    const safeOrientation = targetOrientation === 'portrait' ? 'portrait' : 'landscape';
    const safePaperSize = PRINT_PAPER_SIZES.some((p) => p.key === targetPaperSize) ? targetPaperSize : 'A4';
    const safeAutoFit = targetAutoFit !== false;
    const isPortrait = safeOrientation === 'portrait';
    const initialMetrics = getPaperLayoutMetrics(safePaperSize, safeOrientation);

    savePrintPreferences({
      orientation: safeOrientation,
      paperSize: safePaperSize,
      autoFit: safeAutoFit
    });

    const printWindow = window.open('', '_blank', 'width=1100,height=860,scrollbars=yes,resizable=yes');
    if (!printWindow) {
      // 모바일 팝업 차단 환경 폴백: 현재 문서에 @page 스타일 주입 후 인쇄 실행
      let fallbackStyle = document.getElementById('mobile-ledger-dynamic-print-style');
      if (!fallbackStyle) {
        fallbackStyle = document.createElement('style');
        fallbackStyle.id = 'mobile-ledger-dynamic-print-style';
        document.head.appendChild(fallbackStyle);
      }
      fallbackStyle.textContent = `${initialMetrics.cssPageRule} @media print { .sales-ledger-controls { display: none !important; } }`;
      window.print();
      return;
    }

    const totalQty = rows.reduce((sum, r) => {
      if (r.rowType === 'subtotal' || r.rowType === 'carriedForward' || r.rowType === 'payment' || r.rowType === 'discount') return sum;
      return sum + (Number(r.qty) || 0);
    }, 0);

    const allPrintCols = [
      { key: 'date', visKey: 'date', label: '거래일자', widthLand: 10, widthPort: 12 },
      { key: 'manager', visKey: 'manager', label: '담당직원', widthLand: 9, widthPort: 11 },
      { key: 'partner', visKey: 'partner', label: '거래처', widthLand: 15, widthPort: 16 },
      { key: 'name', visKey: 'name', label: '구분/상품명', widthLand: 24, widthPort: 24 },
      { key: 'spec', visKey: 'spec', label: '규격', widthLand: 9, widthPort: 9 },
      { key: 'qty', visKey: 'qty', label: '수량', widthLand: 6, widthPort: 7 },
      { key: 'price', visKey: 'price', label: '단가', widthLand: 8, widthPort: 9 },
      { key: 'total', visKey: 'total', label: '금액', widthLand: 10, widthPort: 11 },
      { key: 'received', visKey: 'received', label: '입금액', widthLand: 10, widthPort: 11 },
      { key: 'balance', visKey: 'balance', label: '잔액', widthLand: 11, widthPort: 12 }
    ];
    const finalPrintCols = allPrintCols.filter((c) => visibleColumns[c.visKey] !== false);
    const activeCols = finalPrintCols.length > 0 ? finalPrintCols : [allPrintCols[3]];
    const totalWeight = activeCols.reduce((sum, c) => sum + (isPortrait ? c.widthPort : c.widthLand), 0) || 100;
    const printColKeys = new Set(activeCols.map((c) => c.key));
    const leadingSpan = ['date', 'manager', 'partner', 'name', 'spec'].filter((k) => printColKeys.has(k)).length;

    const initialAutoFitFactor = computePaperAutoFitScale({
      paperKey: safePaperSize,
      orientation: safeOrientation,
      visibleColCount: activeCols.length,
      autoFit: safeAutoFit
    });
    const initialAutoFitPct = Math.round(initialAutoFitFactor * 100);
    const paperSpecsJson = JSON.stringify(PRINT_PAPER_SIZES);
    const colConfigJson = JSON.stringify(activeCols);
    const paperSelectOptionsHtml = PRINT_PAPER_SIZES.map(
      (spec) => `<option value="${spec.key}"${spec.key === safePaperSize ? ' selected' : ''}>${spec.label}</option>`
    ).join('');

    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const now = new Date();
    const printTimeStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const partnerLabel = selectedPartner ? selectedPartner : '전체 거래처';

    const colgroupHtml = activeCols.map((c) => {
      const pct = (((isPortrait ? c.widthPort : c.widthLand) / totalWeight) * 100).toFixed(2);
      return `<col class="col-${c.key}" style="width:${pct}%">`;
    }).join('');
    const theadHtml = activeCols.map((c) => `<th>${esc(c.label)}</th>`).join('');
    const bodyRowsHtml = rows.map((r) => {
      let rowBg = '#ffffff';
      let extraStyle = '';
      if (r.rowType === 'carriedForward') {
        rowBg = '#fffbeb';
        extraStyle = 'font-weight:700;color:#b45309;';
      } else if (r.rowType === 'subtotal') {
        rowBg = '#f1f5f9';
        extraStyle = 'font-weight:800;color:#1e293b;';
      } else if (r.rowType === 'payment') {
        rowBg = '#eff6ff';
      } else if (r.rowType === 'discount') {
        rowBg = '#fef2f2';
      } else if (r.rowType === 'purchase' || r.rowType === 'purchasePayment' || r.rowType === 'purchaseDiscount') {
        rowBg = '#f5f3ff';
      }
      const cellMap = {
        date: `<td style="text-align:center;white-space:nowrap;">${esc(r.rowType === 'carriedForward' ? '[전월이월]' : (r.date || ''))}</td>`,
        manager: `<td style="text-align:center;white-space:nowrap;">${esc(r.manager || '')}</td>`,
        partner: `<td style="text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(r.partner || '')}</td>`,
        name: `<td style="text-align:left;">${esc(r.name || '')}</td>`,
        spec: `<td style="text-align:left;">${esc(r.spec || '')}</td>`,
        qty: `<td style="text-align:right;white-space:nowrap;">${r.qty ? Number(r.qty).toLocaleString() : ''}</td>`,
        price: `<td style="text-align:right;white-space:nowrap;">${r.price ? Number(r.price).toLocaleString() : ''}</td>`,
        total: `<td style="text-align:right;white-space:nowrap;font-weight:600;">${r.total ? Number(r.total).toLocaleString() : ''}</td>`,
        received: `<td style="text-align:right;white-space:nowrap;color:${r.isPurchaseRow ? '#7c3aed' : '#1d4ed8'};font-weight:700;">${r.received ? Number(r.received).toLocaleString() : ''}</td>`,
        balance: `<td style="text-align:right;white-space:nowrap;color:#dc2626;font-weight:700;">${r.balance !== undefined && r.balance !== '' ? Number(r.balance).toLocaleString() : ''}</td>`
      };
      return `<tr style="background:${rowBg};${extraStyle}">${activeCols.map((c) => cellMap[c.key]).join('')}</tr>`;
    }).join('');
    const footerCellsHtml = [
      leadingSpan > 0 ? `<td colspan="${leadingSpan}" style="text-align:center;font-weight:800;">【 기간 합계 / 누계 】</td>` : '',
      printColKeys.has('qty') ? `<td style="text-align:right;font-weight:800;">${Number(totalQty || 0).toLocaleString()}</td>` : '',
      printColKeys.has('price') ? `<td style="text-align:center;">-</td>` : '',
      printColKeys.has('total') ? `<td style="text-align:right;font-weight:800;">${Number(totalSales || 0).toLocaleString()}</td>` : '',
      printColKeys.has('received') ? `<td style="text-align:right;font-weight:800;color:#1d4ed8;">${Number(totalReceived + totalPurchases || 0).toLocaleString()}</td>` : '',
      printColKeys.has('balance') ? `<td style="text-align:right;font-weight:800;color:#dc2626;">${Number(balance || 0).toLocaleString()}</td>` : ''
    ].join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="ko">
      <head>
        <meta charset="UTF-8">
        <title>매출원장 - ${esc(partnerLabel)} (${esc(startDate)} ~ ${esc(endDate)})</title>
        <style id="page-style">${initialMetrics.cssPageRule}</style>
        <style id="dynamic-zoom-style"></style>
        <style>
          * { box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Malgun Gothic", sans-serif;
            margin: 0;
            padding: 12px;
            background: #525659;
            color: #0f172a;
            display: flex;
            flex-direction: column;
            align-items: center;
            overflow-x: auto;
          }
          .toolbar {
            position: sticky;
            top: 8px;
            z-index: 1000;
            width: 100%;
            max-width: ${Math.max(initialMetrics.widthMm, 220)}mm;
            background: #ffffff;
            border-radius: 8px;
            padding: 8px 12px;
            margin-bottom: 10px;
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.25);
          }
          .paper-info-bar {
            width: ${initialMetrics.widthMm}mm;
            margin-bottom: 6px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            color: #e2e8f0;
            font-size: 11px;
            font-weight: 600;
          }
          .page {
            width: ${initialMetrics.widthMm}mm;
            min-height: ${initialMetrics.heightMm}mm;
            background: #ffffff;
            padding: ${initialMetrics.marginYMm}mm ${initialMetrics.marginXMm}mm;
            box-shadow: 0 6px 20px rgba(0,0,0,0.32);
            overflow: hidden;
            transition: width 0.2s ease, min-height 0.2s ease, padding 0.2s ease;
          }
          .ledger-print-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            word-break: break-all;
          }
          .ledger-print-table th {
            background: #f1f5f9;
            border: 1px solid #94a3b8;
            font-weight: 700;
            text-align: center;
          }
          .ledger-print-table td {
            border: 1px solid #cbd5e1;
          }
          .summary-card {
            flex: 1;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            background: #f8fafc;
            text-align: center;
          }
          .summary-card .label { color: #64748b; font-weight: 700; margin-bottom: 2px; }
          .summary-card .val { color: #0f172a; font-weight: 800; }
          @media print {
            body { background: #ffffff !important; padding: 0 !important; margin: 0 !important; display: block !important; overflow: visible !important; }
            .toolbar, .paper-info-bar { display: none !important; }
            .page { width: 100% !important; min-height: auto !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; overflow: visible !important; }
          }
        </style>
      </head>
      <body>
        <div class="toolbar">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong style="font-size:14px;">📋 매출원장 인쇄</strong>
            <div style="display:inline-flex;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#f8fafc;">
              <button id="btn-landscape" onclick="setOrientation('landscape')" style="padding:5px 10px;border:none;font-size:12px;font-weight:700;cursor:pointer;">📃 가로</button>
              <button id="btn-portrait" onclick="setOrientation('portrait')" style="padding:5px 10px;border:none;font-size:12px;font-weight:700;cursor:pointer;">📄 세로</button>
            </div>
            <div style="display:inline-flex;align-items:center;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;">
              <span style="padding:0 6px;font-size:11px;font-weight:700;color:#64748b;background:#f8fafc;border-right:1px solid #cbd5e1;line-height:26px;">용지</span>
              <select id="paper-size-select" onchange="setPaperSize(this.value)" style="padding:4px 6px;border:none;font-size:12px;font-weight:700;outline:none;cursor:pointer;">
                ${paperSelectOptionsHtml}
              </select>
            </div>
            <button id="btn-auto-fit" onclick="toggleAutoFit()" style="padding:5px 9px;border-radius:6px;font-size:11.5px;font-weight:700;cursor:pointer;border:1px solid ${safeAutoFit ? '#2563eb' : '#cbd5e1'};background:${safeAutoFit ? '#eff6ff' : '#fff'};color:${safeAutoFit ? '#1d4ed8' : '#64748b'};">
              <span id="btn-auto-fit-text">${safeAutoFit ? '✓ 용지 자동맞춤 ON' : '용지 자동맞춤 OFF'}</span>
            </button>
            <div style="display:inline-flex;align-items:center;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;background:#fff;">
              <button onclick="changeZoom(-5)" style="padding:4px 8px;border:none;background:transparent;cursor:pointer;font-weight:800;">➖</button>
              <span id="zoom-label" style="min-width:36px;text-align:center;font-size:11px;font-weight:700;">100%</span>
              <button onclick="changeZoom(5)" style="padding:4px 8px;border:none;background:transparent;cursor:pointer;font-weight:800;">➕</button>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button onclick="window.print()" style="padding:6px 16px;background:#2563eb;color:#fff;border:none;border-radius:6px;font-weight:800;font-size:12.5px;cursor:pointer;">🖨️ 인쇄하기</button>
            <button onclick="window.close()" style="padding:6px 12px;background:#64748b;color:#fff;border:none;border-radius:6px;font-weight:700;font-size:12.5px;cursor:pointer;">닫기</button>
          </div>
        </div>

        <div class="paper-info-bar" id="paper-info-bar">
          <span id="paper-size-badge" style="background:rgba(15,23,42,0.75);padding:3px 10px;border-radius:999px;border:1px solid rgba(255,255,255,0.2);">
            ${initialMetrics.badgeText}${safeAutoFit ? ` · 자동맞춤 ${initialAutoFitPct}%` : ' · 원본 크기'}
          </span>
          <span id="paper-print-tip" style="color:#cbd5e1;font-size:10.5px;"></span>
        </div>

        <div class="page">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1e293b;padding-bottom:8px;margin-bottom:10px;">
            <div>
              <h1 class="doc-title" style="margin:0;font-weight:900;letter-spacing:4px;color:#0f172a;">매 출 원 장</h1>
              <div style="font-size:10px;color:#64748b;">SALES LEDGER BOOK</div>
            </div>
            <div class="doc-meta" style="text-align:right;line-height:1.45;color:#334155;">
              <div><strong>조회기간:</strong> ${esc(startDate)} ~ ${esc(endDate)}</div>
              <div><strong>거래처:</strong> <span style="font-weight:700;color:#2563eb;">${esc(partnerLabel)}</span></div>
              <div style="font-size:9.5px;color:#94a3b8;">출력일시: ${esc(printTimeStr)}</div>
            </div>
          </div>

          <div style="display:flex;gap:6px;margin-bottom:10px;">
            <div class="summary-card"><div class="label">전월이월</div><div class="val" style="color:#b45309;">${Number(carriedForward || 0).toLocaleString()}원</div></div>
            <div class="summary-card"><div class="label">기간 매출액</div><div class="val">${Number(totalSales || 0).toLocaleString()}원</div></div>
            <div class="summary-card"><div class="label">입금/매입상계</div><div class="val" style="color:#2563eb;">${Number(totalReceived + totalPurchases || 0).toLocaleString()}원</div></div>
            <div class="summary-card" style="background:#fef2f2;border-color:#fca5a5;"><div class="label" style="color:#dc2626;">최종 잔액</div><div class="val" style="color:#dc2626;">${Number(balance || 0).toLocaleString()}원</div></div>
          </div>

          <table class="ledger-print-table">
            <colgroup>${colgroupHtml}</colgroup>
            <thead><tr>${theadHtml}</tr></thead>
            <tbody>
              ${rows.length === 0 ? `<tr><td colspan="${activeCols.length}" style="text-align:center;padding:32px 0;color:#94a3b8;">조회 기간 내 거래 내역이 없습니다.</td></tr>` : bodyRowsHtml}
            </tbody>
            <tfoot>
              <tr style="background:#e2e8f0;font-weight:800;">${footerCellsHtml}</tr>
            </tfoot>
          </table>
        </div>

        <script>
          var PAPER_SPECS = ${paperSpecsJson};
          var COLUMN_CONFIG = ${colConfigJson};
          var currentOrientation = '${safeOrientation}';
          var currentPaperSize = '${safePaperSize}';
          var currentAutoFit = ${safeAutoFit ? 'true' : 'false'};
          var currentAutoFitFactor = ${initialAutoFitFactor};
          var zoomLevel = 100;

          function getPaperMetrics(paperKey, orientation) {
            var spec = PAPER_SPECS.find(function(p) { return p.key === paperKey; }) || PAPER_SPECS[0];
            var isPortrait = orientation === 'portrait';
            var widthMm = isPortrait ? spec.widthMm : spec.heightMm;
            var heightMm = isPortrait ? spec.heightMm : spec.widthMm;
            var marginYMm = 8;
            var marginXMm = 8;
            if (widthMm <= 160) {
              marginYMm = 6; marginXMm = 5;
            } else if (isPortrait || widthMm <= 215) {
              marginYMm = 8; marginXMm = 6;
            }
            var printableWidthMm = Math.max(80, Number((widthMm - marginXMm * 2).toFixed(1)));
            var cssPageRule = spec.isAuto
              ? '@page { size: ' + orientation + '; margin: ' + marginYMm + 'mm ' + marginXMm + 'mm; }'
              : (spec.cssKeyword
                ? '@page { size: ' + spec.cssKeyword + ' ' + orientation + '; margin: ' + marginYMm + 'mm ' + marginXMm + 'mm; }'
                : '@page { size: ' + widthMm + 'mm ' + heightMm + 'mm; margin: ' + marginYMm + 'mm ' + marginXMm + 'mm; }');
            var sizeText = Math.round(widthMm) + '×' + Math.round(heightMm) + 'mm';
            var orientLabel = isPortrait ? '세로' : '가로';
            var badgeText = spec.isAuto
              ? '프린터 설정 용지 (' + orientLabel + ' · 미리보기 A4 ' + sizeText + ')'
              : spec.key + ' ' + orientLabel + ' (' + sizeText + ')';
            return { spec: spec, isPortrait: isPortrait, widthMm: widthMm, heightMm: heightMm, marginYMm: marginYMm, marginXMm: marginXMm, printableWidthMm: printableWidthMm, cssPageRule: cssPageRule, badgeText: badgeText };
          }

          function computeAutoFitFactor(metrics) {
            if (!currentAutoFit) return 1;
            var widthRatio = metrics.printableWidthMm / 281;
            var colPenalty = COLUMN_CONFIG.length > 8 ? Math.max(0.76, 1 - (COLUMN_CONFIG.length - 8) * 0.045) : 1;
            var raw = Math.sqrt(widthRatio) * colPenalty;
            return Math.min(1.08, Math.max(0.58, Number(raw.toFixed(3))));
          }

          function applyZoom(level) {
            zoomLevel = level;
            var labelEl = document.getElementById('zoom-label');
            if (labelEl) labelEl.innerText = level + '%';
            var effectiveScale = Number((currentAutoFitFactor * (level / 100)).toFixed(3));
            var baseFont = Math.max(6.8, Math.min(13.5, 11 * effectiveScale));
            var tdPadY = Math.max(2.0, 4.5 * effectiveScale);
            var tdPadX = Math.max(1.5, 4.0 * effectiveScale);
            var zoomStyle = document.getElementById('dynamic-zoom-style');
            zoomStyle.innerHTML =
              '.ledger-print-table { font-size:' + baseFont.toFixed(1) + 'px !important; line-height:1.3 !important; } ' +
              '.ledger-print-table th, .ledger-print-table td { padding:' + tdPadY.toFixed(1) + 'px ' + tdPadX.toFixed(1) + 'px !important; font-size:' + baseFont.toFixed(1) + 'px !important; } ' +
              '.summary-card { padding:' + Math.max(2.5, 5.5 * effectiveScale).toFixed(1) + 'px ' + Math.max(3, 8 * effectiveScale).toFixed(1) + 'px !important; } ' +
              '.summary-card .label { font-size:' + Math.max(7.2, 10 * effectiveScale).toFixed(1) + 'px !important; } ' +
              '.summary-card .val { font-size:' + Math.max(8.8, 13 * effectiveScale).toFixed(1) + 'px !important; } ' +
              '.doc-title { font-size:' + Math.max(14, 21 * effectiveScale).toFixed(1) + 'px !important; } ' +
              '.doc-meta { font-size:' + Math.max(7.8, 11 * effectiveScale).toFixed(1) + 'px !important; }';
          }

          function changeZoom(delta) {
            applyZoom(Math.max(70, Math.min(130, zoomLevel + delta)));
          }

          function notifyParent() {
            try {
              localStorage.setItem('salesLedgerPrintOrientation', currentOrientation);
              localStorage.setItem('salesLedgerPrintPaperSize', currentPaperSize);
              localStorage.setItem('salesLedgerPrintAutoFit', String(currentAutoFit));
            } catch (e) {}
            try {
              if (window.opener && !window.opener.closed) {
                window.opener.postMessage({
                  type: 'salesLedgerPrintPrefsChanged',
                  orientation: currentOrientation,
                  paperSize: currentPaperSize,
                  autoFit: currentAutoFit
                }, '*');
              }
            } catch (e) {}
          }

          function applyPaperLayout() {
            var metrics = getPaperMetrics(currentPaperSize, currentOrientation);
            var isLandscape = !metrics.isPortrait;
            currentAutoFitFactor = computeAutoFitFactor(metrics);
            document.getElementById('page-style').innerHTML = metrics.cssPageRule;
            var page = document.querySelector('.page');
            page.style.width = metrics.widthMm + 'mm';
            page.style.minHeight = metrics.heightMm + 'mm';
            page.style.padding = metrics.marginYMm + 'mm ' + metrics.marginXMm + 'mm';
            document.querySelector('.toolbar').style.maxWidth = Math.max(metrics.widthMm, 220) + 'mm';
            document.getElementById('paper-info-bar').style.width = metrics.widthMm + 'mm';
            document.getElementById('paper-size-badge').innerText = metrics.badgeText + (currentAutoFit ? (' · 자동맞춤 ' + Math.round(currentAutoFitFactor * 100) + '%') : ' · 원본 크기');
            document.getElementById('paper-print-tip').innerText = metrics.spec.isAuto
              ? '기본 프린터 설정 용지 크기로 자동 출력됩니다 (표 너비 100% 맞춤)'
              : '프린터 대화상자에서 동일 용지를 선택하거나 "프린터 기본 용지 (자동)"을 선택하세요';
            var sel = document.getElementById('paper-size-select');
            if (sel && sel.value !== currentPaperSize) sel.value = currentPaperSize;
            var btnLand = document.getElementById('btn-landscape');
            var btnPort = document.getElementById('btn-portrait');
            btnLand.style.background = isLandscape ? '#2563eb' : 'transparent';
            btnLand.style.color = isLandscape ? '#fff' : '#64748b';
            btnPort.style.background = isLandscape ? 'transparent' : '#2563eb';
            btnPort.style.color = isLandscape ? '#64748b' : '#fff';
            var fitBtn = document.getElementById('btn-auto-fit');
            fitBtn.style.borderColor = currentAutoFit ? '#2563eb' : '#cbd5e1';
            fitBtn.style.background = currentAutoFit ? '#eff6ff' : '#fff';
            fitBtn.style.color = currentAutoFit ? '#1d4ed8' : '#64748b';
            document.getElementById('btn-auto-fit-text').innerText = currentAutoFit ? '✓ 용지 자동맞춤 ON' : '용지 자동맞춤 OFF';
            applyZoom(zoomLevel);
            notifyParent();
          }

          function setOrientation(mode) { currentOrientation = mode === 'portrait' ? 'portrait' : 'landscape'; applyPaperLayout(); }
          function setPaperSize(paperKey) { currentPaperSize = PAPER_SPECS.some(function(p) { return p.key === paperKey; }) ? paperKey : 'A4'; applyPaperLayout(); }
          function toggleAutoFit() { currentAutoFit = !currentAutoFit; applyPaperLayout(); }

          applyPaperLayout();
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  };

  return (
    <WindowModal title="매출원장" onClose={onClose} width="100%" zIndex={zIndex}>
      <div ref={containerRef} className="sales-ledger-container" style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: '#ffffff',
        boxSizing: 'border-box',
        overflow: 'hidden'
      }}>
        {/* 상단 컨트롤 바 */}
        <div className="sales-ledger-controls" style={{
          padding: '10px 12px',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          flexShrink: 0
        }}>
          {/* 1행: 기간 [<] [시작일] [>] ~ [<] [종료일] [>] [조회] */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '3px',
            width: '100%'
          }}>
            <span style={{
              fontSize: '0.82rem',
              fontWeight: 800,
              color: '#1e293b',
              whiteSpace: 'nowrap'
            }}>
              기간:
            </span>

            <DateRangeWithArrows
              startDate={startDate}
              endDate={endDate}
              onStartDateChange={(val) => val && setStartDate(val)}
              onEndDateChange={(val) => val && setEndDate(val)}
              onRangeChange={({ startDate: s, endDate: e }) => {
                if (s) setStartDate(s);
                if (e) setEndDate(e);
              }}
              style={{ flex: 1, minWidth: 0 }}
            />

            <button
              type="button"
              onClick={() => setRefreshTrigger(k => k + 1)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                padding: '4px 7px',
                fontSize: '0.78rem',
                fontWeight: 700,
                color: '#ffffff',
                background: '#3b82f6',
                border: 'none',
                borderRadius: '5px',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                height: '28px',
                boxShadow: '0 1px 2px rgba(59,130,246,0.2)'
              }}
            >
              <RotateCw size={11} /> 조회
            </button>
          </div>

          {/* 2행: [인쇄] [ ] 일계 [거래처 검색/선택] */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            width: '100%'
          }}>
            <div ref={printMenuRef} style={{ position: 'relative', display: 'inline-flex' }}>
              <div style={{ display: 'inline-flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid #cbd5e1' }}>
                <button
                  type="button"
                  onClick={() => handlePrint(printOrientation, printPaperSize, printAutoFit)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '5px 7px 5px 8px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: '#475569',
                    background: '#ffffff',
                    border: 'none',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                  }}
                  title={`인쇄 미리보기 열기 (${printPaperSize === 'auto' ? '프린터 기본 용지' : printPaperSize} · ${printOrientation === 'portrait' ? '세로' : '가로'})`}
                >
                  <Printer size={13} /> 인쇄 ({printOrientation === 'portrait' ? '세로' : '가로'})
                </button>
                <button
                  type="button"
                  onClick={() => setIsPrintMenuOpen((prev) => !prev)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '5px 5px',
                    border: 'none',
                    borderLeft: '1px solid #cbd5e1',
                    background: isPrintMenuOpen ? '#e2e8f0' : '#ffffff',
                    color: '#334155',
                    cursor: 'pointer'
                  }}
                  title="인쇄 방향·용지 크기 설정"
                >
                  <ChevronDown size={13} />
                </button>
              </div>

              {isPrintMenuOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  left: 0,
                  width: '240px',
                  maxWidth: '88vw',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  boxShadow: '0 10px 28px rgba(15, 23, 42, 0.22)',
                  zIndex: 12000,
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>인쇄 방향</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setPrintOrientation('landscape');
                          savePrintPreferences({ orientation: 'landscape', paperSize: printPaperSize, autoFit: printAutoFit });
                        }}
                        style={{
                          padding: '6px 8px',
                          fontSize: '0.78rem',
                          borderRadius: '6px',
                          border: `1px solid ${printOrientation === 'landscape' ? '#2563eb' : '#cbd5e1'}`,
                          backgroundColor: printOrientation === 'landscape' ? '#eff6ff' : '#ffffff',
                          color: printOrientation === 'landscape' ? '#1d4ed8' : '#334155',
                          fontWeight: printOrientation === 'landscape' ? 700 : 500,
                          cursor: 'pointer'
                        }}
                      >
                        📃 가로 {printOrientation === 'landscape' ? '✓' : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPrintOrientation('portrait');
                          savePrintPreferences({ orientation: 'portrait', paperSize: printPaperSize, autoFit: printAutoFit });
                        }}
                        style={{
                          padding: '6px 8px',
                          fontSize: '0.78rem',
                          borderRadius: '6px',
                          border: `1px solid ${printOrientation === 'portrait' ? '#2563eb' : '#cbd5e1'}`,
                          backgroundColor: printOrientation === 'portrait' ? '#eff6ff' : '#ffffff',
                          color: printOrientation === 'portrait' ? '#1d4ed8' : '#334155',
                          fontWeight: printOrientation === 'portrait' ? 700 : 500,
                          cursor: 'pointer'
                        }}
                      >
                        📄 세로 {printOrientation === 'portrait' ? '✓' : ''}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', marginBottom: '4px' }}>용지 크기 (미리보기 기준)</div>
                    <select
                      value={printPaperSize}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPrintPaperSize(val);
                        savePrintPreferences({ orientation: printOrientation, paperSize: val, autoFit: printAutoFit });
                      }}
                      style={{
                        width: '100%',
                        padding: '6px 8px',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        fontSize: '0.78rem',
                        color: '#0f172a',
                        backgroundColor: '#f8fafc'
                      }}
                    >
                      {PRINT_PAPER_SIZES.map((spec) => (
                        <option key={spec.key} value={spec.key}>{spec.label}</option>
                      ))}
                    </select>
                  </div>

                  <label style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontSize: '0.78rem',
                    color: '#334155',
                    padding: '4px 6px',
                    borderRadius: '6px',
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    cursor: 'pointer'
                  }}>
                    <input
                      type="checkbox"
                      checked={printAutoFit}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPrintAutoFit(checked);
                        savePrintPreferences({ orientation: printOrientation, paperSize: printPaperSize, autoFit: checked });
                      }}
                      style={{ accentColor: '#2563eb', margin: 0 }}
                    />
                    <span style={{ fontWeight: 600 }}>용지 크기에 맞게 자동 조정</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPrintMenuOpen(false);
                      handlePrint(printOrientation, printPaperSize, printAutoFit);
                    }}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: '#2563eb',
                      color: '#ffffff',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px'
                    }}
                  >
                    <Printer size={13} />
                    <span>인쇄 미리보기 열기</span>
                  </button>
                </div>
              )}
            </div>

            <div ref={colSettingsRef} style={{ position: 'relative', display: 'inline-flex' }}>
              <button
                type="button"
                onClick={() => setIsColSettingsOpen((prev) => !prev)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                  padding: '5px 8px',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  color: isColSettingsOpen || hiddenColumnCount > 0 ? '#1d4ed8' : '#475569',
                  background: isColSettingsOpen || hiddenColumnCount > 0 ? '#eff6ff' : '#ffffff',
                  border: `1px solid ${isColSettingsOpen || hiddenColumnCount > 0 ? '#3b82f6' : '#cbd5e1'}`,
                  borderRadius: '6px',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
                title="표시 항목 설정"
              >
                <Settings size={13} />
                <span>설정</span>
                {hiddenColumnCount > 0 && (
                  <span style={{
                    fontSize: '0.65rem',
                    fontWeight: 800,
                    backgroundColor: '#2563eb',
                    color: '#ffffff',
                    borderRadius: '999px',
                    padding: '0 4px',
                    lineHeight: 1.4
                  }}>
                    {hiddenColumnCount}
                  </span>
                )}
              </button>

              {isColSettingsOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 6px)',
                  left: 0,
                  width: '260px',
                  maxWidth: '88vw',
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '10px',
                  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.18)',
                  zIndex: 1100,
                  overflow: 'hidden'
                }}>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    backgroundColor: '#f8fafc',
                    borderBottom: '1px solid #e2e8f0'
                  }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#0f172a' }}>표시 항목 설정</span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button
                        type="button"
                        onClick={handleShowAllColumns}
                        style={{
                          padding: '2px 6px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          borderRadius: '4px',
                          border: '1px solid #bfdbfe',
                          backgroundColor: '#eff6ff',
                          color: '#1d4ed8',
                          cursor: 'pointer'
                        }}
                      >
                        전체 표시
                      </button>
                      <button
                        type="button"
                        onClick={handleResetColumns}
                        style={{
                          padding: '2px 6px',
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          borderRadius: '4px',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          color: '#475569',
                          cursor: 'pointer'
                        }}
                      >
                        기본값
                      </button>
                    </div>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: '5px',
                    padding: '10px',
                    maxHeight: '240px',
                    overflowY: 'auto'
                  }}>
                    {MOBILE_SALES_LEDGER_COLUMNS.map((col) => {
                      const checked = visibleColumns[col.key] !== false;
                      const isLastVisible = checked && visibleColumnCount <= 1;
                      return (
                        <label
                          key={col.key}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '5px 7px',
                            borderRadius: '6px',
                            border: `1px solid ${checked ? '#bfdbfe' : '#e2e8f0'}`,
                            backgroundColor: checked ? '#eff6ff' : '#f8fafc',
                            color: checked ? '#1e3a8a' : '#64748b',
                            fontSize: '0.76rem',
                            fontWeight: checked ? 700 : 500,
                            cursor: isLastVisible ? 'not-allowed' : 'pointer',
                            userSelect: 'none'
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isLastVisible}
                            onChange={() => handleToggleColumn(col.key)}
                            style={{ cursor: isLastVisible ? 'not-allowed' : 'pointer', accentColor: '#2563eb' }}
                          />
                          <span>{col.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <label style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 700,
              color: '#334155',
              userSelect: 'none',
              whiteSpace: 'nowrap'
            }}>
              <input 
                type="checkbox"
                checked={showDailySubtotal}
                onChange={e => setShowDailySubtotal(e.target.checked)}
                style={{ cursor: 'pointer', width: '15px', height: '15px' }}
              />
              일계
            </label>

            <label style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              cursor: 'pointer',
              fontSize: '0.76rem',
              fontWeight: 700,
              color: includeDualPurchases ? '#6d28d9' : '#475569',
              userSelect: 'none',
              whiteSpace: 'nowrap'
            }}>
              <input
                type="checkbox"
                checked={includeDualPurchases}
                onChange={e => setIncludeDualPurchases(e.target.checked)}
                style={{ cursor: 'pointer', width: '14px', height: '14px', accentColor: '#7c3aed' }}
              />
              매입포함
            </label>

            {/* 거래처 검색 입력란 */}
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }} ref={searchRef}>
              <input
                type="text"
                className="sales-ledger-search-input"
                value={searchText}
                placeholder="거래처 검색..."
                onChange={e => {
                  setSearchText(e.target.value);
                  setSelectedPartner(e.target.value);
                  setShowSuggestions(true);
                }}
                onFocus={() => setShowSuggestions(true)}
                style={{
                  width: '100%',
                  padding: '5px 24px 5px 8px',
                  fontSize: '0.82rem',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  outline: 'none',
                  boxSizing: 'border-box',
                  fontWeight: selectedPartner ? 800 : 600,
                  color: '#000000',
                  backgroundColor: '#ffffff'
                }}
              />
              {searchText ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setSelectedPartner('');
                    setShowSuggestions(false);
                  }}
                  style={{
                    position: 'absolute',
                    right: '4px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#64748b',
                    padding: '2px',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                >
                  <X size={13} />
                </button>
              ) : (
                <Search
                  size={13}
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#64748b',
                    pointerEvents: 'none'
                  }}
                />
              )}

              {showSuggestions && suggestions.length > 0 && (
                <div 
                  className="sales-ledger-suggestions"
                  style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 9999,
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    boxShadow: '0 8px 16px rgba(0,0,0,0.18)',
                    maxHeight: '220px',
                    overflowY: 'auto',
                    marginTop: '4px'
                  }}
                >
                  <div
                    onMouseDown={() => {
                      setSelectedPartner('');
                      setSearchText('');
                      setShowSuggestions(false);
                    }}
                    style={{
                      padding: '8px 10px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: '#2563eb',
                      backgroundColor: '#ffffff',
                      borderBottom: '1px solid #f1f5f9'
                    }}
                  >
                    전체 거래처
                  </div>
                  {suggestions.map((pName, i) => (
                    <div
                      key={i}
                      onMouseDown={() => {
                        setSelectedPartner(pName);
                        setSearchText(pName);
                        setShowSuggestions(false);
                      }}
                      style={{
                        padding: '8px 10px',
                        cursor: 'pointer',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        borderBottom: '1px solid #f1f5f9',
                        color: '#000000',
                        backgroundColor: '#ffffff'
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f0f9ff'}
                      onMouseLeave={e => e.currentTarget.style.background = '#ffffff'}
                    >
                      {pName}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          {isAdmin && onConvertNegativeSalesToPurchases && negativeSalesPartners.length > 0 && (
            <button
              type="button"
              onClick={openConvertModal}
              style={{
                width: '100%',
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid #c4b5fd',
                backgroundColor: '#7c3aed',
                color: '#ffffff',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              마이너스 매출→매입 전환 ({negativeSalesPartners.length}곳)
            </button>
          )}
          {convertNotice && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '6px 10px',
              borderRadius: '6px',
              fontSize: '0.76rem',
              fontWeight: 700,
              backgroundColor: convertNotice.type === 'error' ? '#fef2f2' : (convertNotice.type === 'success' ? '#f0fdf4' : '#eff6ff'),
              border: `1px solid ${convertNotice.type === 'error' ? '#fecaca' : (convertNotice.type === 'success' ? '#bbf7d0' : '#bfdbfe')}`,
              color: convertNotice.type === 'error' ? '#b91c1c' : (convertNotice.type === 'success' ? '#166534' : '#1d4ed8')
            }}>
              <span>{convertNotice.text}</span>
              <button type="button" onClick={() => setConvertNotice(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit' }}>
                <X size={13} />
              </button>
            </div>
          )}
        </div>

        {/* 컬럼 헤더 (설정 + 창 너비 자동 여백 조정 반영) */}
        <div className="sales-ledger-table-header" style={{
          display: 'flex',
          alignItems: 'center',
          padding: `4px ${colMetrics.px}px`,
          background: '#f1f5f9',
          borderTop: '1px solid #e2e8f0',
          borderBottom: '1px solid #cbd5e1',
          fontSize: isCompactWidth ? '0.72rem' : '0.76rem',
          fontWeight: 700,
          color: '#475569',
          flexShrink: 0
        }}>
          {visibleColumns.date !== false && <div style={{ width: `${colMetrics.dateW}px`, textAlign: 'left', flexShrink: 0 }}>일자</div>}
          {(visibleColumns.name !== false || visibleColumns.partner !== false || visibleColumns.manager !== false || visibleColumns.spec !== false) && (
            <div style={{ flex: 1, textAlign: 'left', minWidth: 0, paddingLeft: visibleColumns.date !== false ? '4px' : '0px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {[
                visibleColumns.name !== false ? '상품명' : '',
                visibleColumns.partner !== false ? '거래처' : '',
                visibleColumns.manager !== false ? '담당' : ''
              ].filter(Boolean).join(' · ') || '항목'}
            </div>
          )}
          {visibleColumns.price !== false && <div style={{ width: `${colMetrics.priceW}px`, textAlign: 'right', flexShrink: 0 }}>단가</div>}
          {visibleColumns.qty !== false && <div style={{ width: `${colMetrics.qtyW}px`, textAlign: 'right', flexShrink: 0 }}>수량</div>}
          {(visibleColumns.total !== false || visibleColumns.received !== false) && <div style={{ width: `${colMetrics.amountW}px`, textAlign: 'right', flexShrink: 0 }}>금액</div>}
          {visibleColumns.balance !== false && <div style={{ width: `${colMetrics.balanceW}px`, textAlign: 'right', flexShrink: 0 }}>잔액</div>}
        </div>

        {/* 스크롤 거래 내역 목록 */}
        <div className="sales-ledger-list" style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          backgroundColor: '#ffffff'
        }}>
          {rows.length === 0 ? (
            <div style={{
              padding: '40px 16px',
              textAlign: 'center',
              color: '#94a3b8',
              fontSize: '0.86rem'
            }}>
              조회기간 내의 거래 내역이 존재하지 않습니다.
            </div>
          ) : (
            rows.map((r, idx) => {
              const isPayment = r.rowType === 'payment' || r.rowType === 'discount';
              const isPurchaseRow = Boolean(r.isPurchaseRow);
              const isPurchaseOffset = r.rowType === 'purchase';
              const isSubtotal = r.rowType === 'subtotal';
              const inv = r.invObj;
              const openRowInvoice = () => {
                if (!inv) return;
                if (isPurchaseRow) {
                  if (onOpenPurchaseInvoice) onOpenPurchaseInvoice(inv);
                } else if (onOpenInvoice) {
                  onOpenInvoice(inv);
                }
              };

              if (isSubtotal) {
                return (
                  <div 
                    key={idx}
                    style={{
                      padding: '3px 8px',
                      background: '#f8fafc',
                      borderTop: '1px dashed #cbd5e1',
                      borderBottom: '1px solid #e2e8f0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: '0.75rem',
                      color: '#475569',
                      lineHeight: '1.2'
                    }}
                  >
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                      <span style={{ fontWeight: 700, color: '#64748b', width: '38px' }}>
                        {formatShortDate(r.date)}
                      </span>
                      <span style={{ fontWeight: 800, color: '#2563eb' }}>【 일계 】</span>
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      {r.qty > 0 && <span>수량: <strong>{Number(r.qty).toFixed(1)}</strong></span>}
                      {r.total > 0 && <span>매출: <strong>{Number(r.total).toLocaleString()}</strong></span>}
                      {r.received > 0 && <span style={{ color: '#16a34a' }}>입금: <strong>{Number(r.received).toLocaleString()}</strong></span>}
                    </div>
                  </div>
                );
              }

              return (
                <div 
                  key={idx}
                  onClick={openRowInvoice}
                  style={{
                    padding: `3px ${colMetrics.px}px`,
                    borderBottom: '1px solid #f1f5f9',
                    backgroundColor: isPurchaseRow ? '#faf5ff' : (isPayment ? '#f0fdf4' : '#ffffff'),
                    cursor: inv && (isPurchaseRow ? Boolean(onOpenPurchaseInvoice) : Boolean(onOpenInvoice)) ? 'pointer' : 'default',
                    transition: 'background-color 0.15s',
                    lineHeight: '1.2'
                  }}
                  title={inv ? (isPurchaseRow ? '클릭하여 해당 매입전표 열기' : '클릭하여 해당 전표 열기') : ''}
                >
                  {/* 1행: 일자 (MM-DD) + 담당직원/거래처명 + 상품명/규격 */}
                  {(visibleColumns.date !== false || visibleColumns.manager !== false || visibleColumns.partner !== false || visibleColumns.name !== false || visibleColumns.spec !== false) && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    marginBottom: '1px',
                    flexWrap: 'wrap'
                  }}>
                    {visibleColumns.date !== false && (
                    <span style={{
                      width: '38px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      color: isPayment ? '#16a34a' : '#64748b',
                      flexShrink: 0
                    }}>
                      {formatShortDate(r.date)}
                    </span>
                    )}
                    {visibleColumns.manager !== false && r.manager && (
                    <span style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      color: '#475569',
                      backgroundColor: '#f1f5f9',
                      padding: '0 5px',
                      borderRadius: '4px',
                      flexShrink: 0
                    }}>
                      {r.manager}
                    </span>
                    )}
                    {visibleColumns.partner !== false && r.partner && (
                    <span style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      color: '#1d4ed8',
                      backgroundColor: '#eff6ff',
                      padding: '0 5px',
                      borderRadius: '4px',
                      flexShrink: 0,
                      maxWidth: '120px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      {r.partner}
                    </span>
                    )}
                    {(visibleColumns.name !== false || visibleColumns.spec !== false) && (
                    <span style={{
                      flex: 1,
                      minWidth: '80px',
                      fontSize: '0.86rem',
                      fontWeight: (isPayment || isPurchaseRow) ? 700 : 600,
                      color: isPurchaseRow ? '#6d28d9' : (isPayment ? '#15803d' : '#1e293b'),
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap'
                    }}>
                      {visibleColumns.name !== false ? (
                        isPurchaseRow ? (
                          <>
                            <span style={{ marginRight: '4px', padding: '1px 4px', borderRadius: '4px', background: '#ede9fe', color: '#6d28d9', fontSize: '0.68rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
                              {r.rowType === 'purchase' ? '매입' : (r.rowType === 'purchasePayment' ? '지급' : '매입할인')}
                            </span>
                            <span>{r.rawName || r.name}</span>
                          </>
                        ) : r.isReturn ? (
                          <>
                            <span>{r.rawName || r.name}</span>
                            <span style={{ marginLeft: '4px', padding: '1px 4px', borderRadius: '4px', background: '#fee2e2', color: '#dc2626', fontSize: '0.68rem', fontWeight: 700, whiteSpace: 'nowrap' }}>반품</span>
                            {r.returnReason ? (
                              <span style={{ marginLeft: '3px', color: '#dc2626', fontSize: '0.73rem', fontWeight: 600 }}>({r.returnReason})</span>
                            ) : null}
                          </>
                        ) : r.name
                      ) : ''}
                      {visibleColumns.spec !== false && r.spec && (
                        <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: 400, marginLeft: visibleColumns.name !== false ? '4px' : '0px' }}>
                          {visibleColumns.name !== false ? `(${r.spec})` : r.spec}
                        </span>
                      )}
                    </span>
                    )}
                  </div>
                  )}

                  {/* 2행: 단가, 수량, 금액 (매출) 또는 입금액/매입상계, 잔액 */}
                  {!isPayment && !isPurchaseOffset ? (
                    (visibleColumns.price !== false || visibleColumns.qty !== false || visibleColumns.total !== false || visibleColumns.balance !== false) && (
                    <div style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: '0px'
                    }}>
                      {visibleColumns.price !== false && (
                      <div style={{
                        width: `${colMetrics.priceW}px`,
                        textAlign: 'right',
                        fontSize: isCompactWidth ? '0.76rem' : '0.82rem',
                        color: '#64748b',
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0
                      }}>
                        {Number(r.price || 0).toLocaleString()}
                      </div>
                      )}
                      {visibleColumns.qty !== false && (
                      <div style={{
                        width: `${colMetrics.qtyW}px`,
                        textAlign: 'right',
                        fontSize: isCompactWidth ? '0.76rem' : '0.82rem',
                        color: '#334155',
                        fontWeight: 600,
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0
                      }}>
                        {Number(r.qty || 0).toFixed(1)}
                      </div>
                      )}
                      {visibleColumns.total !== false && (
                      <div style={{
                        width: `${colMetrics.amountW}px`,
                        textAlign: 'right',
                        fontSize: isCompactWidth ? '0.8rem' : '0.86rem',
                        color: '#0f172a',
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0
                      }}>
                        {Number(r.total || 0).toLocaleString()}
                      </div>
                      )}
                      {visibleColumns.balance !== false && (
                      <div style={{
                        width: `${colMetrics.balanceW}px`,
                        textAlign: 'right',
                        fontSize: isCompactWidth ? '0.76rem' : '0.82rem',
                        color: '#dc2626',
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0
                      }}>
                        {Number(r.balance || 0).toLocaleString()}
                      </div>
                      )}
                    </div>
                    )
                  ) : (
                    (visibleColumns.received !== false || visibleColumns.balance !== false) && (
                    <div style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      alignItems: 'center',
                      gap: '6px'
                    }}>
                      {visibleColumns.received !== false && (
                      <>
                        <span style={{ fontSize: '0.74rem', color: isPurchaseOffset ? '#7c3aed' : '#16a34a', fontWeight: 700 }}>
                          {isPurchaseOffset ? '매입상계' : '입금액'}
                        </span>
                        <div style={{
                          width: `${colMetrics.amountW}px`,
                          textAlign: 'right',
                          fontSize: isCompactWidth ? '0.82rem' : '0.9rem',
                          color: isPurchaseOffset ? '#7c3aed' : '#16a34a',
                          fontWeight: 800,
                          fontVariantNumeric: 'tabular-nums',
                          flexShrink: 0
                        }}>
                          {Number(r.received || 0).toLocaleString()}
                        </div>
                      </>
                      )}
                      {visibleColumns.balance !== false && (
                      <div style={{
                        width: `${colMetrics.balanceW}px`,
                        textAlign: 'right',
                        fontSize: isCompactWidth ? '0.76rem' : '0.82rem',
                        color: '#dc2626',
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        flexShrink: 0
                      }}>
                        {Number(r.balance || 0).toLocaleString()}
                      </div>
                      )}
                    </div>
                    )
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* 하단 고정 요약 바 (이월 / 매출 / 입금 / 잔액) */}
        <div className="sales-ledger-footer" style={{
          background: '#1e293b',
          color: '#ffffff',
          padding: '10px 14px',
          boxShadow: '0 -3px 10px rgba(0,0,0,0.08)',
          borderTop: '1px solid #334155',
          flexShrink: 0
        }}>
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px 20px',
            fontSize: '0.86rem'
          }}>
            {/* 1행: 이월 / 매출 */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: '#94a3b8', fontWeight: 600 }}>이월:</span>
              <span style={{ fontWeight: 700, color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>
                {Number(carriedForward || 0).toLocaleString()}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: '#60a5fa', fontWeight: 600 }}>매출:</span>
              <span style={{ fontWeight: 700, color: '#60a5fa', fontVariantNumeric: 'tabular-nums' }}>
                {Number(totalSales || 0).toLocaleString()}
              </span>
            </div>

            {/* 2행: 입금 / 잔액 (+ 매입상계) */}
            {totalPurchases > 0 && (
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed #334155', paddingTop: '4px' }}>
                <span style={{ color: '#c4b5fd', fontWeight: 700 }}>매입상계:</span>
                <span style={{ fontWeight: 800, color: '#c4b5fd', fontVariantNumeric: 'tabular-nums' }}>
                  -{Number(totalPurchases || 0).toLocaleString()}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: '#34d399', fontWeight: 600 }}>입금:</span>
              <span style={{ fontWeight: 700, color: '#34d399', fontVariantNumeric: 'tabular-nums' }}>
                {Number(totalReceived || 0).toLocaleString()}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: '#cbd5e1', fontWeight: 700 }}>잔액:</span>
              <span style={{ fontWeight: 800, fontSize: '0.98rem', color: '#fbbf24', fontVariantNumeric: 'tabular-nums' }}>
                {Number(balance || 0).toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        /* 검색창 흰색 배경 & 검정 글자 강제 지정 */
        .sales-ledger-search-input,
        .window-content-area input.sales-ledger-search-input {
          background-color: #ffffff !important;
          background: #ffffff !important;
          color: #000000 !important;
          border: 1px solid #cbd5e1 !important;
        }
        .sales-ledger-search-input::placeholder,
        .window-content-area input.sales-ledger-search-input::placeholder {
          color: #64748b !important;
        }
        .sales-ledger-suggestions,
        .window-content-area .sales-ledger-suggestions {
          background-color: #ffffff !important;
          background: #ffffff !important;
          color: #000000 !important;
          border: 1px solid #cbd5e1 !important;
        }
        .sales-ledger-suggestions div,
        .window-content-area .sales-ledger-suggestions div {
          color: #000000 !important;
        }

        @media print {
          .sales-ledger-controls,
          .window-header,
          .close-btn {
            display: none !important;
          }
          .sales-ledger-container {
            height: auto !important;
            overflow: visible !important;
          }
          .sales-ledger-list {
            height: auto !important;
            overflow: visible !important;
          }
          .sales-ledger-footer {
            position: static !important;
            page-break-inside: avoid;
            background: #f1f5f9 !important;
            color: #000 !important;
            border: 1px solid #000 !important;
          }
        }
      `}</style>
      {convertModalOpen && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 10050,
            backgroundColor: 'rgba(15, 23, 42, 0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px'
          }}
          onClick={() => !isConvertingNeg && setConvertModalOpen(false)}
        >
          <div
            style={{
              width: '100%', maxWidth: '400px', backgroundColor: '#ffffff',
              borderRadius: '14px', border: '1px solid #e2e8f0',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.2)', padding: '18px',
              display: 'flex', flexDirection: 'column', gap: '12px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#4c1d95' }}>
                마이너스 매출 → 매입 전환
              </h3>
              <button
                type="button"
                disabled={isConvertingNeg}
                onClick={() => setConvertModalOpen(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}
              >
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>전환 대상 거래처</label>
              <select
                value={convertTargetPartner}
                onChange={(e) => setConvertTargetPartner(e.target.value)}
                disabled={isConvertingNeg}
                style={{ padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', fontWeight: 700, color: '#0f172a' }}
              >
                {negativeSalesPartners.map((p) => (
                  <option key={p.partnerName} value={p.partnerName}>
                    {p.partnerName} ({p.invoiceCount}건 / {Number(p.negativeTotalAbs || 0).toLocaleString()}원)
                  </option>
                ))}
              </select>
            </div>
            {convertPreview && (
              <div style={{ backgroundColor: '#faf5ff', border: '1px solid #ddd6fe', borderRadius: '10px', padding: '10px 12px', fontSize: '0.8rem', color: '#3b0764', display: 'flex', flexDirection: 'column', gap: '5px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>전표 건수</span>
                  <strong>{convertPreview.invoiceCount}건 (순수 {convertPreview.pureNegativeCount} / 혼합 {convertPreview.mixedCount})</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>품목 수</span>
                  <strong>{convertPreview.negativeItemCount}개</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #c4b5fd', paddingTop: '5px' }}>
                  <span>매입 전환 합계</span>
                  <strong style={{ color: '#6d28d9' }}>{Number(convertPreview.negativeTotalAbs || 0).toLocaleString()}원</strong>
                </div>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                disabled={isConvertingNeg}
                onClick={() => setConvertModalOpen(false)}
                style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#475569', fontWeight: 700, cursor: 'pointer' }}
              >
                취소
              </button>
              <button
                type="button"
                disabled={isConvertingNeg || !convertPreview || convertPreview.invoiceCount === 0}
                onClick={handleConfirmConvertNegativeSales}
                style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', backgroundColor: '#7c3aed', color: '#ffffff', fontWeight: 800, cursor: isConvertingNeg ? 'wait' : 'pointer', opacity: (!convertPreview || convertPreview.invoiceCount === 0) ? 0.5 : 1 }}
              >
                {isConvertingNeg ? '전환 중...' : '전환 및 상계 실행'}
              </button>
            </div>
          </div>
        </div>
      )}
    </WindowModal>
  );
};

export default SalesLedger;
