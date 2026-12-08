import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeTimestampValue,
  normalizePlatformCompany,
  normalizePlatformCompaniesList
} from '../../src/utils/platformCompanyUtils.js';

test('normalizeTimestampValue handles serialized Firestore timestamps, Date instances, and strings', () => {
  assert.equal(normalizeTimestampValue(' 2026-12-08T01:02:03Z '), '2026-12-08T01:02:03Z');
  assert.equal(
    normalizeTimestampValue({ _seconds: 1700000000, _nanoseconds: 500000000 }),
    new Date(1700000000 * 1000 + 500).toISOString()
  );
  assert.equal(
    normalizeTimestampValue({ toDate: () => new Date('2026-06-01T00:00:00.000Z') }),
    '2026-06-01T00:00:00.000Z'
  );
  assert.equal(normalizeTimestampValue(null), '');
});

test('normalizePlatformCompany normalizes shared fields and filters deleted tenants', () => {
  assert.equal(normalizePlatformCompany({ id: 'comp-del', status: 'deleted' }), null);

  const norm = normalizePlatformCompany({
    companyId: 'comp-dmkr',
    companyName: '동명크릴',
    ceo: '김대표',
    bizNum: '123-45-67890',
    representativeEmail: 'owner@dmkr.co.kr',
    managerContact: '010-1111-2222',
    createdAt: { _seconds: 1760000000, _nanoseconds: 0 }
  });

  assert.equal(norm.id, 'comp-dmkr');
  assert.equal(norm.name, '동명크릴');
  assert.equal(norm.businessNo, '123-45-67890');
  assert.equal(norm.email, 'owner@dmkr.co.kr');
  assert.equal(norm.contact, '010-1111-2222');
  assert.equal(norm.status, 'active');
  assert.equal(norm.createdAt, new Date(1760000000 * 1000).toISOString());
});

test('normalizePlatformCompaniesList deduplicates by id (preferring newer updatedAt) and sorts deterministically', () => {
  const inputA = [
    { id: 'c1', name: '알파상사', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z', status: 'trial' },
    { id: 'c2', name: '베타유통', createdAt: '2026-03-01T00:00:00.000Z', status: 'active' },
    { id: 'c1', name: '알파상사(승인)', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z', status: 'active' },
    { id: 'c3', name: '삭제회원사', status: 'deleted' }
  ];
  const inputB = [inputA[2], inputA[3], inputA[1], inputA[0]];

  const listA = normalizePlatformCompaniesList(inputA);
  const listB = normalizePlatformCompaniesList(inputB);

  assert.equal(listA.length, 2);
  assert.deepEqual(listA.map(c => c.id), ['c2', 'c1']);
  assert.deepEqual(listA, listB);
  assert.equal(listA[1].status, 'active');
  assert.equal(listA[1].name, '알파상사(승인)');
});
