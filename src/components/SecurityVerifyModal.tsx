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
import { FACE_ID_TICK_COUNT, FaceIdRing, FaceIdRingStatus } from './FaceIdRing';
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

function makeFilledTicks(count: number): boolean[] {
  return Array.from({ length: FACE_ID_TICK_COUNT }, (_, i) => i < count);
}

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

  // Camera & iPhone Face ID Active Liveness state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionRef = useRef(0);
  const matchingLockRef = useRef(false);
  const failCountRef = useRef(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(() => isAllFaceModelsReady());
  const [statusLabel, setStatusLabel] = useState('Membuka kamera...');
  const [faceWellPositioned, setFaceWellPositioned] = useState(false);
  const [guidanceText, setGuidanceText] = useState('Posisikan wajah lurus di dalam lingkaran');
  const [scanPhase, setScanPhase] = useState<AutoScanPhase>('init');
  const [livenessStage, setLivenessStage] = useState<LivenessStage>('center');
  const [turnDirection, setTurnDirection] = useState<'left' | 'right'>('left');
  const [filledTicks, setFilledTicks] = useState<boolean[]>(() => makeFilledTicks(0));
  const [guideAngleDeg, setGuideAngleDeg] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(getInitialMode());
      setPinDigits(['', '', '', '', '', '']);
      setError(null);
      setSuccessMsg(null);
      setIsVerifying(false);
      setScanPhase('init');
      setLivenessStage('center');
      setFilledTicks(makeFilledTicks(0));
      setGuideAngleDeg(null);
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
    setFaceWellPositioned(false);
  };

  /**
   * Automatic hands-free face matching AFTER passing 3-step anti-photo live presence.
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
    setFilledTicks(makeFilledTicks(FACE_ID_TICK_COUNT));
    setGuideAngleDeg(null);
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
        setFilledTicks(makeFilledTicks(FACE_ID_TICK_COUNT));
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
   * iPhone Face ID Circular Verification + 3-Step Anti-Photo Presence:
   * 1. Hadap Lurus (0 -> 20 ticks)
   * 2. Tengok Kiri/Kanan acak (20 -> 40 ticks)
   * 3. Buka Mulut sebentar (40 -> 60 ticks) -> otomatis cocokkan wajah!
   */
  const scheduleLivenessLoop = (mySession: number) => {
    const dir: 'left' | 'right' = Math.random() < 0.5 ? 'left' : 'right';
    setTurnDirection(dir);
    setLivenessStage('center');
    setScanPhase('liveness');
    setFilledTicks(makeFilledTicks(0));
    setGuideAngleDeg(null);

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

          setFaceWellPositioned(res.wellPositioned);

          if (!res.detected) {
            centerFrames = 0;
            setGuidanceText('Posisikan wajah di dalam lingkaran');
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
              setFilledTicks(makeFilledTicks(centerFrames * 10));
              setGuidanceText('Tahan posisi lurus sebentar...');
              if (centerFrames >= 2) {
                baselineYaw = res.yawRatio;
                baselineMouth = res.mouthOpenRatio;
                startedAt = Date.now();
                stage = 'turn';
                setLivenessStage('turn');
                setFilledTicks(makeFilledTicks(20));
                // Visual golden dot on Left (270°) or Right (90°) of circular ring
                setGuideAngleDeg(dir === 'left' ? 270 : 90);
                setGuidanceText(
                  dir === 'left' ? 'Tengok perlahan ke KIRI' : 'Tengok perlahan ke KANAN'
                );
              }
            }
          } else if (stage === 'turn') {
            const delta =
              dir === 'left' ? res.yawRatio - baselineYaw : baselineYaw - res.yawRatio;
            if (delta > maxYawDelta) maxYawDelta = delta;

            // Smooth partial tick progress between 20 and 40 as head turns
            const ratio = Math.min(1, Math.max(0, delta / 0.105));
            setFilledTicks(makeFilledTicks(20 + Math.round(ratio * 20)));

            const passedTurn =
              delta >= 0.105 || (dir === 'left' ? res.yawRatio >= 0.61 : res.yawRatio <= 0.39);

            if (passedTurn) {
              maxYawDelta = Math.max(maxYawDelta, 0.11);
              stage = 'mouth';
              setLivenessStage('mouth');
              setFilledTicks(makeFilledTicks(40));
              setGuideAngleDeg(180); // Bottom of ring for mouth cue
              setGuidanceText("Buka mulut sebentar (seperti mengucap 'A')");
            } else {
              setGuidanceText(
                dir === 'left' ? 'Tengok perlahan ke KIRI' : 'Tengok perlahan ke KANAN'
              );
            }
          } else if (stage === 'mouth') {
            const mouthDelta = res.mouthOpenRatio - baselineMouth;
            if (mouthDelta > maxMouthDelta) maxMouthDelta = mouthDelta;

            const ratio = Math.min(1, Math.max(0, mouthDelta / 0.11));
            setFilledTicks(makeFilledTicks(40 + Math.round(ratio * 16)));

            const passedMouth = res.mouthOpenRatio >= 0.24 && mouthDelta >= 0.11;
            if (passedMouth) {
              stage = 'final_center';
              setLivenessStage('final_center');
              setFilledTicks(makeFilledTicks(56));
              setGuideAngleDeg(null);
              setGuidanceText('Bagus! Hadap lurus kembali...');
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
        detectTimerRef.current = setTimeout(tick, 320);
      }
    };

    detectTimerRef.current = setTimeout(tick, 240);
  };

  const scheduleSelfieFallbackLoop = (mySession: number) => {
    setScanPhase('liveness');
    const tick = async () => {
      if (sessionRef.current !== mySession) return;
      if (videoRef.current && videoRef.current.readyState >= 2 && videoRef.current.videoWidth > 0) {
        try {
          const res = await detectFaceWithGuidance(videoRef.current);
          if (sessionRef.current !== mySession) return;
          setFaceWellPositioned(res.wellPositioned);
          setFilledTicks(makeFilledTicks(res.wellPositioned ? FACE_ID_TICK_COUNT : res.detected ? 24 : 0));
          setGuidanceText(res.guidance);
        } catch {
          // ignore transient frame error
        }
      }
      if (sessionRef.current === mySession) {
        detectTimerRef.current = setTimeout(tick, 500);
      }
    };
    detectTimerRef.current = setTimeout(tick, 280);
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
    setFilledTicks(makeFilledTicks(0));
    setGuideAngleDeg(null);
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
        setError('Wajah belum terlihat jelas. Posisikan wajah di tengah lingkaran dengan pencahayaan cukup.');
        setIsVerifying(false);
        return;
      }

      const selfiePhoto = captureWatermarkedSelfie(
        videoRef.current,
        purpose === 'loan_application' ? 'VERIFIKASI PENGAJUAN' : 'VERIFIKASI WAJAH'
      );

      setScanPhase('matched');
      setSuccessMsg('Foto verifikasi wajah berhasil diambil.');
      stopCamera();
      setTimeout(() => {
        onVerified({
          method: 'selfie_kyc',
          selfie_photo: selfiePhoto,
          similarity_pct: det.confidence,
        });
      }, 650);
    } catch (err: any) {
      setError(err?.message || 'Gagal mengambil foto verifikasi wajah.');
    } finally {
      setIsVerifying(false);
    }
  };

  if (!isOpen) return null;

  const readyForAction = cameraReady && modelsReady;
  const isFaceScreen = mode === 'face' && showFaceOption;

  const headlineText = !cameraReady
    ? 'Membuka Kamera...'
    : !modelsReady
    ? statusLabel || 'Menyiapkan Verifikasi Wajah...'
    : scanPhase === 'matching'
    ? 'Memverifikasi Identitas Anda...'
    : scanPhase === 'matched'
    ? 'Verifikasi Wajah Berhasil'
    : scanPhase === 'rejected'
    ? 'Wajah Tidak Cocok'
    : scanPhase === 'paused'
    ? 'Verifikasi Dijeda'
    : guidanceText;

  const ringStatus: FaceIdRingStatus =
    scanPhase === 'matched'
      ? 'success'
      : scanPhase === 'rejected' || scanPhase === 'paused'
      ? 'error'
      : scanPhase === 'matching'
      ? 'matching'
      : readyForAction
      ? 'active'
      : 'scanning';

  const step1Done =
    livenessStage === 'turn' ||
    livenessStage === 'mouth' ||
    livenessStage === 'final_center' ||
    livenessStage === 'done';
  const step2Done =
    livenessStage === 'mouth' ||
    livenessStage === 'final_center' ||
    livenessStage === 'done';
  const step3Done = livenessStage === 'final_center' || livenessStage === 'done';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[94dvh] overflow-y-auto">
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

        {/* Method Switcher Bar */}
        {hasBothOptions && mode !== 'choose' && (
          <div
            className={`px-4 py-2 border-b flex items-center justify-between text-xs ${
              isFaceScreen
                ? 'bg-slate-900/95 border-slate-800 text-slate-300'
                : 'bg-slate-50 border-slate-200 text-slate-600'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setError(null);
                setSuccessMsg(null);
                setMode('choose');
              }}
              className={`inline-flex items-center gap-1.5 font-semibold transition ${
                isFaceScreen ? 'hover:text-white' : 'hover:text-slate-900'
              }`}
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
              className={`font-bold transition ${
                isFaceScreen
                  ? 'text-emerald-400 hover:text-emerald-300'
                  : 'text-emerald-700 hover:text-emerald-800'
              }`}
            >
              {mode === 'face' ? 'Gunakan PIN 6 Digit' : 'Gunakan Verifikasi Wajah'}
            </button>
          </div>
        )}

        {/* Body */}
        <div className={isFaceScreen ? 'p-4 sm:p-5 bg-slate-950 text-white' : 'p-4 sm:p-5'}>
          {error && (
            <div
              className={`mb-3.5 p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                isFaceScreen
                  ? 'bg-rose-950/90 border-rose-700 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div
              className={`mb-3.5 p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                isFaceScreen
                  ? 'bg-emerald-950/90 border-emerald-700 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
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
            <div className="flex flex-col items-center text-center space-y-4 py-1">
              {/* Apple Face ID Circular 60-Tick Ring */}
              <FaceIdRing
                videoRef={videoRef}
                filledTicks={filledTicks}
                guideAngleDeg={guideAngleDeg}
                status={ringStatus}
                sweepAnimation={!readyForAction || scanPhase === 'matching' || livenessStage === 'center'}
                size={252}
              />

              {/* Prominent Live Instruction */}
              <div className="space-y-1 max-w-xs">
                <div className="text-sm font-bold text-white flex items-center justify-center gap-1.5">
                  {(!readyForAction || scanPhase === 'matching') && (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
                  )}
                  {scanPhase === 'liveness' && livenessStage === 'turn' && turnDirection === 'left' && (
                    <ArrowLeft className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
                  )}
                  {scanPhase === 'liveness' && livenessStage === 'turn' && turnDirection === 'right' && (
                    <ArrowRight className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
                  )}
                  {scanPhase === 'liveness' && livenessStage === 'mouth' && (
                    <Smile className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />
                  )}
                  <span>{headlineText}</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  {hasFace
                    ? scanPhase === 'matched'
                      ? 'Identitas terkonfirmasi, mengalihkan...'
                      : 'Ikuti panduan gerakan secara langsung di depan kamera'
                    : faceWellPositioned
                    ? 'Posisi wajah pas — klik tombol di bawah untuk melanjutkan'
                    : 'Posisikan wajah Anda tepat di tengah lingkaran'}
                </p>
              </div>

              {/* Sleek 3-Step Dark Progress Pills (enrolled face verification) */}
              {hasFace && (
                <div className="w-full grid grid-cols-3 gap-1.5 text-[10px] font-bold">
                  <div
                    className={`px-2 py-1.5 rounded-xl border flex items-center justify-center gap-1 transition ${
                      step1Done
                        ? 'bg-emerald-950/90 border-emerald-700 text-emerald-300'
                        : livenessStage === 'center' && readyForAction
                        ? 'bg-slate-800 border-emerald-500/60 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    {step1Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>1. Lurus</span>
                  </div>
                  <div
                    className={`px-2 py-1.5 rounded-xl border flex items-center justify-center gap-1 transition ${
                      step2Done
                        ? 'bg-emerald-950/90 border-emerald-700 text-emerald-300'
                        : livenessStage === 'turn'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    {step2Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>2. {turnDirection === 'left' ? 'Kiri' : 'Kanan'}</span>
                  </div>
                  <div
                    className={`px-2 py-1.5 rounded-xl border flex items-center justify-center gap-1 transition ${
                      step3Done
                        ? 'bg-emerald-950/90 border-emerald-700 text-emerald-300'
                        : livenessStage === 'mouth'
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    {step3Done && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                    <span>3. Mulut</span>
                  </div>
                </div>
              )}

              {/* Bottom Controls */}
              {hasFace ? (
                <div className="w-full flex items-center justify-center gap-2 pt-1">
                  {scanPhase === 'paused' ? (
                    <button
                      type="button"
                      onClick={handleRetryAutoScan}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Pindai Ulang</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Muat Ulang Kamera</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="w-full flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5"
                    title="Muat ulang kamera"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Muat Ulang</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCaptureSelfieFallback}
                    disabled={!readyForAction || isVerifying}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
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
