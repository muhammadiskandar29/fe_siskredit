'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import {
  attachAndPlayVideo,
  captureWatermarkedSelfie,
  detectFaceOnly,
  detectFaceWithGuidance,
  detectFaceWithLiveness,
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
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronRight,
  KeyRound,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Smile,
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
type AutoScanPhase = 'init' | 'liveness' | 'matching' | 'matched' | 'rejected' | 'paused';
type LivenessStage = 'center' | 'turn' | 'mouth' | 'final_center' | 'done';

const MAX_AUTO_ATTEMPTS = 3;
const LIVENESS_TIMEOUT_MS = 28000;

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

  // Camera & Active Liveness state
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
  const [livenessStage, setLivenessStage] = useState<LivenessStage>('center');
  const [turnDirection, setTurnDirection] = useState<'left' | 'right'>('left');

  useEffect(() => {
    if (isOpen) {
      setMode(getInitialMode());
      setPinDigits(['', '', '', '', '', '']);
      setError(null);
      setSuccessMsg(null);
      setIsVerifying(false);
      setScanPhase('init');
      setLivenessStage('center');
      failCountRef.current = 0;
      matchingLockRef.current = false;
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
   * Automatic hands-free face matching AFTER passing 3D active liveness challenges.
   */
  const runAutoFaceMatch = async (
    mySession: number,
    livenessProof: {
      passed: boolean;
      challenges_completed: string[];
      yaw_delta: number;
      mouth_delta: number;
      duration_ms: number;
    }
  ) => {
    if (matchingLockRef.current || sessionRef.current !== mySession || !videoRef.current) return;
    matchingLockRef.current = true;
    setScanPhase('matching');
    setError(null);

    try {
      const extracted = await extractFaceDescriptor(videoRef.current);
      if (sessionRef.current !== mySession) return;

      if (!extracted.detected || !extracted.descriptor) {
        setScanPhase('liveness');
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
        liveness: livenessProof,
      });

      if (sessionRef.current !== mySession) return;

      if (res.data.success) {
        setScanPhase('matched');
        setLivenessStage('done');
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
        }, 1050);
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
          matchingLockRef.current = false;
          scheduleLivenessLoop(mySession);
        }
      }, 2200);
      return;
    }

    matchingLockRef.current = false;
  };

  /**
   * 3-Step Active Liveness Loop (blocks phone/printed photo spoofing):
   * 1. Hadap lurus (kalibrasi baseline)
   * 2. Tengok perlahan ke KIRI atau KANAN (acak setiap sesi)
   * 3. Buka mulut sebentar → lalu hadap lurus kembali untuk verifikasi otomatis
   */
  const scheduleLivenessLoop = (mySession: number) => {
    const dir: 'left' | 'right' = Math.random() < 0.5 ? 'left' : 'right';
    setTurnDirection(dir);
    setLivenessStage('center');
    setScanPhase('liveness');

    let stage: LivenessStage = 'center';
    let centerFrames = 0;
    let baselineYaw = 0.5;
    let baselineMouth = 0.08;
    let maxYawDelta = 0;
    let maxMouthDelta = 0;
    let startedAt = Date.now();
    const sessionStart = Date.now();

    const tick = async () => {
      if (sessionRef.current !== mySession) return;
      if (matchingLockRef.current) return;

      // Timeout protection if static photo sits in front of camera unable to perform movements
      if (Date.now() - sessionStart > LIVENESS_TIMEOUT_MS) {
        setScanPhase('paused');
        setError(
          'Waktu verifikasi habis. Pastikan Anda berada langsung di depan kamera (bukan foto) dan ikuti panduan gerakan wajah.'
        );
        return;
      }

      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        try {
          const res = await detectFaceWithLiveness(videoRef.current);
          if (sessionRef.current !== mySession) return;

          setFaceDetected(res.detected);
          setFaceWellPositioned(res.wellPositioned);

          if (!res.detected) {
            centerFrames = 0;
            setGuidanceText('Posisikan wajah lurus di dalam bingkai oval');
          } else if (stage === 'center') {
            if (!res.wellPositioned) {
              centerFrames = 0;
              setGuidanceText(res.guidance);
            } else if (Math.abs(res.yawRatio - 0.5) > 0.13) {
              centerFrames = 0;
              setGuidanceText('Hadapkan wajah lurus ke depan');
            } else if (res.mouthOpenRatio > 0.22) {
              centerFrames = 0;
              setGuidanceText('Tutup mulut & hadap lurus sebentar');
            } else {
              centerFrames += 1;
              setGuidanceText('Tahan posisi lurus sebentar...');
              if (centerFrames >= 2) {
                baselineYaw = res.yawRatio;
                baselineMouth = res.mouthOpenRatio;
                startedAt = Date.now();
                stage = 'turn';
                setLivenessStage('turn');
                setGuidanceText(
                  dir === 'left' ? 'Tengok perlahan ke KIRI' : 'Tengok perlahan ke KANAN'
                );
              }
            }
          } else if (stage === 'turn') {
            // In mirrored selfie view: turning left shifts raw nose toward jawRight (yawRatio increases);
            // turning right shifts raw nose toward jawLeft (yawRatio decreases).
            const delta =
              dir === 'left' ? res.yawRatio - baselineYaw : baselineYaw - res.yawRatio;
            if (delta > maxYawDelta) maxYawDelta = delta;

            const passedTurn =
              delta >= 0.105 || (dir === 'left' ? res.yawRatio >= 0.61 : res.yawRatio <= 0.39);

            if (passedTurn) {
              maxYawDelta = Math.max(maxYawDelta, 0.11);
              stage = 'mouth';
              setLivenessStage('mouth');
              setGuidanceText("Buka mulut sebentar (seperti mengucap 'A')");
            } else {
              setGuidanceText(
                dir === 'left' ? 'Tengok perlahan ke KIRI' : 'Tengok perlahan ke KANAN'
              );
            }
          } else if (stage === 'mouth') {
            const mouthDelta = res.mouthOpenRatio - baselineMouth;
            if (mouthDelta > maxMouthDelta) maxMouthDelta = mouthDelta;

            const passedMouth = res.mouthOpenRatio >= 0.24 && mouthDelta >= 0.11;
            if (passedMouth) {
              stage = 'final_center';
              setLivenessStage('final_center');
              setGuidanceText('Bagus! Sekarang hadap lurus kembali...');
            } else {
              setGuidanceText("Buka mulut sebentar (seperti mengucap 'A')");
            }
          } else if (stage === 'final_center') {
            const straightAgain =
              res.wellPositioned &&
              Math.abs(res.yawRatio - 0.5) <= 0.15 &&
              res.mouthOpenRatio <= 0.24;

            if (straightAgain) {
              const durationMs = Math.max(700, Date.now() - startedAt);
              await runAutoFaceMatch(mySession, {
                passed: true,
                challenges_completed: [
                  dir === 'left' ? 'turn_left' : 'turn_right',
                  'open_mouth',
                ],
                yaw_delta: Math.round(maxYawDelta * 1000) / 1000,
                mouth_delta: Math.round(maxMouthDelta * 1000) / 1000,
                duration_ms: durationMs,
              });
              return;
            } else {
              setGuidanceText('Hadap lurus kembali dengan mulut tertutup');
            }
          }
        } catch {
          // ignore transient frame error
        }
      }

      if (sessionRef.current === mySession && !matchingLockRef.current) {
        detectTimerRef.current = setTimeout(tick, 340);
      }
    };

    detectTimerRef.current = setTimeout(tick, 250);
  };

  const scheduleSelfieFallbackLoop = (mySession: number) => {
    setScanPhase('liveness');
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
        detectTimerRef.current = setTimeout(tick, 550);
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
    setLivenessStage('center');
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
        if (hasFace) {
          scheduleLivenessLoop(mySession);
        } else {
          scheduleSelfieFallbackLoop(mySession);
        }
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
    scheduleLivenessLoop(sessionRef.current);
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
    ? 'Verifikasi Wajah Dijeda'
    : guidanceText;

  const ovalRingClass =
    scanPhase === 'matched'
      ? 'border-emerald-400 border-solid shadow-[0_0_30px_rgba(52,211,153,0.75)]'
      : scanPhase === 'rejected' || scanPhase === 'paused'
      ? 'border-rose-500 border-solid shadow-[0_0_25px_rgba(244,63,94,0.65)]'
      : scanPhase === 'matching'
      ? 'border-cyan-400 border-solid shadow-[0_0_25px_rgba(34,211,238,0.65)] animate-pulse'
      : livenessStage === 'turn' || livenessStage === 'mouth'
      ? 'border-amber-400 border-solid shadow-[0_0_24px_rgba(251,191,36,0.5)]'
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
      : livenessStage === 'turn' || livenessStage === 'mouth'
      ? 'bg-amber-500/95 text-white border-amber-300'
      : faceWellPositioned
      ? 'bg-emerald-600/95 text-white border-emerald-400'
      : 'bg-slate-900/85 text-white border-slate-600';

  const step1Done = livenessStage === 'turn' || livenessStage === 'mouth' || livenessStage === 'final_center' || livenessStage === 'done';
  const step2Done = livenessStage === 'mouth' || livenessStage === 'final_center' || livenessStage === 'done';
  const step3Done = livenessStage === 'final_center' || livenessStage === 'done';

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
                        ? 'Pindai wajah secara langsung melalui kamera perangkat'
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
                  ? 'Ikuti panduan gerakan singkat di bawah ini secara langsung di depan kamera.'
                  : 'Posisikan wajah Anda di tengah bingkai oval untuk mengambil foto verifikasi.'}
              </p>

              {/* 3-Step Live Presence Progress Strip (only for enrolled face verification) */}
              {hasFace && (
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                  <div
                    className={`px-2 py-1.5 rounded-lg border flex items-center justify-center gap-1 transition ${
                      step1Done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : livenessStage === 'center' && readyForAction
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    {step1Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>1. Hadap Lurus</span>
                  </div>
                  <div
                    className={`px-2 py-1.5 rounded-lg border flex items-center justify-center gap-1 transition ${
                      step2Done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : livenessStage === 'turn'
                        ? 'bg-amber-500 border-amber-500 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    {step2Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>2. {turnDirection === 'left' ? 'Tengok Kiri' : 'Tengok Kanan'}</span>
                  </div>
                  <div
                    className={`px-2 py-1.5 rounded-lg border flex items-center justify-center gap-1 transition ${
                      step3Done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : livenessStage === 'mouth'
                        ? 'bg-amber-500 border-amber-500 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    {step3Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>3. Buka Mulut</span>
                  </div>
                </div>
              )}

              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] max-h-[250px] sm:max-h-[270px] w-full flex items-center justify-center border border-slate-200">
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
                    {scanPhase === 'liveness' && livenessStage === 'turn' && turnDirection === 'left' && (
                      <ArrowLeft className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                    )}
                    {scanPhase === 'liveness' && livenessStage === 'turn' && turnDirection === 'right' && (
                      <ArrowRight className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                    )}
                    {scanPhase === 'liveness' && livenessStage === 'mouth' && (
                      <Smile className="w-3.5 h-3.5 shrink-0 animate-pulse" />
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
                          ? 'Silakan pindai ulang atau gunakan PIN.'
                          : 'Klik Pindai Ulang untuk mencoba lagi.'
                        : scanPhase === 'matched'
                        ? 'Identitas terkonfirmasi, mengalihkan...'
                        : 'Verifikasi berjalan otomatis setelah gerakan selesai'}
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
