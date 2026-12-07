'use client';

import React, { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import { captureWatermarkedSelfie, detectFaceOnly, extractFaceDescriptor, loadFaceModels } from '../lib/faceApi';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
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
  const defaultTab: 'pin' | 'face' = hasFace ? 'face' : hasPin ? 'pin' : 'face';
  const [tab, setTab] = useState<'pin' | 'face'>(defaultTab);
  const [pinDigits, setPinDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [faceDetected, setFaceDetected] = useState(false);
  const [faceConfidence, setFaceConfidence] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setTab(hasFace ? 'face' : hasPin ? 'pin' : 'face');
      setPinDigits(['', '', '', '', '', '']);
      setError(null);
      setSuccessMsg(null);
      setIsVerifying(false);
    } else {
      stopCamera();
    }
  }, [isOpen, hasPin, hasFace]);

  useEffect(() => {
    if (isOpen && tab === 'face' && (hasFace || captureLiveSelfieFallback)) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, tab, hasFace, captureLiveSelfieFallback]);

  const stopCamera = () => {
    if (detectIntervalRef.current) {
      clearInterval(detectIntervalRef.current);
      detectIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
    setFaceDetected(false);
    setFaceConfidence(0);
  };

  const startCamera = async () => {
    setError(null);
    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        }),
        loadFaceModels().then(() => setModelsReady(true)),
      ]);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }

      detectIntervalRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const res = await detectFaceOnly(videoRef.current);
          setFaceDetected(res.detected);
          setFaceConfidence(res.confidence);
        } catch {
          // ignore transient frame error
        }
      }, 650);
    } catch {
      setError('Kamera tidak dapat diakses. Aktifkan izin kamera di browser atau gunakan PIN 6-Digit.');
    }
  };

  const handleDigitChange = (idx: number, val: string) => {
    const clean = val.replace(/\D/g, '');
    if (clean.length > 1) {
      // Handle paste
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
        }, 350);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'PIN tidak sesuai.');
      setPinDigits(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } finally {
      setIsVerifying(false);
    }
  };

  const handleVerifyFace = async () => {
    if (!videoRef.current || !cameraReady || !modelsReady) return;
    setError(null);
    setIsVerifying(true);

    try {
      const extracted = await extractFaceDescriptor(videoRef.current);
      if (!extracted.detected || !extracted.descriptor) {
        setError('Wajah tidak terdeteksi jelas. Posisikan wajah di tengah oval dengan pencahayaan cukup.');
        setIsVerifying(false);
        return;
      }

      const selfiePhoto = captureWatermarkedSelfie(
        videoRef.current,
        purpose === 'loan_application' ? 'e-KYC PENGAJUAN' : 'VERIFIKASI WAJAH'
      );

      // If account has enrolled biometric descriptor, verify against server DB
      if (hasFace) {
        const res = await api.post('/security/verify-face', {
          descriptor: extracted.descriptor,
          purpose,
          pre_auth_token: preAuthToken,
        });

        if (res.data.success) {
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
          }, 450);
        }
      } else if (captureLiveSelfieFallback) {
        // Live e-KYC selfie capture with AI face detection (when member hasn't enrolled face descriptor yet)
        setSuccessMsg(`Wajah terdeteksi (${extracted.confidence}%). Foto e-KYC live berhasil diambil!`);
        stopCamera();
        setTimeout(() => {
          onVerified({
            method: 'selfie_kyc',
            selfie_photo: selfiePhoto,
            similarity_pct: extracted.confidence,
          });
        }, 400);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Verifikasi wajah gagal. Pastikan pemilik akun berada di depan kamera.');
    } finally {
      setIsVerifying(false);
    }
  };

  if (!isOpen) return null;

  const showPinTab = hasPin;
  const showFaceTab = hasFace || captureLiveSelfieFallback;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="bg-slate-900 px-5 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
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

        {/* Method Tabs (if both available) */}
        {showPinTab && showFaceTab && (
          <div className="flex border-b border-slate-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('face');
                setError(null);
              }}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                tab === 'face'
                  ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <ScanFace className="w-4 h-4" />
              <span>{hasFace ? 'Scan Wajah' : 'Selfie e-KYC Live'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('pin');
                setError(null);
              }}
              className={`flex-1 py-2.5 flex items-center justify-center gap-1.5 border-b-2 transition ${
                tab === 'pin'
                  ? 'border-emerald-600 text-emerald-700 bg-emerald-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>PIN 6-Digit</span>
            </button>
          </div>
        )}

        {/* Body */}
        <div className="p-5">
          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {!showPinTab && !showFaceTab ? (
            <div className="text-center py-4 space-y-3">
              <p className="text-xs text-slate-600">
                Akun Anda belum mengaktifkan PIN 6-Digit maupun Biometrik Wajah.
              </p>
              {onOpenSetup && (
                <button
                  type="button"
                  onClick={onOpenSetup}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                >
                  Aktifkan PIN &amp; Biometrik Sekarang
                </button>
              )}
            </div>
          ) : tab === 'pin' && showPinTab ? (
            <form onSubmit={handleVerifyPin} className="space-y-5">
              <p className="text-xs text-slate-500 text-center">
                Masukkan <strong>6 digit PIN keamanan</strong> Anda untuk melanjutkan proses ini.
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
            <div className="space-y-4">
              <p className="text-xs text-slate-500 text-center">
                {hasFace
                  ? 'Hadapkan wajah Anda ke kamera untuk dicocokkan dengan data biometrik akun.'
                  : 'Ambil foto wajah live dari kamera sebagai bukti verifikasi e-KYC pengajuan pinjaman.'}
              </p>

              <div className="relative rounded-2xl overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-200">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div
                    className={`w-40 h-52 rounded-full border-2 border-dashed transition-colors duration-300 ${
                      faceDetected ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)]' : 'border-white/60'
                    }`}
                  />
                </div>
                <div className="absolute top-3 left-3 right-3 flex justify-center">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold backdrop-blur-md border ${
                      !cameraReady || !modelsReady
                        ? 'bg-slate-900/80 text-slate-200 border-slate-700'
                        : faceDetected
                        ? 'bg-emerald-600/90 text-white border-emerald-400'
                        : 'bg-amber-500/90 text-white border-amber-300'
                    }`}
                  >
                    {!cameraReady || !modelsReady
                      ? 'Menyiapkan kamera & AI wajah...'
                      : faceDetected
                      ? `✓ Wajah Terdeteksi (${faceConfidence}%)`
                      : 'Arahkan wajah lurus ke dalam bingkai'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleVerifyFace}
                disabled={!cameraReady || !modelsReady || isVerifying}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-2"
              >
                {isVerifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                <span>{hasFace ? 'Verifikasi Wajah Sekarang' : 'Ambil Selfie e-KYC & Lanjutkan'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
