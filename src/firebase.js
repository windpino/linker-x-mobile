import { initializeApp } from "firebase/app";
import { 
  connectFirestoreEmulator,
  getFirestore, 
  initializeFirestore, 
  memoryLocalCache
} from "firebase/firestore";
import { getAuth, connectAuthEmulator } from "firebase/auth";

// Clean up any legacy persistent Firestore IndexedDB caches so cross-account/tenant
// documents are never served offline across logins on the same mobile browser.
if (typeof window !== 'undefined' && window.indexedDB) {
  try {
    if (typeof window.indexedDB.databases === 'function') {
      window.indexedDB.databases().then((dbs) => {
        (dbs || []).forEach((dbInfo) => {
          if (dbInfo?.name && dbInfo.name.includes('firestore')) {
            try {
              window.indexedDB.deleteDatabase(dbInfo.name);
            } catch (e) {}
          }
        });
      }).catch(() => {});
    }
  } catch (e) {}
}

const getCleanEnv = (val) => {
  if (typeof val !== 'string') return val;
  return val.replace(/['"\s\r\n]/g, '').trim();
};

const rawEnvApiKey = typeof import.meta !== 'undefined' ? getCleanEnv(import.meta.env?.VITE_FIREBASE_API_KEY) : undefined;
const rawEnvAuthDomain = typeof import.meta !== 'undefined' ? getCleanEnv(import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN) : undefined;

// Stale / invalid keys from old obsolete projects (e.g. aurora-ea981) or placeholders must never override verified credentials
const isInvalidOrStaleKey = !rawEnvApiKey || 
  rawEnvApiKey.includes('AIzaSyB6xMCJqJPW') || 
  rawEnvApiKey === 'demo-key' || 
  rawEnvApiKey.includes('your_firebase_api_key');

const isInvalidOrStaleDomain = !rawEnvAuthDomain || 
  rawEnvAuthDomain.includes('aurora-ea981') || 
  rawEnvAuthDomain.includes('your_firebase_auth_domain');

const firebaseConfig = {
  apiKey: (!isInvalidOrStaleKey && rawEnvApiKey) ? rawEnvApiKey : "AIzaSyAqx7nPiQ0mJGqnAGv28dO07C3-GQuqkpk",
  authDomain: (!isInvalidOrStaleDomain && rawEnvAuthDomain) ? rawEnvAuthDomain : "link-x-6606e.firebaseapp.com",
  projectId: "link-x-6606e",
  storageBucket: (typeof import.meta !== 'undefined' && getCleanEnv(import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET)) || "link-x-6606e.firebasestorage.app",
  messagingSenderId: (typeof import.meta !== 'undefined' && getCleanEnv(import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID)) || "236294239528",
  appId: (typeof import.meta !== 'undefined' && getCleanEnv(import.meta.env?.VITE_FIREBASE_APP_ID)) || "1:236294239528:web:8f735c42d36d6d1c434c1d",
  measurementId: (typeof import.meta !== 'undefined' && getCleanEnv(import.meta.env?.VITE_FIREBASE_MEASUREMENT_ID)) || "G-G8626RZH6X"
};

const useExplicitEmulator = typeof import.meta !== 'undefined' && import.meta.env?.VITE_USE_EMULATOR === 'true';
const isProdAuthVerification = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PROD_AUTH_VERIFICATION === 'true';
const isVercelOrRemote = typeof window !== 'undefined' && 
  window.location?.hostname &&
  window.location.hostname !== 'localhost' && 
  window.location.hostname !== '127.0.0.1';
const isViteProdBuild = typeof import.meta !== 'undefined' && import.meta.env?.PROD === true;

// Remote / Vercel 배포 환경 및 일반 로컬 개발 환경 모두 기본적으로 파이어베이스 운영 메인(link-x-6606e)에 직접 연결
// 오직 VITE_USE_EMULATOR=true 로 명시된 단위 테스트 환경에서만 로컬 에뮬레이터 연결 허용
const isProdApproved = !useExplicitEmulator;

const useAuthEmulator = useExplicitEmulator;
const useFirestoreEmulator = useExplicitEmulator;

if (useAuthEmulator && useFirestoreEmulator) {
  Object.assign(firebaseConfig, { 
    projectId: 'demo-linker-auth', 
    apiKey: 'demo-key', 
    authDomain: 'demo-linker-auth.firebaseapp.com', 
    appId: 'demo-app', 
    measurementId: undefined 
  });
}

const app = initializeApp(firebaseConfig);

let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: memoryLocalCache()
  });
} catch (e) {
  console.warn("Firestore memoryLocalCache initialization fallback:", e);
  dbInstance = getFirestore(app);
}

export const db = dbInstance;
export const auth = getAuth(app);

if (useAuthEmulator) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
} else if (isProdAuthVerification) {
  if (auth.emulatorConfig) {
    throw new Error("안전 위반: 운영 인증 검증 모드에서 127.0.0.1:9099 에뮬레이터가 감지되었습니다.");
  }
}

if (useFirestoreEmulator) {
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

export const authTargetMode = isProdApproved
  ? 'production'
  : isProdAuthVerification
    ? 'production-auth-only'
    : 'emulator';

export default app;
