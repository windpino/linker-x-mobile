import React, { useState, useRef, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Info, Trash2, X } from 'lucide-react';

/**
 * Linker-X 자체 디자인 확인/안내 다이얼로그
 * 내장 브라우저의 native window.confirm/alert 제목(Antigravity) 노출을 방지하고
 * 일관된 밝은 톤 UI와 키보드(Enter/Escape) 지원을 제공합니다.
 */
export function ConfirmDialogModal({
  open = false,
  title = '확인',
  message = '',
  confirmText = '확인',
  cancelText = '취소',
  variant = 'primary',
  hideCancel = false,
  onConfirm,
  onCancel
}) {
  const confirmBtnRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      try {
        confirmBtnRef.current?.focus();
      } catch {}
    }, 20);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (hideCancel) {
          onConfirm && onConfirm();
        } else {
          onCancel && onCancel();
        }
      } else if (e.key === 'Enter' && !e.shiftKey) {
        const tag = e.target?.tagName?.toLowerCase();
        if (tag !== 'textarea') {
          e.preventDefault();
          e.stopPropagation();
          onConfirm && onConfirm();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, hideCancel, onConfirm, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  const isDanger = variant === 'danger';
  const isInfo = variant === 'info';

  const iconBg = isDanger ? '#fef2f2' : isInfo ? '#eff6ff' : '#f0f9ff';
  const iconBorder = isDanger ? '#fecaca' : isInfo ? '#bfdbfe' : '#bae6fd';
  const iconColor = isDanger ? '#dc2626' : '#2563eb';
  const confirmBg = isDanger ? '#ef4444' : '#2563eb';
  const confirmShadow = isDanger
    ? '0 4px 12px rgba(239, 68, 68, 0.25)'
    : '0 4px 12px rgba(37, 99, 235, 0.22)';

  const IconComp = isDanger ? Trash2 : isInfo ? Info : AlertTriangle;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="linkerx-confirm-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (hideCancel) {
            onConfirm && onConfirm();
          } else {
            onCancel && onCancel();
          }
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '420px',
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 50px rgba(15, 23, 42, 0.18)',
          overflow: 'hidden',
          fontFamily: 'inherit'
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 18px 12px',
            borderBottom: '1px solid #f1f5f9',
            backgroundColor: '#f8fafc'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div
              style={{
                width: '34px',
                height: '34px',
                borderRadius: '10px',
                backgroundColor: iconBg,
                border: `1px solid ${iconBorder}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0
              }}
            >
              <IconComp size={18} color={iconColor} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.68rem', fontWeight: 800, color: '#2563eb', letterSpacing: '0.04em', lineHeight: 1.1 }}>
                Linker-X
              </div>
              <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a', marginTop: '2px', lineHeight: 1.25 }}>
                {title}
              </div>
            </div>
          </div>
          {!hideCancel && (
            <button
              type="button"
              onClick={() => onCancel && onCancel()}
              aria-label="닫기"
              style={{
                border: 'none',
                background: 'transparent',
                color: '#64748b',
                cursor: 'pointer',
                padding: '4px',
                borderRadius: '6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div
          style={{
            padding: '18px 20px',
            fontSize: '0.9rem',
            lineHeight: 1.6,
            color: '#334155',
            whiteSpace: 'pre-line',
            wordBreak: 'keep-all'
          }}
        >
          {message}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '8px',
            padding: '12px 18px 16px',
            backgroundColor: '#ffffff'
          }}
        >
          {!hideCancel && (
            <button
              type="button"
              onClick={() => onCancel && onCancel()}
              style={{
                padding: '9px 16px',
                borderRadius: '9px',
                border: '1px solid #cbd5e1',
                backgroundColor: '#ffffff',
                color: '#334155',
                fontSize: '0.86rem',
                fontWeight: 700,
                cursor: 'pointer',
                minWidth: '72px'
              }}
            >
              {cancelText}
            </button>
          )}
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={() => onConfirm && onConfirm()}
            style={{
              padding: '9px 18px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: confirmBg,
              color: '#ffffff',
              fontSize: '0.86rem',
              fontWeight: 700,
              cursor: 'pointer',
              minWidth: '78px',
              boxShadow: confirmShadow
            }}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}

export function useConfirmDialog() {
  const [dialogState, setDialogState] = useState(null);
  const resolverRef = useRef(null);

  const confirm = useCallback((options) => new Promise((resolve) => {
    if (resolverRef.current) {
      resolverRef.current(false);
    }
    resolverRef.current = resolve;
    setDialogState(typeof options === 'string' ? { message: options } : { ...(options || {}) });
  }), []);

  const handleClose = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setDialogState(null);
    if (resolve) resolve(result);
  }, []);

  const dialogProps = dialogState
    ? {
        open: true,
        ...dialogState,
        onConfirm: () => handleClose(true),
        onCancel: () => handleClose(false)
      }
    : { open: false };

  return { confirm, dialogProps };
}

export default ConfirmDialogModal;
