/**
 * QRIS Dinamis Converter - Standar EMVCo Bank Indonesia
 * Mengonversi QRIS Statis resmi Koperasi (BB070 KOPKAR DAMAIALAZHAR)
 * menjadi QRIS Dinamis dengan menyisipkan Tag 54 (Nominal Pas + 3 Digit Kode Unik)
 * dan menghitung ulang checksum CRC16-CCITT.
 */

export const STATIC_QRIS_KOPKAR_ALAZHAR =
  '00020101021126620013ID.FINPAY.WWW01189360077732212050100212FM22120500100303UME51440014ID.CO.QRIS.WWW0215ID10210685784470303UME5204970153033605802ID5925BB070 KOPKAR DAMAIALAZHAR6007TANGSEL61051532162070703A0163045350';

export const QRIS_MERCHANT_INFO = {
  merchantName: 'BB070 KOPKAR DAMAIALAZHAR',
  nmid: 'ID1021068578447',
  city: 'TANGSEL',
  terminal: 'A01',
};

export interface BankAccountInfo {
  id: string;
  bankName: string;
  shortName: string;
  accountNumberFormatted: string;
  accountNumberRaw: string;
  accountHolder: string;
  accentColor: string;
}

export const COOP_BANK_ACCOUNTS: BankAccountInfo[] = [
  {
    id: 'bsi',
    bankName: 'Bank Syariah Indonesia (BSI)',
    shortName: 'BSI',
    accountNumberFormatted: '777-8800-173',
    accountNumberRaw: '7778800173',
    accountHolder: 'KOPKAR PERGURUAN AL AZHAR BSD',
    accentColor: 'teal',
  },
  {
    id: 'muamalat',
    bankName: 'Bank Muamalat',
    shortName: 'Muamalat',
    accountNumberFormatted: '391-000-3838',
    accountNumberRaw: '3910003838',
    accountHolder: 'KOPERASI KARYAWAN PERGURUAN AL AZHAR BSD',
    accentColor: 'purple',
  },
];

function formatEmvTag(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

// CRC16-CCITT (0x1021, init 0xFFFF) sesuai standar EMVCo QRIS Bank Indonesia
export function calculateCRC16(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    crc ^= c << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export interface DynamicQRISParams {
  nominal: number;
  kodeUnik?: number;
  invoiceNumber?: string;
  staticQris?: string;
  merchantName?: string;
  nmid?: string;
}

export function generateDynamicQRIS(params: DynamicQRISParams): {
  rawString: string;
  totalBayar: number;
  qrImageUrl: string;
  merchantName: string;
  nmid: string;
} {
  const kode = params.kodeUnik ?? 0;
  const total = Math.round(params.nominal) + kode;
  const baseStatic = (params.staticQris || STATIC_QRIS_KOPKAR_ALAZHAR).trim();

  // 1. Buang 4 digit checksum CRC16 lama di akhir payload
  let payloadWithoutCrc = baseStatic.slice(0, -4);

  // 2. Ubah Point of Initiation Method: 010211 (Statis) -> 010212 (Dinamis)
  payloadWithoutCrc = payloadWithoutCrc.replace('010211', '010212');

  // 3. Sisipkan Tag 54 (Transaction Amount) tepat sebelum Tag 58 (5802ID)
  const amountTag54 = formatEmvTag('54', String(total));
  if (payloadWithoutCrc.includes('5802ID')) {
    payloadWithoutCrc = payloadWithoutCrc.replace('5802ID', `${amountTag54}5802ID`);
  } else {
    // Fallback jika format berbeda: sisipkan sebelum header CRC 6304
    const crcHeaderIdx = payloadWithoutCrc.lastIndexOf('6304');
    if (crcHeaderIdx !== -1) {
      payloadWithoutCrc =
        payloadWithoutCrc.slice(0, crcHeaderIdx) +
        amountTag54 +
        payloadWithoutCrc.slice(crcHeaderIdx);
    }
  }

  // 4. Hitung ulang checksum CRC16-CCITT
  const newCrc = calculateCRC16(payloadWithoutCrc);
  const rawString = `${payloadWithoutCrc}${newCrc}`;

  // 5. Render QR code image (high contrast, scannable via m-banking / e-wallet)
  const encodedData = encodeURIComponent(rawString);
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&ecc=M&data=${encodedData}&margin=12`;

  return {
    rawString,
    totalBayar: total,
    qrImageUrl,
    merchantName: params.merchantName || QRIS_MERCHANT_INFO.merchantName,
    nmid: params.nmid || QRIS_MERCHANT_INFO.nmid,
  };
}
