import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BookOpen, Printer, Download, Search, Wallet, CreditCard, Landmark, FileText, X } from 'lucide-react';
import WindowModal from './WindowModal';
import { exportToExcel } from '../utils/excelUtils';
import { matchesInitialSound } from '../utils/koreanUtils';
import { addDays, DateInputWithArrows, DateRangeWithArrows } from '../utils/dateNavigationUtils';
import {
  SALES_BREAKDOWN_TABS,
  buildSalesInvoiceBreakdown
} from '../utils/salesInvoiceBreakdownUtils';
import './PurchaseInvoice.css';
import './SalesManagementCommon.css';

const SalesInvoiceList = ({ onClose, salesInvoices = [], partners = [], warehouses = [], categories = [], onOpenInvoice, zIndex, staffList = [], initialDate, products }) => {
  const [colWidths, setColWidths] = useState({
    date: 110,
    partner: 150,
    creator: 90,
    item: 220,
    qty: 80,
    totalSales: 120,
    received: 120,
    discount: 100,
    balance: 120
  });

  const resizingCol = useRef(null);
  const resizeStartX = useRef(0);
  const resizeStartW = useRef(0);
  const MIN_COL_W = 50;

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
      resizingCol.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [colWidths]);

  const formatDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  
  const getPresetDates = (preset) => {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth() + 1;
    
    const formatDateStr = (date) => {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };

    let start = "";
    let end = formatDateStr(today);

    switch (preset) {
      case '오늘':
        start = formatDateStr(today);
        end = formatDateStr(today);
        break;
      case '1년':
        start = `${y}-01-01`;
        end = `${y}-12-31`;
        break;
      case '상반기':
        start = `${y}-01-01`;
        end = `${y}-06-30`;
        break;
      case '하반기':
        start = `${y}-07-01`;
        end = `${y}-12-31`;
        break;
      case '한달':
        start = `${y}-${String(m).padStart(2, '0')}-01`;
        break;
      case '1주일':
        const day = today.getDay();
        const sun = new Date(today);
        sun.setDate(today.getDate() - day);
        start = formatDateStr(sun);
        break;
      default:
        start = `${y}-${String(m).padStart(2, '0')}-01`;
    }
    return { start, end };
  };

  const [filter, setFilter] = useState(initialDate ? '' : '1주일');
  const [breakdownMode, setBreakdownMode] = useState('staff_warehouse');
  const [startDate, setStartDate] = useState(() => initialDate || getPresetDates('1주일').start);
  const [endDate, setEndDate] = useState(() => initialDate || getPresetDates('1주일').end);
  const [selectedStaff, setSelectedStaff] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    if (initialDate) {
      setStartDate(initialDate);
      setEndDate(initialDate);
      setFilter('');
    }
  }, [initialDate]);

  const filterOptions = ['오늘', '1주일', '한달', '상반기', '하반기', '1년'];

  // Collect unique creators from invoices and staff list for filter dropdown
  const uniqueCreators = [...new Set(
    (salesInvoices || []).map(inv => inv.creator || '시스템')
  )].filter(Boolean);

  const allStaffNames = [...new Set([
    '전체',
    ...(staffList || []).map(s => s.name),
    ...uniqueCreators
  ])];

  const filteredInvoices = (salesInvoices || []).filter(inv => {
    // 1. Date range filter
    if (inv.date < startDate || inv.date > endDate) return false;

    // 2. Staff filter
    if (selectedStaff) {
      const creatorName = inv.creator || '시스템';
      if (creatorName !== selectedStaff) return false;
    }

    // 3. Search term filter (by partner name, item name, or deposit slip memo)
    const matchesSearch = !searchTerm || 
                          (inv.partner && inv.partner.toLowerCase().includes(searchTerm.toLowerCase())) || 
                          (inv.partner && matchesInitialSound(inv.partner, searchTerm)) ||
                          (Array.isArray(inv.items) && inv.items.some(item => {
                            const term = searchTerm.toLowerCase();
                            if (item.name && item.name.toLowerCase().includes(term)) return true;
                            const product = products && products.find(p => p.name === item.name);
                            return product && product.abbreviation && product.abbreviation.toLowerCase().includes(term);
                          })) ||
                          (inv.memo && inv.memo.toLowerCase().includes(searchTerm.toLowerCase()));
    
    return matchesSearch;
  });

  const totals = filteredInvoices.reduce((acc, inv) => {
    acc.cash += inv.payments?.cash || 0;
    acc.account += inv.payments?.account || 0;
    acc.card += inv.payments?.card || 0;
    acc.bill += inv.payments?.bill || 0;
    const invQty = (inv.items && inv.items.length > 0) ? inv.items.reduce((sum, i) => sum + (Number(i.qty) || 0), 0) : 0;
    const invSales = (inv.items && inv.items.length > 0) ? inv.items.reduce((sum, i) => sum + (Number(i.total) || 0), 0) : (Number(inv.totalAmount) || 0);
    const invDiscount = Number(inv.discount) || 0;
    acc.totalQty += invQty;
    acc.totalSales += invSales;
    acc.totalReceived += inv.receivedAmount || 0;
    acc.totalDiscount += invDiscount;
    acc.totalBalance += (invSales - (inv.receivedAmount || 0) - invDiscount);
    return acc;
  }, { cash: 0, account: 0, card: 0, bill: 0, totalQty: 0, totalSales: 0, totalReceived: 0, totalDiscount: 0, totalBalance: 0 });

  const breakdown = React.useMemo(() => buildSalesInvoiceBreakdown({
    invoices: filteredInvoices,
    mode: breakdownMode,
    products,
    partners,
    staffList,
    warehouses
  }), [filteredInvoices, breakdownMode, products, partners, staffList, warehouses]);

  const breakdownPrimaryHeader =
    breakdownMode === 'product'
      ? '품목명'
      : breakdownMode === 'partner'
        ? '거래처명'
        : breakdownMode === 'category'
          ? '카테고리'
          : '직원명';
  const breakdownSubHeader =
    breakdownMode === 'product'
      ? '카테고리'
      : breakdownMode === 'partner'
        ? '담당직원'
        : breakdownMode === 'category'
          ? ''
          : '창고명';

  const handleExcelExport = () => {
    const dataToExport = filteredInvoices.map(inv => {
      const isDepositOnly = !inv.items || inv.items.length === 0;
      const invSales = !isDepositOnly ? inv.items.reduce((sum, i) => sum + i.total, 0) : (Number(inv.totalAmount) || 0);
      return {
        '날짜': inv.date,
        '거래처': inv.partner,
        '발행자': inv.creator || '시스템',
        '품목명': !isDepositOnly ? (inv.items[0]?.name + (inv.items.length > 1 ? ` 외 ${inv.items.length - 1}건` : '')) : `[입금전표] ${inv.memo || ''}`,
        '수량': !isDepositOnly ? inv.items.reduce((sum, i) => sum + i.qty, 0) : 0,
        '매출액': invSales,
        '입금액': inv.receivedAmount || 0,
        '할인액': inv.discount || 0,
        '미수잔액': (invSales - (inv.receivedAmount || 0) - (inv.discount || 0))
      };
    });
    exportToExcel(dataToExport, '매출전표내역_목록');
  };

  return (
    <WindowModal title="매출전표내역" onClose={onClose} width="1050px" zIndex={zIndex}>
      <div className="account-header">
        <div className="acc-title-section">
          <h2 className="acc-title">
            <BookOpen color="#3b82f6" size={24} />
            매출전표내역
          </h2>
          <p className="acc-desc">등록된 매출 전표 목록과 결제 내역을 모아봅니다.</p>
        </div>
        <div className="acc-actions">
          <button className="btn-outline"><Printer size={16} /> 인쇄</button>
        </div>
      </div>

      <div className="purchase-modal-body">
        <div className="sales-ledger-filter" style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '14px', marginBottom: '16px' }}>
          <div className="filter-row" style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
            <div className="form-group" style={{ marginBottom: 0, flex: '1 1 250px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <DateRangeWithArrows
                startDate={startDate}
                endDate={endDate}
                periodPreset={filter}
                onPresetChange={setFilter}
                onStartDateChange={(next) => {
                  if (next) {
                    setStartDate(next);
                    setFilter('');
                  }
                }}
                onEndDateChange={(next) => {
                  if (next) {
                    setEndDate(next);
                    setFilter('');
                  }
                }}
                onRangeChange={({ startDate: s, endDate: e }) => {
                  if (s) setStartDate(s);
                  if (e) setEndDate(e);
                }}
                compact={false}
              />
              <div className="filter-btns" style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {filterOptions.map(opt => (
                  <button
                    key={opt}
                    type="button"
                    className={`filter-btn ${filter === opt ? 'active' : ''}`}
                    onClick={() => {
                      setFilter(opt);
                      const dates = getPresetDates(opt);
                      setStartDate(dates.start);
                      setEndDate(dates.end);
                    }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: '6px',
                      border: '1px solid',
                      borderColor: filter === opt ? '#2563eb' : '#e2e8f0',
                      backgroundColor: filter === opt ? '#3b82f6' : 'white',
                      color: filter === opt ? 'white' : '#475569',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      transition: 'all 0.2s'
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0, minWidth: '150px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#64748b', marginBottom: '6px' }}>발행 직원</label>
              <select
                value={selectedStaff}
                onChange={e => setSelectedStaff(e.target.value)}
                style={{
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.9rem',
                  outline: 'none',
                  backgroundColor: 'white',
                  width: '100%',
                  color: '#334155',
                  cursor: 'pointer'
                }}
              >
                {allStaffNames.map((name, i) => (
                  <option key={i} value={name === '전체' ? '' : name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ marginBottom: 0, flex: 1, minWidth: '220px', position: 'relative' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#64748b', marginBottom: '6px' }}>거래처 또는 품목 검색 <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 400 }}>초성 가능</span></label>
              <div style={{ position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                <input
                  type="text"
                  placeholder="거래처 또는 품목명 입력..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{
                    padding: '8px 12px 8px 32px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.9rem',
                    outline: 'none',
                    width: '100%',
                    color: '#334155'
                  }}
                />
                {searchTerm && (
                  <button 
                    onClick={() => setSearchTerm('')} 
                    style={{ 
                      position: 'absolute', 
                      right: '10px', 
                      top: '50%', 
                      transform: 'translateY(-50%)', 
                      background: 'none', 
                      border: 'none', 
                      cursor: 'pointer', 
                      color: '#94a3b8', 
                      padding: '2px' 
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="ledger-summary-grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
          <div className="ledger-summary-card">
            <div className="summary-card-title"><Wallet size={14} /> 현금 수금</div>
            <div className="summary-card-value">{totals.cash.toLocaleString()}</div>
          </div>
          <div className="ledger-summary-card">
            <div className="summary-card-title"><Landmark size={14} /> 계좌 수금</div>
            <div className="summary-card-value">{totals.account.toLocaleString()}</div>
          </div>
          <div className="ledger-summary-card">
            <div className="summary-card-title"><CreditCard size={14} /> 카드 수금</div>
            <div className="summary-card-value">{totals.card.toLocaleString()}</div>
          </div>
          <div className="ledger-summary-card">
            <div className="summary-card-title"><FileText size={14} /> 어음 수금</div>
            <div className="summary-card-value">{totals.bill.toLocaleString()}</div>
          </div>
          <div className="ledger-summary-card summary-card-total">
            <div className="summary-card-title">총 미수액 (검색 필터)</div>
            <div className="summary-card-value">{totals.totalBalance.toLocaleString()}</div>
          </div>
        </div>

        <div className="invoice-table-container" style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
          <table className="invoice-table" style={{ tableLayout: 'fixed', width: '100%' }}>
            <thead>
              <tr>
                {[
                  { key: 'date', label: '날짜', width: colWidths.date, align: 'left' },
                  { key: 'partner', label: '거래처', width: colWidths.partner, align: 'left' },
                  { key: 'creator', label: '발행자', width: colWidths.creator, align: 'center' },
                  { key: 'item', label: '품목(대표)', width: colWidths.item, align: 'left' },
                  { key: 'qty', label: '수량', width: colWidths.qty, align: 'center' },
                  { key: 'totalSales', label: '매출액', width: colWidths.totalSales, align: 'right' },
                  { key: 'received', label: '입금액', width: colWidths.received, align: 'right' },
                  { key: 'discount', label: '할인액', width: colWidths.discount, align: 'right' },
                  { key: 'balance', label: '미수잔액', width: colWidths.balance, align: 'right' }
                ].map(col => (
                  <th 
                    key={col.key} 
                    style={{ 
                      width: col.width + 'px', 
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
                      title={`${col.label} 너비 조절`}
                    >
                      <span style={{
                        display: 'block', width: '0px', height: '100%',
                        borderLeft: '1px dotted #cbd5e1',
                      }} />
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filteredInvoices?.length > 0 ? (
                filteredInvoices.map(inv => {
                  const isDepositOnly = !inv.items || inv.items.length === 0;
                  const invTotal = !isDepositOnly ? inv.items.reduce((sum, i) => sum + i.total, 0) : (Number(inv.totalAmount) || 0);
                  const invBalance = invTotal - (inv.receivedAmount || 0) - (inv.discount || 0);
                  return (
                    <tr 
                      key={inv.id} 
                      onDoubleClick={() => onOpenInvoice(inv)}
                      style={{ cursor: 'pointer' }}
                      title="더블클릭하여 전표 수정"
                    >
                      <td>{inv.date}</td>
                      <td style={{ fontWeight: 600 }}>{inv.partner}</td>
                      <td className="text-center" style={{ color: '#64748b', fontSize: '0.85rem' }}>{inv.creator || '시스템'}</td>
                      <td>
                        {inv.type === 'return' && (
                          <span style={{ display: 'inline-block', marginRight: '4px', padding: '1px 4px', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 800, background: '#fee2e2', color: '#b91c1c' }}>반품</span>
                        )}
                        {!isDepositOnly ? (
                          `${inv.items[0]?.name} ${inv.items.length > 1 ? `외 ${inv.items.length - 1}건` : ''}`
                        ) : (
                          <span style={{ color: '#059669', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            💰 입금전표 {inv.memo && inv.memo !== '입금전표' ? `(${inv.memo})` : ''}
                          </span>
                        )}
                      </td>
                      <td className="text-center">
                        {!isDepositOnly ? inv.items.reduce((sum, i) => sum + i.qty, 0).toLocaleString() : '-'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>{invTotal.toLocaleString()}</td>
                      <td style={{ textAlign: 'right', color: '#10b981', fontWeight: 600 }}>{(inv.receivedAmount || 0).toLocaleString()}</td>
                      <td style={{ textAlign: 'right', color: '#ef4444' }}>{(inv.discount || 0).toLocaleString()}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: invBalance > 0 ? '#2563eb' : '#64748b' }}>
                        {invBalance.toLocaleString()}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan="9" style={{ padding: '60px 0', color: '#94a3b8', textAlign: 'center' }}>조회된 내역이 없습니다.</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr style={{
                backgroundColor: '#f1f5f9',
                borderTop: '2px solid #cbd5e1',
                fontWeight: 800
              }}>
                <td colSpan={4} style={{ textAlign: 'center', color: '#0f172a' }}>
                  합계 (총 {filteredInvoices.length.toLocaleString()}건)
                </td>
                <td className="text-center" style={{ color: '#0f172a' }}>
                  {totals.totalQty.toLocaleString()}
                </td>
                <td style={{ textAlign: 'right', color: '#0f172a' }}>
                  {totals.totalSales.toLocaleString()}
                </td>
                <td style={{ textAlign: 'right', color: '#10b981' }}>
                  {totals.totalReceived.toLocaleString()}
                </td>
                <td style={{ textAlign: 'right', color: '#ef4444' }}>
                  {totals.totalDiscount.toLocaleString()}
                </td>
                <td style={{ textAlign: 'right', color: '#2563eb' }}>
                  {totals.totalBalance.toLocaleString()}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          marginTop: '10px',
          padding: '8px 12px',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          borderRadius: '8px',
          fontSize: '0.8rem',
          color: '#1e3a8a'
        }}>
          <span>총 <strong>{filteredInvoices.length.toLocaleString()}</strong>건</span>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <span>수량 합계: <strong>{totals.totalQty.toLocaleString()}</strong></span>
            <span>매출액 합계: <strong>{totals.totalSales.toLocaleString()}원</strong></span>
            <span>입금액 합계: <strong style={{ color: '#059669' }}>{totals.totalReceived.toLocaleString()}원</strong></span>
            <span>할인액 합계: <strong style={{ color: '#ef4444' }}>{totals.totalDiscount.toLocaleString()}원</strong></span>
          </div>
        </div>

        {/* 하단 매출 집계 패널 (기본: 직원별(창고별) / 품목별 / 거래처별 / 카테고리별) */}
        <div style={{
          marginTop: '12px',
          backgroundColor: '#ffffff',
          border: '1px solid #cbd5e1',
          borderRadius: '10px',
          overflow: 'hidden'
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '8px',
            padding: '8px 10px',
            backgroundColor: '#f1f5f9',
            borderBottom: '1px solid #e2e8f0'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>
                {SALES_BREAKDOWN_TABS.find(t => t.key === breakdownMode)?.label || '직원별(창고별)'} 매출내역
              </span>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#2563eb', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '1px 7px', borderRadius: '999px' }}>
                총액 {breakdown.grandTotalSales.toLocaleString()}원
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
              {SALES_BREAKDOWN_TABS.map(tab => {
                const active = breakdownMode === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setBreakdownMode(tab.key)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '6px',
                      border: '1px solid',
                      borderColor: active ? '#2563eb' : '#cbd5e1',
                      backgroundColor: active ? '#2563eb' : '#ffffff',
                      color: active ? '#ffffff' : '#475569',
                      fontSize: '0.75rem',
                      fontWeight: active ? 800 : 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {breakdownMode === 'staff_warehouse' && breakdown.warehouseTotals.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              flexWrap: 'wrap',
              padding: '6px 10px',
              backgroundColor: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
              fontSize: '0.73rem'
            }}>
              <span style={{ fontWeight: 800, color: '#475569' }}>창고별 합계:</span>
              {breakdown.warehouseTotals.map(wh => (
                <span
                  key={wh.warehouse}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '2px 7px',
                    borderRadius: '999px',
                    backgroundColor: '#eef2ff',
                    border: '1px solid #c7d2fe',
                    color: '#312e81',
                    fontWeight: 700,
                    whiteSpace: 'nowrap'
                  }}
                >
                  <span>{wh.warehouse}</span>
                  <span style={{ color: '#1d4ed8' }}>{wh.sales.toLocaleString()}원</span>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>({wh.sharePct}%)</span>
                </span>
              ))}
            </div>
          )}

          <div style={{ maxHeight: '220px', overflowY: 'auto', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
              <thead>
                <tr style={{ position: 'sticky', top: 0, backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <th style={{ padding: '6px 8px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>{breakdownPrimaryHeader}</th>
                  {breakdownSubHeader && (
                    <th style={{ padding: '6px 8px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>{breakdownSubHeader}</th>
                  )}
                  <th style={{ padding: '6px 8px', textAlign: 'right', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>건수</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>수량</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>매출총액</th>
                  <th style={{ padding: '6px 8px', textAlign: 'right', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>비중</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.rows.length > 0 ? breakdown.rows.map(row => (
                  <tr key={row.key} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '5px 8px', fontWeight: 700, color: '#1e293b' }}>{row.label}</td>
                    {breakdownSubHeader && (
                      <td style={{ padding: '5px 8px', color: '#64748b' }}>{row.subLabel || '-'}</td>
                    )}
                    <td style={{ padding: '5px 8px', textAlign: 'right', whiteSpace: 'nowrap', color: '#475569' }}>{row.count.toLocaleString()}건</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', whiteSpace: 'nowrap', color: '#334155' }}>{row.qty.toLocaleString()}</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 800, color: row.sales < 0 ? '#dc2626' : '#0f172a' }}>{row.sales.toLocaleString()}원</td>
                    <td style={{ padding: '5px 8px', textAlign: 'right', whiteSpace: 'nowrap', color: '#2563eb', fontWeight: 700 }}>{row.sharePct}%</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={breakdownSubHeader ? 6 : 5} style={{ padding: '16px 0', textAlign: 'center', color: '#94a3b8' }}>
                      집계할 매출 내역이 없습니다.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </WindowModal>
  );
};

export default SalesInvoiceList;
