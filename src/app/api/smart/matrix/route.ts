import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    let criteria: any[] = [];
    let evaluations: any[] = [];
    try {
      criteria = await prisma.criterion.findMany({
        orderBy: { order_num: 'asc' },
      });

      evaluations = await prisma.smartEvaluation.findMany({
        where: { is_delete: 0 },
        include: {
          loanApplication: {
            include: { user: true },
          },
        },
        orderBy: { rank: 'asc' },
      });
    } catch (dbErr) {
      const { DEMO_CRITERIA, DEMO_LOANS } = await import('@/lib/demoData');
      criteria = DEMO_CRITERIA;
      evaluations = DEMO_LOANS.map((l) => ({
        ...l.smart_evaluation,
        loanApplication: l,
      }));
    }

    const normalizedEvaluations = evaluations.map((ev: any) => ({
      ...ev,
      loan_application: ev.loanApplication || ev.loan_application || null,
      candidate_name: ev.candidate_name || ev.loanApplication?.user?.name || ev.loan_application?.user?.name || null,
      candidate_nik: ev.candidate_nik || ev.loanApplication?.user?.nik || ev.loan_application?.user?.nik || null,
      candidate_unit: ev.candidate_unit || ev.loanApplication?.user?.unit_kerja || ev.loan_application?.user?.unit_kerja || null,
      candidate_plafon: ev.candidate_plafon ?? ev.loanApplication?.nominal_pengajuan ?? ev.loan_application?.nominal_pengajuan ?? 0,
    }));

    const isHighlyRecommended = (e: any) =>
      e.recommendation ? e.recommendation.includes('Sangat Layak') : e.val_c1 > 25 && e.final_score >= 80.0;
    const isConditional = (e: any) =>
      e.recommendation ? e.recommendation.includes('Penyesuaian') : e.val_c1 > 25 && e.final_score >= 60.0 && e.final_score < 80.0;

    const highlyCount = normalizedEvaluations.filter(isHighlyRecommended).length;
    const conditionalCount = normalizedEvaluations.filter(isConditional).length;
    const notRecommendedCount = normalizedEvaluations.length - highlyCount - conditionalCount;

    return NextResponse.json({
      success: true,
      data: {
        criteria,
        evaluations: normalizedEvaluations,
        summary: {
          total_applicants: normalizedEvaluations.length,
          operational_count: normalizedEvaluations.filter((e: any) => !e.is_manual_simulation).length,
          simulation_count: normalizedEvaluations.filter((e: any) => e.is_manual_simulation).length,
          highly_recommended: highlyCount,
          conditional: conditionalCount,
          not_recommended: notRecommendedCount,
        },
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}

