/**
 * 일정 공유 범위("모두에게" / "직원 선택") 가시성 및 알림 대상 판별 유틸리티
 */

const normalizeToken = (val) => {
  if (val === null || val === undefined) return '';
  return String(val).trim().toLowerCase();
};

const normalizeName = (val) => {
  if (val === null || val === undefined) return '';
  return String(val).trim();
};

export function getStaffIdentifierList(staff) {
  if (!staff || typeof staff !== 'object') return [];
  const raw = [
    staff.linkedUid,
    staff.uid,
    staff.authUid,
    staff.userId,
    staff.id,
    staff._docId,
    staff.linkedEmail,
    staff.email,
  ];
  return [...new Set(raw.map(normalizeToken).filter(Boolean))];
}

export function getUserIdentifierList(user) {
  if (!user || typeof user !== 'object') return [];
  const raw = [user.uid, user.authUid, user.userId, user.id, user.email];
  return [...new Set(raw.map(normalizeToken).filter(Boolean))];
}

export function isScheduleAuthor(schedule, currentUser) {
  if (!schedule || !currentUser) return false;
  const authorId = normalizeToken(schedule.authorId);
  if (authorId && getUserIdentifierList(currentUser).includes(authorId)) {
    return true;
  }
  const userName = normalizeName(currentUser.name);
  if (!userName) return false;
  return (
    normalizeName(schedule.author) === userName ||
    normalizeName(schedule.creator) === userName
  );
}

export function isScheduleTargetStaff(schedule, currentUser) {
  if (!schedule || !currentUser) return false;

  const targetIds = Array.isArray(schedule.targetStaffIds)
    ? schedule.targetStaffIds.map(normalizeToken).filter(Boolean)
    : [];
  const userIds = getUserIdentifierList(currentUser);
  if (targetIds.length > 0 && userIds.some((id) => targetIds.includes(id))) {
    return true;
  }

  const targetNames = Array.isArray(schedule.targetStaffNames)
    ? schedule.targetStaffNames.map(normalizeName).filter(Boolean)
    : [];
  const userName = normalizeName(currentUser.name);
  if (targetNames.length > 0 && userName && targetNames.includes(userName)) {
    return true;
  }

  return false;
}

export function resolveScheduleScope(schedule) {
  if (!schedule) return 'all';
  const hasTargets =
    (Array.isArray(schedule.targetStaffIds) && schedule.targetStaffIds.length > 0) ||
    (Array.isArray(schedule.targetStaffNames) && schedule.targetStaffNames.length > 0);
  if (schedule.visibilityScope === 'selected' || hasTargets) {
    return 'selected';
  }
  if (schedule.visibilityScope === 'private' || (schedule.isPublic === false && !hasTargets)) {
    return 'private';
  }
  return 'all';
}

export function canUserViewSchedule(schedule, currentUser) {
  if (!schedule) return false;
  const scope = resolveScheduleScope(schedule);

  if (scope === 'all') {
    return true;
  }

  if (scope === 'selected') {
    if (!currentUser) return false;
    return isScheduleTargetStaff(schedule, currentUser) || isScheduleAuthor(schedule, currentUser);
  }

  // Legacy 'private' (isPublic === false with no target staff)
  if (!currentUser) return false;
  const isAdmin =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'admin' ||
    currentUser.userId === 'admin';
  return isScheduleAuthor(schedule, currentUser) || isAdmin;
}

export function shouldNotifyUserForSchedule(schedule, currentUser) {
  if (!canUserViewSchedule(schedule, currentUser)) return false;
  const scope = resolveScheduleScope(schedule);

  if (scope === 'selected') {
    return isScheduleTargetStaff(schedule, currentUser);
  }

  return true;
}

export function getScheduleScopeMeta(schedule) {
  const scope = resolveScheduleScope(schedule);
  if (scope === 'selected') {
    const names = Array.isArray(schedule?.targetStaffNames)
      ? schedule.targetStaffNames.map(normalizeName).filter(Boolean)
      : [];
    const badgeText =
      names.length === 0
        ? '지정 직원'
        : names.length === 1
          ? names[0]
          : `${names[0]} 외 ${names.length - 1}명`;
    const detailText = names.length > 0 ? names.join(', ') : '지정 직원';
    return {
      scope: 'selected',
      badgeText,
      detailText,
      isTargeted: true,
      isPrivate: false,
    };
  }

  if (scope === 'private') {
    return {
      scope: 'private',
      badgeText: '비공개',
      detailText: '비공개 일정 (나만 보기)',
      isTargeted: false,
      isPrivate: true,
    };
  }

  return {
    scope: 'all',
    badgeText: '모두에게',
    detailText: '모두에게 공개',
    isTargeted: false,
    isPrivate: false,
  };
}
