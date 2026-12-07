'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  attachAndPlayVideo,
  captureWatermarkedSelfie,
  detectFaceOnly,
  detectFaceWithGuidance,
  extractFaceDescriptor,
  formatCameraError,
  isAllFaceModelsReady,
  loadDetectorModels,
  loadFaceModels,
  requestWebcamStream,
} from '../lib/faceApi';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  KeyRound,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from 'lucide-react';

export interface SecurityVerifyResult {
  method: 'pin' | 'face' | 'selfie_kyc';
  security_token?: string;
  selfie_photo?: string;
  similarity_pct?: number;
  loginData?: any;
}

interface Props {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  purpose: string;
  hasPin: boolean;
  hasFace: boolean;
  preAuthToken?: string;
  captureLiveSelfieFallback?: boolean;
  onClose: () => void;
  onVerified: (result: SecurityVerifyResult) => void;
  onOpenSetup?: () => void;
}

type VerifyMode = 'choose' | 'face' | 'pin';
type AutoScanPhase = 'init' | 'scanning' | 'matching' | 'matched' | 'rejected' | 'paused';

const MAX_AUTO_ATTEMPTS = 3;

export const SecurityVerifyModal: React.FC<Props> = ({
  isOpen,
  title,
  subtitle,
  purpose,
  hasPin,
  hasFace,
  preAuthToken,
  captureLiveSelfieFallback = false,
  onClose,
  onVerified,
  onOpenSetup,
}) => {
  const showPinOption = hasPin;
  const showFaceOption = hasFace || captureLiveSelfieFallback;
  const hasBothOptions = showPinOption && showFaceOption;

  const getInitialMode = (): VerifyMode => {
    if (hasBothOptions) return 'choose';
    if (showFaceOption) return 'face';
    if (showPinOption) return 'pin';
    return 'choose';
  };

  const [mode, setMode] = useState<VerifyMode>(getInitialMode);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Camera & Auto-Face-ID state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef(0);
  const matchingLockRef = useRef(false);
  const failCountRef = useRef(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(() => isAllFaceModelsReady());
  const [statusLabel, setStatusLabel] = useState('Membuka kamera...');
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceWellPositioned, setFaceWellPositioned] = useState(false);
  const [guidanceText, setGuidanceText] = useState('Posisikan wajah lurus di dalam bingkai oval');
  const [scanPhase, setScanPhase] = useState<AutoScanPhase>('init');

  useEffect(() => {
    if (isOpen) {
      setMode(getInitialMode());
      setPinDigits(['', '', '', '', '', '']);
      setError(null);
      setSuccessMsg(null);
      setIsVerifying(false);
      setScanPhase('init');
      failCountRef.current = 0;
      matchingLockRef.current = false;
      // Silently warm up face verification in background while user chooses method
      if (hasFace) {
        loadFaceModels()
          .then(() => setModelsReady(true))
          .catch(() => {});
      }
    } else {
      stopCamera();
    }
  }, [isOpen, hasPin, hasFace, captureLiveSelfieFallback]);

  useEffect(() => {
    if (isOpen && mode === 'face' && showFaceOption) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, mode, hasFace, captureLiveSelfieFallback]);

  const stopCamera = () => {
    sessionRef.current += 1;
    matchingLockRef.current = false;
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

  /**
   * Automatic hands-free face verification when account has enrolled face data.
   */
  const runAutoFaceMatch = async (mySession: number) => {
    if (matchingLockRef.current || sessionRef.current !== mySession || !videoRef.current) return;
    matchingLockRef.current = true;
    setScanPhase('matching');
    setError(null);

    try {
      const extracted = await extractFaceDescriptor(videoRef.current);
      if (sessionRef.current !== mySession) return;

      if (!extracted.detected || !extracted.descriptor) {
        setScanPhase('scanning');
        matchingLockRef.current = false;
        return;
      }

      const selfiePhoto = captureWatermarkedSelfie(
        videoRef.current,
        purpose === 'loan_application' ? 'VERIFIKASI PENGAJUAN' : 'VERIFIKASI WAJAH'
      );

      const res = await api.post('/security/verify-face', {
        descriptor: extracted.descriptor,
        purpose,
        pre_auth_token: preAuthToken,
      });

      if (sessionRef.current !== mySession) return;

      if (res.data.success) {
        setScanPhase('matched');
        setSuccessMsg(res.data.message);
        stopCamera();
        setTimeout(() => {
          onVerified({
            method: 'face',
            security_token: res.data.data.security_token,
            selfie_photo: selfiePhoto,
            similarity_pct: res.data.data.similarity_pct,
            loginData: preAuthToken ? res.data.data : undefined,
          });
        }, 1100);
        return;
      }
    } catch (err: any) {
      if (sessionRef.current !== mySession) return;
      failCountRef.current += 1;
      const errMsg =
        err.response?.data?.message ||
        'Wajah tidak cocok dengan data akun. Pastikan pemilik akun berada di depan kamera.';
      setError(errMsg);

      if (failCountRef.current >= MAX_AUTO_ATTEMPTS) {
        setScanPhase('paused');
        matchingLockRef.current = false;
        return;
      }

      setScanPhase('rejected');
      setTimeout(() => {
        if (sessionRef.current === mySession) {
          setScanPhase('scanning');
          matchingLockRef.current = false;
        }
      }, 2200);
      return;
    }

    matchingLockRef.current = false;
  };

  const scheduleDetectionLoop = (mySession: number, autoVerify: boolean) => {
    setScanPhase('scanning');
    let steadyFrames = 0;

    const tick = async () => {
      if (sessionRef.current !== mySession) return;

      if (matchingLockRef.current || failCountRef.current >= MAX_AUTO_ATTEMPTS) {
        if (sessionRef.current === mySession && failCountRef.current < MAX_AUTO_ATTEMPTS) {
          detectTimerRef.current = setTimeout(tick, 450);
        }
        return;
      }

      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        try {
          const res = await detectFaceWithGuidance(videoRef.current);
          if (sessionRef.current !== mySession) return;

          setFaceDetected(res.detected);
          setFaceWellPositioned(res.wellPositioned);

          if (autoVerify) {
            if (res.wellPositioned) {
              steadyFrames += 1;
              setGuidanceText('Wajah terdeteksi — Memindai otomatis...');
              if (steadyFrames >= 2) {
                steadyFrames = 0;
                await runAutoFaceMatch(mySession);
              }
            } else {
              steadyFrames = 0;
              setGuidanceText(res.guidance);
            }
          } else {
            setGuidanceText(res.guidance);
          }
        } catch {
          // ignore transient frame error
        }
      }

      if (sessionRef.current === mySession && failCountRef.current < MAX_AUTO_ATTEMPTS) {
        detectTimerRef.current = setTimeout(tick, 500);
      }
    };

    detectTimerRef.current = setTimeout(tick, 300);
  };

  const startCamera = async () => {
    stopCamera();
    const mySession = ++sessionRef.current;
    failCountRef.current = 0;
    matchingLockRef.current = false;

    setError(null);
    setSuccessMsg(null);
    setScanPhase('init');
    setStatusLabel('Membuka kamera...');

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
        setError(formatCameraError(err));
      }
    })();

    const modelTask = (async () => {
      try {
        if (!hasFace && captureLiveSelfieFallback) {
          await loadDetectorModels((progress) => {
            if (sessionRef.current === mySession) setStatusLabel(progress);
          });
        } else {
          await loadFaceModels((progress) => {
            if (sessionRef.current === mySession) setStatusLabel(progress);
          });
        }
        if (sessionRef.current !== mySession) return;
        setModelsReady(true);
        scheduleDetectionLoop(mySession, hasFace);
      } catch {
        if (sessionRef.current !== mySession) return;
        setError('Gagal menyiapkan kamera verifikasi. Periksa koneksi internet Anda lalu coba kembali.');
      }
    })();

    await Promise.all([cameraTask, modelTask]);
  };

  const handleRetryAutoScan = () => {
    failCountRef.current = 0;
    matchingLockRef.current = false;
    setError(null);
    setScanPhase('scanning');
    scheduleDetectionLoop(sessionRef.current, hasFace);
  };

  const handleDigitChange = (idx: number, val: string) => {
    const clean = val.replace(/\D/g, '');
    if (clean.length > 1) {
      const next = [...pinDigits];
      for (let i = 0; i < 6 && i < clean.length; i++) {
        next[i] = clean[i];
      }
      setPinDigits(next);
      const focusIdx = Math.min(5, clean.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...pinDigits];
    next[idx] = clean;
    setPinDigits(next);
    if (clean && idx < 5) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleDigitKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !pinDigits[idx] && idx > 0) {
      inputRefs.current[idx - 1]?.focus();
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinDigits.join('');
    if (pin.length !== 6) {
      setError('Masukkan lengkap 6 digit PIN keamanan Anda.');
      return;
    }

    setIsVerifying(true);
    setError(null);
    try {
      const res = await api.post('/security/verify-pin', {
        pin,
        purpose,
        pre_auth_token: preAuthToken,
      });

      if (res.data.success) {
        setSuccessMsg(res.data.message);
        setTimeout(() => {
          onVerified({
            method: 'pin',
            security_token: res.data.data.security_token,
            loginData: preAuthToken ? res.data.data : undefined,
          });
        }, 400);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'PIN keamanan tidak sesuai.');
      setPinDigits(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCaptureSelfieFallback = async () => {
    if (!videoRef.current || !cameraReady || !modelsReady) return;
    setError(null);
    setIsVerifying(true);
    try {
      const det = await detectFaceOnly(videoRef.current);
      if (!det.detected) {
        setError('Wajah belum terlihat jelas. Posisikan wajah di tengah oval dengan pencahayaan cukup.');
        setIsVerifying(false);
        return;
      }

      const selfiePhoto = captureWatermarkedSelfie(
        videoRef.current,
        purpose === 'loan_application' ? 'VERIFIKASI PENGAJUAN' : 'VERIFIKASI WAJAH'
      );

      setSuccessMsg('Foto verifikasi wajah berhasil diambil.');
      stopCamera();
      setTimeout(() => {
        onVerified({
          method: 'selfie_kyc',
          selfie_photo: selfiePhoto,
          similarity_pct: det.confidence,
        });
      }, 450);
    } catch (err: any) {
      setError(err?.message || 'Gagal mengambil foto verifikasi wajah.');
    } finally {
      setIsVerifying(false);
    }
  };

  if (!isOpen) return null;

  const readyForAction = cameraReady && modelsReady;

  const pillText = !cameraReady
    ? 'Membuka kamera...'
    : !modelsReady
    ? statusLabel || 'Menyiapkan verifikasi wajah...'
    : scanPhase === 'matching'
    ? 'Memverifikasi identitas Anda...'
    : scanPhase === 'matched'
    ? 'Wajah Cocok — Verifikasi Berhasil'
    : scanPhase === 'rejected'
    ? 'Wajah Tidak Cocok — Memindai ulang...'
    : scanPhase === 'paused'
    ? 'Verifikasi Wajah Gagal (3x)'
    : guidanceText;

  const ovalRingClass =
    scanPhase === 'matched'
      ? 'border-emerald-400 border-solid shadow-[0_0_30px_rgba(52,211,153,0.75)]'
      : scanPhase === 'rejected' || scanPhase === 'paused'
      ? 'border-rose-500 border-solid shadow-[0_0_25px_rgba(244,63,94,0.65)]'
      : scanPhase === 'matching'
      ? 'border-cyan-400 border-solid shadow-[0_0_25px_rgba(34,211,238,0.65)] animate-pulse'
      : faceWellPositioned
      ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)]'
      : faceDetected
      ? 'border-amber-300'
      : 'border-white/60';

  const pillClass =
    !readyForAction
      ? 'bg-slate-900/85 text-slate-100 border-slate-700'
      : scanPhase === 'matched'
      ? 'bg-emerald-600/95 text-white border-emerald-400'
      : scanPhase === 'rejected' || scanPhase === 'paused'
      ? 'bg-rose-600/95 text-white border-rose-400'
      : scanPhase === 'matching'
      ? 'bg-cyan-600/95 text-white border-cyan-300'
      : faceWellPositioned
      ? 'bg-emerald-600/95 text-white border-emerald-400'
      : 'bg-amber-500/95 text-white border-amber-300';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[92dvh] overflow-y-auto">
        {/* Sticky Header */}
        <div className="sticky top-0 z-10 bg-slate-900 px-5 py-3.5 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="font-bold text-sm leading-tight">{title}</h3>
              {subtitle && <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p>}
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Switcher bar when already inside one method & both methods are active */}
        {hasBothOptions && mode !== 'choose' && (
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSuccessMsg(null);
                setMode('choose');
              }}
              className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-semibold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Pilih metode lain</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSuccessMsg(null);
                setMode(mode === 'face' ? 'pin' : 'face');
              }}
              className="text-emerald-700 hover:text-emerald-800 font-bold transition"
            >
              {mode === 'face' ? 'Gunakan PIN 6 Digit' : 'Gunakan Verifikasi Wajah'}
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-4 sm:p-5">
          {error && (
            <div className="mb-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-3.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {!showPinOption && !showFaceOption ? (
            <div className="text-center py-4 space-y-3">
              <p className="text-xs text-slate-600">
                Akun Anda belum mengaktifkan PIN Keamanan maupun Verifikasi Wajah.
              </p>
              {onOpenSetup && (
                <button
                  type="button"
                  onClick={onOpenSetup}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  Atur Keamanan Akun Sekarang
                </button>
              )}
            </div>
          ) : mode === 'choose' && hasBothOptions ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed">
                Pilih metode verifikasi keamanan yang ingin Anda gunakan untuk melanjutkan:
              </p>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('face');
                }}
                className="w-full p-4 rounded-2xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition text-left flex items-center justify-between gap-3 group"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-600 group-hover:text-white transition">
                    <ScanFace className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {hasFace ? 'Verifikasi Wajah' : 'Verifikasi Foto Wajah'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {hasFace
                        ? 'Pindai wajah secara otomatis melalui kamera perangkat'
                        : 'Ambil foto wajah langsung melalui kamera perangkat'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('pin');
                }}
                className="w-full p-4 rounded-2xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition text-left flex items-center justify-between gap-3 group"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0 group-hover:bg-emerald-600 group-hover:text-white transition">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">PIN Keamanan 6 Digit</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Masukkan 6 digit PIN keamanan yang telah Anda atur
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 shrink-0" />
              </button>
            </div>
          ) : mode === 'pin' && showPinOption ? (
            <form onSubmit={handleVerifyPin} className="space-y-5">
              <p className="text-xs text-slate-500 text-center">
                Masukkan <strong>6 digit PIN keamanan</strong> Anda untuk melanjutkan.
              </p>

              <div className="flex items-center justify-center gap-2">
                {pinDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    autoFocus={idx === 0}
                    value={digit}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                    className="w-10 h-11 sm:w-11 sm:h-12 rounded-xl border-2 border-slate-200 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 text-center text-base sm:text-lg font-bold font-mono text-slate-900 outline-none transition"
                  />
                ))}
              </div>

              <button
                type="submit"
                disabled={isVerifying || pinDigits.join('').length !== 6}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
              >
                {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>Verifikasi PIN &amp; Lanjutkan</span>
              </button>
            </form>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 text-center">
                {hasFace
                  ? 'Hadapkan wajah Anda ke kamera — verifikasi akan berjalan secara otomatis.'
                  : 'Posisikan wajah Anda di tengah bingkai oval untuk mengambil foto verifikasi.'}
              </p>

              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] max-h-[260px] sm:max-h-[280px] w-full flex items-center justify-center border border-slate-200">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={`w-36 h-48 sm:w-40 sm:h-52 rounded-full border-2 border-dashed transition-all duration-300 ${ovalRingClass}`}
                  />
                </div>
                <div className="absolute top-2.5 left-2.5 right-2.5 flex justify-center">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border flex items-center gap-1.5 ${pillClass}`}
                  >
                    {(!readyForAction || scanPhase === 'matching') && (
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    )}
                    {scanPhase === 'matched' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    {(scanPhase === 'rejected' || scanPhase === 'paused') && (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{pillText}</span>
                  </span>
                </div>
              </div>

              {hasFace ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <ScanFace className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>
                      {scanPhase === 'paused'
                        ? hasPin
                          ? 'Gagal 3x — coba pindai ulang atau gunakan PIN.'
                          : 'Gagal 3x — klik Pindai Ulang untuk mencoba lagi.'
                        : scanPhase === 'matched'
                        ? 'Identitas terkonfirmasi, mengalihkan...'
                        : 'Pemindaian wajah berjalan otomatis'}
                    </span>
                  </div>
                  {scanPhase === 'paused' ? (
                    <button
                      type="button"
                      onClick={handleRetryAutoScan}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Pindai Ulang</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                      title="Muat ulang kamera"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Muat Ulang</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-3 py-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold flex items-center gap-1.5"
                    title="Muat ulang kamera"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Muat Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureSelfieFallback}
                    disabled={!readyForAction || isVerifying}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
                  >
                    {isVerifying || (!readyForAction && cameraReady) ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-4 h-4" />
                    )}
                    <span>
                      {isVerifying
                        ? 'Mengambil Foto...'
                        : !readyForAction && cameraReady
                        ? 'Menyiapkan Kamera...'
                        : 'Ambil Foto Wajah & Lanjutkan'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
