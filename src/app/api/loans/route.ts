import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { verifySecurityToken } from '@/lib/security';
import { formatRupiah, sendKopkarEmail } from '@/lib/mailer';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');

    const where: any = {};
    if (user.role === 'anggota') {
      where.user_id = user.id;
    }
    if (status) {
      where.status = status;
    }

    let formatted: any[] = [];
    try {
      const loans = await prisma.loanApplication.findMany({
        where,
        include: {
          user: true,
          documents: true,
          evaluation: true,
          approvalLogs: {
            include: { approver: true },
          },
        },
        orderBy: { id: 'asc' },
      });

      // Format fields for frontend compatibility
      formatted = loans.map((loan) => ({
        ...loan,
        application_number: loan.nomor_pengajuan,
        keperluan_pinjaman: loan.tujuan_pinjaman,
        verification_notes: loan.catat_verifikasi,
        approval_notes: loan.catat_approval,
        smart_evaluation: loan.evaluation,
        logs: loan.approvalLogs,
      }));
    } catch (dbErr) {
      const { DEMO_LOANS } = await import('@/lib/demoData');
      if (user.role === 'anggota') {
        formatted = DEMO_LOANS.filter((l) => l.user_id === user.id);
      } else {
        formatted = DEMO_LOANS;
      }
    }

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching loans:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}


export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const body = await req.json();
    const {
      nominal_pengajuan,
      tenor_bulan,
      keperluan_pinjaman,
      no_rekening_muamalat,
      nama_rekening,
      sisa_thp_persen,
      simpanan_wajib,
      documents,
      security_token,
    } = body;

    // Enforce server-side 2FA (PIN or Biometric Face) if enrolled on member account
    const authUser: any = user;
    if (authUser.pin_hash || authUser.face_descriptor) {
      const verified2fa = verifySecurityToken(security_token, user.id);
      if (!verified2fa) {
        return NextResponse.json(
          { success: false, message: 'Verifikasi keamanan (PIN 6-Digit atau Biometrik Wajah) diperlukan sebelum mengajukan pinjaman.' },
          { status: 403 }
        );
      }
    }

    const count = await prisma.loanApplication.count();
    const now = new Date();
    const yearMonth = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const appNumber = `PINJ-${yearMonth}-${String(count + 1).padStart(3, '0')}`;
    const verificationToken = `TOKEN-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;

    const loan = await prisma.loanApplication.create({
      data: {
        user_id: user.id,
        nomor_pengajuan: appNumber,
        nominal_pengajuan: parseFloat(nominal_pengajuan),
        tenor_bulan: parseInt(tenor_bulan),
        tujuan_pinjaman: keperluan_pinjaman || 'Kebutuhan Pribadi / Multiguna',
        sisa_thp_persen: parseFloat(sisa_thp_persen || '50'),
        simpanan_wajib: parseFloat(simpanan_wajib || '2500000'),
        status_pegawai: user.status_pegawai || 'TETAP',
        masa_kerja_tahun: user.masa_kerja_tahun || 5,
        riwayat_pinjaman: 'Lancar / Anggota Baru',
        status: 'pending',
        verification_token: verificationToken,
      },
    });

    // Save attached documents (including live selfie_kyc if captured)
    if (documents && Array.isArray(documents)) {
      for (const doc of documents) {
        if (doc && doc.base64) {
          await prisma.loanDocument.create({
            data: {
              loan_application_id: loan.id,
              document_type: doc.type || 'dokumen_pendukung',
              file_path: doc.base64,
              original_filename: doc.file_name || doc.name || 'document.pdf',
            },
          });
        }
      }
    }

    // Create notification & send email for Petugas Simpin + confirmation email for Member
    const petugasUsers = await prisma.user.findMany({
      where: { role: 'petugas_simpin' },
    });
    for (const p of petugasUsers) {
      await prisma.notification.create({
        data: {
          user_id: p.id,
          title: 'Pengajuan Pinjaman Baru',
          message: `Anggota ${user.name} mengajukan pinjaman sebesar Rp ${Number(nominal_pengajuan).toLocaleString('id-ID')}`,
          type: 'loan',
          link: `/loans/${loan.id}`,
        },
      });
    }

    await Promise.allSettled([
      sendKopkarEmail({
        to: user.email,
        subject: `[KOPKAR Al-Azhar BSD] Pengajuan Pinjaman ${appNumber} Diterima`,
        badgeText: 'Pengajuan Diterima',
        badgeTone: 'sky',
        heading: 'Permohonan Pinjaman Anda Telah Masuk',
        greetingName: user.name,
        bodyText:
          'Permohonan pinjaman Anda telah kami terima dan saat ini sedang dalam antrean verifikasi berkas oleh Petugas Simpan Pinjam.',
        details: [
          { label: 'Nomor Pengajuan', value: appNumber },
          { label: 'Nominal Diajukan', value: formatRupiah(nominal_pengajuan) },
          { label: 'Tenor Cicilan', value: `${tenor_bulan} Bulan` },
          { label: 'Keperluan', value: keperluan_pinjaman || 'Kebutuhan Pribadi / Multiguna' },
          { label: 'Status Saat Ini', value: 'Menunggu Verifikasi Petugas' },
        ],
        ctaLabel: 'Pantau Status Pengajuan',
      }),
      petugasUsers.length > 0
        ? sendKopkarEmail({
            to: petugasUsers.map((p) => p.email),
            subject: `[Antrean Verifikasi] Pengajuan Baru ${appNumber} — ${user.name}`,
            badgeText: 'Pengajuan Baru',
            badgeTone: 'amber',
            heading: 'Permohonan Pinjaman Baru Menunggu Verifikasi',
            bodyText: `Anggota ${user.name} telah mengajukan permohonan pinjaman baru. Silakan tinjau kelengkapan berkas dan lakukan evaluasi kelayakan melalui portal.`,
            details: [
              { label: 'Nomor Pengajuan', value: appNumber },
              { label: 'Nama Pemohon', value: user.name },
              { label: 'Unit Kerja', value: user.unit_kerja || '-' },
              { label: 'Nominal & Tenor', value: `${formatRupiah(nominal_pengajuan)} (${tenor_bulan} Bln)` },
            ],
            ctaLabel: 'Buka Antrean Verifikasi',
          })
        : Promise.resolve(),
    ]);

    return NextResponse.json({
      success: true,
      message: 'Permohonan pinjaman berhasil diajukan',
      data: loan,
    });
  } catch (error: any) {
    console.error('Error creating loan:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
