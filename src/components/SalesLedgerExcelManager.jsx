import React, { useState, useRef, useMemo } from 'react';
import { FileSpreadsheet, Download, Upload, Edit3, CheckCircle, ChevronRight, ArrowLeft, ShieldCheck, Trash2 } from 'lucide-react';
import WindowModal from './WindowModal';
import BulkEditor from './BulkEditor';
import * as XLSX from 'xlsx';
import { exportToExcel, formatDataForExcel } from '../utils/excelUtils';
import { saveBundle, filterBundleListForCompany, clearMonthlySummarySessionCache } from '../utils/bundleSyncManager';
import { clearCachedDailyFinancials } from '../utils/calendarFinancialsUtils';
import {
  prepareMigratedSalesInvoices,
  estimateBundleWriteStats,
  isLegacySubtotalSalesSheet,
  parseLegacySalesWorksheetRows,
  findDateMismatchedMigratedInvoices,
  repairDateMismatchedMigratedInvoices
} from '../utils/salesMigrationUtils';
import { callAuth } from '../auth/client';
import { removeIdbBundle } from '../utils/idbBundleCache';
import { withoutSecrets } from '../auth/sanitize';
import { addDays, DateNavButton } from '../utils/dateNavigationUtils';
import './ExcelManager.css';

const SalesLedgerExcelManager = ({ onClose, salesInvoices = [], setSalesInvoices, products = [], onInvoicesSynced, currentUser }) => {
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [step, setStep] = useState('main'); // main | mapping | preview
  const [isLoading, setIsLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [statusBanner, setStatusBanner] = useState(null); // { type: 'success' | 'error' | 'info', text: string }
  const mismatchedDateEntries = useMemo(
    () => findDateMismatchedMigratedInvoices(salesInvoices),
    [salesInvoices]
  );

  const handleRepairMismatchedDates = async () => {
    if (mismatchedDateEntries.length === 0 || isLoading) return;
    const companyId = currentUser?.companyId;
    setIsLoading(true);
    try {
      const { repairedInvoices, fixedEntries, dirtyIds } = repairDateMismatchedMigratedInvoices(salesInvoices);
      if (fixedEntries.length === 0) {
        setStatusBanner({ type: 'info', text: '원복할 날짜 불일치 이관 전표가 없습니다.' });
        return;
      }
      if (companyId && companyId !== 'default' && companyId !== 'default_company') {
        const safeRepaired = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', repairedInvoices));
        await saveBundle(companyId, 'salesInvoices', safeRepaired, { dirtyIds });
        setSalesInvoices(safeRepaired);
        onInvoicesSynced?.(safeRepaired);
      } else {
        setSalesInvoices(repairedInvoices);
      }
      setStatusBanner({
        type: 'success',
        text: `날짜가 어긋난 이관 전표 ${fixedEntries.length}건을 원본 날짜로 일괄 원복했습니다.`
      });
    } catch (err) {
      setStatusBanner({ type: 'error', text: '날짜 원복 실패: ' + (err?.message || err) });
    } finally {
      setIsLoading(false);
    }
  };
  const [stagedInvoices, setStagedInvoices] = useState([]);
  const [stagedPaymentsCount, setStagedPaymentsCount] = useState(0);
  const [rawHeaders, setRawHeaders] = useState([]);
  const [rawRows, setRawRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState({
    date: '', partner: '', product: '', spec: '',
    qty: '', price: '', supply: '', tax: '', total: '', payment: '', manager: ''
  });
  const [previewData, setPreviewData] = useState({ invoices: [], payments: [], meta: null });
  const fileInputRef = useRef(null);

  // 기간별 부분삭제 관련 상태
  const todayStr = new Date().toISOString().split('T')[0];
  const firstDayOfYear = `${new Date().getFullYear()}-01-01`;
  const [deleteMode, setDeleteMode] = useState('all'); // 'all' | 'period'
  const [deleteStartDate, setDeleteStartDate] = useState(firstDayOfYear);
  const [deleteEndDate, setDeleteEndDate] = useState(todayStr);
  const [deleteConfirmModal, setDeleteConfirmModal] = useState({
    isOpen: false,
    isPeriod: false,
    periodText: '',
    targetCount: 0,
    targetIds: [],
    inputValue: '',
    error: ''
  });

  const isAdmin = currentUser?.role === 'admin' || 
                  currentUser?.role === 'super_admin' || 
                  currentUser?.userId === 'admin' || 
                  currentUser?.jobTitle === '대표' ||
                  currentUser?.jobTitle === '관리자' ||
                  currentUser?.permissions?.ALL === true;

  const handleDeleteAllSalesLedger = () => {
    if (!isAdmin) {
      alert('매출처원장 데이터 삭제는 관리자 권한이 필요합니다.');
      return;
    }
    if (!salesInvoices || salesInvoices.length === 0) {
      alert('삭제할 매출처원장 데이터가 없습니다.');
      return;
    }

    const isPeriod = deleteMode === 'period';
    if (isPeriod && (!deleteStartDate || !deleteEndDate)) {
      alert('삭제할 기간(시작일과 종료일)을 선택해 주세요.');
      return;
    }

    const targetInvoices = isPeriod
      ? salesInvoices.filter(inv => {
          const d = inv.date || (inv.createdAt ? inv.createdAt.slice(0, 10) : '');
          return d && d >= deleteStartDate && d <= deleteEndDate;
        })
      : salesInvoices;

    if (targetInvoices.length === 0) {
      alert(`선택하신 기간(${deleteStartDate} ~ ${deleteEndDate})에 등록된 매출전표 데이터가 없습니다.`);
      return;
    }

    const periodText = isPeriod ? `${deleteStartDate} ~ ${deleteEndDate}` : '전체 기간';
    setDeleteConfirmModal({
      isOpen: true,
      isPeriod,
      periodText,
      targetCount: targetInvoices.length,
      targetIds: targetInvoices.map(inv => String(inv.id || inv._docId)),
      inputValue: '',
      error: ''
    });
  };

  const executeDeleteSalesLedger = async () => {
    const { isPeriod, periodText, targetCount, targetIds, inputValue } = deleteConfirmModal;
    if (inputValue.trim() !== '매출원장삭제') {
      setDeleteConfirmModal(prev => ({ ...prev, error: "확인 문구 '매출원장삭제'를 정확히 입력해 주세요." }));
      return;
    }
    setDeleteConfirmModal(prev => ({ ...prev, isOpen: false, error: '' }));

    setIsLoading(true);
    try {
      const companyId = currentUser?.companyId;
      if (!companyId || companyId === 'default' || companyId === 'default_company') {
        throw new Error('회사 정보를 확인할 수 없습니다.');
      }
      const targetIdSet = new Set(targetIds);
      const remainingInvoices = withoutSecrets(
        filterBundleListForCompany(
          companyId,
          'salesInvoices',
          salesInvoices.filter(inv => !targetIdSet.has(String(inv.id || inv._docId)))
        )
      );

      let serverCleared = false;
      let clearRes = null;
      try {
        clearRes = await callAuth('tenantClearCollections', {
          companyId,
          collections: ['salesInvoices'],
          startDate: isPeriod ? deleteStartDate : null,
          endDate: isPeriod ? deleteEndDate : null
        });
        serverCleared = Boolean(clearRes && clearRes.ok === true);
      } catch (clearErr) {
        console.warn('[SalesLedgerExcelManager] tenantClearCollections fallback to saveBundle:', clearErr?.message || clearErr);
      }
      if (!serverCleared) {
        await saveBundle(companyId, 'salesInvoices', remainingInvoices);
      }

      clearMonthlySummarySessionCache(companyId);
      clearCachedDailyFinancials(companyId);

      setSalesInvoices(remainingInvoices);
      onInvoicesSynced?.(remainingInvoices);
      try {
        if (remainingInvoices.length === 0) {
          localStorage.removeItem(`salesInvoices_${companyId}`);
          await removeIdbBundle(companyId, 'salesInvoices').catch(() => {});
          localStorage.setItem(`bundle_salesInvoices_${companyId}`, JSON.stringify([]));
          localStorage.setItem(`bundle_chunks_salesInvoices_${companyId}`, '0');
          localStorage.setItem(`bundle_reconciled_salesInvoices_${companyId}`, 'true');
          if (clearRes?.resetVer) {
            localStorage.setItem(`bundle_ver_salesInvoices_${companyId}`, String(clearRes.resetVer));
          }
          localStorage.removeItem(`bundle_chunk_hashes_salesInvoices_${companyId}`);
        } else {
          localStorage.setItem(`salesInvoices_${companyId}`, JSON.stringify(remainingInvoices));
          await removeIdbBundle(companyId, 'salesInvoices').catch(() => {});
        }
      } catch {}

      alert(`[${periodText}] 매출처원장 데이터 ${targetCount.toLocaleString()}건이 성공적으로 삭제되었습니다.\n(남은 데이터: ${remainingInvoices.length.toLocaleString()}건, 최종재고 유지됨)`);
    } catch (err) {
      console.error('Delete sales ledger error:', err);
      alert('매출처원장 삭제 중 오류가 발생했습니다: ' + (err?.message || err));
    } finally {
      setIsLoading(false);
    }
  };

  const MAPPING_LABELS = [
    { key: 'date', label: '날짜 / 일자', required: true },
    { key: 'partner', label: '거래처명', required: true },
    { key: 'product', label: '상품명 / 품목명', required: false },
    { key: 'spec', label: '규격', required: false },
    { key: 'qty', label: '수량', required: false },
    { key: 'price', label: '단가', required: false },
    { key: 'supply', label: '공급가액', required: false },
    { key: 'tax', label: '부가세', required: false },
    { key: 'total', label: '합계금액', required: false },
    { key: 'payment', label: '입금액', required: false },
    { key: 'manager', label: '담당자', required: false },
  ];

  const columns = [
    { field: 'date', header: '날짜', width: '120px' },
    { field: 'partner', header: '거래처', width: '150px' },
    { field: 'itemsText', header: '품목내역', width: '200px' },
    { field: 'totalQty', header: '총수량', width: '100px', type: 'number' },
    { field: 'supplyValue', header: '공급가액', width: '120px', type: 'number' },
    { field: 'tax', header: '부가세', width: '100px', type: 'number' },
    { field: 'totalAmount', header: '합계금액', width: '120px', type: 'number' },
    { field: 'receivedAmount', header: '입금액', width: '120px', type: 'number' },
    { field: 'manager', header: '담당자', width: '100px' },
    { field: 'warehouse', header: '창고', width: '100px' }
  ];

  const parseExcelDate = (val) => {
    if (!val && val !== 0) return '';
    if (typeof val === 'number') {
      try {
        const d = new Date(Math.round((val - 25569) * 86400 * 1000));
        if (!isNaN(d)) return d.toISOString().split('T')[0];
      } catch { }
    }
    const s = String(val).trim();
    const m = s.match(/(\d{4})[.\-\/](\d{1,2})[.\-\/](\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return s;
  };

  const parseNum = (val) => {
    if (val === null || val === undefined || val === '') return 0;
    return parseFloat(String(val).replace(/[^0-9.\-]/g, '')) || 0;
  };

  // Step 1: Load file(s) — auto-detect JSON migration bundle or legacy [소 계]-delimited XLS files
  const handleFileUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setIsLoading(true);
    setStatusBanner(null);
    setFileName(files.map(f => f.name).join(', '));

    try {
      const allJson = files.every(f => /\.json$/i.test(f.name));
      if (allJson) {
        const combinedInvoices = [];
        const byYear = {};
        const sourceFiles = [];
        let totalAmount = 0;
        let itemCount = 0;

        for (const file of files) {
          const text = await file.text();
          const parsed = JSON.parse(text);
          const list = Array.isArray(parsed)
            ? parsed
            : (Array.isArray(parsed?.invoices) ? parsed.invoices : []);
          if (list.length === 0) {
            throw new Error(`'${file.name}'에서 매출전표 데이터를 찾을 수 없습니다.`);
          }
          if (Array.isArray(parsed?.sourceFiles)) {
            sourceFiles.push(...parsed.sourceFiles);
          } else {
            sourceFiles.push(file.name);
          }
          for (let i = 0; i < list.length; i++) {
            const inv = list[i];
            if (!inv || typeof inv !== 'object') continue;
            combinedInvoices.push(inv);
            const yr = String(inv.date || '').slice(0, 4) || 'unknown';
            const invItemsLen = Array.isArray(inv.items) ? inv.items.length : 0;
            const invAmt = Number(inv.totalAmount) || 0;
            itemCount += invItemsLen;
            totalAmount += invAmt;
            if (!byYear[yr]) byYear[yr] = { invoices: 0, items: 0, totalAmount: 0 };
            byYear[yr].invoices += 1;
            byYear[yr].items += invItemsLen;
            byYear[yr].totalAmount += invAmt;
          }
        }

        setPreviewData({
          invoices: combinedInvoices,
          payments: [],
          meta: { autoParsed: true, format: 'json', sourceFiles, byYear, itemCount, totalAmount }
        });
        setStep('preview');
        return;
      }

      const combinedInvoices = [];
      const byYear = {};
      const sourceFiles = [];
      let totalAmount = 0;
      let itemCount = 0;
      let legacyMode = false;
      let fallbackHeaders = null;
      let fallbackRows = null;

      for (let fi = 0; fi < files.length; fi++) {
        const file = files[fi];
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const allRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });

        let headerIdx = 0;
        for (let i = 0; i < Math.min(10, allRows.length); i++) {
          const nonEmpty = (allRows[i] || []).filter(c => String(c).trim() !== '').length;
          if (nonEmpty >= 3) { headerIdx = i; break; }
        }
        const headers = (allRows[headerIdx] || []).map((c, i) => String(c).trim() || `열${i + 1}`);

        if (fi === 0 && isLegacySubtotalSalesSheet(headers)) {
          legacyMode = true;
        }

        if (legacyMode) {
          const parsed = parseLegacySalesWorksheetRows(allRows);
          sourceFiles.push(file.name);
          for (let k = 0; k < parsed.invoices.length; k++) {
            combinedInvoices.push(parsed.invoices[k]);
          }
          totalAmount += parsed.totalAmount;
          itemCount += parsed.itemCount;
          for (const [yr, bucket] of Object.entries(parsed.byYear || {})) {
            if (!byYear[yr]) byYear[yr] = { invoices: 0, items: 0, totalAmount: 0 };
            byYear[yr].invoices += bucket.invoices;
            byYear[yr].items += bucket.items;
            byYear[yr].totalAmount += bucket.totalAmount;
          }
        } else {
          fallbackHeaders = headers;
          fallbackRows = allRows.slice(headerIdx + 1).filter(r => r.some(c => c !== '' && c !== null));
          break;
        }
      }

      if (legacyMode) {
        setPreviewData({
          invoices: combinedInvoices,
          payments: [],
          meta: { autoParsed: true, format: 'legacy_xls', sourceFiles, byYear, itemCount, totalAmount }
        });
        setStep('preview');
        return;
      }

      const headers = fallbackHeaders || [];
      const dataRows = fallbackRows || [];
      setRawHeaders(headers);
      setRawRows(dataRows);

      const guess = (keywords) => {
        const idx = headers.findIndex(h => keywords.some(kw => h.includes(kw)));
        return idx >= 0 ? String(idx) : '';
      };
      setMapping({
        date: guess(['일자', '날짜', '일 자', 'date']),
        partner: guess(['거래처', '상호', '라쿠도', 'partner']),
        product: guess(['상품명', '품목명', '품 목', '상 품', 'product']),
        spec: guess(['규격', 'spec']),
        qty: guess(['수량', 'qty']),
        price: guess(['단가', 'price']),
        supply: guess(['공급가액', '공급가']),
        tax: guess(['부가세', '세액', 'tax']),
        total: guess(['합계', '금액', 'total', '합 계']),
        payment: guess(['입금', '합금', '결제', '알인+입금', '입금+알인']),
        manager: guess(['담당자', '담 당', 'manager', '성확당']),
      });
      setStep('mapping');
    } catch (err) {
      setStatusBanner({ type: 'error', text: '파일 읽기 오류: ' + (err?.message || err) });
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Step 2: Build invoices from mapping
  const handleBuildPreview = () => {
    const colOf = (key) => mapping[key] !== '' ? parseInt(mapping[key]) : -1;

    const invoices = [];
    const payments = [];
    let currentPartner = '';
    let currentDate = '';
    let currentManager = '';

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const getVal = (col) => col >= 0 && col < row.length ? row[col] : '';

      const rawDate = getVal(colOf('date'));
      const rawPartner = String(getVal(colOf('partner'))).trim();
      const rawProduct = String(getVal(colOf('product'))).trim();

      if (String(rawDate || '').includes('[합 계]') || rawProduct.includes('[합 계]') || rawProduct.includes('[소 계]')) {
        continue;
      }

      const rawSpec = String(getVal(colOf('spec'))).trim();
      const rawQty = parseNum(getVal(colOf('qty')));
      const rawPrice = parseNum(getVal(colOf('price')));
      const rawSupply = parseNum(getVal(colOf('supply')));
      const rawTax = parseNum(getVal(colOf('tax')));
      const rawTotal = parseNum(getVal(colOf('total')));
      const rawPayment = parseNum(getVal(colOf('payment')));
      const rawManager = String(getVal(colOf('manager'))).trim();

      if (rawDate) currentDate = parseExcelDate(rawDate);
      if (rawPartner) currentPartner = rawPartner;
      if (rawManager) currentManager = rawManager;

      if (!currentPartner || !currentDate) continue;

      // Payment row: no product, has payment
      if (!rawProduct && rawPayment > 0) {
        payments.push({ date: currentDate, partner: currentPartner, amount: rawPayment, manager: currentManager });
        continue;
      }

      if (!rawProduct && rawTotal === 0 && rawPayment === 0) continue;

      const lineTotal = rawTotal || (rawQty * rawPrice) || rawSupply + rawTax;
      const item = { id: Date.now() + i, name: rawProduct || '(품목없음)', spec: rawSpec, qty: rawQty, price: rawPrice, supplyValue: rawSupply, tax: rawTax, total: lineTotal };

      // Merge with previous invoice if same date+partner
      const last = invoices[invoices.length - 1];
      if (last && last.date === currentDate && last.partner === currentPartner) {
        last.items.push(item);
        last.totalAmount += lineTotal;
      } else {
        invoices.push({ id: Date.now() + i, date: currentDate, partner: currentPartner, manager: currentManager, warehouse: '', items: [item], totalAmount: lineTotal, receivedAmount: 0 });
      }
    }

    // Apply payments to invoices
    payments.forEach(pay => {
      const targets = invoices.filter(inv => inv.partner === pay.partner);
      if (targets.length > 0) targets[targets.length - 1].receivedAmount += pay.amount;
    });

    setPreviewData({ invoices, payments, meta: { autoParsed: false } });
    setStep('preview');
  };

  const commitBulkSalesInvoices = async (incomingInvoices, paymentsCount = 0) => {
    const companyId = currentUser?.companyId;
    if (!companyId || companyId === 'default' || companyId === 'default_company') {
      setStatusBanner({ type: 'error', text: '회사 정보를 확인할 수 없습니다. 다시 로그인한 후 시도해 주세요.' });
      return false;
    }
    if (!Array.isArray(incomingInvoices) || incomingInvoices.length === 0) {
      setStatusBanner({ type: 'error', text: '저장할 매출전표 데이터가 없습니다.' });
      return false;
    }

    setIsLoading(true);
    setStatusBanner(null);
    setUploadProgress({ uploadedChunks: 0, totalChunks: 1, uploadedItems: 0, totalItems: incomingInvoices.length });
    try {
      const {
        mergedInvoices,
        newInvoices,
        duplicateCount,
        matchedItemCount,
        unmatchedItemCount,
        unmatchedProductNames
      } = prepareMigratedSalesInvoices({
        incomingInvoices,
        existingInvoices: salesInvoices,
        existingProducts: products,
        companyId,
        operatorName: currentUser?.name || currentUser?.userId || '마이그레이션'
      });

      if (newInvoices.length === 0) {
        setStatusBanner({ type: 'info', text: `중복 제외 후 새로 저장할 전표가 없습니다. (중복 제외: ${duplicateCount.toLocaleString()}건)` });
        return false;
      }

      const safeMerged = withoutSecrets(
        filterBundleListForCompany(companyId, 'salesInvoices', mergedInvoices)
      );

      const saveResult = await saveBundle(companyId, 'salesInvoices', safeMerged, {
        onProgress: (p) => setUploadProgress(p)
      });

      setSalesInvoices(safeMerged);
      onInvoicesSynced?.(safeMerged);

      const writes = saveResult?.firestoreWrites ?? 0;
      const skipped = saveResult?.skippedChunks ?? 0;
      const chunkCount = saveResult?.chunkCount ?? 0;
      const pct = newInvoices.length > 0 ? Math.max(0, Math.round((1 - writes / newInvoices.length) * 1000) / 10) : 0;

      setStatusBanner({
        type: 'success',
        text: `최소 쓰기 일괄 저장 완료 — 신규 전표 ${newInvoices.length.toLocaleString()}건 (중복 제외 ${duplicateCount.toLocaleString()}건, 입금 ${paymentsCount.toLocaleString()}건) · 기존 품목 연결 ${matchedItemCount.toLocaleString()}행 / 미등록 과거품목명 기록 ${unmatchedItemCount.toLocaleString()}행(${unmatchedProductNames.length.toLocaleString()}종) · 실제 Firestore 쓰기 ${writes}회 (청크 ${chunkCount}개, 스킵 ${skipped}개, 약 ${pct}% 절감) · 실시간 재고 변동 없음`
      });
      return true;
    } catch (err) {
      console.error('Bulk migration save error:', err);
      setStatusBanner({ type: 'error', text: '매출전표 일괄 저장 중 오류가 발생했습니다: ' + (err?.message || err) });
      return false;
    } finally {
      setIsLoading(false);
      setUploadProgress(null);
    }
  };

  const handleStagePreview = () => {
    const { invoices, payments } = previewData;
    if (!invoices || invoices.length === 0) return;
    setStagedInvoices(prev => [...prev, ...invoices]);
    setStagedPaymentsCount(prev => prev + (payments?.length || 0));
    setStep('main');
    setPreviewData({ invoices: [], payments: [] });
  };

  const handleCommitStaged = async () => {
    const ok = await commitBulkSalesInvoices(stagedInvoices, stagedPaymentsCount);
    if (ok) {
      setStagedInvoices([]);
      setStagedPaymentsCount(0);
    }
  };

  const handleConfirmImport = async () => {
    const { invoices, payments } = previewData;
    const ok = await commitBulkSalesInvoices(invoices, payments?.length || 0);
    if (ok) {
      setStep('main');
      setPreviewData({ invoices: [], payments: [] });
    }
  };

  const handleDownload = () => {
    const dataToExport = salesInvoices.map(inv => {
      const totalQty = inv.items?.reduce((s, it) => s + Number(it.qty || 0), 0) || 0;
      const total = inv.totalAmount || 0;
      
      let supply = 0;
      let tax = 0;
      if (inv.items && inv.items.length > 0) {
        supply = inv.items.reduce((sum, item) => sum + (item.supplyValue || 0), 0);
        tax = inv.items.reduce((sum, item) => sum + (item.tax || 0), 0);
      } else {
        supply = Math.floor(total / 1.1);
        tax = total - supply;
      }

      const summary = inv.items?.[0]?.name + (inv.items?.length > 1 ? ` 외 ${inv.items.length - 1}건` : '') || '';
      
      return {
        '날짜': inv.date || '',
        '거래처': inv.partner || '',
        '품목내역': summary,
        '총수량': totalQty,
        '공급가액': supply,
        '부가세': tax,
        '합계금액': total,
        '입금액': inv.receivedAmount || 0,
        '담당자': inv.manager || '',
        '창고': inv.warehouse || ''
      };
    });
    exportToExcel(dataToExport, '매출원장');
  };

  if (isBulkOpen) {
    const ed = salesInvoices.map(inv => {
      const total = inv.totalAmount || 0;
      let supply = 0;
      let tax = 0;
      if (inv.items && inv.items.length > 0) {
        supply = inv.items.reduce((sum, item) => sum + (item.supplyValue || 0), 0);
        tax = inv.items.reduce((sum, item) => sum + (item.tax || 0), 0);
      } else {
        supply = Math.floor(total / 1.1);
        tax = total - supply;
      }
      return {
        ...inv,
        totalQty: inv.items?.reduce((s, it) => s + Number(it.qty || 0), 0) || 0,
        supplyValue: supply,
        tax: tax,
        itemsText: inv.itemsText || (inv.items?.[0]?.name + (inv.items?.length > 1 ? ` 외 ${inv.items.length - 1}건` : ''))
      };
    });
    return (
      <BulkEditor 
        type="sales"
        title="매출원장 일괄 편집" 
        initialData={ed} 
        columns={columns} 
        onSave={async (newData) => {
          const companyId = currentUser?.companyId;
          const mergedInvoices = newData.map(gridRow => {
            const original = salesInvoices.find(inv => inv.id === gridRow.id);
            if (original) {
              return {
                ...original,
                date: gridRow.date,
                partner: gridRow.partner,
                manager: gridRow.manager,
                warehouse: gridRow.warehouse,
                receivedAmount: Number(gridRow.receivedAmount) || 0,
                totalAmount: Number(gridRow.totalAmount) || 0,
              };
            }
            return { ...gridRow, companyId: companyId || gridRow.companyId };
          });
          if (companyId && companyId !== 'default' && companyId !== 'default_company') {
            const safeMerged = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', mergedInvoices));
            await saveBundle(companyId, 'salesInvoices', safeMerged);
            setSalesInvoices(safeMerged);
            onInvoicesSynced?.(safeMerged);
            try { localStorage.setItem(`salesInvoices_${companyId}`, JSON.stringify(safeMerged)); } catch {}
          } else {
            setSalesInvoices(mergedInvoices);
          }
        }} 
        onClose={() => setIsBulkOpen(false)} 
      />
    );
  }

  // STEP: Column Mapping
  if (step === 'mapping') {
    const previewRow = rawRows[0] || [];
    return (
      <WindowModal title="엑셀 컬럼 매핑" onClose={() => setStep('main')} width="850px">
        <div style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
            <FileSpreadsheet size={20} color="#3b82f6" />
            <div>
              <div style={{ fontWeight: 700, color: '#1e293b' }}>{fileName}</div>
              <div style={{ fontSize: '0.8rem', color: '#64748b' }}>감지된 컬럼 {rawHeaders.length}개 · 데이터 {rawRows.length}행</div>
            </div>
          </div>

          {/* Raw headers preview */}
          <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '10px 12px', marginBottom: '16px', fontSize: '0.78rem', color: '#475569', overflowX: 'auto', whiteSpace: 'nowrap' }}>
            <strong>감지된 헤더:</strong> {rawHeaders.map((h, i) => <span key={i} style={{ marginRight: '12px', background: '#e2e8f0', padding: '2px 6px', borderRadius: '4px' }}>{i}: {h}</span>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '20px' }}>
            {MAPPING_LABELS.map(({ key, label, required }) => (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: required ? '#1e293b' : '#64748b' }}>
                  {label} {required && <span style={{ color: '#ef4444' }}>*</span>}
                </label>
                <select
                  value={mapping[key]}
                  onChange={e => setMapping(prev => ({ ...prev, [key]: e.target.value }))}
                  style={{ padding: '7px 10px', borderRadius: '6px', border: `1px solid ${mapping[key] !== '' ? '#3b82f6' : '#e2e8f0'}`, fontSize: '0.85rem', background: mapping[key] !== '' ? '#eff6ff' : '#fff' }}
                >
                  <option value="">(사용안함)</option>
                  {rawHeaders.map((h, i) => (
                    <option key={i} value={String(i)}>
                      [{i}] {h} {previewRow[i] !== undefined ? `→ 예: ${String(previewRow[i]).slice(0, 15)}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', borderTop: '1px solid #f1f5f9', paddingTop: '14px' }}>
            <button onClick={() => setStep('main')} style={{ padding: '9px 20px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontWeight: 600, cursor: 'pointer' }}>
              ← 돌아가기
            </button>
            <button
              onClick={handleBuildPreview}
              disabled={!mapping.date || !mapping.partner}
              style={{ padding: '9px 24px', borderRadius: '8px', border: 'none', background: mapping.date && mapping.partner ? '#3b82f6' : '#94a3b8', color: '#fff', fontWeight: 700, cursor: mapping.date && mapping.partner ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              분석 실행 <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </WindowModal>
    );
  }

  // STEP: Preview & Confirm
  if (step === 'preview') {
    const { invoices, payments, meta } = previewData;
    const isAutoParsed = Boolean(meta?.autoParsed);
    const totalSalesSum = invoices.reduce((s, i) => s + (Number(i.totalAmount) || 0), 0);
    const productNameSet = new Set(
      (Array.isArray(products) ? products : [])
        .filter(p => p && !p.isDeleted && p.status !== 'deleted' && p.name)
        .map(p => String(p.name).trim().toLowerCase())
    );
    let totalItemRows = 0;
    let matchedRows = 0;
    let unmatchedRows = 0;
    const unmatchedNames = new Set();
    for (let i = 0; i < invoices.length; i++) {
      const items = Array.isArray(invoices[i]?.items) ? invoices[i].items : [];
      for (let j = 0; j < items.length; j++) {
        totalItemRows += 1;
        const nm = String(items[j]?.productNameSnapshot || items[j]?.name || '').trim();
        if (nm && productNameSet.has(nm.toLowerCase())) {
          matchedRows += 1;
        } else {
          unmatchedRows += 1;
          if (nm) unmatchedNames.add(nm);
        }
      }
    }
    const previewSlice = invoices.slice(0, 100);
    const yearEntries = meta?.byYear ? Object.entries(meta.byYear).sort(([a], [b]) => a.localeCompare(b)) : [];

    return (
      <WindowModal title="분석 결과 확인 및 등록" onClose={() => setStep(isAutoParsed ? 'main' : 'mapping')} width="1100px">
        <div style={{ padding: '14px 16px' }}>
          {statusBanner && (
            <div style={{
              marginBottom: '12px',
              padding: '9px 12px',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 600,
              background: statusBanner.type === 'error' ? '#fef2f2' : statusBanner.type === 'success' ? '#f0fdf4' : '#eff6ff',
              color: statusBanner.type === 'error' ? '#b91c1c' : statusBanner.type === 'success' ? '#15803d' : '#1d4ed8',
              border: `1px solid ${statusBanner.type === 'error' ? '#fecaca' : statusBanner.type === 'success' ? '#bbf7d0' : '#bfdbfe'}`
            }}>
              {statusBanner.text}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px', marginBottom: '12px' }}>
            <div style={{ background: '#eff6ff', borderRadius: '8px', padding: '10px 12px' }}>
              <div style={{ fontSize: '0.75rem', color: '#3b82f6', fontWeight: 600 }}>감지된 매출전표</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: '#1e293b' }}>{invoices.length.toLocaleString()}건</div>
            </div>
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px' }}>
              <div style={{ fontSize: '0.75rem', color: '#475569', fontWeight: 600 }}>총 품목행</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 700, color: '#1e293b' }}>{totalItemRows.toLocaleString()}행</div>
            </div>
            <div style={{ background: '#fefce8', borderRadius: '8px', padding: '10px 12px' }}>
              <div style={{ fontSize: '0.75rem', color: '#ca8a04', fontWeight: 600 }}>총 매출합계</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, color: '#1e293b' }}>{totalSalesSum.toLocaleString()}원</div>
            </div>
            <div style={{ background: '#f5f3ff', borderRadius: '8px', padding: '10px 12px' }}>
              <div style={{ fontSize: '0.75rem', color: '#7c3aed', fontWeight: 600 }}>매칭 / 미등록 과거명</div>
              <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#1e293b', marginTop: '2px' }}>
                {matchedRows.toLocaleString()} / <span style={{ color: '#b45309' }}>{unmatchedRows.toLocaleString()}행</span>
              </div>
              <div style={{ fontSize: '0.7rem', color: '#64748b' }}>미등록 {unmatchedNames.size.toLocaleString()}종 명칭만 보존</div>
            </div>
          </div>

          {yearEntries.length > 0 && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
              {yearEntries.map(([yr, b]) => (
                <div key={yr} style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '4px 8px', fontSize: '0.75rem', color: '#334155', fontWeight: 600 }}>
                  {yr}년: {Number(b.invoices || 0).toLocaleString()}건 · {Number(b.totalAmount || 0).toLocaleString()}원
                </div>
              ))}
            </div>
          )}

          {invoices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px', color: '#94a3b8', background: '#f8fafc', borderRadius: '8px' }}>
              <div style={{ fontSize: '2rem', marginBottom: '8px' }}>😅</div>
              <div style={{ fontWeight: 600 }}>데이터를 감지하지 못했습니다.</div>
              <div style={{ fontSize: '0.82rem', marginTop: '6px' }}>파일 형식 또는 컬럼 매핑을 다시 확인해 주세요.</div>
              <button onClick={() => setStep(isAutoParsed ? 'main' : 'mapping')} style={{ marginTop: '14px', padding: '8px 18px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', fontWeight: 600 }}>← 돌아가기</button>
            </div>
          ) : (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', marginBottom: '12px' }}>
              <div style={{ background: '#f1f5f9', padding: '5px 10px', fontSize: '0.74rem', color: '#475569', fontWeight: 600 }}>
                상위 {previewSlice.length.toLocaleString()}건 미리보기 / 전체 {invoices.length.toLocaleString()}건 (입금 {payments.length.toLocaleString()}건)
              </div>
              <div style={{ maxHeight: '260px', overflowY: 'auto', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', minWidth: '520px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', position: 'sticky', top: 0 }}>
                      {['날짜', '거래처', '품목수', '합계', '입금액', '미수금', '담당자'].map(h => (
                        <th key={h} style={{ padding: '7px 8px', textAlign: 'left', borderBottom: '1px solid #e2e8f0', color: '#64748b', fontWeight: 600 }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {previewSlice.map((inv, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9', background: idx % 2 === 0 ? '#fff' : '#fafafa' }}>
                        <td style={{ padding: '6px 8px' }}>{inv.date}</td>
                        <td style={{ padding: '6px 8px', fontWeight: 600 }}>{inv.partner}</td>
                        <td style={{ padding: '6px 8px', color: '#64748b' }}>{inv.items?.length || 0}건</td>
                        <td style={{ padding: '6px 8px', fontWeight: 600 }}>{(Number(inv.totalAmount) || 0).toLocaleString()}원</td>
                        <td style={{ padding: '6px 8px', color: '#10b981' }}>{inv.receivedAmount > 0 ? `${inv.receivedAmount.toLocaleString()}원` : '-'}</td>
                        <td style={{ padding: '6px 8px', color: '#ef4444' }}>{((Number(inv.totalAmount) || 0) - (Number(inv.receivedAmount) || 0)).toLocaleString()}원</td>
                        <td style={{ padding: '6px 8px', color: '#64748b' }}>{inv.manager || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(() => {
            const est = estimateBundleWriteStats({ existingInvoices: salesInvoices, newInvoices: invoices });
            return (
              <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #6ee7b7', fontSize: '0.8rem', color: '#065f46' }}>
                ⚡ <strong>최소 쓰기 일괄 저장 준비됨</strong> — 건별 쓰기 {est.perRecordWrites.toLocaleString()}회 대신 약 <strong>{est.estimatedFirestoreWrites}회</strong> (약 {est.savingsPercent}% 절감)
              </div>
            );
          })()}

          {uploadProgress && (
            <div style={{ marginBottom: '12px', padding: '8px 12px', borderRadius: '8px', background: '#eff6ff', border: '1px solid #93c5fd', fontSize: '0.8rem', color: '#1d4ed8', fontWeight: 600 }}>
              ⏳ 업로드 중... 청크 {uploadProgress.uploadedChunks}/{uploadProgress.totalChunks} ({Number(uploadProgress.uploadedItems || 0).toLocaleString()}건)
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', borderTop: '1px solid #f1f5f9', paddingTop: '14px', flexWrap: 'wrap' }}>
            <button onClick={() => setStep(isAutoParsed ? 'main' : 'mapping')} disabled={isLoading} style={{ padding: '9px 18px', borderRadius: '8px', border: '1px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontWeight: 600, cursor: 'pointer' }}>
              {isAutoParsed ? '← 목록으로' : '← 다시 매핑'}
            </button>
            {invoices.length > 0 && (
              <>
                <button onClick={handleStagePreview} disabled={isLoading} style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid #3b82f6', background: '#eff6ff', color: '#1d4ed8', fontWeight: 700, cursor: 'pointer' }}>
                  + 대기열 담기 (쓰기 0회)
                </button>
                <button onClick={handleConfirmImport} disabled={isLoading} style={{ padding: '9px 20px', borderRadius: '8px', border: 'none', background: '#10b981', color: '#fff', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle size={16} /> {isLoading ? '저장 중...' : `${invoices.length.toLocaleString()}건 일괄 저장`}
                </button>
              </>
            )}
          </div>
        </div>
      </WindowModal>
    );
  }

  // MAIN screen
  return (
    <WindowModal title="매출처원장 저장/불러오기/삭제" onClose={onClose} width="1120px">
      <div className="excel-header">
        <div className="excel-title-group">
          <FileSpreadsheet size={24} color="#3b82f6" />
          <h2 className="excel-title">매출처원장 저장/불러오기/삭제</h2>
        </div>
        <p className="excel-desc">매출 내역을 엑셀(.xlsx) 파일로 내보내거나, 외부 엑셀 파일을 업로드해 일괄 등록 및 필요시 전체 데이터를 일괄 삭제합니다.</p>
      </div>

      {statusBanner && (
        <div style={{
          margin: '0 16px 12px',
          padding: '9px 12px',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '0.8rem',
          fontWeight: 600,
          background: statusBanner.type === 'error' ? '#fef2f2' : statusBanner.type === 'success' ? '#f0fdf4' : '#eff6ff',
          color: statusBanner.type === 'error' ? '#b91c1c' : statusBanner.type === 'success' ? '#15803d' : '#1d4ed8',
          border: `1px solid ${statusBanner.type === 'error' ? '#fecaca' : statusBanner.type === 'success' ? '#bbf7d0' : '#bfdbfe'}`
        }}>
          <span style={{ wordBreak: 'break-word' }}>{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            style={{ border: 'none', background: 'transparent', color: 'inherit', fontWeight: 800, cursor: 'pointer', fontSize: '0.8rem', flexShrink: 0 }}
          >
            닫기
          </button>
        </div>
      )}

      {stagedInvoices.length > 0 && (() => {
        const est = estimateBundleWriteStats({ existingInvoices: salesInvoices, newInvoices: stagedInvoices });
        return (
          <div style={{ margin: '0 16px 12px', padding: '10px 14px', borderRadius: '10px', background: '#ecfdf5', border: '1.5px solid #10b981', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ fontSize: '0.82rem', color: '#065f46' }}>
              <strong>📦 대기열: {stagedInvoices.length.toLocaleString()}건</strong> (예상 쓰기 약 <strong>{est.estimatedFirestoreWrites}회</strong> · {est.savingsPercent}% 절감)
            </div>
            <div style={{ display: 'inline-flex', gap: '6px' }}>
              <button type="button" disabled={isLoading} onClick={() => { setStagedInvoices([]); setStagedPaymentsCount(0); }} style={{ padding: '6px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.76rem', fontWeight: 700 }}>비우기</button>
              <button type="button" disabled={isLoading} onClick={handleCommitStaged} style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', background: '#059669', color: '#fff', fontSize: '0.78rem', fontWeight: 800 }}>
                {isLoading ? '저장 중...' : '한 번에 저장'}
              </button>
            </div>
          </div>
        );
      })()}

      <div style={{
        margin: '0 0 12px',
        padding: '10px 12px',
        borderRadius: '10px',
        border: mismatchedDateEntries.length > 0 ? '1.5px solid #f59e0b' : '1px solid #cbd5e1',
        background: mismatchedDateEntries.length > 0 ? '#fffbeb' : '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
          <div style={{ fontSize: '0.78rem', color: mismatchedDateEntries.length > 0 ? '#92400e' : '#334155', fontWeight: 700 }}>
            {mismatchedDateEntries.length > 0
              ? `⚠️ 이관 전표 날짜 불일치 ${mismatchedDateEntries.length}건 발견`
              : '✅ 이관 전표 날짜 검증 정상 (불일치 0건)'}
          </div>
          {mismatchedDateEntries.length > 0 && (
            <button
              type="button"
              disabled={isLoading}
              onClick={handleRepairMismatchedDates}
              style={{
                padding: '5px 11px',
                borderRadius: '7px',
                border: 'none',
                background: '#d97706',
                color: '#fff',
                fontSize: '0.76rem',
                fontWeight: 800,
                cursor: isLoading ? 'not-allowed' : 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {isLoading ? '원복 중...' : `일괄 원복 (${mismatchedDateEntries.length}건)`}
            </button>
          )}
        </div>
        {mismatchedDateEntries.length > 0 && (
          <div style={{ maxHeight: '140px', overflowY: 'auto', border: '1px solid #fde68a', borderRadius: '6px', background: '#fff' }}>
            {mismatchedDateEntries.map((entry) => (
              <div key={`${entry.id}-${entry.legacyRowKey}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', borderBottom: '1px solid #f1f5f9', fontSize: '0.73rem', gap: '6px' }}>
                <span style={{ fontWeight: 700, color: '#1e293b' }}>{entry.partner}</span>
                <span><span style={{ color: '#dc2626' }}>{entry.currentDate}</span> → <span style={{ color: '#059669', fontWeight: 700 }}>{entry.expectedDate}</span></span>
                <span style={{ fontWeight: 700 }}>{entry.totalAmount.toLocaleString()}원</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="excel-actions-grid">
        <div className="excel-card">
          <div className="card-top"><Download size={24} color="#3b82f6" /><span>엑셀 파일로 저장</span></div>
          <p>등록된 매출 내역(매출 일자, 거래처, 공급가, 품목 적요 등)을 엑셀 파일(.xlsx)로 내려받아 외부 정산용으로 사용합니다.</p>
          <button className="btn-excel-primary blue" onClick={handleDownload}>매출원장 다운로드 (.xlsx)</button>
        </div>

        <div className="excel-card">
          <div className="card-top"><Edit3 size={24} color="#10b981" /><span>일괄 편집 (그리드)</span></div>
          <p>일자별 매출 전표의 핵심 내용(수량, 단가, 적요 등)을 웹 그리드를 통해 파일 없이 즉각 일괄 수정하고 입력합니다.</p>
          <button className="btn-excel-primary green" onClick={() => setIsBulkOpen(true)}>일괄 편집기 열기</button>
        </div>

        <div className="excel-card" style={{ borderColor: '#f59e0b', background: 'linear-gradient(135deg,#fffbeb,#fef3c7)' }}>
          <div className="card-top"><Upload size={24} color="#d97706" /><span style={{ color: '#92400e' }}>엑셀 파일 분석 업로드</span></div>
          <p style={{ color: '#78350f', marginBottom: '12px' }}>
            외부 세무 프로그램이나 엑셀 장부의 매출 기록을 분석 및 매핑하여, 신규 전표 발행과 매출원장 자동 연동을 진행합니다.
          </p>
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv,.json" multiple style={{ display: 'none' }} onChange={handleFileUpload} />
          <button
            className="btn-excel-primary orange"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
          >
            {isLoading ? '⏳ 파일 읽는 중...' : '📂 파일 불러오기'}
          </button>
        </div>

        <div className="excel-card" style={{ borderColor: '#ef4444', background: 'linear-gradient(135deg, #fff5f5, #fee2e2)' }}>
          <div className="card-top"><Trash2 size={24} color="#dc2626" /><span style={{ color: '#991b1b' }}>매출처원장 데이터 삭제</span></div>
          <p style={{ color: '#7f1d1d', marginBottom: '8px' }}>
            등록된 매출전표/원장 내역({salesInvoices?.length || 0}건)을 기간별 또는 전체로 안전하게 영구 삭제합니다. (관리자 전용)
          </p>

          {/* 기간 선택 영역 */}
          <div style={{
            background: 'rgba(255, 255, 255, 0.9)',
            borderRadius: '8px',
            padding: '8px 10px',
            marginBottom: '10px',
            border: '1px solid #fecaca'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: deleteMode === 'period' ? '6px' : '0' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', cursor: 'pointer', fontWeight: deleteMode === 'all' ? 700 : 500, color: '#991b1b' }}>
                <input 
                  type="radio" 
                  name="mobileSalesDeleteMode" 
                  checked={deleteMode === 'all'} 
                  onChange={() => setDeleteMode('all')} 
                />
                전체 기간
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', cursor: 'pointer', fontWeight: deleteMode === 'period' ? 700 : 500, color: '#991b1b' }}>
                <input 
                  type="radio" 
                  name="mobileSalesDeleteMode" 
                  checked={deleteMode === 'period'} 
                  onChange={() => setDeleteMode('period')} 
                />
                기간 지정 삭제
              </label>
            </div>

            {deleteMode === 'period' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '4px', flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                  <DateNavButton direction="prev" onClick={() => setDeleteStartDate(addDays(deleteStartDate, -1))} size={11} style={{ width: '18px', height: '18px' }} />
                  <input 
                    type="date" 
                    value={deleteStartDate} 
                    onChange={(e) => setDeleteStartDate(e.target.value)} 
                    style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.78rem', width: '120px' }}
                  />
                  <DateNavButton direction="next" onClick={() => setDeleteStartDate(addDays(deleteStartDate, 1))} size={11} style={{ width: '18px', height: '18px' }} />
                </span>
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>~</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                  <DateNavButton direction="prev" onClick={() => setDeleteEndDate(addDays(deleteEndDate, -1))} size={11} style={{ width: '18px', height: '18px' }} />
                  <input 
                    type="date" 
                    value={deleteEndDate} 
                    onChange={(e) => setDeleteEndDate(e.target.value)} 
                    style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.78rem', width: '120px' }}
                  />
                  <DateNavButton direction="next" onClick={() => setDeleteEndDate(addDays(deleteEndDate, 1))} size={11} style={{ width: '18px', height: '18px' }} />
                </span>
              </div>
            )}
            
            <div style={{ fontSize: '0.73rem', color: '#047857', marginTop: '6px', fontWeight: 600 }}>
              ※ 전표 삭제 시 현재 최종재고(실시간 재고)는 변동되지 않습니다.
            </div>
          </div>

          <button className="btn-excel-primary red" onClick={handleDeleteAllSalesLedger} disabled={isLoading}>
            {isLoading ? '⏳ 삭제 진행 중...' : `🗑️ ${deleteMode === 'all' ? '전체' : '선택 기간'} 매출원장 데이터 삭제`}
          </button>
        </div>
      </div>

      <div className="excel-guide-footer">
        <div className="guide-title">
          <ShieldCheck size={18} color="#10b981" />
          매출원장 엑셀 데이터 안전 관리 가이드
        </div>
        <ul className="guide-list">
          <li>매출원장 엑셀 업로드 시 기존 매출 내역과 일자, 거래처 등이 겹치게 되면 중복 등록 또는 합계 오류가 발생할 수 있습니다.</li>
          <li>기존 등록된 매출 장부를 대량으로 덮어쓰기 하거나 업로드하기 전에 반드시 '매출원장 다운로드'를 통해 백업해 두세요.</li>
          <li>'매출처원장 데이터 삭제'는 되돌릴 수 없으므로 반드시 작업 전 백업 파일을 다운로드해 두시기 바랍니다.</li>
          <li>금액 필드(공급가액, 세액 등)가 텍스트 형식으로 되어 있는 경우, 합산이나 결산 보고서 분석에서 정상 계산이 되지 않을 수 있습니다.</li>
        </ul>
      </div>
      {deleteConfirmModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100000,
            padding: '16px'
          }}
        >
          <div style={{ width: '100%', maxWidth: '360px', background: '#fff', borderRadius: '14px', padding: '18px', boxShadow: '0 24px 60px rgba(0,0,0,0.3)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#dc2626', fontWeight: 800, fontSize: '0.95rem' }}>
              <Trash2 size={17} />
              <span>매출처원장 영구 삭제 확인</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: '#334155', lineHeight: 1.5, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '9px 11px' }}>
              <div><strong>대상:</strong> [{deleteConfirmModal.periodText}] {deleteConfirmModal.targetCount.toLocaleString()}건</div>
              <div style={{ color: '#047857', marginTop: '3px', fontWeight: 600 }}>※ 현재 최종재고는 보존됩니다.</div>
            </div>
            <input
              type="text"
              autoFocus
              value={deleteConfirmModal.inputValue}
              onChange={(e) => setDeleteConfirmModal(prev => ({ ...prev, inputValue: e.target.value, error: '' }))}
              onKeyDown={(e) => { if (e.key === 'Enter') executeDeleteSalesLedger(); }}
              placeholder="'매출원장삭제' 입력"
              style={{ width: '100%', height: '38px', borderRadius: '8px', border: `1.5px solid ${deleteConfirmModal.error ? '#ef4444' : '#cbd5e1'}`, padding: '0 10px', fontSize: '0.86rem', boxSizing: 'border-box' }}
            />
            {deleteConfirmModal.error && <div style={{ fontSize: '0.76rem', color: '#dc2626', fontWeight: 600 }}>{deleteConfirmModal.error}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setDeleteConfirmModal(prev => ({ ...prev, isOpen: false, error: '' }))} style={{ height: '36px', padding: '0 14px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.82rem' }}>취소</button>
              <button type="button" onClick={executeDeleteSalesLedger} style={{ height: '36px', padding: '0 16px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '0.82rem' }}>영구 삭제</button>
            </div>
          </div>
        </div>
      )}
    </WindowModal>
  );
};

export default SalesLedgerExcelManager;
