import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth';
import { isValidFaceDescriptor } from '@/lib/security';

export async function POST(req: NextRequest) {
  try {
    const user: any = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const { descriptor, face_photo } = await req.json();

    if (!isValidFaceDescriptor(descriptor)) {
      return NextResponse.json(
        { success: false, message: 'Data vektor biometrik wajah (128-dim) tidak valid. Coba ulangi scan kamera.' },
        { status: 422 }
      );
    }

    const safePhoto =
      typeof face_photo === 'string' && face_photo.startsWith('data:image/') && face_photo.length < 400000
        ? face_photo
        : null;

    const now = new Date();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        face_descriptor: JSON.stringify(descriptor),
        face_photo: safePhoto,
        face_enrolled_at: now,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'Biometrik Wajah berhasil didaftarkan & dienkripsi ke profil Anda.',
      data: {
        has_face: true,
        face_enrolled_at: now.toISOString(),
      },
    });
  } catch (error: any) {
    console.error('Enroll Face error:', error);
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
