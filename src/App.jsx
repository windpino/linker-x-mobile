import { getDocs, getDoc, getDocsByRefs } from './auth/tenantFirestore';
import { clearSessionScope, prepareSessionScope, canWriteBundle } from './auth/sessionScope';
import { withoutSecrets } from './auth/sanitize';
import { persistProductsCollection, persistCategoriesCollection } from './utils/productSaveUtils';
import { getProductWarehouseInitialStock } from './utils/productStockUtils';
import {
  applySalesInvoiceDeliveryToOrders,
  isSalesOrderInvoicedOrCompleted,
  allocateUniqueNumericId,
  computeDailyOrderStats,
  isActiveSalesOrder,
  getNormalizedOrderDate,
  getSalesOrderTotalAmount,
  resolveCalendarOrderListOpenParams
} from './utils/orderWarehouseUtils';
import { signOut } from 'firebase/auth';
import { reauthenticate, callAuth } from './auth/client';
import { FULL_TENANT_ADMIN_PERMISSIONS, isCompanyAdminIdentity, mergeSafeCurrentUserAfterStaffEdit, normalizeStaffWithRepresentative } from './utils/tenantAdminUtils';
import { canUserViewSchedule, shouldNotifyUserForSchedule } from './utils/scheduleVisibility';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  AlertTriangle, Package, TrendingUp, ShoppingCart, Users, User, Home, ClipboardList, Star, Settings as SettingsIcon,
  CreditCard, FileInput, FileText, Send, FileOutput, List, BarChart2, Box, DollarSign, Database, UserPlus, Calendar as CalendarIcon, LayoutDashboard,
  CheckCircle2, Info, FileSearch, Percent, History, FileSpreadsheet,
  Key, Search, MoreVertical, ChevronLeft, ChevronRight, Plus, Menu, LogOut, Warehouse, Trash2, Clock, Lock, Unlock, RotateCcw, Shield
} from 'lucide-react';
import { format, startOfMonth, endOfMonth, startOfWeek, endOfWeek, isSameMonth, isSameDay, addDays, addMonths, subMonths } from 'date-fns';
import { ko } from 'date-fns/locale';
import { playMenuClickSound, initGlobalButtonSound } from './utils/audio';
import { getMobileSettings, saveMobileSettings, subscribeMobileSettings, applyMobileFontScale, saveUserMobileSettingsCache, loadUserMobileSettingsCache } from './utils/mobileSettings';
import MobileSettingsManager from './components/MobileSettingsManager';
import Header from './components/Header';
import DashboardBanner from './components/DashboardBanner';
import Calendar from './components/Calendar';
import ScheduleSidebar from './components/ScheduleSidebar';
import ScheduleDetailModal from './components/ScheduleDetailModal';
import Login from './components/Login';
import Signup from './components/Signup';
import AgencySignup from './components/AgencySignup';
import Onboarding from './components/Onboarding';
import SuperAdmin from './components/SuperAdmin';
import PlatformOpsPortal from './components/common/PlatformOpsPortal';
import {
  syncBundlesOnce,
  fetchBundle,
  saveBundle,
  saveBundleItem,
  saveOrderLoadingAtomicBatch,
  saveInvoiceBundlesOptimized,
  backfillMonthlyCalendarSummariesOnce,
  filterBundleListForCompany,
  clearAllBundles,
  deduplicatePartners,
  getLocalBundle,
  BUNDLE_COLLECTIONS,
  getUtf8ByteLength,
  sanitizeFirestoreValue,
  writeWithRetry,
  isSettingsPathRejectedError,
  saveInventorySnapshotToOperations,
  loadInventorySnapshotFromOperations
} from './utils/bundleSyncManager';
import { buildEditDeleteActivities, collectDeletedActivityTokens, getRetentionCutoffMs } from './utils/recentActivityUtils';
import { convertNegativeSalesToPurchases } from './utils/dualPartnerLedgerUtils';
import { getIdbBundle, setIdbBundle, clearAllIdbBundles } from './utils/idbBundleCache';
import { checkAndRunAutoBackup } from './utils/serverBackupUtils';
import WarehouseManagement from './components/WarehouseManagement';
import StaffManagement from './components/StaffManagement';
import InventoryTransfer from './components/InventoryTransfer';
import StockTransferRequestModal from './components/StockTransferRequestModal';
import ReturnManagementModal from './components/ReturnManagementModal';
import {
  canAccessDirectInventoryTransfer,
  canAccessReturnInvoice,
  canAccessReturnIntake,
  canAccessReturnAnalytics,
  createStockTransferRequestRecord,
  approveStockTransferRequest,
  rejectStockTransferRequest,
  createReturnRequestRecord,
  issueReturnInvoiceFromRequest,
  confirmDisposalOrStockLossRecord,
  addHandoverConfirmationLog,
  rejectReturnRequest
} from './utils/logisticsReturnUtils';
import { calculatePartnerReceivables } from './utils/receivablesUtils';
import {
  attachProductSnapshotsToItems,
  findUnissuedDocumentsUsingProduct,
  refreshUnissuedDocumentsProductName
} from './utils/productSnapshotUtils';
import PartnerManagement from './components/PartnerManagement';
import ProductManagement from './components/ProductManagement';
import AccountManagement from './components/AccountManagement';
import ScheduleList from './components/ScheduleList';
import ScheduleRegistration from './components/ScheduleRegistration';
import ScheduleTypeManagement from './components/ScheduleTypeManagement';
import { buildDefaultScheduleTypes, normalizeScheduleTypes } from './utils/scheduleTypeUtils';
import NewScheduleNoticeModal from './components/NewScheduleNoticeModal';
import PurchaseInvoice from './components/PurchaseInvoice';
import PurchaseLedger from './components/PurchaseLedger';
import PurchaseOrder from './components/PurchaseOrder';
import SalesInvoice from './components/SalesInvoice';
import SalesInvoiceList from './components/SalesInvoiceList';
import SalesLedger from './components/SalesLedger';
import SalesOrder from './components/SalesOrder';
import OrderList from './components/OrderList';
import Quotation from './components/Quotation';
import QuotationManagement from './components/QuotationManagement';
import CashReport from './components/CashReport';
import SalesReport from './components/SalesReport';
import InteractiveAnalyticsModal from './components/InteractiveAnalyticsModal';
import OrderReport from './components/OrderReport';
import InventoryReport from './components/InventoryReport';
import ReceivablesReport from './components/ReceivablesReport';
import RecentActivityModal from './components/RecentActivityModal';
import BulkEditor from './components/BulkEditor';
import EditDeleteReport from './components/EditDeleteReport';
import CashBook from './components/CashBook';
import DepositSlipManagement from './components/DepositSlipManagement';
import DepositSlipModal from './components/DepositSlipModal';
import WithdrawalSlipManagement from './components/WithdrawalSlipManagement';
import ExpenseRegistration from './components/ExpenseRegistration';
import StaffPerformanceReport from './components/StaffPerformanceReport';
import DataManager from './components/DataManager';
import PartnerExcelManager from './components/PartnerExcelManager';
import ProductExcelManager from './components/ProductExcelManager';
import InventoryTransferExcelManager from './components/InventoryTransferExcelManager';
import PurchaseLedgerExcelManager from './components/PurchaseLedgerExcelManager';
import SalesLedgerExcelManager from './components/SalesLedgerExcelManager';
import SettingsManager from './components/SettingsManager';
import LicenseManager from './components/LicenseManager';
import InventoryAdjustment from './components/InventoryAdjustment';
import InventoryMismatch from './components/InventoryMismatch';
import PhysicalInventoryInput from './components/PhysicalInventoryInput';
import WarehouseInitialStockModal from './components/WarehouseInitialStockModal';
import TaxReport from './components/TaxReport';
import TaxInvoiceDocument from './components/TaxInvoiceDocument';
import PartnerShoppingMall from './components/PartnerShoppingMall';
import WindowModal from './components/WindowModal';
import PartnerSpecialPriceManager from './components/PartnerSpecialPriceManager'; // Import Special Price Manager
import InventoryMovementManager from './components/InventoryMovementManager';
import { getStaffWarehouse } from './utils/warehouseUtils';
import { applyOrderLoadingChanges, createCoalescedFlushController } from './utils/orderLoadingSync';
import './App.css';
import './MobileTheme.css';
import ChatAssistant from './components/ChatAssistant';
import PwaInstallPrompt from './components/PwaInstallPrompt';
import MobileBottomNav from './components/MobileBottomNav';
import MobileHomeFavorites from './components/MobileHomeFavorites';
import useDevice from './hooks/useDevice';
import { db, auth } from './firebase';
import { doc, onSnapshot, collection, writeBatch, query, where } from 'firebase/firestore';
import { safeSetDoc as setDoc, safeUpdateDoc as updateDoc, safeDeleteDoc as deleteDoc } from './utils/firestoreSafety';
import UserSignup from './components/UserSignup';
import { hasMenuPermission, hasMobileMenuPermission, MOBILE_CORE_MENUS, MENU_ID_TO_PERM, canAccessMenuId, canAccessDashboardWidget } from './utils/menuPermissions';
import {
  clampCalendarHeight,
  clampWidgetRowHeight,
  resolveDashboardUserId,
  getDashboardConfigCandidateDocIds,
  loadLocalDashboardLayout,
  saveLocalDashboardLayout,
  resolveDashboardModeState,
  buildDashboardConfigSnapshot,
  buildLockedDashboardSnapshot,
  mergeDashboardLayoutBundles
} from './utils/dashboardLayoutUtils';

const ALL_PERMS = {
  warehouse: true, staff: true, partner: true, product: true, account: true,
  schedule: true, purchase: true, sales: true, inventory: true, report: true,
  settings: true, license: true
};

// ─────────────────────────────────────────────────────────
// 자주 찾는 메뉴 전체 목록 (App 함수 외부에 한 번만 정의)
// ─────────────────────────────────────────────────────────
const MAX_FAVORITE_MENUS = 4;

const ALL_FAVORITE_MENUS = [
  { id: 'staff',               name: '직원관리',        category: '기초자료등록',   emoji: '👤' },
  { id: 'warehouse',           name: '창고관리',        category: '기초자료등록',   emoji: '🏠' },
  { id: 'partner',             name: '거래처등록/관리',  category: '기초자료등록',   emoji: '🤝' },
  { id: 'product',             name: '품목등록/관리',    category: '기초자료등록',   emoji: '📦' },
  { id: 'physical_inventory',  name: '실재고 입력',      category: '재고관리',       emoji: '📝' },
  { id: 'warehouse_initial_stock', name: '창고별 기초재고 일괄설정', category: '기초자료등록', emoji: '🏢' },
  { id: 'loading_request',     name: '상차 요청서',      category: '재고관리',       emoji: '🚛' },
  { id: 'unloading_request',   name: '하차 요청서',      category: '재고관리',       emoji: '📥' },
  { id: 'return_request',      name: '반품 요청서',           category: '반품 관리',       emoji: '↩️' },
  { id: 'return_intake',       name: '반품·손실 통합 접수/이관', category: '반품 관리',       emoji: '🗂️' },
  { id: 'return_invoice',      name: '반품 전표 발행 (관리자)', category: '반품 관리',     emoji: '🛡️' },
  { id: 'return_analytics',    name: '기간별 반품·손실 현황',   category: '반품 관리',       emoji: '📊' },
  { id: 'inventory_transfer',  name: '재고이동',        category: '재고관리',       emoji: '🚚' },
  { id: 'inventory_adjustment', name: '재고조정 (손실처리)', category: '재고관리', emoji: '🔧' },
  { id: 'inventory_mismatch',  name: '재고 불일치 현황', category: '재고관리',       emoji: '⚠️' },
  { id: 'inventory_report_1',  name: '일자별 재고현황',  category: '재고관리',       emoji: '🗃️' },
  { id: 'inventory_report_2',  name: '최종 재고',       category: '재고관리',       emoji: '📦' },
  { id: 'inventory_report_3',  name: '매입처별 재고현황', category: '재고관리',       emoji: '📋' },

  { id: 'sales_order',         name: '수주 등록',       category: '매출/주문관리',   emoji: '🛒' },
  { id: 'order_list',          name: '수주목록',        category: '매출/주문관리',   emoji: '📝' },
  { id: 'sales_invoice',       name: '매출 전표',       category: '매출/주문관리',   emoji: '🧾' },
  { id: 'sales_invoice_list',  name: '매출전표내역',    category: '매출/주문관리',   emoji: '📄' },
  { id: 'sales_ledger',        name: '매출원장',        category: '매출/주문관리',   emoji: '📊' },
  { id: 'receivables',         name: '미수금관리',      category: '스마트지원',     emoji: '💵' },
  { id: 'quotation',           name: '견적서',          category: '매출/주문관리',   emoji: '📑' },
  { id: 'quotation_list',      name: '견적서 관리',      category: '매출/주문관리',   emoji: '📋' },

  { id: 'purchase_order',      name: '발주 등록',      category: '매입/발주관리',   emoji: '📤' },
  { id: 'purchase_invoice',    name: '매입전표 등록',  category: '매입/발주관리',   emoji: '📥' },
  { id: 'purchase_ledger',     name: '매입전표 관리',  category: '매입/발주관리',   emoji: '📋' },

  { id: 'deposit_slip',        name: '입금전표발행',    category: '입출금관리',     emoji: '💰' },
  { id: 'withdrawal_slip',     name: '출금전표발행',    category: '입출금관리',     emoji: '💸' },
  { id: 'account',             name: '계좌관리',        category: '입출금관리',     emoji: '💳' },
  { id: 'cash_book',           name: '금전출납부',      category: '입출금관리',     emoji: '📓' },
  { id: 'expense',             name: '경비출금',        category: '입출금관리',     emoji: '💸' },
  { id: 'cash_report_1',       name: '결산보고서',      category: '입출금관리',     emoji: '💰' },
  { id: 'cash_report_2',       name: '일자별 입출금 현황', category: '입출금관리',   emoji: '📈' },
  { id: 'cash_report_3',       name: '계좌별 입출금 현황', category: '입출금관리',   emoji: '📊' },

  { id: 'sales_report',        name: '종합매출보고서',  category: '스마트지원',     emoji: '📉' },
  { id: 'interactive_analytics', name: '인터랙티브 분석', category: '스마트지원',  emoji: '✨' },
  { id: 'order_report',        name: '수주보고서',      category: '스마트지원',     emoji: '📊' },
  { id: 'edit_delete',         name: '전표수정/삭제 보고서', category: '스마트지원', emoji: '🔍' },
  { id: 'staff_perf',          name: '직원 실적 보고서', category: '스마트지원',     emoji: '🏆' },
  { id: 'recent_activity',     name: '최근 처리 현황 보고서', category: '스마트지원', emoji: '⏱️' },
  { id: 'partner_special_price', name: '거래처별 특별단가 관리', category: '스마트지원', emoji: '🏷️' },
  { id: 'tax_report',          name: '세금신고 지원 보고서', category: '스마트지원', emoji: '🧮' },
  { id: 'schedule',            name: '일정추가',        category: '스마트지원',     emoji: '📅' },

  { id: 'data_manager',        name: '데이터 전체 저장/불러오기/삭제', category: '데이터관리', emoji: '💾' },
  { id: 'settings',            name: '회사/시스템 환경설정', category: '환경설정', emoji: '⚙️' },
  { id: 'license',             name: '정품등록',        category: '환경설정', emoji: '🔑' },
  { id: 'partner_mall',        name: '거래처몰',        category: '환경설정', emoji: '🛍️' },
];
const getFavMenuIcon = (menuId, size = 18) => {
  const icons = {
    staff:                      <Users size={size} />,
    warehouse:                  <Home size={size} />,
    partner:                    <UserPlus size={size} />,
    product:                    <Package size={size} />,
    physical_inventory:         <ClipboardList size={size} />,
    warehouse_initial_stock:    <Warehouse size={size} />,
    loading_request:            <Send size={size} />,
    unloading_request:          <Package size={size} />,
    return_request:             <RotateCcw size={size} />,
    return_intake:              <ClipboardList size={size} />,
    return_invoice:             <Shield size={size} />,
    return_analytics:           <BarChart2 size={size} />,
    inventory_transfer:         <History size={size} />,
    inventory_movement_manager: <List size={size} />,
    inventory_adjustment:       <Box size={size} />,
    inventory_mismatch:         <AlertTriangle size={size} />,
    inventory_report_1:         <Box size={size} />,
    inventory_report_2:         <Box size={size} />,
    inventory_report_3:         <Box size={size} />,
    purchase_invoice:           <FileInput size={size} />,
    purchase_ledger:            <FileText size={size} />,
    purchase_order:             <Send size={size} />,
    sales_invoice:              <FileOutput size={size} />,
    sales_invoice_list:         <List size={size} />,
    sales_ledger:               <List size={size} />,
    sales_order:                <ShoppingCart size={size} />,
    order_list:                 <List size={size} />,
    quotation:                  <FileSpreadsheet size={size} />,
    quotation_list:             <List size={size} />,
    deposit_slip:               <DollarSign size={size} />,
    withdrawal_slip:            <DollarSign size={size} />,
    account:                    <CreditCard size={size} />,
    cash_report_1:              <BarChart2 size={size} />,
    cash_report_2:              <TrendingUp size={size} />,
    cash_report_3:              <BarChart2 size={size} />,
    cash_book:                  <FileText size={size} />,
    expense:                    <DollarSign size={size} />,
    sales_report:               <BarChart2 size={size} />,
    order_report:               <BarChart2 size={size} />,
    edit_delete:                <FileSearch size={size} />,
    staff_perf:                 <TrendingUp size={size} />,
    receivables:                <DollarSign size={size} />,
    recent_activity:            <Clock size={size} />,
    partner_special_price:      <Percent size={size} />,
    tax_report:                 <Percent size={size} />,
    schedule:                   <CalendarIcon size={size} />,
    data_manager:               <Database size={size} />,
    partner_excel:              <FileText size={size} />,
    product_excel:              <FileText size={size} />,
    sales_ledger_excel:         <FileText size={size} />,
    purchase_ledger_excel:      <FileText size={size} />,
    settings:                   <SettingsIcon size={size} />,
    license:                    <Key size={size} />,
    partner_mall:               <Package size={size} />,
  };
  return icons[menuId] || <Package size={size} />;
};

const FAV_CATEGORIES = ['기초자료등록', '매출/주문관리', '매입/발주관리', '재고관리', '입출금관리', '스마트지원', '데이터관리', '환경설정'];

function App({ authSession }) {
  const isSuperAdminUser = (u) => Boolean(
    u && (
      u.role === 'super_admin' ||
      u.authRole === 'platform_admin' ||
      u.isPlatformAdmin === true ||
      u.claims?.superAdmin === true ||
      u.claims?.platform_admin === true ||
      u.claims?.role === 'super_admin'
    )
  );

  const [currentView, setCurrentView] = useState(() => {
    if (isSuperAdminUser(authSession) && !authSession?.isPlatformSupportMode) return 'super_admin';
    if (authSession?.companyId === 'linker_x_hq' || authSession?.isPlatformStaff) return 'platform_ops';
    return 'dashboard';
  });


  const getInitialStateFromCache = (key, fallback) => {
    try {
      let companyId = authSession?.companyId || '';
      if (!companyId) {
        const savedUser = localStorage.getItem('currentUser');
        if (savedUser && savedUser !== 'undefined' && savedUser !== 'null') {
          const u = JSON.parse(savedUser);
          if (u && u.companyId) companyId = u.companyId;
        }
      }
      if (!companyId) return fallback;

      const candidates = [
        `${key}_${companyId}`,
        `bundle_${key}_${companyId}`,
        `${key}_backup_${companyId}`
      ];

      for (const k of candidates) {
        const cached = localStorage.getItem(k);
        if (cached && cached !== 'undefined' && cached !== 'null') {
          const parsed = JSON.parse(cached);
          if (parsed !== null && parsed !== undefined) {
            if (Array.isArray(parsed)) {
              return filterBundleListForCompany(companyId, key, parsed);
            }
            if (typeof parsed === 'object') return parsed;
            return parsed;
          }
        }
      }
    } catch (e) {
      console.warn(`Failed to read initial cache for ${key}:`, e);
    }
    return fallback;
  };

  const [selectedDate, setSelectedDate] = useState(new Date()); 
  const [currentUser, setCurrentUser] = useState(authSession);
  const currentUserRef = React.useRef(currentUser);
  currentUserRef.current = currentUser;
  const [staffList, setStaffList] = useState(() => getInitialStateFromCache('staffList', []));
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const getCompanyPrefix = () => {
    try {
      if (currentUser?.companyId) return `_${currentUser.companyId}`;
      const savedUser = localStorage.getItem('currentUser');
      if (savedUser && savedUser !== 'undefined' && savedUser !== 'null') {
        const u = JSON.parse(savedUser);
        if (u && u.companyId) return `_${u.companyId}`;
      }
    } catch (e) {}
    return '';
  };

  const cleanForFirestore = (obj) => {
    if (obj === null || obj === undefined) return null;
    if (typeof obj === 'number') return Number.isFinite(obj) ? obj : 0;
    if (typeof obj === 'function' || typeof obj === 'symbol') return undefined;
    if (typeof obj !== 'object') return obj;
    if (obj instanceof Date) return obj.toISOString();
    if (Array.isArray(obj)) {
      return obj.map(item => cleanForFirestore(item)).filter(item => item !== undefined);
    }
    const cleaned = {};
    Object.keys(obj).forEach(key => {
      if (!key || /^__.*__$/.test(key) || key === 'productObj') return;
      const val = obj[key];
      if (val !== undefined && typeof val !== 'function' && typeof val !== 'symbol') {
        const sanitized = cleanForFirestore(val);
        if (sanitized !== undefined) cleaned[key] = sanitized;
      }
    });
    return cleaned;
  };

  const checkWritePermission = (docCreator = null, isMasterData = false) => {
    if (currentUser?.role === 'super_admin' || currentUser?.role === 'admin') return true;
    if (currentUser?.allowAllEditDelete === true) return true;
    if (isMasterData) return false;
    return docCreator && currentUser?.name && docCreator === currentUser.name;
  };

  // Modal States
  const [isWarehouseManagerOpen, setIsWarehouseManagerOpen] = useState(false);
  const [isRecentActivityModalOpen, setIsRecentActivityModalOpen] = useState(false);
  const [recentActivityWidgetCategory, setRecentActivityWidgetCategory] = useState('전체');
  const [recentActivityWidgetStaff, setRecentActivityWidgetStaff] = useState('전체');
  const [isPartnerSpecialPriceManagerOpen, setIsPartnerSpecialPriceManagerOpen] = useState(false);
  const [isStaffManagerOpen, setIsStaffManagerOpen] = useState(false);
  const [isInventoryTransferOpen, setIsInventoryTransferOpen] = useState(false);
  const [isInventoryMovementManagerOpen, setIsInventoryMovementManagerOpen] = useState(false);
  const [inventoryTransferInitialDate, setInventoryTransferInitialDate] = useState(null);
  const [inventoryTransferInitialRecord, setInventoryTransferInitialRecord] = useState(null);
  const [syncedCollections, setSyncedCollections] = useState({});
  const [isPartnerManagerOpen, setIsPartnerManagerOpen] = useState(false);
  const [partnerInitialFilter, setPartnerInitialFilter] = useState('all');
  const [isProductManagerOpen, setIsProductManagerOpen] = useState(false);
  const [isPartnerBulkOpen, setIsPartnerBulkOpen] = useState(false);
  const [isProductBulkOpen, setIsProductBulkOpen] = useState(false);
  const [isWidgetModalOpen, setIsWidgetModalOpen] = useState(false);
  const [isCalendarModalOpen, setIsCalendarModalOpen] = useState(false);
  const [scheduleTypes, setScheduleTypes] = useState([]);
  const [hiddenScheduleTypes, setHiddenScheduleTypes] = useState(() => {
    try {
      const cid = authSession?.companyId;
      if (!cid) return [];
      const saved = localStorage.getItem(`hiddenScheduleTypes_${cid}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Firestore에서 일정유형 데이터를 fetch(불러오기)하여 로딩하는 훅
  React.useEffect(() => {
    const fetchScheduleTypes = async () => {
      const companyId = currentUser?.companyId;
      if (!companyId) return;
      try {
        let typesList = await fetchBundle(companyId, 'schedule_types');
        if (!Array.isArray(typesList) || typesList.length === 0) {
          try {
            const querySnapshot = await getDocs(collection(db, 'companies', companyId, 'schedule_types'));
            const legacyTypes = [];
            querySnapshot.forEach((d) => {
              legacyTypes.push({ id: d.id, ...d.data() });
            });
            if (legacyTypes.length > 0) typesList = legacyTypes;
          } catch {}
        }

        // 만약 비어있다면 최초 기본 6개 유형을 생성 및 저장합니다.
        if (!Array.isArray(typesList) || typesList.length === 0) {
          const defaultTypes = buildDefaultScheduleTypes(companyId, currentUser?.userId || 'system');
          typesList = defaultTypes;
          try {
            if (canWriteBundle(companyId, 'schedule_types')) {
              await saveBundle(companyId, 'schedule_types', defaultTypes);
            }
          } catch (seedErr) {
            console.warn('schedule_types bundle seed skipped:', seedErr?.message || seedErr);
          }
        } else {
          typesList = normalizeScheduleTypes(typesList, companyId);
        }

        setScheduleTypes(typesList);
        localStorage.setItem(`scheduleTypes_${companyId}`, JSON.stringify(typesList));
      } catch (err) {
        console.error("Error fetching schedule types from Firestore:", err);
        let local = [];
        try {
          const raw = localStorage.getItem(`scheduleTypes_${companyId}`);
          if (raw && raw !== 'undefined' && raw !== 'null') {
            local = JSON.parse(raw) || [];
          }
        } catch (parseErr) {
          console.warn('Failed to parse scheduleTypes from cache:', parseErr);
        }
        setScheduleTypes(normalizeScheduleTypes(Array.isArray(local) ? local : [], companyId));
      }
    };

    if (currentUser?.companyId) {
      fetchScheduleTypes();
    }
  }, [currentUser]);

  const [isAccountManagerOpen, setIsAccountManagerOpen] = useState(false);
  const [isScheduleListOpen, setIsScheduleListOpen] = useState(false);
  const [isScheduleRegistrationOpen, setIsScheduleRegistrationOpen] = useState(false);
  const [isTypeManagementOpen, setIsTypeManagementOpen] = useState(false);
  const [isManagingTypesOnOpen, setIsManagingTypesOnOpen] = useState(false);
  const [selectedScheduleForDetail, setSelectedScheduleForDetail] = useState(null);
  const [isScheduleDetailOpen, setIsScheduleDetailOpen] = useState(false);

  const [editingSchedule, setEditingSchedule] = useState(null);
  const [copiedSchedule, setCopiedSchedule] = useState(null);
  
  const [activeSalesModal, setActiveSalesModal] = useState(null);
  const [isPurchaseInvoiceOpen, setIsPurchaseInvoiceOpen] = useState(false);
  const [editingPurchaseInvoice, setEditingPurchaseInvoice] = useState(null);
  const [isPurchaseLedgerOpen, setIsPurchaseLedgerOpen] = useState(false);
  const [purchaseLedgerInitialPartner, setPurchaseLedgerInitialPartner] = useState('');
  const [purchaseLedgerInitialDate, setPurchaseLedgerInitialDate] = useState('');

  const requireMenuAccess = (perm, label) => {
    if (hasMenuPermission(currentUserRef.current || currentUser, perm)) return true;
    showToast?.(`[${label || perm}] 메뉴에 대한 접근 권한이 없습니다.`, 'error');
    return false;
  };
  const openPurchaseInvoice = (invoice = null) => {
    if (!requireMenuAccess('매입전표', '매입전표 등록')) return;
    setEditingPurchaseInvoice(invoice);
    setIsPurchaseInvoiceOpen(true);
    setActiveSalesModal('purchase_invoice');
  };
  const openPurchaseLedger = (partner = '', date = '') => {
    if (!requireMenuAccess('매입원장', '매입전표 관리')) return;
    setPurchaseLedgerInitialPartner(typeof partner === 'string' ? partner : (partner?.name || ''));
    setPurchaseLedgerInitialDate(typeof date === 'string' ? date : '');
    setIsPurchaseLedgerOpen(true);
  };
  const [isPurchaseOrderOpen, setIsPurchaseOrderOpen] = useState(false);
  const [isSalesInvoiceOpen, setIsSalesInvoiceOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [isDepositSlipOpen, setIsDepositSlipOpen] = useState(false);
  const [editingDepositSlip, setEditingDepositSlip] = useState(null);
  const [isSalesLedgerOpen, setIsSalesLedgerOpen] = useState(false);
  const [salesLedgerInitialPartner, setSalesLedgerInitialPartner] = useState('');
  const [salesLedgerInitialDate, setSalesLedgerInitialDate] = useState('');
  const [isSalesInvoiceListOpen, setIsSalesInvoiceListOpen] = useState(false);
  const [salesInvoiceListInitialDate, setSalesInvoiceListInitialDate] = useState(null);

  const openSalesInvoice = (invoice = null) => {
    const isPureDeposit = Boolean(
      invoice && (
        invoice.isDepositOnly ||
        (!invoice.items?.length && (
          Number(invoice.receivedAmount || 0) > 0 ||
          invoice.memo === '입금전표' ||
          invoice.type === 'deposit'
        ))
      )
    );
    if (isPureDeposit) {
      openDepositSlip(invoice);
      return;
    }
    if (!requireMenuAccess('매출전표', '매출 전표')) return;
    setEditingInvoice(invoice);
    setIsSalesInvoiceOpen(true);
    setActiveSalesModal('invoice');
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('focusWindow', { detail: '매출전표' }));
    }, 50);
  };
  const openDepositSlip = (slipOrContext = null) => {
    if (!requireMenuAccess('입금전표발행', '입금전표발행')) return;
    let initialSlip = null;
    if (slipOrContext && (slipOrContext.id || slipOrContext.invoiceId || slipOrContext.slipId || slipOrContext.rawInvoice)) {
      const raw = slipOrContext.rawInvoice || slipOrContext;
      const safeItems = Array.isArray(raw.items) ? raw.items : [];
      initialSlip = {
        ...raw,
        id: raw.id || slipOrContext.invoiceId || Date.now(),
        invoiceId: slipOrContext.invoiceId || raw.id,
        slipId: slipOrContext.slipId || null,
        rawInvoice: raw,
        isEdit: slipOrContext.isEdit !== undefined ? slipOrContext.isEdit : Boolean(raw.id || slipOrContext.invoiceId),
        date: raw.date || slipOrContext.date || format(selectedDate || new Date(), 'yyyy-MM-dd'),
        partner: raw.partner || slipOrContext.partner || '',
        warehouse: raw.warehouse || slipOrContext.warehouse || getStaffWarehouse(currentUser?.name || '', staffList, warehouses, currentUser),
        manager: raw.manager || slipOrContext.manager || currentUser?.name || staffList[0]?.name || '',
        items: safeItems,
        receivedAmount: Number(raw.receivedAmount || slipOrContext.totalAmount) || 0,
        payments: raw.payments || {
          cash: Number(slipOrContext.cash || 0),
          account: Number(slipOrContext.account || 0),
          card: Number(slipOrContext.card || 0),
          bill: Number(slipOrContext.bill || 0)
        },
        paymentList: Array.isArray(raw.paymentList) ? raw.paymentList : [],
        discount: Number(raw.discount || slipOrContext.discount) || 0,
        selectedAccount: raw.selectedAccount || slipOrContext.selectedAccount || '',
        creator: raw.creator || currentUser?.name || '시스템',
        isDepositOnly: safeItems.length === 0,
        memo: raw.memo || slipOrContext.memo || '입금전표'
      };
    } else {
      const dateStr = (slipOrContext && slipOrContext.date)
        ? slipOrContext.date
        : (slipOrContext instanceof Date ? format(slipOrContext, 'yyyy-MM-dd') : format(selectedDate || new Date(), 'yyyy-MM-dd'));
      const initialManager = (slipOrContext && slipOrContext.manager) || currentUser?.name || staffList[0]?.name || '';
      const initialWarehouse = (slipOrContext && slipOrContext.warehouse) || getStaffWarehouse(initialManager, staffList, warehouses, currentUser);
      initialSlip = {
        id: null,
        isEdit: false,
        date: dateStr,
        partner: (slipOrContext && slipOrContext.partner) ? slipOrContext.partner : '',
        warehouse: initialWarehouse,
        manager: initialManager,
        items: [],
        receivedAmount: 0,
        payments: { cash: 0, account: 0, card: 0, bill: 0 },
        paymentList: [],
        discount: 0,
        creator: currentUser?.name || '시스템',
        isDepositOnly: true,
        memo: '입금전표'
      };
    }
    setEditingDepositSlip(initialSlip);
    setIsDepositSlipOpen(true);
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('focusWindow', { detail: '입금전표 발행' }));
      window.dispatchEvent(new CustomEvent('focusWindow', { detail: '입금전표 수정' }));
    }, 50);
  };
  const openSalesInvoiceList = () => {
    if (!requireMenuAccess('매출전표내역', '매출전표내역')) return;
    setSalesInvoiceListInitialDate(null);
    setIsSalesInvoiceListOpen(true);
    setActiveSalesModal('invoice_list');
  };
  const openSalesLedger = (partner = '', date = '') => {
    if (!requireMenuAccess('매출원장', '매출원장')) return;
    setSalesLedgerInitialPartner(typeof partner === 'string' ? partner : (partner?.name || ''));
    setSalesLedgerInitialDate(typeof date === 'string' ? date : '');
    setIsSalesLedgerOpen(true);
    setActiveSalesModal('ledger');
  };
  const [isSalesOrderOpen, setIsSalesOrderOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const [salesOrderSource, setSalesOrderSource] = useState(null);
  const [salesInvoiceSource, setSalesInvoiceSource] = useState(null);
  const [isOrderListOpen, setIsOrderListOpen] = useState(false);
  const [isQuotationOpen, setIsQuotationOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState(null);
  const [quotations, setQuotations] = useState(() => {
    return getInitialStateFromCache('quotations', []);
  });
  const [isQuotationManagementOpen, setIsQuotationManagementOpen] = useState(false);
  const openQuotationManagement = () => {
    if (!requireMenuAccess('견적서', '견적서 관리')) return;
    setIsQuotationManagementOpen(true);
  };
  const [orderListSelectedStaff, setOrderListSelectedStaff] = useState(() => 'all');
  const [orderListStatusFilter, setOrderListStatusFilter] = useState('waiting');
  const [orderListInitialTab, setOrderListInitialTab] = useState('list');

  const openOrderList = (staffName = null, date = null, initialStatus = 'waiting', tab = 'list') => {
    if (tab === 'summary') {
      if (!hasMobileMenuPermission(currentUserRef.current || currentUser, '모바일_상차')) {
        showToast?.('[상차] 메뉴에 대한 접근 권한이 없습니다.', 'error');
        return;
      }
    } else if (!hasMobileMenuPermission(currentUserRef.current || currentUser, '모바일_상차') && !hasMenuPermission(currentUserRef.current || currentUser, '수주목록')) {
      showToast?.('[수주목록] 메뉴에 대한 접근 권한이 없습니다.', 'error');
      return;
    }
    setOrderListSelectedStaff(staffName || 'all');
    setOrderListInitialTab(tab || 'list');
    if (initialStatus) {
      setOrderListStatusFilter(initialStatus);
    }
    if (date) {
      setSelectedDate(date instanceof Date ? date : new Date(date));
    }
    setIsOrderListOpen(true);
  };

  const openLoadingCheck = () => {
    openOrderList(currentUser?.name || null, null, 'waiting', 'summary');
  };

  const openOrderListForCalendarDate = (date) => {
    const canViewAllStaff =
      currentUser?.role === 'admin' ||
      currentUser?.role === 'super_admin' ||
      currentUser?.userId === 'admin' ||
      currentUser?.viewOtherWarehouseOrders === true;
    const { staff, status } = resolveCalendarOrderListOpenParams({
      date,
      salesOrders: salesOrdersRef.current || salesOrders,
      salesInvoices: salesInvoicesRef.current || salesInvoices,
      currentUser,
      partners,
      products,
      canViewAllStaff
    });
    openOrderList(staff, date, status, 'list');
  };
  const [isCashReportOpen, setIsCashReportOpen] = useState(false);
  const [cashReportTab, setCashReportTab] = useState('결산');

  const openCashReport = (tab = '결산') => {
    if (!requireMenuAccess('입출금보고서', '입출금 보고서')) return;
    setCashReportTab(tab);
    setIsCashReportOpen(true);
  };
  const [isSalesReportOpen, setIsSalesReportOpen] = useState(false);
  const [isInteractiveAnalyticsOpen, setIsInteractiveAnalyticsOpen] = useState(false);
  const [isOrderReportOpen, setIsOrderReportOpen] = useState(false);
  const [isDailyInventoryReportOpen, setIsDailyInventoryReportOpen] = useState(false);
  const [isFinalInventoryReportOpen, setIsFinalInventoryReportOpen] = useState(false);
  const [isPartnerInventoryReportOpen, setIsPartnerInventoryReportOpen] = useState(false);
  const isInventoryReportOpen = isDailyInventoryReportOpen || isFinalInventoryReportOpen || isPartnerInventoryReportOpen;
  const [isReceivablesReportOpen, setIsReceivablesReportOpen] = useState(false);
  const [inventoryReportTab, setInventoryReportTab] = useState('daily');

  const openInventoryReport = (tab = 'daily') => {
    if (!requireMenuAccess('재고보고서', '재고보고서')) return;
    const norm = tab === '일자별' || tab === 'daily' || tab === '일자별 재고현황(창고별이동현황)' ? 'daily' :
                 tab === '최종' || tab === 'final' || tab === '최종 재고 현황(창고별 최종재고현황)' ? 'final' :
                 tab === '매입처별' || tab === 'partner' ? 'partner' : 'daily';
    setInventoryReportTab(norm);
    if (norm === 'final') {
      setIsFinalInventoryReportOpen(true);
    } else if (norm === 'partner') {
      setIsPartnerInventoryReportOpen(true);
    } else {
      setIsDailyInventoryReportOpen(true);
    }
  };
  const openInventoryTransfer = (dateOrRecord = null, targetRecord = null) => {
    if (!canAccessDirectInventoryTransfer(currentUser)) {
      showToast?.('재고 이동은 관리자 전용 메뉴입니다. 상차/하차 요청서를 이용해주세요.', 'error');
      return;
    }
    let date = null;
    let record = null;
    if (dateOrRecord && typeof dateOrRecord === 'object') {
      record = dateOrRecord;
      date = record.date || null;
    } else {
      date = dateOrRecord;
      record = targetRecord;
    }
    setInventoryTransferInitialDate(date);
    setInventoryTransferInitialRecord(record);
    setIsInventoryTransferOpen(true);
  };
  const [isStockTransferRequestOpen, setIsStockTransferRequestOpen] = useState(false);
  const [stockTransferRequestMode, setStockTransferRequestMode] = useState('loading');
  const openLoadingRequest = () => {
    setStockTransferRequestMode('loading');
    setIsStockTransferRequestOpen(true);
  };
  const openUnloadingRequest = () => {
    setStockTransferRequestMode('unloading');
    setIsStockTransferRequestOpen(true);
  };
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [returnModalMode, setReturnModalMode] = useState('request');
  const [returnModalPrefill, setReturnModalPrefill] = useState(null);
  const openReturnRequest = () => {
    setReturnModalPrefill(null);
    setReturnModalMode('request');
    setIsReturnModalOpen(true);
  };
  const openReturnIntake = (prefill = null) => {
    if (!canAccessReturnIntake(currentUser)) {
      showToast?.('반품·손실 통합 접수/이관 권한이 없습니다. 관리자에게 권한을 요청하세요.', 'error');
      return;
    }
    setReturnModalPrefill(prefill && typeof prefill === 'object' ? prefill : null);
    setReturnModalMode('intake');
    setIsReturnModalOpen(true);
  };
  const openReturnInvoice = () => {
    if (!canAccessReturnInvoice(currentUser)) {
      showToast?.('반품 전표는 관리자 전용 메뉴입니다. 반품 요청서를 이용해주세요.', 'error');
      return;
    }
    setReturnModalPrefill(null);
    setReturnModalMode('invoice');
    setIsReturnModalOpen(true);
  };
  const openReturnAnalytics = () => {
    if (!canAccessReturnAnalytics(currentUser)) {
      showToast?.('기간별 반품·손실 현황은 관리자 전용 메뉴입니다.', 'error');
      return;
    }
    setReturnModalPrefill(null);
    setReturnModalMode('analytics');
    setIsReturnModalOpen(true);
  };
  const [isEditDeleteReportOpen, setIsEditDeleteReportOpen] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [prefilledAgencyId, setPrefilledAgencyId] = useState('');
  const [selectedAgencyForSignup, setSelectedAgencyForSignup] = useState(null);
  const [isCashBookOpen, setIsCashBookOpen] = useState(false);
  const [isDepositSlipManagementOpen, setIsDepositSlipManagementOpen] = useState(false);
  const [isWithdrawalSlipManagementOpen, setIsWithdrawalSlipManagementOpen] = useState(false);
  const [isExpenseRegistrationOpen, setIsExpenseRegistrationOpen] = useState(false);
  const [isStaffPerformanceReportOpen, setIsStaffPerformanceReportOpen] = useState(false);
  const [isDataManagerOpen, setIsDataManagerOpen] = useState(false);
  const [isPartnerExcelOpen, setIsPartnerExcelOpen] = useState(false);
  const [isProductExcelOpen, setIsProductExcelOpen] = useState(false);
  const [isInventoryTransferExcelOpen, setIsInventoryTransferExcelOpen] = useState(false);
  const [isPurchaseLedgerExcelOpen, setIsPurchaseLedgerExcelOpen] = useState(false);
  const [isSalesLedgerExcelOpen, setIsSalesLedgerExcelOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isMobileSettingsOpen, setIsMobileSettingsOpen] = useState(false);
  const [mobileSettings, setMobileSettings] = useState(() => getMobileSettings());
  const [isLicenseOpen, setIsLicenseOpen] = useState(false);
  const [isDashboardSettingsOpen, setIsDashboardSettingsOpen] = useState(false);
  const [isFavoriteSettingsOpen, setIsFavoriteSettingsOpen] = useState(false);
  const [isInventoryAdjustmentOpen, setIsInventoryAdjustmentOpen] = useState(false);
  const [isPhysicalInventoryOpen, setIsPhysicalInventoryOpen] = useState(false);
  const [isWarehouseInitialStockOpen, setIsWarehouseInitialStockOpen] = useState(false);
  const [isInventoryMismatchOpen, setIsInventoryMismatchOpen] = useState(false);
  const [mismatchInitialWarehouse, setMismatchInitialWarehouse] = useState('');
  const [mismatchInitialSearchTerm, setMismatchInitialSearchTerm] = useState('');
  const [isTaxReportOpen, setIsTaxReportOpen] = useState(false);
  const [isResizeLocked, setIsResizeLocked] = useState(true);
  const initialDashboardLayout = React.useMemo(() => {
    const bundle = loadLocalDashboardLayout(currentUser);
    return bundle ? resolveDashboardModeState(bundle, bundle.activeMode || 1) : {
      mode: 1,
      widgets: ['Schedule', 'Inventory', 'Sales', 'Purchase', 'Partners', 'Warehouses'],
      calendarHeight: 540,
      widgetRowHeight: 290,
      isDashboardLocked: false,
      hasSavedLayout: false,
      hiddenScheduleTypes: []
    };
  }, []);
  const [isDashboardLocked, setIsDashboardLocked] = useState(() => initialDashboardLayout.isDashboardLocked);
  const [calendarHeight, setCalendarHeight] = useState(() => initialDashboardLayout.calendarHeight || 540);
  const [widgetRowHeight, setWidgetRowHeight] = useState(() => initialDashboardLayout.widgetRowHeight || 290);
  const [toast, setToast] = useState({ message: '', type: '' });

  const showToast = (message, type = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast({ message: '', type: '' }), 5000);
  };
  const [printingTaxInvoice, setPrintingTaxInvoice] = useState(null); // { invoice, isTaxFree }
  const [orderingPartner, setOrderingPartner] = useState(null);
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);

  // 뒤로가기용 열린 모달 개수 카운트 헬퍼
  const getOpenModalsCount = () => {
    try {
      let count = 0;
      if (typeof isMobileMenuOpen !== 'undefined' && isMobileMenuOpen) count++;
      if (typeof isCalendarModalOpen !== 'undefined' && isCalendarModalOpen) count++;
      if (typeof isInventoryMovementManagerOpen !== 'undefined' && isInventoryMovementManagerOpen) count++;
      if (typeof isWarehouseManagerOpen !== 'undefined' && isWarehouseManagerOpen) count++;
      if (typeof isStaffManagerOpen !== 'undefined' && isStaffManagerOpen) count++;
      if (typeof isInventoryTransferOpen !== 'undefined' && isInventoryTransferOpen) count++;
      if (typeof isPartnerManagerOpen !== 'undefined' && isPartnerManagerOpen) count++;
      if (typeof isProductManagerOpen !== 'undefined' && isProductManagerOpen) count++;
      if (typeof isPartnerSpecialPriceManagerOpen !== 'undefined' && isPartnerSpecialPriceManagerOpen) count++;
      if (typeof isAccountManagerOpen !== 'undefined' && isAccountManagerOpen) count++;
      if (typeof isScheduleDetailOpen !== 'undefined' && isScheduleDetailOpen) count++;
      if (typeof isScheduleListOpen !== 'undefined' && isScheduleListOpen) count++;
      if (typeof isTypeManagementOpen !== 'undefined' && isTypeManagementOpen) count++;
      if (typeof isScheduleRegistrationOpen !== 'undefined' && isScheduleRegistrationOpen) count++;
      if (typeof isPurchaseInvoiceOpen !== 'undefined' && isPurchaseInvoiceOpen) count++;
      if (typeof isPurchaseLedgerOpen !== 'undefined' && isPurchaseLedgerOpen) count++;
      if (typeof isPurchaseOrderOpen !== 'undefined' && isPurchaseOrderOpen) count++;
      if (typeof isSalesInvoiceOpen !== 'undefined' && isSalesInvoiceOpen) count++;
      if (typeof isDepositSlipOpen !== 'undefined' && isDepositSlipOpen) count++;
      if (typeof isSalesLedgerOpen !== 'undefined' && isSalesLedgerOpen) count++;
      if (typeof isSalesInvoiceListOpen !== 'undefined' && isSalesInvoiceListOpen) count++;
      if (typeof isSalesOrderOpen !== 'undefined' && isSalesOrderOpen) count++;
      if (typeof orderingPartner !== 'undefined' && orderingPartner) count++;
      if (typeof isOrderListOpen !== 'undefined' && isOrderListOpen) count++;
      if (typeof isCashReportOpen !== 'undefined' && isCashReportOpen) count++;
      if (typeof isSalesReportOpen !== 'undefined' && isSalesReportOpen) count++;
      if (typeof isOrderReportOpen !== 'undefined' && isOrderReportOpen) count++;
      if (typeof isInventoryReportOpen !== 'undefined' && isInventoryReportOpen) count++;
      if (typeof isReceivablesReportOpen !== 'undefined' && isReceivablesReportOpen) count++;
      if (typeof isEditDeleteReportOpen !== 'undefined' && isEditDeleteReportOpen) count++;
      if (typeof isCashBookOpen !== 'undefined' && isCashBookOpen) count++;
      if (typeof isDepositSlipManagementOpen !== 'undefined' && isDepositSlipManagementOpen) count++;
      if (typeof isWithdrawalSlipManagementOpen !== 'undefined' && isWithdrawalSlipManagementOpen) count++;
      if (typeof isExpenseRegistrationOpen !== 'undefined' && isExpenseRegistrationOpen) count++;
      if (typeof isStaffPerformanceReportOpen !== 'undefined' && isStaffPerformanceReportOpen) count++;
      if (typeof isDataManagerOpen !== 'undefined' && isDataManagerOpen) count++;
      if (typeof isPartnerBulkOpen !== 'undefined' && isPartnerBulkOpen) count++;
      if (typeof isProductBulkOpen !== 'undefined' && isProductBulkOpen) count++;
      if (typeof isPartnerExcelOpen !== 'undefined' && isPartnerExcelOpen) count++;
      if (typeof isProductExcelOpen !== 'undefined' && isProductExcelOpen) count++;
      if (typeof isInventoryTransferExcelOpen !== 'undefined' && isInventoryTransferExcelOpen) count++;
      if (typeof isPurchaseLedgerExcelOpen !== 'undefined' && isPurchaseLedgerExcelOpen) count++;
      if (typeof isSalesLedgerExcelOpen !== 'undefined' && isSalesLedgerExcelOpen) count++;
      if (typeof isSettingsOpen !== 'undefined' && isSettingsOpen) count++;
      if (typeof isMobileSettingsOpen !== 'undefined' && isMobileSettingsOpen) count++;
      if (typeof isLicenseOpen !== 'undefined' && isLicenseOpen) count++;
      if (typeof isDashboardSettingsOpen !== 'undefined' && isDashboardSettingsOpen) count++;
      if (typeof isFavoriteSettingsOpen !== 'undefined' && isFavoriteSettingsOpen) count++;
      if (typeof selectedSystemNotice !== 'undefined' && selectedSystemNotice) count++;
      if (typeof isInventoryAdjustmentOpen !== 'undefined' && isInventoryAdjustmentOpen) count++;
      if (typeof isInventoryMismatchOpen !== 'undefined' && isInventoryMismatchOpen) count++;
      if (typeof isTaxReportOpen !== 'undefined' && isTaxReportOpen) count++;
      if (typeof printingTaxInvoice !== 'undefined' && printingTaxInvoice) count++;
      if (typeof isRecentActivityModalOpen !== 'undefined' && isRecentActivityModalOpen) count++;
      return count;
    } catch (e) {
      return 0;
    }
  };

  // 가장 최신 모달 닫기
  const closeTopModal = () => {
    try {
      // 1. 모바일 햄버거 메뉴 열림 확인 및 닫기
      if (window.__isMobileMenuOpen) {
        window.__isMobileMenuOpen = false;
        window.dispatchEvent(new CustomEvent('linkerx_close_mobile_menu'));
        return true;
      }
      if (typeof isMobileMenuOpen !== 'undefined' && isMobileMenuOpen) { setIsMobileMenuOpen(false); return true; }

      // 2. 미스링 AI 개발자 콘솔 닫기
      if (typeof isDevAssistantOpen !== 'undefined' && isDevAssistantOpen) { setIsDevAssistantOpen(false); return true; }
      if (typeof isCalendarModalOpen !== 'undefined' && isCalendarModalOpen) { setIsCalendarModalOpen(false); return true; }
      if (typeof isScheduleDetailOpen !== 'undefined' && isScheduleDetailOpen) { setIsScheduleDetailOpen(false); setSelectedScheduleForDetail(null); return true; }
      if (typeof isScheduleRegistrationOpen !== 'undefined' && isScheduleRegistrationOpen) { setIsScheduleRegistrationOpen(false); return true; }
      if (typeof isScheduleListOpen !== 'undefined' && isScheduleListOpen) { setIsScheduleListOpen(false); return true; }
      if (typeof isDepositSlipOpen !== 'undefined' && isDepositSlipOpen) { setIsDepositSlipOpen(false); setEditingDepositSlip(null); return true; }
      if (typeof isSalesInvoiceOpen !== 'undefined' && isSalesInvoiceOpen) { setIsSalesInvoiceOpen(false); return true; }
      if (typeof isSalesInvoiceListOpen !== 'undefined' && isSalesInvoiceListOpen) { setIsSalesInvoiceListOpen(false); return true; }
      if (typeof isSalesLedgerOpen !== 'undefined' && isSalesLedgerOpen) { setIsSalesLedgerOpen(false); return true; }
      if (typeof isSalesOrderOpen !== 'undefined' && isSalesOrderOpen) { setIsSalesOrderOpen(false); return true; }
      if (typeof isQuotationOpen !== 'undefined' && isQuotationOpen) { setIsQuotationOpen(false); return true; }
      if (typeof isQuotationManagementOpen !== 'undefined' && isQuotationManagementOpen) { setIsQuotationManagementOpen(false); return true; }
      if (typeof isOrderListOpen !== 'undefined' && isOrderListOpen) { setIsOrderListOpen(false); return true; }
      if (typeof isPurchaseInvoiceOpen !== 'undefined' && isPurchaseInvoiceOpen) { setIsPurchaseInvoiceOpen(false); return true; }
      if (typeof isPurchaseLedgerOpen !== 'undefined' && isPurchaseLedgerOpen) { setIsPurchaseLedgerOpen(false); return true; }
      if (typeof isPurchaseOrderOpen !== 'undefined' && isPurchaseOrderOpen) { setIsPurchaseOrderOpen(false); return true; }
      if (typeof isInventoryTransferOpen !== 'undefined' && isInventoryTransferOpen) { setIsInventoryTransferOpen(false); return true; }
      if (typeof isInventoryMovementManagerOpen !== 'undefined' && isInventoryMovementManagerOpen) { setIsInventoryMovementManagerOpen(false); return true; }
      if (typeof isPartnerManagerOpen !== 'undefined' && isPartnerManagerOpen) { setIsPartnerManagerOpen(false); return true; }
      if (typeof isProductManagerOpen !== 'undefined' && isProductManagerOpen) { setIsProductManagerOpen(false); return true; }
      if (typeof isWarehouseManagerOpen !== 'undefined' && isWarehouseManagerOpen) { setIsWarehouseManagerOpen(false); return true; }
      if (typeof isStaffManagerOpen !== 'undefined' && isStaffManagerOpen) { setIsStaffManagerOpen(false); return true; }
      if (typeof isAccountManagerOpen !== 'undefined' && isAccountManagerOpen) { setIsAccountManagerOpen(false); return true; }
      if (typeof isCashReportOpen !== 'undefined' && isCashReportOpen) { setIsCashReportOpen(false); return true; }
      if (typeof isSalesReportOpen !== 'undefined' && isSalesReportOpen) { setIsSalesReportOpen(false); return true; }
      if (typeof isInteractiveAnalyticsOpen !== 'undefined' && isInteractiveAnalyticsOpen) { setIsInteractiveAnalyticsOpen(false); return true; }
      if (typeof isOrderReportOpen !== 'undefined' && isOrderReportOpen) { setIsOrderReportOpen(false); return true; }
      if (typeof isFinalInventoryReportOpen !== 'undefined' && isFinalInventoryReportOpen) { setIsFinalInventoryReportOpen(false); return true; }
      if (typeof isPartnerInventoryReportOpen !== 'undefined' && isPartnerInventoryReportOpen) { setIsPartnerInventoryReportOpen(false); return true; }
      if (typeof isDailyInventoryReportOpen !== 'undefined' && isDailyInventoryReportOpen) { setIsDailyInventoryReportOpen(false); return true; }
      if (typeof isReceivablesReportOpen !== 'undefined' && isReceivablesReportOpen) { setIsReceivablesReportOpen(false); return true; }
      if (typeof isEditDeleteReportOpen !== 'undefined' && isEditDeleteReportOpen) { setIsEditDeleteReportOpen(false); return true; }
      if (typeof isCashBookOpen !== 'undefined' && isCashBookOpen) { setIsCashBookOpen(false); return true; }
      if (typeof isDepositSlipManagementOpen !== 'undefined' && isDepositSlipManagementOpen) { setIsDepositSlipManagementOpen(false); return true; }
      if (typeof isWithdrawalSlipManagementOpen !== 'undefined' && isWithdrawalSlipManagementOpen) { setIsWithdrawalSlipManagementOpen(false); return true; }
      if (typeof isExpenseRegistrationOpen !== 'undefined' && isExpenseRegistrationOpen) { setIsExpenseRegistrationOpen(false); return true; }
      if (typeof isStaffPerformanceReportOpen !== 'undefined' && isStaffPerformanceReportOpen) { setIsStaffPerformanceReportOpen(false); return true; }
      if (typeof isDataManagerOpen !== 'undefined' && isDataManagerOpen) { setIsDataManagerOpen(false); return true; }
      if (typeof isPartnerBulkOpen !== 'undefined' && isPartnerBulkOpen) { setIsPartnerBulkOpen(false); return true; }
      if (typeof isProductBulkOpen !== 'undefined' && isProductBulkOpen) { setIsProductBulkOpen(false); return true; }
      if (typeof isPartnerExcelOpen !== 'undefined' && isPartnerExcelOpen) { setIsPartnerExcelOpen(false); return true; }
      if (typeof isProductExcelOpen !== 'undefined' && isProductExcelOpen) { setIsProductExcelOpen(false); return true; }
      if (typeof isInventoryTransferExcelOpen !== 'undefined' && isInventoryTransferExcelOpen) { setIsInventoryTransferExcelOpen(false); return true; }
      if (typeof isPurchaseLedgerExcelOpen !== 'undefined' && isPurchaseLedgerExcelOpen) { setIsPurchaseLedgerExcelOpen(false); return true; }
      if (typeof isSalesLedgerExcelOpen !== 'undefined' && isSalesLedgerExcelOpen) { setIsSalesLedgerExcelOpen(false); return true; }
      if (typeof isSettingsOpen !== 'undefined' && isSettingsOpen) { setIsSettingsOpen(false); return true; }
      if (typeof isMobileSettingsOpen !== 'undefined' && isMobileSettingsOpen) { setIsMobileSettingsOpen(false); return true; }
      if (typeof isLicenseOpen !== 'undefined' && isLicenseOpen) { setIsLicenseOpen(false); return true; }
      if (typeof isDashboardSettingsOpen !== 'undefined' && isDashboardSettingsOpen) { setIsDashboardSettingsOpen(false); return true; }
      if (typeof isFavoriteSettingsOpen !== 'undefined' && isFavoriteSettingsOpen) { setIsFavoriteSettingsOpen(false); return true; }
      if (typeof selectedSystemNotice !== 'undefined' && selectedSystemNotice) { setSelectedSystemNotice(null); return true; }
      if (typeof isInventoryAdjustmentOpen !== 'undefined' && isInventoryAdjustmentOpen) { setIsInventoryAdjustmentOpen(false); return true; }
      if (typeof isInventoryMismatchOpen !== 'undefined' && isInventoryMismatchOpen) { setIsInventoryMismatchOpen(false); return true; }
      if (typeof isTaxReportOpen !== 'undefined' && isTaxReportOpen) { setIsTaxReportOpen(false); return true; }
      if (typeof printingTaxInvoice !== 'undefined' && printingTaxInvoice) { setPrintingTaxInvoice(null); return true; }
      if (typeof isRecentActivityModalOpen !== 'undefined' && isRecentActivityModalOpen) { setIsRecentActivityModalOpen(false); return true; }
      if (typeof orderingPartner !== 'undefined' && orderingPartner) { setOrderingPartner(null); return true; }
      return false;
    } catch (e) {
      return false;
    }
  };

  // 모바일 뒤로가기(popstate) 안전 연동
  const closeTopModalRef = React.useRef(closeTopModal);
  closeTopModalRef.current = closeTopModal;

  React.useEffect(() => {
    try {
      window.history.pushState({ page: 'linker_app' }, '', window.location.href);
    } catch (e) {}

    const handlePopState = () => {
      try {
        const closed = closeTopModalRef.current();
        if (!closed) {
          setShowExitConfirmModal(true);
        }
        window.history.pushState({ page: 'linker_app' }, '', window.location.href);
      } catch (err) {}
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // System notice data and states for rollover announcement
  const SYSTEM_NOTICES = [
    { 
      id: 1, 
      title: '[공지] Linker X 시스템 정기 업데이트 (v2.8.5) 완료 안내', 
      date: '2026-05-27', 
      content: '안녕하세요. 마스터허브입니다.\n\nLinker X 시스템의 기능 향상 및 안정화를 위한 v2.8.5 정기 업데이트가 완료되었습니다.\n\n[주요 업데이트 사항]\n1. 즐겨찾기(자주 찾는 메뉴) UI 달력 상단 배치 및 7개 한도 개편\n2. 메뉴 검색 및 카테고리 명칭 변경 (보고서 및 관리 통합)\n3. 대시보드 위젯 설정 연동성 최적화\n\n앞으로도 더욱 편리하고 안정적인 서비스를 제공하기 위해 최선을 다하겠습니다.\n감사합니다.' 
    },
    { 
      id: 2, 
      title: '[알림] 클라우드 서버 데이터베이스 정기 백업 점검 예정 (5/29 02:00)', 
      date: '2026-05-27', 
      content: '안녕하세요. 마스터허브입니다.\n\n보다 안전한 데이터 보호를 위해 클라우드 서버 데이터베이스 정기 백업 점검이 진행될 예정입니다.\n\n[점검 일정]\n- 일시: 2026년 5월 29일(금) 오전 02:00 ~ 오전 04:00 (약 2시간)\n- 대상: Linker X ERP 전체 클라우드 DB\n\n점검 시간 동안 일시적인 데이터 지연이 발생할 수 있으니 회원 여러분의 너른 양해 부탁드립니다.\n감사합니다.' 
    },
    { 
      id: 3, 
      title: '[안내] 거래처 실시간 모니터링을 위한 "모바일 미리보기" 기능 활용 가이드', 
      date: '2026-05-27', 
      content: '안녕하세요. 마스터허브입니다.\n\n언제 어디서나 모바일 디바이스 환경에서 ERP 핵심 대시보드를 시뮬레이션할 수 있는 "모바일 미리보기" 기능이 정식 출시되었습니다.\n\n상단 내비게이션 바의 "모바일 미리보기" 버튼을 누르시면 390x844 모바일 뷰 전용 시뮬레이터 창이 즉시 실행되어 현장 업무나 이동 중 상태 조회가 간편해집니다.\n\n많은 활용 부탁드립니다.\n감사합니다.' 
    }
  ];

  const [currentNoticeIdx, setCurrentNoticeIdx] = useState(0);
  const [noticeFade, setNoticeFade] = useState(true);
  const [selectedSystemNotice, setSelectedSystemNotice] = useState(null);

  React.useEffect(() => {
    const timer = setInterval(() => {
      setNoticeFade(false);
      setTimeout(() => {
        setCurrentNoticeIdx(prev => (prev + 1) % SYSTEM_NOTICES.length);
        setNoticeFade(true);
      }, 300);
    }, 5000);

    return () => clearInterval(timer);
  }, []);

  const [favoriteMenus, setFavoriteMenus] = useState(() => {
    try {
      const savedUser = localStorage.getItem('currentUser');
      const user = (savedUser && savedUser !== 'undefined' && savedUser !== 'null') ? JSON.parse(savedUser) : null;
      const key = user?.userId ? `favoriteMenus_${user.userId}` : 'favoriteMenus';
      const rawSaved = localStorage.getItem(key);
      const saved = (rawSaved && rawSaved !== 'undefined' && rawSaved !== 'null') ? JSON.parse(rawSaved) : null;
      if (saved && Array.isArray(saved)) {
        return saved.slice(0, MAX_FAVORITE_MENUS);
      }
    } catch (e) {
      console.warn('Failed to parse favoriteMenus:', e);
    }
    return [
      'sales_order', 'partner', 'product', 'warehouse'
    ];
  });
  
  const [dashboardConfig, setDashboardConfig] = useState(() => {
    if (initialDashboardLayout?.widgets) {
      return { widgets: initialDashboardLayout.widgets };
    }
    try {
      const savedUser = localStorage.getItem('currentUser');
      const user = (savedUser && savedUser !== 'undefined' && savedUser !== 'null') ? JSON.parse(savedUser) : null;
      const key = user?.userId ? `dashboardConfig_${user.userId}` : 'dashboardConfig';
      const rawSaved = localStorage.getItem(key);
      const saved = (rawSaved && rawSaved !== 'undefined' && rawSaved !== 'null') ? JSON.parse(rawSaved) : null;
      if (saved && saved.widgets) {
        return { ...saved, widgets: saved.widgets.filter(id => id !== 'Calendar') };
      }
      if (saved) return saved;
    } catch (e) {
      console.warn('Failed to parse dashboardConfig:', e);
    }
    return {
      widgets: ['Schedule', 'Inventory', 'Sales', 'Purchase', 'Partners', 'Warehouses']
    };
  });

  const isDashboardLockedRef = React.useRef(isDashboardLocked);
  isDashboardLockedRef.current = isDashboardLocked;
  const calendarHeightRef = React.useRef(calendarHeight);
  calendarHeightRef.current = calendarHeight;
  const widgetRowHeightRef = React.useRef(widgetRowHeight);
  widgetRowHeightRef.current = widgetRowHeight;
  const dashboardConfigRef = React.useRef(dashboardConfig);
  dashboardConfigRef.current = dashboardConfig;
  const hiddenScheduleTypesRef = React.useRef(hiddenScheduleTypes);
  hiddenScheduleTypesRef.current = hiddenScheduleTypes;

  const persistMobileDashboardBundle = (user, bundle, firestorePayload) => {
    const u = user || currentUserRef.current || currentUser;
    if (!u) return Promise.resolve(false);
    const companyId = u.companyId || 'default';
    const userId = resolveDashboardUserId(u) || 'user';
    saveLocalDashboardLayout(u, bundle);
    if (companyId !== 'default' && companyId !== 'default_company' && companyId !== 'linker_x_hq') {
      try {
        return setDoc(doc(db, 'companies', companyId, 'userDashboardConfig', String(userId)), firestorePayload, { merge: true })
          .then(() => true)
          .catch(e => {
            console.warn('Mobile userDashboardConfig sync failed:', e);
            return false;
          });
      } catch (e) {
        console.warn('Error saving mobile dashboard settings:', e);
      }
    }
    return Promise.resolve(false);
  };

  const commitMobileDashboardLayoutLock = (user, overrides = {}) => {
    const u = user || currentUserRef.current || currentUser;
    if (!u) return Promise.resolve(false);
    const existingBundle = loadLocalDashboardLayout(u);
    const activeMode = existingBundle?.activeMode || 1;
    const { bundle, firestorePayload } = buildLockedDashboardSnapshot({
      existingBundle,
      mode: activeMode,
      state: {
        widgets: overrides.widgets !== undefined ? overrides.widgets : (dashboardConfigRef.current?.widgets || []),
        calendarHeight: overrides.calendarHeight !== undefined ? overrides.calendarHeight : calendarHeightRef.current,
        widgetRowHeight: overrides.widgetRowHeight !== undefined ? overrides.widgetRowHeight : widgetRowHeightRef.current,
        hiddenScheduleTypes: overrides.hiddenScheduleTypes !== undefined ? overrides.hiddenScheduleTypes : hiddenScheduleTypesRef.current
      }
    });
    return persistMobileDashboardBundle(u, bundle, firestorePayload);
  };

  const saveMobileDashboardSettings = (user, updates = {}) => {
    const u = user || currentUserRef.current || currentUser;
    if (!u) return Promise.resolve(false);
    const existingBundle = loadLocalDashboardLayout(u);
    const activeMode = existingBundle?.activeMode || 1;
    const shouldMarkSaved = updates.hasSavedLayout !== undefined
      ? Boolean(updates.hasSavedLayout)
      : true;
    const persistedLocked = updates.isDashboardLocked !== undefined
      ? Boolean(updates.isDashboardLocked)
      : shouldMarkSaved;

    const { bundle, firestorePayload } = buildDashboardConfigSnapshot({
      existingBundle,
      mode: activeMode,
      state: {
        widgets: updates.widgets !== undefined ? updates.widgets : (dashboardConfigRef.current?.widgets || []),
        calendarHeight: updates.calendarHeight !== undefined ? updates.calendarHeight : calendarHeightRef.current,
        widgetRowHeight: updates.widgetRowHeight !== undefined ? updates.widgetRowHeight : widgetRowHeightRef.current,
        hiddenScheduleTypes: updates.hiddenScheduleTypes !== undefined ? updates.hiddenScheduleTypes : hiddenScheduleTypesRef.current
      },
      isDashboardLocked: persistedLocked,
      hasSavedLayout: shouldMarkSaved
    });
    return persistMobileDashboardBundle(u, bundle, firestorePayload);
  };

  const handleToggleDashboardLock = () => {
    if (!isDashboardLockedRef.current) {
      commitMobileDashboardLayoutLock(currentUserRef.current);
      setIsDashboardLocked(true);
      showToast('대시보드 달력·위젯 최종 상태가 저장 및 잠금되었습니다. 다음 로그인 시 이 설정으로 유지됩니다.', 'success');
    } else {
      setIsDashboardLocked(false);
      showToast('대시보드 수정 모드가 열렸습니다. 달력·위젯 크기와 순서를 조정하면 자동 저장되며 다음 로그인 시 고정됩니다.', 'info');
    }
  };

  const moveDashboardWidget = (widgetId, direction) => {
    if (isDashboardLockedRef.current) return;
    const currentList = [...(dashboardConfigRef.current?.widgets || ['Schedule', 'Inventory', 'Sales', 'Purchase', 'Partners', 'Warehouses'])].filter(id => id !== 'Calendar' && id !== 'Favorites');
    const idx = currentList.indexOf(widgetId);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= currentList.length) return;
    const swapped = [...currentList];
    [swapped[idx], swapped[targetIdx]] = [swapped[targetIdx], swapped[idx]];
    setDashboardConfig({ ...dashboardConfigRef.current, widgets: swapped });
    saveMobileDashboardSettings(currentUserRef.current, { widgets: swapped, hasSavedLayout: true });
  };
  
  const [licenseData, setLicenseData] = useState(() => {
    try {
      const cid = authSession?.companyId;
      if (cid) {
        const raw = localStorage.getItem(`licenseData_${cid}`);
        if (raw && raw !== 'undefined' && raw !== 'null') {
          const parsed = JSON.parse(raw);
          if (parsed) return parsed;
        }
      }
    } catch (e) {}
    return {
      expiryDate: new Date(new Date().getTime() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // Default 2 months free
      plan: '무료 체험판 (2개월)',
      isLockedOnExpiry: false,
      lastPaymentDate: null
    };
  });

  const [useMissRing, setUseMissRing] = useState(() => {
    try {
      const saved = localStorage.getItem('systemConfig_useMissRing');
      return saved === 'true';
    } catch {
      return false;
    }
  });

  const [useMissRingDevMode, setUseMissRingDevMode] = useState(() => {
    try {
      const saved = localStorage.getItem('systemConfig_useMissRingDevMode');
      return saved === 'true';
    } catch {
      return false;
    }
  });
  const [isDevAssistantOpen, setIsDevAssistantOpen] = useState(false);

  React.useEffect(() => {
    let active = true;
    const syncSystemConfig = async () => {
      if (!auth?.currentUser && !currentUser?.authUid) return;
      try {
        const res = await callAuth('getSystemConfig', {});
        if (active && res?.config) {
          if (res.config.useMissRing !== undefined) {
            const enabled = res.config.useMissRing === true;
            setUseMissRing(enabled);
            localStorage.setItem('systemConfig_useMissRing', String(enabled));
          }
          if (res.config.useMissRingDevMode !== undefined) {
            const devEnabled = res.config.useMissRingDevMode === true;
            setUseMissRingDevMode(devEnabled);
            localStorage.setItem('systemConfig_useMissRingDevMode', String(devEnabled));
          }
        }
      } catch {
        // Fallback: keep localStorage value (default false)
      }
    };
    syncSystemConfig();

    const onSystemConfigChanged = (ev) => {
      if (ev?.detail?.useMissRing !== undefined) {
        const enabled = ev.detail.useMissRing === true;
        setUseMissRing(enabled);
        localStorage.setItem('systemConfig_useMissRing', String(enabled));
      }
      if (ev?.detail?.useMissRingDevMode !== undefined) {
        const devEnabled = ev.detail.useMissRingDevMode === true;
        setUseMissRingDevMode(devEnabled);
        localStorage.setItem('systemConfig_useMissRingDevMode', String(devEnabled));
      }
    };
    window.addEventListener('systemConfigChanged', onSystemConfigChanged);

    const unsub = onSnapshot(doc(db, 'settings', 'system_config'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data.useMissRing !== undefined) {
          const enabled = data.useMissRing === true;
          setUseMissRing(enabled);
          localStorage.setItem('systemConfig_useMissRing', String(enabled));
        }
        if (data.useMissRingDevMode !== undefined) {
          const devEnabled = Boolean(data.useMissRingDevMode);
          setUseMissRingDevMode(devEnabled);
          localStorage.setItem('systemConfig_useMissRingDevMode', String(devEnabled));
        }
      }
    }, () => {});
    return () => {
      active = false;
      window.removeEventListener('systemConfigChanged', onSystemConfigChanged);
      unsub();
    };
  }, [currentUser?.authUid]);

  // 모바일 전용 독립 환경설정 & 모든 버튼 클릭 효과음 초기화
  React.useEffect(() => {
    // 1. 모든 모바일 화면 버튼 클릭 시 사운드/햅틱 글로벌 인터셉터 기동
    const cleanupSound = initGlobalButtonSound();

    // 2. 모바일 독립 설정 실시간 리액티브 구독 + 사용자 변경 시 Firebase 자동 저장
    let remoteSyncTimer = null;
    const handleUserEditedMobileSettings = (ev) => {
      const nextSettings = ev?.detail;
      if (!nextSettings) return;
      const uNow = currentUserRef.current;
      const cidNow = uNow?.companyId;
      const docIdNow = resolveDashboardUserId(uNow);
      if (cidNow && cidNow !== 'default' && cidNow !== 'linker_x_hq' && docIdNow) {
        saveUserMobileSettingsCache(`${cidNow}_${docIdNow}`, nextSettings);
      }
      if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
      remoteSyncTimer = setTimeout(() => {
        const u = currentUserRef.current;
        const cid = u?.companyId;
        const docId = resolveDashboardUserId(u);
        if (!cid || cid === 'default' || cid === 'linker_x_hq' || !docId) return;
        const cleanPayload = cleanForFirestore({
          mobileStandaloneSettings: nextSettings,
          mobileSettingsUpdatedAt: nextSettings.updatedAt || new Date().toISOString()
        });
        setDoc(doc(db, 'companies', cid, 'userDashboardConfig', String(docId)), cleanPayload, { merge: true }).catch((err) => {
          console.warn('Mobile standalone settings auto-sync failed:', err?.message || err);
        });
      }, 450);
    };
    window.addEventListener('linkerx_mobile_settings_user_edited', handleUserEditedMobileSettings);

    const unsubMobileSettings = subscribeMobileSettings((newSettings) => {
      setMobileSettings(newSettings);
      applyMobileFontScale(newSettings?.fontScale ?? 100);
    });

    // 3. 초기 글자 가독성 배율 적용
    const initial = getMobileSettings();
    applyMobileFontScale(initial?.fontScale ?? 100);

    return () => {
      if (remoteSyncTimer) clearTimeout(remoteSyncTimer);
      window.removeEventListener('linkerx_mobile_settings_user_edited', handleUserEditedMobileSettings);
      cleanupSound();
      unsubMobileSettings();
    };
  }, []);

  // 브라우저/앱 종료·새로고침 시에도 로그인한 사용자의 최종 레이아웃 상태를 로컬에 동기 확정 저장
  React.useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const flushLayoutOnHide = () => {
      const u = currentUserRef.current;
      if (!u || !u.companyId || u.companyId === 'linker_x_hq') return;
      const existingBundle = loadLocalDashboardLayout(u);
      if (!existingBundle?.hasSavedLayout && !isDashboardLockedRef.current) return;
      const activeMode = existingBundle?.activeMode || 1;
      const { bundle } = buildLockedDashboardSnapshot({
        existingBundle,
        mode: activeMode,
        state: {
          widgets: dashboardConfigRef.current?.widgets || [],
          calendarHeight: calendarHeightRef.current,
          widgetRowHeight: widgetRowHeightRef.current,
          hiddenScheduleTypes: hiddenScheduleTypesRef.current
        }
      });
      saveLocalDashboardLayout(u, bundle);
    };
    window.addEventListener('pagehide', flushLayoutOnHide);
    window.addEventListener('beforeunload', flushLayoutOnHide);
    return () => {
      window.removeEventListener('pagehide', flushLayoutOnHide);
      window.removeEventListener('beforeunload', flushLayoutOnHide);
    };
  }, []);

  React.useEffect(() => {
    if (currentUser) {
      const savedLayout = loadLocalDashboardLayout(currentUser);
      if (savedLayout) {
        const modeState = resolveDashboardModeState(savedLayout, savedLayout.activeMode || 1);
        setDashboardConfig({ widgets: modeState.widgets });
        setCalendarHeight(modeState.calendarHeight || 540);
        setWidgetRowHeight(modeState.widgetRowHeight || 290);
        setIsDashboardLocked(modeState.isDashboardLocked);
        if (Array.isArray(modeState.hiddenScheduleTypes)) {
          setHiddenScheduleTypes(modeState.hiddenScheduleTypes);
        }
      } else {
        setDashboardConfig({ widgets: ['Schedule', 'Inventory', 'Sales', 'Purchase', 'Partners', 'Warehouses'] });
        setCalendarHeight(540);
        setWidgetRowHeight(290);
        setIsDashboardLocked(false);
      }
    }

    if (currentUser?.userId) {
      const favKey = `favoriteMenus_${currentUser.userId}`;
      try {
        const rawFavs = localStorage.getItem(favKey);
        const savedFavs = (rawFavs && rawFavs !== 'undefined' && rawFavs !== 'null') ? JSON.parse(rawFavs) : null;
        if (savedFavs && Array.isArray(savedFavs)) {
          setFavoriteMenus(savedFavs.slice(0, MAX_FAVORITE_MENUS));
        } else {
          setFavoriteMenus(['sales_order', 'partner', 'product', 'warehouse']);
        }
      } catch (e) {
        setFavoriteMenus(['sales_order', 'partner', 'product', 'warehouse']);
      }
    }
  }, [currentUser?.userId, currentUser?.authUid, currentUser?.id, currentUser?.name, currentUser?.companyId]);

  const [showLicenseAlert, setShowLicenseAlert] = useState(false);
  
  const [systemSettings, setSystemSettings] = useState(() => {
    try {
      const cid = authSession?.companyId;
      if (cid) {
        const raw = localStorage.getItem(`systemSettings_${cid}`);
        if (raw && raw !== 'undefined' && raw !== 'null') {
          const parsed = JSON.parse(raw);
          if (parsed) return parsed;
        }
      }
    } catch (e) {}
    return {
      company: { name: '', bizNum: '', ceo: '', type: '', address: '', tel: '', email: '' },
      display: { darkMode: false, soundEffects: true, realTimeUpdate: true },
      transaction: { defaultVat: 10, decimalPlaces: 0, autoNumbering: true },
      salesInvoice: { warnNoStock: true },
      language: '한국어 (Korean)',
      timezone: '(GMT+09:00) Seoul',
      theme: {
        primaryColor: '#3b82f6',
        logoUrl: null
      }
    };
  });

  const [companySettings, setCompanySettings] = useState(null);

  const effectiveStaffList = React.useMemo(() => {
    const baseList = Array.isArray(staffList) ? staffList : [];
    const cid = currentUser?.companyId || '';
    if (!cid || cid === 'linker_x_hq') return baseList;
    if (
      !currentUser ||
      currentUser.authRole === 'tenant_staff' ||
      currentUser.role === 'partner' ||
      currentUser.authRole === 'partner' ||
      currentUser.authRole === 'platform_admin' ||
      currentUser.role === 'super_admin' ||
      currentUser.isPlatformAdmin === true ||
      !isCompanyAdminIdentity(currentUser)
    ) {
      return baseList;
    }
    const compInfo = {
      companyId: cid,
      name: companySettings?.name || systemSettings?.company?.name || currentUser?.companyName || '',
      ceo: companySettings?.ceo || systemSettings?.company?.ceo || currentUser?.name || '',
      ownerUid: companySettings?.ownerUid || currentUser?.authUid || currentUser?.uid || '',
      representativeEmail: companySettings?.representativeEmail || companySettings?.email || currentUser?.representativeEmail || currentUser?.email || '',
      email: companySettings?.email || currentUser?.email || ''
    };
    const { list: normalized } = normalizeStaffWithRepresentative(baseList, compInfo, currentUser);
    return normalized;
  }, [staffList, currentUser, companySettings, systemSettings?.company]);

  // Pre-fetch theme based on URL query (?company=ID)
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const companyQuery = params.get('company');
    
    if (companyQuery) {
      const fetchCompanyTheme = async () => {
        const docRef = doc(db, 'companies', companyQuery);
        const snapshot = await getDoc(docRef);
        if (snapshot.exists()) {
          setCompanySettings(snapshot.data());
          console.log(`Pre-fetched theme for: ${companyQuery}`);
        }
      };
      fetchCompanyTheme();
    }
  }, []);

  const [expenses, setExpenses] = useState(() => {
    return getInitialStateFromCache('expenses', []);
  });
  const [agencyCategories, setAgencyCategories] = useState(['본사', '직영점', '대리점']);

  const [staffZones, setStaffZones] = useState(() => {
    try {
      const cid = authSession?.companyId;
      const saved = cid ? localStorage.getItem(`staffZones_${cid}`) : null;
      return saved ? JSON.parse(saved) : ['서울', '경기', '인천', '부산', '대구', '대전', '광주', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
    } catch {
      return ['서울', '경기', '인천', '부산', '대구', '대전', '광주', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
    }
  });

  const [staffJobTitles, setStaffJobTitles] = useState(() => {
    try {
      const cid = authSession?.companyId;
      const saved = cid ? localStorage.getItem(`staffJobTitles_${cid}`) : null;
      return saved ? JSON.parse(saved) : ['대표', '이사', '부장', '차장', '과장', '대리', '사원', '주임', '팀장', '실장', '본부장', '고문', '자문'];
    } catch {
      return ['대표', '이사', '부장', '차장', '과장', '대리', '사원', '주임', '팀장', '실장', '본부장', '고문', '자문'];
    }
  });


  React.useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'agencyCategories'), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.categories && data.categories.length > 0) {
          setAgencyCategories(data.categories);
        }
      }
    });
    return () => unsub();
  }, []);

  // Handle Dark Mode
  React.useEffect(() => {
    // Apply Primary Color from Company Settings or Default
    const primary = companySettings?.theme?.primaryColor || systemSettings.theme?.primaryColor || '#3b82f6';
    document.documentElement.style.setProperty('--primary', primary);
    document.documentElement.style.setProperty('--primary-hover', primary + 'dd');

    const isDark = !!systemSettings.display?.darkMode;
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }

    // Dynamically update window title bar color (theme-color) to match menu bar or login page
    let themeColor = '#090d16'; // Sophisticated dark color for login page when logged out
    if (currentUser) {
      themeColor = isDark ? '#020617' : '#0f172a';
    }
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', themeColor);
    }
  }, [systemSettings.display?.darkMode, companySettings, systemSettings.theme, currentUser]);

  // Automatic cleanup of logs older than 1 month
  React.useEffect(() => {
    if (!currentUser || currentView === 'login' || currentView === 'super_admin') return;
    
    // We run the cleanup once when the user is logged in
    const companyId = currentUser.companyId;
    if (!companyId) return;
    const hasCleanedUp = sessionStorage.getItem(`logs_cleaned_${companyId}`);
    if (hasCleanedUp) return;

    const cleanupLogs = async () => {
      try {
        const cutoffTime = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const cutoffDateStr = new Date(cutoffTime).toISOString().split('T')[0];
        
        const targetCollections = ['actionLogs'];
        
        for (const colName of targetCollections) {
          const colRef = collection(db, 'companies', companyId, colName);
          const snap = await getDocs(colRef);
          
          snap.forEach(async (dDoc) => {
            const data = dDoc.data();
            const id = dDoc.id;
            
            // Check if record is older than 30 days
            let isOld = false;
            
            if (data.date && data.date < cutoffDateStr) {
              isOld = true;
            } else if (data.timestamp && data.timestamp < cutoffTime) {
              isOld = true;
            } else if (data.createdAt) {
              const createdTime = new Date(data.createdAt).getTime();
              if (!isNaN(createdTime) && createdTime < cutoffTime) {
                isOld = true;
              }
            }
            
            if (isOld) {
              console.log(`[Auto Cleanup] Deleting old log in ${colName}: ${id} (date: ${data.date})`);
              await deleteDoc(doc(db, 'companies', companyId, colName, id));
            }
          });
        }
        
        sessionStorage.setItem(`logs_cleaned_${companyId}`, 'true');
      } catch (err) {
        console.warn('[Auto Cleanup] Failed to run log cleanup:', err);
      }
    };

    // Run cleanup 3 seconds after load to not block initial loading rendering
    const timer = setTimeout(cleanupLogs, 3000);
    return () => clearTimeout(timer);
  }, [currentUser, currentView]);

  // Roles and permissions are supplied exclusively by the approved server session.
  React.useEffect(() => {
    setCurrentUser(authSession);
    if (isSuperAdminUser(authSession) && !authSession?.isPlatformSupportMode && authSession?.companyId === 'linker_x_hq') {
      setCurrentView('super_admin');
    }
  }, [authSession]);

  const handleLogout = async () => {
    const logoutUser = currentUserRef.current || currentUser;
    if (logoutUser?.companyId && logoutUser.companyId !== 'linker_x_hq' && currentView !== 'super_admin' && currentView !== 'login') {
      const logoutDocId = resolveDashboardUserId(logoutUser);
      const latestMobileSettings = getMobileSettings();
      if (logoutDocId) {
        saveUserMobileSettingsCache(`${logoutUser.companyId}_${logoutDocId}`, latestMobileSettings);
      }
      const flushTasks = [commitMobileDashboardLayoutLock(logoutUser)];
      if (logoutDocId) {
        flushTasks.push(
          setDoc(
            doc(db, 'companies', logoutUser.companyId, 'userDashboardConfig', String(logoutDocId)),
            cleanForFirestore({
              mobileStandaloneSettings: latestMobileSettings,
              mobileSettingsUpdatedAt: latestMobileSettings?.updatedAt || new Date().toISOString()
            }),
            { merge: true }
          ).catch((err) => {
            console.warn('Final mobile settings save before logout warning:', err?.message || err);
          })
        );
      }
      try {
        await Promise.race([
          Promise.allSettled(flushTasks),
          new Promise((resolve) => setTimeout(resolve, 1500))
        ]);
      } catch (e) {
        console.warn('Final mobile dashboard layout save before logout warning:', e);
      }
    }
    await signOut(auth);
    clearSessionScope({ purgeCache: true });
    setCurrentUser(null);
    localStorage.removeItem('currentUser');
    localStorage.removeItem('autoLogin');
    localStorage.removeItem('autoLoginUser');
    localStorage.removeItem('autoLoginAgency');
    if (window.location.search || window.location.hash) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    setCurrentView('login');
    window.location.reload();
  };

  const hydratedCompanyRef = React.useRef(null);

  // 즉시 로컬 캐시 복원 (로그인 직후 Firebase 네트워크 지연 없이 0.1초 만에 직원/거래처/제품 등 표시, 타 회원사 데이터 완전 격리)
  React.useEffect(() => {
    if (!currentUser || !currentUser.companyId || currentView === 'login' || currentView === 'super_admin') {
      hydratedCompanyRef.current = null;
      return;
    }
    const companyId = currentUser.companyId;
    const settingsDocId = resolveDashboardUserId(currentUser);
    if (companyId !== 'default' && companyId !== 'linker_x_hq' && settingsDocId) {
      const userCachedMobile = loadUserMobileSettingsCache(`${companyId}_${settingsDocId}`);
      if (userCachedMobile) {
        const mergedCached = saveMobileSettings(userCachedMobile, { skipRemoteSync: true, preserveUpdatedAt: true });
        applyMobileFontScale(mergedCached?.fontScale ?? 100);
      }
    }
    hydratedCompanyRef.current = null;
    setSyncedCollections({});
    const defaultZones = ['서울', '경기', '인천', '부산', '대구', '대전', '광주', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
    const defaultJobTitles = ['대표', '이사', '부장', '차장', '과장', '대리', '사원', '주임', '팀장', '실장', '본부장', '고문', '자문'];

    const loadCache = (key, setter, defaultVal = []) => {
      try {
        if (key === 'salesInvoices') {
          salesInvoicesServerSyncedRef.current = false;
          getIdbBundle(companyId, 'salesInvoices').then(idbData => {
            if (salesInvoicesServerSyncedRef.current) return;
            if (idbData && Array.isArray(idbData) && idbData.length > 0) {
              const filtered = filterBundleListForCompany(companyId, 'salesInvoices', idbData);
              salesInvoicesRef.current = filtered;
              setter(prev => (Array.isArray(prev) && prev.length > filtered.length) ? prev : filtered);
            }
          }).catch(() => {});
        }
        const cached = localStorage.getItem(`${key}_${companyId}`) || localStorage.getItem(`bundle_${key}_${companyId}`);
        if (cached && cached !== 'undefined' && cached !== 'null') {
          const parsed = JSON.parse(cached);
          if (parsed !== null && parsed !== undefined) {
            if (Array.isArray(parsed)) {
              const filtered = filterBundleListForCompany(companyId, key, parsed);
              if (filtered.length !== parsed.length && key !== 'salesInvoices' && filtered.length < 1000) {
                try { localStorage.setItem(`${key}_${companyId}`, JSON.stringify(filtered)); } catch (e) {}
              }
              setter(filtered);
              return;
            }
            if (typeof parsed === 'object') {
              setter(parsed);
              return;
            }
          }
        }
        setter(defaultVal);
      } catch (e) {
        console.warn(`Failed to hydrate cache for ${key}:`, e);
        setter(defaultVal);
      }
    };

    loadCache('staffList', setStaffList, []);
    loadCache('warehouses', setWarehouses, []);
    loadCache('products', setProducts, []);
    loadCache('categories', setCategories, []);
    loadCache('partners', setPartners, []);
    loadCache('accounts', setAccounts, []);
    loadCache('schedules', setSchedules, []);
    loadCache('purchaseInvoices', setPurchaseInvoices, []);
    loadCache('purchaseOrders', setPurchaseOrders, []);
    loadCache('salesInvoices', setSalesInvoices, []);
    loadCache('salesOrders', setSalesOrders, []);
    loadCache('quotations', setQuotations, []);
    loadCache('expenses', setExpenses, []);
    loadCache('inventory', setInventory, {});
    loadCache('physicalInventory', setPhysicalInventory, {});
    loadCache('inventoryAdjustments', setInventoryAdjustments, []);
    loadCache('inventoryTransferHistory', setInventoryTransferHistory, []);
    loadCache('stockTransferRequests', setStockTransferRequests, []);
    loadCache('returnRequests', setReturnRequests, []);
    loadCache('specialPrices', setSpecialPrices, []);
    loadCache('actionLogs', setActionLogs, []);
    loadCache('staffZones', setStaffZones, defaultZones);
    loadCache('staffJobTitles', setStaffJobTitles, defaultJobTitles);

    // Hydrate companySettings and systemSettings immediately from localStorage
    try {
      let parsedComp = null;
      const cachedComp = localStorage.getItem(`companySettings_${companyId}`);
      if (cachedComp && cachedComp !== 'undefined' && cachedComp !== 'null') {
        parsedComp = JSON.parse(cachedComp);
      }
      if (!parsedComp) {
        const devComps = JSON.parse(localStorage.getItem('dev_companies') || '[]');
        parsedComp = devComps.find(c => c.id === companyId) || null;
      }
      if (parsedComp) setCompanySettings(parsedComp);

      const cachedSys = localStorage.getItem(`systemSettings_${companyId}`);
      if (cachedSys && cachedSys !== 'undefined' && cachedSys !== 'null') {
        const parsedSys = JSON.parse(cachedSys);
        if (parsedSys) setSystemSettings(parsedSys);
      }
    } catch (e) {
      console.warn('Failed to hydrate companySettings/systemSettings in mobile:', e);
    }

    // Hydrate recentActivity settings immediately from localStorage (prevents flashing of deleted items)
    try {
      const cachedDeleted = localStorage.getItem(`deletedActivityIds_${companyId}`);
      if (cachedDeleted && cachedDeleted !== 'undefined' && cachedDeleted !== 'null') {
        const parsed = JSON.parse(cachedDeleted);
        if (Array.isArray(parsed)) setDeletedActivityIds(parsed);
      }
      const cachedPeriod = localStorage.getItem(`activityRetentionPeriod_${companyId}`);
      if (cachedPeriod && cachedPeriod !== 'undefined' && cachedPeriod !== 'null') {
        setActivityRetentionPeriod(cachedPeriod);
      }
    } catch (e) {
      console.warn('Failed to hydrate recentActivity settings in mobile:', e);
    }

    hydratedCompanyRef.current = companyId;
  }, [currentUser?.companyId, currentView]);

  const lastSyncTimeRef = React.useRef(0);

  // 1회 데이터 동기화 헬퍼 (자동 실시간 리스너 대신 새로고침/창 열림 시 1회 호출)
  const syncCompanyDataOnce = React.useCallback(async (companyId, onlyIfOutdated = false) => {
    if (!companyId || window.__isResettingData) return;
    const nowTs = Date.now();
    if (onlyIfOutdated && nowTs - lastSyncTimeRef.current < 60000) return;
    lastSyncTimeRef.current = nowTs;
    try {
      // 0. Single batched bootstrap read (onlyIfOutdated reads ONLY metadata/syncState = 1 read)
      const activeUser = currentUserRef.current || currentUser;
      const candidateDocIds = activeUser ? getDashboardConfigCandidateDocIds(activeUser) : [];
      const bootstrapEntries = onlyIfOutdated
        ? [
            { key: 'syncState', ref: doc(db, 'companies', companyId, 'metadata', 'syncState') }
          ]
        : [
            { key: 'company', ref: doc(db, 'companies', companyId) },
            { key: 'syncState', ref: doc(db, 'companies', companyId, 'metadata', 'syncState') },
            { key: 'recentActivity', ref: doc(db, 'companies', companyId, 'settings', 'recentActivity') },
            { key: 'systemSettings', ref: doc(db, 'companies', companyId, 'settings', 'systemSettings') },
            { key: 'inventory', ref: doc(db, 'companies', companyId, 'settings', 'inventory') },
            { key: 'physicalInventory', ref: doc(db, 'companies', companyId, 'settings', 'physicalInventory') },
            { key: 'licenseData', ref: doc(db, 'companies', companyId, 'settings', 'licenseData') },
            { key: 'staffZones', ref: doc(db, 'companies', companyId, 'settings', 'staffZones') },
            { key: 'staffJobTitles', ref: doc(db, 'companies', companyId, 'settings', 'staffJobTitles') },
            ...(!currentUser?.userId
              ? [
                  { key: 'dashboardConfig', ref: doc(db, 'companies', companyId, 'settings', 'dashboardConfig') },
                  { key: 'favoriteMenus', ref: doc(db, 'companies', companyId, 'settings', 'favoriteMenus') }
                ]
              : []),
            ...candidateDocIds.map((docId, i) => ({
              key: `dash_${i}`,
              ref: doc(db, 'companies', companyId, 'userDashboardConfig', String(docId))
            }))
          ];

      const bootstrapSnapMap = new Map();
      try {
        const bSnaps = onlyIfOutdated
          ? [await getDoc(bootstrapEntries[0].ref)]
          : await getDocsByRefs(bootstrapEntries.map(e => e.ref));
        bootstrapEntries.forEach((e, idx) => {
          if (bSnaps[idx]) bootstrapSnapMap.set(e.key, bSnaps[idx]);
        });
      } catch (batchErr) {
        console.warn('Mobile bootstrap getDocsByRefs warning:', batchErr?.message || batchErr);
      }

      if (!onlyIfOutdated) {
        // 1. Hydrate Company Settings, System Settings & Recent Activity Settings from bootstrap batch
        {
          let compData = null;
          try {
            const companySnap = bootstrapSnapMap.get('company') || await getDoc(doc(db, 'companies', companyId));
            if (companySnap.exists()) {
              compData = companySnap.data();
            }
          } catch (err) {
            console.warn('Firestore company getDoc mobile warning:', err);
          }

          if (!compData) {
            const cached = localStorage.getItem(`companySettings_${companyId}`);
            if (cached) {
              try { compData = JSON.parse(cached); } catch {}
            }
            if (!compData) {
              const devComps = JSON.parse(localStorage.getItem('dev_companies') || '[]');
              compData = devComps.find(c => c.id === companyId);
            }
          }

          if (compData) {
            setCompanySettings(compData);
            try { localStorage.setItem(`companySettings_${companyId}`, JSON.stringify(compData)); } catch {}

            // 최초 가입 시 입력한 정보(회사명, 사업자등록번호, 대표자명, 연락처, 이메일 등)를 systemSettings 기본 정보로 자동 동기화
            setSystemSettings(prev => {
              const prevComp = prev?.company || {};
              const autoName = compData.name || compData.companyName || currentUser?.companyName;
              const autoBizNum = compData.businessNo || compData.bizNum || compData.businessNumber || currentUser?.businessNo || currentUser?.bizNum;
              const autoCeo = compData.ceo || compData.representative || currentUser?.name || currentUser?.ceo;
              const autoTel = compData.phone || compData.managerContact || compData.tel || currentUser?.phone || currentUser?.tel;
              const autoEmail = compData.email || currentUser?.email;
              const autoAddress = compData.address;
              const autoType = compData.type;

              let changed = false;
              const nextComp = { ...prevComp };
              if (!nextComp.name && autoName) { nextComp.name = autoName; changed = true; }
              if (!nextComp.bizNum && autoBizNum) { nextComp.bizNum = autoBizNum; changed = true; }
              if (!nextComp.ceo && autoCeo) { nextComp.ceo = autoCeo; changed = true; }
              if (!nextComp.tel && autoTel) { nextComp.tel = autoTel; changed = true; }
              if (!nextComp.email && autoEmail) { nextComp.email = autoEmail; changed = true; }
              if (!nextComp.address && autoAddress) { nextComp.address = autoAddress; changed = true; }
              if (!nextComp.type && autoType) { nextComp.type = autoType; changed = true; }

              if (changed) {
                const updated = { ...prev, company: nextComp };
                try {
                  localStorage.setItem(`systemSettings_${companyId}`, JSON.stringify(updated));
                } catch {}
                return updated;
              }
              return prev;
            });
          }

          try {
            const sysSnap = bootstrapSnapMap.get('systemSettings') || await getDoc(doc(db, 'companies', companyId, 'settings', 'systemSettings'));
            if (sysSnap.exists()) {
              const val = sysSnap.data()?.value;
              if (val) {
                setSystemSettings(prev => {
                  const merged = {
                    ...val,
                    company: {
                      ...(val.company || {}),
                      ...(prev?.company || {})
                    }
                  };
                  try {
                    localStorage.setItem(`systemSettings_${companyId}`, JSON.stringify(merged));
                  } catch {}
                  return merged;
                });
              }
            }
          } catch (e) {
            console.warn('Error fetching systemSettings in mobile:', e);
          }

          try {
            const raSnap = bootstrapSnapMap.get('recentActivity') || await getDoc(doc(db, 'companies', companyId, 'settings', 'recentActivity'));
            if (raSnap.exists()) {
              const raData = raSnap.data();
              if (raData.retentionPeriod !== undefined) {
                setActivityRetentionPeriod(raData.retentionPeriod);
                localStorage.setItem(`activityRetentionPeriod_${companyId}`, raData.retentionPeriod);
              }
              if (Array.isArray(raData.deletedActivityIds)) {
                setDeletedActivityIds(raData.deletedActivityIds);
                localStorage.setItem(`deletedActivityIds_${companyId}`, JSON.stringify(raData.deletedActivityIds));
              }
            }
          } catch (e) {
            console.warn('Error fetching recentActivity settings in mobile:', e);
          }
        }
      }

      // 2. Ultra-lightweight Bundle Sync (metadata/syncState 1 Read -> download only modified bundles)
      const setterMap = {
        staffList: setStaffList,
        schedules: setSchedules,
        products: setProducts,
        categories: setCategories,
        partners: setPartners,
        accounts: setAccounts,
        purchaseInvoices: setPurchaseInvoices,
        purchaseOrders: setPurchaseOrders,
        salesInvoices: setSalesInvoices,
        salesOrders: setSalesOrders,
        quotations: setQuotations,
        warehouses: setWarehouses,
        expenses: setExpenses,
        inventoryAdjustments: setInventoryAdjustments,
        inventoryTransferHistory: setInventoryTransferHistory,
        stockTransferRequests: setStockTransferRequests,
        returnRequests: setReturnRequests,
        specialPrices: setSpecialPrices,
        actionLogs: setActionLogs
      };

      const syncedBundleResults = {};
      await syncBundlesOnce(companyId, (colName, data) => {
        if (window.__isResettingData) return;
        const setter = setterMap[colName];
        if (setter) {
          let processedData = filterBundleListForCompany(companyId, colName, data);
          if (colName === 'partners') {
            processedData = deduplicatePartners(processedData);
            if (data && Array.isArray(data) && data.length > processedData.length) {
              console.log(`[MobileApp] 🧹 Duplicate partners detected in bundle (${data.length} -> ${processedData.length}). Auto-healing bundle...`);
              saveBundle(companyId, 'partners', processedData).catch(console.warn);
            }
          }
          if (colName === 'products') {
            const prodMap = new Map();
            processedData.forEach(p => {
              if (!p || !p.id) return;
              prodMap.set(String(p.id), p);
            });
            processedData = Array.from(prodMap.values());
          }
          syncedBundleResults[colName] = processedData;
          if (colName === 'salesInvoices') {
            salesInvoicesServerSyncedRef.current = true;
            salesInvoicesRef.current = processedData;
          } else if (colName === 'purchaseInvoices') {
            purchaseInvoicesRef.current = processedData;
          } else if (colName === 'salesOrders') {
            salesOrdersRef.current = processedData;
          }
          setter(processedData);
          if (colName === 'staffList') {
            const activeUser = currentUserRef.current;
            if (activeUser && activeUser.companyId === companyId) {
              const matchedStaff = processedData.find(s =>
                s && (
                  (activeUser.authUid && (s.linkedUid === activeUser.authUid || s.id === activeUser.authUid || s._docId === activeUser.authUid)) ||
                  (activeUser.legacyId && (String(s.id) === String(activeUser.legacyId) || String(s._docId) === String(activeUser.legacyId))) ||
                  (activeUser.userId && s.userId && String(s.userId) === String(activeUser.userId)) ||
                  (activeUser.email && s.email && String(s.email).toLowerCase() === String(activeUser.email).toLowerCase())
                )
              );
              if (matchedStaff) {
                const updatedUser = mergeSafeCurrentUserAfterStaffEdit(activeUser, matchedStaff);
                if (
                  updatedUser && (
                    updatedUser.name !== activeUser.name ||
                    updatedUser.phone !== activeUser.phone ||
                    updatedUser.jobTitle !== activeUser.jobTitle ||
                    updatedUser.department !== activeUser.department ||
                    updatedUser.zone !== activeUser.zone ||
                    updatedUser.warehouse !== activeUser.warehouse
                  )
                ) {
                  currentUserRef.current = updatedUser;
                  setCurrentUser(updatedUser);
                  try {
                    localStorage.setItem('currentUser', JSON.stringify(updatedUser));
                  } catch (e) {}
                }
              }
            }
          }

          // Server session remains authoritative; directory rows cannot replace role/permissions.
          if (colName === 'salesInvoices' || (Array.isArray(processedData) && processedData.length >= 1000)) {
            setIdbBundle(companyId, colName, processedData);
          } else {
            try {
              localStorage.setItem(`${colName}_${companyId}`, JSON.stringify(processedData));
            } catch (e) {
              setIdbBundle(companyId, colName, processedData);
            }
          }
          setSyncedCollections(prev => ({ ...prev, [colName]: true }));
        }
      }, undefined, onlyIfOutdated, bootstrapSnapMap.get('syncState') || null);

      if (
        !window.__isResettingData &&
        (salesInvoicesServerSyncedRef.current || Object.prototype.hasOwnProperty.call(syncedBundleResults, 'salesInvoices'))
      ) {
        void backfillMonthlyCalendarSummariesOnce(companyId, {
          ...(Object.prototype.hasOwnProperty.call(syncedBundleResults, 'salesOrders') ? { salesOrders: syncedBundleResults.salesOrders } : {}),
          ...(Object.prototype.hasOwnProperty.call(syncedBundleResults, 'purchaseOrders') ? { purchaseOrders: syncedBundleResults.purchaseOrders } : {}),
          ...(Object.prototype.hasOwnProperty.call(syncedBundleResults, 'purchaseInvoices') ? { purchaseInvoices: syncedBundleResults.purchaseInvoices } : {}),
          ...(Object.prototype.hasOwnProperty.call(syncedBundleResults, 'salesInvoices') ? { salesInvoices: syncedBundleResults.salesInvoices } : {})
        }).catch(() => {});
      }

      // 원격 번들 동기화 이후에만 회원사 기본 창고 및 대표 계정 자동 보장 (로그아웃 후 재로그인 시 기존 서버 데이터 덮어쓰기 방지)
      const activeUserAfterSync = currentUserRef.current;
      if (!onlyIfOutdated && !window.__isResettingData && activeUserAfterSync && companyId && companyId !== 'linker_x_hq') {
        try {
          const resolveSyncedOrCachedList = (colName) => {
            if (Object.prototype.hasOwnProperty.call(syncedBundleResults, colName)) {
              return syncedBundleResults[colName];
            }
            try {
              const cached = localStorage.getItem(`${colName}_${companyId}`);
              const parsed = cached ? JSON.parse(cached) : null;
              return Array.isArray(parsed) ? parsed : null;
            } catch (e) {
              return null;
            }
          };

          const resolvedWH = resolveSyncedOrCachedList('warehouses');
          if (!Array.isArray(resolvedWH) || resolvedWH.length === 0) {
            const defaultWH = {
              id: 'wh_default',
              _docId: `${companyId}_wh_default`,
              name: '기본 창고',
              code: 'WH01',
              isMain: true,
              companyId,
              manager: activeUserAfterSync.name || '대표자',
              phone: activeUserAfterSync.phone || '',
              location: '본사',
              order: 1,
              sequence: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            setWarehouses([defaultWH]);
            localStorage.setItem(`warehouses_${companyId}`, JSON.stringify([defaultWH]));
            saveBundle(companyId, 'warehouses', [defaultWH]).catch(() => {});
          }

          const resolvedStaff = resolveSyncedOrCachedList('staffList');
          if (activeUserAfterSync.authRole !== 'tenant_staff' && activeUserAfterSync.role !== 'partner' && isCompanyAdminIdentity(activeUserAfterSync)) {
            const baseStaff = Array.isArray(resolvedStaff) ? resolvedStaff : [];
            const repEmail = activeUserAfterSync.representativeEmail || activeUserAfterSync.email || '';
            const postSyncCompInfo = {
              companyId,
              name: companySettings?.name || systemSettings?.company?.name || activeUserAfterSync.companyName || '',
              ceo: activeUserAfterSync.name || companySettings?.ceo || systemSettings?.company?.ceo || '대표자',
              ownerUid: activeUserAfterSync.authUid || activeUserAfterSync.uid || '',
              representativeEmail: repEmail,
              email: repEmail
            };
            const { list: normalizedStaff, changed: staffChanged } = normalizeStaffWithRepresentative(
              baseStaff,
              postSyncCompInfo,
              activeUserAfterSync
            );
            if (staffChanged || normalizedStaff.length !== baseStaff.length) {
              setStaffList(normalizedStaff);
              try { localStorage.setItem(`staffList_${companyId}`, JSON.stringify(normalizedStaff)); } catch (e) {}
              if (canWriteBundle(companyId, 'staffList')) {
                saveBundle(companyId, 'staffList', normalizedStaff).catch(() => {});
              }
            }
          }
        } catch (initErr) {
          console.warn('Post-sync ensure rep staff & default warehouse error in mobile:', initErr);
        }
      }

      // 3. Single docs within company sub-collection (skipped during lightweight onlyIfOutdated sync to stay at 1 read)
      const singleDocs = onlyIfOutdated
        ? []
        : [
            { name: 'inventory', setter: setInventory, defaultVal: {} },
            { name: 'physicalInventory', setter: setPhysicalInventory, defaultVal: {} },
            { name: 'licenseData', setter: setLicenseData },
            { name: 'dashboardConfig', setter: setDashboardConfig },
            { name: 'favoriteMenus', setter: setFavoriteMenus },
            { name: 'staffZones', setter: setStaffZones },
            { name: 'staffJobTitles', setter: setStaffJobTitles }
          ];

      await Promise.all(singleDocs.map(async (sd) => {
        let loaded = false;
        try {
          let sSnap = null;
          if ((sd.name === 'favoriteMenus' || sd.name === 'dashboardConfig') && currentUser?.userId) {
            const docRef = doc(db, 'companies', companyId, 'userSettings', currentUser.userId + '_' + sd.name);
            sSnap = await getDoc(docRef);
          } else {
            sSnap = bootstrapSnapMap.get(sd.name) || await getDoc(doc(db, 'companies', companyId, 'settings', sd.name));
          }

          if (sSnap && sSnap.exists() && sSnap.data()?._redirectedToOperations !== true) {
            const rawVal = sSnap.data().value;
            const dataVal =
              sd.name === 'favoriteMenus' && Array.isArray(rawVal)
                ? rawVal.slice(0, MAX_FAVORITE_MENUS)
                : rawVal;
            sd.setter(dataVal);
            localStorage.setItem(`${sd.name}_${companyId}`, JSON.stringify(dataVal));

            if ((sd.name === 'favoriteMenus' || sd.name === 'dashboardConfig') && currentUser?.userId) {
              const key = `${sd.name}_${currentUser.userId}`;
              localStorage.setItem(key, JSON.stringify(dataVal));
            }
            loaded = true;
          }
        } catch (e) {
          console.warn(`Error fetching single doc ${sd.name}:`, e?.message || e);
        }

        if (!loaded && (sd.name === 'inventory' || sd.name === 'physicalInventory')) {
          const opSnapshot = await loadInventorySnapshotFromOperations(companyId, sd.name);
          if (opSnapshot !== null) {
            sd.setter(opSnapshot);
            try {
              localStorage.setItem(`${sd.name}_${companyId}`, JSON.stringify(opSnapshot));
              if (sd.name === 'inventory') {
                localStorage.setItem(`bundle_inventory_${companyId}`, JSON.stringify(opSnapshot));
              }
            } catch (cacheErr) {}
            loaded = true;
          }
        }

        if (!loaded && sd.defaultVal !== undefined) {
          sd.setter(sd.defaultVal);
          localStorage.setItem(`${sd.name}_${companyId}`, JSON.stringify(sd.defaultVal));
        }
      }));

      // 사용자별 대시보드 달력/위젯 최종 상태 1회 동기화 (bootstrap 배치에서 즉시 로드; onlyIfOutdated 시 스킵)
      if (!onlyIfOutdated && activeUser) {
        try {
          const canonicalDocId = candidateDocIds[0] || resolveDashboardUserId(activeUser) || 'user';
          let remoteRaw = null;
          let loadedFromLegacyDoc = false;

          for (let i = 0; i < candidateDocIds.length; i++) {
            const docId = candidateDocIds[i];
            try {
              const snap = bootstrapSnapMap.get(`dash_${i}`) || await getDoc(doc(db, 'companies', companyId, 'userDashboardConfig', String(docId)));
              if (snap.exists()) {
                remoteRaw = snap.data();
                loadedFromLegacyDoc = i > 0;
                break;
              }
            } catch (dashReadErr) {
              console.warn(`Mobile userDashboardConfig read warning (${docId}):`, dashReadErr?.message || dashReadErr);
            }
          }

          // 모바일 전용 환경설정(글자 크기·효과음·진동·전표 서명·프린터 등) 자동 복원/동기화
          const mobileUserKey = canonicalDocId ? `${companyId}_${canonicalDocId}` : '';
          const cachedUserMobileSettings = mobileUserKey ? loadUserMobileSettingsCache(mobileUserKey) : null;
          const localMobileSettings = getMobileSettings();
          const cachedUserTs = Date.parse(cachedUserMobileSettings?.updatedAt || '') || 0;
          const localGlobalTs = Date.parse(localMobileSettings?.updatedAt || '') || 0;
          const effectiveLocal = (cachedUserMobileSettings && cachedUserTs >= localGlobalTs)
            ? cachedUserMobileSettings
            : localMobileSettings;
          const remoteMobileSettings = remoteRaw?.mobileStandaloneSettings;
          const remoteMobTs = Date.parse(remoteRaw?.mobileSettingsUpdatedAt || remoteMobileSettings?.updatedAt || '') || 0;
          const localMobTs = Date.parse(effectiveLocal?.updatedAt || '') || 0;
          if (remoteMobileSettings && typeof remoteMobileSettings === 'object' && remoteMobTs > localMobTs) {
            const merged = saveMobileSettings(
              { ...remoteMobileSettings, updatedAt: remoteRaw?.mobileSettingsUpdatedAt || remoteMobileSettings.updatedAt },
              { skipRemoteSync: true, preserveUpdatedAt: true }
            );
            if (mobileUserKey) saveUserMobileSettingsCache(mobileUserKey, merged);
            applyMobileFontScale(merged?.fontScale ?? 100);
          } else if (localMobTs > remoteMobTs && canonicalDocId) {
            const merged = saveMobileSettings(effectiveLocal, { skipRemoteSync: true, preserveUpdatedAt: true });
            if (mobileUserKey) saveUserMobileSettingsCache(mobileUserKey, merged);
            applyMobileFontScale(merged?.fontScale ?? 100);
            setDoc(
              doc(db, 'companies', companyId, 'userDashboardConfig', String(canonicalDocId)),
              cleanForFirestore({
                mobileStandaloneSettings: effectiveLocal,
                mobileSettingsUpdatedAt: effectiveLocal.updatedAt
              }),
              { merge: true }
            ).catch(() => {});
          } else if (effectiveLocal) {
            const merged = saveMobileSettings(effectiveLocal, { skipRemoteSync: true, preserveUpdatedAt: true });
            if (mobileUserKey) saveUserMobileSettingsCache(mobileUserKey, merged);
            applyMobileFontScale(merged?.fontScale ?? 100);
          }

          const localBundle = loadLocalDashboardLayout(activeUser);
          const mergedBundle = mergeDashboardLayoutBundles(localBundle, remoteRaw);
          if (mergedBundle) {
            saveLocalDashboardLayout(activeUser, mergedBundle);
            const targetMode = mergedBundle.activeMode || 1;
            const modeState = resolveDashboardModeState(mergedBundle, targetMode);
            setDashboardConfig({ widgets: modeState.widgets });
            setCalendarHeight(modeState.calendarHeight || 540);
            setWidgetRowHeight(modeState.widgetRowHeight || 290);
            if (!onlyIfOutdated) {
              setIsDashboardLocked(modeState.isDashboardLocked);
            }
            if (Array.isArray(modeState.hiddenScheduleTypes)) {
              setHiddenScheduleTypes(modeState.hiddenScheduleTypes);
            }

            const localTs = Date.parse(localBundle?.updatedAt || '') || 0;
            const remoteTs = Date.parse(remoteRaw?.updatedAt || '') || 0;
            if ((loadedFromLegacyDoc || (localBundle?.hasSavedLayout && (!remoteRaw || localTs > remoteTs))) && canonicalDocId) {
              const { firestorePayload } = buildDashboardConfigSnapshot({
                existingBundle: mergedBundle,
                mode: targetMode,
                state: {
                  widgets: modeState.widgets,
                  calendarHeight: modeState.calendarHeight || 540,
                  widgetRowHeight: modeState.widgetRowHeight || 290,
                  hiddenScheduleTypes: modeState.hiddenScheduleTypes
                },
                isDashboardLocked: true,
                hasSavedLayout: true,
                nowIso: mergedBundle.updatedAt || new Date().toISOString()
              });
              setDoc(doc(db, 'companies', companyId, 'userDashboardConfig', String(canonicalDocId)), firestorePayload, { merge: true }).catch(() => {});
            }
          }
        } catch (dashErr) {
          console.warn('Error syncing userDashboardConfig on mobile:', dashErr);
        }
      }
    } catch (err) {
      console.warn("One-time mobile data sync warning:", err?.message || err);
    }
  }, [currentUser]);

  // 페이지 새로고침 / 앱 마운트 시 1회 동기화 (자동 실시간 리스너 없음)
  React.useEffect(() => {
    if (!currentUser || currentView === 'login' || currentView === 'super_admin') return;
    const companyId = currentUser.companyId;
    if (!companyId) return;
    syncCompanyDataOnce(companyId, false);
  }, [currentUser?.companyId, currentView, syncCompanyDataOnce]);

  // 창(모달)을 새롭게 열 때 최신 수정된 데이터 1회 읽어오기
  const isAnyWindowOpen = Boolean(
    isWarehouseManagerOpen || isStaffManagerOpen || isInventoryTransferOpen ||
    isPartnerManagerOpen || isProductManagerOpen || isAccountManagerOpen ||
    isScheduleListOpen || isScheduleRegistrationOpen || isTypeManagementOpen ||
    isPurchaseInvoiceOpen || isPurchaseOrderOpen || isSalesInvoiceOpen || isDepositSlipOpen ||
    isSalesOrderOpen || isOrderListOpen || isCashReportOpen || isSalesReportOpen ||
    isOrderReportOpen || isInventoryReportOpen || isReceivablesReportOpen ||
    isRecentActivityModalOpen || isCashBookOpen || isDepositSlipManagementOpen || isWithdrawalSlipManagementOpen ||
    isExpenseRegistrationOpen || isStaffPerformanceReportOpen || isDataManagerOpen ||
    isPartnerBulkOpen || isProductBulkOpen || isPartnerExcelOpen || isProductExcelOpen || isInventoryTransferExcelOpen ||
    isPurchaseLedgerExcelOpen || isSalesLedgerExcelOpen || isSettingsOpen ||
    isLicenseOpen || isDashboardSettingsOpen || isFavoriteSettingsOpen ||
    isInventoryAdjustmentOpen || isPhysicalInventoryOpen || isWarehouseInitialStockOpen || isInventoryMismatchOpen || isTaxReportOpen ||
    isPartnerSpecialPriceManagerOpen || isInventoryMovementManagerOpen
  );

  React.useEffect(() => {
    if (isAnyWindowOpen && currentUser?.companyId) {
      syncCompanyDataOnce(currentUser.companyId, true);
    }
  }, [isAnyWindowOpen, currentUser?.companyId, syncCompanyDataOnce]);

  React.useEffect(() => {
    const CLEANUP_VER = '20260509_v2';
    const isCleaned = localStorage.getItem('system_cleaned_ver');
    
    if (isCleaned !== CLEANUP_VER) {
      try {
        // Clear any legacy suspected remnants
        localStorage.removeItem('fishing_portal_data');
        localStorage.removeItem('catch_reports');
        localStorage.removeItem('scheduleTypes');
      } catch (e) {
        console.warn('Cleanup version migration error:', e);
      }
      
      localStorage.setItem('system_cleaned_ver', CLEANUP_VER);
      window.location.reload();
    }
  }, []);

  const ALL_PERMS = {
    '재고이동': true, '직원관리': true, '창고관리': true, '거래처등록': true, '거래처관리': true,
    '품목등록': true, '품목관리': true, '계좌관리': true, '특별단가관리': true, '일정': true,
    '매입전표': true, '매입원장': true, '발주': true,
    '매출전표': true, '매출원장': true, '수주': true,
    '입출금보고서': true, '매출보고서': true, '재고보고서': true, '전표수정/삭제 보고서': true,
    '금전출납부': true, '경비출금': true, '직원 실적 보고서': true,
    '데이터 전체 저장/불러오기': true, '데이터 전체 저장/불러오기/삭제': true, '엑셀파일로 거래처저장/불러오기': true, '거래처 엑셀파일로 저장/불러오기/삭제': true,
    '엑셀파일로 품목저장/불러오기': true, '품목 엑셀파일로 저장/불러오기/삭제': true, '매출처원장 저장/불러오기': true, '매출처원장 저장/불러오기/삭제': true,
    '매입처원장 저장/불러오기': true, '매입처원장 저장/불러오기/삭제': true, '구글스프레드시트 연동': true,
    viewAllInventoryMovements: true
  };



  // 1. Initialize all states with localStorage

  const [schedules, setSchedules] = useState(() => {
    const saved = getInitialStateFromCache('schedules', []);
    // Aggressively remove stuck April 22nd schedules at initialization
    return saved.filter(s => {
      if (!s.date) return true;
      const d = new Date(s.date);
      const isApril22nd = d.getFullYear() === 2026 && d.getMonth() === 3 && d.getDate() === 22;
      const dateStr = String(s.date || '');
      const isApril22ndStr = dateStr.includes('22') && (dateStr.includes('04') || dateStr.includes('4월'));
      return !(isApril22nd || isApril22ndStr);
    });
  });
  const [products, setProducts] = useState(() => {
    return getInitialStateFromCache('products', []);
  });
  const [categories, setCategories] = useState(() => getInitialStateFromCache('categories', []));
  const [partners, setPartners] = useState(() => {
    return getInitialStateFromCache('partners', []);
  });
  const [accounts, setAccounts] = useState(() => getInitialStateFromCache('accounts', []));
  
  const [purchaseInvoices, setPurchaseInvoices] = useState(() => getInitialStateFromCache('purchaseInvoices', []));
  const [purchaseOrders, setPurchaseOrders] = useState(() => getInitialStateFromCache('purchaseOrders', []));
  const [salesInvoices, setSalesInvoices] = useState(() => getInitialStateFromCache('salesInvoices', []));
  const [salesOrders, setSalesOrders] = useState(() => getInitialStateFromCache('salesOrders', []));
  const [warehouses, setWarehouses] = useState(() => getInitialStateFromCache('warehouses', []));
  const [inventory, setInventory] = useState(() => getInitialStateFromCache('inventory', {}));
  const [physicalInventory, setPhysicalInventory] = useState(() => getInitialStateFromCache('physicalInventory', {}));
  
  const [inventoryAdjustments, setInventoryAdjustments] = useState(() => getInitialStateFromCache('inventoryAdjustments', []));
  const [inventoryTransferHistory, setInventoryTransferHistory] = useState(() => getInitialStateFromCache('inventoryTransferHistory', []));
  const [stockTransferRequests, setStockTransferRequests] = useState(() => getInitialStateFromCache('stockTransferRequests', []));
  const stockTransferRequestsRef = React.useRef(stockTransferRequests);
  React.useEffect(() => { stockTransferRequestsRef.current = stockTransferRequests; }, [stockTransferRequests]);
  const [returnRequests, setReturnRequests] = useState(() => getInitialStateFromCache('returnRequests', []));
  const returnRequestsRef = React.useRef(returnRequests);
  React.useEffect(() => { returnRequestsRef.current = returnRequests; }, [returnRequests]);
  const salesOrdersRef = useRef(salesOrders);
  const salesInvoicesRef = useRef(salesInvoices);
  const purchaseInvoicesRef = useRef(purchaseInvoices);
  const inventoryRef = useRef(inventory);
  const inventoryTransferHistoryRef = useRef(inventoryTransferHistory);
  const stockOrderQueueRef = useRef(Promise.resolve());
  const invoiceWriteQueueRef = useRef(Promise.resolve());
  const salesInvoicesServerSyncedRef = useRef(false);
  const orderLoadingDirtyRef = useRef({ orders: false, inventory: false, history: false, companyId: null });
  const orderLoadingCommittedRef = useRef(null);
  const orderLoadingPendingLogsRef = useRef([]);
  const orderLoadingEpochRef = useRef(0);
  const orderLoadingFlushingRef = useRef(false);
  const orderLoadingFlushFnRef = useRef(null);

  useEffect(() => {
    salesOrdersRef.current = salesOrders;
  }, [salesOrders]);

  useEffect(() => {
    salesInvoicesRef.current = salesInvoices;
  }, [salesInvoices]);

  useEffect(() => {
    purchaseInvoicesRef.current = purchaseInvoices;
  }, [purchaseInvoices]);

  useEffect(() => {
    inventoryRef.current = inventory;
  }, [inventory]);

  useEffect(() => {
    inventoryTransferHistoryRef.current = inventoryTransferHistory;
  }, [inventoryTransferHistory]);

  const enqueueStockOrderOp = useCallback((task) => {
    const run = stockOrderQueueRef.current.then(task, task);
    stockOrderQueueRef.current = run.catch(() => {});
    return run;
  }, []);

  const pendingInvoiceWritesRef = useRef(0);
  const enqueueInvoiceWrite = useCallback((task) => {
    const run = invoiceWriteQueueRef.current.then(task, task);
    invoiceWriteQueueRef.current = run.catch(() => {});
    return run;
  }, []);
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (pendingInvoiceWritesRef.current > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);
  const [specialPrices, setSpecialPrices] = useState(() => getInitialStateFromCache('specialPrices', []));
  const [actionLogs, setActionLogs] = useState(() => getInitialStateFromCache('actionLogs', []));
  const actionLogsRef = useRef(actionLogs);
  useEffect(() => {
    actionLogsRef.current = actionLogs;
  }, [actionLogs]);
  const [activityRetentionPeriod, setActivityRetentionPeriod] = useState(() => {
    const prefix = getCompanyPrefix();
    return localStorage.getItem(`activityRetentionPeriod${prefix}`) || 'none';
  });
  const [deletedActivityIds, setDeletedActivityIds] = useState(() => {
    const prefix = getCompanyPrefix();
    try {
      return JSON.parse(localStorage.getItem(`deletedActivityIds${prefix}`)) || [];
    } catch {
      return [];
    }
  });
  const deletedActivityIdsRef = useRef(deletedActivityIds);
  useEffect(() => {
    deletedActivityIdsRef.current = deletedActivityIds;
  }, [deletedActivityIds]);

  const fullERPData = useMemo(() => ({
    staffList, 
    schedules, 
    scheduleTypes: typeof scheduleTypes !== 'undefined' ? scheduleTypes : [],
    products, 
    categories, 
    partners, 
    accounts, 
    purchaseInvoices, 
    purchaseOrders, 
    salesInvoices, 
    salesOrders, 
    quotations: typeof quotations !== 'undefined' ? quotations : [],
    warehouses, 
    inventory, 
    inventoryAdjustments, 
    inventoryTransferHistory,
    stockTransferRequests: typeof stockTransferRequests !== 'undefined' ? stockTransferRequests : [],
    returnRequests: typeof returnRequests !== 'undefined' ? returnRequests : [],
    expenses: typeof expenses !== 'undefined' ? expenses : [],
    specialPrices,
    systemSettings,
    favoriteMenus,
    staffZones: typeof staffZones !== 'undefined' ? staffZones : [],
    staffJobTitles: typeof staffJobTitles !== 'undefined' ? staffJobTitles : [],
    actionLogs: typeof actionLogs !== 'undefined' ? actionLogs : []
  }), [
    staffList, schedules, scheduleTypes, products, categories, partners, accounts,
    purchaseInvoices, purchaseOrders, salesInvoices, salesOrders, quotations,
    warehouses, inventory, inventoryAdjustments,
    inventoryTransferHistory, stockTransferRequests, returnRequests, expenses, specialPrices, systemSettings,
    favoriteMenus, staffZones, staffJobTitles, actionLogs
  ]);

  // 관리자 로그인 시 백업 주기에 따른 자동 백업 체크 및 실행
  useEffect(() => {
    if (!currentUser || !currentUser.companyId) return;
    const isAdmin = currentUser.role === 'admin' || 
                    currentUser.jobTitle === '대표' || 
                    currentUser.role === 'super_admin' || 
                    currentUser.userId === 'admin' || 
                    currentUser.userId === 'madmin' || 
                    currentUser.userId === 'sadmin';
    if (!isAdmin) return;

    const timer = setTimeout(() => {
      if ((products && products.length > 0) || (partners && partners.length > 0) || (salesInvoices && salesInvoices.length > 0)) {
        checkAndRunAutoBackup(currentUser.companyId, fullERPData, {
          name: currentUser.name,
          userId: currentUser.userId
        }).catch(err => console.warn('[AutoBackup] Check error:', err));
      }
    }, 6000);

    return () => clearTimeout(timer);
  }, [currentUser?.companyId, products?.length, partners?.length, salesInvoices?.length]);

  const ensureCompanyBundleScope = async (companyId, colName) => {
    if (!companyId || companyId === 'default' || companyId === 'default_company') {
      throw new Error('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
    }
    if (!canWriteBundle(companyId, colName) && currentUser && String(currentUser.companyId) === String(companyId)) {
      await prepareSessionScope(currentUser);
    }
  };

  const syncSettingDocSafe = async (companyId, key, payload, merge = false) => {
    try {
      if (!companyId || companyId === 'default' || companyId === 'default_company') return false;
      const safePayload = cleanForFirestore(payload);
      try {
        await writeWithRetry(() => setDoc(doc(db, 'companies', companyId, 'settings', key), safePayload, merge ? { merge: true } : {}));
        return true;
      } catch (innerErr) {
        if ((key === 'inventory' || key === 'physicalInventory') && isSettingsPathRejectedError(innerErr)) {
          const snapshotVal = (safePayload && typeof safePayload === 'object' && safePayload.value !== undefined)
            ? safePayload.value
            : safePayload;
          await saveInventorySnapshotToOperations(companyId, key, snapshotVal);
          const msgLower = String(innerErr?.message || '').toLowerCase();
          if (msgLower.includes('너무 큽니다') || msgLower.includes('resource-exhausted')) {
            await setDoc(doc(db, 'companies', companyId, 'settings', key), {
              _redirectedToOperations: true,
              companyId,
              updatedAt: new Date().toISOString()
            }).catch(() => {});
          }
          return true;
        }
        throw innerErr;
      }
    } catch (err) {
      console.warn(`[syncSettingDocSafe] settings/${key} sync skipped:`, err?.message || err);
      return false;
    }
  };

  const logOperation = async ({ category, subCategory, title, detail, user, type, targetId, date, time }) => {
    try {
      const companyId = currentUser?.companyId || 'default';
      const now = new Date();
      const logId = Date.now() + Math.random();
      const logDate = date || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      const logTime = time || now.toLocaleTimeString('ko-KR', { hour12: false });
      const logEntry = {
        id: logId,
        targetId: targetId ? String(targetId) : null,
        category: category || '전표등록',
        subCategory: subCategory || '일반',
        title: title || `${type || '작업'} 완료`,
        detail: detail || '',
        user: user || currentUser?.name || '시스템',
        date: logDate,
        time: logTime,
        timestamp: Date.now(),
        type: type || '등록',
        companyId
      };
      setActionLogs(prev => {
        const nextLogs = withoutSecrets(filterBundleListForCompany(companyId, 'actionLogs', [logEntry, ...(prev || [])]));
        try {
          localStorage.setItem(`actionLogs_${companyId}`, JSON.stringify(nextLogs));
          if (companyId && companyId !== 'default' && canWriteBundle(companyId, 'actionLogs')) {
            saveBundle(companyId, 'actionLogs', nextLogs).catch(() => {});
          }
        } catch (e) {}
        return nextLogs;
      });
      return logEntry;
    } catch (err) {
      console.error('Error logging operation:', err);
    }
  };

  const onMoveStockBatch = async (entries = []) => {
    const normalizedList = (Array.isArray(entries) ? entries : [])
      .map(entry => ({
        from: entry?.from,
        to: entry?.to,
        productName: entry?.productName ?? entry?.item,
        qty: Number(entry?.qty ?? 0),
        isAuto: Boolean(entry?.isAuto),
        customDate: entry?.customDate ?? entry?.date ?? null,
        relatedOrderId: entry?.relatedOrderId ?? entry?.salesOrderId ?? null,
        operator: entry?.operator ?? entry?.manager ?? null,
        customMemo: entry?.customMemo ?? entry?.memo ?? null
      }))
      .filter(e => e.from && e.to && String(e.from).trim() !== String(e.to).trim() && e.productName && e.qty > 0);
    if (normalizedList.length === 0) return [];

    return enqueueStockOrderOp(async () => {
      const companyId = currentUser?.companyId;
      const prevInv = inventoryRef.current || {};
      const prevHistory = inventoryTransferHistoryRef.current || [];
      try {
        await ensureCompanyBundleScope(companyId, 'inventoryTransferHistory');
        const getLocalDateStr = () => {
          const d = new Date();
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        // 1. Update Inventory Snapshot atomically using latest ref
        const nextInv = { ...prevInv };
        const baseId = Date.now();
        const moveTime = new Date().toLocaleTimeString('ko-KR', { hour12: false });
        const newEntries = [];

        normalizedList.forEach((entry, idx) => {
          const { from, to, productName, qty, isAuto, customDate, relatedOrderId, operator, customMemo } = entry;
          nextInv[from] = { ...(nextInv[from] || {}), [productName]: Number(nextInv[from]?.[productName] || 0) - qty };
          nextInv[to] = { ...(nextInv[to] || {}), [productName]: Number(nextInv[to]?.[productName] || 0) + qty };

          const product = products.find(p => p.name === productName || p.abbreviation === productName);
          const historyId = baseId + idx + Number((Math.random() * 0.0009).toFixed(6));
          const moveDate = customDate || getLocalDateStr();
          newEntries.push({
            id: historyId,
            date: moveDate,
            from,
            to,
            item: productName,
            spec: product?.spec || '',
            qty,
            processedAt: moveTime,
            operator: operator || currentUser?.name || '시스템',
            memo: customMemo || (isAuto ? '상차(자동이동)' : '수동이동'),
            salesOrderId: relatedOrderId ? String(relatedOrderId) : null,
            companyId
          });
        });

        const nextHistory = withoutSecrets(
          filterBundleListForCompany(companyId, 'inventoryTransferHistory', [...newEntries.slice().reverse(), ...prevHistory])
        );

        // 2. Optimistic UI + ref update
        inventoryRef.current = nextInv;
        inventoryTransferHistoryRef.current = nextHistory;
        setInventory(nextInv);
        setInventoryTransferHistory(nextHistory);

        // 3. Persist bundle & inventory snapshot in parallel
        await Promise.all([
          syncSettingDocSafe(companyId, 'inventory', { value: nextInv }),
          saveBundle(companyId, 'inventoryTransferHistory', nextHistory)
        ]);

        // 4. 최근 처리 이력 로그 기록 (비동기 non-blocking)
        for (const record of newEntries) {
          logOperation({
            category: '이동',
            subCategory: '재고이동',
            type: '이동',
            title: `재고이동 (${record.from} ➔ ${record.to})`,
            detail: `품목: ${record.item} (${record.qty}개${record.spec ? `, 규격: ${record.spec}` : ''}) | 구분: ${record.memo}`,
            user: record.operator,
            targetId: String(record.id),
            date: record.date,
            time: record.processedAt
          }).catch(console.warn);
        }
        return newEntries;
      } catch (err) {
        inventoryRef.current = prevInv;
        inventoryTransferHistoryRef.current = prevHistory;
        setInventory(prevInv);
        setInventoryTransferHistory(prevHistory);
        console.error(err);
        showToast?.('재고 이동 저장 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
        throw err;
      }
    });
  };

  const onMoveStock = async (from, to, productName, qty, isAuto = false, customDate = null, relatedOrderId = null, operator = null, customMemo = null) => {
    try {
      const created = await onMoveStockBatch([{ from, to, productName, qty, isAuto, customDate, relatedOrderId, operator, customMemo }]);
      return created.length > 0;
    } catch {
      return false;
    }
  };

  // ─── 상차/하차 요청서 및 반품 요청서/전표 핸들러 (PC·모바일 동일) ───
  const handleCreateStockTransferRequest = async (payload) => {
    const companyId = currentUser?.companyId;
    const latest = Array.isArray(stockTransferRequestsRef.current) ? stockTransferRequestsRef.current : stockTransferRequests;
    const record = createStockTransferRequestRecord({
      ...payload,
      existingList: latest,
      requester: currentUser,
      companyId
    });
    const nextList = withoutSecrets(filterBundleListForCompany(companyId, 'stockTransferRequests', [record, ...latest]));
    stockTransferRequestsRef.current = nextList;
    setStockTransferRequests(nextList);
    await saveBundle(companyId, 'stockTransferRequests', nextList);
    logOperation({
      category: '이동',
      subCategory: record.requestType === 'unloading' ? '하차요청' : '상차요청',
      type: '등록',
      title: `${record.requestType === 'unloading' ? '하차' : '상차'} 요청서 등록 (${record.fromWarehouse} → ${record.toWarehouse})`,
      detail: `품목 ${record.items.length}종 (${record.totalQty}개) | 상태: 요청 대기 (재고 미반영)`,
      user: record.requester,
      targetId: String(record.id),
      date: record.date
    }).catch(console.warn);
    return true;
  };

  const handleApproveStockTransferRequest = async (request) => {
    const companyId = currentUser?.companyId;
    const { updatedRequest, moveEntries } = approveStockTransferRequest({ request, approverUser: currentUser });
    await onMoveStockBatch(moveEntries);
    const latest = Array.isArray(stockTransferRequestsRef.current) ? stockTransferRequestsRef.current : stockTransferRequests;
    const nextList = withoutSecrets(filterBundleListForCompany(
      companyId,
      'stockTransferRequests',
      latest.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    stockTransferRequestsRef.current = nextList;
    setStockTransferRequests(nextList);
    await saveBundle(companyId, 'stockTransferRequests', nextList);
    logOperation({
      category: '이동',
      subCategory: request.requestType === 'unloading' ? '하차승인' : '상차승인',
      type: '승인',
      title: `${request.requestType === 'unloading' ? '하차' : '상차'} 요청서 승인 (${request.fromWarehouse} → ${request.toWarehouse})`,
      detail: `작성: ${request.requester} | 승인: ${updatedRequest.approver} | 상태: 완료`,
      user: updatedRequest.approver,
      targetId: String(request.id),
      date: request.date
    }).catch(console.warn);
    return true;
  };

  const handleRejectStockTransferRequest = async (request, rejectReason = '') => {
    const companyId = currentUser?.companyId;
    const { updatedRequest } = rejectStockTransferRequest({ request, approverUser: currentUser, rejectReason });
    const latest = Array.isArray(stockTransferRequestsRef.current) ? stockTransferRequestsRef.current : stockTransferRequests;
    const nextList = withoutSecrets(filterBundleListForCompany(
      companyId,
      'stockTransferRequests',
      latest.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    stockTransferRequestsRef.current = nextList;
    setStockTransferRequests(nextList);
    await saveBundle(companyId, 'stockTransferRequests', nextList);
    return true;
  };

  const handleCreateReturnRequest = async (payload) => {
    const companyId = currentUser?.companyId || companySettings?.companyId || companySettings?.id || '';
    const latest = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : returnRequests;
    const record = createReturnRequestRecord({
      ...payload,
      existingList: latest,
      requester: currentUser,
      companyId
    });
    const nextList = withoutSecrets(filterBundleListForCompany(companyId, 'returnRequests', [record, ...latest]));
    returnRequestsRef.current = nextList;
    setReturnRequests(nextList);
    await saveBundle(companyId, 'returnRequests', nextList);
    const typeLabel = record.type === 'disposal' ? '폐기 접수' : (record.type === 'stock_loss' ? '실사 손실 이관' : '반품 요청서');
    const targetLabel = record.type === 'return_request' ? record.partner : (record.sourceWarehouse || '-');
    logOperation({
      category: '반품',
      subCategory: typeLabel,
      type: '등록',
      title: `${typeLabel} 등록 (${targetLabel} / ${record.reason})`,
      detail: record.type === 'return_request'
        ? `정상 ${record.normalQty}개, 불량 ${record.defectiveQty}개 | 금액: ${record.totalAmount.toLocaleString()}원 | 귀책: ${record.liabilityTag} | 검수 대기`
        : `수량 ${record.totalQty}개 | 원가손실: ${(record.totalCostLoss || 0).toLocaleString()}원 | 귀책: ${record.liabilityTag} | 확정 대기`,
      user: record.requester,
      targetId: String(record.id),
      date: record.date
    }).catch(console.warn);
    return record;
  };

  const handleIssueReturnInvoice = async (request, inspectOptions = {}) => {
    const companyId = currentUser?.companyId || companySettings?.companyId || companySettings?.id || '';
    const latestInvoices = Array.isArray(salesInvoicesRef.current) ? salesInvoicesRef.current : salesInvoices;
    const partnerObj = (Array.isArray(partners) ? partners : []).find((p) => (p?.name || '').trim() === (request?.partner || '').trim()) || null;
    const partnerBalanceBefore = partnerObj ? calculatePartnerReceivables(partnerObj, latestInvoices) : null;
    const {
      returnInvoice,
      normalRestockItems,
      defectiveQuarantineRecords,
      updatedRequest
    } = issueReturnInvoiceFromRequest({
      request,
      existingInvoices: latestInvoices,
      approverUser: currentUser,
      inspectorUser: currentUser,
      restockWarehouse: inspectOptions.restockWarehouse,
      inspectedItems: inspectOptions.inspectedItems,
      approverMemo: inspectOptions.approverMemo,
      partnerBalanceBefore,
      currentInventory: inventoryRef.current || inventory || {},
      handoverConfirm: inspectOptions.handoverConfirm || null,
      companyId
    });

    const nextInvoices = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', [...latestInvoices, returnInvoice]));
    salesInvoicesRef.current = nextInvoices;
    setSalesInvoices(nextInvoices);

    const prevInv = inventoryRef.current || {};
    const nextInv = { ...prevInv };
    const prevHistory = inventoryTransferHistoryRef.current || [];
    const restockHistoryEntries = [];
    const moveTime = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    normalRestockItems.forEach((it, idx) => {
      nextInv[it.warehouse] = {
        ...(nextInv[it.warehouse] || {}),
        [it.productName]: Number(nextInv[it.warehouse]?.[it.productName] || 0) + Number(it.qty)
      };
      restockHistoryEntries.push({
        id: Date.now() + idx + Number((Math.random() * 0.0009).toFixed(6)),
        date: it.date,
        from: `반품회수(${request.partner})`,
        to: it.warehouse,
        item: it.productName,
        spec: it.spec || '',
        qty: it.qty,
        processedAt: moveTime,
        operator: it.operator,
        memo: it.memo,
        companyId
      });
    });
    const nextHistory = restockHistoryEntries.length > 0
      ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', [...restockHistoryEntries, ...prevHistory]))
      : prevHistory;
    if (normalRestockItems.length > 0) {
      inventoryRef.current = nextInv;
      inventoryTransferHistoryRef.current = nextHistory;
      setInventory(nextInv);
      setInventoryTransferHistory(nextHistory);
    }

    const prevAdj = Array.isArray(inventoryAdjustments) ? inventoryAdjustments : [];
    const nextAdj = defectiveQuarantineRecords.length > 0
      ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryAdjustments', [...defectiveQuarantineRecords, ...prevAdj]))
      : prevAdj;
    if (defectiveQuarantineRecords.length > 0) {
      setInventoryAdjustments(nextAdj);
    }

    const latestReqs = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : returnRequests;
    const nextReqs = withoutSecrets(filterBundleListForCompany(
      companyId,
      'returnRequests',
      latestReqs.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    returnRequestsRef.current = nextReqs;
    setReturnRequests(nextReqs);

    const saves = [
      saveBundle(companyId, 'salesInvoices', nextInvoices),
      saveBundle(companyId, 'returnRequests', nextReqs)
    ];
    if (normalRestockItems.length > 0) {
      saves.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInv }));
      saves.push(saveBundle(companyId, 'inventoryTransferHistory', nextHistory));
    }
    if (defectiveQuarantineRecords.length > 0) {
      saves.push(saveBundle(companyId, 'inventoryAdjustments', nextAdj));
    }
    await Promise.all(saves);

    const balText = (returnInvoice.balanceBefore !== null && returnInvoice.balanceAfter !== null)
      ? ` | 미수금 ${Number(returnInvoice.balanceBefore).toLocaleString()}원 → ${Number(returnInvoice.balanceAfter).toLocaleString()}원`
      : '';
    logOperation({
      category: '반품',
      subCategory: '반품전표발행',
      type: '승인',
      title: `반품 전표 발행 (${returnInvoice.partner} / ${returnInvoice.returnReason})`,
      detail: `정상 ${returnInvoice.normalQty}개(${returnInvoice.restockWarehouse} 입고), 불량 ${returnInvoice.defectiveQty}개(격리) | 차감액: -${returnInvoice.returnTotalAmount.toLocaleString()}원${balText}`,
      user: returnInvoice.approver,
      targetId: String(returnInvoice.id),
      date: returnInvoice.date
    }).catch(console.warn);
    return returnInvoice;
  };

  const handleConfirmDisposalOrLoss = async (request, options = {}) => {
    const companyId = currentUser?.companyId || companySettings?.companyId || companySettings?.id || '';
    const prevInv = inventoryRef.current || inventory || {};
    const {
      nextInventory,
      stockDeductions,
      adjustmentRecords,
      totalCostLoss,
      updatedRequest
    } = confirmDisposalOrStockLossRecord({
      request,
      approverUser: currentUser,
      inspectorUser: currentUser,
      currentInventory: prevInv,
      inspectedItems: options.inspectedItems,
      approverMemo: options.approverMemo,
      handoverConfirm: options.handoverConfirm || null,
      companyId
    });

    const saves = [];
    if (stockDeductions.length > 0) {
      inventoryRef.current = nextInventory;
      setInventory(nextInventory);
      saves.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInventory }));
    }

    const prevAdj = Array.isArray(inventoryAdjustments) ? inventoryAdjustments : [];
    const nextAdj = adjustmentRecords.length > 0
      ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryAdjustments', [...adjustmentRecords, ...prevAdj]))
      : prevAdj;
    if (adjustmentRecords.length > 0) {
      setInventoryAdjustments(nextAdj);
      saves.push(saveBundle(companyId, 'inventoryAdjustments', nextAdj));
    }

    const latestReqs = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : returnRequests;
    const nextReqs = withoutSecrets(filterBundleListForCompany(
      companyId,
      'returnRequests',
      latestReqs.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    returnRequestsRef.current = nextReqs;
    setReturnRequests(nextReqs);
    saves.push(saveBundle(companyId, 'returnRequests', nextReqs));

    await Promise.all(saves);

    const label = updatedRequest.type === 'disposal' ? '폐기 확정' : '실사 감모 손실 확정';
    logOperation({
      category: '반품',
      subCategory: label,
      type: '승인',
      title: `${label} (${updatedRequest.sourceWarehouse} / ${updatedRequest.reason})`,
      detail: `수량 ${updatedRequest.totalQty}개 | 원가손실: ${totalCostLoss.toLocaleString()}원 | 매출·미수금 비연동${updatedRequest.alreadyAppliedToInventory ? ' (실사기반영)' : ' (재고차감)'}`,
      user: updatedRequest.approver,
      targetId: String(updatedRequest.id),
      date: updatedRequest.date
    }).catch(console.warn);
    return updatedRequest;
  };

  const handleLogReturnHandover = async (request, handoverPayload = {}) => {
    const companyId = currentUser?.companyId || companySettings?.companyId || companySettings?.id || '';
    const { updatedRequest, entry } = addHandoverConfirmationLog({
      request,
      actorUser: currentUser,
      action: handoverPayload.action || 'collected',
      memo: handoverPayload.memo || '',
      signatureText: handoverPayload.signatureText || '',
      companyId
    });
    const latestReqs = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : returnRequests;
    const nextReqs = withoutSecrets(filterBundleListForCompany(
      companyId,
      'returnRequests',
      latestReqs.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    returnRequestsRef.current = nextReqs;
    setReturnRequests(nextReqs);
    await saveBundle(companyId, 'returnRequests', nextReqs);
    logOperation({
      category: '반품',
      subCategory: '전자확인',
      type: '등록',
      title: `반품/손실 전자 확인 (${entry.action} / #${request.id})`,
      detail: `${entry.actor}: ${entry.memo || '확인 완료'}`,
      user: entry.actor,
      targetId: String(request.id),
      date: updatedRequest.date
    }).catch(console.warn);
    return updatedRequest;
  };

  const handleRejectReturnRequest = async (request, rejectReason = '') => {
    const companyId = currentUser?.companyId || companySettings?.companyId || companySettings?.id || '';
    const { updatedRequest } = rejectReturnRequest({ request, approverUser: currentUser, rejectReason, companyId });
    const latestReqs = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : returnRequests;
    const nextReqs = withoutSecrets(filterBundleListForCompany(
      companyId,
      'returnRequests',
      latestReqs.map((r) => (String(r.id) === String(request.id) ? updatedRequest : r))
    ));
    returnRequestsRef.current = nextReqs;
    setReturnRequests(nextReqs);
    await saveBundle(companyId, 'returnRequests', nextReqs);
    return true;
  };

  const handleProductNameChanged = async ({ productId, previousName, newName, newSpec }) => {
    const companyId = currentUser?.companyId;
    if (!companyId || !previousName || !newName || previousName === newName) return;

    const latestOrders = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : (salesOrders || []);
    const latestTransferReqs = Array.isArray(stockTransferRequestsRef.current) ? stockTransferRequestsRef.current : (stockTransferRequests || []);
    const latestReturnReqs = Array.isArray(returnRequestsRef.current) ? returnRequestsRef.current : (returnRequests || []);

    const found = findUnissuedDocumentsUsingProduct({
      companyId,
      productId,
      previousName,
      salesOrders: latestOrders,
      stockTransferRequests: latestTransferReqs,
      returnRequests: latestReturnReqs
    });

    if (found.totalCount === 0) return;

    const parts = [];
    if (found.salesOrderIds.length > 0) parts.push(`미발행 주문서 ${found.salesOrderIds.length}건`);
    if (found.stockTransferRequestIds.length > 0) parts.push(`대기 상차/하차 요청서 ${found.stockTransferRequestIds.length}건`);
    if (found.returnRequestIds.length > 0) parts.push(`대기 반품 요청서 ${found.returnRequestIds.length}건`);

    const shouldRefresh = window.confirm(
      `품목명이 '${previousName}' → '${newName}'(으)로 변경되었습니다.\n\n` +
      `※ 이미 발행·완료된 전표/주문서/반품전표는 기존 스냅샷 품목명이 그대로 유지됩니다.\n\n` +
      `현재 미발행(임시·대기) 문서에 변경된 품목명을 반영할까요?\n- ${parts.join('\n- ')}\n\n` +
      `[확인]: 미발행 문서만 새 품목명으로 갱신\n[취소]: 미발행 문서도 기존 품목명 유지`
    );

    if (!shouldRefresh) return;

    const nowIso = new Date().toISOString();
    const saves = [];

    if (found.salesOrderIds.length > 0) {
      const res = refreshUnissuedDocumentsProductName({
        companyId, productId, previousName, newName, newSpec, docs: latestOrders, kind: 'salesOrder', nowIso
      });
      if (res.updatedCount > 0) {
        const safe = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', res.docs));
        salesOrdersRef.current = safe;
        setSalesOrders(safe);
        saves.push(saveBundle(companyId, 'salesOrders', safe));
      }
    }
    if (found.stockTransferRequestIds.length > 0) {
      const res = refreshUnissuedDocumentsProductName({
        companyId, productId, previousName, newName, newSpec, docs: latestTransferReqs, kind: 'stockTransferRequest', nowIso
      });
      if (res.updatedCount > 0) {
        const safe = withoutSecrets(filterBundleListForCompany(companyId, 'stockTransferRequests', res.docs));
        stockTransferRequestsRef.current = safe;
        setStockTransferRequests(safe);
        saves.push(saveBundle(companyId, 'stockTransferRequests', safe));
      }
    }
    if (found.returnRequestIds.length > 0) {
      const res = refreshUnissuedDocumentsProductName({
        companyId, productId, previousName, newName, newSpec, docs: latestReturnReqs, kind: 'returnRequest', nowIso
      });
      if (res.updatedCount > 0) {
        const safe = withoutSecrets(filterBundleListForCompany(companyId, 'returnRequests', res.docs));
        returnRequestsRef.current = safe;
        setReturnRequests(safe);
        saves.push(saveBundle(companyId, 'returnRequests', safe));
      }
    }

    if (saves.length > 0) {
      await Promise.all(saves);
      showToast(`미발행 문서 ${found.totalCount}건의 품목명을 '${newName}'(으)로 갱신했습니다.`, 'success');
    }
  };

  const onDeleteMoveStock = async (historyIdOrIds) => {
    const rawList = Array.isArray(historyIdOrIds) ? historyIdOrIds : [historyIdOrIds];
    const ids = rawList.map(item => (typeof item === 'object' && item !== null) ? String(item.id) : String(item)).filter(Boolean);
    if (ids.length === 0) return false;
    return enqueueStockOrderOp(async () => {
      const companyId = currentUser?.companyId;
      const prevInv = inventoryRef.current || {};
      const prevHistory = inventoryTransferHistoryRef.current || [];
      const prevOrders = salesOrdersRef.current || [];
      try {
        await ensureCompanyBundleScope(companyId, 'inventoryTransferHistory');
        const nextInv = { ...prevInv };
        const ordersToUpdate = {};
        const deletedRecords = [];

        for (const id of ids) {
          const record = prevHistory.find(h => String(h.id) === String(id));
          if (!record) continue;
          deletedRecords.push(record);

          const { from, to, item, qty, memo, date, salesOrderId } = record;

          // 1. 역방향 재고 복구 (immutable warehouse map copy)
          if (to === '매출출고') {
            nextInv[from] = { ...(nextInv[from] || {}), [item]: Number(nextInv[from]?.[item] || 0) + Number(qty) };
          } else if (from === '매입입고') {
            nextInv[to] = { ...(nextInv[to] || {}), [item]: Number(nextInv[to]?.[item] || 0) - Number(qty) };
          } else {
            nextInv[from] = { ...(nextInv[from] || {}), [item]: Number(nextInv[from]?.[item] || 0) + Number(qty) };
            nextInv[to] = { ...(nextInv[to] || {}), [item]: Number(nextInv[to]?.[item] || 0) - Number(qty) };
          }

          // 2. 주문서 상차 기록인 경우 주문서(salesOrders)의 loaded 상태를 false로 자동 취소(동기화)
          if (memo === '상차(자동이동)') {
            let targetOrder = null;
            if (salesOrderId) {
              targetOrder = prevOrders.find(o => String(o.id) === String(salesOrderId));
            }
            if (!targetOrder) {
              targetOrder = prevOrders.find(o =>
                o.date === date &&
                o.outWarehouse === from &&
                o.inWarehouse === to &&
                (o.items || []).some(i => i.name === item && Number(i.qty) === Number(qty) && i.loaded)
              );
            }

            if (targetOrder) {
              const currentItems = ordersToUpdate[targetOrder.id] || targetOrder.items;
              ordersToUpdate[targetOrder.id] = currentItems.map(i => {
                if (i.name === item && Number(i.qty) === Number(qty) && i.loaded) {
                  return { ...i, loaded: false };
                }
                return i;
              });
            }
          }
        }

        const nextHistory = withoutSecrets(
          filterBundleListForCompany(companyId, 'inventoryTransferHistory', prevHistory.filter(h => !ids.includes(String(h.id))))
        );
        const orderUpdateIds = Object.keys(ordersToUpdate);
        const nextOrders = orderUpdateIds.length > 0
          ? withoutSecrets(
              filterBundleListForCompany(
                companyId,
                'salesOrders',
                prevOrders.map(o => ordersToUpdate[o.id] ? { ...o, items: ordersToUpdate[o.id], updatedAt: new Date().toISOString() } : o)
              )
            )
          : null;

        // 3. Optimistic UI + ref update
        inventoryRef.current = nextInv;
        inventoryTransferHistoryRef.current = nextHistory;
        setInventory(nextInv);
        setInventoryTransferHistory(nextHistory);
        if (nextOrders) {
          salesOrdersRef.current = nextOrders;
          setSalesOrders(nextOrders);
        }

        const persistTasks = [
          saveBundle(companyId, 'inventoryTransferHistory', nextHistory),
          syncSettingDocSafe(companyId, 'inventory', { value: nextInv })
        ];
        if (nextOrders) {
          persistTasks.push(saveBundle(companyId, 'salesOrders', nextOrders));
        }
        await Promise.all(persistTasks);

        // 4. 재고이동 삭제 이력 로그 기록 (비동기 non-blocking)
        for (const record of deletedRecords) {
          logOperation({
            category: '삭제',
            subCategory: '재고이동',
            type: '삭제',
            title: `재고이동 삭제 (${record.from || '출발'} ➔ ${record.to || '도착'})`,
            detail: `품목: ${record.item} (${record.qty}개${record.spec ? `, 규격: ${record.spec}` : ''}) | 이동일자: ${record.date || '-'} | ${record.memo || '재고이동'} 취소 및 재고 원상 복구`,
            user: currentUser?.name || '시스템',
            targetId: String(record.id)
          }).catch(console.warn);
        }
        return true;
      } catch (err) {
        inventoryRef.current = prevInv;
        inventoryTransferHistoryRef.current = prevHistory;
        salesOrdersRef.current = prevOrders;
        setInventory(prevInv);
        setInventoryTransferHistory(prevHistory);
        setSalesOrders(prevOrders);
        console.error('Error deleting move stock:', err);
        showToast?.('재고 이동 삭제 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
        return false;
      }
    });
  };

  const onUpdateInventoryTransfer = async (id, updatedEntry) => {
    return enqueueStockOrderOp(async () => {
      const companyId = currentUser?.companyId;
      const prevInv = inventoryRef.current || {};
      const prevHistory = inventoryTransferHistoryRef.current || [];
      try {
        await ensureCompanyBundleScope(companyId, 'inventoryTransferHistory');
        const oldRecord = prevHistory.find(h => String(h.id) === String(id));
        const cleanEntry = cleanForFirestore({ ...updatedEntry, updatedAt: new Date().toISOString() });
        const nextTransfers = withoutSecrets(
          filterBundleListForCompany(
            companyId,
            'inventoryTransferHistory',
            prevHistory.map(h => String(h.id) === String(id) ? { ...h, ...cleanEntry } : h)
          )
        );

        let nextInv = prevInv;
        // 창고 재고 수량 동기화 (기존 이동 복원 후 새 이동 적용)
        if (oldRecord) {
          nextInv = { ...prevInv };
          const oldFrom = oldRecord.from;
          const oldTo = oldRecord.to;
          const oldItem = oldRecord.item;
          const oldQty = Number(oldRecord.qty || 0);

          if (oldFrom && oldTo && oldItem && oldQty > 0) {
            nextInv[oldFrom] = { ...(nextInv[oldFrom] || {}), [oldItem]: Number(nextInv[oldFrom]?.[oldItem] || 0) + oldQty };
            nextInv[oldTo] = { ...(nextInv[oldTo] || {}), [oldItem]: Number(nextInv[oldTo]?.[oldItem] || 0) - oldQty };
          }

          const newFrom = cleanEntry.from || oldFrom;
          const newTo = cleanEntry.to || oldTo;
          const newItem = cleanEntry.item || oldItem;
          const newQty = Number(cleanEntry.qty !== undefined ? cleanEntry.qty : oldQty);

          if (newFrom && newTo && newItem && newQty > 0) {
            nextInv[newFrom] = { ...(nextInv[newFrom] || {}), [newItem]: Number(nextInv[newFrom]?.[newItem] || 0) - newQty };
            nextInv[newTo] = { ...(nextInv[newTo] || {}), [newItem]: Number(nextInv[newTo]?.[newItem] || 0) + newQty };
          }
        }

        // Optimistic UI + ref update
        inventoryTransferHistoryRef.current = nextTransfers;
        setInventoryTransferHistory(nextTransfers);
        if (oldRecord) {
          inventoryRef.current = nextInv;
          setInventory(nextInv);
        }

        const persistTasks = [saveBundle(companyId, 'inventoryTransferHistory', nextTransfers)];
        if (oldRecord) {
          persistTasks.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInv }));
        }
        await Promise.all(persistTasks);
        return true;
      } catch (err) {
        inventoryRef.current = prevInv;
        inventoryTransferHistoryRef.current = prevHistory;
        setInventory(prevInv);
        setInventoryTransferHistory(prevHistory);
        console.error('Error updating inventory transfer history:', err);
        showToast?.('재고 이동 수정 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
        return false;
      }
    });
  };

  const onDeleteAllTransfers = async () => {
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'inventoryTransferHistory');
      const totalCount = inventoryTransferHistory.length;
      await saveBundle(companyId, 'inventoryTransferHistory', []);
      setInventoryTransferHistory([]);

      logOperation({
        category: '전체삭제',
        subCategory: '재고이동',
        type: '삭제',
        title: '재고이동 전체 삭제',
        detail: `총 ${totalCount}건의 재고 이동 이력이 일괄 삭제되었습니다. (재고 수량은 현 상태를 유지합니다)`,
        user: currentUser?.name || '시스템'
      }).catch(console.warn);
      return true;
    } catch (err) {
      console.error('Error deleting all transfers:', err);
      alert('재고 이동 전체 삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
      return false;
    }
  };

  const onRevertAutoMoveStock = async (from, to, productName, qty, relatedOrderId = null) => {
    return enqueueStockOrderOp(async () => {
      try {
        if (!from || !to || String(from).trim() === String(to).trim()) return false;
        const companyId = currentUser?.companyId;
        await ensureCompanyBundleScope(companyId, 'inventoryTransferHistory');
        const prevInv = inventoryRef.current || {};
        const prevHistory = inventoryTransferHistoryRef.current || [];

        const nextInv = {
          ...prevInv,
          [from]: { ...(prevInv[from] || {}), [productName]: Number(prevInv[from]?.[productName] || 0) + Number(qty) },
          [to]: { ...(prevInv[to] || {}), [productName]: Number(prevInv[to]?.[productName] || 0) - Number(qty) }
        };

        const match = prevHistory.find(h =>
          h &&
          (relatedOrderId ? String(h.salesOrderId) === String(relatedOrderId) : (h.from === from && h.to === to)) &&
          h.item === productName &&
          Number(h.qty) === Number(qty) &&
          h.memo === '상차(자동이동)'
        );

        let nextHistory = prevHistory;
        await syncSettingDocSafe(companyId, 'inventory', { value: nextInv });
        if (match) {
          nextHistory = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', prevHistory.filter(h => String(h.id) !== String(match.id))));
          await saveBundle(companyId, 'inventoryTransferHistory', nextHistory);
        }

        inventoryRef.current = nextInv;
        setInventory(nextInv);
        if (match) {
          inventoryTransferHistoryRef.current = nextHistory;
          setInventoryTransferHistory(nextHistory);
        }
        return true;
      } catch (err) {
        console.error('Error in onRevertAutoMoveStock:', err);
        alert('자동 이동 취소 중 오류가 발생했습니다: ' + (err?.message || ''));
        return false;
      }
    });
  };

  orderLoadingFlushFnRef.current = () => enqueueStockOrderOp(async () => {
    const dirty = { ...orderLoadingDirtyRef.current };
    if (!dirty.orders && !dirty.inventory && !dirty.history) {
      return { ok: true, inventory: inventoryRef.current };
    }
    orderLoadingDirtyRef.current = { orders: false, inventory: false, history: false, companyId: null };
    const pendingLogs = orderLoadingPendingLogsRef.current.splice(0, orderLoadingPendingLogsRef.current.length);
    const companyId = dirty.companyId || currentUserRef.current?.companyId;
    const epoch = orderLoadingEpochRef.current;
    const ordersSnap = salesOrdersRef.current || [];
    const invSnap = inventoryRef.current || {};
    const historySnap = inventoryTransferHistoryRef.current || [];
    const rollbackSnapshot = orderLoadingCommittedRef.current;

    orderLoadingFlushingRef.current = true;
    try {
      const scopeTasks = [];
      if (dirty.orders) scopeTasks.push(ensureCompanyBundleScope(companyId, 'salesOrders'));
      if (dirty.history) scopeTasks.push(ensureCompanyBundleScope(companyId, 'inventoryTransferHistory'));
      if (scopeTasks.length > 0) {
        await Promise.all(scopeTasks);
      }

      const batchRes = await saveOrderLoadingAtomicBatch(companyId, {
        ...(dirty.inventory ? { inventory: invSnap } : {}),
        ...(dirty.history ? { inventoryTransferHistory: historySnap } : {}),
        ...(dirty.orders ? { salesOrders: ordersSnap } : {})
      });

      if (!batchRes?.batched) {
        const tasks = [];
        if (dirty.inventory) tasks.push(syncSettingDocSafe(companyId, 'inventory', { value: invSnap }));
        if (dirty.history) tasks.push(saveBundle(companyId, 'inventoryTransferHistory', historySnap));
        if (dirty.orders) tasks.push(saveBundle(companyId, 'salesOrders', ordersSnap));
        if (tasks.length > 0) {
          await Promise.all(tasks);
        }
      }

      if (orderLoadingEpochRef.current === epoch) {
        orderLoadingCommittedRef.current = null;
      }
      for (const entry of pendingLogs) {
        logOperation(entry).catch(console.warn);
      }
      return { ok: true, inventory: invSnap };
    } catch (err) {
      console.error('Error in onToggleOrderItemsLoad flush:', err);
      if (rollbackSnapshot && orderLoadingEpochRef.current === epoch) {
        salesOrdersRef.current = rollbackSnapshot.salesOrders;
        inventoryRef.current = rollbackSnapshot.inventory;
        inventoryTransferHistoryRef.current = rollbackSnapshot.inventoryTransferHistory;
        setSalesOrders(rollbackSnapshot.salesOrders);
        setInventory(rollbackSnapshot.inventory);
        setInventoryTransferHistory(rollbackSnapshot.inventoryTransferHistory);
        orderLoadingCommittedRef.current = null;
      }
      alert('상차 상태 및 재고 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
      return { ok: false, error: err };
    } finally {
      orderLoadingFlushingRef.current = false;
    }
  });

  const orderLoadingControllerRef = useRef(null);
  if (!orderLoadingControllerRef.current) {
    orderLoadingControllerRef.current = createCoalescedFlushController({
      debounceMs: 150,
      maxWaitMs: 500,
      onFlush: () => orderLoadingFlushFnRef.current?.()
    });
  }

  const flushOrderLoadingSync = useCallback(() => {
    const dirty = orderLoadingDirtyRef.current;
    if (!dirty.orders && !dirty.inventory && !dirty.history && !orderLoadingControllerRef.current?.isPending()) {
      return Promise.resolve({ ok: true });
    }
    return orderLoadingControllerRef.current?.flushNow() || Promise.resolve({ ok: true });
  }, []);

  useEffect(() => {
    const handleFlushIfDirty = () => {
      const dirty = orderLoadingDirtyRef.current;
      if (dirty.orders || dirty.inventory || dirty.history) {
        orderLoadingControllerRef.current?.flushNow();
      }
    };
    const handleVisibilityHide = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        handleFlushIfDirty();
      }
    };
    window.addEventListener('beforeunload', handleFlushIfDirty);
    window.addEventListener('pagehide', handleFlushIfDirty);
    document.addEventListener('visibilitychange', handleVisibilityHide);
    return () => {
      window.removeEventListener('beforeunload', handleFlushIfDirty);
      window.removeEventListener('pagehide', handleFlushIfDirty);
      document.removeEventListener('visibilitychange', handleVisibilityHide);
    };
  }, []);

  const isOrderEditLocked = (ord) => isSalesOrderInvoicedOrCompleted(ord, salesInvoicesRef.current || salesInvoices || []);
  const onToggleOrderItemsLoad = (changes = []) => {
    const companyId = currentUser?.companyId;
    const latestOrders = salesOrdersRef.current || [];
    const latestInv = inventoryRef.current || {};
    const latestHistory = inventoryTransferHistoryRef.current || [];
    const unlockedChanges = (Array.isArray(changes) ? changes : []).filter((ch) => {
      const targetOrder = latestOrders.find((o) => o && String(o.id) === String(ch?.orderId));
      return !targetOrder || !isOrderEditLocked(targetOrder);
    });

    const result = applyOrderLoadingChanges({
      salesOrders: latestOrders,
      inventory: latestInv,
      inventoryTransferHistory: latestHistory,
      changes: unlockedChanges,
      products,
      warehouses,
      companyId,
      operator: currentUser?.name || '시스템'
    });

    if (!result.changedOrders && !result.changedInventory && !result.changedHistory) {
      return Promise.resolve({ ok: true, appliedChanges: [], inventory: latestInv });
    }

    if (!orderLoadingCommittedRef.current || orderLoadingCommittedRef.current.companyId !== companyId) {
      orderLoadingCommittedRef.current = {
        companyId,
        salesOrders: latestOrders,
        inventory: latestInv,
        inventoryTransferHistory: latestHistory
      };
    }

    const safeOrders = result.changedOrders
      ? withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', result.salesOrders))
      : latestOrders;
    const safeHistory = result.changedHistory
      ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', result.inventoryTransferHistory))
      : latestHistory;
    const nextInv = result.changedInventory ? result.inventory : latestInv;

    orderLoadingDirtyRef.current.companyId = companyId;
    if (result.changedOrders) {
      salesOrdersRef.current = safeOrders;
      setSalesOrders(safeOrders);
      orderLoadingDirtyRef.current.orders = true;
    }
    if (result.changedInventory) {
      inventoryRef.current = nextInv;
      setInventory(nextInv);
      orderLoadingDirtyRef.current.inventory = true;
    }
    if (result.changedHistory) {
      inventoryTransferHistoryRef.current = safeHistory;
      setInventoryTransferHistory(safeHistory);
      orderLoadingDirtyRef.current.history = true;
    }
    if (result.logEntries.length > 0) {
      orderLoadingPendingLogsRef.current.push(...result.logEntries);
    }
    orderLoadingEpochRef.current += 1;

    return orderLoadingControllerRef.current.schedule().then((flushRes) => ({
      ok: flushRes?.ok !== false,
      appliedChanges: result.appliedChanges,
      inventory: nextInv,
      error: flushRes?.error
    }));
  };

  const deleteSalesInvoiceInternal = async (id) => {
    const currentSalesInvoices = Array.isArray(salesInvoicesRef.current) ? salesInvoicesRef.current : (salesInvoices || []);
    const targetInv = currentSalesInvoices.find(si =>
      si && (
        String(si.id) === String(id) ||
        String(si._docId || '') === String(id) ||
        String(si.docId || '') === String(id)
      )
    );
    if (!checkWritePermission(targetInv?.creator)) {
      alert('수정/삭제 권한이 없습니다 (본인이 작성한 전표만 삭제 가능).');
      return false;
    }
    const prevSalesInvoices = currentSalesInvoices;
    const prevTransfers = Array.isArray(inventoryTransferHistoryRef.current) ? inventoryTransferHistoryRef.current : (inventoryTransferHistory || []);
    const prevInventory = inventoryRef.current || inventory;
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'salesInvoices');
      const nextInv = { ...prevInventory };
      const deletedTransferIds = new Set();
      const revertedMovements = [];
      let directStockReverted = false;

      // 1. 매출전표와 연관된 재고이동 및 매출출고 이력 수집
      const matchedTransfers = prevTransfers.filter(h => {
        if (String(h.salesInvoiceId) === String(id) || (targetInv && String(h.salesInvoiceId) === String(targetInv.id))) return true;
        if (targetInv && (targetInv.salesOrderId || targetInv.orderId)) {
          const orderId = String(targetInv.salesOrderId || targetInv.orderId);
          if (String(h.salesOrderId) === orderId || String(h.orderId) === orderId) return true;
        }
        if (targetInv && h.date === targetInv.date) {
          if (h.memo === `[매출] ${targetInv.partner}` || h.memo === `[매출] ${targetInv.partner || ''}`) return true;
          if (h.to === targetInv.warehouse && h.memo === '상차(자동이동)' && (targetInv.items || []).some(i => i.name === h.item)) return true;
        }
        return false;
      });

      // 2. 이동 이력 기반 재고 역복구
      for (const match of matchedTransfers) {
        const { from, to, item, qty } = match;
        const numQty = Number(qty) || 0;
        if (from && to && item && numQty > 0) {
          if (!nextInv[from]) nextInv[from] = { ...(prevInventory[from] || {}) };
          if (!nextInv[to]) nextInv[to] = { ...(prevInventory[to] || {}) };

          if (to === '매출출고') {
            nextInv[from][item] = (nextInv[from][item] || 0) + numQty;
          } else if (from === '매입입고') {
            nextInv[to][item] = (nextInv[to][item] || 0) - numQty;
          } else {
            nextInv[from][item] = (nextInv[from][item] || 0) + numQty;
            nextInv[to][item] = (nextInv[to][item] || 0) - numQty;
          }
          revertedMovements.push({ from, to, item, qty: numQty });
        }
        deletedTransferIds.add(String(match.id));
      }

      // 3. 만약 이동 이력이 없었던 품목이 전표에 있다면, 기본 출고창고 재고에 환원 복구
      if (targetInv && Array.isArray(targetInv.items)) {
        const userWarehouse = getStaffWarehouse(currentUser?.name, staffList, warehouses, currentUser);
        const targetWH = targetInv.warehouse || userWarehouse || warehouses[0]?.name || '창고';
        for (const item of targetInv.items) {
          const itemQty = Number(item.qty) || 0;
          const wasReverted = revertedMovements.some(m => m.item === item.name && m.to === '매출출고');
          if (!wasReverted && itemQty > 0) {
            if (!nextInv[targetWH]) nextInv[targetWH] = { ...(prevInventory[targetWH] || {}) };
            nextInv[targetWH][item.name] = (nextInv[targetWH][item.name] || 0) + itemQty;
            directStockReverted = true;
          }
        }
      }

      const idStr = String(id);
      const docId2 = targetInv?._docId ? String(targetInv._docId) : null;
      const docId3 = targetInv?.docId ? String(targetInv.docId) : null;

      const nextSalesInvoices = withoutSecrets(filterBundleListForCompany(
        companyId,
        'salesInvoices',
        currentSalesInvoices.filter(si => {
          if (!si) return false;
          if (String(si.id) === idStr) return false;
          if (docId2 && (String(si._docId || '') === docId2 || String(si.id) === docId2)) return false;
          if (docId3 && (String(si.docId || '') === docId3 || String(si.id) === docId3)) return false;
          if (targetInv && String(si.id) === String(targetInv.id)) return false;
          return true;
        })
      ));
      const transfersChanged = deletedTransferIds.size > 0;
      const inventoryChanged = revertedMovements.length > 0 || directStockReverted;
      const nextTransfers = transfersChanged
        ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', prevTransfers.filter(h => !deletedTransferIds.has(String(h.id)))))
        : prevTransfers;

      // 즉시 화면/메모리 상태 반영 (0ms 낙관적 업데이트 · 서버 실패 시 롤백)
      salesInvoicesRef.current = nextSalesInvoices;
      setSalesInvoices(nextSalesInvoices);
      if (transfersChanged) {
        inventoryTransferHistoryRef.current = nextTransfers;
        setInventoryTransferHistory(nextTransfers);
      }
      if (inventoryChanged) {
        inventoryRef.current = nextInv;
        setInventory(nextInv);
      }

      const persistJobs = [
        saveBundle(companyId, 'salesInvoices', nextSalesInvoices)
      ];
      if (transfersChanged) {
        persistJobs.push(saveBundle(companyId, 'inventoryTransferHistory', nextTransfers).catch(console.warn));
      }
      if (inventoryChanged) {
        persistJobs.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInv }));
      }
      await Promise.all(persistJobs);

      try {
        localStorage.removeItem(`salesInvoices_${companyId}`);
        localStorage.removeItem(`bundle_salesInvoices_${companyId}`);
      } catch (e) {}

      if (transfersChanged) {
        try {
          const prefix = `_${companyId}`;
          const curTransferCache = JSON.parse(localStorage.getItem(`inventoryTransferHistory${prefix}`)) || [];
          const updatedTransferCache = curTransferCache.filter(h => !deletedTransferIds.has(String(h.id)));
          localStorage.setItem(`inventoryTransferHistory_${companyId}`, JSON.stringify(updatedTransferCache));
          localStorage.setItem(`bundle_inventoryTransferHistory_${companyId}`, JSON.stringify(updatedTransferCache));
        } catch (e) {}
      }

      logOperation({
        category: '삭제',
        subCategory: '매출전표',
        type: '삭제',
        title: `매출전표 삭제 (${targetInv?.partner || '미지정'})`,
        detail: `출고 재고 원상 복구 및 관련 창고이동/출고 내역 삭제 (전표일자: ${targetInv?.date || '-'}, 품목수: ${targetInv?.items?.length || 0}건, 이동삭제: ${deletedTransferIds.size}건, 합계: ${(targetInv?.totalAmount || 0).toLocaleString()}원)`,
        user: currentUser?.name || '시스템',
        targetId: String(id)
      }).catch(console.warn);

      showToast('매출전표가 삭제되었습니다.', 'info');
      return true;
    } catch (err) {
      salesInvoicesRef.current = prevSalesInvoices;
      setSalesInvoices(prevSalesInvoices);
      inventoryTransferHistoryRef.current = prevTransfers;
      setInventoryTransferHistory(prevTransfers);
      inventoryRef.current = prevInventory;
      setInventory(prevInventory);
      console.error(err);
      showToast('매출전표 삭제 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
      return false;
    }
  };

    const handleDeleteSalesInvoice = async (id) => enqueueInvoiceWrite(async () => deleteSalesInvoiceInternal(id));

  const handleDeleteQuotation = async (id) => {
    const targetQ = quotations.find(q => String(q.id) === String(id));
    if (!targetQ) return false;
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'quotations');
      const nextQuotations = withoutSecrets(filterBundleListForCompany(companyId, 'quotations', quotations.filter(q => String(q.id) !== String(id))));
      await saveBundle(companyId, 'quotations', nextQuotations);
      setQuotations(nextQuotations);

      logOperation({
        category: '삭제',
        subCategory: '견적서',
        type: '삭제',
        title: `견적서 삭제 (${targetQ?.partner || '미지정'})`,
        detail: `견적일자: ${targetQ?.date || '-'}, 금액: ${(targetQ?.totalPrice || targetQ?.totalAmount || 0).toLocaleString()}원`,
        targetId: String(id),
        user: currentUser?.name || '시스템'
      }).catch(console.warn);

      if (editingQuotation && String(editingQuotation.id) === String(id)) {
        setIsQuotationOpen(false);
        setEditingQuotation(null);
      }
      return true;
    } catch (err) {
      console.error('Error deleting quotation:', err);
      alert('견적서 삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
      return false;
    }
  };

  const handleDeleteSalesOrder = async (id) => {
    const currentSalesOrders = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : (salesOrders || []);
    const targetOrder = currentSalesOrders.find(so => String(so.id) === String(id));
    if (!checkWritePermission(targetOrder?.creator)) {
      alert('수정/삭제 권한이 없습니다 (본인이 작성한 수주서만 삭제 가능).');
      return false;
    }
    const prevSalesOrders = currentSalesOrders;
    const prevTransfers = Array.isArray(inventoryTransferHistoryRef.current) ? inventoryTransferHistoryRef.current : (inventoryTransferHistory || []);
    const prevInventory = inventoryRef.current || inventory;
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'salesOrders');
      const nextInv = { ...prevInventory };
      const deletedIds = new Set();
      const revertedMovements = [];
      const currentSalesInvoicesForDelete = Array.isArray(salesInvoicesRef.current) ? salesInvoicesRef.current : (salesInvoices || []);
      const isInvoicedOrder = Boolean(
        targetOrder && (
          targetOrder.salesInvoiceId ||
          currentSalesInvoicesForDelete.some(inv => inv && (String(inv.salesOrderId) === String(id) || String(inv.orderId) === String(id)))
        )
      );
      const isInvoiceOwnedTransfer = (h) => Boolean(h && (h.salesInvoiceId || h.to === '매출출고' || (typeof h.to === 'string' && h.to.includes('매출'))));

      if (!isInvoicedOrder) {
        // 1. 주문서 ID(salesOrderId / orderId)에 매핑된 비전표 이동 내역만 탐색 (매출전표 소유 내역은 절대 건드리지 않음)
        const idMatches = prevTransfers.filter(h =>
          !isInvoiceOwnedTransfer(h) &&
          (String(h.salesOrderId) === String(id) || String(h.orderId) === String(id))
        );

        for (const match of idMatches) {
          const { from, to, item, qty } = match;
          const numQty = Number(qty) || 0;
          if (from && to && item && numQty > 0) {
            if (!nextInv[from]) nextInv[from] = { ...(prevInventory[from] || {}) };
            if (!nextInv[to]) nextInv[to] = { ...(prevInventory[to] || {}) };
            
            if (to === '매출출고') {
              nextInv[from][item] = (nextInv[from][item] || 0) + numQty;
            } else if (from === '매입입고') {
              nextInv[to][item] = (nextInv[to][item] || 0) - numQty;
            } else {
              nextInv[from][item] = (nextInv[from][item] || 0) + numQty;
              nextInv[to][item] = (nextInv[to][item] || 0) - numQty;
            }

            revertedMovements.push({ from, to, item, qty: numQty });
          }
          deletedIds.add(String(match.id));
        }

        // 2. targetOrder의 품목 목록(items 또는 itemsText 파싱) 기반 상차/창고이동 내역 역복구 및 삭제
        if (targetOrder) {
          const orderFromWH = targetOrder.outWarehouse || '본사창고';
          const orderToWH = targetOrder.inWarehouse || (warehouses.find(w => w.isVehicle)?.name || '차량');
          
          let orderItems = [];
          if (Array.isArray(targetOrder.items) && targetOrder.items.length > 0) {
            orderItems = targetOrder.items;
          } else if (typeof targetOrder.itemsText === 'string' && targetOrder.itemsText.trim()) {
            const tokens = targetOrder.itemsText.trim().split(/\s+/);
            orderItems = tokens.map(token => {
              const match = token.match(/^([^\d]+)(\d+)?$/);
              if (match) {
                const namePart = match[1].trim();
                const qtyPart = parseInt(match[2] || '1', 10);
                const found = products.find(p => p.name === namePart || p.abbreviation === namePart);
                return {
                  name: found ? found.name : namePart,
                  qty: qtyPart,
                  loaded: true
                };
              }
              return null;
            }).filter(Boolean);
          }

          for (const item of orderItems) {
            const itemFromWH = item.outWarehouse || orderFromWH;
            const itemToWH = item.inWarehouse || orderToWH;
            const itemQty = Number(item.qty) || 0;

            const matchedCount = revertedMovements.filter(m => m.item === item.name && m.from === itemFromWH && m.to === itemToWH).length;
            
            if (itemQty > 0 && (item.loaded || matchedCount === 0)) {
              const unlinkedMatches = [...prevTransfers]
                .filter(h =>
                  !isInvoiceOwnedTransfer(h) &&
                  !deletedIds.has(String(h.id)) &&
                  h.date === targetOrder.date &&
                  h.item === item.name &&
                  (
                    (h.from === itemFromWH && h.to === itemToWH) ||
                    (h.memo === '상차(자동이동)' || (typeof h.memo === 'string' && (h.memo.includes('상차') || h.memo.includes(String(id)) || (targetOrder.partner && h.memo.includes(targetOrder.partner)))))
                  )
                );

              for (const unlinkedMatch of unlinkedMatches) {
                const uQty = Number(unlinkedMatch.qty) || 0;
                const uFrom = unlinkedMatch.from;
                const uTo = unlinkedMatch.to;

                if (uFrom && uTo && item.name && uQty > 0) {
                  if (!nextInv[uFrom]) nextInv[uFrom] = { ...(prevInventory[uFrom] || {}) };
                  if (!nextInv[uTo]) nextInv[uTo] = { ...(prevInventory[uTo] || {}) };
                  if (uTo === '매출출고') {
                    nextInv[uFrom][item.name] = (nextInv[uFrom][item.name] || 0) + uQty;
                  } else if (uFrom === '매입입고') {
                    nextInv[uTo][item.name] = (nextInv[uTo][item.name] || 0) - uQty;
                  } else {
                    nextInv[uFrom][item.name] = (nextInv[uFrom][item.name] || 0) + uQty;
                    nextInv[uTo][item.name] = (nextInv[uTo][item.name] || 0) - uQty;
                  }
                  revertedMovements.push({ from: uFrom, to: uTo, item: item.name, qty: uQty });
                }

                deletedIds.add(String(unlinkedMatch.id));
              }
            }
          }
        }
      }

      const transfersChanged = deletedIds.size > 0;
      const inventoryChanged = revertedMovements.length > 0;

      const nextSalesOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', currentSalesOrders.filter(so => String(so.id) !== String(id))));
      const nextTransfers = transfersChanged
        ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', prevTransfers.filter(h => !deletedIds.has(String(h.id)))))
        : prevTransfers;

      // 즉시 UI 반영 (0ms 낙관적 업데이트 · 실패 시 롤백)
      salesOrdersRef.current = nextSalesOrders;
      setSalesOrders(nextSalesOrders);
      if (transfersChanged) {
        inventoryTransferHistoryRef.current = nextTransfers;
        setInventoryTransferHistory(nextTransfers);
      }
      if (inventoryChanged) {
        inventoryRef.current = nextInv;
        setInventory(nextInv);
      }

      const persistJobs = [
        saveBundle(companyId, 'salesOrders', nextSalesOrders)
      ];
      if (transfersChanged) {
        persistJobs.push(saveBundle(companyId, 'inventoryTransferHistory', nextTransfers).catch(console.warn));
      }
      if (inventoryChanged) {
        persistJobs.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInv }));
      }
      await Promise.all(persistJobs);

      try {
        const curCache = JSON.parse(localStorage.getItem(`salesOrders_${companyId}`)) || [];
        const updatedCache = curCache.filter(so => String(so.id) !== String(id));
        localStorage.setItem(`salesOrders_${companyId}`, JSON.stringify(updatedCache));
        localStorage.setItem(`bundle_salesOrders_${companyId}`, JSON.stringify(updatedCache));
      } catch (e) {}

      if (transfersChanged) {
        try {
          const curTransferCache = JSON.parse(localStorage.getItem(`inventoryTransferHistory_${companyId}`)) || [];
          const updatedTransferCache = curTransferCache.filter(h => !deletedIds.has(String(h.id)));
          localStorage.setItem(`inventoryTransferHistory_${companyId}`, JSON.stringify(updatedTransferCache));
          localStorage.setItem(`bundle_inventoryTransferHistory_${companyId}`, JSON.stringify(updatedTransferCache));
        } catch (e) {}
      }

      // 6. 감사 로그 기록 (비차단)
      const orderItemsSummary = (targetOrder?.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-';
      const revertSummary = revertedMovements.length > 0 
        ? ` (상차 재고 복구 및 이동내역 ${revertedMovements.length}건 삭제: ${revertedMovements.map(m => `${m.item} ${m.qty}개 [${m.to} ➔ ${m.from}]`).join(', ')})`
        : '';

      logOperation({
        category: '삭제',
        subCategory: '수주',
        type: '삭제',
        title: `수주서 삭제 (${targetOrder?.partner || '미지정'})`,
        detail: isInvoicedOrder
          ? `수주일자: ${targetOrder?.date || '-'} | 품목: ${orderItemsSummary} | 합계: ${(targetOrder?.totalPrice || targetOrder?.totalAmount || 0).toLocaleString()}원 | 매출전표 발행 완료 건 — 전표 및 재고 내역 유지`
          : `수주일자: ${targetOrder?.date || '-'} | 품목: ${orderItemsSummary} | 합계: ${(targetOrder?.totalPrice || targetOrder?.totalAmount || 0).toLocaleString()}원 | 상차 재고 원상 복구 및 창고이동 내역 삭제 완료${revertSummary}`,
        user: currentUser?.name || '시스템',
        targetId: String(id)
      }).catch(console.warn);

      showToast(
        isInvoicedOrder
          ? '수주서가 삭제되었습니다. (발행된 매출전표는 그대로 유지됩니다)'
          : '수주서가 삭제되었습니다.',
        'info'
      );
      return true;
    } catch (err) {
      salesOrdersRef.current = prevSalesOrders;
      setSalesOrders(prevSalesOrders);
      inventoryTransferHistoryRef.current = prevTransfers;
      setInventoryTransferHistory(prevTransfers);
      inventoryRef.current = prevInventory;
      setInventory(prevInventory);
      console.error('Error deleting sales order:', err);
      showToast('수주서 삭제 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
      return false;
    }
  };

  const handleDeletePurchaseInvoice = async (id) => enqueueInvoiceWrite(async () => {
    const currentPurchaseInvoices = Array.isArray(purchaseInvoicesRef.current) ? purchaseInvoicesRef.current : (purchaseInvoices || []);
    const targetInv = currentPurchaseInvoices.find(pi =>
      pi && (
        String(pi.id) === String(id) ||
        String(pi._docId || '') === String(id) ||
        String(pi.docId || '') === String(id)
      )
    );
    if (!checkWritePermission(targetInv?.creator)) {
      alert('수정/삭제 권한이 없습니다 (본인이 작성한 매입전표만 삭제 가능).');
      return false;
    }
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'purchaseInvoices');
      const nextInv = { ...inventory };
      const deletedTransferIds = new Set();

      if (targetInv) {
        const targetWH = targetInv.warehouse;

        // 전표 ID에 매칭되는 모든 재고이동 이력 수집 (purchaseInvoiceId 매칭 우선)
        const idMatches = inventoryTransferHistory.filter(h => String(h.purchaseInvoiceId) === String(id));
        for (const match of idMatches) {
          deletedTransferIds.add(String(match.id));
        }

        if (nextInv[targetWH]) {
          const whInv = { ...nextInv[targetWH] };

          for (const item of (targetInv.items || [])) {
            whInv[item.name] = (whInv[item.name] || 0) - Number(item.qty);

            const hasAlreadyDeleted = idMatches.some(m => String(m.item) === String(item.name) && String(m.from) === '매입입고');
            if (!hasAlreadyDeleted) {
              const match = [...inventoryTransferHistory]
                .reverse()
                .find(h => 
                  h.date === targetInv.date &&
                  h.from === '매입입고' &&
                  h.to === targetWH &&
                  h.item === item.name &&
                  h.memo === `[매입] ${targetInv.partner}`
                );

              if (match) {
                deletedTransferIds.add(String(match.id));
              }
            }
          }

          nextInv[targetWH] = whInv;
        }
      }

      const nextPurchaseInvoices = withoutSecrets(filterBundleListForCompany(
        companyId,
        'purchaseInvoices',
        currentPurchaseInvoices.filter(pi =>
          pi &&
          String(pi.id) !== String(id) &&
          String(pi._docId || '') !== String(id) &&
          String(pi.docId || '') !== String(id)
        )
      ));
      const nextTransfers = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', inventoryTransferHistory.filter(h => !deletedTransferIds.has(String(h.id)))));

      const prevPurchaseInvoices = currentPurchaseInvoices;
      const prevTransfers = Array.isArray(inventoryTransferHistoryRef.current) ? inventoryTransferHistoryRef.current : (inventoryTransferHistory || []);
      const prevInventory = inventoryRef.current || inventory;
      const transfersChanged = deletedTransferIds.size > 0;
      const inventoryChanged = Boolean(targetInv && Array.isArray(targetInv.items) && targetInv.items.some(it => Number(it.qty) > 0));

      // 즉시 화면/메모리 반영 (0ms 낙관적 업데이트 · 서버 실패 시 롤백)
      purchaseInvoicesRef.current = nextPurchaseInvoices;
      setPurchaseInvoices(nextPurchaseInvoices);
      if (transfersChanged) {
        inventoryTransferHistoryRef.current = nextTransfers;
        setInventoryTransferHistory(nextTransfers);
      }
      if (inventoryChanged) {
        inventoryRef.current = nextInv;
        setInventory(nextInv);
      }

      try {
        const persistJobs = [
          saveBundle(companyId, 'purchaseInvoices', nextPurchaseInvoices)
        ];
        if (transfersChanged) {
          persistJobs.push(saveBundle(companyId, 'inventoryTransferHistory', nextTransfers).catch(console.warn));
        }
        if (inventoryChanged) {
          persistJobs.push(syncSettingDocSafe(companyId, 'inventory', { value: nextInv }));
        }
        await Promise.all(persistJobs);
      } catch (persistErr) {
        purchaseInvoicesRef.current = prevPurchaseInvoices;
        setPurchaseInvoices(prevPurchaseInvoices);
        inventoryTransferHistoryRef.current = prevTransfers;
        setInventoryTransferHistory(prevTransfers);
        inventoryRef.current = prevInventory;
        setInventory(prevInventory);
        throw persistErr;
      }

      logOperation({
        category: '삭제',
        subCategory: '매입전표',
        type: '삭제',
        title: `매입전표 삭제 (${targetInv?.partner || '미지정'})`,
        detail: `입고 재고 원상 복구 및 전표 삭제 (전표일자: ${targetInv?.date || '-'}, 품목: ${(targetInv?.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-'}, 합계: ${(targetInv?.totalAmount || 0).toLocaleString()}원)`,
        user: currentUser?.name || '시스템',
        targetId: String(id)
      }).catch(console.warn);

      showToast('매입전표가 삭제되었습니다.', 'info');
      return true;
    } catch (err) {
      console.error('Error deleting purchase invoice:', err);
      showToast('매입전표 삭제 중 오류가 발생했습니다: ' + (err?.message || ''), 'error');
      return false;
    }
  });

  const purchaseBundleSyncTimerRef = React.useRef(null);
  const salesBundleSyncTimerRef = React.useRef(null);

  const handleSavePurchaseInvoice = async (invData, isSilent = false) => {
    const currentPurchaseInvoices = Array.isArray(purchaseInvoicesRef.current) ? purchaseInvoicesRef.current : (purchaseInvoices || []);
    if (invData.id) {
      const targetInv = currentPurchaseInvoices.find(pi => String(pi.id) === String(invData.id));
      if (!checkWritePermission(targetInv?.creator)) {
        alert('수정/삭제 권한이 없습니다 (본인이 작성한 매입전표만 수정 가능).');
        return null;
      }
    }
    try {
      const companyId = currentUser?.companyId;
      if (!canWriteBundle(companyId, 'purchaseInvoices')) {
        await ensureCompanyBundleScope(companyId, 'purchaseInvoices');
      }
      const prevPurchaseInvoices = currentPurchaseInvoices;
      const prevInventory = inventoryRef.current || inventory || {};
      const prevTransfers = Array.isArray(inventoryTransferHistoryRef.current) ? inventoryTransferHistoryRef.current : (inventoryTransferHistory || []);

      const id = invData.id || Date.now();
      const now = new Date();
      const nextInv = { ...prevInventory };

      const existingInv = editingPurchaseInvoice || currentPurchaseInvoices.find(pi => String(pi.id) === String(id));
      if (existingInv) {
        const oldWH = existingInv.warehouse;
        if (nextInv[oldWH]) {
          const whInv = { ...nextInv[oldWH] };
          (existingInv.items || []).forEach(item => { 
            whInv[item.name] = (whInv[item.name] || 0) - Number(item.qty); 
          });
          nextInv[oldWH] = whInv;
        }
      }

      const targetWH = invData.warehouse || (warehouses.find(w => w.isMain)?.name || warehouses[0]?.name || '창고');
      if (!nextInv[targetWH]) nextInv[targetWH] = {};
      const whInv = { ...nextInv[targetWH] };
      const processedTime = now.toLocaleTimeString('ko-KR', { hour12: false });
      
      const newHistoryEntries = [];
      for (const item of (invData.items || [])) {
        whInv[item.name] = (whInv[item.name] || 0) + Number(item.qty);
        const historyId = Date.now() + Math.random();
        const purchaseEntry = {
          id: historyId,
          date: invData.date,
          from: '매입입고',
          to: targetWH,
          item: item.name,
          spec: item.spec || '-',
          qty: Number(item.qty),
          processedAt: processedTime,
          operator: currentUser?.name || '시스템',
          memo: `[매입] ${invData.partner}`,
          purchaseInvoiceId: String(id),
          companyId
        };
        newHistoryEntries.push(purchaseEntry);
      }
      nextInv[targetWH] = whInv;

      const normalizedPurchId = (typeof id === 'string' && !/^\d+$/.test(id.trim())) ? id.trim() : Number(id);
      const snapshottedPurchItems = attachProductSnapshotsToItems(
        invData.items || [],
        products,
        { existingItems: existingInv?.items || null, nowIso: now.toISOString() }
      );
      const finalData = cleanForFirestore({ 
        ...invData, 
        items: snapshottedPurchItems,
        id: normalizedPurchId, 
        companyId, 
        updatedAt: now.toISOString(), 
        createdAt: invData.createdAt || now.toISOString(),
        creator: invData.creator || currentUser?.name || '시스템'
      });

      const isEditPurch = Boolean(invData.id && currentPurchaseInvoices.some(pi => String(pi.id) === String(invData.id)));
      const nextPurchaseInvoices = withoutSecrets(filterBundleListForCompany(companyId, 'purchaseInvoices', (() => {
        const idx = currentPurchaseInvoices.findIndex(pi => String(pi.id) === String(id));
        if (idx >= 0) { const next = [...currentPurchaseInvoices]; next[idx] = finalData; return next; }
        return [...currentPurchaseInvoices, finalData];
      })()));
      const nextTransfers = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', [...prevTransfers.filter(h => String(h.purchaseInvoiceId) !== String(id)), ...newHistoryEntries]));

      // ─── 0ms 낙관적 UI 즉시 반영 ───
      purchaseInvoicesRef.current = nextPurchaseInvoices;
      inventoryRef.current = nextInv;
      inventoryTransferHistoryRef.current = nextTransfers;
      setInventory(nextInv);
      setPurchaseInvoices(nextPurchaseInvoices);
      setInventoryTransferHistory(nextTransfers);

      if (isSilent) {
        setEditingPurchaseInvoice(finalData);
      } else {
        setIsPurchaseInvoiceOpen(false);
        setEditingPurchaseInvoice(null);
        showToast('매입전표가 발행되었습니다.', 'success');
      }

      // ─── 백그라운드 직렬 원자 저장 (실패 시 자동 롤백) ───
      pendingInvoiceWritesRef.current += 1;
      void enqueueInvoiceWrite(async () => {
        try {
          await saveInvoiceBundlesOptimized(companyId, {
            inventory: nextInv,
            bundles: [
              { colName: 'purchaseInvoices', list: nextPurchaseInvoices, dirtyIds: [normalizedPurchId] },
              { colName: 'inventoryTransferHistory', list: nextTransfers, optional: true }
            ],
            onInventoryFallback: (invVal) => syncSettingDocSafe(companyId, 'inventory', { value: invVal })
          });
        } catch (err) {
          console.error('매입전표 백그라운드 저장 오류:', err);
          purchaseInvoicesRef.current = prevPurchaseInvoices;
          inventoryRef.current = prevInventory;
          inventoryTransferHistoryRef.current = prevTransfers;
          setPurchaseInvoices(prevPurchaseInvoices);
          setInventory(prevInventory);
          setInventoryTransferHistory(prevTransfers);
          if (!isSilent) {
            alert('매입전표 서버 저장 중 오류가 발생하여 이전 상태로 복원되었습니다: ' + (err?.message || err));
          }
        } finally {
          pendingInvoiceWritesRef.current = Math.max(0, pendingInvoiceWritesRef.current - 1);
        }
      });

      if (!isSilent) {
        logOperation({
          category: isEditPurch ? '변경' : '전표등록',
          subCategory: '매입전표',
          type: isEditPurch ? '수정' : '등록',
          title: `매입전표 ${isEditPurch ? '수정' : '등록'} (${finalData.partner || '미지정'})`,
          detail: `전표일자: ${finalData.date} | 입고창고: ${finalData.warehouse} | 품목: ${(finalData.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-'} | 합계: ${(finalData.totalAmount || 0).toLocaleString()}원`,
          user: currentUser?.name || finalData.creator || '시스템',
          targetId: String(id)
        }).catch(console.warn);
      }

      return finalData;
    } catch (err) { 
      console.error('매입전표 저장 중 오류 발생:', err);
      if (!isSilent) {
        alert('매입전표 저장 중 오류가 발생했습니다: ' + (err?.message || err));
      }
      return null;
    }
  };

    const handleSaveSalesInvoice = async (invData, isSilent = false) => {
    if (!invData) return null;
    const currentSalesInvoices = Array.isArray(salesInvoicesRef.current) ? salesInvoicesRef.current : (salesInvoices || []);
    const isEdit = Boolean(invData.id && currentSalesInvoices.some(si => String(si.id) === String(invData.id)));
    if (isEdit) {
      const targetInv = currentSalesInvoices.find(si => String(si.id) === String(invData.id));
      if (targetInv && !checkWritePermission(targetInv?.creator)) {
        alert('수정/삭제 권한이 없습니다 (본인이 작성한 매출전표만 수정 가능).');
        return null;
      }
    }

    const hasItems = Array.isArray(invData.items) && invData.items.length > 0;
    const hasReceived = (Number(invData.receivedAmount) || 0) > 0;
    const hasPaymentList = Array.isArray(invData.paymentList) && invData.paymentList.length > 0;
    const hasPayments = Boolean(invData.payments && (
      (Number(invData.payments.cash) || 0) > 0 ||
      (Number(invData.payments.account) || 0) > 0 ||
      (Number(invData.payments.card) || 0) > 0 ||
      (Number(invData.payments.bill) || 0) > 0
    ));

    // 품목도 없고 수금액도 0원이고 결제내역도 전혀 없는 빈 껍데기 전표는 저장하지 않고, 기존 전표면 자동 삭제 처리
    if (!hasItems && !hasReceived && !hasPaymentList && !hasPayments) {
      if (invData.id && currentSalesInvoices.some(si => String(si.id) === String(invData.id))) {
        await enqueueInvoiceWrite(() => deleteSalesInvoiceInternal(invData.id));
      }
      return null;
    }

    try {
      const companyId = currentUser?.companyId;
      if (!canWriteBundle(companyId, 'salesInvoices')) {
        await ensureCompanyBundleScope(companyId, 'salesInvoices');
      }
      const prevSalesInvoices = currentSalesInvoices;
      const prevSalesOrders = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : (salesOrders || []);
      const prevInventory = inventoryRef.current || inventory || {};
      const prevTransfers = Array.isArray(inventoryTransferHistoryRef.current) ? inventoryTransferHistoryRef.current : (inventoryTransferHistory || []);

      const id = invData.id || Date.now();
      const normalizedId = (typeof id === 'string' && !/^\d+$/.test(id.trim())) ? id.trim() : Number(id);
      const now = new Date();
      const nextInv = { ...prevInventory };
      
      const mainWH = warehouses.find(w => w.isMain)?.name || 
                     warehouses.find(w => w.name.includes('메인'))?.name || 
                     warehouses.find(w => w.name.includes('main'))?.name || 
                     warehouses[0]?.name || 
                     '메인창고';

      const isMainWHName = (whName) => {
        if (!whName) return false;
        if (whName === mainWH) return true;
        const found = warehouses.find(w => w.name === whName);
        if (found?.isMain) return true;
        if (whName === '본사창고' || whName === '메인창고' || whName === '기본창고') {
          if (!warehouses.some(w => w.isMain && w.name !== whName)) return true;
        }
        return false;
      };

      const deletedHistoryIds = new Set();
      const oldInv = isEdit ? (currentSalesInvoices.find(si => String(si.id) === String(id)) || (editingInvoice?.id === id ? editingInvoice : null)) : null;
      if (oldInv && Array.isArray(oldInv.items) && oldInv.items.length > 0) {
        const oldWH = oldInv.warehouse;
        const isOldMain = isMainWHName(oldWH);
        
        if (nextInv[oldWH]) {
          const whInv = { ...nextInv[oldWH] };
          
          for (const item of (oldInv.items || [])) {
            const itemQty = Number(item.qty) || 0;
            whInv[item.name] = (whInv[item.name] || 0) + itemQty;
            
            if (!isOldMain && oldWH !== mainWH && !oldInv.skipAutoTransfer) {
              const match = [...prevTransfers]
                .reverse()
                .find(h => 
                  !deletedHistoryIds.has(String(h.id)) &&
                  (!h.salesInvoiceId || String(h.salesInvoiceId) === String(id)) &&
                  !h.salesOrderId &&
                  !h.orderItemKey &&
                  h.date === oldInv.date &&
                  h.from === mainWH &&
                  h.to === oldWH &&
                  h.item === item.name &&
                  h.memo === '상차(자동이동)'
                );
                
              if (match) {
                deletedHistoryIds.add(String(match.id));
                if (!nextInv[mainWH]) nextInv[mainWH] = {};
                nextInv[mainWH][item.name] = (nextInv[mainWH][item.name] || 0) + (Number(match.qty) || 0);
                whInv[item.name] = (whInv[item.name] || 0) - (Number(match.qty) || 0);
              }
            }

            // 수정/재발행 시 유령 거래내역 중복 방지를 위한 기존 매출 출고 이력 정리
            const saleMatch = [...prevTransfers]
              .reverse()
              .find(h => 
                !deletedHistoryIds.has(String(h.id)) &&
                (!h.salesInvoiceId || String(h.salesInvoiceId) === String(id)) &&
                h.date === oldInv.date &&
                h.from === oldWH &&
                h.to === '매출출고' &&
                h.item === item.name &&
                h.memo === `[매출] ${oldInv.partner}`
              );
            if (saleMatch) {
              deletedHistoryIds.add(String(saleMatch.id));
            }
          }
          nextInv[oldWH] = whInv;
        }
      }
      
      const invManager = invData.manager || currentUser?.name;
      const matchedStaff = (staffList || []).find(s => 
        (invManager && s.name === invManager) || 
        (invManager && String(s.id) === String(invManager)) ||
        (invManager && s.userId === invManager)
      );
      const staffDefaultWH = matchedStaff?.warehouse || (currentUser?.name === invManager ? currentUser?.warehouse : null);
      const isStaffDefaultMainWH = isMainWHName(staffDefaultWH);

      let targetWH = invData.warehouse || warehouses[0]?.name || '메인창고';
      if (isMainWHName(targetWH) || (!invData.warehouse && isStaffDefaultMainWH)) {
        targetWH = mainWH;
      }

      if (!nextInv[targetWH]) nextInv[targetWH] = {};
      const whInv = { ...nextInv[targetWH] };
      const processedTime = now.toLocaleTimeString('ko-KR', { hour12: false });

      const itemsList = Array.isArray(invData.items) ? invData.items : [];
      const newHistoryEntries = [];
      const autoSourceWH = invData.autoTransferFrom || mainWH;

      for (const item of itemsList) {
        const itemQty = Number(item.qty) || 0;
        
        if (!invData.skipAutoTransfer && targetWH !== autoSourceWH && !isMainWHName(targetWH)) {
          const product = products.find(p => p.name === item.name);
          const initialStock = product ? getProductWarehouseInitialStock(product, targetWH, warehouses) : 0;
          const currentTargetStock = initialStock + (whInv[item.name] || 0);
          
          const deficit = Math.max(0, itemQty - currentTargetStock);
          
          if (deficit > 0) {
            // 부족 재고 상태에서도 마이너스 재고 허용 (PC와 동일: 부족분 전량을 상차 자동이동 처리하여 출발창고 재고가 음수로 기록되며 추후 매입 시 상쇄)
            const transferQty = deficit;
            
            if (transferQty > 0) {
              if (!nextInv[autoSourceWH]) nextInv[autoSourceWH] = {};
              nextInv[autoSourceWH][item.name] = (nextInv[autoSourceWH][item.name] || 0) - transferQty;
              whInv[item.name] = (whInv[item.name] || 0) + transferQty;
              
              const autoTransferId = Date.now() + Math.random();
              const autoEntry = {
                id: autoTransferId,
                date: invData.date,
                from: autoSourceWH,
                to: targetWH,
                item: item.name,
                spec: item.spec || '-',
                qty: transferQty,
                processedAt: processedTime,
                operator: currentUser?.name || '시스템',
                memo: '상차(자동이동)',
                salesInvoiceId: String(id),
                companyId
              };
              newHistoryEntries.push(autoEntry);
            }
          }
        }
        
        whInv[item.name] = (whInv[item.name] || 0) - itemQty;
        
        const historyId = Date.now() + Math.random();
        const saleEntry = {
          id: historyId,
          date: invData.date,
          from: targetWH,
          to: '매출출고',
          item: item.name,
          spec: item.spec || '-',
          qty: item.qty,
          processedAt: processedTime,
          operator: currentUser?.name || '시스템',
          memo: `[매출] ${invData.partner}`,
          salesInvoiceId: String(id),
          companyId
        };
        newHistoryEntries.push(saleEntry);
      }
      nextInv[targetWH] = whInv;
      
      const isDepositOnly = !hasItems && Boolean(invData.isDepositOnly || invData.type === 'deposit');
      const {
        isFromOrder: _isFromOrder,
        remainingOrderItems: _remainingOrderItems,
        checkedOrderItemIndices: _checkedOrderItemIndices,
        ...cleanInvData
      } = invData;
      const currentSalesOrdersSnapshot = prevSalesOrders;
      const orderDeliveryResult = (!isSilent && !isDepositOnly && hasItems)
        ? applySalesInvoiceDeliveryToOrders({
            salesOrders: currentSalesOrdersSnapshot,
            invoiceData: invData,
            savedInvoiceId: normalizedId,
            nowIso: now.toISOString()
          })
        : {
            changed: false,
            isPartialSplit: false,
            nextOrders: currentSalesOrdersSnapshot,
            resolvedSalesOrderId: invData.salesOrderId ?? invData.orderId ?? null,
            completedOrderId: null,
            remainingOrderId: null
          };

      const snapshottedSalesItems = attachProductSnapshotsToItems(
        cleanInvData.items || [],
        products,
        { existingItems: oldInv?.items || null, nowIso: now.toISOString() }
      );
      const finalData = cleanForFirestore({ 
        ...cleanInvData, 
        items: snapshottedSalesItems,
        ...(orderDeliveryResult.changed ? {
          salesOrderId: orderDeliveryResult.resolvedSalesOrderId,
          orderId: orderDeliveryResult.resolvedSalesOrderId,
          ...(orderDeliveryResult.isPartialSplit ? { parentSalesOrderId: invData.salesOrderId ?? invData.orderId } : {})
        } : {}),
        issueSource: (_isFromOrder || cleanInvData.issueSource === 'order_delivery' || Boolean(orderDeliveryResult.resolvedSalesOrderId))
          ? 'order_delivery'
          : 'direct_sales',
        warehouse: targetWH,
        id: normalizedId, 
        companyId, 
        updatedAt: now.toISOString(),
        creator: invData.creator || currentUser?.name || '시스템'
      });

      const isEditSale = Boolean(invData.id && currentSalesInvoices.some(si => String(si.id) === String(invData.id)));
      const nextSalesInvoices = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', (() => {
        const idx = currentSalesInvoices.findIndex(si => String(si.id) === String(id) || (si._docId && String(si._docId) === String(id)));
        if (idx >= 0) { const next = [...currentSalesInvoices]; next[idx] = finalData; return next; }
        return [...currentSalesInvoices, finalData];
      })()));
      const safeNextSalesOrders = orderDeliveryResult.changed
        ? withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', orderDeliveryResult.nextOrders))
        : null;
      const transfersChanged = deletedHistoryIds.size > 0 || newHistoryEntries.length > 0;
      const inventoryChanged = transfersChanged || hasItems;
      const nextTransfers = transfersChanged
        ? withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', [...prevTransfers.filter(h => !deletedHistoryIds.has(String(h.id)) && String(h.salesInvoiceId) !== String(id)), ...newHistoryEntries]))
        : null;

      if (safeNextSalesOrders && !canWriteBundle(companyId, 'salesOrders')) {
        await ensureCompanyBundleScope(companyId, 'salesOrders');
      }

      // ─── 0ms 낙관적 UI 상태 및 캐시 즉시 반영 ───
      salesInvoicesRef.current = nextSalesInvoices;
      if (safeNextSalesOrders) {
        salesOrdersRef.current = safeNextSalesOrders;
        setSalesOrders(safeNextSalesOrders);
        try {
          localStorage.setItem(`salesOrders_${companyId}`, JSON.stringify(safeNextSalesOrders));
          localStorage.setItem(`bundle_salesOrders_${companyId}`, JSON.stringify(safeNextSalesOrders));
        } catch (e) {}
      }
      inventoryRef.current = nextInv;
      if (nextTransfers) {
        inventoryTransferHistoryRef.current = nextTransfers;
        setInventoryTransferHistory(nextTransfers);
      }
      setInventory(nextInv);
      setSalesInvoices(nextSalesInvoices);

      const wasFromOrder = salesInvoiceSource === 'orderList' || Boolean(invData.isFromOrder);
      const isSavedDepositSlip = Boolean(
        finalData.isDepositOnly ||
        invData.type === 'deposit' ||
        (!Array.isArray(finalData.items) || finalData.items.length === 0)
      );
      if (isSilent) {
        if (!isSavedDepositSlip) {
          setEditingInvoice(finalData);
        }
      } else if (isSavedDepositSlip) {
        showToast('입금전표가 정상적으로 발행(저장)되었습니다.', 'success');
      } else {
        setSalesInvoiceSource(null);
        setIsSalesInvoiceOpen(false);
        setEditingInvoice(null);
        if (wasFromOrder) {
          setOrderListStatusFilter('waiting');
          setIsOrderListOpen(true);
        }
        if (orderDeliveryResult.isPartialSplit) {
          showToast('선택 품목 매출전표가 발행되어 완료 처리되었고, 미체크 품목은 대기 목록에 유지되었습니다.', 'success');
        } else if (orderDeliveryResult.changed) {
          showToast('매출전표가 발행되어 납품 완료 처리되었습니다.', 'success');
        } else {
          showToast('매출전표가 발행되었습니다.', 'success');
        }
      }

      // ─── 백그라운드 직렬 원자 저장 (실패 시 자동 롤백) ───
      const bundlesToSave = [
        { colName: 'salesInvoices', list: nextSalesInvoices, dirtyIds: [normalizedId] }
      ];
      if (safeNextSalesOrders) {
        bundlesToSave.push({ colName: 'salesOrders', list: safeNextSalesOrders });
      }
      if (nextTransfers) {
        bundlesToSave.push({ colName: 'inventoryTransferHistory', list: nextTransfers, optional: true });
      }
      pendingInvoiceWritesRef.current += 1;
      void enqueueInvoiceWrite(async () => {
        try {
          await saveInvoiceBundlesOptimized(companyId, {
            inventory: inventoryChanged ? nextInv : undefined,
            bundles: bundlesToSave,
            onInventoryFallback: (invVal) => syncSettingDocSafe(companyId, 'inventory', { value: invVal })
          });
        } catch (err) {
          console.error('매출전표 백그라운드 저장 오류:', err);
          salesInvoicesRef.current = prevSalesInvoices;
          setSalesInvoices(prevSalesInvoices);
          if (safeNextSalesOrders) {
            salesOrdersRef.current = prevSalesOrders;
            setSalesOrders(prevSalesOrders);
          }
          inventoryRef.current = prevInventory;
          setInventory(prevInventory);
          if (nextTransfers) {
            inventoryTransferHistoryRef.current = prevTransfers;
            setInventoryTransferHistory(prevTransfers);
          }
          if (!isSilent) {
            alert('매출전표 서버 저장 중 오류가 발생하여 이전 상태로 복원되었습니다: ' + (err?.message || err));
          }
        } finally {
          pendingInvoiceWritesRef.current = Math.max(0, pendingInvoiceWritesRef.current - 1);
        }
      });

      if (!isSilent) {
        logOperation({
          category: isEditSale ? '변경' : '전표등록',
          subCategory: isSavedDepositSlip ? '입금전표' : '매출전표',
          type: isEditSale ? '수정' : '등록',
          title: `${isSavedDepositSlip ? '입금전표' : '매출전표'} ${isEditSale ? '수정' : '등록'} (${finalData.partner || '미지정'})`,
          detail: isSavedDepositSlip
            ? `입금일자: ${finalData.date} | 입금액: ${(finalData.receivedAmount || 0).toLocaleString()}원 | 할인: ${(finalData.discount || 0).toLocaleString()}원`
            : `전표일자: ${finalData.date} | 출고창고: ${finalData.warehouse} | 품목: ${(finalData.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-'} | 합계: ${(finalData.totalAmount || 0).toLocaleString()}원`,
          user: currentUser?.name || finalData.creator || '시스템',
          targetId: String(id)
        }).catch(console.warn);
      }

      return finalData;
    } catch (err) { 
      console.error('매출전표 저장 중 오류 발생:', err);
      if (!isSilent) {
        alert('매출전표 저장 중 오류가 발생했습니다: ' + (err?.message || err));
      }
      return null;
    }
  };

  const handleSaveAdjustment = async (adjData) => {
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'inventoryAdjustments');
      
      // 1. Update Inventory
      const nextInv = { ...inventory };
      const wh = adjData.warehouse;
      const prod = adjData.productName;
      if (!nextInv[wh]) nextInv[wh] = {};
      nextInv[wh] = { ...nextInv[wh], [prod]: (nextInv[wh][prod] || 0) - adjData.qty };

      // 2. Add to Adjustments List
      const adjId = Date.now();
      const adjEntry = cleanForFirestore({ ...adjData, id: adjId, companyId });
      const nextAdjustments = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryAdjustments', [...inventoryAdjustments, adjEntry]));
      await saveBundle(companyId, 'inventoryAdjustments', nextAdjustments);

      // 3. Process as Expense
      const product = products.find(p => p.id === adjData.productId);
      const unitPrice = product?.purchasePrice || 0;
      const totalAmount = unitPrice * adjData.qty;

      let nextExpenses = expenses;
      let createdExpense = null;
      if (totalAmount > 0) {
        const expId = Date.now() + 1;
        createdExpense = cleanForFirestore({
          id: expId,
          date: adjData.date,
          category: '기타비용',
          description: `[재고손실] ${adjData.productName} ${adjData.qty}개 (${adjData.reason}) - ${adjData.description}`,
          amount: totalAmount,
          method: '기타',
          author: adjData.author,
          isAutoGenerated: true,
          companyId
        });
        nextExpenses = withoutSecrets(filterBundleListForCompany(companyId, 'expenses', [...expenses, createdExpense]));
        await saveBundle(companyId, 'expenses', nextExpenses).catch(console.warn);
      }

      await syncSettingDocSafe(companyId, 'inventory', { value: nextInv });
      setInventory(nextInv);
      setInventoryAdjustments(nextAdjustments);
      if (createdExpense) {
        setExpenses(nextExpenses);
      }

      alert(`재고 손실 조정이 완료되었습니다.\n창고: ${adjData.warehouse}\n품목: ${adjData.productName}\n차감수량: ${adjData.qty}개\n사유: ${adjData.reason}`);
      return true;
    } catch (err) {
      console.error(err);
      alert('재고 손실 조정 중 오류가 발생했습니다: ' + (err?.message || err));
      return false;
    }
  };

  const handleSaveStocktakeAdjustments = async ({ warehouse, date, adjustments, operator }) => {
    try {
      const companyId = currentUser?.companyId;
      await ensureCompanyBundleScope(companyId, 'inventoryAdjustments');
      
      const nextInv = { ...inventory };
      if (!nextInv[warehouse]) nextInv[warehouse] = {};

      const newHistoryEntries = [];
      const newAdjustmentEntries = [];
      const newExpenses = [];

      for (let i = 0; i < adjustments.length; i++) {
        const adj = adjustments[i];
        const productName = adj.productName;
        const bookStock = adj.bookStock;
        const physicalStock = adj.physicalStock;
        const qty = adj.qty;
        const type = adj.type;
        const reason = adj.reason;
        const description = adj.description;

        const product = products.find(p => p.name === productName);
        const initialStock = product?.initialStock || 0;
        nextInv[warehouse][productName] = physicalStock - initialStock;

        const historyId = Date.now() + i + Math.random();
        const historyEntry = cleanForFirestore({
          id: historyId,
          date,
          from: type === 'loss' ? warehouse : '재고조정(실사기입)',
          to: type === 'loss' ? '재고조정(실사손실)' : warehouse,
          item: productName,
          spec: adj.spec || '-',
          qty,
          processedAt: new Date().toLocaleTimeString(),
          operator,
          memo: `[실사조정] 장부 ${bookStock} -> 실사 ${physicalStock} (${reason})`,
          description: description,
          companyId
        });
        newHistoryEntries.push(historyEntry);

        const adjId = Date.now() + i + Math.random();
        const adjEntry = cleanForFirestore({
          id: adjId,
          date,
          warehouse,
          productId: adj.productId,
          productName,
          qty,
          reason,
          description: `[실사조정] 장부 ${bookStock} -> 실사 ${physicalStock} - ${description}`,
          author: operator,
          type,
          companyId
        });
        newAdjustmentEntries.push(adjEntry);

        if (type === 'loss') {
          const product = products.find(p => p.id === adj.productId);
          const unitPrice = product?.purchasePrice || 0;
          const totalAmount = unitPrice * qty;
          if (totalAmount > 0) {
            const expId = Date.now() + i + 1 + Math.random();
            const newExpense = cleanForFirestore({
              id: expId,
              date,
              category: '기타비용',
              description: `[재고손실] ${productName} ${qty}개 (${reason}) - 실사조정`,
              amount: totalAmount,
              method: '기타',
              author: operator,
              isAutoGenerated: true,
              companyId
            });
            newExpenses.push(newExpense);
          }
        }
      }

      // Clear adjusted items from physicalInventory
      const nextPhysical = { ...physicalInventory };
      if (nextPhysical[warehouse]) {
        nextPhysical[warehouse] = { ...nextPhysical[warehouse] };
        adjustments.forEach(adj => {
          delete nextPhysical[warehouse][adj.productName];
        });
      }

      const nextTransfers = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryTransferHistory', [...inventoryTransferHistory, ...newHistoryEntries]));
      const nextAdjustments = withoutSecrets(filterBundleListForCompany(companyId, 'inventoryAdjustments', [...inventoryAdjustments, ...newAdjustmentEntries]));
      const nextExpenses = withoutSecrets(filterBundleListForCompany(companyId, 'expenses', [...expenses, ...newExpenses]));

      await saveBundle(companyId, 'inventoryAdjustments', nextAdjustments);
      await saveBundle(companyId, 'inventoryTransferHistory', nextTransfers).catch(console.warn);
      if (newExpenses.length > 0) {
        await saveBundle(companyId, 'expenses', nextExpenses).catch(console.warn);
      }
      await syncSettingDocSafe(companyId, 'inventory', { value: nextInv });
      await syncSettingDocSafe(companyId, 'physicalInventory', { value: nextPhysical });

      setInventory(nextInv);
      setPhysicalInventory(nextPhysical);
      setInventoryTransferHistory(nextTransfers);
      if (newAdjustmentEntries.length > 0) {
        setInventoryAdjustments(nextAdjustments);
      }
      if (newExpenses.length > 0) {
        setExpenses(nextExpenses);
      }
      return true;
    } catch (err) {
      console.error('Error saving stocktake adjustments:', err);
      alert('재고 조정 반영 중 오류가 발생했습니다: ' + err.message);
      return false;
    }
  };

  const handleUpdatePhysicalCount = async (warehouse, productName, value) => {
    try {
      const companyId = currentUser?.companyId;
      const nextPhysical = { ...physicalInventory };
      nextPhysical[warehouse] = { ...(nextPhysical[warehouse] || {}) };
      
      if (value === undefined) {
        delete nextPhysical[warehouse][productName];
      } else {
        nextPhysical[warehouse][productName] = value;
      }

      setPhysicalInventory(nextPhysical);
      await syncSettingDocSafe(companyId, 'physicalInventory', { value: nextPhysical });
    } catch (err) {
      console.error('Error updating physical count:', err);
    }
  };

  const openMismatchFromOrder = (warehouse, product) => {
    setMismatchInitialWarehouse(warehouse);
    setMismatchInitialSearchTerm(product);
    setIsInventoryMismatchOpen(true);
  };

  const checkActivityDeletePermission = () => {
    return Boolean(
      currentUser?.role === 'super_admin' || 
      currentUser?.role === 'admin' || 
      currentUser?.role === 'owner' || 
      currentUser?.role === 'company' || 
      currentUser?.userId === 'admin' || 
      currentUser?.isCompanyAdmin ||
      currentUser?.jobTitle === '관리자' ||
      currentUser?.jobTitle === '대표' ||
      currentUser?.jobTitle === '대표이사' ||
      currentUser?.allowAllEditDelete === true || 
      currentUser?.deleteRecentActivity === true ||
      currentUser?.permissions?.deleteRecentActivity === true ||
      currentUser?.permissions?.['최근 처리 이력 삭제 권한'] === true ||
      currentUser?.permissions?.['최근 처리 현황 삭제'] === true ||
      currentUser?.permissions?.ALL === true
    );
  };

  const cleanExpiredActivityLogs = async (period = activityRetentionPeriod) => {
    const cutoff = getRetentionCutoffMs(period);
    if (!cutoff) return;
    const companyId = currentUser?.companyId || 'default';

    const currentLogs = Array.isArray(actionLogsRef.current) ? actionLogsRef.current : (actionLogs || []);
    const expiredLogs = currentLogs.filter(log => {
      const ts = log.timestamp ? (new Date(log.timestamp).getTime() || log.id) : (log.date ? new Date(log.date).getTime() : log.id);
      return Number(ts) > 0 && Number(ts) < cutoff;
    });

    if (expiredLogs.length > 0) {
      const expiredIdSet = new Set(expiredLogs.map(l => String(l.id)));
      const next = withoutSecrets(filterBundleListForCompany(companyId, 'actionLogs', currentLogs.filter(l => !expiredIdSet.has(String(l.id)))));
      actionLogsRef.current = next;
      setActionLogs(next);
      try {
        localStorage.setItem(`actionLogs_${companyId}`, JSON.stringify(next));
        if (companyId && companyId !== 'default' && canWriteBundle(companyId, 'actionLogs')) {
          saveBundle(companyId, 'actionLogs', next).catch(() => {});
        }
      } catch (e) {}
    }
  };

  React.useEffect(() => {
    if (actionLogs && actionLogs.length > 0 && activityRetentionPeriod && activityRetentionPeriod !== 'none') {
      cleanExpiredActivityLogs(activityRetentionPeriod);
    }
  }, [actionLogs.length, activityRetentionPeriod]);

  const handleSaveActivityRetentionPeriod = async (newPeriod) => {
    setActivityRetentionPeriod(newPeriod);
    const companyId = currentUser?.companyId || 'default';
    localStorage.setItem(`activityRetentionPeriod_${companyId}`, newPeriod);
    await syncSettingDocSafe(companyId, 'recentActivity', {
      retentionPeriod: newPeriod,
      deletedActivityIds: deletedActivityIdsRef.current || deletedActivityIds
    }, true);
    await cleanExpiredActivityLogs(newPeriod);
  };

  const handleDeleteActivityRecord = async (act, skipConfirm = false) => {
    if (!checkActivityDeletePermission()) {
      alert('이력 삭제 권한이 없습니다.\n(직원 관리 > 권한 설정에서 [최근 처리 이력 삭제 권한]이 필요합니다.)');
      return false;
    }

    if (!skipConfirm) {
      if (!window.confirm('선택한 최근 처리 내역을 삭제하시겠습니까?\n(실제 등록된 전표, 주문서, 재고 등의 원본 데이터는 삭제되지 않으며 처리 내역만 삭제됩니다.)')) {
        return false;
      }
    }

    const companyId = currentUser?.companyId || 'default';
    const id = act.rawId;

    try {
      const idsToAdd = collectDeletedActivityTokens([act]);
      const baseDeletedIds = Array.isArray(deletedActivityIdsRef.current) ? deletedActivityIdsRef.current : (deletedActivityIds || []);
      const nextDeletedIds = Array.from(new Set([...baseDeletedIds, ...idsToAdd]));
      deletedActivityIdsRef.current = nextDeletedIds;
      setDeletedActivityIds(nextDeletedIds);
      localStorage.setItem(`deletedActivityIds_${companyId}`, JSON.stringify(nextDeletedIds));

      if (String(act.id || '').startsWith('log-')) {
        const currentLogs = Array.isArray(actionLogsRef.current) ? actionLogsRef.current : (actionLogs || []);
        const nextLogs = withoutSecrets(filterBundleListForCompany(companyId, 'actionLogs', currentLogs.filter(log => String(log.id) !== String(id))));
        actionLogsRef.current = nextLogs;
        setActionLogs(nextLogs);
        try {
          localStorage.setItem(`actionLogs_${companyId}`, JSON.stringify(nextLogs));
        } catch (e) {}
        await ensureCompanyBundleScope(companyId, 'actionLogs');
        await saveBundle(companyId, 'actionLogs', nextLogs);
      }

      await syncSettingDocSafe(companyId, 'recentActivity', {
        deletedActivityIds: nextDeletedIds,
        retentionPeriod: activityRetentionPeriod
      }, true);

      return true;
    } catch (err) {
      console.error('Error deleting activity record:', err);
      if (!skipConfirm) alert('내역 삭제 중 오류가 발생했습니다: ' + (err.message || ''));
      return false;
    }
  };

  const handleDeleteMultipleActivities = async (acts, skipConfirm = false) => {
    if (!acts || acts.length === 0) return false;
    if (!checkActivityDeletePermission()) {
      alert('이력 삭제 권한이 없습니다.\n(직원 관리 > 권한 설정에서 [최근 처리 이력 삭제 권한]이 필요합니다.)');
      return false;
    }
    if (!skipConfirm) {
      if (!window.confirm(`선택한 ${acts.length}건의 최근 처리 내역을 삭제하시겠습니까?\n(실제 등록된 전표, 주문서, 재고 등의 원본 데이터는 삭제되지 않으며 처리 내역만 삭제됩니다.)`)) {
        return false;
      }
    }
    const companyId = currentUser?.companyId || 'default';
    const idsToAdd = collectDeletedActivityTokens(acts);
    const baseDeletedIds = Array.isArray(deletedActivityIdsRef.current) ? deletedActivityIdsRef.current : (deletedActivityIds || []);
    const uniqueDeletedIds = Array.from(new Set([...baseDeletedIds, ...idsToAdd]));
    deletedActivityIdsRef.current = uniqueDeletedIds;
    setDeletedActivityIds(uniqueDeletedIds);
    localStorage.setItem(`deletedActivityIds_${companyId}`, JSON.stringify(uniqueDeletedIds));

    const actRawIds = new Set(
      acts
        .filter(a => String(a?.id || '').startsWith('log-'))
        .map(a => String(a.rawId))
    );
    if (actRawIds.size > 0) {
      const currentLogs = Array.isArray(actionLogsRef.current) ? actionLogsRef.current : (actionLogs || []);
      const nextLogs = withoutSecrets(filterBundleListForCompany(companyId, 'actionLogs', currentLogs.filter(log => !actRawIds.has(String(log.id)))));
      actionLogsRef.current = nextLogs;
      setActionLogs(nextLogs);
      try {
        localStorage.setItem(`actionLogs_${companyId}`, JSON.stringify(nextLogs));
      } catch (e) {}
      try {
        await ensureCompanyBundleScope(companyId, 'actionLogs');
        await saveBundle(companyId, 'actionLogs', nextLogs);
      } catch (e) {
        console.error('Error in batch deleting activity in mobile:', e);
      }
    }

    await syncSettingDocSafe(companyId, 'recentActivity', {
      deletedActivityIds: uniqueDeletedIds,
      retentionPeriod: activityRetentionPeriod
    }, true);
    return true;
  };

  // 2. Effects for persistence
  React.useEffect(() => {
    try {
      if (localStorage.getItem('savedLoginId') === 'windpino') {
        localStorage.removeItem('savedLoginId');
        localStorage.removeItem('savedLoginPw');
      }
      const dummyMarkers = ['남해낚시마트', '여수레저마켓', 'ORD-2026-001', 'INV-2026-001', '동명 고급 크릴 1kg'];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (
          key.includes('salesOrders') || key.includes('salesInvoices') ||
          key.includes('actionLogs') || key.includes('inventory')
        )) {
          const val = localStorage.getItem(key);
          if (val && dummyMarkers.some(m => val.includes(m))) {
            if (key.includes('inventory')) {
              localStorage.setItem(key, '{}');
            } else {
              localStorage.setItem(key, '[]');
            }
          }
        }
      }
    } catch (e) {}
  }, []);

  React.useEffect(() => {
    console.log('Categories State Updated:', categories);
  }, [categories]);

  const prevStorageStateRef = React.useRef({});
  const pendingStorageQueueRef = React.useRef({});
  const storageSyncTimerRef = React.useRef(null);

  React.useEffect(() => {
    try {
      if (window.__isResettingData) return;
      if (currentUser && prevStorageStateRef.current.currentUser !== currentUser) {
        prevStorageStateRef.current.currentUser = currentUser;
        localStorage.setItem('currentUser', JSON.stringify(currentUser));
      }
      if (!currentUser?.companyId || hydratedCompanyRef.current !== currentUser.companyId) {
        return;
      }
      const companyId = currentUser.companyId;

      const entries = [
        ['staffList', staffList],
        ['schedules', schedules],
        ['products', products],
        ['categories', categories],
        ['partners', partners],
        ['accounts', accounts],
        ['purchaseInvoices', purchaseInvoices],
        ['purchaseOrders', purchaseOrders],
        ['warehouses', warehouses],
        ['systemSettings', systemSettings],
        ['expenses', expenses],
        ['licenseData', licenseData],
        ['dashboardConfig', dashboardConfig],
        ['scheduleTypes', scheduleTypes],
        ['inventory', inventory],
        ['physicalInventory', physicalInventory],
        ['inventoryAdjustments', inventoryAdjustments],
        ['inventoryTransferHistory', inventoryTransferHistory],
        ['salesInvoices', salesInvoices],
        ['salesOrders', salesOrders],
        ['staffZones', staffZones],
        ['staffJobTitles', staffJobTitles],
        ['actionLogs', actionLogs]
      ];

      let hasChanged = false;
      for (const [key, stateValue] of entries) {
        if (prevStorageStateRef.current[key] !== stateValue) {
          prevStorageStateRef.current[key] = stateValue;
          pendingStorageQueueRef.current[key] = stateValue;
          hasChanged = true;
        }
      }

      if (!hasChanged) return;

      if (storageSyncTimerRef.current) {
        clearTimeout(storageSyncTimerRef.current);
      }

      storageSyncTimerRef.current = setTimeout(() => {
        if (window.__isResettingData) return;
        const queue = { ...pendingStorageQueueRef.current };
        pendingStorageQueueRef.current = {};

        const safeSetItem = (key, stateValue, colName) => {
          const storageKey = `${key}_${companyId}`;
          if (Array.isArray(stateValue)) {
            const filtered = filterBundleListForCompany(companyId, colName, stateValue);
            if (filtered.length === 0 && !syncedCollections[colName]) {
              const existing = localStorage.getItem(storageKey);
              if (existing && existing !== '[]') return;
            }
            if (colName === 'salesInvoices' || filtered.length >= 1000) {
              setIdbBundle(companyId, colName, filtered);
              return;
            }
            try {
              localStorage.setItem(storageKey, JSON.stringify(filtered));
            } catch (e) {
              setIdbBundle(companyId, colName, filtered);
            }
            return;
          } else if (stateValue && typeof stateValue === 'object') {
            if (Object.keys(stateValue).length === 0 && !syncedCollections[colName]) {
              const existing = localStorage.getItem(storageKey);
              if (existing && existing !== '{}') return;
            }
          }
          try {
            localStorage.setItem(storageKey, JSON.stringify(stateValue));
          } catch (e) {}
        };

        Object.entries(queue).forEach(([key, val]) => {
          safeSetItem(key, val, key);
        });
      }, 300);
    } catch (e) {
      console.warn('Storage sync failed:', e);
    }
  }, [staffList, schedules, products, categories, partners, accounts, purchaseInvoices, purchaseOrders, salesInvoices, salesOrders, warehouses, currentUser, systemSettings, expenses, licenseData, dashboardConfig, scheduleTypes, inventory, physicalInventory, inventoryAdjustments, inventoryTransferHistory, actionLogs, favoriteMenus, staffZones, staffJobTitles]);

  // Handle toggling menu favorites from window modals
  React.useEffect(() => {
    const handleToggleFavorite = (e) => {
      const menuId = e.detail;
      setFavoriteMenus(prev => {
        let next;
        const currentSlots = (Array.isArray(prev) ? prev : []).slice(0, MAX_FAVORITE_MENUS);
        const activeFavs = currentSlots.filter(Boolean);
        
        if (currentSlots.includes(menuId)) {
          // 이미 즐겨찾기에 등록된 경우 제거 (null로 대체하여 슬롯 구조 유지)
          next = currentSlots.map(id => id === menuId ? null : id);
          showToast('즐겨찾기 메뉴에서 삭제되었습니다.', 'info');
        } else {
          // 즐겨찾기에 등록되지 않은 경우 추가
          if (activeFavs.length >= MAX_FAVORITE_MENUS) {
            alert(`자주 찾는 메뉴는 최대 ${MAX_FAVORITE_MENUS}개까지만 등록할 수 있습니다.`);
            return currentSlots;
          }
          
          // 빈 슬롯(null)이 있으면 그 자리를 채우고, 없으면 맨 뒤에 추가
          const nullIdx = currentSlots.indexOf(null);
          if (nullIdx !== -1) {
            next = [...currentSlots];
            next[nullIdx] = menuId;
          } else {
            next = [...currentSlots, menuId].slice(0, MAX_FAVORITE_MENUS);
          }
          showToast('즐겨찾기 메뉴에 추가되었습니다.', 'success');
        }
        
        // 로컬스토리지 저장 (회사/사용자 격리)
        if (currentUser?.companyId) {
          const key = currentUser.userId
            ? `favoriteMenus_${currentUser.userId}`
            : `favoriteMenus_${currentUser.companyId}`;
          localStorage.setItem(key, JSON.stringify(next));
          if (currentUser.userId) {
            localStorage.setItem(`favoriteMenus_${currentUser.companyId}`, JSON.stringify(next));
          }
          const docRef = currentUser.userId
            ? doc(db, 'companies', currentUser.companyId, 'userSettings', currentUser.userId + '_favoriteMenus')
            : doc(db, 'companies', currentUser.companyId, 'settings', 'favoriteMenus');
          setDoc(docRef, { value: next })
            .catch(err => console.warn('Firebase favorite sync failed:', err));
        }

        // WindowModal 컴포넌트들에게 업데이트 이벤트 전파
        window.dispatchEvent(new CustomEvent('favoritesUpdated', { detail: next }));
        
        return next;
      });
    };

    window.addEventListener('toggleFavorite', handleToggleFavorite);
    return () => window.removeEventListener('toggleFavorite', handleToggleFavorite);
  }, [currentUser]);

  // Handle Paste (Ctrl+V) for schedules
  React.useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (!copiedSchedule) return;
        
        // Prevent pasting if user is typing in an input or textarea
        const activeElement = document.activeElement;
        const isInput = activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA' || activeElement.isContentEditable;
        if (isInput) return;

        // Fix: Use local date instead of UTC to avoid timezone issues
        const year = selectedDate.getFullYear();
        const month = String(selectedDate.getMonth() + 1).padStart(2, '0');
        const day = String(selectedDate.getDate()).padStart(2, '0');
        const newDateStr = `${year}-${month}-${day}`;
        
        // Calculate duration to maintain it when pasting
        const start = new Date(copiedSchedule.startDate || copiedSchedule.date);
        const end = new Date(copiedSchedule.endDate || copiedSchedule.startDate || copiedSchedule.date);
        const diffDays = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        
        const pasteEndDate = new Date(selectedDate);
        pasteEndDate.setDate(selectedDate.getDate() + (diffDays > 0 ? diffDays : 0));
        
        const endYear = pasteEndDate.getFullYear();
        const endMonth = String(pasteEndDate.getMonth() + 1).padStart(2, '0');
        const endDay = String(pasteEndDate.getDate()).padStart(2, '0');
        const endDateStr = `${endYear}-${endMonth}-${endDay}`;

        const pastedSchedule = {
          ...copiedSchedule,
          id: Date.now(),
          date: newDateStr,
          startDate: newDateStr,
          endDate: endDateStr,
          author: currentUser?.name || '알 수 없음',
          viewers: [] // Reset viewers for the new copy
        };

        setSchedules(prev => [...prev, pastedSchedule]);
        alert(`복사한 일정이 ${newDateStr} 날짜로 붙여넣기 되었습니다.`);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [copiedSchedule, selectedDate, currentUser, schedules, favoriteMenus]);

  const handleOpenScheduleDetail = async (schedule) => {
    if (!schedule) return;
    if (!requireMenuAccess('일정', '업무 일정')) return;
    
    setSelectedScheduleForDetail(schedule);
    setIsScheduleDetailOpen(true);
    
    if (currentUser && currentUser.name) {
      const currentViewers = schedule.viewers || [];
      if (!currentViewers.includes(currentUser.name)) {
        const updatedViewers = [...currentViewers, currentUser.name];
        const updatedSchedule = { ...schedule, viewers: updatedViewers };
        const nextSchedules = schedules.map(s => String(s.id) === String(schedule.id) ? updatedSchedule : s);
        setSchedules(nextSchedules);
        setSelectedScheduleForDetail(updatedSchedule);
        try {
          const companyId = currentUser?.companyId;
          if (companyId && companyId !== 'default') {
            await saveBundle(companyId, 'schedules', withoutSecrets(filterBundleListForCompany(companyId, 'schedules', nextSchedules)));
          }
        } catch (err) {
          console.error("Auto Read Confirmation Sync Error:", err);
        }
      }
    }
  };

  // 담당자별 읽지 않은 일정 알림 상태 (상단 종 배지 카운트 + 클릭 시 알림 창 표시)
  const [isScheduleNoticeOpen, setIsScheduleNoticeOpen] = useState(false);
  const [scheduleReadVersion, setScheduleReadVersion] = useState(0);

  const unreadScheduleNotifications = useMemo(() => {
    if (!currentUser || !currentUser.name || !Array.isArray(schedules) || schedules.length === 0) return [];

    const companyId = currentUser.companyId || 'default';
    const keysToCheck = [
      `confirmed_schedules_${companyId}_${currentUser.name}`,
      currentUser.userId ? `confirmed_schedules_${companyId}_${currentUser.userId}` : null
    ].filter(Boolean);
    const confirmedSet = new Set();
    keysToCheck.forEach((k) => {
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(parsed)) parsed.forEach((id) => confirmedSet.add(String(id)));
      } catch (e) {}
    });

    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const unconfirmed = schedules.filter((s) => {
      const viewers = s.viewers || [];
      if (viewers.includes(currentUser.name)) return false;
      if (confirmedSet.has(String(s.id))) return false;
      if (!shouldNotifyUserForSchedule(s, currentUser)) return false;

      const sEnd = s.endDate || s.startDate || s.date;
      const isRecentOrUpcoming =
        (sEnd && sEnd >= todayStr) ||
        (s.createdAt && Date.now() - new Date(s.createdAt).getTime() < 7 * 86400000) ||
        (s.id && Date.now() - Number(s.id) < 7 * 86400000);
      return isRecentOrUpcoming;
    });

    return [...unconfirmed].sort((a, b) => {
      const timeA = new Date(a.startDate || a.date || a.createdAt).getTime() || Number(a.id) || 0;
      const timeB = new Date(b.startDate || b.date || b.createdAt).getTime() || Number(b.id) || 0;
      return timeA - timeB;
    });
  }, [currentUser, schedules, scheduleReadVersion]);

  const markSchedulesAsConfirmed = async (schedulesToConfirm) => {
    if (!schedulesToConfirm || schedulesToConfirm.length === 0) return;
    const companyId = currentUser?.companyId || 'default';
    const userIdentifier = currentUser?.name || currentUser?.userId || currentUser?.id || 'default_user';
    const storageKey = `confirmed_schedules_${companyId}_${userIdentifier}`;
    const fallbackKey = currentUser?.userId ? `confirmed_schedules_${companyId}_${currentUser.userId}` : null;
    const nameKey = currentUser?.name ? `confirmed_schedules_${companyId}_${currentUser.name}` : null;

    try {
      const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
      const newIds = schedulesToConfirm.map(s => String(s.id));
      const merged = Array.from(new Set([...existing, ...newIds]));
      localStorage.setItem(storageKey, JSON.stringify(merged));
      if (fallbackKey && fallbackKey !== storageKey) {
        localStorage.setItem(fallbackKey, JSON.stringify(merged));
      }
      if (nameKey && nameKey !== storageKey) {
        localStorage.setItem(nameKey, JSON.stringify(merged));
      }
    } catch (e) {
      console.error(e);
    }

    setScheduleReadVersion(v => v + 1);

    setSchedules(prev => {
      const next = prev.map(s => {
        const match = schedulesToConfirm.find(sc => String(sc.id) === String(s.id));
        if (match && currentUser?.name && !(s.viewers || []).includes(currentUser.name)) {
          return { ...s, viewers: [...(s.viewers || []), currentUser.name] };
        }
        return s;
      });
      if (companyId && companyId !== 'default') {
        saveBundle(companyId, 'schedules', withoutSecrets(filterBundleListForCompany(companyId, 'schedules', next))).catch(console.warn);
      }
      return next;
    });
  };

  const unreadPartnerMallOrders = useMemo(() => {
    if (!currentUser || !currentUser.name || !Array.isArray(salesOrders) || salesOrders.length === 0) return [];

    const companyId = currentUser.companyId || 'default';
    const keysToCheck = [
      `confirmed_mall_orders_${companyId}_${currentUser.name}`,
      currentUser.userId ? `confirmed_mall_orders_${companyId}_${currentUser.userId}` : null
    ].filter(Boolean);
    const confirmedSet = new Set();
    keysToCheck.forEach((k) => {
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(parsed)) parsed.forEach((token) => confirmedSet.add(String(token)));
      } catch (e) {}
    });

    const isAdminUser =
      currentUser.role === 'admin' ||
      currentUser.role === 'super_admin' ||
      currentUser.authRole === 'tenant_admin' ||
      currentUser.isCompanyAdmin === true ||
      currentUser.isMasterAdmin === true ||
      currentUser.permissions?.ALL === true ||
      currentUser.viewOtherWarehouseOrders === true;

    return salesOrders
      .filter((o) => {
        if (!o || o.status === '완료' || o.status === '배송완료' || o.status === '취소' || o.isCompleted === true) return false;
        const isMallOrder =
          o.source === 'partner_mall' ||
          o.isPartnerMallOrder === true ||
          o.status === '주문대기' ||
          String(o.memo || '').includes('거래처 직접 수주') ||
          String(o.memo || '').includes('MALL');
        if (!isMallOrder) return false;

        if (!isAdminUser) {
          const mgr = String(o.manager || '').trim();
          const isUnassigned = !mgr || mgr === '알 수 없음' || mgr === '-';
          if (!isUnassigned && mgr !== currentUser.name) return false;
        }

        const token = `${o.id}:${o.mallOrderUpdatedAt || o.updatedAt || o.createdAt || ''}`;
        if (confirmedSet.has(token) || confirmedSet.has(String(o.id))) return false;
        return true;
      })
      .sort((a, b) => {
        const tA = new Date(a.mallOrderUpdatedAt || a.updatedAt || a.createdAt || a.date || 0).getTime() || Number(a.id) || 0;
        const tB = new Date(b.mallOrderUpdatedAt || b.updatedAt || b.createdAt || b.date || 0).getTime() || Number(b.id) || 0;
        return tB - tA;
      })
      .map((o) => {
        const itemsSummary = Array.isArray(o.items) && o.items.length > 0
          ? o.items.map((it) => `${it.name} ${Number(it.qty || 0).toLocaleString()}개`).join('\n')
          : (o.itemsText || '(품목 없음)');
        const totalAmt = Number(o.totalAmount || o.totalPrice || 0);
        const createdTime = o.mallOrderUpdatedAt || o.updatedAt || o.createdAt;
        let timeStr = '신규 주문';
        if (createdTime) {
          const dt = new Date(createdTime);
          if (!isNaN(dt.getTime())) {
            timeStr = `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
          }
        }
        return {
          id: `mall_order_${o.id}`,
          notificationKind: 'partner_order',
          orderToken: `${o.id}:${o.mallOrderUpdatedAt || o.updatedAt || o.createdAt || ''}`,
          type: '🛍️ 거래처 주문',
          partner: o.partner || '거래처',
          author: o.partner || '거래처',
          date: o.date || format(new Date(), 'yyyy-MM-dd'),
          startDate: o.date || format(new Date(), 'yyyy-MM-dd'),
          time: timeStr,
          description: `[${o.partner || '거래처'}] 홈페이지 주문 접수\n${itemsSummary}${totalAmt > 0 ? `\n합계: ${totalAmt.toLocaleString()}원` : ''}`,
          rawOrder: o
        };
      });
  }, [currentUser, salesOrders, scheduleReadVersion]);

  const unreadBellNotifications = useMemo(
    () => [...unreadPartnerMallOrders, ...unreadScheduleNotifications],
    [unreadPartnerMallOrders, unreadScheduleNotifications]
  );

  const markPartnerMallOrdersAsConfirmed = (orderNotices) => {
    if (!orderNotices || orderNotices.length === 0) return;
    const companyId = currentUser?.companyId || 'default';
    const userIdentifier = currentUser?.name || currentUser?.userId || currentUser?.id || 'default_user';
    const storageKey = `confirmed_mall_orders_${companyId}_${userIdentifier}`;
    const fallbackKey = currentUser?.userId ? `confirmed_mall_orders_${companyId}_${currentUser.userId}` : null;
    const nameKey = currentUser?.name ? `confirmed_mall_orders_${companyId}_${currentUser.name}` : null;

    try {
      const existing = JSON.parse(localStorage.getItem(storageKey) || '[]');
      const newTokens = orderNotices.map(n => String(n.orderToken || n.rawOrder?.id || n.id));
      const merged = Array.from(new Set([...existing, ...newTokens]));
      localStorage.setItem(storageKey, JSON.stringify(merged));
      if (fallbackKey && fallbackKey !== storageKey) localStorage.setItem(fallbackKey, JSON.stringify(merged));
      if (nameKey && nameKey !== storageKey) localStorage.setItem(nameKey, JSON.stringify(merged));
    } catch (e) {
      console.error(e);
    }
    setScheduleReadVersion(v => v + 1);
  };

  const markBellNotificationsAsConfirmed = async (itemsToConfirm) => {
    if (!itemsToConfirm || itemsToConfirm.length === 0) return;
    const orderItems = itemsToConfirm.filter(i => i?.notificationKind === 'partner_order');
    const scheduleItems = itemsToConfirm.filter(i => i?.notificationKind !== 'partner_order');
    if (orderItems.length > 0) markPartnerMallOrdersAsConfirmed(orderItems);
    if (scheduleItems.length > 0) await markSchedulesAsConfirmed(scheduleItems);
  };

  const handleConfirmScheduleNotice = async (item) => {
    if (!item) return;
    await markBellNotificationsAsConfirmed([item]);
    if (unreadBellNotifications.length <= 1) {
      setIsScheduleNoticeOpen(false);
    }
  };

  const handleCloseScheduleNotice = async () => {
    if (unreadBellNotifications.length > 0) {
      await markBellNotificationsAsConfirmed(unreadBellNotifications);
    }
    setIsScheduleNoticeOpen(false);
  };

  const handleConfirmAllScheduleNotices = async (listToConfirm) => {
    if (!listToConfirm || listToConfirm.length === 0) return;
    await markBellNotificationsAsConfirmed(listToConfirm);
    setIsScheduleNoticeOpen(false);
  };

  const handleActivityAction = (act) => {
    if (!act) return;
    const sub = String(act.subCategory || '');
    const cat = String(act.category || '');
    const title = String(act.title || '');
    const type = String(act.type || '');
    const targetId = act.targetId || act.rawId || act.id;

    // 1. 매출전표 (전표등록 / 변경 / 삭제)
    if (sub.includes('매출') || title.includes('매출')) {
      const inv = (salesInvoices || []).find(si => String(si.id) === String(targetId));
      openSalesInvoice(inv || null);
      return;
    }

    // 2. 매입전표 (전표등록 / 변경 / 삭제)
    if (sub.includes('매입') || title.includes('매입')) {
      const inv = (purchaseInvoices || []).find(pi => String(pi.id) === String(targetId));
      openPurchaseInvoice(inv || null);
      return;
    }

    // 3. 수주서 (전표등록 / 변경 / 삭제)
    if (sub.includes('수주') || title.includes('수주')) {
      const ord = (salesOrders || []).find(so => String(so.id) === String(targetId));
      if (ord && isOrderEditLocked(ord)) {
        showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
        return;
      }
      setEditingOrder(ord || null);
      if (typeof setOrderingPartner === 'function') setOrderingPartner(null);
      setIsSalesOrderOpen(true);
      return;
    }

    // 3-1. 견적서 (전표등록 / 변경 / 삭제)
    if (sub.includes('견적') || cat.includes('견적') || title.includes('견적')) {
      const q = (quotations || []).find(item => String(item.id) === String(targetId));
      if (q) {
        setEditingQuotation(q);
        setIsQuotationOpen(true);
      } else {
        openQuotationManagement();
      }
      return;
    }

    // 4. 발주서 (전표등록 / 변경 / 삭제)
    if (sub.includes('발주') || title.includes('발주')) {
      setIsPurchaseOrderOpen(true);
      return;
    }

    // 5. 재고이동 (이동 / 변경 / 삭제)
    if (sub.includes('이동') || cat.includes('이동') || title.includes('이동')) {
      const moveDate = act.date || (typeof act.displayDate === 'string' && act.displayDate !== '-' ? act.displayDate : null);
      openInventoryTransfer(moveDate);
      return;
    }

    // 6. 재고조정 (조정 / 변경 / 삭제)
    if (sub.includes('조정') || cat.includes('조정') || title.includes('조정') || title.includes('실사')) {
      if (typeof setIsInventoryAdjustmentOpen === 'function') {
        setIsInventoryAdjustmentOpen(true);
      }
      return;
    }

    // 7. 거래처 (변경 / 삭제 / 등록)
    if (sub.includes('거래처') || title.includes('거래처')) {
      if (typeof setIsPartnerManagerOpen === 'function') {
        setIsPartnerManagerOpen(true);
      }
      return;
    }

    // 7-1. 창고 (등록 / 수정 / 삭제)
    if (sub.includes('창고') || title.includes('창고')) {
      if (typeof setIsWarehouseManagerOpen === 'function') {
        setIsWarehouseManagerOpen(true);
      }
      return;
    }

    // 7-2. 직원 (등록 / 수정 / 삭제)
    if (sub.includes('직원') || title.includes('직원')) {
      if (typeof setIsStaffManagerOpen === 'function') {
        setIsStaffManagerOpen(true);
      }
      return;
    }

    // 8. 품목 (변경 / 삭제 / 등록)
    if (sub.includes('품목') || title.includes('품목')) {
      if (typeof setIsProductManagerOpen === 'function') {
        setIsProductManagerOpen(true);
      }
      return;
    }

    // 기본 fallback
    if (cat.includes('전표') || type === '등록') {
      openSalesInvoice(null);
    } else if (cat.includes('이동')) {
      openInventoryTransfer(act.date || null);
    }
  };

  // Drag and Drop Handlers
  const [draggedWidgetId, setDraggedWidgetId] = useState(null);

  const handleDragStart = (e, widgetId) => {
    setDraggedWidgetId(widgetId);
    e.dataTransfer.setData('widgetId', widgetId);
    e.currentTarget.classList.add('dragging');
  };

  const handleDragEnd = (e) => {
    e.currentTarget.classList.remove('dragging');
    setDraggedWidgetId(null);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e, targetWidgetId) => {
    e.preventDefault();
    if (!draggedWidgetId || draggedWidgetId === targetWidgetId) return;

    const newWidgets = [...dashboardConfig.widgets];
    const draggedIndex = newWidgets.indexOf(draggedWidgetId);
    const targetIndex = newWidgets.indexOf(targetWidgetId);

    if (draggedIndex !== -1 && targetIndex !== -1) {
      // Swap the widgets & auto-persist user's final layout
      newWidgets[draggedIndex] = targetWidgetId;
      newWidgets[targetIndex] = draggedWidgetId;
      setDashboardConfig({ ...dashboardConfig, widgets: newWidgets });
      saveMobileDashboardSettings(currentUserRef.current, { widgets: newWidgets, hasSavedLayout: true });
    }
  };

  const renderWidget = (widgetId, spanClass = 'grid-span-2') => {
    if (!widgetId) return <div className={`dashboard-widget empty-slot ${spanClass}`}></div>;

    const safeDate = selectedDate instanceof Date ? selectedDate : (selectedDate ? new Date(selectedDate) : new Date());
    const dateStr = safeDate.toISOString().split('T')[0];

    if (widgetId?.toLowerCase() === 'schedule') {
      return (
        <div 
          key="schedule-widget" 
          className={`dashboard-widget ${draggedWidgetId === 'Schedule' ? 'dragging' : ''} ${spanClass} ${!isDashboardLocked ? 'editable-mode' : ''}`}
          style={{ height: `${widgetRowHeight}px`, minHeight: `${widgetRowHeight}px`, maxHeight: `${widgetRowHeight}px`, overflow: 'hidden' }}
          draggable={!isDashboardLocked}
          onDragStart={(e) => handleDragStart(e, 'Schedule')}
          onDragEnd={handleDragEnd}
          onDragOver={handleDragOver}
          onDrop={(e) => handleDrop(e, 'Schedule')}
        >
          <ScheduleSidebar 
            selectedDate={selectedDate} 
            onDateSelect={setSelectedDate}
            schedules={schedules} 
            setSchedules={setSchedules} 
            currentUser={currentUser} 
            scheduleTypes={scheduleTypes}
            hiddenScheduleTypes={hiddenScheduleTypes}
            onAdd={() => { if (requireMenuAccess('일정', '일정 추가')) setIsScheduleRegistrationOpen(true); }}
            onAddOrder={() => { if (requireMenuAccess('수주', '수주 등록')) { setEditingOrder(null); setOrderingPartner(null); setIsSalesOrderOpen(true); } }}
            isDashboardLocked={isDashboardLocked}
            onOpenScheduleDetail={handleOpenScheduleDetail}
            onCopy={(s) => {
              setCopiedSchedule(s);
              alert('일정이 복사되었습니다. 달력에서 날짜 선택 후 Ctrl+V를 누르면 붙여넣기 됩니다.');
            }}
            onEdit={(s) => { if (requireMenuAccess('일정', '일정 수정')) { setEditingSchedule(s); setIsScheduleRegistrationOpen(true); } }}
            onDelete={async (id) => {
              console.log("onDelete triggered. Target ID:", id, "Type:", typeof id);
              const nextSchedules = schedules.filter(s => String(s.id) !== String(id));
              setSchedules(nextSchedules);
              
              try {
                const companyId = currentUser?.companyId || 'default';
                const docRef = doc(db, 'companies', companyId, 'schedules', String(id));
                console.log(`Attempting Firestore delete for path: companies/${companyId}/schedules/${id}`);
                await deleteDoc(docRef);
                await saveBundle(companyId, 'schedules', nextSchedules);
                showToast('일정이 삭제되었습니다.', 'success');
              } catch (err) {
                console.error("Firestore Delete Error:", err);
                alert('삭제 중 오류가 발생했습니다. (네트워크 상태 확인 필요)');
              }
            }}
          />
        </div>
      );
    }

    return (
      <div 
        key={widgetId} 
        className={`dashboard-widget summary-widget ${draggedWidgetId === widgetId ? 'dragging' : ''} ${spanClass} ${!isDashboardLocked ? 'editable-mode' : ''}`}
        style={{ height: `${widgetRowHeight}px`, minHeight: `${widgetRowHeight}px`, maxHeight: `${widgetRowHeight}px`, overflow: 'hidden' }}
        draggable={!isDashboardLocked}
        onDragStart={(e) => handleDragStart(e, widgetId)}
        onDragEnd={handleDragEnd}
        onDragOver={handleDragOver}
        onDrop={(e) => handleDrop(e, widgetId)}
      >
        <div className="widget-header" style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '10px', 
          cursor: isDashboardLocked ? 'default' : 'grab' 
        }}>
          {widgetId === 'Inventory' && <Package size={20} color="#3b82f6" />}
          {widgetId === 'Sales' && <TrendingUp size={20} color="#10b981" />}
          {widgetId === 'Purchase' && <ShoppingCart size={20} color="#f59e0b" />}
          {widgetId === 'Partners' && <Users size={20} color="#8b5cf6" />}
          {widgetId === 'Warehouses' && <Home size={20} color="#ec4899" />}
          {widgetId === 'OrderReport' && <ShoppingCart size={20} color="#3b82f6" />}
          {widgetId === 'CashReport' && <BarChart2 size={20} color="#10b981" />}
          {widgetId === 'Favorites' && <Star size={20} color="#f59e0b" fill="#f59e0b" />}
          <h3 style={{ flex: 1 }}>{
            widgetId === 'Inventory' ? '재고 현황' :
            widgetId === 'Sales' ? '매출 현황' :
            widgetId === 'Purchase' ? '매입 현황' :
            widgetId === 'Partners' ? '거래처 현황' :
            widgetId === 'Warehouses' ? '최근 처리 현황' : 
            widgetId === 'OrderReport' ? '수주 보고' :
            widgetId === 'CashReport' ? '입출금 보고' :
            widgetId === 'Favorites' ? '자주 찾는 메뉴' : widgetId
          }</h3>
          
          {/* 자세히 보기 버튼 이동 */}
          {(() => {
            const widgetMorePermMap = {
              Inventory: '재고보고서',
              Sales: '종합매출보고서',
              Purchase: '매입원장',
              Partners: '거래처등록/관리',
              Warehouses: '최근 처리 현황 보고서',
              OrderReport: '수주보고서',
              CashReport: '입출금보고서',
              Favorites: null
            };
            if (!Object.prototype.hasOwnProperty.call(widgetMorePermMap, widgetId)) return null;
            const reqPerm = widgetMorePermMap[widgetId];
            if (reqPerm && !hasMenuPermission(currentUser, reqPerm)) return null;
            return (
              <button 
                className="widget-header-more-btn" 
                onClick={(e) => {
                  e.stopPropagation();
                  if (widgetId === 'Inventory') openInventoryReport('일자별');
                  if (widgetId === 'Sales') { if (requireMenuAccess('종합매출보고서', '종합매출보고서')) setIsSalesReportOpen(true); }
                  if (widgetId === 'Purchase') openPurchaseLedger();
                  if (widgetId === 'Partners') { if (requireMenuAccess('거래처등록/관리', '거래처 관리')) setIsPartnerManagerOpen(true); }
                  if (widgetId === 'Warehouses') { if (requireMenuAccess('최근 처리 현황 보고서', '최근 처리 현황')) setIsRecentActivityModalOpen(true); }
                  if (widgetId === 'OrderReport') { if (requireMenuAccess('수주보고서', '수주보고서')) setIsOrderReportOpen(true); }
                  if (widgetId === 'CashReport') openCashReport('결산');
                  if (widgetId === 'Favorites') setIsFavoriteSettingsOpen(true);
                }}
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  color: '#3b82f6',
                  background: '#eff6ff',
                  border: 'none',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                  whiteSpace: 'nowrap'
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#dbeafe'}
                onMouseLeave={e => e.currentTarget.style.background = '#eff6ff'}
              >
                자세히 보기
              </button>
            );
          })()}

          {widgetId === 'Favorites' && (
            <button 
              className="btn-icon-only" 
              onClick={(e) => { e.stopPropagation(); setIsFavoriteSettingsOpen(true); }}
              style={{ padding: '4px', background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', } }
            >
              <SettingsIcon size={16} />
            </button>
          )}
        </div>
        <div className="widget-content" style={{ height: 'calc(100% - 40px)', overflowY: 'auto' }}>
          {(() => {
            try {
              return (
                <>
                  {widgetId === 'Favorites' && (
            <div className="favorites-grid-wrapper" style={{ padding: '4px 0' }}>
              <div className="favorites-grid" style={{ 
                display: 'grid', 
                gridTemplateColumns: 'repeat(4, 1fr)', gap: '2px',
                rowGap: '12px'
              }}>
                {Array.from({ length: MAX_FAVORITE_MENUS }).map((_, idx) => {
                  const menuId = (favoriteMenus || [])[idx];
                  const menu = (menuId && canAccessMenuId(currentUser, menuId)) ? [
                    { id: 'staff', name: '직원 관리', icon: <Users size={20} />, action: () => setIsStaffManagerOpen(true) },
                    { id: 'warehouse', name: '창고 관리', icon: <Home size={20} />, action: () => setIsWarehouseManagerOpen(true) },
                    { id: 'partner', name: '거래처 관리', icon: <UserPlus size={20} />, action: () => setIsPartnerManagerOpen(true) },
                    { id: 'product', name: '품목 관리', icon: <Package size={20} />, action: () => setIsProductManagerOpen(true) },
                    { id: 'loading_request', name: '상차 요청서', icon: <Send size={20} />, action: openLoadingRequest },
                    { id: 'unloading_request', name: '하차 요청서', icon: <Package size={20} />, action: openUnloadingRequest },
                    { id: 'return_request', name: '반품 요청서', icon: <RotateCcw size={20} />, action: openReturnRequest },
                    { id: 'return_intake', name: '반품·손실 통합 접수/이관', icon: <ClipboardList size={20} />, action: () => openReturnIntake() },
                    { id: 'return_invoice', name: '반품 전표 발행', icon: <Shield size={20} />, action: openReturnInvoice },
                    { id: 'return_analytics', name: '기간별 반품·손실 현황', icon: <BarChart2 size={20} />, action: openReturnAnalytics },
                    { id: 'account', name: '계좌 관리', icon: <CreditCard size={20} />, action: () => setIsAccountManagerOpen(true) },
                    { id: 'schedule', name: '일정 추가', icon: <CalendarIcon size={20} />, action: () => setIsScheduleRegistrationOpen(true) },
                    { id: 'purchase_invoice', name: '매입 전표', icon: <FileInput size={20} />, action: () => openPurchaseInvoice() },
                    { id: 'purchase_ledger', name: '매입 관리', icon: <FileText size={20} />, action: () => openPurchaseLedger() },
                    { id: 'purchase_order', name: '발주 등록', icon: <Send size={20} />, action: () => setIsPurchaseOrderOpen(true) },
                    { id: 'sales_invoice', name: '매출 전표', icon: <FileOutput size={20} />, action: () => openSalesInvoice() },
                    { id: 'sales_invoice_list', name: '매출전표내역', icon: <List size={20} />, action: () => openSalesInvoiceList() },
                    { id: 'sales_ledger', name: '매출 원장', icon: <List size={20} />, action: () => openSalesLedger() },
                    { id: 'sales_order', name: '수주 등록', icon: <ShoppingCart size={20} />, action: () => { setEditingOrder(null); setOrderingPartner(null); setIsSalesOrderOpen(true); }, highlight: true },
                    { id: 'cash_report_1', name: '결산 보고', icon: <BarChart2 size={20} />, action: () => openCashReport('결산') },
                    { id: 'cash_report_2', name: '입출금 현황', icon: <TrendingUp size={20} />, action: () => openCashReport('일자별') },
                    { id: 'sales_report', name: '매출 보고', icon: <BarChart2 size={20} />, action: () => setIsSalesReportOpen(true) },
                    { id: 'inventory_report_1', name: '일자별 재고이동', icon: <Box size={20} />, action: () => openInventoryReport('일자별') },
                    { id: 'inventory_report_2', name: '최종 재고', icon: <Box size={20} />, action: () => openInventoryReport('최종') },
                    { id: 'receivables', name: '미수금 보고', icon: <DollarSign size={20} />, action: () => setIsReceivablesReportOpen(true) },
                    { id: 'edit_delete', name: '수정삭제 보고', icon: <FileSearch size={20} />, action: () => setIsEditDeleteReportOpen(true) },
                    { id: 'staff_perf', name: '직원 실적', icon: <TrendingUp size={20} />, action: () => setIsStaffPerformanceReportOpen(true) },
                    { id: 'tax_report', name: '부가세 보고', icon: <Percent size={20} />, action: () => setIsTaxReportOpen(true) },
                    { id: 'expense', name: '경비 등록', icon: <DollarSign size={20} />, action: () => setIsExpenseRegistrationOpen(true) },
                    { id: 'data_manager', name: '데이터 관리', icon: <Database size={20} />, action: () => setIsDataManagerOpen(true) },
                    { id: 'settings', name: '환경 설정', icon: <SettingsIcon size={20} />, action: () => setIsSettingsOpen(true) },
                  ].find(m => m.id === menuId) : null;

                  if (!menu) return (
                    <div key={idx} className="favorite-item empty" style={{ 
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '4px'
                    }}>
                      <div style={{
                        width: '42px',
                        height: '42px',
                        border: '1px dashed #cbd5e1',
                        backgroundColor: '#fcfcfc',
                        borderRadius: '10px'
                      }} />
                    </div>
                  );

                  return (
                    <button 
                      key={idx} 
                      className="favorite-item-v2" 
                      style={{ 
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'flex-start',
                        gap: '4px',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        padding: '2px 0',
                        transition: 'all 0.2s'
                      }} 
                      onClick={menu.action}
                    >
                      <div className="menu-icon-box" style={{ 
                        width: '42px',
                        height: '42px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        background: menu.highlight ? 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)' : '#f8fafc',
                        border: menu.highlight ? '1px solid #3b82f6' : '1px solid #e2e8f0',
                        borderRadius: '10px',
                        color: menu.highlight ? '#1d4ed8' : '#64748b',
                        boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
                      }}>
                        {menu.icon}
                      </div>
                      <span className="menu-label" style={{ 
                        fontSize: '0.7rem', 
                        fontWeight: '700',
                        color: menu.highlight ? '#1d4ed8' : '#334155',
                        textAlign: 'center',
                        lineHeight: '1.15',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: '100%'
                      }}>
                        {menu.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {widgetId === 'Inventory' && (() => {
            let discrepancyCount = 0;
            (warehouses || []).forEach(w => {
              (products || []).forEach(p => {
                const bookStock = (p.initialStock || 0) + ((inventory || {})[w.name]?.[p.name] || 0);
                const physStock = (physicalInventory || {})[w.name]?.[p.name];
                if (physStock !== undefined && physStock !== bookStock) {
                   discrepancyCount++;
                }
              });
            });
            
            return (
              <div className="summary-stat" onClick={() => setIsInventoryMismatchOpen(true)} style={{ cursor: 'pointer' }}>
                <div className="stat-item">
                  <span className="stat-label">총 품목 수</span>
                  <span className="stat-value">{(products || []).length}개</span>
                </div>
                <div className="stat-item">
                  <span className="stat-label">카테고리</span>
                  <span className="stat-value">{(categories || []).length}개</span>
                </div>
                <div className="stat-item" style={{ 
                  backgroundColor: discrepancyCount > 0 ? '#fef2f2' : 'transparent', 
                  borderRadius: '6px', 
                  padding: '2px 6px',
                  border: discrepancyCount > 0 ? '1px solid #fee2e2' : 'none'
                }}>
                  <span className="stat-label" style={{ color: discrepancyCount > 0 ? '#dc2626' : '#64748b', fontWeight: discrepancyCount > 0 ? 700 : 500 }}>재고 불일치</span>
                  <span className="stat-value" style={{ color: discrepancyCount > 0 ? '#dc2626' : '#475569', fontWeight: discrepancyCount > 0 ? 800 : 600 }}>{discrepancyCount}건</span>
                </div>
              </div>
            );
          })()}
          {widgetId === 'Sales' && (() => {
            const currentOrderDateStr = dateStr;
            const isRestrictedStaff = isStaffRestricted(currentUser);
            const salesTargetStaff = isRestrictedStaff ? (currentUser?.name || 'all') : 'all';

            const dayStats = computeDailyOrderStats({
              salesOrders,
              salesInvoices,
              dateStr: currentOrderDateStr,
              selectedStaff: salesTargetStaff,
              currentUser,
              partners,
              products,
              isRestricted: isRestrictedStaff
            });

            // 1. 수주받은 전체 매출 금액
            const totalOrderAmount = dayStats.totalAmount;
            // 2. 수주받은 주문 건수 (삭제/취소 제외, 상차목록과 동일 기준)
            const totalOrderCount = dayStats.totalCount;
            // 3. 매출전표 발행완료 건수
            const completedOrderCount = dayStats.completedCount;

            // 최대치 계산 (동적 스케일링)
            const dailyAmountSums = {};
            const dailyOrderCounts = {};
            
            (salesOrders || []).forEach(o => {
              if (!isActiveSalesOrder(o)) return;
              const oDate = getNormalizedOrderDate(o) || o.date;
              if (!oDate) return;
              dailyAmountSums[oDate] = (dailyAmountSums[oDate] || 0) + getSalesOrderTotalAmount(o, products);
              dailyOrderCounts[oDate] = (dailyOrderCounts[oDate] || 0) + 1;
            });

            const maxAmountLimit = Math.max(...Object.values(dailyAmountSums), totalOrderAmount, 100000);
            const maxCountLimit = Math.max(...Object.values(dailyOrderCounts), totalOrderCount, 5);

            // 퍼센트율 계산 (값이 있으면 최소 12% 높이 보장)
            const amountPercent = totalOrderAmount > 0
              ? Math.max(12, Math.min((totalOrderAmount / maxAmountLimit) * 100, 100))
              : 0;
            const countPercent = totalOrderCount > 0
              ? Math.max(12, Math.min((totalOrderCount / maxCountLimit) * 100, 100))
              : 0;
            const completePercent = completedOrderCount > 0
              ? Math.max(12, Math.min((completedOrderCount / maxCountLimit) * 100, 100))
              : 0;

            // 금액 축약 포맷팅
            const formatAmount = (num) => {
              if (num >= 100000000) return `${(num / 100000000).toFixed(1)}억`;
              if (num >= 10000) return `${(num / 10000).toFixed(0)}만`;
              return `${num.toLocaleString()}`;
            };

            return (
              <div className="sales-chart-widget" style={{ display: 'flex', flexDirection: 'column', gap: '14px', width: '100%', padding: '4px 0' }}>
                {/* 차트 영역 */}
                <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'flex-end', height: '110px', padding: '10px 0 4px', borderBottom: '1px solid #f1f5f9', position: 'relative' }}>
                  
                  {/* Bar 1: 수주 금액 */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', cursor: hasMenuPermission(currentUser, '수주') ? 'pointer' : 'default' }} title={`전체 수주금액: ${totalOrderAmount.toLocaleString()}원`} onClick={() => { if (hasMenuPermission(currentUser, '수주')) openOrderList(salesTargetStaff, null, 'waiting', 'list'); }}>
                    <div style={{ width: '24px', height: '80px', backgroundColor: '#f1f5f9', borderRadius: '12px', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                      <div style={{ width: '100%', height: `${amountPercent}%`, background: 'linear-gradient(to top, #3b82f6, #6366f1)', borderRadius: '12px', transition: 'height 0.5s ease-out' }} />
                    </div>
                    <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#3b82f6' }}>{formatAmount(totalOrderAmount)}원</span>
                  </div>

                  {/* Bar 2: 주문 건수 */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', cursor: hasMenuPermission(currentUser, '수주') ? 'pointer' : 'default' }} title={`수주 주문건수: ${totalOrderCount}건`} onClick={() => { if (hasMenuPermission(currentUser, '수주')) openOrderList(salesTargetStaff, null, 'waiting', 'list'); }}>
                    <div style={{ width: '24px', height: '80px', backgroundColor: '#f1f5f9', borderRadius: '12px', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                      <div style={{ width: '100%', height: `${countPercent}%`, background: 'linear-gradient(to top, #10b981, #059669)', borderRadius: '12px', transition: 'height 0.5s ease-out' }} />
                    </div>
                    <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#10b981' }}>{totalOrderCount}건</span>
                  </div>

                  {/* Bar 3: 완료 건수 */}
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', cursor: hasMenuPermission(currentUser, '수주') ? 'pointer' : 'default' }} title={`전표 발행완료: ${completedOrderCount}건`} onClick={() => { if (hasMenuPermission(currentUser, '수주')) openOrderList(salesTargetStaff, null, 'completed', 'list'); }}>
                    <div style={{ width: '24px', height: '80px', backgroundColor: '#f1f5f9', borderRadius: '12px', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                      <div style={{ width: '100%', height: `${completePercent}%`, background: 'linear-gradient(to top, #f59e0b, #d97706)', borderRadius: '12px', transition: 'height 0.5s ease-out' }} />
                    </div>
                    <span style={{ fontSize: '0.65rem', fontWeight: 800, color: '#f59e0b' }}>{completedOrderCount}건</span>
                  </div>

                </div>

                {/* 라벨 설명 행 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b' }}>수주금액</div>
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b' }}>주문건수</div>
                  <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748b' }}>완료건수</div>
                </div>

                {/* 하단 액션 버튼 */}
                {hasMenuPermission(currentUser, '수주') && (
                  <button 
                    className="btn-primary" 
                    style={{ width: '100%', justifyContent: 'center', gap: '8px', padding: '8px', fontSize: '0.8rem' }} 
                    onClick={() => { setEditingOrder(null); setOrderingPartner(null); setIsSalesOrderOpen(true); }}
                  >
                    <ShoppingCart size={14} /> 수주 등록
                  </button>
                )}
              </div>
            );
          })()}
          {widgetId === 'Purchase' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">선택일 매입</span>
                <span className="stat-value">{(purchaseInvoices || []).filter(inv => inv.date === dateStr).reduce((acc, inv) => acc + (inv.totalAmount || 0), 0).toLocaleString()}원</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">진행 중 발주</span>
                <span className="stat-value">{(purchaseOrders || []).filter(o => o.status === '진행중').length}건</span>
              </div>
            </div>
          )}
          {widgetId === 'Partners' && (() => {
            const list = Array.isArray(partners) ? partners : [];
            const activePartners = list.filter(p => !p.hideOrderInfo);
            const salesCount = activePartners.filter(p => p.type === '매출처').length;
            const purchaseCount = activePartners.filter(p => p.type === '매입처').length;
            const mixedCount = activePartners.filter(p => p.type === '매입매출처' || p.type === '혼합').length;

            const thirtyDaysAgo = new Date();
            thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
            const thirtyDaysAgoDateStr = thirtyDaysAgo.toISOString().split('T')[0];

            // 최근 1개월 신규 거래처
            const newCount = activePartners.filter(p => {
              if (p.createdAt) return new Date(p.createdAt) >= thirtyDaysAgo;
              if (typeof p.id === 'number' && p.id > 1700000000000) return new Date(p.id) >= thirtyDaysAgo;
              if (p.updatedAt) return new Date(p.updatedAt) >= thirtyDaysAgo;
              return false;
            }).length;

            // 최근 1개월 거래 발생 거래처 Set
            const recentSet = new Set();
            const checkInv = (inv) => {
              const d = inv.date || inv.invoiceDate || (inv.createdAt ? inv.createdAt.split('T')[0] : '');
              if (d && d >= thirtyDaysAgoDateStr) {
                if (inv.partner) recentSet.add(inv.partner.trim());
                if (inv.partnerName) recentSet.add(inv.partnerName.trim());
                if (inv.partnerId) recentSet.add(String(inv.partnerId));
              }
            };
            (salesInvoices || []).forEach(checkInv);
            (purchaseInvoices || []).forEach(checkInv);
            (salesOrders || []).forEach(checkInv);
            (purchaseOrders || []).forEach(checkInv);

            // 최근 1개월 거래 없는 거래처
            const noTxCount = activePartners.filter(p => {
              const pName = (p.name || '').trim();
              const pId = String(p.id || '');
              return !(pName && recentSet.has(pName)) && !(pId && recentSet.has(pId));
            }).length;

            const handleOpenWithFilter = (filterType) => {
              setPartnerInitialFilter(filterType);
              setIsPartnerManagerOpen(true);
            };

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '2px 0' }}>
                {/* Top: 총 거래처 */}
                <div 
                  onClick={() => handleOpenWithFilter('all')}
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'space-between', 
                    alignItems: 'center', 
                    padding: '8px 12px', 
                    backgroundColor: '#f8fafc', 
                    borderRadius: '8px', 
                    border: '1px solid #e2e8f0',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#eff6ff'}
                  onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#f8fafc'}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Users size={16} color="#6366f1" />
                    <span style={{ fontSize: '0.85rem', fontWeight: 800, color: '#1e293b' }}>총 거래처</span>
                  </div>
                  <span style={{ fontSize: '1.15rem', fontWeight: 900, color: '#4f46e5' }}>
                    {list.length}<span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#64748b', marginLeft: '2px' }}>개</span>
                  </span>
                </div>

                {/* Grid: 매출처, 매입처, 매입매출처 */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                  <div 
                    onClick={() => handleOpenWithFilter('매출처')}
                    style={{ 
                      display: 'flex', 
                      flexDirection: 'column', 
                      alignItems: 'center', 
                      padding: '6px 4px', 
                      backgroundColor: '#fff', 
                      border: '1px solid #fee2e2', 
                      borderRadius: '8px', 
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#fef2f2'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#fff'}
                  >
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#dc2626' }}>매출처</span>
                    <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#b91c1c', marginTop: '2px' }}>
                      {salesCount}<span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#991b1b' }}>개</span>
                    </span>
                  </div>

                  <div 
                    onClick={() => handleOpenWithFilter('매입처')}
                    style={{ 
                      display: 'flex', 
                      flexDirection: 'column', 
                      alignItems: 'center', 
                      padding: '6px 4px', 
                      backgroundColor: '#fff', 
                      border: '1px solid #dbeafe', 
                      borderRadius: '8px', 
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#eff6ff'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#fff'}
                  >
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#2563eb' }}>매입처</span>
                    <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#1d4ed8', marginTop: '2px' }}>
                      {purchaseCount}<span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#1e40af' }}>개</span>
                    </span>
                  </div>

                  <div 
                    onClick={() => handleOpenWithFilter('매입매출처')}
                    style={{ 
                      display: 'flex', 
                      flexDirection: 'column', 
                      alignItems: 'center', 
                      padding: '6px 4px', 
                      backgroundColor: '#fff', 
                      border: '1px solid #dcfce7', 
                      borderRadius: '8px', 
                      cursor: 'pointer',
                      transition: 'all 0.15s'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#f0fdf4'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#fff'}
                  >
                    <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#16a34a' }}>매입매출처</span>
                    <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#15803d', marginTop: '2px' }}>
                      {mixedCount}<span style={{ fontSize: '0.68rem', fontWeight: 600, color: '#166534' }}>개</span>
                    </span>
                  </div>
                </div>

                {/* Bottom Stats: 최근 1개월 신규 & 최근 1개월 미거래 */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  <div 
                    onClick={() => handleOpenWithFilter('newInMonth')}
                    style={{ 
                      display: 'flex', 
                      justifyContent: 'space-between', 
                      alignItems: 'center', 
                      padding: '6px 8px', 
                      backgroundColor: '#f0fdfa', 
                      border: '1px solid #ccfbf1', 
                      borderRadius: '8px',
                      cursor: 'pointer'
                    }}
                  >
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#0d9488' }}>1개월 신규</span>
                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#0f766e' }}>+{newCount}개</span>
                  </div>

                  <div 
                    onClick={() => handleOpenWithFilter('noTransactionInMonth')}
                    style={{ 
                      display: 'flex', 
                      justifyContent: 'space-between', 
                      alignItems: 'center', 
                      padding: '6px 8px', 
                      backgroundColor: '#fffbeb', 
                      border: '1px solid #fef3c7', 
                      borderRadius: '8px',
                      cursor: 'pointer'
                    }}
                  >
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#d97706' }}>1개월 미거래</span>
                    <span style={{ fontSize: '0.82rem', fontWeight: 900, color: '#b45309' }}>{noTxCount}개</span>
                  </div>
                </div>
              </div>
            );
          })()}
          {widgetId === 'Warehouses' && (() => {
            const canViewRecentActivity = currentUser?.role === 'super_admin' || 
              currentUser?.role === 'admin' || 
              currentUser?.userId === 'admin' || 
              currentUser?.permissions?.['최근 처리 현황'] === true || 
              currentUser?.viewRecentActivity === true;

            if (!canViewRecentActivity) {
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '140px', color: '#94a3b8', fontSize: '0.85rem', gap: '8px', textAlign: 'center', padding: '10px' }}>
                  <AlertTriangle size={22} color="#f59e0b" />
                  <span>직원 관리 메뉴의 권한 설정에서<br/><strong style={{ color: '#eab308' }}>'최근 처리 현황'</strong> 권한 허용이 필요합니다.</span>
                </div>
              );
            }

            const sortedActivities = buildEditDeleteActivities({
              activityLogs: actionLogs,
              inventoryAdjustments,
              salesInvoices,
              purchaseInvoices,
              salesOrders,
              purchaseOrders,
              quotations,
              companyId: currentUser?.companyId,
              deletedActivityIds,
              retentionPeriod: activityRetentionPeriod
            });

            const widgetStaffList = ['전체', ...Array.from(new Set(sortedActivities.map(a => a.user).filter(Boolean)))];
            const activeWidgetCategory = (recentActivityWidgetCategory === '변경' || recentActivityWidgetCategory === '삭제')
              ? recentActivityWidgetCategory
              : '전체';

            const filteredInWidget = sortedActivities.filter(act => {
              if (activeWidgetCategory === '변경' && act.category !== '변경' && act.type !== '수정' && act.type !== '변경' && act.type !== '조정') return false;
              if (activeWidgetCategory === '삭제' && act.category !== '삭제' && act.type !== '삭제') return false;
              if (recentActivityWidgetStaff !== '전체' && act.user !== recentActivityWidgetStaff) return false;
              return true;
            }).slice(0, 5);

            const widgetCategories = ['전체', '변경', '삭제'];

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                {/* Category Buttons & Staff Dropdown Filter */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', overflowX: 'auto', paddingBottom: '2px' }}>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {widgetCategories.map(cat => (
                      <button
                        key={cat}
                        onClick={(e) => { e.stopPropagation(); setRecentActivityWidgetCategory(cat); }}
                        style={{
                          padding: '3px 8px',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          borderRadius: '6px',
                          border: 'none',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          backgroundColor: activeWidgetCategory === cat ? '#3b82f6' : '#f1f5f9',
                          color: activeWidgetCategory === cat ? '#ffffff' : '#64748b',
                          transition: 'all 0.15s'
                        }}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  {widgetStaffList.length > 2 && (
                    <select
                      value={recentActivityWidgetStaff}
                      onChange={(e) => { e.stopPropagation(); setRecentActivityWidgetStaff(e.target.value); }}
                      style={{
                        padding: '2px 4px',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        color: recentActivityWidgetStaff === '전체' ? '#64748b' : '#2563eb',
                        outline: 'none',
                        cursor: 'pointer'
                      }}
                    >
                      {widgetStaffList.map(s => (
                        <option key={s} value={s}>{s === '전체' ? '전체직원' : s}</option>
                      ))}
                    </select>
                  )}
                </div>

                {/* List Items */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '155px', overflowY: 'auto' }}>
                  {filteredInWidget.length === 0 ? (
                    <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '0.78rem' }}>
                      전표 변경 또는 삭제 내역이 없습니다.
                    </div>
                  ) : (
                    filteredInWidget.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => handleActivityAction(item)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '6px 8px',
                          borderRadius: '6px',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #f1f5f9',
                          cursor: 'pointer',
                          fontSize: '0.75rem',
                          transition: 'background-color 0.15s'
                        }}
                        className="widget-hover-row"
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                          <span style={{
                            padding: '1px 5px',
                            borderRadius: '4px',
                            fontSize: '0.65rem',
                            fontWeight: 800,
                            backgroundColor: item.badgeBg,
                            color: item.badgeColor,
                            flexShrink: 0
                          }}>
                            {item.type}
                          </span>
                          <span style={{ fontWeight: 700, color: '#1e293b', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                            {item.title}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <span style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '2px',
                            color: item.user === '시스템' ? '#64748b' : '#1d4ed8',
                            backgroundColor: item.user === '시스템' ? '#f1f5f9' : '#eff6ff',
                            border: item.user === '시스템' ? '1px solid #e2e8f0' : '1px solid #bfdbfe',
                            padding: '1px 5px',
                            borderRadius: '4px',
                            fontSize: '0.65rem',
                            fontWeight: 750
                          }}
                          title={`실행 직원: ${item.user}`}
                          >
                            <User size={10} style={{ flexShrink: 0 }} />
                            {item.user}
                          </span>
                          <span style={{ color: '#94a3b8', fontSize: '0.68rem' }}>{item.date.substring(5)}</span>
                          {checkActivityDeletePermission() && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteActivityRecord(item);
                              }}
                              style={{
                                background: 'none',
                                border: 'none',
                                color: '#ef4444',
                                cursor: 'pointer',
                                padding: '2px',
                                display: 'flex',
                                alignItems: 'center',
                                opacity: 0.75
                              }}
                              title="이력 삭제"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()}
          {widgetId === 'OrderReport' && (() => {
            const isAdmin = currentUser?.role === 'super_admin' || currentUser?.role === 'admin';
            const canViewAllOrders = isAdmin || currentUser?.viewOtherWarehouseOrders === true;
            
            const selectedDateOrders = (salesOrders || []).filter(o => {
              const isDate = o.date === dateStr;
              if (!isDate) return false;
              return canViewAllOrders || o.manager === currentUser?.name;
            });
            
            const managerStats = {};
            selectedDateOrders.forEach(order => {
              const managerName = order.manager || '미지정';
              let qtySum = 0;
              if (order.items && Array.isArray(order.items)) {
                qtySum = order.items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
              } else if (order.itemsText) {
                const tokens = order.itemsText.trim().split(/[\s\n]+/);
                tokens.forEach(token => {
                  const match = token.match(/^(.+?)(\d+)$/);
                  if (match) qtySum += parseInt(match[2], 10) || 0;
                });
              }
              
              if (!managerStats[managerName]) {
                managerStats[managerName] = {
                  manager: managerName,
                  warehouse: (staffList || []).find(s => s.name === managerName)?.warehouse || '미지정',
                  totalQty: 0,
                  orderCount: 0
                };
              }
              managerStats[managerName].totalQty += qtySum;
              managerStats[managerName].orderCount += 1;
            });
            
            const statsList = Object.values(managerStats);
            
            if (statsList.length === 0) {
              return (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100px', color: '#94a3b8', fontSize: '0.9rem' }}>
                  선택한 날짜에 등록된 수주가 없습니다.
                </div>
              );
            }
            
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', maxHeight: '200px', overflowY: 'auto', paddingRight: '4px' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(226, 232, 240, 0.1)', color: '#475569', textAlign: 'left' }}>
                      <th style={{ padding: '6px 8px', fontWeight: 600 }}>담당자 (창고)</th>
                      <th style={{ padding: '6px 8px', fontWeight: 600, textAlign: 'right' }}>수주수량 (건수)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {statsList.map((stat, idx) => (
                      <tr 
                        key={idx} 
                        onClick={() => {
                          setOrderListSelectedStaff(stat.manager);
                          setIsOrderListOpen(true);
                        }}
                        style={{ 
                          borderBottom: '1px solid rgba(226, 232, 240, 0.05)', 
                          cursor: 'pointer',
                          transition: 'background-color 0.2s'
                        }}
                        className="widget-hover-row"
                      >
                        <td style={{ padding: '8px', color: '#334155', fontWeight: 500 }}>
                          {stat.manager} <span style={{ fontSize: '0.75rem', color: '#64748b', marginLeft: '4px' }}>({stat.warehouse})</span>
                        </td>
                        <td style={{ padding: '8px', textAlign: 'right', color: '#2563eb', fontWeight: 700 }}>
                          {stat.totalQty.toLocaleString()}개 <span style={{ fontSize: '0.75rem', color: '#64748b', marginLeft: '4px' }}>({stat.orderCount}건)</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
          {widgetId === 'CashReport' && (() => {
            let cashTotal = 0;
            let accountTotal = 0;
            let cardTotal = 0;
            let billTotal = 0;
            let totalDeposit = 0;

            (salesInvoices || []).filter(inv => inv.date === dateStr).forEach(inv => {
              let pCash = 0, pAccount = 0, pCard = 0, pBill = 0;
              if (inv.payments && typeof inv.payments === 'object') {
                pCash = Number(inv.payments.cash) || 0;
                pAccount = Number(inv.payments.account) || 0;
                pCard = Number(inv.payments.card) || 0;
                pBill = Number(inv.payments.bill) || 0;
              } else {
                const rec = Number(inv.receivedAmount) || 0;
                const method = inv.paymentMethod || 'cash';
                if (method === 'cash') pCash = rec;
                else if (method === 'account' || method === 'bank') pAccount = rec;
                else if (method === 'card') pCard = rec;
                else if (method === 'bill' || method === 'note') pBill = rec;
                else pCash = rec;
              }
              const invTotal = pCash + pAccount + pCard + pBill;
              cashTotal += pCash;
              accountTotal += pAccount;
              cardTotal += pCard;
              billTotal += pBill;
              totalDeposit += (invTotal > 0 ? invTotal : (Number(inv.receivedAmount) || 0));
            });

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                {/* 총입금 합계 강조 배너 */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '7px 12px',
                  backgroundColor: '#f0fdf4',
                  borderRadius: '8px',
                  border: '1px solid #bbf7d0'
                }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#166534' }}>총입금 합계</span>
                  <span style={{ fontSize: '0.95rem', fontWeight: 800, color: '#15803d' }}>
                    {totalDeposit.toLocaleString()}원
                  </span>
                </div>

                {/* 결제수단별 입금 합계 그리드 */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '6px'
                }}>
                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 10px',
                    backgroundColor: '#f8fafc',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    gap: '2px'
                  }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>현금입금</span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b', textAlign: 'right' }}>{cashTotal.toLocaleString()}원</span>
                  </div>

                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 10px',
                    backgroundColor: '#f8fafc',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    gap: '2px'
                  }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>계좌입금</span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b', textAlign: 'right' }}>{accountTotal.toLocaleString()}원</span>
                  </div>

                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 10px',
                    backgroundColor: '#f8fafc',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    gap: '2px'
                  }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>카드입금</span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b', textAlign: 'right' }}>{cardTotal.toLocaleString()}원</span>
                  </div>

                  <div style={{
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 10px',
                    backgroundColor: '#f8fafc',
                    borderRadius: '6px',
                    border: '1px solid #e2e8f0',
                    gap: '2px'
                  }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>어음입금</span>
                    <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b', textAlign: 'right' }}>{billTotal.toLocaleString()}원</span>
                  </div>
                </div>
              </div>
            );
          })()}
          {widgetId === 'CashBook' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">입금 합계</span>
                <span className="stat-value">0원</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">출금 합계</span>
                <span className="stat-value">0원</span>
              </div>
            </div>
          )}
          {widgetId === 'Expense' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">당월 경비 합계</span>
                <span className="stat-value">{(expenses || []).filter(e => e.date && e.date.startsWith(dateStr.substring(0, 7))).reduce((acc, e) => acc + (e.amount || 0), 0).toLocaleString()}원</span>
              </div>
            </div>
          )}
          {widgetId === 'Receivables' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">미수금 총액</span>
                <span className="stat-value">{(partners || []).reduce((acc, p) => acc + (p.receivables || 0), 0).toLocaleString()}원</span>
              </div>
            </div>
          )}
          {widgetId === 'InventoryAdjustment' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">최근 조정 건수</span>
                <span className="stat-value">0건</span>
              </div>
            </div>
          )}
          {widgetId === 'TaxReport' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">예상 납부 세액</span>
                <span className="stat-value">0원</span>
              </div>
            </div>
          )}
          {widgetId === 'Settings' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">회사명</span>
                <span className="stat-value">{systemSettings?.companyName || '미지정'}</span>
              </div>
            </div>
          )}
          {widgetId === 'License' && (
            <div className="summary-stat">
              <div className="stat-item">
                <span className="stat-label">사용 기한</span>
                <span className="stat-value">{licenseData?.expiryDate || '미지정'}</span>
              </div>
            </div>
          )}
                </>
              );
            } catch (err) {
              console.error("Widget render error:", widgetId, err);
              return (
                <div style={{ padding: '20px', color: '#dc2626', fontSize: '0.78rem', textAlign: 'center' }}>
                  위젯 데이터를 불러오는 중 오류가 발생했습니다.
                </div>
              );
            }
          })()}
        </div>
      </div>
    );
  };

  if (currentView === 'login') return <button onClick={handleLogout}>계정 인증 화면으로 돌아가기</button>;

  if (currentView === 'agency_signup') return <button onClick={handleLogout}>계정 인증 화면으로 돌아가기</button>;

  if (currentView === 'onboarding') return <button onClick={handleLogout}>계정 인증 화면으로 돌아가기</button>;

  const showSuperAdminView = currentView === 'super_admin' || (
    currentUser?.companyId === 'linker_x_hq' &&
    isSuperAdminUser(currentUser) &&
    !currentUser?.isPlatformSupportMode
  );

  if (showSuperAdminView) {
    return (
      <SuperAdmin 
        onClose={handleLogout} 
        onEnterCompany={(id) => {
          hydratedCompanyRef.current = null;
          setSyncedCollections({});
          setProducts([]);
          setCategories([]);
          setPartners([]);
          setWarehouses([]);
          setAccounts([]);
          setSchedules([]);
          setExpenses([]);
          setInventoryAdjustments([]);
          setInventoryTransferHistory([]);
          setSpecialPrices([]);
          setActionLogs([]);
          setPurchaseInvoices([]);
          setPurchaseOrders([]);
          setSalesInvoices([]);
          setSalesOrders([]);
          setInventory({});
          setPhysicalInventory({});

          // Clear unscoped legacy keys to prevent bleed
          const keysToClean = [
            'products', 'categories', 'partners', 'warehouses', 'accounts',
            'schedules', 'expenses', 'inventoryAdjustments', 'inventoryTransferHistory',
            'specialPrices', 'actionLogs', 'purchaseInvoices', 'purchaseOrders',
            'salesInvoices', 'salesOrders', 'inventory', 'physicalInventory'
          ];
          keysToClean.forEach(k => {
            try { localStorage.removeItem(k); } catch (e) {}
          });

          setCurrentUser(prev => {
            const next = { ...(prev || {}), companyId: id, isPlatformSupportMode: true };
            try { localStorage.setItem('currentUser', JSON.stringify(next)); } catch (e) {}
            prepareSessionScope(next).catch(() => {});
            return next;
          });
          setCurrentView('dashboard');
        }}
      />
    );
  }

  if (currentView === 'platform_ops' || (currentUser?.companyId === 'linker_x_hq' && !isSuperAdminUser(currentUser))) {
    return (
      <PlatformOpsPortal
        currentUser={currentUser}
        onLogout={handleLogout}
        onSwitchWorkspace={handleLogout}
      />
    );
  }

  if (currentView === 'user_signup') return <button onClick={handleLogout}>계정 인증 화면으로 돌아가기</button>;

  const handleMallOrder = async (items) => {
    try {
      const companyId = currentUser?.companyId || 'default';
      const today = new Date().toISOString().split('T')[0];
      const existingOrder = salesOrders.find(o => 
        o.partner === currentUser.name && 
        o.date === today && 
        o.status === '주문대기'
      );

      const newItems = items.map(item => ({
        name: item.product.name,
        qty: item.qty,
        loaded: false
      }));

      if (existingOrder) {
        // Merge items into existing order
        const mergedItems = [...(existingOrder.items || []), ...newItems];
        const newItemsText = mergedItems.map(i => `${i.name}${i.qty}`).join(' ');
        const additionalAmount = items.reduce((acc, item) => acc + (item.product.salesPriceSingle || item.product.salesPrice || 0) * item.qty, 0);
        
        const nowIso = new Date().toISOString();
        const updatedOrder = cleanForFirestore({
          ...existingOrder,
          items: mergedItems,
          itemsText: newItemsText,
          totalAmount: (existingOrder.totalAmount || 0) + additionalAmount,
          totalPrice: (existingOrder.totalPrice || existingOrder.totalAmount || 0) + additionalAmount,
          source: 'partner_mall',
          isPartnerMallOrder: true,
          mallOrderUpdatedAt: nowIso,
          updatedAt: nowIso
        });

        await ensureCompanyBundleScope(companyId, 'salesOrders');
        const nextOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', salesOrders.map(o => o.id === existingOrder.id ? updatedOrder : o)));
        await saveBundle(companyId, 'salesOrders', nextOrders);
        setSalesOrders(nextOrders);

        alert('기존 수주서에 품목이 추가되었습니다.');
        showToast(`${currentUser.name} 거래처의 수주가 추가되었습니다!`, 'success');
        return true;
      } else {
        // Create new order
        const orderId = Date.now();
        const newOrder = cleanForFirestore({
          id: orderId,
          date: today,
          partner: currentUser.name,
          manager: currentUser.manager && currentUser.manager !== '-' ? currentUser.manager : '알 수 없음',
          outWarehouse: warehouses.find(w => w.isMain)?.name || 
                        warehouses.find(w => w.name.includes('메인'))?.name || 
                        warehouses.find(w => w.name.includes('main'))?.name || 
                        warehouses[0]?.name || 
                        '메인창고', 
          inWarehouse: currentUser.warehouse && currentUser.warehouse !== '-' ? currentUser.warehouse : '동명',
          items: newItems,
          itemsText: newItems.map(i => `${i.name}${i.qty}`).join(' '),
          status: '주문대기',
          totalAmount: items.reduce((acc, item) => acc + (item.product.salesPriceSingle || item.product.salesPrice || 0) * item.qty, 0),
          totalPrice: items.reduce((acc, item) => acc + (item.product.salesPriceSingle || item.product.salesPrice || 0) * item.qty, 0),
          totalQty: newItems.reduce((acc, item) => acc + item.qty, 0),
          memo: '거래처 직접 수주 (MALL)',
          source: 'partner_mall',
          isPartnerMallOrder: true,
          mallOrderUpdatedAt: new Date().toISOString(),
          companyId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        
        await ensureCompanyBundleScope(companyId, 'salesOrders');
        const nextOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', [...salesOrders, newOrder]));
        await saveBundle(companyId, 'salesOrders', nextOrders);
        setSalesOrders(nextOrders);

        alert('수주가 정상적으로 접수되었습니다.');
        showToast(`${currentUser.name} 거래처의 신규 수주가 도착했습니다!`, 'success');
        return true;
      }
    } catch (err) {
      console.error('handleMallOrder error:', err);
      alert('수주 접수 중 오류가 발생했습니다: ' + (err?.message || ''));
      return false;
    }
  };

  if (currentView === 'shopping') {
    return (
      <PartnerShoppingMall 
        products={products}
        categories={categories}
        systemSettings={systemSettings}
        salesOrders={salesOrders}
        salesInvoices={salesInvoices}
        currentUser={currentUser || { name: '미로그인', role: 'partner' }}
        onBackToERP={currentUser && currentUser.role !== 'partner' ? () => setCurrentView('dashboard') : null}
        onLogout={handleLogout}
        onOrder={handleMallOrder}
        onUpdateOrder={async (id, data) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'salesOrders');
            const latestOrders = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : salesOrders;
            const targetOrder = latestOrders.find(o => String(o.id) === String(id));
            if (targetOrder && isOrderEditLocked(targetOrder)) {
              showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다.', 'info');
              return false;
            }
            const cleanData = cleanForFirestore({ ...data, updatedAt: new Date().toISOString() });
            const nextOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', latestOrders.map(o => String(o.id) === String(id) ? { ...o, ...cleanData } : o)));
            await saveBundle(companyId, 'salesOrders', nextOrders);
            salesOrdersRef.current = nextOrders;
            setSalesOrders(nextOrders);
            return true;
          } catch (e) {
            console.error('Error updating order:', e);
            alert('수주 수정 중 오류가 발생했습니다: ' + (e?.message || ''));
            return false;
          }
        }}
        onDeleteOrder={handleDeleteSalesOrder}
        companyName={companySettings?.name || currentUser?.companyName || systemSettings.company?.name || '회원사'}
      />
    );
  }

  if (currentView === 'signup') return <button onClick={handleLogout}>계정 인증 화면으로 돌아가기</button>;

  if (currentView === 'super_admin') {
    return <SuperAdmin onClose={handleLogout} />;
  }

  const getAgentContext = () => {
    return {
      currentView,
      selectedDate: selectedDate ? format(selectedDate, 'yyyy-MM-dd') : null,
      currentUser: currentUser ? { name: currentUser.name, role: currentUser.role } : null,
      stats: {
        warehouseCount: warehouses?.length || 0,
        staffCount: staffList?.length || 0,
        partnerCount: partners?.length || 0,
        productCount: products?.length || 0,
        categoryCount: categories?.length || 0,
        salesOrderCount: salesOrders?.length || 0,
        salesInvoiceCount: salesInvoices?.length || 0,
        purchaseOrderCount: purchaseOrders?.length || 0,
        purchaseInvoiceCount: purchaseInvoices?.length || 0,
        inventoryTransferCount: inventoryTransferHistory?.length || 0
      }
    };
  };

  return (
    <div className="app-container mobile-workspace">
        <Header 
          currentUser={currentUser} 
          companyLogo={companySettings?.theme?.logoUrl}
          companyName={companySettings?.name || systemSettings.company?.name || 'Link X'}
          settings={systemSettings}
          onLogout={handleLogout} 
          onOpenWarehouseManager={() => setIsWarehouseManagerOpen(true)}
          onOpenStaffManager={() => setIsStaffManagerOpen(true)}
          onOpenInventoryTransfer={openInventoryTransfer}
          onOpenLoadingRequest={openLoadingRequest}
          onOpenUnloadingRequest={openUnloadingRequest}
          onOpenReturnRequest={openReturnRequest}
          onOpenReturnIntake={() => openReturnIntake()}
          onOpenReturnInvoice={openReturnInvoice}
          onOpenReturnAnalytics={openReturnAnalytics}
          onOpenInventoryMovementManager={() => setIsInventoryMovementManagerOpen(true)}
          onOpenPartnerManager={() => setIsPartnerManagerOpen(true)}
          onOpenProductManager={() => setIsProductManagerOpen(true)}
          onOpenAccountManager={() => setIsAccountManagerOpen(true)}
          onOpenScheduleList={() => setIsScheduleListOpen(true)}
          onOpenPurchaseInvoice={() => openPurchaseInvoice()}
          onOpenPurchaseLedger={() => openPurchaseLedger()}
          onOpenPurchaseOrder={() => setIsPurchaseOrderOpen(true)}
          onOpenSalesInvoice={openSalesInvoice}
          onOpenSalesInvoiceList={openSalesInvoiceList}
          onOpenSalesLedger={openSalesLedger}
          onOpenSalesOrder={() => { setEditingOrder(null); setIsSalesOrderOpen(true); }}
          onOpenOrderList={() => openOrderList(null, null, 'waiting', 'list')}
          onOpenLoadingCheck={openLoadingCheck}
          onOpenQuotation={() => { setEditingQuotation(null); setIsQuotationOpen(true); }}
          onOpenQuotationManagement={openQuotationManagement}
          onOpenCashReport={openCashReport}
          onOpenSalesReport={() => setIsSalesReportOpen(true)}
          onOpenInteractiveAnalytics={() => setIsInteractiveAnalyticsOpen(true)}
          onOpenOrderReport={() => setIsOrderReportOpen(true)}
          onOpenInventoryReport={openInventoryReport}
          onOpenReceivablesReport={() => setIsReceivablesReportOpen(true)}
          onOpenEditDeleteReport={() => setIsEditDeleteReportOpen(true)}
          onOpenCashBook={() => setIsCashBookOpen(true)}
          onOpenDepositSlipManagement={() => setIsDepositSlipManagementOpen(true)}
          onOpenWithdrawalSlipManagement={() => setIsWithdrawalSlipManagementOpen(true)}
          onOpenExpenseRegistration={() => setIsExpenseRegistrationOpen(true)}
          onOpenStaffPerformanceReport={() => setIsStaffPerformanceReportOpen(true)}
          onOpenDataManager={() => setIsDataManagerOpen(true)}
          onOpenPartnerExcel={() => setIsPartnerExcelOpen(true)}
          onOpenProductExcel={() => setIsProductExcelOpen(true)}
          onOpenInventoryTransferExcel={() => setIsInventoryTransferExcelOpen(true)}
          onOpenPurchaseLedgerExcel={() => setIsPurchaseLedgerExcelOpen(true)}
          onOpenSalesLedgerExcel={() => setIsSalesLedgerExcelOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenLicense={() => setIsLicenseOpen(true)}
          onOpenInventoryAdjustment={() => setIsInventoryAdjustmentOpen(true)}
          onOpenInventoryMismatch={() => setIsInventoryMismatchOpen(true)}
          onOpenPhysicalInventory={() => setIsPhysicalInventoryOpen(true)}
          onOpenWarehouseInitialStockBatch={() => setIsWarehouseInitialStockOpen(true)}
          onOpenTaxReport={() => setIsTaxReportOpen(true)}
          onOpenPartnerMall={() => setCurrentView('shopping')}
          onOpenPlatformManager={() => setCurrentView('super_admin')}
          onOpenPartnerSpecialPriceManager={() => setIsPartnerSpecialPriceManagerOpen(true)}
          onOpenRecentActivityReport={() => setIsRecentActivityModalOpen(true)}
          unreadScheduleCount={unreadBellNotifications.length}
          onOpenScheduleNotifications={() => {
            if (unreadBellNotifications.length > 0) {
              setIsScheduleNoticeOpen(true);
            } else {
              showToast('확인하지 않은 새 일정 및 거래처 주문 알림이 없습니다.', 'info');
            }
          }}
          onOpenWidgetModal={() => setIsWidgetModalOpen(true)}
          onOpenCalendarModal={() => setIsCalendarModalOpen(true)}
          onToggleMobileDrawer={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          isDevModeEnabled={useMissRingDevMode}
          onOpenDevAssistant={() => setIsDevAssistantOpen(true)}
          onOpenMobileSettings={() => setIsMobileSettingsOpen(true)}
        />

      <main className="main-content mobile-home" id="mobile-home">
        {/* 모바일 메인 뷰: [ 상단 자주 찾는 메뉴 ] + [ 하단 일정 목록 ] */}
        {/* 자주 찾는 메뉴 (퀵메뉴) */}
        <MobileHomeFavorites
          menus={[...new Set(favoriteMenus || [])]
            .map(id => ALL_FAVORITE_MENUS.find(menu => menu.id === id))
            .filter(menu => menu && canAccessMenuId(currentUser, menu.id))}
          notice={SYSTEM_NOTICES[currentNoticeIdx]}
          noticeFade={noticeFade}
          onOpenNotice={setSelectedSystemNotice}
          onEditFavorites={() => setIsFavoriteSettingsOpen(true)}
          onOpenMenu={() => window.dispatchEvent(new CustomEvent('linkerx_open_mobile_menu'))}
          renderMenuIcon={getFavMenuIcon}
          onMenuAction={(menuId) => {
            if (!canAccessMenuId(currentUser, menuId)) {
              showToast?.('해당 메뉴에 대한 접근 권한이 없습니다.', 'error');
              return;
            }
            const actions = {
              staff:                      () => setIsStaffManagerOpen(true),
              warehouse:                  () => setIsWarehouseManagerOpen(true),
              partner:                    () => setIsPartnerManagerOpen(true),
              product:                    () => setIsProductManagerOpen(true),
              physical_inventory:         () => setIsPhysicalInventoryOpen(true),
              warehouse_initial_stock:    () => setIsWarehouseInitialStockOpen(true),
              loading_request:            () => openLoadingRequest(),
              unloading_request:          () => openUnloadingRequest(),
              return_request:             () => openReturnRequest(),
              return_intake:              () => openReturnIntake(),
              return_invoice:             () => openReturnInvoice(),
              return_analytics:           () => openReturnAnalytics(),
              inventory_transfer:         () => openInventoryTransfer(),
              loading_check:              () => openLoadingCheck(),
              inventory_movement_manager: () => setIsInventoryMovementManagerOpen(true),
              inventory_adjustment:       () => setIsInventoryAdjustmentOpen(true),
              inventory_mismatch:         () => setIsInventoryMismatchOpen(true),
              inventory_report_1:         () => openInventoryReport('일자별'),
              inventory_report_2:         () => openInventoryReport('최종'),
              inventory_report_3:         () => openInventoryReport('partner'),
              purchase_invoice:           () => openPurchaseInvoice(),
              purchase_ledger:            () => setIsPurchaseLedgerOpen(true),
              purchase_order:             () => setIsPurchaseOrderOpen(true),
              sales_invoice:              () => openSalesInvoice(),
              sales_invoice_list:         () => openSalesInvoiceList(),
              sales_ledger:               () => openSalesLedger(),
              sales_order:                () => { setEditingOrder(null); setOrderingPartner(null); setIsSalesOrderOpen(true); },
              order_list:                 () => openOrderList(null, null, 'waiting', 'list'),
              quotation:                  () => { setEditingQuotation(null); setIsQuotationOpen(true); },
              quotation_list:             () => openQuotationManagement(),
              account:                    () => setIsAccountManagerOpen(true),
              cash_report_1:              () => openCashReport('결산'),
              cash_report_2:              () => openCashReport('일자별'),
              cash_report_3:              () => openCashReport('계좌별'),
              cash_book:                  () => setIsCashBookOpen(true),
              deposit_slip:               () => setIsDepositSlipManagementOpen(true),
              withdrawal_slip:            () => setIsWithdrawalSlipManagementOpen(true),
              expense:                    () => setIsExpenseRegistrationOpen(true),
              sales_report:               () => setIsSalesReportOpen(true),
              interactive_analytics:      () => setIsInteractiveAnalyticsOpen(true),
              order_report:               () => setIsOrderReportOpen(true),
              edit_delete:                () => setIsEditDeleteReportOpen(true),
              staff_perf:                 () => setIsStaffPerformanceReportOpen(true),
              receivables:                () => setIsReceivablesReportOpen(true),
              recent_activity:            () => setIsRecentActivityModalOpen(true),
              partner_special_price:      () => setIsPartnerSpecialPriceManagerOpen(true),
              tax_report:                 () => setIsTaxReportOpen(true),
              schedule:                   () => setIsScheduleRegistrationOpen(true),
              data_manager:               () => setIsDataManagerOpen(true),
              partner_excel:              () => setIsPartnerExcelOpen(true),
              product_excel:              () => setIsProductExcelOpen(true),
              inventory_transfer_excel:   () => setIsInventoryTransferExcelOpen(true),
              sales_ledger_excel:         () => setIsSalesLedgerExcelOpen(true),
              purchase_ledger_excel:      () => setIsPurchaseLedgerExcelOpen(true),
              settings:                   () => setIsMobileSettingsOpen(true),
              company_settings:           () => setIsSettingsOpen(true),
              license:                    () => setIsLicenseOpen(true),
              partner_mall:               () => setCurrentView('shopping'),
            };
            if (actions[menuId]) {
              playMenuClickSound();
              actions[menuId]();
            }
          }}
        />

        {/* 일정 목록만 노출되는 메인 영역 (깨끗한 화이트 카드) */}
        <section className="mobile-home-card mobile-schedule-card">
          <ScheduleSidebar 
            selectedDate={selectedDate} 
            onDateSelect={setSelectedDate}
            schedules={schedules} 
            setSchedules={setSchedules} 
            currentUser={currentUser} 
            scheduleTypes={scheduleTypes}
            hiddenScheduleTypes={hiddenScheduleTypes}
            onAdd={() => { if (requireMenuAccess('일정', '일정 추가')) setIsScheduleRegistrationOpen(true); }}
            isDashboardLocked={true}
            onOpenScheduleDetail={handleOpenScheduleDetail}
            onOpenCalendar={() => setIsCalendarModalOpen(true)}
            onCopy={(s) => {
              setCopiedSchedule(s);
              alert('일정이 복사되었습니다.');
            }}
            onEdit={(s) => { if (requireMenuAccess('일정', '일정 수정')) { setEditingSchedule(s); setIsScheduleRegistrationOpen(true); } }}
            onDelete={async (id) => {
              const nextSchedules = withoutSecrets(filterBundleListForCompany(currentUser?.companyId, 'schedules', schedules.filter(s => String(s.id) !== String(id))));
              try {
                const companyId = currentUser?.companyId;
                await ensureCompanyBundleScope(companyId, 'schedules');
                await saveBundle(companyId, 'schedules', nextSchedules);
                setSchedules(nextSchedules);
                showToast('일정이 삭제되었습니다.', 'success');
              } catch (err) {
                console.error('Failed to delete schedule:', err);
                showToast('일정 삭제에 실패했습니다: ' + (err?.message || ''), 'error');
              }
            }}
          />
        </section>
      </main>

      {/* 위젯 모달 창 (상단 헤더의 위젯 아이콘 클릭 시 노출) */}
      {isWidgetModalOpen && (
        <WindowModal title="대시보드 주요 위젯 (6개 현황)" onClose={() => setIsWidgetModalOpen(false)}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            padding: '8px 12px',
            backgroundColor: '#ffffff',
            borderBottom: '1px solid #f1f5f9'
          }}>
            <button
              onClick={() => { playMenuClickSound(); handleToggleDashboardLock(); }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 11px',
                borderRadius: '6px',
                border: `1px solid ${isDashboardLocked ? '#cbd5e1' : '#3b82f6'}`,
                backgroundColor: isDashboardLocked ? '#f8fafc' : '#eff6ff',
                color: isDashboardLocked ? '#475569' : '#2563eb',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {isDashboardLocked ? <Lock size={14} /> : <Unlock size={14} />}
              {isDashboardLocked ? '잠금됨 (수정 열기)' : '열림 — 잠가서 저장'}
            </button>
            <button 
              onClick={() => {
                setIsWidgetModalOpen(false);
                setIsDashboardSettingsOpen(true);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '6px',
                border: '1px solid #3b82f6',
                backgroundColor: '#eff6ff',
                color: '#2563eb',
                fontSize: '0.8rem',
                fontWeight: '600',
                cursor: 'pointer',
                transition: 'all 0.2s'
              }}
            >
              <SettingsIcon size={14} /> 위젯 관리설정
            </button>
          </div>
          {!isDashboardLocked && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '8px 12px',
              backgroundColor: '#eff6ff',
              borderBottom: '1px solid #bfdbfe',
              fontSize: '0.76rem',
              fontWeight: 700,
              color: '#1e40af'
            }}>
              <span>위젯창 높이: {widgetRowHeight}px</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                <button
                  type="button"
                  onClick={() => {
                    const nextH = clampWidgetRowHeight((widgetRowHeightRef.current || 290) - 20);
                    setWidgetRowHeight(nextH);
                    saveMobileDashboardSettings(currentUserRef.current, { widgetRowHeight: nextH, hasSavedLayout: true });
                  }}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #93c5fd', background: '#fff', color: '#1d4ed8', fontWeight: 800, cursor: 'pointer' }}
                >-</button>
                <button
                  type="button"
                  onClick={() => {
                    const nextH = clampWidgetRowHeight((widgetRowHeightRef.current || 290) + 20);
                    setWidgetRowHeight(nextH);
                    saveMobileDashboardSettings(currentUserRef.current, { widgetRowHeight: nextH, hasSavedLayout: true });
                  }}
                  style={{ padding: '4px 10px', borderRadius: '6px', border: '1px solid #93c5fd', background: '#fff', color: '#1d4ed8', fontWeight: 800, cursor: 'pointer' }}
                >+</button>
                <button
                  type="button"
                  onClick={() => {
                    setWidgetRowHeight(290);
                    saveMobileDashboardSettings(currentUserRef.current, { widgetRowHeight: 290, hasSavedLayout: true });
                  }}
                  style={{ padding: '4px 8px', borderRadius: '6px', border: '1px solid #93c5fd', background: '#dbeafe', color: '#1e40af', fontWeight: 700, cursor: 'pointer', fontSize: '0.72rem' }}
                >기본값</button>
              </div>
            </div>
          )}
          <div style={{
            display: 'flex', flexDirection: 'column',
            gap: '12px', padding: '12px', maxHeight: '78vh', overflowY: 'auto'
          }}>
            {(() => {
              const activeWidgets = (dashboardConfig?.widgets || ['Schedule', 'Inventory', 'Sales', 'Purchase', 'Partners', 'Warehouses']).filter(id => id !== 'Calendar' && id !== 'Favorites' && canAccessDashboardWidget(currentUser, id));
              const maxWidgets = 6;
              const displayWidgets = activeWidgets.slice(0, maxWidgets);
              if (displayWidgets.length === 0) {
                return (
                  <div style={{ padding: '32px 16px', textAlign: 'center', color: '#64748b', fontSize: '0.88rem' }}>
                    접근 권한이 허용된 현황 위젯이 없습니다.
                  </div>
                );
              }
              return displayWidgets.map((widgetId, idx) => (
                <div key={widgetId} style={{ display: 'flex', flexDirection: 'column', gap: '4px', flexShrink: 0 }}>
                  {!isDashboardLocked && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveDashboardWidget(widgetId, -1)}
                        style={{ padding: '2px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff', opacity: idx === 0 ? 0.4 : 1, cursor: idx === 0 ? 'default' : 'pointer' }}
                      >↑ 위로</button>
                      <button
                        type="button"
                        disabled={idx === displayWidgets.length - 1}
                        onClick={() => moveDashboardWidget(widgetId, 1)}
                        style={{ padding: '2px 8px', fontSize: '0.72rem', fontWeight: 700, borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff', opacity: idx === displayWidgets.length - 1 ? 0.4 : 1, cursor: idx === displayWidgets.length - 1 ? 'default' : 'pointer' }}
                      >↓ 아래로</button>
                    </div>
                  )}
                  <div style={{ 
                    border: !isDashboardLocked ? '1.5px dashed #60a5fa' : '1px solid #e2e8f0', 
                    borderRadius: '10px', 
                    overflow: 'hidden', 
                    height: `${widgetRowHeight}px`, 
                    minHeight: `${widgetRowHeight}px`, 
                    flexShrink: 0 
                  }}>
                    {renderWidget(widgetId, '')}
                  </div>
                </div>
              ));
            })()}
          </div>
        </WindowModal>
      )}

      {/* 달력 모달 창 (일정 헤더 달력 아이콘 클릭 시 전체화면 노출) */}
      {isCalendarModalOpen && (
        <WindowModal
          title="📅 전체 달력"
          onClose={() => setIsCalendarModalOpen(false)}
          width="100%"
          height="100%"
          contentPadding="0"
          noScroll
        >
          <div style={{ padding: '4px', overflowY: 'auto', overflowX: 'hidden', height: '100%', boxSizing: 'border-box' }}>
            <Calendar 
              height="100%"
              selectedDate={selectedDate} 
              onDateSelect={setSelectedDate} 
              onLogout={handleLogout} 
              onAddSchedule={() => { if (requireMenuAccess('일정', '일정 추가')) setIsScheduleRegistrationOpen(true); }} 
              onAddOrder={() => { if (requireMenuAccess('수주', '수주 등록')) { setEditingOrder(null); setOrderingPartner(null); setIsSalesOrderOpen(true); } }}
              onOpenDashboardSettings={() => setIsDashboardSettingsOpen(true)}
              isDashboardLocked={isDashboardLocked}
              onToggleDashboardLock={handleToggleDashboardLock}
              onChangeHeight={(nextH) => {
                const clamped = clampCalendarHeight(nextH, 540);
                setCalendarHeight(clamped);
                saveMobileDashboardSettings(currentUserRef.current, { calendarHeight: clamped, hasSavedLayout: true });
              }}
              onResetHeight={() => {
                setCalendarHeight(540);
                saveMobileDashboardSettings(currentUserRef.current, { calendarHeight: 540, hasSavedLayout: true });
              }}
              schedules={schedules} 
              salesOrders={salesOrders}
              salesInvoices={salesInvoices}
              purchaseOrders={purchaseOrders}
              purchaseInvoices={purchaseInvoices}
              inventoryTransferHistory={inventoryTransferHistory}
              staffList={effectiveStaffList}
              currentUser={currentUser}
              scheduleTypes={scheduleTypes}
              hiddenScheduleTypes={hiddenScheduleTypes}
              onToggleScheduleType={(typeName) => {
                setHiddenScheduleTypes(prev => {
                  const next = prev.includes(typeName)
                    ? prev.filter(t => t !== typeName)
                    : [...prev, typeName];
                  if (currentUser?.companyId) {
                    localStorage.setItem(`hiddenScheduleTypes_${currentUser.companyId}`, JSON.stringify(next));
                  }
                  return next;
                });
              }}
              onSetHiddenScheduleTypes={(val) => {
                setHiddenScheduleTypes(val);
                if (currentUser?.companyId) {
                  localStorage.setItem(`hiddenScheduleTypes_${currentUser.companyId}`, JSON.stringify(val));
                }
              }}
              onOpenTypeManagement={() => setIsTypeManagementOpen(true)}
              onOpenSalesInvoiceListForDate={(date) => {
                setSelectedDate(date);
                setSalesInvoiceListInitialDate(format(date, 'yyyy-MM-dd'));
                setIsSalesInvoiceListOpen(true);
                setActiveSalesModal('invoice_list');
              }}
              onOpenDepositSlip={(slipOrDate) => {
                openDepositSlip(slipOrDate);
              }}
              onOpenOrderListForDate={openOrderListForCalendarDate}
              onOpenPurchaseLedgerForDate={(date) => {
                setSelectedDate(date);
                setIsPurchaseLedgerOpen(true);
              }}
              onOpenInventoryTransferForDate={(date) => {
                setSelectedDate(date);
                openInventoryTransfer(date);
              }}
              onOpenScheduleDetail={handleOpenScheduleDetail}
              onOpenSalesInvoice={openSalesInvoice}
            />
          </div>
        </WindowModal>
      )}

      {/* Modals */}
      {isInventoryMovementManagerOpen && (
        <InventoryMovementManager 
          onClose={() => setIsInventoryMovementManagerOpen(false)} 
          historyData={inventoryTransferHistory}
          warehouses={warehouses}
          products={products}
          onUpdateTransfer={onUpdateInventoryTransfer}
          onDeleteTransfer={onDeleteMoveStock}
          onDeleteAllTransfers={onDeleteAllTransfers}
        />
      )}
      {isWarehouseManagerOpen && <WarehouseManagement onClose={() => setIsWarehouseManagerOpen(false)} warehouses={warehouses} setWarehouses={setWarehouses} currentUser={currentUser} staffList={effectiveStaffList} setStaffList={setStaffList} logOperation={logOperation} />}
      {isStaffManagerOpen && <StaffManagement onClose={() => setIsStaffManagerOpen(false)} staffList={effectiveStaffList} setStaffList={setStaffList} warehouses={warehouses} setWarehouses={setWarehouses} currentUser={currentUser} setCurrentUser={setCurrentUser} staffZones={staffZones} setStaffZones={setStaffZones} staffJobTitles={staffJobTitles} setStaffJobTitles={setStaffJobTitles} logOperation={logOperation} />}
      {isInventoryTransferOpen && canAccessDirectInventoryTransfer(currentUser) && <InventoryTransfer 
        onClose={() => { 
          setIsInventoryTransferOpen(false); 
          setInventoryTransferInitialDate(null); 
          setInventoryTransferInitialRecord(null);
        }} 
        currentUser={currentUser} 
        warehouses={warehouses} 
        products={products}
        inventory={inventory}
        onMoveStock={onMoveStock}
        onMoveStockBatch={onMoveStockBatch}
        onDeleteMoveStock={onDeleteMoveStock}
        onUpdateMoveStock={onUpdateInventoryTransfer}
        historyData={inventoryTransferHistory}
        setHistoryData={setInventoryTransferHistory}
        salesOrders={salesOrders}
        salesInvoices={salesInvoices}
        staffList={effectiveStaffList}
        onOpenSalesInvoice={openSalesInvoice}
        onOpenSalesOrder={(order) => {
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order);
          setIsSalesOrderOpen(true);
        }}
        purchaseInvoices={purchaseInvoices}
        onOpenPurchaseInvoice={openPurchaseInvoice}
        initialDate={inventoryTransferInitialDate}
        initialRecord={inventoryTransferInitialRecord}
      />}
      {isStockTransferRequestOpen && (
        <StockTransferRequestModal
          onClose={() => setIsStockTransferRequestOpen(false)}
          initialMode={stockTransferRequestMode}
          currentUser={currentUser}
          staffList={effectiveStaffList}
          warehouses={warehouses}
          vehicles={[]}
          products={products}
          requests={stockTransferRequests}
          onCreateRequest={handleCreateStockTransferRequest}
          onApproveRequest={handleApproveStockTransferRequest}
          onRejectRequest={handleRejectStockTransferRequest}
        />
      )}
      {isReturnModalOpen && (
        <ReturnManagementModal
          onClose={() => { setIsReturnModalOpen(false); setReturnModalPrefill(null); }}
          initialMode={returnModalMode}
          initialPrefill={returnModalPrefill}
          onClearPrefill={() => setReturnModalPrefill(null)}
          currentUser={currentUser}
          staffList={effectiveStaffList}
          partners={partners}
          products={products}
          warehouses={warehouses}
          vehicles={[]}
          inventory={inventory}
          inventoryAdjustments={inventoryAdjustments}
          salesInvoices={salesInvoices}
          salesOrders={salesOrders}
          returnRequests={returnRequests}
          onCreateReturnRequest={handleCreateReturnRequest}
          onIssueReturnInvoice={handleIssueReturnInvoice}
          onConfirmDisposalOrLoss={handleConfirmDisposalOrLoss}
          onLogReturnHandover={handleLogReturnHandover}
          onRejectReturnRequest={handleRejectReturnRequest}
        />
      )}
      {isPartnerManagerOpen && (
        <PartnerManagement 
          onClose={() => { setIsPartnerManagerOpen(false); setPartnerInitialFilter('all'); }} 
          staffList={effectiveStaffList} 
          partners={partners} 
          setPartners={setPartners} 
          onOrder={(p) => setOrderingPartner(p)} 
          warehouses={warehouses} 
          onOpenBulk={() => setIsPartnerBulkOpen(true)} 
          currentUser={currentUser}
          accounts={accounts}
          salesInvoices={salesInvoices}
          purchaseInvoices={purchaseInvoices}
          salesOrders={salesOrders}
          purchaseOrders={purchaseOrders}
          initialFilterType={partnerInitialFilter}
          logOperation={logOperation}
        />
      )}
      {isProductManagerOpen && <ProductManagement onClose={() => setIsProductManagerOpen(false)} products={products} setProducts={setProducts} categories={categories} setCategories={setCategories} onOpenBulk={() => setIsProductBulkOpen(true)} currentUser={currentUser} warehouses={warehouses} onProductNameChanged={handleProductNameChanged} />}
      {isPartnerSpecialPriceManagerOpen && (
        <PartnerSpecialPriceManager 
          onClose={() => setIsPartnerSpecialPriceManagerOpen(false)} 
          partners={partners} 
          products={products} 
          specialPrices={specialPrices} 
          setSpecialPrices={setSpecialPrices} 
          currentUser={currentUser}
          categories={categories}
          warehouses={warehouses}
          staffList={effectiveStaffList}
        />
      )}
      {isAccountManagerOpen && (
        <AccountManagement 
          onClose={() => setIsAccountManagerOpen(false)} 
          accounts={accounts} 
          setAccounts={setAccounts} 
          currentUser={currentUser} 
          logOperation={logOperation} 
        />
      )}
      {isScheduleDetailOpen && (
        <ScheduleDetailModal 
          schedule={selectedScheduleForDetail} 
          onClose={() => { setIsScheduleDetailOpen(false); setSelectedScheduleForDetail(null); }} 
          currentUser={currentUser} 
          scheduleTypes={scheduleTypes}
          onUpdateSchedule={async (updatedSched) => {
            const nextSchedules = schedules.map(s => String(s.id) === String(updatedSched.id) ? updatedSched : s);
            setSchedules(nextSchedules);
            setSelectedScheduleForDetail(updatedSched);
            const companyId = currentUser?.companyId || 'default';
            await saveBundle(companyId, 'schedules', nextSchedules);
          }}
          onDeleteSchedule={async (id) => {
            try {
              const companyId = currentUser?.companyId;
              await ensureCompanyBundleScope(companyId, 'schedules');
              const nextSchedules = withoutSecrets(filterBundleListForCompany(companyId, 'schedules', schedules.filter(s => String(s.id) !== String(id))));
              await saveBundle(companyId, 'schedules', nextSchedules);
              setSchedules(nextSchedules);
              setIsScheduleDetailOpen(false);
              setSelectedScheduleForDetail(null);
              showToast('일정이 삭제되었습니다.', 'success');
            } catch (err) {
              console.error("Delete schedule error:", err);
              alert('삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
            }
          }}
          onEditSchedule={(s) => {
            setIsScheduleDetailOpen(false);
            setSelectedScheduleForDetail(null);
            setEditingSchedule(s);
            setIsScheduleRegistrationOpen(true);
          }}
        />
      )}
      
      {isScheduleListOpen && (
        <ScheduleList 
          onClose={() => setIsScheduleListOpen(false)} 
          schedules={schedules} 
          setSchedules={setSchedules} 
          currentUser={currentUser} 
          scheduleTypes={scheduleTypes}
          onAddSchedule={() => { setIsScheduleListOpen(false); setIsScheduleRegistrationOpen(true); }} 
          onCopy={(s) => {
            setCopiedSchedule(s);
            alert('일정이 복사되었습니다. 달력에서 날짜 선택 후 Ctrl+V를 누르면 붙여넣기 됩니다.');
          }}
          onEdit={(s) => { setEditingSchedule(s); setIsScheduleRegistrationOpen(true); }}
          onDelete={async (id) => {
            if (window.confirm('일정을 삭제하시겠습니까?')) {
              try {
                const companyId = currentUser?.companyId;
                await ensureCompanyBundleScope(companyId, 'schedules');
                const nextSchedules = withoutSecrets(filterBundleListForCompany(companyId, 'schedules', schedules.filter(s => String(s.id) !== String(id))));
                await saveBundle(companyId, 'schedules', nextSchedules);
                setSchedules(nextSchedules);
                showToast('일정이 삭제되었습니다.', 'success');
              } catch (err) {
                console.error("Delete schedule error:", err);
                alert('삭제 중 오류가 발생했습니다: ' + (err?.message || ''));
              }
            }
          }}
        />
      )}
      {isScheduleRegistrationOpen && (
        <ScheduleRegistration 
          selectedDate={selectedDate} 
          onClose={() => { setIsScheduleRegistrationOpen(false); setEditingSchedule(null); setIsManagingTypesOnOpen(false); }} 
          initialData={editingSchedule}
          initialIsManagingTypes={isManagingTypesOnOpen}
          scheduleTypes={scheduleTypes}
          onUpdateTypes={setScheduleTypes}
          currentUser={currentUser}
          staffList={effectiveStaffList}
          onOpenTypeManagement={() => setIsTypeManagementOpen(true)}
          onSave={async (sd) => {
            try {
              const companyId = currentUser?.companyId;
              await ensureCompanyBundleScope(companyId, 'schedules');
              const docId = sd.id ? String(sd.id) : String(Date.now());
              const dateVal = sd.startDate || sd.date || (selectedDate instanceof Date ? format(selectedDate, 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'));
              const visibilityScope = sd.visibilityScope || (sd.isPublic === false ? 'selected' : 'all');
              const finalData = cleanForFirestore({
                ...sd,
                id: sd.id || Number(docId),
                date: dateVal,
                startDate: dateVal,
                endDate: sd.endDate || dateVal,
                startTime: sd.startTime || sd.time || '10:00',
                endTime: sd.endTime || '11:00',
                time: sd.startTime || sd.time || '10:00',
                author: sd.author || currentUser?.name || '알 수 없음',
                authorId: sd.authorId || currentUser?.uid || currentUser?.authUid || currentUser?.userId || currentUser?.id || '',
                visibilityScope,
                targetStaffIds: visibilityScope === 'selected' && Array.isArray(sd.targetStaffIds) ? sd.targetStaffIds : [],
                targetStaffNames: visibilityScope === 'selected' && Array.isArray(sd.targetStaffNames) ? sd.targetStaffNames : [],
                isPublic: visibilityScope === 'all',
                viewers: sd.viewers || [],
                companyId,
                createdAt: sd.createdAt || new Date().toISOString(),
                updatedAt: new Date().toISOString()
              });

              const nextSchedules = withoutSecrets(filterBundleListForCompany(companyId, 'schedules', (() => {
                const idx = schedules.findIndex(s => String(s.id) === String(finalData.id));
                if (idx >= 0) {
                  const updated = [...schedules];
                  updated[idx] = finalData;
                  return updated;
                }
                return [...schedules, finalData];
              })()));
              await saveBundle(companyId, 'schedules', nextSchedules);
              setSchedules(nextSchedules);

              setEditingSchedule(null);
              setIsScheduleRegistrationOpen(false);
              setIsManagingTypesOnOpen(false);
              showToast(sd.id ? '일정이 수정되었습니다.' : '일정이 등록되었습니다.', 'success');
              return true;
            } catch (err) {
              console.error("Save schedule error:", err);
              alert('저장 중 오류가 발생했습니다: ' + (err?.message || ''));
              return false;
            }
          }} 
        />
      )}
      {isTypeManagementOpen && (
        <ScheduleTypeManagement
          onClose={() => setIsTypeManagementOpen(false)}
          scheduleTypes={scheduleTypes}
          onUpdateTypes={setScheduleTypes}
          currentUser={currentUser}
        />
      )}
      
      {isScheduleNoticeOpen && unreadBellNotifications.length > 0 && (
        <NewScheduleNoticeModal
          noticeSchedules={unreadBellNotifications}
          currentUser={currentUser}
          onClose={handleCloseScheduleNotice}
          onConfirm={handleConfirmScheduleNotice}
          onConfirmAll={handleConfirmAllScheduleNotices}
          onOpenOrder={async (noticeItem) => {
            await markBellNotificationsAsConfirmed([noticeItem]);
            setIsScheduleNoticeOpen(false);
            const targetDate = noticeItem?.rawOrder?.date ? new Date(noticeItem.rawOrder.date) : null;
            openOrderList('all', targetDate, 'waiting', 'list');
          }}
          scheduleTypes={scheduleTypes}
        />
      )}
      
      {isPurchaseInvoiceOpen && <PurchaseInvoice 
        themeColor={systemSettings.display?.purchaseThemeColor || '#3b82f6'}
        onClose={() => { setIsPurchaseInvoiceOpen(false); setEditingPurchaseInvoice(null); }} 
        selectedDate={selectedDate}
        products={products} 
        partners={partners} 
        staffList={effectiveStaffList} 
        purchaseInvoices={purchaseInvoices}
        editingInvoice={editingPurchaseInvoice}
        onOpenLedger={(partnerName, dateVal) => {
          openPurchaseLedger(partnerName, dateVal);
        }}
        onDeleteInvoice={handleDeletePurchaseInvoice}
        warehouses={warehouses}
        onSave={handleSavePurchaseInvoice} 
      />}

      {isPurchaseLedgerOpen && <PurchaseLedger 
        onClose={() => {
          setIsPurchaseLedgerOpen(false);
          setPurchaseLedgerInitialPartner('');
          setPurchaseLedgerInitialDate('');
        }}
        initialPartner={purchaseLedgerInitialPartner}
        initialDate={purchaseLedgerInitialDate}
        purchaseInvoices={purchaseInvoices} 
        products={products} 
        partners={partners}
        currentUser={currentUser}
        onOpenInvoice={(inv) => openPurchaseInvoice(inv)} 
        onUpdateInvoice={async (inv) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'purchaseInvoices');
            const nextInvoices = withoutSecrets(filterBundleListForCompany(companyId, 'purchaseInvoices', purchaseInvoices.map(pi => String(pi.id) === String(inv.id) ? { ...pi, ...inv, companyId, updatedAt: new Date().toISOString() } : pi)));
            await saveBundle(companyId, 'purchaseInvoices', nextInvoices);
            setPurchaseInvoices(nextInvoices);
            return true;
          } catch (err) {
            console.error(err);
            alert('매입전표 수정 중 오류가 발생했습니다: ' + (err?.message || ''));
            return false;
          }
        }}
        zIndex={4000} 
      />}
      {isPurchaseOrderOpen && <PurchaseOrder 
        onClose={() => setIsPurchaseOrderOpen(false)} 
        partners={partners} 
        products={products} 
        purchaseOrders={purchaseOrders} 
        currentUser={currentUser}
        staffList={effectiveStaffList}
        warehouses={warehouses}
        themeColor={systemSettings.display?.purchaseThemeColor || '#cbd5e1'}
        onTransferToInvoice={(invData) => { setIsPurchaseOrderOpen(false); openPurchaseInvoice(invData); }}
        onSave={async (od) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'purchaseOrders');
            const id = od.id || Date.now();
            const fullOrder = cleanForFirestore({ ...od, id: Number(id), companyId, updatedAt: new Date().toISOString() });
            const nextPurchaseOrders = withoutSecrets(filterBundleListForCompany(companyId, 'purchaseOrders', (() => {
              const prevList = Array.isArray(purchaseOrders) ? purchaseOrders : [];
              const idx = prevList.findIndex(o => String(o.id) === String(id));
              if (idx >= 0) { const next = [...prevList]; next[idx] = fullOrder; return next; }
              return [fullOrder, ...prevList];
            })()));
            await saveBundle(companyId, 'purchaseOrders', nextPurchaseOrders);
            setPurchaseOrders(nextPurchaseOrders);
            return true;
          } catch (err) {
            console.error(err);
            alert('발주서 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
            return false;
          }
        }} 
      />}
      
      {isSalesLedgerOpen && <SalesLedger
        onClose={() => {
          setIsSalesLedgerOpen(false);
          setSalesLedgerInitialPartner('');
          setSalesLedgerInitialDate('');
        }}
        initialPartner={salesLedgerInitialPartner}
        initialDate={salesLedgerInitialDate}
        salesInvoices={salesInvoices}
        purchaseInvoices={purchaseInvoices}
        products={products}
        partners={partners}
        staffList={effectiveStaffList}
        warehouses={warehouses}
        categories={categories}
        onOpenInvoice={(inv) => openSalesInvoice(inv)}
        onOpenPurchaseInvoice={(inv) => openPurchaseInvoice(inv)}
        onConvertNegativeSalesToPurchases={async (partnerName) => {
          const companyId = currentUser?.companyId;
          const res = convertNegativeSalesToPurchases({
            salesInvoices: salesInvoicesRef.current || salesInvoices,
            purchaseInvoices: purchaseInvoicesRef.current || purchaseInvoices,
            partners,
            targetPartnerName: partnerName,
            companyId,
            actorName: currentUser?.name || '관리자'
          });
          if (res.convertedInvoices === 0 && !res.partnersChanged) {
            return res;
          }
          const safeNextSales = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', res.nextSalesInvoices));
          const safeNextPurchases = withoutSecrets(filterBundleListForCompany(companyId, 'purchaseInvoices', res.nextPurchaseInvoices));
          await ensureCompanyBundleScope(companyId, 'salesInvoices');
          await saveBundle(companyId, 'salesInvoices', safeNextSales);
          await ensureCompanyBundleScope(companyId, 'purchaseInvoices');
          await saveBundle(companyId, 'purchaseInvoices', safeNextPurchases);
          salesInvoicesRef.current = safeNextSales;
          purchaseInvoicesRef.current = safeNextPurchases;
          setSalesInvoices(safeNextSales);
          setPurchaseInvoices(safeNextPurchases);
          if (res.partnersChanged) {
            const safeNextPartners = withoutSecrets(filterBundleListForCompany(companyId, 'partners', res.nextPartners));
            await ensureCompanyBundleScope(companyId, 'partners');
            await saveBundle(companyId, 'partners', safeNextPartners);
            setPartners(safeNextPartners);
          }
          return res;
        }}
        currentUser={currentUser}
        zIndex={activeSalesModal === 'ledger' ? 7000 : 4000}
        onUpdateInvoice={async (updatedInv) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'salesInvoices');
            const nextInvoices = withoutSecrets(filterBundleListForCompany(companyId, 'salesInvoices', salesInvoices.map(si => String(si.id) === String(updatedInv.id) ? { ...si, ...updatedInv, companyId, updatedAt: new Date().toISOString() } : si)));
            await saveBundle(companyId, 'salesInvoices', nextInvoices);
            setSalesInvoices(nextInvoices);
            return true;
          } catch (err) {
            console.error(err);
            alert('매출전표 수정 중 오류가 발생했습니다: ' + (err?.message || ''));
            return false;
          }
        }}
      />}

      {isSalesInvoiceListOpen && <SalesInvoiceList
        onClose={() => {
          setIsSalesInvoiceListOpen(false);
          setSalesInvoiceListInitialDate(null);
        }}
        initialDate={salesInvoiceListInitialDate}
        salesInvoices={salesInvoices}
        products={products}
        partners={partners}
        warehouses={warehouses}
        categories={categories}
        onOpenInvoice={(inv) => openSalesInvoice(inv)}
        zIndex={activeSalesModal === 'invoice_list' ? 5500 : 4000}
        staffList={effectiveStaffList}
      />}

      {isSalesInvoiceOpen && <SalesInvoice
        themeColor={systemSettings.display?.salesThemeColor || '#3b82f6'}
        zIndex={activeSalesModal === 'invoice' ? 8500 : 3000}
        onClose={() => { 
          setIsSalesInvoiceOpen(false); 
          const wasFromOrder = salesInvoiceSource === 'orderList' || Boolean(editingInvoice?.isFromOrder || editingInvoice?.salesOrderId || editingInvoice?.orderId);
          setEditingInvoice(null); 
          setSalesInvoiceSource(null);
          if (wasFromOrder) {
            setOrderListStatusFilter('waiting');
            setIsOrderListOpen(true);
          }
        }}
        selectedDate={selectedDate}
        products={products}
        partners={partners}
        specialPrices={specialPrices}
        setSpecialPrices={setSpecialPrices}
        staffList={effectiveStaffList}
        currentUser={currentUser}
        warehouses={warehouses}
        salesInvoices={salesInvoices}
        editingInvoice={editingInvoice}
        onOpenLedger={openSalesLedger}
        onOpenDepositSlip={openDepositSlip}
        onDeleteInvoice={handleDeleteSalesInvoice}
        onPrintTaxInvoice={(invoice, isTaxFree) => setPrintingTaxInvoice({ invoice, isTaxFree })}
        onSave={handleSaveSalesInvoice}
        inventory={inventory}
        warnNoStock={systemSettings.salesInvoice?.warnNoStock !== false}
        saveMode={systemSettings.salesInvoice?.saveMode || 'auto'}
      />}

      {isSalesOrderOpen && <SalesOrder 
        themeColor={systemSettings.display?.orderThemeColor || '#3b82f6'}
        onClose={() => {
          setIsSalesOrderOpen(false);
          setEditingOrder(null);
          if (salesOrderSource === 'orderList') {
            setIsOrderListOpen(true);
          } else if (salesOrderSource === 'orderReport') {
            setIsOrderReportOpen(true);
          }
          setSalesOrderSource(null);
        }} 
        partners={partners} 
        products={products} 
        salesOrders={salesOrders} 
        salesInvoices={salesInvoices}
        specialPrices={specialPrices}
        setSpecialPrices={setSpecialPrices} 
        onSave={async (od) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'salesOrders');
            const prevList = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : (Array.isArray(salesOrders) ? salesOrders : []);
            const existingOrder = od.id ? prevList.find(o => String(o.id) === String(od.id)) : null;
            if (existingOrder && isOrderEditLocked(existingOrder)) {
              showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'error');
              return false;
            }
            const isEdit = Boolean(existingOrder);
            const id = isEdit ? existingOrder.id : allocateUniqueNumericId(prevList, od.id || Date.now());
            const nowIso = new Date().toISOString();
            const fullOrder = cleanForFirestore({
              ...od,
              id: Number(id),
              items: attachProductSnapshotsToItems(od.items || [], products, { existingItems: existingOrder?.items || null, nowIso }),
              companyId,
              status: isEdit ? (existingOrder?.status || od.status || '대기') : (od.status === '주문대기' ? '주문대기' : '대기'),
              isCompleted: isEdit ? Boolean(existingOrder?.isCompleted) : false,
              salesInvoiceId: isEdit ? (existingOrder?.salesInvoiceId ?? null) : null,
              updatedAt: nowIso
            });
            const idx = prevList.findIndex(o => String(o.id) === String(id));
            const nextSalesOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', idx >= 0
              ? prevList.map((item, i) => i === idx ? fullOrder : item)
              : [fullOrder, ...prevList]));

            await saveBundle(companyId, 'salesOrders', nextSalesOrders);

            salesOrdersRef.current = nextSalesOrders;
            setSalesOrders(nextSalesOrders);
            setEditingOrder(null);

            if (salesOrderSource === 'orderList') {
              setIsSalesOrderOpen(false);
              setIsOrderListOpen(true);
              setSalesOrderSource(null);
            } else if (salesOrderSource === 'orderReport') {
              setIsSalesOrderOpen(false);
              setIsOrderReportOpen(true);
              setSalesOrderSource(null);
            }

            const itemsSummary = (fullOrder.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-';
            logOperation({
              category: isEdit ? '변경' : '전표등록',
              subCategory: '수주',
              type: isEdit ? '수정' : '등록',
              title: `수주서 ${isEdit ? '수정' : '등록'} (${fullOrder.partner || '미지정'})`,
              detail: `수주일자: ${fullOrder.date || '-'} | 품목: ${itemsSummary} | 합계: ${(fullOrder.totalPrice || 0).toLocaleString()}원 (출고: ${fullOrder.outWarehouse || '본사창고'} ➔ 배송: ${fullOrder.inWarehouse || '차량'})`,
              user: currentUser?.name || fullOrder.manager || '시스템',
              targetId: String(id)
            }).catch(console.warn);
            return true;
          } catch (err) {
            console.error('Error saving sales order:', err);
            alert('수주 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
            return false;
          }
        }} 
        onOpenOrderList={(targetDate) => { setIsSalesOrderOpen(false); setSalesOrderSource(null); openOrderList('all', targetDate); }}
        currentUser={currentUser} 
        staffList={effectiveStaffList} 
        warehouses={warehouses} 
        selectedDate={selectedDate} 
        editingOrder={editingOrder}
        onDeleteOrder={(id) => {
          handleDeleteSalesOrder(id);
          setIsSalesOrderOpen(false);
          setEditingOrder(null);
          if (salesOrderSource === 'orderList') {
            setIsOrderListOpen(true);
          } else if (salesOrderSource === 'orderReport') {
            setIsOrderReportOpen(true);
          }
          setSalesOrderSource(null);
        }}
      />}

      {isQuotationOpen && <Quotation
        themeColor="#2563eb"
        onClose={() => setIsQuotationOpen(false)}
        partners={partners}
        products={products}
        quotations={quotations}
        specialPrices={specialPrices}
        setSpecialPrices={setSpecialPrices}
        currentUser={currentUser}
        staffList={effectiveStaffList}
        warehouses={warehouses}
        selectedDate={selectedDate}
        editingQuotation={editingQuotation}
        companySettings={companySettings}
        onDelete={handleDeleteQuotation}
        onSave={async (qData) => {
          try {
            const companyId = currentUser?.companyId;
            await ensureCompanyBundleScope(companyId, 'quotations');
            const id = qData.id || Date.now();
            const isEdit = quotations.some(q => String(q.id) === String(id));
            const fullQuotation = cleanForFirestore({ 
              ...qData, 
              id: Number(id), 
              companyId, 
              updatedAt: new Date().toISOString() 
            });
            const nextQuotations = withoutSecrets(filterBundleListForCompany(companyId, 'quotations', (() => {
              const idx = quotations.findIndex(q => String(q.id) === String(id));
              if (idx >= 0) {
                const updated = [...quotations];
                updated[idx] = fullQuotation;
                return updated;
              }
              return [...quotations, fullQuotation];
            })()));
            await saveBundle(companyId, 'quotations', nextQuotations);
            setQuotations(nextQuotations);

            logOperation({
              category: '전표등록',
              subCategory: '견적서',
              type: isEdit ? '수정' : '등록',
              title: `견적서 ${isEdit ? '수정' : '등록'} (${fullQuotation.partner || '미지정'})`,
              detail: `${fullQuotation.itemsText || (fullQuotation.items && fullQuotation.items.map(it => it.name).join(', ')) || ''} / 합계: ${(fullQuotation.totalPrice || fullQuotation.totalAmount || 0).toLocaleString()}원`,
              targetId: String(fullQuotation.id),
              user: currentUser?.name || '시스템',
              date: fullQuotation.date
            }).catch(console.warn);
            return true;
          } catch (err) {
            console.error('Error saving quotation:', err);
            alert('견적서 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
            return false;
          }
        }}
        onConvertToOrder={(orderData) => {
          setIsQuotationOpen(false);
          setEditingOrder(orderData);
          setIsSalesOrderOpen(true);
        }}
      />}

      {isQuotationManagementOpen && (
        <QuotationManagement
          onClose={() => setIsQuotationManagementOpen(false)}
          quotations={quotations}
          staffList={effectiveStaffList}
          partners={partners}
          currentUser={currentUser}
          onEditQuotation={(q) => {
            setEditingQuotation(q);
            setIsQuotationOpen(true);
          }}
          onDeleteQuotation={handleDeleteQuotation}
          onNewQuotation={() => {
            setEditingQuotation(null);
            setIsQuotationOpen(true);
          }}
          onConvertToOrder={(orderData) => {
            setIsQuotationManagementOpen(false);
            setEditingOrder(orderData);
            setIsSalesOrderOpen(true);
          }}
        />
      )}

      {orderingPartner && (
        <SalesOrder 
          onClose={() => setOrderingPartner(null)} 
          partners={partners} 
          products={products} 
          salesOrders={salesOrders}
          salesInvoices={salesInvoices}
          specialPrices={specialPrices}
          setSpecialPrices={setSpecialPrices}
          currentUser={currentUser}
          staffList={effectiveStaffList}
          initialPartner={orderingPartner}
          warehouses={warehouses}
          selectedDate={selectedDate}
          onSave={async (od) => {
            try {
              const companyId = currentUser?.companyId;
              await ensureCompanyBundleScope(companyId, 'salesOrders');
              const prevList = Array.isArray(salesOrdersRef.current) ? salesOrdersRef.current : (Array.isArray(salesOrders) ? salesOrders : []);
              const existingOrder = od.id ? prevList.find(o => String(o.id) === String(od.id)) : null;
              if (existingOrder && isOrderEditLocked(existingOrder)) {
                showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'error');
                return false;
              }
              const isEdit = Boolean(existingOrder);
              const id = isEdit ? existingOrder.id : allocateUniqueNumericId(prevList, od.id || Date.now());
              const nowIso = new Date().toISOString();
              const fullOrder = cleanForFirestore({
                ...od,
                id: Number(id),
                items: attachProductSnapshotsToItems(od.items || [], products, { existingItems: existingOrder?.items || null, nowIso }),
                companyId,
                status: isEdit ? (existingOrder?.status || od.status || '대기') : (od.status === '주문대기' ? '주문대기' : '대기'),
                isCompleted: isEdit ? Boolean(existingOrder?.isCompleted) : false,
                salesInvoiceId: isEdit ? (existingOrder?.salesInvoiceId ?? null) : null,
                updatedAt: nowIso
              });
              const idx = prevList.findIndex(o => String(o.id) === String(id));
              const nextSalesOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', idx >= 0
                ? prevList.map((item, i) => i === idx ? fullOrder : item)
                : [fullOrder, ...prevList]));

              await saveBundle(companyId, 'salesOrders', nextSalesOrders);

              salesOrdersRef.current = nextSalesOrders;
              setSalesOrders(nextSalesOrders);
              setEditingOrder(null);
              setOrderingPartner(null);

              const itemsSummary2 = (fullOrder.items || []).map(i => `${i.name}(${i.qty}개)`).join(', ') || '-';
              logOperation({
                category: isEdit ? '변경' : '전표등록',
                subCategory: '수주',
                type: isEdit ? '수정' : '등록',
                title: `수주서 ${isEdit ? '수정' : '등록'} (${fullOrder.partner || '미지정'})`,
                detail: `수주일자: ${fullOrder.date || '-'} | 품목: ${itemsSummary2} | 합계: ${(fullOrder.totalPrice || 0).toLocaleString()}원 (출고: ${fullOrder.outWarehouse || '본사창고'} ➔ 배송: ${fullOrder.inWarehouse || '차량'})`,
                user: currentUser?.name || fullOrder.manager || '시스템',
                targetId: String(id)
              }).catch(console.warn);
              return true;
            } catch (err) {
              console.error('Error saving sales order:', err);
              alert('수주 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
              return false;
            }
          }}
          onOpenOrderList={(targetDate) => { setOrderingPartner(null); openOrderList('all', targetDate); }}
          onDeleteOrder={handleDeleteSalesOrder}
        />
      )}

      {isOrderListOpen && <OrderList 
        onClose={() => { 
          flushOrderLoadingSync();
          setIsOrderListOpen(false); 
          setOrderListSelectedStaff(currentUser?.name || 'all'); 
          setOrderListStatusFilter('waiting');
        }} 
        salesOrders={salesOrders} 
        salesInvoices={salesInvoices}
        specialPrices={specialPrices}
        products={products}
        categories={categories}
        partners={partners}
        selectedDate={selectedDate} 
        staffList={effectiveStaffList} 
        warehouses={warehouses}
        currentUser={currentUser}
        initialSelectedStaff={orderListSelectedStaff}
        initialStatusFilter={orderListStatusFilter}
        initialTab={orderListInitialTab}
        onEditOrder={(order) => { 
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order); 
          setSalesOrderSource('orderList');
          setIsSalesOrderOpen(true); 
          setIsOrderListOpen(false); 
        }}
        onDeleteOrder={handleDeleteSalesOrder}
        onTransferToInvoice={(invData) => { 
          setIsOrderListOpen(false); 
          setSalesInvoiceSource('orderList');
          openSalesInvoice(invData); 
        }}
        onOpenInventoryMismatch={openMismatchFromOrder}
        onUpdateOrder={async (id, updates) => {
          return enqueueStockOrderOp(async () => {
            try {
              const companyId = currentUser?.companyId;
              await ensureCompanyBundleScope(companyId, 'salesOrders');
              const latestOrders = salesOrdersRef.current || [];
              const targetOrder = latestOrders.find(o => String(o.id) === String(id));
              if (targetOrder && isOrderEditLocked(targetOrder)) {
                showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다.', 'info');
                return false;
              }
              const nextOrders = withoutSecrets(filterBundleListForCompany(companyId, 'salesOrders', latestOrders.map(o => String(o.id) === String(id) ? { ...o, ...updates, updatedAt: new Date().toISOString() } : o)));
              await saveBundle(companyId, 'salesOrders', nextOrders);
              salesOrdersRef.current = nextOrders;
              setSalesOrders(nextOrders);
              return true;
            } catch (err) {
              console.error(err);
              alert('수주 상태 업데이트 중 오류가 발생했습니다: ' + (err?.message || ''));
              return false;
            }
          });
        }}
        inventory={inventory}
        onMoveStock={onMoveStock}
        onRevertAutoMoveStock={onRevertAutoMoveStock}
        onToggleOrderItemsLoad={onToggleOrderItemsLoad}
        onOpenInventoryTransfer={openInventoryTransfer}
      />}
      
      {isCashReportOpen && <CashReport onClose={() => setIsCashReportOpen(false)} purchaseInvoices={purchaseInvoices} salesInvoices={salesInvoices} staffList={effectiveStaffList} defaultTab={cashReportTab} />}
      {isSalesReportOpen && (
        <SalesReport 
          onClose={() => setIsSalesReportOpen(false)} 
          salesInvoices={salesInvoices} 
          salesOrders={salesOrders} 
          products={products} 
          partners={partners}
          warehouses={warehouses}
          categories={categories}
          staffList={effectiveStaffList}
          inventory={inventory}
          currentUser={currentUser}
        />
      )}
      {isInteractiveAnalyticsOpen && (
        <InteractiveAnalyticsModal
          onClose={() => setIsInteractiveAnalyticsOpen(false)}
          salesInvoices={salesInvoices}
          salesOrders={salesOrders}
          purchaseInvoices={purchaseInvoices}
          products={products}
          partners={partners}
          staffList={effectiveStaffList}
          expenses={expenses}
          actionLogs={actionLogs}
        />
      )}
       {isOrderReportOpen && <OrderReport 
        onClose={() => setIsOrderReportOpen(false)} 
        salesOrders={salesOrders} 
        staffList={effectiveStaffList} 
        onEditOrder={(order) => {
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order);
          setSalesOrderSource('orderReport');
          setIsSalesOrderOpen(true);
          setIsOrderReportOpen(false);
        }}
      />}
      {isDailyInventoryReportOpen && <InventoryReport 
        onClose={() => setIsDailyInventoryReportOpen(false)} 
        products={products} 
        setProducts={setProducts}
        categories={categories}
        setCategories={setCategories}
        currentUser={currentUser}
        warehouses={warehouses}
        inventory={inventory}
        historyData={inventoryTransferHistory}
        partners={partners}
        purchaseInvoices={purchaseInvoices}
        salesInvoices={salesInvoices}
        salesOrders={salesOrders}
        onOpenSalesInvoice={openSalesInvoice}
        onOpenSalesOrder={(order) => {
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order);
          setIsSalesOrderOpen(true);
        }}
        onOpenPurchaseInvoice={openPurchaseInvoice}
        onOpenInventoryTransfer={openInventoryTransfer}
        defaultTab="daily" 
        staffList={effectiveStaffList}
        schedules={schedules}
        setSchedules={setSchedules}
        onMoveStock={onMoveStock}
      />}
      {isFinalInventoryReportOpen && <InventoryReport 
        onClose={() => setIsFinalInventoryReportOpen(false)} 
        products={products} 
        setProducts={setProducts}
        categories={categories}
        setCategories={setCategories}
        currentUser={currentUser}
        warehouses={warehouses}
        inventory={inventory}
        historyData={inventoryTransferHistory}
        partners={partners}
        purchaseInvoices={purchaseInvoices}
        salesInvoices={salesInvoices}
        salesOrders={salesOrders}
        onOpenSalesInvoice={openSalesInvoice}
        onOpenSalesOrder={(order) => {
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order);
          setIsSalesOrderOpen(true);
        }}
        onOpenPurchaseInvoice={openPurchaseInvoice}
        onOpenInventoryTransfer={openInventoryTransfer}
        defaultTab="final" 
        staffList={effectiveStaffList}
        schedules={schedules}
        setSchedules={setSchedules}
        onMoveStock={onMoveStock}
      />}
      {isPartnerInventoryReportOpen && <InventoryReport 
        onClose={() => setIsPartnerInventoryReportOpen(false)} 
        products={products} 
        setProducts={setProducts}
        categories={categories}
        setCategories={setCategories}
        currentUser={currentUser}
        warehouses={warehouses}
        inventory={inventory}
        historyData={inventoryTransferHistory}
        partners={partners}
        purchaseInvoices={purchaseInvoices}
        salesInvoices={salesInvoices}
        salesOrders={salesOrders}
        onOpenSalesInvoice={openSalesInvoice}
        onOpenSalesOrder={(order) => {
          if (order && isOrderEditLocked(order)) {
            showToast('납품 완료(전표발행)된 주문서는 수정할 수 없습니다. 추가 주문은 새 수주서로 등록해주세요.', 'info');
            return;
          }
          setEditingOrder(order);
          setIsSalesOrderOpen(true);
        }}
        onOpenPurchaseInvoice={openPurchaseInvoice}
        onOpenInventoryTransfer={openInventoryTransfer}
        defaultTab="partner" 
        staffList={effectiveStaffList}
        schedules={schedules}
        setSchedules={setSchedules}
        onMoveStock={onMoveStock}
      />}
      {isReceivablesReportOpen && <ReceivablesReport onClose={() => setIsReceivablesReportOpen(false)} partners={partners} salesInvoices={salesInvoices} setPartners={setPartners} staffList={effectiveStaffList} />}
      {isEditDeleteReportOpen && <EditDeleteReport onClose={() => setIsEditDeleteReportOpen(false)} actionLogs={actionLogs} />}
      {isCashBookOpen && (
        <CashBook 
          onClose={() => setIsCashBookOpen(false)} 
          expenses={expenses}
          salesInvoices={salesInvoices}
          purchaseInvoices={purchaseInvoices}
          staffList={effectiveStaffList}
          currentUser={currentUser}
          partners={partners}
          accounts={accounts}
          onOpenExpenseRegistration={() => {
            setIsCashBookOpen(false);
            setIsExpenseRegistrationOpen(true);
          }}
          onOpenSalesInvoice={(inv) => {
            openSalesInvoice(inv);
          }}
          onOpenPurchaseInvoice={(inv) => {
            openPurchaseInvoice(inv);
          }}
        />
      )}
      {isDepositSlipOpen && (
        <DepositSlipModal
          onClose={() => { setIsDepositSlipOpen(false); setEditingDepositSlip(null); }}
          initialData={editingDepositSlip}
          salesInvoices={salesInvoices}
          partners={partners}
          accounts={accounts}
          staffList={effectiveStaffList}
          warehouses={warehouses}
          currentUser={currentUser}
          companySettings={companySettings}
          onSave={handleSaveSalesInvoice}
          onDeleteInvoice={handleDeleteSalesInvoice}
          onOpenLedger={openSalesLedger}
          onOpenDepositSlipManagement={() => setIsDepositSlipManagementOpen(true)}
          zIndex={10200}
        />
      )}
      {isDepositSlipManagementOpen && (
        <DepositSlipManagement
          onClose={() => setIsDepositSlipManagementOpen(false)}
          salesInvoices={salesInvoices}
          partners={partners}
          accounts={accounts}
          staffList={effectiveStaffList}
          warehouses={warehouses}
          currentUser={currentUser}
          onSaveSalesInvoice={handleSaveSalesInvoice}
          onDeleteInvoice={handleDeleteSalesInvoice}
          onOpenSalesInvoice={openSalesInvoice}
          onOpenLedger={openSalesLedger}
          zIndex={10000}
        />
      )}
      {isWithdrawalSlipManagementOpen && (
        <WithdrawalSlipManagement
          onClose={() => setIsWithdrawalSlipManagementOpen(false)}
          purchaseInvoices={purchaseInvoices}
          partners={partners}
          accounts={accounts}
          staffList={effectiveStaffList}
          warehouses={warehouses}
          currentUser={currentUser}
          onSavePurchaseInvoice={handleSavePurchaseInvoice}
          onDeleteInvoice={handleDeletePurchaseInvoice}
          onOpenPurchaseInvoice={openPurchaseInvoice}
          onOpenLedger={openPurchaseLedger}
          zIndex={10000}
        />
      )}
      {isExpenseRegistrationOpen && (
        <ExpenseRegistration 
          onClose={() => setIsExpenseRegistrationOpen(false)} 
          staffList={effectiveStaffList} 
          expenses={expenses}
          onSave={async (newExp) => {
            try {
              const companyId = currentUser?.companyId;
              await ensureCompanyBundleScope(companyId, 'expenses');
              const id = newExp.id || Date.now();
              const fullExp = cleanForFirestore({ ...newExp, id, companyId, updatedAt: new Date().toISOString() });
              const nextExpenses = withoutSecrets(filterBundleListForCompany(companyId, 'expenses', [...expenses.filter(e => String(e.id) !== String(id)), fullExp]));
              await saveBundle(companyId, 'expenses', nextExpenses);
              setExpenses(nextExpenses);
              return true;
            } catch (err) {
              console.error(err);
              alert('경비 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
              return false;
            }
          }}
        />
      )}
      {isStaffPerformanceReportOpen && <StaffPerformanceReport onClose={() => setIsStaffPerformanceReportOpen(false)} staffList={effectiveStaffList} salesInvoices={salesInvoices} />}
      {isDataManagerOpen && (
        <DataManager 
          currentUser={currentUser}
          fullData={fullERPData}
          onClose={() => setIsDataManagerOpen(false)} 
          onSaveAll={() => {
            const data = fullERPData;
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `erp_backup_${new Date().toISOString().split('T')[0]}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
          onRestoreAll={async (data, skipConfirm = false, onProgress = null) => {
            if (!skipConfirm && !window.confirm('모든 현재 데이터가 덮어씌워집니다. 계속하시겠습니까?')) {
              return { success: false, cancelled: true };
            }

            try {
              const companyId = currentUser?.companyId;
              if (!companyId || companyId === 'default' || companyId === 'default_company') {
                const msg = '유효한 회사 계정이 확인되지 않아 데이터를 복원할 수 없습니다.';
                if (onProgress) onProgress({ percent: 0, currentStep: '복원 오류 발생', detail: msg, isError: true, isComplete: false });
                alert(msg);
                return { success: false, message: msg };
              }

              const root = (data && typeof data === 'object' && (data.data || data.backupData || data.erpData || data)) || {};

              if (onProgress) {
                onProgress({
                  percent: 5,
                  currentStep: '복원 대상 데이터 검증 및 분석 중...',
                  detail: '데이터 무결성 검증 및 컬렉션 수집',
                  isError: false,
                  isComplete: false
                });
              }

              const collections = [
                { name: 'staffList', label: '직원 명부' },
                { name: 'schedules', label: '일정 내역' },
                { name: 'scheduleTypes', bundleName: 'schedule_types', altKeys: ['schedule_types'], label: '일정 분류' },
                { name: 'products', label: '품목 마스터' },
                { name: 'categories', label: '품목 카테고리' },
                { name: 'partners', label: '거래처 정보' },
                { name: 'accounts', label: '금융/계좌' },
                { name: 'purchaseInvoices', label: '매입/지급 전표' },
                { name: 'purchaseOrders', label: '발주서' },
                { name: 'salesInvoices', label: '매출/입금 전표' },
                { name: 'salesOrders', label: '수주서' },
                { name: 'quotations', label: '주문서/견적서' },
                { name: 'warehouses', label: '창고/차량창고' },
                { name: 'vehicles', label: '차량 정보' },
                { name: 'vehicleLogs', label: '차량 운행일지' },
                { name: 'inventoryAdjustments', label: '재고조정 내역' },
                { name: 'inventoryTransferHistory', label: '재고이동 내역' },
                { name: 'stockTransferRequests', label: '상하차 요청서' },
                { name: 'returnRequests', label: '반품·손실 요청서' },
                { name: 'expenses', label: '경비지출 내역' },
                { name: 'specialPrices', label: '거래처별 특별단가' },
                { name: 'actionLogs', label: '최근 처리현황 로그' }
              ];

              const resolveCollectionItems = (col) => {
                if (Array.isArray(root[col.name])) return root[col.name];
                if (Array.isArray(col.altKeys)) {
                  for (const ak of col.altKeys) {
                    if (Array.isArray(root[ak])) return root[ak];
                  }
                }
                return null;
              };

              const singleDocConfigs = [
                { name: 'inventory', label: '재고 현황', setter: setInventory, alsoBundleKey: true },
                { name: 'physicalInventory', label: '실사 재고 현황', setter: typeof setPhysicalInventory !== 'undefined' ? setPhysicalInventory : null },
                { name: 'systemSettings', label: '시스템 설정', setter: setSystemSettings },
                { name: 'favoriteMenus', label: '즐겨찾기 메뉴', setter: typeof setFavoriteMenus !== 'undefined' ? setFavoriteMenus : null },
                { name: 'staffZones', label: '직원 구역', setter: typeof setStaffZones !== 'undefined' ? setStaffZones : null },
                { name: 'staffJobTitles', label: '직원 직책', setter: typeof setStaffJobTitles !== 'undefined' ? setStaffJobTitles : null }
              ];

              let totalItemCount = 0;
              collections.forEach(c => {
                const items = resolveCollectionItems(c);
                if (Array.isArray(items)) totalItemCount += items.length;
              });
              if (totalItemCount === 0) totalItemCount = 1;

              const stateSetters = {
                staffList: setStaffList,
                schedules: setSchedules,
                scheduleTypes: setScheduleTypes,
                products: setProducts,
                categories: setCategories,
                partners: setPartners,
                accounts: setAccounts,
                purchaseInvoices: setPurchaseInvoices,
                purchaseOrders: setPurchaseOrders,
                salesInvoices: setSalesInvoices,
                salesOrders: setSalesOrders,
                quotations: setQuotations,
                warehouses: setWarehouses,
                vehicles: typeof setVehicles !== 'undefined' ? setVehicles : null,
                vehicleLogs: typeof setVehicleLogs !== 'undefined' ? setVehicleLogs : null,
                inventoryAdjustments: typeof setInventoryAdjustments !== 'undefined' ? setInventoryAdjustments : null,
                inventoryTransferHistory: typeof setInventoryTransferHistory !== 'undefined' ? setInventoryTransferHistory : null,
                stockTransferRequests: typeof setStockTransferRequests !== 'undefined' ? setStockTransferRequests : null,
                returnRequests: typeof setReturnRequests !== 'undefined' ? setReturnRequests : null,
                expenses: setExpenses,
                specialPrices: setSpecialPrices,
                actionLogs: setActionLogs
              };

              let processedItemCount = 0;
              const failedCollections = [];

              for (let colIdx = 0; colIdx < collections.length; colIdx++) {
                const col = collections[colIdx];
                const rawItems = resolveCollectionItems(col);
                if (!Array.isArray(rawItems) || rawItems.length === 0) continue;

                const targetBundleName = col.bundleName || col.name;

                // 1. 현재 회원사 ID로 강제 스탬핑 및 구 회사 접두사(rep_no1dmkr_ 등) 정리
                let stampedItems = rawItems.map((item, idx) => {
                  if (col.name === 'scheduleTypes' && typeof item === 'string') {
                    return { id: `st_restored_${idx}`, name: item, color: '#3b82f6', companyId };
                  }
                  if (!item || typeof item !== 'object') return item;
                  const clean = { ...item };
                  delete clean._docId;
                  if (String(companyId) !== 'no1dmkr' && typeof clean.id === 'string' && clean.id.startsWith('rep_no1dmkr_')) {
                    clean.id = `${companyId}_restored_${idx}_${Date.now()}`;
                  }
                  clean.companyId = companyId;
                  return cleanForFirestore(clean);
                });

                // 직원명부 복원 시: 현재 로그인한 관리자 대표 카드를 보존 및 관리자 연결 상태로 병합
                if (col.name === 'staffList' && currentUser) {
                  const hasCurrent = stampedItems.some(s =>
                    (currentUser.uid && (s.id === currentUser.uid || s.linkedUid === currentUser.uid)) ||
                    (currentUser.email && (s.email === currentUser.email || s.linkedEmail === currentUser.email)) ||
                    (currentUser.userId && s.userId === currentUser.userId)
                  );
                  if (!hasCurrent) {
                    const repStaff = {
                      id: currentUser.authUid || currentUser.uid || `${companyId}_admin`,
                      userId: currentUser.userId || (currentUser.email ? currentUser.email.split('@')[0] : 'admin'),
                      name: currentUser.name || '대표자',
                      phone: currentUser.phone || '',
                      email: currentUser.email || '',
                      role: 'admin',
                      jobTitle: '대표',
                      department: '경영진',
                      zone: '본사',
                      warehouse: '기본 창고',
                      isCompanyAdmin: true,
                      isMasterAdmin: true,
                      accountStatus: 'linked',
                      linkedUid: currentUser.authUid || currentUser.uid || '',
                      linkedEmail: currentUser.email || '',
                      linkedAt: new Date().toISOString(),
                      sequence: 1,
                      permissions: { ALL: true, orders: true, loading: true, delivery: true, invoices: true, inventory: true, catalog: true, reports: true },
                      companyId,
                      createdAt: new Date().toISOString(),
                      updatedAt: new Date().toISOString()
                    };
                    stampedItems = [repStaff, ...stampedItems];
                  } else {
                    stampedItems = stampedItems.map(s => {
                      if ((currentUser.uid && (s.id === currentUser.uid || s.linkedUid === currentUser.uid)) ||
                          (currentUser.email && (s.email === currentUser.email || s.linkedEmail === currentUser.email)) ||
                          (currentUser.userId && s.userId === currentUser.userId)) {
                        return {
                          ...s,
                          companyId,
                          linkedUid: currentUser.authUid || currentUser.uid || s.linkedUid,
                          linkedEmail: currentUser.email || s.linkedEmail,
                          accountStatus: 'linked',
                          isCompanyAdmin: true,
                          isMasterAdmin: true
                        };
                      }
                      return s;
                    });
                  }
                }

                // 2. 서버 청크 번들(saveBundle) 실제 완료 시까지 대기 (타임아웃 강제 중단 금지)
                try {
                  await saveBundle(companyId, targetBundleName, stampedItems, {
                    onProgress: ({ uploadedChunks, totalChunks, uploadedItems, totalItems }) => {
                      if (!onProgress) return;
                      const currentDone = processedItemCount + Math.min(uploadedItems, stampedItems.length);
                      const pct = 5 + Math.round((currentDone / totalItemCount) * 82);
                      onProgress({
                        percent: Math.min(88, pct),
                        currentStep: `[${col.label}] 서버 저장 중 (${uploadedChunks}/${totalChunks})...`,
                        currentCount: currentDone,
                        totalCount: totalItemCount,
                        detail: `${col.label} 청크 ${uploadedChunks}/${totalChunks} (${uploadedItems.toLocaleString()} / ${totalItems.toLocaleString()}건) 저장 완료`
                      });
                    }
                  });

                  // 서버 저장 성공 후에만 React 상태 및 로컬 reconciled 플래그 반영
                  if (stateSetters[col.name]) {
                    stateSetters[col.name](stampedItems);
                  }
                  if (col.name === 'scheduleTypes') {
                    try { localStorage.setItem(`scheduleTypes_${companyId}`, JSON.stringify(stampedItems)); } catch (e) {}
                  }
                  try {
                    localStorage.removeItem(`bundle_reconciled_${col.name}_${companyId}`);
                    localStorage.removeItem(`bundle_reconciled_${targetBundleName}_${companyId}`);
                  } catch (e) {}

                  processedItemCount += stampedItems.length;

                  if (onProgress) {
                    const pct = 5 + Math.round((processedItemCount / totalItemCount) * 82);
                    onProgress({
                      percent: Math.min(88, pct),
                      currentStep: `[${col.label}] 서버 복원 완료`,
                      currentCount: processedItemCount,
                      totalCount: totalItemCount,
                      detail: `${col.label} (${stampedItems.length.toLocaleString()}건) 서버 저장 완료 (${processedItemCount.toLocaleString()} / ${totalItemCount.toLocaleString()}건)`
                    });
                  }
                } catch (bundleErr) {
                  console.error(`[Restore] saveBundle failed for ${targetBundleName}:`, bundleErr);
                  failedCollections.push({
                    name: col.name,
                    label: col.label,
                    count: stampedItems.length,
                    error: bundleErr?.message || String(bundleErr)
                  });
                  if (onProgress) {
                    const pct = 5 + Math.round((processedItemCount / totalItemCount) * 82);
                    onProgress({
                      percent: Math.min(88, pct),
                      currentStep: `[${col.label}] 서버 저장 실패`,
                      currentCount: processedItemCount,
                      totalCount: totalItemCount,
                      detail: `${col.label} 저장 오류: ${bundleErr?.message || bundleErr}`,
                      isError: true
                    });
                  }
                }

                await new Promise(r => setTimeout(r, 10));
              }

              if (onProgress) {
                onProgress({
                  percent: 90,
                  currentStep: '시스템 설정 및 재고 서버 저장 중...',
                  currentCount: processedItemCount,
                  totalCount: totalItemCount,
                  detail: '단일 설정 문서(재고, 환경설정, 즐겨찾기, 구역/직책)를 서버에 저장 중...'
                });
              }

              for (const sd of singleDocConfigs) {
                if (root[sd.name] === undefined || root[sd.name] === null) continue;
                const rawVal = (root[sd.name] && typeof root[sd.name] === 'object' && root[sd.name].value !== undefined)
                  ? root[sd.name].value
                  : root[sd.name];
                let cleanVal = cleanForFirestore(rawVal);
                let docPayload = cleanForFirestore({ value: cleanVal, companyId });
                if (getUtf8ByteLength(JSON.stringify(docPayload)) > 650000) {
                  cleanVal = sanitizeFirestoreValue(cleanVal, { stripLargeDataUri: true });
                  docPayload = cleanForFirestore({ value: cleanVal, companyId });
                }

                try {
                  try {
                    await writeWithRetry(() => setDoc(doc(db, 'companies', companyId, 'settings', sd.name), docPayload, { merge: true }));
                  } catch (primaryErr) {
                    if ((sd.name === 'inventory' || sd.name === 'physicalInventory') && isSettingsPathRejectedError(primaryErr)) {
                      await saveInventorySnapshotToOperations(companyId, sd.name, cleanVal);
                      const errText = String(primaryErr?.message || '').toLowerCase();
                      if (errText.includes('너무 큽니다') || errText.includes('resource-exhausted')) {
                        await setDoc(doc(db, 'companies', companyId, 'settings', sd.name), {
                          _redirectedToOperations: true,
                          companyId,
                          updatedAt: new Date().toISOString()
                        }).catch(() => {});
                      }
                    } else {
                      throw primaryErr;
                    }
                  }

                  if (sd.setter) sd.setter(cleanVal);
                  try {
                    localStorage.setItem(`${sd.name}_${companyId}`, JSON.stringify(cleanVal));
                    if (sd.alsoBundleKey) {
                      localStorage.setItem(`bundle_${sd.name}_${companyId}`, JSON.stringify(cleanVal));
                    }
                  } catch (e) {}
                } catch (sdErr) {
                  console.error(`[Restore] ${sd.name} cloud save failed:`, sdErr);
                  failedCollections.push({
                    name: sd.name,
                    label: sd.label,
                    count: 1,
                    error: sdErr?.message || String(sdErr)
                  });
                }
              }

              if (root.companySettings || root.systemSettings?.company) {
                const compInfo = root.companySettings || root.systemSettings?.company;
                const serverCompPayload = cleanForFirestore({
                  name: compInfo.name || compInfo.companyName || undefined,
                  businessNo: compInfo.businessNo || compInfo.bizNum || undefined,
                  ceo: compInfo.ceo || compInfo.representative || undefined,
                  phone: compInfo.phone || compInfo.tel || compInfo.managerContact || undefined,
                  address: compInfo.address || undefined,
                  updatedAt: new Date().toISOString()
                });
                const localComp = {
                  id: companyId,
                  name: compInfo.name || compInfo.companyName,
                  companyName: compInfo.name || compInfo.companyName,
                  businessNo: compInfo.businessNo || compInfo.bizNum || '',
                  bizNum: compInfo.businessNo || compInfo.bizNum || '',
                  ceo: compInfo.ceo || compInfo.representative || '',
                  phone: compInfo.phone || compInfo.tel || compInfo.managerContact || '',
                  tel: compInfo.phone || compInfo.tel || compInfo.managerContact || '',
                  email: compInfo.email || currentUser?.email || '',
                  status: 'active'
                };
                try {
                  if (Object.keys(serverCompPayload).length > 1) {
                    await setDoc(doc(db, 'companies', companyId), serverCompPayload, { merge: true });
                  }
                  setCompanySettings(prev => ({ ...(prev || {}), ...localComp }));
                  localStorage.setItem(`companySettings_${companyId}`, JSON.stringify(localComp));
                } catch (compErr) {
                  console.warn('[Restore] companySettings cloud save warning:', compErr);
                }
              }

              // 재로그인 및 새로고침 시 세션과 캐시가 삭제되지 않도록 authCacheOwner와 currentUser 보존
              if (currentUser) {
                try {
                  localStorage.setItem('currentUser', JSON.stringify(currentUser));
                  localStorage.setItem('autoLogin', 'true');
                  const permissions = Object.fromEntries(Object.entries(currentUser.permissions || {}).sort(([a],[b])=>a.localeCompare(b)));
                  const owner = JSON.stringify([currentUser.authUid || currentUser.uid, currentUser.companyId, currentUser.authRole || currentUser.role, permissions]);
                  localStorage.setItem('authCacheOwner', owner);
                } catch (e) {}
              }

              if (failedCollections.length > 0) {
                const failedSummary = failedCollections
                  .map(f => `- ${f.label} (${f.count.toLocaleString()}건): ${f.error}`)
                  .join('\n');
                const failDetail = `${failedCollections.length}개 항목이 서버 저장에 실패했습니다. (성공: ${processedItemCount.toLocaleString()} / ${totalItemCount.toLocaleString()}건)`;
                if (onProgress) {
                  onProgress({
                    percent: Math.min(95, Math.max(5, Math.round((processedItemCount / totalItemCount) * 95))),
                    currentStep: '일부 데이터 서버 저장 실패',
                    currentCount: processedItemCount,
                    totalCount: totalItemCount,
                    detail: failDetail,
                    isComplete: false,
                    isError: true,
                    failedCollections
                  });
                }
                const headerMsg = processedItemCount === 0
                  ? `서버에 데이터를 저장하지 못했습니다.\n(성공: 0건 / 실패 항목: ${failedCollections.length}종)`
                  : `일부 데이터만 서버에 저장되었고 나머지 항목은 기록하지 못했습니다.\n(성공: ${processedItemCount.toLocaleString()}건 / 실패 항목: ${failedCollections.length}종)`;
                alert(`${headerMsg}\n\n${failedSummary}\n\n새로고침 시 서버에 미저장된 항목은 유지되지 않으므로 서버 설정·네트워크·권한을 확인해 주세요.`);
                return { success: false, failedCollections, processedItemCount, totalItemCount };
              }

              if (onProgress) {
                onProgress({
                  percent: 100,
                  currentStep: '데이터 복원 완료!',
                  currentCount: totalItemCount,
                  totalCount: totalItemCount,
                  detail: '모든 데이터가 서버와 로컬 캐시에 안전하게 저장되었습니다. 시스템을 새로고침합니다.',
                  isComplete: true,
                  isError: false
                });
              }

              alert('데이터가 성공적으로 복원되었습니다. 시스템을 새로고침합니다.');
              await new Promise(r => setTimeout(r, 800));
              setIsDataManagerOpen(false);
              window.location.reload();
              return { success: true, processedItemCount, totalItemCount };
            } catch (err) {
              console.error('Restore all error:', err);
              if (onProgress) onProgress({ percent: 0, currentStep: '복원 오류 발생', detail: err.message, isComplete: false, isError: true });
              alert('데이터 복구 중 오류가 발생했습니다: ' + err.message);
              return { success: false, message: err.message };
            }
          }}
          onDeleteAll={async (enteredPassword, onProgress = null) => {
            const uid = currentUser?.userId;
            const companyId = currentUser?.companyId || 'default';

            console.log(`[Delete All] Initiating deletion for company: ${companyId}, user: ${uid}`);

            if (onProgress) {
              onProgress({
                percent: 5,
                currentStep: '관리자 권한 및 비밀번호 대조 중...',
                currentCount: 0,
                totalCount: 0,
                detail: '보안 권한 확인 중...'
              });
            }

            // 1. 관리자 권한 확인 (동기식 우선)
            const hasAdminPrivilege = ['tenant_admin','platform_admin'].includes(authSession?.authRole);

            let compData = null;
            try {
              const compSnap = await Promise.race([
                getDoc(doc(db, 'companies', companyId)),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500))
              ]);
              if (compSnap && compSnap.exists()) compData = compSnap.data();
            } catch (err) {
              console.warn("[Delete All] Company doc query skipped or timed out:", err);
            }

            const initialAdminId = compData?.adminId || compData?.email || compData?.id || companyId;
            const isInitialAdmin = uid && (
              uid.toLowerCase() === String(initialAdminId).toLowerCase() ||
              uid.toLowerCase() === String(compData?.email || '').toLowerCase() ||
              uid.toLowerCase() === String(compData?.id || '').toLowerCase() ||
              uid.toLowerCase() === String(companyId).toLowerCase()
            );

            if (!hasAdminPrivilege) {
              return { 
                success: false, 
                message: `전체 데이터 초기화는 해당 회원사의 관리자(최초 가입 ID: ${initialAdminId}) 계정으로만 진행할 수 있습니다.` 
              };
            }

            // Firebase Auth reauthentication replaces all legacy password comparisons.
            let isPasswordValid = false;
            try { await reauthenticate(enteredPassword); isPasswordValid = true; } catch { /* fail closed */ }

            if (!isPasswordValid) {
              return { 
                success: false, 
                message: '회원사 관리자 비밀번호가 일치하지 않습니다. 등록된 비밀번호를 다시 확인해 주세요.' 
              };
            }

            try {
              window.__isResettingData = true;
              if (storageSyncTimerRef.current) clearTimeout(storageSyncTimerRef.current);
              if (salesBundleSyncTimerRef.current) clearTimeout(salesBundleSyncTimerRef.current);
              if (purchaseBundleSyncTimerRef.current) clearTimeout(purchaseBundleSyncTimerRef.current);

              // 보존할 최초 가입 관리자 ID 확정
              const adminUserId = String(initialAdminId || uid || companyId).trim();
              const preservedAdmin = {
                id: currentUser?.id || 1,
                userId: adminUserId,
                name: compData?.ceo || compData?.name || currentUser?.name || '대표관리자',
                jobTitle: '대표',
                role: 'admin',
                warehouse: '',
                zone: '',
                email: currentUser?.email || compData?.email || '',
                companyId: companyId,
                permissions: {
                  ALL: true,
                  salesOrder: true, salesInvoice: true, quotation: true, depositSlip: true,
                  purchaseInvoice: true, purchaseOrder: true, withdrawalSlip: true,
                  salesLedger: true, purchaseLedger: true, cashBook: true, expense: true,
                  inventoryReport: true, inventoryTransfer: true, inventoryAudit: true,
                  partnerManagement: true, productManagement: true, warehouseManagement: true,
                  accountManagement: true, staffManagement: true, salesReport: true,
                  staffPerformance: true, scheduleManagement: true, dataManager: true,
                  systemSettings: true
                },
                createdAt: compData?.createdAt || new Date().toISOString()
              };

              // 3. 서버 관리자 권한(Admin SDK) 기반 전체 데이터 영구 삭제 실행 (실패 시 로컬 캐시를 지우지 않고 오류 반환)
              if (onProgress) {
                onProgress({
                  percent: 25,
                  currentStep: '파이어베이스 서버 데이터 영구 삭제 요청 중...',
                  currentCount: 0,
                  totalCount: 0,
                  detail: '서버에서 모든 컬렉션, 번들, 청크 및 재고 문서를 영구 삭제하고 있습니다...'
                });
              }

              const resetRes = await callAuth('tenantResetCompanyData', {
                companyId,
                preservedAdmin
              });
              if (!resetRes || resetRes.ok !== true) {
                throw new Error('서버 전체 삭제 응답이 올바르지 않습니다.');
              }

              const finalAdmin = resetRes.preservedAdmin || preservedAdmin;
              const finalVer = Number(resetRes.resetVer) || (Math.floor(Date.now() / 1000) + 100);
              const deletedDocsCount = Number(resetRes.deletedDocsCount || 0);

              if (onProgress) {
                onProgress({
                  percent: 85,
                  currentStep: '로컬 캐시 및 화면 상태 초기화 중...',
                  currentCount: deletedDocsCount,
                  totalCount: deletedDocsCount,
                  detail: `서버 문서 ${deletedDocsCount.toLocaleString()}건 삭제 완료. 로컬 캐시를 정리합니다...`
                });
              }

              // 4. 메모리 React 상태 초기화
              setProducts([]);
              setCategories([]);
              setPartners([]);
              setSalesOrders([]);
              setPurchaseOrders([]);
              setQuotations([]);
              setSalesInvoices([]);
              setPurchaseInvoices([]);
              setAccounts([]);
              setInventory({});
              setPhysicalInventory({});
              setInventoryAdjustments([]);
              setInventoryTransferHistory([]);
              setActionLogs([]);
              setSchedules([]);
              setScheduleTypes([]);
              setWarehouses([]);
              setExpenses([]);
              setSpecialPrices([]);
              setStaffZones([]);
              setStaffJobTitles([]);
              setStaffList([finalAdmin]);

              // 5. 서버 삭제 성공 후 로컬 스토리지 / IndexedDB 정리 (라이선스, 인증 소유자, 활성 회사, 대시보드 레이아웃, 현재 계정 보존)
              const license = localStorage.getItem(`licenseData_${companyId}`);
              const savedAuthCacheOwner = localStorage.getItem('authCacheOwner');
              const savedActiveCompanyId = localStorage.getItem('activeCompanyId');
              const savedDashboardLayout = loadLocalDashboardLayout(currentUser);
              const mergedCurrentUser = {
                ...(currentUser || {}),
                ...finalAdmin,
                companyId,
                role: finalAdmin.role || currentUser?.role || 'admin',
                authRole: currentUser?.authRole || 'tenant_admin',
                permissions: currentUser?.permissions || finalAdmin.permissions || { ALL: true }
              };

              localStorage.clear();
              try { sessionStorage.clear(); } catch (e) {}
              await clearAllIdbBundles();

              if (license) localStorage.setItem(`licenseData_${companyId}`, license);
              if (savedAuthCacheOwner) localStorage.setItem('authCacheOwner', savedAuthCacheOwner);
              if (savedActiveCompanyId) localStorage.setItem('activeCompanyId', savedActiveCompanyId);
              if (savedDashboardLayout) saveLocalDashboardLayout(currentUser, savedDashboardLayout);
              localStorage.setItem('system_cleaned_ver', '20260509_v3');
              localStorage.setItem('currentUser', JSON.stringify(mergedCurrentUser));

              BUNDLE_COLLECTIONS.forEach(col => {
                const resetData = col === 'staffList' ? [finalAdmin] : [];
                localStorage.setItem(`bundle_${col}_${companyId}`, JSON.stringify(resetData));
                localStorage.setItem(`${col}_${companyId}`, JSON.stringify(resetData));
                localStorage.setItem(`bundle_ver_${col}_${companyId}`, String(finalVer));
                localStorage.setItem(`bundle_chunks_${col}_${companyId}`, '0');
                localStorage.setItem(`bundle_reconciled_${col}_${companyId}`, 'true');
              });
              localStorage.setItem(`bundle_operations_${companyId}`, JSON.stringify([]));
              localStorage.setItem(`bundle_ver_operations_${companyId}`, String(finalVer));
              localStorage.setItem(`bundle_chunks_operations_${companyId}`, '0');
              localStorage.setItem(`bundle_reconciled_operations_${companyId}`, 'true');
              localStorage.setItem(`inventory_${companyId}`, JSON.stringify({}));
              localStorage.setItem(`physicalInventory_${companyId}`, JSON.stringify({}));

              if (onProgress) {
                onProgress({
                  percent: 100,
                  currentStep: '전체 데이터 영구 삭제 완료!',
                  currentCount: deletedDocsCount,
                  totalCount: deletedDocsCount,
                  detail: `파이어베이스 서버 문서 ${deletedDocsCount.toLocaleString()}건 및 로컬 캐시가 완전히 초기화되었습니다. 재부팅합니다.`,
                  isComplete: true
                });
              }

              await new Promise(r => setTimeout(r, 400));
              window.location.reload();
              return { success: true };
            } catch (err) {
              console.error('Delete all error:', err);
              window.__isResettingData = false;
              if (onProgress) onProgress({ percent: 0, currentStep: '삭제 오류 발생', detail: err.message });
              return { success: false, message: '데이터 초기화 중 오류가 발생했습니다: ' + err.message };
            }
          }}
        />
      )}
      {isPartnerBulkOpen && (
        <BulkEditor 
          type="partner"
          data={partners}
          onClose={() => setIsPartnerBulkOpen(false)}
          onSave={async (updatedData) => {
            try {
              const companyId = currentUser?.companyId || 'default';
              const batch = writeBatch(db);
              updatedData.forEach(partnerData => {
                const docId = partnerData.loginId ? `${companyId}_${partnerData.loginId}` : 
                              partnerData.email ? `${companyId}_${partnerData.email}` : 
                              String(partnerData.id || Date.now() + Math.random());
                const finalData = {
                  ...partnerData,
                  companyId,
                  manager: partnerData.manager || '-',
                  updatedAt: new Date().toISOString()
                };
                batch.set(doc(db, 'companies', companyId, 'partners', docId), finalData);
              });
              await batch.commit();

              setPartners(updatedData);

              // Sync new managers with StaffList
              if (setStaffList && staffList) {
                const currentStaffNames = new Set(staffList.map(s => s.name));
                const newManagers = [...new Set(updatedData.map(p => p.manager))].filter(name => name && name !== '-' && !currentStaffNames.has(name));
                
                if (newManagers.length > 0) {
                  const newStaffEntries = newManagers.map(name => ({
                    id: Date.now() + Math.random(),
                    name,
                    jobTitle: '자동등록담당자',
                    phone: '',
                    email: '',
                    memo: '거래처 일괄 편집을 통해 자동 등록됨'
                  }));
                  
                  const staffBatch = writeBatch(db);
                  newStaffEntries.forEach(staff => {
                    const staffCompositeId = `${companyId}_${staff.name}`;
                    staffBatch.set(doc(db, 'companies', companyId, 'staffList', staffCompositeId), {
                      ...staff,
                      companyId
                    });
                  });
                  await staffBatch.commit();
                  setStaffList(prev => [...prev, ...newStaffEntries]);
                }
              }

              alert('✅ 거래처 일괄 편집 사항이 파이어베이스에 성공적으로 저장되었습니다.');
              setIsPartnerBulkOpen(false);
            } catch (err) {
              console.error('Bulk save partners error:', err);
              alert('거래처 일괄 편집 저장 중 오류가 발생했습니다: ' + err.message);
            }
          }}
          staffList={effectiveStaffList}
          warehouses={warehouses}
        />
      )}
      {isProductBulkOpen && (
        <BulkEditor 
          type="product"
          data={products}
          onClose={() => setIsProductBulkOpen(false)}
          onSave={async (updatedData) => {
            try {
              const companyId = currentUser?.companyId;
              const formattedData = updatedData.map((productData, idx) => {
                const productId = productData.id || (Date.now() + idx);
                return withoutSecrets({
                  ...productData,
                  id: productId,
                  companyId,
                  updatedAt: new Date().toISOString()
                });
              });
              const persistRes = await persistProductsCollection({
                companyId,
                nextProducts: formattedData,
                setProducts,
                currentUser,
                saveBundleFn: saveBundle,
                setLocalBundleFn: null,
                canWriteBundleFn: canWriteBundle,
                prepareSessionScopeFn: prepareSessionScope,
                filterFn: filterBundleListForCompany,
                sanitizer: withoutSecrets
              });

              // Sync new categories with master list
              if (setCategories && categories) {
                const currentCatNames = new Set(categories.map(c => c.name));
                const newCats = [...new Set(formattedData.map(p => p.category))].filter(name => name && !currentCatNames.has(name));
                
                if (newCats.length > 0) {
                  const newCatEntries = newCats.map((name, cIdx) => ({
                    id: Date.now() + cIdx,
                    name,
                    companyId,
                    memo: '품목 일괄 편집을 통해 자동 등록됨',
                    updatedAt: new Date().toISOString()
                  }));
                  const nextCategories = [...categories, ...newCatEntries];
                  await persistCategoriesCollection({
                    companyId,
                    nextCategories,
                    setCategories,
                    currentUser,
                    saveBundleFn: saveBundle,
                    setLocalBundleFn: null,
                    canWriteBundleFn: canWriteBundle,
                    prepareSessionScopeFn: prepareSessionScope,
                    filterFn: filterBundleListForCompany,
                    sanitizer: withoutSecrets
                  });
                }
              }

              if (!persistRes.syncedRemotely) {
                alert('품목 일괄 편집 사항이 화면에는 반영되었으나 서버 동기화에 실패했습니다: ' + (persistRes.syncError?.message || '연결을 확인해 주세요.'));
              } else {
                alert('✅ 품목 일괄 편집 사항이 성공적으로 저장되었습니다.');
              }
              setIsProductBulkOpen(false);
            } catch (err) {
              console.error('Bulk save products error:', err);
              alert('품목 일괄 편집 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
            }
          }}
          categories={categories}
        />
      )}
      {isPartnerExcelOpen && <PartnerExcelManager onClose={() => setIsPartnerExcelOpen(false)} partners={partners} setPartners={setPartners} staffList={effectiveStaffList} setStaffList={setStaffList} currentUser={currentUser} onLogout={handleLogout} />}
      {isProductExcelOpen && <ProductExcelManager onClose={() => setIsProductExcelOpen(false)} products={products} setProducts={setProducts} categories={categories} setCategories={setCategories} currentUser={currentUser} />}
      {isInventoryTransferExcelOpen && (
        <InventoryTransferExcelManager 
          onClose={() => setIsInventoryTransferExcelOpen(false)} 
          inventoryTransferHistory={inventoryTransferHistory} 
          setInventoryTransferHistory={setInventoryTransferHistory} 
          warehouses={warehouses} 
          products={products} 
          currentUser={currentUser} 
        />
      )}
      {isPurchaseLedgerExcelOpen && <PurchaseLedgerExcelManager onClose={() => setIsPurchaseLedgerExcelOpen(false)} purchaseInvoices={purchaseInvoices} setPurchaseInvoices={setPurchaseInvoices} currentUser={currentUser} />}
      {isSalesLedgerExcelOpen && (
        <SalesLedgerExcelManager
          onClose={() => setIsSalesLedgerExcelOpen(false)}
          salesInvoices={salesInvoices}
          setSalesInvoices={setSalesInvoices}
          products={products}
          onInvoicesSynced={(nextList) => { salesInvoicesRef.current = nextList; }}
          currentUser={currentUser}
        />
      )}
      {isMobileSettingsOpen && (
        <MobileSettingsManager 
          currentUser={currentUser}
          onClose={() => setIsMobileSettingsOpen(false)} 
          showToast={showToast} 
        />
      )}
      {isSettingsOpen && (
        <SettingsManager 
          onClose={() => setIsSettingsOpen(false)} 
          currentUser={currentUser} 
          settings={systemSettings}
          companySettings={companySettings}
          staffList={effectiveStaffList}
          onSaveBranding={(newBranding) => {
            if (currentUser?.companyId) {
              updateDoc(doc(db, 'companies', currentUser.companyId), { theme: newBranding });
            }
          }}
          onSaveCompanyInfo={(info) => {
            if (currentUser?.companyId) {
              setCompanySettings(prev => ({ ...(prev || {}), ...info }));
              try {
                const mergedComp = { ...(companySettings || {}), ...info };
                localStorage.setItem(`companySettings_${currentUser.companyId}`, JSON.stringify(mergedComp));
                const devCompanies = JSON.parse(localStorage.getItem('dev_companies') || '[]');
                const idx = devCompanies.findIndex(c => c.id === currentUser.companyId);
                if (idx !== -1) {
                  devCompanies[idx] = { ...devCompanies[idx], ...info };
                  localStorage.setItem('dev_companies', JSON.stringify(devCompanies));
                }
              } catch {}
              setDoc(doc(db, 'companies', currentUser.companyId), info, { merge: true }).catch(e => console.warn('setDoc company error:', e));
            }
          }}
          onSave={(newSettings) => {
            setSystemSettings(newSettings);
            if (currentUser?.companyId) {
              try {
                localStorage.setItem(`systemSettings_${currentUser.companyId}`, JSON.stringify(newSettings));
              } catch {}
              setDoc(doc(db, 'companies', currentUser.companyId, 'settings', 'systemSettings'), { value: newSettings, companyId: currentUser.companyId }, { merge: true }).catch(e => console.warn('update systemSettings error:', e));
            }
            setIsSettingsOpen(false);
          }}
        />
      )}
      {showLicenseAlert && (() => {
        const expDate = licenseData?.expiryDate || '';
        const diffTime = expDate ? (new Date(expDate) - new Date()) : 0;
        const diffDays = expDate ? Math.ceil(diffTime / (1000 * 60 * 60 * 24)) : 0;
        const isExpired = diffDays < 0 || licenseData?.status === 'expired';
        return (
          <div style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000,
            padding: '16px'
          }}>
            <div style={{
              background: 'white', width: '440px', maxWidth: '100%', borderRadius: '20px',
              padding: '28px 24px', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
              border: isExpired ? '2px solid #ef4444' : '2px solid #f59e0b',
              textAlign: 'center'
            }}>
              <div style={{
                width: '60px', height: '60px', borderRadius: '50%',
                background: isExpired ? '#fef2f2' : '#fffbeb',
                color: isExpired ? '#ef4444' : '#f59e0b',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 16px'
              }}>
                <AlertTriangle size={30} />
              </div>
              <h3 style={{ margin: '0 0 10px', fontSize: '19px', fontWeight: 900, color: '#0f172a' }}>
                {isExpired ? '무료 사용기간이 만료되었습니다' : '무료 사용기간 종료 안내'}
              </h3>
              <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: '#475569', lineHeight: 1.6 }}>
                {isExpired ? (
                  <>무료 체험 기간(<b>{expDate}</b> 만료)이 종료되었습니다.<br />원활한 서비스 계속 이용을 위해 이용권을 연장해 주세요.</>
                ) : (
                  <>최초 가입 무료 사용기간(2개월) 중 1개월이 경과하여 안내드립니다.<br />서비스 만료일(<b>{expDate}</b>)까지 <b>{diffDays}일</b> 남았습니다.</>
                )}
              </p>
              <div style={{
                background: '#f8fafc', borderRadius: '12px', padding: '14px 16px',
                marginBottom: '20px', border: '1px solid #e2e8f0', textAlign: 'left', fontSize: '13px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>현재 플랜</span>
                  <span style={{ color: '#0f172a', fontWeight: 800 }}>{licenseData?.plan || '무료 체험판 (2개월)'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>만료 예정일</span>
                  <span style={{ color: isExpired ? '#ef4444' : '#d97706', fontWeight: 800 }}>{expDate}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748b', fontWeight: 600 }}>남은 기간</span>
                  <span style={{ color: isExpired ? '#ef4444' : '#2563eb', fontWeight: 800 }}>
                    {isExpired ? '만료됨' : `${diffDays}일 남음 (D-${diffDays})`}
                  </span>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button
                  onClick={() => setShowLicenseAlert(false)}
                  style={{
                    flex: 1, padding: '12px', borderRadius: '10px', border: '1px solid #cbd5e1',
                    background: 'white', color: '#475569', fontWeight: 700, fontSize: '14px', cursor: 'pointer'
                  }}
                >
                  닫기
                </button>
                <button
                  onClick={() => {
                    setShowLicenseAlert(false);
                    setIsLicenseOpen(true);
                  }}
                  style={{
                    flex: 1.3, padding: '12px', borderRadius: '10px', border: 'none',
                    background: '#2563eb', color: 'white', fontWeight: 800, fontSize: '14px', cursor: 'pointer'
                  }}
                >
                  이용권 연장하기
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {isLicenseOpen && (
        <LicenseManager 
          onClose={() => setIsLicenseOpen(false)} 
          currentUser={currentUser} 
          licenseData={licenseData} 
          onUpdateLicense={(newLicense) => {
            setLicenseData(newLicense);
            if (currentUser?.companyId) {
              setDoc(doc(db, 'companies', currentUser.companyId, 'settings', 'licenseData'), { value: newLicense }).catch(() => {});
              if (newLicense?.expiryDate) {
                updateDoc(doc(db, 'companies', currentUser.companyId), { expiryDate: newLicense.expiryDate }).catch(() => {});
              }
            }
          }} 
        />
      )}
      {isDashboardSettingsOpen && (
        <DashboardSettingsModal 
          config={dashboardConfig}
          currentUser={currentUser}
          onClose={() => setIsDashboardSettingsOpen(false)}
          onSave={(newWidgets) => {
            setDashboardConfig({ ...dashboardConfig, widgets: newWidgets });
            saveMobileDashboardSettings(currentUser, { widgets: newWidgets });
            setIsDashboardSettingsOpen(false);
            alert('변경사항이 적용 되었습니다.');
          }}
        />
      )}
      {isFavoriteSettingsOpen && (
        <FavoriteSettingsModal 
          currentMenus={favoriteMenus}
          currentUser={currentUser}
          onClose={() => setIsFavoriteSettingsOpen(false)}
          onSave={(newMenus) => {
            const trimmedMenus = (newMenus || []).slice(0, MAX_FAVORITE_MENUS).map(id => (id && canAccessMenuId(currentUser, id)) ? id : null);
            setFavoriteMenus(trimmedMenus);
            // 로컬스토리지 저장
            const key = currentUser?.userId ? `favoriteMenus_${currentUser.userId}` : 'favoriteMenus';
            localStorage.setItem(key, JSON.stringify(trimmedMenus));
            // Firebase 저장
            if (currentUser?.companyId) {
              const docRef = currentUser.userId 
                ? doc(db, 'companies', currentUser.companyId, 'userSettings', currentUser.userId + '_favoriteMenus')
                : doc(db, 'companies', currentUser.companyId, 'settings', 'favoriteMenus');
              setDoc(docRef, { value: trimmedMenus })
                .catch(err => console.warn('Firebase favorite sync failed:', err));
            }
            setIsFavoriteSettingsOpen(false);
            showToast('자주 찾는 메뉴가 저장되었습니다.', 'success');
          }}
        />
      )}
      {selectedSystemNotice && (
        <WindowModal 
          title="시스템 공지사항 상세 안내" 
          onClose={() => setSelectedSystemNotice(null)}
          width="600px"
          height="450px"
        >
          <div style={{ padding: '20px' }}>
            <div style={{ borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '16px' }}>
              <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 600, marginBottom: '6px' }}>
                작성일자: {selectedSystemNotice.date}
              </div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#1e293b', margin: 0 }}>
                {selectedSystemNotice.title}
              </h2>
            </div>
            <div style={{ 
              fontSize: '0.9rem', 
              color: '#334155', 
              lineHeight: '1.6', 
              whiteSpace: 'pre-line',
              backgroundColor: '#f8fafc',
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid #f1f5f9',
              maxHeight: '260px',
              overflowY: 'auto'
            }}>
              {selectedSystemNotice.content}
            </div>
            <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn-primary" onClick={() => setSelectedSystemNotice(null)}>확인</button>
            </div>
          </div>
        </WindowModal>
      )}
      {isInventoryAdjustmentOpen && (
        <InventoryAdjustment 
          onClose={() => setIsInventoryAdjustmentOpen(false)}
          products={products}
          partners={partners}
          warehouses={warehouses}
          currentUser={currentUser}
          onSave={handleSaveAdjustment}
        />
      )}
      {isPhysicalInventoryOpen && (
        <PhysicalInventoryInput 
          onClose={() => setIsPhysicalInventoryOpen(false)}
          products={products}
          categories={categories}
          warehouses={warehouses}
          inventory={inventory}
          currentUser={currentUser}
          onSaveAdjustments={handleSaveStocktakeAdjustments}
          physicalInventory={physicalInventory}
          onUpdatePhysicalCount={handleUpdatePhysicalCount}
        />
      )}
      {isWarehouseInitialStockOpen && (
        <WarehouseInitialStockModal
          onClose={() => setIsWarehouseInitialStockOpen(false)}
          products={products}
          setProducts={setProducts}
          warehouses={warehouses}
          categories={categories}
          currentUser={currentUser}
        />
      )}
      {isInventoryMismatchOpen && (
        <InventoryMismatch 
          onClose={() => {
            setIsInventoryMismatchOpen(false);
            setMismatchInitialWarehouse('');
            setMismatchInitialSearchTerm('');
          }}
          products={products}
          categories={categories}
          warehouses={warehouses}
          inventory={inventory}
          currentUser={currentUser}
          onSaveAdjustments={handleSaveStocktakeAdjustments}
          initialWarehouse={mismatchInitialWarehouse}
          initialSearchTerm={mismatchInitialSearchTerm}
          physicalInventory={physicalInventory}
          onUpdatePhysicalCount={handleUpdatePhysicalCount}
          historyData={inventoryTransferHistory}
          onTransferLossToReturn={(prefill) => openReturnIntake(prefill)}
        />
      )}
      {isTaxReportOpen && (
        <TaxReport 
          onClose={() => setIsTaxReportOpen(false)}
          salesInvoices={salesInvoices}
          purchaseInvoices={purchaseInvoices}
          expenses={expenses}
        />
      )}
      {printingTaxInvoice && (
        <TaxInvoiceDocument 
          invoice={printingTaxInvoice.invoice}
          isTaxFree={printingTaxInvoice.isTaxFree}
          supplier={{
            bizNum: systemSettings.bizNumber,
            name: systemSettings.companyName,
            owner: systemSettings.representative,
            address: systemSettings.address,
            type: systemSettings.businessType,
            item: systemSettings.businessCategory
          }}
          recipient={(() => {
            const p = partners.find(p => p.name === printingTaxInvoice.invoice.partner) || {};
            return {
              ...p,
              bizNum: p.businessNo,
              owner: p.ceo
            };
          })()}
          onClose={() => setPrintingTaxInvoice(null)}
        />
      )}
      {toast.message && (
        <div className={`global-toast ${toast.type}`} style={{
          position: 'fixed', top: '24px', left: '50%', transform: 'translateX(-50%)',
          backgroundColor: toast.type === 'error' ? 'rgba(239, 68, 68, 0.95)' : toast.type === 'success' ? 'rgba(16, 185, 129, 0.95)' : 'rgba(30, 41, 59, 0.95)',
          color: 'white', padding: '16px 32px', borderRadius: '50px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)',
          zIndex: 20000, display: 'flex', alignItems: 'center', gap: '12px', fontWeight: 700,
          fontSize: '1rem', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.2)',
          animation: 'toast-in-top 0.5s cubic-bezier(0.175, 0.885, 0.32, 1.275)'
        }}>
          {toast.type === 'success' ? <CheckCircle2 size={24} /> : <Info size={24} />}
          {toast.message}
        </div>
      )}
      {isRecentActivityModalOpen && (
        <RecentActivityModal 
          onClose={() => setIsRecentActivityModalOpen(false)}
          salesInvoices={salesInvoices}
          purchaseInvoices={purchaseInvoices}
          salesOrders={salesOrders}
          purchaseOrders={purchaseOrders}
          quotations={quotations}
          inventoryMovements={inventoryTransferHistory}
          inventoryAdjustments={inventoryAdjustments}
          activityLogs={actionLogs}
          staffList={effectiveStaffList}
          currentUser={currentUser}
          onDeleteActivity={handleDeleteActivityRecord}
          onDeleteMultipleActivities={handleDeleteMultipleActivities}
          onOpenActivity={handleActivityAction}
          retentionPeriod={activityRetentionPeriod}
          onSaveRetentionPeriod={handleSaveActivityRetentionPeriod}
          deletedActivityIds={deletedActivityIds}
        />
      )}
      {showExitConfirmModal && (
        <WindowModal title="앱 종료 안내" onClose={() => setShowExitConfirmModal(false)}>
          <div style={{ padding: '24px 20px', textAlign: 'center' }}>
            <div style={{ fontSize: '2.5rem', marginBottom: '12px' }}>📱</div>
            <h3 style={{ margin: '0 0 8px 0', fontSize: '1.15rem', color: '#1e293b', fontWeight: 800 }}>
              앱을 종료하시겠습니까?
            </h3>
            <p style={{ margin: '0 0 24px 0', fontSize: '0.85rem', color: '#64748b', lineHeight: 1.5 }}>
              '예'를 누르시면 애플리케이션 접속이 종료됩니다.
            </p>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
              <button 
                onClick={() => {
                  setShowExitConfirmModal(false);
                  showToast('애플리케이션 접속이 종료되었습니다.', 'info');
                  try {
                    window.close();
                  } catch (e) {}
                  setTimeout(() => {
                    window.location.href = "about:blank";
                  }, 300);
                }}
                style={{
                  flex: 1, padding: '12px', borderRadius: '10px', border: 'none',
                  backgroundColor: '#ef4444', color: 'white', fontWeight: 800,
                  fontSize: '0.95rem', cursor: 'pointer', boxShadow: '0 4px 12px rgba(239, 68, 68, 0.3)'
                }}
              >
                예 (종료)
              </button>
              <button 
                onClick={() => setShowExitConfirmModal(false)}
                style={{
                  flex: 1, padding: '12px', borderRadius: '10px', border: '1px solid #cbd5e1',
                  backgroundColor: '#f8fafc', color: '#334155', fontWeight: 800,
                  fontSize: '0.95rem', cursor: 'pointer'
                }}
              >
                아니요 (취소)
              </button>
            </div>
          </div>
        </WindowModal>
      )}
      {((useMissRing === true && mobileSettings.enableMissRing !== false) || useMissRingDevMode === true || isDevAssistantOpen) && (
        <ChatAssistant
          context={getAgentContext()}
          isOpen={isDevAssistantOpen}
          onToggle={() => setIsDevAssistantOpen(!isDevAssistantOpen)}
          companyId={currentUser?.companyId || ''}
          currentUser={currentUser}
        />
      )}
      <PwaInstallPrompt />

      {/* 모바일 최적화 하단 고정 네비게이션 바 (수주 / 상차 / 상차및배송 / 상차요청 / 메뉴) - 모든 메뉴 화면 하단에 상시 표시 */}
      {currentUser && (
        <MobileBottomNav
          currentUser={currentUser}
          onOpenMenu={() => {
            const hadOpenModal = isOrderListOpen || isSalesOrderOpen || isSalesInvoiceOpen || isPurchaseInvoiceOpen || isInventoryTransferOpen || isStockTransferRequestOpen || isMobileSettingsOpen;
            if (hadOpenModal) {
              setIsOrderListOpen(false);
              setIsSalesOrderOpen(false);
              setIsSalesInvoiceOpen(false);
              setIsPurchaseInvoiceOpen(false);
              setIsInventoryTransferOpen(false);
              setIsStockTransferRequestOpen(false);
              setIsMobileSettingsOpen(false);
              window.dispatchEvent(new CustomEvent('linkerx_open_mobile_menu'));
            } else {
              window.dispatchEvent(new CustomEvent('linkerx_toggle_mobile_menu'));
            }
          }}
          activeTab={
            isSalesOrderOpen ? 'sales_order' :
            (isOrderListOpen && orderListInitialTab === 'summary') ? 'loading_check' :
            isOrderListOpen ? 'delivery_order' :
            (isStockTransferRequestOpen && stockTransferRequestMode === 'loading') ? 'loading_request' : ''
          }
          onOpenSalesOrder={() => {
            if (!hasMobileMenuPermission(currentUser, '모바일_수주')) {
              alert('[수주] 메뉴에 대한 접근 권한이 없습니다.');
              return;
            }
            setIsOrderListOpen(false);
            setIsSalesInvoiceOpen(false);
            setIsPurchaseInvoiceOpen(false);
            setIsInventoryTransferOpen(false);
            setIsStockTransferRequestOpen(false);
            window.dispatchEvent(new CustomEvent('linkerx_close_mobile_menu'));
            setEditingOrder(null);
            setOrderingPartner(null);
            setIsSalesOrderOpen(true);
          }}
          onOpenLoadingCheck={() => {
            if (!hasMobileMenuPermission(currentUser, '모바일_상차')) {
              alert('[상차] 메뉴에 대한 접근 권한이 없습니다.');
              return;
            }
            setIsSalesOrderOpen(false);
            setIsSalesInvoiceOpen(false);
            setIsPurchaseInvoiceOpen(false);
            setIsInventoryTransferOpen(false);
            setIsStockTransferRequestOpen(false);
            window.dispatchEvent(new CustomEvent('linkerx_close_mobile_menu'));
            openLoadingCheck();
          }}
          onOpenDeliveryOrder={() => {
            if (!hasMobileMenuPermission(currentUser, '모바일_상차') && !hasMenuPermission(currentUser, '수주목록')) {
              alert('[상차및배송] 메뉴에 대한 접근 권한이 없습니다.');
              return;
            }
            setIsSalesOrderOpen(false);
            setIsSalesInvoiceOpen(false);
            setIsPurchaseInvoiceOpen(false);
            setIsInventoryTransferOpen(false);
            setIsStockTransferRequestOpen(false);
            window.dispatchEvent(new CustomEvent('linkerx_close_mobile_menu'));
            openOrderList(currentUser?.name || null, null, 'waiting', 'list');
          }}
          onOpenLoadingRequest={() => {
            if (!currentUser || currentUser.role === 'partner') {
              alert('[상차요청] 메뉴에 대한 접근 권한이 없습니다.');
              return;
            }
            setIsOrderListOpen(false);
            setIsSalesOrderOpen(false);
            setIsSalesInvoiceOpen(false);
            setIsPurchaseInvoiceOpen(false);
            setIsInventoryTransferOpen(false);
            setIsMobileSettingsOpen(false);
            window.dispatchEvent(new CustomEvent('linkerx_close_mobile_menu'));
            openLoadingRequest();
          }}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────
// Sub-component for Favorite Settings Modal (최대 4개)
function FavoriteSettingsModal({ currentMenus, currentUser, onClose, onSave }) {
  const permittedMenus = ALL_FAVORITE_MENUS.filter(o => canAccessMenuId(currentUser, o.id));
  const [tempMenus, setTempMenus] = useState(() => {
    const base = (currentMenus || []).slice(0, MAX_FAVORITE_MENUS).map(id => (id && canAccessMenuId(currentUser, id)) ? id : null);
    return [...base, ...Array(MAX_FAVORITE_MENUS - base.length).fill(null)];
  });

  const updateSlot = (index, value) => {
    const next = [...tempMenus];
    next[index] = value;
    setTempMenus(next);
  };

  const getWidgetInfo = (id) => {
    switch(id) {
      case 'Schedule': return { name: '업무 일정/메모', icon: <ClipboardList size={18} color="#3b82f6" /> };
      case 'Inventory': return { name: '재고 현황', icon: <Package size={18} color="#10b981" /> };
      case 'Sales': return { name: '매출 현황', icon: <TrendingUp size={18} color="#3b82f6" /> };
      case 'Purchase': return { name: '매입 현황', icon: <ShoppingCart size={18} color="#ef4444" /> };
      case 'Partners': return { name: '거래처 현황', icon: <Users size={18} color="#8b5cf6" /> };
      case 'Warehouses': return { name: '최근 처리 현황', icon: <History size={18} color="#f59e0b" /> };
      case 'OrderReport': return { name: '수주 보고', icon: <ShoppingCart size={18} color="#06b6d4" /> };
      case 'CashReport': return { name: '입출금 보고', icon: <BarChart2 size={18} color="#ec4899" /> };
      case 'CashBook': return { name: '금전출납부', icon: <CreditCard size={18} color="#10b981" /> };
      case 'Expense': return { name: '경비출금', icon: <DollarSign size={18} color="#f43f5e" /> };
      case 'Receivables': return { name: '미수금관리', icon: <DollarSign size={18} color="#3b82f6" /> };
      case 'InventoryAdjustment': return { name: '재고조정', icon: <AlertTriangle size={18} color="#ef4444" /> };
      case 'TaxReport': return { name: '세금신고 지원', icon: <FileText size={18} color="#6366f1" /> };
      case 'Settings': return { name: '환경설정', icon: <SettingsIcon size={18} color="#64748b" /> };
      case 'License': return { name: '정품등록', icon: <Star size={18} color="#f59e0b" /> };
      case 'Favorites': return { name: '자주 찾는 메뉴', icon: <Star size={18} color="#f59e0b" /> };
      default: return { name: '위젯', icon: <Box size={18} /> };
    }
  };

  return (
    <WindowModal title={`자주 찾는 메뉴 설정 (최대 ${MAX_FAVORITE_MENUS}개)`} onClose={onClose}>
      <div className="favorite-settings-modal" style={{ width: '100%', padding: '16px' }}>
        <p className="settings-hint" style={{ marginBottom: '16px' }}>각 슬롯(최대 {MAX_FAVORITE_MENUS}개)에 배치할 메뉴를 선택하세요. 비워두려면 '없음'을 선택하세요.</p>
        
        <div className="settings-grid" style={{ 
          display: 'grid', 
          gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', 
          gap: '12px',
          maxHeight: '400px',
          overflowY: 'auto',
          padding: '4px'
        }}>
          {tempMenus.map((currentId, idx) => (
            <div key={idx} className="slot-config" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: '600', color: '#64748b' }}>슬롯 {idx + 1}</span>
              <select 
                value={currentId || ''} 
                onChange={(e) => updateSlot(idx, e.target.value || null)}
                style={{ 
                  padding: '6px', 
                  borderRadius: '6px', 
                  border: '1px solid #e2e8f0',
                  fontSize: '0.85rem'
                }}
              >
                <option value="">없음</option>
                {FAV_CATEGORIES.map(cat => {
                  const catMenus = permittedMenus.filter(o => o.category === cat);
                  if (catMenus.length === 0) return null;
                  return (
                    <optgroup key={cat} label={cat}>
                      {catMenus.map(opt => (
                        <option key={opt.id} value={opt.id}>{opt.name}</option>
                      ))}
                    </optgroup>
                  );
                })}
              </select>
            </div>
          ))}
        </div>

        <div className="modal-footer" style={{ marginTop: '24px', display: 'flex', gap: '12px' }}>
          <button className="btn-outline" style={{ flex: 1, justifyContent: 'center' }} onClick={onClose}>취소</button>
          <button className="btn-primary" style={{ flex: 2, justifyContent: 'center' }} onClick={() => onSave(tempMenus.map(id => (id && canAccessMenuId(currentUser, id)) ? id : null))}>설정 저장하기</button>
        </div>
      </div>
    </WindowModal>
  );
}

// Sub-component for Dashboard Settings Modal to manage local state
function DashboardSettingsModal({ config, currentUser, onClose, onSave }) {
  const [tempWidgets, setTempWidgets] = useState(config.widgets.filter(id => id !== 'Calendar' && id !== 'Favorites'));

  const toggleWidget = (id) => {
    if (tempWidgets.includes(id)) {
      setTempWidgets(tempWidgets.filter(w => w !== id));
    } else {
      if (tempWidgets.length >= 6) {
        alert('최대 6개의 메뉴만 선택할 수 있습니다.');
        return;
      }
      setTempWidgets([...tempWidgets, id]);
    }
  };

  return (
    <WindowModal title="대시보드 위젯 설정" onClose={onClose}>
      <div className="dashboard-settings-modal" style={{ border: 'none', boxShadow: 'none', width: '100%' }}>
        <div className="modal-body">
          <p className="settings-hint">대시보드에 표시할 메뉴를 선택하세요. (최대 6개)</p>
          <div className="widget-options" style={{ 
            display: 'grid', 
            gridTemplateColumns: 'repeat(2, 1fr)', 
            gap: '10px',
            marginTop: '16px'
          }}>
            {[
              { id: 'Schedule', name: '업무 일정/메모', icon: <ClipboardList size={18} /> },
              { id: 'Inventory', name: '재고 현황', icon: <Package size={18} /> },
              { id: 'Sales', name: '매출 현황', icon: <TrendingUp size={18} /> },
              { id: 'Purchase', name: '매입 현황', icon: <ShoppingCart size={18} /> },
              { id: 'Partners', name: '거래처 현황', icon: <Users size={18} /> },
              { id: 'Warehouses', name: '최근 처리 현황', icon: <History size={18} /> },
              { id: 'OrderReport', name: '수주 보고', icon: <ShoppingCart size={18} /> },
              { id: 'CashReport', name: '입출금 보고', icon: <BarChart2 size={18} /> },
              { id: 'CashBook', name: '금전출납부', icon: <CreditCard size={18} /> },
              { id: 'Expense', name: '경비출금', icon: <DollarSign size={18} /> },
              { id: 'Receivables', name: '미수금관리', icon: <DollarSign size={18} /> },
              { id: 'InventoryAdjustment', name: '재고조정', icon: <AlertTriangle size={18} /> },
              { id: 'TaxReport', name: '세금신고 지원', icon: <FileText size={18} /> },
              { id: 'Settings', name: '환경설정', icon: <SettingsIcon size={18} /> }
            ].filter(opt => canAccessDashboardWidget(currentUser, opt.id)).map(opt => (
              <label key={opt.id} className={`widget-option-label ${tempWidgets.includes(opt.id) ? 'active' : ''}`} style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                cursor: 'pointer',
                transition: 'all 0.2s',
                backgroundColor: tempWidgets.includes(opt.id) ? '#eff6ff' : 'white',
                borderColor: tempWidgets.includes(opt.id) ? '#3b82f6' : '#e2e8f0'
              }}>
                <input 
                  type="checkbox" 
                  checked={tempWidgets.includes(opt.id)}
                  onChange={() => toggleWidget(opt.id)}
                  style={{ cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: tempWidgets.includes(opt.id) ? '#1e40af' : '#475569' }}>
                  {opt.icon}
                  <span style={{ fontSize: '0.85rem', fontWeight: tempWidgets.includes(opt.id) ? '600' : '500' }}>{opt.name}</span>
                </div>
              </label>
            ))}
          </div>
        </div>
        <div className="modal-footer" style={{ marginTop: '24px' }}>
          <button className="btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={() => onSave(tempWidgets)}>저장 및 적용하기</button>
        </div>
      </div>
    </WindowModal>
  );
}

export default App;

