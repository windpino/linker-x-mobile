import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import './HelpTooltip.css';

/**
 * Reusable hover + click `?` help icon tooltip.
 * Shows a floating viewport-clamped popover when hovering or clicking the icon.
 */
export default function HelpTooltip({
  text = '',
  title = '',
  items = null,
  size = 15,
  placement = 'bottom',
  className = '',
  label = '도움말'
}) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState({ top: -9999, left: -9999, actualPlacement: placement });
  const triggerRef = useRef(null);
  const popoverRef = useRef(null);
  const hideTimerRef = useRef(null);

  const isOpen = hovered || pinned;

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;
    const rect = triggerEl.getBoundingClientRect();
    const popEl = popoverRef.current;
    const popWidth = Math.min(320, Math.max(200, popEl?.offsetWidth || 260));
    const popHeight = popEl?.offsetHeight || 90;
    const margin = 10;

    let actualPlacement = placement;
    let top = rect.bottom + 8;
    if (placement === 'top' || (placement === 'bottom' && rect.bottom + 8 + popHeight > window.innerHeight - margin && rect.top - 8 - popHeight > margin)) {
      actualPlacement = 'top';
      top = Math.max(margin, rect.top - popHeight - 8);
    } else if (top + popHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - popHeight - margin);
    }

    let left = rect.left + rect.width / 2 - popWidth / 2;
    if (left < margin) left = margin;
    if (left + popWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popWidth - margin);
    }

    setPos({ top, left, actualPlacement });
  }, [placement]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const rafId = requestAnimationFrame(updatePosition);
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!pinned) return;
    const onPointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) return;
      setPinned(false);
      setHovered(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pinned]);

  useEffect(() => () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
  }, []);

  if (!text && (!Array.isArray(items) || items.length === 0)) return null;

  const scheduleHide = () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setHovered(false), 120);
  };

  const cancelHide = () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setHovered(true);
  };

  const popoverNode = isOpen && typeof document !== 'undefined'
    ? createPortal(
        <div
          ref={popoverRef}
          role="tooltip"
          className={`lx-help-popover ${pos.actualPlacement}`}
          style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
          onMouseEnter={cancelHide}
          onMouseLeave={scheduleHide}
          onClick={(e) => e.stopPropagation()}
        >
          {title && (
            <div className="lx-help-popover-header">
              <span className="lx-help-popover-title">{title}</span>
              {pinned && (
                <button
                  type="button"
                  className="lx-help-popover-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPinned(false);
                    setHovered(false);
                  }}
                  aria-label="도움말 닫기"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          )}
          {text && <div className="lx-help-popover-text">{text}</div>}
          {Array.isArray(items) && items.length > 0 && (
            <ul className="lx-help-popover-list">
              {items.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </div>,
        document.body
      )
    : null;

  return (
    <span className={`lx-help-wrap ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        className={`lx-help-trigger ${pinned ? 'is-pinned' : ''}`}
        aria-label={label}
        aria-expanded={isOpen}
        onMouseEnter={cancelHide}
        onMouseLeave={scheduleHide}
        onFocus={() => setHovered(true)}
        onBlur={() => {
          if (!pinned) setHovered(false);
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setPinned(prev => !prev);
          setHovered(false);
        }}
      >
        <HelpCircle size={size} strokeWidth={2.2} />
      </button>
      {popoverNode}
    </span>
  );
}
