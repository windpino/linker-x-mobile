import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import WindowModal from './WindowModal';
import SmartAnalyticsBoard from './common/SmartAnalyticsBoard';
import {
  buildSalesReportAnalytics,
  buildOrderReportAnalytics,
  buildStaffPerformanceAnalytics,
  buildReceivablesAnalytics,
  buildTaxReportAnalytics,
  buildEditDeleteAnalytics
} from '../utils/smartAnalyticsEngine';

const ANALYTICS_TABS = [
  { key: 'sales', label: '종합매출' },
  { key: 'orders', label: '수주현황' },
  { key: 'staff', label: '직원실적' },
  { key: 'receivables', label: '미수·미지급' },
  { key: 'tax', label: '세금신고' },
  { key: 'editDelete', label: '수정/삭제' }
];

const InteractiveAnalyticsModal = ({
  onClose,
  initialTab = 'sales',
  salesInvoices = [],
  salesOrders = [],
  purchaseInvoices = [],
  products = [],
  partners = [],
  staffList = [],
  expenses = [],
  actionLogs = []
}) => {
  const [activeTab, setActiveTab] = useState(initialTab || 'sales');

  const activeAnalytics = useMemo(() => {
    switch (activeTab) {
      case 'orders':
        return buildOrderReportAnalytics({ salesOrders, products });
      case 'staff':
        return buildStaffPerformanceAnalytics({ salesInvoices, staffList });
      case 'receivables':
        return buildReceivablesAnalytics({ partners, salesInvoices, purchaseInvoices });
      case 'tax':
        return buildTaxReportAnalytics({ salesInvoices, purchaseInvoices, expenses });
      case 'editDelete':
        return buildEditDeleteAnalytics({ actionLogs });
      case 'sales':
      default:
        return buildSalesReportAnalytics({ salesInvoices, products });
    }
  }, [activeTab, salesInvoices, salesOrders, purchaseInvoices, products, partners, staffList, expenses, actionLogs]);

  return (
    <WindowModal title="인터랙티브 분석" onClose={onClose} width="100%" contentPadding="0" noScroll>
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: '10px 12px 24px 12px',
        gap: '10px',
        boxSizing: 'border-box',
        backgroundColor: '#f8fafc'
      }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          flexShrink: 0,
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: '12px',
          padding: '10px 12px',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)'
        }}>
          <div style={{
            width: '30px',
            height: '30px',
            borderRadius: '8px',
            background: 'linear-gradient(135deg, #2563eb, #10b981)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0
          }}>
            <Sparkles size={16} color="#ffffff" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>
              인터랙티브 분석
            </div>
            <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
              크로스 필터 · 드릴다운 · 기간비교 · 왓이프 시뮬레이션
            </div>
          </div>
        </div>

        <div style={{
          display: 'flex',
          gap: '6px',
          overflowX: 'auto',
          paddingBottom: '2px',
          flexShrink: 0,
          WebkitOverflowScrolling: 'touch'
        }}>
          {ANALYTICS_TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                style={{
                  padding: '6px 11px',
                  borderRadius: '8px',
                  border: isActive ? '1px solid #2563eb' : '1px solid #cbd5e1',
                  backgroundColor: isActive ? '#2563eb' : '#ffffff',
                  color: isActive ? '#ffffff' : '#334155',
                  fontSize: '0.76rem',
                  fontWeight: isActive ? 800 : 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <SmartAnalyticsBoard key={activeTab} compact={true} analytics={activeAnalytics} defaultExpanded={true} />
      </div>
    </WindowModal>
  );
};

export default InteractiveAnalyticsModal;
