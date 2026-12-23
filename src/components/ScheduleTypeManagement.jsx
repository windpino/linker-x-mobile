import React, { useState, useRef, useCallback } from 'react';
import { Settings, Plus, Printer, Edit3, Check, X, Trash2 } from 'lucide-react';
import WindowModal from './WindowModal';
import ConfirmDialogModal, { useConfirmDialog } from './common/ConfirmDialogModal';
import { db } from '../firebase';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { saveBundle } from '../utils/bundleSyncManager';
import { canWriteBundle, prepareSessionScope } from '../auth/sessionScope';
import { withoutSecrets } from '../auth/sanitize';
import {
  normalizeScheduleTypes,
  addScheduleTypeItem,
  updateScheduleTypeItem,
  removeScheduleTypeItem
} from '../utils/scheduleTypeUtils';
import { playMenuClickSound } from '../utils/audio';
import './PurchaseInvoice.css';
import './SalesManagementCommon.css';

const COLOR_PRESETS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#ef4444', '#8b5cf6', '#64748b'];

const ScheduleTypeManagement = ({ onClose, scheduleTypes = [], onUpdateTypes, currentUser, isMaster = false }) => {
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeColor, setNewTypeColor] = useState('#3b82f6');
  const [editingOriginalName, setEditingOriginalName] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [editingColor, setEditingColor] = useState('#3b82f6');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const { confirm, dialogProps } = useConfirmDialog();

  const [colWidths, setColWidths] = useState({
    no: 60,
    name: 220,
    color: 180,
    creator: 110,
    control: 145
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

  const showFeedback = (message, type = 'success') => {
    setFeedback({ message, type });
  };

  const normalizedTypes = normalizeScheduleTypes(scheduleTypes, isMaster ? '' : (currentUser?.companyId || ''));

  const persistTenantTypes = async (nextTypes) => {
    const companyId = String(currentUser?.companyId || '').trim();
    if (!companyId || companyId === 'default' || companyId === 'default_company') {
      throw new Error('회사 정보를 확인할 수 없습니다.');
    }
    if (!canWriteBundle(companyId, 'schedule_types') && currentUser) {
      await prepareSessionScope(currentUser);
    }
    await saveBundle(companyId, 'schedule_types', withoutSecrets(nextTypes));
    try {
      localStorage.setItem(`scheduleTypes_${companyId}`, JSON.stringify(nextTypes));
    } catch {}
  };

  const handleAddType = async () => {
    playMenuClickSound();
    if (isSubmitting) return;
    const companyId = isMaster ? '' : String(currentUser?.companyId || '').trim();
    const userId = isMaster ? 'master' : (currentUser?.userId || 'unknown');

    const result = addScheduleTypeItem(normalizedTypes, {
      name: newTypeName,
      color: newTypeColor,
      userId,
      companyId
    });
    if (!result.ok) {
      showFeedback(result.error, 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      setFeedback(null);
      if (isMaster) {
        await setDoc(doc(db, 'master_schedule_types', result.item.name), withoutSecrets(result.item));
      } else {
        await persistTenantTypes(result.list);
      }

      if (onUpdateTypes) {
        onUpdateTypes(result.list);
      }
      setNewTypeName('');
      setNewTypeColor('#3b82f6');
      showFeedback(`"${result.item.name}" 유형이 등록되었습니다.`, 'success');
    } catch (err) {
      console.error('Error adding schedule type:', err);
      showFeedback('일정 유형 추가에 실패했습니다: ' + (err?.message || ''), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEditType = (typeObj) => {
    playMenuClickSound();
    const name = typeof typeObj === 'object' ? typeObj.name : typeObj;
    const color = typeof typeObj === 'object' ? (typeObj.color || '#3b82f6') : '#3b82f6';
    setEditingOriginalName(name);
    setEditingName(name);
    setEditingColor(color);
    setFeedback(null);
  };

  const cancelEditType = () => {
    setEditingOriginalName(null);
    setEditingName('');
    setEditingColor('#3b82f6');
  };

  const handleSaveEditType = async () => {
    playMenuClickSound();
    if (isSubmitting || !editingOriginalName) return;
    const companyId = isMaster ? '' : String(currentUser?.companyId || '').trim();

    const result = updateScheduleTypeItem(normalizedTypes, editingOriginalName, {
      name: editingName,
      color: editingColor,
      companyId
    });
    if (!result.ok) {
      showFeedback(result.error, 'error');
      return;
    }

    try {
      setIsSubmitting(true);
      setFeedback(null);
      if (isMaster) {
        await setDoc(doc(db, 'master_schedule_types', result.item.name), withoutSecrets(result.item));
        if (result.renamed) {
          await deleteDoc(doc(db, 'master_schedule_types', editingOriginalName));
        }
      } else {
        await persistTenantTypes(result.list);
      }

      if (onUpdateTypes) {
        onUpdateTypes(result.list);
      }
      cancelEditType();
      showFeedback(`"${result.item.name}" 유형이 수정 저장되었습니다.`, 'success');
    } catch (err) {
      console.error('Error updating schedule type:', err);
      showFeedback('일정 유형 수정에 실패했습니다: ' + (err?.message || ''), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveType = async (typeToRemove) => {
    playMenuClickSound();
    if (isSubmitting) return;
    const companyId = isMaster ? '' : String(currentUser?.companyId || '').trim();
    const typeName = typeof typeToRemove === 'object' ? typeToRemove.name : typeToRemove;

    const result = removeScheduleTypeItem(normalizedTypes, typeName, { companyId });
    if (!result.ok) {
      showFeedback(result.error, 'error');
      return;
    }

    const confirmed = await confirm({
      title: '일정 유형 삭제',
      message: `"${typeName}" 유형을 정말 삭제하시겠습니까?\n(해당 유형의 기존 일정 데이터는 삭제되지 않습니다.)`,
      confirmText: '삭제',
      cancelText: '취소',
      variant: 'danger'
    });
    if (!confirmed) return;

    try {
      setIsSubmitting(true);
      setFeedback(null);
      if (isMaster) {
        await deleteDoc(doc(db, 'master_schedule_types', typeName));
      } else {
        await persistTenantTypes(result.list);
      }

      if (editingOriginalName === typeName) {
        cancelEditType();
      }
      if (onUpdateTypes) {
        onUpdateTypes(result.list);
      }
      showFeedback(`"${typeName}" 유형이 삭제되었습니다.`, 'success');
    } catch (err) {
      console.error('Error removing schedule type:', err);
      showFeedback('일정 유형 삭제에 실패했습니다: ' + (err?.message || ''), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <WindowModal title="일정 유형 설정" onClose={onClose} width="1150px">
      <div className="account-header">
        <div className="acc-title-section">
          <h2 className="acc-title">
            <Settings color="#3b82f6" size={24} />
            일정 유형 설정
          </h2>
        </div>
        <div className="acc-actions">
          <button className="btn-outline"><Printer size={16} /> 인쇄</button>
        </div>
      </div>

      <div className="purchase-modal-body" style={{ padding: '12px' }}>
        {feedback && (
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 14px',
              borderRadius: '8px',
              fontSize: '0.84rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: feedback.type === 'error' ? '#fef2f2' : '#eff6ff',
              border: `1px solid ${feedback.type === 'error' ? '#fecaca' : '#bfdbfe'}`,
              color: feedback.type === 'error' ? '#b91c1c' : '#1d4ed8'
            }}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit', padding: '0 4px' }}
              title="닫기"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* 새 유형 추가 영역 */}
        <div className="sales-ledger-filter" style={{ marginBottom: '16px', padding: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
            <div className="form-group" style={{ marginBottom: 0, flex: '1 1 180px', minWidth: '160px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', marginBottom: '6px', display: 'block' }}>신규 일정 유형명</label>
              <input
                type="text"
                placeholder="유형명을 입력하세요 (예: 미팅, 출장)"
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                disabled={isSubmitting}
                style={{ height: '38px', borderRadius: '6px', border: '1px solid #cbd5e1', padding: '0 12px', width: '100%', outline: 'none', boxSizing: 'border-box' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddType();
                }}
              />
            </div>

            <div className="form-group" style={{ marginBottom: 0, flex: '1 1 220px', minWidth: '210px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', marginBottom: '6px', display: 'block' }}>유형 색상 선택</label>
              <div style={{ display: 'flex', gap: '7px', alignItems: 'center', height: '38px', flexWrap: 'wrap' }}>
                {COLOR_PRESETS.map(color => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setNewTypeColor(color)}
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      backgroundColor: color,
                      border: newTypeColor === color ? '2.5px solid #0f172a' : '1.5px solid #cbd5e1',
                      cursor: 'pointer',
                      padding: 0,
                      transform: newTypeColor === color ? 'scale(1.12)' : 'none',
                      transition: 'all 0.15s'
                    }}
                    title={color}
                  />
                ))}
                <input
                  type="color"
                  value={newTypeColor}
                  onChange={(e) => setNewTypeColor(e.target.value)}
                  style={{
                    width: '28px',
                    height: '28px',
                    border: 'none',
                    padding: 0,
                    background: 'none',
                    cursor: 'pointer',
                    verticalAlign: 'middle'
                  }}
                  title="사용자 지정 색상"
                />
              </div>
            </div>

            <button
              className="btn-primary"
              onClick={handleAddType}
              disabled={isSubmitting}
              style={{
                height: '38px',
                padding: '0 18px',
                borderRadius: '6px',
                fontSize: '0.85rem',
                fontWeight: 700,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                backgroundColor: isSubmitting ? '#93c5fd' : '#3b82f6',
                color: '#fff',
                border: 'none',
                whiteSpace: 'nowrap'
              }}
            >
              <Plus size={16} />
              유형 등록
            </button>
          </div>
        </div>

        {/* 기존 유형 목록 테이블 영역 */}
        <div className="invoice-table-container" style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
          <table className="invoice-table ledger-table" style={{ tableLayout: 'fixed', width: '100%', minWidth: '640px', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {[
                  { key: 'no', label: '번호', width: colWidths.no, align: 'center' },
                  { key: 'name', label: '유형명', width: colWidths.name, align: 'left' },
                  { key: 'color', label: '색상값', width: colWidths.color, align: 'center' },
                  { key: 'creator', label: '등록자', width: colWidths.creator, align: 'center' },
                  { key: 'control', label: '관리', width: colWidths.control, align: 'center' }
                ].map(col => (
                  <th
                    key={col.key}
                    style={{
                      width: col.width + 'px',
                      position: 'relative',
                      userSelect: 'none',
                      textAlign: col.align === 'center' ? 'center' : 'left',
                      padding: '10px 8px',
                      borderBottom: '2px solid #cbd5e1',
                      background: '#f8fafc',
                      fontSize: '0.82rem',
                      color: '#475569',
                      fontWeight: 700,
                      whiteSpace: 'nowrap'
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
              {normalizedTypes.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: '48px 0', color: '#94a3b8', textAlign: 'center' }}>
                    등록된 일정 유형이 존재하지 않습니다.
                  </td>
                </tr>
              ) : (
                normalizedTypes.map((typeObj, index) => {
                  const name = typeObj.name;
                  const color = typeObj.color || '#64748b';
                  const creator = typeObj.userId === 'system' ? '기본설정' : typeObj.userId;
                  const isEditing = editingOriginalName === name;

                  return (
                    <tr key={name} style={{ borderBottom: '1px solid #e2e8f0', backgroundColor: isEditing ? '#f8fafc' : 'transparent' }}>
                      <td style={{ textAlign: 'center', color: '#64748b', padding: '10px 8px' }}>{index + 1}</td>
                      <td style={{ fontWeight: 600, color: '#334155', padding: '8px' }}>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            disabled={isSubmitting}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEditType();
                              if (e.key === 'Escape') cancelEditType();
                            }}
                            style={{
                              width: '100%',
                              height: '34px',
                              borderRadius: '6px',
                              border: '1px solid #3b82f6',
                              padding: '0 8px',
                              fontSize: '0.84rem',
                              outline: 'none',
                              boxSizing: 'border-box'
                            }}
                            autoFocus
                          />
                        ) : (
                          name
                        )}
                      </td>
                      <td style={{ textAlign: 'center', padding: '8px' }}>
                        {isEditing ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', justifyContent: 'center' }}>
                            {COLOR_PRESETS.map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setEditingColor(preset)}
                                style={{
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '50%',
                                  backgroundColor: preset,
                                  border: editingColor === preset ? '2px solid #0f172a' : '1px solid rgba(0,0,0,0.15)',
                                  cursor: 'pointer',
                                  padding: 0
                                }}
                                title={preset}
                              />
                            ))}
                            <input
                              type="color"
                              value={editingColor}
                              onChange={(e) => setEditingColor(e.target.value)}
                              style={{ width: '24px', height: '24px', border: 'none', padding: 0, background: 'none', cursor: 'pointer' }}
                              title="사용자 지정 색상"
                            />
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: color, border: '1px solid rgba(0,0,0,0.1)', display: 'inline-block' }} />
                            <code style={{ fontSize: '0.78rem', color: '#64748b', backgroundColor: '#f1f5f9', padding: '2px 5px', borderRadius: '4px' }}>{color}</code>
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'center', color: '#475569', padding: '10px 8px', fontSize: '0.82rem' }}>{creator}</td>
                      <td style={{ textAlign: 'center', padding: '8px 6px', whiteSpace: 'nowrap' }}>
                        {isEditing ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            <button
                              type="button"
                              onClick={handleSaveEditType}
                              disabled={isSubmitting}
                              style={{
                                border: 'none',
                                backgroundColor: '#2563eb',
                                color: '#fff',
                                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                                padding: '5px 9px',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                borderRadius: '5px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                            >
                              <Check size={12} />
                              저장
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditType}
                              disabled={isSubmitting}
                              style={{
                                border: '1px solid #cbd5e1',
                                backgroundColor: '#fff',
                                color: '#475569',
                                cursor: 'pointer',
                                padding: '5px 8px',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                borderRadius: '5px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '2px'
                              }}
                            >
                              <X size={12} />
                              취소
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <button
                              type="button"
                              onClick={() => startEditType(typeObj)}
                              disabled={isSubmitting}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: '#2563eb',
                                cursor: 'pointer',
                                padding: '5px 7px',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                            >
                              <Edit3 size={12} />
                              수정
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveType(typeObj)}
                              disabled={isSubmitting}
                              style={{
                                border: 'none',
                                background: 'none',
                                color: '#ef4444',
                                cursor: 'pointer',
                                padding: '5px 7px',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                borderRadius: '4px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '3px'
                              }}
                            >
                              <Trash2 size={12} />
                              삭제
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialogModal {...dialogProps} />
    </WindowModal>
  );
};

export default ScheduleTypeManagement;
