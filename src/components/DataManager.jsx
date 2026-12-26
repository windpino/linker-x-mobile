import React, { useState, useRef, useEffect, useMemo } from 'react';
import { 
  Save, Upload, Trash2, Download, FileJson, 
  AlertTriangle, Lock, Eye, EyeOff, Calendar, Cloud, 
  CloudUpload, RefreshCw, CheckCircle, Clock, Database, 
  Search, ShieldAlert, Sparkles, FolderUp, Check,
  Activity, BarChart3, CheckCircle2, ArrowRight
} from 'lucide-react';
import WindowModal from './WindowModal';
import HelpTooltip from './common/HelpTooltip';
import { callAuth } from '../auth/client';
import { removeIdbBundle } from '../utils/idbBundleCache';
import { 
  saveServerBackup, 
  fetchServerBackups, 
  loadServerBackupData, 
  deleteServerBackup, 
  getBackupSettings, 
  saveBackupSettings, 
  formatBytes,
  extractRecordCounts 
} from '../utils/serverBackupUtils';
import './DataManager.css';

const DataManager = ({ onClose, onSaveAll, onRestoreAll, onDeleteAll, currentUser, fullData }) => {
  const fileInputRef = useRef(null);
  const serverUploadFileInputRef = useRef(null);

  const companyId = currentUser?.companyId || 'default';

  // 비밀번호 인증 모달 관련 상태
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  // 실시간 진행률 그래프 모달 상태
  const [progressState, setProgressState] = useState({
    isOpen: false,
    mode: 'restore', // 'restore' | 'delete' | 'backup'
    title: '',
    subtitle: '',
    percent: 0,
    currentStep: '',
    currentCount: 0,
    totalCount: 0,
    detail: '',
    isComplete: false
  });

  // 기간별 부분삭제 관련 상태
  const todayStr = new Date().toISOString().split('T')[0];
  const firstDayOfYear = `${new Date().getFullYear()}-01-01`;
  const [deleteMode, setDeleteMode] = useState('all'); // 'all' | 'period'
  const [deleteStartDate, setDeleteStartDate] = useState(firstDayOfYear);
  const [deleteEndDate, setDeleteEndDate] = useState(todayStr);
  const [categoryDeleteModal, setCategoryDeleteModal] = useState({
    isOpen: false,
    catKey: '',
    catLabel: '',
    effectivePeriod: false,
    periodText: '',
    keyword: '',
    inputValue: '',
    error: ''
  });

  // --- 서버 백업 관리 상태 ---
  const [serverBackups, setServerBackups] = useState([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [isSavingServer, setIsSavingServer] = useState(false);
  const [isRestoringServer, setIsRestoringServer] = useState(false);
  const [backupSettings, setBackupSettingsState] = useState({
    autoBackupCycle: 'daily',
    lastAutoBackupDate: null,
    lastAutoBackupTime: null
  });
  const [isSavingCycle, setIsSavingCycle] = useState(false);
  const [cycleSaveSuccess, setCycleSaveSuccess] = useState(false);

  // 서버 백업 필터 & 검색
  const [backupDateFilter, setBackupDateFilter] = useState('all'); // 'all' | 'today' | 'week' | 'month'
  const [backupSearchQuery, setBackupSearchQuery] = useState('');

  // 관리자 여부 확인
  const isAdmin = currentUser?.role === 'admin' || 
                  currentUser?.role === 'super_admin' || 
                  currentUser?.userId === 'admin' || 
                  currentUser?.userId === 'madmin' || 
                  currentUser?.userId === 'sadmin' ||
                  currentUser?.jobTitle === '대표' ||
                  currentUser?.jobTitle === '관리자';

  // 서버 백업 목록 및 주기 설정 불러오기
  const loadBackupsAndSettings = async () => {
    if (!companyId) return;
    setIsLoadingBackups(true);
    try {
      const [list, settings] = await Promise.all([
        fetchServerBackups(companyId),
        getBackupSettings(companyId)
      ]);
      setServerBackups(list || []);
      setBackupSettingsState(settings);
    } catch (err) {
      console.error('[DataManager] Load server backups error:', err);
    } finally {
      setIsLoadingBackups(false);
    }
  };

  useEffect(() => {
    loadBackupsAndSettings();
  }, [companyId]);

  // 백업 주기 변경 및 저장
  const handleCycleChange = async (e) => {
    const newCycle = e.target.value;
    if (!isAdmin) {
      alert('백업 주기 설정은 관리자만 변경할 수 있습니다.');
      return;
    }
    setIsSavingCycle(true);
    try {
      const updated = {
        ...backupSettings,
        autoBackupCycle: newCycle
      };
      await saveBackupSettings(companyId, updated);
      setBackupSettingsState(updated);
      setCycleSaveSuccess(true);
      setTimeout(() => setCycleSaveSuccess(false), 2500);
    } catch (err) {
      alert('백업 주기 저장에 실패했습니다: ' + err.message);
    } finally {
      setIsSavingCycle(false);
    }
  };

  // 서버에 현재 데이터 백업 저장하기
  const handleSaveToServer = async () => {
    if (!isAdmin) {
      alert('서버 백업 저장은 관리자 권한이 필요합니다.');
      return;
    }

    const defaultTitle = `${todayStr} 전체 정기 백업`;
    const userTitle = window.prompt('저장할 서버 백업 명칭(메모)을 입력해 주세요:', defaultTitle);
    if (userTitle === null) return; // 취소

    const targetData = fullData || {};
    setIsSavingServer(true);
    setProgressState({
      isOpen: true,
      mode: 'backup',
      title: '서버 백업 저장 진행 중...',
      subtitle: '현재 회원사의 모든 ERP 데이터를 클라우드 서버에 안전하게 보관합니다.',
      percent: 15,
      currentStep: '백업 데이터 패키징 및 청크 분할 준비...',
      currentCount: 0,
      totalCount: 1,
      detail: '품목, 거래처, 전표, 재고 등 전체 데이터셋 패키징...',
      isComplete: false
    });

    try {
      setProgressState(prev => ({
        ...prev,
        percent: 45,
        currentStep: '클라우드 저장소 업로드 중...',
        detail: '파이어베이스 serverBackups 문서 및 청크 생성 중...'
      }));

      const res = await saveServerBackup(companyId, targetData, {
        title: userTitle.trim() || defaultTitle,
        creator: currentUser?.name || '관리자',
        creatorId: currentUser?.userId || 'admin',
        cycleType: 'manual'
      });

      setProgressState(prev => ({
        ...prev,
        percent: 100,
        currentStep: '서버 백업 저장 완료!',
        currentCount: res.totalCount,
        totalCount: res.totalCount,
        detail: `총 ${res.totalCount.toLocaleString()}건 (${res.sizeFormatted}) 안전 보관 완료`,
        isComplete: true
      }));

      await new Promise(r => setTimeout(r, 700));
      setProgressState(prev => ({ ...prev, isOpen: false }));
      alert(`[서버 백업 완료]\n총 ${res.totalCount.toLocaleString()}건의 데이터(${res.sizeFormatted})가 서버에 안전하게 저장되었습니다.`);
      await loadBackupsAndSettings();
    } catch (err) {
      console.error('[DataManager] Save to server error:', err);
      setProgressState(prev => ({ ...prev, isOpen: false }));
      alert('서버 백업 저장 중 오류가 발생했습니다: ' + err.message);
    } finally {
      setIsSavingServer(false);
    }
  };

  // 로컬 백업 파일(.json)을 서버 보관함에 업로드 등록
  const handleUploadFileToServer = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (!isAdmin) {
      alert('서버 백업 업로드는 관리자 권한이 필요합니다.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result);
        if (!parsed || typeof parsed !== 'object') {
          alert('올바른 백업 데이터 파일이 아닙니다.');
          return;
        }

        const counts = extractRecordCounts(parsed);
        const fileName = file.name.replace(/\.json$/i, '');
        const promptTitle = window.prompt(
          `선택한 파일(${file.name}, 약 ${counts.total.toLocaleString()}건)을 서버 백업 보관함에 등록합니다.\n\n백업 명칭을 지정해 주세요:`,
          `[파일 업로드] ${fileName}`
        );
        if (promptTitle === null) return;

        setIsSavingServer(true);
        setProgressState({
          isOpen: true,
          mode: 'backup',
          title: '백업 파일 서버 업로드 진행 중...',
          subtitle: `[${promptTitle}] 로컬 백업 파일을 클라우드 보관함에 안전하게 등록합니다.`,
          percent: 25,
          currentStep: '로컬 파일 분석 및 데이터 패키징 중...',
          currentCount: 0,
          totalCount: counts.total,
          detail: '클라우드 청크 전송 준비...',
          isComplete: false
        });

        const res = await saveServerBackup(companyId, parsed, {
          title: promptTitle.trim() || `[파일 업로드] ${fileName}`,
          memo: `로컬 파일(${file.name}) 업로드 백업`,
          creator: currentUser?.name || '관리자',
          creatorId: currentUser?.userId || 'admin',
          cycleType: 'file_upload'
        });

        setProgressState(prev => ({
          ...prev,
          percent: 100,
          currentStep: '서버 업로드 완료!',
          currentCount: counts.total,
          totalCount: counts.total,
          detail: `${res.title} 백업(${res.sizeFormatted}) 보관 완료`,
          isComplete: true
        }));

        await new Promise(r => setTimeout(r, 700));
        setProgressState(prev => ({ ...prev, isOpen: false }));
        alert(`[서버 업로드 완료]\n${res.title} 백업(${res.sizeFormatted})이 서버에 정상 보관되었습니다.`);
        await loadBackupsAndSettings();
      } catch (err) {
        console.error('[DataManager] Upload file error:', err);
        setProgressState(prev => ({ ...prev, isOpen: false }));
        alert('백업 파일 업로드 중 오류가 발생했습니다: ' + err.message);
      } finally {
        setIsSavingServer(false);
        if (serverUploadFileInputRef.current) serverUploadFileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  // 서버 백업에서 바로 불러오기 (원클릭 복원)
  const handleRestoreFromServer = async (backup) => {
    if (!isAdmin) {
      alert('데이터 복원은 관리자 권한이 필요합니다.');
      return;
    }

    const confirmMsg = `[서버 백업 복원]\n\n` +
      `선택한 백업: "${backup.title}" (${backup.date} ${backup.time})\n` +
      `총 데이터 건수: ${backup.totalCount?.toLocaleString()}건 (${backup.sizeFormatted})\n\n` +
      `⚠️ 주의: 현재 시스템의 모든 데이터가 이 백업 시점의 데이터로 완전히 대체됩니다.\n` +
      `정말 이 백업으로 복원하시겠습니까?`;

    if (!window.confirm(confirmMsg)) return;

    setIsRestoringServer(true);
    setProgressState({
      isOpen: true,
      mode: 'restore',
      title: '서버 백업 데이터 불러오는 중...',
      subtitle: `[${backup.title}] 클라우드 백업 데이터를 다운로드하여 시스템에 반영합니다.`,
      percent: 5,
      currentStep: '서버 백업 데이터 다운로드 중...',
      currentCount: 0,
      totalCount: backup.totalCount || 100,
      detail: `클라우드 저장소로부터 백업 파일을 수신하고 있습니다 (${backup.sizeFormatted})...`,
      isComplete: false
    });

    try {
      const backupData = await loadServerBackupData(companyId, backup.id);
      if (!backupData || typeof backupData !== 'object') {
        throw new Error('백업 데이터 내용을 읽어올 수 없습니다.');
      }

      setProgressState(prev => ({
        ...prev,
        percent: 12,
        currentStep: '백업 데이터 무결성 검증 완료',
        detail: `총 ${backup.totalCount?.toLocaleString() || ''}건 데이터 반영 준비...`
      }));

      await onRestoreAll(backupData, true, (prog) => {
        setProgressState(prev => ({
          ...prev,
          isOpen: true,
          mode: 'restore',
          title: '서버 백업 데이터 불러오는 중...',
          subtitle: `[${backup.title}] 데이터를 데이터베이스 및 시스템에 반영하고 있습니다.`,
          ...prog
        }));
      });
    } catch (err) {
      console.error('[DataManager] Restore from server error:', err);
      setProgressState(prev => ({ ...prev, isOpen: false }));
      alert('서버 백업 복원 중 오류가 발생했습니다: ' + err.message);
      setIsRestoringServer(false);
    }
  };

  // 서버 백업을 내 PC로 다운로드
  const handleDownloadServerBackup = async (backup) => {
    try {
      const backupData = await loadServerBackupData(companyId, backup.id);
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `server_backup_${backup.date}_${backup.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      alert('백업 다운로드 중 오류가 발생했습니다: ' + err.message);
    }
  };

  // 서버 백업 삭제
  const handleDeleteServerBackup = async (backup) => {
    if (!isAdmin) {
      alert('서버 백업 삭제는 관리자 권한이 필요합니다.');
      return;
    }

    if (!window.confirm(`[${backup.title}] (${backup.date}) 서버 백업 파일을 클라우드에서 영구 삭제하시겠습니까?`)) {
      return;
    }

    try {
      await deleteServerBackup(companyId, backup.id);
      setServerBackups(prev => prev.filter(b => b.id !== backup.id));
      alert('선택한 서버 백업이 성공적으로 삭제되었습니다.');
    } catch (err) {
      alert('백업 삭제 중 오류가 발생했습니다: ' + err.message);
    }
  };

  // 서버 백업 목록 필터링
  const filteredServerBackups = useMemo(() => {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = String(now.getMonth() + 1).padStart(2, '0');
    const thisMonthStr = `${curYear}-${curMonth}`;

    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(now.getDate() - 7);
    const oneWeekAgoStr = oneWeekAgo.toISOString().split('T')[0];

    return serverBackups.filter(b => {
      // 1. 날짜 필터
      if (backupDateFilter === 'today' && b.date !== todayStr) return false;
      if (backupDateFilter === 'week' && b.date < oneWeekAgoStr) return false;
      if (backupDateFilter === 'month' && !b.date?.startsWith(thisMonthStr)) return false;

      // 2. 검색어 필터
      if (backupSearchQuery.trim()) {
        const q = backupSearchQuery.trim().toLowerCase();
        const tMatch = (b.title || '').toLowerCase().includes(q);
        const mMatch = (b.memo || '').toLowerCase().includes(q);
        const cMatch = (b.creator || '').toLowerCase().includes(q);
        const dMatch = (b.date || '').includes(q);
        if (!tMatch && !mMatch && !cMatch && !dMatch) return false;
      }

      return true;
    });
  }, [serverBackups, backupDateFilter, backupSearchQuery, todayStr]);

  // 카테고리별 개별 삭제
  const handleDeleteCategory = (catKey, catLabel) => {
    if (!isAdmin) {
      alert(`${catLabel} 삭제는 관리자 권한이 필요합니다.`);
      return;
    }
    const isPeriod = deleteMode === 'period';
    if (isPeriod && (!deleteStartDate || !deleteEndDate)) {
      alert('삭제할 기간(시작일과 종료일)을 올바르게 선택해 주세요.');
      return;
    }
    const effectivePeriod = isPeriod && catKey !== 'partner' && catKey !== 'product';
    const periodText = effectivePeriod ? `${deleteStartDate} ~ ${deleteEndDate}` : '전체 기간';
    const keyword = catLabel.replace(/\s+/g, '');
    setCategoryDeleteModal({
      isOpen: true,
      catKey,
      catLabel,
      effectivePeriod,
      periodText,
      keyword,
      inputValue: '',
      error: ''
    });
  };

  const executeDeleteCategory = async () => {
    const { catKey, catLabel, effectivePeriod, periodText, keyword, inputValue } = categoryDeleteModal;
    const expected = `${keyword}삭제`;
    if (inputValue.trim() !== expected) {
      setCategoryDeleteModal(prev => ({ ...prev, error: `확인 문구 '${expected}'를 정확히 입력해 주세요.` }));
      return;
    }
    setCategoryDeleteModal(prev => ({ ...prev, isOpen: false, error: '' }));

    setIsDeleting(true);
    setProgressState({
      isOpen: true,
      mode: 'delete',
      title: `[${catLabel}] 데이터 삭제 진행 중...`,
      subtitle: `${periodText} 기간의 ${catLabel} 데이터를 데이터베이스에서 안전하게 삭제하고 있습니다.`,
      percent: 10,
      currentStep: '삭제 대상 데이터 조회 및 스캔 중...',
      currentCount: 0,
      totalCount: 0,
      detail: '파이어베이스 컬렉션 조회 중...',
      isComplete: false
    });

    try {
      const colMap = {
        partner: ['partners'],
        product: ['products'],
        salesLedger: ['salesInvoices'],
        purchaseLedger: ['purchaseInvoices'],
        orders: ['salesOrders', 'purchaseOrders'],
        quotations: ['quotations'],
        inventoryTransfer: ['inventoryTransferHistory'],
        actionLogs: ['actionLogs'],
        schedules: ['schedules', 'actionLogs']
      };
      const collections = colMap[catKey] || [catKey];

      window.__isResettingData = true;
      setProgressState(prev => ({
        ...prev,
        percent: 35,
        currentStep: '파이어베이스 서버 데이터 영구 삭제 요청 중...',
        detail: `${collections.join(', ')} 컬렉션 및 번들 데이터를 서버에서 정리하고 있습니다...`
      }));

      const clearRes = await callAuth('tenantClearCollections', {
        companyId,
        collections,
        startDate: effectivePeriod ? deleteStartDate : null,
        endDate: effectivePeriod ? deleteEndDate : null
      });
      if (!clearRes || clearRes.ok !== true) {
        throw new Error('서버 개별 삭제 응답이 올바르지 않습니다.');
      }

      const totalDeletedCount = Number(clearRes.totalDeletedCount || 0);
      const resetVer = Number(clearRes.resetVer) || (Math.floor(Date.now() / 1000) + 100);

      setProgressState(prev => ({
        ...prev,
        percent: 90,
        currentStep: '로컬 번들 캐시 정리 중...',
        detail: `삭제된 데이터 캐시를 초기화하고 있습니다...`
      }));

      for (const col of collections) {
        const colInfo = clearRes.perCollection?.[col];
        localStorage.removeItem(`${col}_${companyId}`);
        localStorage.removeItem(`bundle_${col}_${companyId}`);
        localStorage.removeItem(`bundle_ver_${col}_${companyId}`);
        localStorage.removeItem(`bundle_chunks_${col}_${companyId}`);
        localStorage.removeItem(`bundle_chunk_hashes_${col}_${companyId}`);
        await removeIdbBundle(companyId, col).catch(() => {});
        if (!effectivePeriod || colInfo?.isReset === true) {
          localStorage.setItem(`bundle_${col}_${companyId}`, JSON.stringify([]));
          localStorage.setItem(`bundle_ver_${col}_${companyId}`, String(resetVer));
          localStorage.setItem(`bundle_chunks_${col}_${companyId}`, '0');
          localStorage.setItem(`bundle_reconciled_${col}_${companyId}`, 'true');
        }
      }

      setProgressState(prev => ({
        ...prev,
        percent: 100,
        currentStep: '삭제 완료!',
        currentCount: totalDeletedCount,
        totalCount: totalDeletedCount,
        detail: `총 ${totalDeletedCount.toLocaleString()}건 삭제 완료. 시스템을 새로고침합니다.`,
        isComplete: true
      }));

      await new Promise(r => setTimeout(r, 800));
      window.location.reload();
    } catch (err) {
      window.__isResettingData = false;
      console.error(`Delete ${catLabel} error:`, err);
      setProgressState(prev => ({ ...prev, isOpen: false }));
      alert(`${catLabel} 삭제 중 오류가 발생했습니다: ` + err.message);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownload = () => {
    onSaveAll();
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const data = JSON.parse(event.target.result);
          if (!data || typeof data !== 'object') {
            alert('올바른 데이터 파일이 아닙니다.');
            return;
          }

          setProgressState({
            isOpen: true,
            mode: 'restore',
            title: 'PC 백업 데이터 불러오는 중...',
            subtitle: `[${file.name}] 파일의 데이터를 시스템에 반영합니다.`,
            percent: 5,
            currentStep: '백업 파일 데이터 분석 중...',
            currentCount: 0,
            totalCount: 0,
            detail: '데이터 무결성 검증 및 반영 준비...',
            isComplete: false
          });

          const restoreRes = await onRestoreAll(data, false, (prog) => {
            setProgressState(prev => ({
              ...prev,
              isOpen: true,
              mode: 'restore',
              title: 'PC 백업 데이터 불러오는 중...',
              subtitle: `[${file.name}] 데이터를 데이터베이스 및 시스템에 반영하고 있습니다.`,
              ...prog
            }));
          });
          if (restoreRes && restoreRes.success === false) {
            setProgressState(prev => ({ ...prev, isOpen: false }));
          }
        } catch (err) {
          setProgressState(prev => ({ ...prev, isOpen: false }));
          alert('올바른 데이터 파일이 아닙니다: ' + err.message);
        } finally {
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      };
      reader.readAsText(file);
    }
  };

  const handleClickDelete = () => {
    if (!isAdmin) {
      alert('전체 데이터 초기화는 관리자(Admin) 계정으로 로그인한 경우에만 진행할 수 있습니다.');
      return;
    }
    setAdminPassword('');
    setPasswordError('');
    setIsPasswordModalOpen(true);
  };

  const handleConfirmDelete = async () => {
    const trimmed = adminPassword.trim();
    if (!trimmed) {
      setPasswordError('관리자 비밀번호를 입력해 주세요.');
      return;
    }

    setIsDeleting(true);
    setPasswordError('');
    setIsPasswordModalOpen(false); // Close password modal so progress graph is clearly visible!

    setProgressState({
      isOpen: true,
      mode: 'delete',
      title: '모든 데이터 영구 삭제 진행 중...',
      subtitle: '회원사의 모든 데이터베이스 내역 및 번들 캐시를 안전하게 영구 삭제하고 있습니다.',
      percent: 5,
      currentStep: '관리자 권한 및 비밀번호 대조 중...',
      currentCount: 0,
      totalCount: 0,
      detail: '보안 검증 및 파이어베이스 데이터 스캔 준비...',
      isComplete: false
    });

    try {
      const res = await onDeleteAll(trimmed, (prog) => {
        setProgressState(prev => ({
          ...prev,
          isOpen: true,
          mode: 'delete',
          title: '모든 데이터 영구 삭제 진행 중...',
          subtitle: '회원사의 모든 데이터베이스 내역 및 번들 캐시를 안전하게 영구 삭제하고 있습니다.',
          ...prog
        }));
      });

      if (res && res.success === false) {
        setIsDeleting(false);
        setProgressState(prev => ({ ...prev, isOpen: false }));
        setIsPasswordModalOpen(true);
        setPasswordError(res.message || '비밀번호가 일치하지 않습니다.');
      }
    } catch (err) {
      console.error("Delete all error:", err);
      setIsDeleting(false);
      setProgressState(prev => ({ ...prev, isOpen: false }));
      alert('데이터 삭제 중 오류가 발생했습니다: ' + (err.message || String(err)));
    }
  };

  return (
    <>
      <WindowModal title="데이터 저장 · 불러오기 · 서버 백업" onClose={onClose} width="1120px">
        <div className="data-header">
          <div className="data-title-section">
            <div className="data-icon-bg"><Database size={22} color="#2563eb" /></div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'nowrap', minWidth: 0 }}>
                <h2 className="data-title" style={{ whiteSpace: 'nowrap' }}>데이터 백업 · 복원 · 삭제</h2>
                <HelpTooltip
                  title="데이터 관리 및 복원 방식 안내"
                  items={[
                    '서버 백업: 파일 다운로드 없이 클라우드 서버에 전체 데이터를 보관합니다.',
                    'PC 파일 백업: 전체 데이터를 단일 JSON 파일로 내려받습니다.',
                    '불러오기(복원): 백업 파일에 포함된 각 항목이 현재 데이터 위에 덮어씌워집니다(로그인 대표 계정은 보존).',
                    '개별 삭제: 원하는 영역만 선택 삭제하며, 전표 삭제 시 현재 재고는 보존됩니다.'
                  ]}
                />
                {isAdmin ? (
                  <span style={{
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: '#dcfce7',
                    color: '#15803d',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}>
                    관리자
                  </span>
                ) : (
                  <span style={{
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    backgroundColor: '#fee2e2',
                    color: '#b91c1c',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}>
                    일반직원
                  </span>
                )}
              </div>
              <p className="data-desc">전체 데이터를 서버·파일로 백업하거나 복원·삭제할 수 있습니다.</p>
            </div>
          </div>
        </div>

        {/* --- 1. 상단 4개 주요 기능 카드 그리드 --- */}
        <div className="data-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
          
          {/* Card 1: 서버 백업 저장 */}
          <div className="data-card compact" style={{ borderColor: '#bfdbfe', background: '#f8fafc' }}>
            <div className="card-icon blue"><CloudUpload size={26} /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '6px' }}>
              <h3 className="card-title" style={{ margin: 0 }}>서버 백업</h3>
              <span style={{ fontSize: '0.68rem', background: '#eff6ff', color: '#1d4ed8', padding: '1px 6px', borderRadius: '4px', fontWeight: 700, whiteSpace: 'nowrap' }}>추천</span>
              <HelpTooltip text="파일 저장 없이 파이어베이스 클라우드 서버에 전체 데이터를 즉시 백업합니다." size={14} />
            </div>
            <p className="card-desc compact-desc">클라우드 서버에 안전하게 즉시 보관</p>
            <button
              className="btn-data blue"
              onClick={handleSaveToServer}
              disabled={isSavingServer || isDeleting}
              style={{ whiteSpace: 'nowrap' }}
            >
              {isSavingServer ? <RefreshCw size={16} className="animate-spin" /> : <CloudUpload size={16} />}
              <span>{isSavingServer ? '저장 중...' : '서버 백업 저장'}</span>
            </button>
          </div>

          {/* Card 2: PC 파일 백업 */}
          <div className="data-card compact">
            <div className="card-icon" style={{ backgroundColor: '#f1f5f9', color: '#475569' }}><Download size={26} /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '6px' }}>
              <h3 className="card-title" style={{ margin: 0 }}>PC 백업</h3>
              <HelpTooltip text="전체 데이터를 JSON 파일 형태로 내려받아 보관합니다." size={14} />
            </div>
            <p className="card-desc compact-desc">전체 데이터를 JSON 파일로 저장</p>
            <button className="btn-data" style={{ backgroundColor: '#475569', color: '#fff', whiteSpace: 'nowrap' }} onClick={handleDownload}>
              <Download size={16} /> <span>파일 다운로드</span>
            </button>
          </div>

          {/* Card 3: PC 백업 파일 복원 */}
          <div className="data-card compact">
            <div className="card-icon green"><Upload size={26} /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '6px' }}>
              <h3 className="card-title" style={{ margin: 0 }}>파일 복원</h3>
              <HelpTooltip text="JSON 백업 파일을 불러옵니다. 복원 시 현재 데이터는 파일 데이터로 덮어씌워집니다." size={14} />
            </div>
            <p className="card-desc compact-desc">저장한 백업 파일을 불러와 복구</p>
            <div className="warning-box yellow compact-warn">
              <AlertTriangle size={13} style={{ flexShrink: 0 }} />
              <span>기존 데이터 덮어씀</span>
            </div>
            <button className="btn-data-outline" onClick={() => fileInputRef.current.click()} style={{ whiteSpace: 'nowrap' }}>
              <Upload size={16} /> <span>파일 선택 복원</span>
            </button>
            <input type="file" ref={fileInputRef} style={{ display: 'none' }} accept=".json" onChange={handleFileChange} />
          </div>

          {/* Card 4: 전체 초기화 */}
          <div className="data-card compact" style={{ borderColor: '#fecaca' }}>
            <div className="card-icon red"><Trash2 size={26} /></div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', marginBottom: '6px' }}>
              <h3 className="card-title" style={{ margin: 0 }}>전체 삭제</h3>
              <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#ef4444', backgroundColor: '#fee2e2', padding: '1px 6px', borderRadius: '4px', whiteSpace: 'nowrap' }}>
                관리자
              </span>
              <HelpTooltip text="거래처, 품목, 전표, 재고이동 등 DB의 모든 데이터를 영구 삭제합니다." size={14} />
            </div>
            <p className="card-desc compact-desc">등록된 모든 업무 데이터를 영구 삭제</p>
            <div className="warning-box red compact-warn">
              <AlertTriangle size={13} style={{ flexShrink: 0 }} />
              <span>복구 불가 · 영구 삭제</span>
            </div>
            <button
              className="btn-data red"
              onClick={handleClickDelete}
              style={{
                opacity: isAdmin ? 1 : 0.65,
                cursor: isAdmin ? 'pointer' : 'not-allowed',
                whiteSpace: 'nowrap'
              }}
            >
              <Trash2 size={16} /> <span>전체 초기화</span>
            </button>
          </div>

        </div>

        {/* --- 2. 날짜별 서버 백업 파일 보관함 & 자동 백업 주기 설정 섹션 --- */}
        <div style={{
          margin: '0 16px 18px 16px',
          padding: '16px',
          background: '#ffffff',
          borderRadius: '14px',
          border: '1.5px solid #bfdbfe',
          boxShadow: '0 4px 12px rgba(37,99,235,0.06)'
        }}>
          {/* Header & Controls */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px', marginBottom: '12px' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <Cloud size={20} color="#2563eb" style={{ flexShrink: 0 }} />
                <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#1e3a8a', whiteSpace: 'nowrap' }}>
                  서버 백업 보관함
                </h3>
                <span style={{ fontSize: '0.75rem', background: '#dbeafe', color: '#1e40af', padding: '2px 8px', borderRadius: '12px', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>
                  {serverBackups.length}개
                </span>
                <HelpTooltip
                  title="서버 백업 보관함 안내"
                  text="클라우드에 저장된 백업본을 원클릭으로 복원하거나 다운로드할 수 있습니다."
                  size={14}
                />
              </div>
              <p style={{ margin: '3px 0 0 0', fontSize: '0.76rem', color: '#64748b' }}>날짜별 서버 백업을 원클릭으로 복원하거나 내려받습니다.</p>
            </div>

            {/* Actions: 백업 주기 선택 + 로컬 파일 업로드 버튼 */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', overflowX: 'auto', maxWidth: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', background: '#f8fafc', padding: '5px 8px', borderRadius: '8px', border: '1px solid #cbd5e1', flexShrink: 0 }}>
                <Clock size={14} color="#64748b" />
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>주기</span>
                <select
                  value={backupSettings.autoBackupCycle || 'daily'}
                  onChange={handleCycleChange}
                  disabled={isSavingCycle || !isAdmin}
                  style={{
                    padding: '3px 6px',
                    borderRadius: '6px',
                    border: '1px solid #94a3b8',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    color: '#1e293b',
                    background: '#fff',
                    cursor: 'pointer'
                  }}
                >
                  <option value="daily">매일 자동</option>
                  <option value="weekly">매주 (월)</option>
                  <option value="monthly">매월 (1일)</option>
                  <option value="manual">수동만</option>
                </select>
                {cycleSaveSuccess && (
                  <span style={{ fontSize: '0.7rem', color: '#059669', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '2px', whiteSpace: 'nowrap' }}>
                    <Check size={12} /> 저장
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => serverUploadFileInputRef.current && serverUploadFileInputRef.current.click()}
                disabled={isSavingServer || !isAdmin}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid #93c5fd',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  cursor: isAdmin ? 'pointer' : 'not-allowed'
                }}
              >
                <FolderUp size={14} /> 파일 올리기
              </button>
              <input
                type="file"
                ref={serverUploadFileInputRef}
                style={{ display: 'none' }}
                accept=".json"
                onChange={handleUploadFileToServer}
              />

              <button
                type="button"
                onClick={loadBackupsAndSettings}
                disabled={isLoadingBackups}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  padding: '7px 9px',
                  cursor: 'pointer',
                  color: '#475569',
                  display: 'inline-flex',
                  alignItems: 'center',
                  flexShrink: 0
                }}
                title="새로고침"
              >
                <RefreshCw size={14} className={isLoadingBackups ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {/* Filters & Search */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'nowrap', overflowX: 'auto' }}>
              {[
                { id: 'all', label: '전체' },
                { id: 'today', label: '오늘' },
                { id: 'week', label: '7일' },
                { id: 'month', label: '이번 달' }
              ].map(f => (
                <button
                  key={f.id}
                  onClick={() => setBackupDateFilter(f.id)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '6px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: backupDateFilter === f.id ? '1px solid #2563eb' : '1px solid #e2e8f0',
                    background: backupDateFilter === f.id ? '#2563eb' : '#fff',
                    color: backupDateFilter === f.id ? '#fff' : '#64748b'
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', width: '210px', maxWidth: '100%' }}>
              <Search size={14} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
              <input
                type="text"
                placeholder="백업명·날짜 검색"
                value={backupSearchQuery}
                onChange={(e) => setBackupSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '6px 10px 6px 30px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '0.78rem',
                  outline: 'none',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>

          {/* Backup List Table / Cards */}
          {isLoadingBackups ? (
            <div style={{ padding: '30px', textAlign: 'center', color: '#64748b' }}>
              <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 8px' }} />
              서버 백업 목록을 조회 중입니다...
            </div>
          ) : filteredServerBackups.length === 0 ? (
            <div style={{
              padding: '36px 16px',
              textAlign: 'center',
              background: '#f8fafc',
              borderRadius: '10px',
              border: '1px dashed #cbd5e1',
              color: '#64748b'
            }}>
              <Cloud size={32} color="#94a3b8" style={{ margin: '0 auto 8px' }} />
              <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#334155' }}>저장된 서버 백업이 없습니다.</div>
              <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: '4px' }}>상단 [서버 백업 저장]이나 자동 백업을 실행하면 이곳에 보관됩니다.</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '420px', overflowY: 'auto' }}>
              {filteredServerBackups.map((bk) => (
                <div
                  key={bk.id}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                    transition: 'border-color 0.15s'
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a' }}>
                        {bk.title}
                      </span>
                      <span style={{
                        padding: '1px 7px',
                        borderRadius: '4px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        background: bk.cycleType === 'daily' || bk.cycleType === 'weekly' || bk.cycleType === 'monthly' ? '#f0fdf4' : (bk.cycleType === 'file_upload' ? '#f5f3ff' : '#eff6ff'),
                        color: bk.cycleType === 'daily' || bk.cycleType === 'weekly' || bk.cycleType === 'monthly' ? '#15803d' : (bk.cycleType === 'file_upload' ? '#7c3aed' : '#1d4ed8')
                      }}>
                        {bk.cycleType === 'daily' ? '매일자동' : bk.cycleType === 'weekly' ? '매주자동' : bk.cycleType === 'monthly' ? '매월자동' : (bk.cycleType === 'file_upload' ? '파일업로드' : '수동백업')}
                      </span>
                      <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                        📅 {bk.date} {bk.time}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                        작업자: {bk.creator}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#475569', fontWeight: 700, background: '#f1f5f9', padding: '1px 6px', borderRadius: '4px' }}>
                        {bk.sizeFormatted} ({bk.totalCount?.toLocaleString()}건)
                      </span>
                    </div>

                    {/* Breakdown counts pills */}
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '6px' }}>
                      {bk.recordCounts?.partners > 0 && <span style={{ fontSize: '0.72rem', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '3px', color: '#475569' }}>거래처 {bk.recordCounts.partners}</span>}
                      {bk.recordCounts?.products > 0 && <span style={{ fontSize: '0.72rem', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '3px', color: '#475569' }}>품목 {bk.recordCounts.products}</span>}
                      {bk.recordCounts?.salesInvoices > 0 && <span style={{ fontSize: '0.72rem', background: '#ecfdf5', border: '1px solid #a7f3d0', padding: '1px 5px', borderRadius: '3px', color: '#047857' }}>매출전표 {bk.recordCounts.salesInvoices}</span>}
                      {bk.recordCounts?.purchaseInvoices > 0 && <span style={{ fontSize: '0.72rem', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '1px 5px', borderRadius: '3px', color: '#1d4ed8' }}>매입전표 {bk.recordCounts.purchaseInvoices}</span>}
                      {bk.recordCounts?.salesOrders > 0 && <span style={{ fontSize: '0.72rem', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 5px', borderRadius: '3px', color: '#b45309' }}>수주 {bk.recordCounts.salesOrders}</span>}
                      {bk.recordCounts?.purchaseOrders > 0 && <span style={{ fontSize: '0.72rem', background: '#fffbeb', border: '1px solid #fde68a', padding: '1px 5px', borderRadius: '3px', color: '#b45309' }}>발주 {bk.recordCounts.purchaseOrders}</span>}
                      {bk.recordCounts?.quotations > 0 && <span style={{ fontSize: '0.72rem', background: '#f5f3ff', border: '1px solid #ddd6fe', padding: '1px 5px', borderRadius: '3px', color: '#6d28d9' }}>주문서 {bk.recordCounts.quotations}</span>}
                      {bk.recordCounts?.inventoryTransfers > 0 && <span style={{ fontSize: '0.72rem', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '3px', color: '#475569' }}>재고이동 {bk.recordCounts.inventoryTransfers}</span>}
                      {bk.recordCounts?.actionLogs > 0 && <span style={{ fontSize: '0.72rem', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '1px 5px', borderRadius: '3px', color: '#475569' }}>최근로그 {bk.recordCounts.actionLogs}</span>}
                    </div>
                  </div>

                  {/* Actions for this backup */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0, flexWrap: 'nowrap' }}>
                    {/* 서버에서 바로 불러오기 */}
                    <button
                      type="button"
                      onClick={() => handleRestoreFromServer(bk)}
                      disabled={isRestoringServer || !isAdmin}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        background: '#2563eb',
                        color: '#ffffff',
                        border: 'none',
                        borderRadius: '6px',
                        padding: '6px 10px',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        cursor: isAdmin ? 'pointer' : 'not-allowed',
                        boxShadow: '0 1px 3px rgba(37,99,235,0.3)'
                      }}
                      title="서버에서 바로 불러와 복원"
                    >
                      <Sparkles size={13} /> 서버 복원
                    </button>

                    {/* PC 다운로드 */}
                    <button
                      type="button"
                      onClick={() => handleDownloadServerBackup(bk)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        background: '#f8fafc',
                        color: '#475569',
                        border: '1px solid #cbd5e1',
                        borderRadius: '6px',
                        padding: '6px 9px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        cursor: 'pointer'
                      }}
                      title="PC로 다운로드"
                    >
                      <Download size={13} /> 저장
                    </button>

                    {/* 삭제 */}
                    <button
                      type="button"
                      onClick={() => handleDeleteServerBackup(bk)}
                      disabled={!isAdmin}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '2px',
                        background: '#fff',
                        color: '#dc2626',
                        border: '1px solid #fecaca',
                        borderRadius: '6px',
                        padding: '6px 8px',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        cursor: isAdmin ? 'pointer' : 'not-allowed'
                      }}
                      title="서버 백업 삭제"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* --- 3. 데이터별 개별 삭제 섹션 --- */}
        <div style={{
          margin: '0 16px 20px 16px',
          padding: '16px',
          background: '#fff',
          borderRadius: '14px',
          border: '1px solid #fee2e2',
          boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Trash2 size={18} color="#dc2626" />
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: '#991b1b', whiteSpace: 'nowrap' }}>항목별 선택 삭제</h3>
              <HelpTooltip
                title="항목별 선택 삭제 안내"
                text="원하는 항목만 선택해 영구 삭제합니다. 전표 삭제 시 현재 재고(현재고)는 변동 없이 보존되며, 작업 전 상단에서 백업을 권장합니다."
                size={14}
              />
            </div>
          </div>
          <p style={{ margin: '0 0 10px 0', fontSize: '0.76rem', color: '#64748b' }}>원하는 항목만 골라 삭제합니다. (전표 삭제 시 현재고는 유지)</p>

          {/* 기간 선택 컨트롤 */}
          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            backgroundColor: '#fff',
            border: '1px solid #fecaca',
            borderRadius: '10px',
            padding: '10px 12px',
            marginBottom: '12px'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'nowrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', whiteSpace: 'nowrap' }}>기간</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.8rem', cursor: 'pointer', fontWeight: deleteMode === 'all' ? 700 : 500, color: deleteMode === 'all' ? '#dc2626' : '#64748b', whiteSpace: 'nowrap' }}>
                <input
                  type="radio"
                  name="dataManagerDeleteMode"
                  checked={deleteMode === 'all'}
                  onChange={() => setDeleteMode('all')}
                />
                전체
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.8rem', cursor: 'pointer', fontWeight: deleteMode === 'period' ? 700 : 500, color: deleteMode === 'period' ? '#dc2626' : '#64748b', whiteSpace: 'nowrap' }}>
                <input
                  type="radio"
                  name="dataManagerDeleteMode"
                  checked={deleteMode === 'period'}
                  onChange={() => setDeleteMode('period')}
                />
                기간 지정
              </label>
            </div>

            {deleteMode === 'period' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Calendar size={14} color="#64748b" />
                <input
                  type="date"
                  value={deleteStartDate}
                  onChange={(e) => setDeleteStartDate(e.target.value)}
                  style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.78rem', outline: 'none' }}
                />
                <span style={{ fontSize: '0.78rem', color: '#64748b' }}>~</span>
                <input
                  type="date"
                  value={deleteEndDate}
                  onChange={(e) => setDeleteEndDate(e.target.value)}
                  style={{ padding: '4px 6px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '0.78rem', outline: 'none' }}
                />
              </div>
            )}

            <div style={{ fontSize: '0.74rem', color: '#059669', fontWeight: 700, whiteSpace: 'nowrap' }}>
              현재고 보존
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(128px, 1fr))', gap: '8px' }}>
            {[
              { key: 'partner', catLabel: '거래처', label: '거래처 삭제' },
              { key: 'product', catLabel: '품목', label: '품목 삭제' },
              { key: 'salesLedger', catLabel: '매출원장', label: '매출·원장 삭제' },
              { key: 'purchaseLedger', catLabel: '매입원장', label: '매입·원장 삭제' },
              { key: 'orders', catLabel: '수주발주', label: '수주·발주 삭제' },
              { key: 'quotations', catLabel: '주문서', label: '주문·견적 삭제' },
              { key: 'inventoryTransfer', catLabel: '재고이동', label: '재고이동 삭제' },
              { key: 'actionLogs', catLabel: '처리현황', label: '처리현황 삭제' },
              { key: 'schedules', catLabel: '일정', label: '일정 삭제' }
            ].map(item => (
              <button
                key={item.key}
                type="button"
                disabled={isDeleting}
                onClick={() => handleDeleteCategory(item.key, item.catLabel)}
                style={{
                  padding: '9px 8px',
                  borderRadius: '8px',
                  border: '1px solid #fecaca',
                  background: '#fff5f5',
                  color: '#dc2626',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  whiteSpace: 'nowrap',
                  flexShrink: 0
                }}
              >
                <Trash2 size={13} /> {item.label}
              </button>
            ))}
          </div>
        </div>
      </WindowModal>

      {/* 비밀번호 확인 모달 */}
      {isPasswordModalOpen && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100000,
          animation: 'fadeIn 0.2s ease-out'
        }}>
          <div style={{
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            width: '100%',
            maxWidth: '440px',
            padding: '28px',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
            border: '1px solid #fee2e2'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <div style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                backgroundColor: '#fee2e2',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#dc2626'
              }}>
                <ShieldAlert size={24} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#991b1b' }}>
                  전체 데이터 영구 삭제 인증
                </h3>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>
                  시스템 관리자 확인이 필요합니다
                </span>
              </div>
            </div>

            <div style={{
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '8px',
              padding: '12px 14px',
              marginBottom: '20px',
              fontSize: '0.82rem',
              color: '#991b1b',
              lineHeight: 1.5
            }}>
              ⚠️ <strong>경고:</strong> 모든 거래처, 상품, 매출/매입전표, 수주/발주, 주문서, 재고이동내역, 최근처리현황 및 파이어베이스에 저장된 모든 데이터가 영구 삭제됩니다. 삭제 후 결코 되돌릴 수 없습니다.
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, color: '#334155', marginBottom: '8px' }}>
                관리자 비밀번호 입력
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="관리자 계정 비밀번호를 입력하세요"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleConfirmDelete();
                  }}
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '12px 42px 12px 14px',
                    borderRadius: '8px',
                    border: passwordError ? '1.5px solid #ef4444' : '1px solid #cbd5e1',
                    fontSize: '0.92rem',
                    outline: 'none',
                    boxSizing: 'border-box'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer'
                  }}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {passwordError && (
                <div style={{ color: '#ef4444', fontSize: '0.8rem', marginTop: '6px', fontWeight: 600 }}>
                  {passwordError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  setIsPasswordModalOpen(false);
                  setAdminPassword('');
                  setPasswordError('');
                }}
                disabled={isDeleting}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#475569',
                  fontWeight: 700,
                  fontSize: '0.9rem',
                  cursor: 'pointer'
                }}
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                style={{
                  flex: 1.5,
                  padding: '12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontWeight: 800,
                  fontSize: '0.9rem',
                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                {isDeleting ? <RefreshCw size={16} className="animate-spin" /> : <Trash2 size={16} />}
                {isDeleting ? '영구 삭제 진행 중...' : '확인 (영구 삭제)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* --- 데이터 처리 실시간 진행률 그래프 모달 --- */}
      {progressState.isOpen && (
        <div className="data-progress-backdrop">
          <div className={`data-progress-modal ${progressState.mode}`}>
            {/* Header Badge & Title */}
            <div className="data-progress-header">
              <div className={`progress-badge ${progressState.mode}`}>
                {progressState.mode === 'delete' ? (
                  <>
                    <Trash2 size={16} className="animate-bounce" />
                    <span>데이터 영구 삭제 진행 중</span>
                  </>
                ) : progressState.mode === 'restore' ? (
                  <>
                    <Download size={16} className="animate-bounce" />
                    <span>데이터 불러오기(복원) 진행 중</span>
                  </>
                ) : (
                  <>
                    <CloudUpload size={16} className="animate-bounce" />
                    <span>서버 백업 보관 진행 중</span>
                  </>
                )}
              </div>
              <h3 className="progress-title">{progressState.title}</h3>
              <p className="progress-subtitle">{progressState.subtitle}</p>
            </div>

            {/* Circular Gauge Graph & Statistics */}
            <div className="progress-gauge-container">
              <div className="progress-gauge-wrapper">
                <svg className="progress-gauge-svg" viewBox="0 0 140 140">
                  <defs>
                    <linearGradient id="restoreGradMobile" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#06b6d4" />
                      <stop offset="50%" stopColor="#3b82f6" />
                      <stop offset="100%" stopColor="#10b981" />
                    </linearGradient>
                    <linearGradient id="deleteGradMobile" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#f43f5e" />
                      <stop offset="50%" stopColor="#ef4444" />
                      <stop offset="100%" stopColor="#f97316" />
                    </linearGradient>
                    <linearGradient id="backupGradMobile" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#6366f1" />
                      <stop offset="50%" stopColor="#8b5cf6" />
                      <stop offset="100%" stopColor="#a855f7" />
                    </linearGradient>
                  </defs>

                  {/* Background Track */}
                  <circle
                    className="progress-gauge-track"
                    cx="70"
                    cy="70"
                    r="54"
                    fill="none"
                    strokeWidth="10"
                  />

                  {/* Animated Progress Circle */}
                  <circle
                    className="progress-gauge-fill"
                    cx="70"
                    cy="70"
                    r="54"
                    fill="none"
                    strokeWidth="10"
                    strokeLinecap="round"
                    stroke={
                      progressState.mode === 'delete'
                        ? 'url(#deleteGradMobile)'
                        : progressState.mode === 'backup'
                        ? 'url(#backupGradMobile)'
                        : 'url(#restoreGradMobile)'
                    }
                    style={{
                      strokeDasharray: 339.292,
                      strokeDashoffset: 339.292 * (1 - Math.min(100, Math.max(0, progressState.percent)) / 100),
                      transition: 'stroke-dashoffset 0.35s ease'
                    }}
                    transform="rotate(-90 70 70)"
                  />
                </svg>

                {/* Center Content */}
                <div className="progress-gauge-center">
                  <span className="gauge-percent-text">
                    {Math.round(progressState.percent)}<span className="percent-sign">%</span>
                  </span>
                  <span className="gauge-status-label">
                    {progressState.isError ? '오류' : progressState.isComplete ? '완료' : '처리 중'}
                  </span>
                </div>
              </div>

              {/* Real-time Status Metric Counters */}
              <div className="progress-stats-box">
                <div className="stat-row">
                  <span className="stat-label">현재 처리 상태</span>
                  <span className="stat-val highlight">{progressState.currentStep || '진행 준비 중...'}</span>
                </div>
                {progressState.totalCount > 0 && (
                  <div className="stat-row">
                    <span className="stat-label">처리 진행 건수</span>
                    <span className="stat-val">
                      <strong>{progressState.currentCount.toLocaleString()}</strong> / {progressState.totalCount.toLocaleString()}건
                    </span>
                  </div>
                )}
                <div className="stat-row">
                  <span className="stat-label">상세 진행 로그</span>
                  <span className="stat-val detail" title={progressState.detail}>
                    {progressState.detail || '작업을 안전하게 수행하고 있습니다...'}
                  </span>
                </div>
              </div>
            </div>

            {/* Horizontal Linear Progress Bar */}
            <div className="linear-progress-wrapper">
              <div className="linear-progress-info">
                <span className="linear-title">
                  <Activity size={14} className="inline mr-1 text-slate-400" />
                  전체 진행률
                </span>
                <span className="linear-percent">{Math.round(progressState.percent)}%</span>
              </div>
              <div className="linear-progress-track">
                <div 
                  className={`linear-progress-bar ${progressState.mode}`}
                  style={{ width: `${Math.min(100, Math.max(3, progressState.percent))}%` }}
                />
              </div>
            </div>

            {/* 4-Step Flow Indicator Graph */}
            <div className="progress-steps-flow">
              <div className={`step-node ${progressState.percent >= 10 ? 'completed' : progressState.percent > 0 ? 'active' : ''}`}>
                <div className="step-circle">{progressState.percent >= 10 ? <Check size={12} /> : '1'}</div>
                <span className="step-text">데이터 분석</span>
              </div>
              <div className={`step-connector ${progressState.percent >= 15 ? 'active' : ''}`} />
              <div className={`step-node ${progressState.percent >= 80 ? 'completed' : progressState.percent >= 15 ? 'active' : ''}`}>
                <div className="step-circle">{progressState.percent >= 80 ? <Check size={12} /> : '2'}</div>
                <span className="step-text">{progressState.mode === 'delete' ? '일괄 삭제' : 'DB 쓰기'}</span>
              </div>
              <div className={`step-connector ${progressState.percent >= 85 ? 'active' : ''}`} />
              <div className={`step-node ${progressState.percent >= 95 ? 'completed' : progressState.percent >= 80 ? 'active' : ''}`}>
                <div className="step-circle">{progressState.percent >= 95 ? <Check size={12} /> : '3'}</div>
                <span className="step-text">캐시 동기화</span>
              </div>
              <div className={`step-connector ${progressState.percent >= 100 ? 'active' : ''}`} />
              <div className={`step-node ${progressState.percent >= 100 ? 'completed' : 'waiting'}`}>
                <div className="step-circle">{progressState.percent >= 100 ? <Check size={12} /> : '4'}</div>
                <span className="step-text">완료</span>
              </div>
            </div>

            {/* Safety Warning Footnote */}
            <div className="progress-warning-foot">
              <AlertTriangle size={15} className="text-amber-500 shrink-0" />
              <span>
                <strong>안내:</strong> 데이터 무결성 보호를 위해 작업이 100% 완료될 때까지 브라우저 창이나 탭을 닫지 마세요.
              </span>
            </div>
          </div>
        </div>
      )}

      {categoryDeleteModal.isOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100000,
            padding: '16px'
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '360px',
              background: '#ffffff',
              borderRadius: '14px',
              padding: '18px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', color: '#dc2626', fontWeight: 800, fontSize: '0.95rem' }}>
              <Trash2 size={17} />
              <span>[{categoryDeleteModal.catLabel}] 데이터 영구 삭제</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: '#334155', lineHeight: 1.5, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '9px 11px' }}>
              <div><strong>대상:</strong> {categoryDeleteModal.catLabel} ({categoryDeleteModal.periodText})</div>
              <div style={{ color: '#047857', marginTop: '3px', fontWeight: 600 }}>※ 현재 최종재고는 보존됩니다.</div>
            </div>
            <input
              type="text"
              autoFocus
              value={categoryDeleteModal.inputValue}
              onChange={(e) => setCategoryDeleteModal(prev => ({ ...prev, inputValue: e.target.value, error: '' }))}
              onKeyDown={(e) => { if (e.key === 'Enter') executeDeleteCategory(); }}
              placeholder={`'${categoryDeleteModal.keyword}삭제' 입력`}
              style={{ width: '100%', height: '38px', borderRadius: '8px', border: `1.5px solid ${categoryDeleteModal.error ? '#ef4444' : '#cbd5e1'}`, padding: '0 10px', fontSize: '0.86rem', boxSizing: 'border-box' }}
            />
            {categoryDeleteModal.error && <div style={{ fontSize: '0.76rem', color: '#dc2626', fontWeight: 600 }}>{categoryDeleteModal.error}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setCategoryDeleteModal(prev => ({ ...prev, isOpen: false, error: '' }))} style={{ height: '36px', padding: '0 14px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, fontSize: '0.82rem' }}>취소</button>
              <button type="button" onClick={executeDeleteCategory} style={{ height: '36px', padding: '0 16px', borderRadius: '8px', border: 'none', background: '#dc2626', color: '#fff', fontWeight: 800, fontSize: '0.82rem' }}>영구 삭제</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default DataManager;
