import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ArrowLeftRight, Search, Plus, X, Printer, FileText, Check, Trash2, RotateCw, Edit2 } from 'lucide-react';
import WindowModal from './WindowModal';
import ConfirmDialogModal, { useConfirmDialog } from './common/ConfirmDialogModal';
import { matchesInitialSound } from '../utils/koreanUtils';
import { exportToExcel } from '../utils/excelUtils';
import { addDays, DateNavButton, formatMonthDay } from '../utils/dateNavigationUtils';
import { getProductWarehouseInitialStock } from '../utils/productStockUtils';
import { canAccessDirectInventoryTransfer } from '../utils/logisticsReturnUtils';
import './InventoryTransfer.css';

const InventoryTransfer = ({ 
  onClose, 
  currentUser, 
  warehouses = [], 
  products = [], 
  inventory = {}, 
  onMoveStock,
  onMoveStockBatch,
  onDeleteMoveStock, 
  onUpdateMoveStock, 
  historyData = [], 
  setHistoryData,
  salesOrders = [], 
  salesInvoices = [], 
  onOpenSalesInvoice, 
  onOpenSalesOrder,
  purchaseInvoices = [], 
  onOpenPurchaseInvoice,
  initialDate, 
  initialRecord = null, 
  staffList = []
}) => {
  const isDirectTransferAllowed = canAccessDirectInventoryTransfer(currentUser);
  const { confirmDialogProps, openConfirm } = useConfirmDialog();
  const [editingRecordId, setEditingRecordId] = useState(null);
  const [editRecordForm, setEditRecordForm] = useState(null);
  // ─── 탭 모드: 'register' (재고이동 등록 - 기본 모바일 양식) / 'history' (이동 이력조회) ───
  const [activeTab, setActiveTab] = useState('register');
  const [showWarehouseInputs, setShowWarehouseInputs] = useState(false);

  // ─── 이동 등록 상태 ───
  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const [transferDate, setTransferDate] = useState(() => {
    if (initialRecord?.date) return initialRecord.date;
    if (initialDate) {
      const dateObj = typeof initialDate === 'string' ? new Date(initialDate) : initialDate;
      if (!isNaN(dateObj.getTime())) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const day = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
      }
    }
    return getTodayStr();
  });

  // 메인 창고 & 기본 입고창고
  const mainWarehouseName = useMemo(() => {
    const mainWh = warehouses.find(w => w.isMain) || 
      warehouses.find(w => (w.name || '').includes('메인') || (w.name || '').includes('본사')) || 
      warehouses[0];
    return mainWh?.name || '본사창고';
  }, [warehouses]);

  const defaultToWarehouse = useMemo(() => {
    if (currentUser?.warehouse && currentUser.warehouse !== '-' && currentUser.warehouse !== mainWarehouseName) {
      return currentUser.warehouse;
    }
    const otherWh = warehouses.find(w => w.name !== mainWarehouseName && w.name !== '전체창고');
    return otherWh ? otherWh.name : (warehouses[1]?.name || '통영창고');
  }, [warehouses, currentUser, mainWarehouseName]);

  const [fromWarehouse, setFromWarehouse] = useState(mainWarehouseName);
  const [toWarehouse, setToWarehouse] = useState(defaultToWarehouse);

  useEffect(() => {
    if (mainWarehouseName && !fromWarehouse) {
      setFromWarehouse(mainWarehouseName);
    }
  }, [mainWarehouseName, fromWarehouse]);

  // 상품 검색 및 입력 상태
  const [searchCriterion, setSearchCriterion] = useState('상품명');
  const [itemSearchText, setItemSearchText] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchInputRef = useRef(null);
  const searchContainerRef = useRef(null);

  // 이동 대상 품목 목록 (현재 전표에 담긴 품목들)
  const [transferItems, setTransferItems] = useState([]);
  const [printBoxQty, setPrintBoxQty] = useState(false);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);

  // ─── 이력 조회 관련 상태 ───
  const [historyStartDate, setHistoryStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [historyEndDate, setHistoryEndDate] = useState(getTodayStr());
  const [historyFromFilter, setHistoryFromFilter] = useState('전체창고');
  const [historyToFilter, setHistoryToFilter] = useState('전체창고');
  const [historySearchTerm, setHistorySearchTerm] = useState('');

  // 외부 클릭 시 검색 제안 닫기
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 창고별 재고 조회 유틸 (창고별 기초재고 + 마이너스 변동재고 정확 계산)
  const getStock = (whName, prodName) => {
    if (!whName || whName === '전체창고') return 0;
    const prod = products.find(p => p.name === prodName);
    const initStock = prod ? getProductWarehouseInitialStock(prod, whName, warehouses) : 0;
    const invStock = inventory[whName]?.[prodName] !== undefined ? Number(inventory[whName][prodName]) || 0 : 0;
    return initStock + invStock;
  };

  // 상품 자동완성 목록
  const cleanSearch = itemSearchText.trim();
  const suggestions = useMemo(() => {
    if (!cleanSearch) return [];
    return products.filter(p => {
      return (
        p.name.includes(cleanSearch) ||
        (p.abbreviation && p.abbreviation.includes(cleanSearch)) ||
        matchesInitialSound(p.name, cleanSearch) ||
        (p.abbreviation && matchesInitialSound(p.abbreviation, cleanSearch)) ||
        (p.code && p.code.includes(cleanSearch))
      );
    }).slice(0, 30);
  }, [products, cleanSearch]);

  // 상품 추가 핸들러
  const handleAddProduct = (prod) => {
    if (!prod) return;
    setTransferItems(prev => {
      const existingIdx = prev.findIndex(item => item.name === prod.name);
      if (existingIdx >= 0) {
        // 이미 추가된 상품이면 수량 1 증가
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          qty: Number(next[existingIdx].qty || 0) + 1
        };
        return next;
      }
      // 신규 추가
      return [
        ...prev,
        {
          id: Date.now() + Math.random(),
          name: prod.name,
          spec: prod.spec || '',
          unit: prod.unit || '개',
          qty: 1,
          boxPerUnits: prod.boxPerUnits || prod.boxQuantity || 20,
          checked: true // 영수증 출력 기본 선택
        }
      ];
    });
    setItemSearchText('');
    setShowSuggestions(false);
  };

  // 수량 변경
  const handleUpdateQty = (idx, newQty) => {
    const val = parseFloat(newQty);
    setTransferItems(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], qty: isNaN(val) ? 0 : val };
      return next;
    });
  };

  // 품목 삭제
  const handleRemoveItem = (idx) => {
    setTransferItems(prev => prev.filter((_, i) => i !== idx));
  };

  // 영수증 체크 토글
  const handleToggleCheck = (idx) => {
    setTransferItems(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], checked: !next[idx].checked };
      return next;
    });
  };

  // 전체 선택/해제 토글
  const allChecked = transferItems.length > 0 && transferItems.every(i => i.checked);
  const handleToggleAllChecks = () => {
    const targetState = !allChecked;
    setTransferItems(prev => prev.map(item => ({ ...item, checked: targetState })));
  };

  // 새전표 (초기화)
  const handleNewSlip = async () => {
    if (transferItems.length > 0) {
      const ok = await openConfirm({
        title: '새 전표 작성',
        message: '입력 중인 품목이 모두 초기화됩니다. 새 전표를 작성하시겠습니까?',
        confirmText: '초기화',
        cancelText: '취소',
        variant: 'warning'
      });
      if (!ok) {
        return;
      }
    }
    setTransferItems([]);
    setItemSearchText('');
  };

  // 재고이동 실행 및 저장
  const [isSubmitting, setIsSubmitting] = useState(false);
  const handleSaveTransfer = async () => {
    if (transferItems.length === 0) {
      alert('이동할 상품을 1개 이상 추가해주세요.');
      return;
    }
    if (!fromWarehouse || !toWarehouse) {
      alert('출고창고와 입고창고를 선택해주세요.');
      return;
    }
    if (fromWarehouse === toWarehouse) {
      alert('출고창고와 입고창고가 동일합니다. 서로 다른 창고를 선택해주세요.');
      return;
    }

    const invalidItem = transferItems.find(it => Number(it.qty || 0) <= 0);
    if (invalidItem) {
      alert(`[${invalidItem.name}]의 이동 수량이 0이거나 올바르지 않습니다.`);
      return;
    }

    const ok = await openConfirm({
      title: '재고이동 확인',
      message: `총 ${transferItems.length}건의 상품을\n[${fromWarehouse}] ➔ [${toWarehouse}] 로 이동하시겠습니까?`,
      confirmText: '이동 저장',
      cancelText: '취소'
    });
    if (!ok) {
      return;
    }

    setIsSubmitting(true);
    try {
      const rowOperator = currentUser?.name || (staffList.length > 0 ? staffList[0].name : '관리자');
      const entries = transferItems.map(item => ({
        from: fromWarehouse,
        to: toWarehouse,
        productName: item.name,
        qty: Number(item.qty),
        isAuto: false,
        customDate: transferDate,
        relatedOrderId: null,
        operator: rowOperator,
        customMemo: '간편수동이동'
      }));
      if (onMoveStockBatch) {
        await onMoveStockBatch(entries);
      } else {
        for (const entry of entries) {
          await onMoveStock(
            entry.from,
            entry.to,
            entry.productName,
            entry.qty,
            false,
            entry.customDate,
            null,
            entry.operator,
            entry.customMemo
          );
        }
      }
      if (transferDate) {
        if (!historyStartDate || transferDate < historyStartDate) setHistoryStartDate(transferDate);
        if (!historyEndDate || transferDate > historyEndDate) setHistoryEndDate(transferDate);
      }
      setTransferItems([]);
    } catch (e) {
      console.error(e);
      alert('재고이동 처리 중 오류가 발생했습니다.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // 이력 카드 인라인 수정 (Enter 즉시 저장)
  const isAutoHistoryRecord = (record) => {
    if (!record) return false;
    return (
      record.memo === '상차(자동이동)' ||
      (typeof record.memo === 'string' && record.memo.includes('상차')) ||
      Boolean(record.salesOrderId) ||
      Boolean(record.salesInvoiceId) ||
      record.to === '매출출고' ||
      record.from === '매입입고'
    );
  };

  const handleSaveInlineHistoryEdit = async (overridePatch = null) => {
    if (!editRecordForm) return;
    const merged = overridePatch ? { ...editRecordForm, ...overridePatch } : editRecordForm;
    if (merged.from === merged.to) {
      alert('출고창고와 입고창고가 같을 수 없습니다.');
      return;
    }
    if (!merged.item || Number(merged.qty) <= 0) {
      alert('품목명과 수량을 올바르게 입력해주세요.');
      return;
    }
    try {
      const payload = { ...merged, qty: Number(merged.qty) };
      if (onUpdateMoveStock) {
        await onUpdateMoveStock(merged.id, payload);
      } else if (setHistoryData) {
        setHistoryData((historyData || []).map(h => String(h.id) === String(merged.id) ? { ...h, ...payload } : h));
      }
      setEditingRecordId(null);
      setEditRecordForm(null);
    } catch (err) {
      console.error(err);
      alert('수정 중 오류가 발생했습니다.');
    }
  };

  const handleInlineHistoryKeyDown = (e, field, currentValue) => {
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setEditingRecordId(null);
      setEditRecordForm(null);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSaveInlineHistoryEdit({ [field]: field === 'qty' ? Number(currentValue) : currentValue });
    }
  };

  const handleDeleteInlineHistory = async (record) => {
    const ok = await openConfirm({
      title: '재고이동 삭제',
      message: '이 이동 내역을 삭제하시겠습니까?\n삭제 시 이동된 재고는 원래 창고로 자동 환원됩니다.',
      confirmText: '삭제',
      cancelText: '취소',
      variant: 'danger'
    });
    if (!ok) return;
    try {
      if (onDeleteMoveStock) {
        await onDeleteMoveStock(record.id);
      } else if (setHistoryData) {
        setHistoryData((historyData || []).filter(h => String(h.id) !== String(record.id)));
      }
      if (editingRecordId === record.id) {
        setEditingRecordId(null);
        setEditRecordForm(null);
      }
    } catch (err) {
      console.error(err);
      alert('삭제 중 오류가 발생했습니다.');
    }
  };

  // 총 건수 및 총 수량 계산
  const totalCount = transferItems.length;
  const totalQuantity = transferItems.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  // 이력 필터링 결과
  const filteredHistory = useMemo(() => {
    return (historyData || []).filter(h => {
      if (h.date < historyStartDate || h.date > historyEndDate) return false;
      if (historyFromFilter !== '전체창고' && h.from !== historyFromFilter) return false;
      if (historyToFilter !== '전체창고' && h.to !== historyToFilter) return false;
      if (historySearchTerm.trim()) {
        const q = historySearchTerm.trim();
        const matches = (h.item || '').includes(q) || (h.operator || '').includes(q) || (h.memo || '').includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [historyData, historyStartDate, historyEndDate, historyFromFilter, historyToFilter, historySearchTerm]);

  if (!isDirectTransferAllowed) {
    return (
      <WindowModal title="재고이동 (관리자 전용)" onClose={onClose} width="100%">
        <div style={{ padding: '48px 20px', textAlign: 'center', color: '#b91c1c' }}>
          <div style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '8px' }}>접근 권한이 없습니다 (관리자 전용)</div>
          <div style={{ fontSize: '0.84rem', color: '#64748b' }}>일반 직원/기사님은 [상차 요청서] 또는 [하차 요청서]를 이용해주세요.</div>
        </div>
      </WindowModal>
    );
  }

  return (
    <WindowModal title="재고이동" onClose={onClose} width="100%">
      <div className="inv-transfer-mobile-container mobile-work-page" style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: '#ffffff',
        boxSizing: 'border-box',
        overflow: 'hidden'
      }}>
        {/* 상단 탭 전환 바 ([이동등록] / [이력조회]) */}
        <div className="mobile-work-tabs" style={{
          display: 'flex',
          borderBottom: '1px solid #e2e8f0',
          backgroundColor: 'var(--lx-m-blue-soft)',
          flexShrink: 0
        }}>
          <button
            type="button"
            onClick={() => setActiveTab('register')}
            style={{
              flex: 1,
              padding: '9px 0',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'register' ? 800 : 600,
              color: activeTab === 'register' ? '#2563eb' : '#64748b',
              borderBottom: activeTab === 'register' ? '2px solid #2563eb' : 'none',
              background: activeTab === 'register' ? '#ffffff' : 'transparent',
              borderTop: 'none', borderLeft: 'none', borderRight: 'none',
              cursor: 'pointer'
            }}
          >
            📦 재고 이동등록
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            style={{
              flex: 1,
              padding: '9px 0',
              fontSize: '0.84rem',
              fontWeight: activeTab === 'history' ? 800 : 600,
              color: activeTab === 'history' ? '#2563eb' : '#64748b',
              borderBottom: activeTab === 'history' ? '2px solid #2563eb' : 'none',
              background: activeTab === 'history' ? '#ffffff' : 'transparent',
              borderTop: 'none', borderLeft: 'none', borderRight: 'none',
              cursor: 'pointer'
            }}
          >
            📋 이동 내역조회 ({filteredHistory.length})
          </button>
        </div>

        {activeTab === 'register' ? (
          <>
            {/* 상단 폼 헤더: 이동일자, 출고창고, 입고창고 */}
            <div style={{
              padding: '10px 14px',
              backgroundColor: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              flexShrink: 0
            }}>
              {/* 상단 요약 바 & 가리기/펼치기 토글 */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontWeight: 800, color: '#10b981', minWidth: 0, overflow: 'hidden' }}>
                  <div
                    style={{
                      position: 'relative',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 7px',
                      borderRadius: '6px',
                      backgroundColor: '#ecfdf5',
                      border: '1px solid #a7f3d0',
                      color: '#047857',
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                    title="이동일자 변경"
                  >
                    <span>📅</span>
                    <span style={{ whiteSpace: 'nowrap', pointerEvents: 'none' }}>{formatMonthDay(transferDate)}</span>
                    <input
                      type="date"
                      value={transferDate}
                      onChange={e => e.target.value && setTransferDate(e.target.value)}
                      onClick={e => { try { e.currentTarget.showPicker?.(); } catch {} }}
                      aria-label="이동일자 선택"
                      style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                    />
                  </div>
                  <span className="mobile-work-long-label" style={{ color: '#0f766e' }}>
                    {fromWarehouse} ➔ {toWarehouse}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWarehouseInputs(prev => !prev)}
                  style={{
                    height: '30px',
                    padding: '0 8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: showWarehouseInputs ? '#eff6ff' : '#ffffff',
                    color: '#2563eb',
                    fontSize: '0.78rem',
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '2px',
                    flexShrink: 0
                  }}
                >
                  {showWarehouseInputs ? '▲ 가리기' : '▼ 설정 펼치기'}
                </button>
              </div>

              {/* 가리기/펼치기 대상: 이동일자, 출고창고, 입고창고 */}
              {showWarehouseInputs && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px', backgroundColor: '#f1f5f9', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ minWidth: '72px', flexShrink: 0, whiteSpace: 'nowrap', fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>이동일자:</span>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <DateNavButton
                        direction="prev"
                        onClick={() => setTransferDate(prev => addDays(prev, -1))}
                        size={13}
                        style={{ width: '30px', height: '32px', borderRadius: '6px', background: '#ffffff', border: '1px solid #cbd5e1', flexShrink: 0 }}
                      />
                      <div style={{ position: 'relative', flex: 1, minWidth: 0, height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 8px', border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff', cursor: 'pointer' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', pointerEvents: 'none', whiteSpace: 'nowrap' }}>
                          {formatMonthDay(transferDate)}
                        </span>
                        <input 
                          type="date"
                          value={transferDate}
                          onChange={e => e.target.value && setTransferDate(e.target.value)}
                          onClick={e => { try { e.currentTarget.showPicker?.(); } catch {} }}
                          aria-label="이동일자 선택"
                          style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                        />
                      </div>
                      <DateNavButton
                        direction="next"
                        onClick={() => setTransferDate(prev => addDays(prev, 1))}
                        size={13}
                        style={{ width: '30px', height: '32px', borderRadius: '6px', background: '#ffffff', border: '1px solid #cbd5e1', flexShrink: 0 }}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ minWidth: '72px', flexShrink: 0, whiteSpace: 'nowrap', fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>출고창고:</span>
                    <select
                      value={fromWarehouse}
                      onChange={e => setFromWarehouse(e.target.value)}
                      style={{ flex: 1, minWidth: 0, padding: '6px 8px', fontSize: '0.82rem', fontWeight: 700, border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff' }}
                    >
                      {warehouses.filter(w => w.name !== '전체창고').map((w, idx) => (
                        <option key={w.id || idx} value={w.name}>[{idx + 1}] {w.name}</option>
                      ))}
                    </select>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ minWidth: '72px', flexShrink: 0, whiteSpace: 'nowrap', fontSize: '0.82rem', fontWeight: 700, color: '#475569' }}>입고창고:</span>
                    <select
                      value={toWarehouse}
                      onChange={e => setToWarehouse(e.target.value)}
                      style={{ flex: 1, minWidth: 0, padding: '6px 8px', fontSize: '0.82rem', fontWeight: 700, border: '1px solid #cbd5e1', borderRadius: '6px', background: '#fff' }}
                    >
                      {warehouses.filter(w => w.name !== '전체창고').map((w, idx) => (
                        <option key={w.id || idx} value={w.name}>[{idx + 1}] {w.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* 4. 상품명 검색 입력 영역 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }} ref={searchContainerRef}>
                <select
                  value={searchCriterion}
                  onChange={e => setSearchCriterion(e.target.value)}
                  style={{
                    width: '82px',
                    padding: '7px 6px',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    backgroundColor: '#f1f5f9',
                    color: '#334155',
                    outline: 'none'
                  }}
                >
                  <option value="상품명">상품명</option>
                  <option value="초성">초성</option>
                  <option value="코드">코드</option>
                </select>

                <div style={{ position: 'relative', flex: 1 }}>
                  <input 
                    ref={searchInputRef}
                    type="text"
                    value={itemSearchText}
                    placeholder="상품 입력 (초성 가능)"
                    onChange={e => {
                      setItemSearchText(e.target.value);
                      setShowSuggestions(true);
                    }}
                    onFocus={() => setShowSuggestions(true)}
                    style={{
                      width: '100%',
                      padding: '7px 28px 7px 10px',
                      fontSize: '0.86rem',
                      fontWeight: 600,
                      border: '2px solid #f97316', // 주황색 테두리 (스크린샷 매칭)
                      borderRadius: '6px',
                      backgroundColor: '#ffffff',
                      color: '#1e293b',
                      outline: 'none',
                      boxSizing: 'border-box'
                    }}
                  />
                  {itemSearchText && (
                    <button
                      type="button"
                      onClick={() => {
                        setItemSearchText('');
                        setShowSuggestions(false);
                      }}
                      style={{
                        position: 'absolute',
                        right: '6px',
                        top: '50%',
                        transform: 'translateY(-50%)',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: '#94a3b8',
                        padding: '2px',
                        display: 'flex',
                        alignItems: 'center'
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}

                  {/* 자동완성 제안 팝업 */}
                  {showSuggestions && suggestions.length > 0 && (
                    <div style={{
                      position: 'absolute',
                      top: '100%',
                      left: 0,
                      right: 0,
                      zIndex: 9999,
                      backgroundColor: '#ffffff',
                      border: '1px solid #cbd5e1',
                      borderRadius: '8px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.15)',
                      maxHeight: '230px',
                      overflowY: 'auto',
                      marginTop: '4px'
                    }}>
                      {suggestions.map((p, i) => {
                        const curStock = getStock(fromWarehouse, p.name);
                        return (
                          <div
                            key={p.id || i}
                            onMouseDown={() => handleAddProduct(p)}
                            style={{
                              padding: '8px 12px',
                              cursor: 'pointer',
                              borderBottom: '1px solid #f1f5f9',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              fontSize: '0.84rem'
                            }}
                            onMouseEnter={e => e.currentTarget.style.backgroundColor = '#eff6ff'}
                            onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                          >
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <span style={{ fontWeight: 700, color: '#1e293b' }}>{p.name}</span>
                              {p.spec && <span style={{ fontSize: '0.74rem', color: '#64748b' }}>규격: {p.spec}</span>}
                            </div>
                            <span style={{
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              color: curStock > 0 ? '#16a34a' : '#ef4444',
                              backgroundColor: curStock > 0 ? '#dcfce7' : '#fee2e2',
                              padding: '2px 6px',
                              borderRadius: '4px'
                            }}>
                              현재고: {curStock.toLocaleString()}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (suggestions.length === 1) {
                      handleAddProduct(suggestions[0]);
                    } else {
                      setShowSuggestions(true);
                    }
                  }}
                  style={{
                    padding: '7px 10px',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#334155'
                  }}
                >
                  <Search size={16} />
                </button>
              </div>
            </div>

            {/* 컬럼 헤더 (순번 | 상품명 | 수량 | 영수증선택) */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              padding: '7px 12px',
              backgroundColor: '#f1f5f9',
              borderBottom: '1px solid #cbd5e1',
              fontSize: '0.78rem',
              fontWeight: 800,
              color: '#334155',
              flexShrink: 0
            }}>
              <div style={{ width: '40px', textAlign: 'center' }}>순번</div>
              <div style={{ flex: 1, paddingLeft: '6px' }}>상품명</div>
              <div style={{ width: '65px', textAlign: 'right', paddingRight: '8px' }}>수량</div>
              <div 
                onClick={handleToggleAllChecks}
                style={{
                  width: '60px',
                  textAlign: 'center',
                  color: '#16a34a',
                  cursor: 'pointer',
                  userSelect: 'none',
                  fontSize: '0.74rem',
                  lineHeight: 1.1
                }}
                title="클릭하여 전체 선택/해제"
              >
                영수증<br/>선택
              </div>
              <div style={{ width: '32px', textAlign: 'center' }}>삭제</div>
            </div>

            {/* 품목 목록 (스크롤) */}
            <div style={{
              flex: 1,
              overflowY: 'auto',
              backgroundColor: '#ffffff'
            }}>
              {transferItems.length === 0 ? (
                <div style={{
                  padding: '70px 16px',
                  textAlign: 'center',
                  color: '#94a3b8',
                  fontSize: '0.88rem'
                }}>
                  위 검색창에서 이동할 상품을 검색하여 추가하세요.
                </div>
              ) : (
                transferItems.map((item, idx) => {
                  const curStock = fromWarehouse ? getStock(fromWarehouse, item.name) : null;
                  const afterStock = curStock !== null ? curStock - (Number(item.qty) || 0) : null;
                  return (
                  <div
                    key={item.id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      padding: '8px 12px',
                      borderBottom: '1px solid #f1f5f9',
                      backgroundColor: idx % 2 === 0 ? '#ffffff' : '#fafafa'
                    }}
                  >
                    {/* 순번 */}
                    <div style={{ width: '40px', textAlign: 'center', fontSize: '0.84rem', fontWeight: 700, color: '#64748b' }}>
                      {idx + 1}
                    </div>

                    {/* 상품명 */}
                    <div style={{ flex: 1, minWidth: 0, paddingLeft: '6px' }}>
                      <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </div>
                      {item.spec && (
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          {item.spec}
                        </div>
                      )}
                      {curStock !== null && (
                        <div style={{
                          fontSize: '0.7rem',
                          fontWeight: afterStock < 0 ? 800 : 600,
                          color: afterStock < 0 ? '#dc2626' : '#64748b',
                          marginTop: '1px'
                        }}>
                          출고재고 {curStock.toLocaleString()} → {afterStock.toLocaleString()}
                        </div>
                      )}
                    </div>

                    {/* 수량 입력 */}
                    <div style={{ width: '65px', textAlign: 'right', paddingRight: '4px' }}>
                      <input 
                        type="number"
                        step="any"
                        value={item.qty}
                        onChange={e => handleUpdateQty(idx, e.target.value)}
                        style={{
                          width: '58px',
                          padding: '4px',
                          fontSize: '0.86rem',
                          fontWeight: 800,
                          textAlign: 'right',
                          border: '1px solid #cbd5e1',
                          borderRadius: '4px',
                          color: '#0f172a',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>

                    {/* 영수증 선택 체크박스 */}
                    <div style={{ width: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <input 
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => handleToggleCheck(idx)}
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                      />
                    </div>

                    {/* 삭제 버튼 */}
                    <div style={{ width: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#ef4444',
                          cursor: 'pointer',
                          padding: '3px'
                        }}
                        title="항목 삭제"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>

            {/* 하단 고정 통계 바 ([총 건수] N / [총 수량] M.0) */}
            <div style={{
              padding: '8px 14px',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              display: 'flex',
              flexDirection: 'column',
              gap: '4px',
              borderTop: '1px solid #334155',
              flexShrink: 0
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#4ade80' }}>
                  [총 건수]
                </span>
                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>
                  {totalCount}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#4ade80' }}>
                  [총 수량]
                </span>
                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>
                  {totalQuantity.toFixed(1)}
                </span>
              </div>
            </div>

            {/* 하단 액션: 이동 저장 버튼만 유지 */}
            <div style={{
              padding: '8px 12px',
              backgroundColor: '#1e293b',
              borderTop: '1px solid #334155',
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0
            }}>
              <button
                type="button"
                disabled={isSubmitting || transferItems.length === 0}
                className="mobile-primary-action"
                onClick={handleSaveTransfer}
                style={{
                  width: '100%',
                  padding: '9px 16px',
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  backgroundColor: transferItems.length === 0 ? '#64748b' : '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: transferItems.length === 0 ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                  boxShadow: '0 2px 4px rgba(37,99,235,0.25)'
                }}
              >
                {isSubmitting ? '처리 중...' : '💾 재고이동 저장'}
              </button>
            </div>

            {/* 아래쪽에 실제 창고 이동 완료 내역 목록 통합 표시 */}
            <div style={{
              flexShrink: 0,
              maxHeight: '180px',
              overflowY: 'auto',
              borderTop: '2px solid #334155',
              backgroundColor: '#0f172a',
              padding: '6px 10px'
            }}>
              <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#38bdf8', marginBottom: '4px', display: 'flex', justifyContent: 'space-between' }}>
                <span>📋 최근 창고 이동 내역 ({filteredHistory.length}건)</span>
              </div>
              {filteredHistory.length === 0 ? (
                <div style={{ padding: '12px', textAlign: 'center', color: '#64748b', fontSize: '0.74rem' }}>
                  이동 완료된 내역이 없습니다.
                </div>
              ) : (
                filteredHistory.slice(0, 15).map((h, hIdx) => (
                  <div key={h.id || hIdx} style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '4px 6px',
                    borderBottom: '1px solid rgba(255,255,255,0.06)',
                    fontSize: '0.74rem',
                    color: '#e2e8f0'
                  }}>
                    <span style={{ color: '#94a3b8', fontSize: '0.7rem' }}>{h.date ? h.date.slice(5) : ''}</span>
                    <span style={{ fontWeight: 700, flex: 1, margin: '0 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {h.item || h.productName}
                    </span>
                    <span style={{ color: '#38bdf8', fontWeight: 800 }}>{h.qty ?? h.quantity}개</span>
                    <span style={{ fontSize: '0.68rem', color: '#64748b', marginLeft: '6px' }}>{h.from || h.fromWarehouse}➔{h.to || h.toWarehouse}</span>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          /* 내역조회 탭 */
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* 이력 필터 */}
            <div style={{ padding: '10px 12px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b' }}>조회기간:</span>
                <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '5px 8px', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff', cursor: 'pointer' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', pointerEvents: 'none' }}>{formatMonthDay(historyStartDate)}</span>
                  <input 
                    type="date"
                    value={historyStartDate}
                    onChange={e => e.target.value && setHistoryStartDate(e.target.value)}
                    onClick={e => { try { e.currentTarget.showPicker?.(); } catch {} }}
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                  />
                </div>
                <span>~</span>
                <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '5px 8px', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff', cursor: 'pointer' }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e293b', pointerEvents: 'none' }}>{formatMonthDay(historyEndDate)}</span>
                  <input 
                    type="date"
                    value={historyEndDate}
                    onChange={e => e.target.value && setHistoryEndDate(e.target.value)}
                    onClick={e => { try { e.currentTarget.showPicker?.(); } catch {} }}
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap', flexShrink: 0 }}>출고</span>
                    <select
                      value={historyFromFilter}
                      onChange={e => setHistoryFromFilter(e.target.value)}
                      style={{ flex: 1, minWidth: 0, height: '36px', minHeight: '36px', lineHeight: '34px', padding: '0 8px', margin: 0, boxSizing: 'border-box', fontSize: '0.8rem', fontWeight: 600, border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', color: '#1e293b', whiteSpace: 'nowrap', verticalAlign: 'middle' }}
                    >
                      <option value="전체창고">전체창고</option>
                      {warehouses.map((w, idx) => <option key={idx} value={w.name}>{w.name}</option>)}
                    </select>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap', flexShrink: 0 }}>입고</span>
                    <select
                      value={historyToFilter}
                      onChange={e => setHistoryToFilter(e.target.value)}
                      style={{ flex: 1, minWidth: 0, height: '36px', minHeight: '36px', lineHeight: '34px', padding: '0 8px', margin: 0, boxSizing: 'border-box', fontSize: '0.8rem', fontWeight: 600, border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', color: '#1e293b', whiteSpace: 'nowrap', verticalAlign: 'middle' }}
                    >
                      <option value="전체창고">전체창고</option>
                      {warehouses.map((w, idx) => <option key={idx} value={w.name}>{w.name}</option>)}
                    </select>
                  </div>
                </div>
                <input 
                  type="text"
                  placeholder="품목/담당자 검색"
                  value={historySearchTerm}
                  onChange={e => setHistorySearchTerm(e.target.value)}
                  style={{ width: '100%', height: '36px', padding: '0 10px', fontSize: '0.82rem', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', color: '#1e293b', boxSizing: 'border-box' }}
                />
              </div>
            </div>

            {/* 이력 목록 */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '8px' }}>
              {filteredHistory.length === 0 ? (
                <div style={{ padding: '50px 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.86rem' }}>
                  해당 기간 내의 재고이동 이력이 없습니다.
                </div>
              ) : (
                filteredHistory.map((item, idx) => {
                  const isEditing = editingRecordId === item.id && editRecordForm;
                  const canEdit = !isAutoHistoryRecord(item);

                  if (isEditing) {
                    return (
                      <div key={item.id || idx} style={{
                        padding: '10px 12px',
                        marginBottom: '6px',
                        borderRadius: '8px',
                        border: '1.5px solid #3b82f6',
                        backgroundColor: '#eff6ff',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#1e293b' }}>{editRecordForm.item}</span>
                          <input
                            type="date"
                            value={editRecordForm.date || ''}
                            enterKeyHint="done"
                            onChange={e => setEditRecordForm(prev => ({ ...prev, date: e.target.value }))}
                            onKeyDown={e => handleInlineHistoryKeyDown(e, 'date', e.currentTarget.value)}
                            style={{ padding: '4px 6px', fontSize: '0.76rem', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff' }}
                          />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                          <select
                            value={editRecordForm.from || ''}
                            onChange={e => setEditRecordForm(prev => ({ ...prev, from: e.target.value }))}
                            onKeyDown={e => handleInlineHistoryKeyDown(e, 'from', e.currentTarget.value)}
                            style={{ width: '100%', padding: '5px 6px', fontSize: '0.76rem', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff' }}
                          >
                            {warehouses.map((w, wIdx) => <option key={wIdx} value={w.name}>{w.name}</option>)}
                          </select>
                          <select
                            value={editRecordForm.to || ''}
                            onChange={e => setEditRecordForm(prev => ({ ...prev, to: e.target.value }))}
                            onKeyDown={e => handleInlineHistoryKeyDown(e, 'to', e.currentTarget.value)}
                            style={{ width: '100%', padding: '5px 6px', fontSize: '0.76rem', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff' }}
                          >
                            {warehouses.map((w, wIdx) => <option key={wIdx} value={w.name}>{w.name}</option>)}
                          </select>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                          <input
                            type="text"
                            placeholder="비고"
                            enterKeyHint="done"
                            value={editRecordForm.memo || ''}
                            onChange={e => setEditRecordForm(prev => ({ ...prev, memo: e.target.value }))}
                            onKeyDown={e => handleInlineHistoryKeyDown(e, 'memo', e.currentTarget.value)}
                            style={{ flex: 1, padding: '5px 8px', fontSize: '0.78rem', border: '1px solid #cbd5e1', borderRadius: '4px', background: '#fff' }}
                          />
                          <input
                            type="number"
                            enterKeyHint="done"
                            value={editRecordForm.qty}
                            onChange={e => setEditRecordForm(prev => ({ ...prev, qty: Number(e.target.value) }))}
                            onKeyDown={e => handleInlineHistoryKeyDown(e, 'qty', e.currentTarget.value)}
                            style={{ width: '74px', padding: '5px 6px', fontSize: '0.84rem', fontWeight: 800, textAlign: 'right', border: '1px solid #3b82f6', borderRadius: '4px', background: '#fff', color: '#2563eb' }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                          <span style={{ padding: '2px 6px', background: '#dbeafe', color: '#1d4ed8', borderRadius: '4px', fontSize: '0.68rem', fontWeight: 700 }}>
                            Enter 즉시 저장 (Esc 취소)
                          </span>
                          <button
                            type="button"
                            onClick={() => { setEditingRecordId(null); setEditRecordForm(null); }}
                            style={{ padding: '4px 10px', background: '#e2e8f0', color: '#475569', border: 'none', borderRadius: '4px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
                          >
                            취소
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={item.id || idx}
                      style={{
                        padding: '9px 12px',
                        marginBottom: '6px',
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        backgroundColor: '#ffffff',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#1e293b', flex: 1, minWidth: 0 }}>{item.item}</span>
                        <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#2563eb', whiteSpace: 'nowrap' }}>{item.qty}개</span>
                        {canEdit && (
                          <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={() => { setEditingRecordId(item.id); setEditRecordForm({ ...item }); }}
                              style={{ padding: '3px 6px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '4px', color: '#2563eb', fontSize: '0.7rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}
                            >
                              <Edit2 size={11} /> 수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteInlineHistory(item)}
                              style={{ padding: '3px 6px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '4px', color: '#ef4444', fontSize: '0.7rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}
                            >
                              <Trash2 size={11} /> 삭제
                            </button>
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem', color: '#64748b' }}>
                        <span>{item.date} {item.processedAt ? `· ${item.processedAt}` : ''}</span>
                        <span>담당: {item.operator || '관리자'}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', fontSize: '0.78rem', fontWeight: 600, color: '#059669', background: '#f0fdf4', padding: '3px 8px', borderRadius: '4px' }}>
                        <span style={{ whiteSpace: 'nowrap' }}>출고: {item.from}</span>
                        <span style={{ flexShrink: 0 }}>➔</span>
                        <span style={{ whiteSpace: 'nowrap' }}>입고: {item.to}</span>
                        {item.memo && <span style={{ marginLeft: 'auto', fontSize: '0.7rem', color: '#64748b', fontWeight: 600 }}>{item.memo}</span>}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* 영수증 모달 */}
      {isReceiptModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.6)',
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '380px',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}>
            {/* 영수증 상단 헤더 */}
            <div style={{
              padding: '12px 16px',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <span style={{ fontSize: '0.92rem', fontWeight: 800 }}>🧾 재고이동 영수증</span>
              <button 
                type="button"
                onClick={() => setIsReceiptModalOpen(false)}
                style={{ background: 'none', border: 'none', color: '#ffffff', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* 영수증 내용 (프린트 타겟) */}
            <div id="receipt-print-area" style={{ padding: '16px', backgroundColor: '#ffffff', color: '#0f172a' }}>
              <div style={{ textAlign: 'center', marginBottom: '12px', borderBottom: '2px dashed #000000', paddingBottom: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 900 }}>재고이동 전표</h3>
                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '4px' }}>
                  일자: {transferDate}
                </div>
              </div>

              <div style={{ fontSize: '0.82rem', marginBottom: '12px', lineHeight: '1.5' }}>
                <div><strong>출고창고:</strong> {fromWarehouse}</div>
                <div><strong>입고창고:</strong> {toWarehouse}</div>
                <div><strong>담당자:</strong> {currentUser?.name || '관리자'}</div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', marginBottom: '12px' }}>
                <thead>
                  <tr style={{ borderTop: '1px solid #000', borderBottom: '1px solid #000' }}>
                    <th style={{ textAlign: 'left', padding: '4px 0' }}>품목명</th>
                    <th style={{ textAlign: 'right', padding: '4px 0' }}>수량</th>
                    {printBoxQty && <th style={{ textAlign: 'right', padding: '4px 0' }}>박스</th>}
                  </tr>
                </thead>
                <tbody>
                  {transferItems.filter(i => i.checked).map((it, idx) => {
                    const boxCount = it.boxPerUnits > 0 ? (it.qty / it.boxPerUnits).toFixed(1) : '-';
                    return (
                      <tr key={idx} style={{ borderBottom: '1px dotted #cbd5e1' }}>
                        <td style={{ padding: '4px 0', fontWeight: 600 }}>{it.name}</td>
                        <td style={{ textAlign: 'right', padding: '4px 0', fontWeight: 700 }}>{it.qty}</td>
                        {printBoxQty && <td style={{ textAlign: 'right', padding: '4px 0' }}>{boxCount}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div style={{ borderTop: '2px dashed #000', paddingTop: '8px', fontSize: '0.86rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                  <strong>선택 건수:</strong>
                  <strong>{transferItems.filter(i => i.checked).length} 건</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.94rem' }}>
                  <strong>총 수량:</strong>
                  <strong style={{ color: '#2563eb' }}>
                    {transferItems.filter(i => i.checked).reduce((s, it) => s + Number(it.qty || 0), 0).toFixed(1)}
                  </strong>
                </div>
              </div>
            </div>

            {/* 영수증 하단 버튼 */}
            <div style={{ padding: '12px 16px', backgroundColor: '#f8fafc', borderTop: '1px solid #e2e8f0', display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  window.print();
                }}
                style={{
                  flex: 1,
                  padding: '9px 0',
                  fontSize: '0.86rem',
                  fontWeight: 800,
                  backgroundColor: '#2563eb',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <Printer size={16} /> 인쇄하기
              </button>
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(false)}
                style={{
                  padding: '9px 14px',
                  fontSize: '0.86rem',
                  fontWeight: 700,
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  cursor: 'pointer'
                }}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialogModal {...confirmDialogProps} />
    </WindowModal>
  );
};

export default InventoryTransfer;
