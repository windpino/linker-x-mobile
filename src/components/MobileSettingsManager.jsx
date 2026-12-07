import React, { useState, useEffect } from 'react';
import { 
  Volume2, VolumeX, Smartphone, Sparkles, Sliders, 
  RotateCcw, Check, Info, Type, Play, Bot, CheckSquare,
  Printer, Bluetooth, AlertTriangle, CheckCircle2, Trash2
} from 'lucide-react';
import WindowModal from './WindowModal';
import { getMobileSettings, saveMobileSettings, resetMobileSettings, DEFAULT_MOBILE_SETTINGS } from '../utils/mobileSettings';
import { testSound, playButtonClickSound } from '../utils/audio';
import { buildSampleReceiptData } from '../utils/thermalPrinter/escposRaster';
import {
  selectBluetoothPrinter,
  printReceiptData,
  getPrinterEnvironmentStatus,
  classifyPrinterError,
} from '../utils/thermalPrinter/bluetoothPrinter';
import './MobileSettingsManager.css';

export default function MobileSettingsManager({ onClose, showToast }) {
  const [settings, setSettings] = useState(() => getMobileSettings());
  const [selectedPrinter, setSelectedPrinter] = useState(() => getMobileSettings().defaultReceiptPrinter || null);
  const [printerBusy, setPrinterBusy] = useState(''); // '' | 'selecting' | 'testing'
  const [printerError, setPrinterError] = useState(null);
  const [testTxResult, setTestTxResult] = useState(null);
  const [paperConfirmed, setPaperConfirmed] = useState(false);
  const printerEnv = getPrinterEnvironmentStatus();

  const updateSetting = (key, value) => {
    setSettings(prev => {
      const updated = { ...prev, [key]: value };
      saveMobileSettings(updated);
      return updated;
    });
  };

  const handleSelectPrinter = async () => {
    setPrinterError(null);
    setTestTxResult(null);
    setPaperConfirmed(false);
    setPrinterBusy('selecting');
    try {
      const picked = await selectBluetoothPrinter();
      setSelectedPrinter(picked);
      playButtonClickSound();
      if (showToast) showToast(`프린터 쓰기 채널 확인 완료: ${picked.name}`, 'success');
    } catch (err) {
      setPrinterError(classifyPrinterError(err));
    } finally {
      setPrinterBusy('');
    }
  };

  const handleTestPrint = async () => {
    const target = selectedPrinter || settings.defaultReceiptPrinter;
    if (!target) {
      setPrinterError({
        code: 'NO_DEFAULT_PRINTER',
        title: '프린터를 먼저 선택해 주세요',
        message: '1단계 [프린터 선택]에서 CY-BX58G-ED13 등 블루투스 프린터를 먼저 선택해 주세요.',
      });
      return;
    }

    setPrinterError(null);
    setPaperConfirmed(false);
    setPrinterBusy('testing');
    try {
      const sample = buildSampleReceiptData();
      const res = await printReceiptData(sample, target);
      setTestTxResult(res);
      playButtonClickSound();
      if (showToast) showToast('테스트 전표 데이터를 프린터로 전송했습니다. 종이 출력을 확인해 주세요.', 'info');
    } catch (err) {
      setPrinterError(classifyPrinterError(err));
    } finally {
      setPrinterBusy('');
    }
  };

  const handleSaveDefaultPrinter = () => {
    if (!selectedPrinter) return;
    const savedProfile = {
      ...selectedPrinter,
      savedAt: new Date().toISOString(),
      paperConfirmed: Boolean(paperConfirmed),
    };
    updateSetting('defaultReceiptPrinter', savedProfile);
    setSelectedPrinter(savedProfile);
    playButtonClickSound();
    if (showToast) showToast(`[${savedProfile.name}]을(를) 이 기기의 기본 전표 프린터로 저장했습니다.`, 'success');
  };

  const handleClearDefaultPrinter = () => {
    if (!window.confirm('이 기기에 저장된 기본 전표 프린터를 해제하시겠습니까?')) return;
    updateSetting('defaultReceiptPrinter', null);
    setSelectedPrinter(null);
    setTestTxResult(null);
    setPaperConfirmed(false);
    setPrinterError(null);
    if (showToast) showToast('기본 전표 프린터 설정이 해제되었습니다.', 'info');
  };

  const handleTestSound = (tone, volume, e) => {
    if (e) e.stopPropagation();
    testSound(tone, volume);
  };

  const handleReset = () => {
    if (window.confirm('모바일 환경설정을 기본값으로 초기화하시겠습니까?')) {
      const reset = resetMobileSettings();
      setSettings(reset);
      playButtonClickSound();
      if (showToast) showToast('모바일 설정이 기본값으로 초기화되었습니다.');
    }
  };

  const handleSaveAndClose = () => {
    saveMobileSettings(settings);
    playButtonClickSound();
    if (showToast) showToast('모바일 환경설정이 적용되었습니다.');
    onClose();
  };

  const toneList = [
    { id: 'pop', name: '팝 (Pop)', desc: '현대적인 팝 터치음' },
    { id: 'click', name: '클릭 (Click)', desc: '경쾌한 타건 클릭음' },
    { id: 'chime', name: '차임 (Chime)', desc: '맑고 고운 벨소리' },
    { id: 'soft', name: '소프트 (Soft)', desc: '은은하고 차분한 탭음' }
  ];

  const fontScales = [
    { value: 95, label: '95% (작게)' },
    { value: 100, label: '100% (보통)' },
    { value: 105, label: '105% (약간 큼)' },
    { value: 110, label: '110% (크게)' },
    { value: 115, label: '115% (매우 큼)' }
  ];

  return (
    <WindowModal title="📱 모바일 전용 환경설정" onClose={onClose} contentPadding="0">
      <div className="mobile-settings-modal">
        
        {/* 안내 배너: 데스크탑과 분리된 독립 설정 */}
        <div className="mobile-settings-banner">
          <Info size={20} style={{ flexShrink: 0 }} />
          <div>
            <strong>모바일 독립 설정 안내</strong><br />
            이 설정은 데스크탑 PC 화면에 전혀 영향을 주지 않으며, 현재 모바일 기기의 작동 환경만 단독으로 제어합니다.
          </div>
        </div>

        {/* 0. 전표 프린터 (58mm 블루투스 ESC/POS 직접 출력) 카드 */}
        <div className="mobile-settings-card" style={{ border: '1.5px solid #bfdbfe' }}>
          <div className="mobile-settings-card-header" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Printer size={18} color="#2563eb" />
              <h4>전표 프린터 (58mm 블루투스)</h4>
            </div>
            <span style={{
              fontSize: '0.68rem',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '999px',
              backgroundColor: printerEnv.hasCapacitorPrinter ? '#dcfce7' : (printerEnv.isSecureContext && printerEnv.hasWebBluetooth ? '#eff6ff' : '#fef3c7'),
              color: printerEnv.hasCapacitorPrinter ? '#15803d' : (printerEnv.isSecureContext && printerEnv.hasWebBluetooth ? '#1d4ed8' : '#b45309')
            }}>
              {printerEnv.hasCapacitorPrinter
                ? '안드로이드 앱 직접 연결'
                : (printerEnv.isSecureContext && printerEnv.hasWebBluetooth ? '웹 블루투스(BLE) 준비됨' : 'HTTPS 보안 연결 필요')}
            </span>
          </div>

          <div style={{ fontSize: '0.74rem', color: '#475569', lineHeight: 1.5, marginBottom: '10px' }}>
            별도 인쇄 앱(RawBT 등) 없이 링커엑스 안에서 바로 58mm 전표를 출력합니다.
            한글 깨짐 방지를 위해 58mm(384px) 이미지(ESC/POS 래스터)로 변환해 전송하며, 페어링 PIN 요청 시 <strong>0000</strong>을 입력하세요.
          </div>

          {!printerEnv.hasCapacitorPrinter && !printerEnv.isSecureContext && (
            <div style={{
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              padding: '8px 10px',
              fontSize: '0.73rem',
              color: '#92400e',
              lineHeight: 1.45,
              marginBottom: '10px'
            }}>
              <strong>현재 접속 주소({printerEnv.origin})는 일반 HTTP입니다.</strong><br />
              안드로이드 Chrome에서 웹 블루투스를 쓰려면 <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code>에 현재 주소를 등록하거나 USB 포트 포워딩(<code>localhost</code>)으로 접속해 주세요.
            </div>
          )}

          {/* 현재 이 기기에 저장된 기본 프린터 상태 */}
          {settings.defaultReceiptPrinter && (
            <div style={{
              backgroundColor: '#f0fdf4',
              border: '1px solid #bbf7d0',
              borderRadius: '8px',
              padding: '10px 12px',
              marginBottom: '10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px'
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#15803d' }}>이 기기의 기본 프린터</div>
                <div style={{ fontSize: '0.86rem', fontWeight: 800, color: '#0f172a', wordBreak: 'break-all' }}>
                  {settings.defaultReceiptPrinter.name}
                </div>
                <div style={{ fontSize: '0.7rem', color: '#475569', marginTop: '2px' }}>
                  방식: {settings.defaultReceiptPrinter.transport === 'capacitor_bt' ? 'Android Native' : 'Web Bluetooth (BLE)'} · 58mm 한글 래스터
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearDefaultPrinter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '6px 9px',
                  borderRadius: '6px',
                  border: '1px solid #fecaca',
                  backgroundColor: '#ffffff',
                  color: '#dc2626',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Trash2 size={13} /> 해제
              </button>
            </div>
          )}

          {/* 3단계 순차 설정: 1. 프린터 선택 -> 2. 테스트 인쇄 -> 3. 이 기기의 기본 프린터로 저장 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {/* 1단계 */}
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>1. 프린터 선택</div>
                  <div style={{ fontSize: '0.71rem', color: '#64748b' }}>
                    {selectedPrinter
                      ? `선택됨: ${selectedPrinter.name} (쓰기 채널 검증됨)`
                      : 'CY-BX58G-ED13 등 블루투스 프린터를 검색해 연결합니다.'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(printerBusy)}
                  onClick={handleSelectPrinter}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    backgroundColor: '#2563eb',
                    color: '#ffffff',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: printerBusy ? 'wait' : 'pointer',
                    flexShrink: 0
                  }}
                >
                  <Bluetooth size={14} />
                  {printerBusy === 'selecting' ? '연결 확인 중...' : (selectedPrinter ? '다시 선택' : '프린터 선택')}
                </button>
              </div>
              {selectedPrinter && (
                <div style={{ marginTop: '6px', fontSize: '0.68rem', color: '#475569', backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '5px 8px', wordBreak: 'break-all' }}>
                  서비스: {selectedPrinter.serviceUuid || '-'} / 쓰기모드: {selectedPrinter.writeMode || '-'}
                </div>
              )}
            </div>

            {/* 2단계 */}
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>2. 테스트 인쇄</div>
                  <div style={{ fontSize: '0.71rem', color: '#64748b' }}>
                    샘플: 링커엑스 테스트 / 냉동크릴 2박스 / 합계 10,000원
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(printerBusy) || (!selectedPrinter && !settings.defaultReceiptPrinter)}
                  onClick={handleTestPrint}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '7px 12px',
                    borderRadius: '7px',
                    border: 'none',
                    backgroundColor: (!selectedPrinter && !settings.defaultReceiptPrinter) ? '#cbd5e1' : '#0284c7',
                    color: '#ffffff',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    cursor: (!selectedPrinter && !settings.defaultReceiptPrinter) ? 'not-allowed' : 'pointer',
                    flexShrink: 0
                  }}
                >
                  <Printer size={14} />
                  {printerBusy === 'testing' ? '전송 중...' : '테스트 인쇄'}
                </button>
              </div>

              {testTxResult && (
                <div style={{ marginTop: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '7px', padding: '8px 10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', fontWeight: 800, color: '#1d4ed8' }}>
                    <CheckCircle2 size={15} />
                    프린터로 데이터 전송 완료 ({testTxResult.bytesSent.toLocaleString()} bytes / {testTxResult.chunksSent}패킷)
                  </div>
                  <div style={{ fontSize: '0.71rem', color: '#334155', marginTop: '3px' }}>
                    ※ 데이터 전송 완료와 실제 종이 출력은 별개입니다. 프린터 용지에 한글과 금액이 잘리지 않고 출력되었는지 직접 확인해 주세요.
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '7px', fontSize: '0.76rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={paperConfirmed}
                      onChange={(e) => setPaperConfirmed(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: '#16a34a' }}
                    />
                    실제 종이에 한글·금액이 정상 출력됨을 확인했습니다
                  </label>
                  {testTxResult.previewDataUrl && (
                    <div style={{ marginTop: '8px', textAlign: 'center', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '6px' }}>
                      <div style={{ fontSize: '0.67rem', color: '#64748b', marginBottom: '4px' }}>전송된 58mm(384px) 래스터 이미지 미리보기</div>
                      <img
                        src={testTxResult.previewDataUrl}
                        alt="58mm 샘플 전표 미리보기"
                        style={{ maxWidth: '210px', width: '100%', height: 'auto', border: '1px dashed #cbd5e1' }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3단계 */}
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>3. 이 기기의 기본 프린터로 저장</div>
                <div style={{ fontSize: '0.71rem', color: '#64748b' }}>
                  저장 후 매출전표 화면의 [인쇄]를 누르면 바로 이 프린터로 출력됩니다.
                </div>
              </div>
              <button
                type="button"
                disabled={!selectedPrinter || Boolean(printerBusy)}
                onClick={handleSaveDefaultPrinter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '7px 12px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: !selectedPrinter ? '#cbd5e1' : '#16a34a',
                  color: '#ffffff',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: !selectedPrinter ? 'not-allowed' : 'pointer',
                  flexShrink: 0
                }}
              >
                <Check size={14} /> 기본 프린터 저장
              </button>
            </div>
          </div>

          {/* 오류 상세 안내 (권한 거부 / 프린터 꺼짐 / 연결 실패 / SPP 전용 의심 구분) */}
          {printerError && (
            <div style={{
              marginTop: '10px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px'
            }}>
              <AlertTriangle size={17} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#991b1b' }}>
                  [{printerError.code}] {printerError.title}
                </div>
                <div style={{ fontSize: '0.73rem', color: '#b91c1c', marginTop: '3px', lineHeight: 1.45 }}>
                  {printerError.message}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 1. 버튼 사운드 & 햅틱 피드백 카드 */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header">
            <Volume2 size={18} color="#2563eb" />
            <h4>버튼 효과음 및 터치 피드백</h4>
          </div>

          {/* 메인 체크박스: 모든 버튼 클릭 시 소리 나오도록 설정 */}
          <div className="mobile-setting-item">
            <label className="mobile-setting-row" onClick={() => updateSetting('enableButtonSound', !settings.enableButtonSound)}>
              <div className="mobile-setting-label">
                <span className="title">모든 화면 버튼 터치 시 효과음 재생</span>
                <span className="desc">모바일 화면의 모든 버튼, 탭, 메뉴 클릭 시 소리를 재생합니다.</span>
              </div>
              <input 
                type="checkbox" 
                className="mobile-checkbox-input"
                checked={settings.enableButtonSound} 
                onChange={(e) => updateSetting('enableButtonSound', e.target.checked)}
                onClick={(e) => e.stopPropagation()}
              />
            </label>
          </div>

          {/* 소리 음색 선택 (체크 활성화 시 표시) */}
          {settings.enableButtonSound && (
            <>
              <div className="mobile-setting-item" style={{ marginTop: '4px' }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#334155' }}>효과음 음색 선택</span>
                <div className="tone-selector-grid">
                  {toneList.map(t => {
                    const isSelected = settings.soundTone === t.id;
                    return (
                      <div 
                        key={t.id} 
                        className={`tone-option-btn ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          updateSetting('soundTone', t.id);
                          handleTestSound(t.id, settings.soundVolume);
                        }}
                      >
                        <div>
                          <div>{t.name}</div>
                          <div style={{ fontSize: '0.68rem', color: isSelected ? '#3b82f6' : '#94a3b8', fontWeight: 500 }}>{t.desc}</div>
                        </div>
                        <button 
                          className="tone-preview-btn"
                          onClick={(e) => handleTestSound(t.id, settings.soundVolume, e)}
                          title="미리듣기"
                        >
                          <Play size={10} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 볼륨 조절 슬라이더 */}
              <div className="mobile-setting-item" style={{ marginTop: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700, color: '#334155' }}>효과음 볼륨</span>
                  <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#2563eb' }}>
                    {Math.round((settings.soundVolume || 0.15) / 0.4 * 100)}%
                  </span>
                </div>
                <input 
                  type="range" 
                  min="0.04" 
                  max="0.40" 
                  step="0.02"
                  value={settings.soundVolume || 0.15}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    updateSetting('soundVolume', val);
                  }}
                  onMouseUp={() => handleTestSound(settings.soundTone, settings.soundVolume)}
                  onTouchEnd={() => handleTestSound(settings.soundTone, settings.soundVolume)}
                  style={{ width: '100%', accentColor: '#2563eb', cursor: 'pointer', marginTop: '4px' }}
                />
              </div>
            </>
          )}

          {/* 햅틱(진동) 피드백 체크박스 */}
          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('enableHaptic', !settings.enableHaptic)}>
              <div className="mobile-setting-label">
                <span className="title">버튼 터치 시 햅틱(진동) 피드백</span>
                <span className="desc">버튼을 누를 때 손끝에 가벼운 터치 진동을 전달합니다. (지원 스마트폰)</span>
              </div>
              <input 
                type="checkbox" 
                className="mobile-checkbox-input"
                checked={settings.enableHaptic} 
                onChange={(e) => updateSetting('enableHaptic', e.target.checked)}
                onClick={(e) => e.stopPropagation()}
              />
            </label>
          </div>
        </div>

        {/* 2. 모바일 AI 비서 & 편의 제어 카드 */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header">
            <Bot size={18} color="#16a34a" />
            <h4>미스링 AI 비서 & 기능 제어</h4>
          </div>

          <div className="mobile-setting-item">
            <label className="mobile-setting-row" onClick={() => updateSetting('enableMissRing', !settings.enableMissRing)}>
              <div className="mobile-setting-label">
                <span className="title">모바일 미스링 AI 비서 표시</span>
                <span className="desc">화면 우측 하단에 미스링 플로팅 챗봇 버튼을 노출합니다.</span>
              </div>
              <input 
                type="checkbox" 
                className="mobile-checkbox-input"
                checked={settings.enableMissRing} 
                onChange={(e) => updateSetting('enableMissRing', e.target.checked)}
                onClick={(e) => e.stopPropagation()}
              />
            </label>
          </div>

          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('showMenuIcons', !settings.showMenuIcons)}>
              <div className="mobile-setting-label">
                <span className="title">드로어 및 퀵메뉴 아이콘 표시</span>
                <span className="desc">모바일 메뉴 목록에 이모지/아이콘을 함께 표시합니다.</span>
              </div>
              <input 
                type="checkbox" 
                className="mobile-checkbox-input"
                checked={settings.showMenuIcons} 
                onChange={(e) => updateSetting('showMenuIcons', e.target.checked)}
                onClick={(e) => e.stopPropagation()}
              />
            </label>
          </div>

          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '10px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('showReceiptSignature', settings.showReceiptSignature === false ? true : false)}>
              <div className="mobile-setting-label">
                <span className="title">거래명세표(전표) 서명란 표시</span>
                <span className="desc">매출전표 영수증 출력 시 하단 인수자 서명란을 표시합니다.</span>
              </div>
              <input 
                type="checkbox" 
                className="mobile-checkbox-input"
                checked={settings.showReceiptSignature !== false} 
                onChange={(e) => updateSetting('showReceiptSignature', e.target.checked)}
                onClick={(e) => e.stopPropagation()}
              />
            </label>
          </div>
        </div>

        {/* 3. 모바일 화면 가독성 (글자 크기) 카드 */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header">
            <Type size={18} color="#d97706" />
            <h4>모바일 화면 가독성 (글자 크기 배율)</h4>
          </div>

          <div className="mobile-setting-item">
            <div className="font-scale-group">
              {fontScales.map(scale => (
                <button
                  key={scale.value}
                  className={`font-scale-btn ${settings.fontScale === scale.value ? 'active' : ''}`}
                  onClick={() => updateSetting('fontScale', scale.value)}
                >
                  {scale.label}
                </button>
              ))}
            </div>
            <span style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '4px' }}>
              선택한 글자 배율이 모바일 전체 화면 요소에 자연스럽게 적용됩니다.
            </span>
          </div>
        </div>

        {/* 4. 하단 액션 버튼 */}
        <div className="mobile-settings-footer">
          <button className="btn-reset" onClick={handleReset}>
            <RotateCcw size={16} /> 기본값 초기화
          </button>
          <button className="btn-save" onClick={handleSaveAndClose}>
            <Check size={18} /> 확인 및 적용
          </button>
        </div>

      </div>
    </WindowModal>
  );
}
