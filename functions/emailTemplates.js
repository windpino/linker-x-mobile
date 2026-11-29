/**
 * Linker X Brand Verification Email Templates
 * Compatible with Naver Mail, Gmail (Web/Mobile), Outlook, Apple Mail
 */

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));

export function generateVerificationEmailHtml({ link, email, assetBaseUrl } = {}) {
  // Ensure safe link URL (never logs or leaks sensitive tokens outside email body)
  const safeLink = escapeHtml(link || '#');
  const displayEmail = escapeHtml(email || '');
  const rawAssetBase =
    assetBaseUrl !== undefined
      ? assetBaseUrl
      : (typeof process !== 'undefined' && process.env && process.env.EMAIL_ASSET_BASE_URL) ||
        'https://linker-x-mobile.vercel.app';
  const assetBase = escapeHtml(String(rawAssetBase).replace(/\/+$/, ''));

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>[링커엑스] 이메일 주소를 확인해 주세요</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td, a, p, h1, h2 { font-family: 'Malgun Gothic', Dotum, sans-serif !important; }
  </style>
  <![endif]-->
  <style type="text/css">
    @media only screen and (max-width: 500px) {
      .email-outer-pad { padding: 12px 8px !important; }
      .hero-left { padding: 22px 8px 22px 20px !important; width: 54% !important; }
      .hero-right { padding: 8px 6px 0 0 !important; width: 46% !important; }
      .hero-kicker { margin-top: 16px !important; font-size: 9.5px !important; letter-spacing: 1.2px !important; }
      .hero-title { font-size: 22px !important; line-height: 1.25 !important; }
      .body-cell { padding: 26px 18px 22px !important; }
      .body-h1 { font-size: 22px !important; }
      .feature-h2 { font-size: 20px !important; }
      .cta-btn { max-width: 100% !important; padding: 15px 18px !important; font-size: 16px !important; }
      .feature-pill-col { display: block !important; width: 100% !important; padding: 5px 0 !important; box-sizing: border-box !important; }
      .feature-pill-spacer { display: none !important; width: 0 !important; }
      .footer-cell { padding: 16px 14px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #e9eff7; font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif; -webkit-font-smoothing: antialiased; word-break: keep-all;">
  <!-- Hidden Preheader -->
  <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: #e9eff7; opacity: 0;">
    링커엑스 회원가입을 위해 아래 버튼을 눌러 이메일 인증을 완료해 주세요. &zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-outer-pad" style="background-color: #e9eff7; padding: 28px 14px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; border: 1px solid #d8e2f0; box-shadow: 0 14px 36px rgba(7, 19, 41, 0.14); overflow: hidden;">

          <!-- 1. Midnight Navy Hero Banner -->
          <tr>
            <td style="background-color: #051229; background-image: linear-gradient(125deg, #051229 0%, #0a214d 55%, #06132b 100%); padding: 0;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <!-- Left Brand + Headline Column -->
                  <td width="50%" valign="middle" class="hero-left" style="padding: 28px 8px 28px 34px; text-align: left;">
                    <!-- Brand Lockup -->
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td valign="middle" style="padding-right: 10px;">
                          <img src="${assetBase}/assets/email/icon-link-mark.png" width="32" height="22" alt="" style="display: block; width: 32px; height: 22px; border: 0;">
                        </td>
                        <td valign="middle" style="font-family: Arial, -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif; font-size: 20px; font-weight: 900; letter-spacing: 0.7px; color: #ffffff; line-height: 1; white-space: nowrap;">
                          LINKER-X
                        </td>
                      </tr>
                    </table>

                    <!-- Kicker -->
                    <p class="hero-kicker" style="margin: 24px 0 10px 0; font-family: Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 1.8px; color: #9db7de; line-height: 1.2;">
                      B2B LOGISTICS SaaS<span style="display: inline-block; width: 28px; height: 2px; background-color: #3b82f6; vertical-align: middle; margin-left: 8px; font-size: 0; line-height: 0;">&nbsp;</span>
                    </p>

                    <!-- Display Headline -->
                    <p class="hero-title" style="margin: 0; font-size: 31px; font-weight: 900; line-height: 1.24; letter-spacing: -0.9px; color: #ffffff;">
                      더 안전한<br><span style="color: #2684ff;">연결</span><span style="color: #ffffff;">의 시작</span>
                    </p>
                  </td>

                  <!-- Right 3D Interlocked Link & Shield Visual -->
                  <td width="50%" valign="bottom" align="right" class="hero-right" style="padding: 10px 10px 0 0;">
                    <img src="${assetBase}/assets/email/hero-link-shield.png" width="272" alt="LINKER-X 보안 연결" style="display: block; width: 100%; max-width: 272px; height: auto; border: 0; margin-left: auto;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- 2. Main White Verification Body -->
          <tr>
            <td class="body-cell" style="background-color: #ffffff; padding: 34px 36px 26px 36px; text-align: center;">
              <!-- Envelope & Checkmark Icon -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" style="padding: 0 0 14px 0;">
                    <img src="${assetBase}/assets/email/icon-envelope-check.png" width="84" height="84" alt="이메일 인증 안내" style="display: block; width: 84px; height: 84px; border: 0; margin: 0 auto;">
                  </td>
                </tr>
              </table>

              <h1 class="body-h1" style="margin: 0 0 10px 0; font-size: 27px; font-weight: 900; color: #0a1628; line-height: 1.3; letter-spacing: -0.7px;">
                이메일 주소를 확인해 주세요
              </h1>

              <p style="margin: 0 0 24px 0; font-size: 15px; color: #475569; line-height: 1.6;">
                아래 버튼을 눌러 이메일 인증을 완료해 주세요.
              </p>

              <!-- Primary Clickable CTA Button -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 22px 0;">
                <tr>
                  <td align="center">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeLink}" style="height:52px;v-text-anchor:middle;width:330px;" arcsize="18%" stroke="f" fillcolor="#0044e8">
                      <w:anchorlock/>
                      <center style="color:#ffffff;font-family:'Malgun Gothic',sans-serif;font-size:17px;font-weight:bold;">이메일 인증하기 &nbsp;&rsaquo;</center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-- -->
                    <a href="${safeLink}" target="_blank" rel="noopener noreferrer" class="cta-btn" style="display: block; width: 100%; max-width: 340px; box-sizing: border-box; background-color: #2563eb; background-image: linear-gradient(90deg, #0042dc 0%, #0044e8 50%, #1452f0 100%); color: #ffffff !important; text-align: center; font-size: 17px; font-weight: 800; text-decoration: none; padding: 15px 28px; border-radius: 10px; line-height: 1.25; box-shadow: 0 8px 20px rgba(0, 68, 232, 0.28);">
                      이메일 인증하기 &nbsp;&#8250;
                    </a>
                    <!--<![endif]-->
                  </td>
                </tr>
              </table>

              <!-- Security Expiry Notice Pill -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #eef4fc; border: 1px solid #e1ebf8; border-radius: 10px; margin: 0;">
                <tr>
                  <td style="padding: 12px 18px;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                      <tr>
                        <td width="22" valign="middle" style="padding-right: 12px;">
                          <img src="${assetBase}/assets/email/icon-shield-check.png" width="20" height="20" alt="보안 안내" style="display: block; width: 20px; height: 20px; border: 0;">
                        </td>
                        <td width="1" valign="middle" style="border-left: 1px solid #cbd9ee; font-size: 0; line-height: 0;">&nbsp;</td>
                        <td valign="middle" style="padding-left: 12px; font-size: 13px; color: #334155; font-weight: 500; text-align: left; line-height: 1.45;">
                          보안을 위해 링크는 발송 후 일정 시간이 지나면 만료될 수 있습니다.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Horizontal Divider -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td style="border-top: 1px solid #e2e8f0; padding-top: 24px; margin-top: 26px; font-size: 0; line-height: 0;">&nbsp;</td>
                </tr>
              </table>

              <!-- Feature Showcase Section -->
              <h2 class="feature-h2" style="margin: 0 0 8px 0; font-size: 24px; font-weight: 900; color: #0a1628; line-height: 1.3; letter-spacing: -0.6px;">
                주문부터 배송까지, <span style="color: #0044e8;">하나로 연결</span>
              </h2>

              <p style="margin: 0 0 22px 0; font-size: 14px; color: #475569; line-height: 1.55;">
                복잡한 물류 업무를 링커엑스에서 더 간편하게 관리하세요.
              </p>

              <!-- 3 Feature Pills Row -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 22px 0;">
                <tr>
                  <!-- Pill 1: 주문 관리 -->
                  <td width="31%" valign="middle" class="feature-pill-col" style="padding: 0;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #eef4fc; border: 1px solid #e2ecf8; border-radius: 12px;">
                      <tr>
                        <td align="center" style="padding: 11px 8px;">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                            <tr>
                              <td valign="middle" style="padding-right: 9px;">
                                <img src="${assetBase}/assets/email/icon-feature-order.png" width="32" height="32" alt="" style="display: block; width: 32px; height: 32px; border: 0;">
                              </td>
                              <td valign="middle" style="font-size: 14px; font-weight: 800; color: #0f172a; line-height: 1.2; white-space: nowrap;">
                                주문 관리
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>

                  <td width="3%" class="feature-pill-spacer" style="font-size: 0; line-height: 0;">&nbsp;</td>

                  <!-- Pill 2: 상차·전표 -->
                  <td width="32%" valign="middle" class="feature-pill-col" style="padding: 0;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #eef4fc; border: 1px solid #e2ecf8; border-radius: 12px;">
                      <tr>
                        <td align="center" style="padding: 11px 8px;">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                            <tr>
                              <td valign="middle" style="padding-right: 9px;">
                                <img src="${assetBase}/assets/email/icon-feature-dispatch.png" width="36" height="28" alt="" style="display: block; width: 36px; height: 28px; border: 0;">
                              </td>
                              <td valign="middle" style="font-size: 14px; font-weight: 800; color: #0f172a; line-height: 1.2; white-space: nowrap;">
                                상차·전표
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>

                  <td width="3%" class="feature-pill-spacer" style="font-size: 0; line-height: 0;">&nbsp;</td>

                  <!-- Pill 3: 배송·재고 -->
                  <td width="31%" valign="middle" class="feature-pill-col" style="padding: 0;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #eef4fc; border: 1px solid #e2ecf8; border-radius: 12px;">
                      <tr>
                        <td align="center" style="padding: 11px 8px;">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                            <tr>
                              <td valign="middle" style="padding-right: 9px;">
                                <img src="${assetBase}/assets/email/icon-feature-delivery.png" width="32" height="32" alt="" style="display: block; width: 32px; height: 32px; border: 0;">
                              </td>
                              <td valign="middle" style="font-size: 14px; font-weight: 800; color: #0f172a; line-height: 1.2; white-space: nowrap;">
                                배송·재고
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Clean Compact Fallback Notice -->
              <p style="margin: 0 0 6px 0; font-size: 11.5px; color: #94a3b8; line-height: 1.5; text-align: center;">
                가입을 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다.
              </p>
              <p style="margin: 0; font-size: 11.5px; color: #94a3b8; line-height: 1.5; text-align: center; word-break: break-all;">
                버튼이 클릭되지 않으면 아래 링크를 열어 주세요:
                <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline;">${safeLink}</a>
              </p>${displayEmail ? `
              <p style="margin: 6px 0 0 0; font-size: 11.5px; color: #94a3b8; text-align: center;">
                수신 이메일: ${displayEmail}
              </p>` : ''}
            </td>
          </tr>

          <!-- 3. Midnight Navy Footer Bar -->
          <tr>
            <td align="center" class="footer-cell" style="background-color: #06132b; padding: 18px 24px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                <tr>
                  <td valign="middle" style="padding-right: 8px;">
                    <img src="${assetBase}/assets/email/icon-link-mark.png" width="24" height="16" alt="" style="display: block; width: 24px; height: 16px; border: 0;">
                  </td>
                  <td valign="middle" style="font-family: Arial, -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif; font-size: 16px; font-weight: 900; letter-spacing: 0.6px; color: #ffffff; line-height: 1; white-space: nowrap;">
                    LINKER-X
                  </td>
                  <td valign="middle" style="padding: 0 14px; font-size: 14px; color: #364d73; line-height: 1;">
                    |
                  </td>
                  <td valign="middle" style="font-size: 13px; font-weight: 600; color: #cbd5e1; line-height: 1; white-space: nowrap;">
                    B2B 물류 연결 플랫폼
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function generateVerificationEmailPlainText({ link, email } = {}) {
  const safeLink = link || '';
  const displayEmail = email || '';

  return `[링커엑스] 이메일 주소를 확인해 주세요

더 안전한 연결의 시작 · B2B LOGISTICS SaaS

이메일 주소를 확인해 주세요
아래 링크를 열어 이메일 인증을 완료해 주세요.

이메일 인증하기:
${safeLink}

보안을 위해 링크는 발송 후 일정 시간이 지나면 만료될 수 있습니다.

------------------------------------------------------------
주문부터 배송까지, 하나로 연결
복잡한 물류 업무를 링커엑스에서 더 간편하게 관리하세요.
• 주문 관리 · 상차·전표 · 배송·재고

가입을 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다.
${displayEmail ? `수신 이메일: ${displayEmail}\n` : ''}
LINKER-X | B2B 물류 연결 플랫폼
`;
}
