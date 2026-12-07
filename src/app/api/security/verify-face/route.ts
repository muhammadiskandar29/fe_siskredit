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
    const { descriptor, purpose, pre_auth_token, liveness } = await req.json();

    if (!isValidFaceDescriptor(descriptor)) {
      return NextResponse.json(
        { success: false, message: 'Wajah tidak terbaca dengan jelas. Pastikan pencahayaan cukup dan hadap lurus ke kamera.' },
        { status: 422 }
      );
    }

    // Server-side Active Liveness enforcement (blocks static phone/printed photo spoofing)
    const livenessValid =
      liveness &&
      liveness.passed === true &&
      Array.isArray(liveness.challenges_completed) &&
      liveness.challenges_completed.length >= 2 &&
      typeof liveness.yaw_delta === 'number' &&
      liveness.yaw_delta >= 0.08 &&
      typeof liveness.mouth_delta === 'number' &&
      liveness.mouth_delta >= 0.1 &&
      typeof liveness.duration_ms === 'number' &&
      liveness.duration_ms >= 600;

    if (!livenessValid) {
      return NextResponse.json(
        {
          success: false,
          message: 'Verifikasi kehadiran gagal. Harap ikuti instruksi gerakan wajah secara langsung di depan kamera (bukan foto).',
        },
        { status: 403 }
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
        { success: false, message: 'Verifikasi wajah belum aktif pada akun ini. Silakan daftarkan wajah terlebih dahulu.' },
        { status: 400 }
      );
    }

    let storedDescriptor: number[];
    try {
      storedDescriptor = JSON.parse(user.face_descriptor);
    } catch {
      return NextResponse.json(
        { success: false, message: 'Data wajah tersimpan perlu diperbarui. Silakan daftarkan ulang wajah Anda.' },
        { status: 500 }
      );
    }

    if (!isValidFaceDescriptor(storedDescriptor)) {
      return NextResponse.json(
        { success: false, message: 'Data wajah tersimpan perlu diperbarui. Silakan daftarkan ulang wajah Anda.' },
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
          message: 'Verifikasi wajah tidak cocok. Pastikan pemilik akun berada di depan kamera atau gunakan PIN 6 digit.',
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
        message: 'Verifikasi wajah berhasil. Selamat datang!',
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
      message: 'Identitas wajah berhasil diverifikasi.',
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
