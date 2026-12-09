import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { formatRupiah, sendKopkarEmail } from '@/lib/mailer';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user || user.role !== 'petugas_simpin') {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }

    const { id } = await params;
    const loanId = parseInt(id);

    const loan = await prisma.loanApplication.update({
      where: { id: loanId },
      data: { status: 'forwarded_to_chairman' },
      include: {
        user: true,
        documents: true,
        evaluation: true,
        approvalLogs: { include: { approver: true } },
      },
    });

    // Notify Ketua Koperasi (in-app + email) & inform member
    const ketuaUsers = await prisma.user.findMany({
      where: { role: 'ketua_koperasi' },
    });
    for (const k of ketuaUsers) {
      await prisma.notification.create({
        data: {
          user_id: k.id,
          title: 'Pengajuan Siap Approval',
          message: `Permohonan pinjaman ${loan.nomor_pengajuan} atas nama ${loan.user.name} telah selesai dinilai dan siap diotorisasi.`,
          type: 'loan',
          link: `/approvals/${loan.id}`,
        },
      });
    }

    await Promise.allSettled([
      ketuaUsers.length > 0
        ? sendKopkarEmail({
            to: ketuaUsers.map((k) => k.email),
            subject: `[Siap Persetujuan] Pengajuan ${loan.nomor_pengajuan} — ${loan.user.name}`,
            badgeText: 'Menunggu Otorisasi Ketua',
            badgeTone: 'sky',
            heading: 'Pengajuan Pinjaman Siap Diotorisasi',
            bodyText: `Permohonan pinjaman atas nama ${loan.user.name} telah selesai diverifikasi oleh Petugas Simpan Pinjam dan diteruskan untuk keputusan akhir Ketua Koperasi.`,
            details: [
              { label: 'Nomor Pengajuan', value: loan.nomor_pengajuan },
              { label: 'Nama Anggota', value: loan.user.name },
              { label: 'Nominal & Tenor', value: `${formatRupiah(loan.nominal_pengajuan)} (${loan.tenor_bulan} Bln)` },
              {
                label: 'Rekomendasi Evaluasi',
                value: loan.evaluation?.recommendation || 'Selesai Dievaluasi',
              },
            ],
            ctaLabel: 'Tinjau & Beri Keputusan',
          })
        : Promise.resolve(),
      sendKopkarEmail({
        to: loan.user.email,
        subject: `[Update Status] Pengajuan ${loan.nomor_pengajuan} Diteruskan ke Ketua`,
        badgeText: 'Dalam Evaluasi Pimpinan',
        badgeTone: 'sky',
        heading: 'Berkas Anda Terverifikasi & Diteruskan ke Ketua',
        greetingName: loan.user.name,
        bodyText:
          'Berkas permohonan pinjaman Anda telah selesai diverifikasi oleh Petugas Simpan Pinjam dan kini sedang menunggu persetujuan Ketua Koperasi.',
        details: [
          { label: 'Nomor Pengajuan', value: loan.nomor_pengajuan },
          { label: 'Nominal & Tenor', value: `${formatRupiah(loan.nominal_pengajuan)} (${loan.tenor_bulan} Bln)` },
          { label: 'Status', value: 'Menunggu Keputusan Ketua Koperasi' },
        ],
        ctaLabel: 'Pantau Status di Portal',
      }),
    ]);

    const formattedLoan = {
      ...loan,
      application_number: loan.nomor_pengajuan,
      keperluan_pinjaman: loan.tujuan_pinjaman,
      verification_notes: loan.catat_verifikasi,
      approval_notes: loan.catat_approval,
      smart_evaluation: loan.evaluation,
      logs: loan.approvalLogs,
    };

    return NextResponse.json({
      success: true,
      message: 'Permohonan pinjaman berhasil diteruskan ke Ketua Koperasi',
      data: formattedLoan,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
