import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { Box, Printer, Download, Plus, Edit2, Trash2, RefreshCw, ChevronUp, ChevronDown, CheckCircle2 } from 'lucide-react';
import WindowModal from './WindowModal';
import WarehouseRegistration from './WarehouseRegistration';
import { exportToExcel, formatDataForExcel } from '../utils/excelUtils';
import { saveBundle, filterBundleListForCompany } from '../utils/bundleSyncManager';
import { canWriteBundle, prepareSessionScope } from '../auth/sessionScope';
import { hasProductWritePermission } from '../utils/productSaveUtils';
import { withoutSecrets } from '../auth/sanitize';
import HelpTooltip from './common/HelpTooltip';
import './Warehouse.css';

const WarehouseManagement = ({ onClose, warehouses = [], setWarehouses, currentUser, staffList = [], setStaffList, vehicles = [], setVehicles, logOperation }) => {
  const [toastMsg, setToastMsg] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [isRegistrationOpen, setIsRegistrationOpen] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState(null);
  const [hideUnmanaged, setHideUnmanaged] = useState(() => {
    try {
      const saved = localStorage.getItem('linkerx_warehouse_hide_unmanaged');
      return saved !== 'false';
    } catch (e) {
      return true;
    }
  });

  const hasWritePermission = () =>
    hasProductWritePermission(currentUser, currentUser?.companyId, canWriteBundle, 'warehouses');

  const ensureWarehouseWriteScope = async (companyId) => {
    if (!companyId || companyId === 'default' || companyId === 'default_company') {
      throw new Error('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
    }
    if (!canWriteBundle(companyId, 'warehouses') && hasWritePermission()) {
      await prepareSessionScope(currentUser);
    }
  };

  // 창고 목록을 order(sequence) 순으로 정렬
  const sortedWarehouses = useMemo(() => {
    if (!Array.isArray(warehouses)) return [];
    return [...warehouses].sort((a, b) => {
      const orderA = a.order !== undefined && a.order !== null ? Number(a.order) : (a.sequence !== undefined ? Number(a.sequence) : 9999);
      const orderB = b.order !== undefined && b.order !== null ? Number(b.order) : (b.sequence !== undefined ? Number(b.sequence) : 9999);
      if (orderA !== orderB) return orderA - orderB;
      if (a.isMain && !b.isMain) return -1;
      if (!a.isMain && b.isMain) return 1;
      return (a.name || '').localeCompare(b.name || '', 'ko');
    });
  }, [warehouses]);

  // 컴포넌트 마운트 시 테넌트 번들 기준 창고 초기화 (직접 Firestore 컬렉션 조회 차단 환경 대응)
  useEffect(() => {
    let isMounted = true;
    const ensureDefaultWarehouse = async () => {
      try {
        const companyId = currentUser?.companyId;
        if (!companyId || companyId === 'default' || companyId === 'default_company' || companyId === 'linker_x_hq' || window.__isResettingData) return;
        if (localStorage.getItem(`bundle_reconciled_warehouses_${companyId}`) === 'true' && (!warehouses || warehouses.length === 0)) {
          return;
        }
        const currentScoped = filterBundleListForCompany(companyId, 'warehouses', warehouses || []);
        if (isMounted && currentScoped.length === 0 && hasWritePermission()) {
          if (!canWriteBundle(companyId, 'warehouses')) {
            await prepareSessionScope(currentUser);
          }
          const defaultWH = {
            id: 'wh_default',
            _docId: `${companyId}_wh_default`,
            name: '기본 창고',
            code: 'WH01',
            isMain: true,
            companyId,
            manager: currentUser?.name || '대표자',
            phone: currentUser?.phone || '',
            location: '본사',
            order: 1,
            sequence: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          await saveBundle(companyId, 'warehouses', [defaultWH]);
          if (setWarehouses && isMounted) setWarehouses([defaultWH]);
          localStorage.setItem(`warehouses_${companyId}`, JSON.stringify([defaultWH]));
        }
      } catch (err) {
        console.warn('Auto default warehouse init failed:', err);
      }
    };

    ensureDefaultWarehouse();
    return () => { isMounted = false; };
  }, [currentUser?.companyId]);

  // 순서 변경 함수
  const handleReorder = async (fromIdx, toIdx) => {
    if (fromIdx === null || fromIdx === undefined || toIdx === null || toIdx === undefined || fromIdx === toIdx) return;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= sortedWarehouses.length || toIdx >= sortedWarehouses.length) return;

    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정 권한이 없습니다.');
      return;
    }

    const nextList = [...sortedWarehouses];
    const [movedWh] = nextList.splice(fromIdx, 1);
    nextList.splice(toIdx, 0, movedWh);

    const reorderedList = nextList.map((wh, idx) => ({
      ...wh,
      order: idx + 1,
      sequence: idx + 1,
      updatedAt: new Date().toISOString()
    }));

    const companyId = currentUser?.companyId;
    if (!companyId) return;
    try {
      await ensureWarehouseWriteScope(companyId);
      const safeReordered = withoutSecrets(filterBundleListForCompany(companyId, 'warehouses', reorderedList));
      await saveBundle(companyId, 'warehouses', safeReordered);
      if (setWarehouses) setWarehouses(safeReordered);
      localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(safeReordered));
    } catch (err) {
      console.error('Warehouse reorder save error:', err);
      alert('창고 순서 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
      return;
    }

    if (logOperation) {
      await logOperation({
        category: '수정',
        subCategory: '창고',
        type: '순서변경',
        title: `창고 순서 변경 (${movedWh.name} ➔ ${toIdx + 1}번)`,
        detail: `창고 [${movedWh.name}] 순서를 ${toIdx + 1}번째로 변경`,
        user: currentUser?.name || '시스템',
        targetId: String(movedWh._docId || movedWh.id)
      });
    }

    setToastMsg(`창고 순서가 변경되었습니다. (${movedWh.name} ➔ ${toIdx + 1}번째)`);
    setTimeout(() => setToastMsg(''), 2500);
  };

  const handleMoveUp = (index) => {
    if (index > 0) handleReorder(index, index - 1);
  };

  const handleMoveDown = (index) => {
    if (index < sortedWarehouses.length - 1) handleReorder(index, index + 1);
  };

  const handleToggleMainWarehouse = async (targetWh) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    try {
      const companyId = currentUser?.companyId;
      await ensureWarehouseWriteScope(companyId);
      const targetDocId = targetWh._docId || String(targetWh.id);
      const nextIsMain = !targetWh.isMain;
      const updatedAt = new Date().toISOString();

      const nextWarehouses = withoutSecrets(
        filterBundleListForCompany(
          companyId,
          'warehouses',
          (warehouses || []).map(w => {
            const isTarget = String(w._docId || w.id) === String(targetDocId);
            if (isTarget) return { ...w, isMain: nextIsMain, updatedAt };
            if (nextIsMain) return { ...w, isMain: false, updatedAt };
            return w;
          })
        )
      );

      await saveBundle(companyId, 'warehouses', nextWarehouses);
      if (setWarehouses) setWarehouses(nextWarehouses);
      localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(nextWarehouses));
    } catch (err) {
      console.error('Toggle main warehouse error:', err);
      alert('메인창고 설정 중 오류가 발생했습니다: ' + (err?.message || ''));
    }
  };

  const handleToggleUnmanaged = async (targetWh) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정 권한이 없습니다.');
      return;
    }
    try {
      const companyId = currentUser?.companyId;
      await ensureWarehouseWriteScope(companyId);
      const targetDocId = targetWh._docId || String(targetWh.id);
      const isCurrentlyUnmanaged = targetWh.isUnmanaged === true || targetWh.status === '관리안함' || targetWh.isActive === false;
      const nextIsUnmanaged = !isCurrentlyUnmanaged;

      const updateData = {
        isUnmanaged: nextIsUnmanaged,
        isActive: !nextIsUnmanaged,
        status: nextIsUnmanaged ? '관리안함' : '정상',
        updatedAt: new Date().toISOString()
      };

      if (nextIsUnmanaged && targetWh.isMain) {
        updateData.isMain = false;
      }

      const nextWarehouses = withoutSecrets(
        filterBundleListForCompany(
          companyId,
          'warehouses',
          (warehouses || []).map(w => {
            if (String(w._docId || w.id) === String(targetDocId)) {
              return { ...w, ...updateData };
            }
            return w;
          })
        )
      );

      await saveBundle(companyId, 'warehouses', nextWarehouses);
      if (setWarehouses) setWarehouses(nextWarehouses);
      localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(nextWarehouses));

      if (logOperation) {
        await logOperation({
          category: '수정',
          subCategory: '창고',
          type: '상태변경',
          title: `창고 상태 변경 (${targetWh.name} ➔ ${nextIsUnmanaged ? '관리안함' : '정상'})`,
          detail: `창고 [${targetWh.name}] 관리안함 여부: ${nextIsUnmanaged ? '설정' : '해제'}`,
          user: currentUser?.name || '시스템',
          targetId: String(targetDocId)
        });
      }

      setToastMsg(`창고가 [${nextIsUnmanaged ? '관리안함' : '정상(관리)'}] 상태로 변경되었습니다.`);
      setTimeout(() => setToastMsg(''), 2500);
    } catch (err) {
      console.error('Toggle unmanaged error:', err);
      alert('창고 상태 변경 중 오류가 발생했습니다: ' + (err.message || ''));
    }
  };

  const filteredWarehouses = sortedWarehouses.filter(w => {
    const isUnmanaged = w.isUnmanaged === true || w.status === '관리안함' || w.isActive === false;
    if (hideUnmanaged && isUnmanaged) return false;
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    const assignedStaff = staffList.filter(s => s.warehouse === w.name).map(s => s.name.toLowerCase()).join(' ');
    return (w.name && w.name.toLowerCase().includes(term)) ||
           assignedStaff.includes(term) ||
           (w.manager && w.manager.toLowerCase().includes(term)) ||
           (w.address && w.address.toLowerCase().includes(term)) ||
           (w.memo && w.memo.toLowerCase().includes(term));
  });

  const handleSaveWarehouse = async (whData) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return false;
    }
    try {
      const companyId = currentUser?.companyId;
      await ensureWarehouseWriteScope(companyId);
      const docId = editingWarehouse?._docId || (editingWarehouse?.id ? String(editingWarehouse.id) : String(Date.now()));
      const safeWhId = editingWarehouse?.id ?? (isNaN(Number(docId)) ? docId : Number(docId));
      const nowIso = new Date().toISOString();

      const isVeh = !!(editingWarehouse?.isVehicle || editingWarehouse?.vehicleId || String(docId).startsWith('wh_veh_') || editingWarehouse?.name?.startsWith('[차량]'));
      const vId = editingWarehouse?.vehicleId || (String(docId).startsWith('wh_veh_') ? String(docId).replace('wh_veh_', '') : null);

      const isUnmanaged = whData.isUnmanaged === true;
      const finalData = {
        ...(editingWarehouse || {}),
        ...whData,
        id: safeWhId,
        _docId: docId,
        isUnmanaged,
        isActive: !isUnmanaged,
        status: isUnmanaged ? '관리안함' : '정상',
        color: whData.color || editingWarehouse?.color || '#3b82f6',
        companyId,
        order: editingWarehouse?.order ?? editingWarehouse?.sequence ?? (warehouses.length + 1),
        sequence: editingWarehouse?.sequence ?? editingWarehouse?.order ?? (warehouses.length + 1),
        updatedAt: nowIso
      };

      if (isVeh) {
        finalData.isVehicle = true;
        if (vId) finalData.vehicleId = isNaN(Number(vId)) ? vId : Number(vId);
      }

      const isNew = !editingWarehouse && !warehouses.some(w => String(w._docId || w.id) === String(docId));
      let nextWarehouses = isNew
        ? [...warehouses, finalData]
        : warehouses.map(w => String(w._docId || w.id) === String(docId) ? { ...w, ...finalData } : w);

      if (whData.isMain) {
        nextWarehouses = nextWarehouses.map(w =>
          String(w._docId || w.id) === String(docId) ? { ...w, isMain: true, updatedAt: nowIso } : { ...w, isMain: false, updatedAt: nowIso }
        );
      }

      nextWarehouses = withoutSecrets(filterBundleListForCompany(companyId, 'warehouses', nextWarehouses));

      nextWarehouses.sort((a, b) => {
        const orderA = a.order !== undefined && a.order !== null ? Number(a.order) : (a.sequence !== undefined ? Number(a.sequence) : 9999);
        const orderB = b.order !== undefined && b.order !== null ? Number(b.order) : (b.sequence !== undefined ? Number(b.sequence) : 9999);
        return orderA - orderB;
      });

      await saveBundle(companyId, 'warehouses', nextWarehouses);

      if (isVeh && vId && Array.isArray(vehicles) && vehicles.length > 0) {
        const nextVehicles = withoutSecrets(
          filterBundleListForCompany(
            companyId,
            'vehicles',
            vehicles.map(v => String(v.id ?? v._docId) === String(vId) ? { ...v, color: finalData.color, updatedAt: nowIso } : v)
          )
        );
        try {
          await saveBundle(companyId, 'vehicles', nextVehicles);
          if (setVehicles) setVehicles(nextVehicles);
          localStorage.setItem(`vehicles_${companyId}`, JSON.stringify(nextVehicles));
        } catch (vehErr) {
          console.warn('Linked vehicle color bundle sync warning:', vehErr);
        }
      }

      if (setWarehouses) setWarehouses(nextWarehouses);
      localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(nextWarehouses));

      if (logOperation) {
        try {
          await logOperation({
            category: isNew ? '등록' : '수정',
            subCategory: '창고',
            type: isNew ? '등록' : '수정',
            title: isNew ? `창고 등록 (${finalData.name})` : `창고 수정 (${finalData.name})`,
            detail: `창고명: ${finalData.name} | 담당자: ${finalData.manager || '-'} | 주소: ${finalData.address || '-'}`,
            user: currentUser?.name || '시스템',
            targetId: String(docId)
          });
        } catch (logErr) {
          console.warn('Warehouse save log warning:', logErr);
        }
      }

      setIsRegistrationOpen(false);
      return true;
    } catch (err) {
      console.error('Warehouse save error:', err);
      alert('창고 정보 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
      return false;
    }
  };

  const handleDeleteWarehouse = async (wh) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    if (!window.confirm('정말 삭제하시겠습니까?')) return;
    try {
      const companyId = currentUser?.companyId;
      await ensureWarehouseWriteScope(companyId);
      const docId = typeof wh === 'object' ? (wh._docId || String(wh.id)) : String(wh);

      const nextWarehouses = withoutSecrets(
        filterBundleListForCompany(
          companyId,
          'warehouses',
          (warehouses || [])
            .filter(w => String(w._docId || w.id) !== String(docId))
            .map((w, idx) => ({ ...w, order: idx + 1, sequence: idx + 1 }))
        )
      );

      await saveBundle(companyId, 'warehouses', nextWarehouses);
      if (setWarehouses) setWarehouses(nextWarehouses);
      localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(nextWarehouses));

      if (logOperation) {
        try {
          await logOperation({
            category: '삭제',
            subCategory: '창고',
            type: '삭제',
            title: `창고 삭제 (${wh.name || '창고'})`,
            detail: `창고명: ${wh.name || '-'} | 담당자: ${wh.manager || '-'}`,
            user: currentUser?.name || '시스템',
            targetId: String(docId)
          });
        } catch (logErr) {
          console.warn('Warehouse delete log warning:', logErr);
        }
      }
    } catch (err) {
      console.error('Warehouse delete error:', err);
      alert('창고 삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
    }
  };

  const handleExcelExport = () => {
    const columnMap = {
      order: '순서',
      name: '창고명',
      address: '주소',
      memo: '메모',
      isMain: '메인창고여부'
    };
    const formattedData = formatDataForExcel(sortedWarehouses, columnMap);
    exportToExcel(formattedData, '창고목록');
  };

  const handleOpenRegistration = () => {
    setEditingWarehouse(null);
    setIsRegistrationOpen(true);
  };

  const handleEditWarehouse = (wh) => {
    setEditingWarehouse(wh);
    setIsRegistrationOpen(true);
  };

  return (
    <>
      <WindowModal title="창고관리" onClose={onClose} width="100%">
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          flex: '1 1 0%',
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
          padding: '10px 10px 80px 10px',
          position: 'relative'
        }}>
          
          {toastMsg && (
            <div style={{
              position: 'absolute',
              top: '12px',
              left: '50%',
              transform: 'translateX(-50%)',
              backgroundColor: '#10b981',
              color: '#ffffff',
              padding: '6px 16px',
              borderRadius: '20px',
              fontWeight: 700,
              fontSize: '0.8rem',
              boxShadow: '0 4px 12px rgba(16, 185, 129, 0.35)',
              zIndex: 1000,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap'
            }}>
              <CheckCircle2 size={15} /> {toastMsg}
            </div>
          )}

          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'nowrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Box color="#3b82f6" size={18} strokeWidth={2.2} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#f8fafc', margin: 0, whiteSpace: 'nowrap' }}>창고 관리</h2>
                <HelpTooltip
                  title="창고 순서 및 정보 관리"
                  text="물류 거점 및 차량 창고를 등록하고 ▲/▼ 버튼으로 표시 순서를 관리합니다."
                  size={14}
                />
              </div>
            </div>
            
            <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
              <button 
                onClick={handleOpenRegistration}
                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', fontSize: '0.75rem', fontWeight: 700, borderRadius: '6px', border: 'none', background: '#3b82f6', color: '#fff', cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: '0 2px 4px rgba(59, 130, 246, 0.2)' }}
              >
                <Plus size={14} /> 창고 등록
              </button>
            </div>
          </div>

          {/* Search Bar */}
          <div style={{ position: 'relative', marginBottom: '8px' }}>
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="창고명, 담당자, 주소 검색"
              style={{ width: '100%', padding: '9px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', outline: 'none', backgroundColor: '#ffffff', color: '#000000', boxSizing: 'border-box' }}
            />
          </div>

          {/* Status Filter & Summary Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', padding: '0 2px' }}>
            <span style={{ fontSize: '0.78rem', color: '#94a3b8', fontWeight: 700 }}>
              총 {filteredWarehouses.length}개 창고
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', userSelect: 'none' }}>
              <input 
                type="checkbox"
                checked={hideUnmanaged}
                onChange={(e) => {
                  const val = e.target.checked;
                  setHideUnmanaged(val);
                  localStorage.setItem('linkerx_warehouse_hide_unmanaged', String(val));
                }}
                style={{ width: '15px', height: '15px', cursor: 'pointer', accentColor: '#2563eb' }}
              />
              관리안함 숨기기
            </label>
          </div>

          {/* Mobile Warehouse Card List */}
          <div className="warehouse-card-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
            {filteredWarehouses.length === 0 ? (
              <div style={{
                padding: '36px 16px', textAlign: 'center', backgroundColor: '#1e293b',
                borderRadius: '10px', border: '1px dashed #334155', color: '#94a3b8',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px'
              }}>
                <Box size={28} color="#94a3b8" />
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8fafc' }}>등록된 창고가 없습니다.</div>
                <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>우측 상단의 '+ 창고 등록' 버튼을 눌러 등록하세요.</div>
              </div>
            ) : filteredWarehouses.map((wh, index) => {
              const isWhUnmanaged = wh.isUnmanaged === true || wh.status === '관리안함' || wh.isActive === false;

              return (
                <div key={wh.id || wh._docId || index} style={{
                  backgroundColor: '#1e293b',
                  border: isWhUnmanaged ? '1px dashed #64748b' : '1px solid #334155',
                  borderRadius: '12px',
                  padding: '12px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                  opacity: isWhUnmanaged ? 0.72 : 1
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                      {/* 순번 & 이동 버튼 */}
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <span style={{ fontWeight: 800, fontSize: '0.8rem', color: '#60a5fa', background: 'rgba(37, 99, 235, 0.18)', border: '1px solid rgba(59, 130, 246, 0.3)', padding: '2px 6px', borderRadius: '4px', minWidth: '18px', textAlign: 'center' }}>
                          {index + 1}
                        </span>
                        <div style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid #475569', borderRadius: '5px', overflow: 'hidden', flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => handleMoveUp(index)}
                            disabled={index === 0}
                            style={{
                              border: 'none',
                              borderRight: '1px solid #475569',
                              background: '#334155',
                              width: '20px',
                              height: '24px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: index === 0 ? 'not-allowed' : 'pointer',
                              opacity: index === 0 ? 0.3 : 1,
                              color: '#cbd5e1'
                            }}
                            title="위로 이동"
                          >
                            <ChevronUp size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveDown(index)}
                            disabled={index === filteredWarehouses.length - 1}
                            style={{
                              border: 'none',
                              background: '#334155',
                              width: '20px',
                              height: '24px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: index === filteredWarehouses.length - 1 ? 'not-allowed' : 'pointer',
                              opacity: index === filteredWarehouses.length - 1 ? 0.3 : 1,
                              color: '#cbd5e1'
                            }}
                            title="아래로 이동"
                          >
                            <ChevronDown size={12} />
                          </button>
                        </div>
                      </div>

                      <input 
                        type="checkbox"
                        checked={!!wh.isMain}
                        onChange={() => handleToggleMainWarehouse(wh)}
                        style={{ width: '17px', height: '17px', cursor: 'pointer', accentColor: '#2563eb', flexShrink: 0 }}
                        title={wh.isMain ? '현재 메인창고입니다 (클릭 시 해제)' : '클릭하여 메인창고로 지정'}
                      />
                      <div style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: wh.color || '#3b82f6', flexShrink: 0 }}></div>
                      <span style={{ fontWeight: 800, fontSize: '0.98rem', color: isWhUnmanaged ? '#94a3b8' : '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: isWhUnmanaged ? 'line-through' : 'none' }}>
                        {wh.name}
                      </span>
                      {wh.isMain && (
                        <span style={{ fontSize: '0.68rem', backgroundColor: 'rgba(37, 99, 235, 0.25)', color: '#60a5fa', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, border: '1px solid #3b82f6', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          메인
                        </span>
                      )}
                      {wh.isVehicle && (
                        <span style={{ fontSize: '0.68rem', backgroundColor: 'rgba(245, 158, 11, 0.25)', color: '#fbbf24', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, border: '1px solid #f59e0b', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          차량
                        </span>
                      )}
                      {isWhUnmanaged && (
                        <span style={{ fontSize: '0.68rem', backgroundColor: 'rgba(100, 116, 139, 0.25)', color: '#94a3b8', padding: '1px 6px', borderRadius: '4px', fontWeight: 800, border: '1px solid #64748b', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          관리안함
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0 }}>
                      <label 
                        style={{ 
                          display: 'inline-flex', 
                          alignItems: 'center', 
                          gap: '4px', 
                          cursor: 'pointer', 
                          padding: '4px 7px', 
                          borderRadius: '6px', 
                          border: isWhUnmanaged ? '1px solid #64748b' : '1px solid #475569', 
                          backgroundColor: isWhUnmanaged ? 'rgba(100, 116, 139, 0.25)' : 'rgba(30, 41, 59, 0.6)', 
                          fontSize: '0.72rem', 
                          fontWeight: 700, 
                          color: isWhUnmanaged ? '#94a3b8' : '#e2e8f0', 
                          userSelect: 'none',
                          whiteSpace: 'nowrap'
                        }}
                        title="체크 시 관리안함 상태로 전환되며 '관리안함 숨기기' 적용 시 목록에서 숨겨집니다."
                      >
                        <input 
                          type="checkbox"
                          checked={isWhUnmanaged}
                          onChange={() => handleToggleUnmanaged(wh)}
                          style={{ width: '14px', height: '14px', cursor: 'pointer', accentColor: '#64748b' }}
                        />
                        관리안함
                      </label>
                      <button 
                        type="button"
                        onClick={() => handleEditWarehouse(wh)} 
                        style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #475569', background: '#334155', color: '#f1f5f9', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                      >
                        <Edit2 size={12} /> 수정
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', paddingTop: '8px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', fontSize: '0.78rem' }}>
                    <div style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                      <span style={{ color: '#94a3b8', fontWeight: 600 }}>기본지정:</span>
                      <span style={{ fontWeight: 700, color: '#f1f5f9' }}>
                        {staffList.filter(s => s.warehouse === wh.name).map(s => s.name).join(', ') || wh.manager || '미지정'}
                      </span>
                    </div>
                    {wh.address && (
                      <div style={{ color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1 }}>
                        <span style={{ color: '#94a3b8', fontWeight: 600, flexShrink: 0 }}>주소:</span>
                        <span style={{ color: '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{wh.address}</span>
                      </div>
                    )}
                  </div>

                  {wh.memo && (
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8', background: 'rgba(15, 23, 42, 0.55)', border: '1px solid rgba(255, 255, 255, 0.06)', padding: '5px 8px', borderRadius: '6px', lineHeight: 1.4 }}>
                      {wh.memo}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </WindowModal>

      {isRegistrationOpen && (
        <WarehouseRegistration 
          onClose={() => setIsRegistrationOpen(false)} 
          initialData={editingWarehouse}
          onSave={handleSaveWarehouse}
          staffList={staffList}
        />
      )}
    </>
  );
};

export default WarehouseManagement;
