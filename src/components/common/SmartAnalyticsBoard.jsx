import React, { useMemo, useState, useRef } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ArrowLeft,
  SlidersHorizontal,
  Sparkles,
  ZoomIn,
  Filter,
  X
} from 'lucide-react';
import {
  DATE_RANGE_PRESETS,
  resolveEffectivePreset,
  computeSmartAnalyticsState,
  formatCompactKoreanCurrency,
  formatSignedPct
} from '../../utils/smartAnalyticsEngine.js';

const SVG_W = 520;
const SVG_H = 185;
const PAD_L = 44;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 26;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const SmartAnalyticsBoard = ({
  analytics = { records: [], meta: {} },
  defaultExpanded = true,
  compact = false
}) => {
  const records = analytics?.records || [];
  const meta = analytics?.meta || {};
  const unit = meta.unit || '원';

  const [expanded, setExpanded] = useState(defaultExpanded);
  const [presetMode, setPresetMode] = useState('auto');
  const [activeFilter, setActiveFilter] = useState(null);
  const [drillCategory, setDrillCategory] = useState(null);
  const [hiddenSeries, setHiddenSeries] = useState([]);
  const [zoomRange, setZoomRange] = useState(null);
  const [comparePrevious, setComparePrevious] = useState(false);
  const [whatIfPct, setWhatIfPct] = useState(0);

  const svgRef = useRef(null);
  const [hoverIdx, setHoverIdx] = useState(null);
  const [dragStartIdx, setDragStartIdx] = useState(null);
  const [dragCurrentIdx, setDragCurrentIdx] = useState(null);

  const effectivePreset = useMemo(
    () => resolveEffectivePreset(presetMode, records),
    [presetMode, records]
  );

  const state = useMemo(
    () => computeSmartAnalyticsState({
      records,
      preset: effectivePreset,
      activeFilter,
      drillCategory,
      hiddenSeries,
      zoomRange,
      comparePrevious,
      whatIfPct
    }),
    [records, effectivePreset, activeFilter, drillCategory, hiddenSeries, zoomRange, comparePrevious, whatIfPct]
  );

  const { window: win, kpis, seriesMeta, dailySeries, primaryBars, categoryBars, isDrilled } = state;

  const togglePrimaryFilter = (label) => {
    setActiveFilter((prev) =>
      prev && prev.type === 'primary' && prev.value === label ? null : { type: 'primary', value: label }
    );
  };

  const toggleLegendSeries = (key) => {
    setHiddenSeries((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleCategoryBarClick = (label) => {
    if (!isDrilled) {
      setDrillCategory(label);
    } else {
      setActiveFilter((prev) =>
        prev && prev.type === 'category' && prev.value === drillCategory ? null : { type: 'category', value: drillCategory }
      );
    }
  };

  const handlePresetChange = (nextKey) => {
    setPresetMode(nextKey);
    setZoomRange(null);
    setHoverIdx(null);
  };

  const handleResetAll = () => {
    setActiveFilter(null);
    setDrillCategory(null);
    setHiddenSeries([]);
    setZoomRange(null);
    setComparePrevious(false);
    setWhatIfPct(0);
    setHoverIdx(null);
  };

  const nPoints = dailySeries.length;
  const maxY = useMemo(() => {
    let m = 0;
    for (const pt of dailySeries) {
      if (pt.total > m) m = pt.total;
      if (comparePrevious && pt.prevTotal > m) m = pt.prevTotal;
      if (whatIfPct !== 0 && pt.projectedTotal > m) m = pt.projectedTotal;
      for (const s of seriesMeta) {
        if (!s.hidden && (pt.seriesValues[s.key] || 0) > m) {
          m = pt.seriesValues[s.key] || 0;
        }
      }
    }
    return m > 0 ? m * 1.15 : 10;
  }, [dailySeries, comparePrevious, whatIfPct, seriesMeta]);

  const xAt = (idx) => {
    if (nPoints <= 1) return PAD_L + PLOT_W / 2;
    return PAD_L + (idx / (nPoints - 1)) * PLOT_W;
  };
  const yAt = (val) => {
    const clamped = Math.max(0, Number(val) || 0);
    return PAD_T + PLOT_H - (clamped / maxY) * PLOT_H;
  };

  const toPointsStr = (getter) =>
    dailySeries.map((pt, idx) => `${xAt(idx).toFixed(1)},${yAt(getter(pt)).toFixed(1)}`).join(' ');

  const getIndexFromClientX = (clientX) => {
    if (!svgRef.current || nPoints <= 0) return null;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const relX = ((clientX - rect.left) / rect.width) * SVG_W;
    const ratio = Math.max(0, Math.min(1, (relX - PAD_L) / PLOT_W));
    return Math.round(ratio * Math.max(0, nPoints - 1));
  };

  const handlePointerMove = (clientX) => {
    const idx = getIndexFromClientX(clientX);
    if (idx === null) return;
    setHoverIdx(idx);
    if (dragStartIdx !== null) {
      setDragCurrentIdx(idx);
    }
  };

  const handlePointerDown = (clientX) => {
    const idx = getIndexFromClientX(clientX);
    if (idx === null || nPoints < 3) return;
    setDragStartIdx(idx);
    setDragCurrentIdx(idx);
    setHoverIdx(idx);
  };

  const handlePointerUp = () => {
    if (dragStartIdx !== null && dragCurrentIdx !== null && Math.abs(dragCurrentIdx - dragStartIdx) >= 2) {
      const baseOffset = zoomRange?.startIdx || 0;
      setZoomRange({
        startIdx: baseOffset + Math.min(dragStartIdx, dragCurrentIdx),
        endIdx: baseOffset + Math.max(dragStartIdx, dragCurrentIdx)
      });
    }
    setDragStartIdx(null);
    setDragCurrentIdx(null);
  };

  const whatIfMin = meta.whatIfMin ?? -20;
  const whatIfMax = meta.whatIfMax ?? 30;
  const quickWhatIfMarks = useMemo(() => {
    const candidates = [whatIfMin, -10, 0, 5, 10, 20, whatIfMax];
    return Array.from(new Set(candidates.filter(v => v >= whatIfMin && v <= whatIfMax))).sort((a, b) => a - b);
  }, [whatIfMin, whatIfMax]);

  const hoverPoint = hoverIdx !== null && dailySeries[hoverIdx] ? dailySeries[hoverIdx] : null;
  const hasAnyActiveControl = Boolean(activeFilter || drillCategory || hiddenSeries.length > 0 || zoomRange || comparePrevious || whatIfPct !== 0);

  const renderDeltaBadge = (pct) => {
    const txt = formatSignedPct(pct);
    if (!txt) return null;
    const isUp = Number(pct) > 0;
    const isDown = Number(pct) < 0;
    return (
      <span style={{
        fontSize: '0.7rem',
        fontWeight: 800,
        padding: '2px 7px',
        borderRadius: '999px',
        backgroundColor: isUp ? 'rgba(16, 185, 129, 0.18)' : isDown ? 'rgba(244, 63, 94, 0.18)' : 'rgba(148, 163, 184, 0.18)',
        color: isUp ? '#34d399' : isDown ? '#fb7185' : '#cbd5e1',
        whiteSpace: 'nowrap'
      }}>
        {txt}
      </span>
    );
  };

  return (
    <div style={{
      background: 'linear-gradient(145deg, #0b1220 0%, #111a2e 100%)',
      color: '#f8fafc',
      borderRadius: compact ? '12px' : '16px',
      border: '1px solid rgba(148, 163, 184, 0.2)',
      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.18)',
      marginBottom: compact ? '12px' : '16px',
      overflow: 'hidden'
    }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          padding: compact ? '10px 12px' : '12px 18px',
          background: 'rgba(15, 23, 42, 0.72)',
          borderBottom: expanded ? '1px solid rgba(148, 163, 184, 0.16)' : 'none'
        }}
      >
        <div
          onClick={() => setExpanded(prev => !prev)}
          style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', flex: 1, minWidth: '180px' }}
        >
          <span style={{
            width: '26px',
            height: '26px',
            borderRadius: '8px',
            background: 'linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <Sparkles size={14} color="#ffffff" />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: compact ? '0.86rem' : '0.94rem', fontWeight: 800, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span>{meta.title || '스마트 인터랙티브 분석'}</span>
              <span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#93c5fd', backgroundColor: 'rgba(59,130,246,0.16)', border: '1px solid rgba(96,165,250,0.3)', padding: '1px 6px', borderRadius: '999px' }}>
                8종 조작
              </span>
            </div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
              {win.effectiveStartDate} ~ {win.effectiveEndDate}
              {win.isZoomed ? ' (구간 확대됨)' : ''}
              {records.length === 0 ? ' · 표시할 데이터 없음' : ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {expanded && (
            <button
              type="button"
              onClick={() => setComparePrevious(prev => !prev)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: compact ? '4px 8px' : '5px 10px',
                borderRadius: '999px',
                border: comparePrevious ? '1px solid #60a5fa' : '1px solid rgba(148,163,184,0.28)',
                backgroundColor: comparePrevious ? 'rgba(37, 99, 235, 0.28)' : 'rgba(30, 41, 59, 0.85)',
                color: comparePrevious ? '#bfdbfe' : '#cbd5e1',
                fontSize: '0.72rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <span style={{
                width: '24px',
                height: '13px',
                borderRadius: '999px',
                backgroundColor: comparePrevious ? '#3b82f6' : '#475569',
                position: 'relative',
                display: 'inline-block'
              }}>
                <span style={{
                  position: 'absolute',
                  top: '2px',
                  left: comparePrevious ? '13px' : '2px',
                  width: '9px',
                  height: '9px',
                  borderRadius: '50%',
                  backgroundColor: '#ffffff',
                  transition: 'left 0.15s ease'
                }} />
              </span>
              지난 기간 비교
            </button>
          )}

          {expanded && (
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              backgroundColor: 'rgba(30, 41, 59, 0.9)',
              borderRadius: '8px',
              padding: '2px',
              border: '1px solid rgba(148,163,184,0.2)'
            }}>
              {DATE_RANGE_PRESETS.map((p) => {
                const isActive = effectivePreset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => handlePresetChange(p.key)}
                    style={{
                      padding: compact ? '3px 7px' : '4px 9px',
                      borderRadius: '6px',
                      border: 'none',
                      backgroundColor: isActive ? '#2563eb' : 'transparent',
                      color: isActive ? '#ffffff' : '#94a3b8',
                      fontSize: '0.72rem',
                      fontWeight: isActive ? 800 : 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}

          {expanded && hasAnyActiveControl && (
            <button
              type="button"
              onClick={handleResetAll}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '7px',
                border: '1px solid rgba(248,113,113,0.35)',
                backgroundColor: 'rgba(239,68,68,0.14)',
                color: '#fca5a5',
                fontSize: '0.71rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              <RotateCcw size={12} /> 초기화
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded(prev => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '4px 8px',
              borderRadius: '7px',
              border: '1px solid rgba(148,163,184,0.22)',
              backgroundColor: 'rgba(30,41,59,0.75)',
              color: '#cbd5e1',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap'
            }}
          >
            {expanded ? <><ChevronUp size={13} /> 접기</> : <><ChevronDown size={13} /> 펼치기</>}
          </button>
        </div>
      </div>

      {expanded && (
        <div style={{ padding: compact ? '10px 12px 12px' : '14px 18px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {(activeFilter || win.isZoomed || drillCategory) && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              {activeFilter && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(null)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '999px',
                    border: '1px solid rgba(59,130,246,0.5)',
                    backgroundColor: 'rgba(37,99,235,0.24)',
                    color: '#93c5fd',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Filter size={11} />
                  크로스 필터: {activeFilter.value}
                  <X size={11} />
                </button>
              )}
              {drillCategory && (
                <button
                  type="button"
                  onClick={() => setDrillCategory(null)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '999px',
                    border: '1px solid rgba(16,185,129,0.5)',
                    backgroundColor: 'rgba(16,185,129,0.2)',
                    color: '#6ee7b7',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  드릴다운: {drillCategory}
                  <X size={11} />
                </button>
              )}
              {win.isZoomed && (
                <button
                  type="button"
                  onClick={() => setZoomRange(null)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '999px',
                    border: '1px solid rgba(251,191,36,0.5)',
                    backgroundColor: 'rgba(245,158,11,0.2)',
                    color: '#fde68a',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <ZoomIn size={11} />
                  확대 해제 ({win.effectiveStartDate.slice(5)} ~ {win.effectiveEndDate.slice(5)})
                  <X size={11} />
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: compact ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))', gap: compact ? '8px' : '12px' }}>
            <div style={{
              backgroundColor: 'rgba(30, 41, 59, 0.72)',
              border: whatIfPct !== 0 ? '1px solid rgba(52, 211, 153, 0.45)' : '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: compact ? '10px 12px' : '12px 16px',
              gridColumn: compact ? '1 / -1' : undefined
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: whatIfPct !== 0 ? '#6ee7b7' : '#94a3b8' }}>
                  {whatIfPct !== 0 ? `예상 ${meta.primaryLabel || '합계'} (${whatIfPct > 0 ? '+' : ''}${whatIfPct}%)` : (meta.primaryLabel || '총 합계')}
                </span>
                {renderDeltaBadge(kpis.deltaAmountPct)}
              </div>
              <div style={{ fontSize: compact ? '1.15rem' : '1.4rem', fontWeight: 900, color: '#ffffff', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums' }}>
                {formatCompactKoreanCurrency(whatIfPct !== 0 ? kpis.projectedTotalAmount : kpis.totalAmount, unit)}
              </div>
              {whatIfPct !== 0 && (
                <div style={{ fontSize: '0.7rem', color: kpis.projectedDeltaAmount >= 0 ? '#34d399' : '#fb7185', marginTop: '2px', fontWeight: 700 }}>
                  기준 대비 {kpis.projectedDeltaAmount >= 0 ? '+' : ''}{formatCompactKoreanCurrency(kpis.projectedDeltaAmount, unit)}
                </div>
              )}
            </div>

            <div style={{
              backgroundColor: 'rgba(30, 41, 59, 0.72)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: compact ? '10px 12px' : '12px 16px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8' }}>{meta.countLabel || '총 건수'}</span>
                {renderDeltaBadge(kpis.deltaCountPct)}
              </div>
              <div style={{ fontSize: compact ? '1.08rem' : '1.35rem', fontWeight: 900, color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                {Math.round(kpis.totalCount).toLocaleString()}건
              </div>
            </div>

            <div style={{
              backgroundColor: 'rgba(30, 41, 59, 0.72)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: compact ? '10px 12px' : '12px 16px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#94a3b8' }}>{meta.avgLabel || '건당 평균'}</span>
                {renderDeltaBadge(kpis.deltaAvgPct)}
              </div>
              <div style={{ fontSize: compact ? '1.08rem' : '1.35rem', fontWeight: 900, color: '#e2e8f0', fontVariantNumeric: 'tabular-nums' }}>
                {formatCompactKoreanCurrency(whatIfPct !== 0 ? kpis.projectedAvgAmount : kpis.avgAmount, unit)}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : 'minmax(260px, 1fr) minmax(360px, 1.7fr)', gap: '12px' }}>
            <div style={{
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 800, color: '#e2e8f0' }}>
                  {meta.primaryChartTitle || '그룹별 비중 (크로스 필터)'}
                </span>
                {activeFilter?.type === 'primary' && (
                  <button
                    type="button"
                    onClick={() => setActiveFilter(null)}
                    style={{ fontSize: '0.68rem', color: '#93c5fd', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700 }}
                  >
                    해제
                  </button>
                )}
              </div>
              {primaryBars.length === 0 ? (
                <div style={{ fontSize: '0.76rem', color: '#64748b', padding: '18px 0', textAlign: 'center' }}>집계 데이터가 없습니다.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  {primaryBars.map((bar) => {
                    const isSelected = activeFilter?.type === 'primary' && activeFilter.value === bar.label;
                    const isDimmed = activeFilter?.type === 'primary' && !isSelected;
                    return (
                      <div
                        key={bar.label}
                        onClick={() => togglePrimaryFilter(bar.label)}
                        style={{ cursor: 'pointer', opacity: isDimmed ? 0.38 : 1, transition: 'opacity 0.15s ease' }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '3px', gap: '6px' }}>
                          <span style={{ fontWeight: isSelected ? 800 : 600, color: isSelected ? '#93c5fd' : '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {bar.label}
                          </span>
                          <span style={{ fontWeight: 800, color: whatIfPct !== 0 ? '#6ee7b7' : '#f8fafc', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                            {formatCompactKoreanCurrency(whatIfPct !== 0 ? bar.projectedValue : bar.value, unit)}
                          </span>
                        </div>
                        <div style={{ width: '100%', height: '9px', backgroundColor: 'rgba(148,163,184,0.14)', borderRadius: '999px', overflow: 'hidden', position: 'relative' }}>
                          {whatIfPct > 0 && (
                            <div style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              height: '100%',
                              width: `${bar.projectedBarPct}%`,
                              backgroundColor: 'rgba(16, 185, 129, 0.38)',
                              borderRadius: '999px'
                            }} />
                          )}
                          <div style={{
                            position: 'relative',
                            height: '100%',
                            width: `${whatIfPct < 0 ? bar.projectedBarPct : bar.barPct}%`,
                            backgroundColor: isSelected ? '#3b82f6' : bar.color,
                            borderRadius: '999px',
                            transition: 'width 0.2s ease'
                          }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              position: 'relative'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span>{meta.trendChartTitle || '일자별 추이'}</span>
                  <span style={{ fontSize: '0.66rem', color: '#64748b', fontWeight: 600 }}>(드래그 확대 · 터치 수치)</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {seriesMeta.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => toggleLegendSeries(s.key)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '2px 7px',
                        borderRadius: '999px',
                        border: '1px solid rgba(148,163,184,0.22)',
                        backgroundColor: s.hidden ? 'transparent' : 'rgba(30,41,59,0.85)',
                        color: s.hidden ? '#64748b' : '#e2e8f0',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        textDecoration: s.hidden ? 'line-through' : 'none',
                        opacity: s.hidden ? 0.55 : 1,
                        cursor: 'pointer'
                      }}
                    >
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: s.color }} />
                      {s.label}
                    </button>
                  ))}
                  {comparePrevious && (
                    <span style={{ fontSize: '0.66rem', color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ width: '12px', borderTop: '2px dashed #cbd5e1', display: 'inline-block' }} /> 지난 기간
                    </span>
                  )}
                  {whatIfPct !== 0 && (
                    <span style={{ fontSize: '0.66rem', color: '#34d399', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ width: '12px', borderTop: '2px solid #34d399', display: 'inline-block' }} /> 예상({whatIfPct > 0 ? '+' : ''}{whatIfPct}%)
                    </span>
                  )}
                </div>
              </div>

              <div style={{ position: 'relative', width: '100%', userSelect: 'none' }}>
                <svg
                  ref={svgRef}
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  width="100%"
                  height={compact ? '155' : '185'}
                  style={{ display: 'block', touchAction: 'none', cursor: 'crosshair' }}
                  onMouseMove={(e) => handlePointerMove(e.clientX)}
                  onMouseDown={(e) => handlePointerDown(e.clientX)}
                  onMouseUp={handlePointerUp}
                  onMouseLeave={() => {
                    setHoverIdx(null);
                    setDragStartIdx(null);
                    setDragCurrentIdx(null);
                  }}
                  onTouchStart={(e) => e.touches[0] && handlePointerDown(e.touches[0].clientX)}
                  onTouchMove={(e) => e.touches[0] && handlePointerMove(e.touches[0].clientX)}
                  onTouchEnd={handlePointerUp}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                    const y = PAD_T + PLOT_H * (1 - ratio);
                    const tickVal = maxY * ratio;
                    return (
                      <g key={ratio}>
                        <line x1={PAD_L} y1={y} x2={SVG_W - PAD_R} y2={y} stroke="rgba(148,163,184,0.14)" strokeDasharray="3 3" />
                        <text x={PAD_L - 6} y={y + 3} textAnchor="end" fontSize="9.5" fill="#64748b">
                          {ratio === 0 ? '0' : formatCompactKoreanCurrency(tickVal, unit).replace('원', '')}
                        </text>
                      </g>
                    );
                  })}

                  {nPoints > 0 && [0, Math.floor((nPoints - 1) / 2), nPoints - 1]
                    .filter((v, i, arr) => arr.indexOf(v) === i)
                    .map((idx) => (
                      <text key={idx} x={xAt(idx)} y={SVG_H - 7} textAnchor="middle" fontSize="9.5" fill="#64748b">
                        {dailySeries[idx]?.label}
                      </text>
                    ))}

                  {dragStartIdx !== null && dragCurrentIdx !== null && (
                    <rect
                      x={Math.min(xAt(dragStartIdx), xAt(dragCurrentIdx))}
                      y={PAD_T}
                      width={Math.max(2, Math.abs(xAt(dragCurrentIdx) - xAt(dragStartIdx)))}
                      height={PLOT_H}
                      fill="rgba(59, 130, 246, 0.24)"
                      stroke="rgba(96, 165, 250, 0.7)"
                      strokeWidth="1"
                    />
                  )}

                  {comparePrevious && nPoints >= 2 && (
                    <polyline
                      fill="none"
                      stroke="#cbd5e1"
                      strokeWidth="1.6"
                      strokeDasharray="4 4"
                      opacity="0.85"
                      points={toPointsStr((pt) => pt.prevTotal)}
                    />
                  )}

                  {nPoints >= 2 && (
                    <polygon
                      fill="rgba(59, 130, 246, 0.14)"
                      points={`${PAD_L},${PAD_T + PLOT_H} ${toPointsStr((pt) => pt.total)} ${xAt(nPoints - 1)},${PAD_T + PLOT_H}`}
                    />
                  )}

                  {seriesMeta.length > 1 ? (
                    seriesMeta.map((s) =>
                      !s.hidden && nPoints >= 2 ? (
                        <polyline
                          key={s.key}
                          fill="none"
                          stroke={s.color}
                          strokeWidth="2"
                          points={toPointsStr((pt) => pt.seriesValues[s.key] || 0)}
                        />
                      ) : null
                    )
                  ) : (
                    nPoints >= 2 && (
                      <polyline
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth="2.2"
                        points={toPointsStr((pt) => pt.total)}
                      />
                    )
                  )}

                  {whatIfPct !== 0 && nPoints >= 2 && (
                    <polyline
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="2.2"
                      points={toPointsStr((pt) => pt.projectedTotal)}
                    />
                  )}

                  {nPoints === 1 && (
                    <circle cx={xAt(0)} cy={yAt(dailySeries[0].total)} r="5" fill="#3b82f6" />
                  )}

                  {hoverIdx !== null && hoverPoint && (
                    <g>
                      <line x1={xAt(hoverIdx)} y1={PAD_T} x2={xAt(hoverIdx)} y2={PAD_T + PLOT_H} stroke="#94a3b8" strokeWidth="1" strokeDasharray="3 3" />
                      {seriesMeta.length > 1
                        ? seriesMeta.map((s) =>
                            !s.hidden ? (
                              <circle key={s.key} cx={xAt(hoverIdx)} cy={yAt(hoverPoint.seriesValues[s.key] || 0)} r="3.5" fill={s.color} stroke="#0f172a" strokeWidth="1.5" />
                            ) : null
                          )
                        : (
                          <circle cx={xAt(hoverIdx)} cy={yAt(hoverPoint.total)} r="4" fill="#3b82f6" stroke="#0f172a" strokeWidth="1.5" />
                        )}
                      {whatIfPct !== 0 && (
                        <circle cx={xAt(hoverIdx)} cy={yAt(hoverPoint.projectedTotal)} r="3.5" fill="#34d399" stroke="#0f172a" strokeWidth="1.5" />
                      )}
                    </g>
                  )}
                </svg>

                {hoverPoint && hoverIdx !== null && (
                  <div style={{
                    position: 'absolute',
                    top: '6px',
                    left: hoverIdx > nPoints * 0.55 ? '8px' : undefined,
                    right: hoverIdx <= nPoints * 0.55 ? '8px' : undefined,
                    backgroundColor: 'rgba(15, 23, 42, 0.96)',
                    border: '1px solid rgba(148, 163, 184, 0.35)',
                    borderRadius: '8px',
                    padding: '8px 10px',
                    fontSize: '0.7rem',
                    pointerEvents: 'none',
                    boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
                    minWidth: '140px',
                    zIndex: 5
                  }}>
                    <div style={{ fontWeight: 800, color: '#f8fafc', marginBottom: '4px', borderBottom: '1px solid rgba(148,163,184,0.2)', paddingBottom: '3px' }}>
                      {hoverPoint.date}{hoverPoint.endDate && hoverPoint.endDate !== hoverPoint.date ? ` ~ ${hoverPoint.endDate.slice(5)}` : ''}
                    </div>
                    {seriesMeta.length > 1
                      ? seriesMeta.map((s) =>
                          !s.hidden ? (
                            <div key={s.key} style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', marginBottom: '2px' }}>
                              <span style={{ color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: s.color }} />
                                {s.label}
                              </span>
                              <strong style={{ color: '#ffffff', fontVariantNumeric: 'tabular-nums' }}>
                                {formatCompactKoreanCurrency(hoverPoint.seriesValues[s.key] || 0, unit)}
                              </strong>
                            </div>
                          ) : null
                        )
                      : (
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                          <span style={{ color: '#cbd5e1' }}>합계</span>
                          <strong style={{ color: '#60a5fa' }}>{formatCompactKoreanCurrency(hoverPoint.total, unit)}</strong>
                        </div>
                      )}
                    {comparePrevious && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', marginTop: '3px', paddingTop: '3px', borderTop: '1px dashed rgba(148,163,184,0.2)' }}>
                        <span style={{ color: '#94a3b8' }}>지난 기간</span>
                        <strong style={{ color: '#cbd5e1' }}>{formatCompactKoreanCurrency(hoverPoint.prevTotal, unit)}</strong>
                      </div>
                    )}
                    {whatIfPct !== 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', marginTop: '2px' }}>
                        <span style={{ color: '#6ee7b7' }}>예상({whatIfPct > 0 ? '+' : ''}{whatIfPct}%)</span>
                        <strong style={{ color: '#34d399' }}>{formatCompactKoreanCurrency(hoverPoint.projectedTotal, unit)}</strong>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: compact ? '1fr' : 'minmax(280px, 1.3fr) minmax(260px, 1fr)', gap: '12px' }}>
            <div style={{
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              border: '1px solid rgba(148, 163, 184, 0.16)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 800, color: '#e2e8f0' }}>
                  {isDrilled ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setDrillCategory(null)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '3px',
                          padding: '2px 7px',
                          borderRadius: '6px',
                          border: '1px solid rgba(148,163,184,0.3)',
                          backgroundColor: 'rgba(30,41,59,0.9)',
                          color: '#93c5fd',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          cursor: 'pointer'
                        }}
                      >
                        <ArrowLeft size={11} /> 전체
                      </button>
                      <span style={{ color: '#64748b' }}>&gt;</span>
                      <span style={{ color: '#6ee7b7' }}>{drillCategory}</span>
                    </>
                  ) : (
                    <span>{meta.categoryChartTitle || '카테고리별 비중 (드릴다운)'}</span>
                  )}
                </div>
                {!isDrilled && categoryBars.length > 0 && (
                  <span style={{ fontSize: '0.68rem', color: '#64748b' }}>막대 클릭 시 상세</span>
                )}
              </div>

              {categoryBars.length === 0 ? (
                <div style={{ fontSize: '0.76rem', color: '#64748b', padding: '16px 0', textAlign: 'center' }}>세부 데이터가 없습니다.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  {categoryBars.map((bar) => (
                    <div key={bar.label} onClick={() => handleCategoryBarClick(bar.label)} style={{ cursor: 'pointer' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', marginBottom: '3px', gap: '8px' }}>
                        <span style={{ color: '#e2e8f0', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {bar.label} <span style={{ color: '#64748b', fontSize: '0.68rem' }}>({bar.sharePct}%)</span>
                        </span>
                        <span style={{ color: whatIfPct !== 0 ? '#6ee7b7' : '#f8fafc', fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          {formatCompactKoreanCurrency(whatIfPct !== 0 ? bar.projectedValue : bar.value, unit)}
                        </span>
                      </div>
                      <div style={{ width: '100%', height: '8px', backgroundColor: 'rgba(148,163,184,0.14)', borderRadius: '999px', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${bar.barPct}%`, backgroundColor: isDrilled ? '#10b981' : bar.color, borderRadius: '999px', transition: 'width 0.2s ease' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{
              background: 'linear-gradient(135deg, rgba(30,41,59,0.85) 0%, rgba(15,23,42,0.92) 100%)',
              border: whatIfPct !== 0 ? '1px solid rgba(52,211,153,0.45)' : '1px solid rgba(96,165,250,0.28)',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 800, color: '#f8fafc' }}>
                    <SlidersHorizontal size={14} color={whatIfPct !== 0 ? '#34d399' : '#60a5fa'} />
                    {meta.whatIfTitle || '왓이프 시뮬레이션'}
                  </div>
                  <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '2px' }}>
                    {meta.whatIfSubtitle || '조건 변경 시 예상 결과를 즉시 계산합니다.'}
                  </div>
                </div>
                <span style={{
                  fontSize: '1.05rem',
                  fontWeight: 900,
                  color: whatIfPct > 0 ? '#34d399' : whatIfPct < 0 ? '#fb7185' : '#93c5fd',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap'
                }}>
                  {whatIfPct > 0 ? `+${whatIfPct}%` : `${whatIfPct}%`}
                </span>
              </div>

              <div>
                <input
                  type="range"
                  min={whatIfMin}
                  max={whatIfMax}
                  step={1}
                  value={whatIfPct}
                  onChange={(e) => setWhatIfPct(Number(e.target.value))}
                  style={{ width: '100%', accentColor: whatIfPct !== 0 ? '#10b981' : '#3b82f6', cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '4px', flexWrap: 'wrap', marginTop: '4px' }}>
                  {quickWhatIfMarks.map((mark) => (
                    <button
                      key={mark}
                      type="button"
                      onClick={() => setWhatIfPct(mark)}
                      style={{
                        padding: '2px 7px',
                        borderRadius: '6px',
                        border: whatIfPct === mark ? '1px solid #34d399' : '1px solid rgba(148,163,184,0.22)',
                        backgroundColor: whatIfPct === mark ? 'rgba(16,185,129,0.2)' : 'rgba(30,41,59,0.75)',
                        color: whatIfPct === mark ? '#6ee7b7' : '#94a3b8',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {mark > 0 ? `+${mark}%` : `${mark}%`}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                paddingTop: '8px',
                borderTop: '1px solid rgba(148,163,184,0.16)',
                fontSize: '0.73rem'
              }}>
                <div>
                  <span style={{ color: '#94a3b8' }}>현재 기준: </span>
                  <strong style={{ color: '#e2e8f0' }}>{formatCompactKoreanCurrency(kpis.totalAmount, unit)}</strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8' }}>예상 결과: </span>
                  <strong style={{ color: whatIfPct !== 0 ? '#34d399' : '#ffffff' }}>
                    {formatCompactKoreanCurrency(kpis.projectedTotalAmount, unit)}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartAnalyticsBoard;
