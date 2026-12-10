import { formatINR, generateQrDataUrl } from './utils';

export interface AppointmentReceiptData {
  tokenCode: string;
  appointmentId: string;
  doctorName: string;
  doctorQualification?: string;
  doctorSpecialization?: string;
  visitDate: string;
  timeSlot: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  symptoms?: string;
  consultationFee: number;
  paymentMethod: 'upi' | 'clinic';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cancelled';
  upiId?: string;
  upiIntentUrl?: string;
  upiPayerName?: string;
  utrNumber?: string;
  bookedAt: string;
  storeName: string;
  storeAddress: string;
  storePhone: string;
  storeGstin?: string;
  storeDl?: string;
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
): number {
  const words = text.trim().split(/\s+/);
  let line = '';
  let lineCount = 0;
  let currentY = y;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      lineCount += 1;
      if (lineCount >= maxLines) return currentY + lineHeight;
      line = words[i];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function generateAppointmentReceiptPng(data: AppointmentReceiptData): Promise<string> {
  const width = 1000;
  const hasUtr = Boolean(data.paymentMethod === 'upi' && data.utrNumber?.trim());
  const hasQr = Boolean(data.paymentMethod === 'upi' && data.upiIntentUrl && !hasUtr);
  const height = hasQr ? 1420 : hasUtr ? 1320 : 1220;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is not supported in this browser.');
  }

  // White card background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Outer subtle border
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, width - 36, height - 36);

  // Header Banner
  ctx.fillStyle = '#047857';
  ctx.fillRect(18, 18, width - 36, 200);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 36px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(data.storeName.toUpperCase(), 60, 82);

  ctx.fillStyle = '#D1FAE5';
  ctx.font = '500 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(data.storeAddress, 60, 120);

  ctx.font = '500 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(`Phone / WhatsApp: ${data.storePhone}`, 60, 154);

  const regParts = [
    data.storeGstin ? `GSTIN: ${data.storeGstin}` : '',
    data.storeDl ? `DL: ${data.storeDl}` : '',
  ]
    .filter(Boolean)
    .join('   |   ');
  if (regParts) {
    ctx.font = '400 16px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(regParts, 60, 186);
  }

  // Sub-banner: Receipt Title & Date
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(18, 218, width - 36, 66);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, 284);
  ctx.lineTo(width - 18, 284);
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 24px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('DOCTOR APPOINTMENT RECEIPT', 60, 260);

  ctx.fillStyle = '#475569';
  ctx.font = '500 18px system-ui, -apple-system, Segoe UI, sans-serif';
  const bookedLabel = `Booked: ${new Date(data.bookedAt).toLocaleString('en-IN')}`;
  const bookedW = ctx.measureText(bookedLabel).width;
  ctx.fillText(bookedLabel, width - 60 - bookedW, 259);

  // Token Box
  drawRoundedRect(ctx, 60, 316, width - 120, 140, 16);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#065F46';
  ctx.font = '600 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('UNIQUE DAILY TOKEN NUMBER', 92, 358);

  ctx.fillStyle = '#064E3B';
  ctx.font = 'bold 54px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(data.tokenCode, 92, 424);

  // Confirmed badge on right side of token box
  drawRoundedRect(ctx, width - 290, 356, 198, 52, 10);
  ctx.fillStyle = '#047857';
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('CONFIRMED', width - 252, 389);

  let y = 500;

  // Two-column section: Doctor Info & Patient Info
  const drawRow = (label: string, value: string, rowY: number) => {
    ctx.fillStyle = '#64748B';
    ctx.font = '600 19px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(label, 60, rowY);

    ctx.fillStyle = '#0F172A';
    ctx.font = '600 21px system-ui, -apple-system, Segoe UI, sans-serif';
    const nextY = drawWrappedText(ctx, value, 340, rowY, width - 400, 28, 2);

    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(60, nextY + 8);
    ctx.lineTo(width - 60, nextY + 8);
    ctx.stroke();

    return nextY + 38;
  };

  ctx.fillStyle = '#047857';
  ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('CONSULTATION & PATIENT DETAILS', 60, y);
  y += 38;

  const docDesc = [data.doctorName, data.doctorQualification].filter(Boolean).join(' — ');
  y = drawRow('Doctor', docDesc, y);
  if (data.doctorSpecialization) {
    y = drawRow('Specialization', data.doctorSpecialization, y);
  }
  y = drawRow('Visiting Date & Slot', `${data.visitDate}  |  ${data.timeSlot}`, y);
  y = drawRow(
    'Patient Name',
    data.patientAge ? `${data.patientName} (${data.patientAge} yrs)` : data.patientName,
    y
  );
  y = drawRow('Mobile / WhatsApp', data.patientPhone, y);
  if (data.symptoms?.trim()) {
    y = drawRow('Symptoms / Note', data.symptoms.trim(), y);
  }

  y += 14;
  ctx.fillStyle = '#047857';
  ctx.font = 'bold 20px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText('PAYMENT SUMMARY', 60, y);
  y += 38;

  const payMethodLabel =
    data.paymentMethod === 'upi' ? 'Online UPI Payment (GPay / PhonePe / Paytm)' : 'Pay at Clinic (Cash at Counter)';
  const payStatusLabel =
    data.paymentStatus === 'paid'
      ? 'PAID & VERIFIED'
      : data.paymentMethod === 'clinic'
      ? 'PAY AT CLINIC COUNTER'
      : hasUtr
      ? 'UPI PAYMENT CONFIRMED (UTR SUBMITTED)'
      : 'PENDING UPI CONFIRMATION';

  y = drawRow('Consultation Fee', formatINR(data.consultationFee), y);
  y = drawRow('Payment Mode', payMethodLabel, y);
  if (data.upiPayerName?.trim()) {
    y = drawRow('Paid By (UPI Name)', data.upiPayerName.trim(), y);
  }
  if (data.utrNumber?.trim()) {
    y = drawRow('UTR / Ref Number', data.utrNumber.trim(), y);
  }
  y = drawRow('Payment Status', payStatusLabel, y);

  // Optional QR Code box for UPI payments
  if (hasQr && data.upiIntentUrl) {
    try {
      const qrDataUrl = await generateQrDataUrl(data.upiIntentUrl);
      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('QR decode failed'));
        img.src = qrDataUrl;
      });
      drawRoundedRect(ctx, 60, y + 8, width - 120, 200, 14);
      ctx.fillStyle = '#F8FAFC';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.drawImage(qrImg, 84, y + 24, 168, 168);

      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText('Scan & Pay via UPI', 280, y + 66);

      ctx.fillStyle = '#475569';
      ctx.font = '500 18px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(`UPI ID: ${data.upiId || ''}`, 280, y + 104);
      ctx.fillText(`Amount: ${formatINR(data.consultationFee)}`, 280, y + 136);
      ctx.fillText('Scan with Google Pay, PhonePe, Paytm or BHIM', 280, y + 168);
    } catch {
      // Skip QR image if generation fails
    }
  }

  // Footer instructions
  const footerY = height - 115;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(18, footerY, width - 36, 97);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(18, footerY);
  ctx.lineTo(width - 18, footerY);
  ctx.stroke();

  ctx.fillStyle = '#334155';
  ctx.font = '600 18px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(
    'Please arrive 15 minutes early and show this receipt & Token Number at the store counter.',
    60,
    footerY + 40
  );
  ctx.fillStyle = '#64748B';
  ctx.font = '500 16px system-ui, -apple-system, Segoe UI, sans-serif';
  ctx.fillText(
    `Booking Ref: ${data.appointmentId}   |   Helpline / WhatsApp: ${data.storePhone}`,
    60,
    footerY + 72
  );

  return canvas.toDataURL('image/png');
}

export async function downloadAppointmentReceiptPng(data: AppointmentReceiptData): Promise<void> {
  const dataUrl = await generateAppointmentReceiptPng(data);
  const safeToken = data.tokenCode.replace(/[^a-zA-Z0-9_-]/g, '');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `DevMedicine-Receipt-${safeToken || 'Token'}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
