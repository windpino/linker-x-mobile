/**
 * Linker X Mobile 58mm Bluetooth ESC/POS Printer Transport
 *
 * Primary: Web Bluetooth BLE (PWA direct connection, no external print app required).
 * Ready-to-wire fallback hook: Capacitor Native Bridge (`window.Capacitor?.Plugins?.LinkerPrinter`)
 * for Bluetooth Classic SPP printers if BLE GATT write is not supported by hardware.
 */

import { renderReceiptToCanvas } from './escposRaster.js';

export const PRINTER_ERROR_CODES = {
  BLUETOOTH_UNSUPPORTED: 'BLUETOOTH_UNSUPPORTED',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  PRINTER_OFF_OR_UNREACHABLE: 'PRINTER_OFF_OR_UNREACHABLE',
  NO_WRITABLE_BLE_SERVICE: 'NO_WRITABLE_BLE_SERVICE',
  RECONNECT_REQUIRES_USER_PICK: 'RECONNECT_REQUIRES_USER_PICK',
  CONNECTION_FAILED: 'CONNECTION_FAILED',
  TRANSFER_FAILED: 'TRANSFER_FAILED',
  NO_DEFAULT_PRINTER: 'NO_DEFAULT_PRINTER',
};

// Common 58mm ESC/POS BLE GATT print service UUIDs
export const KNOWN_ESCPOS_BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard 58mm thermal printer BLE service (char 2af1)
  '0000ff00-0000-1000-8000-00805f9b34fb', // Common Chinese 58mm thermal printer (char ff02)
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / serial BLE module (char ffe1)
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC / Microchip Transparent UART
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Generic ESC/POS BLE service
  '0000ae30-0000-1000-8000-00805f9b34fb', // JieLi / AC69xx BLE thermal printer
  '0000fee7-0000-1000-8000-00805f9b34fb', // WeChat/serial BLE thermal printer
  '00001800-0000-1000-8000-00805f9b34fb',
  '00001801-0000-1000-8000-00805f9b34fb',
];

const PREFERRED_WRITE_CHAR_UUIDS = [
  '00002af1-0000-1000-8000-00805f9b34fb',
  '0000ff02-0000-1000-8000-00805f9b34fb',
  '0000ffe1-0000-1000-8000-00805f9b34fb',
  '49535343-8841-43f4-a8d4-ecbe34729bb3',
  'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f',
  '0000ae01-0000-1000-8000-00805f9b34fb',
];

export class ThermalPrinterError extends Error {
  constructor(code, title, message, detail = '') {
    super(message);
    this.name = 'ThermalPrinterError';
    this.code = code;
    this.title = title;
    this.detail = detail;
  }
}

/**
 * Pure error classifier distinguishing permission denial, printer powered off,
 * BLE write unsupported (SPP-only), and connection/transfer failures.
 */
export function classifyPrinterError(err) {
  if (err instanceof ThermalPrinterError) {
    return err;
  }

  const name = String(err?.name || '');
  const rawMsg = String(err?.message || err || '');
  const lower = rawMsg.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'SecurityError' ||
    lower.includes('permission') ||
    lower.includes('denied') ||
    lower.includes('not allowed') ||
    lower.includes('user cancelled') ||
    lower.includes('user canceled')
  ) {
    return new ThermalPrinterError(
      PRINTER_ERROR_CODES.PERMISSION_DENIED,
      '블루투스 권한 거부 또는 선택 취소',
      '블루투스(근처 기기) 권한이 거부되었거나 기기 선택이 취소되었습니다. 스마트폰 설정에서 Chrome(또는 앱)의 근처 기기/블루투스 권한을 허용한 뒤 다시 시도해 주세요.',
      rawMsg
    );
  }

  if (
    name === 'NotFoundError' ||
    lower.includes('no devices') ||
    lower.includes('unreachable') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('device is not connected') ||
    lower.includes('gatt server is disconnected') ||
    lower.includes('connection failed for unknown reason') ||
    (name === 'NetworkError' && (lower.includes('connect') || lower.includes('gatt') || lower.includes('disconnected')))
  ) {
    return new ThermalPrinterError(
      PRINTER_ERROR_CODES.PRINTER_OFF_OR_UNREACHABLE,
      '프린터 전원 꺼짐 또는 응답 없음',
      '프린터 전원이 꺼져 있거나 스마트폰과 멀리 떨어져 있습니다. 프린터 전원(LED)과 용지를 확인한 뒤 다시 시도해 주세요.',
      rawMsg
    );
  }

  if (lower.includes('no writable') || lower.includes('no services matching') || lower.includes('characteristic')) {
    return new ThermalPrinterError(
      PRINTER_ERROR_CODES.NO_WRITABLE_BLE_SERVICE,
      'BLE 인쇄 서비스 미지원 (SPP 전용 프린터 의심)',
      '선택한 기기에서 웹(BLE) 인쇄용 쓰기 채널을 찾지 못했습니다. 이 프린터가 Bluetooth Classic(SPP) 전용이면 웹 브라우저 직접 출력이 불가하므로 Capacitor 안드로이드 앱 방식으로 전환해야 합니다.',
      rawMsg
    );
  }

  return new ThermalPrinterError(
    PRINTER_ERROR_CODES.CONNECTION_FAILED,
    '프린터 연결 실패',
    `프린터 연결 중 오류가 발생했습니다. 프린터를 껐다 켠 뒤 다시 시도해 주세요. (${rawMsg || '알 수 없는 오류'})`,
    rawMsg
  );
}

// In-memory live device cache for active browser session
const activeBleDeviceCache = new Map();

function getCapacitorNativePrinter() {
  if (typeof window === 'undefined') return null;
  return window.Capacitor?.Plugins?.LinkerPrinter || null;
}

export function getPrinterEnvironmentStatus() {
  const isBrowser = typeof window !== 'undefined' && typeof navigator !== 'undefined';
  const hasCapacitorPrinter = Boolean(getCapacitorNativePrinter());
  const isSecureContext = isBrowser ? Boolean(window.isSecureContext) : false;
  const hasWebBluetooth = isBrowser ? Boolean(navigator.bluetooth) : false;
  const hasGetDevices = isBrowser ? typeof navigator.bluetooth?.getDevices === 'function' : false;

  return {
    isSecureContext,
    hasWebBluetooth,
    hasGetDevices,
    hasCapacitorPrinter,
    protocol: isBrowser ? window.location.protocol : '',
    origin: isBrowser ? window.location.origin : '',
  };
}

function ensureWebBluetoothReady() {
  const env = getPrinterEnvironmentStatus();
  if (!env.isSecureContext) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.BLUETOOTH_UNSUPPORTED,
      '보안 연결(HTTPS) 필요',
      `웹 블루투스는 HTTPS 보안 연결 또는 localhost에서만 동작합니다. 현재 주소(${env.origin})는 일반 HTTP입니다. Chrome 설정(chrome://flags/#unsafely-treat-insecure-origin-as-secure)에 현재 주소를 등록하거나 USB 포트 포워딩(localhost)으로 접속해 주세요.`
    );
  }
  if (!env.hasWebBluetooth) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.BLUETOOTH_UNSUPPORTED,
      '브라우저 블루투스 미지원',
      '현재 브라우저는 Web Bluetooth를 지원하지 않습니다. 안드로이드 Chrome 브라우저에서 열어 주세요.'
    );
  }
}

async function withTimeout(promise, ms, timeoutMessage) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function discoverWritableCharacteristic(server, preferredServiceUuid = '', preferredCharUuid = '') {
  const candidates = [];

  // 1. Fast path: try previously verified service/characteristic first
  if (preferredServiceUuid && preferredCharUuid) {
    try {
      const svc = await server.getPrimaryService(preferredServiceUuid);
      const ch = await svc.getCharacteristic(preferredCharUuid);
      if (ch.properties.writeWithoutResponse || ch.properties.write) {
        return { serviceUuid: svc.uuid, characteristic: ch };
      }
    } catch {
      // Fall through to full discovery
    }
  }

  // 2. Enumerate all accessible primary services
  let services = [];
  try {
    services = await server.getPrimaryServices();
  } catch {
    for (const uuid of KNOWN_ESCPOS_BLE_SERVICES) {
      try {
        const svc = await server.getPrimaryService(uuid);
        services.push(svc);
      } catch {
        // Ignore unavailable optional service
      }
    }
  }

  for (const svc of services) {
    let chars = [];
    try {
      chars = await svc.getCharacteristics();
    } catch {
      continue;
    }

    for (const ch of chars) {
      if (ch.properties.writeWithoutResponse || ch.properties.write) {
        const score =
          (PREFERRED_WRITE_CHAR_UUIDS.includes(ch.uuid.toLowerCase()) ? 100 : 0) +
          (ch.properties.writeWithoutResponse ? 20 : 10);
        candidates.push({ score, serviceUuid: svc.uuid, characteristic: ch });
      }
    }
  }

  if (candidates.length === 0) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.NO_WRITABLE_BLE_SERVICE,
      'BLE 인쇄 서비스 미지원 (SPP 전용 프린터 의심)',
      '블루투스 연결은 되었지만 인쇄 데이터를 보낼 수 있는 BLE 쓰기 특성(GATT Write)이 없습니다. CY-BX58G가 Bluetooth Classic(SPP) 전용으로 동작하는 경우 Capacitor 안드로이드 앱 방식으로 전환해야 합니다.'
    );
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

/**
 * Step 1: Select a Bluetooth printer and verify it actually exposes a writable print channel.
 * Simple scan/pair alone is NOT treated as success.
 */
export async function selectBluetoothPrinter() {
  const nativePrinter = getCapacitorNativePrinter();
  if (nativePrinter) {
    try {
      const picked = await nativePrinter.selectPrinter();
      return {
        id: picked.address || picked.id,
        name: picked.name || '블루투스 프린터',
        address: picked.address || '',
        transport: 'capacitor_bt',
        serviceUuid: picked.serviceUuid || '00001101-0000-1000-8000-00805f9b34fb',
        characteristicUuid: picked.characteristicUuid || '',
        writeMode: 'spp',
        paperWidthMm: 58,
        renderMode: 'raster',
        autoCut: false,
        verifiedWritable: true,
      };
    } catch (err) {
      throw classifyPrinterError(err);
    }
  }

  ensureWebBluetoothReady();

  let device;
  try {
    device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: KNOWN_ESCPOS_BLE_SERVICES,
    });
  } catch (err) {
    throw classifyPrinterError(err);
  }

  try {
    const server = await withTimeout(
      device.gatt.connect(),
      10000,
      '프린터 GATT 연결 시간 초과 (timeout)'
    );

    const { serviceUuid, characteristic } = await discoverWritableCharacteristic(server);
    activeBleDeviceCache.set(device.id, device);

    return {
      id: device.id,
      name: device.name || '이름 없는 블루투스 프린터',
      address: device.id,
      transport: 'web_ble',
      serviceUuid,
      characteristicUuid: characteristic.uuid,
      writeMode: characteristic.properties.writeWithoutResponse ? 'writeWithoutResponse' : 'writeWithResponse',
      paperWidthMm: 58,
      renderMode: 'raster',
      autoCut: false,
      verifiedWritable: true,
    };
  } catch (err) {
    throw classifyPrinterError(err);
  }
}

async function resolveBleDeviceHandle(printerProfile) {
  if (!printerProfile?.id && !printerProfile?.name) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.NO_DEFAULT_PRINTER,
      '기본 프린터 미설정',
      '저장된 기본 프린터가 없습니다. [환경설정 → 전표 프린터]에서 프린터를 먼저 지정해 주세요.'
    );
  }

  // 1. Check live in-memory cache
  if (printerProfile.id && activeBleDeviceCache.has(printerProfile.id)) {
    return activeBleDeviceCache.get(printerProfile.id);
  }

  // 2. Attempt silent reconnect via navigator.bluetooth.getDevices() (works across app restarts when supported)
  if (typeof navigator !== 'undefined' && typeof navigator.bluetooth?.getDevices === 'function') {
    try {
      const permittedDevices = await navigator.bluetooth.getDevices();
      const matched =
        permittedDevices.find((d) => printerProfile.id && d.id === printerProfile.id) ||
        permittedDevices.find((d) => printerProfile.name && d.name === printerProfile.name);
      if (matched) {
        activeBleDeviceCache.set(matched.id, matched);
        return matched;
      }
    } catch {
      // Ignore and fall through to explicit reconnect guidance
    }
  }

  throw new ThermalPrinterError(
    PRINTER_ERROR_CODES.RECONNECT_REQUIRES_USER_PICK,
    '프린터 재연결 권한 필요',
    `저장된 프린터(${printerProfile.name || '기본 프린터'})의 자동 재연결 핸들을 브라우저에서 찾지 못했습니다. 안드로이드 Chrome은 보안 정책상 재실행 시 자동 재연결이 제한될 수 있습니다. [환경설정 → 전표 프린터]에서 다시 연결하거나, 재연결 유지가 필요하면 Capacitor 안드로이드 앱 방식을 사용해야 합니다.`
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Send raw ESC/POS bytes to the specified printer profile in paced chunks.
 * Note: Returns transmission confirmation only (NOT physical paper confirmation).
 */
export async function sendEscPosBytes(bytes, printerProfile, { chunkSize = 180, delayMs = 4 } = {}) {
  if (!printerProfile) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.NO_DEFAULT_PRINTER,
      '기본 프린터 미설정',
      '저장된 기본 프린터가 없습니다. [환경설정 → 전표 프린터]에서 프린터를 선택하고 저장해 주세요.'
    );
  }

  const nativePrinter = getCapacitorNativePrinter();
  if (nativePrinter && printerProfile.transport === 'capacitor_bt') {
    try {
      const base64 = btoa(String.fromCharCode(...bytes));
      await nativePrinter.printBytes({
        address: printerProfile.address || printerProfile.id,
        dataBase64: base64,
      });
      return {
        ok: true,
        bytesSent: bytes.length,
        chunksSent: 1,
        printerName: printerProfile.name,
        transport: 'capacitor_bt',
        transmittedAt: new Date().toISOString(),
      };
    } catch (err) {
      throw classifyPrinterError(err);
    }
  }

  ensureWebBluetoothReady();
  const device = await resolveBleDeviceHandle(printerProfile);

  // Connect (retry once if stale after printer power-cycle)
  let server;
  let lastConnectErr = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (device.gatt.connected) {
        server = device.gatt;
      } else {
        server = await withTimeout(
          device.gatt.connect(),
          10000,
          '프린터 연결 시간 초과 (timeout)'
        );
      }
      lastConnectErr = null;
      break;
    } catch (err) {
      lastConnectErr = err;
      try {
        device.gatt.disconnect();
      } catch {
        // Ignore
      }
      await sleep(350);
    }
  }

  if (lastConnectErr || !server) {
    throw classifyPrinterError(lastConnectErr || new Error('프린터 연결에 실패했습니다.'));
  }

  let characteristic;
  try {
    const discovered = await discoverWritableCharacteristic(
      server,
      printerProfile.serviceUuid,
      printerProfile.characteristicUuid
    );
    characteristic = discovered.characteristic;
  } catch (err) {
    throw classifyPrinterError(err);
  }

  // High-speed continuous streaming: prefer writeWithoutResponse with MTU auto-negotiation
  // (180 -> 120 -> 64 -> 20) and tiny inter-packet pacing so the thermal head never starves or stops mid-print.
  const canWriteWithoutResponse =
    Boolean(characteristic.properties.writeWithoutResponse) &&
    typeof characteristic.writeValueWithoutResponse === 'function';
  const canWriteWithResponse =
    Boolean(characteristic.properties.write) &&
    typeof characteristic.writeValueWithResponse === 'function';

  const mtuLadder = [Math.min(chunkSize, 200), 120, 64, 20];
  let activeChunkSize = mtuLadder[0];
  let chunksSent = 0;
  let bytesSinceBreather = 0;
  const BREATHER_BYTES = 1600; // Brief 15ms pause every ~1.6KB keeps printer RX buffer full without overflow

  try {
    let offset = 0;
    while (offset < bytes.length) {
      const slice = bytes.slice(offset, Math.min(offset + activeChunkSize, bytes.length));
      try {
        if (canWriteWithoutResponse) {
          await characteristic.writeValueWithoutResponse(slice);
        } else if (canWriteWithResponse) {
          await characteristic.writeValueWithResponse(slice);
        } else {
          await characteristic.writeValue(slice);
        }
      } catch (writeErr) {
        // Auto step-down chunk size if the BLE MTU is smaller than activeChunkSize
        const nextSize = mtuLadder.find((sz) => sz < activeChunkSize);
        if (offset === 0 && nextSize) {
          activeChunkSize = nextSize;
          continue;
        }
        throw writeErr;
      }

      offset += slice.length;
      chunksSent += 1;
      bytesSinceBreather += slice.length;

      if (offset < bytes.length) {
        if (canWriteWithoutResponse) {
          if (bytesSinceBreather >= BREATHER_BYTES) {
            bytesSinceBreather = 0;
            await sleep(15);
          } else if (delayMs > 0) {
            await sleep(delayMs);
          }
        }
      }
    }
  } catch (err) {
    throw new ThermalPrinterError(
      PRINTER_ERROR_CODES.TRANSFER_FAILED,
      '인쇄 데이터 전송 실패',
      `인쇄 데이터를 보내는 중 연결이 끊어졌습니다(${chunksSent}번째 패킷). 프린터 전원·용지 상태를 확인 후 다시 시도해 주세요.`,
      String(err?.message || err)
    );
  }

  return {
    ok: true,
    bytesSent: bytes.length,
    chunksSent,
    printerName: printerProfile.name || device.name || '블루투스 프린터',
    transport: 'web_ble',
    transmittedAt: new Date().toISOString(),
  };
}

/**
 * Render receiptData to a 58mm monochrome raster image and send via Bluetooth ESC/POS.
 */
export async function printReceiptData(receiptData, printerProfile, options = {}) {
  const rendered = renderReceiptToCanvas(receiptData, {
    width: 384,
    feedLines: 5,
  });

  const tx = await sendEscPosBytes(rendered.escposBytes, printerProfile, options);
  return {
    ...tx,
    previewDataUrl: rendered.previewDataUrl,
    imageWidth: rendered.width,
    imageHeight: rendered.height,
  };
}
