import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { comparePassword, signToken } from '@/lib/auth';
import { formatSafeUser, getPermissionsForRole, signPreAuthToken } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();

    const identifier = typeof email === 'string' ? email.trim() : '';
    if (!identifier || !password || typeof password !== 'string') {
      return NextResponse.json(
        { success: false, message: 'Email/NIK dan kata sandi wajib diisi.' },
        { status: 422 }
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: identifier, mode: 'insensitive' } },
          { nik: identifier },
        ],
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Email/NIK atau kata sandi tidak valid.' },
        { status: 401 }
      );
    }

    const match = await comparePassword(password, user.password);
    if (!match) {
      return NextResponse.json(
        { success: false, message: 'Email/NIK atau kata sandi tidak valid.' },
        { status: 401 }
      );
    }

    // Enforce 2-Step Verification (PIN / Biometric Face) whenever enrolled
    const hasPin = Boolean(user.pin_hash);
    const hasFace = Boolean(user.face_descriptor);
    if (hasPin || hasFace) {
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

    return NextResponse.json({
      success: true,
      message: 'Login berhasil',
      data: {
        requires_2fa: false,
        token,
        user: formatSafeUser(user),
        permissions: getPermissionsForRole(user.role),
      },
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return NextResponse.json(
      { success: false, message: 'Terjadi gangguan pada server. Silakan coba beberapa saat lagi.' },
      { status: 500 }
    );
  }
}
