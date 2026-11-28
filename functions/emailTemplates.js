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
  <title>[링커엑스] 가입을 계속하려면 이메일을 확인해 주세요</title>
  <!--[if mso]>
  <style type="text/css">
    body, table, td, a, p, h1 { font-family: 'Malgun Gothic', Dotum, sans-serif !important; }
  </style>
  <![endif]-->
  <style type="text/css">
    @media only screen and (max-width: 520px) {
      .email-outer-pad { padding: 14px 10px !important; }
      .hero-left { padding: 22px 8px 22px 20px !important; width: 54% !important; }
      .hero-right { padding: 8px 8px 0 0 !important; width: 46% !important; }
      .hero-kicker { margin-top: 16px !important; font-size: 9.5px !important; letter-spacing: 1.2px !important; }
      .hero-title { font-size: 23px !important; line-height: 1.25 !important; }
      .body-cell { padding: 28px 20px 26px !important; }
      .body-h1 { font-size: 22px !important; }
      .cta-btn { max-width: 100% !important; padding: 15px 20px !important; font-size: 16px !important; }
      .footer-cell { padding: 20px 18px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #e9eff7; font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif; -webkit-font-smoothing: antialiased; word-break: keep-all;">
  <!-- Hidden Preheader -->
  <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: #e9eff7; opacity: 0;">
    링커엑스 회원가입을 계속하려면 이메일 인증을 완료해 주세요. &zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-outer-pad" style="background-color: #e9eff7; padding: 28px 14px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; border: 1px solid #d8e2f0; box-shadow: 0 12px 32px rgba(7, 19, 41, 0.12); overflow: hidden;">

          <!-- 1. Midnight Navy Hero Banner -->
          <tr>
            <td style="background-color: #061228; background-image: linear-gradient(90deg, #091a3d 0%, #061228 48%, #061228 100%); padding: 0;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <!-- Left Brand + Headline Column -->
                  <td width="52%" valign="middle" class="hero-left" style="padding: 28px 8px 30px 34px; text-align: left;">
                    <!-- Brand Lockup (Pure text fallback preserved when images blocked) -->
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td valign="middle" style="padding-right: 9px;">
                          <img src="${assetBase}/assets/email/icon-link-mark.png" width="30" height="20" alt="" style="display: block; width: 30px; height: 20px; border: 0;">
                        </td>
                        <td valign="middle" style="font-family: Arial, -apple-system, BlinkMacSystemFont, 'Malgun Gothic', sans-serif; font-size: 20px; font-weight: 900; letter-spacing: 0.6px; color: #ffffff; line-height: 1; white-space: nowrap;">
                          LINKER-X
                        </td>
                        <td valign="middle" style="padding-left: 7px; font-size: 11px; font-weight: 600; color: #82a4d8; line-height: 1; white-space: nowrap;">
                          링커엑스
                        </td>
                      </tr>
                    </table>

                    <!-- Kicker -->
                    <p class="hero-kicker" style="margin: 26px 0 10px 0; font-family: Arial, sans-serif; font-size: 11px; font-weight: 700; letter-spacing: 1.8px; color: #8ca8d4; line-height: 1.2;">
                      B2B LOGISTICS SaaS<span style="display: inline-block; width: 26px; height: 2px; background-color: #2563eb; vertical-align: middle; margin-left: 8px; font-size: 0; line-height: 0;">&nbsp;</span>
                    </p>

                    <!-- Display Headline -->
                    <p class="hero-title" style="margin: 0; font-size: 31px; font-weight: 900; line-height: 1.24; letter-spacing: -0.9px; color: #ffffff;">
                      더 안전한<br><span style="color: #2684ff;">연결</span><span style="color: #ffffff;">의 시작</span>
                    </p>
                  </td>

                  <!-- Right 3D Interlocked Link & Shield Visual -->
                  <td width="48%" valign="bottom" align="right" class="hero-right" style="padding: 12px 10px 0 0;">
                    <img src="${assetBase}/assets/email/hero-link-shield.png" width="268" alt="LINKER-X 보안 연결" style="display: block; width: 100%; max-width: 268px; height: auto; border: 0; margin-left: auto;">
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- 2. Main White Verification Body -->
          <tr>
            <td class="body-cell" style="background-color: #ffffff; padding: 36px 36px 30px 36px; text-align: center;">
              <!-- Envelope & Checkmark Icon -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center" style="padding: 0 0 16px 0;">
                    <img src="${assetBase}/assets/email/icon-envelope-check.png" width="96" height="96" alt="이메일 인증 안내" style="display: block; width: 96px; height: 96px; border: 0; margin: 0 auto;">
                  </td>
                </tr>
              </table>

              <h1 class="body-h1" style="margin: 0 0 12px 0; font-size: 27px; font-weight: 900; color: #0a1628; line-height: 1.3; letter-spacing: -0.7px;">
                이메일 주소를 확인해 주세요
              </h1>

              <p style="margin: 0 0 28px 0; font-size: 15px; color: #3c4b64; line-height: 1.65;">
                링커엑스에 가입해 주셔서 감사합니다.<br>
                아래 버튼을 눌러 이메일을 확인하고 가입을 계속해 주세요.
              </p>

              <!-- Primary CTA Button (Minimum 48px touch target for mobile) -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 0 0 26px 0;">
                <tr>
                  <td align="center">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeLink}" style="height:54px;v-text-anchor:middle;width:300px;" arcsize="18%" stroke="f" fillcolor="#2563eb">
                      <w:anchorlock/>
                      <center style="color:#ffffff;font-family:'Malgun Gothic',sans-serif;font-size:17px;font-weight:bold;">이메일 인증하기 &nbsp;&rsaquo;</center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-- -->
                    <a href="${safeLink}" target="_blank" rel="noopener noreferrer" class="cta-btn" style="display: block; width: 100%; max-width: 310px; box-sizing: border-box; background-color: #2563eb; background-image: linear-gradient(90deg, #0047e1 0%, #1754f2 55%, #2563eb 100%); color: #ffffff !important; text-align: center; font-size: 17px; font-weight: 800; text-decoration: none; padding: 16px 28px; border-radius: 10px; line-height: 1.25; box-shadow: 0 8px 20px rgba(0, 71, 225, 0.28);">
                      이메일 인증하기 &nbsp;&#8250;
                    </a>
                    <!--<![endif]-->
                  </td>
                </tr>
              </table>

              <!-- Security Expiry Notice Pill -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #eff4fb; border: 1px solid #e1ebf8; border-radius: 10px; margin: 0 0 18px 0;">
                <tr>
                  <td style="padding: 13px 18px;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                      <tr>
                        <td width="24" valign="middle" style="padding-right: 12px;">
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

              <p style="margin: 0 0 16px 0; font-size: 12.5px; color: #64748b; line-height: 1.5; text-align: center;">
                가입을 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다.
              </p>

              <!-- Direct Link Fallback Box (For broken buttons or copy-paste) -->
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; text-align: left;">
                <p style="margin: 0 0 5px 0; font-size: 11.5px; font-weight: 600; color: #64748b; line-height: 1.4;">
                  버튼이 클릭되지 않으시면 아래 링크를 복사하여 브라우저 주소창에 입력해 주세요:
                </p>
                <p style="margin: 0; font-size: 11.5px; color: #2563eb; word-break: break-all; line-height: 1.4;">
                  <a href="${safeLink}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: underline;">${safeLink}</a>
                </p>
              </div>

              ${displayEmail ? `
              <p style="margin: 14px 0 0 0; font-size: 12px; color: #94a3b8; text-align: center;">
                수신 이메일: ${displayEmail}
              </p>` : ''}
            </td>
          </tr>

          <!-- 3. Midnight Navy Footer Bar -->
          <tr>
            <td class="footer-cell" style="background-color: #071329; padding: 24px 32px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="middle" style="padding-right: 18px; border-right: 1px solid #223557; white-space: nowrap; width: 1%;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td valign="middle" style="padding-right: 8px;">
                          <img src="${assetBase}/assets/email/icon-link-mark.png" width="24" height="16" alt="" style="display: block; width: 24px; height: 16px; border: 0;">
                        </td>
                        <td valign="middle" style="font-family: Arial, sans-serif; font-size: 16px; font-weight: 900; letter-spacing: 0.5px; color: #ffffff; line-height: 1;">
                          LINKER-X
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td valign="middle" style="padding-left: 18px; text-align: left;">
                    <p style="margin: 0 0 4px 0; font-size: 13px; font-weight: 800; color: #f8fafc; line-height: 1.3;">
                      LINKER-X (링커엑스)
                    </p>
                    <p style="margin: 0; font-size: 11.5px; color: #8da6cb; line-height: 1.45;">
                      B2B 물류 연결 플랫폼 &nbsp;|&nbsp; <a href="mailto:support@linker-x.com" style="color: #8da6cb; text-decoration: none;">support@linker-x.com</a> &nbsp;|&nbsp; www.linker-x.com
                    </p>
                  </td>
                </tr>
              </table>

              <div style="border-top: 1px solid #152748; margin-top: 16px; padding-top: 12px; text-align: left;">
                <p style="margin: 0 0 4px 0; font-size: 12px; font-weight: 700; color: #cbd8ee; line-height: 1.4;">
                  링커엑스 · 주문부터 상차, 전표, 배송까지 한곳에서
                </p>
                <p style="margin: 0 0 6px 0; font-size: 11px; color: #7e97bd; line-height: 1.5;">
                  수주 접수부터 물류 상차, 전자 매출전표 발행, 실시간 배송 및 재고 마감까지 한곳에서 관리하는 통합 물류 솔루션입니다.
                </p>
                <p style="margin: 0; font-size: 11px; color: #617ca5; line-height: 1.5;">
                  문의: support@linker-x.com (평일 09:00 ~ 18:00) &nbsp;|&nbsp; <span style="white-space: nowrap;">© LINKER-X. All rights reserved.</span>
                </p>
              </div>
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

  return `[링커엑스] 가입을 계속하려면 이메일을 확인해 주세요

이메일 주소를 확인해 주세요

링커엑스에 가입해 주셔서 감사합니다.
아래 링크를 브라우저에 입력하여 이메일을 확인하고 가입을 계속해 주세요.

이메일 인증 링크:
${safeLink}

보안을 위해 링크는 발송 후 일정 시간이 지나면 만료될 수 있습니다.
가입을 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다.
${displayEmail ? `수신 이메일: ${displayEmail}\n` : ''}
------------------------------------------------------------
LINKER-X (링커엑스) | B2B 물류 연결 플랫폼 | www.linker-x.com
링커엑스 · 주문부터 상차, 전표, 배송까지 한곳에서
수주 접수부터 물류 상차, 전자 매출전표 발행, 실시간 배송 및 재고 마감까지 한곳에서 관리하는 통합 물류 솔루션입니다.

문의: support@linker-x.com (평일 09:00 ~ 18:00) | 링커엑스 고객지원센터
© LINKER-X. All rights reserved.
`;
}
