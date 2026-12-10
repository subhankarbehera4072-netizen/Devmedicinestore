import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = 3000;

interface VerifiedPaymentRecord {
  referenceId: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  utrNumber?: string;
  amount: number;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  verifiedByWebhook: boolean;
  verifiedAt?: string;
  provider: string;
}

const verifiedPayments = new Map<string, VerifiedPaymentRecord>();
function ensureUploadDir(subFolder: string, tmpFallback: string): string {
  const localDir = path.resolve(process.cwd(), 'uploads', subFolder);
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    const fallbackDir = path.resolve(tmpFallback);
    if (!fs.existsSync(fallbackDir)) {
      fs.mkdirSync(fallbackDir, { recursive: true });
    }
    return fallbackDir;
  }
}

const RX_UPLOAD_DIR = ensureUploadDir('prescriptions', '/tmp/dev_medicine_bahanaga_rx');
const DOCTOR_PHOTO_DIR = ensureUploadDir('doctors', '/tmp/dev_medicine_bahanaga_doctors');
const STORE_MEDIA_DIR = ensureUploadDir('store-media', '/tmp/dev_medicine_bahanaga_store_media');

function sanitizePhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return '';
}

function isSafeString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

function buildUpiIntent(params: {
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

// 1. Raw body route for Payment Gateway Webhooks (HMAC-SHA256 verified)
app.post('/api/webhooks/payment', express.raw({ type: 'application/json', limit: '256kb' }), (req, res) => {
  const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!webhookSecret) {
    res.status(503).json({
      error: 'PAYMENT_WEBHOOK_SECRET is not configured on the server. Payment cannot be auto-confirmed without verified gateway webhooks.',
    });
    return;
  }

  const signature =
    (req.headers['x-razorpay-signature'] as string | undefined) ||
    (req.headers['x-webhook-signature'] as string | undefined);

  if (!signature || !Buffer.isBuffer(req.body)) {
    res.status(401).json({ error: 'Missing webhook signature or raw payload.' });
    return;
  }

  const expectedHex = crypto.createHmac('sha256', webhookSecret).update(req.body).digest('hex');
  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedHex, 'utf8');

  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Invalid webhook signature.' });
    return;
  }

  try {
    const payload = JSON.parse(req.body.toString('utf8')) as Record<string, unknown>;
    const event = String(payload.event || '');
    const paymentEntity = (payload as { payload?: { payment?: { entity?: Record<string, unknown> } } })
      ?.payload?.payment?.entity;

    const gatewayOrderId = String(paymentEntity?.order_id || payload.order_id || '');
    const gatewayPaymentId = String(paymentEntity?.id || payload.payment_id || '');
    const notes = (paymentEntity?.notes || payload.notes || {}) as Record<string, unknown>;
    const referenceId = String(notes.referenceId || payload.referenceId || gatewayOrderId);
    const acquirerData = (paymentEntity?.acquirer_data || {}) as Record<string, unknown>;
    const utrNumber = String(acquirerData.rrn || acquirerData.upi_transaction_id || payload.utrNumber || '');
    const rawAmount = Number(paymentEntity?.amount ?? payload.amount ?? 0);
    const amount = paymentEntity?.amount ? rawAmount / 100 : rawAmount;

    let status: VerifiedPaymentRecord['status'] = 'pending';
    if (event === 'payment.captured' || event === 'order.paid' || payload.status === 'paid') {
      status = 'paid';
    } else if (event === 'payment.failed' || payload.status === 'failed') {
      status = 'failed';
    } else if (event === 'payment.cancelled' || payload.status === 'cancelled') {
      status = 'cancelled';
    }

    if (referenceId) {
      const record: VerifiedPaymentRecord = {
        referenceId,
        gatewayOrderId: gatewayOrderId || undefined,
        gatewayPaymentId: gatewayPaymentId || undefined,
        utrNumber: utrNumber || undefined,
        amount,
        status,
        verifiedByWebhook: true,
        verifiedAt: new Date().toISOString(),
        provider: 'verified_webhook',
      };
      verifiedPayments.set(referenceId, record);
      if (gatewayOrderId) {
        verifiedPayments.set(gatewayOrderId, record);
      }
    }

    res.status(200).json({ received: true, verified: true, referenceId, status });
  } catch {
    res.status(400).json({ error: 'Malformed webhook JSON payload.' });
  }
});

// Standard JSON parser for all other API routes
app.use(express.json({ limit: '20mb' }));

// 2. Integration Health & Config Status (never leaks secrets)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    integrations: {
      whatsappApiConfigured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      paymentGatewayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      paymentWebhookConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET),
    },
  });
});

// 3. Appointment WhatsApp Business Notification + Verified Click-to-Chat Fallback
app.post('/api/notifications/appointment-whatsapp', async (req, res) => {
  const {
    storeName = 'Dev Medicine Store Bahanaga',
    doctorName,
    visitDate,
    timeSlot,
    tokenCode,
    patientName,
    patientPhone,
    patientAge,
    symptoms,
    paymentMethod,
    upiPayerName,
    utrNumber,
    adminPhone,
    consultationFee,
  } = req.body ?? {};

  if (
    !isSafeString(doctorName, 120) ||
    !isSafeString(visitDate, 20) ||
    !isSafeString(timeSlot, 40) ||
    !isSafeString(tokenCode, 32) ||
    !isSafeString(patientName, 120)
  ) {
    res.status(400).json({ error: 'Missing or invalid appointment notification fields.' });
    return;
  }

  const cleanCustomerPhone = sanitizePhone(String(patientPhone || ''));
  const cleanAdminPhone =
    sanitizePhone(String(process.env.WHATSAPP_ADMIN_PHONE || adminPhone || '')) || '917498657721';
  const feeText = Number.isFinite(Number(consultationFee)) ? `Rs.${Number(consultationFee).toFixed(0)}` : 'N/A';
  const paymentLabel = paymentMethod === 'upi' ? 'UPI Online Payment' : 'Pay at Clinic (Cash)';
  const ageLine = Number.isFinite(Number(patientAge)) && Number(patientAge) > 0 ? `Age: ${Number(patientAge)} yrs` : '';
  const symptomsLine = typeof symptoms === 'string' && symptoms.trim() ? `Symptoms / Note: ${symptoms.trim().slice(0, 300)}` : '';
  const payerLine =
    typeof upiPayerName === 'string' && upiPayerName.trim()
      ? `Paid By (UPI Name): ${upiPayerName.trim().slice(0, 120)}`
      : '';
  const utrLine =
    typeof utrNumber === 'string' && utrNumber.trim()
      ? `UTR / Ref No: ${utrNumber.trim().slice(0, 64)}`
      : '';

  const adminMessage = [
    `*New Doctor Appointment - ${storeName}*`,
    `Token No: ${tokenCode}`,
    `Doctor: ${doctorName}`,
    `Date & Slot: ${visitDate} (${timeSlot})`,
    `Patient Name: ${patientName}`,
    `Mobile: ${String(patientPhone || cleanCustomerPhone || 'Not provided')}`,
    ageLine,
    symptomsLine,
    `Consultation Fee: ${feeText}`,
    `Payment Option: ${paymentLabel}`,
    payerLine,
    utrLine,
  ]
    .filter(Boolean)
    .join('\n');

  const customerMessage = [
    `*Appointment Confirmed - ${storeName}*`,
    `Hello ${patientName}, your appointment is booked.`,
    `Token Number: ${tokenCode}`,
    `Doctor: ${doctorName}`,
    `Date & Slot: ${visitDate} (${timeSlot})`,
    `Consultation Fee: ${feeText} (${paymentLabel})`,
    utrLine,
    `Please arrive 15 minutes early with previous prescriptions if any.`,
  ]
    .filter(Boolean)
    .join('\n');

  const adminWhatsappUrl = cleanAdminPhone
    ? `https://wa.me/${cleanAdminPhone}?text=${encodeURIComponent(adminMessage)}`
    : '';
  const customerWhatsappUrl = cleanCustomerPhone
    ? `https://wa.me/${cleanCustomerPhone}?text=${encodeURIComponent(customerMessage)}`
    : '';

  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const adminTemplate = process.env.WHATSAPP_ADMIN_TEMPLATE || 'appointment_admin_alert';
  const customerTemplate = process.env.WHATSAPP_CUSTOMER_TEMPLATE || 'appointment_customer_confirm';
  const templateLang = process.env.WHATSAPP_TEMPLATE_LANG || 'en';

  if (!accessToken || !phoneNumberId) {
    res.json({
      apiConfigured: false,
      adminStatus: adminWhatsappUrl ? 'click_to_chat_fallback' : 'missing_admin_phone',
      customerStatus: customerWhatsappUrl ? 'click_to_chat_fallback' : 'missing_customer_phone',
      adminWhatsappUrl,
      customerWhatsappUrl,
      adminMessage,
    });
    return;
  }

  async function sendTemplate(toPhone: string, templateName: string, params: string[]) {
    if (!toPhone) return { ok: false, status: 'missing_phone' };
    try {
      const response = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId!)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone,
          type: 'template',
          template: {
            name: templateName,
            language: { code: templateLang },
            components: [
              {
                type: 'body',
                parameters: params.map((text) => ({ type: 'text', text: text.slice(0, 120) })),
              },
            ],
          },
        }),
      });
      if (response.ok) {
        return { ok: true, status: 'whatsapp_api_sent' };
      }
      return { ok: false, status: 'api_error_fallback_ready' };
    } catch {
      return { ok: false, status: 'api_error_fallback_ready' };
    }
  }

  const [adminResult, customerResult] = await Promise.all([
    sendTemplate(cleanAdminPhone, adminTemplate, [tokenCode, doctorName, `${visitDate} ${timeSlot}`, patientName, feeText]),
    sendTemplate(cleanCustomerPhone, customerTemplate, [patientName, tokenCode, doctorName, `${visitDate} ${timeSlot}`, feeText]),
  ]);

  res.json({
    apiConfigured: true,
    adminStatus: adminResult.status,
    customerStatus: customerResult.status,
    adminWhatsappUrl,
    customerWhatsappUrl,
  });
});

// 4. Create UPI Payment Request (Razorpay Gateway if configured, else merchant UPI intent with pending status)
app.post('/api/payments/create-upi-order', async (req, res) => {
  const { referenceId, referenceType, amount, upiId, merchantName, note } = req.body ?? {};
  const numericAmount = Number(amount);

  if (
    !isSafeString(referenceId, 128) ||
    !isSafeString(upiId, 120) ||
    !isSafeString(merchantName, 120) ||
    !Number.isFinite(numericAmount) ||
    numericAmount <= 0 ||
    numericAmount > 500000
  ) {
    res.status(400).json({ error: 'Invalid payment order request parameters.' });
    return;
  }

  const upiIntentUrl = buildUpiIntent({
    upiId,
    merchantName,
    amount: numericAmount,
    note: isSafeString(note, 80) ? note : `Dev Medicine Store ${referenceId}`,
    txRef: referenceId,
  });

  const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
  const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const webhookConfigured = Boolean(process.env.PAYMENT_WEBHOOK_SECRET);

  let gatewayOrderId = '';
  let gatewayConfigured = false;

  if (razorpayKeyId && razorpayKeySecret) {
    gatewayConfigured = true;
    try {
      const authHeader = Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64');
      const gwRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: Math.round(numericAmount * 100),
          currency: 'INR',
          receipt: referenceId.slice(0, 40),
          notes: {
            referenceId,
            referenceType: String(referenceType || 'order'),
          },
        }),
      });
      if (gwRes.ok) {
        const gwJson = (await gwRes.json()) as { id?: string };
        gatewayOrderId = String(gwJson.id || '');
      }
    } catch {
      // Keep gatewayOrderId empty if external call fails
    }
  }

  verifiedPayments.set(referenceId, {
    referenceId,
    gatewayOrderId: gatewayOrderId || undefined,
    amount: numericAmount,
    status: 'pending',
    verifiedByWebhook: false,
    provider: gatewayConfigured ? 'razorpay' : 'merchant_upi',
  });

  res.json({
    referenceId,
    gatewayConfigured,
    webhookConfigured,
    gatewayOrderId,
    upiIntentUrl,
    status: 'pending',
    verifiedByWebhook: false,
    securityNotice:
      'Payment stays Pending until confirmed by a verified payment gateway webhook or authorized pharmacy bank settlement reconciliation. App-return events and screenshots are never trusted as proof of payment.',
  });
});

// 5. Verified Payment Status Check (only trusts verified webhooks or live server-side gateway query)
app.get('/api/payments/verify-status/:referenceId', async (req, res) => {
  const referenceId = String(req.params.referenceId || '').trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(referenceId)) {
    res.status(400).json({ error: 'Invalid payment reference ID.' });
    return;
  }

  const record = verifiedPayments.get(referenceId);
  const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
  const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;

  if (record?.gatewayOrderId && razorpayKeyId && razorpayKeySecret && !record.verifiedByWebhook) {
    try {
      const authHeader = Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString('base64');
      const gwRes = await fetch(
        `https://api.razorpay.com/v1/orders/${encodeURIComponent(record.gatewayOrderId)}/payments`,
        { headers: { Authorization: `Basic ${authHeader}` } }
      );
      if (gwRes.ok) {
        const data = (await gwRes.json()) as { items?: Array<Record<string, unknown>> };
        const captured = data.items?.find((item) => item.status === 'captured');
        if (captured) {
          record.status = 'paid';
          record.verifiedByWebhook = true;
          record.gatewayPaymentId = String(captured.id || '');
          const acq = (captured.acquirer_data || {}) as Record<string, unknown>;
          record.utrNumber = String(acq.rrn || acq.upi_transaction_id || '');
          record.verifiedAt = new Date().toISOString();
          verifiedPayments.set(referenceId, record);
        }
      }
    } catch {
      // Keep existing status
    }
  }

  res.json({
    referenceId,
    status: record?.status || 'pending',
    verifiedByWebhook: Boolean(record?.verifiedByWebhook),
    gatewayOrderId: record?.gatewayOrderId || '',
    gatewayPaymentId: record?.gatewayPaymentId || '',
    utrNumber: record?.utrNumber || '',
    webhookConfigured: Boolean(process.env.PAYMENT_WEBHOOK_SECRET),
    gatewayConfigured: Boolean(razorpayKeyId && razorpayKeySecret),
  });
});

// 6. Safe Fallback Prescription Upload (used only if Firebase Storage bucket rules are not initialized)
app.post('/api/prescriptions/upload', (req, res) => {
  const { fileName, mimeType, base64Data } = req.body ?? {};
  const allowedMimes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  };

  if (!isSafeString(fileName, 180) || typeof mimeType !== 'string' || !allowedMimes[mimeType] || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Only JPG, PNG, WEBP, or PDF prescriptions are accepted.' });
    return;
  }

  const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const fileBuffer = Buffer.from(rawBase64, 'base64');
  if (fileBuffer.length === 0 || fileBuffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Prescription file must be under 5MB.' });
    return;
  }

  const ext = allowedMimes[mimeType];
  const safeStoredName = `rx_${crypto.randomBytes(12).toString('hex')}.${ext}`;
  const targetPath = path.resolve(RX_UPLOAD_DIR, safeStoredName);

  if (!targetPath.startsWith(RX_UPLOAD_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid file destination.' });
    return;
  }

  fs.writeFileSync(targetPath, fileBuffer);
  res.json({
    fileUrl: `/api/prescriptions/file/${safeStoredName}`,
    fileName: fileName.slice(0, 180),
    storageMode: 'server_fallback',
  });
});

app.get('/api/prescriptions/file/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^rx_[a-f0-9]{24}\.(jpg|png|webp|pdf)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid prescription file identifier.' });
    return;
  }
  const targetPath = path.resolve(RX_UPLOAD_DIR, filename);
  if (!targetPath.startsWith(RX_UPLOAD_DIR + path.sep) || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Prescription file not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(targetPath);
});

// 7. Doctor Photo Upload & Serving (fallback when Firebase Storage rules are not initialized)
app.post('/api/doctors/upload-photo', (req, res) => {
  const { fileName, mimeType, base64Data } = req.body ?? {};
  const allowedMimes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };

  if (!isSafeString(fileName, 180) || typeof mimeType !== 'string' || !allowedMimes[mimeType] || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Only JPG, PNG, or WEBP doctor photos are accepted.' });
    return;
  }

  const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const fileBuffer = Buffer.from(rawBase64, 'base64');
  if (fileBuffer.length === 0 || fileBuffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Doctor photo must be under 5MB.' });
    return;
  }

  const ext = allowedMimes[mimeType];
  const safeStoredName = `doc_${crypto.randomBytes(12).toString('hex')}.${ext}`;
  const targetPath = path.resolve(DOCTOR_PHOTO_DIR, safeStoredName);

  if (!targetPath.startsWith(DOCTOR_PHOTO_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid file destination.' });
    return;
  }

  fs.writeFileSync(targetPath, fileBuffer);
  res.json({
    photoUrl: `/api/doctors/photo/${safeStoredName}`,
    storageMode: 'server_fallback',
  });
});

app.get('/api/doctors/photo/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^doc_[a-f0-9]{24}\.(jpg|png|webp)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid doctor photo identifier.' });
    return;
  }
  const targetPath = path.resolve(DOCTOR_PHOTO_DIR, filename);
  if (!targetPath.startsWith(DOCTOR_PHOTO_DIR + path.sep) || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Doctor photo not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(targetPath);
});

// 8. Store Hero & Gallery Photo Upload & Serving (fallback when Firebase Storage rules are not initialized)
app.post('/api/store-media/upload', (req, res) => {
  const { fileName, mimeType, base64Data, folder } = req.body ?? {};
  const allowedMimes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const prefix = folder === 'hero' ? 'hero' : 'gal';

  if (!isSafeString(fileName, 180) || typeof mimeType !== 'string' || !allowedMimes[mimeType] || typeof base64Data !== 'string') {
    res.status(400).json({ error: 'Only JPG, PNG, or WEBP store photos are accepted.' });
    return;
  }

  const rawBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const fileBuffer = Buffer.from(rawBase64, 'base64');
  if (fileBuffer.length === 0 || fileBuffer.length > 10 * 1024 * 1024) {
    res.status(400).json({ error: 'Store photo must be under 10MB.' });
    return;
  }

  const ext = allowedMimes[mimeType];
  const safeStoredName = `${prefix}_${crypto.randomBytes(12).toString('hex')}.${ext}`;
  const targetPath = path.resolve(STORE_MEDIA_DIR, safeStoredName);

  if (!targetPath.startsWith(STORE_MEDIA_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid file destination.' });
    return;
  }

  fs.writeFileSync(targetPath, fileBuffer);
  res.json({
    imageUrl: `/api/store-media/file/${safeStoredName}`,
    storageMode: 'server_fallback',
  });
});

app.get('/api/store-media/file/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  if (!/^(hero|gal)_[a-f0-9]{24}\.(jpg|png|webp)$/.test(filename)) {
    res.status(400).json({ error: 'Invalid store photo identifier.' });
    return;
  }
  const targetPath = path.resolve(STORE_MEDIA_DIR, filename);
  if (!targetPath.startsWith(STORE_MEDIA_DIR + path.sep) || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'Store photo not found.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(targetPath);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Dev Medicine Store Bahanaga server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
