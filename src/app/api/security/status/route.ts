import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const user: any = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const now = new Date();
    const lockedUntil = user.pin_locked_until ? new Date(user.pin_locked_until) : null;
    const isLocked = Boolean(lockedUntil && lockedUntil > now);

    return NextResponse.json({
      success: true,
      data: {
        has_pin: Boolean(user.pin_hash),
        has_face: Boolean(user.face_descriptor),
        face_enrolled_at: user.face_enrolled_at ? new Date(user.face_enrolled_at).toISOString() : null,
        face_photo: user.face_photo || null,
        pin_attempts: user.pin_attempts || 0,
        is_locked: isLocked,
        locked_until: isLocked && lockedUntil ? lockedUntil.toISOString() : null,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error?.message || 'Server error' }, { status: 500 });
  }
}
