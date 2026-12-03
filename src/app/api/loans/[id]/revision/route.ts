import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';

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

    // Notify member
    await prisma.notification.create({
      data: {
        user_id: loan.user_id,
        title: 'Revisi Dokumen Diperlukan',
        message: `Catatan verifikator: "${notes || 'Mohon lengkapi berkas persyaratan'}"`,
        type: 'warning',
        link: `/loans/${loan.id}`,
      },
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
