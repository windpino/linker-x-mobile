import React, { useState, useMemo, useEffect } from 'react';
import { History, Printer, Download, Search, Calendar, Trash2, Users, User, Filter, X, Clock, ChevronLeft, ChevronRight, Save } from 'lucide-react';
import WindowModal from './WindowModal';
import ConfirmDialogModal from './common/ConfirmDialogModal';
import { exportToExcel } from '../utils/excelUtils';
import { DateNavButton, DateInputWithArrows, addDays } from '../utils/dateNavigationUtils';
import { buildEditDeleteActivities } from '../utils/recentActivityUtils';

const RecentActivityModal = ({ 
  onClose, 
  salesInvoices = [], 
  purchaseInvoices = [], 
  salesOrders = [], 
  purchaseOrders = [], 
  quotations = [], 
  inventoryMovements = [], 
  inventoryAdjustments = [],
  activityLogs = [],
  staffList = [],
  currentUser = null,
  onDeleteActivity = () => {},
  onDeleteMultipleActivities = null,
  onOpenActivity = null,
  retentionPeriod = 'none',
  onSaveRetentionPeriod = null,
  deletedActivityIds = []
}) => {
  const [activeCategory, setActiveCategory] = useState('전체');
  const [selectedStaff, setSelectedStaff] = useState('전체');
  const [searchTerm, setSearchTerm] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const PAGE_SIZE = 60;
  const [selectedActIds, setSelectedActIds] = useState([]);
  const [localRetentionPeriod, setLocalRetentionPeriod] = useState(retentionPeriod || 'none');
  const [isFilterExpanded, setIsFilterExpanded] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeCategory, selectedStaff, dateFilter, searchTerm]);

  const selectedActIdSet = useMemo(() => new Set(selectedActIds), [selectedActIds]);

  const getTodayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const shiftDate = (days) => {
    const baseStr = dateFilter || getTodayStr();
    const nextStr = addDays(baseStr, days);
    setDateFilter(nextStr || getTodayStr());
  };

  useEffect(() => {
    if (retentionPeriod) {
      setLocalRetentionPeriod(retentionPeriod);
    }
  }, [retentionPeriod]);

  const getRetentionLabel = (val) => {
    switch (val) {
      case '1day': return '하루 (1일 보관 후 자동삭제)';
      case '1week': return '일주일 (7일 보관 후 자동삭제)';
      case '1month': return '한달 (30일 보관 후 자동삭제)';
      case '3months': return '3개월 (90일 보관 후 자동삭제)';
      case '6months': return '6개월 (180일 보관 후 자동삭제)';
      case '1year': return '1년 (365일 보관 후 자동삭제)';
      default: return '보관 제한 없음';
    }
  };

  const handleSaveRetention = async () => {
    try {
      if (onSaveRetentionPeriod) {
        await onSaveRetentionPeriod(localRetentionPeriod);
      }
      alert(`내역 자동삭제 기한이 [${getRetentionLabel(localRetentionPeriod)}]으로 설정 변경 및 저장되었습니다.`);
    } catch (e) {
      console.error('Failed to save retention period:', e);
      alert('설정 저장 중 오류가 발생했습니다.');
    }
  };

  const canDelete = Boolean(
    currentUser?.role === 'super_admin' || 
    currentUser?.role === 'admin' || 
    currentUser?.role === 'owner' || 
    currentUser?.role === 'company' || 
    currentUser?.userId === 'admin' || 
    currentUser?.isCompanyAdmin ||
    currentUser?.jobTitle === '관리자' ||
    currentUser?.jobTitle === '대표' ||
    currentUser?.jobTitle === '대표이사' ||
    currentUser?.allowAllEditDelete === true || 
    currentUser?.deleteRecentActivity === true ||
    currentUser?.permissions?.deleteRecentActivity === true ||
    currentUser?.permissions?.['최근 처리 이력 삭제 권한'] === true ||
    currentUser?.permissions?.['최근 처리 현황 삭제'] === true ||
    currentUser?.permissions?.ALL === true
  );

  const handleItemClick = (act) => {
    if (onOpenActivity) {
      onOpenActivity(act);
      onClose();
    }
  };

  // 1. Gather all activity logs into a unified timeline of MODIFICATIONS & DELETIONS (shared with dashboard widget)
  const allActivities = useMemo(() => {
    return buildEditDeleteActivities({
      activityLogs,
      inventoryAdjustments,
      salesInvoices,
      purchaseInvoices,
      salesOrders,
      purchaseOrders,
      quotations,
      companyId: currentUser?.companyId,
      deletedActivityIds,
      retentionPeriod: localRetentionPeriod
    });
  }, [salesInvoices, purchaseInvoices, salesOrders, purchaseOrders, quotations, inventoryAdjustments, activityLogs, currentUser?.companyId, deletedActivityIds, localRetentionPeriod]);

  // Extract unique staff members from staffList and activity data
  const staffOptions = useMemo(() => {
    const set = new Set();
    (staffList || []).forEach(s => {
      if (s.name && s.name.trim()) set.add(s.name.trim());
    });
    (allActivities || []).forEach(a => {
      if (a.user && a.user.trim() && a.user !== '시스템') {
        set.add(a.user.trim());
      }
    });
    return ['전체', ...Array.from(set)];
  }, [staffList, allActivities]);

  // Calculate activity counts per staff member
  const staffCounts = useMemo(() => {
    const counts = { '전체': allActivities.length };
    allActivities.forEach(a => {
      const u = a.user || '시스템';
      counts[u] = (counts[u] || 0) + 1;
    });
    return counts;
  }, [allActivities]);

  // Filtered Activity Data
  const filteredActivities = useMemo(() => {
    return allActivities.filter(item => {
      // Category Filter
      if ((activeCategory === '등록' || activeCategory === '전표등록') && item.category !== '전표등록' && item.category !== '등록' && item.type !== '등록') return false;
      if (activeCategory === '변경' && item.category !== '변경' && item.type !== '변경' && item.type !== '수정' && item.type !== '조정') return false;
      if (activeCategory === '이동' && item.category !== '이동' && item.type !== '이동') return false;
      if (activeCategory === '삭제' && item.category !== '삭제' && item.type !== '삭제') return false;

      // Staff Filter
      if (selectedStaff !== '전체') {
        if (item.user !== selectedStaff) return false;
      }

      // Date Filter
      if (dateFilter && item.date !== dateFilter && item.displayDate !== dateFilter) return false;

      // Search Filter
      if (searchTerm) {
        const term = searchTerm.toLowerCase();
        const matchesTitle = item.title?.toLowerCase().includes(term);
        const matchesDetail = item.detail?.toLowerCase().includes(term);
        const matchesUser = item.user?.toLowerCase().includes(term);
        const matchesSub = item.subCategory?.toLowerCase().includes(term);
        const matchesDate = item.displayDate?.includes(term);
        const matchesTime = item.displayTime?.includes(term);
        if (!matchesTitle && !matchesDetail && !matchesUser && !matchesSub && !matchesDate && !matchesTime) return false;
      }

      return true;
    });
  }, [allActivities, activeCategory, selectedStaff, dateFilter, searchTerm]);

  const handleExcelExport = () => {
    const exportData = filteredActivities.map((act, index) => ({
      '번호': index + 1,
      '처리일시': `${act.displayDate} ${act.displayTime !== '-' ? act.displayTime : ''}`.trim(),
      '유형': act.type,
      '구분': act.subCategory,
      '처리내용': act.title,
      '실행직원': act.user
    }));
    const staffSuffix = selectedStaff !== '전체' ? `_${selectedStaff}` : '';
    exportToExcel(exportData, `전표변경삭제현황${staffSuffix}`);
  };

  const categories = ['전체', '변경', '삭제'];

  return (
    <WindowModal title="전표 변경 삭제 현황" onClose={onClose} width="1100px">
      {/* Header: Title & Actions on a clean responsive row */}
      <div className="report-v2-header" style={{ marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div className="report-v2-title-group" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <History size={22} color="#f59e0b" />
          <h2 className="report-v2-title" style={{ fontSize: '1.1rem', fontWeight: 800, margin: 0, color: '#1e293b' }}>
            전표 변경 삭제 현황
          </h2>
        </div>

        <div className="report-v2-actions" style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* 내역 자동삭제 기한 설정 셀렉트 */}
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            backgroundColor: '#ffffff',
            padding: '4px 8px',
            borderRadius: '8px',
            border: '1px solid #cbd5e1',
            boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
          }}>
            <Clock size={13} color="#f59e0b" />
            <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap' }}>
              자동삭제 기한:
            </span>
            <select
              value={localRetentionPeriod}
              onChange={(e) => setLocalRetentionPeriod(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                fontSize: '0.75rem',
                fontWeight: 800,
                color: localRetentionPeriod === 'none' ? '#64748b' : '#2563eb',
                outline: 'none',
                cursor: 'pointer'
              }}
              title="설정한 기한이 경과한 내역은 자동으로 삭제되며 원본 데이터는 안전하게 보존됩니다"
            >
              <option value="none">보관 제한 없음</option>
              <option value="1day">하루 (1일 보관)</option>
              <option value="1week">일주일 (7일 보관)</option>
              <option value="1month">한달 (30일 보관)</option>
              <option value="3months">3개월 (90일 보관)</option>
              <option value="6months">6개월 (180일 보관)</option>
              <option value="1year">1년 (365일 보관)</option>
            </select>
          </div>

          {/* 저장하기 버튼 */}
          <button 
            className="btn-v2-action" 
            onClick={handleSaveRetention} 
            style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '4px', 
              padding: '5px 10px', 
              fontSize: '0.75rem',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              fontWeight: 700,
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(37,99,235,0.2)',
              whiteSpace: 'nowrap'
            }}
            title="선택한 자동삭제 기한을 저장하고 즉시 적용합니다"
          >
            <Save size={13} /> 저장하기
          </button>

          {/* 설정창(필터/검색) 펼치기/접기 토글 버튼 */}
          <button
            type="button"
            className="btn-v2-action"
            onClick={() => setIsFilterExpanded(!isFilterExpanded)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '5px 10px',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: isFilterExpanded ? '#eff6ff' : '#ffffff',
              color: isFilterExpanded ? '#2563eb' : '#475569',
              border: isFilterExpanded ? '1px solid #93c5fd' : '1px solid #cbd5e1',
              borderRadius: '6px',
              cursor: 'pointer',
              boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
              whiteSpace: 'nowrap'
            }}
            title="검색, 날짜, 카테고리, 직원별 보기 설정창을 열거나 닫습니다"
          >
            <Filter size={13} color={isFilterExpanded ? "#2563eb" : "#64748b"} />
            <span>설정창 {isFilterExpanded ? '접기 ▲' : '열기 ▼'}</span>
            {(activeCategory !== '전체' || selectedStaff !== '전체' || dateFilter || searchTerm) && (
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#ef4444', display: 'inline-block' }} />
            )}
          </button>

          <button className="btn-v2-action" onClick={() => window.print()} style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '5px 10px', fontSize: '0.75rem', border: '1px solid #cbd5e1', borderRadius: '6px', backgroundColor: '#ffffff', cursor: 'pointer', whiteSpace: 'nowrap' }}>
            <Printer size={13} /> 인쇄
          </button>

          {canDelete && selectedActIds.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const targets = filteredActivities.filter(a => selectedActIds.includes(a.id));
                if (targets.length === 0) return;
                setConfirmState({
                  title: '선택 내역 삭제',
                  message: `선택한 ${targets.length}건의 전표 변경/삭제 이력을 삭제하시겠습니까?\n(실제 등록된 전표, 주문서, 재고 등의 원본 데이터는 삭제되지 않으며 처리 이력만 삭제됩니다.)`,
                  confirmText: '삭제',
                  variant: 'danger',
                  onConfirm: async () => {
                    setConfirmState(null);
                    if (onDeleteMultipleActivities) {
                      await onDeleteMultipleActivities(targets, true);
                    } else {
                      for (const a of targets) {
                        await onDeleteActivity(a, true);
                      }
                    }
                    setSelectedActIds([]);
                  }
                });
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '5px 10px',
                fontSize: '0.75rem',
                fontWeight: 800,
                color: '#dc2626',
                backgroundColor: '#fee2e2',
                border: '1px solid #fca5a5',
                borderRadius: '6px',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <Trash2 size={13} /> 선택 삭제 ({selectedActIds.length}건)
            </button>
          )}
        </div>
      </div>

      {/* 설정창 접힘 상태일 때 활성 필터 요약 스트립 */}
      {!isFilterExpanded && (activeCategory !== '전체' || selectedStaff !== '전체' || dateFilter || searchTerm) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '8px', fontSize: '0.74rem', color: '#64748b', flexWrap: 'wrap', background: '#f8fafc', padding: '6px 10px', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
          <span style={{ fontWeight: 700, color: '#2563eb' }}>적용 중인 필터:</span>
          {activeCategory !== '전체' && <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bfdbfe' }}>구분: {activeCategory}</span>}
          {dateFilter && <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bfdbfe' }}>날짜: {dateFilter}</span>}
          {selectedStaff !== '전체' && <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bfdbfe' }}>직원: {selectedStaff}</span>}
          {searchTerm && <span style={{ background: '#eff6ff', color: '#1d4ed8', padding: '1px 6px', borderRadius: '4px', border: '1px solid #bfdbfe' }}>검색: {searchTerm}</span>}
          <button
            type="button"
            onClick={() => { setActiveCategory('전체'); setSelectedStaff('전체'); setDateFilter(''); setSearchTerm(''); }}
            style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer', fontWeight: 700, fontSize: '0.72rem', textDecoration: 'underline', marginLeft: '4px' }}
          >
            필터 초기화
          </button>
        </div>
      )}

      {/* Category Tabs & Filter Row (기본 가리기 상태) */}
      {isFilterExpanded && (
        <div className="report-v2-filters" style={{ marginBottom: '12px', display: 'flex', flexDirection: 'column', gap: '10px', background: '#f8fafc', padding: '10px 12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
          {/* Top Row: Categories + Date & Search */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            {/* Category Tabs */}
            <div style={{ display: 'flex', gap: '4px', backgroundColor: '#e2e8f0', padding: '3px', borderRadius: '8px', overflowX: 'auto', maxWidth: '100%' }}>
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  style={{
                    padding: '5px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.15s',
                    backgroundColor: activeCategory === cat ? '#ffffff' : 'transparent',
                    color: activeCategory === cat ? '#2563eb' : '#64748b',
                    boxShadow: activeCategory === cat ? '0 1px 3px rgba(0,0,0,0.1)' : 'none'
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Date & Search Filters */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 280px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', backgroundColor: '#ffffff', padding: '3px 6px', borderRadius: '8px', border: '1px solid #cbd5e1', flexWrap: 'wrap' }}>
                <DateInputWithArrows
                  value={dateFilter}
                  onChange={(val) => setDateFilter(val)}
                  onPrev={() => shiftDate(-1)}
                  onNext={() => shiftDate(1)}
                  inputStyle={{ border: 'none', padding: '2px 0', fontSize: '0.78rem', fontWeight: 600 }}
                />

                <button
                  type="button"
                  onClick={() => setDateFilter(getTodayStr())}
                  title="오늘 날짜로 이동"
                  style={{
                    padding: '3px 7px',
                    border: '1px solid #cbd5e1',
                    borderRadius: '4px',
                    backgroundColor: dateFilter === getTodayStr() ? '#eff6ff' : '#ffffff',
                    color: dateFilter === getTodayStr() ? '#2563eb' : '#475569',
                    cursor: 'pointer',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap'
                  }}
                >
                  오늘
                </button>

                {dateFilter && (
                  <button
                    type="button"
                    onClick={() => setDateFilter('')}
                    title="날짜 필터 해제 (전체 보기)"
                    style={{
                      padding: '3px 7px',
                      border: '1px solid #e2e8f0',
                      borderRadius: '4px',
                      backgroundColor: '#f1f5f9',
                      color: '#64748b',
                      cursor: 'pointer',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      whiteSpace: 'nowrap'
                    }}
                  >
                    전체
                  </button>
                )}
              </div>

              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', minWidth: '180px', flex: 1 }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', color: '#94a3b8', pointerEvents: 'none' }} />
                <input
                  type="text"
                  placeholder="내용 또는 담당자 검색..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  style={{ width: '100%', padding: '6px 10px 6px 30px', fontSize: '0.78rem', borderRadius: '8px', border: '1px solid #cbd5e1', outline: 'none' }}
                />
              </div>
            </div>
          </div>

          {/* Bottom Row: Staff Tabs / Filter */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', borderTop: '1px dashed #e2e8f0', paddingTop: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.75rem', fontWeight: 800, color: '#475569', flexShrink: 0 }}>
              <Users size={14} color="#3b82f6" /> 직원별 보기:
            </div>

            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center', flex: 1 }}>
              {staffOptions.map(staffName => {
                const isSelected = selectedStaff === staffName;
                const count = staffCounts[staffName] || 0;
                return (
                  <button
                    key={staffName}
                    onClick={() => setSelectedStaff(staffName)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: isSelected ? 800 : 600,
                      borderRadius: '20px',
                      border: isSelected ? '1.5px solid #3b82f6' : '1px solid #cbd5e1',
                      backgroundColor: isSelected ? '#eff6ff' : '#ffffff',
                      color: isSelected ? '#1d4ed8' : '#475569',
                      cursor: 'pointer',
                      transition: 'all 0.15s',
                      boxShadow: isSelected ? '0 1px 3px rgba(59, 130, 246, 0.2)' : 'none'
                    }}
                  >
                    {staffName === '전체' ? '전체 직원' : staffName}
                    <span style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: '10px',
                      backgroundColor: isSelected ? '#3b82f6' : '#f1f5f9',
                      color: isSelected ? '#ffffff' : '#64748b'
                    }}>
                      {count}건
                    </span>
                  </button>
                );
              })}

              {selectedStaff !== '전체' && (
                <button
                  onClick={() => setSelectedStaff('전체')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '3px 8px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: '#ef4444',
                    backgroundColor: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: '12px',
                    cursor: 'pointer'
                  }}
                >
                  <X size={12} /> 필터 해제
                </button>
              )}

              {canDelete && (
                <div style={{ marginLeft: 'auto', display: 'flex', gap: '4px' }}>
                  {allActivities.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const targets = [...allActivities];
                        setConfirmState({
                          title: '전체 내역 비우기',
                          message: `현재 전표 변경 삭제 현황에 남아있는 전체 내역(${targets.length}건)을 완전히 삭제하시겠습니까?\n\n※ 실제 등록된 원본 전표/주문서/재고 등은 안전하게 보존되며, 전표 변경/삭제 이력 내역만 깨끗이 비워집니다.`,
                          confirmText: '전체 비우기',
                          variant: 'danger',
                          onConfirm: async () => {
                            setConfirmState(null);
                            if (onDeleteMultipleActivities) {
                              await onDeleteMultipleActivities(targets, true);
                            } else {
                              for (const a of targets) {
                                await onDeleteActivity(a, true);
                              }
                            }
                            setSelectedActIds([]);
                          }
                        });
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '4px 10px',
                        fontSize: '0.74rem',
                        fontWeight: 800,
                        color: '#991b1b',
                        backgroundColor: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '8px',
                        cursor: 'pointer'
                      }}
                      title="최근 처리현황 목록 전체를 한 번에 비웁니다"
                    >
                      <Trash2 size={12} /> 전체 내역 비우기
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Timeline List / Table */}
      <div className="report-v2-content" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div className="report-v2-table-container" style={{ flex: 1, minHeight: '420px', maxHeight: isFilterExpanded ? 'calc(80vh - 260px)' : 'calc(80vh - 110px)', overflowY: 'auto', overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px', transition: 'max-height 0.2s ease-in-out' }}>
          <table className="report-v2-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', minWidth: '520px' }}>
            <thead style={{ position: 'sticky', top: 0, backgroundColor: '#f1f5f9', zIndex: 10 }}>
              <tr style={{ borderBottom: '2px solid #cbd5e1', textAlign: 'left', color: '#475569' }}>
                {canDelete && (
                  <th style={{ padding: '8px 8px', width: '38px', textAlign: 'center' }}>
                    <input
                      type="checkbox"
                      checked={filteredActivities.length > 0 && selectedActIds.length === filteredActivities.length}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedActIds(filteredActivities.map(a => a.id));
                        } else {
                          setSelectedActIds([]);
                        }
                      }}
                      title="전체 선택/해제"
                    />
                  </th>
                )}
                <th style={{ padding: '8px 10px', width: '65px', textAlign: 'center' }}>유형</th>
                <th style={{ padding: '8px 10px', width: '120px' }}>처리일시</th>
                <th style={{ padding: '8px 10px', width: '90px' }}>구분</th>
                <th style={{ padding: '8px 10px' }}>처리 내용</th>
                <th style={{ padding: '8px 10px', width: '95px', textAlign: 'center' }}>실행 직원</th>
                {canDelete && <th style={{ padding: '8px 10px', width: '55px', textAlign: 'center' }}>관리</th>}
              </tr>
            </thead>
            <tbody>
              {filteredActivities.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 7 : 5} style={{ padding: '36px', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                    조건에 해당하는 최근 처리 내역이 없습니다.
                  </td>
                </tr>
              ) : (
                <>
                  {filteredActivities.slice(0, visibleCount).map((act) => {
                    const isChecked = selectedActIdSet.has(act.id);
                    return (
                      <tr 
                        key={act.id} 
                        onClick={() => handleItemClick(act)}
                        style={{ 
                          borderBottom: '1px solid #f1f5f9', 
                          transition: 'background-color 0.15s',
                          cursor: onOpenActivity ? 'pointer' : 'default',
                          backgroundColor: isChecked ? '#f0f9ff' : undefined
                        }} 
                        className="hover:bg-slate-50"
                        title={onOpenActivity ? '클릭 시 해당 등록/처리 창으로 이동합니다' : undefined}
                      >
                        {canDelete && (
                          <td style={{ padding: '8px 8px', textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedActIds(prev => [...prev, act.id]);
                                } else {
                                  setSelectedActIds(prev => prev.filter(id => id !== act.id));
                                }
                              }}
                            />
                          </td>
                        )}
                        <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                          <span style={{
                            display: 'inline-block',
                            padding: '2px 7px',
                            borderRadius: '6px',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            backgroundColor: act.badgeBg,
                            color: act.badgeColor
                          }}>
                            {act.type}
                          </span>
                        </td>
                        <td style={{ padding: '8px 10px', color: '#475569', whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700, color: '#334155', fontSize: '0.8rem' }}>{act.displayDate}</div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '1px', fontWeight: 600 }}>{act.displayTime}</div>
                        </td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#334155' }}>
                          {act.subCategory}
                        </td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#1e293b' }}>
                          {act.title}
                        </td>
                        <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                          <span 
                            onClick={(e) => {
                              e.stopPropagation();
                              if (act.user && act.user !== '시스템') {
                                setSelectedStaff(act.user);
                              }
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              color: selectedStaff === act.user ? '#1d4ed8' : (act.user === '시스템' ? '#64748b' : '#1e40af'),
                              fontWeight: 700,
                              cursor: act.user && act.user !== '시스템' ? 'pointer' : 'default',
                              padding: '2px 7px',
                              borderRadius: '6px',
                              backgroundColor: selectedStaff === act.user ? '#dbeafe' : (act.user === '시스템' ? '#f1f5f9' : '#eff6ff'),
                              border: selectedStaff === act.user ? '1px solid #93c5fd' : (act.user === '시스템' ? '1px solid #e2e8f0' : '1px solid #bfdbfe'),
                              boxShadow: selectedStaff === act.user ? '0 1px 2px rgba(29, 78, 216, 0.15)' : 'none',
                              transition: 'all 0.15s'
                            }}
                            title={act.user && act.user !== '시스템' ? `클릭 시 [${act.user}] 실행 직원 내역만 필터링` : undefined}
                          >
                            <User size={12} style={{ flexShrink: 0, color: selectedStaff === act.user ? '#1d4ed8' : (act.user === '시스템' ? '#94a3b8' : '#3b82f6') }} />
                            <span>{act.user || '미지정'}</span>
                          </span>
                        </td>
                        {canDelete && (
                          <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmState({
                                  title: '처리 내역 삭제',
                                  message: '선택한 전표 변경/삭제 이력을 삭제하시겠습니까?\n(실제 등록된 전표, 주문서, 재고 등의 원본 데이터는 삭제되지 않으며 처리 이력만 삭제됩니다.)',
                                  confirmText: '삭제',
                                  variant: 'danger',
                                  onConfirm: async () => {
                                    setConfirmState(null);
                                    await onDeleteActivity(act, true);
                                    setSelectedActIds(prev => prev.filter(id => id !== act.id));
                                  }
                                });
                              }}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: '#ef4444',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '4px',
                                borderRadius: '4px',
                                transition: 'all 0.2s'
                              }}
                              title="최근 처리 내역 삭제 (원본 데이터는 보존됩니다)"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredActivities.length > visibleCount && (
                    <tr>
                      <td colSpan={canDelete ? 7 : 5} style={{ padding: '12px', textAlign: 'center', backgroundColor: '#f8fafc' }}>
                        <button
                          type="button"
                          onClick={() => setVisibleCount(prev => prev + PAGE_SIZE)}
                          style={{
                            padding: '8px 18px',
                            borderRadius: '8px',
                            border: '1px solid #cbd5e1',
                            backgroundColor: '#ffffff',
                            color: '#1e40af',
                            fontSize: '0.82rem',
                            fontWeight: 800,
                            cursor: 'pointer'
                          }}
                        >
                          더 보기 (+{Math.min(PAGE_SIZE, filteredActivities.length - visibleCount)}건 / 남은 {filteredActivities.length - visibleCount}건)
                        </button>
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <ConfirmDialogModal
        open={Boolean(confirmState)}
        title={confirmState?.title || '확인'}
        message={confirmState?.message || ''}
        confirmText={confirmState?.confirmText || '확인'}
        cancelText="취소"
        variant={confirmState?.variant || 'danger'}
        onConfirm={() => confirmState?.onConfirm && confirmState.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </WindowModal>
  );
};

export default RecentActivityModal;
