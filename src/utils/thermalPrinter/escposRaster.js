/**
 * 58mm ESC/POS Thermal Receipt Raster Renderer & Byte Encoder
 *
 * Designed for EPSON ESC/POS 58mm thermal printers (e.g., CY-BX58G / GB2312 default charset, no auto-cutter).
 * Renders Korean text cleanly via HTML5 Canvas (384px = 48 bytes/line @ 203 dpi) and encodes to
 * ESC @ + GS v 0 monochrome raster bands + ESC d paper feed so Korean never garbles on GB2312 printers.
 */

export const PAPER_WIDTH_PX = 384;
export const PAPER_BYTES_PER_ROW = PAPER_WIDTH_PX / 8; // 48 bytes
const MAX_BAND_HEIGHT = 1600; // Single continuous GS v 0 band for normal receipts prevents inter-band horizontal gaps

const formatMoney = (value) => `${(Number(value) || 0).toLocaleString('ko-KR')}원`;
const formatNumber = (value) => (Number(value) || 0).toLocaleString('ko-KR');

/**
 * Pure ESC/POS monochrome raster byte encoder (unit-testable without DOM).
 *
 * @param {object} params
 * @param {number} params.width - Pixel width (padded to multiple of 8; 384 for 58mm)
 * @param {number} params.height - Pixel height
 * @param {Uint8Array|number[]} params.pixels - 1 = black dot, 0 = white dot (length >= width * height)
 * @param {number} [params.feedLines=5] - Blank lines fed after image for clean manual tear-off (no auto-cutter)
 * @returns {Uint8Array}
 */
export function encodeMonochromeBitmapToEscPos({ width, height, pixels, feedLines = 5 }) {
  const safeWidth = Math.max(8, Math.ceil(width / 8) * 8);
  const bytesPerRow = safeWidth / 8;
  const safeHeight = Math.max(1, Math.floor(height));
  const safeFeed = Math.max(0, Math.min(20, Math.floor(feedLines)));

  const chunks = [];

  // ESC @ : Initialize printer, ESC 3 0 : Set line spacing to 0 dots (prevents horizontal gaps between raster blocks)
  chunks.push(new Uint8Array([0x1b, 0x40, 0x1b, 0x33, 0x00]));

  // Slice image vertically only if taller than MAX_BAND_HEIGHT
  for (let startY = 0; startY < safeHeight; startY += MAX_BAND_HEIGHT) {
    const bandHeight = Math.min(MAX_BAND_HEIGHT, safeHeight - startY);
    const xL = bytesPerRow & 0xff;
    const xH = (bytesPerRow >> 8) & 0xff;
    const yL = bandHeight & 0xff;
    const yH = (bandHeight >> 8) & 0xff;

    // GS v 0 m xL xH yL yH (m = 0x00 normal mode)
    const header = new Uint8Array([0x1d, 0x76, 0x30, 0x00, xL, xH, yL, yH]);
    const bandData = new Uint8Array(bytesPerRow * bandHeight);

    for (let row = 0; row < bandHeight; row += 1) {
      const y = startY + row;
      const srcRowOffset = y * width;
      const dstRowOffset = row * bytesPerRow;

      for (let byteIdx = 0; byteIdx < bytesPerRow; byteIdx += 1) {
        let byteVal = 0;
        const baseX = byteIdx * 8;
        for (let bit = 0; bit < 8; bit += 1) {
          const x = baseX + bit;
          if (x < width && pixels[srcRowOffset + x]) {
            byteVal |= 0x80 >> bit;
          }
        }
        bandData[dstRowOffset + byteIdx] = byteVal;
      }
    }

    chunks.push(header, bandData);
  }

  // ESC 2 : Restore default line spacing, ESC d n : Print and feed n lines (manual tear-off; no auto-cut)
  chunks.push(new Uint8Array([0x1b, 0x32]));
  if (safeFeed > 0) {
    chunks.push(new Uint8Array([0x1b, 0x64, safeFeed]));
  }

  const totalLength = chunks.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/**
 * Sample test receipt data (strictly non-production sample; no real customer data).
 */
export function buildSampleReceiptData(now = new Date()) {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');

  return {
    title: '링커엑스 테스트',
    subtitle: '58mm 블루투스 전표 출력 시험',
    dateText: `${yyyy}-${mm}-${dd} ${hh}:${mi}`,
    invoiceNo: 'TEST-58MM',
    supplierName: '링커엑스 (LINKER-X)',
    partnerName: '테스트 거래처',
    items: [
      {
        name: '냉동크릴',
        qtyText: '2박스',
        unitPrice: 5000,
        amount: 10000,
      },
    ],
    totalQtyText: '2박스',
    totalAmount: 10000,
    footerLines: [
      '한글 출력 및 58mm 폭 잘림 확인용',
      '감사합니다.',
    ],
    showSignature: false,
  };
}

/**
 * Build 58mm receipt data from live SalesInvoice screen state.
 */
export function buildSalesInvoiceReceiptData({
  invoiceData = {},
  companyInfo = {},
  partnerObj = {},
  previousBalance = 0,
  finalBalance = 0,
  showReceiptSignature = true,
}) {
  const rawItems = Array.isArray(invoiceData.items) ? invoiceData.items : [];
  const items = rawItems.map((item) => {
    const nameParts = [item.name || '품목'];
    if (item.spec) nameParts.push(`(${item.spec})`);
    return {
      name: nameParts.join(' '),
      qtyText: item.isBox ? `1박스(${item.qty})` : String(item.qty ?? 0),
      unitPrice: Number(item.price) || 0,
      amount: Number(item.total) || 0,
    };
  });

  const totalAmount = items.reduce((sum, it) => sum + it.amount, 0);
  const totalQty = rawItems.reduce((sum, it) => sum + (Number(it.qty) || 0), 0);
  const payments = invoiceData.payments || {};
  const paymentBreakdown = [
    { label: '현금', amount: Number(payments.cash) || 0 },
    { label: '계좌', amount: Number(payments.account) || 0 },
    { label: '카드', amount: Number(payments.card) || 0 },
    { label: '어음', amount: Number(payments.bill) || 0 },
  ].filter((p) => p.amount !== 0);

  return {
    title: '거래명세표',
    subtitle: '',
    dateText: invoiceData.date || '',
    invoiceNo: invoiceData.id ? String(invoiceData.id) : '-',
    supplierName: companyInfo.companyName || companyInfo.name || '본사',
    supplierPhone: companyInfo.phone || companyInfo.tel || '',
    partnerName: partnerObj.name || invoiceData.partner || '-',
    partnerPhone: partnerObj.phone || partnerObj.mobile || partnerObj.tel || '',
    items,
    totalQtyText: `${totalQty}`,
    totalAmount,
    paymentBreakdown,
    previousBalance: Number(previousBalance) || 0,
    receivedAmount: Number(invoiceData.receivedAmount) || 0,
    finalBalance: Number(finalBalance) || 0,
    showSignature: Boolean(showReceiptSignature),
    footerLines: ['감사합니다.'],
  };
}

function wrapTextLines(ctx, text, maxWidth) {
  const safeText = String(text || '');
  if (!safeText) return [''];
  const lines = [];
  let current = '';

  for (const ch of safeText) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Render receiptData onto a 384px-wide monochrome HTML5 Canvas and return preview + ESC/POS bytes.
 */
export function renderReceiptToCanvas(receiptData, { width = PAPER_WIDTH_PX, feedLines = 5 } = {}) {
  if (typeof document === 'undefined') {
    throw new Error('브라우저 Canvas 환경에서만 영수증 이미지를 생성할 수 있습니다.');
  }

  const canvas = document.createElement('canvas');
  const paddingX = 4;
  const contentWidth = width - paddingX * 2;
  const fontFamily = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", "Roboto", sans-serif';

  // Measure pass using a scratch context
  canvas.width = width;
  canvas.height = 100;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const commands = [];
  let y = 12;

  const pushDivider = (style = 'solid') => {
    y = Math.round(y + 8);
    commands.push({ type: 'divider', y, style });
    y = Math.round(y + 13);
  };

  const pushCenterText = (text, size, weight = '800', lineGap = 8) => {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    const lines = wrapTextLines(ctx, text, contentWidth);
    for (const line of lines) {
      commands.push({ type: 'text', text: line, x: Math.round(width / 2), y: Math.round(y), align: 'center', font: `${weight} ${size}px ${fontFamily}` });
      y += size + lineGap;
    }
  };

  const pushKeyValue = (label, value, size = 25, weight = '700', valueWeight = '800') => {
    ctx.font = `${valueWeight} ${size}px ${fontFamily}`;
    const valueWidth = ctx.measureText(value).width;
    const maxLabelWidth = Math.max(64, contentWidth - valueWidth - 8);
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    const labelLines = wrapTextLines(ctx, label, maxLabelWidth);
    labelLines.forEach((line, idx) => {
      commands.push({ type: 'text', text: line, x: paddingX, y: Math.round(y), align: 'left', font: `${weight} ${size}px ${fontFamily}` });
      if (idx === 0) {
        commands.push({ type: 'text', text: value, x: width - paddingX, y: Math.round(y), align: 'right', font: `${valueWeight} ${size}px ${fontFamily}` });
      }
      y += size + 9;
    });
  };

  // 1. Header
  pushCenterText(receiptData.title || '거래명세표', 42, '900', 10);
  if (receiptData.subtitle) {
    pushCenterText(receiptData.subtitle, 25, '800', 8);
  }
  pushDivider('double');

  // 2. Metadata
  if (receiptData.dateText) pushKeyValue('일자', receiptData.dateText, 24, '700', '800');
  if (receiptData.invoiceNo && receiptData.invoiceNo !== '-') pushKeyValue('전표번호', receiptData.invoiceNo, 24, '700', '800');
  if (receiptData.supplierName) pushKeyValue('공급자', receiptData.supplierName, 25, '700', '800');
  if (receiptData.supplierPhone) pushKeyValue('연락처', receiptData.supplierPhone, 23, '700', '800');
  if (receiptData.partnerName) pushKeyValue('거래처', `${receiptData.partnerName} 귀하`, 27, '800', '900');
  if (receiptData.partnerPhone) pushKeyValue('거래처전화', receiptData.partnerPhone, 23, '700', '800');

  pushDivider('solid');

  // 3. Items table header
  const colQtyX = width - paddingX - 180;
  const colAmountX = width - paddingX;
  commands.push({ type: 'text', text: '품목', x: paddingX, y: Math.round(y), align: 'left', font: `800 25px ${fontFamily}` });
  commands.push({ type: 'text', text: '수량', x: colQtyX, y: Math.round(y), align: 'right', font: `800 25px ${fontFamily}` });
  commands.push({ type: 'text', text: '금액', x: colAmountX, y: Math.round(y), align: 'right', font: `800 25px ${fontFamily}` });
  y += 32;
  pushDivider('dashed');

  // 4. Items rows (large crisp Korean text; wrapped cleanly so nothing ever clips on 58mm)
  const items = Array.isArray(receiptData.items) ? receiptData.items : [];
  for (const item of items) {
    const qtyStr = String(item.qtyText ?? '');
    const amtStr = formatMoney(item.amount);
    const nameStr = String(item.name || '품목');

    ctx.font = `900 30px ${fontFamily}`;
    const nameLines = wrapTextLines(ctx, nameStr, contentWidth);
    for (const line of nameLines) {
      commands.push({ type: 'text', text: line, x: paddingX, y: Math.round(y), align: 'left', font: `900 30px ${fontFamily}` });
      y += 37;
    }

    const detailLeft = item.unitPrice ? `단가 ${formatNumber(item.unitPrice)}` : '';
    if (detailLeft) {
      commands.push({ type: 'text', text: detailLeft, x: paddingX + 2, y: Math.round(y + 2), align: 'left', font: `700 22px ${fontFamily}` });
    }
    commands.push({ type: 'text', text: qtyStr, x: colQtyX, y: Math.round(y), align: 'right', font: `800 25px ${fontFamily}` });
    commands.push({ type: 'text', text: amtStr, x: colAmountX, y: Math.round(y - 1), align: 'right', font: `900 27px ${fontFamily}` });
    y += 36;
  }

  pushDivider('double');

  // 5. Grand Total
  pushKeyValue('합 계', formatMoney(receiptData.totalAmount), 35, '900', '900');

  // 6. Payments & Balance (live invoice only)
  const hasBalanceInfo =
    receiptData.previousBalance !== undefined ||
    receiptData.receivedAmount !== undefined ||
    receiptData.finalBalance !== undefined;

  if (Array.isArray(receiptData.paymentBreakdown) && receiptData.paymentBreakdown.length > 0) {
    pushDivider('dashed');
    for (const p of receiptData.paymentBreakdown) {
      pushKeyValue(`입금(${p.label})`, formatMoney(p.amount), 24, '700', '800');
    }
  }

  if (hasBalanceInfo) {
    pushDivider('dashed');
    pushKeyValue('전미수', formatMoney(receiptData.previousBalance), 25, '700', '800');
    pushKeyValue('입금합계', formatMoney(receiptData.receivedAmount), 25, '700', '800');
    pushKeyValue('현미수', formatMoney(receiptData.finalBalance), 29, '900', '900');
  }

  // 7. Signature Box
  if (receiptData.showSignature) {
    pushDivider('solid');
    commands.push({ type: 'text', text: '상기 물품을 정히 인수함.', x: paddingX, y: Math.round(y), align: 'left', font: `700 23px ${fontFamily}` });
    y += 34;
    commands.push({ type: 'text', text: '인수자 :', x: paddingX, y: Math.round(y), align: 'left', font: `800 25px ${fontFamily}` });
    commands.push({ type: 'text', text: '( 서명 )', x: width - paddingX, y: Math.round(y), align: 'right', font: `700 24px ${fontFamily}` });
    y += 38;
  }

  // 8. Footer
  if (Array.isArray(receiptData.footerLines) && receiptData.footerLines.length > 0) {
    pushDivider('dashed');
    for (const line of receiptData.footerLines) {
      pushCenterText(line, 23, '700', 7);
    }
  }

  y += 16;
  const finalHeight = Math.ceil(y);

  // Paint pass (high-contrast crisp monochrome for 203-dpi thermal head)
  canvas.width = width;
  canvas.height = finalHeight;
  const paintCtx = canvas.getContext('2d', { willReadFrequently: true });
  paintCtx.imageSmoothingEnabled = false;
  paintCtx.fillStyle = '#ffffff';
  paintCtx.fillRect(0, 0, width, finalHeight);
  paintCtx.fillStyle = '#000000';
  paintCtx.strokeStyle = '#000000';
  paintCtx.textBaseline = 'top';

  for (const cmd of commands) {
    if (cmd.type === 'text') {
      paintCtx.font = cmd.font;
      paintCtx.textAlign = cmd.align;
      paintCtx.fillText(cmd.text, cmd.x, cmd.y);
    } else if (cmd.type === 'divider') {
      paintCtx.beginPath();
      if (cmd.style === 'dashed') {
        paintCtx.setLineDash([8, 5]);
        paintCtx.lineWidth = 2;
        paintCtx.moveTo(paddingX, cmd.y);
        paintCtx.lineTo(width - paddingX, cmd.y);
        paintCtx.stroke();
        paintCtx.setLineDash([]);
      } else if (cmd.style === 'double') {
        paintCtx.lineWidth = 2.5;
        paintCtx.moveTo(paddingX, cmd.y - 3);
        paintCtx.lineTo(width - paddingX, cmd.y - 3);
        paintCtx.moveTo(paddingX, cmd.y + 3);
        paintCtx.lineTo(width - paddingX, cmd.y + 3);
        paintCtx.stroke();
      } else {
        paintCtx.lineWidth = 2.5;
        paintCtx.moveTo(paddingX, cmd.y);
        paintCtx.lineTo(width - paddingX, cmd.y);
        paintCtx.stroke();
      }
    }
  }

  // Convert RGBA canvas to crisp 1-bit monochrome pixels (tight threshold 155 eliminates gray anti-alias halos)
  const imgData = paintCtx.getImageData(0, 0, width, finalHeight).data;
  const pixels = new Uint8Array(width * finalHeight);
  for (let i = 0, p = 0; i < imgData.length; i += 4, p += 1) {
    const lum = imgData[i] * 0.299 + imgData[i + 1] * 0.587 + imgData[i + 2] * 0.114;
    pixels[p] = lum < 155 ? 1 : 0;
  }

  const escposBytes = encodeMonochromeBitmapToEscPos({
    width,
    height: finalHeight,
    pixels,
    feedLines,
  });

  return {
    canvas,
    previewDataUrl: canvas.toDataURL('image/png'),
    width,
    height: finalHeight,
    escposBytes,
  };
}
