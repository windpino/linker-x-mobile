import React, { useState, useMemo, useEffect } from 'react';
import {
  Search, Plus, Trash2, CheckCircle2, XCircle,
  Camera, Download, FileSignature, X
} from 'lucide-react';
import WindowModal from './WindowModal';
import PartnerSearchInput from './PartnerSearchInput';
import { matchesInitialSound } from '../utils/koreanUtils';
import { getMainWarehouseName, resolveUserOwnWarehouse } from '../utils/orderWarehouseUtils';
import { exportToExcel } from '../utils/excelUtils';
import { DateRangeWithArrows } from '../utils/dateNavigationUtils';
import {
  RETURN_REASONS,
  RETURN_RECORD_TYPES,
  RETURN_RECORD_TYPE_LABELS,
  LIABILITY_TAGS,
  RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
  REQUEST_STATUS,
  RETURN_STATUS_LABELS,
  normalizeReturnRecordType,
  normalizeLiabilityTag,
  getLiabilityTagMeta,
  isLogisticsManager,
  canAccessReturnIntake,
  canAccessReturnAnalytics,
  aggregateReturnsAndLosses,
  buildReturnLossExcelRows
} from '../utils/logisticsReturnUtils';

const getTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDaysStr = (baseStr, days) => {
  const [y, m, d] = baseStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const getMonthStartStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
};

const compressImageFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('이미지 파일을 읽을 수 없습니다.'));
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error('유효한 이미지 파일이 아닙니다.'));
    img.onload = () => {
      const maxDim = 720;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve({
        id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name || '첨부사진.jpg',
        dataUrl: canvas.toDataURL('image/jpeg', 0.65),
        addedAt: new Date().toISOString()
      });
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

const SELECT_CHEVRON_BG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`;
const SELECT_STYLE = {
  appearance: 'none',
  WebkitAppearance: 'none',
  MozAppearance: 'none',
  display: 'inline-block',
  width: '100%',
  height: '36px',
  lineHeight: 'normal',
  padding: '0 26px 0 10px',
  borderRadius: '7px',
  border: '1px solid #cbd5e1',
  fontSize: '0.82rem',
  fontWeight: 600,
  fontFamily: 'inherit',
  backgroundColor: '#ffffff',
  color: '#0f172a',
  boxSizing: 'border-box',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  backgroundImage: SELECT_CHEVRON_BG,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 8px center',
  backgroundSize: '12px 12px'
};

const getTypeBadgeStyle = (type) => {
  const rType = normalizeReturnRecordType(type);
  if (rType === RETURN_RECORD_TYPES.DISPOSAL) {
    return { background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', label: RETURN_RECORD_TYPE_LABELS.disposal };
  }
  if (rType === RETURN_RECORD_TYPES.STOCK_LOSS) {
    return { background: '#fff7ed', color: '#c2410c', border: '1px solid #fed7aa', label: RETURN_RECORD_TYPE_LABELS.stock_loss };
  }
  return { background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', label: RETURN_RECORD_TYPE_LABELS.return_request };
};

const getStatusBadgeStyle = (status) => {
  if (status === REQUEST_STATUS.COMPLETED) return { background: '#dcfce7', color: '#166534' };
  if (status === REQUEST_STATUS.REJECTED) return { background: '#fee2e2', color: '#991b1b' };
  return { background: '#fef3c7', color: '#92400e' };
};

const ReturnManagementModal = ({
  onClose,
  initialMode = 'request',
  initialPrefill = null,
  onClearPrefill,
  currentUser,
  staffList = [],
  partners = [],
  products = [],
  warehouses = [],
  vehicles = [],
  inventoryAdjustments = [],
  salesInvoices = [],
  salesOrders = [],
  returnRequests = [],
  onCreateReturnRequest,
  onIssueReturnInvoice,
  onConfirmDisposalOrLoss,
  onLogReturnHandover,
  onRejectReturnRequest
}) => {
  const isAdmin = isLogisticsManager(currentUser);
  const canIntake = canAccessReturnIntake(currentUser);
  const canAnalytics = canAccessReturnAnalytics(currentUser);
  const companyId = String(currentUser?.companyId || '').trim();

  const mainWH = useMemo(() => getMainWarehouseName(warehouses), [warehouses]);
  const myVehicle = useMemo(
    () => resolveUserOwnWarehouse({ currentUser, staffList, warehouses, vehicles }),
    [currentUser, staffList, warehouses, vehicles]
  );

  const warehouseOptions = useMemo(() => {
    const set = new Set([mainWH]);
    if (myVehicle) set.add(myVehicle);
    (warehouses || []).forEach((w) => {
      const n = typeof w === 'string' ? w : w?.name;
      if (n && String(n).trim()) set.add(String(n).trim());
    });
    (vehicles || []).forEach((v) => {
      const label = v?.driver || v?.manager || v?.name;
      if (label) set.add(`[차량] ${String(label).trim()}`);
    });
    return Array.from(set).filter(Boolean);
  }, [warehouses, vehicles, mainWH, myVehicle]);

  const restockWarehouseOptions = useMemo(() => {
    const set = new Set([RETURN_RESTOCK_VIRTUAL_WAREHOUSE, ...warehouseOptions]);
    return Array.from(set).filter(Boolean);
  }, [warehouseOptions]);

  const resolveSafeMode = (m) => {
    if (m === 'invoice' && isAdmin) return 'invoice';
    if (m === 'analytics' && canAnalytics) return 'analytics';
    if (m === 'intake' && canIntake) return 'intake';
    return 'request';
  };

  const [mode, setMode] = useState(() => resolveSafeMode(initialMode));
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [invoiceTab, setInvoiceTab] = useState('pending');
  const [invoiceTypeFilter, setInvoiceTypeFilter] = useState('all');
  const [invoiceStartDate, setInvoiceStartDate] = useState('');
  const [invoiceEndDate, setInvoiceEndDate] = useState('');
  const [invoiceSearchQ, setInvoiceSearchQ] = useState('');

  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [handoverTarget, setHandoverTarget] = useState(null);
  const [handoverInputMemo, setHandoverInputMemo] = useState('');
  const [handoverInputSig, setHandoverInputSig] = useState(() => currentUser?.name || '');

  const [intakeType, setIntakeType] = useState(RETURN_RECORD_TYPES.RETURN_REQUEST);
  const [reqDate, setReqDate] = useState(getTodayStr);
  const [selectedPartner, setSelectedPartner] = useState('');
  const [originalInvoiceId, setOriginalInvoiceId] = useState('');
  const [originalOrderId, setOriginalOrderId] = useState('');
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [restockWh, setRestockWh] = useState(RETURN_RESTOCK_VIRTUAL_WAREHOUSE);
  const [sourceWarehouse, setSourceWarehouse] = useState(mainWH || '');
  const [auditSessionId, setAuditSessionId] = useState('');
  const [alreadyAppliedToInventory, setAlreadyAppliedToInventory] = useState(false);
  const [liabilityTag, setLiabilityTag] = useState('none');
  const [claimTarget, setClaimTarget] = useState('');
  const [claimAmount, setClaimAmount] = useState('');
  const [photos, setPhotos] = useState([]);
  const [handoverChecked, setHandoverChecked] = useState(false);
  const [handoverMemo, setHandoverMemo] = useState('');
  const [memo, setMemo] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [showProdList, setShowProdList] = useState(false);
  const [items, setItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [inspectOverrides, setInspectOverrides] = useState({});

  const [analyticsStart, setAnalyticsStart] = useState(getMonthStartStr);
  const [analyticsEnd, setAnalyticsEnd] = useState(getTodayStr);
  const [analyticsGroupBy, setAnalyticsGroupBy] = useState('day');
  const [analyticsTypeFilter, setAnalyticsTypeFilter] = useState('all');
  const [analyticsLiabilityFilter, setAnalyticsLiabilityFilter] = useState('all');
  const [analyticsReasonFilter, setAnalyticsReasonFilter] = useState('all');
  const [analyticsPartnerQ, setAnalyticsPartnerQ] = useState('');

  useEffect(() => {
    setMode(resolveSafeMode(initialMode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode, isAdmin, canIntake, canAnalytics]);

  useEffect(() => {
    if (!sourceWarehouse && mainWH) setSourceWarehouse(mainWH);
  }, [mainWH, sourceWarehouse]);

  useEffect(() => {
    if (!initialPrefill || typeof initialPrefill !== 'object') return;
    const pType = normalizeReturnRecordType(initialPrefill.type);
    if (canIntake && pType !== RETURN_RECORD_TYPES.RETURN_REQUEST) {
      setMode('intake');
      setIntakeType(pType);
    }
    if (initialPrefill.date) setReqDate(String(initialPrefill.date).slice(0, 10));
    if (initialPrefill.sourceWarehouse) setSourceWarehouse(initialPrefill.sourceWarehouse);
    if (initialPrefill.reason && RETURN_REASONS.includes(initialPrefill.reason)) setReason(initialPrefill.reason);
    if (initialPrefill.sourceRef?.sessionId) setAuditSessionId(initialPrefill.sourceRef.sessionId);
    if (initialPrefill.memo) setMemo(initialPrefill.memo);
    if (Array.isArray(initialPrefill.items) && initialPrefill.items.length > 0) {
      setItems(initialPrefill.items.map((it, idx) => ({
        id: it.id || Date.now() + idx,
        productId: it.productId ?? null,
        name: it.name,
        spec: it.spec || '',
        qty: Math.abs(Number(it.qty) || 1),
        price: Number(it.price || 0),
        costPriceSnapshot: Number(it.costPriceSnapshot || 0),
        taxType: it.taxType || '과세',
        condition: it.condition === 'defective' ? 'defective' : 'normal',
        lotNo: it.lotNo || '',
        expiryDate: it.expiryDate || ''
      })));
    }
    setFeedback({ type: 'ok', text: '실사 불일치 손실 항목을 불러왔습니다.' });
    if (onClearPrefill) onClearPrefill();
  }, [initialPrefill, canIntake, onClearPrefill]);

  const effectiveType = mode === 'request' ? RETURN_RECORD_TYPES.RETURN_REQUEST : intakeType;
  const isReturnType = effectiveType === RETURN_RECORD_TYPES.RETURN_REQUEST;
  const liabilityMeta = getLiabilityTagMeta(liabilityTag);

  const selectedPartnerObj = useMemo(
    () => (partners || []).find((p) => (p.name || '').trim() === selectedPartner.trim()) || null,
    [partners, selectedPartner]
  );

  const partnerInvoices = useMemo(() => {
    if (!selectedPartner) return [];
    return (salesInvoices || [])
      .filter((inv) => inv.type !== 'return' && !inv.isReturn && !inv.isDepositOnly && (inv.partner || '').trim() === selectedPartner.trim())
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 20);
  }, [salesInvoices, selectedPartner]);

  const partnerOrders = useMemo(() => {
    if (!selectedPartner) return [];
    return (salesOrders || [])
      .filter((ord) => (ord.partner || '').trim() === selectedPartner.trim())
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, 20);
  }, [salesOrders, selectedPartner]);

  const filteredProducts = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const list = products || [];
    if (!q) return list.slice(0, 20);
    return list.filter((p) => {
      const name = String(p?.name || '').toLowerCase();
      const abbr = String(p?.abbreviation || '').toLowerCase();
      return name.includes(q) || abbr.includes(q) || matchesInitialSound(p?.name || '', q) || matchesInitialSound(p?.abbreviation || '', q);
    }).slice(0, 20);
  }, [products, itemSearch]);

  const addProductItem = (prod) => {
    if (!prod?.name) return;
    const price = Number(prod.price ?? prod.salePrice ?? prod.salesPrice ?? prod.unitPrice ?? 0) || 0;
    const costPrice = Number(prod.purchasePrice ?? prod.costPrice ?? 0) || 0;
    setItems((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        productId: prod.id ?? null,
        name: prod.name,
        spec: prod.spec || '',
        qty: 1,
        price: isReturnType ? price : 0,
        costPriceSnapshot: costPrice,
        taxType: prod.taxType || prod.vatType || '과세',
        condition: isReturnType ? 'normal' : 'defective',
        lotNo: '',
        expiryDate: ''
      }
    ]);
    setItemSearch('');
    setShowProdList(false);
  };

  const handlePhotoUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remain = Math.max(0, 3 - photos.length);
    if (remain === 0) {
      setFeedback({ type: 'err', text: '사진은 최대 3장까지 첨부 가능합니다.' });
      return;
    }
    try {
      const compressed = await Promise.all(files.slice(0, remain).map(compressImageFile));
      setPhotos((prev) => [...prev, ...compressed].slice(0, 3));
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '사진 처리 오류' });
    }
  };

  const formTotalReturnAmount = useMemo(
    () => (isReturnType ? items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.price) || 0)), 0) : 0),
    [items, isReturnType]
  );
  const formTotalCostLoss = useMemo(
    () => items.reduce((s, it) => s + Math.round((Number(it.qty) || 0) * (Number(it.costPriceSnapshot) || 0)), 0),
    [items]
  );

  const handleSubmitForm = async () => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await onCreateReturnRequest({
        type: effectiveType,
        date: reqDate,
        partner: isReturnType ? selectedPartner : '',
        partnerId: isReturnType ? (selectedPartnerObj?.id ?? null) : null,
        originalInvoiceId: isReturnType ? (originalInvoiceId || null) : null,
        originalOrderId: isReturnType ? (originalOrderId || null) : null,
        sourceWarehouse: isReturnType ? '' : sourceWarehouse,
        sourceRef: effectiveType === RETURN_RECORD_TYPES.STOCK_LOSS
          ? { kind: 'inventory_mismatch', sessionId: auditSessionId.trim() || `AUDIT-${reqDate}-${sourceWarehouse}`, warehouse: sourceWarehouse, auditDate: reqDate }
          : (effectiveType === RETURN_RECORD_TYPES.DISPOSAL ? { kind: 'warehouse_disposal', warehouse: sourceWarehouse } : null),
        alreadyAppliedToInventory: effectiveType === RETURN_RECORD_TYPES.STOCK_LOSS ? alreadyAppliedToInventory : false,
        reason,
        restockWarehouse: isReturnType ? restockWh : sourceWarehouse,
        liabilityTag,
        claimTarget: liabilityMeta.isClaim ? claimTarget : '',
        claimAmount: liabilityMeta.isClaim ? (Number(claimAmount) || (isReturnType ? formTotalReturnAmount : formTotalCostLoss)) : 0,
        photos,
        handoverConfirm: handoverChecked || handoverMemo.trim()
          ? { checked: true, memo: handoverMemo.trim() || '현장 수거/확인 완료', signatureText: currentUser?.name || '' }
          : null,
        items,
        memo
      });
      setItems([]); setMemo(''); setOriginalInvoiceId(''); setOriginalOrderId('');
      setLiabilityTag('none'); setClaimTarget(''); setClaimAmount('');
      setPhotos([]); setHandoverChecked(false); setHandoverMemo(''); setAuditSessionId('');
      setFeedback({ type: 'ok', text: isReturnType ? '반품 요청서가 접수되었습니다.' : '폐기/손실 문서가 확정 대기 상태로 접수되었습니다.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '등록 중 오류가 발생했습니다.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveHandoverLog = async () => {
    if (!handoverTarget || !onLogReturnHandover) return;
    setSubmitting(true);
    try {
      await onLogReturnHandover(handoverTarget, {
        action: 'collected',
        memo: handoverInputMemo.trim() || '수거·회수 전자 확인',
        signatureText: handoverInputSig.trim() || currentUser?.name || ''
      });
      setHandoverTarget(null);
      setHandoverInputMemo('');
      setFeedback({ type: 'ok', text: '전자 확인 로그 저장 완료' });
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '로그 저장 실패' });
    } finally {
      setSubmitting(false);
    }
  };

  const getInspectState = (req) => inspectOverrides[req.id] || {
    restockWarehouse: req.restockWarehouse || mainWH || RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
    approverMemo: '',
    items: (req.items || []).map((it) => ({ ...it }))
  };

  const handleIssueInvoice = async (req) => {
    const st = getInspectState(req);
    setSubmitting(true);
    try {
      await onIssueReturnInvoice(req, {
        restockWarehouse: st.restockWarehouse,
        inspectedItems: st.items,
        approverMemo: st.approverMemo,
        handoverConfirm: { checked: true, memo: st.approverMemo || '반품 전표 발행 확정', signatureText: currentUser?.name || '' }
      });
      setFeedback({ type: 'ok', text: '반품 전표가 발행되었습니다.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '발행 오류' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmLoss = async (req) => {
    const st = getInspectState(req);
    setSubmitting(true);
    try {
      await onConfirmDisposalOrLoss(req, {
        inspectedItems: st.items,
        approverMemo: st.approverMemo,
        handoverConfirm: { checked: true, memo: st.approverMemo || '폐기/손실 확정', signatureText: currentUser?.name || '' }
      });
      setFeedback({ type: 'ok', text: '폐기/손실 확정 완료 (매출·미수금 비연동)' });
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '확정 오류' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async (req) => {
    const r = window.prompt('반려 사유 (선택):', '') ?? null;
    if (r === null) return;
    try {
      await onRejectReturnRequest(req, r);
      setFeedback({ type: 'ok', text: '반려 처리되었습니다.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || '반려 오류' });
    }
  };

  const sortedRequests = useMemo(() => {
    return [...(returnRequests || [])]
      .filter((r) => !companyId || !r.companyId || String(r.companyId) === companyId)
      .sort((a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || '')));
  }, [returnRequests, companyId]);

  const pendingRequests = useMemo(() => sortedRequests.filter((r) => r.status === REQUEST_STATUS.PENDING), [sortedRequests]);
  const historyRequests = useMemo(() => sortedRequests.filter((r) => r.status !== REQUEST_STATUS.PENDING), [sortedRequests]);
  const visiblePending = useMemo(() => {
    const q = invoiceSearchQ.trim().toLowerCase();
    return pendingRequests.filter((r) => {
      if (invoiceTypeFilter === 'claim_only') {
        if (!(r.isLiabilityClaim || getLiabilityTagMeta(normalizeLiabilityTag(r.liabilityTag)).isClaim)) return false;
      } else if (invoiceTypeFilter !== 'all' && normalizeReturnRecordType(r.type) !== invoiceTypeFilter) {
        return false;
      }
      const rDate = String(r.date || '').slice(0, 10);
      if (invoiceStartDate && rDate && rDate < invoiceStartDate) return false;
      if (invoiceEndDate && rDate && rDate > invoiceEndDate) return false;
      if (q) {
        const itemsText = (r.items || []).map((it) => `${it.productNameSnapshot || it.name || ''} ${it.lotNo || ''}`).join(' ');
        const haystack = `${r.partner || ''} ${r.sourceWarehouse || ''} ${r.restockWarehouse || ''} ${r.reason || ''} ${r.originalInvoiceId || ''} ${r.sourceRef?.sessionId || ''} ${r.claimTarget || ''} ${itemsText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [pendingRequests, invoiceTypeFilter, invoiceStartDate, invoiceEndDate, invoiceSearchQ]);

  const visibleHistory = useMemo(() => {
    const q = invoiceSearchQ.trim().toLowerCase();
    return historyRequests.filter((r) => {
      if (invoiceTypeFilter === 'claim_only') {
        if (!(r.isLiabilityClaim || getLiabilityTagMeta(normalizeLiabilityTag(r.liabilityTag)).isClaim)) return false;
      } else if (invoiceTypeFilter !== 'all' && normalizeReturnRecordType(r.type) !== invoiceTypeFilter) {
        return false;
      }
      const rDate = String(r.date || '').slice(0, 10);
      if (invoiceStartDate && rDate && rDate < invoiceStartDate) return false;
      if (invoiceEndDate && rDate && rDate > invoiceEndDate) return false;
      if (q) {
        const itemsText = (r.items || []).map((it) => `${it.productNameSnapshot || it.name || ''} ${it.lotNo || ''}`).join(' ');
        const haystack = `${r.partner || ''} ${r.sourceWarehouse || ''} ${r.restockWarehouse || ''} ${r.reason || ''} ${r.originalInvoiceId || ''} ${r.sourceRef?.sessionId || ''} ${r.claimTarget || ''} ${itemsText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [historyRequests, invoiceTypeFilter, invoiceStartDate, invoiceEndDate, invoiceSearchQ]);

  const analyticsResult = useMemo(() => aggregateReturnsAndLosses({
    companyId,
    returnRequests: sortedRequests,
    salesInvoices,
    startDate: analyticsStart,
    endDate: analyticsEnd,
    groupBy: analyticsGroupBy,
    typeFilter: analyticsTypeFilter,
    liabilityFilter: analyticsLiabilityFilter,
    reasonFilter: analyticsReasonFilter,
    partnerFilter: analyticsPartnerQ
  }), [companyId, sortedRequests, salesInvoices, analyticsStart, analyticsEnd, analyticsGroupBy, analyticsTypeFilter, analyticsLiabilityFilter, analyticsReasonFilter, analyticsPartnerQ]);

  const recentMismatchAdjustments = useMemo(() => (inventoryAdjustments || [])
    .filter((adj) => adj && adj.type !== 'return_defective' && adj.type !== 'disposal' && adj.type !== 'stock_loss' && (Number(adj.qty) < 0 || adj.type === 'loss'))
    .slice(0, 10), [inventoryAdjustments]);

  const title = mode === 'intake' ? '통합 접수' : (mode === 'invoice' ? '승인·확정' : (mode === 'analytics' ? '기간별 현황' : '반품 요청'));

  return (
    <WindowModal title={title} onClose={onClose} width="96%" contentPadding="0">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px', background: '#f8fafc', maxHeight: '78vh', overflowY: 'auto' }}>
        {/* Tab Strip */}
        <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '2px' }}>
          {[
            { id: 'request', label: '반품 요청', show: true },
            { id: 'intake', label: '통합 접수', show: canIntake },
            { id: 'invoice', label: `승인·확정 (${pendingRequests.length})`, show: isAdmin },
            { id: 'analytics', label: '기간별 현황', show: canAnalytics }
          ].filter((t) => t.show).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setMode(tab.id); setFeedback(null); }}
              style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                padding: '6px 11px', borderRadius: '7px', border: 'none', cursor: 'pointer',
                fontSize: '0.77rem', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0,
                background: mode === tab.id ? '#dc2626' : '#e2e8f0',
                color: mode === tab.id ? '#fff' : '#334155'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {feedback && (
          <div style={{ padding: '7px 10px', borderRadius: '7px', fontSize: '0.78rem', fontWeight: 600, background: feedback.type === 'ok' ? '#dcfce7' : '#fee2e2', color: feedback.type === 'ok' ? '#166534' : '#991b1b' }}>
            {feedback.text}
          </div>
        )}

        {(mode === 'request' || mode === 'intake') && (
          <>
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {mode === 'intake' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '5px' }}>
                  {[
                    { id: RETURN_RECORD_TYPES.RETURN_REQUEST, label: '회수 반품', color: '#1d4ed8', bg: '#eff6ff', border: '#3b82f6' },
                    { id: RETURN_RECORD_TYPES.DISPOSAL, label: '폐기', color: '#b91c1c', bg: '#fef2f2', border: '#ef4444' },
                    { id: RETURN_RECORD_TYPES.STOCK_LOSS, label: '실사 손실', color: '#c2410c', bg: '#fff7ed', border: '#f97316' }
                  ].map((opt) => {
                    const active = intakeType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setIntakeType(opt.id)}
                        style={{ padding: '7px 4px', borderRadius: '7px', border: `1.5px solid ${active ? opt.border : '#e2e8f0'}`, background: active ? opt.bg : '#f8fafc', color: active ? opt.color : '#475569', fontWeight: 800, fontSize: '0.77rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div style={{ display: 'flex', gap: '6px' }}>
                <input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} style={{ flex: 1, height: '36px', padding: '0 8px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.8rem', boxSizing: 'border-box' }} />
                <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...SELECT_STYLE, flex: 1 }}>
                  {RETURN_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>

              {isReturnType ? (
                <>
                  <PartnerSearchInput
                    partners={partners}
                    value={selectedPartner}
                    onChange={(val) => { setSelectedPartner(val); setOriginalInvoiceId(''); setOriginalOrderId(''); }}
                    onSelect={(p) => { setSelectedPartner(p?.name || ''); setOriginalInvoiceId(''); setOriginalOrderId(''); }}
                    placeholder="거래처 검색 (초성·화살표키)"
                    filterType="sales"
                    inputStyle={{ height: '36px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.82rem', fontWeight: 600, background: '#fff' }}
                  />
                  <select value={restockWh} onChange={(e) => setRestockWh(e.target.value)} style={SELECT_STYLE}>
                    {restockWarehouseOptions.map((wh) => <option key={wh} value={wh}>입고: {wh}</option>)}
                  </select>
                </>
              ) : (
                <select value={sourceWarehouse} onChange={(e) => setSourceWarehouse(e.target.value)} style={SELECT_STYLE}>
                  {warehouseOptions.map((wh) => <option key={wh} value={wh}>대상: {wh}</option>)}
                </select>
              )}

              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: '#64748b' }} />
                <input type="text" value={itemSearch} onChange={(e) => { setItemSearch(e.target.value); setShowProdList(true); }} onFocus={() => setShowProdList(true)} onBlur={() => setTimeout(() => setShowProdList(false), 180)} placeholder="품목 검색 추가 (초성)" style={{ width: '100%', height: '36px', padding: '0 10px 0 30px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.82rem', boxSizing: 'border-box' }} />
                {showProdList && filteredProducts.length > 0 && (
                  <div style={{ position: 'absolute', top: '39px', left: 0, right: 0, maxHeight: '190px', overflowY: 'auto', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '7px', boxShadow: '0 8px 20px rgba(0,0,0,0.14)', zIndex: 40 }}>
                    {filteredProducts.map((p) => (
                      <button key={p.id || p.name} type="button" onMouseDown={(e) => { e.preventDefault(); addProductItem(p); }} style={{ width: '100%', padding: '8px 10px', border: 'none', borderBottom: '1px solid #f1f5f9', background: '#fff', display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', cursor: 'pointer' }}>
                        <span style={{ fontWeight: 700 }}>{p.name}</span>
                        <span style={{ color: '#2563eb' }}>{(isReturnType ? Number(p.price ?? p.salePrice ?? 0) : Number(p.purchasePrice ?? 0)).toLocaleString()}원</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {items.map((it, idx) => (
                <div key={it.id || idx} style={{ border: '1px solid #e2e8f0', borderRadius: '7px', padding: '8px', display: 'flex', flexDirection: 'column', gap: '5px', background: '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.82rem' }}>{it.name}</span>
                    <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', display: 'inline-flex' }}><Trash2 size={14} /></button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr 78px', gap: '5px' }}>
                    <input type="number" min="1" value={it.qty} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))} style={{ height: '30px', textAlign: 'center', border: '1px solid #cbd5e1', borderRadius: '5px', fontSize: '0.78rem' }} />
                    <input type="number" min="0" value={isReturnType ? it.price : it.costPriceSnapshot} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? (isReturnType ? { ...x, price: Math.max(0, Number(e.target.value) || 0) } : { ...x, costPriceSnapshot: Math.max(0, Number(e.target.value) || 0) }) : x)))} placeholder={isReturnType ? '단가' : '원가'} style={{ height: '30px', textAlign: 'right', padding: '0 6px', border: '1px solid #cbd5e1', borderRadius: '5px', fontSize: '0.78rem' }} />
                    <select value={it.condition} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, condition: e.target.value } : x)))} style={{ ...SELECT_STYLE, height: '30px', fontSize: '0.75rem' }}>
                      <option value="normal">정상</option>
                      <option value="defective">불량</option>
                    </select>
                  </div>
                  {(showAdvancedOptions || effectiveType === RETURN_RECORD_TYPES.DISPOSAL) && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                      <input type="text" value={it.lotNo || ''} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, lotNo: e.target.value } : x)))} placeholder="Lot (선택)" style={{ height: '28px', padding: '0 6px', border: '1px solid #cbd5e1', borderRadius: '5px', fontSize: '0.74rem' }} />
                      <input type="date" value={it.expiryDate || ''} onChange={(e) => setItems((prev) => prev.map((x, i) => (i === idx ? { ...x, expiryDate: e.target.value } : x)))} style={{ height: '28px', padding: '0 4px', border: '1px solid #cbd5e1', borderRadius: '5px', fontSize: '0.73rem' }} />
                    </div>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={() => setShowAdvancedOptions((v) => !v)}
                style={{ alignSelf: 'flex-start', padding: '4px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: showAdvancedOptions ? '#eff6ff' : '#f8fafc', color: showAdvancedOptions ? '#1d4ed8' : '#475569', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
              >
                추가 옵션 {showAdvancedOptions ? '▴' : '▾'}
              </button>

              {showAdvancedOptions && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px', background: '#f8fafc', borderRadius: '7px', border: '1px solid #e2e8f0' }}>
                  {isReturnType && selectedPartner && (partnerInvoices.length > 0 || partnerOrders.length > 0) && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <select value={originalInvoiceId} onChange={(e) => setOriginalInvoiceId(e.target.value)} style={{ ...SELECT_STYLE, flex: 1 }}>
                        <option value="">원전표(선택)</option>
                        {partnerInvoices.map((inv) => <option key={inv.id} value={inv.id}>{inv.date} #{inv.id}</option>)}
                      </select>
                      <select value={originalOrderId} onChange={(e) => setOriginalOrderId(e.target.value)} style={{ ...SELECT_STYLE, flex: 1 }}>
                        <option value="">원주문(선택)</option>
                        {partnerOrders.map((ord) => <option key={ord.id} value={ord.id}>{ord.date} #{ord.id}</option>)}
                      </select>
                    </div>
                  )}

                  {!isReturnType && (
                    <>
                      <input type="text" value={auditSessionId} onChange={(e) => setAuditSessionId(e.target.value)} placeholder={effectiveType === RETURN_RECORD_TYPES.STOCK_LOSS ? '실사세션ID (자동)' : '관리번호 (선택)'} style={{ height: '32px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.78rem', boxSizing: 'border-box' }} />
                      {effectiveType === RETURN_RECORD_TYPES.STOCK_LOSS && (
                        <>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.74rem', fontWeight: 600, color: '#334155' }}>
                            <input type="checkbox" checked={alreadyAppliedToInventory} onChange={(e) => setAlreadyAppliedToInventory(e.target.checked)} />
                            실사 반영 완료건 (중복 차감 방지)
                          </label>
                          {recentMismatchAdjustments.length > 0 && (
                            <select defaultValue="" onChange={(e) => {
                              const found = recentMismatchAdjustments.find((a) => String(a.id) === e.target.value);
                              if (found) {
                                const prod = (products || []).find((p) => p.name === (found.item || found.productName));
                                setItems((prev) => [...prev, { id: `adj_${found.id}`, productId: prod?.id ?? null, name: found.item || found.productName, spec: found.spec || '', qty: Math.abs(Number(found.qty) || 1), price: 0, costPriceSnapshot: Number(prod?.purchasePrice ?? 0), taxType: '과세', condition: 'defective', lotNo: '', expiryDate: '' }]);
                                setAlreadyAppliedToInventory(true);
                              }
                              e.target.value = '';
                            }} style={SELECT_STYLE}>
                              <option value="">최근 감모 불러오기...</option>
                              {recentMismatchAdjustments.map((adj) => <option key={adj.id} value={adj.id}>{adj.date} | {adj.item || adj.productName} ({adj.qty})</option>)}
                            </select>
                          )}
                        </>
                      )}
                    </>
                  )}

                  <select value={liabilityTag} onChange={(e) => setLiabilityTag(e.target.value)} style={SELECT_STYLE}>
                    {LIABILITY_TAGS.map((t) => <option key={t.value} value={t.value}>귀책: {t.label}</option>)}
                  </select>
                  {liabilityMeta.isClaim && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input type="text" value={claimTarget} onChange={(e) => setClaimTarget(e.target.value)} placeholder="변상 대상" style={{ flex: 1, height: '32px', padding: '0 8px', borderRadius: '6px', border: '1px solid #f59e0b', background: '#fffbeb', fontSize: '0.78rem', boxSizing: 'border-box' }} />
                      <input type="number" value={claimAmount} onChange={(e) => setClaimAmount(e.target.value)} placeholder="청구액" style={{ width: '100px', height: '32px', padding: '0 8px', borderRadius: '6px', border: '1px solid #f59e0b', background: '#fffbeb', fontSize: '0.78rem', textAlign: 'right', boxSizing: 'border-box' }} />
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      <Camera size={13} /> 사진 ({photos.length}/3)
                      <input type="file" accept="image/*" multiple onChange={handlePhotoUpload} style={{ display: 'none' }} />
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', fontWeight: 600, color: '#334155' }}>
                      <input type="checkbox" checked={handoverChecked} onChange={(e) => setHandoverChecked(e.target.checked)} />
                      수거 확인 기록
                    </label>
                  </div>
                  {photos.length > 0 && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {photos.map((ph, idx) => (
                        <div key={ph.id} style={{ position: 'relative', width: '48px', height: '48px', borderRadius: '6px', overflow: 'hidden', border: '1px solid #cbd5e1' }}>
                          <img src={ph.dataUrl} alt={ph.name} onClick={() => setPreviewPhoto(ph)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          <button type="button" onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))} style={{ position: 'absolute', top: '1px', right: '1px', width: '15px', height: '15px', borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.7)', color: '#fff', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><X size={9} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (선택)" style={{ height: '34px', padding: '0 8px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.8rem', boxSizing: 'border-box' }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ fontWeight: 800, fontSize: '0.84rem', color: isReturnType ? '#1d4ed8' : '#b91c1c' }}>
                  {isReturnType ? `합계 ${formTotalReturnAmount.toLocaleString()}원` : `손실 ${formTotalCostLoss.toLocaleString()}원`}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitForm}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', height: '36px', padding: '0 14px', borderRadius: '7px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  <Plus size={14} /> {submitting ? '등록 중...' : (effectiveType === RETURN_RECORD_TYPES.DISPOSAL ? '폐기 등록' : (effectiveType === RETURN_RECORD_TYPES.STOCK_LOSS ? '손실 등록' : '반품 요청'))}
                </button>
              </div>
            </div>

            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, marginBottom: '6px' }}>최근 접수 내역 ({sortedRequests.length}건)</div>
              {sortedRequests.slice(0, 15).map((req) => {
                const tBadge = getTypeBadgeStyle(req.type);
                const sBadge = getStatusBadgeStyle(req.status);
                const isReqReturn = normalizeReturnRecordType(req.type) === RETURN_RECORD_TYPES.RETURN_REQUEST;
                return (
                  <div key={req.id} style={{ borderTop: '1px solid #f1f5f9', padding: '8px 0', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.67rem', padding: '1px 6px', borderRadius: '999px', background: tBadge.background, color: tBadge.color, border: tBadge.border, fontWeight: 700 }}>{tBadge.label}</span>
                        <span style={{ fontSize: '0.67rem', padding: '1px 6px', borderRadius: '999px', background: sBadge.background, color: sBadge.color, fontWeight: 700 }}>{RETURN_STATUS_LABELS[req.status]}</span>
                        <span style={{ fontWeight: 700, fontSize: '0.81rem' }}>{isReqReturn ? req.partner : req.sourceWarehouse}</span>
                      </div>
                      <button type="button" onClick={() => { setHandoverTarget(req); setHandoverInputMemo(''); setHandoverInputSig(currentUser?.name || ''); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px 7px', borderRadius: '5px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        <FileSignature size={11} /> 수거확인
                      </button>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                      {req.date} · {req.reason} · {isReqReturn ? `${Number(req.totalAmount || 0).toLocaleString()}원` : `원가 ${Number(req.totalCostLoss || 0).toLocaleString()}원`} · 로그 {(req.handoverLogs || []).length}건
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {mode === 'invoice' && isAdmin && (
          <>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setInvoiceTab('pending')} style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: invoiceTab === 'pending' ? '#dc2626' : '#fff', color: invoiceTab === 'pending' ? '#fff' : '#475569', fontSize: '0.76rem', fontWeight: 700, whiteSpace: 'nowrap' }}>대기 ({visiblePending.length})</button>
              <button type="button" onClick={() => setInvoiceTab('issued')} style={{ padding: '5px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: invoiceTab === 'issued' ? '#1e293b' : '#fff', color: invoiceTab === 'issued' ? '#fff' : '#475569', fontSize: '0.76rem', fontWeight: 700, whiteSpace: 'nowrap' }}>완료·반려 ({visibleHistory.length})</button>
              <select value={invoiceTypeFilter} onChange={(e) => setInvoiceTypeFilter(e.target.value)} style={{ ...SELECT_STYLE, height: '30px', width: '120px', fontSize: '0.74rem' }}>
                <option value="all">유형: 전체</option>
                <option value="return_request">회수 반품</option>
                <option value="disposal">폐기</option>
                <option value="stock_loss">실사 손실</option>
                <option value="claim_only">변상청구</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px' }}>
              <div style={{ display: 'flex', gap: '4px', overflowX: 'auto' }}>
                {[
                  { label: '전체', s: '', e: '' },
                  { label: '오늘', s: getTodayStr(), e: getTodayStr() },
                  { label: '7일', s: addDaysStr(getTodayStr(), -6), e: getTodayStr() },
                  { label: '이번달', s: getMonthStartStr(), e: getTodayStr() },
                  { label: '3개월', s: addDaysStr(getTodayStr(), -89), e: getTodayStr() }
                ].map((p) => {
                  const active = invoiceStartDate === p.s && invoiceEndDate === p.e;
                  return (
                    <button key={p.label} type="button" onClick={() => { setInvoiceStartDate(p.s); setInvoiceEndDate(p.e); }} style={{ padding: '4px 8px', borderRadius: '6px', border: `1px solid ${active ? '#dc2626' : '#cbd5e1'}`, background: active ? '#fef2f2' : '#f8fafc', color: active ? '#dc2626' : '#475569', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{p.label}</button>
                  );
                })}
              </div>
              <DateRangeWithArrows
                startDate={invoiceStartDate}
                endDate={invoiceEndDate}
                onStartDateChange={setInvoiceStartDate}
                onEndDateChange={setInvoiceEndDate}
                style={{ width: '100%' }}
                compact={false}
              />
              <div style={{ display: 'flex', gap: '5px' }}>
                <input type="text" value={invoiceSearchQ} onChange={(e) => setInvoiceSearchQ(e.target.value)} placeholder="거래처·창고·품목·사유 검색" style={{ flex: 1, height: '30px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.76rem', boxSizing: 'border-box' }} />
                {(invoiceStartDate || invoiceEndDate || invoiceSearchQ) && (
                  <button type="button" onClick={() => { setInvoiceStartDate(''); setInvoiceEndDate(''); setInvoiceSearchQ(''); }} style={{ height: '30px', padding: '0 9px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>초기화</button>
                )}
              </div>
            </div>
            {(invoiceTab === 'pending' ? visiblePending : visibleHistory).length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', color: '#94a3b8', background: '#fff', borderRadius: '9px', border: '1px solid #e2e8f0', fontSize: '0.8rem' }}>조건에 맞는 항목이 없습니다.</div>
            )}
            {(invoiceTab === 'pending' ? visiblePending : visibleHistory).map((req) => {
              const rType = normalizeReturnRecordType(req.type);
              const isReqReturn = rType === RETURN_RECORD_TYPES.RETURN_REQUEST;
              const tBadge = getTypeBadgeStyle(rType);
              const st = getInspectState(req);
              return (
                <div key={req.id} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: '9px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px' }}>
                    <span style={{ fontSize: '0.69rem', padding: '2px 7px', borderRadius: '999px', background: tBadge.background, color: tBadge.color, border: tBadge.border, fontWeight: 700 }}>{tBadge.label}</span>
                    <span style={{ fontWeight: 800, fontSize: '0.84rem', color: isReqReturn ? '#1d4ed8' : '#b91c1c' }}>
                      {isReqReturn ? `${Number(req.totalAmount || 0).toLocaleString()}원` : `원가 ${Number(req.totalCostLoss || 0).toLocaleString()}원`}
                    </span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: '0.84rem' }}>{isReqReturn ? req.partner : req.sourceWarehouse} ({req.date} · {req.reason})</div>
                  <div style={{ fontSize: '0.74rem', color: '#475569' }}>{(req.items || []).map((it) => `${it.productNameSnapshot || it.name} x${it.qty}`).join(', ')}</div>
                  {invoiceTab === 'pending' && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <input type="text" value={st.approverMemo} onChange={(e) => setInspectOverrides((prev) => ({ ...prev, [req.id]: { ...st, approverMemo: e.target.value } }))} placeholder="확정 메모" style={{ flex: 1, minWidth: '100px', height: '32px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.78rem' }} />
                      <button type="button" onClick={() => handleReject(req)} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid #fca5a5', background: '#fff', color: '#dc2626', fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap' }}><XCircle size={12} /> 반려</button>
                      <button type="button" disabled={submitting} onClick={() => (isReqReturn ? handleIssueInvoice(req) : handleConfirmLoss(req))} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', height: '32px', padding: '0 11px', borderRadius: '6px', border: 'none', background: isReqReturn ? '#15803d' : '#c2410c', color: '#fff', fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap' }}><CheckCircle2 size={12} /> {isReqReturn ? '전표 발행' : '손실 확정'}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {mode === 'analytics' && canAnalytics && (
          <>
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {[
                { label: '7일', s: addDaysStr(getTodayStr(), -6), e: getTodayStr() },
                { label: '이번달', s: getMonthStartStr(), e: getTodayStr() },
                { label: '3개월', s: addDaysStr(getTodayStr(), -89), e: getTodayStr() }
              ].map((p) => (
                <button key={p.label} type="button" onClick={() => { setAnalyticsStart(p.s); setAnalyticsEnd(p.e); }} style={{ padding: '4px 9px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{p.label}</button>
              ))}
              <button type="button" onClick={() => {
                const rows = buildReturnLossExcelRows({ records: analyticsResult.records });
                if (rows.length > 0) exportToExcel(rows, `반품손실현황_${analyticsStart}_${analyticsEnd}`, '반품손실현황');
              }} style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '5px 10px', borderRadius: '6px', border: 'none', background: '#16a34a', color: '#fff', fontSize: '0.74rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                <Download size={12} /> 엑셀
              </button>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <DateRangeWithArrows
                startDate={analyticsStart}
                endDate={analyticsEnd}
                onStartDateChange={setAnalyticsStart}
                onEndDateChange={setAnalyticsEnd}
                style={{ width: '100%' }}
                compact={false}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <select value={analyticsTypeFilter} onChange={(e) => setAnalyticsTypeFilter(e.target.value)} style={SELECT_STYLE}>
                <option value="all">유형: 전체</option>
                <option value="return_request">회수 반품</option>
                <option value="disposal">폐기</option>
                <option value="stock_loss">실사 손실</option>
              </select>
              <select value={analyticsLiabilityFilter} onChange={(e) => setAnalyticsLiabilityFilter(e.target.value)} style={SELECT_STYLE}>
                <option value="all">귀책: 전체</option>
                <option value="claim_only">변상청구만</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <select value={analyticsReasonFilter} onChange={(e) => setAnalyticsReasonFilter(e.target.value)} style={SELECT_STYLE}>
                <option value="all">사유: 전체</option>
                {RETURN_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <input type="text" value={analyticsPartnerQ} onChange={(e) => setAnalyticsPartnerQ(e.target.value)} placeholder="거래처·창고 검색" style={{ height: '36px', padding: '0 8px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.8rem', boxSizing: 'border-box' }} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', padding: '9px' }}>
                <div style={{ fontSize: '0.7rem', color: '#1e40af', fontWeight: 700 }}>반품 ({analyticsResult.summary.returnCount}건 · {analyticsResult.summary.returnRate}%)</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#1d4ed8' }}>{analyticsResult.summary.returnAmount.toLocaleString()}원</div>
              </div>
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '9px' }}>
                <div style={{ fontSize: '0.7rem', color: '#991b1b', fontWeight: 700 }}>폐기 ({analyticsResult.summary.disposalCount}건)</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#b91c1c' }}>{analyticsResult.summary.disposalCostLoss.toLocaleString()}원</div>
              </div>
              <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '8px', padding: '9px' }}>
                <div style={{ fontSize: '0.7rem', color: '#9a3412', fontWeight: 700 }}>실사손실 ({analyticsResult.summary.stockLossCount}건)</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#c2410c' }}>{analyticsResult.summary.stockLossCostLoss.toLocaleString()}원</div>
              </div>
              <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '8px', padding: '9px' }}>
                <div style={{ fontSize: '0.7rem', color: '#92400e', fontWeight: 700 }}>변상청구 ({analyticsResult.summary.liabilityClaimCount}건)</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#b45309' }}>{analyticsResult.summary.liabilityClaimAmount.toLocaleString()}원</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '4px', overflowX: 'auto' }}>
              {[
                { id: 'day', label: '일별' }, { id: 'week', label: '주별' }, { id: 'month', label: '월별' },
                { id: 'partner', label: '거래처' }, { id: 'product', label: '품목' }, { id: 'reason', label: '사유' }, { id: 'liability', label: '귀책' }
              ].map((g) => (
                <button key={g.id} type="button" onClick={() => setAnalyticsGroupBy(g.id)} style={{ padding: '4px 9px', borderRadius: '999px', border: '1px solid #cbd5e1', background: analyticsGroupBy === g.id ? '#2563eb' : '#fff', color: analyticsGroupBy === g.id ? '#fff' : '#475569', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{g.label}</button>
              ))}
            </div>
            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9' }}>
                    <th style={{ padding: '6px', textAlign: 'left' }}>구분</th>
                    <th style={{ padding: '6px', textAlign: 'right' }}>반품</th>
                    <th style={{ padding: '6px', textAlign: 'right' }}>폐기/손실</th>
                    <th style={{ padding: '6px', textAlign: 'right' }}>변상</th>
                  </tr>
                </thead>
                <tbody>
                  {analyticsResult.rows.map((r) => (
                    <tr key={r.key} style={{ borderTop: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '6px', fontWeight: 700 }}>{r.label}</td>
                      <td style={{ padding: '6px', textAlign: 'right', color: '#1d4ed8' }}>{r.returnAmount.toLocaleString()}</td>
                      <td style={{ padding: '6px', textAlign: 'right', color: '#b91c1c' }}>{r.totalCostLoss.toLocaleString()}</td>
                      <td style={{ padding: '6px', textAlign: 'right', color: '#b45309' }}>{r.liabilityClaimAmount.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {handoverTarget && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '16px' }}>
            <div style={{ width: '100%', maxWidth: '340px', background: '#fff', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>전자 수거·회수 확인 (#{handoverTarget.id})</div>
              <input type="text" value={handoverInputSig} onChange={(e) => setHandoverInputSig(e.target.value)} placeholder="담당자명" style={{ height: '34px', padding: '0 8px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
              <textarea value={handoverInputMemo} onChange={(e) => setHandoverInputMemo(e.target.value)} rows={2} placeholder="확인 메모" style={{ padding: '8px', borderRadius: '6px', border: '1px solid #cbd5e1' }} />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                <button type="button" onClick={() => setHandoverTarget(null)} style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff' }}>취소</button>
                <button type="button" disabled={submitting} onClick={handleSaveHandoverLog} style={{ padding: '6px 12px', borderRadius: '6px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700 }}>저장</button>
              </div>
            </div>
          </div>
        )}

        {previewPhoto && (
          <div onClick={() => setPreviewPhoto(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 99999, padding: '16px' }}>
            <img src={previewPhoto.dataUrl} alt={previewPhoto.name} style={{ maxWidth: '95%', maxHeight: '85%', borderRadius: '8px' }} />
          </div>
        )}
      </div>
    </WindowModal>
  );
};

export default ReturnManagementModal;
