import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser, signToken } from '@/lib/auth';
import {
  FACE_MATCH_THRESHOLD,
  distanceToSimilarityPct,
  euclideanDistance,
  formatSafeUser,
  getPermissionsForRole,
  isValidFaceDescriptor,
  signSecurityToken,
  verifyPreAuthToken,
} from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const { descriptor, purpose, pre_auth_token } = await req.json();

    if (!isValidFaceDescriptor(descriptor)) {
      return NextResponse.json(
        { success: false, message: 'Wajah tidak terbaca dengan jelas. Pastikan pencahayaan cukup dan hadap lurus ke kamera.' },
        { status: 422 }
      );
    }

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

    if (!user.face_descriptor) {
      return NextResponse.json(
        { success: false, message: 'Biometrik wajah belum terdaftar pada akun ini. Silakan daftarkan wajah terlebih dahulu.' },
        { status: 400 }
      );
    }

    let storedDescriptor: number[];
    try {
      storedDescriptor = JSON.parse(user.face_descriptor);
    } catch {
      return NextResponse.json(
        { success: false, message: 'Data biometrik tersimpan rusak. Silakan daftar ulang wajah Anda.' },
        { status: 500 }
      );
    }

    if (!isValidFaceDescriptor(storedDescriptor)) {
      return NextResponse.json(
        { success: false, message: 'Data biometrik tersimpan tidak valid. Silakan daftar ulang wajah Anda.' },
        { status: 500 }
      );
    }

    const distance = euclideanDistance(descriptor, storedDescriptor);
    const similarityPct = distanceToSimilarityPct(distance);
    const matched = distance < FACE_MATCH_THRESHOLD;

    if (!matched) {
      return NextResponse.json(
        {
          success: false,
          message: `Verifikasi wajah gagal (kecocokan ${similarityPct}%). Pastikan yang berada di depan kamera adalah pemilik akun asli.`,
          data: {
            verified: false,
            distance: Math.round(distance * 1000) / 1000,
            similarity_pct: similarityPct,
          },
        },
        { status: 401 }
      );
    }

    const securityToken = signSecurityToken(user.id, 'face', purpose || 'transaction');

    if (isPreAuth) {
      const token = signToken({ userId: user.id, email: user.email, role: user.role });
      return NextResponse.json({
        success: true,
        message: `Wajah terverifikasi (${similarityPct}% cocok). Selamat datang!`,
        data: {
          verified: true,
          method: 'face',
          distance: Math.round(distance * 1000) / 1000,
          similarity_pct: similarityPct,
          security_token: securityToken,
          token,
          user: formatSafeUser(user),
          permissions: getPermissionsForRole(user.role),
        },
      });
    }

    return NextResponse.json({
      success: true,
      message: `Identitas wajah terverifikasi (${similarityPct}% cocok).`,
      data: {
        verified: true,
        method: 'face',
        distance: Math.round(distance * 1000) / 1000,
        similarity_pct: similarityPct,
        security_token: securityToken,
      },
    });
  } catch (error: any) {
    console.error('Verify Face error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
