import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Info,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X
} from 'lucide-react';
import { callAuth } from '../auth/client';

const statuses = {
  pending: '초대 대기',
  connected: '연결 완료',
  expired: '만료',
  disconnected: '연결 해제',
  revoked: '취소됨'
};

const statusBadges = {
  pending: { bg: '#fef3c7', color: '#92400e', border: '#fde68a' },
  connected: { bg: '#dcfce7', color: '#166534', border: '#bbf7d0' },
  expired: { bg: '#f1f5f9', color: '#475569', border: '#e2e8f0' },
  disconnected: { bg: '#ffedd5', color: '#9a3412', border: '#fed7aa' },
  revoked: { bg: '#fee2e2', color: '#991b1b', border: '#fecaca' }
};

const invitationPage = 'https://linker-x-project.vercel.app/';

function formatExpiryDate(value) {
  if (!value) return '';
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

export default function DelegatedStaffInvite({ company, onClose }) {
  const [email, setEmail] = useState('');
  const [rows, setRows] = useState(null);
  const [message, setMessage] = useState('');
  const [listError, setListError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  async function refresh() {
    setLoading(true);
    setListError('');
    try {
      const done = await callAuth('manageDelegatedStaffInvitations', { action: 'list', companyId: company.id });
      if (!Array.isArray(done?.items)) throw new Error('초대 내역을 확인할 수 없습니다.');
      setRows(done.items);
    } catch (err) {
      setRows(null);
      setListError(
        err?.code === 'functions/not-found'
          ? '초대 서버 기능이 아직 연결되지 않았습니다.'
          : '초대 내역 조회 실패: ' + (err?.message || '다시 시도해 주세요.')
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [company.id]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  async function invite(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const done = await callAuth('manageDelegatedStaffInvitations', { action: 'create', companyId: company.id, email });
      if (!done?.ok) throw new Error('초대 등록을 확인할 수 없습니다.');
      setMessage(
        done.reused
          ? '이미 유효한 초대가 있습니다. 아래 접속 주소를 직원에게 공유해 주세요.'
          : '초대가 등록됐습니다. 이메일은 자동 발송되지 않습니다. 아래 접속 주소를 직원에게 공유해 주세요.'
      );
      setEmail('');
      await refresh();
    } catch (err) {
      setMessage('초대 등록 실패: ' + (err?.message || '다시 시도해 주세요.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyUrl() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(invitationPage);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      /* ignore clipboard denial */
    }
  }

  const isFormDisabled = busy || loading || !!listError;
  const isErrorMsg = message.startsWith('초대 등록 실패');
  const isReusedMsg = !isErrorMsg && message.includes('이미 유효한');
  const feedbackStyle = isErrorMsg
    ? { bg: '#fef2f2', border: '#fecaca', color: '#b91c1c', Icon: AlertCircle }
    : isReusedMsg
      ? { bg: '#fffbeb', border: '#fde68a', color: '#b45309', Icon: Clock }
      : { bg: '#f0fdf4', border: '#bbf7d0', color: '#15803d', Icon: CheckCircle2 };

  return (
    <div
      className="sa-modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10002,
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px'
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="회원사 직원 초대"
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '22px',
          width: 'min(580px, 100%)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.35)',
          border: '1px solid #e2e8f0'
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '22px 24px 16px',
            borderBottom: '1px solid #f1f5f9',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px'
          }}
        >
          <div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '3px 10px',
                borderRadius: '999px',
                backgroundColor: '#eff6ff',
                color: '#2563eb',
                fontSize: '0.73rem',
                fontWeight: 800
              }}
            >
              <ShieldCheck size={13} /> 슈퍼관리자 대행 초대
            </span>
            <h2 style={{ margin: '6px 0 0', fontSize: '1.22rem', fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
              회원사 직원 초대
            </h2>
          </div>
          <button
            type="button"
            aria-label="닫기"
            disabled={busy}
            onClick={onClose}
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '999px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#f8fafc',
              color: '#64748b',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: busy ? 'not-allowed' : 'pointer',
              flexShrink: 0
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            padding: '20px 24px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}
        >
          {/* Target Company Card */}
          <div
            style={{
              backgroundColor: '#f8fafc',
              borderRadius: '14px',
              border: '1px solid #e2e8f0',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
              <div
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '11px',
                  backgroundColor: '#eff6ff',
                  border: '1px solid #dbeafe',
                  color: '#2563eb',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Building2 size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b' }}>초대 대상 회원사</div>
                <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#0f172a', wordBreak: 'break-word' }}>
                  {company.name || company.companyName || company.id}
                </div>
              </div>
            </div>
            <span
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
                fontSize: '0.75rem',
                fontWeight: 700,
                color: '#475569',
                backgroundColor: '#ffffff',
                border: '1px solid #e2e8f0',
                padding: '4px 10px',
                borderRadius: '8px'
              }}
            >
              {company.id}
            </span>
          </div>

          {/* Policy Notice */}
          <div
            style={{
              backgroundColor: '#f0f9ff',
              border: '1px solid #bae6fd',
              color: '#0369a1',
              borderRadius: '12px',
              padding: '11px 14px',
              fontSize: '0.8rem',
              lineHeight: 1.5,
              display: 'flex',
              alignItems: 'flex-start',
              gap: '9px'
            }}
          >
            <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              초대받은 직원이 같은 이메일로 로그인하고 ‘도착한 초대장’을 수락하면 연결됩니다. 본사 또는 대표 권한은 부여하지 않습니다.
            </span>
          </div>

          {/* Invite Form */}
          <form onSubmit={invite} style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <label style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>직원 이메일</span>
              <div style={{ position: 'relative' }}>
                <Mail
                  size={16}
                  color="#94a3b8"
                  style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
                />
                <input
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  style={{
                    display: 'block',
                    width: '100%',
                    padding: '11px 14px 11px 38px',
                    border: '1px solid #cbd5e1',
                    borderRadius: '10px',
                    fontSize: '0.9rem',
                    color: '#0f172a',
                    backgroundColor: '#ffffff',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            </label>
            <button
              type="submit"
              disabled={isFormDisabled}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '11px 18px',
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#2563eb',
                color: '#ffffff',
                fontSize: '0.88rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: isFormDisabled ? 'not-allowed' : 'pointer',
                opacity: isFormDisabled ? 0.55 : 1,
                height: '42px'
              }}
            >
              <UserPlus size={16} />
              <span>{busy ? '등록 중...' : '초대 등록'}</span>
            </button>
          </form>

          {/* Status Message Banner */}
          {message && (
            <div
              role="status"
              style={{
                backgroundColor: feedbackStyle.bg,
                border: `1px solid ${feedbackStyle.border}`,
                color: feedbackStyle.color,
                borderRadius: '10px',
                padding: '10px 13px',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '8px',
                lineHeight: 1.45
              }}
            >
              <feedbackStyle.Icon size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{message}</span>
            </div>
          )}

          {/* Share URL Box */}
          <div
            style={{
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '12px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <a
                href={invitationPage}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  color: '#2563eb',
                  textDecoration: 'none'
                }}
              >
                <span>직원용 접속 주소</span>
                <ExternalLink size={13} />
              </a>
              <button
                type="button"
                onClick={handleCopyUrl}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: copied ? '#15803d' : '#334155',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span>{copied ? '복사됨' : '복사'}</span>
              </button>
            </div>
            <div style={{ fontSize: '0.75rem', color: '#64748b', lineHeight: 1.4 }}>
              이메일은 자동 전송되지 않습니다. 위 주소({invitationPage})를 직원에게 직접 공유해 주세요.
            </div>
          </div>

          {/* Recent Invitations List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>
                  최근 초대 및 연결 상태
                </h3>
                {!loading && !listError && (
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      color: '#475569',
                      backgroundColor: '#f1f5f9',
                      padding: '2px 8px',
                      borderRadius: '999px'
                    }}
                  >
                    {rows?.length ?? 0}건
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={loading || busy}
                onClick={refresh}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 11px',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#ffffff',
                  color: '#334155',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: loading || busy ? 'not-allowed' : 'pointer',
                  opacity: loading || busy ? 0.6 : 1
                }}
              >
                <RefreshCw size={13} />
                <span>새로고침</span>
              </button>
            </div>

            {loading ? (
              <div
                role="status"
                style={{
                  padding: '18px',
                  borderRadius: '12px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  textAlign: 'center',
                  fontSize: '0.82rem',
                  color: '#64748b',
                  fontWeight: 600
                }}
              >
                초대 내역을 확인하는 중입니다.
              </div>
            ) : listError ? (
              <div
                role="alert"
                style={{
                  padding: '12px 14px',
                  borderRadius: '12px',
                  backgroundColor: '#fef2f2',
                  border: '1px solid #fecaca',
                  color: '#b91c1c',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px'
                }}
              >
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>{listError}</span>
              </div>
            ) : rows?.length ? (
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px'
                }}
              >
                {rows.map((row) => {
                  const badge = statusBadges[row.status] || statusBadges.expired;
                  const label = statuses[row.status] || '상태 확인 필요';
                  const expiryText = formatExpiryDate(row.expiresAt);
                  return (
                    <li
                      key={row.id}
                      style={{
                        backgroundColor: '#ffffff',
                        border: '1px solid #e2e8f0',
                        borderRadius: '12px',
                        padding: '11px 14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        flexWrap: 'wrap'
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.86rem', fontWeight: 700, color: '#0f172a', wordBreak: 'break-all' }}>
                          {row.email}
                        </div>
                        {expiryText && (
                          <div style={{ fontSize: '0.73rem', color: '#64748b', marginTop: '2px' }}>
                            만료: {expiryText}
                          </div>
                        )}
                      </div>
                      <strong
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          backgroundColor: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {label}
                      </strong>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div
                style={{
                  padding: '18px',
                  borderRadius: '12px',
                  border: '1px dashed #cbd5e1',
                  backgroundColor: '#f8fafc',
                  textAlign: 'center',
                  fontSize: '0.82rem',
                  color: '#64748b'
                }}
              >
                등록된 대행 초대가 없습니다.
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 24px',
            borderTop: '1px solid #f1f5f9',
            backgroundColor: '#f8fafc',
            display: 'flex',
            justifyContent: 'flex-end'
          }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            style={{
              padding: '9px 20px',
              borderRadius: '10px',
              border: '1px solid #cbd5e1',
              backgroundColor: '#ffffff',
              color: '#334155',
              fontSize: '0.85rem',
              fontWeight: 700,
              cursor: busy ? 'not-allowed' : 'pointer',
              opacity: busy ? 0.6 : 1
            }}
          >
            닫기
          </button>
        </div>
      </section>
    </div>
  );
}
