import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canUserViewSchedule,
  shouldNotifyUserForSchedule,
  getScheduleScopeMeta,
  getStaffIdentifierList,
} from '../../src/utils/scheduleVisibility.js';

const authorUser = {
  uid: 'uid_sender',
  userId: 'sender01',
  name: '박대표',
  role: 'admin',
};

const targetStaffUser = {
  uid: 'uid_hong',
  userId: 'hong',
  name: '홍길동',
  role: 'staff',
};

const otherStaffUser = {
  uid: 'uid_kim',
  userId: 'kim',
  name: '김철수',
  role: 'staff',
};

const unselectedAdminUser = {
  uid: 'uid_admin2',
  userId: 'admin',
  name: '이관리자',
  role: 'admin',
};

test('1. 모두에게 공유 일정은 모든 직원이 조회·알림 가능', () => {
  const schedule = {
    id: 1,
    visibilityScope: 'all',
    isPublic: true,
    author: '박대표',
    authorId: 'uid_sender',
    targetStaffIds: [],
    targetStaffNames: [],
  };

  assert.equal(canUserViewSchedule(schedule, authorUser), true);
  assert.equal(canUserViewSchedule(schedule, targetStaffUser), true);
  assert.equal(canUserViewSchedule(schedule, otherStaffUser), true);
  assert.equal(shouldNotifyUserForSchedule(schedule, otherStaffUser), true);
  assert.equal(getScheduleScopeMeta(schedule).badgeText, '모두에게');
});

test('2. 직원 선택 일정은 지정된 직원과 작성자에게만 보이고 미지정 직원/다른 관리자에게는 숨김', () => {
  const schedule = {
    id: 2,
    visibilityScope: 'selected',
    isPublic: false,
    author: '박대표',
    authorId: 'uid_sender',
    targetStaffIds: getStaffIdentifierList({ uid: 'uid_hong', userId: 'hong', name: '홍길동' }),
    targetStaffNames: ['홍길동'],
  };

  assert.equal(canUserViewSchedule(schedule, targetStaffUser), true);
  assert.equal(canUserViewSchedule(schedule, authorUser), true);
  assert.equal(canUserViewSchedule(schedule, otherStaffUser), false);
  assert.equal(canUserViewSchedule(schedule, unselectedAdminUser), false);

  assert.equal(shouldNotifyUserForSchedule(schedule, targetStaffUser), true);
  assert.equal(shouldNotifyUserForSchedule(schedule, otherStaffUser), false);
  assert.equal(shouldNotifyUserForSchedule(schedule, authorUser), false);

  const meta = getScheduleScopeMeta(schedule);
  assert.equal(meta.isTargeted, true);
  assert.equal(meta.badgeText, '홍길동');
  assert.equal(meta.detailText, '홍길동');
});

test('3. 레거시 비공개(isPublic: false, 대상 없음) 일정 하위 호환 유지', () => {
  const legacyPrivate = {
    id: 3,
    isPublic: false,
    author: '박대표',
  };

  assert.equal(canUserViewSchedule(legacyPrivate, authorUser), true);
  assert.equal(canUserViewSchedule(legacyPrivate, unselectedAdminUser), true);
  assert.equal(canUserViewSchedule(legacyPrivate, otherStaffUser), false);
  assert.equal(getScheduleScopeMeta(legacyPrivate).isPrivate, true);
});
