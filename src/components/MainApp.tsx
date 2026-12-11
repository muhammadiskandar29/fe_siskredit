'use client';

import React, { useState } from 'react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { LoginPage } from '../pages-views/LoginPage';
import { Navbar } from './Navbar';
import { BrandLogo } from './BrandLogo';
import { MemberDashboard } from '../pages-views/MemberDashboard';
import { AdminDashboard } from '../pages-views/AdminDashboard';
import { ChairmanDashboard } from '../pages-views/ChairmanDashboard';
import { MasterCriteriaPage } from '../pages-views/MasterCriteriaPage';
import { SmartLabPage } from '../pages-views/SmartLabPage';
import { ProfilePage } from '../pages-views/ProfilePage';
import { Cpu, SlidersHorizontal, ShieldCheck } from 'lucide-react';

const MainLayout: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [currentFrame, setCurrentFrame] = useState<'operasional' | 'lab_riset'>('operasional');

  React.useEffect(() => {
    if (user) {
      if (user.role === 'anggota') {
        setActiveTab('member_portal');
        setCurrentFrame('operasional');
      } else if (user.role === 'petugas_simpin' && (activeTab === 'dashboard' || activeTab === 'member_portal' || activeTab === 'chairman_approval')) {
        setActiveTab('admin_engine');
      } else if (user.role === 'ketua_koperasi') {
        setActiveTab('chairman_approval');
      }
    }
  }, [user]);

  if (isLoading) {
    return (
      <div className="min-h-[100dvh] bg-slate-950 flex items-center justify-center text-white p-4">
        <div className="text-center space-y-3">
          <BrandLogo size={56} className="mx-auto drop-shadow-lg" />
          <p className="text-xs font-semibold text-emerald-300">Memuat Portal Koperasi Al-Azhar BSD...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <LoginPage />;
  }

  const isStaff = user.role === 'petugas_simpin' || user.role === 'ketua_koperasi';

  const getHomeTab = () => {
    if (user.role === 'petugas_simpin') return 'admin_engine';
    if (user.role === 'ketua_koperasi') return 'chairman_approval';
    return 'member_portal';
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex flex-col">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        currentFrame={currentFrame}
        setCurrentFrame={setCurrentFrame}
      />

      {currentFrame === 'lab_riset' && isStaff ? (
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          <SmartLabPage onBackToOperational={() => setCurrentFrame('operasional')} />
        </main>
      ) : (
        <>
          {/* Secondary Sub-Navbar ONLY for Petugas Simpin (hidden when viewing Profile) */}
          {user.role === 'petugas_simpin' && activeTab !== 'profile' && (
            <div className="bg-white border-b border-slate-200/80 hidden md:block">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-2 py-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab('admin_engine')}
                  className={`px-4 py-2 rounded-xl flex items-center gap-2 transition font-semibold ${
                    activeTab !== 'criteria_master'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Cpu className="w-4 h-4" />
                  <span>Verifikasi &amp; Scoring SPK</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('criteria_master')}
                  className={`px-4 py-2 rounded-xl flex items-center gap-2 transition font-semibold ${
                    activeTab === 'criteria_master'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Master Kriteria &amp; Bobot</span>
                </button>
              </div>
            </div>
          )}

          {/* Main Content Area */}
          <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 lg:py-8">
            {activeTab === 'profile' ? (
              <ProfilePage onBack={() => setActiveTab(getHomeTab())} />
            ) : activeTab === 'criteria_master' && user.role === 'petugas_simpin' ? (
              <MasterCriteriaPage />
            ) : user.role === 'petugas_simpin' ? (
              <AdminDashboard />
            ) : user.role === 'ketua_koperasi' ? (
              <ChairmanDashboard />
            ) : (
              <MemberDashboard onOpenProfile={() => setActiveTab('profile')} />
            )}
          </main>
        </>
      )}

      {/* Clean Institutional Footer */}
      <footer className="bg-white border-t border-slate-200 py-5 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-center sm:text-left">
          <p>
            &copy; 2026 <strong>Koperasi Konsumen Karyawan Perguruan Al-Azhar BSD</strong>
          </p>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 bg-slate-50 px-3 py-1 rounded-full border border-slate-200">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Verifikasi Wajah, PIN Keamanan &amp; e-SK Resmi</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default function MainApp() {
  return (
    <AuthProvider>
      <MainLayout />
    </AuthProvider>
  );
}
