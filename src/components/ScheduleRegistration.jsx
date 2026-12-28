import React, { useState, useMemo } from 'react';
import { Calendar as CalendarIcon, Bell, FileText, Save, Plus, Users, Globe, Check } from 'lucide-react';
import { format } from 'date-fns';
import { ko } from 'date-fns/locale';
import WindowModal from './WindowModal';
import { addDays, DateNavButton } from '../utils/dateNavigationUtils';
import { getStaffIdentifierList } from '../utils/scheduleVisibility';

const roundToNext5Min = (date) => {
  const coeff = 1000 * 60 * 5;
  return new Date(Math.ceil(date.getTime() / coeff) * coeff);
};

const getStaffKey = (staff) =>
  String(staff?.linkedUid || staff?.uid || staff?.authUid || staff?.userId || staff?.id || staff?._docId || staff?.name || '').trim();

const ScheduleRegistration = ({ onClose, selectedDate, onSave, initialData = null, scheduleTypes = [], onUpdateTypes, currentUser, onOpenTypeManagement, staffList = [] }) => {
  const isSim = new URLSearchParams(window.location.search).get('mode') === 'sim';
  const isMobileView = true;

  const [isTimeCollapsed, setIsTimeCollapsed] = useState(true); // 시작/종료 일시 접기 상태 (기본값: 접힘)

  const getInitialTimes = () => {
    if (initialData) {
      return {
        startDate: initialData.startDate || format(selectedDate || new Date(), 'yyyy-MM-dd'),
        startTime: initialData.startTime || initialData.time || '10:00',
        endDate: initialData.endDate || format(selectedDate || new Date(), 'yyyy-MM-dd'),
        endTime: initialData.endTime || '11:00',
        notification: initialData.notification || '설정 안함'
      };
    }
    const start = roundToNext5Min(new Date());
    const end = new Date(start.getTime() + 1000 * 60 * 60); // +1 hour
    return {
      startDate: format(selectedDate || new Date(), 'yyyy-MM-dd'),
      startTime: format(start, 'HH:mm'),
      endDate: format(selectedDate || new Date(), 'yyyy-MM-dd'),
      endTime: format(end, 'HH:mm'),
      notification: '설정 안함'
    };
  };

  const activeStaffList = useMemo(() => {
    const map = new Map();
    (Array.isArray(staffList) ? staffList : []).forEach((s) => {
      if (!s || !s.name || s.status === '퇴사') return;
      const key = getStaffKey(s);
      if (key && !map.has(key)) {
        map.set(key, s);
      }
    });
    return Array.from(map.values()).sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'ko')
    );
  }, [staffList]);

  const initialScope = useMemo(() => {
    if (!initialData) return 'all';
    if (initialData.visibilityScope === 'selected' || initialData.visibilityScope === 'all') {
      return initialData.visibilityScope;
    }
    const hasTargets =
      (Array.isArray(initialData.targetStaffIds) && initialData.targetStaffIds.length > 0) ||
      (Array.isArray(initialData.targetStaffNames) && initialData.targetStaffNames.length > 0);
    if (hasTargets || initialData.isPublic === false) return 'selected';
    return 'all';
  }, [initialData]);

  const [formData, setFormData] = useState({
    id: initialData?.id || null,
    type: initialData?.type || (scheduleTypes.length > 0 ? (typeof scheduleTypes[0] === 'object' ? scheduleTypes[0].name : scheduleTypes[0]) : '기타'),
    description: initialData?.description || '',
    visibilityScope: initialScope,
    isPublic: initialScope === 'all',
    ...getInitialTimes()
  });

  const [selectedStaffKeys, setSelectedStaffKeys] = useState(() => {
    if (!initialData) return [];
    const savedIds = Array.isArray(initialData.targetStaffIds)
      ? initialData.targetStaffIds.map((v) => String(v).trim().toLowerCase())
      : [];
    const savedNames = Array.isArray(initialData.targetStaffNames)
      ? initialData.targetStaffNames.map((v) => String(v).trim())
      : [];
    return activeStaffList
      .filter((staff) => {
        const ids = getStaffIdentifierList(staff);
        return ids.some((id) => savedIds.includes(id)) || savedNames.includes(String(staff.name || '').trim());
      })
      .map(getStaffKey);
  });

  const selectedStaff = useMemo(
    () => activeStaffList.filter((s) => selectedStaffKeys.includes(getStaffKey(s))),
    [activeStaffList, selectedStaffKeys]
  );

  const toggleStaffKey = (key) => {
    setSelectedStaffKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const toggleAllStaff = () => {
    if (selectedStaffKeys.length >= activeStaffList.length) {
      setSelectedStaffKeys([]);
    } else {
      setSelectedStaffKeys(activeStaffList.map(getStaffKey));
    }
  };

  const handleStartChange = (field, val) => {
    setFormData(prev => {
      const next = { ...prev, [field]: val };
      if (field === 'startDate') {
        next.endDate = val;
      }
      return next;
    });
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (formData.visibilityScope === 'selected' && selectedStaff.length === 0) {
      alert('일정을 보낼 직원을 1명 이상 선택해 주세요.');
      return;
    }

    const isAll = formData.visibilityScope === 'all';
    const targetStaffIds = isAll
      ? []
      : [...new Set(selectedStaff.flatMap((staff) => getStaffIdentifierList(staff)))];
    const targetStaffNames = isAll
      ? []
      : [...new Set(selectedStaff.map((staff) => String(staff.name || '').trim()).filter(Boolean))];

    if (onSave) {
      onSave({
        ...formData,
        time: formData.startTime,
        isPublic: isAll,
        visibilityScope: formData.visibilityScope,
        targetStaffIds,
        targetStaffNames
      });
    }
  };

  return (
    <WindowModal 
      title={formData.id ? "일정 수정" : "일정 추가"} 
      onClose={onClose}
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #cbd5e1'
      }}
      contentPadding="10px 12px"
    >
      <div style={{ paddingBottom: '6px', borderBottom: '1px solid #e2e8f0', marginBottom: '8px' }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '1.05rem', color: '#1e293b', margin: 0, fontWeight: 800 }}>
          <CalendarIcon color="#3b82f6" size={18} />
          {formData.id ? "일정 정보 수정" : "신규 일정 등록"}
        </h3>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0' }}>
            <label style={{ fontSize: '0.85rem', fontWeight: 600, color: '#475569' }}>일정 유형 <span style={{ color: '#dc2626' }}>*</span></label>
            <button 
              type="button" 
              onClick={() => onOpenTypeManagement && onOpenTypeManagement()}
              style={{ fontSize: '0.75rem', color: '#3b82f6', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              유형 관리
            </button>
          </div>

          {(() => {
            const selectedTypeObj = scheduleTypes.find(t => (typeof t === 'object' ? t.name : t) === formData.type);
            const selectedColor = (typeof selectedTypeObj === 'object' && selectedTypeObj?.color) ? selectedTypeObj.color : '#3b82f6';
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{
                  flex: 1,
                  minWidth: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  height: '34px',
                  padding: '0 10px',
                  backgroundColor: '#ffffff',
                  border: `1.5px solid ${selectedColor}`,
                  borderRadius: '8px',
                  boxSizing: 'border-box'
                }}>
                  <span style={{
                    width: '10px',
                    height: '10px',
                    borderRadius: '50%',
                    backgroundColor: selectedColor,
                    border: '1px solid rgba(0,0,0,0.1)',
                    flexShrink: 0
                  }} />
                  <select
                    value={formData.type || ''}
                    onChange={(e) => setFormData(prev => ({ ...prev, type: e.target.value }))}
                    aria-label="일정 유형 선택"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      height: '100%',
                      padding: 0,
                      lineHeight: '32px',
                      border: 'none',
                      background: 'transparent',
                      color: '#0f172a',
                      fontWeight: 700,
                      fontSize: '0.88rem',
                      outline: 'none',
                      cursor: 'pointer'
                    }}
                  >
                    {scheduleTypes.map(typeObj => {
                      const name = typeof typeObj === 'object' ? typeObj.name : typeObj;
                      return (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      );
                    })}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenTypeManagement && onOpenTypeManagement()}
                  style={{
                    padding: '0 10px',
                    height: '34px',
                    backgroundColor: '#eff6ff',
                    border: '1px solid #3b82f6',
                    borderRadius: '8px',
                    color: '#2563eb',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  <Plus size={14} /> 유형 추가
                </button>
              </div>
            );
          })()}
        </div>

        {/* ── 시작/종료 일시 + 알람 설정: 아코디언 접기/펼치기 블록 ── */}
        <div style={{ 
          display: 'flex', 
          flexDirection: 'column', 
          gap: '6px', 
          backgroundColor: '#f8fafc', 
          padding: '8px 10px', 
          borderRadius: '10px', 
          border: '1px solid #e2e8f0' 
        }}>
          {/* 아코디언 헤더 */}
          <div 
            style={{ 
              display: 'flex', 
              justifyContent: 'space-between', 
              alignItems: 'center', 
              cursor: 'pointer', 
              userSelect: 'none' 
            }}
            onClick={() => setIsTimeCollapsed(!isTimeCollapsed)}
          >
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Bell size={14} color="#3b82f6" /> 일시 및 알람 설정
            </span>
            <span style={{ fontSize: '0.72rem', color: '#3b82f6', fontWeight: 800 }}>
              {isTimeCollapsed ? '▼ 상세설정 펼치기' : '▲ 상세설정 접기'}
            </span>
          </div>

          {/* 아코디언 바디 (접힘 상태가 아닐 때만 노출) */}
          {!isTimeCollapsed && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {/* 시작 → 종료 한 행 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {/* 시작 일시 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: '1 1 100%', minWidth: 0, width: '100%' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', minWidth: '26px', flexShrink: 0 }}>시작</span>
                  <DateNavButton
                    direction="prev"
                    onClick={() => handleStartChange('startDate', addDays(formData.startDate, -1))}
                    size={12}
                    style={{ width: '20px', height: '20px', flexShrink: 0 }}
                  />
                  <input 
                    type="date" 
                    value={formData.startDate} 
                    onChange={(e) => handleStartChange('startDate', e.target.value)}
                    style={{ 
                      flex: '1.35 1 0', minWidth: 0, width: 0,
                      padding: '5px 3px',
                      fontSize: '0.74rem',
                      border: '1px solid #cbd5e1', 
                      borderRadius: '6px', 
                      backgroundColor: '#ffffff',
                      color: '#334155'
                    }}
                  />
                  <DateNavButton
                    direction="next"
                    onClick={() => handleStartChange('startDate', addDays(formData.startDate, 1))}
                    size={12}
                    style={{ width: '20px', height: '20px', flexShrink: 0 }}
                  />
                  <input 
                    type="time" 
                    value={formData.startTime} 
                    onChange={(e) => handleStartChange('startTime', e.target.value)}
                    step="300"
                    style={{ 
                      flex: '1 1 0', minWidth: 0, width: 0,
                      padding: '5px 3px',
                      fontSize: '0.74rem',
                      border: '1px solid #cbd5e1', 
                      borderRadius: '6px', 
                      backgroundColor: '#ffffff',
                      color: '#334155'
                    }}
                  />
                </div>

                {/* 종료 일시 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: '1 1 100%', minWidth: 0, width: '100%', marginTop: '4px' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', minWidth: '26px', flexShrink: 0 }}>종료</span>
                  <DateNavButton
                    direction="prev"
                    onClick={() => setFormData(prev => ({ ...prev, endDate: addDays(prev.endDate, -1) }))}
                    size={12}
                    style={{ width: '20px', height: '20px', flexShrink: 0 }}
                  />
                  <input 
                    type="date" 
                    name="endDate"
                    value={formData.endDate} 
                    onChange={handleChange}
                    style={{ 
                      flex: '1.35 1 0', minWidth: 0, width: 0,
                      padding: '5px 3px',
                      fontSize: '0.74rem',
                      border: '1px solid #cbd5e1', 
                      borderRadius: '6px', 
                      backgroundColor: '#ffffff',
                      color: '#334155'
                    }}
                  />
                  <DateNavButton
                    direction="next"
                    onClick={() => setFormData(prev => ({ ...prev, endDate: addDays(prev.endDate, 1) }))}
                    size={12}
                    style={{ width: '20px', height: '20px', flexShrink: 0 }}
                  />
                  <input 
                    type="time" 
                    name="endTime"
                    value={formData.endTime} 
                    onChange={handleChange}
                    style={{ 
                      flex: '1 1 0', minWidth: 0, width: 0,
                      padding: '5px 3px',
                      fontSize: '0.74rem',
                      border: '1px solid #cbd5e1', 
                      borderRadius: '6px', 
                      backgroundColor: '#ffffff',
                      color: '#334155'
                    }}
                  />
                </div>
              </div>

              {/* 알람 설정 — 한 행 인라인 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', borderTop: '1px dashed #e2e8f0', paddingTop: '6px', marginTop: '2px' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', minWidth: '28px' }}>알람</span>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '0 0 auto' }}>
                  <select 
                    name="notification" 
                    value={formData.notification} 
                    onChange={handleChange}
                    style={{ 
                      padding: '4px 24px 4px 8px', 
                      fontSize: '0.75rem',
                      border: '1px solid #cbd5e1', 
                      borderRadius: '6px', 
                      outline: 'none', 
                      appearance: 'none', 
                      backgroundColor: '#ffffff', 
                      color: '#334155', 
                      fontFamily: 'inherit',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="설정 안함">설정 안함</option>
                    <option value="5분 전">5분 전</option>
                    <option value="10분 전">10분 전</option>
                    <option value="30분 전">30분 전</option>
                    <option value="1시간 전">1시간 전</option>
                  </select>
                  <div style={{ position: 'absolute', right: '7px', pointerEvents: 'none', fontSize: '9px', color: '#cbd5e1' }}>▼</div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── 보낼 대상 (일정 공유 범위) ── */}
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          backgroundColor: '#f8fafc',
          padding: '8px 10px',
          borderRadius: '10px',
          border: '1px solid #e2e8f0'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Users size={15} color="#2563eb" />
              보낼 대상 설정
            </span>
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: formData.visibilityScope === 'all' ? '#2563eb' : '#0f766e' }}>
              {formData.visibilityScope === 'all'
                ? '전체 직원에게 표시됩니다'
                : `선택한 ${selectedStaff.length}명에게만 표시`}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setFormData(prev => ({ ...prev, visibilityScope: 'all', isPublic: true }))}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 8px',
                borderRadius: '8px',
                border: formData.visibilityScope === 'all' ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                backgroundColor: formData.visibilityScope === 'all' ? '#eff6ff' : '#ffffff',
                color: formData.visibilityScope === 'all' ? '#1d4ed8' : '#475569',
                fontSize: '0.84rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Globe size={15} />
              모두에게
            </button>
            <button
              type="button"
              onClick={() => setFormData(prev => ({ ...prev, visibilityScope: 'selected', isPublic: false }))}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px 8px',
                borderRadius: '8px',
                border: formData.visibilityScope === 'selected' ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                backgroundColor: formData.visibilityScope === 'selected' ? '#eff6ff' : '#ffffff',
                color: formData.visibilityScope === 'selected' ? '#1d4ed8' : '#475569',
                fontSize: '0.84rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              <Users size={15} />
              직원 선택
            </button>
          </div>

          {formData.visibilityScope === 'selected' && (
            <div style={{
              backgroundColor: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '8px',
              padding: '7px 8px',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px'
            }}>
              {activeStaffList.length > 0 ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#475569' }}>
                      대상 직원 ({selectedStaff.length}/{activeStaffList.length}명)
                    </span>
                    <button
                      type="button"
                      onClick={toggleAllStaff}
                      style={{
                        padding: '3px 8px',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#f8fafc',
                        color: '#334155',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {selectedStaffKeys.length >= activeStaffList.length ? '전체 해제' : '전체 선택'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', maxHeight: '150px', overflowY: 'auto' }}>
                    {activeStaffList.map((staff) => {
                      const key = getStaffKey(staff);
                      const checked = selectedStaffKeys.includes(key);
                      const subLabel = staff.position || staff.jobTitle || '';
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => toggleStaffKey(key)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '4px 8px',
                            borderRadius: '16px',
                            border: checked ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                            backgroundColor: checked ? '#eff6ff' : '#f8fafc',
                            color: checked ? '#1d4ed8' : '#334155',
                            fontSize: '0.8rem',
                            fontWeight: checked ? 700 : 500,
                            cursor: 'pointer'
                          }}
                        >
                          {checked && <Check size={13} strokeWidth={2.5} />}
                          <span>{staff.name}</span>
                          {subLabel && (
                            <span style={{ fontSize: '0.7rem', color: checked ? '#3b82f6' : '#64748b' }}>
                              {subLabel}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div style={{ fontSize: '0.78rem', color: '#64748b', textAlign: 'center', padding: '6px 0' }}>
                  등록된 직원이 없습니다. 직원 관리에서 직원을 먼저 등록해 주세요.
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── 내용 입력: 눈에 확 들어오게 강조 ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label style={{ 
            display: 'flex', alignItems: 'center', gap: '6px',
            fontSize: '0.9rem', fontWeight: 700, 
            color: '#1e293b' 
          }}>
            <FileText size={16} color="#3b82f6" />
            내용 입력
            <span style={{ 
              fontSize: '0.7rem', fontWeight: 600,
              color: '#dc2626', 
              backgroundColor: '#fee2e2',
              padding: '1px 6px', borderRadius: '10px'
            }}>필수</span>
          </label>
          <textarea 
            name="description" 
            value={formData.description} 
            onChange={handleChange} 
            placeholder="어떤 일정인가요? 상세 내용을 입력하세요."
            required
            rows="4"
            style={{ 
              width: '100%', 
              padding: '8px 10px', 
              border: '2px solid #bfdbfe', 
              borderRadius: '10px', 
              outline: 'none', 
              resize: 'vertical', 
              fontFamily: 'inherit', 
              fontSize: '0.95rem',
              lineHeight: '1.45',
              color: '#1e293b', 
              backgroundColor: '#ffffff',
              boxShadow: '0 0 0 3px rgba(59, 130, 246, 0.05)',
              transition: 'border-color 0.2s, box-shadow 0.2s',
              boxSizing: 'border-box'
            }}
            onFocus={(e) => {
              e.target.style.borderColor = '#3b82f6';
              e.target.style.boxShadow = '0 0 0 3px rgba(59, 130, 246, 0.15)';
            }}
            onBlur={(e) => {
              e.target.style.borderColor = '#bfdbfe';
              e.target.style.boxShadow = '0 0 0 3px rgba(59, 130, 246, 0.05)';
            }}
          ></textarea>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
          <button 
            type="button" 
            onClick={onClose} 
            style={{ 
              padding: '8px 14px', 
              backgroundColor: '#f1f5f9', 
              border: '1px solid #cbd5e1', 
              borderRadius: '6px', 
              color: '#475569', 
              fontWeight: 600, 
              cursor: 'pointer' 
            }}
          >
            취소
          </button>
          <button 
            type="submit" 
            style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '6px', 
              padding: '8px 20px', 
              backgroundColor: '#3b82f6', 
              border: 'none', 
              borderRadius: '6px', 
              color: 'white', 
              fontWeight: 600, 
              cursor: 'pointer' 
            }}
          >
            <Save size={16} />
            저장하기
          </button>
        </div>
      </form>
    </WindowModal>
  );
};

export default ScheduleRegistration;
