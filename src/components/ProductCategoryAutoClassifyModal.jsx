import React, { useState, useEffect, useMemo } from 'react';
import { Sparkles, X, Search, AlertCircle } from 'lucide-react';
import {
  buildCategoryPaths,
  classifyProductsToCategories
} from '../utils/productCategoryClassifier';

const PAGE_SIZE = 50;

const ProductCategoryAutoClassifyModal = ({
  isOpen = false,
  onClose,
  products = [],
  categories = [],
  onApply
}) => {
  const [mode, setMode] = useState('needs_review');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [proposals, setProposals] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  const categoryPaths = useMemo(() => buildCategoryPaths(categories), [categories]);

  const classification = useMemo(() => {
    if (!isOpen) {
      return {
        proposals: [],
        matchedCount: 0,
        unmatchedCount: 0,
        totalTargetCount: 0,
        byCategorySummary: [],
        fallbackEtcCategory: null
      };
    }
    return classifyProductsToCategories({ products, categories, mode });
  }, [isOpen, products, categories, mode]);

  useEffect(() => {
    if (isOpen) {
      setProposals(classification.proposals);
      setCategoryFilter('');
      setCurrentPage(1);
    }
  }, [isOpen, classification.proposals]);

  useEffect(() => {
    setCurrentPage(1);
  }, [mode, statusFilter, categoryFilter, searchTerm]);

  const largeOptions = useMemo(() => {
    const names = Array.from(new Set(categoryPaths.map((cp) => cp.categoryLarge).filter(Boolean)));
    return names.sort((a, b) => a.localeCompare(b, 'ko'));
  }, [categoryPaths]);

  const getMediumOptions = (largeName) => {
    if (!largeName) return [];
    return Array.from(
      new Set(
        categoryPaths
          .filter((cp) => cp.categoryLarge === largeName && cp.categoryMedium)
          .map((cp) => cp.categoryMedium)
      )
    ).sort((a, b) => a.localeCompare(b, 'ko'));
  };

  const getSmallOptions = (largeName, mediumName) => {
    if (!largeName || !mediumName) return [];
    return Array.from(
      new Set(
        categoryPaths
          .filter(
            (cp) =>
              cp.categoryLarge === largeName &&
              cp.categoryMedium === mediumName &&
              cp.categorySmall
          )
          .map((cp) => cp.categorySmall)
      )
    ).sort((a, b) => a.localeCompare(b, 'ko'));
  };

  const summaryStats = useMemo(() => {
    const map = new Map();
    let matched = 0;
    let selected = 0;
    proposals.forEach((p) => {
      if (p.suggested) matched += 1;
      if (p.selected && p.suggested) selected += 1;
      const label = p.suggested?.fullPath || '미매칭';
      map.set(label, (map.get(label) || 0) + 1);
    });
    const byCategory = Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => {
        if (a.label === '미매칭') return 1;
        if (b.label === '미매칭') return -1;
        return b.count - a.count;
      });
    return {
      total: proposals.length,
      matched,
      unmatched: proposals.length - matched,
      selected,
      byCategory
    };
  }, [proposals]);

  const filteredProposals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return proposals.filter((p) => {
      if (statusFilter === 'matched' && !p.suggested) return false;
      if (statusFilter === 'unmatched' && p.suggested) return false;
      if (categoryFilter) {
        const bucket = p.suggested?.fullPath || '미매칭';
        if (bucket !== categoryFilter) return false;
      }
      if (q) {
        const hitName = p.name.toLowerCase().includes(q);
        const hitSpec = p.spec.toLowerCase().includes(q);
        const hitCur = p.currentLabel.toLowerCase().includes(q);
        const hitSug = (p.suggested?.fullPath || '').toLowerCase().includes(q);
        if (!hitName && !hitSpec && !hitCur && !hitSug) return false;
      }
      return true;
    });
  }, [proposals, statusFilter, categoryFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredProposals.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedProposals = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProposals.slice(start, start + PAGE_SIZE);
  }, [filteredProposals, safePage]);

  const updateProposalCategory = (productId, field, value) => {
    setProposals((prev) =>
      prev.map((p) => {
        if (String(p.productId) !== String(productId)) return p;
        const cur = p.suggested || { categoryLarge: '', categoryMedium: '', categorySmall: '' };
        let nextLarge = cur.categoryLarge || '';
        let nextMedium = cur.categoryMedium || '';
        let nextSmall = cur.categorySmall || '';

        if (field === 'large') {
          nextLarge = value;
          nextMedium = '';
          nextSmall = '';
        } else if (field === 'medium') {
          nextMedium = value;
          nextSmall = '';
        } else if (field === 'small') {
          nextSmall = value;
        }

        const fullPath = [nextLarge, nextMedium, nextSmall].filter(Boolean).join(' > ');
        const leaf = nextSmall || nextMedium || nextLarge;
        if (!fullPath) {
          return {
            ...p,
            suggested: null,
            confidence: 'none',
            reason: '미매칭',
            selected: false
          };
        }
        return {
          ...p,
          suggested: {
            categoryLarge: nextLarge,
            categoryMedium: nextMedium,
            categorySmall: nextSmall,
            category: leaf,
            fullPath
          },
          confidence: 'high',
          reason: '수동 선택',
          selected: true
        };
      })
    );
  };

  const toggleRow = (productId) => {
    setProposals((prev) =>
      prev.map((p) => {
        if (String(p.productId) !== String(productId)) return p;
        if (!p.suggested) return p;
        return { ...p, selected: !p.selected };
      })
    );
  };

  const toggleAllVisible = (checked) => {
    const visibleIds = new Set(filteredProposals.filter((p) => p.suggested).map((p) => String(p.productId)));
    setProposals((prev) =>
      prev.map((p) => (visibleIds.has(String(p.productId)) ? { ...p, selected: checked } : p))
    );
  };

  const handleAssignUnmatchedToEtc = () => {
    const etc = classification.fallbackEtcCategory;
    if (!etc) return;
    setProposals((prev) =>
      prev.map((p) => {
        if (p.suggested) return p;
        return {
          ...p,
          suggested: { ...etc },
          confidence: 'low',
          reason: '기타 일괄지정',
          selected: true
        };
      })
    );
  };

  const handleSave = async () => {
    if (!onApply || isSaving || summaryStats.selected === 0) return;
    setIsSaving(true);
    try {
      await onApply(proposals);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const allVisibleSelectable = filteredProposals.filter((p) => p.suggested);
  const allVisibleChecked =
    allVisibleSelectable.length > 0 && allVisibleSelectable.every((p) => p.selected);

  const getReasonBadgeStyle = (reason) => {
    if (reason === '카테고리명 일치' || reason === '기존품목 패턴' || reason === '수동 선택') {
      return { bg: '#ecfdf5', color: '#047857', border: '#a7f3d0' };
    }
    if (reason === '키워드 매칭') {
      return { bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' };
    }
    if (reason === '유사품목 추론') {
      return { bg: '#fefce8', color: '#a16207', border: '#fde047' };
    }
    if (reason === '기타 일괄지정') {
      return { bg: '#f5f3ff', color: '#6d28d9', border: '#ddd6fe' };
    }
    return { bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' };
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10050,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '8px'
      }}
      onClick={() => !isSaving && onClose?.()}
    >
      <div
        style={{
          width: '100%',
          maxHeight: '94vh',
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 24px 60px rgba(15, 23, 42, 0.22)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 14px',
            backgroundColor: '#f8fafc',
            borderBottom: '1px solid #e2e8f0',
            flexShrink: 0
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '30px',
                height: '30px',
                borderRadius: '8px',
                backgroundColor: '#eef2ff',
                color: '#4f46e5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Sparkles size={16} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '0.96rem', fontWeight: 800, color: '#0f172a' }}>
                카테고리 자동분류
              </h3>
              <p style={{ margin: 0, fontSize: '0.7rem', color: '#64748b' }}>
                미리보기 확인 후 선택 항목을 일괄 저장합니다.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '4px', display: 'flex' }}
          >
            <X size={20} />
          </button>
        </div>

        {categoryPaths.length === 0 ? (
          <div style={{ padding: '40px 20px', textAlign: 'center', color: '#475569' }}>
            <AlertCircle size={32} color="#f59e0b" style={{ marginBottom: '10px' }} />
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#1e293b', marginBottom: '6px' }}>
              등록된 카테고리가 없습니다
            </div>
            <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0 0 16px' }}>
              먼저 [카테고리 관리]에서 대/중/소분류를 등록한 뒤 자동분류를 실행해 주세요.
            </p>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '8px 18px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              닫기
            </button>
          </div>
        ) : (
          <>
            <div
              style={{
                padding: '10px 12px',
                borderBottom: '1px solid #e2e8f0',
                backgroundColor: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                flexShrink: 0
              }}
            >
              <div style={{ display: 'flex', gap: '6px', backgroundColor: '#f1f5f9', padding: '3px', borderRadius: '8px' }}>
                {[
                  { id: 'needs_review', label: '미분류·기타' },
                  { id: 'unclassified', label: '미분류만' },
                  { id: 'all', label: '전체 재분류' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMode(opt.id)}
                    style={{
                      flex: 1,
                      padding: '6px 8px',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: mode === opt.id ? '#ffffff' : 'transparent',
                      color: mode === opt.id ? '#4f46e5' : '#64748b',
                      boxShadow: mode === opt.id ? '0 1px 3px rgba(15,23,42,0.1)' : 'none'
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  { id: 'all', label: `전체 ${summaryStats.total}` },
                  { id: 'matched', label: `매칭 ${summaryStats.matched}` },
                  { id: 'unmatched', label: `미매칭 ${summaryStats.unmatched}` }
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    style={{
                      padding: '4px 9px',
                      fontSize: '0.73rem',
                      fontWeight: 700,
                      borderRadius: '999px',
                      border: `1px solid ${statusFilter === f.id ? '#818cf8' : '#cbd5e1'}`,
                      backgroundColor: statusFilter === f.id ? '#eef2ff' : '#ffffff',
                      color: statusFilter === f.id ? '#4338ca' : '#475569',
                      cursor: 'pointer'
                    }}
                  >
                    {f.label}
                  </button>
                ))}
                {classification.fallbackEtcCategory && summaryStats.unmatched > 0 && (
                  <button
                    type="button"
                    onClick={handleAssignUnmatchedToEtc}
                    style={{
                      padding: '4px 9px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      borderRadius: '6px',
                      border: '1px solid #ddd6fe',
                      backgroundColor: '#f5f3ff',
                      color: '#6d28d9',
                      cursor: 'pointer'
                    }}
                  >
                    미매칭 → {classification.fallbackEtcCategory.category}
                  </button>
                )}
              </div>

              {summaryStats.byCategory.length > 0 && (
                <div style={{ display: 'flex', gap: '4px', overflowX: 'auto', paddingBottom: '2px', WebkitOverflowScrolling: 'touch' }}>
                  {summaryStats.byCategory.slice(0, 12).map((item) => {
                    const isActive = categoryFilter === item.label;
                    const isUnmatched = item.label === '미매칭';
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => setCategoryFilter(isActive ? '' : item.label)}
                        style={{
                          flexShrink: 0,
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 7px',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          backgroundColor: isActive
                            ? (isUnmatched ? '#dc2626' : '#4f46e5')
                            : (isUnmatched ? '#fef2f2' : '#f8fafc'),
                          color: isActive
                            ? '#ffffff'
                            : (isUnmatched ? '#b91c1c' : '#334155'),
                          border: `1px solid ${isActive ? (isUnmatched ? '#dc2626' : '#4f46e5') : (isUnmatched ? '#fecaca' : '#e2e8f0')}`
                        }}
                      >
                        {item.label}: {item.count}
                      </button>
                    );
                  })}
                  {categoryFilter && (
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('')}
                      style={{
                        flexShrink: 0, fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px',
                        borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#64748b', cursor: 'pointer'
                      }}
                    >
                      해제
                    </button>
                  )}
                </div>
              )}

              <div style={{ position: 'relative', width: '100%' }}>
                <Search
                  size={14}
                  style={{ position: 'absolute', left: '9px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}
                />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="품목명·규격·분류 검색..."
                  style={{
                    width: '100%',
                    padding: '6px 10px 6px 28px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.78rem',
                    boxSizing: 'border-box',
                    outline: 'none'
                  }}
                />
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 10px' }}>
              {filteredProposals.length === 0 ? (
                <div style={{ padding: '36px 12px', textAlign: 'center', color: '#94a3b8', fontSize: '0.82rem' }}>
                  {(mode === 'unclassified' || mode === 'needs_review') && summaryStats.total === 0
                    ? '모든 품목이 이미 카테고리에 분류되어 있습니다.'
                    : '조건에 해당하는 품목이 없습니다.'}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      color: '#334155',
                      padding: '2px 4px',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={allVisibleChecked}
                      onChange={(e) => toggleAllVisible(e.target.checked)}
                      style={{ accentColor: '#4f46e5' }}
                    />
                    매칭 항목 전체 선택 ({allVisibleSelectable.length}건)
                  </label>
                  {paginatedProposals.map((p) => {
                    const badge = getReasonBadgeStyle(p.reason);
                    const medOpts = getMediumOptions(p.suggested?.categoryLarge || '');
                    const smallOpts = getSmallOptions(p.suggested?.categoryLarge || '', p.suggested?.categoryMedium || '');
                    return (
                      <div
                        key={p.productId}
                        style={{
                          border: `1px solid ${p.selected ? '#a5b4fc' : '#e2e8f0'}`,
                          backgroundColor: p.selected ? '#fafaff' : '#ffffff',
                          borderRadius: '10px',
                          padding: '9px 10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                          <input
                            type="checkbox"
                            checked={p.selected}
                            disabled={!p.suggested}
                            onChange={() => toggleRow(p.productId)}
                            style={{ marginTop: '3px', accentColor: '#4f46e5' }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>
                              {p.name}
                              {p.spec && (
                                <span style={{ fontSize: '0.72rem', fontWeight: 500, color: '#64748b', marginLeft: '4px' }}>
                                  ({p.spec})
                                </span>
                              )}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.71rem', color: '#64748b' }}>현재: {p.currentLabel}</span>
                              <span
                                style={{
                                  fontSize: '0.66rem',
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: '999px',
                                  backgroundColor: badge.bg,
                                  color: badge.color,
                                  border: `1px solid ${badge.border}`
                                }}
                              >
                                {p.reason}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px' }}>
                          <select
                            value={p.suggested?.categoryLarge || ''}
                            onChange={(e) => updateProposalCategory(p.productId, 'large', e.target.value)}
                            style={{ padding: '5px 4px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.73rem', minWidth: 0 }}
                          >
                            <option value="">대분류</option>
                            {largeOptions.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                          <select
                            value={p.suggested?.categoryMedium || ''}
                            disabled={medOpts.length === 0}
                            onChange={(e) => updateProposalCategory(p.productId, 'medium', e.target.value)}
                            style={{ padding: '5px 4px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.73rem', minWidth: 0 }}
                          >
                            <option value="">중분류</option>
                            {medOpts.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                          <select
                            value={p.suggested?.categorySmall || ''}
                            disabled={smallOpts.length === 0}
                            onChange={(e) => updateProposalCategory(p.productId, 'small', e.target.value)}
                            style={{ padding: '5px 4px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.73rem', minWidth: 0 }}
                          >
                            <option value="">소분류</option>
                            {smallOpts.map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#f8fafc',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                flexWrap: 'wrap',
                flexShrink: 0
              }}
            >
              {totalPages > 1 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.73rem', color: '#475569' }}>
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    style={{
                      padding: '4px 8px', borderRadius: '6px', border: '1px solid #cbd5e1',
                      backgroundColor: '#fff', color: '#334155', fontWeight: 700,
                      opacity: safePage <= 1 ? 0.45 : 1
                    }}
                  >
                    이전
                  </button>
                  <span style={{ fontWeight: 700 }}>{safePage}/{totalPages}</span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    style={{
                      padding: '4px 8px', borderRadius: '6px', border: '1px solid #cbd5e1',
                      backgroundColor: '#fff', color: '#334155', fontWeight: 700,
                      opacity: safePage >= totalPages ? 0.45 : 1
                    }}
                  >
                    다음
                  </button>
                </div>
              ) : <span />}
              <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                취소
              </button>
              <button
                type="button"
                disabled={isSaving || summaryStats.selected === 0}
                onClick={handleSave}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: '#4f46e5',
                  color: '#ffffff',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  cursor: isSaving ? 'wait' : (summaryStats.selected === 0 ? 'not-allowed' : 'pointer'),
                  opacity: summaryStats.selected === 0 ? 0.5 : 1
                }}
              >
                {isSaving ? '저장 중...' : `일괄 저장 (${summaryStats.selected}건)`}
              </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default ProductCategoryAutoClassifyModal;
