import React, { useState, useEffect } from 'react';
import { 
  Volume2, VolumeX, Smartphone, Sparkles, Sliders, 
  RotateCcw, Check, Info, Type, Play, Bot, CheckSquare,
  Printer, Bluetooth, AlertTriangle, CheckCircle2, Trash2, Minus, Plus,
  CloudUpload, CloudDownload, RefreshCw
} from 'lucide-react';
import { doc } from 'firebase/firestore';
import { db } from '../firebase';
import { getDoc, setDoc } from '../auth/tenantFirestore';
import WindowModal from './WindowModal';
import {
  getMobileSettings,
  saveMobileSettings,
  resetMobileSettings,
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_FONT_SCALE_MIN,
  MOBILE_FONT_SCALE_MAX,
  MOBILE_FONT_SCALE_STEP,
  clampFontScale
} from '../utils/mobileSettings';
import { testSound, playButtonClickSound } from '../utils/audio';
import { buildSampleReceiptData } from '../utils/thermalPrinter/escposRaster';
import {
  selectBluetoothPrinter,
  printReceiptData,
  getPrinterEnvironmentStatus,
  classifyPrinterError,
} from '../utils/thermalPrinter/bluetoothPrinter';
import './MobileSettingsManager.css';

export default function MobileSettingsManager({ currentUser, onClose, showToast }) {
  const [settings, setSettings] = useState(() => getMobileSettings());
  const [selectedPrinter, setSelectedPrinter] = useState(() => getMobileSettings().defaultReceiptPrinter || null);
  const [printerBusy, setPrinterBusy] = useState(''); // '' | 'selecting' | 'testing'
  const [printerError, setPrinterError] = useState(null);
  const [testTxResult, setTestTxResult] = useState(null);
  const [paperConfirmed, setPaperConfirmed] = useState(false);
  const [sharedPresets, setSharedPresets] = useState([]);
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [presetBusy, setPresetBusy] = useState(''); // '' | 'loading' | 'saving'
  const printerEnv = getPrinterEnvironmentStatus();

  const companyId = currentUser?.companyId || '';

  const loadSharedPresets = async (silent = false) => {
    if (!companyId || companyId === 'default' || companyId === 'linker_x_hq' || !db) return;
    setPresetBusy('loading');
    try {
      const ref = doc(db, 'companies', companyId, 'settings', 'mobileSettingsPresets');
      const snap = await getDoc(ref);
      const raw = snap.exists() ? (snap.data()?.presets || {}) : {};
      const list = Object.values(raw)
        .filter(p => p && p.settings && typeof p.settings === 'object')
        .sort((a, b) => (Date.parse(b.savedAt || '') || 0) - (Date.parse(a.savedAt || '') || 0));
      setSharedPresets(list);
      if (list.length > 0 && (!selectedPresetId || !list.some(p => p.id === selectedPresetId))) {
        setSelectedPresetId(list[0].id);
      }
      if (!silent && list.length === 0 && showToast) {
        showToast('저장된 공유 모바일 설정이 아직 없습니다.', 'info');
      }
    } catch (err) {
      console.warn('[MobileSettings] Failed to load shared presets:', err?.message || err);
      if (!silent && showToast) showToast('공유 설정 목록을 불러오지 못했습니다.', 'error');
    } finally {
      setPresetBusy('');
    }
  };

  useEffect(() => {
    loadSharedPresets(true);
  }, [companyId]);

  const handleSaveSharedPreset = async () => {
    if (!companyId || companyId === 'default' || companyId === 'linker_x_hq' || !db) {
      if (showToast) showToast('로그인된 회사 계정이 필요합니다.', 'error');
      return;
    }
    setPresetBusy('saving');
    try {
      const ref = doc(db, 'companies', companyId, 'settings', 'mobileSettingsPresets');
      let existingPresets = {};
      try {
        const snap = await getDoc(ref);
        if (snap.exists() && snap.data()?.presets && typeof snap.data().presets === 'object') {
          existingPresets = { ...snap.data().presets };
        }
      } catch {}

      const actorName = String(currentUser?.name || currentUser?.userId || '사용자').trim();
      const actorId = String(currentUser?.userId || currentUser?.id || currentUser?.authUid || actorName).trim();
      const presetKey = `user_${actorId.replace(/[^A-Za-z0-9가-힣_-]/g, '_')}`;
      const nowIso = new Date().toISOString();

      // 기기 고유 블루투스 프린터 정보는 제외하고 공통 모바일 UI/소리/글자 설정만 공유 저장
      const { defaultReceiptPrinter, ...shareableSettings } = settings;
      const newPreset = {
        id: presetKey,
        savedBy: actorName,
        savedById: actorId,
        jobTitle: currentUser?.jobTitle || '',
        savedAt: nowIso,
        settings: {
          ...shareableSettings,
          fontScale: clampFontScale(shareableSettings.fontScale)
        }
      };

      const nextPresets = { ...existingPresets, [presetKey]: newPreset };
      await setDoc(ref, { presets: nextPresets, latestKey: presetKey, updatedAt: nowIso }, { merge: true });

      const sorted = Object.values(nextPresets)
        .filter(p => p && p.settings)
        .sort((a, b) => (Date.parse(b.savedAt || '') || 0) - (Date.parse(a.savedAt || '') || 0));
      setSharedPresets(sorted);
      setSelectedPresetId(presetKey);
      playButtonClickSound();
      if (showToast) showToast(`[${actorName}]님의 모바일 설정을 저장했습니다. 다른 사용자도 불러올 수 있습니다.`, 'success');
    } catch (err) {
      console.error('[MobileSettings] Failed to save shared preset:', err);
      if (showToast) showToast('모바일 설정 저장에 실패했습니다: ' + (err?.message || ''), 'error');
    } finally {
      setPresetBusy('');
    }
  };

  const handleLoadSelectedPreset = () => {
    const target = sharedPresets.find(p => p.id === selectedPresetId);
    if (!target || !target.settings) {
      if (showToast) showToast('불러올 설정을 먼저 선택해 주세요.', 'info');
      return;
    }
    const merged = saveMobileSettings({
      ...target.settings,
      // 내 기기의 블루투스 프린터 설정은 그대로 유지
      defaultReceiptPrinter: settings.defaultReceiptPrinter || null,
      updatedAt: new Date().toISOString()
    });
    setSettings(merged);
    playButtonClickSound();
    if (showToast) showToast(`[${target.savedBy}]님의 모바일 설정을 불러와 적용했습니다.`, 'success');
  };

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
    { id: 'pop', name: '팝 (Pop)' },
    { id: 'click', name: '클릭 (Click)' },
    { id: 'chime', name: '차임 (Chime)' },
    { id: 'soft', name: '소프트 (Soft)' }
  ];

  const stepFontScale = (delta) => {
    const next = clampFontScale((Number(settings.fontScale) || 100) + delta);
    updateSetting('fontScale', next);
    playButtonClickSound();
  };

  return (
    <WindowModal title="📱 모바일 환경설정" onClose={onClose} contentPadding="0">
      <div className="mobile-settings-modal">

        {/* 0. 전표 프린터 (58mm 블루투스) */}
        <div className="mobile-settings-card" style={{ border: '1.5px solid #bfdbfe' }}>
          <div className="mobile-settings-card-header" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Printer size={18} color="#2563eb" />
              <h4>전표 프린터 (58mm)</h4>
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
                ? '앱 연결'
                : (printerEnv.isSecureContext && printerEnv.hasWebBluetooth ? 'BLE 준비됨' : 'HTTPS 필요')}
            </span>
          </div>

          {!printerEnv.hasCapacitorPrinter && !printerEnv.isSecureContext && (
            <div style={{
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              padding: '6px 9px',
              fontSize: '0.72rem',
              color: '#92400e'
            }}>
              HTTPS 주소에서 접속해야 블루투스를 사용할 수 있습니다.
            </div>
          )}

          {/* 저장된 기본 프린터 */}
          {settings.defaultReceiptPrinter && (
            <div style={{
              backgroundColor: '#f0fdf4',
              border: '1px solid #bbf7d0',
              borderRadius: '8px',
              padding: '8px 10px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px'
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#15803d' }}>기본 프린터</div>
                <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#0f172a', wordBreak: 'break-all' }}>
                  {settings.defaultReceiptPrinter.name}
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearDefaultPrinter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '5px 8px',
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

          {/* 1. 프린터 선택 -> 2. 테스트 인쇄 -> 3. 기본 프린터 저장 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>1. 프린터 선택</div>
                {selectedPrinter && (
                  <div style={{ fontSize: '0.71rem', color: '#2563eb', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {selectedPrinter.name}
                  </div>
                )}
              </div>
              <button
                type="button"
                disabled={Boolean(printerBusy)}
                onClick={handleSelectPrinter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 11px',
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
                {printerBusy === 'selecting' ? '연결 중...' : (selectedPrinter ? '변경' : '선택')}
              </button>
            </div>

            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>2. 테스트 인쇄</div>
                <button
                  type="button"
                  disabled={Boolean(printerBusy) || (!selectedPrinter && !settings.defaultReceiptPrinter)}
                  onClick={handleTestPrint}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '6px 11px',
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
                <div style={{ marginTop: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '7px', padding: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.75rem', fontWeight: 800, color: '#1d4ed8' }}>
                    <CheckCircle2 size={14} />
                    전송 완료 ({testTxResult.bytesSent.toLocaleString()}B)
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px', fontSize: '0.75rem', fontWeight: 700, color: '#0f172a', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={paperConfirmed}
                      onChange={(e) => setPaperConfirmed(e.target.checked)}
                      style={{ width: '16px', height: '16px', accentColor: '#16a34a' }}
                    />
                    실물 용지 출력 확인
                  </label>
                  {testTxResult.previewDataUrl && (
                    <div style={{ marginTop: '6px', textAlign: 'center', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '4px' }}>
                      <img
                        src={testTxResult.previewDataUrl}
                        alt="58mm 샘플 미리보기"
                        style={{ maxWidth: '190px', width: '100%', height: 'auto' }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div style={{ backgroundColor: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>3. 기본 프린터 저장</div>
              <button
                type="button"
                disabled={!selectedPrinter || Boolean(printerBusy)}
                onClick={handleSaveDefaultPrinter}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '6px 11px',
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
                <Check size={14} /> 저장
              </button>
            </div>
          </div>

          {printerError && (
            <div style={{
              marginTop: '6px',
              backgroundColor: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: '8px',
              padding: '8px 10px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '6px'
            }}>
              <AlertTriangle size={16} color="#dc2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#991b1b' }}>{printerError.title}</div>
                <div style={{ fontSize: '0.72rem', color: '#b91c1c', marginTop: '2px', lineHeight: 1.4 }}>{printerError.message}</div>
              </div>
            </div>
          )}
        </div>

        {/* 1. 효과음 및 진동 */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header">
            <Volume2 size={18} color="#2563eb" />
            <h4>효과음 및 진동</h4>
          </div>

          <div className="mobile-setting-item">
            <label className="mobile-setting-row" onClick={() => updateSetting('enableButtonSound', !settings.enableButtonSound)}>
              <div className="mobile-setting-label">
                <span className="title">버튼 효과음</span>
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

          {settings.enableButtonSound && (
            <>
              <div className="mobile-setting-item">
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
                        <span>{t.name}</span>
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

              <div className="mobile-setting-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#334155' }}>볼륨</span>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, color: '#2563eb' }}>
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
                  style={{ width: '100%', accentColor: '#2563eb', cursor: 'pointer' }}
                />
              </div>
            </>
          )}

          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('enableHaptic', !settings.enableHaptic)}>
              <div className="mobile-setting-label">
                <span className="title">터치 진동 (햅틱)</span>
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

        {/* 2. 화면 표시 옵션 */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header">
            <Bot size={18} color="#16a34a" />
            <h4>화면 표시 옵션</h4>
          </div>

          <div className="mobile-setting-item">
            <label className="mobile-setting-row" onClick={() => updateSetting('enableMissRing', !settings.enableMissRing)}>
              <div className="mobile-setting-label">
                <span className="title">미스링 AI 비서 표시</span>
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

          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('showMenuIcons', !settings.showMenuIcons)}>
              <div className="mobile-setting-label">
                <span className="title">메뉴 아이콘 표시</span>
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

          <div className="mobile-setting-item" style={{ borderTop: '1px solid #f1f5f9', paddingTop: '8px' }}>
            <label className="mobile-setting-row" onClick={() => updateSetting('showReceiptSignature', settings.showReceiptSignature === false ? true : false)}>
              <div className="mobile-setting-label">
                <span className="title">전표 서명란 표시</span>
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

        {/* 3. 글자 크기 (볼륨형 −/+ 조절) */}
        <div className="mobile-settings-card">
          <div className="mobile-settings-card-header" style={{ justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Type size={18} color="#d97706" />
              <h4>글자 크기</h4>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span className="font-scale-badge">{clampFontScale(settings.fontScale)}%</span>
              {clampFontScale(settings.fontScale) !== 100 && (
                <button
                  type="button"
                  className="font-scale-reset-pill"
                  onClick={() => {
                    updateSetting('fontScale', 100);
                    playButtonClickSound();
                  }}
                >
                  기본
                </button>
              )}
            </div>
          </div>

          <div className="mobile-setting-item">
            <div className="font-scale-stepper">
              <button
                type="button"
                className="font-scale-step-btn"
                onClick={() => stepFontScale(-MOBILE_FONT_SCALE_STEP)}
                disabled={clampFontScale(settings.fontScale) <= MOBILE_FONT_SCALE_MIN}
                aria-label="글자 크기 줄이기"
              >
                <Minus size={18} />
              </button>
              <input
                type="range"
                className="font-scale-slider"
                min={MOBILE_FONT_SCALE_MIN}
                max={MOBILE_FONT_SCALE_MAX}
                step={MOBILE_FONT_SCALE_STEP}
                value={clampFontScale(settings.fontScale)}
                onChange={(e) => updateSetting('fontScale', Number(e.target.value))}
                aria-label="글자 크기 배율"
              />
              <button
                type="button"
                className="font-scale-step-btn"
                onClick={() => stepFontScale(MOBILE_FONT_SCALE_STEP)}
                disabled={clampFontScale(settings.fontScale) >= MOBILE_FONT_SCALE_MAX}
                aria-label="글자 크기 키우기"
              >
                <Plus size={18} />
              </button>
            </div>
            <div className="font-scale-preview">
              메뉴 · 수주 · 상차 · 12,500원
            </div>
          </div>
        </div>

        {/* 4. 모바일 설정 저장 및 다른 사용자 설정 불러오기 */}
        {companyId && companyId !== 'default' && companyId !== 'linker_x_hq' && (
          <div className="mobile-settings-card" style={{ border: '1.5px solid #cbd5e1' }}>
            <div className="mobile-settings-card-header" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <CloudUpload size={18} color="#2563eb" />
                <h4>모바일 설정 저장 / 불러오기</h4>
              </div>
              <button
                type="button"
                onClick={() => loadSharedPresets(false)}
                disabled={presetBusy === 'loading'}
                title="저장 목록 새로고침"
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  color: '#475569',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  cursor: 'pointer'
                }}
              >
                <RefreshCw size={13} />
              </button>
            </div>

            <div className="mobile-setting-item" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={handleSaveSharedPreset}
                disabled={presetBusy === 'saving'}
                style={{
                  width: '100%',
                  height: '38px',
                  borderRadius: '8px',
                  border: '1px solid #2563eb',
                  backgroundColor: '#eff6ff',
                  color: '#1d4ed8',
                  fontWeight: 800,
                  cursor: presetBusy === 'saving' ? 'wait' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px'
                }}
              >
                <CloudUpload size={16} />
                {presetBusy === 'saving' ? '저장 중...' : `내 설정 저장 (${currentUser?.name || '현재 사용자'})`}
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <select
                  value={selectedPresetId}
                  onChange={(e) => setSelectedPresetId(e.target.value)}
                  disabled={sharedPresets.length === 0 || presetBusy === 'loading'}
                  aria-label="불러올 사용자 설정 선택"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: '38px',
                    padding: '0 8px',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    backgroundColor: '#ffffff',
                    color: '#0f172a',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                >
                  {sharedPresets.length === 0 ? (
                    <option value="">저장된 설정 없음</option>
                  ) : (
                    sharedPresets.map((p) => {
                      const dt = p.savedAt ? new Date(p.savedAt) : null;
                      const timeText = dt && !isNaN(dt.getTime())
                        ? `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
                        : '';
                      return (
                        <option key={p.id} value={p.id}>
                          {p.savedBy}{p.jobTitle ? ` ${p.jobTitle}` : ''} · 글자 {clampFontScale(p.settings?.fontScale)}%{timeText ? ` (${timeText})` : ''}
                        </option>
                      );
                    })
                  )}
                </select>
                <button
                  type="button"
                  onClick={handleLoadSelectedPreset}
                  disabled={sharedPresets.length === 0 || !selectedPresetId}
                  style={{
                    height: '38px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: 'none',
                    backgroundColor: sharedPresets.length > 0 ? '#059669' : '#cbd5e1',
                    color: '#ffffff',
                    fontWeight: 800,
                    cursor: sharedPresets.length > 0 ? 'pointer' : 'not-allowed',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                >
                  <CloudDownload size={15} /> 불러오기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 5. 하단 액션 버튼 */}
        <div className="mobile-settings-footer">
          <button className="btn-reset" onClick={handleReset}>
            <RotateCcw size={16} /> 초기화
          </button>
          <button className="btn-save" onClick={handleSaveAndClose}>
            <Check size={18} /> 적용
          </button>
        </div>

      </div>
    </WindowModal>
  );
}
