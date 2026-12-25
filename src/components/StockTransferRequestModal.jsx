import React, { useState, useMemo, useEffect } from 'react';
import { ArrowLeftRight, Truck, PackageCheck, Plus, Trash2, CheckCircle2, XCircle, Search } from 'lucide-react';
import WindowModal from './WindowModal';
import { matchesInitialSound } from '../utils/koreanUtils';
import { getMainWarehouseName, resolveUserOwnWarehouse } from '../utils/orderWarehouseUtils';
import {
  STOCK_TRANSFER_REQUEST_TYPES,
  REQUEST_STATUS,
  REQUEST_STATUS_LABELS,
  isLogisticsManager
} from '../utils/logisticsReturnUtils';

const fmtDateTime = (iso) => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const getTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const StockTransferRequestModal = ({
  onClose,
  initialMode = 'loading',
  currentUser,
  staffList = [],
  warehouses = [],
  vehicles = [],
  products = [],
  requests = [],
  onCreateRequest,
  onApproveRequest,
  onRejectRequest,
  zIndex
}) => {
  const isAdmin = isLogisticsManager(currentUser);
  const mainWH = useMemo(() => getMainWarehouseName(warehouses), [warehouses]);
  const myVehicle = useMemo(
    () => resolveUserOwnWarehouse({ currentUser, staffList, warehouses, vehicles }),
    [currentUser, staffList, warehouses, vehicles]
  );

  const warehouseNames = useMemo(() => {
    const set = new Set();
    if (mainWH) set.add(mainWH);
    (warehouses || []).forEach((w) => {
      const n = typeof w === 'string' ? w : w?.name;
      if (n && String(n).trim()) set.add(String(n).trim());
    });
    (vehicles || []).forEach((v) => {
      const label = v?.driver || v?.manager || v?.name;
      if (label) set.add(`[차량] ${String(label).trim()}`);
    });
    return Array.from(set);
  }, [warehouses, vehicles, mainWH]);

  const firstVehicleWh = useMemo(
    () => warehouseNames.find((n) => n.startsWith('[차량]')) || (myVehicle !== mainWH ? myVehicle : (warehouseNames[1] || mainWH)),
    [warehouseNames, myVehicle, mainWH]
  );

  const [activeTab, setActiveTab] = useState('create');
  const [requestType, setRequestType] = useState(
    initialMode === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
      ? STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
      : STOCK_TRANSFER_REQUEST_TYPES.LOADING
  );
  const [reqDate, setReqDate] = useState(getTodayStr);
  const [fromWh, setFromWh] = useState(() =>
    initialMode === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING ? (myVehicle || firstVehicleWh) : mainWH
  );
  const [toWh, setToWh] = useState(() =>
    initialMode === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING ? mainWH : (myVehicle !== mainWH ? myVehicle : firstVehicleWh)
  );
  const [memo, setMemo] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [showProdList, setShowProdList] = useState(false);
  const [items, setItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    const nextType = initialMode === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
      ? STOCK_TRANSFER_REQUEST_TYPES.UNLOADING
      : STOCK_TRANSFER_REQUEST_TYPES.LOADING;
    setRequestType(nextType);
    if (nextType === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING) {
      setFromWh(myVehicle !== mainWH ? myVehicle : firstVehicleWh);
      setToWh(mainWH);
    } else {
      setFromWh(mainWH);
      setToWh(myVehicle !== mainWH ? myVehicle : firstVehicleWh);
    }
  }, [initialMode, mainWH, myVehicle, firstVehicleWh]);

  const switchRequestType = (nextType) => {
    setRequestType(nextType);
    if (nextType === STOCK_TRANSFER_REQUEST_TYPES.UNLOADING) {
      setFromWh(myVehicle !== mainWH ? myVehicle : firstVehicleWh);
      setToWh(mainWH);
    } else {
      setFromWh(mainWH);
      setToWh(myVehicle !== mainWH ? myVehicle : firstVehicleWh);
    }
  };

  const productSuggestions = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return (products || []).slice(0, 20);
    return (products || [])
      .filter((p) => {
        if (!p?.name) return false;
        return (
          p.name.toLowerCase().includes(q) ||
          matchesInitialSound(p.name, q) ||
          (p.abbreviation && (p.abbreviation.toLowerCase().includes(q) || matchesInitialSound(p.abbreviation, q)))
        );
      })
      .slice(0, 20);
  }, [products, itemSearch]);

  const addProductItem = (prod) => {
    if (!prod?.name) return;
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.name === prod.name);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: (Number(it.qty) || 0) + 1 } : it));
      }
      return [...prev, { productId: prod.id ?? null, name: prod.name, spec: prod.spec || '', qty: 1 }];
    });
    setItemSearch('');
    setShowProdList(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    if (!fromWh || !toWh || fromWh === toWh) {
      setFeedback({ type: 'error', text: '출발 위치와 도착 위치를 서로 다르게 선택해주세요.' });
      return;
    }
    if (items.length === 0 || items.every((it) => (Number(it.qty) || 0) <= 0)) {
      setFeedback({ type: 'error', text: '요청할 품목을 1개 이상 추가하세요.' });
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onCreateRequest?.({ requestType, date: reqDate, fromWarehouse: fromWh, toWarehouse: toWh, items, memo });
      if (ok !== false) {
        setItems([]);
        setMemo('');
        setFeedback({ type: 'success', text: `${requestType === 'unloading' ? '하차' : '상차'} 요청서가 '요청 대기'로 등록되었습니다.` });
        setActiveTab('list');
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || '등록 중 오류 발생' });
    } finally {
      setSubmitting(false);
    }
  };

  const visibleRequests = useMemo(() => {
    const myName = String(currentUser?.name || '').trim();
    const myId = String(currentUser?.userId || currentUser?.authUid || currentUser?.id || '').trim();
    return (Array.isArray(requests) ? requests : [])
      .filter((r) => {
        if (!r) return false;
        if (!isAdmin) {
          const sameName = myName && String(r.requester || '').trim() === myName;
          const sameId = myId && String(r.requesterId || '').trim() === myId;
          if (!sameName && !sameId) return false;
        }
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [requests, isAdmin, currentUser, statusFilter]);

  const modalTitle = requestType === 'unloading' ? '하차 요청서' : '상차 요청서';

  return (
    <WindowModal title={modalTitle} onClose={onClose} width="100%" zIndex={zIndex}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '10px', gap: '8px', boxSizing: 'border-box', overflow: 'hidden', background: '#fff' }}>
        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            style={{
              flex: 1, padding: '8px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '0.84rem',
              background: activeTab === 'create' ? '#2563eb' : '#f1f5f9',
              color: activeTab === 'create' ? '#fff' : '#475569'
            }}
          >
            요청서 작성
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            style={{
              flex: 1, padding: '8px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '0.84rem',
              background: activeTab === 'list' ? '#2563eb' : '#f1f5f9',
              color: activeTab === 'list' ? '#fff' : '#475569'
            }}
          >
            {isAdmin ? '요청 내역 / 승인' : '내 요청 현황'}
          </button>
        </div>

        {feedback && (
          <div style={{
            padding: '7px 10px', borderRadius: '7px', fontSize: '0.8rem', fontWeight: 600, flexShrink: 0,
            background: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4',
            border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}`,
            color: feedback.type === 'error' ? '#b91c1c' : '#15803d'
          }}>
            {feedback.text}
          </div>
        )}

        {activeTab === 'create' ? (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={() => switchRequestType(STOCK_TRANSFER_REQUEST_TYPES.LOADING)}
                style={{
                  flex: 1, padding: '7px', borderRadius: '7px', fontWeight: 800, fontSize: '0.82rem',
                  border: `1px solid ${requestType === 'loading' ? '#2563eb' : '#cbd5e1'}`,
                  background: requestType === 'loading' ? '#eff6ff' : '#fff',
                  color: requestType === 'loading' ? '#1d4ed8' : '#475569'
                }}
              >
                <Truck size={13} style={{ verticalAlign: '-2px', marginRight: '3px' }} /> 상차 요청
              </button>
              <button
                type="button"
                onClick={() => switchRequestType(STOCK_TRANSFER_REQUEST_TYPES.UNLOADING)}
                style={{
                  flex: 1, padding: '7px', borderRadius: '7px', fontWeight: 800, fontSize: '0.82rem',
                  border: `1px solid ${requestType === 'unloading' ? '#d97706' : '#cbd5e1'}`,
                  background: requestType === 'unloading' ? '#fffbeb' : '#fff',
                  color: requestType === 'unloading' ? '#b45309' : '#475569'
                }}
              >
                <PackageCheck size={13} style={{ verticalAlign: '-2px', marginRight: '3px' }} /> 하차 요청
              </button>
            </div>

            <input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} style={{ height: '36px', padding: '0 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.86rem' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <select value={fromWh} onChange={(e) => setFromWh(e.target.value)} style={{ flex: 1, height: '36px', padding: '0 6px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                {warehouseNames.map((w) => <option key={`mf-${w}`} value={w}>{w}</option>)}
              </select>
              <ArrowLeftRight size={15} color="#64748b" />
              <select value={toWh} onChange={(e) => setToWh(e.target.value)} style={{ flex: 1, height: '36px', padding: '0 6px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }}>
                {warehouseNames.map((w) => <option key={`mt-${w}`} value={w}>{w}</option>)}
              </select>
            </div>

            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                value={itemSearch}
                placeholder="품목명/초성 검색"
                onChange={(e) => { setItemSearch(e.target.value); setShowProdList(true); }}
                onFocus={() => setShowProdList(true)}
                onBlur={() => setTimeout(() => setShowProdList(false), 160)}
                style={{ width: '100%', height: '36px', padding: '0 10px 0 30px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.86rem', boxSizing: 'border-box' }}
              />
              {showProdList && productSuggestions.length > 0 && (
                <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50, background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', maxHeight: '200px', overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.14)' }}>
                  {productSuggestions.map((p) => (
                    <div key={p.id || p.name} onMouseDown={() => addProductItem(p)} style={{ padding: '8px 10px', borderBottom: '1px solid #f1f5f9', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between' }}>
                      <strong style={{ color: '#0f172a' }}>{p.name}</strong>
                      <span style={{ color: '#64748b', fontSize: '0.76rem' }}>{p.spec || ''}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ flex: 1, minHeight: '110px', border: '1px solid #e2e8f0', borderRadius: '8px', overflowY: 'auto' }}>
              {items.length === 0 ? (
                <div style={{ padding: '28px 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>품목을 검색해 추가하세요.</div>
              ) : items.map((it, idx) => (
                <div key={`${it.name}-${idx}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderBottom: '1px solid #f1f5f9', gap: '8px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.84rem', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.name}</div>
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={it.qty}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.max(0, Number(e.target.value) || 0) } : r)))}
                    style={{ width: '64px', height: '28px', textAlign: 'right', padding: '0 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontWeight: 700 }}
                  />
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} style={{ background: 'none', border: 'none', color: '#ef4444' }}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="비고/메모 (선택)" style={{ height: '36px', padding: '0 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />

            <button
              type="submit"
              disabled={submitting}
              style={{
                height: '40px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '0.9rem', color: '#fff',
                background: requestType === 'unloading' ? '#d97706' : '#2563eb'
              }}
            >
              <Plus size={15} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              {submitting ? '등록 중...' : '요청서 제출 (승인 전 재고 미반영)'}
            </button>
          </form>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 }}>
            <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
              {[{ k: 'all', l: '전체' }, { k: 'pending', l: '대기' }, { k: 'completed', l: '완료' }, { k: 'rejected', l: '반려' }].map((f) => (
                <button
                  key={f.k}
                  type="button"
                  onClick={() => setStatusFilter(f.k)}
                  style={{
                    flex: 1, padding: '6px 0', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 700,
                    border: `1px solid ${statusFilter === f.k ? '#2563eb' : '#cbd5e1'}`,
                    background: statusFilter === f.k ? '#eff6ff' : '#fff',
                    color: statusFilter === f.k ? '#1d4ed8' : '#475569'
                  }}
                >
                  {f.l}
                </button>
              ))}
            </div>
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {visibleRequests.length === 0 ? (
                <div style={{ padding: '40px 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.84rem' }}>요청 내역이 없습니다.</div>
              ) : visibleRequests.map((req) => {
                const isPending = req.status === REQUEST_STATUS.PENDING;
                return (
                  <div key={req.id} style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', background: isPending ? '#fffbeb' : '#f8fafc' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <strong style={{ fontSize: '0.84rem', color: '#0f172a' }}>
                        [{req.requestType === 'unloading' ? '하차' : '상차'}] {req.fromWarehouse} → {req.toWarehouse}
                      </strong>
                      <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 6px', borderRadius: '999px', background: isPending ? '#fef3c7' : req.status === 'completed' ? '#dcfce7' : '#fee2e2', color: isPending ? '#b45309' : req.status === 'completed' ? '#15803d' : '#b91c1c' }}>
                        {REQUEST_STATUS_LABELS[req.status] || req.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '3px' }}>
                      {req.date} · 작성: {req.requester} ({fmtDateTime(req.createdAt)})
                      {req.approver && ` · 처리: ${req.approver}`}
                    </div>
                    <div style={{ marginTop: '6px', display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                      {(req.items || []).map((it, i) => (
                        <span key={i} style={{ fontSize: '0.76rem', padding: '2px 6px', background: '#fff', border: '1px solid #cbd5e1', borderRadius: '4px' }}>
                          {it.name} <strong>{it.qty}</strong>
                        </span>
                      ))}
                    </div>
                    {isAdmin && isPending && (
                      <div style={{ marginTop: '8px', display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        {rejectingId === req.id ? (
                          <>
                            <input type="text" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="반려 사유" style={{ flex: 1, height: '30px', padding: '0 6px', border: '1px solid #fca5a5', borderRadius: '5px', fontSize: '0.78rem' }} />
                            <button type="button" onClick={async () => { await onRejectRequest?.(req, rejectReason); setRejectingId(null); setRejectReason(''); }} style={{ height: '30px', padding: '0 8px', borderRadius: '5px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '0.76rem', fontWeight: 700 }}>확인</button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => setRejectingId(req.id)} style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid #fca5a5', background: '#fff', color: '#dc2626', fontSize: '0.78rem', fontWeight: 700 }}>
                              <XCircle size={13} style={{ verticalAlign: '-2px' }} /> 반려
                            </button>
                            <button type="button" onClick={() => onApproveRequest?.(req)} style={{ height: '32px', padding: '0 12px', borderRadius: '6px', border: 'none', background: '#16a34a', color: '#fff', fontSize: '0.78rem', fontWeight: 800 }}>
                              <CheckCircle2 size={13} style={{ verticalAlign: '-2px' }} /> 승인/확정
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </WindowModal>
  );
};

export default StockTransferRequestModal;
