import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { verifySecurityToken } from '@/lib/security';
import { formatRupiah, sendKopkarEmail } from '@/lib/mailer';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user: any = await getAuthenticatedUser(req);
    if (!user || user.role !== 'ketua_koperasi') {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const loanId = parseInt(id);
    const body = await req.json();
    const { decision, approved_nominal, approved_tenor, approval_notes, metode_pembayaran, security_token } = body;

    // Enforce server-side 2FA (PIN or Biometric Face) for Ketua Koperasi authorization
    let verifiedTag = '';
    if (user.pin_hash || user.face_descriptor) {
      const verified2fa = verifySecurityToken(security_token, user.id);
      if (!verified2fa) {
        return NextResponse.json(
          { success: false, message: 'Otorisasi Ketua wajib dikonfirmasi dengan PIN 6-Digit atau Biometrik Wajah.' },
          { status: 403 }
        );
      }
      verifiedTag = verified2fa.method === 'face'
        ? ' [Otorisasi 2FA: Biometrik Wajah]'
        : ' [Otorisasi 2FA: PIN 6-Digit]';
    }

    const loan = await prisma.loanApplication.findUnique({
      where: { id: loanId },
      include: { user: true },
    });

    if (!loan) {
      return NextResponse.json({ success: false, message: 'Data tidak ditemukan' }, { status: 404 });
    }

    const isApproved = decision === 'approved';
    const now = new Date();
    const token = `KOPKAR-${Math.random().toString(36).substring(2, 12).toUpperCase()}-${String(loanId).padStart(4, '0')}`;

    const updated = await prisma.loanApplication.update({
      where: { id: loanId },
      data: {
        status: isApproved ? 'approved' : 'rejected',
        metode_pembayaran: isApproved ? (metode_pembayaran || 'potong_gaji') : loan.metode_pembayaran,
        nominal_pengajuan: (isApproved && approved_nominal) ? parseFloat(approved_nominal) : loan.nominal_pengajuan,
        tenor_bulan: (isApproved && approved_tenor) ? parseInt(approved_tenor) : loan.tenor_bulan,
        catat_approval: approval_notes || (isApproved ? 'Disetujui Ketua Koperasi' : 'Ditolak Ketua Koperasi'),
        verification_token: isApproved ? token : loan.verification_token,
        approved_at: isApproved ? now : null,
      },
    });

    // Create Approval Log with 2FA verification audit trail
    await prisma.approvalLog.create({
      data: {
        loan_application_id: loanId,
        approver_id: user.id,
        action: isApproved ? 'approve' : 'reject',
        notes: `${approval_notes || (isApproved ? 'Disetujui Ketua Koperasi' : 'Ditolak Ketua Koperasi')}${verifiedTag}`,
      },
    });

    // Notify applicant (in-app + email)
    await prisma.notification.create({
      data: {
        user_id: loan.user_id,
        title: isApproved ? 'Permohonan Pinjaman Disetujui' : 'Permohonan Pinjaman Ditolak',
        message: isApproved
          ? `Selamat! Permohonan pinjaman ${loan.nomor_pengajuan} telah disetujui resmi oleh Ketua Koperasi.`
          : `Mohon maaf, permohonan pinjaman ${loan.nomor_pengajuan} belum dapat disetujui.`,
        type: isApproved ? 'success' : 'danger',
        link: `/loans/${loan.id}`,
      },
    });

    const paymentSchemeLabel =
      (updated.metode_pembayaran || 'potong_gaji') === 'potong_gaji'
        ? 'Potong Gaji Bulanan (Payroll Yayasan Tgl 25)'
        : 'Pembayaran Mandiri (QRIS Dinamis / Transfer Bank Muamalat)';

    await sendKopkarEmail({
      to: loan.user.email,
      subject: isApproved
        ? `[Disetujui] Permohonan Pinjaman ${loan.nomor_pengajuan} — KOPKAR Al-Azhar BSD`
        : `[Informasi Keputusan] Permohonan Pinjaman ${loan.nomor_pengajuan}`,
      badgeText: isApproved ? 'Pinjaman Disetujui' : 'Belum Disetujui',
      badgeTone: isApproved ? 'emerald' : 'rose',
      heading: isApproved
        ? 'Selamat! Permohonan Pinjaman Anda Disetujui'
        : 'Informasi Keputusan Permohonan Pinjaman',
      greetingName: loan.user.name,
      bodyText: isApproved
        ? 'Permohonan pinjaman Anda telah disetujui secara resmi oleh Ketua Koperasi. Surat Keputusan elektronik (e-SK) sudah tersedia dan dapat diunduh melalui portal anggota.'
        : 'Mohon maaf, setelah melalui evaluasi kelayakan, permohonan pinjaman Anda saat ini belum dapat kami setujui.',
      details: [
        { label: 'Nomor Pengajuan', value: loan.nomor_pengajuan },
        { label: 'Nominal Disetujui', value: formatRupiah(updated.nominal_pengajuan) },
        { label: 'Tenor Cicilan', value: `${updated.tenor_bulan} Bulan` },
        ...(isApproved ? [{ label: 'Skema Pelunasan', value: paymentSchemeLabel }] : []),
      ],
      noteBox: {
        title: 'Catatan Ketua Koperasi',
        text: updated.catat_approval || (isApproved ? 'Disetujui Ketua Koperasi' : 'Belum memenuhi kriteria kelayakan saat ini.'),
        tone: isApproved ? 'emerald' : 'rose',
      },
      ctaLabel: isApproved ? 'Lihat & Unduh e-SK Resmi' : 'Lihat Detail di Portal',
    });

    return NextResponse.json({
      success: true,
      message: isApproved
        ? 'Permohonan berhasil disetujui secara digital'
        : 'Permohonan berhasil ditolak',
      data: updated,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
