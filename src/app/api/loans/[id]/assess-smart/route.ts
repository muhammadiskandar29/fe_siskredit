import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { SmartEngineService } from '@/lib/smartEngine';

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
    const { val_c1, val_c2, val_c3, val_c4 } = body;

    const loan = await prisma.loanApplication.findUnique({
      where: { id: loanId },
      include: { evaluation: true },
    });

    if (!loan) {
      return NextResponse.json({ success: false, message: 'Pinjaman tidak ditemukan' }, { status: 404 });
    }

    // Preserve existing alternative_code (e.g. A1-A5) when re-evaluating an existing loan
    let altCode = loan.evaluation?.alternative_code;
    if (!altCode) {
      const count = await prisma.smartEvaluation.count({ where: { is_delete: 0 } });
      altCode = `A${count + 1}`;
    }

    await SmartEngineService.calculateWithAssessedValues(
      loanId,
      loan.nominal_pengajuan,
      parseFloat(val_c1 ?? 75),
      parseFloat(val_c2 ?? 75),
      parseFloat(val_c3 ?? 75),
      parseFloat(val_c4 ?? 75),
      altCode
    );

    // Update status to smart_calculated (or keep approved/disbursed if already approved)
    const nextStatus = ['approved', 'disbursed'].includes(loan.status) ? loan.status : 'smart_calculated';
    const updatedLoan = await prisma.loanApplication.update({
      where: { id: loanId },
      data: {
        status: nextStatus,
        catat_verifikasi: body.verification_notes || loan.catat_verifikasi,
      },
      include: {
        user: true,
        documents: true,
        evaluation: true,
        approvalLogs: {
          include: { approver: true },
        },
      },
    });

    const formattedLoan = {
      ...updatedLoan,
      application_number: updatedLoan.nomor_pengajuan,
      keperluan_pinjaman: updatedLoan.tujuan_pinjaman,
      verification_notes: updatedLoan.catat_verifikasi,
      approval_notes: updatedLoan.catat_approval,
      smart_evaluation: updatedLoan.evaluation,
      logs: updatedLoan.approvalLogs,
    };

    return NextResponse.json({
      success: true,
      message: 'Penilaian SMART berhasil dihitung',
      data: formattedLoan,
    });
  } catch (error: any) {
    console.error('Error assessing smart:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
