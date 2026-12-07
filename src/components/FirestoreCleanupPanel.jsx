import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  Download,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Info
} from 'lucide-react';
import { callAuth } from '../auth/client';

function buildCleanupCandidates(report) {
  if (!report) return [];
  const items = [];

  for (const o of report.orphanCompanies || []) {
    const subText = (o.subcollections || []).map(s => `${s.name}(${s.docCount})`).join(', ') || '하위 컬렉션';
    items.push({
      key: `orphanCompany:${o.id}`,
      badge: '고아 회원사',
      badgeStyle: { bg: '#fee2e2', color: '#b91c1c', border: '#fecaca' },
      title: `companies/${o.id}`,
      description: `상위 회원사 문서 없음 · 잔여 하위 컬렉션: ${subText}`,
      count: o.totalOrphanDocs || 0,
      target: { type: 'orphanCompany', companyId: o.id }
    });
  }

  for (const c of report.companies || []) {
    for (const ch of c.bundleHealth?.orphanChunks || []) {
      items.push({
        key: `orphanChunk:${c.id}:${ch.docId}`,
        badge: '고아 번들 청크',
        badgeStyle: { bg: '#fef3c7', color: '#92400e', border: '#fde68a' },
        title: `${c.name || c.id} / ${ch.docId}`,
        description: `미참조 청크 (${ch.reason || 'stale'}) · ${ch.itemCount || 0}개 항목`,
        count: 1,
        target: { type: 'orphanChunk', companyId: c.id, docId: ch.docId }
      });
    }
  }

  for (const col of report.legacySettingsCollections || []) {
    if (col.parentCompanyExists) continue;
    items.push({
      key: `legacySettings:${col.name}`,
      badge: '구형 설정(고아)',
      badgeStyle: { bg: '#ffedd5', color: '#9a3412', border: '#fed7aa' },
      title: col.name,
      description: `삭제/미존재 회원사(${col.targetCompanyId})의 구형 설정 컬렉션`,
      count: col.docCount || 0,
      target: { type: 'legacySettingsCollection', collectionName: col.name }
    });
  }

  const inv = report.invitations || {};
  const expiredAndRevokedInvCount = (inv.pendingExpired || 0) + (inv.revoked || 0);
  if (expiredAndRevokedInvCount > 0) {
    items.push({
      key: 'expiredInvitations',
      badge: '만료·취소 초대장',
      badgeStyle: { bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
      title: 'invitations (만료 · 취소)',
      description: `기한 만료 ${inv.pendingExpired || 0}건, 취소 ${inv.revoked || 0}건 (수락 완료 건 보존)`,
      count: expiredAndRevokedInvCount,
      target: { type: 'expiredInvitations', minExpiredDays: 0 }
    });
  }

  const aging = report.operationalLogsAging || [];
  const errLog = aging.find(a => a.collection === 'error_logs');
  if (errLog && errLog.olderThan30Days > 0) {
    items.push({
      key: 'operationalLogs:error_logs',
      badge: '운영 로그 30일+',
      badgeStyle: { bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' },
      title: 'error_logs (30일 경과)',
      description: `전체 ${errLog.totalDocs}건 중 30일 이상 경과 로그`,
      count: errLog.olderThan30Days,
      target: { type: 'operationalLogs', collection: 'error_logs', retentionDays: 30 }
    });
  }

  const trLog = aging.find(a => a.collection === 'telemetry_traffic');
  if (trLog && trLog.olderThan90Days > 0) {
    items.push({
      key: 'operationalLogs:telemetry_traffic',
      badge: '트래픽 통계 90일+',
      badgeStyle: { bg: '#e0f2fe', color: '#0369a1', border: '#bae6fd' },
      title: 'telemetry_traffic (90일 경과)',
      description: `전체 ${trLog.totalDocs}건 중 90일 이상 경과 통계`,
      count: trLog.olderThan90Days,
      target: { type: 'operationalLogs', collection: 'telemetry_traffic', retentionDays: 90 }
    });
  }

  return items;
}

export default function FirestoreCleanupPanel() {
  const [report, setReport] = useState(null);
  const [ttlPolicies, setTtlPolicies] = useState([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');

  const [selectedKeys, setSelectedKeys] = useState([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState(null);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [cleanupBusy, setCleanupBusy] = useState(false);
  const [cleanupResult, setCleanupResult] = useState(null);
  const [actionError, setActionError] = useState('');

  const [ttlBusy, setTtlBusy] = useState(false);
  const [ttlResult, setTtlResult] = useState(null);

  const candidates = useMemo(() => buildCleanupCandidates(report), [report]);
  const selectedTargets = useMemo(
    () => candidates.filter(c => selectedKeys.includes(c.key)).map(c => c.target),
    [candidates, selectedKeys]
  );

  const handleRunScan = async () => {
    setScanning(true);
    setScanError('');
    setActionError('');
    try {
      const res = await callAuth('auditFirestoreData', {});
      if (!res?.report) throw new Error('진단 리포트를 받지 못했습니다.');
      setReport(res.report);
      if (Array.isArray(res.ttlPolicies)) {
        setTtlPolicies(res.ttlPolicies);
      }
      const nextCandidates = buildCleanupCandidates(res.report);
      setSelectedKeys(prev => prev.filter(k => nextCandidates.some(c => c.key === k)));
    } catch (err) {
      setScanError(err?.message || 'Firestore 진단에 실패했습니다.');
    } finally {
      setScanning(false);
    }
  };

  const toggleKey = (key) => {
    setSelectedKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
  };

  const handleDownloadBackup = async () => {
    if (selectedTargets.length === 0 || backupBusy) return;
    setBackupBusy(true);
    setActionError('');
    setBackupStatus(null);
    try {
      const res = await callAuth('exportFirestoreCleanupBackup', { targets: selectedTargets });
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `linkerx-firestore-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupStatus({
        exportedDocsCount: res?.exportedDocsCount || 0,
        totalCandidateDocs: res?.totalCandidateDocs || 0,
        truncated: Boolean(res?.truncated)
      });
    } catch (err) {
      setActionError(err?.message || 'JSON 백업 다운로드 중 오류가 발생했습니다.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExecuteCleanup = async () => {
    if (selectedTargets.length === 0 || confirmPhrase.trim() !== '정리 실행' || cleanupBusy) return;
    setCleanupBusy(true);
    setActionError('');
    setCleanupResult(null);
    try {
      const res = await callAuth('cleanupFirestoreLeftovers', {
        targets: selectedTargets,
        confirmPhrase: confirmPhrase.trim()
      });
      setCleanupResult(res);
      setConfirmPhrase('');
      setSelectedKeys([]);
      await handleRunScan();
    } catch (err) {
      setActionError(err?.message || '잔여 데이터 정리 중 오류가 발생했습니다.');
    } finally {
      setCleanupBusy(false);
    }
  };

  const handleBackfillTtl = async (dryRun) => {
    if (ttlBusy) return;
    setTtlBusy(true);
    setActionError('');
    try {
      const res = await callAuth('backfillOperationalLogTtl', { dryRun });
      setTtlResult(res);
      if (!dryRun && report) {
        await handleRunScan();
      }
    } catch (err) {
      setActionError(err?.message || '운영 로그 TTL 적용 중 오류가 발생했습니다.');
    } finally {
      setTtlBusy(false);
    }
  };

  const summary = report?.summary;
  const legacyCompanies = (report?.companies || []).filter(c => (c.bundleHealth?.legacySubcollectionDocs || 0) > 0);
  const unknownCollections = report?.unknownRootCollections || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          padding: '16px',
          border: '1px solid #e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px'
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Database size={17} color="#2563eb" />
            <span>DB 잔여 데이터 진단 · 선택 정리 & TTL</span>
          </h3>
          <button
            type="button"
            data-testid="btn-run-firestore-audit"
            onClick={handleRunScan}
            disabled={scanning || cleanupBusy}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '7px',
              padding: '10px 16px',
              borderRadius: '10px',
              border: 'none',
              backgroundColor: '#2563eb',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.86rem',
              cursor: scanning ? 'not-allowed' : 'pointer',
              opacity: scanning ? 0.65 : 1,
              width: '100%'
            }}
          >
            <RefreshCw size={15} className={scanning ? 'animate-spin' : ''} />
            <span>{scanning ? 'DB 스캔 중...' : 'DB 잔여 데이터 스캔'}</span>
          </button>
        </div>

        <div
          style={{
            backgroundColor: '#f0f9ff',
            border: '1px solid #bae6fd',
            color: '#0369a1',
            borderRadius: '10px',
            padding: '10px 12px',
            fontSize: '0.76rem',
            lineHeight: 1.45,
            display: 'flex',
            alignItems: 'flex-start',
            gap: '7px'
          }}
        >
          <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>
            활성 회원사 업무 데이터(거래처·품목·전표·재고·직원) 및 감사 이력(<code>authAudit</code>·<code>deletionAudit</code>)은 영구 보호됩니다.
          </span>
        </div>

        {scanError && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: '10px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: '0.8rem',
              fontWeight: 600
            }}
          >
            {scanError}
          </div>
        )}
      </div>

      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
          {[
            { label: '고아 회원사/문서', value: `${summary.orphanCompaniesCount}개 · ${summary.orphanCompanyDocsTotal}건`, color: summary.orphanCompaniesCount > 0 ? '#dc2626' : '#0f172a' },
            { label: '고아 청크', value: `${summary.orphanChunkDocsTotal}건`, color: summary.orphanChunkDocsTotal > 0 ? '#d97706' : '#0f172a' },
            { label: '만료 초대장', value: `${summary.expiredPendingInvitationsCount}건`, color: '#2563eb' },
            { label: '30일+/90일+ 로그', value: `${summary.agingLogsOver30dTotal} · ${summary.agingLogsOver90dTotal}건`, color: '#0369a1' }
          ].map(kpi => (
            <div key={kpi.label} style={{ backgroundColor: '#ffffff', borderRadius: '10px', padding: '11px 12px', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b' }}>{kpi.label}</div>
              <div style={{ fontSize: '0.96rem', fontWeight: 800, color: kpi.color, marginTop: '3px' }}>{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {report && (
        <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>
              정리 가능 잔여 항목 ({candidates.length}종)
            </h4>
            {candidates.length > 0 && (
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  onClick={() => setSelectedKeys(candidates.map(c => c.key))}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#f8fafc', fontSize: '0.72rem', fontWeight: 700 }}
                >
                  전체
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKeys([])}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', fontSize: '0.72rem', fontWeight: 600 }}
                >
                  해제
                </button>
              </div>
            )}
          </div>

          {candidates.length === 0 ? (
            <div style={{ padding: '16px', borderRadius: '10px', border: '1px dashed #cbd5e1', backgroundColor: '#f8fafc', textAlign: 'center', fontSize: '0.8rem', color: '#16a34a', fontWeight: 700 }}>
              즉시 정리할 고아 데이터나 만료 찌꺼기가 없습니다.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {candidates.map(item => {
                const checked = selectedKeys.includes(item.key);
                return (
                  <label
                    key={item.key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: checked ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                      backgroundColor: checked ? '#eff6ff' : '#ffffff'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', minWidth: 0, flex: 1 }}>
                      <input
                        type="checkbox"
                        data-testid={`cleanup-target-${item.key}`}
                        checked={checked}
                        onChange={() => toggleKey(item.key)}
                        style={{ marginTop: '3px', width: '16px', height: '16px' }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <span
                          style={{
                            display: 'inline-block',
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            padding: '1px 7px',
                            borderRadius: '999px',
                            backgroundColor: item.badgeStyle.bg,
                            color: item.badgeStyle.color,
                            border: `1px solid ${item.badgeStyle.border}`,
                            marginBottom: '3px'
                          }}
                        >
                          {item.badge}
                        </span>
                        <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a', wordBreak: 'break-all' }}>{item.title}</div>
                        <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: '2px' }}>{item.description}</div>
                      </div>
                    </div>
                    <strong style={{ fontSize: '0.8rem', color: '#0f172a', whiteSpace: 'nowrap' }}>{item.count}건</strong>
                  </label>
                );
              })}
            </div>
          )}

          {candidates.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', backgroundColor: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                data-testid="btn-backup-cleanup-targets"
                disabled={selectedTargets.length === 0 || backupBusy || cleanupBusy}
                onClick={handleDownloadBackup}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  opacity: selectedTargets.length === 0 ? 0.5 : 1
                }}
              >
                <Download size={14} />
                <span>{backupBusy ? '백업 생성 중...' : `선택 항목 JSON 백업 (${selectedTargets.length}종)`}</span>
              </button>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  data-testid="cleanup-confirm-input"
                  value={confirmPhrase}
                  onChange={e => setConfirmPhrase(e.target.value)}
                  placeholder="정리 실행"
                  style={{ flex: 1, padding: '9px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.82rem', backgroundColor: '#ffffff', minWidth: 0 }}
                />
                <button
                  type="button"
                  data-testid="btn-execute-cleanup"
                  disabled={selectedTargets.length === 0 || confirmPhrase.trim() !== '정리 실행' || cleanupBusy}
                  onClick={handleExecuteCleanup}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '9px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: '#dc2626',
                    color: '#ffffff',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    opacity: selectedTargets.length === 0 || confirmPhrase.trim() !== '정리 실행' ? 0.45 : 1,
                    whiteSpace: 'nowrap'
                  }}
                >
                  <Trash2 size={14} />
                  <span>{cleanupBusy ? '삭제 중...' : '안전 삭제'}</span>
                </button>
              </div>
            </div>
          )}

          {backupStatus && (
            <div data-testid="cleanup-backup-status" style={{ padding: '9px 12px', borderRadius: '8px', backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', fontSize: '0.76rem', fontWeight: 700 }}>
              <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: '5px' }} />
              JSON 백업 완료 ({backupStatus.exportedDocsCount}건)
            </div>
          )}

          {cleanupResult && (
            <div data-testid="cleanup-result-banner" style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontSize: '0.78rem', fontWeight: 700 }}>
              정리 완료: 총 {cleanupResult.totalDeleted}건 삭제됨
            </div>
          )}

          {actionError && (
            <div role="alert" style={{ padding: '9px 12px', borderRadius: '8px', backgroundColor: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: '0.78rem', fontWeight: 600 }}>
              {actionError}
            </div>
          )}

          {(unknownCollections.length > 0 || legacyCompanies.length > 0) && (
            <div style={{ backgroundColor: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '10px 12px', fontSize: '0.74rem', color: '#92400e' }}>
              <div style={{ fontWeight: 800, marginBottom: '3px' }}>
                <AlertTriangle size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                수동 확인 필요 (자동 삭제 제외)
              </div>
              {unknownCollections.length > 0 && <div>• 미등록 루트: {unknownCollections.map(u => `${u.name}(${u.docCount})`).join(', ')}</div>}
              {legacyCompanies.length > 0 && <div>• 구형 개별 하위문서: {legacyCompanies.map(c => `${c.id}(${c.bundleHealth.legacySubcollectionDocs})`).join(', ')}</div>}
            </div>
          )}
        </div>
      )}

      {/* 운영 로그 TTL 카드 */}
      <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div>
          <h4 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={16} color="#0284c7" />
            <span>운영 로그 자동 만료(TTL) 정책</span>
          </h4>
          <p style={{ margin: '4px 0 0', fontSize: '0.74rem', color: '#64748b', lineHeight: 1.4 }}>
            매일 04:00(KST) 정기 정리 + Firestore TTL(<code>expireAt</code>) 정책으로 운영 로그만 자동 만료됩니다.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {(ttlPolicies.length > 0 ? ttlPolicies : [
            { key: 'error_logs', label: 'error_logs', scope: '발생 후 30일 자동 만료' },
            { key: 'telemetry_traffic', label: 'telemetry_traffic', scope: '수집 후 90일 자동 만료' },
            { key: 'invitations', label: 'invitations (만료/취소)', scope: '만료/취소 후 30일 · 수락 건 보존' }
          ]).map(p => (
            <div key={p.key || p.collection} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '8px 10px', borderRadius: '8px', backgroundColor: '#f8fafc', fontSize: '0.76rem' }}>
              <span style={{ fontWeight: 700, color: '#0f172a' }}>{p.label}</span>
              <span style={{ color: '#0369a1', fontWeight: 600 }}>{p.scope}</span>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            data-testid="btn-backfill-ttl-dryrun"
            disabled={ttlBusy}
            onClick={() => handleBackfillTtl(true)}
            style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', color: '#334155', fontSize: '0.76rem', fontWeight: 700 }}
          >
            TTL 미적용 확인
          </button>
          <button
            type="button"
            data-testid="btn-backfill-ttl-apply"
            disabled={ttlBusy}
            onClick={() => handleBackfillTtl(false)}
            style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: 'none', backgroundColor: '#0284c7', color: '#ffffff', fontSize: '0.76rem', fontWeight: 700 }}
          >
            {ttlBusy ? '적용 중...' : '기존 로그 TTL 적용'}
          </button>
        </div>

        {ttlResult && (
          <div data-testid="ttl-backfill-result" style={{ padding: '9px 11px', borderRadius: '8px', backgroundColor: ttlResult.dryRun ? '#f8fafc' : '#f0fdf4', border: `1px solid ${ttlResult.dryRun ? '#cbd5e1' : '#bbf7d0'}`, color: ttlResult.dryRun ? '#334155' : '#15803d', fontSize: '0.74rem' }}>
            {ttlResult.dryRun ? '미적용 확인:' : '적용 완료:'} 에러로그 {ttlResult.stats?.error_logs?.missingTtl || 0}건 · 트래픽 {ttlResult.stats?.telemetry_traffic?.missingTtl || 0}건 · 초대장 {ttlResult.stats?.invitations?.missingTtl || 0}건
          </div>
        )}

        <div style={{ fontSize: '0.72rem', color: '#64748b', display: 'flex', alignItems: 'center', gap: '5px' }}>
          <Info size={13} />
          <span>수락 완료 초대장 및 활성 회원사 업무 데이터는 만료 대상에서 제외됩니다.</span>
        </div>
      </div>
    </div>
  );
}
