import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAPER_WIDTH_PX,
  PAPER_BYTES_PER_ROW,
  encodeMonochromeBitmapToEscPos,
  buildSampleReceiptData,
  buildSalesInvoiceReceiptData,
} from '../../src/utils/thermalPrinter/escposRaster.js';
import {
  PRINTER_ERROR_CODES,
  classifyPrinterError,
} from '../../src/utils/thermalPrinter/bluetoothPrinter.js';

test('1. 58mm ESC/POS 래스터 인코더: ESC @ + ESC 3 0 + 단일 GS v 0(384px/48바이트) + ESC 2 + 용지 피드 검증', () => {
  const width = PAPER_WIDTH_PX; // 384
  const height = 260; // <= 1600px stays in 1 continuous GS v 0 band to prevent horizontal lines
  const pixels = new Uint8Array(width * height);
  // Set top-left 8 pixels to black (0xFF) on row 0
  for (let x = 0; x < 8; x += 1) pixels[x] = 1;

  const bytes = encodeMonochromeBitmapToEscPos({ width, height, pixels, feedLines: 5 });

  // Starts with ESC @ (0x1B 0x40) + ESC 3 0 (0x1B 0x33 0x00)
  assert.equal(bytes[0], 0x1b);
  assert.equal(bytes[1], 0x40);
  assert.equal(bytes[2], 0x1b);
  assert.equal(bytes[3], 0x33);
  assert.equal(bytes[4], 0x00);

  // Single band header: GS v 0 0x00 xL=48 xH=0 yL=4 yH=1 (260 = 0x0104)
  assert.equal(bytes[5], 0x1d);
  assert.equal(bytes[6], 0x76);
  assert.equal(bytes[7], 0x30);
  assert.equal(bytes[8], 0x00);
  assert.equal(bytes[9], PAPER_BYTES_PER_ROW);
  assert.equal(bytes[10], 0x00);
  assert.equal(bytes[11], 260 & 0xff);
  assert.equal(bytes[12], (260 >> 8) & 0xff);

  // First pixel byte of row 0 is 0xFF
  assert.equal(bytes[13], 0xff);

  // Ends with ESC 2 (0x1B 0x32) + ESC d 5 (0x1B 0x64 0x05) for manual tear-off (no auto-cutter GS V)
  assert.equal(bytes[bytes.length - 5], 0x1b);
  assert.equal(bytes[bytes.length - 4], 0x32);
  assert.equal(bytes[bytes.length - 3], 0x1b);
  assert.equal(bytes[bytes.length - 2], 0x64);
  assert.equal(bytes[bytes.length - 1], 5);
});

test('2. 테스트 샘플 전표 데이터: 실제 거래처 없이 요청된 샘플 문구만 포함', () => {
  const sample = buildSampleReceiptData(new Date('2026-12-07T09:30:00'));
  assert.equal(sample.title, '링커엑스 테스트');
  assert.equal(sample.items.length, 1);
  assert.equal(sample.items[0].name, '냉동크릴');
  assert.equal(sample.items[0].qtyText, '2박스');
  assert.equal(sample.totalAmount, 10000);
  assert.equal(sample.invoiceNo, 'TEST-58MM');
});

test('3. 매출전표 -> 58mm 영수증 데이터 변환 검증', () => {
  const receipt = buildSalesInvoiceReceiptData({
    invoiceData: {
      id: 'INV-100',
      date: '2026-12-07',
      partner: '테스트수산',
      items: [{ name: '냉동크릴', spec: '특대', qty: 2, price: 5000, total: 10000 }],
      payments: { cash: 10000, account: 0, card: 0, bill: 0 },
      receivedAmount: 10000,
    },
    companyInfo: { companyName: '링커엑스유통' },
    previousBalance: 20000,
    finalBalance: 20000,
    showReceiptSignature: true,
  });

  assert.equal(receipt.title, '거래명세표');
  assert.equal(receipt.totalAmount, 10000);
  assert.equal(receipt.paymentBreakdown.length, 1);
  assert.equal(receipt.showSignature, true);
});

test('4. 블루투스 오류 분류: 권한 거부 / 프린터 꺼짐 / BLE 미지원(SPP 의심) / 일반 연결 실패 구분', () => {
  const perm = classifyPrinterError({ name: 'NotAllowedError', message: 'User cancelled the requestDevice() chooser.' });
  assert.equal(perm.code, PRINTER_ERROR_CODES.PERMISSION_DENIED);

  const off = classifyPrinterError({ name: 'NetworkError', message: 'GATT Server is disconnected. Cannot retrieve services.' });
  assert.equal(off.code, PRINTER_ERROR_CODES.PRINTER_OFF_OR_UNREACHABLE);

  const sppOnly = classifyPrinterError({ name: 'Error', message: 'No writable characteristic found' });
  assert.equal(sppOnly.code, PRINTER_ERROR_CODES.NO_WRITABLE_BLE_SERVICE);

  const generic = classifyPrinterError({ name: 'Error', message: 'Unexpected bluetooth error' });
  assert.equal(generic.code, PRINTER_ERROR_CODES.CONNECTION_FAILED);
});
