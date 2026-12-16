import React, { useState, useMemo } from 'react';
import { SUPER_ADMIN_SECTIONS } from '../utils/superAdminNavUtils';
import { formatStorageBytes, computeCompanyStorageSummary } from '../utils/companyStorageUtils';
import {
  Building2, Users, DollarSign, CheckCircle2, AlertTriangle, ShieldCheck,
  Server, Database, Cpu, Lock, ChevronRight,
  FileText, CalendarPlus, Settings, UserPlus, UserCheck,
  Calendar as CalendarIcon, Bell, BarChart2, Globe, RefreshCw
} from 'lucide-react';

const SuperAdminDashboard = ({
  activeSection = SUPER_ADMIN_SECTIONS.COMPANIES,
  onSwitchSection,
  companies = [],
  platformStaff = [],
  notices = [],
  masterSchedules = [],
  pendingCount = 0,
  csHistory = [],
  companyStorageMap = {},
  storageLoading = false,
  storageMeasuredAt = null,
  onRefreshStorage,
  onNavigateTab,
  onOpenAgencyModal,
  onOpenNoticeModal,
  onOpenScheduleModal,
  onOpenStaffManager
}) => {
  const [selectedRange] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}-01 ~ ${y}-${m}-${new Date(y, now.getMonth() + 1, 0).getDate()}`;
  });

  const isHqSection = activeSection === SUPER_ADMIN_SECTIONS.HQ;
  const storageSummary = useMemo(
    () => computeCompanyStorageSummary(companies, companyStorageMap),
    [companies, companyStorageMap]
  );

  const { activeCompanyCount, inactiveCompanyCount, totalMonthlySales, topCompanies } = useMemo(() => {
    let total = 0;
    let active = 0;
    let inactive = 0;
    const ranked = (Array.isArray(companies) ? companies : []).map(comp => {
      const fee = comp.monthlyFee !== undefined && comp.monthlyFee !== null ? Number(comp.monthlyFee) : 100000;
      if (comp.status !== 'inactive' && comp.status !== 'deleted') {
        active += 1;
        total += fee;
      } else if (comp.status === 'inactive' || comp.status === 'expired' || comp.status === 'suspended') {
        inactive += 1;
      }
      return {
        name: comp.name || comp.companyName || '회원사',
        amount: fee,
        plan: comp.plan || '스탠다드 요금제'
      };
    });
    ranked.sort((a, b) => b.amount - a.amount);
    const top5 = ranked.slice(0, 5).map((c, idx) => ({
      rank: idx + 1,
      ...c,
      share: total > 0 ? Number(((c.amount / total) * 100).toFixed(1)) : 0
    }));
    return {
      activeCompanyCount: active,
      inactiveCompanyCount: inactive,
      totalMonthlySales: total,
      topCompanies: top5
    };
  }, [companies]);

  const recentAgencies = companies && companies.length > 0
    ? companies.slice(0, 5).map((c, i) => ({
        no: i + 1,
        name: c.name || c.companyName || '회원사',
        ceo: c.ceo || '-',
        date: c.createdAt ? String(c.createdAt).slice(0, 10) : '-',
        status: c.status === 'inactive' ? '정지' : c.status === 'trial' ? '체험' : '활성'
      }))
    : [];

  const displayNotices = notices && notices.length > 0
    ? notices.slice(0, 5).map(n => ({
        type: n.type === 'urgent' ? '중요' : n.type === 'event' ? '이벤트' : '공지',
        typeColor: n.type === 'urgent' ? '#ef4444' : '#3b82f6',
        typeBg: n.type === 'urgent' ? '#fef2f2' : '#eff6ff',
        title: n.title || '공지사항',
        date: n.createdAt ? String(n.createdAt).slice(0, 10) : '-'
      }))
    : [];

  const companyMenuShortcuts = [
    { label: '회원사 통합 관리', sub: `${companies.length}개`, icon: Building2, color: '#2563eb', bg: '#eff6ff', onClick: () => onNavigateTab && onNavigateTab('agencies') },
    { label: '가입 · 소속 승인', sub: `대기 ${pendingCount}건`, icon: UserCheck, color: '#d97706', bg: '#fef3c7', onClick: () => onNavigateTab && onNavigateTab('approvals') },
    { label: '신규 회원사 등록', sub: '계정 생성', icon: UserPlus, color: '#0d9488', bg: '#ccfbf1', onClick: () => onOpenAgencyModal && onOpenAgencyModal() },
    { label: '고객 지원 · 상담', sub: `${csHistory.length}건`, icon: FileText, color: '#0284c7', bg: '#e0f2fe', onClick: () => onNavigateTab && onNavigateTab('cs') },
    { label: '홈페이지 가입·상담', sub: '상담 센터', icon: Globe, color: '#6366f1', bg: '#eef2ff', onClick: () => onNavigateTab && onNavigateTab('linkerx_home') },
    { label: '공지사항 관리', sub: `${notices.length}건`, icon: Bell, color: '#8b5cf6', bg: '#f3e8ff', onClick: () => onNavigateTab && onNavigateTab('notices') }
  ];

  const hqMenuShortcuts = [
    { label: '링커엑스 직원 관리', sub: `${platformStaff.length}명`, icon: Users, color: '#4f46e5', bg: '#eef2ff', onClick: () => onNavigateTab && onNavigateTab('staff') },
    { label: '일정 관리 (달력)', sub: `${masterSchedules.length}건`, icon: CalendarIcon, color: '#2563eb', bg: '#eff6ff', onClick: () => onNavigateTab && onNavigateTab('schedules') },
    { label: '이벤트 · 일정 등록', sub: '새 일정 추가', icon: CalendarPlus, color: '#f59e0b', bg: '#fef3c7', onClick: () => onOpenScheduleModal && onOpenScheduleModal() },
    { label: 'DB 정리 · 로그 TTL', sub: '유지보수', icon: Database, color: '#0284c7', bg: '#e0f2fe', onClick: () => onNavigateTab && onNavigateTab('db_cleanup') },
    { label: '시스템 환경설정', sub: '미스링·전역', icon: Settings, color: '#334155', bg: '#f1f5f9', onClick: () => onNavigateTab && onNavigateTab('settings') }
  ];

  return (
    <div className="sa-dashboard-root" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <style>{`
        .sa-dash-banner {
          background-color: #ffffff;
          border-radius: 16px;
          padding: 16px 18px;
          border: 1px solid #e2e8f0;
          box-shadow: 0 4px 16px rgba(0,0,0,0.02);
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
          justify-content: space-between;
        }
        .sa-dash-kpi-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .sa-dash-3col-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 14px;
        }
        @media (min-width: 900px) {
          .sa-dash-kpi-grid {
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 14px;
          }
          .sa-dash-3col-grid {
            grid-template-columns: 1.15fr 1fr 0.9fr;
            gap: 16px;
          }
        }
      `}</style>

      {/* 1. TOP WELCOME BANNER */}
      <div className="sa-dash-banner">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px', flexWrap: 'wrap' }}>
            <span style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '9999px',
              backgroundColor: isHqSection ? '#eef2ff' : '#eff6ff',
              color: isHqSection ? '#4338ca' : '#1d4ed8',
              border: `1px solid ${isHqSection ? '#c7d2fe' : '#bfdbfe'}`
            }}>
              {isHqSection ? '링크엑스 본사 관리 탭' : '회원사 관리 탭'}
            </span>
            {onSwitchSection && (
              <button
                type="button"
                onClick={() => onSwitchSection(isHqSection ? SUPER_ADMIN_SECTIONS.COMPANIES : SUPER_ADMIN_SECTIONS.HQ)}
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  color: '#475569',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '9999px',
                  padding: '2px 8px',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                {isHqSection ? '회원사 관리 전환 >' : '본사 관리 전환 >'}
              </button>
            )}
          </div>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 800, color: '#0f172a', margin: '0 0 2px 0' }}>
            {isHqSection ? '링커엑스(Linker X) 본사 관제' : '회원사 통합 관리 대시보드'}
          </h2>
          <p style={{ fontSize: '0.74rem', color: '#64748b', margin: 0, fontWeight: 500 }}>
            {isHqSection ? '본사 직원·일정·DB·시스템 설정 현황' : '회원사 가입·승인·구독 매출·공지 현황'}
          </p>
        </div>

        <div style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '10px',
          padding: '6px 10px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <CalendarIcon size={15} color={isHqSection ? '#4f46e5' : '#3b82f6'} />
          <div>
            <div style={{ fontSize: '0.62rem', color: '#94a3b8', fontWeight: 600 }}>조회 기간</div>
            <div style={{ fontSize: '0.75rem', color: '#0f172a', fontWeight: 700, whiteSpace: 'nowrap' }}>{selectedRange}</div>
          </div>
        </div>
      </div>

      {!isHqSection ? (
        <>
          {/* 4 Member Company KPI Cards */}
          <div className="sa-dash-kpi-grid">
            <div
              onClick={() => onNavigateTab && onNavigateTab('agencies')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', flexShrink: 0 }}>
                  <Building2 size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>전체 회원사 수</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{companies.length}개</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#2563eb', fontWeight: 700 }}>회원사 관리 &gt;</div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#ccfbf1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0d9488', flexShrink: 0 }}>
                  <DollarSign size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>월 구독 매출</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>{totalMonthlySales.toLocaleString()}원</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#0d9488', fontWeight: 700 }}>정액료 합계</div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#16a34a', flexShrink: 0 }}>
                  <CheckCircle2 size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>활성 회원사</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{activeCompanyCount}개</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#16a34a', fontWeight: 700 }}>정상 운영</div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('approvals')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: pendingCount > 0 ? '#fef3c7' : '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: pendingCount > 0 ? '#d97706' : '#ef4444', flexShrink: 0 }}>
                  <AlertTriangle size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>승인 대기</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{pendingCount}건</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#dc2626', fontWeight: 700 }}>비활성 {inactiveCompanyCount}개</div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('agencies')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer', gridColumn: '1 / -1' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#ede9fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7c3aed', flexShrink: 0 }}>
                    <Database size={18} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>전체 회원사 데이터 용량</div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                      {storageLoading && !storageMeasuredAt ? '측정 중...' : formatStorageBytes(storageSummary.totalBytes)}
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right', fontSize: '0.68rem', color: '#7c3aed', fontWeight: 700 }}>
                  <div>문서 {storageSummary.totalDocs.toLocaleString()}개</div>
                  <div>데이터 {storageSummary.totalItems.toLocaleString()}건 &gt;</div>
                </div>
              </div>
            </div>
          </div>

          {/* Member Company Quick Menus */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>회원사 관리 관련 메뉴</h3>
              <button
                type="button"
                onClick={() => onOpenNoticeModal && onOpenNoticeModal()}
                style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#334155', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
              >
                + 공지 작성
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' }}>
              {companyMenuShortcuts.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '8px', padding: '10px',
                      backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px',
                      cursor: 'pointer', textAlign: 'left'
                    }}
                  >
                    <div style={{ width: '28px', height: '28px', borderRadius: '7px', backgroundColor: item.bg, color: item.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon size={15} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>{item.label}</div>
                      <div style={{ fontSize: '0.66rem', color: '#64748b', whiteSpace: 'nowrap' }}>{item.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tables Row */}
          <div className="sa-dash-3col-grid">
            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Building2 size={15} color="#2563eb" />
                  <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>최근 등록 회원사</h3>
                </div>
                <span onClick={() => onNavigateTab && onNavigateTab('agencies')} style={{ fontSize: '0.72rem', color: '#3b82f6', fontWeight: 700, cursor: 'pointer' }}>
                  전체보기 &gt;
                </span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', minWidth: '260px' }}>
                <thead>
                  <tr style={{ color: '#64748b', borderBottom: '1px solid #f1f5f9', textAlign: 'left' }}>
                    <th style={{ padding: '6px 4px', fontWeight: 600 }}>No</th>
                    <th style={{ padding: '6px', fontWeight: 600 }}>회원사명</th>
                    <th style={{ padding: '6px', fontWeight: 600 }}>대표자</th>
                    <th style={{ padding: '6px 4px', fontWeight: 600, textAlign: 'center' }}>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {recentAgencies.length === 0 ? (
                    <tr><td colSpan="4" style={{ padding: '18px', textAlign: 'center', color: '#94a3b8' }}>등록된 회원사가 없습니다.</td></tr>
                  ) : recentAgencies.map((a, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #f8fafc' }}>
                      <td style={{ padding: '8px 4px', color: '#94a3b8', fontWeight: 600 }}>{a.no}</td>
                      <td style={{ padding: '8px 6px', color: '#0f172a', fontWeight: 700 }}>{a.name}</td>
                      <td style={{ padding: '8px 6px', color: '#475569' }}>{a.ceo}</td>
                      <td style={{ padding: '8px 4px', textAlign: 'center' }}>
                        <span style={{ backgroundColor: '#dcfce7', color: '#15803d', fontSize: '0.66rem', fontWeight: 700, padding: '2px 7px', borderRadius: '10px', whiteSpace: 'nowrap' }}>
                          {a.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
                <BarChart2 size={15} color="#2563eb" />
                <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>월 구독 매출 TOP 5</h3>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', minWidth: '250px' }}>
                <thead>
                  <tr style={{ color: '#64748b', borderBottom: '1px solid #f1f5f9', textAlign: 'left' }}>
                    <th style={{ padding: '6px 4px', fontWeight: 600 }}>순위</th>
                    <th style={{ padding: '6px', fontWeight: 600 }}>회원사명</th>
                    <th style={{ padding: '6px', fontWeight: 600, textAlign: 'right' }}>월 정액료</th>
                    <th style={{ padding: '6px 4px', fontWeight: 600, textAlign: 'right' }}>비중</th>
                  </tr>
                </thead>
                <tbody>
                  {topCompanies.length === 0 ? (
                    <tr><td colSpan="4" style={{ padding: '18px', textAlign: 'center', color: '#94a3b8' }}>구독 데이터가 없습니다.</td></tr>
                  ) : topCompanies.map(c => (
                    <tr key={c.rank} style={{ borderBottom: '1px solid #f8fafc' }}>
                      <td style={{ padding: '8px 4px', color: '#94a3b8', fontWeight: 700 }}>{c.rank}</td>
                      <td style={{ padding: '8px 6px', color: '#0f172a', fontWeight: 700 }}>{c.name}</td>
                      <td style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 700, color: '#0d9488' }}>{c.amount.toLocaleString()}원</td>
                      <td style={{ padding: '8px 4px', textAlign: 'right', color: '#64748b', fontWeight: 600 }}>{c.share}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>회원사 공지사항</h3>
                <span onClick={() => onNavigateTab && onNavigateTab('notices')} style={{ fontSize: '0.72rem', color: '#3b82f6', fontWeight: 700, cursor: 'pointer' }}>
                  전체보기 &gt;
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {displayNotices.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.76rem' }}>등록된 공지사항이 없습니다.</div>
                ) : displayNotices.map((n, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '5px 0', borderBottom: '1px dashed #f1f5f9' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <span style={{ backgroundColor: n.typeBg, color: n.typeColor, fontSize: '0.64rem', fontWeight: 700, padding: '2px 5px', borderRadius: '4px', flexShrink: 0 }}>
                        {n.type}
                      </span>
                      <span style={{ fontSize: '0.74rem', color: '#1e293b', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.title}</span>
                    </div>
                    <span style={{ fontSize: '0.66rem', color: '#94a3b8', flexShrink: 0 }}>{n.date}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Member Company Storage Usage Overview */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Database size={16} color="#2563eb" />
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>회원사별 데이터 용량 현황</h3>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '2px' }}>
                  합계 <strong>{formatStorageBytes(storageSummary.totalBytes)}</strong> · 문서 {storageSummary.totalDocs.toLocaleString()}개 · {storageSummary.totalItems.toLocaleString()}건
                </div>
              </div>
              {onRefreshStorage && (
                <button
                  type="button"
                  onClick={onRefreshStorage}
                  disabled={storageLoading}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '5px 10px',
                    borderRadius: '7px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    color: '#0f172a',
                    fontSize: '0.71rem',
                    fontWeight: 700,
                    cursor: storageLoading ? 'wait' : 'pointer',
                    opacity: storageLoading ? 0.65 : 1
                  }}
                >
                  <RefreshCw size={12} />
                  {storageLoading ? '측정중' : '새로고침'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {storageSummary.rows.length === 0 ? (
                <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.76rem' }}>
                  조회할 회원사가 없습니다.
                </div>
              ) : storageSummary.rows.map((u) => (
                <div key={u.companyId} style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a' }}>{u.companyName}</span>
                      <span style={{ fontSize: '0.68rem', color: '#64748b', marginLeft: '6px', fontFamily: 'monospace' }}>{u.companyId}</span>
                    </div>
                    {!u.measured ? (
                      <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{storageLoading ? '측정 중...' : '미측정'}</span>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>{formatStorageBytes(u.totalBytes)}</span>
                        <span style={{ fontSize: '0.64rem', fontWeight: 700, padding: '1px 6px', borderRadius: '8px', backgroundColor: u.level.bg, color: u.level.color }}>
                          {u.sharePct}%
                        </span>
                      </div>
                    )}
                  </div>
                  {u.measured && (
                    <>
                      <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden', marginBottom: '5px' }}>
                        <div style={{ width: `${u.barPct}%`, height: '100%', backgroundColor: u.level.barColor, borderRadius: '999px' }} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', fontSize: '0.68rem', color: '#64748b' }}>
                        <span>문서 {u.docCount.toLocaleString()}개 · 데이터 {u.itemCount.toLocaleString()}건</span>
                        {u.topCollections.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {u.topCollections.slice(0, 2).map((tc) => (
                              <span key={tc.key} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '4px', fontSize: '0.64rem', color: '#475569' }}>
                                {tc.label} {formatStorageBytes(tc.bytes)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 4 HQ KPI Cards */}
          <div className="sa-dash-kpi-grid">
            <div
              onClick={() => onNavigateTab && onNavigateTab('staff')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#4f46e5', flexShrink: 0 }}>
                  <Users size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>본사 직원 수</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{platformStaff.length}명</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#4f46e5', fontWeight: 700 }}>직원 관리 &gt;</div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('schedules')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', flexShrink: 0 }}>
                  <CalendarIcon size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>본사 일정</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>{masterSchedules.length}건</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#2563eb', fontWeight: 700 }}>마스터 달력 &gt;</div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('db_cleanup')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#e0f2fe', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0284c7', flexShrink: 0 }}>
                  <Database size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>DB · TTL 점검</div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800, color: '#0f172a' }}>정상 운영</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#0284c7', fontWeight: 700 }}>정리 도구 &gt;</div>
            </div>

            <div
              onClick={() => onNavigateTab && onNavigateTab('settings')}
              style={{ backgroundColor: '#ffffff', borderRadius: '14px', padding: '14px', border: '1px solid #e2e8f0', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                <div style={{ width: '36px', height: '36px', borderRadius: '10px', backgroundColor: '#dcfce7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#16a34a', flexShrink: 0 }}>
                  <ShieldCheck size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>시스템 가동률</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>99.9%</div>
                </div>
              </div>
              <div style={{ fontSize: '0.68rem', color: '#16a34a', fontWeight: 700 }}>환경설정 &gt;</div>
            </div>
          </div>

          {/* HQ Related Menus */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>링크엑스 본사 관리 관련 메뉴</h3>
              <button
                type="button"
                onClick={() => onOpenStaffManager && onOpenStaffManager()}
                style={{ padding: '5px 10px', borderRadius: '7px', border: 'none', backgroundColor: '#4f46e5', color: '#fff', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
              >
                직원 관리 열기
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px' }}>
              {hqMenuShortcuts.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '8px', padding: '10px',
                      backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px',
                      cursor: 'pointer', textAlign: 'left'
                    }}
                  >
                    <div style={{ width: '28px', height: '28px', borderRadius: '7px', backgroundColor: item.bg, color: item.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon size={15} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap' }}>{item.label}</div>
                      <div style={{ fontSize: '0.66rem', color: '#64748b', whiteSpace: 'nowrap' }}>{item.sub}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* HQ Staff & System Status */}
          <div className="sa-dash-3col-grid">
            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0', overflowX: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Users size={15} color="#4f46e5" />
                  <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>본사 직원 현황 ({platformStaff.length}명)</h3>
                </div>
                <span onClick={() => onNavigateTab && onNavigateTab('staff')} style={{ fontSize: '0.72rem', color: '#4f46e5', fontWeight: 700, cursor: 'pointer' }}>
                  전체보기 &gt;
                </span>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.74rem', minWidth: '260px' }}>
                <thead>
                  <tr style={{ color: '#64748b', borderBottom: '1px solid #f1f5f9', textAlign: 'left' }}>
                    <th style={{ padding: '6px 4px', fontWeight: 600 }}>성명</th>
                    <th style={{ padding: '6px', fontWeight: 600 }}>역할</th>
                    <th style={{ padding: '6px 4px', fontWeight: 600, textAlign: 'center' }}>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {platformStaff.length === 0 ? (
                    <tr><td colSpan="3" style={{ padding: '18px', textAlign: 'center', color: '#94a3b8' }}>등록된 본사 직원이 없습니다.</td></tr>
                  ) : platformStaff.slice(0, 5).map((s, idx) => (
                    <tr key={s.id || idx} style={{ borderBottom: '1px solid #f8fafc' }}>
                      <td style={{ padding: '8px 4px', fontWeight: 700, color: '#0f172a' }}>{s.name}</td>
                      <td style={{ padding: '8px 6px', color: '#475569' }}>{s.roleLabel || s.jobTitle || '운영'}</td>
                      <td style={{ padding: '8px 4px', textAlign: 'center' }}>
                        <span style={{ backgroundColor: '#dcfce7', color: '#15803d', fontSize: '0.66rem', fontWeight: 700, padding: '2px 7px', borderRadius: '10px', whiteSpace: 'nowrap' }}>
                          {s.status || '재직'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>시스템 운영 현황</h3>
                <span onClick={() => onNavigateTab && onNavigateTab('settings')} style={{ fontSize: '0.72rem', color: '#4f46e5', fontWeight: 700, cursor: 'pointer' }}>
                  설정 &gt;
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {[
                  { icon: Server, title: '서버 상태', status: '정상', sub: '가동률 99.9%' },
                  { icon: Database, title: '데이터베이스', status: '정상', sub: '응답시간 12ms' },
                  { icon: ShieldCheck, title: '백업 상태', status: '정상', sub: '자동 보호' },
                  { icon: Cpu, title: 'API 연동', status: '정상', sub: '정상 운영' },
                  { icon: Lock, title: '보안 상태', status: '정상', sub: '이상 없음' }
                ].map(sys => (
                  <div key={sys.title} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px dashed #f1f5f9' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <sys.icon size={14} color="#64748b" />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#334155' }}>{sys.title}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '0.7rem', color: '#16a34a', fontWeight: 700 }}>{sys.status}</span>
                      <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{sys.sub}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
              <h3 style={{ margin: '0 0 10px 0', fontSize: '0.9rem', fontWeight: 800, color: '#0f172a' }}>본사 빠른 작업</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                <button
                  onClick={() => onNavigateTab && onNavigateTab('staff')}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer', color: '#1e293b', fontWeight: 700, fontSize: '0.74rem', whiteSpace: 'nowrap' }}
                >
                  <UserCheck size={14} color="#4f46e5" />
                  직원 관리
                </button>
                <button
                  onClick={() => onOpenScheduleModal && onOpenScheduleModal()}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer', color: '#1e293b', fontWeight: 700, fontSize: '0.74rem', whiteSpace: 'nowrap' }}
                >
                  <CalendarPlus size={14} color="#f59e0b" />
                  이벤트 등록
                </button>
                <button
                  onClick={() => onNavigateTab && onNavigateTab('db_cleanup')}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer', color: '#1e293b', fontWeight: 700, fontSize: '0.74rem', whiteSpace: 'nowrap' }}
                >
                  <Database size={14} color="#0284c7" />
                  DB 정리·TTL
                </button>
                <button
                  onClick={() => onNavigateTab && onNavigateTab('settings')}
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', cursor: 'pointer', color: '#1e293b', fontWeight: 700, fontSize: '0.74rem', whiteSpace: 'nowrap' }}
                >
                  <Settings size={14} color="#475569" />
                  시스템 설정
                </button>
              </div>
            </div>
          </div>

          {/* Member Company Storage Usage Overview */}
          <div style={{ backgroundColor: '#ffffff', borderRadius: '16px', padding: '16px', border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Database size={16} color="#2563eb" />
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 800, color: '#0f172a' }}>회원사별 데이터 용량 현황</h3>
                </div>
                <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '2px' }}>
                  합계 <strong>{formatStorageBytes(storageSummary.totalBytes)}</strong> · 문서 {storageSummary.totalDocs.toLocaleString()}개 · {storageSummary.totalItems.toLocaleString()}건
                </div>
              </div>
              {onRefreshStorage && (
                <button
                  type="button"
                  onClick={onRefreshStorage}
                  disabled={storageLoading}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '5px 10px',
                    borderRadius: '7px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#f8fafc',
                    color: '#0f172a',
                    fontSize: '0.71rem',
                    fontWeight: 700,
                    cursor: storageLoading ? 'wait' : 'pointer',
                    opacity: storageLoading ? 0.65 : 1
                  }}
                >
                  <RefreshCw size={12} />
                  {storageLoading ? '측정중' : '새로고침'}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {storageSummary.rows.length === 0 ? (
                <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.76rem' }}>
                  조회할 회원사가 없습니다.
                </div>
              ) : storageSummary.rows.map((u) => (
                <div key={u.companyId} style={{ padding: '10px 12px', borderRadius: '10px', backgroundColor: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a' }}>{u.companyName}</span>
                      <span style={{ fontSize: '0.68rem', color: '#64748b', marginLeft: '6px', fontFamily: 'monospace' }}>{u.companyId}</span>
                    </div>
                    {!u.measured ? (
                      <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{storageLoading ? '측정 중...' : '미측정'}</span>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>{formatStorageBytes(u.totalBytes)}</span>
                        <span style={{ fontSize: '0.64rem', fontWeight: 700, padding: '1px 6px', borderRadius: '8px', backgroundColor: u.level.bg, color: u.level.color }}>
                          {u.sharePct}%
                        </span>
                      </div>
                    )}
                  </div>
                  {u.measured && (
                    <>
                      <div style={{ width: '100%', height: '6px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden', marginBottom: '5px' }}>
                        <div style={{ width: `${u.barPct}%`, height: '100%', backgroundColor: u.level.barColor, borderRadius: '999px' }} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '4px', fontSize: '0.68rem', color: '#64748b' }}>
                        <span>문서 {u.docCount.toLocaleString()}개 · 데이터 {u.itemCount.toLocaleString()}건</span>
                        {u.topCollections.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                            {u.topCollections.slice(0, 2).map((tc) => (
                              <span key={tc.key} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '4px', fontSize: '0.64rem', color: '#475569' }}>
                                {tc.label} {formatStorageBytes(tc.bytes)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default SuperAdminDashboard;
