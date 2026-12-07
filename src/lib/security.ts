import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'spk-koperasi-secret-key-2026-alazhar-bsd';

// Euclidean distance threshold for 128-dim FaceNet / ResNet-34 embeddings
// Strict banking-grade threshold: same person typically 0.22 - 0.42; different person > 0.55
export const FACE_MATCH_THRESHOLD = 0.45;
export const MAX_PIN_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 15;

export interface SecurityTokenPayload {
  userId: number;
  method: 'pin' | 'face';
  purpose: string;
  type: 'security_2fa';
}

export interface PreAuthTokenPayload {
  userId: number;
  email: string;
  role: string;
  type: 'pre_auth';
}

export function signSecurityToken(
  userId: number,
  method: 'pin' | 'face',
  purpose = 'transaction'
): string {
  const payload: SecurityTokenPayload = {
    userId,
    method,
    purpose,
    type: 'security_2fa',
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '5m' });
}

export function verifySecurityToken(
  token: string | undefined | null,
  expectedUserId: number
): SecurityTokenPayload | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as SecurityTokenPayload;
    if (decoded.type !== 'security_2fa' || decoded.userId !== expectedUserId) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signPreAuthToken(userId: number, email: string, role: string): string {
  const payload: PreAuthTokenPayload = {
    userId,
    email,
    role,
    type: 'pre_auth',
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '5m' });
}

export function verifyPreAuthToken(token: string | undefined | null): PreAuthTokenPayload | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as PreAuthTokenPayload;
    if (decoded.type !== 'pre_auth') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function isValidFaceDescriptor(arr: unknown): arr is number[] {
  return (
    Array.isArray(arr) &&
    arr.length === 128 &&
    arr.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

export function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function distanceToSimilarityPct(distance: number): number {
  // Smooth intuitive percentage: 0.0 -> 100%, 0.55 -> ~63%, 1.0 -> 0%
  const pct = Math.max(0, Math.min(100, Math.round((1 - distance * 0.65) * 100)));
  return pct;
}

export function getPermissionsForRole(role: string): string[] {
  if (role === 'petugas_simpin') {
    return ['manage_criteria', 'calculate_smart', 'verify_documents', 'view_reports', 'manage_users'];
  }
  if (role === 'ketua_koperasi') {
    return ['approve_loans', 'disburse_funds', 'view_reports'];
  }
  return ['apply_loan', 'view_my_loans', 'view_installments'];
}

export function formatSafeUser(user: any) {
  return {
    id: user.id,
    nik: user.nik,
    name: user.name,
    email: user.email,
    role: user.role,
    unit_kerja: user.unit_kerja,
    status_pegawai: user.status_pegawai,
    masa_kerja_tahun: user.masa_kerja_tahun,
    no_hp: user.no_hp,
    no_rekening_muamalat: user.no_rekening_muamalat,
    nama_rekening: user.nama_rekening,
    has_pin: Boolean(user.pin_hash),
    has_face: Boolean(user.face_descriptor),
    face_enrolled_at: user.face_enrolled_at ? new Date(user.face_enrolled_at).toISOString() : null,
  };
}
