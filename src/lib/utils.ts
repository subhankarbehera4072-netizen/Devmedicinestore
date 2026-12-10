import QRCode from 'qrcode';
import type { StoreSettings } from '../types';

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Dev Medicine Store Bahanaga',
  tagline: 'Licensed Community Pharmacy & Doctor Consultation Desk',
  phone: '+91 74986 57721',
  whatsappAdminNumber: '917498657721',
  email: 'devmedicinestore.bahanaga@gmail.com',
  address: 'Ichhapur, Bahanaga, Balasore, Odisha 756042',
  gstin: '21HYLPS9896A1ZS',
  drugLicenseNo: 'BLRNZ0031R, BLRNZ0032RC, BLRNZ0033RX',
  upiId: 'devmedicine.bahanaga@upi',
  upiMerchantName: 'Dev Medicine Store Bahanaga',
  deliveryFee: 30,
  freeDeliveryAbove: 499,
  lowStockThreshold: 15,
  nearExpiryDays: 90,
  openHours: '8:00 AM – 10:00 PM (All Days)',
};

export function normalizeStoreSettings(raw: StoreSettings): {
  settings: StoreSettings;
  changed: boolean;
} {
  let changed = false;
  const merged: StoreSettings = { ...DEFAULT_STORE_SETTINGS, ...raw };

  if (!merged.phone || merged.phone.trim() === '+91 94370 00000') {
    merged.phone = DEFAULT_STORE_SETTINGS.phone;
    changed = true;
  }
  if (!merged.whatsappAdminNumber || merged.whatsappAdminNumber.trim() === '919437000000') {
    merged.whatsappAdminNumber = DEFAULT_STORE_SETTINGS.whatsappAdminNumber;
    changed = true;
  }
  if (!merged.address || /Main Market Road/i.test(merged.address)) {
    merged.address = DEFAULT_STORE_SETTINGS.address;
    changed = true;
  }
  if (!merged.gstin || merged.gstin.trim() === '21ABCDE1234F1Z5') {
    merged.gstin = DEFAULT_STORE_SETTINGS.gstin;
    changed = true;
  }
  if (!merged.drugLicenseNo || merged.drugLicenseNo.trim() === 'OD-BLS-20B/21B-2026') {
    merged.drugLicenseNo = DEFAULT_STORE_SETTINGS.drugLicenseNo;
    changed = true;
  }

  return { settings: merged, changed };
}

export function formatINR(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function daysUntilDate(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((parsed.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24));
}

export function isExpiredDate(dateStr?: string): boolean {
  const days = daysUntilDate(dateStr);
  return days !== null && days < 0;
}

export function isNearExpiryDate(dateStr?: string, thresholdDays = 90): boolean {
  const days = daysUntilDate(dateStr);
  return days !== null && days >= 0 && days <= thresholdDays;
}

export function generateCode(prefix: string): string {
  const now = new Date();
  const stamp = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${stamp}-${rand}`;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90) || 'category';
}

export function cleanStr(val: string | undefined, maxLen: number): string {
  return String(val || '').trim().slice(0, maxLen);
}

export function buildUpiIntentUrl(params: {
  upiId: string;
  merchantName: string;
  amount: number;
  note: string;
  txRef: string;
}): string {
  const qs = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.merchantName.trim().slice(0, 60),
    am: params.amount.toFixed(2),
    cu: 'INR',
    tn: params.note.trim().slice(0, 80),
    tr: params.txRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35),
  });
  return `upi://pay?${qs.toString()}`;
}

export async function generateQrDataUrl(content: string): Promise<string> {
  return QRCode.toDataURL(content, {
    width: 260,
    margin: 2,
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export function formatTimestamp(ts?: { toDate?: () => Date } | string): string {
  if (!ts) return '—';
  const date = typeof ts === 'string' ? new Date(ts) : ts.toDate ? ts.toDate() : null;
  if (!date || Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
