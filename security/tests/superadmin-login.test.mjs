import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const store = new Map();
function MockStorage() {}
MockStorage.prototype.getItem = function (k) {
  return store.has(String(k)) ? store.get(String(k)) : null;
};
MockStorage.prototype.setItem = function (k, v) {
  store.set(String(k), String(v));
};
MockStorage.prototype.removeItem = function (k) {
  store.delete(String(k));
};
MockStorage.prototype.clear = function () {
  store.clear();
};
MockStorage.prototype.key = function (i) {
  return Array.from(store.keys())[i] || null;
};
Object.defineProperty(MockStorage.prototype, 'length', {
  get() {
    return store.size;
  }
});

globalThis.Storage = MockStorage;
globalThis.window = globalThis;
globalThis.localStorage = new MockStorage();

const { hasPlatformSuperAdminPrivilege, callAuth } = await import('../../src/auth/client.js');

test('1. hasPlatformSuperAdminPrivilege grants access to verified windpino@gmail.com for both password and Google login', async () => {
  const verifiedPasswordUser = {
    uid: 'uid_super_pw_1',
    email: 'windpino@gmail.com',
    emailVerified: true,
    providerData: [{ providerId: 'password', email: 'windpino@gmail.com' }],
    async getIdTokenResult() {
      return { claims: { email: 'windpino@gmail.com', email_verified: true } };
    }
  };
  assert.equal(await hasPlatformSuperAdminPrivilege(verifiedPasswordUser), true);

  const verifiedGoogleUser = {
    uid: 'uid_super_google_1',
    email: 'WINDPINO@GMAIL.COM',
    emailVerified: true,
    providerData: [{ providerId: 'google.com', email: 'windpino@gmail.com' }],
    async getIdTokenResult() {
      return { claims: { email: 'windpino@gmail.com', email_verified: true } };
    }
  };
  assert.equal(await hasPlatformSuperAdminPrivilege(verifiedGoogleUser), true);

  const unverifiedUser = {
    uid: 'uid_super_unverified',
    email: 'windpino@gmail.com',
    emailVerified: false,
    providerData: [{ providerId: 'password', email: 'windpino@gmail.com' }],
    async getIdTokenResult() {
      return { claims: { email: 'windpino@gmail.com', email_verified: false } };
    }
  };
  assert.equal(await hasPlatformSuperAdminPrivilege(unverifiedUser), false);

  const regularUser = {
    uid: 'uid_regular',
    email: 'user@example.com',
    emailVerified: true,
    providerData: [{ providerId: 'google.com', email: 'user@example.com' }],
    async getIdTokenResult() {
      return { claims: { email: 'user@example.com', email_verified: true } };
    }
  };
  assert.equal(await hasPlatformSuperAdminPrivilege(regularUser), false);
});

test('2. Verified windpino@gmail.com receives platform_admin / super_admin session on linker_x_hq', async () => {
  store.clear();
  for (const providerId of ['password', 'google.com']) {
    globalThis.window.__mockFirebaseUser = {
      uid: `uid_wp_${providerId}`,
      email: 'windpino@gmail.com',
      emailVerified: true,
      displayName: '링커엑스슈퍼관리자',
      providerData: [{ providerId, email: 'windpino@gmail.com' }],
      async getIdTokenResult() {
        return { claims: { email: 'windpino@gmail.com', email_verified: true } };
      }
    };

    const session = await callAuth('authSession', { companyId: 'linker_x_hq' });
    assert.equal(session.companyId, 'linker_x_hq');
    assert.equal(session.role, 'super_admin');
    assert.equal(session.authRole, 'platform_admin');
    assert.equal(session.isPlatformAdmin, true);

    const wsRes = await callAuth('getMyWorkspaces');
    const hqWs = (wsRes.workspaces || []).find(w => w.companyId === 'linker_x_hq');
    assert.ok(hqWs, 'getMyWorkspaces must include linker_x_hq for super admin');
    assert.equal(hqWs.role, 'super_admin');
    assert.equal(hqWs.isSuperAdmin, true);
  }
});

test('3. Static regression check: Mobile App / AuthGate super admin routing and no undefined onSwitchWorkspace', () => {
  const authGate = fs.readFileSync(path.join(repoRoot, 'src/auth/AuthGate.jsx'), 'utf8');
  const mobileApp = fs.readFileSync(path.join(repoRoot, 'src/App.jsx'), 'utf8');

  assert.match(authGate, /hasPlatformSuperAdminPrivilege/, 'AuthGate must check hasPlatformSuperAdminPrivilege');
  assert.match(authGate, /resolvePlatformAdmin/, 'AuthGate must define resolvePlatformAdmin');
  assert.doesNotMatch(mobileApp, /onSwitchWorkspace\s*\|\|\s*handleLogout/, 'Mobile App must not reference undefined onSwitchWorkspace');
  assert.match(mobileApp, /isSuperAdminUser/, 'Mobile App must check isSuperAdminUser');
  assert.match(mobileApp, /showSuperAdminView/, 'Mobile App must prioritize SuperAdmin view for super admin');
});
