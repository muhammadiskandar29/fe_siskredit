'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  attachAndPlayVideo,
  captureWatermarkedSelfie,
  detectFaceWithGuidance,
  extractFaceDescriptor,
  formatCameraError,
  isAllFaceModelsReady,
  loadFaceModels,
  requestWebcamStream,
} from '../lib/faceApi';
import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
  AlertCircle,
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  hasPin: boolean;
  hasFace: boolean;
  onUpdated: () => Promise<void> | void;
  initialTab?: 'pin' | 'face';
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

  // Face camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(() => isAllFaceModelsReady());
  const [statusLabel, setStatusLabel] = useState('Membuka kamera...');
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceWellPositioned, setFaceWellPositioned] = useState(false);
  const [guidanceText, setGuidanceText] = useState('Posisikan wajah lurus di dalam bingkai oval');
  const [isEnrollingFace, setIsEnrollingFace] = useState(false);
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
      // Warm up face-api models in background as soon as modal opens (even on PIN tab!)
      loadFaceModels()
        .then(() => setModelsReady(true))
        .catch(() => {});
    } else {
      stopCamera();
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen && tab === 'face') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, tab]);

  const stopCamera = () => {
    sessionRef.current += 1;
    if (detectTimerRef.current) {
      clearTimeout(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setFaceDetected(false);
    setFaceWellPositioned(false);
  };

  const scheduleDetectionLoop = (mySession: number) => {
    const tick = async () => {
      if (sessionRef.current !== mySession) return;
      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        try {
          const res = await detectFaceWithGuidance(videoRef.current);
          if (sessionRef.current !== mySession) return;
          setFaceDetected(res.detected);
          setFaceWellPositioned(res.wellPositioned);
          setGuidanceText(res.guidance);
        } catch {
          // ignore transient frame error
        }
      }
      if (sessionRef.current === mySession) {
        detectTimerRef.current = setTimeout(tick, 600);
      }
    };
    detectTimerRef.current = setTimeout(tick, 250);
  };

  const startCamera = async () => {
    stopCamera();
    const mySession = ++sessionRef.current;

    setMsg(null);
    setCapturedPreview(null);
    setStatusLabel('Membuka kamera...');

    // 1. Open webcam immediately so preview is never black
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
        setMsg({
          type: 'error',
          text: formatCameraError(err),
        });
      }
    })();

    // 2. Load all AI models cleanly without competing inference loop, THEN start guidance loop
    const modelTask = (async () => {
      try {
        await loadFaceModels((progress) => {
          if (sessionRef.current === mySession) setStatusLabel(progress);
        });
        if (sessionRef.current !== mySession) return;
        setModelsReady(true);
        scheduleDetectionLoop(mySession);
      } catch (err: any) {
        if (sessionRef.current !== mySession) return;
        setMsg({
          type: 'error',
          text: `Gagal memuat model AI wajah: ${err?.message || 'Periksa koneksi internet lalu klik Reset Kamera.'}`,
        });
      }
    })();

    await Promise.all([cameraTask, modelTask]);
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

  const handleEnrollFace = async () => {
    if (!videoRef.current || !cameraReady || !modelsReady) return;
    setMsg(null);
    setIsEnrollingFace(true);

    try {
      const extracted = await extractFaceDescriptor(videoRef.current);
      if (!extracted.detected || !extracted.descriptor) {
        setMsg({
          type: 'error',
          text: 'Wajah belum terlihat jelas. Pastikan wajah menghadap kamera dengan pencahayaan cukup lalu klik Rekam lagi.',
        });
        setIsEnrollingFace(false);
        return;
      }

      const photo = captureWatermarkedSelfie(videoRef.current, 'ENROLL BIOMETRIK');
      setCapturedPreview(photo);

      const res = await api.post('/security/enroll-face', {
        descriptor: extracted.descriptor,
        face_photo: photo,
      });

      if (res.data.success) {
        setMsg({ type: 'success', text: res.data.message });
        await onUpdated();
      }
    } catch (err: any) {
      setMsg({ type: 'error', text: err.response?.data?.message || 'Gagal mendaftarkan biometrik wajah.' });
    } finally {
      setIsEnrollingFace(false);
    }
  };

  if (!isOpen) return null;

  const isFullyReady = cameraReady && modelsReady;
  const pillText = !cameraReady
    ? 'Membuka kamera...'
    : !modelsReady
    ? statusLabel || 'Menyiapkan sistem AI wajah...'
    : guidanceText;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[92dvh] overflow-y-auto">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-slate-900 px-5 py-3.5 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight">Pengaturan Keamanan Akun (2FA)</h3>
              <p className="text-[11px] text-slate-400">Proteksi PIN 6-Digit &amp; Biometrik Wajah</p>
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
              PIN 6-Digit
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
              Biometrik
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
            <span>PIN Keamanan 6-Digit</span>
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
            <span>Biometrik Wajah (Kamera)</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5">
          {msg && (
            <div
              className={`mb-3.5 p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                msg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {msg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{msg.text}</span>
            </div>
          )}

          {tab === 'pin' ? (
            <form onSubmit={handleSavePin} className="space-y-3.5">
              <p className="text-xs text-slate-500 leading-relaxed">
                PIN 6-Digit terenkripsi <code className="text-[11px] bg-slate-100 px-1 rounded">Bcrypt</code> digunakan untuk verifikasi login 2-langkah, pengajuan pinjaman, dan otorisasi pencairan dana.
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
            <div className="space-y-3">
              {/* Clear Step Instructions */}
              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2">
                <span><strong>1.</strong> Posisikan wajah di tengah oval</span>
                <span className="text-slate-300">•</span>
                <span><strong>2.</strong> Pastikan cahaya cukup</span>
                <span className="text-slate-300">•</span>
                <span><strong>3.</strong> Klik tombol <strong>Rekam</strong></span>
              </div>

              {/* Live Camera Viewport */}
              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] max-h-[250px] sm:max-h-[280px] w-full flex items-center justify-center border border-slate-200">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />

                {/* Oval Face Alignment Guide */}
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={`w-36 h-48 sm:w-40 sm:h-52 rounded-full border-2 border-dashed transition-colors duration-300 ${
                      faceWellPositioned
                        ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)]'
                        : faceDetected
                        ? 'border-amber-300'
                        : 'border-white/60'
                    }`}
                  />
                </div>

                {/* Live Guidance Pill */}
                <div className="absolute top-2.5 left-2.5 right-2.5 flex justify-center">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border flex items-center gap-1.5 ${
                      !isFullyReady
                        ? 'bg-slate-900/85 text-slate-100 border-slate-700'
                        : faceWellPositioned
                        ? 'bg-emerald-600/95 text-white border-emerald-400'
                        : 'bg-amber-500/95 text-white border-amber-300'
                    }`}
                  >
                    {!isFullyReady && <Loader2 className="w-3 h-3 animate-spin shrink-0" />}
                    {isFullyReady && faceWellPositioned && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    <span>{pillText}</span>
                  </span>
                </div>
              </div>

              {capturedPreview && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <img
                    src={capturedPreview}
                    alt="Hasil Rekam Wajah"
                    className="w-16 h-12 rounded-lg object-cover border border-emerald-300"
                  />
                  <div className="text-[11px] text-emerald-900">
                    <div className="font-bold">Snapshot Biometrik Tersimpan</div>
                    <div className="text-emerald-700">128 vektor wajah aktif untuk verifikasi otomatis.</div>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset Kamera</span>
                </button>
                <button
                  type="button"
                  onClick={handleEnrollFace}
                  disabled={!isFullyReady || isEnrollingFace}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
                >
                  {isEnrollingFace || (!modelsReady && cameraReady) ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>
                    {isEnrollingFace
                      ? 'Merekam Wajah...'
                      : !modelsReady && cameraReady
                      ? 'Menyiapkan Model AI...'
                      : hasFace
                      ? 'Perbarui Biometrik Wajah'
                      : 'Rekam & Daftarkan Wajah'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
