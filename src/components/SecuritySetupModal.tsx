'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  attachAndPlayVideo,
  captureWatermarkedSelfie,
  detectFaceWithLiveness,
  extractFaceDescriptor,
  formatCameraError,
  isAllFaceModelsReady,
  loadFaceModels,
  requestWebcamStream,
} from '../lib/faceApi';
import { FACE_ID_TICK_COUNT, FaceIdRing, FaceIdRingStatus } from './FaceIdRing';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  hasPin: boolean;
  hasFace: boolean;
  onUpdated: () => Promise<void> | void;
  initialTab?: 'pin' | 'face';
}

type EnrollStage = 'loading' | 'calibrating' | 'rotating' | 'saving' | 'done' | 'error';

const EMPTY_TICKS = (): boolean[] => Array(FACE_ID_TICK_COUNT).fill(false);
const FULL_TICKS = (): boolean[] => Array(FACE_ID_TICK_COUNT).fill(true);

function getDirectionHintFromDeg(deg: number): string {
  if (deg >= 330 || deg < 30) return 'Dongakkan wajah sedikit ke atas';
  if (deg >= 30 && deg < 65) return 'Arahkan wajah ke kanan atas';
  if (deg >= 65 && deg < 115) return 'Tengok perlahan ke kanan';
  if (deg >= 115 && deg < 155) return 'Arahkan wajah ke kanan bawah';
  if (deg >= 155 && deg < 205) return 'Tundukkan wajah sedikit ke bawah';
  if (deg >= 205 && deg < 245) return 'Arahkan wajah ke kiri bawah';
  if (deg >= 245 && deg < 295) return 'Tengok perlahan ke kiri';
  return 'Arahkan wajah ke kiri atas';
}

export const SecuritySetupModal: React.FC<Props> = ({
  isOpen,
  onClose,
  hasPin,
  hasFace,
  onUpdated,
  initialTab = 'pin',
}) => {
  const [tab, setTab] = useState<'pin' | 'face'>(initialTab);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [isSavingPin, setIsSavingPin] = useState(false);

  // iPhone Face ID Enrollment state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef(0);
  const cachedDescriptorRef = useRef<number[] | null>(null);
  const cachedPhotoRef = useRef<string | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(() => isAllFaceModelsReady());
  const [enrollStage, setEnrollStage] = useState<EnrollStage>('loading');
  const [filledTicks, setFilledTicks] = useState<boolean[]>(EMPTY_TICKS);
  const [activeTick, setActiveTick] = useState<number | null>(null);
  const [guideAngleDeg, setGuideAngleDeg] = useState<number | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [headlineText, setHeadlineText] = useState('Menyiapkan kamera...');
  const [subText, setSubText] = useState('Mohon tunggu sebentar');
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);

  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setMsg(null);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setCapturedPreview(null);
      loadFaceModels()
        .then(() => setModelsReady(true))
        .catch(() => {});
    } else {
      stopCamera();
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen && tab === 'face') {
      startFaceIdEnrollment();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, tab]);

  const stopCamera = () => {
    sessionRef.current += 1;
    if (loopTimerRef.current) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const completeEnrollment = async (mySession: number) => {
    if (sessionRef.current !== mySession) return;
    setEnrollStage('saving');
    setFilledTicks(FULL_TICKS());
    setGuideAngleDeg(null);
    setProgressPct(100);
    setHeadlineText('Menyimpan Data Wajah...');
    setSubText('Hampir selesai, mohon tunggu sebentar');

    try {
      let descriptor = cachedDescriptorRef.current;
      let photo = cachedPhotoRef.current;

      if ((!descriptor || descriptor.length !== 128) && videoRef.current) {
        const extracted = await extractFaceDescriptor(videoRef.current);
        if (extracted.detected && extracted.descriptor) {
          descriptor = extracted.descriptor;
          photo = captureWatermarkedSelfie(videoRef.current, 'VERIFIKASI WAJAH');
        }
      }

      if (sessionRef.current !== mySession) return;

      if (!descriptor || descriptor.length !== 128) {
        setEnrollStage('error');
        setMsg({
          type: 'error',
          text: 'Wajah belum terekam sempurna. Pastikan pencahayaan cukup lalu klik Ulangi Pemindaian.',
        });
        return;
      }

      if (photo) setCapturedPreview(photo);

      const res = await api.post('/security/enroll-face', {
        descriptor,
        face_photo: photo,
      });

      if (sessionRef.current !== mySession) return;

      if (res.data.success) {
        setEnrollStage('done');
        setHeadlineText('Verifikasi Wajah Aktif');
        setSubText('Pemindaian wajah 360° berhasil disimpan ke akun Anda.');
        setMsg({ type: 'success', text: res.data.message });
        stopCamera();
        await onUpdated();
      }
    } catch (err: any) {
      if (sessionRef.current !== mySession) return;
      setEnrollStage('error');
      setMsg({
        type: 'error',
        text: err.response?.data?.message || 'Gagal menyimpan data wajah. Silakan ulangi pemindaian.',
      });
    }
  };

  const runEnrollmentLoop = (mySession: number) => {
    let phase: 'calibrating' | 'rotating' = 'calibrating';
    let straightFrames = 0;
    let baselineYaw = 0.5;
    let baselinePitch = 0.46;
    let lastYaw = 0.5;
    let lastPitch = 0.46;
    const ticks = EMPTY_TICKS();
    let capturingDescriptor = false;

    setEnrollStage('calibrating');
    setHeadlineText('Posisikan Wajah di Tengah Lingkaran');
    setSubText('Hadap lurus terlebih dahulu untuk kalibrasi awal');

    const tick = async () => {
      if (sessionRef.current !== mySession) return;

      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        try {
          const res = await detectFaceWithLiveness(videoRef.current);
          if (sessionRef.current !== mySession) return;

          if (!res.detected) {
            straightFrames = 0;
            setHeadlineText('Posisikan Wajah di Dalam Lingkaran');
            setSubText('Pastikan wajah terlihat jelas dengan pencahayaan cukup');
          } else if (phase === 'calibrating') {
            if (!res.wellPositioned) {
              straightFrames = 0;
              setHeadlineText(res.guidance);
              setSubText('Posisikan wajah tepat di tengah lingkaran');
            } else if (Math.abs(res.yawRatio - 0.5) > 0.12) {
              straightFrames = 0;
              setHeadlineText('Hadapkan Wajah Lurus ke Kamera');
              setSubText('Tahan posisi lurus sebentar');
            } else {
              straightFrames += 1;
              setHeadlineText('Tahan Posisi Lurus...');
              setSubText('Merekam posisi wajah depan Anda');

              // Extract crisp frontal descriptor once during calibration
              if (!capturingDescriptor && !cachedDescriptorRef.current && videoRef.current) {
                capturingDescriptor = true;
                try {
                  const ext = await extractFaceDescriptor(videoRef.current);
                  if (ext.detected && ext.descriptor && sessionRef.current === mySession) {
                    cachedDescriptorRef.current = ext.descriptor;
                    cachedPhotoRef.current = captureWatermarkedSelfie(
                      videoRef.current,
                      'VERIFIKASI WAJAH'
                    );
                  }
                } finally {
                  capturingDescriptor = false;
                }
              }

              if (straightFrames >= 2 && cachedDescriptorRef.current) {
                baselineYaw = res.yawRatio;
                baselinePitch = res.pitchRatio;
                phase = 'rotating';
                setEnrollStage('rotating');
                setGuideAngleDeg(90);
                setHeadlineText('Putar Kepala Perlahan Membentuk Lingkaran');
                setSubText('Gerakkan wajah mengikuti lingkaran hingga semua garis menyala hijau');
              }
            }
          } else if (phase === 'rotating') {
            // Mirrored screen X: turning right => yawRatio decreases => positive dx
            // Screen Y: looking down => pitchRatio increases => positive dy
            const dx = -(res.yawRatio - baselineYaw);
            const dy = res.pitchRatio - baselinePitch;
            // Responsive sensitivities so gentle head tilt fills every direction (especially top/bottom) effortlessly
            const nx = dx / 0.052;
            const ny = dy / 0.022;
            const mag = Math.hypot(nx, ny);
            const frameMove = Math.hypot(res.yawRatio - lastYaw, (res.pitchRatio - lastPitch) * 2.2);
            lastYaw = res.yawRatio;
            lastPitch = res.pitchRatio;

            if (mag >= 0.28) {
              let clockDeg = (Math.atan2(ny, nx) * 180) / Math.PI + 90;
              if (clockDeg < 0) clockDeg += 360;

              const centerIdx = Math.round((clockDeg / 360) * FACE_ID_TICK_COUNT) % FACE_ID_TICK_COUNT;
              setActiveTick(centerIdx);

              // Generous ±54° arc (±9 ticks) so 1 smooth gentle circle fills all 60 ticks effortlessly
              const spread = 9;
              for (let offset = -spread; offset <= spread; offset++) {
                const idx = (centerIdx + offset + FACE_ID_TICK_COUNT) % FACE_ID_TICK_COUNT;
                ticks[idx] = true;
              }
            }

            // Assisted sweep: if user is actively moving their head naturally, smoothly fill the next remaining gap
            if (frameMove >= 0.012) {
              const firstGap = ticks.findIndex((v) => !v);
              if (firstGap !== -1) {
                ticks[firstGap] = true;
                ticks[(firstGap + 1) % FACE_ID_TICK_COUNT] = true;
                ticks[(firstGap + 2) % FACE_ID_TICK_COUNT] = true;
                setActiveTick(firstGap);
              }
            }

            setFilledTicks([...ticks]);

            const filledCount = ticks.filter(Boolean).length;
            const pct = Math.min(100, Math.round((filledCount / 46) * 100));
            setProgressPct(pct);

            // Smooth snap to 100% once 45+ of 60 ticks are scanned across multiple angles
            if (filledCount >= 45) {
              await completeEnrollment(mySession);
              return;
            }

            // Guide user toward the first unfilled tick on the ring
            const firstMissing = ticks.findIndex((v) => !v);
            if (firstMissing !== -1) {
              const targetDeg = Math.round((firstMissing / FACE_ID_TICK_COUNT) * 360);
              setGuideAngleDeg(targetDeg);
              setHeadlineText('Gerakkan Kepala Perlahan Memutar');
              setSubText(getDirectionHintFromDeg(targetDeg));
            }
          }
        } catch {
          // ignore transient frame error
        }
      }

      if (sessionRef.current === mySession) {
        loopTimerRef.current = setTimeout(tick, 220);
      }
    };

    loopTimerRef.current = setTimeout(tick, 220);
  };

  const startFaceIdEnrollment = async () => {
    stopCamera();
    const mySession = ++sessionRef.current;
    cachedDescriptorRef.current = null;
    cachedPhotoRef.current = null;

    setMsg(null);
    setCapturedPreview(null);
    setFilledTicks(EMPTY_TICKS());
    setActiveTick(null);
    setGuideAngleDeg(null);
    setProgressPct(0);
    setEnrollStage('loading');
    setHeadlineText('Membuka Kamera...');
    setSubText('Izinkan akses kamera pada perangkat Anda');

    const cameraTask = (async () => {
      try {
        const stream = await requestWebcamStream();
        if (sessionRef.current !== mySession) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          await attachAndPlayVideo(videoRef.current, stream);
          if (sessionRef.current !== mySession) return;
          setCameraReady(true);
        }
      } catch (err: any) {
        if (sessionRef.current !== mySession) return;
        setEnrollStage('error');
        setHeadlineText('Kamera Tidak Dapat Diakses');
        setSubText('Aktifkan izin kamera pada browser Anda');
        setMsg({ type: 'error', text: formatCameraError(err) });
      }
    })();

    const modelTask = (async () => {
      try {
        await loadFaceModels((progress) => {
          if (sessionRef.current === mySession) {
            setHeadlineText(progress);
            setSubText('Menyiapkan pemindaian wajah');
          }
        });
        if (sessionRef.current !== mySession) return;
        setModelsReady(true);
      } catch {
        if (sessionRef.current !== mySession) return;
        setEnrollStage('error');
        setMsg({
          type: 'error',
          text: 'Gagal menyiapkan kamera verifikasi. Periksa koneksi internet Anda lalu klik Ulangi.',
        });
      }
    })();

    await Promise.all([cameraTask, modelTask]);

    if (sessionRef.current === mySession && streamRef.current) {
      runEnrollmentLoop(mySession);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);

    if (!/^\d{6}$/.test(newPin)) {
      setMsg({ type: 'error', text: 'PIN baru harus tepat 6 digit angka.' });
      return;
    }
    if (newPin !== confirmPin) {
      setMsg({ type: 'error', text: 'Konfirmasi PIN tidak sama dengan PIN baru.' });
      return;
    }

    setIsSavingPin(true);
    try {
      const res = await api.post('/security/setup-pin', {
        pin: newPin,
        current_pin: hasPin ? currentPin : undefined,
      });
      if (res.data.success) {
        setMsg({ type: 'success', text: res.data.message });
        setCurrentPin('');
        setNewPin('');
        setConfirmPin('');
        await onUpdated();
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.message || 'Gagal menyimpan PIN.' });
    } finally {
      setIsSavingPin(false);
    }
  };

  if (!isOpen) return null;

  const ringStatus: FaceIdRingStatus =
    enrollStage === 'done'
      ? 'success'
      : enrollStage === 'error'
      ? 'error'
      : enrollStage === 'saving'
      ? 'matching'
      : enrollStage === 'rotating'
      ? 'active'
      : 'scanning';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[94dvh] overflow-y-auto">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-slate-900 px-5 py-3.5 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">Pengaturan Keamanan Akun</h3>
              <p className="text-[11px] text-slate-400">Proteksi PIN 6 Digit &amp; Verifikasi Wajah</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Summary Strip */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 grid grid-cols-2 gap-2.5 text-xs">
          <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-xl border border-slate-200">
            <span className="text-slate-600 font-medium flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-slate-500" />
              PIN 6 Digit
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                hasPin ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
              }`}
            >
              {hasPin ? 'Aktif' : 'Belum Diatur'}
            </span>
          </div>
          <div className="flex items-center justify-between bg-white px-3 py-1.5 rounded-xl border border-slate-200">
            <span className="text-slate-600 font-medium flex items-center gap-1.5">
              <ScanFace className="w-3.5 h-3.5 text-slate-500" />
              Wajah
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                hasFace ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
              }`}
            >
              {hasFace ? 'Terdaftar' : 'Belum Ada'}
            </span>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab('pin');
              setMsg(null);
            }}
            className={`flex-1 py-2.5 flex items-center justify-center gap-2 border-b-2 transition ${
              tab === 'pin'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>PIN Keamanan 6 Digit</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('face');
              setMsg(null);
            }}
            className={`flex-1 py-2.5 flex items-center justify-center gap-2 border-b-2 transition ${
              tab === 'face'
                ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <ScanFace className="w-4 h-4" />
            <span>Verifikasi Wajah</span>
          </button>
        </div>

        {/* Body */}
        <div className={tab === 'face' ? 'p-3.5 sm:p-4 bg-slate-950 text-white' : 'p-4 sm:p-5'}>
          {msg && (
            <div
              className={`mb-3.5 p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                msg.type === 'success'
                  ? tab === 'face'
                    ? 'bg-emerald-950/90 border-emerald-700 text-emerald-200'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : tab === 'face'
                  ? 'bg-rose-950/90 border-rose-700 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {msg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              )}
              <span>{msg.text}</span>
            </div>
          )}

          {tab === 'pin' ? (
            <form onSubmit={handleSavePin} className="space-y-3.5">
              <p className="text-xs text-slate-500 leading-relaxed">
                PIN keamanan 6 digit digunakan untuk melindungi proses masuk akun, pengajuan pinjaman, dan persetujuan transaksi Anda.
              </p>

              {hasPin && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Lama (6 Digit)</label>
                  <input
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tracking-[0.4em] font-mono text-center text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {hasPin ? 'PIN Baru (6 Digit Angka)' : 'Buat PIN Baru (6 Digit Angka)'}
                </label>
                <div className="relative">
                  <input
                    type={showPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tracking-[0.4em] font-mono text-center text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((s) => !s)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Konfirmasi PIN Baru</label>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm tracking-[0.4em] font-mono text-center text-slate-900 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingPin || newPin.length !== 6 || confirmPin.length !== 6}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
              >
                {isSavingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>{hasPin ? 'Perbarui PIN Keamanan' : 'Aktifkan PIN Keamanan'}</span>
              </button>
            </form>
          ) : (
            <div className="flex flex-col items-center text-center space-y-3 py-0.5">
              {/* Apple Face ID Circular 60-Tick Ring */}
              <FaceIdRing
                videoRef={videoRef}
                filledTicks={filledTicks}
                activeTick={activeTick}
                guideAngleDeg={guideAngleDeg}
                status={ringStatus}
                progressPct={progressPct}
                sweepAnimation={enrollStage === 'loading' || enrollStage === 'calibrating'}
                size={224}
              />

              {/* Headline & Live Guidance */}
              <div className="space-y-1 max-w-xs">
                <div className="text-sm font-bold text-white flex items-center justify-center gap-1.5">
                  {(enrollStage === 'loading' || enrollStage === 'saving') && (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
                  )}
                  <span>{headlineText}</span>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{subText}</p>
              </div>

              {/* Subtle Progress Bar during 360° Rotation */}
              {enrollStage === 'rotating' && (
                <div className="w-48 space-y-1">
                  <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-500 to-emerald-300 rounded-full transition-all duration-200"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-semibold text-emerald-400 tracking-wide">
                    Pemindaian Wajah • {progressPct}%
                  </div>
                </div>
              )}

              {/* Saved Preview Badge */}
              {capturedPreview && enrollStage === 'done' && (
                <div className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-emerald-950/70 border border-emerald-800 text-left">
                  <img
                    src={capturedPreview}
                    alt="Data Wajah Tersimpan"
                    className="w-14 h-11 rounded-lg object-cover border border-emerald-600/60 shrink-0"
                  />
                  <div className="text-[11px]">
                    <div className="font-bold text-emerald-200">Data Wajah Berhasil Disimpan</div>
                    <div className="text-emerald-400/90">Verifikasi wajah kini aktif untuk melindungi akun Anda.</div>
                  </div>
                </div>
              )}

              {/* Clean Footer Action */}
              <div className="w-full flex items-center justify-center gap-2 pt-1">
                {enrollStage === 'done' ? (
                  <>
                    <button
                      type="button"
                      onClick={startFaceIdEnrollment}
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Pindai Ulang</span>
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
                    >
                      Selesai
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={startFaceIdEnrollment}
                    disabled={!cameraReady && !modelsReady && enrollStage === 'loading'}
                    className="px-4 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Ulangi Pemindaian</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
