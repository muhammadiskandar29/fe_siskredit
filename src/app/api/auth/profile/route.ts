import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { formatSafeUser } from '@/lib/security';

export async function PATCH(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const body = await req.json();
    const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const rawPhone = typeof body?.no_hp === 'string' ? body.no_hp.trim() : '';

    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return NextResponse.json(
        { success: false, message: 'Format alamat email tidak valid.' },
        { status: 422 }
      );
    }

    // Check email uniqueness if changed
    if (rawEmail.toLowerCase() !== (user.email || '').toLowerCase()) {
      const existing = await prisma.user.findFirst({
        where: {
          email: { equals: rawEmail, mode: 'insensitive' },
          id: { not: user.id },
        },
      });
      if (existing) {
        return NextResponse.json(
          { success: false, message: 'Alamat email tersebut sudah digunakan oleh akun lain.' },
          { status: 409 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        email: rawEmail,
        no_hp: rawPhone || null,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Data kontak profil berhasil diperbarui.',
      data: {
        user: formatSafeUser(updated),
      },
    });
  } catch (error: any) {
    console.error('Update profile error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Gagal memperbarui data pribadi.' },
      { status: 500 }
    );
  }
}
