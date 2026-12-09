import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/auth';
import { getSenderEmailInfo, sendKopkarEmail } from '@/lib/mailer';

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthenticated' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const targetEmail = (body?.to || user.email || '').trim();
    const senderInfo = getSenderEmailInfo();

    if (!senderInfo.configured) {
      return NextResponse.json(
        {
          success: false,
          message: `SMTP_PASS belum diatur di Environment Variables Vercel (pengirim default: ${senderInfo.sender}).`,
          data: senderInfo,
        },
        { status: 400 }
      );
    }

    const result = await sendKopkarEmail({
      to: targetEmail,
      subject: '[Tes Notifikasi] Portal KOPKAR Al-Azhar BSD',
      badgeText: 'Pengujian Notifikasi Email',
      badgeTone: 'emerald',
      heading: 'Konfigurasi Notifikasi Email Aktif',
      greetingName: user.name,
      bodyText:
        'Pengiriman notifikasi email otomatis dari Portal Layanan Simpan Pinjam KOPKAR Al-Azhar BSD telah berfungsi dengan baik.',
      details: [
        { label: 'Pengirim', value: senderInfo.sender },
        { label: 'Penerima', value: targetEmail },
        { label: 'Status Koneksi', value: 'Terhubung & Aktif' },
      ],
    });

    if (!result.sent) {
      return NextResponse.json(
        {
          success: false,
          message: `Gagal mengirim email uji coba: ${result.reason}`,
          data: { ...senderInfo, result },
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Email uji coba berhasil dikirim ke ${targetEmail}.`,
      data: { ...senderInfo, to: targetEmail, messageId: result.messageId },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
