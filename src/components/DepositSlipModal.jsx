import React, { useState, useMemo, useEffect } from 'react';
import {
  Wallet, Printer, Trash2, RefreshCw, BookOpen, Landmark, CreditCard,
  Banknote, CheckCircle, X, FileSpreadsheet, Tag, Sparkles, Clock, ListChecks
} from 'lucide-react';
import WindowModal from './WindowModal';
import PartnerSearchInput from './PartnerSearchInput';
import ConfirmDialogModal, { useConfirmDialog } from './common/ConfirmDialogModal';
import { DateNavButton, addDays } from '../utils/dateNavigationUtils';
import { logPermissionViolation } from '../utils/errorLogger';

const getMatchingAccountValue = (targetStr, accounts = []) => {
  if (!targetStr || targetStr === '선택안함' || targetStr === '-') return '';
  const cleanTarget = String(targetStr).trim();
  const targetDigits = cleanTarget.replace(/[^0-9]/g, '');

  for (const acc of accounts) {
    const stdValue = `${acc.bankName} (${acc.accountNumber})`;
    const displayVal = acc.accountAlias
      ? `${acc.bankName} (${acc.accountNumber}) - ${acc.accountAlias}`
      : stdValue;
    const legacyVal = `${acc.bankName} ${acc.accountNumber || ''}`.trim();

    if (cleanTarget === stdValue || cleanTarget === displayVal || cleanTarget === legacyVal) {
      return stdValue;
    }
    const accDigits = String(acc.accountNumber || '').replace(/[^0-9]/g, '');
    if (targetDigits && accDigits && targetDigits === accDigits) {
      return stdValue;
    }
    if (acc.accountNumber && cleanTarget.includes(acc.accountNumber)) {
      return stdValue;
    }
  }
  return cleanTarget;
};

const formatToday = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const DepositSlipModal = ({
  onClose,
  initialData = null,
  salesInvoices = [],
  partners = [],
  accounts = [],
  staffList = [],
  warehouses = [],
  currentUser,
  companySettings,
  onSave,
  onDeleteInvoice,
  onOpenLedger,
  onOpenDepositSlipManagement,
  zIndex = 10200
}) => {
  const todayStr = formatToday();
  const { confirm: openConfirm, dialogProps: confirmDialogProps } = useConfirmDialog();

  const canIssuePastDateDeposit = useMemo(() => {
    if (
      currentUser?.role === 'super_admin' ||
      currentUser?.role === 'admin' ||
      currentUser?.authRole === 'tenant_admin' ||
      currentUser?.authRole === 'platform_admin' ||
      currentUser?.isTenantAdmin === true ||
      currentUser?.isCompanyAdmin === true ||
      currentUser?.userId === 'admin'
    ) {
      return true;
    }
    const staff = (staffList || []).find(s =>
      (currentUser?.userId && s.userId === currentUser.userId) ||
      (currentUser?.id && String(s.id) === String(currentUser.id)) ||
      (currentUser?.name && s.name === currentUser.name)
    ) || currentUser;
    if (staff?.allowPastDateDeposit !== undefined) return Boolean(staff.allowPastDateDeposit);
    if (currentUser?.allowPastDateDeposit !== undefined) return Boolean(currentUser.allowPastDateDeposit);
    if (staff?.permissions?.allowPastDateDeposit !== undefined) return Boolean(staff.permissions.allowPastDateDeposit);
    if (staff?.permissions?.['과거일자 입금전표발행'] !== undefined) return Boolean(staff.permissions['과거일자 입금전표발행']);
    if (currentUser?.permissions?.['과거일자 입금전표발행'] !== undefined) return Boolean(currentUser.permissions['과거일자 입금전표발행']);
    return false;
  }, [currentUser, staffList]);

  const buildFormFromInitial = (init) => {
    const raw = init?.rawInvoice || init || null;
    const isEdit = Boolean(raw && (raw.id || init?.invoiceId || init?.slipId) && init?.isEdit !== false && (
      init?.slipId !== undefined ||
      Number(raw.receivedAmount || 0) > 0 ||
      Number(raw.discount || 0) > 0 ||
      (Array.isArray(raw.paymentList) && raw.paymentList.length > 0)
    ));

    const firstSlip = Array.isArray(raw?.paymentList) && raw.paymentList.length > 0
      ? (init?.slipId ? raw.paymentList.find(p => String(p.id) === String(init.slipId)) || raw.paymentList[0] : raw.paymentList[0])
      : null;

    const rawDate = firstSlip?.date || raw?.date || init?.date || todayStr;
    const safeDate = (!canIssuePastDateDeposit && rawDate < todayStr) ? todayStr : rawDate;

    const partnerName = String(raw?.partner || init?.partner || '').trim();
    const matchedPartner = (partners || []).find(p => (p.name || '').trim() === partnerName);
    const partnerAcc = matchedPartner?.bankAccount && matchedPartner.bankAccount !== '선택안함' && matchedPartner.bankAccount !== '-'
      ? (getMatchingAccountValue(matchedPartner.bankAccount, accounts) || matchedPartner.bankAccount)
      : '';

    const rawAccount = firstSlip?.selectedAccount || raw?.selectedAccount || init?.selectedAccount || partnerAcc || '';
    const cashVal = isEdit ? Number(firstSlip?.cash ?? raw?.payments?.cash ?? init?.cash ?? 0) : 0;
    const accountVal = isEdit ? Number(firstSlip?.account ?? raw?.payments?.account ?? init?.account ?? 0) : 0;
    const cardVal = isEdit ? Number(firstSlip?.card ?? raw?.payments?.card ?? init?.card ?? 0) : 0;
    const billVal = isEdit ? Number(firstSlip?.bill ?? raw?.payments?.bill ?? init?.bill ?? 0) : 0;
    const discVal = isEdit ? Number(firstSlip?.discount ?? raw?.discount ?? init?.discount ?? 0) : 0;

    return {
      isEdit,
      invoiceId: isEdit ? (init?.invoiceId || raw?.id || null) : null,
      slipId: isEdit ? (init?.slipId || firstSlip?.id || null) : null,
      rawInvoice: isEdit ? raw : null,
      date: safeDate,
      partner: partnerName,
      manager: firstSlip?.manager || raw?.manager || init?.manager || currentUser?.name || staffList?.[0]?.name || '',
      warehouse: raw?.warehouse || init?.warehouse || currentUser?.warehouse || warehouses?.[0]?.name || '기본 창고',
      cash: cashVal,
      account: accountVal,
      card: cardVal,
      bill: billVal,
      discount: discVal,
      selectedAccount: getMatchingAccountValue(rawAccount, accounts) || rawAccount || '',
      memo: isEdit ? (firstSlip?.memo || raw?.memo || '입금전표') : (init?.memo || '입금전표')
    };
  };

  const [formData, setFormData] = useState(() => buildFormFromInitial(initialData));
  const [activeMethod, setActiveMethod] = useState('cash');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setFormData(buildFormFromInitial(initialData));
  }, [initialData]);

  const matchedPartner = useMemo(() => {
    const clean = (formData.partner || '').trim();
    if (!clean) return null;
    return (partners || []).find(p => (p.name || '').trim() === clean) || null;
  }, [partners, formData.partner]);

  const previousBalance = useMemo(() => {
    const cleanName = (formData.partner || '').trim();
    if (!cleanName) return 0;

    const initialBal = matchedPartner ? Number(matchedPartner.initialBalance || 0) : 0;
    const targetClientId = matchedPartner ? String(matchedPartner.clientId || matchedPartner._docId || matchedPartner.id || '') : '';

    const txDelta = (salesInvoices || []).reduce((acc, inv) => {
      const samePartner =
        (targetClientId && inv.clientId && String(inv.clientId) === targetClientId) ||
        (inv.partner || '').trim() === cleanName;
      if (!samePartner) return acc;

      const itemsSum = Array.isArray(inv.items)
        ? inv.items.reduce((s, it) => s + (Number(it?.total) || 0), 0)
        : 0;
      const invTotal = inv.totalAmount !== undefined ? Number(inv.totalAmount || 0) : itemsSum;
      let invRec = Number(inv.receivedAmount || 0);
      let invDisc = Number(inv.discount || 0);

      if (formData.isEdit && formData.invoiceId && String(inv.id) === String(formData.invoiceId)) {
        if (formData.slipId && Array.isArray(inv.paymentList) && inv.paymentList.length > 0) {
          const targetSlip = inv.paymentList.find(p => String(p.id) === String(formData.slipId));
          if (targetSlip) {
            invRec = Math.max(0, invRec - (Number(targetSlip.totalAmount) || 0));
            invDisc = Math.max(0, invDisc - (Number(targetSlip.discount) || 0));
          } else {
            return acc;
          }
        } else {
          invRec = 0;
          invDisc = 0;
        }
      }

      return acc + (invTotal - invRec - invDisc);
    }, 0);

    return initialBal + txDelta;
  }, [formData.partner, formData.isEdit, formData.invoiceId, formData.slipId, matchedPartner, salesInvoices]);

  const totalDeposit = (Number(formData.cash) || 0) +
    (Number(formData.account) || 0) +
    (Number(formData.card) || 0) +
    (Number(formData.bill) || 0);
  const discountVal = Number(formData.discount) || 0;
  const remainingBalance = previousBalance - totalDeposit - discountVal;

  const partnerRecentDeposits = useMemo(() => {
    const cleanName = (formData.partner || '').trim();
    if (!cleanName) return [];
    const targetClientId = matchedPartner ? String(matchedPartner.clientId || matchedPartner._docId || matchedPartner.id || '') : '';
    const rows = [];
    (salesInvoices || []).forEach(inv => {
      const samePartner =
        (targetClientId && inv.clientId && String(inv.clientId) === targetClientId) ||
        (inv.partner || '').trim() === cleanName;
      if (!samePartner) return;

      const isPureDep = Boolean(
        inv.isDepositOnly ||
        (!inv.items?.length && (Number(inv.receivedAmount || 0) > 0 || inv.memo === '입금전표' || inv.type === 'deposit'))
      );

      if (Array.isArray(inv.paymentList) && inv.paymentList.length > 0) {
        inv.paymentList.forEach((slip, idx) => {
          const sTotal = Number(slip.totalAmount) || ((Number(slip.cash) || 0) + (Number(slip.account) || 0) + (Number(slip.card) || 0) + (Number(slip.bill) || 0));
          if (sTotal <= 0 && !(Number(slip.discount) > 0)) return;
          rows.push({
            key: `${inv.id}_${slip.id || idx}`,
            invoiceId: inv.id,
            slipId: slip.id || null,
            date: slip.date || inv.date || '',
            totalAmount: sTotal,
            cash: Number(slip.cash || 0),
            account: Number(slip.account || 0),
            card: Number(slip.card || 0),
            bill: Number(slip.bill || 0),
            discount: Number(slip.discount || 0),
            memo: slip.memo || inv.memo || '입금전표',
            selectedAccount: slip.selectedAccount || inv.selectedAccount || '',
            manager: slip.manager || inv.manager || '',
            rawInvoice: inv,
            isPureDeposit: isPureDep
          });
        });
      } else if (isPureDep || Number(inv.receivedAmount || 0) > 0) {
        rows.push({
          key: `${inv.id}_legacy`,
          invoiceId: inv.id,
          slipId: null,
          date: inv.date || '',
          totalAmount: Number(inv.receivedAmount || 0),
          cash: Number(inv.payments?.cash || 0),
          account: Number(inv.payments?.account || 0),
          card: Number(inv.payments?.card || 0),
          bill: Number(inv.payments?.bill || 0),
          discount: Number(inv.discount || 0),
          memo: inv.memo || '입금전표',
          selectedAccount: inv.selectedAccount || '',
          manager: inv.manager || '',
          rawInvoice: inv,
          isPureDeposit: isPureDep
        });
      }
    });
    return rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.invoiceId || 0) - Number(a.invoiceId || 0)).slice(0, 5);
  }, [salesInvoices, formData.partner, matchedPartner]);

  const handleSelectPartner = (p) => {
    const partnerAcc = (p.bankAccount && p.bankAccount !== '선택안함' && p.bankAccount !== '-')
      ? (getMatchingAccountValue(p.bankAccount, accounts) || p.bankAccount)
      : '';
    setFormData(prev => ({
      ...prev,
      partner: p.name,
      selectedAccount: partnerAcc || prev.selectedAccount
    }));
  };

  const handleAmountChange = (field, rawVal) => {
    const cleanStr = String(rawVal || '').replace(/[^0-9]/g, '');
    const num = cleanStr === '' ? 0 : Number(cleanStr);
    setFormData(prev => {
      let nextAcc = prev.selectedAccount;
      if (field === 'account' && num > 0 && !nextAcc) {
        if (matchedPartner?.bankAccount && matchedPartner.bankAccount !== '선택안함' && matchedPartner.bankAccount !== '-') {
          nextAcc = getMatchingAccountValue(matchedPartner.bankAccount, accounts) || matchedPartner.bankAccount;
        } else if (accounts[0]) {
          nextAcc = `${accounts[0].bankName} (${accounts[0].accountNumber})`;
        }
      }
      return { ...prev, [field]: num, selectedAccount: nextAcc };
    });
  };

  const handleQuickAddAmount = (delta) => {
    const targetField = activeMethod || 'cash';
    setFormData(prev => {
      const nextVal = Math.max(0, (Number(prev[targetField]) || 0) + delta);
      let nextAcc = prev.selectedAccount;
      if (targetField === 'account' && nextVal > 0 && !nextAcc && accounts[0]) {
        nextAcc = `${accounts[0].bankName} (${accounts[0].accountNumber})`;
      }
      return { ...prev, [targetField]: nextVal, selectedAccount: nextAcc };
    });
  };

  const handleFillFullBalance = () => {
    const target = Math.max(0, previousBalance);
    if (target <= 0) {
      alert('충당할 미수금 잔액이 없습니다.');
      return;
    }
    const targetField = activeMethod || 'cash';
    setFormData(prev => {
      const cleared = { ...prev, cash: 0, account: 0, card: 0, bill: 0 };
      cleared[targetField] = target;
      if (targetField === 'account' && !cleared.selectedAccount && accounts[0]) {
        cleared.selectedAccount = `${accounts[0].bankName} (${accounts[0].accountNumber})`;
      }
      return cleared;
    });
  };

  const handleNewSlip = () => {
    setFormData(prev => ({
      isEdit: false,
      invoiceId: null,
      slipId: null,
      rawInvoice: null,
      date: todayStr,
      partner: prev.partner || '',
      manager: currentUser?.name || staffList?.[0]?.name || '',
      warehouse: prev.warehouse || warehouses?.[0]?.name || '기본 창고',
      cash: 0,
      account: 0,
      card: 0,
      bill: 0,
      discount: 0,
      selectedAccount: prev.selectedAccount || '',
      memo: '입금전표'
    }));
  };

  const handleSaveSlip = async () => {
    if (!formData.partner || !formData.partner.trim()) {
      alert('거래처를 선택해주세요.');
      return;
    }
    if (!canIssuePastDateDeposit && formData.date < todayStr) {
      alert('과거일자 입금전표발행 및 수정 권한이 없습니다. 당일 또는 미래일자만 발행하거나 수정할 수 있습니다.');
      try {
        logPermissionViolation({
          companyName: currentUser?.companyName || '회원사',
          companyId: currentUser?.companyId || 'unknown',
          action: '과거일자 입금전표 발행/수정',
          reason: '과거일자 입금전표 권한 제한',
          userName: currentUser?.name
        });
      } catch (e) {}
      return;
    }
    if (totalDeposit <= 0 && discountVal <= 0) {
      alert('입금액(현금/계좌/카드/어음) 또는 할인액을 1원 이상 입력해주세요.');
      return;
    }

    setIsSaving(true);
    try {
      const now = new Date();
      const targetId = formData.isEdit && formData.invoiceId ? formData.invoiceId : Date.now();
      const slipPaymentId = formData.slipId || Date.now();
      const chosenManager = formData.manager || currentUser?.name || '';
      const chosenCreator = chosenManager || currentUser?.name || '시스템';
      const targetClientId = matchedPartner ? String(matchedPartner.clientId || matchedPartner._docId || matchedPartner.id || '') : '';

      const newSlip = {
        id: slipPaymentId,
        date: formData.date,
        cash: Number(formData.cash || 0),
        account: Number(formData.account || 0),
        card: Number(formData.card || 0),
        bill: Number(formData.bill || 0),
        discount: discountVal,
        totalAmount: totalDeposit,
        memo: formData.memo || '입금전표',
        selectedAccount: formData.selectedAccount || '',
        manager: chosenManager,
        creator: chosenCreator,
        createdAt: (formData.isEdit && formData.rawInvoice?.createdAt) ? formData.rawInvoice.createdAt : now.toISOString(),
        updatedAt: now.toISOString()
      };

      let slipInvoiceData;
      const baseInvoice = formData.isEdit
        ? (formData.rawInvoice || (salesInvoices || []).find(inv => String(inv.id) === String(formData.invoiceId)) || null)
        : null;

      if (baseInvoice) {
        const safeItems = Array.isArray(baseInvoice.items) ? baseInvoice.items : [];
        const isDepOnly = safeItems.length === 0;
        let curList = Array.isArray(baseInvoice.paymentList) ? [...baseInvoice.paymentList] : [];
        let nextList = [];
        if (formData.slipId && curList.some(p => String(p.id) === String(formData.slipId))) {
          nextList = curList.map(p => String(p.id) === String(formData.slipId) ? newSlip : p);
        } else if (curList.length <= 1) {
          nextList = [newSlip];
        } else {
          nextList = [...curList, newSlip];
        }

        const aggPayments = {
          cash: nextList.reduce((s, p) => s + (Number(p.cash) || 0), 0),
          account: nextList.reduce((s, p) => s + (Number(p.account) || 0), 0),
          card: nextList.reduce((s, p) => s + (Number(p.card) || 0), 0),
          bill: nextList.reduce((s, p) => s + (Number(p.bill) || 0), 0)
        };
        const aggRec = nextList.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
        const aggDisc = nextList.reduce((s, p) => s + (Number(p.discount) || 0), 0);

        slipInvoiceData = {
          ...baseInvoice,
          date: isDepOnly ? formData.date : (baseInvoice.date || formData.date),
          partner: formData.partner.trim(),
          clientId: baseInvoice.clientId || targetClientId,
          partnerId: baseInvoice.partnerId || matchedPartner?.id || null,
          warehouse: baseInvoice.warehouse || formData.warehouse || (warehouses?.[0]?.name || '창고'),
          manager: isDepOnly ? chosenManager : (baseInvoice.manager || chosenManager),
          creator: baseInvoice.creator || chosenCreator,
          items: safeItems,
          totalAmount: isDepOnly ? 0 : safeItems.reduce((sum, it) => sum + (Number(it?.total) || 0), 0),
          paymentList: nextList,
          payments: aggPayments,
          selectedAccount: formData.selectedAccount || baseInvoice.selectedAccount || nextList[0]?.selectedAccount || '',
          receivedAmount: aggRec,
          discount: aggDisc,
          isDepositOnly: isDepOnly,
          type: isDepOnly ? 'deposit' : 'sales',
          memo: isDepOnly ? (formData.memo || baseInvoice.memo || '입금전표') : (baseInvoice.memo || ''),
          updatedAt: now.toISOString()
        };
      } else {
        slipInvoiceData = {
          id: targetId,
          date: formData.date,
          partner: formData.partner.trim(),
          clientId: targetClientId,
          partnerId: matchedPartner?.id || null,
          warehouse: formData.warehouse || (warehouses?.[0]?.name || '기본 창고'),
          manager: chosenManager,
          creator: chosenCreator,
          items: [],
          totalAmount: 0,
          receivedAmount: totalDeposit,
          discount: discountVal,
          payments: {
            cash: Number(formData.cash || 0),
            account: Number(formData.account || 0),
            card: Number(formData.card || 0),
            bill: Number(formData.bill || 0)
          },
          paymentList: [newSlip],
          selectedAccount: formData.selectedAccount || '',
          isDepositOnly: true,
          memo: formData.memo || '입금전표',
          type: 'deposit',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        };
      }

      if (onSave) {
        const saved = await onSave(slipInvoiceData, false);
        if (saved !== null) {
          alert(`[입금전표] ${formData.partner} 거래처에 ${totalDeposit.toLocaleString()}원이 ${formData.isEdit ? '수정 저장' : '발행 및 저장'}되었습니다.`);
          onClose && onClose();
        }
      }
    } catch (err) {
      console.error('모바일 입금전표 저장 오류:', err);
      alert('입금전표 저장 중 오류가 발생했습니다: ' + (err?.message || err));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCurrentSlip = async () => {
    if (!formData.isEdit || !formData.invoiceId) return;
    if (!canIssuePastDateDeposit && formData.date < todayStr) {
      alert('과거일자 입금전표 삭제 권한이 없습니다.');
      return;
    }
    const confirmed = await openConfirm({
      title: '입금전표 삭제 확인',
      message: `[${formData.partner}] ${formData.date} 입금전표(${totalDeposit.toLocaleString()}원)를 삭제하시겠습니까?`,
      confirmText: '삭제',
      cancelText: '취소',
      variant: 'danger'
    });
    if (!confirmed) return;

    try {
      const raw = formData.rawInvoice || (salesInvoices || []).find(inv => String(inv.id) === String(formData.invoiceId));
      if (raw && Array.isArray(raw.items) && raw.items.length > 0 && Array.isArray(raw.paymentList) && formData.slipId) {
        const nextList = raw.paymentList.filter(p => String(p.id) !== String(formData.slipId));
        const aggPayments = {
          cash: nextList.reduce((s, p) => s + (Number(p.cash) || 0), 0),
          account: nextList.reduce((s, p) => s + (Number(p.account) || 0), 0),
          card: nextList.reduce((s, p) => s + (Number(p.card) || 0), 0),
          bill: nextList.reduce((s, p) => s + (Number(p.bill) || 0), 0)
        };
        const updated = {
          ...raw,
          paymentList: nextList,
          payments: aggPayments,
          receivedAmount: nextList.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0),
          discount: nextList.reduce((s, p) => s + (Number(p.discount) || 0), 0),
          updatedAt: new Date().toISOString()
        };
        await onSave(updated, false);
      } else if (onDeleteInvoice) {
        const ok = await onDeleteInvoice(formData.invoiceId);
        if (ok === false) return;
      }
      onClose && onClose();
    } catch (err) {
      alert('삭제 처리 중 오류가 발생했습니다: ' + (err?.message || err));
    }
  };

  const handlePrintDepositReceipt = () => {
    const win = window.open('', '_blank', 'width=420,height=740');
    if (!win) {
      alert('팝업 차단을 해제한 뒤 다시 시도해 주세요.');
      return;
    }
    const compName = companySettings?.name || currentUser?.companyName || '공급자';
    const html = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>입금전표 영수증 - ${formData.partner || '미지정'}</title>
<style>
  * { box-sizing: border-box; font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; }
  body { margin: 0; padding: 16px; background: #f8fafc; color: #0f172a; }
  .sheet { background: #fff; border: 2px solid #047857; border-radius: 10px; padding: 18px; }
  .title { font-size: 18px; font-weight: 900; color: #065f46; border-bottom: 2px solid #047857; padding-bottom: 8px; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
  th { background: #ecfdf5; color: #065f46; text-align: left; width: 105px; }
  .num { text-align: right; font-weight: 800; }
  .actions { text-align: center; margin-top: 14px; }
  .btn { padding: 10px 20px; background: #047857; color: #fff; border: none; border-radius: 6px; font-weight: 800; }
  @media print { body { padding: 0; background: #fff; } .actions { display: none; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="title">입금전표 영수증</div>
    <table>
      <tr><th>발행처</th><td>${compName}</td></tr>
      <tr><th>입금일자</th><td>${formData.date}</td></tr>
      <tr><th>거래처명</th><td><strong>${formData.partner || '미지정'}</strong></td></tr>
      <tr><th>담당자</th><td>${formData.manager || '-'}</td></tr>
      <tr><th>입금 전 미수</th><td class="num">${previousBalance.toLocaleString()} 원</td></tr>
      <tr><th>현금 입금</th><td class="num">${Number(formData.cash || 0).toLocaleString()} 원</td></tr>
      <tr><th>계좌 이체</th><td class="num">${Number(formData.account || 0).toLocaleString()} 원</td></tr>
      <tr><th>카드 수금</th><td class="num">${Number(formData.card || 0).toLocaleString()} 원</td></tr>
      <tr><th>어음 수금</th><td class="num">${Number(formData.bill || 0).toLocaleString()} 원</td></tr>
      <tr><th>할인(D.C)</th><td class="num" style="color:#dc2626;">-${discountVal.toLocaleString()} 원</td></tr>
      <tr><th>금회 입금 합계</th><td class="num" style="color:#059669;font-size:15px;">${totalDeposit.toLocaleString()} 원</td></tr>
      <tr><th>정산 후 잔액</th><td class="num" style="color:${remainingBalance > 0 ? '#dc2626' : '#059669'};">${remainingBalance.toLocaleString()} 원</td></tr>
      <tr><th>입금 계좌</th><td>${formData.selectedAccount || '-'}</td></tr>
      <tr><th>메모</th><td>${formData.memo || '입금전표'}</td></tr>
    </table>
  </div>
  <div class="actions"><button class="btn" onclick="window.print()">인쇄하기</button></div>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const methodCards = [
    { key: 'cash', label: '현금', color: '#059669', bg: '#ecfdf5', border: '#a7f3d0', Icon: Banknote },
    { key: 'account', label: '계좌', color: '#0284c7', bg: '#f0f9ff', border: '#bae6fd', Icon: Landmark },
    { key: 'card', label: '카드', color: '#7c3aed', bg: '#f5f3ff', border: '#ddd6fe', Icon: CreditCard },
    { key: 'bill', label: '어음', color: '#d97706', bg: '#fffbeb', border: '#fde68a', Icon: FileSpreadsheet }
  ];

  return (
    <WindowModal
      title={formData.isEdit ? '입금전표 수정' : '입금전표 발행'}
      onClose={onClose}
      zIndex={zIndex}
      contentPadding="0"
    >
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f8fafc' }}>
        {/* 1. Mobile Emerald Treasury Header */}
        <div style={{
          background: 'linear-gradient(135deg, #065f46 0%, #047857 55%, #0f766e 100%)',
          padding: '12px 14px',
          color: '#ffffff',
          flexShrink: 0
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Wallet size={20} color="#ffffff" />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '1.05rem', fontWeight: 900 }}>
                    {formData.isEdit ? '입금전표 수정' : '입금전표 발행'}
                  </span>
                  <span style={{
                    fontSize: '0.68rem',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: formData.isEdit ? '#fef3c7' : '#d1fae5',
                    color: formData.isEdit ? '#92400e' : '#065f46'
                  }}>
                    {formData.isEdit ? '수정' : '수금전용'}
                  </span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <button
                type="button"
                onClick={handleNewSlip}
                style={{
                  padding: '5px 9px',
                  borderRadius: '6px',
                  border: '1px solid rgba(255,255,255,0.35)',
                  background: 'rgba(255,255,255,0.14)',
                  color: '#fff',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <RefreshCw size={12} /> 새입금
              </button>
              {onOpenDepositSlipManagement && (
                <button
                  type="button"
                  onClick={onOpenDepositSlipManagement}
                  style={{
                    padding: '5px 9px',
                    borderRadius: '6px',
                    border: '1px solid rgba(255,255,255,0.35)',
                    background: 'rgba(255,255,255,0.14)',
                    color: '#fff',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px'
                  }}
                >
                  <ListChecks size={12} /> 입금관리
                </button>
              )}
              {formData.isEdit && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentSlip}
                  style={{
                    padding: '5px 8px',
                    borderRadius: '6px',
                    border: '1px solid rgba(254,202,202,0.7)',
                    background: 'rgba(220,38,38,0.35)',
                    color: '#fff',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px'
                  }}
                >
                  <Trash2 size={12} /> 삭제
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Scrollable Stacked Mobile Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Meta Card: 일자, 담당자, 거래처 */}
          <div style={{ background: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#065f46', marginBottom: '4px' }}>입금 일자</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                  <DateNavButton
                    direction="prev"
                    onClick={() => {
                      const nextDate = addDays(formData.date, -1);
                      if (!canIssuePastDateDeposit && nextDate < todayStr) {
                        alert('과거일자 입금전표발행 권한이 없습니다.');
                        return;
                      }
                      setFormData(prev => ({ ...prev, date: nextDate }));
                    }}
                  />
                  <input
                    type="date"
                    value={formData.date}
                    min={!canIssuePastDateDeposit ? todayStr : undefined}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      if (!canIssuePastDateDeposit && nextDate < todayStr) {
                        alert('과거일자 입금전표발행 권한이 없습니다.');
                        return;
                      }
                      setFormData(prev => ({ ...prev, date: nextDate }));
                    }}
                    style={{ width: '100%', padding: '6px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.82rem', fontWeight: 700 }}
                  />
                  <DateNavButton
                    direction="next"
                    onClick={() => setFormData(prev => ({ ...prev, date: addDays(prev.date, 1) }))}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#065f46', marginBottom: '4px' }}>담당자</label>
                <select
                  value={formData.manager}
                  onChange={(e) => setFormData(prev => ({ ...prev, manager: e.target.value }))}
                  style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.82rem', fontWeight: 700, background: '#fff' }}
                >
                  <option value="">담당자 선택</option>
                  {(staffList || []).map(s => (
                    <option key={s.id || s.userId || s.name} value={s.name}>{s.name}</option>
                  ))}
                  {formData.manager && !(staffList || []).some(s => s.name === formData.manager) && (
                    <option value={formData.manager}>{formData.manager}</option>
                  )}
                </select>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#065f46' }}>거래처</label>
                {formData.partner && (
                  <span style={{ fontSize: '0.72rem', fontWeight: 800, color: previousBalance > 0 ? '#dc2626' : '#059669' }}>
                    미수금: {previousBalance.toLocaleString()}원
                  </span>
                )}
              </div>
              <PartnerSearchInput
                partners={partners}
                value={formData.partner}
                onChange={(val) => setFormData(prev => ({ ...prev, partner: val }))}
                onSelectPartner={handleSelectPartner}
                placeholder="거래처 검색..."
                filterType="all"
              />
            </div>
          </div>

          {/* 결제수단별 수금 입력 카드 */}
          <div style={{ background: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '6px' }}>
              <span style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a' }}>수금액 입력</span>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleFillFullBalance}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #059669', background: '#ecfdf5', color: '#047857', fontSize: '0.72rem', fontWeight: 800 }}
                >
                  전액 ({Math.max(0, previousBalance).toLocaleString()}원)
                </button>
                {[10000, 50000, 100000].map(u => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => handleQuickAddAmount(u)}
                    style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: '0.72rem', fontWeight: 700 }}
                  >
                    +{(u / 10000)}만
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setFormData(prev => ({ ...prev, cash: 0, account: 0, card: 0, bill: 0, discount: 0 }))}
                  style={{ padding: '4px 7px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', fontSize: '0.72rem', fontWeight: 700 }}
                >
                  초기화
                </button>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              {methodCards.map(({ key, label, color, bg, border, Icon }) => {
                const isActive = activeMethod === key;
                const val = Number(formData[key] || 0);
                return (
                  <div
                    key={key}
                    onClick={() => setActiveMethod(key)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: val > 0 ? bg : '#f8fafc',
                      border: isActive ? `2px solid ${color}` : `1px solid ${val > 0 ? border : '#e2e8f0'}`
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.76rem', fontWeight: 800, color, marginBottom: '4px' }}>
                      <Icon size={13} /> {label}
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={val ? val.toLocaleString() : ''}
                      onChange={(e) => handleAmountChange(key, e.target.value)}
                      onFocus={(e) => { setActiveMethod(key); e.target.select(); }}
                      placeholder="0"
                      style={{ width: '100%', padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', textAlign: 'right', fontWeight: 800, fontSize: '0.92rem' }}
                    />
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#0369a1', marginBottom: '4px' }}>입금 통장</label>
                <select
                  value={formData.selectedAccount || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, selectedAccount: e.target.value }))}
                  style={{ width: '100%', padding: '7px 6px', borderRadius: '6px', border: '1px solid #7dd3fc', background: '#fff', fontSize: '0.78rem', fontWeight: 700 }}
                >
                  <option value="">미선택</option>
                  {(accounts || []).map(acc => {
                    const stdVal = `${acc.bankName} (${acc.accountNumber})`;
                    const displayVal = acc.accountAlias ? `${acc.bankName} (${acc.accountNumber}) - ${acc.accountAlias}` : stdVal;
                    return (
                      <option key={acc._docId || acc.id || acc.accountNumber} value={stdVal}>{displayVal}</option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 800, color: '#be123c', marginBottom: '4px' }}>현장 할인 (D.C)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formData.discount ? Number(formData.discount).toLocaleString() : ''}
                  onChange={(e) => handleAmountChange('discount', e.target.value)}
                  onFocus={(e) => e.target.select()}
                  placeholder="0"
                  style={{ width: '100%', padding: '7px 8px', borderRadius: '6px', border: '1px solid #fda4af', background: '#fff', textAlign: 'right', fontWeight: 800, color: '#dc2626' }}
                />
              </div>
            </div>

            <div style={{ marginTop: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', flexWrap: 'wrap', gap: '4px' }}>
                <label style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Tag size={12} color="#047857" /> 적요 / 메모
                </label>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {['입금전표', '외상수금', '선입금'].map(chip => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setFormData(prev => ({ ...prev, memo: chip }))}
                      style={{
                        padding: '2px 7px',
                        borderRadius: '999px',
                        border: formData.memo === chip ? '1px solid #047857' : '1px solid #cbd5e1',
                        background: formData.memo === chip ? '#ecfdf5' : '#fff',
                        color: formData.memo === chip ? '#065f46' : '#475569',
                        fontSize: '0.7rem',
                        fontWeight: 700
                      }}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={formData.memo}
                onChange={(e) => setFormData(prev => ({ ...prev, memo: e.target.value }))}
                placeholder="입금 메모..."
                style={{ width: '100%', padding: '7px 10px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.84rem', boxSizing: 'border-box' }}
              />
            </div>
          </div>

          {/* 실시간 미수금 정산 카드 */}
          <div style={{ background: '#ffffff', borderRadius: '12px', border: '2px solid #10b981', overflow: 'hidden' }}>
            <div style={{ background: '#ecfdf5', padding: '9px 12px', borderBottom: '1px dashed #6ee7b7', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 900, color: '#065f46', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Sparkles size={14} color="#059669" /> 실시간 정산 요약
              </span>
              {onOpenLedger && (
                <button
                  type="button"
                  onClick={() => onOpenLedger(formData.partner, formData.date)}
                  style={{ padding: '2px 8px', borderRadius: '5px', border: '1px solid #6ee7b7', background: '#fff', color: '#065f46', fontSize: '0.72rem', fontWeight: 700 }}
                >
                  매출원장
                </button>
              )}
            </div>
            <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.84rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>입금 전 미수금</span>
                <strong>{previousBalance.toLocaleString()}원</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#065f46', fontWeight: 800 }}>금회 총 입금액</span>
                <strong style={{ color: '#059669', fontSize: '1.05rem' }}>{totalDeposit.toLocaleString()}원</strong>
              </div>
              {discountVal > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#be123c' }}>현장 할인</span>
                  <strong style={{ color: '#dc2626' }}>-{discountVal.toLocaleString()}원</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed #cbd5e1', paddingTop: '6px' }}>
                <span style={{ fontWeight: 800 }}>정산 후 잔액</span>
                <strong style={{ color: remainingBalance > 0 ? '#dc2626' : '#059669', fontSize: '1.08rem' }}>
                  {remainingBalance.toLocaleString()}원
                </strong>
              </div>
            </div>
          </div>

          {/* 최근 입금 이력 */}
          {partnerRecentDeposits.length > 0 && (
            <div style={{ background: '#ffffff', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '10px 12px' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#334155', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Clock size={13} color="#047857" /> 최근 입금 이력
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                {partnerRecentDeposits.map(row => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => setFormData(buildFormFromInitial({ ...row, isEdit: true }))}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 8px',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      background: '#f8fafc',
                      textAlign: 'left'
                    }}
                  >
                    <span style={{ fontSize: '0.75rem', color: '#334155', fontWeight: 700 }}>{row.date} · {row.memo}</span>
                    <span style={{ fontSize: '0.8rem', color: '#059669', fontWeight: 900 }}>{row.totalAmount.toLocaleString()}원</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 3. Mobile Sticky Bottom Action Bar */}
        <div style={{
          padding: '10px 12px',
          background: '#ffffff',
          borderTop: '1px solid #cbd5e1',
          display: 'flex',
          gap: '8px',
          flexShrink: 0
        }}>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleSaveSlip}
            style={{
              flex: 2,
              height: '44px',
              borderRadius: '8px',
              border: 'none',
              background: 'linear-gradient(135deg, #059669 0%, #047857 100%)',
              color: '#ffffff',
              fontWeight: 800,
              fontSize: '0.92rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px'
            }}
          >
            <CheckCircle size={16} />
            {isSaving ? '저장 중...' : (formData.isEdit ? '수정 저장' : '입금전표 발행')}
          </button>
          <button
            type="button"
            onClick={handlePrintDepositReceipt}
            style={{
              flex: 1,
              height: '44px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#f8fafc',
              color: '#334155',
              fontWeight: 800,
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px'
            }}
          >
            <Printer size={15} /> 출력
          </button>
        </div>
      </div>
      <ConfirmDialogModal {...confirmDialogProps} />
    </WindowModal>
  );
};

export default DepositSlipModal;
