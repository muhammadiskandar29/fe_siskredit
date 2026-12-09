import nodemailer from 'nodemailer';

const DEFAULT_SENDER_EMAIL = 'muhammad.21iskandar@gmail.com';
const PORTAL_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://fe-siskredit.vercel.app';

export interface EmailDetailRow {
  label: string;
  value: string;
}

export interface KopkarEmailOptions {
  to: string | string[];
  subject: string;
  badgeText: string;
  badgeTone?: 'emerald' | 'amber' | 'rose' | 'sky';
  heading: string;
  greetingName?: string;
  bodyText: string;
  details?: EmailDetailRow[];
  noteBox?: { title: string; text: string; tone?: 'amber' | 'emerald' | 'rose' };
  ctaLabel?: string;
  ctaUrl?: string;
}

export interface SendEmailResult {
  sent: boolean;
  reason?: string;
  messageId?: string;
}

function getSmtpConfig() {
  const user = (process.env.SMTP_USER || DEFAULT_SENDER_EMAIL).trim();
  // Automatically strip spaces from Google 16-char App Passwords (e.g. "abcd efgh ijkl mnop")
  const pass = (process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  return { user, pass, host, port, secure };
}

function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function formatRupiah(amount: number | string | null | undefined): string {
  const num = Number(amount || 0);
  return 'Rp ' + num.toLocaleString('id-ID');
}

function buildKopkarEmailHtml(opts: KopkarEmailOptions): string {
  const badgeStyles: Record<string, { bg: string; fg: string; border: string }> = {
    emerald: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' },
    amber: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
    rose: { bg: '#fff1f2', fg: '#be123c', border: '#fecdd3' },
    sky: { bg: '#f0f9ff', fg: '#0369a1', border: '#bae6fd' },
  };
  const badge = badgeStyles[opts.badgeTone || 'emerald'];

  const detailsHtml =
    opts.details && opts.details.length > 0
      ? `
      <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;border-collapse:separate;background:#f8fafc;">
        ${opts.details
          .map(
            (row, idx) => `
          <tr>
            <td style="padding:10px 14px;font-size:12px;color:#64748b;font-weight:600;width:42%;${idx > 0 ? 'border-top:1px solid #e2e8f0;' : ''}">
              ${escapeHtml(row.label)}
            </td>
            <td style="padding:10px 14px;font-size:13px;color:#0f172a;font-weight:700;text-align:right;${idx > 0 ? 'border-top:1px solid #e2e8f0;' : ''}">
              ${escapeHtml(row.value)}
            </td>
          </tr>`
          )
          .join('')}
      </table>`
      : '';

  const noteColors: Record<string, { bg: string; border: string; title: string; text: string }> = {
    amber: { bg: '#fffbeb', border: '#f59e0b', title: '#92400e', text: '#78350f' },
    emerald: { bg: '#ecfdf5', border: '#10b981', title: '#065f46', text: '#064e3b' },
    rose: { bg: '#fff1f2', border: '#f43f5e', title: '#9f1239', text: '#881337' },
  };

  const noteHtml = opts.noteBox
    ? (() => {
        const c = noteColors[opts.noteBox!.tone || 'amber'];
        return `
        <div style="margin:18px 0;padding:12px 14px;border-radius:10px;background:${c.bg};border-left:4px solid ${c.border};">
          <div style="font-size:12px;font-weight:700;color:${c.title};margin-bottom:4px;">${escapeHtml(opts.noteBox!.title)}</div>
          <div style="font-size:12px;color:${c.text};line-height:1.5;">${escapeHtml(opts.noteBox!.text)}</div>
        </div>`;
      })()
    : '';

  const ctaUrl = opts.ctaUrl || PORTAL_URL;
  const ctaLabel = opts.ctaLabel || 'Buka Portal KOPKAR Al-Azhar BSD';

  return `
<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(opts.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(135deg,#022c22 0%,#047857 100%);padding:22px 24px;color:#ffffff;">
              <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#a7f3d0;font-weight:700;">
                Koperasi Konsumen Karyawan Perguruan
              </div>
              <div style="font-size:19px;font-weight:800;margin-top:2px;letter-spacing:-0.3px;">
                KOPKAR AL-AZHAR BSD
              </div>
              <div style="font-size:11px;color:#d1fae5;margin-top:4px;">
                Portal Layanan Simpan Pinjam &amp; Kredit
              </div>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:26px 24px 22px 24px;">
              <div style="display:inline-block;padding:4px 11px;border-radius:999px;font-size:11px;font-weight:700;background:${badge.bg};color:${badge.fg};border:1px solid ${badge.border};margin-bottom:12px;">
                ${escapeHtml(opts.badgeText)}
              </div>

              <h1 style="margin:0 0 12px 0;font-size:18px;line-height:1.35;color:#0f172a;font-weight:800;">
                ${escapeHtml(opts.heading)}
              </h1>

              ${
                opts.greetingName
                  ? `<p style="margin:0 0 10px 0;font-size:13px;color:#334155;">Assalamu'alaikum <strong>${escapeHtml(opts.greetingName)}</strong>,</p>`
                  : ''
              }

              <p style="margin:0 0 12px 0;font-size:13px;line-height:1.65;color:#475569;">
                ${escapeHtml(opts.bodyText)}
              </p>

              ${detailsHtml}
              ${noteHtml}

              <div style="margin-top:22px;text-align:center;">
                <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 24px;background-color:#059669;color:#ffffff;text-decoration:none;border-radius:10px;font-size:13px;font-weight:700;">
                  ${escapeHtml(ctaLabel)}
                </a>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;padding:16px 24px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0;font-size:11px;color:#64748b;line-height:1.5;">
                Pesan ini dikirim secara otomatis oleh sistem <strong>KOPKAR Al-Azhar BSD</strong>.<br />
                Jl. Puspita Raya No. 2, Lengkong Gudang, Kec. Serpong, Kota Tangerang Selatan
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Sends a branded HTML email via Gmail SMTP (Nodemailer).
 * Non-throwing: safely returns { sent: false } if SMTP_PASS is not configured or delivery fails,
 * so business transactions never fail due to email issues.
 */
export async function sendKopkarEmail(opts: KopkarEmailOptions): Promise<SendEmailResult> {
  const { user, pass, host, port, secure } = getSmtpConfig();

  const rawRecipients = Array.isArray(opts.to) ? opts.to : [opts.to];
  const recipients = rawRecipients.map((e) => (e || '').trim()).filter(isValidEmail);

  if (recipients.length === 0) {
    return { sent: false, reason: 'NO_VALID_RECIPIENT' };
  }

  if (!pass) {
    console.warn(
      `[Mailer] SMTP_PASS belum diatur di Environment Variables. Email "${opts.subject}" ke ${recipients.join(', ')} dilewati.`
    );
    return { sent: false, reason: 'SMTP_PASS_MISSING' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });

    const info = await transporter.sendMail({
      from: `"KOPKAR Al-Azhar BSD" <${user}>`,
      to: recipients.join(', '),
      subject: opts.subject,
      text: `${opts.heading}\n\n${opts.bodyText}\n\nBuka Portal: ${opts.ctaUrl || PORTAL_URL}`,
      html: buildKopkarEmailHtml(opts),
    });

    return { sent: true, messageId: info.messageId };
  } catch (err: any) {
    console.error('[Mailer] Gagal mengirim email:', err?.message || err);
    return { sent: false, reason: err?.message || 'SMTP_ERROR' };
  }
}

export function getSenderEmailInfo() {
  const cfg = getSmtpConfig();
  return {
    sender: cfg.user,
    host: cfg.host,
    port: cfg.port,
    configured: Boolean(cfg.pass),
  };
}
