import React, { useState, useMemo, useEffect } from 'react';
import { RotateCcw, FileCheck2, Search, Plus, Trash2, CheckCircle2, XCircle, ShieldAlert } from 'lucide-react';
import WindowModal from './WindowModal';
import { matchesInitialSound } from '../utils/koreanUtils';
import { getMainWarehouseName, resolveUserOwnWarehouse } from '../utils/orderWarehouseUtils';
import {
  RETURN_REASONS,
  RETURN_RESTOCK_VIRTUAL_WAREHOUSE,
  REQUEST_STATUS,
  RETURN_STATUS_LABELS,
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

const SELECT_CHEVRON_BG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`;
const SELECT_STYLE = {
  appearance: 'none',
  WebkitAppearance: 'none',
  MozAppearance: 'none',
  display: 'block',
  flex: 1,
  minWidth: 0,
  height: '36px',
  lineHeight: '34px',
  padding: '0 26px 0 10px',
  borderRadius: '7px',
  border: '1px solid #cbd5e1',
  fontSize: '0.82rem',
  fontWeight: 600,
  fontFamily: 'inherit',
  backgroundColor: '#ffffff',
  color: '#0f172a',
  boxSizing: 'border-box',
  verticalAlign: 'middle',
  backgroundImage: SELECT_CHEVRON_BG,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 8px center',
  backgroundSize: '12px 12px'
};
const SELECT_COMPACT_STYLE = {
  ...SELECT_STYLE,
  flex: '0 0 auto',
  height: '28px',
  lineHeight: '26px',
  padding: '0 22px 0 7px',
  fontSize: '0.75rem',
  backgroundPosition: 'right 5px center',
  backgroundSize: '10px 10px',
  borderRadius: '5px'
};

const ReturnManagementModal = ({
  onClose,
  initialMode = 'request',
  currentUser,
  staffList = [],
  partners = [],
  products = [],
  warehouses = [],
  vehicles = [],
  salesInvoices = [],
  salesOrders = [],
  returnRequests = [],
  onCreateReturnRequest,
  onIssueReturnInvoice,
  onRejectReturnRequest,
  zIndex
}) => {
  const isAdmin = isLogisticsManager(currentUser);
  const mainWH = useMemo(() => getMainWarehouseName(warehouses), [warehouses]);
  const myVehicle = useMemo(
    () => resolveUserOwnWarehouse({ currentUser, staffList, warehouses, vehicles }),
    [currentUser, staffList, warehouses, vehicles]
  );

  const restockWarehouseOptions = useMemo(() => {
    const set = new Set([mainWH, RETURN_RESTOCK_VIRTUAL_WAREHOUSE]);
    if (myVehicle) set.add(myVehicle);
    (warehouses || []).forEach((w) => {
      const n = typeof w === 'string' ? w : w?.name;
      if (n && String(n).trim()) set.add(String(n).trim());
    });
    return Array.from(set).filter(Boolean);
  }, [warehouses, mainWH, myVehicle]);

  const [mode, setMode] = useState(initialMode === 'invoice' ? 'invoice' : 'request');
  const [reqDate, setReqDate] = useState(getTodayStr);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [selectedPartner, setSelectedPartner] = useState('');
  const [showPartnerList, setShowPartnerList] = useState(false);
  const [originalInvoiceId, setOriginalInvoiceId] = useState('');
  const [originalOrderId, setOriginalOrderId] = useState('');
  const [reason, setReason] = useState(RETURN_REASONS[0]);
  const [restockWh, setRestockWh] = useState(RETURN_RESTOCK_VIRTUAL_WAREHOUSE);
  const [memo, setMemo] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [showProdList, setShowProdList] = useState(false);
  const [items, setItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    setMode(initialMode === 'invoice' ? 'invoice' : 'request');
  }, [initialMode]);

  const partnerSuggestions = useMemo(() => {
    const q = partnerQuery.trim().toLowerCase();
    const list = (partners || []).filter((p) => p && p.name && !p.isDeleted);
    if (!q) return list.slice(0, 15);
    return list.filter((p) => p.name.toLowerCase().includes(q) || matchesInitialSound(p.name, q)).slice(0, 15);
  }, [partners, partnerQuery]);

  const productSuggestions = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return (products || []).slice(0, 15);
    return (products || []).filter((p) => p?.name && (p.name.toLowerCase().includes(q) || matchesInitialSound(p.name, q))).slice(0, 15);
  }, [products, itemSearch]);

  const addProductItem = (prod) => {
    if (!prod?.name) return;
    setItems((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        productId: prod.id ?? null,
        name: prod.name,
        spec: prod.spec || '',
        qty: 1,
        price: Number(prod.salesPriceSingle || prod.salesPrice || prod.price || 0),
        taxType: prod.taxType || '과세',
        condition: reason === '파손' ? 'defective' : 'normal'
      }
    ]);
    setItemSearch('');
    setShowProdList(false);
  };

  const pendingReturnRequests = useMemo(
    () => (Array.isArray(returnRequests) ? returnRequests : []).filter((r) => r?.status === REQUEST_STATUS.PENDING),
    [returnRequests]
  );

  const visibleOwnRequests = useMemo(() => {
    const myName = String(currentUser?.name || '').trim();
    return (Array.isArray(returnRequests) ? returnRequests : [])
      .filter((r) => r && (isAdmin || String(r.requester || '').trim() === myName))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }, [returnRequests, isAdmin, currentUser?.name]);

  const issuedReturnInvoices = useMemo(
    () => (Array.isArray(salesInvoices) ? salesInvoices : []).filter((inv) => inv && (inv.type === 'return' || inv.isReturn === true)),
    [salesInvoices]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback(null);
    const partnerName = (selectedPartner || partnerQuery).trim();
    if (!partnerName) {
      setFeedback({ type: 'error', text: '거래처를 선택해주세요.' });
      return;
    }
    if (items.length === 0) {
      setFeedback({ type: 'error', text: '반품 품목을 추가해주세요.' });
      return;
    }
    setSubmitting(true);
    try {
      const ok = await onCreateReturnRequest?.({
        date: reqDate,
        partner: partnerName,
        originalInvoiceId: originalInvoiceId || null,
        originalOrderId: originalOrderId || null,
        reason,
        restockWarehouse: restockWh,
        items,
        memo
      });
      if (ok !== false) {
        setItems([]);
        setMemo('');
        setFeedback({ type: 'success', text: "반품 요청서가 '검수 대기'로 등록되었습니다." });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err?.message || '등록 중 오류 발생' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WindowModal title={mode === 'invoice' ? '반품 전표' : '반품 요청서'} onClose={onClose} width="100%" zIndex={zIndex}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '10px', gap: '8px', boxSizing: 'border-box', overflow: 'hidden', background: '#fff' }}>
        <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
          <button type="button" onClick={() => setMode('request')} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', whiteSpace: 'nowrap', background: mode === 'request' ? '#dc2626' : '#f1f5f9', color: mode === 'request' ? '#fff' : '#475569' }}>
            <RotateCcw size={13} /> 반품 요청서
          </button>
          <button type="button" onClick={() => setMode('invoice')} style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', whiteSpace: 'nowrap', background: mode === 'invoice' ? '#0f172a' : '#f1f5f9', color: mode === 'invoice' ? '#fff' : '#475569' }}>
            <FileCheck2 size={13} /> 반품 전표 ({pendingReturnRequests.length})
          </button>
        </div>

        {feedback && (
          <div style={{ padding: '7px 10px', borderRadius: '7px', fontSize: '0.8rem', fontWeight: 600, background: feedback.type === 'error' ? '#fef2f2' : '#f0fdf4', color: feedback.type === 'error' ? '#b91c1c' : '#15803d', border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bbf7d0'}` }}>
            {feedback.text}
          </div>
        )}

        {mode === 'invoice' ? (
          !isAdmin ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', color: '#b91c1c', padding: '20px', textAlign: 'center' }}>
              <ShieldAlert size={36} />
              <div style={{ fontWeight: 800 }}>반품 전표는 관리자 전용입니다.</div>
              <div style={{ fontSize: '0.82rem', color: '#64748b' }}>반품 요청서 탭에서 요청서를 작성해주세요.</div>
            </div>
          ) : (
            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155' }}>검수 대기 ({pendingReturnRequests.length}건)</div>
              {pendingReturnRequests.length === 0 ? (
                <div style={{ padding: '24px 0', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>검수 대기 중인 요청이 없습니다.</div>
              ) : pendingReturnRequests.map((req) => (
                <div key={req.id} style={{ border: '1px solid #fca5a5', borderRadius: '8px', padding: '10px', background: '#fffbeb' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '0.86rem' }}>{req.partner}</strong>
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#b91c1c', background: '#fee2e2', padding: '1px 6px', borderRadius: '4px' }}>{req.reason}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '2px' }}>{req.date} · 작성: {req.requester} · 입고: {req.restockWarehouse}</div>
                  <div style={{ marginTop: '5px', display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '0.78rem' }}>
                    {(req.items || []).map((it, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>{it.name} x {it.qty}</span>
                        <span style={{ color: it.condition === 'defective' ? '#b91c1c' : '#15803d', fontWeight: 700 }}>{it.condition === 'defective' ? '불량(격리)' : '정상(입고+)'}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: '8px', display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                    {rejectingId === req.id ? (
                      <>
                        <input type="text" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="반려 사유" style={{ flex: 1, height: '30px', padding: '0 6px', borderRadius: '5px', border: '1px solid #fca5a5', fontSize: '0.78rem' }} />
                        <button type="button" onClick={async () => { await onRejectReturnRequest?.(req, rejectReason); setRejectingId(null); setRejectReason(''); }} style={{ height: '30px', padding: '0 8px', borderRadius: '5px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '0.76rem', fontWeight: 700 }}>확인</button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => setRejectingId(req.id)} style={{ height: '32px', padding: '0 10px', borderRadius: '6px', border: '1px solid #fca5a5', background: '#fff', color: '#dc2626', fontSize: '0.78rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', whiteSpace: 'nowrap', flexShrink: 0 }}>
                          <XCircle size={13} /> 반려
                        </button>
                        <button type="button" onClick={() => onIssueReturnInvoice?.(req, { restockWarehouse: req.restockWarehouse, inspectedItems: req.items })} style={{ height: '32px', padding: '0 12px', borderRadius: '6px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '0.78rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', whiteSpace: 'nowrap', flexShrink: 0 }}>
                          <CheckCircle2 size={13} /> 반품 전표 발행
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}

              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155', marginTop: '6px' }}>발행 완료 반품 전표 ({issuedReturnInvoices.length}건)</div>
              {issuedReturnInvoices.map((inv) => (
                <div key={inv.id} style={{ border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px', background: '#f8fafc', fontSize: '0.78rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>{inv.partner} ({inv.returnReason})</strong>
                    <strong style={{ color: '#dc2626' }}>-{Math.abs(Number(inv.returnTotalAmount ?? inv.totalAmount ?? 0)).toLocaleString()}원</strong>
                  </div>
                  <div style={{ color: '#64748b', fontSize: '0.72rem' }}>{inv.date} · 정상 {inv.normalQty ?? 0} / 불량 {inv.defectiveQty ?? 0} · 승인: {inv.approver || '-'}</div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
              <input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} style={{ height: '36px', padding: '0 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }} />
              <div style={{ position: 'relative' }}>
                <input type="text" value={partnerQuery} placeholder="거래처 검색" onChange={(e) => { setPartnerQuery(e.target.value); setSelectedPartner(e.target.value); setShowPartnerList(true); }} onFocus={() => setShowPartnerList(true)} onBlur={() => setTimeout(() => setShowPartnerList(false), 160)} style={{ width: '100%', height: '36px', padding: '0 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
                {showPartnerList && partnerSuggestions.length > 0 && (
                  <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50, background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', maxHeight: '160px', overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.14)' }}>
                    {partnerSuggestions.map((p) => (
                      <div key={p.id || p.name} onMouseDown={() => { setPartnerQuery(p.name); setSelectedPartner(p.name); setShowPartnerList(false); }} style={{ padding: '8px 10px', borderBottom: '1px solid #f1f5f9', fontSize: '0.84rem' }}>{p.name}</div>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...SELECT_STYLE, fontWeight: 700 }}>
                  {RETURN_REASONS.map((r) => <option key={r} value={r}>사유: {r}</option>)}
                </select>
                <select value={restockWh} onChange={(e) => setRestockWh(e.target.value)} style={SELECT_STYLE}>
                  {restockWarehouseOptions.map((w) => <option key={w} value={w}>{w}</option>)}
                </select>
              </div>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input type="text" value={itemSearch} placeholder="반품 품목 검색" onChange={(e) => { setItemSearch(e.target.value); setShowProdList(true); }} onFocus={() => setShowProdList(true)} onBlur={() => setTimeout(() => setShowProdList(false), 160)} style={{ width: '100%', height: '36px', padding: '0 10px 0 30px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }} />
                {showProdList && productSuggestions.length > 0 && (
                  <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 50, background: '#fff', border: '1px solid #cbd5e1', borderRadius: '8px', maxHeight: '160px', overflowY: 'auto', boxShadow: '0 8px 20px rgba(0,0,0,0.14)' }}>
                    {productSuggestions.map((p) => (
                      <div key={p.id || p.name} onMouseDown={() => addProductItem(p)} style={{ padding: '8px 10px', borderBottom: '1px solid #f1f5f9', fontSize: '0.84rem', display: 'flex', justifyContent: 'space-between' }}>
                        <strong>{p.name}</strong>
                        <span style={{ color: '#64748b', fontSize: '0.76rem' }}>{Number(p.salesPrice || 0).toLocaleString()}원</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {items.map((it, idx) => (
                <div key={it.id} style={{ display: 'flex', alignItems: 'center', gap: '5px', padding: '6px 8px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                  <input type="number" min="1" value={it.qty} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, qty: Math.max(0, Number(e.target.value) || 0) } : r)))} style={{ width: '50px', height: '28px', textAlign: 'right', padding: '0 4px', borderRadius: '4px', border: '1px solid #cbd5e1' }} />
                  <select value={it.condition} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, condition: e.target.value } : r)))} style={{ ...SELECT_COMPACT_STYLE, fontWeight: 700, border: `1px solid ${it.condition === 'defective' ? '#fca5a5' : '#86efac'}`, backgroundColor: it.condition === 'defective' ? '#fef2f2' : '#f0fdf4', color: it.condition === 'defective' ? '#b91c1c' : '#15803d' }}>
                    <option value="normal">정상</option>
                    <option value="defective">불량</option>
                  </select>
                  <button type="button" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))} style={{ background: 'none', border: 'none', color: '#ef4444' }}><Trash2 size={14} /></button>
                </div>
              ))}
              <input type="text" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (선택)" style={{ height: '34px', padding: '0 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '0.82rem' }} />
              <button type="submit" disabled={submitting} style={{ height: '40px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px', whiteSpace: 'nowrap', flexShrink: 0 }}>
                <Plus size={14} /> {submitting ? '등록 중...' : '반품 요청서 제출 (검수 대기)'}
              </button>
            </form>

            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155', marginTop: '4px' }}>요청 현황 ({visibleOwnRequests.length})</div>
            {visibleOwnRequests.map((r) => (
              <div key={r.id} style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid #e2e8f0', background: '#f8fafc', fontSize: '0.78rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{r.partner}</strong> · {r.reason} · {Number(r.totalAmount || 0).toLocaleString()}원
                  <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{r.date} · {r.requester} ({fmtDateTime(r.createdAt)})</div>
                </div>
                <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '2px 6px', borderRadius: '999px', background: r.status === 'completed' ? '#dcfce7' : r.status === 'rejected' ? '#fee2e2' : '#fef3c7', color: r.status === 'completed' ? '#15803d' : r.status === 'rejected' ? '#b91c1c' : '#b45309' }}>
                  {RETURN_STATUS_LABELS[r.status] || r.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </WindowModal>
  );
};

export default ReturnManagementModal;
