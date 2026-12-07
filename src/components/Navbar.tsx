'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { NotificationDropdown } from './NotificationDropdown';
import { SecuritySetupModal } from './SecuritySetupModal';
import {
  ShieldCheck,
  LogOut,
  Building2,
  FlaskConical,
  Menu,
  X,
  ChevronDown,
  KeyRound,
  ScanFace,
  SlidersHorizontal,
  Cpu,
} from 'lucide-react';
import { UserRole } from '../types';

interface Props {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  currentFrame: 'operasional' | 'lab_riset';
  setCurrentFrame: (frame: 'operasional' | 'lab_riset') => void;
}

export const Navbar: React.FC<Props> = ({ activeTab, setActiveTab, currentFrame, setCurrentFrame }) => {
  const { user, logout, refreshUser } = useAuth();
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const getRoleLabel = (role?: UserRole) => {
    switch (role) {
      case 'anggota':
        return 'Anggota Koperasi';
      case 'petugas_simpin':
        return 'Petugas Simpan Pinjam';
      case 'ketua_koperasi':
        return 'Ketua Koperasi';
      default:
        return 'Pengguna';
    }
  };

  const isStaff = user?.role === 'petugas_simpin' || user?.role === 'ketua_koperasi';
  const is2faFullyActive = Boolean(user?.has_pin && user?.has_face);
  const is2faPartial = Boolean(user?.has_pin || user?.has_face);

  const initials = user?.name
    ? user.name
        .split(' ')
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase()
    : 'U';

  return (
    <>
      <header className="bg-slate-950/95 border-b border-slate-800 sticky top-0 z-30 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-3">
            {/* Left: Brand Identity */}
            <button
              type="button"
              onClick={() => {
                setCurrentFrame('operasional');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 sm:gap-3 text-left shrink-0 min-w-0"
            >
              <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center text-white font-black text-xs sm:text-sm shadow-md ring-1 ring-white/15 shrink-0">
                KA
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-white tracking-tight text-sm sm:text-base truncate">
                    KOPKAR <span className="text-emerald-400">AL-AZHAR BSD</span>
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 font-medium hidden sm:block leading-none mt-0.5">
                  Layanan Simpan Pinjam &amp; SPK Kredit
                </p>
              </div>
            </button>

            {/* Center: Staff Mode Switcher (Desktop Only) */}
            {isStaff && (
              <nav className="hidden md:flex items-center bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
                <button
                  type="button"
                  onClick={() => setCurrentFrame('operasional')}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${
                    currentFrame === 'operasional'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Operasional</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentFrame('lab_riset')}
                  className={`px-3.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition ${
                    currentFrame === 'lab_riset'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  <span>Analisis SMART</span>
                </button>
              </nav>
            )}

            {/* Right: Notifications + Clean Profile Dropdown (Desktop) + Hamburger (Mobile) */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <NotificationDropdown
                onNavigate={(targetUrl) => {
                  setCurrentFrame('operasional');
                  if (targetUrl?.includes('criteria')) {
                    setActiveTab('criteria_master');
                  } else {
                    setActiveTab('dashboard');
                  }
                  window.dispatchEvent(new CustomEvent('NOTIF_NAVIGATE', { detail: { targetUrl } }));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />

              {/* Desktop Profile & Security Dropdown */}
              <div ref={profileRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((v) => !v)}
                  className="flex items-center gap-2.5 pl-2 pr-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 transition"
                >
                  <div className="relative w-8 h-8 rounded-full bg-emerald-950 border border-emerald-700/80 text-emerald-300 flex items-center justify-center font-bold text-xs shrink-0">
                    {initials}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${
                        is2faFullyActive ? 'bg-emerald-400' : is2faPartial ? 'bg-sky-400' : 'bg-amber-400'
                      }`}
                    />
                  </div>
                  <div className="text-left max-w-[150px]">
                    <div className="font-semibold text-xs text-white leading-tight truncate">
                      {user?.name}
                    </div>
                    <div className="text-[10px] font-medium text-emerald-400 truncate">
                      {getRoleLabel(user?.role)}
                    </div>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden z-40">
                    <div className="p-4 bg-slate-50 border-b border-slate-100">
                      <div className="font-bold text-xs text-slate-900 truncate">{user?.name}</div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">{user?.email}</div>
                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                          NIK: {user?.nik || '-'}
                        </span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          {getRoleLabel(user?.role)}
                        </span>
                      </div>
                    </div>

                    <div className="p-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          setShowSecurityModal(true);
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-slate-50 text-left flex items-center justify-between transition"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
                            <ShieldCheck className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="text-xs font-bold text-slate-900">Keamanan Akun (2FA)</div>
                            <div className="text-[10px] text-slate-500">PIN 6-Digit &amp; Biometrik Wajah</div>
                          </div>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            is2faPartial ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {is2faFullyActive ? 'Lengkap' : is2faPartial ? 'Aktif' : 'Atur'}
                        </span>
                      </button>

                      <div className="border-t border-slate-100 my-1" />

                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          logout();
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-2.5 transition"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Keluar dari Akun</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile Hamburger Button */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden relative p-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-200 hover:text-white transition"
                aria-label="Menu navigasi"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                {!is2faPartial && !mobileMenuOpen && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Slide-Down Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-slate-900 border-t border-slate-800 px-4 py-4 space-y-4">
            {/* Mobile User Card */}
            <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-950/70 border border-slate-800">
              <div className="w-10 h-10 rounded-full bg-emerald-950 border border-emerald-700 text-emerald-300 flex items-center justify-center font-bold text-sm shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm text-white truncate">{user?.name}</div>
                <div className="text-[11px] text-emerald-400 font-medium truncate">
                  {getRoleLabel(user?.role)} • NIK {user?.nik || '-'}
                </div>
              </div>
            </div>

            {/* Staff Mobile Navigation */}
            {isStaff && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCurrentFrame('operasional');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                    currentFrame === 'operasional'
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  <Building2 className="w-4 h-4" />
                  <span>Operasional</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentFrame('lab_riset');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition ${
                    currentFrame === 'lab_riset'
                      ? 'bg-emerald-600 border-emerald-500 text-white'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  <FlaskConical className="w-4 h-4" />
                  <span>Analisis SMART</span>
                </button>
              </div>
            )}

            {/* Petugas Sub-Tabs on Mobile */}
            {user?.role === 'petugas_simpin' && currentFrame === 'operasional' && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('admin_engine');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                    activeTab !== 'criteria_master'
                      ? 'bg-slate-800 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>Verifikasi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('criteria_master');
                    setMobileMenuOpen(false);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border ${
                    activeTab === 'criteria_master'
                      ? 'bg-slate-800 border-emerald-500/60 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Master Kriteria</span>
                </button>
              </div>
            )}

            {/* Mobile Security 2FA Card */}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setShowSecurityModal(true);
              }}
              className="w-full p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck className={`w-5 h-5 ${is2faPartial ? 'text-emerald-400' : 'text-amber-400'}`} />
                <div>
                  <div className="text-xs font-bold text-white">Keamanan Akun (PIN &amp; Wajah)</div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center gap-1">
                      <KeyRound className="w-3 h-3" />
                      {user?.has_pin ? 'PIN Aktif' : 'PIN Belum'}
                    </span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1">
                      <ScanFace className="w-3 h-3" />
                      {user?.has_face ? 'Wajah Aktif' : 'Wajah Belum'}
                    </span>
                  </div>
                </div>
              </div>
              <span
                className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${
                  is2faPartial ? 'bg-emerald-950 text-emerald-300 border border-emerald-700' : 'bg-amber-950 text-amber-300 border border-amber-700'
                }`}
              >
                {is2faPartial ? 'Kelola' : 'Aktifkan'}
              </span>
            </button>

            {/* Mobile Logout */}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                logout();
              }}
              className="w-full py-2.5 rounded-xl bg-rose-600/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar dari Akun</span>
            </button>
          </div>
        )}
      </header>

      <SecuritySetupModal
        isOpen={showSecurityModal}
        onClose={() => setShowSecurityModal(false)}
        hasPin={Boolean(user?.has_pin)}
        hasFace={Boolean(user?.has_face)}
        onUpdated={refreshUser}
      />
    </>
  );
};
