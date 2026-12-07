import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { comparePassword, getAuthenticatedUser, signToken } from '@/lib/auth';
import {
  MAX_PIN_ATTEMPTS,
  PIN_LOCK_MINUTES,
  formatSafeUser,
  getPermissionsForRole,
  signSecurityToken,
  verifyPreAuthToken,
} from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const { pin, purpose, pre_auth_token } = await req.json();

    if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) {
      return NextResponse.json(
        { success: false, message: 'Masukkan 6 digit PIN angka yang valid.' },
        { status: 422 }
      );
    }

    // Resolve user from either pre_auth_token (2-step login) or active session
    let user: any = null;
    const isPreAuth = Boolean(pre_auth_token);

    if (pre_auth_token) {
      const prePayload = verifyPreAuthToken(pre_auth_token);
      if (!prePayload) {
        return NextResponse.json(
          { success: false, message: 'Sesi verifikasi login telah kedaluwarsa. Silakan login ulang.' },
          { status: 401 }
        );
      }
      user = await prisma.user.findUnique({ where: { id: prePayload.userId } });
    } else {
      user = await getAuthenticatedUser(req);
    }

    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    if (!user.pin_hash) {
      return NextResponse.json(
        { success: false, message: 'PIN Keamanan belum diaktifkan pada akun ini.' },
        { status: 400 }
      );
    }

    // Check brute-force lockout
    const now = new Date();
    if (user.pin_locked_until && new Date(user.pin_locked_until) > now) {
      const minsLeft = Math.ceil((new Date(user.pin_locked_until).getTime() - now.getTime()) / 60000);
      return NextResponse.json(
        {
          success: false,
          message: `Terlalu banyak percobaan PIN salah. Akun terkunci selama ${minsLeft} menit.`,
          locked_until: user.pin_locked_until,
        },
        { status: 429 }
      );
    }

    const valid = await comparePassword(pin, user.pin_hash);
    if (!valid) {
      const nextAttempts = (user.pin_attempts || 0) + 1;
      const shouldLock = nextAttempts >= MAX_PIN_ATTEMPTS;
      const lockUntil = shouldLock ? new Date(now.getTime() + PIN_LOCK_MINUTES * 60000) : null;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          pin_attempts: shouldLock ? 0 : nextAttempts,
          pin_locked_until: lockUntil,
        },
      });

      const remaining = Math.max(0, MAX_PIN_ATTEMPTS - nextAttempts);
      return NextResponse.json(
        {
          success: false,
          message: shouldLock
            ? `PIN salah ${MAX_PIN_ATTEMPTS}x. Verifikasi PIN dikunci selama ${PIN_LOCK_MINUTES} menit demi keamanan.`
            : `PIN tidak sesuai. Sisa percobaan: ${remaining}x.`,
          remaining_attempts: remaining,
        },
        { status: 401 }
      );
    }

    // Reset failed attempts on success
    if (user.pin_attempts > 0 || user.pin_locked_until) {
      await prisma.user.update({
        where: { id: user.id },
        data: { pin_attempts: 0, pin_locked_until: null },
      });
    }

    const securityToken = signSecurityToken(user.id, 'pin', purpose || 'transaction');

    // If verifying during 2-step login, issue full session JWT
    if (isPreAuth) {
      const token = signToken({ userId: user.id, email: user.email, role: user.role });
      return NextResponse.json({
        success: true,
        message: 'Verifikasi PIN berhasil. Selamat datang!',
        data: {
          verified: true,
          method: 'pin',
          security_token: securityToken,
          token,
          user: formatSafeUser(user),
          permissions: getPermissionsForRole(user.role),
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: 'PIN 6-Digit terverifikasi.',
      data: {
        verified: true,
        method: 'pin',
        security_token: securityToken,
      },
    });
  } catch (error: any) {
    console.error('Verify PIN error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
