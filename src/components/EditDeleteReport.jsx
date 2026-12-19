import React, { useMemo, useState } from 'react';
import { FileText, Printer, Download, Search } from 'lucide-react';
import WindowModal from './WindowModal';
import SmartAnalyticsBoard from './common/SmartAnalyticsBoard';
import { buildEditDeleteAnalytics } from '../utils/smartAnalyticsEngine';
import { exportToExcel } from '../utils/excelUtils';

const EditDeleteReport = ({ onClose, actionLogs = [] }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [docTypeFilter, setDocTypeFilter] = useState('전체 전표');
  const [actionFilter, setActionFilter] = useState('전체 작업');

  const editDeleteLogs = useMemo(() => {
    return (actionLogs || []).filter((log) => {
      if (!log) return false;
      const typeStr = String(log.type || '');
      const catStr = String(log.category || '');
      return (
        typeStr.includes('수정') ||
        typeStr.includes('삭제') ||
        catStr.includes('수정') ||
        catStr.includes('삭제') ||
        catStr.includes('변경')
      );
    }).sort((a, b) => {
      const ta = String(a.timestamp || `${a.date || ''} ${a.time || ''}`);
      const tb = String(b.timestamp || `${b.date || ''} ${b.time || ''}`);
      return tb.localeCompare(ta);
    });
  }, [actionLogs]);

  const docTypeOptions = useMemo(() => {
    const set = new Set();
    editDeleteLogs.forEach((log) => {
      const label = String(log.subCategory || log.category || '').trim();
      if (label) set.add(label);
    });
    return ['전체 전표', ...Array.from(set)];
  }, [editDeleteLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return editDeleteLogs.filter((log) => {
      const catLabel = String(log.subCategory || log.category || '일반').trim() || '일반';
      const typeStr = String(log.type || '');
      const catStr = String(log.category || '');
      const actionLabel = typeStr.includes('삭제') || catStr.includes('삭제') ? '삭제' : '수정';
      if (docTypeFilter !== '전체 전표' && catLabel !== docTypeFilter) return false;
      if (actionFilter !== '전체 작업' && actionLabel !== actionFilter) return false;
      if (q) {
        const hay = `${log.title || ''} ${log.detail || ''} ${log.user || ''} ${catLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [editDeleteLogs, searchTerm, docTypeFilter, actionFilter]);

  const smartAnalytics = useMemo(
    () => buildEditDeleteAnalytics({ actionLogs }),
    [actionLogs]
  );

  const handleExcelExport = () => {
    const rows = filteredLogs.map((log) => {
      const typeStr = String(log.type || '');
      const catStr = String(log.category || '');
      const actionLabel = typeStr.includes('삭제') || catStr.includes('삭제') ? '삭제' : '수정';
      return {
        작업일시: `${log.date || ''} ${log.time || ''}`.trim() || log.timestamp || '-',
        구분: log.subCategory || log.category || '일반',
        작업: actionLabel,
        담당자: log.user || '시스템',
        원래작성일시: log.originalDate || log.date || '-',
        내역: [log.title, log.detail].filter(Boolean).join(' · ') || '-'
      };
    });
    exportToExcel(rows, '전표수정삭제보고서');
  };

  return (
    <WindowModal title="전표수정/삭제 보고서" onClose={onClose} width="100%" contentPadding="0" noScroll>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 14px', gap: '12px', boxSizing: 'border-box', backgroundColor: '#f8fafc' }}>
        
        {/* Header: Title & Utilities */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ width: '32px', height: '32px', borderRadius: '8px', backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <FileText size={18} color="#3b82f6" strokeWidth={2.5} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.02rem', fontWeight: 800, color: '#1e293b', margin: 0, lineHeight: 1.2 }}>
                전표 수정/삭제 보고서
              </h2>
              <p style={{ fontSize: '0.72rem', color: '#64748b', margin: 0 }}>
                전표 변경 이력을 확인합니다.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '4px' }}>
            <button onClick={handleExcelExport} style={{ padding: '5px 8px', fontSize: '0.72rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#475569', display: 'flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}>
              <Download size={12} /> 엑셀
            </button>
            <button onClick={() => window.print()} style={{ padding: '5px 8px', fontSize: '0.72rem', borderRadius: '6px', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#475569', display: 'flex', alignItems: 'center', gap: '2px', cursor: 'pointer' }}>
              <Printer size={12} /> 인쇄
            </button>
          </div>
        </div>

        {/* Interactive Smart Analytics Board (8 Interactions) */}
        <SmartAnalyticsBoard compact={true} analytics={smartAnalytics} />

        {/* Filters Panel */}
        <div style={{ backgroundColor: '#fff', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
            <input 
              type="text" 
              placeholder="내역 또는 담당자 검색..." 
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{ width: '100%', padding: '6px 10px 6px 30px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.78rem', outline: 'none', boxSizing: 'border-box', backgroundColor: '#fff' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <select 
              value={docTypeFilter} 
              onChange={e => setDocTypeFilter(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, outline: 'none', backgroundColor: '#fff' }}
            >
              {docTypeOptions.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
            <select 
              value={actionFilter} 
              onChange={e => setActionFilter(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 600, outline: 'none', backgroundColor: '#fff' }}
            >
              <option>전체 작업</option>
              <option>수정</option>
              <option>삭제</option>
            </select>
          </div>
        </div>

        {/* Change History List */}
        {filteredLogs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 16px', color: '#94a3b8', fontSize: '0.82rem', backgroundColor: '#fff', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
            <FileText size={32} style={{ display: 'block', margin: '0 auto 8px', color: '#cbd5e1' }} />
            수정 또는 삭제된 전표 내역이 없습니다.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {filteredLogs.map((log, idx) => {
              const typeStr = String(log.type || '');
              const catStr = String(log.category || '');
              const isDelete = typeStr.includes('삭제') || catStr.includes('삭제');
              return (
                <div
                  key={log.id || `${log.date}-${idx}`}
                  style={{
                    backgroundColor: '#fff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{
                        padding: '2px 7px',
                        borderRadius: '999px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        backgroundColor: isDelete ? '#fee2e2' : '#dbeafe',
                        color: isDelete ? '#b91c1c' : '#1d4ed8'
                      }}>
                        {isDelete ? '삭제' : '수정'}
                      </span>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e293b' }}>
                        {log.subCategory || log.category || '일반'}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.7rem', color: '#64748b' }}>
                      {`${log.date || ''} ${log.time || ''}`.trim() || '-'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: '#334155' }}>
                    {[log.title, log.detail].filter(Boolean).join(' · ') || '-'}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    담당자: {log.user || '시스템'}
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>
    </WindowModal>
  );
};

export default EditDeleteReport;
