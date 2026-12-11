'use client';

import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { SecuritySetupModal } from '../components/SecuritySetupModal';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Briefcase,
  Building2,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Loader2,
  Mail,
  Phone,
  Save,
  ScanFace,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';

interface ProfilePageProps {
  onBack: () => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onBack }) => {
  const { user, refreshUser } = useAuth();

  const [email, setEmail] = useState(user?.email || '');
  const [noHp, setNoHp] = useState(user?.no_hp || '');
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [contactMsg, setContactMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupInitialTab, setSetupInitialTab] = useState<'pin' | 'face'>('pin');

  useEffect(() => {
    if (user) {
      setEmail(user.email || '');
      setNoHp(user.no_hp || '');
    }
  }, [user]);

  const hasPin = Boolean(user?.has_pin);
  const hasFace = Boolean(user?.has_face);
  const isFullyProtected = hasPin && hasFace;
  const isPartiallyProtected = hasPin || hasFace;

  const getRoleLabel = (role?: string) => {
    if (role === 'petugas_simpin') return 'Petugas Simpan Pinjam';
    if (role === 'ketua_koperasi') return 'Ketua Koperasi';
    return 'Anggota Koperasi';
  };

  const formattedFaceDate = user?.face_enrolled_at
    ? new Date(user.face_enrolled_at).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactMsg(null);
    setIsSavingContact(true);
    try {
      const res = await api.patch('/auth/profile', {
        email: email.trim(),
        no_hp: noHp.trim(),
      });
      if (res.data.success) {
        await refreshUser();
        setContactMsg({
          type: 'success',
          text: 'Alamat email & nomor kontak berhasil diperbarui. Notifikasi otomatis akan dikirim ke email ini.',
        });
      }
    } catch (err: any) {
      setContactMsg({
        type: 'error',
        text: err.response?.data?.message || 'Gagal menyimpan perubahan kontak.',
      });
    } finally {
      setIsSavingContact(false);
    }
  };

  const openSecuritySetup = (tab: 'pin' | 'face') => {
    setSetupInitialTab(tab);
    setSetupModalOpen(true);
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const unitLabel = user?.unit_kerja
    ? user.unit_kerja.startsWith('Unit')
      ? user.unit_kerja
      : `Unit ${user.unit_kerja}`
    : 'Koperasi Al-Azhar BSD';

  return (
    <div className="max-w-4xl mx-auto space-y-5 sm:space-y-6">
      {/* Top Back Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-slate-900 bg-white px-3.5 py-2 rounded-xl border border-slate-200 hover:border-slate-300 shadow-2xs transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Beranda</span>
        </button>

        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border ${
            isFullyProtected
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : isPartiallyProtected
              ? 'bg-sky-50 text-sky-700 border-sky-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>
            {isFullyProtected
              ? 'Keamanan Akun Lengkap'
              : isPartiallyProtected
              ? 'Keamanan Sebagian Aktif'
              : 'Keamanan Belum Diatur'}
          </span>
        </span>
      </div>

      {/* Executive Profile Header Card */}
      <div className="bg-slate-900 rounded-2xl sm:rounded-3xl p-5 sm:p-7 text-white shadow-sm border border-slate-800">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center font-black text-xl sm:text-2xl text-white shadow-lg ring-2 ring-emerald-400/30 shrink-0">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-white truncate">
                {user?.name}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                <BadgeCheck className="w-3.5 h-3.5" />
                {getRoleLabel(user?.role)}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Kelola data pribadi, alamat email notifikasi, PIN keamanan, dan verifikasi wajah Anda.
            </p>
          </div>
        </div>
      </div>

      {/* SECTION 1: Keamanan Akun (PIN 6 Digit & Verifikasi Wajah) */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                Keamanan Akun &amp; Verifikasi Masuk
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Lindungi akun Anda saat masuk, mengajukan pinjaman, dan menyetujui transaksi.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 sm:gap-4">
          {/* PIN 6 Digit Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-800 flex items-center justify-center shadow-2xs">
                  <KeyRound className="w-5 h-5" />
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    hasPin
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {hasPin ? 'Aktif' : 'Belum Diatur'}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">PIN Keamanan 6 Digit</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Gunakan 6 digit angka rahasia sebagai alternatif cepat untuk konfirmasi masuk akun dan pengajuan pinjaman.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openSecuritySetup('pin')}
              className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
                hasPin
                  ? 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-300'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>{hasPin ? 'Ubah PIN Keamanan' : 'Atur PIN 6 Digit'}</span>
            </button>
          </div>

          {/* Face Recognition Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/60 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-emerald-700 flex items-center justify-center shadow-2xs">
                  <ScanFace className="w-5 h-5" />
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                    hasFace
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {hasFace ? 'Terdaftar' : 'Belum Terdaftar'}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Verifikasi Wajah</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {hasFace
                    ? `Data wajah Anda sudah terdaftar${formattedFaceDate ? ` sejak ${formattedFaceDate}` : ''} dan aktif untuk verifikasi masuk otomatis.`
                    : 'Pindai wajah Anda melalui kamera perangkat untuk verifikasi masuk dan transaksi yang lebih cepat serta aman.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openSecuritySetup('face')}
              className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
                hasFace
                  ? 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-300'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
              }`}
            >
              <ScanFace className="w-4 h-4" />
              <span>{hasFace ? 'Pindai Ulang Wajah' : 'Daftarkan Wajah Sekarang'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* SECTION 2: Data Pribadi & Kepegawaian + Kontak Email Notifikasi */}
      <div className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 space-y-5">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <UserIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
              Data Pribadi &amp; Kepegawaian
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Informasi keanggotaan resmi dan alamat email penerima notifikasi koperasi.
            </p>
          </div>
        </div>

        {/* Read-only Employment & Bank Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <UserIcon className="w-3.5 h-3.5" />
              NIK Pegawai
            </span>
            <div className="font-mono font-bold text-sm text-slate-900 mt-1">{user?.nik || '-'}</div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5" />
              Unit Kerja
            </span>
            <div className="font-bold text-sm text-slate-900 mt-1">{unitLabel}</div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <Briefcase className="w-3.5 h-3.5" />
              Status &amp; Masa Kerja
            </span>
            <div className="font-bold text-sm text-slate-900 mt-1">
              {user?.status_pegawai || 'TETAP'} • {user?.masa_kerja_tahun || 0} Tahun
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <CreditCard className="w-3.5 h-3.5" />
              Rekening Pencairan (Bank Muamalat)
            </span>
            <div className="font-mono font-bold text-sm text-slate-900 mt-1">
              {user?.no_rekening_muamalat || '-'}
            </div>
          </div>
        </div>

        {/* Editable Contact Form (Email & No HP) */}
        <form onSubmit={handleSaveContact} className="pt-4 border-t border-slate-100 space-y-4">
          {contactMsg && (
            <div
              className={`p-3 rounded-xl text-xs font-medium flex items-start gap-2 border ${
                contactMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {contactMsg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{contactMsg.text}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Alamat Email Aktif (Notifikasi &amp; Login)
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@gmail.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 font-medium focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 transition"
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Notifikasi status pengajuan, persetujuan, dan bukti lunas dikirim ke email ini.
              </p>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Nomor HP / WhatsApp
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={noHp}
                  onChange={(e) => setNoHp(e.target.value)}
                  placeholder="08xxxxxxxxxx"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-slate-200 text-sm text-slate-900 font-medium focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 transition"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSavingContact}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-bold shadow-sm transition flex items-center justify-center gap-2"
            >
              {isSavingContact ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Simpan Perubahan Kontak</span>
            </button>
          </div>
        </form>
      </div>

      {/* Security Setup Modal (PIN & iPhone Face ID) opened directly from Profile */}
      <SecuritySetupModal
        isOpen={setupModalOpen}
        onClose={() => setSetupModalOpen(false)}
        hasPin={hasPin}
        hasFace={hasFace}
        initialTab={setupInitialTab}
        onUpdated={refreshUser}
      />
    </div>
  );
};
