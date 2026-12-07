'use client';

import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  Lock,
  Mail,
  ArrowRight,
  Eye,
  EyeOff,
  ScanFace,
  KeyRound,
  FileCheck2,
  AlertCircle,
} from 'lucide-react';
import { SecurityVerifyModal, SecurityVerifyResult } from '../components/SecurityVerifyModal';

export const LoginPage: React.FC = () => {
  const { login, completeTwoFactorLogin } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [twoFaState, setTwoFaState] = useState<{
    preAuthToken: string;
    hasPin: boolean;
    hasFace: boolean;
    userName: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Mohon masukkan Email/NIK dan kata sandi Anda.');
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await login(email.trim(), password);
      if (res?.requires_2fa && res.pre_auth_token) {
        setTwoFaState({
          preAuthToken: res.pre_auth_token,
          hasPin: Boolean(res.methods?.pin),
          hasFace: Boolean(res.methods?.face),
          userName: res.user_preview?.name || email,
        });
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'Login gagal. Periksa kembali Email/NIK dan kata sandi Anda.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handle2faVerified = (result: SecurityVerifyResult) => {
    if (result.loginData?.token && result.loginData?.user) {
      completeTwoFactorLogin({
        token: result.loginData.token,
        user: result.loginData.user,
        permissions: result.loginData.permissions || [],
      });
      setTwoFaState(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 border border-slate-800/40">
        {/* Left Brand Panel */}
        <div className="lg:col-span-5 bg-slate-950 p-6 sm:p-8 lg:p-10 text-white flex flex-col justify-between relative overflow-hidden">
          <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-emerald-600/10 blur-3xl pointer-events-none" />

          <div className="relative z-10">
            <div className="flex items-center gap-3 mb-6 lg:mb-10">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center font-black text-base text-white shadow-lg ring-1 ring-white/15 shrink-0">
                KA
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold tracking-[0.14em] text-emerald-400 uppercase">
                  Koperasi Karyawan
                </div>
                <div className="text-base font-extrabold text-white tracking-tight truncate">
                  Al-Azhar BSD
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight leading-snug">
                Portal Layanan Simpan Pinjam &amp; Kredit
              </h1>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                Sistem pengajuan pinjaman terpadu bagi anggota, petugas simpan pinjam, dan pengurus Koperasi Konsumen Karyawan Perguruan Al-Azhar BSD.
              </p>
            </div>

            {/* Security Trust Pillars (Desktop) */}
            <div className="hidden lg:grid grid-cols-1 gap-2.5 mt-8 pt-6 border-t border-slate-800/80 text-xs text-slate-300">
              <div className="flex items-center gap-2.5">
                <ScanFace className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Verifikasi Biometrik Wajah &amp; e-KYC Live</span>
              </div>
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Proteksi PIN Keamanan 6-Digit (2FA)</span>
              </div>
              <div className="flex items-center gap-2.5">
                <FileCheck2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>e-SK Persetujuan Resmi Ber-QR Code</span>
              </div>
            </div>
          </div>

          <div className="relative z-10 hidden lg:flex items-center gap-2 pt-8 mt-8 border-t border-slate-800/80 text-[11px] text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Koneksi terenkripsi &amp; akses terbatas anggota resmi</span>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 bg-white flex flex-col justify-between">
          <div>
            <div className="mb-6">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2.5 py-1 rounded-full mb-3">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Akses Terproteksi 2FA</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                Masuk ke Akun Anda
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Masukkan Email atau NIK pegawai yang terdaftar di koperasi.
              </p>
            </div>

            {error && (
              <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Email atau NIK Pegawai
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Contoh: nama@alazhar.org atau NIK"
                    className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 text-sm text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 bg-slate-50/50 focus:bg-white transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi"
                    className="w-full h-11 pl-10 pr-11 rounded-xl border border-slate-200 text-sm text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 bg-slate-50/50 focus:bg-white transition"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition"
                    aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 mt-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white font-bold text-sm shadow-md shadow-emerald-600/20 transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isSubmitting ? (
                  <span>Memverifikasi Akun...</span>
                ) : (
                  <>
                    <span>Masuk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-500 leading-relaxed">
              Belum memiliki akun anggota? Silakan hubungi <strong>Unit Simpan Pinjam Koperasi Al-Azhar BSD</strong> untuk aktivasi akun menggunakan NIK kepegawaian Anda.
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400">
            &copy; 2026 Koperasi Konsumen Karyawan Perguruan Al-Azhar BSD
          </div>
        </div>
      </div>

      {/* 2-Step Security Verification Modal (PIN / Biometric Face) */}
      <SecurityVerifyModal
        isOpen={Boolean(twoFaState)}
        title="Verifikasi Keamanan Login (2FA)"
        subtitle={twoFaState ? `Akun: ${twoFaState.userName}` : undefined}
        purpose="login"
        hasPin={Boolean(twoFaState?.hasPin)}
        hasFace={Boolean(twoFaState?.hasFace)}
        preAuthToken={twoFaState?.preAuthToken}
        onClose={() => setTwoFaState(null)}
        onVerified={handle2faVerified}
      />
    </div>
  );
};
