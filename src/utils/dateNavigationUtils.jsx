import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { shiftDateRangeByPreset, getRangeStepLabel } from './dateRangeShiftUtils';

export { shiftDateRangeByPreset, getRangeStepLabel };

/**
 * Add or subtract days from a YYYY-MM-DD date string
 */
export const addDays = (dateStr, days = 1) => {
  if (!dateStr) return '';
  const clean = String(dateStr).trim().slice(0, 10).replace(/[./]/g, '-');
  const parts = clean.split('-');
  if (parts.length !== 3) return dateStr;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return dateStr;
  
  const dt = new Date(y, m, d);
  dt.setDate(dt.getDate() + Number(days));
  
  const resY = dt.getFullYear();
  const resM = String(dt.getMonth() + 1).padStart(2, '0');
  const resD = String(dt.getDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
};

/**
 * Shift both start and end date by a number of days
 */
export const shiftDateRange = (startDate, endDate, days = 1) => {
  return {
    startDate: addDays(startDate, days),
    endDate: addDays(endDate, days)
  };
};

export const formatMonthDay = (dateStr) => {
  if (!dateStr) return '';
  const clean = String(dateStr).trim().slice(0, 10).replace(/[./]/g, '-');
  const parts = clean.split('-');
  if (parts.length === 3) {
    return `${parts[1]}.${parts[2]}`;
  }
  return dateStr;
};

/**
 * Reusable Day Navigation Button (ChevronLeft or ChevronRight)
 */
export const DateNavButton = ({
  direction = 'prev',
  onClick,
  disabled = false,
  size = 13,
  style = {},
  title
}) => {
  const isPrev = direction === 'prev';
  const defaultTitle = isPrev ? '하루 전 (1일 전)' : '하루 뒤 (1일 후)';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (onClick && !disabled) onClick(e);
      }}
      disabled={disabled}
      title={title || defaultTitle}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '22px',
        height: '22px',
        minWidth: '22px',
        padding: 0,
        borderRadius: '4px',
        border: '1px solid #334155',
        backgroundColor: '#1e293b',
        color: '#f8fafc',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        transition: 'all 0.15s ease',
        userSelect: 'none',
        flexShrink: 0,
        boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        ...style
      }}
    >
      {isPrev ? <ChevronLeft size={size} /> : <ChevronRight size={size} />}
    </button>
  );
};

/**
 * Date Input with Left/Right Day Navigation Arrows
 */
export const DateInputWithArrows = ({
  value,
  onChange,
  onPrev,
  onNext,
  min,
  max,
  disabled = false,
  style = {},
  inputStyle = {},
  className = '',
  buttonSize = 13
}) => {
  const handlePrev = (e) => {
    e.stopPropagation();
    if (onPrev) {
      onPrev();
    } else if (onChange) {
      onChange(addDays(value, -1));
    }
  };

  const handleNext = (e) => {
    e.stopPropagation();
    if (onNext) {
      onNext();
    } else if (onChange) {
      onChange(addDays(value, 1));
    }
  };

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minWidth: 0, ...style }}>
      <DateNavButton direction="prev" onClick={handlePrev} disabled={disabled} size={buttonSize} />
      <div style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: '1px solid #334155',
        borderRadius: '6px',
        padding: '4px 8px',
        backgroundColor: '#1e293b',
        minWidth: '54px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        ...inputStyle
      }}>
        <span style={{
          fontSize: '0.82rem',
          fontWeight: 700,
          color: '#ffffff',
          pointerEvents: 'none',
          userSelect: 'none'
        }}>
          {formatMonthDay(value) || '선택'}
        </span>
        <input
          type="date"
          value={value || ''}
          min={min}
          max={max}
          disabled={disabled}
          title="클릭하여 달력에서 날짜 선택"
          onClick={(e) => {
            if (!disabled) {
              try { e.currentTarget.showPicker?.(); } catch { /* ignore */ }
            }
          }}
          onChange={(e) => onChange && onChange(e.target.value)}
          className={className}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: '100%',
            opacity: 0,
            cursor: disabled ? 'not-allowed' : 'pointer'
          }}
        />
      </div>
      <DateNavButton direction="next" onClick={handleNext} disabled={disabled} size={buttonSize} />
    </div>
  );
};

/**
 * Mobile Date Range Input with ONLY center arrows between startDate and endDate.
 * Outer prev/next arrows on startDate and endDate are removed.
 * Center arrows shift the entire range based on `periodPreset` or auto-infer step size.
 */
export const DateRangeWithArrows = ({
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onRangeChange,
  periodPreset = '',
  onPresetChange = null,
  disabled = false,
  style = {},
  inputStyle = {},
  className = '',
  buttonSize = 12,
  theme = 'light',
  compact = true
}) => {
  const stepLabel = getRangeStepLabel(startDate, endDate, periodPreset);
  const isDark = theme === 'dark';

  const handleShiftBoth = (dir) => {
    const res = shiftDateRangeByPreset(startDate, endDate, dir, periodPreset);
    if (onRangeChange) {
      onRangeChange({ startDate: res.startDate, endDate: res.endDate, nextPreset: res.nextPreset, stepMode: res.stepMode });
    } else {
      if (onStartDateChange) onStartDateChange(res.startDate);
      if (onEndDateChange) onEndDateChange(res.endDate);
    }
    if (onPresetChange && res.nextPreset && (periodPreset === '상반기' || periodPreset === '하반기')) {
      onPresetChange(res.nextPreset);
    }
  };

  const renderDateBox = (val, onChange, label) => (
    <div
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flex: 1,
        minWidth: compact ? '58px' : '112px',
        height: '28px',
        padding: '0 6px',
        border: `1px solid ${isDark ? '#334155' : '#cbd5e1'}`,
        borderRadius: '6px',
        backgroundColor: isDark ? '#1e293b' : '#ffffff',
        cursor: disabled ? 'not-allowed' : 'pointer',
        boxSizing: 'border-box',
        ...inputStyle
      }}
      title={`클릭하여 ${label} 달력 선택`}
    >
      <span
        style={{
          fontSize: '0.8rem',
          fontWeight: 700,
          color: isDark ? '#ffffff' : '#1e293b',
          pointerEvents: 'none',
          userSelect: 'none',
          whiteSpace: 'nowrap'
        }}
      >
        {compact ? (formatMonthDay(val) || '선택') : (val || '선택')}
      </span>
      <input
        type="date"
        value={val || ''}
        disabled={disabled}
        onClick={(e) => {
          if (!disabled) {
            try { e.currentTarget.showPicker?.(); } catch { /* ignore */ }
          }
        }}
        onChange={(e) => onChange && onChange(e.target.value)}
        className={className}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: disabled ? 'not-allowed' : 'pointer'
        }}
      />
    </div>
  );

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', minWidth: 0, ...style }}>
      {renderDateBox(startDate, onStartDateChange, '시작일')}
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '2px',
          padding: '2px 3px',
          backgroundColor: isDark ? '#0f172a' : '#f1f5f9',
          border: `1px solid ${isDark ? '#334155' : '#cbd5e1'}`,
          borderRadius: '6px',
          flexShrink: 0
        }}
        title={`선택 기준(${stepLabel}) 단위로 기간 이동`}
      >
        <DateNavButton
          direction="prev"
          title={`이전 ${stepLabel} 이동`}
          onClick={() => handleShiftBoth(-1)}
          disabled={disabled}
          size={buttonSize}
          style={{
            width: '20px',
            height: '20px',
            minWidth: '20px',
            backgroundColor: isDark ? '#1e293b' : '#ffffff',
            color: isDark ? '#60a5fa' : '#2563eb',
            borderColor: isDark ? '#334155' : '#93c5fd'
          }}
        />
        <span style={{ color: isDark ? '#cbd5e1' : '#475569', fontWeight: 800, fontSize: '0.78rem', padding: '0 2px', userSelect: 'none' }}>~</span>
        <DateNavButton
          direction="next"
          title={`다음 ${stepLabel} 이동`}
          onClick={() => handleShiftBoth(1)}
          disabled={disabled}
          size={buttonSize}
          style={{
            width: '20px',
            height: '20px',
            minWidth: '20px',
            backgroundColor: isDark ? '#1e293b' : '#ffffff',
            color: isDark ? '#60a5fa' : '#2563eb',
            borderColor: isDark ? '#334155' : '#93c5fd'
          }}
        />
      </div>
      {renderDateBox(endDate, onEndDateChange, '종료일')}
    </div>
  );
};
