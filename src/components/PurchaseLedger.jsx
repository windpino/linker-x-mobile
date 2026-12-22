import React, { useState, useRef, useEffect, useCallback } from 'react';
import { BookOpen, Printer, Download, Search, X } from 'lucide-react';
import WindowModal from './WindowModal';
import { matchesInitialSound } from '../utils/koreanUtils';
import { exportToExcel } from '../utils/excelUtils';
import './PurchaseInvoice.css';
import './PurchaseManagementCommon.css';
import { addDays, DateInputWithArrows } from '../utils/dateNavigationUtils';

const PurchaseLedger = ({ onClose, purchaseInvoices = [], partners = [], onOpenInvoice, currentUser, onUpdateInvoice, zIndex, initialPartner = '', initialDate = '' }) => {
  const [colWidths, setColWidths] = useState({
    date: 100,
    partner: 130,
    name: 180,
    spec: 120,
    qty: 80,
    price: 90,
    supplyValue: 110,
    total: 110,
    received: 110, // paid amount
    balance: 120, // unpaid balance
    creator: 90,
    createdAt: 90,
    updatedAt: 90
  });

  const resizingCol = useRef(null);
  const resizeStartX = useRef(0);
  const resizeStartW = useRef(0);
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
      resizingCol.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [colWidths]);

  const [filter, setFilter] = useState('한달');
  const filterOptions = ['오늘', '1주일', '한달', '상반기', '하반기', '1년'];
  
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
  const searchRef = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) setShowSuggestions(false);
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
        setFilter(`${month}월`);
      }
    } else {
      const today = new Date();
      const formatStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const end = formatStr(today);
      const start = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
      
      setStartDate(start);
      setEndDate(end);
      setFilter('한달');
    }
  }, [initialPartner, initialDate]);

  const applyFilter = (opt) => {
    setFilter(opt);
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth() + 1;
    
    const formatDate = (date) => {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };

    let start = "";
    let end = formatDate(today);

    switch (opt) {
      case '오늘':
        start = formatDate(today);
        end = formatDate(today);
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
        start = formatDate(sun);
        break;
      default:
        start = `${y}-${String(m).padStart(2, '0')}-01`;
    }
    
    setStartDate(start);
    setEndDate(end);
  };

  const uniquePartners = [...new Set(purchaseInvoices.map(inv => inv.partner).filter(Boolean))];
  const suggestions = searchText.trim()
    ? uniquePartners.filter(name => matchesInitialSound(name, searchText.trim()))
    : [];

  // 1. Calculate Carried Forward (전기이월)
  let carriedForward = 0;
  const priorInvoices = purchaseInvoices.filter(inv => {
    if (inv.date >= startDate) return false;
    if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
    return true;
  });
  const priorPurchases = priorInvoices.reduce((sum, inv) => {
    const itemsSum = inv.items && inv.items.length > 0 ? inv.items.reduce((s, item) => s + (item.total || 0), 0) : (inv.totalAmount || 0);
    return sum + itemsSum;
  }, 0);
  const priorPaid = priorInvoices.reduce((sum, inv) => sum + (inv.paidAmount || 0), 0);
  const priorDiscount = priorInvoices.reduce((sum, inv) => sum + (inv.discount || 0), 0);
  carriedForward = priorPurchases - priorPaid - priorDiscount;

  // 2. Overhaul Data Pipeline to traditional "ledger book" format (장부식)
  const rows = [];

  // Push Carried Forward row
  rows.push({
    rowType: 'carriedForward',
    date: '[전기이월]',
    name: '[전기이월]',
    spec: '',
    qty: '',
    price: '',
    supplyValue: '',
    total: '',
    received: '', // represents paid/outflow
    balance: carriedForward,
    isFirstRowOfDay: true,
    isFirstRowOfInvoice: false
  });

  // Filter and sort invoices
  const currentInvoices = purchaseInvoices
    .filter(inv => {
      if (inv.date < startDate || inv.date > endDate) return false;
      if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : (Number(a.id) || 0);
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : (Number(b.id) || 0);
      return timeA - timeB;
    });

  // Group invoices by date
  const invoicesByDate = {};
  currentInvoices.forEach(inv => {
    if (!invoicesByDate[inv.date]) {
      invoicesByDate[inv.date] = [];
    }
    invoicesByDate[inv.date].push(inv);
  });

  let runningBalance = carriedForward;

  // Process each day chronologically
  const sortedDates = Object.keys(invoicesByDate).sort();
  sortedDates.forEach(dateStr => {
    const dayInvoices = invoicesByDate[dateStr];
    const dayRows = [];

    let dayTotalQty = 0;
    let dayTotalSupplyValue = 0;
    let dayTotalAmount = 0;
    let dayTotalPaid = 0;

    dayInvoices.forEach(inv => {
      const rowCreator = inv.creator || inv.manager || '시스템';
      const partner = partners.find(p => p.name === inv.partner);
      const partnerBankAccount = partner ? partner.bankAccount : '';

      // A. Purchase items rows
      if (inv.items && inv.items.length > 0) {
        inv.items.forEach((item, idx) => {
          runningBalance += (item.total || 0);
          dayTotalQty += Number(item.qty || 0);
          const itemSupply = item.supplyValue !== undefined ? item.supplyValue : Math.floor((item.total || 0) / 1.1);
          dayTotalSupplyValue += itemSupply;
          dayTotalAmount += (item.total || 0);

          dayRows.push({
            rowType: 'purchase',
            invoiceId: inv.id,
            itemId: item.id,
            date: dateStr,
            partner: inv.partner,
            name: item.name,
            spec: item.spec || '',
            qty: item.qty,
            price: item.price,
            supplyValue: itemSupply,
            total: item.total,
            received: '',
            balance: runningBalance,
            isFirstRowOfInvoice: idx === 0,
            createdAt: inv.createdAt,
            updatedAt: inv.updatedAt,
            creator: rowCreator
          });
        });
      } else {
        const totalAmt = inv.totalAmount || 0;
        if (totalAmt > 0) {
          runningBalance += totalAmt;
          const itemSupply = Math.floor(totalAmt / 1.1);
          dayTotalSupplyValue += itemSupply;
          dayTotalAmount += totalAmt;

          dayRows.push({
            rowType: 'purchase',
            invoiceId: inv.id,
            itemId: null,
            date: dateStr,
            partner: inv.partner,
            name: '매입',
            spec: '',
            qty: 0,
            price: 0,
            supplyValue: itemSupply,
            total: totalAmt,
            received: '',
            balance: runningBalance,
            isFirstRowOfInvoice: true,
            createdAt: inv.createdAt,
            updatedAt: inv.updatedAt,
            creator: rowCreator
          });
        }
      }

      // B. Payment rows (Outflow)
      const paymentsList = [];
      if (inv.payments) {
        if (inv.payments.cash > 0) paymentsList.push({ type: 'cash', amount: inv.payments.cash, label: '출금(현금)', spec: '' });
        if (inv.payments.account > 0) {
          const rawAcc = inv.selectedAccount || inv.paymentList?.[0]?.selectedAccount || partnerBankAccount || inv.accountInfo || inv.bankAccount || '';
          const accText = (rawAcc && rawAcc !== '선택안함' && rawAcc !== '-') ? String(rawAcc).trim() : '';
          paymentsList.push({ type: 'account', amount: inv.payments.account, label: accText ? `출금(통장) ${accText}` : '출금(통장)', spec: '' });
        }
        if (inv.payments.card > 0) paymentsList.push({ type: 'card', amount: inv.payments.card, label: '출금(카드)', spec: '' });
        if (inv.payments.bill > 0) paymentsList.push({ type: 'bill', amount: inv.payments.bill, label: '출금(어음)', spec: '' });
      }
      if (paymentsList.length === 0 && (inv.paidAmount || 0) > 0) {
        paymentsList.push({ type: 'cash', amount: inv.paidAmount, label: '출금(현금)', spec: '' });
      }

      paymentsList.forEach((pm, pmIdx) => {
        runningBalance -= pm.amount;
        dayTotalPaid += pm.amount;

        dayRows.push({
          rowType: 'payment',
          invoiceId: inv.id,
          paymentType: pm.type,
          date: dateStr,
          partner: inv.partner,
          name: pm.label,
          spec: pm.spec,
          qty: '',
          price: '',
          supplyValue: '',
          total: '',
          received: pm.amount, // output column
          balance: runningBalance,
          isFirstRowOfInvoice: pmIdx === 0 && (!inv.items || inv.items.length === 0),
          createdAt: inv.createdAt,
          updatedAt: inv.updatedAt,
          creator: rowCreator
        });
      });

      // C. Discount rows
      if (inv.discount > 0) {
        runningBalance -= inv.discount;
        dayTotalPaid += inv.discount;

        dayRows.push({
          rowType: 'discount',
          invoiceId: inv.id,
          date: dateStr,
          partner: inv.partner,
          name: '할인(DC)',
          spec: '',
          qty: '',
          price: '',
          supplyValue: '',
          total: '',
          received: inv.discount,
          balance: runningBalance,
          isFirstRowOfInvoice: false,
          createdAt: inv.createdAt,
          updatedAt: inv.updatedAt,
          creator: rowCreator
        });
      }
    });

    if (dayRows.length > 0) {
      dayRows.forEach((r, idx) => {
        r.isFirstRowOfDay = (idx === 0);
      });
      rows.push(...dayRows);

      // Push Daily Subtotal row (【 일계 】)
      rows.push({
        rowType: 'subtotal',
        date: dateStr,
        name: '【 일계 】',
        spec: '',
        qty: dayTotalQty,
        price: '',
        supplyValue: dayTotalSupplyValue,
        total: dayTotalAmount,
        received: dayTotalPaid,
        balance: runningBalance,
        isFirstRowOfDay: false,
        isFirstRowOfInvoice: false
      });
    }
  });

  // Summary card calculations
  let totalQty = 0;
  let totalPurchases = 0;
  let totalPaid = 0;
  let balance = 0;

  const currentSummaryInvoices = purchaseInvoices.filter(inv => {
    if (inv.date < startDate || inv.date > endDate) return false;
    if (selectedPartner && (inv.partner || '').trim() !== selectedPartner.trim()) return false;
    return true;
  });
  currentSummaryInvoices.forEach(inv => {
    totalPurchases += inv.items ? inv.items.reduce((s, i) => s + (i.total || 0), 0) : (inv.totalAmount || 0);
    totalPaid += (inv.paidAmount || 0) + (inv.discount || 0);
    totalQty += inv.items ? inv.items.reduce((s, i) => s + Number(i.qty || 0), 0) : 0;
  });
  balance = carriedForward + totalPurchases - totalPaid;

  const handleExcelExport = () => {
    const dataToExport = rows.map(r => ({
      '거래일자': r.rowType === 'carriedForward' ? '[전기이월]' : (r.isFirstRowOfDay ? r.date : ''),
      '거래처': r.partner || '',
      '상 품 명': r.name,
      '규 격': r.spec || '',
      '수량': r.qty !== '' && r.qty !== undefined ? Number(r.qty) : '',
      '단가': r.price !== '' && r.price !== undefined ? Number(r.price) : '',
      '공급가액': r.supplyValue !== '' && r.supplyValue !== undefined ? Number(r.supplyValue) : '',
      '합계액': r.total !== '' && r.total !== undefined ? Number(r.total) : '',
      '출금액': r.received !== '' && r.received !== undefined ? Number(r.received) : '',
      '잔액': r.balance !== '' && r.balance !== undefined ? Number(r.balance) : '',
      '발행자': r.creator || ''
    }));

    const filename = `매입원장_${selectedPartner || '전체거래처'}`;
    exportToExcel(dataToExport, filename);
  };

  const handleInlineEdit = (invoiceId, itemId, field, value, paymentType = null) => {
    const val = Number(value) || 0;
    const originalInv = purchaseInvoices.find(inv => inv.id === invoiceId);
    if (!originalInv) return;

    let updatedInv = { ...originalInv };

    if (field === 'received') {
      const currentPayments = updatedInv.payments || { cash: 0, account: 0, card: 0, bill: 0 };
      if (paymentType) {
        const newPayments = { ...currentPayments, [paymentType]: val };
        updatedInv.payments = newPayments;
        updatedInv.paidAmount = (newPayments.cash || 0) + (newPayments.account || 0) + (newPayments.card || 0) + (newPayments.bill || 0);
      } else {
        updatedInv.paidAmount = val;
        const others = (currentPayments.account || 0) + (currentPayments.card || 0) + (currentPayments.bill || 0);
        updatedInv.payments = { ...currentPayments, cash: Math.max(0, val - others) };
      }
    } else if (field === 'discount') {
      updatedInv.discount = val;
    } else {
      updatedInv.items = updatedInv.items.map(item => {
        if (item.id === itemId) {
          const newQty = field === 'qty' ? val : item.qty;
          const newPrice = field === 'price' ? val : item.price;
          const newTotal = newQty * newPrice;
          return {
            ...item,
            qty: newQty,
            price: newPrice,
            supplyValue: Math.floor(newTotal / 1.1),
            tax: newTotal - Math.floor(newTotal / 1.1),
            total: newTotal
          };
        }
        return item;
      });
      updatedInv.totalAmount = updatedInv.items.reduce((sum, item) => sum + (item.total || 0), 0);
    }

    if (onUpdateInvoice) {
      onUpdateInvoice(updatedInv);
    }
  };

  const isAdmin = currentUser?.role === 'super_admin' || 
                  currentUser?.role === 'admin' || 
                  currentUser?.userId === 'admin' ||
                  currentUser?.allowAllEditDelete === true;

  return (
    <WindowModal title="매입원장" onClose={onClose} width="1250px" zIndex={zIndex}>
      <div className="account-header">
        <div className="acc-title-section">
          <h2 className="acc-title">
            <BookOpen color="#f97316" size={24} />
            매입원장
          </h2>
        </div>
        <div className="acc-actions">
          <button className="btn-outline"><Printer size={16} /> 인쇄</button>
        </div>
      </div>

      <div className="purchase-modal-body" style={{ padding: '10px' }}>
        <div className="sales-ledger-filter" style={{ padding: '12px', borderRadius: '12px', background: '#fff', border: '1px solid #e2e8f0', marginBottom: '12px' }}>
          
          {/* 1. 날짜 범위 선택 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: '4px', alignItems: 'center', marginBottom: '10px' }}>
            <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: '4px', display: 'block' }}>시작일</label>
              <DateInputWithArrows
                value={startDate}
                onChange={val => setStartDate(val)}
                onPrev={() => {
                  const prev = addDays(startDate, -1);
                  if (startDate === endDate) {
                    setStartDate(prev);
                    setEndDate(prev);
                  } else {
                    setStartDate(prev);
                  }
                }}
                onNext={() => {
                  const next = addDays(startDate, 1);
                  if (startDate === endDate) {
                    setStartDate(next);
                    setEndDate(next);
                  } else {
                    setStartDate(next);
                  }
                }}
                style={{ width: '100%', display: 'flex' }}
                inputStyle={{ flex: 1, width: '100%', padding: '5px 4px', fontSize: '0.76rem', fontWeight: 600 }}
                buttonSize={11}
              />
            </div>
            <span style={{ fontSize: '0.85rem', color: '#94a3b8', fontWeight: 700, marginTop: '18px' }}>~</span>
            <div className="form-group" style={{ marginBottom: 0, minWidth: 0 }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: '4px', display: 'block' }}>종료일</label>
              <DateInputWithArrows
                value={endDate}
                onChange={val => setEndDate(val)}
                onPrev={() => {
                  const prev = addDays(endDate, -1);
                  if (startDate === endDate) {
                    setStartDate(prev);
                    setEndDate(prev);
                  } else {
                    setEndDate(prev);
                  }
                }}
                onNext={() => {
                  const next = addDays(endDate, 1);
                  if (startDate === endDate) {
                    setStartDate(next);
                    setEndDate(next);
                  } else {
                    setEndDate(next);
                  }
                }}
                style={{ width: '100%', display: 'flex' }}
                inputStyle={{ flex: 1, width: '100%', padding: '5px 4px', fontSize: '0.76rem', fontWeight: 600 }}
                buttonSize={11}
              />
            </div>
          </div>

          {/* 2. 기간 퀵버튼 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '4px', marginBottom: '10px' }}>
            {filterOptions.map(opt => (
              <button 
                key={opt} 
                className={`filter-btn ${filter === opt ? 'active' : ''}`} 
                onClick={() => applyFilter(opt)}
                style={{
                  padding: '5px 2px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  borderRadius: '6px',
                  border: filter === opt ? '1px solid #ea580c' : '1px solid #e2e8f0',
                  background: filter === opt ? '#ea580c' : '#f8fafc',
                  color: filter === opt ? '#fff' : '#475569',
                  cursor: 'pointer',
                  textAlign: 'center',
                  whiteSpace: 'nowrap'
                }}
              >
                {opt}
              </button>
            ))}
          </div>

          {/* 3. 업체명 검색 (초성 가능) */}
          <div className="form-group" style={{ marginBottom: 0, position: 'relative' }} ref={searchRef}>
            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', marginBottom: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>업체명 검색</span>
              <span style={{ fontSize: '0.7rem', color: '#ea580c', fontWeight: 500 }}>초성 검색 가능 (예: ㅈㅅㅁ)</span>
            </label>
            <div style={{ position: 'relative' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                value={searchText}
                placeholder="업체명을 입력하세요"
                onChange={e => { setSearchText(e.target.value); setSelectedPartner(''); setShowSuggestions(true); }}
                onFocus={() => searchText && setShowSuggestions(true)}
                style={{ width: '100%', padding: '8px 30px 8px 30px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none' }}
              />
              {searchText && (
                <button onClick={() => { setSearchText(''); setSelectedPartner(''); }} style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '2px' }}>
                  <X size={15} />
                </button>
              )}
            </div>
            {showSuggestions && suggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999, background: '#fff', border: '1px solid #e2e8f0', borderRadius: '8px', boxShadow: '0 8px 24px rgba(0,0,0,0.12)', maxHeight: '200px', overflowY: 'auto', marginTop: '4px' }}>
                {suggestions.map((name, i) => (
                  <div key={i}
                    onMouseDown={() => { setSelectedPartner(name); setSearchText(name); setShowSuggestions(false); }}
                    style={{ padding: '9px 14px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 500, borderBottom: '1px solid #f1f5f9' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fff7ed'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    {name}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <>
          <div style={{ padding: '6px 14px', background: '#fff7ed', borderBottom: '1px solid #ffedd5', fontSize: '0.82rem', color: '#c2410c', display: 'flex', gap: '10px', alignItems: 'center', borderRadius: '8px 8px 0 0', flexWrap: 'wrap' }}>
            🔍 <strong>{selectedPartner || '전체 거래처'}</strong> 매입원장 조회 중
            {selectedPartner && (
              <button onClick={() => { setSearchText(''); setSelectedPartner(''); }} style={{ background: 'none', border: 'none', color: '#ea580c', cursor: 'pointer', textDecoration: 'underline', fontSize: '0.78rem', fontWeight: 700 }}>전체 보기</button>
            )}
          </div>

          <div className="invoice-table-container" style={{ backgroundColor: 'white', borderRadius: '0 0 12px 12px', border: '1px solid #e2e8f0', borderTop: 'none', overflowX: 'auto' }}>
            <table className="invoice-table ledger-table" style={{ tableLayout: 'fixed', width: '100%' }}>
              <thead>
                <tr>
                  {[
                    { key: 'date', label: '거래일자', width: colWidths.date, align: 'center' },
                    { key: 'partner', label: '거래처명', width: colWidths.partner, align: 'left' },
                    { key: 'name', label: '상 품 명', width: colWidths.name, align: 'left' },
                    { key: 'spec', label: '규 격', width: colWidths.spec, align: 'left' },
                    { key: 'qty', label: '수량', width: colWidths.qty, align: 'right' },
                    { key: 'price', label: '단가', width: colWidths.price, align: 'right' },
                    { key: 'supplyValue', label: '공급가액', width: colWidths.supplyValue, align: 'right' },
                    { key: 'total', label: '합계액', width: colWidths.total, align: 'right' },
                    { key: 'received', label: '출금액', width: colWidths.received, align: 'right' },
                    { key: 'balance', label: '잔액', width: colWidths.balance, align: 'right' },
                    { key: 'creator', label: '발행자', width: colWidths.creator, align: 'center' },
                    { key: 'createdAt', label: '최초 발행', width: colWidths.createdAt, align: 'center' },
                    { key: 'updatedAt', label: '최종 수정', width: colWidths.updatedAt, align: 'center' }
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
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={13} style={{ padding: '60px 0', color: '#94a3b8', textAlign: 'center' }}>
                      조회기간 내의 거래 내역이 존재하지 않습니다.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, idx) => {
                    let rowClass = '';
                    if (r.rowType === 'carriedForward') rowClass = 'row-carried-forward';
                    else if (r.rowType === 'subtotal') rowClass = 'row-subtotal';
                    else if (r.rowType === 'payment') rowClass = 'row-payment';
                    else if (r.rowType === 'discount') rowClass = 'row-discount';

                    const inv = r.invoiceId ? purchaseInvoices.find(i => i.id === r.invoiceId) : null;
                    const isCreator = inv ? (inv.creator === currentUser?.name || !inv.creator) : false;
                    const canOpen = inv ? (isCreator || isAdmin) : false;

                    return (
                      <tr 
                        key={idx} 
                        onDoubleClick={() => {
                          if (inv) {
                            if (canOpen) {
                              onOpenInvoice(inv);
                            } else {
                              alert('조회 권한이 없습니다 (본인이 작성한 전표만 조회 가능).');
                            }
                          }
                        }}
                        className={rowClass}
                        style={{ cursor: r.invoiceId ? (canOpen ? 'pointer' : 'not-allowed') : 'default' }}
                        title={r.invoiceId ? (canOpen ? '더블클릭하여 전표 수정' : '조회 권한 없음 (본인 전표만 가능)') : ''}
                      >
                        <td style={{ whiteSpace: 'nowrap', textAlign: 'center' }}>
                          {r.rowType === 'carriedForward' ? (
                            <span style={{ fontWeight: 700, color: '#d97706' }}>[전기이월]</span>
                          ) : (
                            r.isFirstRowOfDay ? r.date : ''
                          )}
                        </td>

                        <td style={{ whiteSpace: 'nowrap', color: '#475569', fontWeight: 500 }}>
                          {r.rowType !== 'carriedForward' && r.rowType !== 'subtotal' ? r.partner : ''}
                        </td>

                        <td className={r.rowType === 'subtotal' ? 'cell-name text-center' : 'cell-name'}>
                          {r.rowType === 'purchase' || r.rowType === 'normal' ? (
                            <span 
                              onClick={(e) => {
                                e.stopPropagation();
                                if (inv) {
                                  if (canOpen) {
                                    onOpenInvoice(inv);
                                  } else {
                                    alert('조회 권한이 없습니다 (본인이 작성한 전표만 조회 가능).');
                                  }
                                }
                              }}
                              style={{ 
                                color: canOpen ? '#f97316' : '#64748b', 
                                textDecoration: canOpen ? 'underline' : 'none', 
                                cursor: canOpen ? 'pointer' : 'not-allowed' 
                              }}
                              title={canOpen ? '클릭하여 전표 수정' : '조회 권한 없음'}
                            >
                              {r.name}
                            </span>
                          ) : (
                            r.name
                          )}
                        </td>

                        <td className="cell-spec">{r.spec}</td>

                        <td className="text-right">
                          {isAdmin && (r.rowType === 'purchase' || r.rowType === 'normal') ? (
                            <input 
                              type="number" 
                              value={r.qty} 
                              onChange={(e) => handleInlineEdit(r.invoiceId, r.itemId, 'qty', e.target.value)}
                              className="inline-edit-input text-right"
                            />
                          ) : (
                            r.qty !== '' && r.qty !== undefined ? Number(r.qty).toFixed(1) : ''
                          )}
                        </td>

                        <td className="text-right">
                          {isAdmin && (r.rowType === 'purchase' || r.rowType === 'normal') ? (
                            <input 
                              type="number" 
                              value={r.price} 
                              onChange={(e) => handleInlineEdit(r.invoiceId, r.itemId, 'price', e.target.value)}
                              className="inline-edit-input text-right"
                            />
                          ) : (
                            r.price !== '' && r.price !== undefined ? Number(r.price).toLocaleString() : ''
                          )}
                        </td>

                        <td className="text-right">
                          {r.supplyValue !== '' && r.supplyValue !== undefined ? Number(r.supplyValue).toLocaleString() : ''}
                        </td>

                        <td className="text-right" style={{ fontWeight: r.rowType === 'subtotal' ? 700 : 500 }}>
                          {r.total !== '' && r.total !== undefined ? Number(r.total).toLocaleString() : ''}
                        </td>

                        <td className="text-right" style={{ fontWeight: r.rowType === 'subtotal' ? 700 : 500, color: r.rowType === 'payment' || r.rowType === 'discount' ? '#10b981' : 'inherit' }}>
                          {r.received !== '' && r.received !== undefined ? Number(r.received).toLocaleString() : ''}
                        </td>

                        <td className="text-right font-semibold" style={{ color: r.balance > 0 ? '#ea580c' : '#475569', fontWeight: 700 }}>
                          {r.balance !== '' && r.balance !== undefined ? Number(r.balance).toLocaleString() : ''}
                        </td>

                        <td className="text-center" style={{ color: '#475569', fontSize: '0.84rem', fontWeight: 500 }}>
                          {r.creator || ''}
                        </td>

                        <td className="text-center" style={{ color: '#64748b', fontSize: '0.8rem' }}>
                          {r.createdAt ? new Date(r.createdAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : ''}
                        </td>

                        <td className="text-center" style={{ color: '#64748b', fontSize: '0.8rem' }}>
                          {r.updatedAt ? new Date(r.updatedAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : ''}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(5, 1fr)',
            gap: '6px',
            marginTop: '8px'
          }}>
            <div style={{ padding: '6px 4px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', textAlign: 'center' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#64748b' }}>총 건수</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#1e293b' }}>{currentSummaryInvoices.length}</div>
            </div>
            <div style={{ padding: '6px 4px', borderRadius: '8px', background: '#f5f3ff', border: '1px solid #ddd6fe', textAlign: 'center' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#7c3aed' }}>총수량</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#6d28d9' }}>{totalQty.toLocaleString()}</div>
            </div>
            <div style={{ padding: '6px 4px', borderRadius: '8px', background: '#fff7ed', border: '1px solid #ffedd5', textAlign: 'center' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#ea580c' }}>매입액</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#c2410c' }}>{totalPurchases.toLocaleString()}</div>
            </div>
            <div style={{ padding: '6px 4px', borderRadius: '8px', background: '#f0fdf4', border: '1px solid #bbf7d0', textAlign: 'center' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#16a34a' }}>출금액</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#15803d' }}>{totalPaid.toLocaleString()}</div>
            </div>
            <div style={{ padding: '6px 4px', borderRadius: '8px', background: '#fff7ed', border: '1px solid #fed7aa', textAlign: 'center' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 600, color: '#ea580c' }}>잔액(미지급)</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#9a3412' }}>{balance.toLocaleString()}</div>
            </div>
          </div>
        </>
      </div>

      <style>{`
        .inline-edit-input {
          width: 80px;
          padding: 4px 8px;
          border: 1px solid transparent;
          border-radius: 4px;
          text-align: right;
          font-size: 0.9rem;
          background: transparent;
          transition: all 0.2s;
        }
        .inline-edit-input:hover {
          border-color: #cbd5e1;
          background: white;
        }
        .inline-edit-input:focus {
          border-color: #f97316;
          background: white;
          outline: none;
          box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.1);
        }
        .inline-edit-input::-webkit-outer-spin-button,
        .inline-edit-input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .inline-edit-input[type=number] {
          -moz-appearance: textfield;
        }

        .ledger-table th, .ledger-table td {
          padding: 6px 8px !important;
          font-size: 0.84rem !important;
          border-bottom: 1px solid #e2e8f0;
          vertical-align: middle;
        }
        
        .row-carried-forward {
          background-color: #fffbeb !important;
          color: #b45309;
        }
        .row-carried-forward td {
          border-bottom: 2px double #fcd34d !important;
        }
        .row-carried-forward .cell-balance {
          color: #7c2d12 !important;
          font-weight: 700 !important;
        }

        .row-subtotal {
          background-color: #ecfdf5 !important;
          color: #065f46 !important;
          font-weight: 600;
        }
        .row-subtotal td {
          border-top: 1px solid #a7f3d0 !important;
          border-bottom: 2px solid #a7f3d0 !important;
        }
        .row-subtotal .cell-name {
          text-align: center !important;
          font-weight: 700;
        }

        .row-payment {
          background-color: #fcfaff !important;
        }
        .row-payment .cell-name {
          color: #047857 !important; /* Green-700 for 출금 */
          font-weight: 600;
        }
        .row-payment .cell-spec {
          color: #047857 !important;
          font-weight: 500;
        }
        .row-payment .cell-received {
          color: #047857 !important;
          font-weight: 700;
        }

        .row-discount {
          background-color: #fef2f2 !important;
        }
        .row-discount .cell-name {
          color: #dc2626 !important;
          font-weight: 600;
        }
        .row-discount .cell-received {
          color: #dc2626 !important;
          font-weight: 700;
        }

        .text-right {
          text-align: right !important;
        }

        .text-center {
          text-align: center !important;
        }
      `}</style>
    </WindowModal>
  );
};

export default PurchaseLedger;
