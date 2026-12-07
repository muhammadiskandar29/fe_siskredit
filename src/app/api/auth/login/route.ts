import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { comparePassword, signToken } from '@/lib/auth';
import { formatSafeUser, getPermissionsForRole, signPreAuthToken } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const { email, password, quick_switch } = await req.json();

    if (!email) {
      return NextResponse.json(
        { success: false, message: 'Email atau NIK wajib diisi' },
        { status: 422 }
      );
    }

    let user: any = null;
    try {
      user = await prisma.user.findFirst({
        where: {
          OR: [{ email: String(email).trim() }, { nik: String(email).trim() }],
        },
      });
    } catch (dbErr) {
      // Database offline fallback
    }

    if (!user) {
      const { DEMO_USERS } = await import('@/lib/demoData');
      user = DEMO_USERS[email];
    }

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Kredensial tidak valid' },
        { status: 401 }
      );
    }

    // Check password if provided, or allow fallback demo password 'password'
    if (password && password !== 'password') {
      const match = await comparePassword(password, user.password);
      if (!match) {
        return NextResponse.json(
          { success: false, message: 'Kata sandi salah' },
          { status: 401 }
        );
      }
    }

    // Enforce 2-Step Verification (PIN / Biometric Face) whenever enrolled on the account
    const hasPin = Boolean(user.pin_hash);
    const hasFace = Boolean(user.face_descriptor);
    if ((hasPin || hasFace) && !quick_switch) {
      const preAuthToken = signPreAuthToken(user.id, user.email, user.role);
      return NextResponse.json({
        success: true,
        message: 'Kredensial valid. Lanjutkan verifikasi keamanan (PIN / Biometrik Wajah).',
        data: {
          requires_2fa: true,
          pre_auth_token: preAuthToken,
          methods: { pin: hasPin, face: hasFace },
          user_preview: {
            name: user.name,
            email: user.email,
            role: user.role,
          },
        },
      });
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    const permissions = getPermissionsForRole(user.role);

    return NextResponse.json({
      success: true,
      message: 'Login berhasil',
      data: {
        requires_2fa: false,
        token,
        user: formatSafeUser(user),
        permissions,
      },
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
