# Linker X Mobile — Shared Work Log

## 2026-11-16 — ChatGPT initial read-only audit and handoff setup
Status: code reviewed in GitHub, production UI/browser not exercised; no business data changed; no application code modified.

Repository inspected: windpino/linker-x-mobile.
- src/firebase.js: Firestore persistentLocalCache with persistentMultipleTabManager configured; this alone does NOT establish a complete safe offline loading queue.
- src/utils/idbBundleCache.js: generic IndexedDB bundle cache exists.
- src/components/OrderList.jsx: loading toggle invokes onMoveStock / onRevertAutoMoveStock and separately onUpdateOrder; local processedItems and stockOverrides provide optimistic display/session caching.
- src/App.jsx: onMoveStock uses inventory snapshot and setDoc for the complete inventory value, then writes movement history separately. Concurrent updates may overwrite one another; needs isolated tests.
- src/App.jsx: onRevertAutoMoveStock adjusts inventory before finding matching movement history; duplicate reversal / missing history requires guarding.
- src/App.jsx: handleSaveSalesInvoice uses Firestore batch for invoice, stock and (when applicable) order changes, but UI state is updated before an asynchronously deferred batch.commit(); commit failures are logged rather than shown to the user. Distinguish this from a completed server save.
- Review hypothesis: cross-device concurrency, mid-operation network loss, repeat taps, reversal, invoice retry and reconnect can cause inconsistencies; not yet confirmed by an end-to-end live test.

Caution on prior discussion: a concurrent inventory lost-update scenario was described as a conceptual/simulated outcome, NOT verified as a real production failure. Do not report live transaction testing as complete.

Next handoff: Antigravity should read AGENTS.md + NEXT_TASKS.md and verify these findings against current code, then implement/test in a non-production isolated environment. Record every actual change and test here.

## Log entry template
### YYYY-MM-DD — Actor — task
- Status:
- Branch / commit:
- Files changed:
- Checks actually run and results:
- Production data touched?:
- Outstanding risks and next action:


## 2026-11-16 — Firebase Auth 및 공개 규칙 긴급 대응 개발
- Branch: feature/firebase-auth (이 항목을 포함한 GitHub 커밋 참조). 운영 main 병합/배포 없음.
- Status: 개발 인증/권한 경계 구현 및 양 저장소 Emulator 19/19 통과. 기존 ERP 번들·설정/거래처 수주 연동과 실제 Functions HTTP·메일 수신·Google 팝업 테스트는 미완료. 운영 전환 BLOCKED.
- 변경 파일/범위/테스트/한계: security/RESULTS.ko.md, security/DEPLOYMENT_BLOCKERS.ko.md, security/evidence/.
- Auth 기본 설정만 운영에서 승인 범위대로 적용. 운영 Rules/계정/데이터 마이그레이션 미실행. 도메인 확인 시 기존 세션 자동 복원으로 업무 화면이 표시된 조사 한계를 RESULTS에 명시.
- 보호: 재고·상차·주문·납품·전표 관련 함수 본문 100개 원문 동일. 모바일 재고 브랜치 App.jsx 텍스트 병합 모의 검사 0 conflict. 실제 통합 테스트 미완료.
- 기본 개발 연결은 demo-linker-auth Emulator. 실운영 Rules와 계정 매핑/마이그레이션/배포는 각각 별도 승인 필요.


## 2026-11-25 — Antigravity — 모바일 대시보드 및 로그인 화면 UI/UX 개선
- Status: 구현 완료 및 브라우저 검증 통과 (빌드 0 errors)
- Branch / commit: feature/tenant-invite-and-linker
- Files changed:
  - `src/App.jsx`: 공지사항 배너 분리, ⭐ 빠른 업무 4대 메뉴 파스텔 타일 및 3D 그래픽 아이콘 적용, 메인 뷰 화이트 카드 배경
  - `src/components/Header.jsx`: 딥 로얄 네이비 그라데이션, 하단 20px 라운딩, X 로고, 벨 뱃지, 구분선 적용
  - `src/components/ScheduleSidebar.jsx`: 화이트 라운드 카드, 캘린더 날짜 내비게이터, 유기적 클라우드 + 3D 캘린더 빈 일정 일러스트레이션 적용
  - `src/components/MobileBottomNav.jsx`: 화이트 배경 네비게이션, 중앙 플로팅 블루 58px 상차 원형 버튼 적용
  - `src/auth/AuthGate.jsx` & `src/auth/auth.css`: 로그인 로고 크기 모바일 화면에 맞춰 최적화(~115px), "🛠️ 모든 테스트 데이터 및 가입 계정 완전 초기화" 버튼 UI 제거
- Checks actually run and results:
  - `npm run build`: 정상 완료 (0 errors, 2.65s)
  - 브라우저 서브에이전트 검증: 로그인 화면 로고 및 폼 핏 확인, 초기화 버튼 제거 확인, 모바일 뷰 렌더링 확인
- Production data touched?: 없음 (로컬 UI/스타일링 작업)
- Outstanding risks and next action: GitHub remote push 진행.


## 2026-11-26 — Antigravity — 실제 Firebase(Auth/Firestore/Functions) 운영 연결 전환
- Status: 구현 및 빌드/테스트 검증 완료
- Branch / commit: `main`
- Files changed:
  - `.env`: `VITE_AUTH_PRODUCTION_APPROVED=true` 추가 (로컬 에뮬레이터 `127.0.0.1:9099`/`8080`/`5001` 대신 실제 Firebase 프로젝트 `link-x-6606e`의 Auth, Firestore, Cloud Functions에 연결하도록 사용자 승인 하에 전환)
- Checks actually run and results:
  - `npm run build`: 정상 완료 (`vite v8.3.8`, 0 errors, 1.93s)
  - 빌드 번들(`dist/assets/index-D1BpXDf6.js`) 검증: `isProdApproved = true`, `useAuthEmulator = false`, `useFirestoreEmulator = false`, `authTargetMode = 'production'` 컴파일 확인
  - `node --test security/tests/email-signup-verification.test.mjs`: 4/4 통과 (0 fail)
- Production data touched?: 없음 (환경 설정 변경 및 배포용 커밋만 수행)
- Outstanding risks and next action: `link-x-6606e` 프로젝트에 Cloud Functions 및 보안 규칙이 최신 상태로 배포되어 있어야 하며, Vercel 환경 변수에 `VITE_AUTH_PRODUCTION_APPROVED=false`가 별도 설정되어 있다면 제거 또는 `true`로 일치시켜야 함.


## 2026-11-26 — Antigravity — 이메일 인증 후 회원사 추가 정보 입력 화면 자동 이동 및 로그인 후 연동
- Status: 구현 및 빌드/테스트/린트 검증 완료 (커밋 및 `origin/main` push 반영)
- Branch / commit: `main` (`5efd5d0` 이후 커밋)
- Files changed:
  - `src/auth/client.js`: `browserLocalPersistence` 지원(`register`, `login`, `googleLogin`의 `rememberMe` 반영)으로 이메일 인증 링크 새 탭 복귀 시에도 로그인 상태 유지, `buildVerifyContinueUrl` 추가로 인증 링크 복귀 URL에 `emailVerified=1&signupTarget=...` 전달 (`getContinueUrl()` 반환값은 기존과 동일하게 유지)
  - `src/auth/AuthGate.jsx`:
    - 이메일 인증 대기 화면(`!identity.emailVerified`)에서 3초 주기 폴링 및 창 포커스/`visibilitychange` 감지 시 자동으로 `회원사 추가 정보 입력`(`new_tenant_form`) 화면으로 이동 (`proceedAfterEmailVerified`)
    - `?mode=verifyEmail&oobCode=...` 및 `?emailVerified=1` 복귀 시 800ms 후 자동으로 `회원사 추가 정보 입력` 화면(또는 세션이 없는 별도 브라우저인 경우 이메일이 채워진 로그인 화면)으로 이동
    - 이메일 인증 후 로그인 시 `onIdTokenChanged`에서 `reload()`로 최신 `emailVerified`를 재확인하고, 미등록 신규 사용자는 조회 오류 상황에서도 죽은 화면에 막히지 않고 `회원사 추가 정보 입력`(`new_tenant_form`) 화면으로 안전하게 라우팅
    - `회원사 추가 정보 입력`(`new_tenant_form`) 하단의 `가입 계정 및 모든 데이터 완전 초기화` 버튼 UI 제거, 필수 동의(`tenantPrivacyAgreed`) 검증 추가, 및 `회원사 개설 및 업무 시작` 제출 시 `autoVerifyHandledRef` 가드와 `enter(..., { retryOnce: true })`로 즉시 자동 로그인 입장하도록 보강
- Checks actually run and results:
  - `npm run build`: 정상 완료 (`vite v8.3.8`, 0 errors, 2.38s)
  - `node --test security/tests/email-signup-verification.test.mjs security/tests/email-brand-and-verification.test.mjs`: 9/9 통과 (0 fail)
  - `npx oxlint src/auth/AuthGate.jsx src/auth/client.js`: 0 errors (19 warnings)
- Production data touched?: 없음 (클라이언트 인증 흐름만 수정)
- Outstanding risks and next action: `origin/main` push 완료에 따른 Vercel 자동 배포 및 실환경 이메일 인증·회원사 개설 후 자동 로그인 흐름 확인.

## 2026-12-12 — Mobile menu visibility
- Branch: feature/mobile-menu-access, uncommitted when recorded.
- Desktop staff form configures mobile visibility; mobile drawer, search, shortcuts and bottom bar apply it as an additional display restriction. Membership preserves explicit boolean options for known menus.
- Validation: both emulator-mode Vite builds passed. Isolated Auth and Firestore emulator: 4/4 tests passed for each server implementation; user-interface interaction and deployment not yet validated.
- Production data touched: no. Existing server-side role checks remain authoritative; mobile re-login required after changing settings.
- A separate mock preview rendered the actual desktop staff editor. Unchecking the order menu and saving hid it in the preview panel. The preview does not exercise a deployed mobile app.
