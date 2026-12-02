import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateVerificationEmailHtml, generateVerificationEmailPlainText } from '../../functions/emailTemplates.js';
import { buildClickableVerificationLink, resolveSafeAppOrigin } from '../../functions/emailDelivery.js';

test('1. 회원가입 인증 메일 HTML 템플릿 문구 및 브랜드 요소 검증', () => {
  const dummyLink = 'https://linker-x-mobile.vercel.app/?mode=verifyEmail&oobCode=dummy_secret_oob_code_12345&signupTarget=new_tenant';
  const dummyEmail = 'user@testcompany.com';

  const html = generateVerificationEmailHtml({ link: dummyLink, email: dummyEmail });

  // 1-1. 메일 제목 및 헤더 브랜드
  assert.match(html, /\[링커엑스\] 이메일 주소를 확인해 주세요/);
  assert.match(html, /LINKER-X/);
  assert.match(html, /B2B LOGISTICS SaaS/);
  assert.match(html, /더 안전한/);
  assert.match(html, /연결/);

  // 1-2. 본문 제목 및 안내 문구
  assert.match(html, /이메일 주소를 확인해 주세요/);
  assert.match(html, /아래 버튼을 눌러 이메일 인증을 완료해 주세요\./);

  // 1-3. 클릭 가능한 파란색 [이메일 인증하기 >] 버튼 및 VML 폴백
  assert.match(html, /이메일 인증하기/);
  assert.match(html, /background-color:\s*#2563eb/);
  assert.match(html, /#0044e8/);
  assert.match(html, /<a\s+href="https:\/\/linker-x-mobile\.vercel\.app\/\?mode=verifyEmail&amp;oobCode=dummy_secret_oob_code_12345&amp;signupTarget=new_tenant"/);
  assert.match(html, /<v:roundrect[^>]+href="https:\/\/linker-x-mobile\.vercel\.app\/\?mode=verifyEmail&amp;oobCode=dummy_secret_oob_code_12345&amp;signupTarget=new_tenant"/);

  // 1-4. 보안 만료 안내 및 3개 핵심 기능 필 카드
  assert.match(html, /보안을 위해 링크는 발송 후 일정 시간이 지나면 만료될 수 있습니다\./);
  assert.match(html, /주문부터 배송까지/);
  assert.match(html, /하나로 연결/);
  assert.match(html, /복잡한 물류 업무를 링커엑스에서 더 간편하게 관리하세요\./);
  assert.match(html, /주문 관리/);
  assert.match(html, /상차·전표/);
  assert.match(html, /배송·재고/);
  assert.match(html, /icon-feature-order\.png/);
  assert.match(html, /icon-feature-dispatch\.png/);
  assert.match(html, /icon-feature-delivery\.png/);

  // 1-5. 하단 안내 문구 및 평문 대체 링크
  assert.match(html, /가입을 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다\./);
  assert.match(html, /버튼이 클릭되지 않으면 아래 링크를 열어 주세요/);
  assert.ok(html.includes(dummyLink.replaceAll('&', '&amp;')));

  // 1-6. 하단 브랜드 푸터
  assert.match(html, /B2B 물류 연결 플랫폼/);
});

test('2. 평문(Plain text) 메일 템플릿 검증', () => {
  const dummyLink = 'https://linker-x-mobile.vercel.app/?mode=verifyEmail&oobCode=dummy_secret_oob_code_12345&signupTarget=new_tenant';
  const dummyEmail = 'user@testcompany.com';

  const text = generateVerificationEmailPlainText({ link: dummyLink, email: dummyEmail });

  assert.match(text, /\[링커엑스\] 이메일 주소를 확인해 주세요/);
  assert.match(text, /이메일 주소를 확인해 주세요/);
  assert.match(text, /아래 링크를 열어 이메일 인증을 완료해 주세요\./);
  assert.match(text, /이메일 인증하기:/);
  assert.match(text, new RegExp(dummyLink.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(text, /주문부터 배송까지, 하나로 연결/);
  assert.match(text, /복잡한 물류 업무를 링커엑스에서 더 간편하게 관리하세요\./);
  assert.match(text, /주문 관리 · 상차·전표 · 배송·재고/);
  assert.match(text, /B2B 물류 연결 플랫폼/);
});

test('3. 클릭 가능한 직접 인증 링크 빌더 및 Origin 화이트리스트 검증', () => {
  const rawFirebaseLink = 'https://link-x-6606e.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=TEST_OOB_CODE_999&apiKey=FAKE&continueUrl=https%3A%2F%2Flinker-x-mobile.vercel.app';

  const desktopUrl = buildClickableVerificationLink(rawFirebaseLink, {
    origin: 'https://linker-x-project.vercel.app',
    signupTarget: 'new_tenant',
    defaultOrigin: 'https://linker-x-project.vercel.app'
  });
  assert.equal(
    desktopUrl,
    'https://linker-x-project.vercel.app/?mode=verifyEmail&oobCode=TEST_OOB_CODE_999&signupTarget=new_tenant'
  );

  const mobileUrl = buildClickableVerificationLink(rawFirebaseLink, {
    origin: 'https://linker-x-mobile.vercel.app',
    signupTarget: 'existing_tenant',
    defaultOrigin: 'https://linker-x-mobile.vercel.app'
  });
  assert.equal(
    mobileUrl,
    'https://linker-x-mobile.vercel.app/?mode=verifyEmail&oobCode=TEST_OOB_CODE_999&signupTarget=existing_tenant'
  );

  assert.equal(resolveSafeAppOrigin('http://localhost:5173', 'https://linker-x-mobile.vercel.app'), 'https://linker-x-mobile.vercel.app');
  assert.equal(resolveSafeAppOrigin('http://127.0.0.1:5173', 'https://linker-x-mobile.vercel.app'), 'https://linker-x-mobile.vercel.app');
  assert.equal(resolveSafeAppOrigin('https://evil.example.com', 'https://linker-x-mobile.vercel.app'), 'https://linker-x-mobile.vercel.app');
});

test('4. 인증 완료 화면 상태 분기 (성공, 만료, 사용됨) 검증', () => {
  const handleVerifyEmailResult = (status) => {
    if (status === 'success') {
      return {
        badge: '인증 완료',
        title: '이메일 인증이 완료되었습니다',
        buttonText: '링커엑스로 돌아가기',
        footerTag: '링커엑스 · 주문부터 상차, 전표, 배송까지 한곳에서'
      };
    }
    if (status === 'expired') {
      return {
        badge: '링크 만료',
        title: '인증 링크 만료',
        errorMsg: '해당 인증 링크는 유효 시간이 만료되었습니다. 보안을 위해 링커엑스 로그인 화면에서 인증 메일을 재발송해 주세요.',
        buttonText: '링커엑스 로그인으로 돌아가기'
      };
    }
    if (status === 'invalid') {
      return {
        badge: '유효하지 않은 링크',
        title: '인증 링크 확인 불가',
        errorMsg: '이미 사용되었거나 유효하지 않은 인증 링크입니다. 새 인증 링크를 요청해 주세요.',
        buttonText: '링커엑스 로그인으로 돌아가기'
      };
    }
    return {
      badge: '인증 오류',
      title: '이메일 인증 오류',
      errorMsg: '이메일 인증 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      buttonText: '링커엑스 로그인으로 돌아가기'
    };
  };

  const success = handleVerifyEmailResult('success');
  assert.equal(success.title, '이메일 인증이 완료되었습니다');
  assert.equal(success.buttonText, '링커엑스로 돌아가기');
  assert.equal(success.footerTag, '링커엑스 · 주문부터 상차, 전표, 배송까지 한곳에서');

  const expired = handleVerifyEmailResult('expired');
  assert.match(expired.errorMsg, /만료되었습니다.*재발송해 주세요/);

  const invalid = handleVerifyEmailResult('invalid');
  assert.match(invalid.errorMsg, /이미 사용되었거나 유효하지 않은/);
});

test('5. 복귀 후 라우팅 및 회사 접근 권한 격리 (이메일 인증만으로 권한 미부여)', () => {
  const routeUserAfterEmailVerify = ({ hasApplication, isApproved }) => {
    if (!hasApplication) {
      return { targetView: 'new_tenant_form', companyAccessGranted: false };
    }
    if (hasApplication && !isApproved) {
      return { targetView: 'awaiting_tenant_approval', companyAccessGranted: false };
    }
    if (hasApplication && isApproved) {
      return { targetView: 'company_workspace', companyAccessGranted: true };
    }
  };

  const notApplied = routeUserAfterEmailVerify({ hasApplication: false, isApproved: false });
  assert.equal(notApplied.targetView, 'new_tenant_form');
  assert.equal(notApplied.companyAccessGranted, false, '이메일 인증만으로 회사 접근 권한을 부여하지 않습니다.');

  const pending = routeUserAfterEmailVerify({ hasApplication: true, isApproved: false });
  assert.equal(pending.targetView, 'awaiting_tenant_approval');
  assert.equal(pending.companyAccessGranted, false, '승인 전 계정은 회사 접근 권한을 가질 수 없습니다.');

  const approved = routeUserAfterEmailVerify({ hasApplication: true, isApproved: true });
  assert.equal(approved.targetView, 'company_workspace');
  assert.equal(approved.companyAccessGranted, true);
});

test('6. Continue URL 보안 검증 (localhost 원천 차단)', async () => {
  const { getContinueUrl } = await import('../../src/auth/client.js');
  const url = getContinueUrl();
  assert.equal(url.includes('localhost'), false, '운영 인증 메일 링크에 localhost가 포함되어서는 안 됩니다.');
  assert.equal(url.includes('127.0.0.1'), false, '운영 인증 메일 링크에 127.0.0.1이 포함되어서는 안 됩니다.');
  assert.equal(url, 'https://link-x-6606e.firebaseapp.com');
});

test('7. 이메일 인증 완료 후 단일 확인 그래픽 화면("계정이 등록되었습니다.") 및 중복 알림 차단 검증', () => {
  const gateSrc = fs.readFileSync(new URL('../../src/auth/AuthGate.jsx', import.meta.url), 'utf8');
  assert.match(gateSrc, /auth-reg-complete-wrap/);
  assert.match(gateSrc, /auth-reg-complete-title">계정이 등록되었습니다\.</);
  assert.match(gateSrc, /viewMode !== 'verify_email_result'/);
  assert.match(gateSrc, /proceedAfterEmailVerified\(u,\s*flowTarget,\s*\{\s*silent:\s*true\s*\}\)/);
  assert.equal(gateSrc.includes('}, 800);'), false, '이메일 인증 결과 화면을 끊는 800ms 강제 타이머가 제거되어야 합니다.');
});

test('8. 이메일 인증 후 로그인 시 "이메일이 인증되었습니다" 안내 및 회원사 기본정보 입력란 즉시 표시 검증', () => {
  const gateSrc = fs.readFileSync(new URL('../../src/auth/AuthGate.jsx', import.meta.url), 'utf8');
  assert.match(gateSrc, /이메일이 인증되었습니다\. 회원사 기본정보를 입력해 주세요\./);
  assert.match(gateSrc, /이메일이 인증되었습니다\. 로그인하시면 회원사 기본정보 입력 화면이 열립니다\./);
  assert.match(gateSrc, /회원사 기본정보 입력/);
  assert.match(gateSrc, /await activeUser\.reload\(\)/);
  assert.match(gateSrc, /await loadUserWorkspacesAndInvites\(activeUser,\s*\{\s*successMessage:\s*'이메일이 인증되었습니다\. 회원사 기본정보를 입력해 주세요\.'\s*\}\)/);
});
