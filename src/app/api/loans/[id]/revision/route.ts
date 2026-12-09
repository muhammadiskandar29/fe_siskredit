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
    const body = await req.json();
    const { notes, nominal_pengajuan, tenor_bulan, keperluan } = body;

    const updateData: any = {
      status: 'revision_required',
      catat_verifikasi: notes,
    };
    if (nominal_pengajuan) updateData.nominal_pengajuan = parseFloat(nominal_pengajuan);
    if (tenor_bulan) updateData.tenor_bulan = parseInt(tenor_bulan);
    if (keperluan) updateData.tujuan_pinjaman = keperluan;

    const loan = await prisma.loanApplication.update({
      where: { id: loanId },
      data: updateData,
      include: {
        user: true,
        documents: true,
        evaluation: true,
        approvalLogs: { include: { approver: true } },
      },
    });

    // Notify member (in-app + email)
    await prisma.notification.create({
      data: {
        user_id: loan.user_id,
        title: 'Revisi Dokumen Diperlukan',
        message: `Catatan verifikator: "${notes || 'Mohon lengkapi berkas persyaratan'}"`,
        type: 'warning',
        link: `/loans/${loan.id}`,
      },
    });

    await sendKopkarEmail({
      to: loan.user.email,
      subject: `[Perlu Revisi] Pengajuan Pinjaman ${loan.nomor_pengajuan}`,
      badgeText: 'Perlu Revisi Berkas',
      badgeTone: 'amber',
      heading: 'Permohonan Pinjaman Memerlukan Perbaikan',
      greetingName: loan.user.name,
      bodyText:
        'Petugas Simpan Pinjam telah memeriksa pengajuan Anda dan memerlukan perbaikan atau kelengkapan berkas sebelum dapat diproses lebih lanjut.',
      details: [
        { label: 'Nomor Pengajuan', value: loan.nomor_pengajuan },
        { label: 'Nominal Pengajuan', value: formatRupiah(loan.nominal_pengajuan) },
        { label: 'Tenor', value: `${loan.tenor_bulan} Bulan` },
      ],
      noteBox: {
        title: 'Catatan Petugas Verifikasi',
        text: notes || 'Mohon lengkapi berkas persyaratan yang diminta pada portal.',
        tone: 'amber',
      },
      ctaLabel: 'Perbarui Pengajuan Sekarang',
    });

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
      message: 'Permintaan revisi berhasil dikirim ke anggota pemohon',
      data: formattedLoan,
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
