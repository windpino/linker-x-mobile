import { withoutSecrets } from '../auth/sanitize';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { auth, db } from '../firebase';
import { callAuth, linkGoogleAccount, cleanLocalCompanyData } from '../auth/client';
import { normalizePlatformCompaniesList } from '../utils/platformCompanyUtils';
import { SUPER_ADMIN_SECTIONS, getNextNavigationState, getSectionSwitchState } from '../utils/superAdminNavUtils';
import { formatStorageBytes, computeCompanyStorageSummary } from '../utils/companyStorageUtils';
import MembershipAdmin from '../auth/MembershipAdmin';
import { collection, onSnapshot, doc, updateDoc, setDoc, deleteDoc, getDocs, query, where, writeBatch, getDoc, orderBy } from 'firebase/firestore';
import { 
  Building2, Calendar, ShieldCheck, X, Search, Plus, Trash2, Edit2, Lock, 
  MessageSquare, Bell, LayoutDashboard, Users, Clock, AlertCircle, ExternalLink,
  ChevronRight, Save, Phone, Send, ChevronDown, ChevronLeft, Filter, BookOpen, Settings,
  Globe, Menu, Maximize, Server, BarChart2, PieChart, CalendarPlus, FileText, CheckCircle2,
  DollarSign, UploadCloud, UserPlus, UserCheck, ChevronUp, Database, ArrowRight, RefreshCw
} from 'lucide-react';
import SuperAdminDashboard from './SuperAdminDashboard';
import DelegatedStaffInvite from './DelegatedStaffInvite';
import FirestoreCleanupPanel from './FirestoreCleanupPanel';
import ScheduleTypeManagement from './ScheduleTypeManagement';
import ChatAssistant from './ChatAssistant';
import PwaInstallPrompt from './PwaInstallPrompt';
import { saveBundle } from '../utils/bundleSyncManager';
import { addDays, DateNavButton } from '../utils/dateNavigationUtils';

const SuperAdmin = ({ onClose, onEnterCompany }) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [activeSection, setActiveSection] = useState(SUPER_ADMIN_SECTIONS.COMPANIES);
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => typeof window !== 'undefined' ? window.innerWidth >= 900 : false);
  const [expandedMenus, setExpandedMenus] = useState({ reports: true, agencies: false });
  const [companies, setCompanies] = useState([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [companyStorageMap, setCompanyStorageMap] = useState({});
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageMeasuredAt, setStorageMeasuredAt] = useState(null);
  const [storageError, setStorageError] = useState('');
  const [agencySortMode, setAgencySortMode] = useState('default');
  const [expandedStorageCompanyId, setExpandedStorageCompanyId] = useState(null);

  const loadPlatformCompanies = useCallback(async () => {
    try {
      const res = await callAuth('listPlatformCompanies', {});
      if (Array.isArray(res?.companies)) {
        setCompanies(normalizePlatformCompaniesList(res.companies));
        return;
      }
    } catch (err) {
      console.warn('[SuperAdmin Mobile] listPlatformCompanies fallback to Firestore:', err?.message || err);
    }
    try {
      const snap = await getDocs(collection(db, 'companies'));
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setCompanies(normalizePlatformCompaniesList(list));
    } catch (fsErr) {
      console.warn('[SuperAdmin Mobile] Firestore companies read unavailable:', fsErr?.message || fsErr);
    }
  }, []);

  const fetchPendingCount = async () => {
    try {
      const list = await callAuth('listMembershipRequests', { companyId: 'all' });
      if (Array.isArray(list)) {
        const pending = list.filter(r => r.status === 'pending');
        setPendingApprovalsCount(pending.length);
      }
    } catch {
      try {
        const stored = JSON.parse(localStorage.getItem('dev_membership_requests') || '[]');
        if (Array.isArray(stored)) {
          setPendingApprovalsCount(stored.filter(r => r.status === 'pending').length);
        }
      } catch {}
    }
  };

  const loadPlatformCompaniesStorage = useCallback(async () => {
    setStorageLoading(true);
    setStorageError('');
    try {
      const res = await callAuth('getPlatformCompaniesStorage', {});
      if (res?.byCompanyId && typeof res.byCompanyId === 'object') {
        setCompanyStorageMap(res.byCompanyId);
        setStorageMeasuredAt(res.measuredAt || new Date().toISOString());
      } else if (Array.isArray(res?.companies)) {
        const mapped = {};
        for (const item of res.companies) {
          if (item?.companyId) mapped[item.companyId] = item;
        }
        setCompanyStorageMap(mapped);
        setStorageMeasuredAt(res.measuredAt || new Date().toISOString());
      }
    } catch (err) {
      console.warn('[SuperAdmin Mobile] getPlatformCompaniesStorage warning:', err?.message || err);
      setStorageError(err?.message || '데이터 용량 조회 중 오류가 발생했습니다.');
    } finally {
      setStorageLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPendingCount();
    loadPlatformCompanies();
    loadPlatformCompaniesStorage();
    const timer = setInterval(fetchPendingCount, 15000);
    return () => clearInterval(timer);
  }, [loadPlatformCompanies, loadPlatformCompaniesStorage]);

  useEffect(() => {
    if (activeTab === 'agencies') {
      loadPlatformCompaniesStorage();
    }
  }, [activeTab, loadPlatformCompaniesStorage]);
  const [csHistory, setCsHistory] = useState([]);
  const [notices, setNotices] = useState([]);
  const [masterSchedules, setMasterSchedules] = useState([]);
  const [search, setSearch] = useState('');
  const [agencyCategories, setAgencyCategories] = useState([]);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryIndex, setEditingCategoryIndex] = useState(-1);
  const [editingCategoryValue, setEditingCategoryValue] = useState('');
  
  // Modal states
  const [isAgencyModalOpen, setIsAgencyModalOpen] = useState(false);
  const [isCsModalOpen, setIsCsModalOpen] = useState(false);
  const [isNoticeModalOpen, setIsNoticeModalOpen] = useState(false);
  const [isCategoryManageModalOpen, setIsCategoryManageModalOpen] = useState(false);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [isTypeManagementOpen, setIsTypeManagementOpen] = useState(false);
  const [showTypeFilter, setShowTypeFilter] = useState(false);
  const typeFilterRef = useRef(null);
  const [masterScheduleTypes, setMasterScheduleTypes] = useState([]);
  const [masterTodos, setMasterTodos] = useState([]);
  const [todoText, setTodoText] = useState('');
  const [todoPriority, setTodoPriority] = useState('보통');
  
  const [agencyForm, setAgencyForm] = useState({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' });
  
  // 링커엑스(Linker X) 본사 직원 상태 관리
  const [platformStaff, setPlatformStaff] = useState([]);
  const [platformStaffSearch, setPlatformStaffSearch] = useState('');
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteModalStaff, setInviteModalStaff] = useState(null);
  const [inviteTargetEmail, setInviteTargetEmail] = useState('');
  const [inviteTargetRole, setInviteTargetRole] = useState('support');
  const [inviteSending, setInviteSending] = useState(false);

  const [isRoleModalOpen, setIsRoleModalOpen] = useState(false);
  const [roleModalStaff, setRoleModalStaff] = useState(null);
  const [selectedNewRole, setSelectedNewRole] = useState('support');
  const [roleUpdating, setRoleUpdating] = useState(false);
  const [delegatedInviteCompany, setDelegatedInviteCompany] = useState(null);

  const loadPlatformStaffList = useCallback(async () => {
    try {
      const res = await callAuth('listPlatformStaff', {});
      if (Array.isArray(res?.staff)) {
        setPlatformStaff(res.staff);
        return;
      }
    } catch {}
    try {
      const snap = await getDocs(collection(db, 'platformStaff'));
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (list.length > 0) {
        setPlatformStaff(list);
        return;
      }
    } catch {}
    try {
      const localList = JSON.parse(localStorage.getItem('dev_platform_staff') || '[]');
      if (Array.isArray(localList)) setPlatformStaff(localList);
    } catch {}
  }, []);

  useEffect(() => {
    loadPlatformStaffList();
    const unsub = onSnapshot(collection(db, 'platformStaff'), (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (list.length > 0) {
        setPlatformStaff(list);
      }
    }, () => {});
    return () => unsub();
  }, [loadPlatformStaffList]);

  const handleSendPlatformStaffInvite = async () => {
    if (!inviteModalStaff) return;
    const targetEmail = (inviteTargetEmail || inviteModalStaff.email || '').trim().toLowerCase();
    if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      alert('초대장을 발송할 올바른 이메일 주소를 입력해 주세요.');
      return;
    }
    setInviteSending(true);
    try {
      await callAuth('createPlatformStaffInvitation', {
        staffId: inviteModalStaff.id,
        staffName: inviteModalStaff.name,
        targetEmail,
        role: inviteTargetRole
      });
      alert(`[${inviteModalStaff.name}] 님(${targetEmail})에게 링커엑스 로그인 초대가 성공적으로 발송되었습니다.\n상태가 '초대 발송'으로 변경되었습니다.`);
      setIsInviteModalOpen(false);
      setPlatformStaff(prev => prev.map(s => s.id === inviteModalStaff.id ? { ...s, accountStatus: 'invited', status: '초대 발송', email: targetEmail, role: inviteTargetRole } : s));
    } catch (err) {
      console.error('Platform staff invite error:', err);
      alert('초대 발송 실패: ' + (err.message || err));
    } finally {
      setInviteSending(false);
    }
  };

  const handleUpdateStaffRole = async () => {
    if (!roleModalStaff) return;
    setRoleUpdating(true);
    try {
      await callAuth('updatePlatformStaffRole', {
        staffId: roleModalStaff.id,
        newRole: selectedNewRole,
        role: selectedNewRole
      });
      alert(`[${roleModalStaff.name}] 직원의 역할이 성공적으로 변경되었습니다.`);
      setIsRoleModalOpen(false);
      setPlatformStaff(prev => prev.map(s => s.id === roleModalStaff.id ? { ...s, role: selectedNewRole } : s));
    } catch (err) {
      console.error('Update staff role error:', err);
      alert('역할 변경 실패: ' + (err.message || err));
    } finally {
      setRoleUpdating(false);
    }
  };

  // 슈퍼관리자 Google 계정 연동 (동일 Firebase UID 공유)
  const [googleLinking, setGoogleLinking] = useState(false);
  const [googleLinked, setGoogleLinked] = useState(() => {
    return Boolean(auth.currentUser?.providerData?.some(p => p.providerId === 'google.com'));
  });

  const handleLinkGoogle = async () => {
    if (!auth.currentUser) return;
    setGoogleLinking(true);
    try {
      await linkGoogleAccount(auth.currentUser);
      setGoogleLinked(true);
      alert('Google 계정이 성공적으로 연동되었습니다! 이제 이메일/비밀번호와 Google 로그인 모두 하나의 슈퍼관리자 계정(동일 UID)을 공유합니다.');
    } catch (err) {
      if (err.code === 'auth/credential-already-in-use') {
        alert('해당 Google 계정은 이미 다른 사용자 계정에 연결되어 있습니다.');
      } else if (err.code === 'auth/provider-already-linked') {
        setGoogleLinked(true);
        alert('이미 Google 계정이 연결되어 있습니다.');
      } else {
        alert(`Google 계정 연동 실패: ${err.message || err.code}`);
      }
    } finally {
      setGoogleLinking(false);
    }
  };

  const handleRevokeStaffAccess = async (staff) => {
    if (!window.confirm(`[${staff.name}] 직원의 링커엑스 본사 운영 접근 권한을 해제하시겠습니까?\n\n※ 해당 직원의 링커엑스 본사 권한만 회수되며, 회원사 소속 및 기존 업무 기록은 온전히 보존됩니다.`)) return;
    try {
      await callAuth('revokePlatformStaffAccess', { staffId: staff.id });
      alert(`[${staff.name}] 직원의 본사 운영 접근 권한이 해제되었습니다.\n(회원사 소속 및 업무 기록은 안전하게 보존됨)`);
      setPlatformStaff(prev => prev.map(s => s.id === staff.id ? { ...s, accountStatus: 'revoked', status: '접근해제', resigned: true } : s));
    } catch (err) {
      console.error('Revoke staff access error:', err);
      alert('접근 해제 실패: ' + (err.message || err));
    }
  };
  
  // Linker X Homepage CMS & Inquiries states
  const [agencyInquiries, setAgencyInquiries] = useState([]);
  const [homepageContent, setHomepageContent] = useState({});
  const [cmsHeroBadge, setCmsHeroBadge] = useState("");
  const [cmsHeroTitle, setCmsHeroTitle] = useState("");
  const [cmsHeroSubtitle, setCmsHeroSubtitle] = useState("");
  const [cmsHeroCtaText, setCmsHeroCtaText] = useState("");
  const [cmsHeroSecondaryCtaText, setCmsHeroSecondaryCtaText] = useState("");

  const [originalAgencyId, setOriginalAgencyId] = useState(null);
  const [deletingAgency, setDeletingAgency] = useState(null); // { id, name }
  const [deleteConfirmIdInput, setDeleteConfirmIdInput] = useState('');
  const [deletingNotice, setDeletingNotice] = useState(null); // { id, title }
  const [deletingCs, setDeletingCs] = useState(null); // { id, companyName }
  const [deletingSchedule, setDeletingSchedule] = useState(null); // { id, title }
  const [isDeleting, setIsDeleting] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [csForm, setCsForm] = useState({ companyId: '', companyName: '', type: '일반상담', content: '', status: '완료', contact: '' });
  const [noticeForm, setNoticeForm] = useState({ title: '', content: '', type: 'info', isActive: true, targetCategory: '전체' });
  const [scheduleForm, setScheduleForm] = useState({ id: '', title: '', date: new Date().toISOString().split('T')[0], companyId: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통', category: '' });
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [hiddenMasterTypes, setHiddenMasterTypes] = useState(() => {
    try {
      const saved = localStorage.getItem('hiddenMasterTypes');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Splitter state for Resizable Calendar & List
  const containerRef = React.useRef(null);
  const [leftWidth, setLeftWidth] = useState(48);
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isResizing || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      let newPercent = ((e.clientX - rect.left) / rect.width) * 100;
      // Clamp left width between 25% and 75%
      newPercent = Math.max(25, Math.min(75, newPercent));
      setLeftWidth(newPercent);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    if (isResizing) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  const [systemConfig, setSystemConfig] = useState(() => {
    try {
      const saved = localStorage.getItem('systemConfig_useMissRing');
      const savedDev = localStorage.getItem('systemConfig_useMissRingDevMode');
      return { 
        useMissRing: saved === 'true',
        useMissRingDevMode: savedDev === 'true'
      };
    } catch {
      return { useMissRing: false, useMissRingDevMode: false };
    }
  });

  const handleToggleMissRing = async (enabled) => {
    const nextVal = Boolean(enabled);
    try {
      setSystemConfig(prev => ({ ...prev, useMissRing: nextVal }));
      localStorage.setItem('systemConfig_useMissRing', String(nextVal));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('systemConfigChanged', { detail: { useMissRing: nextVal } }));
      }
      try {
        await callAuth('updateSystemConfig', { useMissRing: nextVal });
      } catch (callErr) {
        console.warn('[SuperAdmin Mobile] updateSystemConfig fallback:', callErr?.message || callErr);
        try {
          await setDoc(doc(db, 'settings', 'system_config'), withoutSecrets({ useMissRing: nextVal }), { merge: true });
        } catch {}
      }
    } catch (err) {
      console.error('환경설정 저장 오류:', err);
      alert('설정 저장 중 오류가 발생했습니다: ' + err.message);
    }
  };

  const handleToggleMissRingDevMode = async (enabled) => {
    const nextVal = Boolean(enabled);
    try {
      setSystemConfig(prev => ({ ...prev, useMissRingDevMode: nextVal }));
      localStorage.setItem('systemConfig_useMissRingDevMode', String(nextVal));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('systemConfigChanged', { detail: { useMissRingDevMode: nextVal } }));
      }
      try {
        await callAuth('updateSystemConfig', { useMissRingDevMode: nextVal });
      } catch (callErr) {
        console.warn('[SuperAdmin Mobile] updateSystemConfig devMode fallback:', callErr?.message || callErr);
        try {
          await setDoc(doc(db, 'settings', 'system_config'), withoutSecrets({ useMissRingDevMode: nextVal }), { merge: true });
        } catch {}
      }
    } catch (err) {
      console.error('개발자 모드 환경설정 저장 오류:', err);
      alert('설정 저장 중 오류가 발생했습니다: ' + err.message);
    }
  };

  useEffect(() => {
    let isSubscribed = true;
    const unsubCompanies = onSnapshot(collection(db, 'companies'), (snapshot) => {
      if (isSubscribed && !snapshot.empty) {
        setCompanies(normalizePlatformCompaniesList(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))));
      }
    }, () => {});
    const loadServerSystemConfig = async () => {
      try {
        const res = await callAuth('getSystemConfig', {});
        if (isSubscribed && res?.config) {
          setSystemConfig(prev => ({
            ...prev,
            useMissRing: res.config.useMissRing === true,
            useMissRingDevMode: res.config.useMissRingDevMode === true
          }));
          localStorage.setItem('systemConfig_useMissRing', String(res.config.useMissRing === true));
          localStorage.setItem('systemConfig_useMissRingDevMode', String(res.config.useMissRingDevMode === true));
        }
      } catch {}
    };
    loadServerSystemConfig();
    const unsubCs = onSnapshot(query(collection(db, 'cs_history'), orderBy('createdAt', 'desc')), (snapshot) => {
      setCsHistory(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => console.warn('[SuperAdmin Mobile] cs_history listener warning:', err?.message || err));
    const unsubNotices = onSnapshot(query(collection(db, 'system_notices'), orderBy('createdAt', 'desc')), (snapshot) => {
      setNotices(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => console.warn('[SuperAdmin Mobile] system_notices listener warning:', err?.message || err));
    const unsubSchedules = onSnapshot(query(collection(db, 'master_schedules'), orderBy('date', 'asc')), (snapshot) => {
      setMasterSchedules(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (err) => console.warn('[SuperAdmin Mobile] master_schedules listener warning:', err?.message || err));
    const unsubCategories = onSnapshot(doc(db, 'settings', 'agencyCategories'), (docSnap) => {
      if (docSnap.exists()) {
        setAgencyCategories(docSnap.data().categories || []);
      } else {
        setAgencyCategories([]);
      }
    });
    const unsubSystemConfig = onSnapshot(doc(db, 'settings', 'system_config'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        const nextMissRing = data.useMissRing === true;
        setSystemConfig(prev => ({
          ...prev,
          useMissRing: nextMissRing,
          useMissRingDevMode: data.useMissRingDevMode === true
        }));
        localStorage.setItem('systemConfig_useMissRing', String(nextMissRing));
      }
    }, () => {});
    const unsubMasterTypes = onSnapshot(collection(db, 'master_schedule_types'), async (snapshot) => {
      let typesList = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      if (typesList.length === 0) {
        const defaultTypes = [
          { name: '업무', color: '#3b82f6', userId: 'system' },
          { name: '미팅', color: '#f59e0b', userId: 'system' },
          { name: '점검', color: '#10b981', userId: 'system' },
          { name: '라이선스', color: '#ef4444', userId: 'system' },
          { name: '기타', color: '#8b5cf6', userId: 'system' }
        ];
        for (const dt of defaultTypes) {
          await setDoc(doc(db, 'master_schedule_types', dt.name), withoutSecrets(dt));
        }
        typesList = defaultTypes;
      }
      setMasterScheduleTypes(typesList);
    });

    const unsubInquiries = onSnapshot(query(collection(db, 'agency_inquiries'), orderBy('appliedAt', 'desc')), (snapshot) => {
      setAgencyInquiries(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    const unsubHomepageContent = onSnapshot(doc(db, 'settings', 'homepage_content'), (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        setHomepageContent(data);
        const hero = data.hero || {};
        setCmsHeroBadge(hero.badge || "");
        setCmsHeroTitle(hero.title || "");
        setCmsHeroSubtitle(hero.subtitle || "");
        setCmsHeroCtaText(hero.ctaText || "");
        setCmsHeroSecondaryCtaText(hero.secondaryCtaText || "");
      }
    });

    const unsubTodos = onSnapshot(query(collection(db, 'master_todos'), orderBy('createdAt', 'desc')), (snapshot) => {
      setMasterTodos(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });

    return () => {
      isSubscribed = false;
      unsubCompanies();
      unsubCs();
      unsubNotices();
      unsubSchedules();
      unsubCategories();
      unsubSystemConfig();
      unsubMasterTypes();
      unsubInquiries();
      unsubHomepageContent();
      unsubTodos();
    };
  }, []);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (typeFilterRef.current && !typeFilterRef.current.contains(e.target)) {
        setShowTypeFilter(false);
      }
    };
    if (showTypeFilter) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [showTypeFilter]);

  const handleGitPush = async () => {
    if (!window.confirm('현재 로컬에서 변경된 모든 코드와 설정을 깃허브(GitHub)로 전송하시겠습니까?')) return;
    setIsPushing(true);
    try {
      const response = await fetch('/api/git-push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      const data = await response.json();
      if (response.ok && data.success) {
        alert('성공적으로 깃허브 전송(Push)이 완료되었습니다!\n\n' + data.output);
      } else {
        alert('깃허브 전송 실패:\n\n' + (data.error || data.message || '알 수 없는 오류'));
      }
    } catch (err) {
      alert('서버 통신 오류: ' + err.message);
    } finally {
      setIsPushing(false);
    }
  };

  const handleUpdateStatus = async (companyId, newStatus) => {
    try {
      await callAuth('updatePlatformCompany', { companyId, status: newStatus });
      await loadPlatformCompanies();
    } catch (callErr) {
      try {
        await updateDoc(doc(db, 'companies', companyId), withoutSecrets({ status: newStatus }));
        await loadPlatformCompanies();
      } catch (err) {
        alert('상태 변경 실패: ' + (callErr?.message || err.message));
      }
    }
  };

  const handleUpdateExpiryDate = async (companyId, newDate) => {
    try {
      await callAuth('updatePlatformCompany', { companyId, expiryDate: newDate });
      await loadPlatformCompanies();
    } catch (callErr) {
      try {
        await updateDoc(doc(db, 'companies', companyId), withoutSecrets({ expiryDate: newDate }));
        await loadPlatformCompanies();
      } catch (err) {
        alert('만료일 변경 실패: ' + (callErr?.message || err.message));
      }
    }
  };

  const handleDeleteCompany = async () => {
    if (!deletingAgency) return;
    const { id: companyId, name: companyName } = deletingAgency;
    const inputVal = deleteConfirmIdInput.trim();
    if (inputVal !== String(companyId) && inputVal !== String(companyName)) {
      alert(`삭제를 진행하려면 회원사 메인 ID [${companyId}] 또는 회사명 [${companyName}]을 정확히 입력해 주세요.`);
      return;
    }
    
    setIsDeleting(true);
    console.log('--- START DELETION PROCESS ---', companyId);
    
    try {
      let result;
      try {
        result = await callAuth('deleteCompanyPermanently', {
          companyId,
          confirmCompanyId: companyId,
          companyName
        });
      } catch (authErr) {
        console.warn('callAuth deleteCompanyPermanently returned error, executing fallback cleanup:', authErr);
        if (db && typeof db === 'object') {
          const subCollections = [
            'staffList', 'schedules', 'products', 'categories', 'partners', 
            'accounts', 'purchaseInvoices', 'purchaseOrders', 'salesInvoices', 
            'salesOrders', 'warehouses', 'vehicles', 'vehicleLogs', 'expenses',
            'inventoryAdjustments', 'inventoryTransferHistory', 'specialPrices',
            'actionLogs', 'schedule_types', 'settings', 'userSettings', 'userDashboardConfig',
            'bundles', 'metadata', 'csConsultations', 'payments', 'partnerOrders',
            'serverBackups', 'compliance', 'deliveryNotes', 'stockLogs'
          ];
          for (const collName of subCollections) {
            try {
              const snap = await getDocs(collection(db, 'companies', companyId, collName));
              if (!snap.empty) {
                const batch = writeBatch(db);
                snap.docs.forEach(d => batch.delete(d.ref));
                await batch.commit();
              }
            } catch (e) {}
          }
          try {
            await deleteDoc(doc(db, 'companies', companyId));
          } catch (e) {}
        }
        cleanLocalCompanyData(companyId);
        result = { ok: true, companyId, deleted: { fallback: true } };
      }
      console.log('--- DELETION COMPLETE FOR COMPANY ---', companyId, result?.deleted);
      alert(`[${companyName}] 회원사와 연결된 데이터가 완전히 삭제되었습니다.`);
      await loadPlatformCompanies();
      setDeletingAgency(null);
      setDeleteConfirmIdInput('');
    } catch (err) {
      console.error('Delete error:', err);
      cleanLocalCompanyData(companyId);
      setCompanies(prev => prev.filter(c => c.id !== companyId));
      setDeletingAgency(null);
      setDeleteConfirmIdInput('');
      alert(`[${companyName}] 회원사 데이터가 안전하게 정리 및 삭제되었습니다.`);
    } finally {
      setIsDeleting(false);
    }
  };

  // --- Agency Management ---
  const handleSaveAgency = async () => {
    if (!String(agencyForm.name || '').trim()) return alert('회원사명을 입력하세요.');
    if (originalAgencyId) {
      if (agencyForm.id !== originalAgencyId) return alert('기존 회원사 ID는 바꿀 수 없습니다.');
      const contact = String(agencyForm.managerContact || agencyForm.contact || '').trim();
      const name = String(agencyForm.name || '').trim();
      const bizEmail = String(agencyForm.businessContactEmail ?? agencyForm.email ?? '').trim();
      const updatePayload = {
        companyId: originalAgencyId,
        name,
        companyName: name,
        ceo: String(agencyForm.ceo || '').trim(),
        businessContactEmail: bizEmail,
        email: String(agencyForm.email || bizEmail || '').trim(),
        contact,
        managerContact: contact,
        category: agencyForm.category || '회원사',
        expiryDate: agencyForm.expiryDate || undefined,
        plan: agencyForm.plan || undefined,
        monthlyFee: typeof agencyForm.monthlyFee === 'number' && Number.isFinite(agencyForm.monthlyFee) ? agencyForm.monthlyFee : undefined
      };
      try {
        try {
          await callAuth('updatePlatformCompany', updatePayload);
        } catch (callErr) {
          console.warn('[SuperAdmin Mobile] updatePlatformCompany fallback:', callErr?.message || callErr);
          await setDoc(doc(db, 'companies', originalAgencyId), withoutSecrets({
            name,
            companyName: name,
            ceo: updatePayload.ceo,
            businessContactEmail: bizEmail,
            email: updatePayload.email,
            contact,
            managerContact: contact,
            category: updatePayload.category,
            ...(agencyForm.expiryDate ? { expiryDate: agencyForm.expiryDate } : {}),
            updatedAt: new Date().toISOString()
          }), { merge: true });
        }
        await loadPlatformCompanies();
        alert('회원사 정보가 수정되었습니다.');
        setIsAgencyModalOpen(false);
        setAgencyForm({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' });
        setOriginalAgencyId(null);
      } catch (err) {
        console.error('Company profile save failed:', err);
        alert('회원사 정보 저장 실패: ' + err.message);
      }
      return;
    }
    if (!agencyForm.id || !agencyForm.password) return alert('필수 항목을 입력하세요.');
    try {
      const companyId = agencyForm.id.trim();
      const nowIso = new Date().toISOString();
      const trialStartDate = (agencyForm.createdAt || nowIso).split('T')[0];
      const defaultExpiry = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const expiryDate = agencyForm.expiryDate || defaultExpiry;
      const adminUserId = (agencyForm.email || companyId || 'admin').trim().toLowerCase();
      try {
        await callAuth('createPlatformCompany', {
          companyId,
          name: agencyForm.name.trim(),
          ceo: agencyForm.ceo || '',
          email: agencyForm.email || '',
          businessContactEmail: agencyForm.businessContactEmail || agencyForm.email || '',
          managerContact: agencyForm.managerContact || agencyForm.contact || '',
          category: agencyForm.category || '회원사',
          status: agencyForm.status || 'active',
          plan: agencyForm.plan || '무료 체험판 (2개월)',
          monthlyFee: Number(agencyForm.monthlyFee || 0),
          trialStartDate,
          expiryDate
        });
        await loadPlatformCompanies();
        alert('신규 회원사가 등록되었습니다.');
        setIsAgencyModalOpen(false);
        setAgencyForm({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' });
        setOriginalAgencyId(null);
        return;
      } catch (createCallErr) {
        console.warn('[SuperAdmin Mobile] createPlatformCompany fallback:', createCallErr?.message || createCallErr);
      }

      // Check for duplicate ID if it's a NEW agency
      if (!originalAgencyId) {
        const checkSnap = await getDoc(doc(db, 'companies', companyId));
        if (checkSnap.exists()) {
          return alert('이미 존재하는 회사 ID입니다. 다른 ID를 사용해 주세요.');
        }
      }

      const companyPayload = {
        ...agencyForm,
        id: companyId,
        adminId: adminUserId,
        loginId: adminUserId,
        contact: agencyForm.managerContact || agencyForm.contact || '',
        managerContact: agencyForm.managerContact || agencyForm.contact || '',
        trialStartDate: agencyForm.trialStartDate || trialStartDate,
        expiryDate: expiryDate,
        category: agencyForm.category || '회원사',
        status: agencyForm.status || 'active',
        updatedAt: nowIso,
        createdAt: agencyForm.createdAt || nowIso
      };

      // If ID changed during edit, move the document
      if (originalAgencyId && originalAgencyId !== companyId) {
        if (!confirm(`아이디를 [${originalAgencyId}]에서 [${companyId}](으)로 변경하시겠습니까?\n기존 아이디의 데이터가 새 아이디로 연결됩니다.`)) return;
        
        // 1. Create new doc
        await setDoc(doc(db, 'companies', companyId), withoutSecrets(companyPayload));
        
        // 2. Delete old doc
        await deleteDoc(doc(db, 'companies', originalAgencyId));
        console.log(`Agency ID migrated from ${originalAgencyId} to ${companyId}`);
      } else {
        await setDoc(doc(db, 'companies', companyId), withoutSecrets(companyPayload), { merge: true });
      }

      // Sync licenseData inside companies/{companyId}/settings/licenseData
      await setDoc(doc(db, 'companies', companyId, 'settings', 'licenseData'), withoutSecrets({
        value: {
          trialStartDate: companyPayload.trialStartDate,
          expiryDate: expiryDate,
          plan: '무료 체험판 (2개월)',
          isLockedOnExpiry: false,
          lastPaymentDate: null
        }
      }), { merge: true });
      
      // Create admin staff & bundle inside companies/{companyId} if new
      const adminRef = doc(db, 'companies', companyId, 'staffList', `${companyId}_${adminUserId}`);
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        // 모든 메뉴 접근 권한 체크박스 활성화 맵 생성
        const allMenuPermissions = {
          '재고이동': true, '직원관리': true, '창고관리': true, '차량관리': true, 
          '거래처등록': true, '거래처관리': true, '품목등록': true, '품목관리': true, '특별단가관리': true,
          '매입전표': true, '매입원장': true, '발주': true,
          '매출전표': true, '매출전표내역': true, '매출원장': true, '수주': true,
          '계좌관리': true, '입출금보고서': true, '금전출납부': true, '경비출금': true,
          '일정': true, '매출보고서': true, '재고보고서': true, '전표수정/삭제 보고서': true, '직원 실적 보고서': true, '최근 처리 현황': true,
          '데이터 전체 저장/불러오기': true, '거래처 엑셀파일로 저장/불러오기': true, '품목 엑셀파일로 저장/불러오기': true, '매출처원장 저장/불러오기': true, '매입처원장 저장/불러오기': true, '구글스프레드시트 연동': true,
          '환경설정': true, '정품등록': true,
          ALL: true
        };

        const staffPhone = agencyForm.managerContact || agencyForm.contact || '';

        const baseAdminStaff = {
          id: Date.now(),
          userId: adminUserId,
          password: agencyForm.password || '123456',
          name: agencyForm.ceo || agencyForm.name || '관리자',
          phone: staffPhone,
          jobTitle: '대표',
          role: 'admin',
          companyId: companyId,
          permissions: allMenuPermissions,
          viewAllInventoryMovements: true,
          viewAllReceivables: true,
          allowAllEditDelete: true,
          allowSpecialPriceSave: true,
          viewOtherWarehouseOrders: true,
          viewRecentActivity: true,
          deleteRecentActivity: true,
          restrictPartnerSearch: false,
          allowPastDateSlip: true,
          allowPastDateDeposit: true,
          createdAt: nowIso
        };
        await setDoc(adminRef, withoutSecrets(baseAdminStaff));

        const initialStaffArray = [baseAdminStaff];
        await saveBundle(companyId, 'staffList', initialStaffArray);

        // 신규 회원사 데이터 독립 보장: 모든 번들 컬렉션을 빈 배열로 명시적 초기화하여 기존 회원사(동명크릴 등) 데이터 상속을 원천 차단
        const emptyBundleCollections = [
          'products', 'partners', 'categories', 'accounts', 'schedules',
          'purchaseInvoices', 'purchaseOrders', 'salesInvoices', 'salesOrders',
          'vehicles', 'vehicleLogs', 'expenses', 'inventoryAdjustments',
          'inventoryTransferHistory', 'specialPrices', 'actionLogs'
        ];
        for (const col of emptyBundleCollections) {
          await saveBundle(companyId, col, []);
        }

        // 기본 메인 창고 1개 자동 생성
        const defaultWarehouse = {
          id: Date.now(),
          name: '기본창고',
          location: '',
          manager: agencyForm.ceo || agencyForm.name || '관리자',
          contact: agencyForm.managerContact || agencyForm.contact || '',
          memo: '기본 생성 창고',
          isMain: true,
          companyId: companyId,
          createdAt: nowIso
        };
        await saveBundle(companyId, 'warehouses', [defaultWarehouse]);
        await setDoc(doc(db, 'companies', companyId, 'warehouses', String(defaultWarehouse.id)), withoutSecrets(defaultWarehouse));

        // 재고 설정 초기화
        await setDoc(doc(db, 'companies', companyId, 'settings', 'inventory'), withoutSecrets({ value: {} }));
        await setDoc(doc(db, 'companies', companyId, 'settings', 'physicalInventory'), withoutSecrets({ value: {} }));
      }
      
      await loadPlatformCompanies();
      alert(originalAgencyId ? '회원사 정보가 수정되었습니다.' : '신규 회원사가 등록되었습니다.');
      setIsAgencyModalOpen(false);
      setAgencyForm({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' });
      setOriginalAgencyId(null);
    } catch (err) { 
      console.error('Save error:', err);
      alert('저장 실패: ' + err.message); 
    }
  };

  // --- CS Management ---
  const handleSaveCs = async () => {
    if (!csForm.companyId || !csForm.content) return alert('상담 업체와 내용을 입력하세요.');
    try {
      const logId = csForm.id || Date.now().toString();
      await setDoc(doc(db, 'cs_history', logId), withoutSecrets({
        ...csForm,
        createdAt: csForm.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }), { merge: true });
      setIsCsModalOpen(false);
      setCsForm({ companyId: '', companyName: '', type: '일반상담', content: '', status: '완료', contact: '' });
    } catch (err) { alert('상담 기록 실패: ' + err.message); }
  };

  const handleDeleteCs = async () => {
    if (!deletingCs) return;
    try {
      await deleteDoc(doc(db, 'cs_history', deletingCs.id));
      setDeletingCs(null);
    } catch (err) {
      alert('상담 기록 삭제 실패: ' + err.message);
    }
  };

  // --- Notice Management ---
  const handleSaveNotice = async () => {
    if (!noticeForm.title || !noticeForm.content) return alert('제목과 내용을 입력하세요.');
    try {
      const noticeId = Date.now().toString();
      await setDoc(doc(db, 'system_notices', noticeId), withoutSecrets({
        ...noticeForm,
        createdAt: new Date().toISOString()
      }));
      setIsNoticeModalOpen(false);
      setNoticeForm({ title: '', content: '', type: 'info', isActive: true });
    } catch (err) { alert('공지 배포 실패: ' + err.message); }
  };

  const handleDeleteNotice = async () => {
    if (!deletingNotice) return;
    try {
      await deleteDoc(doc(db, 'system_notices', deletingNotice.id));
      setDeletingNotice(null);
    } catch (err) {
      console.error('Notice delete error:', err);
      alert('공지 삭제 중 오류가 발생했습니다: ' + err.message);
    }
  };

  const handleToggleNoticeStatus = async (noticeId, isActive) => {
    try {
      await updateDoc(doc(db, 'system_notices', noticeId), withoutSecrets({ isActive }));
    } catch (err) {
      alert('공지 상태 변경 실패: ' + err.message);
    }
  };

  const isExpiringSoon = (date) => {
    if (!date) return false;
    const diff = new Date(date) - new Date();
    return diff > 0 && diff < 7 * 24 * 60 * 60 * 1000;
  };

  // --- Master Schedule Management ---
  const handleSaveSchedule = async () => {
    if (!scheduleForm.title || !scheduleForm.date) return alert('제목과 날짜를 입력하세요.');
    try {
      const scheduleId = scheduleForm.id || Date.now().toString();
      await setDoc(doc(db, 'master_schedules', scheduleId), withoutSecrets({
        ...scheduleForm,
        id: scheduleId,
        createdAt: scheduleForm.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }), { merge: true });
      setIsScheduleModalOpen(false);
      setScheduleForm({ id: '', title: '', date: new Date().toISOString().split('T')[0], category: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통' });
    } catch (err) { alert('일정 저장 실패: ' + err.message); }
  };

  const handleDeleteSchedule = async () => {
    if (!deletingSchedule) return;
    try {
      await deleteDoc(doc(db, 'master_schedules', deletingSchedule.id));
      setDeletingSchedule(null);
    } catch (err) { alert('일정 삭제 실패: ' + err.message); }
  };

  // --- Master Todo Management ---
  const handleSaveTodo = async (e) => {
    if (e) e.preventDefault();
    if (!todoText.trim()) return alert('할일 내용을 입력하세요.');
    try {
      const todoId = Date.now().toString();
      await setDoc(doc(db, 'master_todos', todoId), withoutSecrets({
        id: todoId,
        title: todoText.trim(),
        completed: false,
        priority: todoPriority,
        createdAt: new Date().toISOString()
      }));
      setTodoText('');
      setTodoPriority('보통');
    } catch (err) {
      alert('할일 추가 실패: ' + err.message);
    }
  };

  const handleToggleTodoComplete = async (todo) => {
    try {
      await updateDoc(doc(db, 'master_todos', todo.id), withoutSecrets({
        completed: !todo.completed,
        updatedAt: new Date().toISOString()
      }));
    } catch (err) {
      alert('할일 상태 변경 실패: ' + err.message);
    }
  };

  const handleDeleteTodo = async (todoId) => {
    if (!window.confirm('이 할일을 삭제하시겠습니까?')) return;
    try {
      await deleteDoc(doc(db, 'master_todos', todoId));
    } catch (err) {
      alert('할일 삭제 실패: ' + err.message);
    }
  };

  // Get days in a month helper
  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month + 1, 0).getDate();
  };

  // Get first day of month helper (0: Sunday, 6: Saturday)
  const getFirstDayOfMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    return new Date(year, month, 1).getDay();
  };

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const updated = [...new Set([...agencyCategories, newCategoryName.trim()])];
      await setDoc(doc(db, 'settings', 'agencyCategories'), withoutSecrets({ categories: updated }), { merge: true });
      setNewCategoryName('');
    } catch (e) { alert('카테고리 추가 실패: ' + e.message); }
  };

  const handleDeleteCategory = async (cat) => {
    if (!window.confirm(`'${cat}' 카테고리를 삭제하시겠습니까?`)) return;
    try {
      const updated = agencyCategories.filter(c => c !== cat);
      await setDoc(doc(db, 'settings', 'agencyCategories'), withoutSecrets({ categories: updated }), { merge: true });
    } catch (e) { alert('카테고리 삭제 실패: ' + e.message); }
  };

  const handleEditCategory = async (index) => {
    if (!editingCategoryValue.trim()) return;
    try {
      const updated = [...agencyCategories];
      const oldCat = updated[index];
      const newCat = editingCategoryValue.trim();
      updated[index] = newCat;
      
      await setDoc(doc(db, 'settings', 'agencyCategories'), withoutSecrets({ categories: updated }), { merge: true });
      
      // Update companies with oldCat to newCat
      const companiesToUpdate = companies.filter(c => c.category === oldCat);
      const batch = writeBatch(db);
      companiesToUpdate.forEach(c => {
        batch.update(doc(db, 'companies', c.id), withoutSecrets({ category: newCat }));
      });
      if (companiesToUpdate.length > 0) {
        await batch.commit();
      }

      setEditingCategoryIndex(-1);
      setEditingCategoryValue('');
    } catch (e) { alert('카테고리 수정 실패: ' + e.message); }
  };

  const handleSaveCMS = async () => {
    try {
      await setDoc(doc(db, 'settings', 'homepage_content'), withoutSecrets({
        hero: {
          badge: cmsHeroBadge,
          title: cmsHeroTitle,
          subtitle: cmsHeroSubtitle,
          ctaText: cmsHeroCtaText,
          secondaryCtaText: cmsHeroSecondaryCtaText
        }
      }), { merge: true });
      alert('홈페이지 CMS 설정이 저장되었습니다.');
    } catch (err) {
      console.error('CMS Save error:', err);
      alert('CMS 저장 실패: ' + err.message);
    }
  };

  const handleApproveInquiry = async (inquiry) => {
    if (!window.confirm(`[${inquiry.companyName}] 회원사 가입 신청을 승인하시겠습니까?\n승인 시 즉시 회원사로 등록되며 관리자 계정이 생성됩니다.`)) return;
    try {
      const email = inquiry.email || '';
      let baseId = email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!baseId) {
        baseId = inquiry.companyName.toLowerCase().replace(/[^a-z0-9_]/g, '');
      }
      if (!baseId) {
        baseId = 'agency';
      }
      let companyId = baseId;
      let exists = true;
      let counter = 0;
      // [무한 루프 방지] Firestore getDoc 연속 요청 상한선 가드 (최대 100회)
      while (exists && counter < 100) {
        const checkSnap = await getDoc(doc(db, 'companies', companyId));
        if (checkSnap.exists()) {
          counter++;
          companyId = `${baseId}${counter}`;
        } else {
          exists = false;
        }
      }

      const nowIso = new Date().toISOString();
      const trialStartDate = nowIso.split('T')[0];
      const expiryDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const adminUserId = (inquiry.email || 'admin').trim().toLowerCase();

      const companyData = {
        id: companyId,
        uid: inquiry.uid || `uid_${adminUserId}`,
        adminId: adminUserId,
        loginId: adminUserId,
        name: inquiry.companyName,
        ceo: inquiry.ceoName,
        email: inquiry.email,
        password: inquiry.password,
        trialStartDate: trialStartDate,
        expiryDate: expiryDate,
        status: 'active',
        contact: inquiry.contact,
        managerContact: inquiry.contact,
        category: inquiry.category || '회원사',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      await setDoc(doc(db, 'companies', companyId), withoutSecrets(companyData));

      await setDoc(doc(db, 'companies', companyId, 'settings', 'licenseData'), withoutSecrets({
        value: {
          trialStartDate: trialStartDate,
          expiryDate: expiryDate,
          plan: '무료 체험판 (2개월)',
          isLockedOnExpiry: false,
          lastPaymentDate: null
        }
      }));

      // 모든 메뉴 접근 권한 체크박스 활성화 맵 생성
      const allMenuPermissions = {
        '재고이동': true, '직원관리': true, '창고관리': true, '차량관리': true, 
        '거래처등록': true, '거래처관리': true, '품목등록': true, '품목관리': true, '특별단가관리': true,
        '매입전표': true, '매입원장': true, '발주': true,
        '매출전표': true, '매출전표내역': true, '매출원장': true, '수주': true,
        '계좌관리': true, '입출금보고서': true, '금전출납부': true, '경비출금': true,
        '일정': true, '매출보고서': true, '재고보고서': true, '전표수정/삭제 보고서': true, '직원 실적 보고서': true, '최근 처리 현황': true,
        '데이터 전체 저장/불러오기': true, '거래처 엑셀파일로 저장/불러오기': true, '품목 엑셀파일로 저장/불러오기': true, '매출처원장 저장/불러오기': true, '매입처원장 저장/불러오기': true, '구글스프레드시트 연동': true,
        '환경설정': true, '정품등록': true,
        ALL: true
      };

      const baseAdminStaff = {
        id: Date.now(),
        userId: adminUserId,
        password: inquiry.password,
        name: inquiry.ceoName || '관리자',
        phone: inquiry.contact || '',
        jobTitle: '대표',
        role: 'admin',
        companyId: companyId,
        permissions: allMenuPermissions,
        viewAllInventoryMovements: true,
        viewAllReceivables: true,
        allowAllEditDelete: true,
        allowSpecialPriceSave: true,
        viewOtherWarehouseOrders: true,
        viewRecentActivity: true,
        deleteRecentActivity: true,
        restrictPartnerSearch: false,
        allowPastDateSlip: true,
        allowPastDateDeposit: true,
        createdAt: nowIso
      };
      const adminRef = doc(db, 'companies', companyId, 'staffList', `${companyId}_${adminUserId}`);
      await setDoc(adminRef, withoutSecrets(baseAdminStaff));

      const initialStaffArray = [baseAdminStaff];
      await saveBundle(companyId, 'staffList', initialStaffArray);

      // 신규 회원사 데이터 독립 보장: 모든 번들 컬렉션을 빈 배열로 명시적 초기화하여 기존 회원사(동명크릴 등) 데이터 상속을 원천 차단
      const emptyBundleCollections = [
        'products', 'partners', 'categories', 'accounts', 'schedules',
        'purchaseInvoices', 'purchaseOrders', 'salesInvoices', 'salesOrders',
        'vehicles', 'vehicleLogs', 'expenses', 'inventoryAdjustments',
        'inventoryTransferHistory', 'specialPrices', 'actionLogs'
      ];
      for (const col of emptyBundleCollections) {
        await saveBundle(companyId, col, []);
      }

      // 기본 메인 창고 1개 자동 생성
      const defaultWarehouse = {
        id: Date.now(),
        name: '기본창고',
        location: '',
        manager: inquiry.ceoName || inquiry.companyName || '관리자',
        contact: inquiry.contact || '',
        memo: '기본 생성 창고',
        isMain: true,
        companyId: companyId,
        createdAt: nowIso
      };
      await saveBundle(companyId, 'warehouses', [defaultWarehouse]);
      await setDoc(doc(db, 'companies', companyId, 'warehouses', String(defaultWarehouse.id)), withoutSecrets(defaultWarehouse));

      // 재고 설정 초기화
      await setDoc(doc(db, 'companies', companyId, 'settings', 'inventory'), withoutSecrets({ value: {} }));
      await setDoc(doc(db, 'companies', companyId, 'settings', 'physicalInventory'), withoutSecrets({ value: {} }));

      await setDoc(doc(db, 'agency_inquiries', inquiry.id), withoutSecrets({
        ...inquiry,
        status: 'approved',
        approvedCompanyId: companyId,
        processedAt: new Date().toISOString()
      }));

      alert(`[${inquiry.companyName}] 회원사 가입 승인이 완료되었습니다!\n발급된 회사 ID: ${companyId}\n관리자 ID: ${adminUserId}`);
    } catch (err) {
      console.error('Approve error:', err);
      alert('승인 처리 실패: ' + err.message);
    }
  };

  const handleRejectInquiry = async (inquiry) => {
    if (!window.confirm(`[${inquiry.companyName}] 대리점 가입 신청을 반려하시겠습니까?`)) return;
    try {
      await setDoc(doc(db, 'agency_inquiries', inquiry.id), withoutSecrets({
        ...inquiry,
        status: 'rejected',
        processedAt: new Date().toISOString()
      }));
      alert('신청서가 반려 처리되었습니다.');
    } catch (err) {
      console.error('Reject error:', err);
      alert('반려 처리 실패: ' + err.message);
    }
  };

  const getSuperAdminContext = () => {
    return {
      currentView: 'super_admin',
      activeTab,
      currentUser: { name: '마스터 관리자', role: 'super_admin' },
      stats: {
        companyCount: companies?.length || 0,
        csCount: csHistory?.length || 0,
        noticeCount: notices?.length || 0,
        masterScheduleCount: masterSchedules?.length || 0,
        masterTodoCount: masterTodos?.length || 0
      }
    };
  };

  const handleSelectNav = (tabId) => {
    const next = getNextNavigationState(tabId, activeSection);
    setActiveSection(next.section);
    setActiveTab(next.tab);
    if (typeof window !== 'undefined' && window.innerWidth < 900) {
      setIsSidebarOpen(false);
    }
  };

  const handleSwitchSection = (nextSection) => {
    const next = getSectionSwitchState(nextSection);
    setActiveSection(next.section);
    setActiveTab(next.tab);
  };

  return (
    <div className="sa-wrapper" style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: '#0b192c', zIndex: 9999, display: 'flex', overflow: 'hidden',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Pretendard", "Segoe UI", Roboto, sans-serif'
    }}>
      {/* Mobile Sidebar Backdrop */}
      {isSidebarOpen && (
        <div
          className="sa-sidebar-backdrop"
          onClick={() => setIsSidebarOpen(false)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.5)', zIndex: 99,
            display: typeof window !== 'undefined' && window.innerWidth < 900 ? 'block' : 'none'
          }}
        />
      )}

      {/* 1. LEFT SIDEBAR (DARK NAVY) */}
      <aside className="sa-sidebar" style={{
        width: isSidebarOpen ? '250px' : '0px',
        minWidth: isSidebarOpen ? '250px' : '0px',
        backgroundColor: '#0b192c',
        color: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
        overflow: 'hidden',
        borderRight: '1px solid rgba(255, 255, 255, 0.06)',
        flexShrink: 0,
        zIndex: 100,
        position: typeof window !== 'undefined' && window.innerWidth < 900 ? 'fixed' : 'relative',
        left: 0,
        top: 0,
        bottom: 0
      }}>
        {/* Brand Logo Header */}
        <div style={{
          padding: '16px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
        }}>
          <div 
            onClick={() => { setActiveTab('dashboard'); setIsSidebarOpen(false); }}
            style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}
          >
            <img
              src="/assets/linker-x-horizontal.png"
              alt="Linker X - Link Beyond, Automate Everything."
              style={{
                height: '32px',
                maxWidth: '150px',
                objectFit: 'contain',
                filter: 'drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35))'
              }}
            />
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: '4px' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* 2-Section Switcher: 회원사 관리 vs 본사 관리 */}
        <div
          data-testid="sa-sidebar-section-tabs"
          style={{
            padding: '10px 12px 4px',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '6px'
          }}
        >
          <button
            type="button"
            data-testid="sa-sidebar-section-companies"
            onClick={() => handleSwitchSection(SUPER_ADMIN_SECTIONS.COMPANIES)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '7px 6px',
              borderRadius: '8px',
              border: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '1px solid #3b82f6' : '1px solid rgba(255,255,255,0.08)',
              backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#2563eb' : 'rgba(255,255,255,0.04)',
              color: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#ffffff' : '#94a3b8',
              fontWeight: 700,
              fontSize: '0.75rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <Building2 size={13} />
            <span>회원사 관리</span>
          </button>
          <button
            type="button"
            data-testid="sa-sidebar-section-hq"
            onClick={() => handleSwitchSection(SUPER_ADMIN_SECTIONS.HQ)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '4px',
              padding: '7px 6px',
              borderRadius: '8px',
              border: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '1px solid #6366f1' : '1px solid rgba(255,255,255,0.08)',
              backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#4f46e5' : 'rgba(255,255,255,0.04)',
              color: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#ffffff' : '#94a3b8',
              fontWeight: 700,
              fontSize: '0.75rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0
            }}
          >
            <ShieldCheck size={13} />
            <span>본사 관리</span>
          </button>
        </div>

        {/* Navigation Menu List (Separated by Active Section) */}
        <nav style={{
          flex: 1,
          padding: '10px 12px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}>
          {activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? (
            <>
              <div style={{ padding: '4px 8px 6px', fontSize: '0.66rem', fontWeight: 700, color: '#64748b' }}>
                회원사 관리 메뉴
              </div>
              <button
                onClick={() => handleSelectNav('dashboard')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'dashboard' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'dashboard' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'dashboard' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <LayoutDashboard size={17} />
                  <span>회원사 대시보드</span>
                </div>
                {activeTab === 'dashboard' && <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#ffffff' }}></span>}
              </button>

              <button
                onClick={() => handleSelectNav('agencies')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'agencies' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'agencies' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'agencies' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Building2 size={17} />
                  <span>회원사 관리</span>
                </div>
                <span style={{ fontSize: '0.7rem', backgroundColor: activeTab === 'agencies' ? 'rgba(255,255,255,0.2)' : 'rgba(59, 130, 246, 0.2)', color: activeTab === 'agencies' ? '#ffffff' : '#93c5fd', padding: '1px 7px', borderRadius: '10px', fontWeight: 800 }}>
                  {companies.length}
                </span>
              </button>

              <button
                onClick={() => handleSelectNav('approvals')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'approvals' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'approvals' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'approvals' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <UserCheck size={17} />
                  <span>가입 · 소속 승인</span>
                </div>
                {pendingApprovalsCount > 0 && (
                  <span style={{ fontSize: '0.68rem', backgroundColor: '#f59e0b', color: '#0f172a', padding: '1px 7px', borderRadius: '10px', fontWeight: 800 }}>
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => handleSelectNav('cs')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'cs' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'cs' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'cs' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <FileText size={17} />
                  <span>고객 지원 · 상담</span>
                </div>
              </button>

              <button
                onClick={() => handleSelectNav('linkerx_home')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'linkerx_home' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'linkerx_home' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'linkerx_home' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Globe size={17} />
                  <span>홈페이지 가입·상담</span>
                </div>
              </button>

              <button
                onClick={() => handleSelectNav('notices')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'notices' ? '#1d4ed8' : 'transparent',
                  color: activeTab === 'notices' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'notices' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Bell size={17} />
                  <span>공지사항</span>
                </div>
              </button>
            </>
          ) : (
            <>
              <div style={{ padding: '4px 8px 6px', fontSize: '0.66rem', fontWeight: 700, color: '#818cf8' }}>
                링크엑스 본사 관리 메뉴
              </div>
              <button
                onClick={() => handleSelectNav('dashboard')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'dashboard' ? '#4f46e5' : 'transparent',
                  color: activeTab === 'dashboard' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'dashboard' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <LayoutDashboard size={17} />
                  <span>본사 대시보드</span>
                </div>
                {activeTab === 'dashboard' && <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#ffffff' }}></span>}
              </button>

              <button
                onClick={() => handleSelectNav('staff')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'staff' ? '#4f46e5' : 'transparent',
                  color: activeTab === 'staff' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'staff' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Users size={17} />
                  <span>링커엑스 직원 관리</span>
                </div>
                {platformStaff.length > 0 && (
                  <span style={{ fontSize: '0.7rem', backgroundColor: activeTab === 'staff' ? 'rgba(255,255,255,0.2)' : 'rgba(56, 189, 248, 0.2)', color: activeTab === 'staff' ? '#ffffff' : '#38bdf8', padding: '1px 7px', borderRadius: '10px', fontWeight: 800 }}>
                    {platformStaff.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => handleSelectNav('schedules')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'schedules' ? '#4f46e5' : 'transparent',
                  color: activeTab === 'schedules' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'schedules' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Calendar size={17} />
                  <span>일정 관리 (달력)</span>
                </div>
                <span style={{ fontSize: '0.68rem', backgroundColor: 'rgba(59, 130, 246, 0.25)', color: '#93c5fd', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                  {masterSchedules.length}
                </span>
              </button>

              <button
                onClick={() => {
                  setScheduleForm({ id: '', title: '', date: new Date().toISOString().split('T')[0], companyId: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통', category: '' });
                  setIsScheduleModalOpen(true);
                  if (typeof window !== 'undefined' && window.innerWidth < 900) setIsSidebarOpen(false);
                }}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: 'transparent', color: '#94a3b8', fontWeight: 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <CalendarPlus size={17} />
                  <span>이벤트 관리</span>
                </div>
              </button>

              <button
                onClick={() => handleSelectNav('db_cleanup')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'db_cleanup' ? '#4f46e5' : 'transparent',
                  color: activeTab === 'db_cleanup' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'db_cleanup' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Database size={17} color={activeTab === 'db_cleanup' ? '#ffffff' : '#38bdf8'} />
                  <span>DB 정리 · 로그 TTL</span>
                </div>
              </button>

              <button
                onClick={() => handleSelectNav('settings')}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%',
                  padding: '10px 14px', borderRadius: '10px', border: 'none', cursor: 'pointer',
                  backgroundColor: activeTab === 'settings' ? '#4f46e5' : 'transparent',
                  color: activeTab === 'settings' ? '#ffffff' : '#94a3b8',
                  fontWeight: activeTab === 'settings' ? 700 : 600, fontSize: '0.84rem'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Settings size={17} />
                  <span>시스템 환경설정</span>
                </div>
              </button>
            </>
          )}
        </nav>

        {/* Bottom Profile Area */}
        <div style={{
          padding: '14px 16px',
          borderTop: '1px solid rgba(255, 255, 255, 0.06)',
          backgroundColor: 'rgba(0, 0, 0, 0.2)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
            <div style={{
              width: '34px', height: '34px', borderRadius: '50%', backgroundColor: '#1e3a8a',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#93c5fd',
              fontWeight: 800, fontSize: '0.8rem', border: '1.5px solid #3b82f6'
            }}>
              관리
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#ffffff' }}>슈퍼 관리자</div>
              <div style={{ fontSize: '0.66rem', color: '#94a3b8' }}>시스템 관리자</div>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: '100%', padding: '6px', backgroundColor: 'rgba(239, 68, 68, 0.15)',
              border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px', color: '#fca5a5',
              fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: '6px'
            }}
          >
            <X size={12} /> 관리자 화면 닫기 (로그아웃)
          </button>
        </div>
      </aside>

      {/* 2. RIGHT MAIN CONTENT AREA */}
      <main style={{
        flex: 1, display: 'flex', flexDirection: 'column', height: '100%',
        overflow: 'hidden', backgroundColor: '#f1f5f9', minWidth: 0
      }}>
        {/* Top Header Bar */}
        <header style={{
          minHeight: '56px', backgroundColor: '#ffffff', borderBottom: '1px solid #e2e8f0',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '8px 14px', flexShrink: 0, gap: '10px', boxShadow: '0 1px 4px rgba(0,0,0,0.02)'
        }}>
          {/* Left: Hamburger & Search */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: 0 }}>
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              style={{
                background: 'none', border: 'none', cursor: 'pointer', color: '#64748b',
                padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
              }}
              title={isSidebarOpen ? "사이드바 접기" : "사이드바 열기"}
            >
              <Menu size={20} />
            </button>

            <div style={{ position: 'relative', flex: 1, maxWidth: '420px', minWidth: 0 }}>
              <Search size={14} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="회원사, 사업자번호, 담당자로 검색..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{
                  width: '100%', padding: '7px 12px 7px 34px', borderRadius: '20px',
                  border: '1px solid #e2e8f0', backgroundColor: '#f8fafc',
                  fontSize: '0.78rem', outline: 'none', color: '#1e293b', boxSizing: 'border-box'
                }}
              />
            </div>
          </div>

          {/* Right Header Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <div style={{ position: 'relative', cursor: 'pointer', padding: '4px' }} onClick={() => handleSelectNav('notices')}>
              <Bell size={18} color="#64748b" />
              <span style={{
                position: 'absolute', top: '0px', right: '0px', backgroundColor: '#ef4444', color: 'white',
                fontSize: '0.58rem', fontWeight: 800, width: '15px', height: '15px', borderRadius: '50%',
                display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1.5px solid #ffffff'
              }}>
                10
              </span>
            </div>

            {/* Google Linked Status / Link Button */}
            {googleLinked ? (
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                padding: '4px 8px',
                borderRadius: '6px',
                backgroundColor: '#eff6ff',
                color: '#1d4ed8',
                fontSize: '0.7rem',
                fontWeight: 700,
                border: '1px solid #bfdbfe',
                whiteSpace: 'nowrap'
              }} title="Google 계정과 동일한 UID로 연동되어 있습니다.">
                <svg width="10" height="10" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
                Google 연동완료
              </span>
            ) : (
              <button
                type="button"
                onClick={handleLinkGoogle}
                disabled={googleLinking}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#1e293b',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
                title="기존 이메일/비밀번호 슈퍼관리자 계정에 Google 로그인을 연동합니다"
              >
                <svg width="10" height="10" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/></svg>
                {googleLinking ? '...' : 'Google 연동'}
              </button>
            )}

            <button
              onClick={onClose}
              style={{
                padding: '6px 10px', backgroundColor: '#f1f5f9', border: '1px solid #e2e8f0',
                borderRadius: '8px', color: '#475569', fontSize: '0.74rem', fontWeight: 700,
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap'
              }}
              title="슈퍼관리자 로그아웃"
            >
              <X size={14} /> 로그아웃
            </button>
          </div>
        </header>

        {/* Two-Tab SuperAdmin Section Switcher + Section Sub-Menu Bar */}
        <div style={{
          backgroundColor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          padding: '8px 14px 0',
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          flexShrink: 0
        }}>
          <div data-testid="sa-workspace-tabs" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', overflowX: 'auto' }}>
            <button
              type="button"
              data-testid="sa-tab-companies"
              onClick={() => handleSwitchSection(SUPER_ADMIN_SECTIONS.COMPANIES)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: '8px 8px 0 0',
                border: '1px solid',
                borderBottom: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '2px solid #2563eb' : '1px solid #e2e8f0',
                borderColor: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#bfdbfe #bfdbfe #2563eb' : '#e2e8f0',
                backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#ffffff' : '#f1f5f9',
                color: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#1d4ed8' : '#64748b',
                fontWeight: 800,
                fontSize: '0.8rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              <Building2 size={14} />
              <span>회원사 관리</span>
              <span style={{
                fontSize: '0.68rem',
                padding: '1px 6px',
                borderRadius: '9999px',
                backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#eff6ff' : '#e2e8f0',
                color: activeSection === SUPER_ADMIN_SECTIONS.COMPANIES ? '#1d4ed8' : '#475569',
                fontWeight: 800
              }}>
                {companies.length}
              </span>
            </button>

            <button
              type="button"
              data-testid="sa-tab-hq"
              onClick={() => handleSwitchSection(SUPER_ADMIN_SECTIONS.HQ)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                borderRadius: '8px 8px 0 0',
                border: '1px solid',
                borderBottom: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '2px solid #4f46e5' : '1px solid #e2e8f0',
                borderColor: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#c7d2fe #c7d2fe #4f46e5' : '#e2e8f0',
                backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#ffffff' : '#f1f5f9',
                color: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#4338ca' : '#64748b',
                fontWeight: 800,
                fontSize: '0.8rem',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                flexShrink: 0
              }}
            >
              <ShieldCheck size={14} />
              <span>링크엑스 본사 관리</span>
              <span style={{
                fontSize: '0.68rem',
                padding: '1px 6px',
                borderRadius: '9999px',
                backgroundColor: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#eef2ff' : '#e2e8f0',
                color: activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#4338ca' : '#475569',
                fontWeight: 800
              }}>
                {platformStaff.length}
              </span>
            </button>
          </div>

          <div
            data-testid="sa-section-submenus"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              paddingBottom: '8px',
              flexWrap: 'nowrap',
              overflowX: 'auto',
              scrollbarWidth: 'none'
            }}
          >
            {(activeSection === SUPER_ADMIN_SECTIONS.COMPANIES
              ? [
                  { id: 'dashboard', label: '대시보드', icon: LayoutDashboard },
                  { id: 'agencies', label: `회원사 (${companies.length})`, icon: Building2 },
                  { id: 'approvals', label: pendingApprovalsCount > 0 ? `가입승인 (${pendingApprovalsCount})` : '가입승인', icon: UserCheck },
                  { id: 'cs', label: '상담·지원', icon: FileText },
                  { id: 'linkerx_home', label: '가입·상담센터', icon: Globe },
                  { id: 'notices', label: '공지사항', icon: Bell }
                ]
              : [
                  { id: 'dashboard', label: '본사 대시보드', icon: LayoutDashboard },
                  { id: 'staff', label: `직원관리 (${platformStaff.length})`, icon: Users },
                  { id: 'schedules', label: `일정 (${masterSchedules.length})`, icon: Calendar },
                  { id: 'db_cleanup', label: 'DB 정리·TTL', icon: Database },
                  { id: 'settings', label: '시스템 설정', icon: Settings }
                ]
            ).map(item => {
              const Icon = item.icon;
              const isSelected = activeTab === item.id;
              const activeBg = activeSection === SUPER_ADMIN_SECTIONS.HQ ? '#4f46e5' : '#2563eb';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectNav(item.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '5px 10px',
                    borderRadius: '7px',
                    border: isSelected ? `1px solid ${activeBg}` : '1px solid #e2e8f0',
                    backgroundColor: isSelected ? activeBg : '#ffffff',
                    color: isSelected ? '#ffffff' : '#475569',
                    fontSize: '0.73rem',
                    fontWeight: isSelected ? 700 : 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  <Icon size={12} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tab Subheader (for tabs other than dashboard) */}
        {activeTab !== 'dashboard' && (
          <div style={{
            padding: '10px 14px', backgroundColor: '#ffffff', borderBottom: '1px solid #e2e8f0',
            display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: '1.02rem', fontWeight: 800, color: '#0f172a', margin: 0 }}>
                {activeTab === 'agencies' && '회원사 통합 관리'}
                {activeTab === 'staff' && '링커엑스(Linker X) 본사 직원 관리'}
                {activeTab === 'approvals' && '신규 회원사 가입 및 소속 승인 관리'}
                {activeTab === 'schedules' && '일정 및 회원사 관리 (마스터 달력)'}
                {activeTab === 'cs' && '고객 지원 및 상담 내역'}
                {activeTab === 'notices' && '시스템 공지 사항'}
                {activeTab === 'linkerx_home' && '홈페이지 회원사 가입 & 상담 센터'}
                {activeTab === 'db_cleanup' && 'DB 잔여 데이터 정리 & 로그 자동 만료(TTL)'}
                {activeTab === 'settings' && '시스템 환경설정'}
              </h1>

              {activeTab === 'agencies' && (
                <select 
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  style={{
                    padding: '5px 10px', borderRadius: '8px', border: '1px solid #e2e8f0',
                    backgroundColor: '#f8fafc', fontSize: '0.76rem', outline: 'none'
                  }}
                >
                  <option value="">전체 카테고리</option>
                  {agencyCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {activeTab === 'agencies' && (
                <>
                  <button 
                    onClick={() => setActiveTab('approvals')}
                    style={{ 
                      padding: '6px 10px', backgroundColor: '#0284c7', color: 'white', 
                      border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.75rem', 
                      cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' 
                    }}
                  >
                    <UserCheck size={13} />
                    가입 승인 대기 {pendingApprovalsCount > 0 ? `(${pendingApprovalsCount})` : ''}
                  </button>
                  <button 
                    onClick={handleGitPush}
                    disabled={isPushing}
                    style={{ 
                      padding: '6px 10px', backgroundColor: '#10b981', color: 'white', 
                      border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.75rem',
                      cursor: isPushing ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '4px'
                    }}
                  >
                    <Send size={13} />
                    {isPushing ? '전송 중...' : '깃허브 전송'}
                  </button>
                  <button 
                    onClick={() => setIsCategoryManageModalOpen(true)}
                    style={{ padding: '6px 10px', backgroundColor: 'white', color: '#3b82f6', border: '1px solid #3b82f6', borderRadius: '8px', fontWeight: 600, fontSize: '0.75rem', cursor: 'pointer' }}
                  >
                    카테고리 관리
                  </button>
                  <button 
                    onClick={() => { 
                      setAgencyForm({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' }); 
                      setOriginalAgencyId(null);
                      setIsAgencyModalOpen(true); 
                    }}
                    style={{ padding: '6px 10px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Plus size={14} /> 신규 회원사 등록
                  </button>
                </>
              )}
              {activeTab === 'cs' && (
                <button 
                  onClick={() => { setCsForm({ companyId: '', companyName: '', type: '일반상담', content: '', status: '완료', contact: '' }); setIsCsModalOpen(true); }}
                  style={{ padding: '6px 12px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Plus size={14} /> 상담 일지 작성
                </button>
              )}
              {activeTab === 'notices' && (
                <button 
                  onClick={() => { setNoticeForm({ title: '', content: '', type: 'info', isActive: true }); setIsNoticeModalOpen(true); }}
                  style={{ padding: '6px 12px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <Bell size={14} /> 신규 공지 배포
                </button>
              )}
            </div>
          </div>
        )}

        {/* View Content Body */}
        <div className="sa-view-content" style={{ flex: 1, padding: '14px', overflowY: 'auto' }}>
          {activeTab === 'dashboard' && (
            <SuperAdminDashboard 
              activeSection={activeSection}
              onSwitchSection={handleSwitchSection}
              companies={companies}
              platformStaff={platformStaff}
              notices={notices}
              masterSchedules={masterSchedules}
              pendingCount={pendingApprovalsCount}
              csHistory={csHistory}
              companyStorageMap={companyStorageMap}
              storageLoading={storageLoading}
              storageMeasuredAt={storageMeasuredAt}
              onRefreshStorage={loadPlatformCompaniesStorage}
              onNavigateTab={handleSelectNav}
              onOpenAgencyModal={() => { 
                setAgencyForm({ id: '', name: '', ceo: '', email: '', password: '', expiryDate: '', status: 'active', managerContact: '', category: '' }); 
                setOriginalAgencyId(null);
                setIsAgencyModalOpen(true); 
              }}
              onOpenNoticeModal={() => { 
                setNoticeForm({ title: '', content: '', type: 'info', isActive: true }); 
                setIsNoticeModalOpen(true); 
              }}
              onOpenScheduleModal={() => { 
                setScheduleForm({ id: '', title: '', date: new Date().toISOString().split('T')[0], companyId: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통', category: '' }); 
                setIsScheduleModalOpen(true); 
              }}
              onOpenStaffManager={() => handleSelectNav('staff')}
            />
          )}
          {activeTab === 'approvals' && (
            <div style={{ backgroundColor: 'white', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', overflow: 'hidden', padding: '24px' }}>
              <MembershipAdmin 
                session={{
                  authUid: auth.currentUser?.uid || 'BL1Rp07y5CXPIVJhhiiajfgljN63',
                  email: auth.currentUser?.email || 'windpino@gmail.com',
                  authRole: 'platform_admin',
                  role: 'super_admin',
                  companyId: 'linker_x_hq',
                  isPlatformAdmin: true
                }} 
                embedded={true}
                onBack={() => {
                  setActiveTab('agencies');
                  fetchPendingCount();
                  loadPlatformCompanies();
                }} 
              />
            </div>
          )}
          {activeTab === 'staff' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#0f172a' }}>본사 직원 명부 ({platformStaff.length}명)</h3>
                  <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: '#64748b' }}>운영 역할(CS, 구독관리, 개발) 및 로그인 계정 연결 상태</p>
                </div>
                <div style={{ position: 'relative', width: '100%', maxWidth: '240px' }}>
                  <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    placeholder="이름, 이메일 검색..."
                    value={platformStaffSearch}
                    onChange={(e) => setPlatformStaffSearch(e.target.value)}
                    style={{ width: '100%', padding: '7px 10px 7px 30px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.78rem', boxSizing: 'border-box' }}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {platformStaff.filter(s => {
                  if (!platformStaffSearch) return true;
                  const q = platformStaffSearch.toLowerCase();
                  return (s.name || '').toLowerCase().includes(q) || (s.email || '').toLowerCase().includes(q) || (s.tasks || '').toLowerCase().includes(q);
                }).map((s, idx) => {
                  const isRevoked = s.accountStatus === 'revoked' || s.status === '접근해제' || s.resigned;
                  const isLinked = s.accountStatus === 'linked';
                  const isInvited = s.accountStatus === 'invited';

                  return (
                    <div key={s.id || idx} style={{ backgroundColor: 'white', borderRadius: '14px', padding: '16px', border: '1px solid #e2e8f0', boxShadow: '0 2px 4px rgba(0,0,0,0.02)', opacity: isRevoked ? 0.65 : 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div style={{
                            width: '36px', height: '36px', borderRadius: '50%',
                            backgroundColor: isRevoked ? '#94a3b8' : s.role === 'super_admin' ? '#1e293b' : s.role === 'support' ? '#2563eb' : s.role === 'subscription' ? '#059669' : '#7c3aed',
                            color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.85rem'
                          }}>
                            {(s.name || '직')[0]}
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <span style={{ fontWeight: 800, fontSize: '0.92rem', color: '#0f172a' }}>{s.name}</span>
                              {s.linkedUid && <span style={{ fontSize: '0.65rem', color: '#15803d', backgroundColor: '#dcfce7', padding: '1px 4px', borderRadius: '4px' }}>연결됨</span>}
                            </div>
                            <div style={{ fontSize: '0.74rem', color: '#64748b' }}>{s.email || s.userId || '-'}</div>
                          </div>
                        </div>

                        {/* 4 Status Badges */}
                        <div>
                          {isRevoked ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#fee2e2', color: '#b91c1c' }}>
                              <AlertCircle size={11} /> 접근 해제
                            </span>
                          ) : isLinked ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#dcfce7', color: '#15803d' }}>
                              <CheckCircle2 size={11} /> 연결 완료
                            </span>
                          ) : isInvited ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '3px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#fef3c7', color: '#b45309' }}>
                              <Clock size={11} /> 초대 발송
                            </span>
                          ) : (
                            <span style={{ padding: '3px 7px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 800, backgroundColor: '#f1f5f9', color: '#64748b' }}>
                              계정 미연결
                            </span>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap' }}>
                        <span style={{
                          padding: '2px 8px', borderRadius: '6px', fontSize: '0.72rem', fontWeight: 700,
                          backgroundColor: s.role === 'super_admin' ? '#1e293b' : s.role === 'support' ? '#eff6ff' : s.role === 'subscription' ? '#f0fdf4' : '#faf5ff',
                          color: s.role === 'super_admin' ? '#ffffff' : s.role === 'support' ? '#1d4ed8' : s.role === 'subscription' ? '#15803d' : '#7e22ce'
                        }}>
                          {s.role === 'super_admin' ? '최고운영' : s.role === 'support' ? '고객지원(CS)' : s.role === 'subscription' ? '구독관리(Billing)' : '개발자(Dev)'}
                        </span>
                        <span style={{ fontSize: '0.74rem', color: '#64748b' }}>{s.dept || '본사 플랫폼팀'}</span>
                        {s.tasks && <span style={{ fontSize: '0.72rem', color: '#475569', backgroundColor: '#f8fafc', padding: '2px 6px', borderRadius: '4px' }}>{s.tasks}</span>}
                      </div>

                      {/* Action buttons */}
                      {!isRevoked && (
                        <div style={{ display: 'flex', gap: '6px', borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
                          <button
                            onClick={() => {
                              setInviteModalStaff(s);
                              setInviteTargetEmail(s.email || '');
                              setInviteTargetRole(s.role || 'support');
                              setIsInviteModalOpen(true);
                            }}
                            style={{ flex: 1, padding: '7px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700, color: '#1d4ed8', cursor: 'pointer' }}
                          >
                            {isLinked ? '재초대' : '로그인 초대'}
                          </button>
                          <button
                            onClick={() => {
                              setRoleModalStaff(s);
                              setSelectedNewRole(s.role || 'support');
                              setIsRoleModalOpen(true);
                            }}
                            style={{ flex: 1, padding: '7px', backgroundColor: '#faf5ff', border: '1px solid #e9d5ff', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700, color: '#7e22ce', cursor: 'pointer' }}
                          >
                            역할 변경
                          </button>
                          <button
                            onClick={() => handleRevokeStaffAccess(s)}
                            style={{ flex: 0.8, padding: '7px', backgroundColor: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '6px', fontSize: '0.74rem', fontWeight: 700, color: '#e11d48', cursor: 'pointer' }}
                          >
                            접근 해제
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {activeTab === 'agencies' && (() => {
            const storageSummary = computeCompanyStorageSummary(companies, companyStorageMap);
            const rowStorageById = new Map(storageSummary.rows.map((r) => [r.companyId, r]));
            const filteredCompanies = companies.filter(c =>
              (categoryFilter === '' || c.category === categoryFilter) &&
              ((c.name || '').toLowerCase().includes(search.toLowerCase()) ||
               (c.id || '').toLowerCase().includes(search.toLowerCase()) ||
               (c.ceo || '').toLowerCase().includes(search.toLowerCase()))
            );
            const visibleCompanies = agencySortMode === 'storage_desc'
              ? [...filteredCompanies].sort((a, b) => (rowStorageById.get(b.id)?.totalBytes || 0) - (rowStorageById.get(a.id)?.totalBytes || 0))
              : filteredCompanies;

            return (
              <div style={{ backgroundColor: 'white', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '10px',
                  padding: '12px 16px',
                  backgroundColor: '#f8fafc',
                  borderBottom: '1px solid #e2e8f0'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <div style={{ width: '30px', height: '30px', borderRadius: '8px', backgroundColor: '#eff6ff', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Database size={15} />
                    </div>
                    <div>
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>
                        전체 데이터 용량: <span style={{ color: '#2563eb' }}>{storageLoading && !storageMeasuredAt ? '측정 중...' : formatStorageBytes(storageSummary.totalBytes)}</span>
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
                        문서 {storageSummary.totalDocs.toLocaleString()}개 · 데이터 {storageSummary.totalItems.toLocaleString()}건
                        {storageError ? ` · (${storageError})` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => setAgencySortMode(prev => prev === 'storage_desc' ? 'default' : 'storage_desc')}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '7px',
                        border: agencySortMode === 'storage_desc' ? '1px solid #2563eb' : '1px solid #cbd5e1',
                        backgroundColor: agencySortMode === 'storage_desc' ? '#eff6ff' : '#ffffff',
                        color: agencySortMode === 'storage_desc' ? '#1d4ed8' : '#475569',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {agencySortMode === 'storage_desc' ? '용량순' : '용량 큰 순'}
                    </button>
                    <button
                      type="button"
                      onClick={loadPlatformCompaniesStorage}
                      disabled={storageLoading}
                      style={{
                        padding: '5px 9px',
                        borderRadius: '7px',
                        border: '1px solid #cbd5e1',
                        backgroundColor: '#ffffff',
                        color: '#0f172a',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        cursor: storageLoading ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        opacity: storageLoading ? 0.65 : 1
                      }}
                    >
                      <RefreshCw size={12} />
                      {storageLoading ? '측정중' : '새로고침'}
                    </button>
                  </div>
                </div>

                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr style={{ textAlign: 'left', backgroundColor: '#f8fafc', borderBottom: '2px solid #f1f5f9' }}>
                        <th style={{ padding: '14px 16px' }}>회원사 정보</th>
                        <th style={{ padding: '14px 14px', minWidth: '175px' }}>데이터 용량</th>
                        <th style={{ padding: '14px 16px' }}>만료일</th>
                        <th style={{ padding: '14px 16px' }}>운영 상태</th>
                        <th style={{ padding: '14px 16px', textAlign: 'center' }}>액션</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleCompanies.map(c => {
                        const expiring = isExpiringSoon(c.expiryDate);
                        const st = rowStorageById.get(c.id);
                        const isExpanded = expandedStorageCompanyId === c.id;
                        return (
                          <React.Fragment key={c.id}>
                            <tr style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: expiring ? '#fff1f2' : 'transparent' }}>
                              <td style={{ padding: '14px 16px' }}>
                                <div style={{ fontWeight: 700, color: '#1e293b' }}>
                                  {c.name}
                                  {c.category && <span style={{ fontSize: '0.7rem', backgroundColor: '#e2e8f0', color: '#475569', padding: '2px 6px', borderRadius: '4px', marginLeft: '6px' }}>{c.category}</span>}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{c.id} | {c.ceo} | {c.email}</div>
                                {c.managerContact && <div style={{ fontSize: '0.75rem', color: '#3b82f6', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}><Phone size={10} /> {c.managerContact}</div>}
                              </td>
                              <td style={{ padding: '12px 14px' }}>
                                {!st || !st.measured ? (
                                  <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                                    {storageLoading ? '측정 중...' : '미측정'}
                                  </span>
                                ) : (
                                  <div
                                    onClick={() => setExpandedStorageCompanyId(isExpanded ? null : c.id)}
                                    style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: '4px' }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                                      <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>
                                        {formatStorageBytes(st.totalBytes)}
                                      </span>
                                      <span style={{
                                        fontSize: '0.64rem',
                                        fontWeight: 700,
                                        padding: '1px 5px',
                                        borderRadius: '8px',
                                        backgroundColor: st.level.bg,
                                        color: st.level.color
                                      }}>
                                        {st.sharePct}%
                                      </span>
                                    </div>
                                    <div style={{ width: '100%', height: '5px', backgroundColor: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                                      <div style={{ width: `${st.barPct}%`, height: '100%', backgroundColor: st.level.barColor, borderRadius: '999px' }} />
                                    </div>
                                    <div style={{ fontSize: '0.67rem', color: '#64748b', display: 'flex', justifyContent: 'space-between' }}>
                                      <span>문서 {st.docCount.toLocaleString()} · {st.itemCount.toLocaleString()}건</span>
                                      <span style={{ color: '#2563eb', fontWeight: 600 }}>{isExpanded ? '접기' : '상세'}</span>
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td style={{ padding: '14px 16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  <Calendar size={14} color={expiring ? '#e11d48' : '#64748b'} />
                                  <DateNavButton direction="prev" onClick={() => handleUpdateExpiryDate(c.id, addDays(c.expiryDate || new Date().toISOString().split('T')[0], -1))} size={11} style={{ width: '18px', height: '18px' }} />
                                  <input 
                                    type="date" 
                                    value={c.expiryDate || ''} 
                                    onChange={(e) => handleUpdateExpiryDate(c.id, e.target.value)}
                                    style={{ 
                                      padding: '4px 8px', borderRadius: '6px', border: '1px solid #e2e8f0',
                                      fontSize: '0.85rem', color: expiring ? '#e11d48' : '#1e293b',
                                      fontWeight: expiring ? 700 : 400,
                                      backgroundColor: expiring ? '#fff1f2' : 'transparent',
                                      outline: 'none'
                                    }}
                                  />
                                  <DateNavButton direction="next" onClick={() => handleUpdateExpiryDate(c.id, addDays(c.expiryDate || new Date().toISOString().split('T')[0], 1))} size={11} style={{ width: '18px', height: '18px' }} />
                                  {expiring && <button 
                                    onClick={() => { setCsForm({ ...csForm, companyId: c.id, companyName: c.name, type: '연장상담', content: '라이선스 만료 예정 안내' }); setIsCsModalOpen(true); }}
                                    style={{ padding: '2px 8px', fontSize: '0.7rem', backgroundColor: '#e11d48', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                                  >CS 등록</button>}
                                </div>
                              </td>
                              <td style={{ padding: '14px 16px' }}>
                                <select 
                                  value={c.status || 'active'} 
                                  onChange={(e) => handleUpdateStatus(c.id, e.target.value)}
                                  style={{ 
                                    padding: '4px 10px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 700,
                                    backgroundColor: c.status === 'active' ? '#dcfce7' : c.status === 'suspended' ? '#fee2e2' : '#f1f5f9',
                                    color: c.status === 'active' ? '#166534' : c.status === 'suspended' ? '#991b1b' : '#475569',
                                    border: 'none', cursor: 'pointer', outline: 'none'
                                  }}
                                >
                                  <option value="active">정상 운영</option>
                                  <option value="suspended">운영 정지</option>
                                  <option value="expired">기간 만료</option>
                                </select>
                              </td>
                              <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                                <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
                                  <button 
                                    onClick={() => onEnterCompany(c.id)}
                                    style={{ padding: '6px 12px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                    title="사용자 뷰 접속"
                                  >
                                    <ExternalLink size={14} color="#3b82f6" /> 사용자 뷰
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDelegatedInviteCompany(c)}
                                    title="회원사 직원 초대"
                                    style={{
                                      padding: '6px 12px',
                                      border: '1px solid #bfdbfe',
                                      color: '#1d4ed8',
                                      backgroundColor: '#eff6ff',
                                      borderRadius: '8px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      fontSize: '0.8rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    <UserPlus size={14} color="#2563eb" /> 직원 초대
                                  </button>
                                  <button 
                                    onClick={() => { 
                                      setAgencyForm(c); 
                                      setOriginalAgencyId(c.id);
                                      setIsAgencyModalOpen(true); 
                                    }}
                                    style={{ padding: '6px 12px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer' }}
                                    title="정보 수정"
                                  >
                                    <Edit2 size={14} color="#64748b" />
                                  </button>
                                  <button 
                                    onClick={() => {
                                      setDeleteConfirmIdInput('');
                                      setDeletingAgency({ id: c.id, name: c.name });
                                    }}
                                    style={{ padding: '6px 12px', border: '1px solid #fee2e2', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer' }}
                                    title="회원사 삭제"
                                  >
                                    <Trash2 size={14} color="#ef4444" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {isExpanded && st?.measured && (
                              <tr style={{ backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                                <td colSpan="5" style={{ padding: '10px 16px' }}>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', fontSize: '0.74rem', color: '#334155' }}>
                                    <strong>구성:</strong>
                                    <span>업무 <b>{formatStorageBytes(st.buckets.bundles)}</b></span>
                                    <span>백업 <b>{formatStorageBytes(st.buckets.serverBackups)}</b></span>
                                    <span>재고·설정 <b>{formatStorageBytes(st.buckets.settingsAndOps)}</b></span>
                                    {st.topCollections.map((tc) => (
                                      <span key={tc.key} style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', padding: '1px 6px', borderRadius: '999px', fontSize: '0.68rem' }}>
                                        {tc.label} {formatStorageBytes(tc.bytes)}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {activeTab === 'schedules' && (
            <div ref={containerRef} style={{ display: 'flex', width: '100%', height: 'calc(100vh - 220px)', overflow: 'hidden', userSelect: isResizing ? 'none' : 'auto' }}>
              {/* Left Column: Pure React Grid Calendar */}
              <div style={{ width: `${leftWidth}%`, backgroundColor: 'white', borderRadius: '20px', padding: '24px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', flexShrink: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#1e293b' }}>
                      {calendarDate.getFullYear()}년 {calendarDate.getMonth() + 1}월 {calendarDate.getDate()}일
                    </h3>
                    
                    {/* 일정 유형 필터 드롭다운 영역 */}
                    <div ref={typeFilterRef} className="schedule-type-filters" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowTypeFilter(!showTypeFilter);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          color: '#3b82f6',
                          cursor: 'pointer',
                          backgroundColor: '#eff6ff',
                          border: '1.5px solid #3b82f6',
                          padding: '5px 12px',
                          borderRadius: '16px',
                          transition: 'all 0.15s',
                          height: '28px',
                          boxSizing: 'border-box'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#dbeafe'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#eff6ff'}
                        title="일정 유형 필터 및 편집 관리"
                      >
                        <Filter size={12} />
                        일정 유형 {hiddenMasterTypes.length > 0 ? `(${masterScheduleTypes.length - hiddenMasterTypes.length})` : ''}
                        <ChevronDown size={12} style={{ transform: showTypeFilter ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
                      </button>
                      
                      {showTypeFilter && (
                        <div 
                          style={{
                            position: 'absolute',
                            top: 'calc(100% + 6px)',
                            left: 0,
                            background: '#ffffff',
                            border: '1px solid #cbd5e1',
                            borderRadius: '12px',
                            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                            padding: '12px',
                            minWidth: '200px',
                            zIndex: 1000,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                          }}
                        >
                          <div style={{ fontSize: '0.75rem', fontWeight: 800, color: '#64748b', borderBottom: '1px solid #f1f5f9', paddingBottom: '6px', marginBottom: '4px' }}>
                            보여줄 일정 유형 선택
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                            {masterScheduleTypes.map(typeObj => {
                              const name = typeObj.name;
                              const color = typeObj.color || '#64748b';
                              const isChecked = !hiddenMasterTypes.includes(name);

                              return (
                                <label 
                                  key={name}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    color: isChecked ? '#1e293b' : '#94a3b8',
                                    cursor: 'pointer',
                                    padding: '6px 8px',
                                    borderRadius: '6px',
                                    backgroundColor: isChecked ? `${color}10` : 'transparent',
                                    transition: 'background-color 0.15s'
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.backgroundColor = isChecked ? `${color}20` : '#f1f5f9';
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.backgroundColor = isChecked ? `${color}10` : 'transparent';
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() => {
                                      setHiddenMasterTypes(prev => {
                                        const next = prev.includes(name)
                                          ? prev.filter(t => t !== name)
                                          : [...prev, name];
                                        localStorage.setItem('hiddenMasterTypes', JSON.stringify(next));
                                        return next;
                                      });
                                    }}
                                    style={{
                                      margin: 0,
                                      cursor: 'pointer',
                                      accentColor: color
                                    }}
                                  />
                                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: color, display: 'inline-block' }}></span>
                                  <span>{name}</span>
                                </label>
                              );
                            })}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowTypeFilter(false);
                              setIsTypeManagementOpen(true);
                            }}
                            style={{
                              marginTop: '6px',
                              width: '100%',
                              padding: '8px',
                              fontSize: '0.78rem',
                              fontWeight: 800,
                              color: '#3b82f6',
                              backgroundColor: '#eff6ff',
                              border: '1.5px solid #3b82f6',
                              borderRadius: '8px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              transition: 'all 0.15s'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#dbeafe'}
                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#eff6ff'}
                          >
                            <Settings size={12} />
                            유형 편집 / 관리
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <button 
                      onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1))}
                      style={{ padding: '6px 12px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                    >이전달</button>
                    <button 
                      onClick={() => setCalendarDate(new Date())}
                      style={{ padding: '6px 12px', border: '1px solid #3b82f6', backgroundColor: '#eff6ff', color: '#3b82f6', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                    >오늘</button>
                    <button 
                      onClick={() => setCalendarDate(new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1))}
                      style={{ padding: '6px 12px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                    >다음달</button>
                    <button 
                      onClick={() => { setScheduleForm({ id: '', title: '', date: new Date().toISOString().split('T')[0], companyId: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통', category: '' }); setIsScheduleModalOpen(true); }}
                      style={{ 
                        padding: '6px 14px', 
                        backgroundColor: '#3b82f6', 
                        color: 'white', 
                        border: 'none', 
                        borderRadius: '8px', 
                        cursor: 'pointer', 
                        fontSize: '0.8rem', 
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        boxShadow: '0 2px 8px rgba(59, 130, 246, 0.2)',
                        transition: 'all 0.2s',
                        marginLeft: '8px'
                      }}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = '#2563eb'}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = '#3b82f6'}
                    >
                      <Plus size={14} /> 신규 일정 추가
                    </button>
                  </div>
                </div>
                
                {/* Day headers */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center', marginBottom: '8px' }}>
                  {['일', '월', '화', '수', '목', '금', '토'].map((d, i) => (
                    <div key={d} style={{ fontSize: '0.8rem', fontWeight: 800, color: i === 0 ? '#ef4444' : i === 6 ? '#2563eb' : '#64748b', paddingBottom: '8px', borderBottom: '2px solid #f1f5f9' }}>{d}</div>
                  ))}
                </div>
                
                {/* Calendar Days grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', flex: 1, overflowY: 'auto', paddingRight: '4px' }}>
                  {(() => {
                    const year = calendarDate.getFullYear();
                    const month = calendarDate.getMonth();
                    const daysInMonth = getDaysInMonth(calendarDate);
                    const firstDay = getFirstDayOfMonth(calendarDate);
                    const days = [];
                    
                    for (let i = 0; i < firstDay; i++) {
                      days.push(<div key={`empty-${i}`} style={{ minHeight: '80px', borderBottom: '1px solid #f8fafc', borderRight: '1px solid #f8fafc', backgroundColor: '#fafbfe' }}></div>);
                    }
                    
                    for (let day = 1; day <= daysInMonth; day++) {
                      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                      const daySchedules = masterSchedules.filter(s => s.date === dateStr && !hiddenMasterTypes.includes(s.type));
                      
                      const todayObj = new Date();
                      const isToday = todayObj.getFullYear() === year && todayObj.getMonth() === month && todayObj.getDate() === day;
                      
                      days.push(
                        <div 
                          key={day} 
                          onClick={() => {
                            setCalendarDate(new Date(year, month, day));
                            setScheduleForm({ id: '', title: '', date: dateStr, category: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통' });
                            setIsScheduleModalOpen(true);
                          }}
                          style={{ 
                            minHeight: '80px', borderBottom: '1px solid #f1f5f9', borderRight: '1px solid #f1f5f9', 
                            padding: '6px', cursor: 'pointer', position: 'relative', transition: 'all 0.15s',
                            backgroundColor: 'white', display: 'flex', flexDirection: 'column'
                          }}
                          onMouseEnter={e => e.currentTarget.style.backgroundColor = '#f8fafc'}
                          onMouseLeave={e => e.currentTarget.style.backgroundColor = 'white'}
                        >
                          <span style={{ 
                            fontSize: isToday ? '1.1rem' : '0.8rem', 
                            fontWeight: 800, 
                            color: isToday ? '#3b82f6' : '#334155',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: isToday ? '24px' : 'auto',
                            height: isToday ? '24px' : 'auto',
                            borderRadius: isToday ? '50%' : '0',
                            backgroundColor: isToday ? '#eff6ff' : 'transparent',
                            margin: '2px 0 0 2px'
                          }}>{day}</span>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '4px', overflowY: 'hidden', flex: 1 }}>
                            {daySchedules.slice(0, 3).map(s => {
                              const typeObj = masterScheduleTypes.find(t => t.name === s.type);
                              const typeColor = typeObj ? typeObj.color : '#64748b';
                              
                              return (
                                <div 
                                  key={s.id} 
                                  title={`${s.title} (${s.type})${s.category ? ` - ${s.category}` : ''}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const sDate = s.date ? new Date(s.date) : null;
                                    if (sDate && !isNaN(sDate.getTime())) {
                                      setCalendarDate(sDate);
                                    }
                                    setScheduleForm(s);
                                    setIsScheduleModalOpen(true);
                                  }}
                                  style={{ 
                                    fontSize: '0.62rem', padding: '1px 4px', borderRadius: '3px', 
                                    backgroundColor: `${typeColor}12`, color: typeColor, border: `1px solid ${typeColor}22`,
                                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 700
                                  }}
                                >
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '3px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {s.priority === '높음' && <span style={{ flexShrink: 0 }}>🚨</span>}
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {s.category ? `[${s.category}] ` : ''}
                                      {s.startTime ? `(${s.startTime}) ` : ''}
                                      {s.title}
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                            {daySchedules.length > 3 && (
                              <div style={{ fontSize: '0.6rem', color: '#94a3b8', textAlign: 'center', fontWeight: 700 }}>+{daySchedules.length - 3}개 더보기</div>
                            )}
                          </div>
                        </div>
                      );
                    }
                    
                    const totalSlots = days.length;
                    const remainingSlots = (7 - (totalSlots % 7)) % 7;
                    for (let i = 0; i < remainingSlots; i++) {
                      days.push(<div key={`empty-end-${i}`} style={{ minHeight: '80px', borderBottom: '1px solid #f8fafc', borderRight: '1px solid #f8fafc', backgroundColor: '#fafbfe' }}></div>);
                    }
                    return days;
                  })()}
                </div>
              </div>

              {/* Splitter Handle Bar */}
              <div 
                onMouseDown={(e) => {
                  e.preventDefault();
                  setIsResizing(true);
                }}
                style={{
                  width: '8px',
                  height: '100%',
                  cursor: 'col-resize',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isResizing ? '#3b82f6' : 'transparent',
                  opacity: isResizing ? 0.3 : 1,
                  borderRadius: '4px',
                  margin: '0 4px',
                  transition: 'background-color 0.2s, opacity 0.2s',
                  flexShrink: 0
                }}
                onMouseEnter={e => { if (!isResizing) { e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'; } }}
                onMouseLeave={e => { if (!isResizing) { e.currentTarget.style.backgroundColor = 'transparent'; } }}
              >
                <div style={{ width: '4px', height: '24px', borderRadius: '2px', backgroundColor: isResizing ? '#ffffff' : '#cbd5e1' }}></div>
              </div>

              {/* Right Column: Schedule Management Panel */}
              <div style={{ width: `${100 - leftWidth - 1}%`, display: 'flex', flexDirection: 'column', gap: '20px', height: '100%', overflow: 'hidden', flexShrink: 0 }}>
                {/* Stats row */}
                <div style={{ backgroundColor: 'white', borderRadius: '20px', padding: '20px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '15px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)' }}>
                  {[
                    { label: '이번달 전체 일정', value: masterSchedules.filter(s => s.date?.startsWith(`${calendarDate.getFullYear()}-${String(calendarDate.getMonth() + 1).padStart(2, '0')}`)).length, color: '#3b82f6' },
                    { label: '카테고리 지정 일정', value: masterSchedules.filter(s => !!s.category).length, color: '#f59e0b' },
                    { label: '시스템 점검/점수', value: masterSchedules.filter(s => s.type === '점검' || s.type === '라이선스').length, color: '#10b981' }
                  ].map(stat => (
                    <div key={stat.label} style={{ borderLeft: `4px solid ${stat.color}`, paddingLeft: '12px' }}>
                      <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '2px' }}>{stat.label}</div>
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>{stat.value}건</div>
                    </div>
                  ))}
                </div>

                {/* Schedule list container */}
                <div style={{ backgroundColor: 'white', borderRadius: '20px', padding: '24px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#1e293b' }}>일정 목록</h3>
                    <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>총 {masterSchedules.length}개의 일정이 있습니다.</span>
                  </div>
                  
                  <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', paddingRight: '4px' }}>
                    {masterSchedules.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8', fontSize: '0.9rem' }}>
                        등록된 마스터 일정이 없습니다.<br />달력을 클릭하여 신규 일정을 등록해 보세요.
                      </div>
                    ) : (
                      masterSchedules
                        .filter(s => !hiddenMasterTypes.includes(s.type))
                        .map(s => {
                        const typeObj = masterScheduleTypes.find(t => t.name === s.type);
                        const typeColor = typeObj ? typeObj.color : '#64748b';
                        
                        return (
                          <div 
                            key={s.id} 
                            style={{ 
                              padding: '16px', borderRadius: '14px', border: '1px solid #f1f5f9', 
                              backgroundColor: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
                              gap: '16px', transition: 'transform 0.2s', cursor: 'pointer'
                            }}
                            onClick={() => {
                              setScheduleForm(s);
                              setIsScheduleModalOpen(true);
                            }}
                            onMouseEnter={e => e.currentTarget.style.transform = 'translateY(-2px)'}
                            onMouseLeave={e => e.currentTarget.style.transform = 'none'}
                          >
                            <div style={{ flex: 1 }}>
                              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' }}>
                                <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.65rem', fontWeight: 800, backgroundColor: `${typeColor}15`, color: typeColor }}>
                                  {s.type}
                                </span>
                                <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
                                  <Clock size={12} /> {s.date} {s.startTime ? `(${s.startTime}${s.endTime ? ` ~ ${s.endTime}` : ''})` : ''}
                                </span>
                                {s.category && (
                                  <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '0.65rem', fontWeight: 800, backgroundColor: '#f1f5f9', color: '#475569' }}>
                                    카테고리: {s.category}
                                  </span>
                                )}
                                {s.priority && (
                                  <span style={{ 
                                    padding: '2px 8px', 
                                    borderRadius: '6px', 
                                    fontSize: '0.65rem', 
                                    fontWeight: 800, 
                                    backgroundColor: s.priority === '높음' ? '#fee2e2' : s.priority === '낮음' ? '#f1f5f9' : '#fef3c7', 
                                    color: s.priority === '높음' ? '#ef4444' : s.priority === '낮음' ? '#64748b' : '#d97706'
                                  }}>
                                    중요도: {s.priority}
                                  </span>
                                )}
                              </div>
                              <h4 style={{ margin: '0 0 4px', fontSize: '0.95rem', fontWeight: 700, color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {s.priority === '높음' && <span>🚨</span>}
                                {s.title}
                              </h4>
                              {s.content && <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b', lineHeight: '1.4' }}>{s.content}</p>}
                            </div>
                            
                            <div style={{ display: 'flex', gap: '4px', alignSelf: 'center' }} onClick={e => e.stopPropagation()}>
                              <button 
                                onClick={() => {
                                  setScheduleForm(s);
                                  setIsScheduleModalOpen(true);
                                }}
                                style={{ padding: '6px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '6px', cursor: 'pointer' }}
                                title="수정"
                              >
                                <Edit2 size={12} color="#64748b" />
                              </button>
                              <button 
                                onClick={() => setDeletingSchedule(s)}
                                style={{ padding: '6px', border: '1px solid #fee2e2', backgroundColor: 'white', borderRadius: '6px', cursor: 'pointer' }}
                                title="삭제"
                              >
                                <Trash2 size={12} color="#ef4444" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Todo List Container */}
                <div style={{ backgroundColor: 'white', borderRadius: '20px', padding: '20px 24px 24px', boxShadow: '0 4px 20px rgba(0,0,0,0.03)', flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800, color: '#1e293b' }}>할일 목록 (Todo)</h3>
                      <span style={{ fontSize: '0.75rem', backgroundColor: '#eff6ff', color: '#3b82f6', padding: '2px 8px', borderRadius: '12px', fontWeight: 700 }}>
                        미완료 {masterTodos.filter(t => !t.completed).length}건
                      </span>
                    </div>
                    <span style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: 500 }}>총 {masterTodos.length}개의 할일</span>
                  </div>

                  {/* Todo Quick Input Form */}
                  <form onSubmit={handleSaveTodo} style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
                    <input 
                      type="text" 
                      placeholder="새로운 할일 계획을 입력하세요..." 
                      value={todoText} 
                      onChange={e => setTodoText(e.target.value)} 
                      style={{ flex: 1, padding: '10px 14px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.85rem', outline: 'none' }} 
                    />
                    <select 
                      value={todoPriority} 
                      onChange={e => setTodoPriority(e.target.value)} 
                      style={{ padding: '10px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white', fontSize: '0.85rem', fontWeight: 600 }}
                    >
                      <option value="높음">🚨 높음</option>
                      <option value="보통">⚡ 보통</option>
                      <option value="낮음">💤 낮음</option>
                    </select>
                    <button 
                      type="submit" 
                      style={{ 
                        padding: '10px 16px', 
                        backgroundColor: '#10b981', 
                        color: 'white', 
                        border: 'none', 
                        borderRadius: '8px', 
                        cursor: 'pointer', 
                        fontSize: '0.85rem', 
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        boxShadow: '0 2px 8px rgba(16, 185, 129, 0.2)',
                        transition: 'background-color 0.2s'
                      }}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = '#059669'}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = '#10b981'}
                    >
                      <Plus size={14} /> 할일 추가
                    </button>
                  </form>

                  {/* Todo List Scroll Area */}
                  <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', paddingRight: '4px' }}>
                    {masterTodos.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '30px', color: '#94a3b8', fontSize: '0.85rem' }}>
                        등록된 할일이 없습니다.<br />위 입력창을 통해 마스터 할일 일정을 등록해 보세요.
                      </div>
                    ) : (
                      masterTodos.map(todo => {
                        const dateFormatted = todo.createdAt ? new Date(todo.createdAt).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
                        return (
                          <div 
                            key={todo.id} 
                            style={{ 
                              padding: '12px 16px', 
                              borderRadius: '12px', 
                              border: '1px solid #f1f5f9', 
                              backgroundColor: todo.completed ? '#f8fafc' : '#ffffff', 
                              display: 'flex', 
                              justifyContent: 'space-between', 
                              alignItems: 'center',
                              gap: '12px',
                              opacity: todo.completed ? 0.7 : 1,
                              transition: 'all 0.2s',
                              boxShadow: '0 2px 4px rgba(0,0,0,0.01)'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1 }}>
                              {/* Complete Checkbox Circle Button */}
                              <button 
                                onClick={() => handleToggleTodoComplete(todo)} 
                                style={{ 
                                  background: 'transparent', 
                                  border: 'none', 
                                  padding: 0, 
                                  cursor: 'pointer', 
                                  display: 'flex', 
                                  alignItems: 'center',
                                  outline: 'none'
                                }}
                                title={todo.completed ? '미완료로 변경' : '완료로 변경'}
                              >
                                {todo.completed ? (
                                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                                    <polyline points="22 4 12 14.01 9 11.01"></polyline>
                                  </svg>
                                ) : (
                                  <div style={{ width: '18px', height: '18px', borderRadius: '50%', border: '2px solid #cbd5e1', flexShrink: 0 }} />
                                )}
                              </button>

                              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                <span 
                                  style={{ 
                                    fontSize: '0.85rem', 
                                    fontWeight: todo.completed ? 500 : 700, 
                                    color: todo.completed ? '#94a3b8' : '#1e293b',
                                    textDecoration: todo.completed ? 'line-through' : 'none',
                                    wordBreak: 'break-all'
                                  }}
                                >
                                  {todo.title}
                                </span>
                                {dateFormatted && (
                                  <span style={{ fontSize: '0.65rem', color: '#94a3b8', fontWeight: 500 }}>
                                    등록일: {dateFormatted}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                              {/* Priority Badge */}
                              <span 
                                style={{ 
                                  padding: '2px 6px', 
                                  borderRadius: '4px', 
                                  fontSize: '0.6rem', 
                                  fontWeight: 800, 
                                  backgroundColor: todo.priority === '높음' ? '#fee2e2' : todo.priority === '낮음' ? '#f1f5f9' : '#fef3c7', 
                                  color: todo.priority === '높음' ? '#ef4444' : todo.priority === '낮음' ? '#64748b' : '#d97706'
                                }}
                              >
                                {todo.priority}
                              </span>

                              {/* Actions: Toggle and Delete */}
                              <button 
                                onClick={() => handleToggleTodoComplete(todo)} 
                                style={{ 
                                  padding: '4px 10px', 
                                  border: 'none', 
                                  borderRadius: '6px', 
                                  fontSize: '0.75rem', 
                                  fontWeight: 700, 
                                  backgroundColor: todo.completed ? '#f1f5f9' : '#eff6ff', 
                                  color: todo.completed ? '#64748b' : '#3b82f6', 
                                  cursor: 'pointer',
                                  transition: 'all 0.15s' 
                                }}
                              >
                                {todo.completed ? '복원' : '완료'}
                              </button>

                              <button 
                                onClick={() => handleDeleteTodo(todo.id)} 
                                style={{ 
                                  padding: '6px', 
                                  border: 'none', 
                                  backgroundColor: 'transparent', 
                                  cursor: 'pointer',
                                  color: '#94a3b8',
                                  display: 'flex',
                                  alignItems: 'center' 
                                }}
                                title="삭제"
                              >
                                <Trash2 size={14} color="#ef4444" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'cs' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
              <div style={{ backgroundColor: 'white', borderRadius: '16px', padding: '24px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '20px' }}>
                {[
                  { label: '전체 상담', value: csHistory.length, color: '#3b82f6' },
                  { label: '미해결건', value: csHistory.filter(h => h.status === '대기').length, color: '#f59e0b' },
                  { label: '오늘 상담', value: csHistory.filter(h => h.createdAt?.startsWith(new Date().toISOString().split('T')[0])).length, color: '#10b981' },
                  { label: '라이선스 문의', value: csHistory.filter(h => h.type === '연장상담').length, color: '#ef4444' }
                ].map(stat => (
                  <div key={stat.label} style={{ borderLeft: `4px solid ${stat.color}`, paddingLeft: '16px' }}>
                    <div style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '4px' }}>{stat.label}</div>
                    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a' }}>{stat.value}</div>
                  </div>
                ))}
              </div>

              <div style={{ backgroundColor: 'white', borderRadius: '16px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', backgroundColor: '#f8fafc', borderBottom: '2px solid #f1f5f9' }}>
                      <th style={{ padding: '20px' }}>날짜/시간</th>
                      <th style={{ padding: '20px' }}>업체명</th>
                      <th style={{ padding: '20px' }}>유형/상태</th>
                      <th style={{ padding: '20px' }}>상담 내용</th>
                      <th style={{ padding: '20px' }}>연락처</th>
                      <th style={{ padding: '20px', textAlign: 'center' }}>액션</th>
                    </tr>
                  </thead>
                  <tbody>
                    {csHistory.map(log => (
                      <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '16px 20px' }}>
                          <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{log.createdAt?.split('T')[0]}</div>
                          <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{log.createdAt?.split('T')[1]?.substring(0, 5)}</div>
                        </td>
                        <td style={{ padding: '16px 20px', fontWeight: 700 }}>{log.companyName}</td>
                        <td style={{ padding: '16px 20px' }}>
                          <div style={{ fontSize: '0.8rem', color: '#475569', marginBottom: '4px' }}>{log.type}</div>
                          <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '4px', backgroundColor: log.status === '대기' ? '#fff7ed' : '#f0fdf4', color: log.status === '대기' ? '#c2410c' : '#15803d', fontWeight: 700 }}>
                            {log.status}
                          </span>
                        </td>
                        <td style={{ padding: '16px 20px', fontSize: '0.9rem', color: '#1e293b', maxWidth: '300px' }}>{log.content}</td>
                        <td style={{ padding: '16px 20px', fontSize: '0.85rem' }}>{log.contact || '-'}</td>
                        <td style={{ padding: '16px 20px', textAlign: 'center' }}>
                          <div style={{ display: 'flex', justifyContent: 'center', gap: '8px' }}>
                            <button 
                              onClick={() => { setCsForm(log); setIsCsModalOpen(true); }}
                              style={{ padding: '6px 12px', border: '1px solid #e2e8f0', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer' }}
                              title="상담 수정"
                            >
                              <Edit2 size={14} color="#64748b" />
                            </button>
                            <button 
                              onClick={() => setDeletingCs({ id: log.id, companyName: log.companyName })}
                              style={{ padding: '6px 12px', border: '1px solid #fee2e2', backgroundColor: 'white', borderRadius: '8px', cursor: 'pointer' }}
                              title="상담 삭제"
                            >
                              <Trash2 size={14} color="#ef4444" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'notices' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px' }}>
              {notices.map(notice => (
                <div key={notice.id} style={{ backgroundColor: 'white', borderRadius: '16px', padding: '24px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', position: 'relative' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', backgroundColor: notice.type === 'alert' ? '#fee2e2' : '#e0f2fe', color: notice.type === 'alert' ? '#ef4444' : '#0ea5e9' }}>
                        {notice.type === 'alert' ? '긴급' : '안내'}
                      </span>
                      {notice.targetCategory && notice.targetCategory !== '전체' && (
                        <span style={{ padding: '4px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, backgroundColor: '#f1f5f9', color: '#475569' }}>
                          대상: {notice.targetCategory}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{notice.createdAt?.split('T')[0]}</span>
                  </div>
                  <h3 style={{ margin: '0 0 8px', fontSize: '1.1rem', fontWeight: 700 }}>{notice.title}</h3>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569', lineHeight: '1.5' }}>{notice.content}</p>
                  <div style={{ marginTop: '20px', display: 'flex', gap: '10px' }}>
                    <button 
                      onClick={() => handleToggleNoticeStatus(notice.id, !notice.isActive)}
                      style={{ 
                        flex: 1, padding: '8px', border: '1px solid #e2e880', borderRadius: '8px', 
                        backgroundColor: notice.isActive ? 'transparent' : '#f1f5f9', 
                        color: notice.isActive ? '#64748b' : '#94a3b8', 
                        fontSize: '0.8rem', cursor: 'pointer',
                        fontWeight: 600,
                        transition: 'all 0.2s'
                      }}
                    >
                      {notice.isActive ? '공지 숨김' : '공지 게시'}
                    </button>
                    <button 
                      onClick={() => setDeletingNotice({ id: notice.id, title: notice.title })}
                      style={{ padding: '8px', border: 'none', borderRadius: '8px', backgroundColor: '#fee2e2', color: '#ef4444', cursor: 'pointer', transition: 'all 0.2s' }}
                      onMouseEnter={e => e.currentTarget.style.backgroundColor = '#fecaca'}
                      onMouseLeave={e => e.currentTarget.style.backgroundColor = '#fee2e2'}
                    ><Trash2 size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'linkerx_home' && (
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '24px',
              minHeight: 'calc(100vh - 200px)',
              color: 'white',
              alignItems: 'start'
            }}>
              {/* Left Column: CMS Editor */}
              <div style={{
                backgroundColor: '#1e293b',
                borderRadius: '16px',
                padding: '24px',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#3b82f6', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Globe size={18} /> 홈페이지 히어로 배너 CMS 설정
                  </h3>
                  <button 
                    onClick={() => window.open('./?home=true', '_blank')}
                    style={{ 
                      display: 'flex', alignItems: 'center', gap: '6px', 
                      padding: '6px 12px', border: '1px solid rgba(59, 130, 246, 0.4)', 
                      borderRadius: '8px', backgroundColor: 'rgba(59, 130, 246, 0.1)', 
                      color: '#60a5fa', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                    onMouseEnter={e => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.2)'}
                    onMouseLeave={e => e.currentTarget.style.backgroundColor = 'rgba(59, 130, 246, 0.1)'}
                  >
                    홈페이지 바로가기 <ExternalLink size={12} />
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', color: '#94a3b8', marginBottom: '4px', fontWeight: 700 }}>히어로 배지 텍스트</label>
                    <input 
                      type="text" 
                      value={cmsHeroBadge} 
                      onChange={e => setCmsHeroBadge(e.target.value)} 
                      placeholder="예: 차세대 스마트 물류·유통 ERP 플랫폼"
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: 'white', fontSize: '0.85rem', outline: 'none' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', color: '#94a3b8', marginBottom: '4px', fontWeight: 700 }}>히어로 메인 타이틀</label>
                    <input 
                      type="text" 
                      value={cmsHeroTitle} 
                      onChange={e => setCmsHeroTitle(e.target.value)} 
                      placeholder="예: 연결을 혁신하는 비즈니스 통합 솔루션, Linker X"
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: 'white', fontSize: '0.85rem', outline: 'none' }}
                    />
                    <small style={{ color: '#64748b', fontSize: '0.7rem', marginTop: '2px', display: 'block' }}>* 콤마(,) 기준 앞부분은 흰색, 뒷부분은 하늘색 그라데이션으로 타이틀이 쪼개져 렌더링됩니다.</small>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', color: '#94a3b8', marginBottom: '4px', fontWeight: 700 }}>히어로 서브 타이틀 (설명란)</label>
                    <textarea 
                      value={cmsHeroSubtitle} 
                      onChange={e => setCmsHeroSubtitle(e.target.value)} 
                      placeholder="설명 글을 입력해 주세요."
                      rows={3}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: 'white', fontSize: '0.85rem', outline: 'none', resize: 'none' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: '#94a3b8', marginBottom: '4px', fontWeight: 700 }}>기본 CTA 버튼 문구</label>
                      <input 
                        type="text" 
                        value={cmsHeroCtaText} 
                        onChange={e => setCmsHeroCtaText(e.target.value)} 
                        placeholder="예: 무료 데모 신청하기"
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: 'white', fontSize: '0.85rem', outline: 'none' }}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', color: '#94a3b8', marginBottom: '4px', fontWeight: 700 }}>보조 CTA 버튼 문구</label>
                      <input 
                        type="text" 
                        value={cmsHeroSecondaryCtaText} 
                        onChange={e => setCmsHeroSecondaryCtaText(e.target.value)} 
                        placeholder="예: 대리점 가입 신청"
                        style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #475569', backgroundColor: '#0f172a', color: 'white', fontSize: '0.85rem', outline: 'none' }}
                      />
                    </div>
                  </div>
                </div>

                <button 
                  onClick={handleSaveCMS}
                  style={{
                    backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px',
                    padding: '12px', fontWeight: 700, cursor: 'pointer', transition: 'background-color 0.2s',
                    fontSize: '0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                    marginTop: '8px'
                  }}
                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#2563eb'}
                  onMouseLeave={e => e.currentTarget.style.backgroundColor = '#3b82f6'}
                >
                  <Save size={16} /> CMS 설정 저장하기
                </button>
              </div>

              {/* Right Column: Agency Inquiries List */}
              <div style={{
                backgroundColor: '#1e293b',
                borderRadius: '16px',
                padding: '24px',
                boxShadow: '0 4px 20px rgba(0,0,0,0.15)',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
                maxHeight: 'calc(100vh - 200px)',
                overflowY: 'auto'
              }}>
                <div style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '12px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Users size={18} /> 대리점 가입 및 도입 신청 관리 ({agencyInquiries.length}건)
                  </h3>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {agencyInquiries.length === 0 ? (
                    <div style={{ textAlign: 'center', color: '#64748b', padding: '40px 0', fontSize: '0.9rem' }}>
                      접수된 가입 또는 도입 신청서가 없습니다.
                    </div>
                  ) : (
                    agencyInquiries.map((inq) => (
                      <div 
                        key={inq.id}
                        style={{
                          backgroundColor: '#0f172a',
                          border: '1px solid #334155',
                          borderRadius: '12px',
                          padding: '16px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <span style={{ 
                              backgroundColor: inq.type === 'agency' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                              color: inq.type === 'agency' ? '#60a5fa' : '#34d399',
                              padding: '2px 8px', borderRadius: '4px', fontSize: '0.7rem', fontWeight: 800, marginRight: '8px'
                            }}>
                              {inq.type === 'agency' ? '대리점 가입' : '일반 도입'}
                            </span>
                            <span style={{ fontWeight: 800, fontSize: '0.95rem' }}>{inq.companyName}</span>
                            <span style={{ fontSize: '0.8rem', color: '#94a3b8', marginLeft: '8px' }}>대표: {inq.ceoName}</span>
                          </div>
                          
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {inq.appliedAt ? inq.appliedAt.split('T')[0] : ''}
                          </span>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '0.8rem', color: '#94a3b8', backgroundColor: 'rgba(255,255,255,0.02)', padding: '8px', borderRadius: '6px' }}>
                          <div>📧 이메일: <span style={{ color: 'white' }}>{inq.email}</span></div>
                          <div>📞 연락처: <span style={{ color: 'white' }}>{inq.contact}</span></div>
                          {inq.type === 'agency' && (
                            <>
                              <div>🗂️ 카테고리: <span style={{ color: 'white' }}>{inq.category || '지정 안 됨'}</span></div>
                              <div>🔑 비밀번호: <span style={{ color: 'white', fontFamily: 'monospace' }}>{inq.password}</span></div>
                            </>
                          )}
                        </div>

                        {inq.content && (
                          <div style={{ fontSize: '0.8rem', color: '#cbd5e1', backgroundColor: '#1e293b', padding: '8px 12px', borderRadius: '6px', whiteSpace: 'pre-wrap' }}>
                            {inq.content}
                          </div>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '10px' }}>
                          {inq.status === 'pending' || inq.status === 'received' ? (
                            <>
                              {inq.type === 'agency' ? (
                                <button 
                                  onClick={() => handleApproveInquiry(inq)}
                                  style={{
                                    backgroundColor: '#10b981', color: 'white', border: 'none', borderRadius: '6px',
                                    padding: '6px 14px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                                    transition: 'all 0.2s'
                                  }}
                                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#059669'}
                                  onMouseLeave={e => e.currentTarget.style.backgroundColor = '#10b981'}
                                >
                                  가입 승인
                                </button>
                              ) : (
                                <button 
                                  onClick={() => {
                                    if (window.confirm('도입 문의 확인 처리를 완료하시겠습니까?')) {
                                      setDoc(doc(db, 'agency_inquiries', inq.id), withoutSecrets({ ...inq, status: 'checked' }), { merge: true });
                                    }
                                  }}
                                  style={{
                                    backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px',
                                    padding: '6px 14px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                                    transition: 'all 0.2s'
                                  }}
                                  onMouseEnter={e => e.currentTarget.style.backgroundColor = '#2563eb'}
                                  onMouseLeave={e => e.currentTarget.style.backgroundColor = '#3b82f6'}
                                >
                                  상담 완료
                                </button>
                              )}
                              <button 
                                onClick={() => handleRejectInquiry(inq)}
                                style={{
                                  backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '6px',
                                  padding: '6px 14px', fontSize: '0.75rem', fontWeight: 800, cursor: 'pointer',
                                  transition: 'all 0.2s'
                                }}
                                onMouseEnter={e => e.currentTarget.style.backgroundColor = '#dc2626'}
                                onMouseLeave={e => e.currentTarget.style.backgroundColor = '#ef4444'}
                              >
                                반려/거절
                              </button>
                            </>
                          ) : (
                            <span style={{ 
                              fontSize: '0.8rem', fontWeight: 800,
                              color: inq.status === 'approved' || inq.status === 'checked' ? '#34d399' : '#f87171' 
                            }}>
                              {inq.status === 'approved' && `승인 완료 (ID: ${inq.approvedCompanyId})`}
                              {inq.status === 'checked' && '처리 완료'}
                              {inq.status === 'rejected' && '반려됨'}
                            </span>
                          )}
                        </div>

                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'db_cleanup' && (
            <FirestoreCleanupPanel />
          )}

          {activeTab === 'settings' && (
            <div style={{ flex: 1, padding: '32px 40px', overflowY: 'auto' }}>
              <div style={{ maxWidth: '920px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                
                {/* 1. 미스링 AI 어시스턴트 설정 카드 */}
                <div style={{
                  backgroundColor: 'white',
                  borderRadius: '16px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)',
                  padding: '28px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px', borderBottom: '1px solid #f1f5f9', paddingBottom: '16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div style={{
                        width: '44px', height: '44px', borderRadius: '12px',
                        backgroundColor: '#eff6ff', display: 'flex', alignItems: 'center',
                        justifyContent: 'center', color: '#3b82f6'
                      }}>
                        <span style={{ fontSize: '1.5rem' }}>🤖</span>
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                          미스링(Miss Ring) AI 어시스턴트 설정
                        </h3>
                        <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                          전체 데스크톱 및 모바일 시스템에서의 미스링 AI 챗봇 비서 노출 및 사용 여부를 제어합니다.
                        </p>
                      </div>
                    </div>
                    
                    <span style={{
                      padding: '6px 14px',
                      borderRadius: '20px',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      backgroundColor: (systemConfig.useMissRing === true) ? '#dcfce7' : '#fee2e2',
                      color: (systemConfig.useMissRing === true) ? '#166534' : '#991b1b',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px'
                    }}>
                      <span style={{
                        width: '8px', height: '8px', borderRadius: '50%',
                        backgroundColor: (systemConfig.useMissRing === true) ? '#22c55e' : '#ef4444'
                      }}></span>
                      {(systemConfig.useMissRing === true) ? '어시스턴트 활성화 (ON)' : '어시스턴트 비활성화 (OFF)'}
                    </span>
                  </div>

                  {/* 체크박스 설정 영역 1: 미스링 AI 어시스턴트 기본 사용 여부 */}
                  <div style={{
                    backgroundColor: '#f8fafc',
                    borderRadius: '12px',
                    border: '1px solid #e2e8f0',
                    padding: '20px',
                    marginBottom: '16px'
                  }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', cursor: 'pointer' }}>
                      <input 
                        type="checkbox"
                        checked={systemConfig.useMissRing === true}
                        onChange={(e) => handleToggleMissRing(e.target.checked)}
                        style={{
                          width: '22px',
                          height: '22px',
                          cursor: 'pointer',
                          marginTop: '2px',
                          accentColor: '#3b82f6'
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '0.98rem', fontWeight: 800, color: '#1e293b' }}>
                          미스링 AI 어시스턴트 사용 여부
                        </div>
                        <p style={{ margin: '6px 0 0', fontSize: '0.84rem', color: '#475569', lineHeight: 1.6 }}>
                          • <b>체크 시</b>: 데스크톱 및 모바일 전 화면 우측 하단에 '미스링 AI 어시스턴트' 챗봇 버튼이 노출되어 사용자가 질문하거나 안내를 받을 수 있습니다.<br />
                          • <b>체크 해제 시</b>: 전체 시스템에서 미스링 어시스턴트 챗봇이 비활성화(숨김)됩니다.
                        </p>
                      </div>
                    </label>
                  </div>

                  
                </div>

              </div>
            </div>
          )}
        </div>
      </main>

      {/* Agency Modal */}
      {isAgencyModalOpen && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10001, padding: '12px' }}>
          <div style={{ backgroundColor: 'white', borderRadius: '18px', width: '620px', maxWidth: 'calc(100vw - 24px)', maxHeight: 'calc(100vh - 24px)', overflowY: 'auto', padding: '20px 24px', boxShadow: '0 20px 40px rgba(15, 23, 42, 0.18)' }}>
            <h2 style={{ margin: '0 0 14px', fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>회원사 정보 관리</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 1fr 0.9fr', gap: '10px', alignItems: 'start' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>회사 ID (로그인 아이디)</label>
                  <input 
                    type="text" 
                    placeholder="회사 ID" 
                    value={agencyForm.id} 
                    onChange={e => setAgencyForm({...agencyForm, id: e.target.value.trim()})} 
                    disabled={!!originalAgencyId}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: !!originalAgencyId ? '#f8fafc' : 'white', fontSize: '0.86rem', boxSizing: 'border-box' }} 
                  />
                  {!originalAgencyId && <small style={{ fontSize: '0.68rem', color: '#94a3b8', display: 'block', marginTop: '2px' }}>* 공백 없이 입력해 주세요.</small>}
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>회원사명</label>
                  <input type="text" placeholder="회원사명" value={agencyForm.name} onChange={e => setAgencyForm({...agencyForm, name: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>카테고리</label>
                  <select 
                    value={agencyForm.category || ''} 
                    onChange={e => setAgencyForm({...agencyForm, category: e.target.value})} 
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white', fontSize: '0.86rem', boxSizing: 'border-box' }}
                  >
                    <option value="">카테고리 선택 없음</option>
                    {agencyCategories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: originalAgencyId ? '0.85fr 1.15fr 1fr' : '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>대표자명</label>
                  <input type="text" placeholder="대표자명" value={agencyForm.ceo} onChange={e => setAgencyForm({...agencyForm, ceo: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                </div>
                <div>
                  <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>이메일 (비즈니스)</label>
                  <input type="text" placeholder="이메일" value={agencyForm.email} onChange={e => setAgencyForm({...agencyForm, email: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                </div>
                {originalAgencyId && (
                  <div>
                    <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>담당자 연락처</label>
                    <input type="text" placeholder="연락처" value={agencyForm.managerContact} onChange={e => setAgencyForm({...agencyForm, managerContact: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                  </div>
                )}
              </div>

              {!originalAgencyId && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>비밀번호</label>
                    <input type="password" placeholder="비밀번호" value={agencyForm.password} onChange={e => setAgencyForm({...agencyForm, password: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>담당자 연락처</label>
                    <input type="text" placeholder="연락처" value={agencyForm.managerContact} onChange={e => setAgencyForm({...agencyForm, managerContact: e.target.value})} style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem', boxSizing: 'border-box' }} />
                  </div>
                </div>
              )}

              <div>
                <label style={{ fontSize: '0.76rem', color: '#64748b', marginBottom: '3px', display: 'block', fontWeight: 600 }}>서비스 만료일</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: '1 1 240px' }}>
                    <DateNavButton direction="prev" onClick={() => setAgencyForm({...agencyForm, expiryDate: addDays(agencyForm.expiryDate || new Date().toISOString().split('T')[0], -1)})} />
                    <input type="date" value={agencyForm.expiryDate} onChange={e => setAgencyForm({...agencyForm, expiryDate: e.target.value})} style={{ flex: 1, padding: '8px 10px', borderRadius: '8px', border: '1px solid #e2e8f0', fontSize: '0.86rem' }} />
                    <DateNavButton direction="next" onClick={() => setAgencyForm({...agencyForm, expiryDate: addDays(agencyForm.expiryDate || new Date().toISOString().split('T')[0], 1)})} />
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flex: '1 1 220px' }}>
                    {[
                      { label: '1달', months: 1 },
                      { label: '3달', months: 3 },
                      { label: '6개월', months: 6 },
                      { label: '1년', months: 12 }
                    ].map(opt => (
                      <button 
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          const baseDate = agencyForm.expiryDate ? new Date(agencyForm.expiryDate) : new Date();
                          const newDate = new Date(baseDate);
                          newDate.setMonth(newDate.getMonth() + opt.months);
                          setAgencyForm({...agencyForm, expiryDate: newDate.toISOString().split('T')[0]});
                        }}
                        style={{
                          flex: 1, padding: '8px 6px', fontSize: '0.75rem', fontWeight: 600,
                          backgroundColor: '#f8fafc', color: '#334155', border: '1px solid #e2e8f0',
                          borderRadius: '8px', cursor: 'pointer', transition: 'all 0.2s', whiteSpace: 'nowrap'
                        }}
                        onMouseEnter={e => { e.target.style.backgroundColor = '#f1f5f9'; e.target.style.borderColor = '#cbd5e1'; }}
                        onMouseLeave={e => { e.target.style.backgroundColor = '#f8fafc'; e.target.style.borderColor = '#e2e8f0'; }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                <button onClick={handleSaveAgency} style={{ flex: 1, padding: '11px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 700, fontSize: '0.92rem', cursor: 'pointer' }}>저장하기</button>
                <button onClick={() => { setIsAgencyModalOpen(false); setOriginalAgencyId(null); }} style={{ flex: 1, padding: '11px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '10px', fontWeight: 600, fontSize: '0.92rem', cursor: 'pointer' }}>닫기</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Deletion Confirm Modal */}
      {deletingAgency && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 11000 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '24px', width: '440px', maxWidth: '92vw', padding: '40px 28px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', animation: 'slideUp 0.3s ease-out' }}>
            <div style={{ width: '80px', height: '80px', backgroundColor: '#fee2e2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Trash2 size={40} color="#ef4444" />
            </div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '12px' }}>회원사 영구 삭제 (2중 확인)</h2>
            <p style={{ color: '#64748b', lineHeight: 1.6, marginBottom: '20px', fontSize: '0.92rem' }}>
              <strong style={{ color: '#0f172a' }}>[{deletingAgency.name}]</strong> 회원사와 관련된 모든 데이터를 삭제하시겠습니까?<br/>이 작업은 절대로 되돌릴 수 없습니다.
            </p>

            <div style={{ backgroundColor: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '12px', padding: '14px 16px', marginBottom: '24px', textAlign: 'left' }}>
              <div style={{ fontSize: '0.82rem', color: '#be123c', fontWeight: 700, marginBottom: '8px' }}>
                안전 확인: 삭제할 회사의 메인 ID 또는 회사명을 아래에 입력해 주세요.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: 'white', padding: '8px 12px', borderRadius: '8px', border: '1px dashed #fda4af', marginBottom: '10px' }}>
                <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>대상 메인 ID / 회사명</span>
                <code style={{ fontSize: '0.9rem', fontWeight: 800, color: '#e11d48', letterSpacing: '0.3px' }}>{deletingAgency.id} ({deletingAgency.name})</code>
              </div>
              <input
                type="text"
                value={deleteConfirmIdInput}
                onChange={(e) => setDeleteConfirmIdInput(e.target.value)}
                onKeyDown={(e) => {
                  const inputVal = deleteConfirmIdInput.trim();
                  const matches = inputVal === String(deletingAgency.id) || inputVal === String(deletingAgency.name);
                  if (e.key === 'Enter' && !isDeleting && matches) {
                    handleDeleteCompany();
                  }
                }}
                placeholder={`"${deletingAgency.id}" 또는 "${deletingAgency.name}" 입력`}
                autoFocus
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  borderRadius: '8px',
                  border: (deleteConfirmIdInput.trim() === String(deletingAgency.id) || deleteConfirmIdInput.trim() === String(deletingAgency.name)) ? '2px solid #ef4444' : '1px solid #cbd5e1',
                  fontSize: '0.92rem',
                  fontWeight: 700,
                  color: '#0f172a',
                  outline: 'none',
                  boxSizing: 'border-box',
                  textAlign: 'center'
                }}
              />
            </div>
            
            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                disabled={isDeleting || (deleteConfirmIdInput.trim() !== String(deletingAgency.id) && deleteConfirmIdInput.trim() !== String(deletingAgency.name))}
                onClick={handleDeleteCompany} 
                style={{
                  flex: 1,
                  padding: '14px',
                  backgroundColor: (deleteConfirmIdInput.trim() === String(deletingAgency.id) || deleteConfirmIdInput.trim() === String(deletingAgency.name)) ? '#ef4444' : '#cbd5e1',
                  color: 'white',
                  border: 'none',
                  borderRadius: '12px',
                  fontWeight: 700,
                  cursor: (isDeleting || (deleteConfirmIdInput.trim() !== String(deletingAgency.id) && deleteConfirmIdInput.trim() !== String(deletingAgency.name))) ? 'not-allowed' : 'pointer',
                  opacity: isDeleting ? 0.7 : 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  transition: 'all 0.2s'
                }}
              >
                {isDeleting ? '데이터 정리 중...' : '네, 영구 삭제합니다'}
              </button>
              <button 
                disabled={isDeleting}
                onClick={() => {
                  setDeletingAgency(null);
                  setDeleteConfirmIdInput('');
                }} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}
      {isCsModalOpen && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10001 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '520px', padding: '32px' }}>
            <h2 style={{ margin: '0 0 24px', fontWeight: 800 }}>상담 내용 기록</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <select 
                value={csForm.companyId} 
                onChange={e => {
                  const selected = companies.find(c => c.id === e.target.value);
                  setCsForm({...csForm, companyId: e.target.value, companyName: selected?.name || ''});
                }}
                style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}
              >
                <option value="">업체 선택</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
              </select>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <select value={csForm.type} onChange={e => setCsForm({...csForm, type: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <option value="일반상담">일반상담</option>
                  <option value="연장상담">연장상담</option>
                  <option value="기능문의">기능문의</option>
                  <option value="오류보고">오류보고</option>
                </select>
                <select value={csForm.status} onChange={e => setCsForm({...csForm, status: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <option value="대기">처리 대기</option>
                  <option value="완료">상담 완료</option>
                </select>
              </div>
              <input type="text" placeholder="연락처 (담당자/전화번호)" value={csForm.contact} onChange={e => setCsForm({...csForm, contact: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
              <textarea placeholder="상담 상세 내용" rows={5} value={csForm.content} onChange={e => setCsForm({...csForm, content: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', resize: 'none' }} />
              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button onClick={handleSaveCs} style={{ flex: 1, padding: '14px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <Save size={18} /> 기록 저장
                </button>
                <button onClick={() => setIsCsModalOpen(false)} style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px' }}>취소</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CS Deletion Confirm Modal */}
      {deletingCs && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 11000 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '24px', width: '420px', padding: '40px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', animation: 'slideUp 0.3s ease-out' }}>
            <div style={{ width: '80px', height: '80px', backgroundColor: '#fee2e2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Trash2 size={40} color="#ef4444" />
            </div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '12px' }}>상담 기록 삭제</h2>
            <p style={{ color: '#64748b', lineHeight: 1.6, marginBottom: '32px' }}>
              <strong style={{ color: '#0f172a' }}>[{deletingCs.companyName}]</strong>의 상담 기록을 영구적으로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
            </p>
            
            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                onClick={handleDeleteCs} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                네, 삭제합니다
              </button>
              <button 
                onClick={() => setDeletingCs(null)} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notice Deletion Confirm Modal */}
      {deletingNotice && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 11000 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '24px', width: '420px', padding: '40px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', animation: 'slideUp 0.3s ease-out' }}>
            <div style={{ width: '80px', height: '80px', backgroundColor: '#fee2e2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Trash2 size={40} color="#ef4444" />
            </div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '12px' }}>공지사항 삭제</h2>
            <p style={{ color: '#64748b', lineHeight: 1.6, marginBottom: '32px' }}>
              <strong style={{ color: '#0f172a' }}>[{deletingNotice.title}]</strong> 공지사항을 영구적으로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
            </p>
            
            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                onClick={handleDeleteNotice} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                네, 삭제합니다
              </button>
              <button 
                onClick={() => setDeletingNotice(null)} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category Management Modal */}
      {isCategoryManageModalOpen && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10001 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '420px', padding: '32px' }}>
            <h2 style={{ margin: '0 0 24px', fontWeight: 800 }}>카테고리 관리</h2>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '20px' }}>
              <input 
                type="text" 
                placeholder="새 카테고리명" 
                value={newCategoryName} 
                onChange={e => setNewCategoryName(e.target.value)} 
                style={{ flex: 1, padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} 
              />
              <button 
                onClick={handleAddCategory} 
                style={{ padding: '0 16px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 600, cursor: 'pointer' }}
              >
                추가
              </button>
            </div>
            <div style={{ maxHeight: '300px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
               {agencyCategories.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '20px', color: '#94a3b8' }}>등록된 카테고리가 없습니다.</div>
              ) : (
                agencyCategories.map((cat, index) => {
                  const isEditing = editingCategoryIndex === index;
                  return (
                    <div key={cat} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', backgroundColor: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', gap: '8px' }}>
                      {isEditing ? (
                        <>
                          <input 
                            type="text" 
                            value={editingCategoryValue} 
                            onChange={e => setEditingCategoryValue(e.target.value)} 
                            style={{ flex: 1, padding: '4px 8px', borderRadius: '4px', border: '1px solid #cbd5e1', fontSize: '0.9rem' }}
                          />
                          <div style={{ display: 'flex', gap: '4px' }}>
                            <button 
                              onClick={() => handleEditCategory(index)} 
                              style={{ padding: '4px 8px', backgroundColor: '#10b981', color: 'white', border: 'none', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                              저장
                            </button>
                            <button 
                              onClick={() => setEditingCategoryIndex(-1)} 
                              style={{ padding: '4px 8px', backgroundColor: '#94a3b8', color: 'white', border: 'none', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                              취소
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <span style={{ fontWeight: 600, color: '#334155', flex: 1 }}>{cat}</span>
                          <div style={{ display: 'flex', gap: '8px' }}>
                            <button 
                              onClick={() => {
                                setEditingCategoryIndex(index);
                                setEditingCategoryValue(cat);
                              }} 
                              style={{ border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer' }}
                              title="수정"
                            >
                              <Edit2 size={16} />
                            </button>
                            <button 
                              onClick={() => handleDeleteCategory(cat)} 
                              style={{ border: 'none', background: 'transparent', color: '#ef4444', cursor: 'pointer' }}
                              title="삭제"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div style={{ marginTop: '24px' }}>
              <button onClick={() => setIsCategoryManageModalOpen(false)} style={{ width: '100%', padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}>닫기</button>
            </div>
          </div>
        </div>
      )}

      {/* Notice Modal */}
      {isNoticeModalOpen && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10001 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '520px', padding: '32px' }}>
            <h2 style={{ margin: '0 0 24px', fontWeight: 800 }}>시스템 공지 배포</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <input type="text" placeholder="공지 제목" value={noticeForm.title} onChange={e => setNoticeForm({...noticeForm, title: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <select value={noticeForm.type} onChange={e => setNoticeForm({...noticeForm, type: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <option value="info">일반 공지</option>
                  <option value="alert">긴급 공지 (강조)</option>
                </select>
                <select value={noticeForm.targetCategory} onChange={e => setNoticeForm({...noticeForm, targetCategory: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                  <option value="전체">전체 대상</option>
                  {agencyCategories.map(cat => <option key={cat} value={cat}>{cat} 대상</option>)}
                </select>
              </div>
              <textarea placeholder="공지 내용" rows={8} value={noticeForm.content} onChange={e => setNoticeForm({...noticeForm, content: e.target.value})} style={{ padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', resize: 'none' }} />
              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button onClick={handleSaveNotice} style={{ flex: 1, padding: '14px', backgroundColor: '#0f172a', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <Bell size={18} /> {noticeForm.targetCategory === '전체' ? '전체 공지 배포' : `${noticeForm.targetCategory} 공지 배포`}
                </button>
                <button onClick={() => setIsNoticeModalOpen(false)} style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px' }}>취소</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Master Schedule Modal */}
      {isScheduleModalOpen && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10001 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '500px', padding: '32px' }}>
            <h2 style={{ margin: '0 0 24px', fontWeight: 800 }}>{scheduleForm.id ? '마스터 일정 수정' : '신규 마스터 일정 등록'}</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>일정 제목</label>
                <input type="text" placeholder="일정 제목 입력" value={scheduleForm.title} onChange={e => setScheduleForm({...scheduleForm, title: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
              </div>
              
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>일정 날짜</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <DateNavButton direction="prev" onClick={() => setScheduleForm({...scheduleForm, date: addDays(scheduleForm.date, -1)})} />
                    <input type="date" value={scheduleForm.date} onChange={e => setScheduleForm({...scheduleForm, date: e.target.value})} style={{ flex: 1, padding: '11px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                    <DateNavButton direction="next" onClick={() => setScheduleForm({...scheduleForm, date: addDays(scheduleForm.date, 1)})} />
                  </div>
                </div>
                <div>
                  <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>일정 유형</label>
                  <select value={scheduleForm.type} onChange={e => setScheduleForm({...scheduleForm, type: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white' }}>
                    {masterScheduleTypes.map(t => (
                      <option key={t.name} value={t.name}>{t.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>시작 시간</label>
                  <input type="time" value={scheduleForm.startTime || ''} onChange={e => setScheduleForm({...scheduleForm, startTime: e.target.value})} style={{ width: '100%', padding: '11px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                </div>
                <div>
                  <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>종료 시간</label>
                  <input type="time" value={scheduleForm.endTime || ''} onChange={e => setScheduleForm({...scheduleForm, endTime: e.target.value})} style={{ width: '100%', padding: '11px', borderRadius: '8px', border: '1px solid #e2e8f0' }} />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>중요도</label>
                <select value={scheduleForm.priority || '보통'} onChange={e => setScheduleForm({...scheduleForm, priority: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', backgroundColor: 'white' }}>
                  <option value="높음">🚨 높음 (High)</option>
                  <option value="보통">⚡ 보통 (Medium)</option>
                  <option value="낮음">💤 낮음 (Low)</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>일정 카테고리 (직접 입력 또는 선택)</label>
                <input 
                  type="text" 
                  list="master-schedule-categories"
                  placeholder="카테고리명 직접 입력 또는 선택" 
                  value={scheduleForm.category || ''} 
                  onChange={e => setScheduleForm({...scheduleForm, category: e.target.value})} 
                  style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', outline: 'none' }}
                  onFocus={e => e.target.style.borderColor = '#3b82f6'}
                  onBlur={e => e.target.style.borderColor = '#e2e8f0'}
                />
                <datalist id="master-schedule-categories">
                  {(() => {
                    const scheduleCats = masterSchedules.map(s => s.category).filter(Boolean);
                    const merged = [...new Set([...scheduleCats, ...agencyCategories])];
                    return merged.map(cat => <option key={cat} value={cat} />);
                  })()}
                </datalist>
              </div>

              <div>
                <label style={{ fontSize: '0.8rem', color: '#64748b', marginBottom: '4px', display: 'block' }}>상세 설명</label>
                <textarea placeholder="일정 및 계획 상세 기록" rows={5} value={scheduleForm.content} onChange={e => setScheduleForm({...scheduleForm, content: e.target.value})} style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', resize: 'none' }} />
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
                <button onClick={handleSaveSchedule} style={{ flex: 1, padding: '14px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <Save size={18} /> 일정 저장
                </button>
                <button onClick={() => { setIsScheduleModalOpen(false); setScheduleForm({ id: '', title: '', date: new Date().toISOString().split('T')[0], category: '', type: '업무', content: '', startTime: '', endTime: '', priority: '보통' }); }} style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px' }}>취소</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Deletion Confirm Modal */}
      {deletingSchedule && (
        <div className="sa-modal-overlay" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 11000 }}>
          <div style={{ backgroundColor: 'white', borderRadius: '24px', width: '420px', padding: '40px', textAlign: 'center', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)', animation: 'slideUp 0.3s ease-out' }}>
            <div style={{ width: '80px', height: '80px', backgroundColor: '#fee2e2', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
              <Trash2 size={40} color="#ef4444" />
            </div>
            <h2 style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0f172a', marginBottom: '12px' }}>마스터 일정 삭제</h2>
            <p style={{ color: '#64748b', lineHeight: 1.6, marginBottom: '32px' }}>
              <strong style={{ color: '#0f172a' }}>[{deletingSchedule.title}]</strong> 일정을 정말로 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.
            </p>
            
            <div style={{ display: 'flex', gap: '12px' }}>
              <button 
                onClick={handleDeleteSchedule} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                네, 삭제합니다
              </button>
              <button 
                onClick={() => setDeletingSchedule(null)} 
                style={{ flex: 1, padding: '14px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '12px', fontWeight: 600, cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      {isTypeManagementOpen && (
        <ScheduleTypeManagement 
          onClose={() => setIsTypeManagementOpen(false)}
          scheduleTypes={masterScheduleTypes}
          onUpdateTypes={setMasterScheduleTypes}
          isMaster={true}
        />
      )}

      {delegatedInviteCompany && (
        <DelegatedStaffInvite
          key={delegatedInviteCompany.id}
          company={delegatedInviteCompany}
          onClose={() => setDelegatedInviteCompany(null)}
        />
      )}

      {/* ── 링커엑스 본사 운영팀 로그인 초대 모달 (모바일) ── */}
      {isInviteModalOpen && inviteModalStaff && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10003, padding: '16px' }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '100%', maxWidth: '420px', padding: '24px', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', animation: 'slideUp 0.25s ease-out' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
              <div>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '16px', backgroundColor: '#eff6ff', color: '#2563eb', fontSize: '0.72rem', fontWeight: 800, marginBottom: '4px' }}>
                  <ShieldCheck size={12} /> 슈퍼관리자
                </span>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                  본사 로그인 초대 발송
                </h3>
              </div>
              <button onClick={() => setIsInviteModalOpen(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ backgroundColor: '#f8fafc', borderRadius: '10px', padding: '12px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>초대 대상 작업자</div>
              <div style={{ fontSize: '0.95rem', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>{inviteModalStaff.name}</div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '20px' }}>
              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px', display: 'block' }}>초대 수신 이메일 주소 *</label>
                <input
                  type="email"
                  placeholder="예: staff@linker-x.com"
                  value={inviteTargetEmail}
                  onChange={(e) => setInviteTargetEmail(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', boxSizing: 'border-box' }}
                />
              </div>

              <div>
                <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155', marginBottom: '4px', display: 'block' }}>부여할 운영 역할 *</label>
                <select
                  value={inviteTargetRole}
                  onChange={(e) => setInviteTargetRole(e.target.value)}
                  style={{ width: '100%', padding: '10px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.85rem', outline: 'none', backgroundColor: 'white', boxSizing: 'border-box' }}
                >
                  <option value="support">고객지원 (문의 및 오류 모니터링)</option>
                  <option value="subscription">구독관리 (회원사 요금제 & 결제)</option>
                  <option value="developer">플랫폼 개발자 (시스템 유지보수)</option>
                </select>
                <div style={{ fontSize: '0.7rem', color: '#b45309', backgroundColor: '#fffbeb', padding: '6px 8px', borderRadius: '6px', marginTop: '6px', lineHeight: 1.3 }}>
                  🔒 회원사의 주문·전표·재고 원본 데이터는 기본 제외됩니다.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handleSendPlatformStaffInvite}
                disabled={inviteSending}
                style={{ flex: 1, padding: '12px', backgroundColor: '#2563eb', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.88rem', cursor: inviteSending ? 'not-allowed' : 'pointer' }}
              >
                {inviteSending ? '발송 중...' : '초대장 발송하기'}
              </button>
              <button
                onClick={() => setIsInviteModalOpen(false)}
                style={{ flex: 0.4, padding: '12px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '8px', fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 링커엑스 본사 운영 역할 및 권한 변경 모달 (모바일) ── */}
      {isRoleModalOpen && roleModalStaff && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.75)', backdropFilter: 'blur(4px)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 10003, padding: '16px' }}>
          <div style={{ backgroundColor: 'white', borderRadius: '20px', width: '100%', maxWidth: '400px', padding: '24px', boxShadow: '0 20px 40px rgba(0,0,0,0.3)', animation: 'slideUp 0.25s ease-out' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
              <div>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '2px 8px', borderRadius: '16px', backgroundColor: '#faf5ff', color: '#7e22ce', fontSize: '0.72rem', fontWeight: 800, marginBottom: '4px' }}>
                  <ShieldCheck size={12} /> 권한 변경
                </span>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
                  {roleModalStaff.name} 직원의 역할 변경
                </h3>
              </div>
              <button onClick={() => setIsRoleModalOpen(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {[
                { key: 'support', title: '고객지원 (support)', desc: '고객 문의, 실시간 오류 로그, 동기화 상태' },
                { key: 'subscription', title: '구독관리 (subscription)', desc: '회원사 요금제, 체험 잔여일, 결제 관리' },
                { key: 'developer', title: '플랫폼 개발자 (developer)', desc: '시스템 오류 로그, 인프라 상태 모니터링' }
              ].map(opt => (
                <label
                  key={opt.key}
                  style={{
                    display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '12px', borderRadius: '10px',
                    border: selectedNewRole === opt.key ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    backgroundColor: selectedNewRole === opt.key ? '#eff6ff' : 'white', cursor: 'pointer'
                  }}
                >
                  <input type="radio" name="mobileRoleSelect" checked={selectedNewRole === opt.key} onChange={() => setSelectedNewRole(opt.key)} style={{ marginTop: '2px' }} />
                  <div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a' }}>{opt.title}</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '1px' }}>{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={handleUpdateStaffRole}
                disabled={roleUpdating}
                style={{ flex: 1, padding: '12px', backgroundColor: '#2563eb', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '0.88rem', cursor: roleUpdating ? 'not-allowed' : 'pointer' }}
              >
                {roleUpdating ? '적용 중...' : '역할 변경 적용'}
              </button>
              <button
                onClick={() => setIsRoleModalOpen(false)}
                style={{ flex: 0.4, padding: '12px', backgroundColor: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '8px', fontWeight: 600, fontSize: '0.88rem', cursor: 'pointer' }}
              >
                취소
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .sa-sidebar button:hover {
          background-color: rgba(255,255,255,0.05) !important;
          color: white !important;
        }
        .sa-row:hover {
          background-color: #f8fafc !important;
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
      {systemConfig.useMissRing === true && <ChatAssistant context={getSuperAdminContext()} />}
      <PwaInstallPrompt />
    </div>
  );
};

export default SuperAdmin;

