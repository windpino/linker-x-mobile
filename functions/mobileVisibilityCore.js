export const MOBILE_MENU_GROUPS = [
  {
    "category": "바로가기",
    "items": [
      "거래처몰"
    ]
  },
  {
    "category": "기초자료등록",
    "items": [
      "직원관리",
      "창고관리",
      "거래처등록/관리",
      "품목등록/관리",
      "창고별 기초재고 일괄설정"
    ]
  },
  {
    "category": "스마트지원",
    "items": [
      "일정추가",
      "매출보고서",
      "수주보고서",
      "전표수정/삭제 보고서",
      "직원 실적 보고서",
      "미수금관리",
      "최근 처리 현황 보고서",
      "세금신고 지원 보고서",
      "거래처별 특별단가 관리"
    ]
  },
  {
    "category": "매입/발주관리",
    "items": [
      "매입전표 등록",
      "매입전표 관리",
      "발주 등록"
    ]
  },
  {
    "category": "매출/수주관리",
    "items": [
      "매출 전표",
      "매출전표내역",
      "매출원장",
      "수주 등록",
      "수주목록",
      "견적서",
      "견적서 관리"
    ]
  },
  {
    "category": "입출금관리",
    "items": [
      "계좌관리",
      "결산보고서",
      "일자별 입출금 현황",
      "계좌별 입출금 현황",
      "입금전표발행",
      "출금전표발행",
      "금전출납부",
      "경비출금"
    ]
  },
  {
    "category": "재고관리",
    "items": [
      "실재고 입력",
      "재고이동",
      "일자별 재고이동",
      "최종재고",
      "매입처별 재고",
      "재고조정 (손실처리)",
      "재고 불일치 현황"
    ]
  },
  {
    "category": "데이터관리",
    "items": [
      "데이터 전체 저장/불러오기/삭제"
    ]
  },
  {
    "category": "환경설정",
    "items": [
      "모바일 전용 환경설정",
      "회사/시스템 환경설정"
    ]
  },
  {
    "category": "핵심 업무",
    "items": [
      "상차",
      "배송순서"
    ]
  }
];
export const mobileMenuKey = name => `mobile_visible_${name}`;
export const MOBILE_MENU_KEYS = MOBILE_MENU_GROUPS.flatMap(group => group.items.map(mobileMenuKey));
export const isMobileMenuVisible = (user, name) => { if (!user) return false; if (user.authRole !== 'tenant_staff' && (user.authRole === 'tenant_admin' || user.isTenantAdmin === true || user.role === 'admin' || user.isCompanyAdmin === true)) return true; return user.permissions?.[mobileMenuKey(name)] !== false; };
export function selectMobileVisibility(raw = {}) { return Object.fromEntries(MOBILE_MENU_KEYS.filter(k => typeof raw[k] === 'boolean').map(k => [k, raw[k]])); }
