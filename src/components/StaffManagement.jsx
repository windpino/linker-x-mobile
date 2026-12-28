import { withoutSecrets } from '../auth/sanitize';
import React, { useState, useRef, useCallback, useEffect } from 'react';
import { UserPlus, Printer, Download, Plus, Edit2, Trash2, Building2, GripVertical, ChevronUp, ChevronDown, CheckCircle2, UserCheck, UserX, Mail, AlertCircle, Clock } from 'lucide-react';
import WindowModal from './WindowModal';
import StaffRegistration from './StaffRegistration';
import { exportToExcel, formatDataForExcel } from '../utils/excelUtils';
import { db } from '../firebase';
import { doc, collection } from 'firebase/firestore';
import { getDoc, getDocs, setDoc, deleteDoc } from '../auth/tenantFirestore';
import { saveBundle, setLocalBundle, filterBundleListForCompany } from '../utils/bundleSyncManager';
import { canWriteBundle, prepareSessionScope } from '../auth/sessionScope';
import StaffAccountLinkModal from './common/StaffAccountLinkModal';
import HelpTooltip from './common/HelpTooltip';
import { callAuth } from '../auth/client';
import {
  normalizeStaffWithRepresentative,
  isInitialSignupRepresentative,
  isCompanyAdminIdentity,
  mergeSafeCurrentUserAfterStaffEdit,
  buildSanitizedStaffSavePayload,
  isStaffSyncFallbackAllowedError,
  FULL_TENANT_ADMIN_PERMISSIONS
} from '../utils/tenantAdminUtils';
import './Staff.css';

const StaffManagement = ({ onClose, staffList = [], setStaffList, warehouses = [], setWarehouses, currentUser, setCurrentUser, staffZones, setStaffZones, staffJobTitles, setStaffJobTitles, logOperation }) => {
  const [draggedIndex, setDraggedIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [selectedStaffKeys, setSelectedStaffKeys] = useState([]);
  const [connectionRequests, setConnectionRequests] = useState([]);
  const [linkModal, setLinkModal] = useState({ open: false, mode: 'invite', targetStaff: null });
  const [pendingLinkingApplicant, setPendingLinkingApplicant] = useState(null);
  const [companyInfo, setCompanyInfo] = useState(() => {
    const canInferSelfRep = Boolean(
      currentUser &&
      currentUser.authRole !== 'tenant_staff' &&
      currentUser.role !== 'partner' &&
      currentUser.authRole !== 'platform_admin' &&
      !currentUser.isPlatformAdmin &&
      (
        currentUser.isRepresentative === true ||
        currentUser.authRole === 'tenant_admin' ||
        currentUser.isTenantAdmin === true ||
        currentUser.isCompanyAdmin === true ||
        currentUser.role === 'admin'
      )
    );
    return {
      companyId: currentUser?.companyId || '',
      ownerUid: canInferSelfRep ? (currentUser?.authUid || currentUser?.uid || '') : '',
      representativeEmail: currentUser?.representativeEmail || (canInferSelfRep ? (currentUser?.email || '') : ''),
      ceo: canInferSelfRep ? (currentUser?.name || '') : ''
    };
  });

  const getStaffKey = (s) => s?._docId || (s?.userId ? `uid_${s.userId}` : (s?.id ? `id_${s.id}` : `name_${s?.name}`));

  const fetchSeatSummary = useCallback(async () => {
    const cid = currentUser?.companyId;
    if (!cid || cid === 'linker_x_hq') return;
    try {
      const res = await callAuth('getCompanySeatSummary', { companyId: cid });
      const fetchedCompanyInfo = res?.companyInfo || companyInfo;
      if (res?.companyInfo) {
        setCompanyInfo(res.companyInfo);
      }
      if (Array.isArray(res?.staffStatuses) && typeof setStaffList === 'function') {
        setStaffList(prev => {
          if (!Array.isArray(prev)) return prev;
          const mapped = prev.map(item => {
            const match = res.staffStatuses.find(st =>
              (item?._docId && String(item._docId) === String(st._docId)) ||
              (item?.id && String(item.id) === String(st.id)) ||
              (item?.userId && String(item.userId) === String(st.userId))
            );
            if (!match) return item;
            const nextIsRep = Boolean(match.isRepresentative || item?.isRepresentative);
            const nextIsAdmin = Boolean(match.isCompanyAdmin || item?.isCompanyAdmin || nextIsRep);
            const nextEmail = item?.email || match.email || '';
            const nextLinkedUid = match.linkedUid ?? item?.linkedUid ?? null;
            const nextLinkedEmail = match.linkedEmail ?? item?.linkedEmail ?? null;
            const nextAccountStatus = match.accountStatus ?? item?.accountStatus ?? (nextLinkedUid ? 'linked' : 'unlinked');
            const nextMembershipStatus = match.membershipStatus ?? item?.membershipStatus;
            const nextResigned = match.resigned === true;
            const nextRole = match.role || item?.role || (nextIsAdmin ? 'admin' : 'staff');
            const nextAuthRole = match.authRole || item?.authRole || (nextIsAdmin ? 'tenant_admin' : 'tenant_staff');
            const nextJobTitle = nextIsRep ? (match.jobTitle || item?.jobTitle || '대표') : (item?.jobTitle || match.jobTitle || '사원');
            return {
              ...item,
              email: nextEmail,
              linkedUid: nextLinkedUid,
              linkedEmail: nextLinkedEmail,
              accountStatus: nextAccountStatus,
              ...(nextMembershipStatus !== undefined ? { membershipStatus: nextMembershipStatus } : {}),
              resigned: nextResigned,
              role: nextRole,
              authRole: nextAuthRole,
              isRepresentative: nextIsRep,
              isCompanyAdmin: nextIsAdmin,
              isMasterAdmin: Boolean(match.isMasterAdmin || item?.isMasterAdmin || nextIsRep),
              jobTitle: nextJobTitle
            };
          });
          const { list: normalized } = normalizeStaffWithRepresentative(mapped, fetchedCompanyInfo, currentUser);
          if (JSON.stringify(normalized) === JSON.stringify(prev)) return prev;
          return normalized;
        });
      }
    } catch (err) {
      console.warn('Mobile seat/companyInfo fetch fallback:', err?.message || err);
      let resolvedCompanyInfo = companyInfo;
      try {
        const compSnap = await getDoc(doc(db, 'companies', cid));
        if (compSnap?.exists?.()) {
          const cd = compSnap.data() || {};
          resolvedCompanyInfo = {
            companyId: cid,
            name: cd.name || cd.companyName || '',
            ceo: cd.ceo || companyInfo?.ceo || '',
            ownerUid: cd.ownerUid || companyInfo?.ownerUid || '',
            representativeEmail: cd.representativeEmail || cd.email || companyInfo?.representativeEmail || '',
            email: cd.email || companyInfo?.email || ''
          };
          setCompanyInfo(resolvedCompanyInfo);
        }
      } catch {}
      if (typeof setStaffList === 'function') {
        setStaffList(prev => {
          const { list: normalized } = normalizeStaffWithRepresentative(prev || [], resolvedCompanyInfo, currentUser);
          if (JSON.stringify(normalized) === JSON.stringify(prev)) return prev;
          return normalized;
        });
      }
    }
  }, [currentUser, setStaffList]);

  const fetchConnectionRequests = useCallback(async () => {
    try {
      const cid = currentUser?.companyId;
      if (!cid) return;
      const reqs = await callAuth('listStaffConnectionRequests', { companyId: cid });
      if (Array.isArray(reqs)) {
        setConnectionRequests(reqs);
      }
    } catch (err) {
      console.warn('Failed to fetch staff connection requests:', err);
    }
  }, [currentUser?.companyId]);

  useEffect(() => {
    fetchConnectionRequests();
    fetchSeatSummary();
  }, [fetchConnectionRequests, fetchSeatSummary]);

  const handleOpenInviteModal = (staff) => {
    setLinkModal({ open: true, mode: 'invite', targetStaff: staff });
  };

  const handleOpenRequestsModal = () => {
    setLinkModal({ open: true, mode: 'requests', targetStaff: null });
  };

  const handleOpenRegistrationWithApplicant = (applicant) => {
    setPendingLinkingApplicant(applicant);
    setEditingStaff({
      name: applicant.applicantName || '',
      email: applicant.applicantEmail,
      jobTitle: '사원',
      warehouse: warehouses.find(w => w.isMain)?.name || warehouses[0]?.name || '창고'
    });
    setLinkModal({ open: false, mode: 'invite', targetStaff: null });
    setIsRegistrationOpen(true);
  };

  const handleRevokeStaff = async (staff) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    if (isInitialSignupRepresentative(staff, companyInfo)) {
      alert('최초 가입 대표 관리자 계정은 퇴사 처리(접근 해제)할 수 없습니다.');
      return;
    }
    if (!window.confirm(`정말 [${staff.name}] 직원의 계정 연결을 해제하고 퇴사 처리하시겠습니까?\n\n※ 해당 계정의 로그인 접근 권한은 즉시 차단되며, 기존 상차·전표 등 업무 기록은 보존됩니다.`)) {
      return;
    }

    try {
      const cid = currentUser?.companyId;
      if (!cid) {
        alert('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
        return;
      }
      await callAuth('revokeStaffAccess', {
        companyId: cid,
        staffId: staff.id,
        uid: staff.linkedUid
      });

      const staffKey = getStaffKey(staff);
      const nextStaffList = filterBundleListForCompany(cid, 'staffList', (staffList || []).map(s => {
        if (getStaffKey(s) === staffKey) {
          return {
            ...s,
            companyId: cid,
            accountStatus: 'unlinked',
            linkedUid: null,
            linkedEmail: null,
            resigned: true,
            resignedAt: new Date().toISOString()
          };
        }
        return s;
      }));
      if (setStaffList) setStaffList(withoutSecrets(nextStaffList));
      await saveBundle(cid, 'staffList', nextStaffList);
      localStorage.setItem(`staffList_${cid}`, JSON.stringify(nextStaffList));

      alert(`[${staff.name}] 직원의 로그인 계정 연결이 해제(퇴사 처리)되었습니다.`);
    } catch (err) {
      alert('계정 연결 해제 실패: ' + (err.message || '오류가 발생했습니다.'));
    }
  };

  const hasWritePermission = () => {
    return (
      isCompanyAdminIdentity(currentUser, companyInfo) ||
      (Boolean(currentUser?.isPlatformAdmin) && Boolean(currentUser?.isPlatformSupportMode))
    );
  };

  const [isRegistrationOpen, setIsRegistrationOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState(null);

  // 컴포넌트 마운트 시 Firestore staffList 컬렉션에서 원격 데이터를 직접 조회하여 누락/변경된 직원 자동 동기화
  useEffect(() => {
    let isMounted = true;
    const syncFirestoreStaff = async () => {
      try {
        const companyId = currentUser?.companyId;
        if (!companyId || !db) return;
        const colRef = collection(db, 'companies', companyId, 'staffList');
        const snap = await getDocs(colRef);
        const currentScopedList = filterBundleListForCompany(companyId, 'staffList', staffList || []);
        if (!snap.empty && isMounted) {
          const remoteList = filterBundleListForCompany(
            companyId,
            'staffList',
            snap.docs.map(d => ({
              ...d.data(),
              _docId: d.id,
              id: d.data().id ?? (isNaN(Number(d.id)) ? d.id : Number(d.id))
            }))
          );

          const getStaffKey = (s) => {
            if (s.userId && String(s.userId).trim()) return `uid_${String(s.userId).trim()}`;
            if (s.id !== undefined && s.id !== null && String(s.id).trim()) return `id_${String(s.id).trim()}`;
            if (s._docId) {
              const docIdStr = String(s._docId);
              if (docIdStr.includes('_')) {
                return `uid_${docIdStr.split('_').slice(1).join('_')}`;
              }
              return `doc_${docIdStr}`;
            }
            return `name_${String(s.name || '')}_${String(s.phone || '')}`;
          };

          const mergedMap = new Map();
          currentScopedList.forEach(s => {
            mergedMap.set(getStaffKey(s), s);
          });
          remoteList.forEach(s => {
            const key = getStaffKey(s);
            const existing = mergedMap.get(key);
            if (existing) {
              const isExistingNewer = !existing._isSynthesizedRep && (
                (existing.updatedAt && s.updatedAt)
                  ? existing.updatedAt >= s.updatedAt
                  : Boolean(existing.updatedAt)
              );
              mergedMap.set(key, isExistingNewer ? { ...s, ...existing, _docId: s._docId, companyId } : { ...existing, ...s, companyId });
            } else {
              mergedMap.set(key, { ...s, companyId });
            }
          });

          const mergedList = filterBundleListForCompany(companyId, 'staffList', Array.from(mergedMap.values()));
          const { list: normalizedList } = normalizeStaffWithRepresentative(mergedList, companyInfo, currentUser);
          if (normalizedList.length !== (staffList || []).length || JSON.stringify(normalizedList) !== JSON.stringify(staffList)) {
            if (setStaffList) setStaffList(withoutSecrets(normalizedList));
            await saveBundle(companyId, 'staffList', normalizedList);
            localStorage.setItem(`staffList_${companyId}`, JSON.stringify(normalizedList));
          }
        } else if (snap.empty && isMounted && companyId && companyId !== 'linker_x_hq') {
          const { list: normalizedScoped, changed: scopedChanged } = normalizeStaffWithRepresentative(
            currentScopedList,
            companyInfo,
            currentUser
          );
          if (normalizedScoped.length > 0) {
            if (scopedChanged || normalizedScoped.length !== (staffList || []).length || JSON.stringify(normalizedScoped) !== JSON.stringify(staffList)) {
              if (setStaffList) setStaffList(withoutSecrets(normalizedScoped));
              await saveBundle(companyId, 'staffList', normalizedScoped);
              localStorage.setItem(`staffList_${companyId}`, JSON.stringify(normalizedScoped));
            }
            const repItem = normalizedScoped.find(s => s.isRepresentative);
            if (repItem) {
              try {
                await setDoc(doc(db, 'companies', companyId, 'staffList', String(repItem._docId || repItem.id)), withoutSecrets(repItem), { merge: true });
              } catch {}
            }
          }
        }
      } catch (err) {
        console.warn('Auto sync staff failed:', err);
      }
    };

    syncFirestoreStaff();
    return () => { isMounted = false; };
  }, [currentUser?.companyId]);

  const handleOpenRegistration = () => {
    setEditingStaff(null);
    setIsRegistrationOpen(true);
  };

  const handleEditStaff = (staff) => {
    setEditingStaff(staff);
    setIsRegistrationOpen(true);
  };

  const handleSaveStaff = async (staffData, isCloning = false) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return false;
    }
    try {
      const companyId = currentUser?.companyId;
      if (!companyId) {
        alert('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
        return false;
      }
      if (!canWriteBundle(companyId, 'staffList')) {
        alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
        return false;
      }
      const isNewStaff = isCloning || !editingStaff;
      const { finalData, targetDocId, trimmedUserId } = buildSanitizedStaffSavePayload(
        companyId,
        editingStaff,
        staffData,
        isNewStaff,
        withoutSecrets
      );

      // 1. Direct Firestore subcollection document write (for login lookup)
      let staffDocSaved = false;
      let remoteSyncErrMsg = '';
      try {
        const staffDocRef = doc(db, 'companies', companyId, 'staffList', targetDocId);
        await Promise.race([
          setDoc(staffDocRef, withoutSecrets(finalData), { merge: true }).then(() => {
            staffDocSaved = true;
          }),
          new Promise(r => setTimeout(r, 8000))
        ]);
      } catch (staffDocErr) {
        remoteSyncErrMsg = staffDocErr?.message || String(staffDocErr || '');
        console.warn('Firestore staffList individual doc write warning:', staffDocErr);
      }

      // 1-1. 창고 관리자 양방향 동기화 (테넌트 번들 경유 · 창고 오류가 직원 저장을 막지 않도록 독립 처리)
      if (Array.isArray(warehouses) && warehouses.length > 0) {
        try {
          const nowIso = new Date().toISOString();
          let hasWarehouseUpdates = false;
          const nextWarehouses = warehouses.map(w => {
            if (staffData.warehouse) {
              if (w.name === staffData.warehouse && w.manager !== staffData.name) {
                hasWarehouseUpdates = true;
                return { ...w, manager: staffData.name, updatedAt: nowIso };
              }
              if (w.name !== staffData.warehouse && w.manager === staffData.name) {
                hasWarehouseUpdates = true;
                return { ...w, manager: '', updatedAt: nowIso };
              }
            } else if (w.manager === staffData.name) {
              hasWarehouseUpdates = true;
              return { ...w, manager: '', updatedAt: nowIso };
            }
            return w;
          });

          if (hasWarehouseUpdates) {
            const safeWarehouses = withoutSecrets(filterBundleListForCompany(companyId, 'warehouses', nextWarehouses));
            await saveBundle(companyId, 'warehouses', safeWarehouses);
            if (setWarehouses) setWarehouses(safeWarehouses);
            localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(safeWarehouses));
          }
        } catch (whErr) {
          console.warn('Warehouse manager sync warning:', whErr);
        }
      }

      // 2. Reliable matching helper to filter out the old staff
      const isSameStaff = (s) => {
        if (targetDocId && s._docId && String(s._docId) === String(targetDocId)) return true;
        if (editingStaff?._docId && s._docId && String(s._docId) === String(editingStaff._docId)) return true;
        if (editingStaff?.id !== undefined && editingStaff?.id !== null && s.id !== undefined && s.id !== null && String(s.id) === String(editingStaff.id)) return true;
        if (finalData?.id !== undefined && finalData?.id !== null && s.id !== undefined && s.id !== null && String(s.id) === String(finalData.id)) return true;
        if (editingStaff?.userId && s.userId && String(s.userId).trim() === String(editingStaff.userId).trim()) return true;
        if (trimmedUserId && s.userId && String(s.userId).trim() === String(trimmedUserId).trim()) return true;
        return false;
      };

      const currentList = filterBundleListForCompany(companyId, 'staffList', staffList || []);
      const filtered = isNewStaff ? currentList : currentList.filter(s => !isSameStaff(s));
      const safeNextStaffList = withoutSecrets(filterBundleListForCompany(companyId, 'staffList', [...filtered, finalData]));

      if (setStaffList) setStaffList(safeNextStaffList);
      setLocalBundle(companyId, 'staffList', safeNextStaffList);
      localStorage.setItem(`staffList_${companyId}`, JSON.stringify(safeNextStaffList));

      const curEmailLow = currentUser?.email ? String(currentUser.email).toLowerCase().trim() : '';
      const editEmailLow = editingStaff?.email ? String(editingStaff.email).toLowerCase().trim() : '';
      const finalEmailLow = finalData.email ? String(finalData.email).toLowerCase().trim() : '';
      const isEditingSelf = Boolean(currentUser && (
        (finalData.linkedUid && currentUser.authUid && finalData.linkedUid === currentUser.authUid) ||
        (editingStaff?.userId && currentUser.userId === String(editingStaff.userId).trim()) ||
        (trimmedUserId && currentUser.userId === trimmedUserId) ||
        (curEmailLow && ((editEmailLow && editEmailLow === curEmailLow) || (finalEmailLow && finalEmailLow === curEmailLow))) ||
        (editingStaff?.name && currentUser.name === editingStaff.name) ||
        (finalData.name && currentUser.name === finalData.name) ||
        (editingStaff?.id && String(currentUser.id) === String(editingStaff.id)) ||
        (finalData.id && String(currentUser.id) === String(finalData.id)) ||
        (editingStaff && isInitialSignupRepresentative(editingStaff, companyInfo) && isCompanyAdminIdentity(currentUser, companyInfo))
      ));
      if (isEditingSelf) {
        if (currentUser?.legacyId && String(currentUser.legacyId).trim() && String(currentUser.legacyId).trim() !== String(targetDocId)) {
          try {
            const legacyStaffRef = doc(db, 'companies', companyId, 'staffList', String(currentUser.legacyId).trim());
            await setDoc(legacyStaffRef, withoutSecrets(finalData), { merge: true });
            staffDocSaved = true;
          } catch (legacyErr) {
            console.warn('Legacy staffList doc sync warning:', legacyErr);
          }
        }
        const updatedUser = mergeSafeCurrentUserAfterStaffEdit(currentUser, finalData, companyInfo);
        if (setCurrentUser) setCurrentUser(updatedUser);
        localStorage.setItem('currentUser', JSON.stringify(updatedUser));
        prepareSessionScope(updatedUser).catch(() => {});
      }

      if (isInitialSignupRepresentative(finalData, companyInfo) && finalData.name) {
        try {
          setCompanyInfo(prev => (prev ? { ...prev, ceo: finalData.name, representative: finalData.name } : prev));
          await setDoc(doc(db, 'companies', companyId), { ceo: finalData.name, updatedAt: finalData.updatedAt }, { merge: true });
        } catch (compErr) {
          console.warn('Company CEO sync warning:', compErr);
        }
        try {
          const storedCompanies = JSON.parse(localStorage.getItem('dev_companies') || '[]');
          if (Array.isArray(storedCompanies)) {
            const updatedCompanies = storedCompanies.map(c =>
              c && c.id === companyId ? { ...c, ceo: finalData.name, representative: finalData.name } : c
            );
            localStorage.setItem('dev_companies', JSON.stringify(updatedCompanies));
          }
        } catch (e) {}
      }

      let bundleSaved = false;
      try {
        await saveBundle(companyId, 'staffList', safeNextStaffList);
        bundleSaved = true;
      } catch (bundleErr) {
        if (isStaffSyncFallbackAllowedError(bundleErr)) {
          remoteSyncErrMsg = bundleErr?.message || remoteSyncErrMsg || '원격 서버 동기화 실패';
          console.warn('[StaffManagement] Remote staffList bundle sync deferred (local saved):', bundleErr?.message || bundleErr);
        } else {
          throw bundleErr;
        }
      }

      if (!isNewStaff && finalData.linkedUid && finalData.linkedUid !== currentUser?.authUid) {
        const nowAdmin = isCompanyAdminIdentity(finalData, companyInfo);
        try {
          await callAuth('updateMembership', {
            companyId,
            uid: finalData.linkedUid,
            status: 'active',
            targetRole: nowAdmin ? 'tenant_admin' : 'tenant_staff',
            permissions: finalData.permissions || {}
          });
          fetchSeatSummary();
        } catch (memErr) {
          console.warn('Mobile membership role sync warning:', memErr);
          alert('직원 카드는 저장되었으나 서버 권한 동기화에 실패했습니다: ' + (memErr?.message || ''));
        }
      }

      if (logOperation) {
        try {
          await logOperation({
            category: isNewStaff ? '등록' : '수정',
            subCategory: '직원',
            type: isNewStaff ? '등록' : '수정',
            title: `직원 ${isNewStaff ? '등록' : '수정'}: ${finalData.name || '직원'}`,
            detail: `직원명: ${finalData.name || '-'} | 직책: ${finalData.jobTitle || '-'} | 창고: ${finalData.warehouse || '-'} | 아이디: ${finalData.userId || '-'}`,
            user: currentUser?.name || '관리자',
            targetId: String(finalData.id || targetDocId)
          });
        } catch (logErr) {
          console.warn('Staff operation log warning:', logErr);
        }
      }

      const preLinkEmail = String(finalData.email || finalData.invitationEmail || '').trim().toLowerCase();
      const shouldAutoInvite = Boolean(
        !pendingLinkingApplicant &&
        !finalData.linkedUid &&
        preLinkEmail &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(preLinkEmail)
      );

      if (pendingLinkingApplicant) {
        try {
          await callAuth('connectStaffAccount', {
            companyId,
            staffId: finalData.id || targetDocId,
            docId: targetDocId,
            applicantUid: pendingLinkingApplicant.uid,
            applicantEmail: pendingLinkingApplicant.applicantEmail,
            permissions: finalData.permissions || {}
          });
          finalData.accountStatus = 'linked';
          finalData.linkedUid = pendingLinkingApplicant.uid;
          finalData.linkedEmail = pendingLinkingApplicant.applicantEmail;
          finalData.linkedAt = new Date().toISOString();
          setPendingLinkingApplicant(null);
          fetchConnectionRequests();
          alert(`신규 직원 [${finalData.name}] 카드가 등록되었으며, [${pendingLinkingApplicant.applicantEmail}] 계정과 연결되었습니다.`);
        } catch (linkErr) {
          console.warn('Auto connect staff account warning:', linkErr);
          alert('직원 저장은 완료되었으나 계정 연결 중 오류가 발생했습니다: ' + (linkErr.message || ''));
        }
      } else if (shouldAutoInvite) {
        try {
          await callAuth('createStaffInvitation', {
            companyId,
            companyName: companyInfo?.name || currentUser?.companyName || companyId,
            targetEmail: preLinkEmail,
            staffName: finalData.name,
            staffId: finalData.id ?? targetDocId,
            docId: targetDocId,
            phone: finalData.phone || '',
            targetRole: isCompanyAdminIdentity(finalData, companyInfo) ? 'tenant_admin' : 'tenant_staff',
            permissions: finalData.permissions || {}
          });
          finalData.accountStatus = 'invited';
          finalData.email = preLinkEmail;
          finalData.invitationEmail = preLinkEmail;
          const invitedList = safeNextStaffList.map(s =>
            isSameStaff(s) ? { ...s, accountStatus: 'invited', email: preLinkEmail, invitationEmail: preLinkEmail } : s
          );
          if (setStaffList) setStaffList(invitedList);
          setLocalBundle(companyId, 'staffList', invitedList);
          localStorage.setItem(`staffList_${companyId}`, JSON.stringify(invitedList));
          fetchSeatSummary();
          alert(
            `직원 정보가 저장되었으며 [${preLinkEmail}] 자동 연결이 예약되었습니다.\n` +
            '해당 이메일로 회원가입 후 이메일 인증을 완료하면 자동으로 회사에 연결되어 바로 로그인됩니다.'
          );
        } catch (invErr) {
          console.warn('Auto staff invitation warning:', invErr);
          alert(`직원 정보는 저장되었으나 이메일 자동 연결 예약에 실패했습니다: ${invErr?.message || ''}`);
        }
      } else if (!staffDocSaved && !bundleSaved) {
        alert('현재 화면에는 반영되었으나 서버 동기화에 실패했습니다: ' + (remoteSyncErrMsg || '네트워크 또는 권한을 확인해 주세요.') + '\n재로그인 시 복원되므로 연결을 확인한 뒤 다시 저장해 주세요.');
      } else {
        alert(isNewStaff ? '신규 직원이 성공적으로 등록되었습니다.' : '직원 정보 수정이 완료되었습니다.');
      }
      setIsRegistrationOpen(false);
      setEditingStaff(null);
      return true;
    } catch (err) {
      console.error('Staff save error:', err);
      alert('직원 정보 저장 중 오류가 발생했습니다: ' + (err.message || ''));
      return false;
    }
  };

  const handleDeleteStaff = async (staffOrId, skipConfirm = false) => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return false;
    }
    if (!skipConfirm) {
      if (!window.confirm('정말 이 직원을 삭제하시겠습니까?')) return false;
    }
    try {
      const companyId = currentUser?.companyId;
      if (!companyId) {
        alert('회사 정보를 확인할 수 없습니다. 다시 로그인해 주세요.');
        return;
      }
      const staff = typeof staffOrId === 'object' ? staffOrId : staffList.find(s => String(s.id) === String(staffOrId));
      if (isInitialSignupRepresentative(staff, companyInfo)) {
        if (!skipConfirm) {
          alert('최초 가입 대표 관리자 계정은 삭제할 수 없습니다.');
        }
        return false;
      }

      const docIdsToDelete = new Set();
      if (staff?._docId) docIdsToDelete.add(staff._docId);
      if (staff?.userId) docIdsToDelete.add(`${companyId}_${staff.userId}`);
      if (staff?.id) docIdsToDelete.add(String(staff.id));
      if (typeof staffOrId === 'string') docIdsToDelete.add(staffOrId);

      for (const dId of docIdsToDelete) {
        if (dId) {
          try {
            await deleteDoc(doc(db, 'companies', companyId, 'staffList', dId));
          } catch (delErr) {
            console.warn('Staff doc delete warning:', delErr);
          }
        }
      }

      // 담당 창고가 있다면 창고 관리자 해제 (테넌트 번들 경유 · 독립 try/catch)
      if (staff?.name && Array.isArray(warehouses) && warehouses.length > 0) {
        try {
          const nowIso = new Date().toISOString();
          let hasWhUpdates = false;
          const nextWarehouses = warehouses.map(w => {
            if (w.manager === staff.name) {
              hasWhUpdates = true;
              return { ...w, manager: '', updatedAt: nowIso };
            }
            return w;
          });
          if (hasWhUpdates) {
            const safeWarehouses = withoutSecrets(filterBundleListForCompany(companyId, 'warehouses', nextWarehouses));
            await saveBundle(companyId, 'warehouses', safeWarehouses);
            if (setWarehouses) setWarehouses(safeWarehouses);
            localStorage.setItem(`warehouses_${companyId}`, JSON.stringify(safeWarehouses));
          }
        } catch (whDelErr) {
          console.warn('Warehouse manager clear warning:', whDelErr);
        }
      }

      const isTargetStaff = (s) => {
        if (staff?._docId && s._docId && String(s._docId) === String(staff._docId)) return true;
        if (staff?.id !== undefined && staff?.id !== null && s.id !== undefined && s.id !== null && String(s.id) === String(staff.id)) return true;
        if (staff?.userId && s.userId && String(s.userId) === String(staff.userId)) return true;
        if (typeof staffOrId === 'string' && (String(s.id) === staffOrId || s._docId === staffOrId)) return true;
        return false;
      };

      const nextStaffList = filterBundleListForCompany(companyId, 'staffList', (staffList || []).filter(s => !isTargetStaff(s)));
      if (setStaffList) setStaffList(withoutSecrets(nextStaffList));
      await saveBundle(companyId, 'staffList', nextStaffList);
      localStorage.setItem(`staffList_${companyId}`, JSON.stringify(nextStaffList));

      if (logOperation) {
        await logOperation({
          category: '삭제',
          subCategory: '직원',
          type: '삭제',
          title: `직원 삭제: ${staff?.name || '직원'}`,
          detail: `직원명: ${staff?.name || '-'} | 직책: ${staff?.jobTitle || '-'} | 창고: ${staff?.warehouse || '-'} | 아이디: ${staff?.userId || '-'}`,
          user: currentUser?.name || '관리자',
          targetId: String(staff?.id || staffOrId)
        });
      }
      if (!skipConfirm) {
        alert('직원이 성공적으로 삭제되었습니다.');
      }
      return true;
    } catch (err) {
      console.error('Staff delete error:', err);
      if (!skipConfirm) {
        alert('직원 삭제 중 오류가 발생했습니다: ' + (err.message || ''));
      }
      return false;
    }
  };

  const handleDeleteSelectedStaff = async () => {
    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정/삭제 권한이 없습니다.');
      return;
    }
    const targets = filteredStaffList.filter(s => selectedStaffKeys.includes(getStaffKey(s)));
    if (targets.length === 0) {
      alert('삭제할 직원을 선택해주세요.');
      return;
    }
    if (!window.confirm(`선택한 ${targets.length}명의 직원을 정말 삭제하시겠습니까?\n(${targets.map(s => s.name).join(', ')})`)) {
      return;
    }
    for (const staff of targets) {
      await handleDeleteStaff(staff, true);
    }
    setSelectedStaffKeys([]);
    alert(`선택한 ${targets.length}명의 직원이 성공적으로 삭제되었습니다.`);
  };

  const sortStaffList = (list) => {
    const cid = currentUser?.companyId;
    const baseList = cid ? filterBundleListForCompany(cid, 'staffList', list || []) : (list || []);
    const { list: enrichedList } = normalizeStaffWithRepresentative(baseList, companyInfo, currentUser);
    return [...enrichedList].sort((a, b) => {
      const seqA = a.sequence !== undefined && a.sequence !== null && String(a.sequence).trim() !== '' ? a.sequence : null;
      const seqB = b.sequence !== undefined && b.sequence !== null && String(b.sequence).trim() !== '' ? b.sequence : null;

      if (seqA !== null && seqB !== null) {
        const numA = Number(seqA);
        const numB = Number(seqB);
        if (!isNaN(numA) && !isNaN(numB)) {
          if (numA !== numB) return numA - numB;
        } else {
          const comp = String(seqA).localeCompare(String(seqB), 'ko', { numeric: true });
          if (comp !== 0) return comp;
        }
      } else if (seqA !== null && seqB === null) {
        return -1;
      } else if (seqA === null && seqB !== null) {
        return 1;
      }

      const isAdminA = a.role === 'super_admin' || a.role === 'admin' || a.userId === 'admin' || a.jobTitle === '관리자' || a.jobTitle === '대표이사' || a.jobTitle === '대표';
      const isAdminB = b.role === 'super_admin' || b.role === 'admin' || b.userId === 'admin' || b.jobTitle === '관리자' || b.jobTitle === '대표이사' || b.jobTitle === '대표';

      if (isAdminA && !isAdminB) return -1;
      if (!isAdminA && isAdminB) return 1;

      const nameA = a.name || '';
      const nameB = b.name || '';
      return String(nameA).localeCompare(String(nameB), 'ko');
    });
  };

  const sortedStaffList = sortStaffList(staffList);

  const reorderAndSave = async (newList, targetName, newIndex) => {
    // 새 위치에 따라 순번(sequence)을 1부터 순차적으로 재할당
    const reorderedList = newList.map((item, idx) => ({
      ...item,
      sequence: idx + 1,
      updatedAt: new Date().toISOString()
    }));

    setDraggedIndex(null);
    setDragOverIndex(null);

    // 1. 테넌트 서버 번들 우선 저장 후 상태·로컬 동기화
    const companyId = currentUser?.companyId;
    if (!companyId) return;
    try {
      const safeReordered = withoutSecrets(filterBundleListForCompany(companyId, 'staffList', reorderedList));
      await saveBundle(companyId, 'staffList', safeReordered);
      if (setStaffList) setStaffList(safeReordered);
      localStorage.setItem(`staffList_${companyId}`, JSON.stringify(safeReordered));
    } catch (err) {
      console.error('Staff reorder save error:', err);
      alert('직원 순서 변경 저장 중 오류가 발생했습니다: ' + (err?.message || ''));
      return;
    }

    setSaveSuccessMsg(`순서 및 순번이 변경되었습니다. (${targetName} ➔ ${newIndex + 1}번)`);
    setTimeout(() => setSaveSuccessMsg(''), 2500);
  };

  // Drag and Drop
  const handleDrop = async (targetIndex) => {
    if (draggedIndex === null || draggedIndex === undefined || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정 권한이 없습니다.');
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const currentList = [...sortedStaffList];
    const [movedItem] = currentList.splice(draggedIndex, 1);
    currentList.splice(targetIndex, 0, movedItem);

    await reorderAndSave(currentList, movedItem.name, targetIndex);
  };

  // Button-based Move (위/아래 한 칸 이동)
  const handleMove = async (currentIndex, direction) => {
    const targetIndex = currentIndex + direction;
    if (targetIndex < 0 || targetIndex >= sortedStaffList.length) return;

    if (!hasWritePermission()) {
      alert('마스터 데이터의 수정 권한이 없습니다.');
      return;
    }

    const currentList = [...sortedStaffList];
    const [movedItem] = currentList.splice(currentIndex, 1);
    currentList.splice(targetIndex, 0, movedItem);

    await reorderAndSave(currentList, movedItem.name, targetIndex);
  };

  const handleExcelExport = () => {
    const columnMap = {
      sequence: '순번',
      name: '성명',
      jobTitle: '직위',
      phone: '전화번호',
      hireDate: '입사일',
      warehouse: '담당창고',
      email: '이메일',
      memo: '메모'
    };
    const formattedData = formatDataForExcel(sortStaffList(staffList), columnMap);
    exportToExcel(formattedData, '직원명단');
  };

  const [searchTerm, setSearchTerm] = useState('');

  const filteredStaffList = sortStaffList(staffList.filter(s => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (s.name && s.name.toLowerCase().includes(term)) ||
           (s.phone && s.phone.includes(term)) ||
           (s.jobTitle && s.jobTitle.toLowerCase().includes(term)) ||
           (s.warehouse && s.warehouse.toLowerCase().includes(term));
  }));

  return (
    <>
      <WindowModal title="직원관리" onClose={onClose} width="100%">
        <div style={{ padding: '10px' }}>
          {/* Header */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'nowrap', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <UserPlus color="#3b82f6" size={18} strokeWidth={2.2} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#1e293b', margin: 0, whiteSpace: 'nowrap' }}>직원 관리</h2>
                <HelpTooltip
                  title="직원 관리 안내"
                  text="직원 정보 및 담당 창고를 관리합니다. 드래그나 ▲▼ 버튼으로 직원 순서를 변경할 수 있습니다."
                />
              </div>
            </div>
            
            <div style={{ display: 'flex', gap: '5px', alignItems: 'center' }}>
              {selectedStaffKeys.length > 0 && (
                <button 
                  onClick={handleDeleteSelectedStaff}
                  style={{ display: 'flex', alignItems: 'center', gap: '3px', padding: '6px 8px', fontSize: '0.74rem', fontWeight: 700, borderRadius: '6px', border: '1px solid #fca5a5', background: '#fee2e2', color: '#dc2626', cursor: 'pointer', whiteSpace: 'nowrap' }}
                >
                  <Trash2 size={13} /> 선택 삭제 ({selectedStaffKeys.length}명)
                </button>
              )}
              <button 
                onClick={handleOpenRegistration}
                style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '6px 10px', fontSize: '0.75rem', fontWeight: 700, borderRadius: '6px', border: 'none', background: '#3b82f6', color: '#fff', cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: '0 2px 4px rgba(59, 130, 246, 0.2)' }}
              >
                <Plus size={14} /> 직원 추가
              </button>
            </div>
          </div>

          {/* Toast Notification */}
          {saveSuccessMsg && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: '#ecfdf5',
              color: '#065f46',
              border: '1px solid #a7f3d0',
              borderRadius: '6px',
              padding: '6px 10px',
              marginBottom: '10px',
              fontSize: '0.78rem',
              fontWeight: 700
            }}>
              <CheckCircle2 size={14} color="#059669" />
              <span>{saveSuccessMsg}</span>
            </div>
          )}

          {/* 직원 계정 연결 요청 알림 배너 */}
          {connectionRequests.length > 0 && (
            <div style={{
              margin: '0 0 10px 0',
              padding: '8px 12px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#92400e', fontWeight: 700, fontSize: '0.78rem' }}>
                <AlertCircle size={15} color="#d97706" />
                <span>직원 계정 연결 요청 ({connectionRequests.length}건)</span>
              </div>
              <button
                type="button"
                onClick={handleOpenRequestsModal}
                style={{
                  padding: '5px 10px',
                  backgroundColor: '#d97706',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 700,
                  fontSize: '0.74rem',
                  cursor: 'pointer'
                }}
              >
                확인 및 연결
              </button>
            </div>
          )}

          {/* Search Bar */}
          <div style={{ position: 'relative', marginBottom: '8px' }}>
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="직원 성명, 직위, 전화번호, 담당창고 검색"
              style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.82rem', outline: 'none', background: '#f8fafc' }}
            />
          </div>

          {/* Select All Checkbox Header */}
          {filteredStaffList.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px 6px', fontSize: '0.78rem', color: '#64748b' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={filteredStaffList.length > 0 && selectedStaffKeys.length === filteredStaffList.length}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedStaffKeys(filteredStaffList.map(getStaffKey));
                    } else {
                      setSelectedStaffKeys([]);
                    }
                  }}
                />
                <span>전체 선택 ({selectedStaffKeys.length}/{filteredStaffList.length}명)</span>
              </label>
            </div>
          )}

          {/* Mobile Staff Card List */}
          <div className="staff-card-list" style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
            {filteredStaffList.length === 0 ? (
              <div style={{
                padding: '36px 16px', textAlign: 'center', backgroundColor: '#f8fafc',
                borderRadius: '10px', border: '1px dashed #cbd5e1', color: '#94a3b8',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px'
              }}>
                <UserPlus size={28} color="#94a3b8" />
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#475569' }}>등록된 직원이 없습니다.</div>
                <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>우측 상단의 '+ 직원 추가' 버튼을 눌러 직원을 등록하세요.</div>
              </div>
            ) : filteredStaffList.map((staff, index) => {
              const isDragging = draggedIndex === index;
              const isDragOver = dragOverIndex === index;
              const staffKey = getStaffKey(staff);
              const isChecked = selectedStaffKeys.includes(staffKey);
              return (
                <div 
                  key={staff._docId || (staff.userId ? `user_${staff.userId}` : (staff.id ? `id_${staff.id}` : `staff_${index}`))} 
                  draggable={!searchTerm}
                  onDragStart={(e) => {
                    if (searchTerm) return;
                    e.dataTransfer.effectAllowed = 'move';
                    setDraggedIndex(index);
                  }}
                  onDragOver={(e) => {
                    if (searchTerm) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDrop={(e) => {
                    if (searchTerm) return;
                    e.preventDefault();
                    handleDrop(index);
                  }}
                  onDragEnd={() => {
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  style={{
                    backgroundColor: isDragOver ? '#eff6ff' : (isChecked ? '#f0f9ff' : '#ffffff'),
                    border: isDragOver ? '1.5px solid #3b82f6' : (isChecked ? '1.5px solid #93c5fd' : '1px solid #e2e8f0'),
                    borderRadius: '10px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                    opacity: isDragging ? 0.35 : 1,
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStaffKeys(prev => [...prev, staffKey]);
                          } else {
                            setSelectedStaffKeys(prev => prev.filter(k => k !== staffKey));
                          }
                        }}
                        style={{ cursor: 'pointer', margin: 0 }}
                      />
                      {/* Drag Handle & Sequence */}
                      {!searchTerm && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', cursor: 'grab' }}>
                          <GripVertical size={14} color="#94a3b8" />
                        </div>
                      )}
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#3b82f6', background: '#eff6ff', padding: '2px 6px', borderRadius: '4px' }}>
                        #{staff.sequence || (index + 1)}
                      </span>
                      {/* Move Up/Down buttons for touch devices */}
                      {!searchTerm && (
                        <div style={{ display: 'inline-flex', gap: '2px', marginLeft: '2px' }}>
                          <button
                            type="button"
                            onClick={() => handleMove(index, -1)}
                            disabled={index === 0}
                            style={{
                              padding: '2px 4px',
                              borderRadius: '4px',
                              border: '1px solid #cbd5e1',
                              background: '#f8fafc',
                              color: index === 0 ? '#cbd5e1' : '#475569',
                              cursor: index === 0 ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                            title="위로 이동"
                          >
                            <ChevronUp size={11} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMove(index, 1)}
                            disabled={index === filteredStaffList.length - 1}
                            style={{
                              padding: '2px 4px',
                              borderRadius: '4px',
                              border: '1px solid #cbd5e1',
                              background: '#f8fafc',
                              color: index === filteredStaffList.length - 1 ? '#cbd5e1' : '#475569',
                              cursor: index === filteredStaffList.length - 1 ? 'not-allowed' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}
                            title="아래로 이동"
                          >
                            <ChevronDown size={11} />
                          </button>
                        </div>
                      )}
                      <span style={{ fontWeight: 800, fontSize: '0.98rem', color: '#1e293b', marginLeft: '4px' }}>
                        {staff.name}
                      </span>
                      <span style={{ fontSize: '0.7rem', backgroundColor: isInitialSignupRepresentative(staff, companyInfo) ? '#dbeafe' : '#f1f5f9', color: isInitialSignupRepresentative(staff, companyInfo) ? '#1d4ed8' : '#475569', padding: '2px 7px', borderRadius: '4px', fontWeight: 700 }}>
                        {staff.jobTitle || '사원'}
                      </span>
                      {!isInitialSignupRepresentative(staff, companyInfo) && isCompanyAdminIdentity(staff, companyInfo) ? (
                        <span style={{ fontSize: '0.66rem', fontWeight: 800, padding: '2px 6px', borderRadius: '999px', background: '#f0fdf4', color: '#15803d', border: '1px solid #86efac' }}>
                          🛡️ 관리자 ID
                        </span>
                      ) : null}
                      {staff.accountStatus === 'linked' ? (
                        <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0', display: 'inline-flex', alignItems: 'center', gap: '3px' }} title={staff.linkedEmail || '연결됨'}>
                          <UserCheck size={11} /> 연결 완료
                        </span>
                      ) : staff.accountStatus === 'invited' ? (
                        <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', display: 'inline-flex', alignItems: 'center', gap: '3px' }} title={staff.invitationEmail || '초대중'}>
                          <Clock size={11} /> 초대 발송
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.68rem', fontWeight: 600, padding: '2px 6px', borderRadius: '4px', background: '#f1f5f9', color: '#94a3b8' }}>
                          미연결
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '5px' }}>
                      {staff.accountStatus !== 'linked' ? (
                        <button 
                          onClick={() => handleOpenInviteModal(staff)} 
                          style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.72rem', fontWeight: 700 }}
                          title="로그인 초대"
                        >
                          <Mail size={12} /> 초대
                        </button>
                      ) : (
                        <button 
                          onClick={() => handleRevokeStaff(staff)} 
                          style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', color: '#dc2626', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.72rem', fontWeight: 700 }}
                          title="퇴사 / 연결 해제"
                        >
                          <UserX size={12} /> 퇴사
                        </button>
                      )}
                      <button 
                        onClick={() => handleEditStaff(staff)} 
                        style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.72rem', fontWeight: 700 }}
                      >
                        <Edit2 size={12} /> 수정
                      </button>
                      <button 
                        onClick={() => handleDeleteStaff(staff)} 
                        style={{ padding: '5px 8px', borderRadius: '6px', border: '1px solid #fecaca', background: '#fef2f2', color: '#ef4444', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.72rem', fontWeight: 700 }}
                      >
                        <Trash2 size={12} /> 삭제
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', paddingTop: '6px', borderTop: '1px solid #f1f5f9', fontSize: '0.78rem' }}>
                    <div style={{ color: '#475569', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ color: '#94a3b8', fontWeight: 600 }}>전화:</span>
                      <a href={`tel:${staff.phone}`} style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 600 }}>
                        {staff.phone || '-'}
                      </a>
                    </div>
                    <div style={{ color: '#475569', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ color: '#94a3b8', fontWeight: 600 }}>입사일:</span>
                      <span style={{ fontWeight: 600, color: '#1e293b' }}>{staff.hireDate || '-'}</span>
                    </div>
                    <div style={{ gridColumn: '1 / -1', color: '#475569', display: 'flex', alignItems: 'center', gap: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ color: '#94a3b8', fontWeight: 600 }}>창고:</span>
                      <Building2 size={12} color="#94a3b8" style={{ flexShrink: 0 }} />
                      <span style={{ fontWeight: 600, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {staff.warehouse || '미지정'}{staff.zone ? ` (${staff.zone})` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </WindowModal>

      {isRegistrationOpen && (
        <StaffRegistration 
          onClose={() => setIsRegistrationOpen(false)} 
          initialData={editingStaff}
          onSave={handleSaveStaff}
          onDeleteStaff={handleDeleteStaff}
          warehouses={warehouses}
          nextSequence={(() => {
            const sequences = staffList.map(s => parseInt(s.sequence)).filter(n => !isNaN(n));
            return sequences.length > 0 ? Math.max(...sequences) + 1 : 1;
          })()}
          staffZones={staffZones}
          setStaffZones={setStaffZones}
          staffJobTitles={staffJobTitles}
          setStaffJobTitles={setStaffJobTitles}
          currentUser={currentUser}
          companyInfo={companyInfo}
        />
      )}

      {/* 직원 계정 로그인 초대 및 연결 요청 관리 모달 */}
      <StaffAccountLinkModal
        isOpen={linkModal.open}
        onClose={() => setLinkModal({ open: false, mode: 'invite', targetStaff: null })}
        mode={linkModal.mode}
        targetStaff={linkModal.targetStaff}
        requests={connectionRequests}
        staffList={sortStaffList(staffList)}
        currentUser={currentUser}
        onInviteSuccess={(staffId, email) => {
          const cid = currentUser?.companyId;
          if (!cid) return;
          const nextStaffList = filterBundleListForCompany(cid, 'staffList', (staffList || []).map(s => {
            if (String(s.id) === String(staffId) || String(s.userId) === String(staffId)) {
              return { ...s, companyId: cid, accountStatus: 'invited', invitationEmail: email, invitedAt: new Date().toISOString() };
            }
            return s;
          }));
          if (setStaffList) setStaffList(withoutSecrets(nextStaffList));
          saveBundle(cid, 'staffList', nextStaffList);
          localStorage.setItem(`staffList_${cid}`, JSON.stringify(nextStaffList));
        }}
        onConnectSuccess={(staffId, applicantUid, applicantEmail) => {
          const cid = currentUser?.companyId;
          if (!cid) return;
          const nextStaffList = filterBundleListForCompany(cid, 'staffList', (staffList || []).map(s => {
            if (String(s.id) === String(staffId) || String(s.userId) === String(staffId)) {
              return { ...s, companyId: cid, accountStatus: 'linked', linkedUid: applicantUid, linkedEmail: applicantEmail, linkedAt: new Date().toISOString() };
            }
            return s;
          }));
          if (setStaffList) setStaffList(withoutSecrets(nextStaffList));
          saveBundle(cid, 'staffList', nextStaffList);
          localStorage.setItem(`staffList_${cid}`, JSON.stringify(nextStaffList));
          fetchConnectionRequests();
          setLinkModal({ open: false, mode: 'requests', targetStaff: null });
        }}
        onOpenNewStaffRegistration={(req) => {
          handleOpenRegistrationWithApplicant(req);
        }}
      />
    </>
  );
};

export default StaffManagement;

