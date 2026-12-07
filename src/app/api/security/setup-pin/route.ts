import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { comparePassword, getAuthenticatedUser, hashPassword } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const user: any = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const { pin, current_pin } = await req.json();
    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) {
      return NextResponse.json(
        { success: false, message: 'PIN harus berupa tepat 6 digit angka (0–9).' },
        { status: 422 }
      );
    }

    // Disallow trivial PINs like 000000, 111111, 123456
    if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') {
      return NextResponse.json(
        { success: false, message: 'PIN terlalu mudah ditebak (hindari angka berulang atau 123456).' },
        { status: 422 }
      );
    }

    // If PIN already exists, require current_pin verification before changing
    if (user.pin_hash) {
      if (!current_pin || typeof current_pin !== 'string') {
        return NextResponse.json(
          { success: false, message: 'Masukkan PIN lama terlebih dahulu untuk mengubah PIN.' },
          { status: 422 }
        );
      }
      const match = await comparePassword(current_pin, user.pin_hash);
      if (!match) {
        return NextResponse.json(
          { success: false, message: 'PIN lama tidak sesuai.' },
          { status: 401 }
        );
      }
    }

    const pinHash = await hashPassword(pin);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        pin_hash: pinHash,
        pin_attempts: 0,
        pin_locked_until: null,
      },
    });

    return NextResponse.json({
      success: true,
      message: user.pin_hash
        ? 'PIN Keamanan 6-Digit berhasil diperbarui.'
        : 'PIN Keamanan 6-Digit berhasil diaktifkan.',
      data: { has_pin: true },
    });
  } catch (error: any) {
    console.error('Setup PIN error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
