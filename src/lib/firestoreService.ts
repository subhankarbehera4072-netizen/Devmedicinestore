import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType, storage } from './firebase';
import { ASSETS } from '../types';
import type {
  Appointment,
  Batch,
  Bill,
  Category,
  Delivery,
  DeliveryStaff,
  Doctor,
  DoctorSchedule,
  Expense,
  Medicine,
  Order,
  OrderItem,
  OrderTracking,
  PaymentRequest,
  Prescription,
  Purchase,
  StoreSettings,
  Supplier,
  UserProfile,
} from '../types';
import { buildUpiIntentUrl, cleanStr, generateCode, isExpiredDate, todayISO } from './utils';

export async function listCollection<T extends { id: string }>(
  colName: string,
  maxDocs = 100
): Promise<T[]> {
  try {
    const q = query(collection(db, colName), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function listScopedCollection<T extends { id: string }>(
  colName: string,
  field: string,
  value: string,
  maxDocs = 100
): Promise<T[]> {
  try {
    const q = query(collection(db, colName), where(field, '==', value), limit(maxDocs));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colName);
  }
}

export async function createDocument(colName: string, data: Record<string, unknown>, customId?: string): Promise<string> {
  const refDoc = customId ? doc(db, colName, customId) : doc(collection(db, colName));
  try {
    await setDoc(refDoc, {
      ...data,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return refDoc.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colName}/${refDoc.id}`);
  }
}

export async function updateDocument(colName: string, id: string, data: Record<string, unknown>): Promise<void> {
  try {
    await updateDoc(doc(db, colName, id), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colName}/${id}`);
  }
}

export async function removeDocument(colName: string, id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${id}`);
  }
}

export async function saveStoreSettings(settings: Omit<StoreSettings, 'updatedAt'>): Promise<void> {
  try {
    await setDoc(doc(db, 'storeSettings', 'main'), {
      ...settings,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'storeSettings/main');
  }
}

export async function loadStoreSettings(): Promise<StoreSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'storeSettings', 'main'));
    return snap.exists() ? (snap.data() as StoreSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'storeSettings/main');
  }
}

const ADMIN_EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

export async function checkIsAuthorizedAdminEmail(rawEmail: string): Promise<boolean> {
  const emailKey = rawEmail.trim().toLowerCase();
  if (!emailKey) return false;
  if (emailKey === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  if (!ADMIN_EMAIL_REGEX.test(emailKey)) {
    return false;
  }
  try {
    const snap = await getDoc(doc(db, 'adminEmails', emailKey));
    if (!snap.exists()) return false;
    const data = snap.data() as { active?: boolean };
    return data.active === true;
  } catch {
    return false;
  }
}

export async function addDelegatedAdminEmail(params: {
  email: string;
  name: string;
  addedBy: string;
}): Promise<void> {
  const emailKey = params.email.trim().toLowerCase();
  if (!ADMIN_EMAIL_REGEX.test(emailKey) || emailKey.length > 160) {
    throw new Error('Please enter a valid email address (for example: pharmacist@gmail.com).');
  }
  if (emailKey === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('This email is already the permanent Primary Store Owner.');
  }
  const cleanName = cleanStr(params.name, 120) || emailKey.split('@')[0] || 'Store Admin';
  const cleanAddedBy = cleanStr(params.addedBy || BOOTSTRAPPED_ADMIN_EMAIL, 160);
  const refDoc = doc(db, 'adminEmails', emailKey);
  try {
    const existing = await getDoc(refDoc);
    if (existing.exists()) {
      await updateDoc(refDoc, {
        name: cleanName,
        active: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(refDoc, {
        email: emailKey,
        name: cleanName,
        addedBy: cleanAddedBy,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `adminEmails/${emailKey}`);
  }
}

export async function toggleDelegatedAdminEmail(emailKey: string, active: boolean): Promise<void> {
  const normalized = emailKey.trim().toLowerCase();
  try {
    await updateDoc(doc(db, 'adminEmails', normalized), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adminEmails/${normalized}`);
  }
}

export async function removeDelegatedAdminEmail(emailKey: string): Promise<void> {
  const normalized = emailKey.trim().toLowerCase();
  try {
    await deleteDoc(doc(db, 'adminEmails', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adminEmails/${normalized}`);
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

async function prepareImageForUpload(
  file: File,
  maxDimension = 1200,
  quality = 0.82,
  maxChars = 280000
): Promise<{ base64Data: string; mimeType: string; fileName: string; blob?: Blob }> {
  const safeBase =
    cleanStr(file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._-]/g, '_'), 100) || 'photo';

  // Compress & normalize any browser-decodable image (including large mobile camera shots) to crisp portable JPEG
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('decode_failed'));
          el.src = objectUrl;
        });

        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;

        const renderAt = (dim: number, q: number): string => {
          let width = naturalW;
          let height = naturalH;
          if (width > dim || height > dim) {
            if (width >= height) {
              height = Math.max(1, Math.round((height * dim) / width));
              width = dim;
            } else {
              width = Math.max(1, Math.round((width * dim) / height));
              height = dim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '';
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          return canvas.toDataURL('image/jpeg', q);
        };

        const steps: Array<[number, number]> = [
          [maxDimension, quality],
          [Math.min(maxDimension, 1000), 0.72],
          [Math.min(maxDimension, 840), 0.62],
          [Math.min(maxDimension, 680), 0.52],
          [540, 0.45],
        ];

        let bestDataUrl = '';
        for (const [dim, q] of steps) {
          const candidate = renderAt(dim, q);
          if (candidate.startsWith('data:image/jpeg;base64,')) {
            bestDataUrl = candidate;
            if (candidate.length <= maxChars) {
              break;
            }
          }
        }

        if (bestDataUrl) {
          return {
            base64Data: bestDataUrl,
            mimeType: 'image/jpeg',
            fileName: `${safeBase}.jpg`,
          };
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      // Fall back to reading raw file if canvas conversion is unavailable
    }
  }

  const rawType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  const fallbackMime =
    rawType === 'image/jpeg' || rawType === 'image/png' || rawType === 'image/webp'
      ? rawType
      : 'image/jpeg';
  const base64Data = await readFileAsDataUrl(file);
  return {
    base64Data,
    mimeType: fallbackMime,
    fileName: `${safeBase}.${fallbackMime === 'image/png' ? 'png' : fallbackMime === 'image/webp' ? 'webp' : 'jpg'}`,
  };
}

async function tryUploadToFirebaseStorage(
  storagePath: string,
  file: File,
  contentType: string,
  timeoutMs = 2500
): Promise<string | null> {
  try {
    const storageRef = ref(storage, storagePath);
    const url = await Promise.race<string>([
      uploadBytes(storageRef, file, { contentType }).then(() => getDownloadURL(storageRef)),
      new Promise<string>((_, reject) => setTimeout(() => reject(new Error('storage_timeout')), timeoutMs)),
    ]);
    return url || null;
  } catch {
    return null;
  }
}

export async function uploadPrescriptionFile(
  uid: string,
  file: File
): Promise<{ fileUrl: string; fileName: string; storageMode: 'firebase_storage' | 'portable_cloud' | 'server_fallback' }> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  let mimeType = isPdf ? 'application/pdf' : file.type || 'image/jpeg';
  let fileName = cleanStr(file.name.replace(/[^a-zA-Z0-9._-]/g, '_'), 160) || (isPdf ? 'prescription.pdf' : 'prescription.jpg');
  let base64Data: string;

  if (isPdf) {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('PDF prescription must be smaller than 5MB.');
    }
    base64Data = await readFileAsDataUrl(file);
  } else {
    const prepared = await prepareImageForUpload(file, 1100, 0.78, 280000);
    base64Data = prepared.base64Data;
    mimeType = prepared.mimeType;
    fileName = prepared.fileName;
  }

  const storageUrl = await tryUploadToFirebaseStorage(`prescriptions/${uid}/${Date.now()}_${fileName}`, file, mimeType);
  if (storageUrl) {
    return { fileUrl: storageUrl, fileName, storageMode: 'firebase_storage' };
  }

  if (!isPdf && base64Data.length <= 340000) {
    return { fileUrl: base64Data, fileName, storageMode: 'portable_cloud' };
  }

  try {
    const res = await fetch('/api/prescriptions/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, mimeType, base64Data }),
    });
    const text = await res.text();
    const json = JSON.parse(text) as { fileUrl?: string; fileName?: string; error?: string };
    if (res.ok && json.fileUrl) {
      return { fileUrl: json.fileUrl, fileName: json.fileName || fileName, storageMode: 'server_fallback' };
    }
  } catch {
    // Static host without backend API
  }

  if (base64Data.length <= 340000) {
    return { fileUrl: base64Data, fileName, storageMode: 'portable_cloud' };
  }
  throw new Error('Please upload a clear photo (JPG/PNG) of your prescription.');
}

export async function uploadDoctorPhoto(
  file: File
): Promise<{ photoUrl: string; storageMode: 'firebase_storage' | 'portable_cloud' }> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Selected photo is too large (max 20MB).');
  }
  const prepared = await prepareImageForUpload(file, 760, 0.8, 240000);

  const storageUrl = await tryUploadToFirebaseStorage(
    `doctors/${Date.now()}_${prepared.fileName}`,
    file,
    prepared.mimeType
  );
  if (storageUrl) {
    return { photoUrl: storageUrl, storageMode: 'firebase_storage' };
  }

  if (prepared.base64Data.length > 340000) {
    throw new Error('Doctor photo is too large after compression. Please choose a smaller JPG/PNG image.');
  }
  return { photoUrl: prepared.base64Data, storageMode: 'portable_cloud' };
}

export async function uploadStorePhoto(
  file: File,
  folder: 'hero' | 'gallery'
): Promise<{ imageUrl: string; storageMode: 'firebase_storage' | 'portable_cloud' }> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('Selected photo is too large (max 20MB).');
  }
  const maxDim = folder === 'hero' ? 1200 : 1080;
  const prepared = await prepareImageForUpload(file, maxDim, 0.8, 280000);

  const storageUrl = await tryUploadToFirebaseStorage(
    `store-media/${folder}/${Date.now()}_${prepared.fileName}`,
    file,
    prepared.mimeType
  );
  if (storageUrl) {
    return { imageUrl: storageUrl, storageMode: 'firebase_storage' };
  }

  if (prepared.base64Data.length > 340000) {
    throw new Error('Photo is too large after compression. Please choose a clearer JPG/PNG photo.');
  }
  return { imageUrl: prepared.base64Data, storageMode: 'portable_cloud' };
}

export async function submitPrescriptionRecord(params: {
  customerUid: string;
  customerName: string;
  customerPhone: string;
  fileUrl: string;
  fileName: string;
  notes?: string;
  orderId?: string;
}): Promise<string> {
  const rxRef = doc(collection(db, 'prescriptions'));
  const notifRef = doc(collection(db, 'notifications'));
  try {
    const batch = writeBatch(db);
    const payload: Record<string, unknown> = {
      customerUid: params.customerUid,
      customerName: cleanStr(params.customerName, 120),
      customerPhone: cleanStr(params.customerPhone, 20),
      fileUrl: cleanStr(params.fileUrl, 350000),
      fileName: cleanStr(params.fileName, 200),
      status: 'pending_review',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.notes?.trim()) payload.notes = cleanStr(params.notes, 500);
    if (params.orderId?.trim()) payload.orderId = cleanStr(params.orderId, 128);

    batch.set(rxRef, payload);
    batch.set(notifRef, {
      type: 'prescription',
      title: 'New Prescription Uploaded',
      message: `${cleanStr(params.customerName, 80)} uploaded prescription (${cleanStr(params.fileName, 80)}) for pharmacist review.`,
      referenceId: rxRef.id,
      customerUid: params.customerUid,
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return rxRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `prescriptions/${rxRef.id}`);
  }
}

export interface BookAppointmentResult {
  appointmentId: string;
  tokenNumber: number;
  tokenCode: string;
  doctorName: string;
  doctorQualification: string;
  doctorSpecialization: string;
  visitDate: string;
  timeSlot: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  symptoms?: string;
  consultationFee: number;
  paymentMethod: 'upi' | 'clinic';
  paymentRequestId?: string;
  upiIntentUrl?: string;
  gatewayOrderId?: string;
  upiPayerName?: string;
  utrNumber?: string;
  bookedAt: string;
  whatsapp: {
    apiConfigured: boolean;
    adminStatus: string;
    customerStatus: string;
    adminWhatsappUrl: string;
    customerWhatsappUrl: string;
  };
}

export async function bookDoctorAppointmentAtomic(params: {
  doctor: Doctor;
  schedule: DoctorSchedule;
  timeSlot: string;
  patientUid: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  symptoms?: string;
  paymentMethod: 'upi' | 'clinic';
  upiPayerName?: string;
  utrNumber?: string;
  settings: StoreSettings;
}): Promise<BookAppointmentResult> {
  const schedRef = doc(db, 'doctorSchedules', params.schedule.id);
  const apptRef = doc(collection(db, 'appointments'));
  const notifRef = doc(collection(db, 'notifications'));
  const bookedAt = new Date().toISOString();

  const cleanPayerName = params.paymentMethod === 'upi' ? cleanStr(params.upiPayerName, 120) : '';
  const cleanUtr =
    params.paymentMethod === 'upi'
      ? cleanStr((params.utrNumber || '').replace(/\s+/g, '').toUpperCase(), 64)
      : '';

  let paymentRequestId: string | undefined;
  let upiIntentUrl: string | undefined;
  let gatewayOrderId: string | undefined;
  let payRef: ReturnType<typeof doc> | null = null;

  if (params.paymentMethod === 'upi' && params.doctor.consultationFee > 0) {
    payRef = doc(collection(db, 'paymentRequests'));
    paymentRequestId = payRef.id;
    try {
      const gwRes = await fetch('/api/payments/create-upi-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceId: paymentRequestId,
          referenceType: 'appointment',
          amount: params.doctor.consultationFee,
          upiId: params.settings.upiId,
          merchantName: params.settings.upiMerchantName,
          note: `Doctor Appointment ${params.doctor.name}`,
        }),
      });
      if (gwRes.ok) {
        const gwJson = (await gwRes.json()) as { upiIntentUrl?: string; gatewayOrderId?: string };
        upiIntentUrl = gwJson.upiIntentUrl;
        gatewayOrderId = gwJson.gatewayOrderId;
      }
    } catch {
      // Fallback intent builder below
    }

    if (!upiIntentUrl) {
      upiIntentUrl = buildUpiIntentUrl({
        upiId: params.settings.upiId,
        merchantName: params.settings.upiMerchantName,
        amount: params.doctor.consultationFee,
        note: `Doctor Appointment ${params.doctor.name}`,
        txRef: paymentRequestId,
      });
    }
  }

  let tokenNumber = 1;
  let tokenCode = 'T-001';

  try {
    await runTransaction(db, async (tx) => {
      const schedSnap = await tx.get(schedRef);
      if (!schedSnap.exists()) {
        throw new Error('Selected doctor schedule is no longer available.');
      }
      const schedData = schedSnap.data() as DoctorSchedule;
      if (schedData.status !== 'scheduled') {
        throw new Error('This doctor visiting schedule is closed.');
      }
      if (schedData.bookedTokens >= schedData.maxTokens) {
        throw new Error('All tokens for this doctor visit are booked.');
      }

      tokenNumber = schedData.bookedTokens + 1;
      const dateTag = schedData.visitDate.replace(/-/g, '').slice(-4);
      tokenCode = `T-${dateTag}-${String(tokenNumber).padStart(3, '0')}`;

      tx.update(schedRef, {
        bookedTokens: tokenNumber,
        updatedAt: serverTimestamp(),
      });

      const apptPayload: Record<string, unknown> = {
        doctorId: params.doctor.id,
        doctorName: cleanStr(params.doctor.name, 120),
        scheduleId: params.schedule.id,
        visitDate: params.schedule.visitDate,
        timeSlot: cleanStr(params.timeSlot, 40),
        tokenNumber,
        tokenCode,
        patientUid: params.patientUid,
        patientName: cleanStr(params.patientName, 120),
        patientPhone: cleanStr(params.patientPhone, 20),
        consultationFee: params.doctor.consultationFee,
        paymentMethod: params.paymentMethod,
        paymentStatus: 'pending',
        status: 'booked',
        whatsappAdminStatus: 'pending',
        whatsappCustomerStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (paymentRequestId) {
        apptPayload.paymentRequestId = paymentRequestId;
      }
      if (cleanPayerName) {
        apptPayload.upiPayerName = cleanPayerName;
      }
      if (cleanUtr) {
        apptPayload.utrNumber = cleanUtr;
      }
      if (typeof params.patientAge === 'number' && params.patientAge > 0) {
        apptPayload.patientAge = params.patientAge;
      }
      if (params.symptoms?.trim()) {
        apptPayload.symptoms = cleanStr(params.symptoms, 500);
      }

      tx.set(apptRef, apptPayload);

      if (payRef && paymentRequestId && upiIntentUrl) {
        const payPayload: Record<string, unknown> = {
          referenceType: 'appointment',
          referenceId: apptRef.id,
          customerUid: params.patientUid,
          customerName: cleanStr(params.patientName, 120),
          customerPhone: cleanStr(params.patientPhone, 20),
          amount: Number(params.doctor.consultationFee.toFixed(2)),
          upiId: cleanStr(params.settings.upiId, 120),
          merchantName: cleanStr(params.settings.upiMerchantName, 120),
          upiIntentUrl: cleanStr(upiIntentUrl, 600),
          status: 'pending',
          verifiedByWebhook: false,
          notes: cleanStr(
            `Appointment ${tokenCode} - ${params.doctor.name}${cleanPayerName ? ` | Payer: ${cleanPayerName}` : ''}`,
            300
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (cleanPayerName) {
          payPayload.upiPayerName = cleanPayerName;
        }
        if (cleanUtr) {
          payPayload.utrNumber = cleanUtr;
        }
        if (gatewayOrderId) {
          payPayload.gatewayOrderId = cleanStr(gatewayOrderId, 128);
        }
        tx.set(payRef, payPayload);
      }

      const payText =
        params.paymentMethod === 'upi'
          ? `UPI Online${cleanPayerName ? ` · Payer: ${cleanPayerName}` : ''}${cleanUtr ? ` · UTR: ${cleanUtr}` : ''}`
          : 'Pay at Clinic';
      tx.set(notifRef, {
        type: 'appointment',
        title: cleanStr(`New Appointment ${tokenCode}`, 140),
        message: cleanStr(
          `${cleanStr(params.patientName, 60)} (${cleanStr(params.patientPhone, 16)}) booked ${cleanStr(params.doctor.name, 60)} on ${params.schedule.visitDate} (${params.timeSlot}) · ${payText}.`,
          400
        ),
        referenceId: apptRef.id,
        customerUid: params.patientUid,
        read: false,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `appointments/${apptRef.id}`);
  }

  // Build guaranteed local fallback WhatsApp URL to store owner
  const rawAdminDigits = (params.settings.whatsappAdminNumber || params.settings.phone || '917498657721').replace(/\D/g, '');
  const adminWaPhone = rawAdminDigits.length === 10 ? `91${rawAdminDigits}` : rawAdminDigits || '917498657721';
  const payLabel = params.paymentMethod === 'upi' ? 'UPI Online Payment' : 'Pay at Clinic (Cash)';
  const fallbackAdminText = [
    `*New Doctor Appointment - ${params.settings.storeName}*`,
    `Token No: ${tokenCode}`,
    `Doctor: ${params.doctor.name}`,
    `Date & Slot: ${params.schedule.visitDate} (${params.timeSlot})`,
    `Patient Name: ${params.patientName}`,
    `Mobile: ${params.patientPhone}`,
    params.patientAge ? `Age: ${params.patientAge} yrs` : '',
    params.symptoms?.trim() ? `Symptoms / Note: ${params.symptoms.trim()}` : '',
    `Consultation Fee: Rs.${params.doctor.consultationFee}`,
    `Payment Option: ${payLabel}`,
    cleanPayerName ? `Paid By (UPI Name): ${cleanPayerName}` : '',
    cleanUtr ? `UTR / Ref No: ${cleanUtr}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let whatsapp = {
    apiConfigured: false,
    adminStatus: 'click_to_chat_fallback',
    customerStatus: 'click_to_chat_fallback',
    adminWhatsappUrl: `https://wa.me/${adminWaPhone}?text=${encodeURIComponent(fallbackAdminText)}`,
    customerWhatsappUrl: '',
  };

  try {
    const res = await fetch('/api/notifications/appointment-whatsapp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storeName: params.settings.storeName,
        doctorName: params.doctor.name,
        visitDate: params.schedule.visitDate,
        timeSlot: params.timeSlot,
        tokenCode,
        patientName: params.patientName,
        patientPhone: params.patientPhone,
        patientAge: params.patientAge,
        symptoms: params.symptoms,
        paymentMethod: params.paymentMethod,
        upiPayerName: cleanPayerName || undefined,
        utrNumber: cleanUtr || undefined,
        adminPhone: adminWaPhone,
        consultationFee: params.doctor.consultationFee,
      }),
    });
    if (res.ok) {
      const apiData = (await res.json()) as typeof whatsapp;
      whatsapp = {
        ...whatsapp,
        ...apiData,
        adminWhatsappUrl: apiData.adminWhatsappUrl || whatsapp.adminWhatsappUrl,
      };
    }
  } catch {
    // Keep guaranteed fallback WhatsApp URL
  }

  // Only sync whatsapp status back to Firestore when signed in (guest creates are write-once for security)
  if (!params.patientUid.startsWith('guest_')) {
    try {
      await updateDoc(apptRef, {
        whatsappAdminStatus: cleanStr(whatsapp.adminStatus, 60),
        whatsappCustomerStatus: cleanStr(whatsapp.customerStatus, 60),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking status sync
    }
  }

  return {
    appointmentId: apptRef.id,
    tokenNumber,
    tokenCode,
    doctorName: params.doctor.name,
    doctorQualification: params.doctor.qualification,
    doctorSpecialization: params.doctor.specialization,
    visitDate: params.schedule.visitDate,
    timeSlot: params.timeSlot,
    patientName: params.patientName,
    patientPhone: params.patientPhone,
    patientAge: params.patientAge,
    symptoms: params.symptoms,
    consultationFee: params.doctor.consultationFee,
    paymentMethod: params.paymentMethod,
    paymentRequestId,
    upiIntentUrl,
    gatewayOrderId,
    upiPayerName: cleanPayerName || undefined,
    utrNumber: cleanUtr || undefined,
    bookedAt,
    whatsapp,
  };
}

export async function requestAppointmentCancellation(
  appointmentId: string,
  patientUid: string,
  tokenCode: string,
  reason: string
): Promise<void> {
  const apptRef = doc(db, 'appointments', appointmentId);
  const notifRef = doc(collection(db, 'notifications'));
  try {
    const batch = writeBatch(db);
    batch.update(apptRef, {
      status: 'cancellation_requested',
      cancellationReason: cleanStr(reason || 'Requested by patient', 300),
      updatedAt: serverTimestamp(),
    });
    batch.set(notifRef, {
      type: 'cancellation',
      title: `Cancellation Request (${tokenCode})`,
      message: `Patient requested cancellation for token ${tokenCode}. Reason: ${cleanStr(reason, 200)}`,
      referenceId: appointmentId,
      customerUid: patientUid,
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `appointments/${appointmentId}`);
  }
}

export async function createCustomerOrder(params: {
  customerUid: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  pincode: string;
  items: OrderItem[];
  subtotal: number;
  gstAmount: number;
  deliveryFee: number;
  totalAmount: number;
  requiresPrescription: boolean;
  prescriptionId?: string;
  paymentMethod: 'upi' | 'cod';
  upiPayerName?: string;
  utrNumber?: string;
  settings: StoreSettings;
}): Promise<{
  orderId: string;
  orderNumber: string;
  paymentRequestId?: string;
  upiIntentUrl?: string;
  gatewayOrderId?: string;
  upiPayerName?: string;
  utrNumber?: string;
}> {
  const orderRef = doc(collection(db, 'orders'));
  const notifRef = doc(collection(db, 'notifications'));
  const orderNumber = generateCode('ORD');
  const cleanPayerName = params.paymentMethod === 'upi' ? cleanStr(params.upiPayerName, 120) : '';
  const cleanUtr =
    params.paymentMethod === 'upi'
      ? cleanStr((params.utrNumber || '').replace(/\s+/g, '').toUpperCase(), 64)
      : '';
  let paymentRequestId: string | undefined;
  let upiIntentUrl: string | undefined;
  let gatewayOrderId: string | undefined;

  if (params.paymentMethod === 'upi') {
    const payRef = doc(collection(db, 'paymentRequests'));
    paymentRequestId = payRef.id;

    try {
      const gwRes = await fetch('/api/payments/create-upi-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referenceId: paymentRequestId,
          referenceType: 'order',
          amount: params.totalAmount,
          upiId: params.settings.upiId,
          merchantName: params.settings.upiMerchantName,
          note: `Order ${orderNumber}`,
        }),
      });
      if (gwRes.ok) {
        const gwJson = (await gwRes.json()) as { upiIntentUrl?: string; gatewayOrderId?: string };
        upiIntentUrl = gwJson.upiIntentUrl;
        gatewayOrderId = gwJson.gatewayOrderId;
      }
    } catch {
      // Fallback intent builder below
    }

    if (!upiIntentUrl) {
      upiIntentUrl = buildUpiIntentUrl({
        upiId: params.settings.upiId,
        merchantName: params.settings.upiMerchantName,
        amount: params.totalAmount,
        note: `Order ${orderNumber}`,
        txRef: paymentRequestId,
      });
    }

    try {
      const batch = writeBatch(db);
      const initialStatus = params.requiresPrescription ? 'awaiting_rx_review' : 'placed';
      const initialRxStatus = params.requiresPrescription ? 'pending_review' : 'not_required';
      const itemCount = Math.max(1, params.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0));
      const orderPayload: Record<string, unknown> = {
        orderNumber,
        customerUid: params.customerUid,
        customerName: cleanStr(params.customerName, 120),
        customerPhone: cleanStr(params.customerPhone, 20),
        deliveryAddress: cleanStr(params.deliveryAddress, 400),
        city: cleanStr(params.city || 'Bahanaga', 80),
        pincode: cleanStr(params.pincode || '756042', 12),
        items: params.items.slice(0, 50),
        subtotal: Number(params.subtotal.toFixed(2)),
        gstAmount: Number(params.gstAmount.toFixed(2)),
        deliveryFee: Number(params.deliveryFee.toFixed(2)),
        totalAmount: Number(params.totalAmount.toFixed(2)),
        requiresPrescription: params.requiresPrescription,
        prescriptionStatus: initialRxStatus,
        paymentMethod: 'upi',
        paymentStatus: 'pending',
        paymentRequestId,
        orderStatus: initialStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.prescriptionId) orderPayload.prescriptionId = params.prescriptionId;
      if (cleanPayerName) orderPayload.upiPayerName = cleanPayerName;
      if (cleanUtr) orderPayload.utrNumber = cleanUtr;

      const payPayload: Record<string, unknown> = {
        referenceType: 'order',
        referenceId: orderRef.id,
        customerUid: params.customerUid,
        customerName: cleanStr(params.customerName, 120),
        customerPhone: cleanStr(params.customerPhone, 20),
        amount: Number(params.totalAmount.toFixed(2)),
        upiId: cleanStr(params.settings.upiId, 120),
        merchantName: cleanStr(params.settings.upiMerchantName, 120),
        upiIntentUrl: cleanStr(upiIntentUrl, 600),
        status: 'pending',
        verifiedByWebhook: false,
        notes: cleanStr(
          `Order ${orderNumber}${cleanPayerName ? ` | Payer: ${cleanPayerName}` : ''}`,
          300
        ),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanPayerName) payPayload.upiPayerName = cleanPayerName;
      if (cleanUtr) payPayload.utrNumber = cleanUtr;
      if (gatewayOrderId) payPayload.gatewayOrderId = cleanStr(gatewayOrderId, 128);

      batch.set(orderRef, orderPayload);
      batch.set(doc(db, 'orderTracking', orderNumber), {
        orderNumber,
        orderId: orderRef.id,
        orderStatus: initialStatus,
        paymentMethod: 'upi',
        paymentStatus: 'pending',
        requiresPrescription: params.requiresPrescription,
        prescriptionStatus: initialRxStatus,
        itemCount,
        totalAmount: Number(params.totalAmount.toFixed(2)),
        trackingNote: params.requiresPrescription
          ? 'Order received — pending pharmacist prescription review.'
          : 'Order received — pending store verification.',
        placedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      batch.set(payRef, payPayload);
      const upiProofSuffix =
        cleanPayerName || cleanUtr
          ? `${cleanPayerName ? ` · Payer: ${cleanPayerName}` : ''}${cleanUtr ? ` · UTR: ${cleanUtr}` : ''}`
          : '';
      batch.set(notifRef, {
        type: 'order',
        title: `New Order ${orderNumber}`,
        message: cleanStr(
          `${cleanStr(params.customerName, 60)} placed an order of Rs.${params.totalAmount.toFixed(2)} (UPI${upiProofSuffix}).`,
          400
        ),
        referenceId: orderRef.id,
        customerUid: params.customerUid,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        orderId: orderRef.id,
        orderNumber,
        paymentRequestId,
        upiIntentUrl,
        gatewayOrderId,
        upiPayerName: cleanPayerName || undefined,
        utrNumber: cleanUtr || undefined,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `orders/${orderRef.id}`);
    }
  } else {
    try {
      const batch = writeBatch(db);
      const initialStatus = params.requiresPrescription ? 'awaiting_rx_review' : 'placed';
      const initialRxStatus = params.requiresPrescription ? 'pending_review' : 'not_required';
      const itemCount = Math.max(1, params.items.reduce((sum, i) => sum + Math.max(1, i.quantity), 0));
      const orderPayload: Record<string, unknown> = {
        orderNumber,
        customerUid: params.customerUid,
        customerName: cleanStr(params.customerName, 120),
        customerPhone: cleanStr(params.customerPhone, 20),
        deliveryAddress: cleanStr(params.deliveryAddress, 400),
        city: cleanStr(params.city || 'Bahanaga', 80),
        pincode: cleanStr(params.pincode || '756042', 12),
        items: params.items.slice(0, 50),
        subtotal: Number(params.subtotal.toFixed(2)),
        gstAmount: Number(params.gstAmount.toFixed(2)),
        deliveryFee: Number(params.deliveryFee.toFixed(2)),
        totalAmount: Number(params.totalAmount.toFixed(2)),
        requiresPrescription: params.requiresPrescription,
        prescriptionStatus: initialRxStatus,
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        orderStatus: initialStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.prescriptionId) orderPayload.prescriptionId = params.prescriptionId;

      batch.set(orderRef, orderPayload);
      batch.set(doc(db, 'orderTracking', orderNumber), {
        orderNumber,
        orderId: orderRef.id,
        orderStatus: initialStatus,
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        requiresPrescription: params.requiresPrescription,
        prescriptionStatus: initialRxStatus,
        itemCount,
        totalAmount: Number(params.totalAmount.toFixed(2)),
        trackingNote: params.requiresPrescription
          ? 'Order received — pending pharmacist prescription review.'
          : 'Order received — pending store verification.',
        placedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });
      batch.set(notifRef, {
        type: 'order',
        title: `New Order ${orderNumber}`,
        message: `${cleanStr(params.customerName, 80)} placed a COD order of Rs.${params.totalAmount.toFixed(2)}.`,
        referenceId: orderRef.id,
        customerUid: params.customerUid,
        read: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return { orderId: orderRef.id, orderNumber };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `orders/${orderRef.id}`);
    }
  }
}

export async function lookupOrderTracking(rawOrderNumber: string): Promise<OrderTracking | null> {
  const normalized = rawOrderNumber.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,40}$/.test(normalized)) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'orderTracking', normalized));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as OrderTracking;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `orderTracking/${normalized}`);
  }
}

export async function syncOrderTracking(
  order: Order,
  overrides?: {
    orderStatus?: Order['orderStatus'];
    paymentStatus?: Order['paymentStatus'];
    prescriptionStatus?: Order['prescriptionStatus'];
    deliveryStaffName?: string;
    trackingNote?: string;
  }
): Promise<void> {
  const orderNumber = order.orderNumber.trim().toUpperCase();
  const itemCount = Math.max(
    1,
    (order.items || []).reduce((sum, i) => sum + Math.max(1, i.quantity || 1), 0)
  );
  const placedAt = order.createdAt?.toDate
    ? order.createdAt.toDate().toISOString()
    : new Date().toISOString();

  const payload: Record<string, unknown> = {
    orderNumber,
    orderId: order.id,
    orderStatus: overrides?.orderStatus ?? order.orderStatus,
    paymentMethod: order.paymentMethod,
    paymentStatus: overrides?.paymentStatus ?? order.paymentStatus,
    requiresPrescription: Boolean(order.requiresPrescription),
    prescriptionStatus: overrides?.prescriptionStatus ?? order.prescriptionStatus,
    itemCount,
    totalAmount: Number((order.totalAmount || 0).toFixed(2)),
    deliveryStaffName: cleanStr(overrides?.deliveryStaffName ?? order.deliveryStaffName ?? '', 120),
    trackingNote: cleanStr(overrides?.trackingNote ?? order.deliveryNotes ?? '', 300),
    placedAt,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'orderTracking', orderNumber), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orderTracking/${orderNumber}`);
  }
}

export async function syncMedicineStockFromBatches(medicineId: string): Promise<void> {
  try {
    const q = query(collection(db, 'batches'), where('medicineId', '==', medicineId), limit(100));
    const snap = await getDocs(q);
    let totalActiveStock = 0;
    let nearestExpiry = '';
    let hasExpiredBatch = false;

    for (const d of snap.docs) {
      const b = d.data() as Batch;
      const expired = isExpiredDate(b.expiryDate) || b.status === 'expired';
      if (expired && b.quantity > 0) {
        hasExpiredBatch = true;
      } else if (!expired && b.quantity > 0 && b.status === 'active') {
        totalActiveStock += b.quantity;
        if (!nearestExpiry || b.expiryDate < nearestExpiry) {
          nearestExpiry = b.expiryDate;
        }
      }
    }

    await updateDoc(doc(db, 'medicines', medicineId), {
      availableStock: totalActiveStock,
      nearestExpiry,
      hasExpiredBatch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `medicines/${medicineId}`);
  }
}

export async function assignOrderToDeliveryStaff(order: Order, staff: DeliveryStaff): Promise<string> {
  if (!staff.uid) {
    throw new Error('This delivery staff member must have a linked user account UID before receiving assignments.');
  }
  const deliveryRef = doc(collection(db, 'deliveries'));
  try {
    const batch = writeBatch(db);
    batch.set(deliveryRef, {
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      deliveryAddress: order.deliveryAddress,
      city: order.city || 'Bahanaga',
      pincode: order.pincode || '756042',
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      deliveryStaffUid: staff.uid,
      deliveryStaffName: staff.name,
      status: 'assigned',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'orders', order.id), {
      orderStatus: 'assigned',
      deliveryStaffUid: staff.uid,
      deliveryStaffName: staff.name,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await syncOrderTracking(order, {
      orderStatus: 'assigned',
      deliveryStaffName: staff.name,
      trackingNote: `Assigned to delivery partner ${staff.name}.`,
    }).catch(() => {});
    return deliveryRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `deliveries/${deliveryRef.id}`);
  }
}

export async function updateDeliveryProgress(
  delivery: Delivery,
  nextStatus: Delivery['status'],
  remarks?: string
): Promise<void> {
  const completedAt = nextStatus === 'delivered' ? new Date().toISOString() : undefined;
  try {
    const batch = writeBatch(db);
    const delUpdate: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (remarks !== undefined) delUpdate.remarks = cleanStr(remarks, 300);
    if (completedAt) delUpdate.completedAt = completedAt;
    batch.update(doc(db, 'deliveries', delivery.id), delUpdate);

    if (nextStatus === 'out_for_delivery' || nextStatus === 'delivered') {
      const ordUpdate: Record<string, unknown> = {
        orderStatus: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (remarks !== undefined) ordUpdate.deliveryNotes = cleanStr(remarks, 300);
      if (completedAt) ordUpdate.deliveredAt = completedAt;
      batch.update(doc(db, 'orders', delivery.orderId), ordUpdate);
    }
    await batch.commit();

    if (nextStatus === 'out_for_delivery' || nextStatus === 'delivered') {
      const trackUpdate: Record<string, unknown> = {
        orderStatus: nextStatus,
        trackingNote: cleanStr(
          remarks ||
            (nextStatus === 'out_for_delivery'
              ? `Out for delivery with ${delivery.deliveryStaffName}.`
              : 'Order delivered successfully.'),
          300
        ),
        updatedAt: serverTimestamp(),
      };
      await updateDoc(doc(db, 'orderTracking', delivery.orderNumber.trim().toUpperCase()), trackUpdate).catch(
        () => {}
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `deliveries/${delivery.id}`);
  }
}

export async function initializePharmacyCatalog(adminName: string): Promise<void> {
  const today = todayISO();
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const nextExpiry = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const nearExpiry = new Date(Date.now() + 35 * 86400000).toISOString().slice(0, 10);

  const batch = writeBatch(db);

  // Store Settings
  batch.set(doc(db, 'storeSettings', 'main'), {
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
    updatedAt: serverTimestamp(),
  });

  // Categories
  const cats = [
    { id: 'cat-fever-pain', name: 'Fever & Pain Relief', nameHi: 'बुखार और दर्द निवारक', nameOr: 'ଜ୍ୱର ଓ ଯନ୍ତ୍ରଣା', slug: 'fever-pain-relief', sortOrder: 1 },
    { id: 'cat-cardiac-diabetes', name: 'Diabetes & Cardiac', nameHi: 'मधुमेह और हृदय देखभाल', nameOr: 'ମଧୁମେହ ଓ ହୃଦରୋଗ', slug: 'diabetes-cardiac', sortOrder: 2 },
    { id: 'cat-vitamins', name: 'Vitamins & Wellness', nameHi: 'विटामिन और स्वास्थ्य', nameOr: 'ଭିଟାମିନ୍ ଓ ସ୍ୱାସ୍ଥ୍ୟ', slug: 'vitamins-wellness', sortOrder: 3 },
    { id: 'cat-antibiotics', name: 'Prescription Antibiotics', nameHi: 'एंटीबायोटिक्स (पर्चा आवश्यक)', nameOr: 'ଆଣ୍ଟିବାୟୋଟିକ୍ସ', slug: 'prescription-antibiotics', sortOrder: 4 },
  ];

  // Medicines & Batches
  const meds = [
    {
      id: 'med-dolo-650',
      name: 'Dolo 650mg Tablet',
      genericName: 'Paracetamol 650mg',
      brand: 'Micro Labs',
      categoryId: 'cat-fever-pain',
      categoryName: 'Fever & Pain Relief',
      sku: 'DMS-DOLO650',
      description: 'Trusted antipyretic and analgesic tablet for fever, headache, and mild body pain.',
      dosageForm: 'Tablet',
      packSize: 'Strip of 15 tablets',
      mrp: 34,
      sellingPrice: 30,
      purchasePrice: 21,
      gstRate: 12,
      hsnCode: '30049099',
      requiresPrescription: false,
      availableStock: 120,
      minStockLevel: 20,
      nearestExpiry: nextExpiry,
      imageUrl: ASSETS.medicinesPack,
      batchNo: 'DL65-2601',
    },
    {
      id: 'med-amoxyclav-625',
      name: 'Augmentin 625 Duo Tablet',
      genericName: 'Amoxycillin 500mg + Clavulanic Acid 125mg',
      brand: 'GSK',
      categoryId: 'cat-antibiotics',
      categoryName: 'Prescription Antibiotics',
      sku: 'DMS-AUG625',
      description: 'Broad-spectrum prescription antibiotic. Dispensed strictly after authorized pharmacist verification of a valid doctor prescription.',
      dosageForm: 'Tablet',
      packSize: 'Strip of 10 tablets',
      mrp: 223,
      sellingPrice: 205,
      purchasePrice: 158,
      gstRate: 12,
      hsnCode: '30041030',
      requiresPrescription: true,
      availableStock: 42,
      minStockLevel: 15,
      nearestExpiry: nearExpiry,
      imageUrl: ASSETS.medicinesPack,
      batchNo: 'AG62-2511',
    },
    {
      id: 'med-metformin-500',
      name: 'Glycomet 500 SR Tablet',
      genericName: 'Metformin Hydrochloride 500mg SR',
      brand: 'USV',
      categoryId: 'cat-cardiac-diabetes',
      categoryName: 'Diabetes & Cardiac',
      sku: 'DMS-GLY500',
      description: 'Sustained-release oral antidiabetic therapy for Type 2 diabetes management. Valid prescription required.',
      dosageForm: 'SR Tablet',
      packSize: 'Strip of 20 tablets',
      mrp: 48,
      sellingPrice: 44,
      purchasePrice: 31,
      gstRate: 12,
      hsnCode: '30049099',
      requiresPrescription: true,
      availableStock: 85,
      minStockLevel: 20,
      nearestExpiry: nextExpiry,
      imageUrl: ASSETS.medicinesPack,
      batchNo: 'GL50-2603',
    },
    {
      id: 'med-shelcal-500',
      name: 'Shelcal 500mg Calcium + Vitamin D3',
      genericName: 'Elemental Calcium 500mg + Vitamin D3 250 IU',
      brand: 'Torrent Pharma',
      categoryId: 'cat-vitamins',
      categoryName: 'Vitamins & Wellness',
      sku: 'DMS-SHL500',
      description: 'Daily bone health supplement combining calcium carbonate and vitamin D3 for improved absorption.',
      dosageForm: 'Tablet',
      packSize: 'Strip of 15 tablets',
      mrp: 144,
      sellingPrice: 132,
      purchasePrice: 95,
      gstRate: 12,
      hsnCode: '30045090',
      requiresPrescription: false,
      availableStock: 64,
      minStockLevel: 15,
      nearestExpiry: nextExpiry,
      imageUrl: ASSETS.wellnessCare,
      batchNo: 'SH50-2602',
    },
    {
      id: 'med-ors-electral',
      name: 'Electral ORS Rehydration Powder',
      genericName: 'WHO Formula Oral Rehydration Salts',
      brand: 'FDC',
      categoryId: 'cat-vitamins',
      categoryName: 'Vitamins & Wellness',
      sku: 'DMS-ORS21',
      description: 'WHO-recommended oral rehydration powder to restore fluids and essential electrolytes.',
      dosageForm: 'Powder Sachet',
      packSize: '21.8g Sachet',
      mrp: 22,
      sellingPrice: 20,
      purchasePrice: 14,
      gstRate: 5,
      hsnCode: '30049099',
      requiresPrescription: false,
      availableStock: 10,
      minStockLevel: 15,
      nearestExpiry: nextExpiry,
      imageUrl: ASSETS.wellnessCare,
      batchNo: 'EL21-2605',
    },
    {
      id: 'med-pan-d',
      name: 'Pan-D Capsule PR',
      genericName: 'Pantoprazole 40mg + Domperidone 30mg',
      brand: 'Alkem',
      categoryId: 'cat-fever-pain',
      categoryName: 'Fever & Pain Relief',
      sku: 'DMS-PAND',
      description: 'Acid reflux and gastroesophageal relief capsule. Pharmacist verification required for dispensing.',
      dosageForm: 'Capsule',
      packSize: 'Strip of 15 capsules',
      mrp: 215,
      sellingPrice: 196,
      purchasePrice: 142,
      gstRate: 12,
      hsnCode: '30049099',
      requiresPrescription: true,
      availableStock: 55,
      minStockLevel: 15,
      nearestExpiry: nextExpiry,
      imageUrl: ASSETS.medicinesPack,
      batchNo: 'PD40-2604',
    },
  ];

  // Collect deterministic starter writes and skip documents that already exist
  // so createdAt immutability rules are never violated on re-runs.
  const starterWrites: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

  for (const c of cats) {
    const { id, ...catData } = c;
    starterWrites.push({
      ref: doc(db, 'categories', id),
      data: {
        ...catData,
        description: `Verified ${c.name} range stocked at Dev Medicine Store Bahanaga.`,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  starterWrites.push({
    ref: doc(db, 'suppliers', 'sup-odisha-pharma'),
    data: {
      name: 'Balasore Pharma Distributors Pvt. Ltd.',
      contactPerson: 'Rakesh Mohanty',
      phone: '9437123456',
      email: 'orders@balasorepharma.in',
      gstin: '21AABCB1234D1Z2',
      drugLicenseNo: 'OD-BLS-W-2026-88',
      address: 'Station Square, Balasore, Odisha 756001',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });

  for (const m of meds) {
    const { id, batchNo, ...medDoc } = m;
    starterWrites.push({
      ref: doc(db, 'medicines', id),
      data: {
        ...medDoc,
        hasExpiredBatch: false,
        supplierId: 'sup-odisha-pharma',
        supplierName: 'Balasore Pharma Distributors Pvt. Ltd.',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    starterWrites.push({
      ref: doc(db, 'batches', `batch-${id}`),
      data: {
        medicineId: id,
        medicineName: m.name,
        batchNumber: batchNo,
        expiryDate: m.nearestExpiry,
        purchasePrice: m.purchasePrice,
        sellingPrice: m.sellingPrice,
        quantity: m.availableStock,
        initialQuantity: m.availableStock,
        supplierId: 'sup-odisha-pharma',
        supplierName: 'Balasore Pharma Distributors Pvt. Ltd.',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  starterWrites.push(
    {
      ref: doc(db, 'doctors', 'doc-dr-das'),
      data: {
        name: 'Dr. Satyabrata Das',
        qualification: 'MBBS, MD (General Medicine)',
        specialization: 'General Physician & Diabetology',
        registrationNo: 'OCMR-18422',
        experienceYears: 14,
        consultationFee: 300,
        bio: 'Senior general physician consulting patients in Bahanaga and Balasore for internal medicine, hypertension, fever, and diabetes management.',
        photoUrl: ASSETS.doctorMale,
        verified: true,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'doctors', 'doc-dr-patra'),
      data: {
        name: 'Dr. Snigdha Patra',
        qualification: 'MBBS, DCH (Pediatrics)',
        specialization: 'Child Specialist & Family Health',
        registrationNo: 'OCMR-22915',
        experienceYears: 9,
        consultationFee: 350,
        bio: 'Verified pediatric and family health consultant specializing in child nutrition, immunization advice, and seasonal respiratory care.',
        photoUrl: ASSETS.doctorFemale,
        verified: true,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'doctorSchedules', 'sched-das-today'),
      data: {
        doctorId: 'doc-dr-das',
        doctorName: 'Dr. Satyabrata Das',
        visitDate: today,
        startTime: '10:00 AM',
        endTime: '02:00 PM',
        maxTokens: 30,
        bookedTokens: 0,
        timeSlots: ['10:00 AM - 11:00 AM', '11:00 AM - 12:00 PM', '12:00 PM - 01:00 PM', '01:00 PM - 02:00 PM'],
        status: 'scheduled',
        notes: 'Morning OPD clinic at Dev Medicine Store Bahanaga.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      ref: doc(db, 'doctorSchedules', 'sched-patra-tomorrow'),
      data: {
        doctorId: 'doc-dr-patra',
        doctorName: 'Dr. Snigdha Patra',
        visitDate: tomorrow,
        startTime: '04:00 PM',
        endTime: '08:00 PM',
        maxTokens: 25,
        bookedTokens: 0,
        timeSlots: ['04:00 PM - 05:00 PM', '05:00 PM - 06:00 PM', '06:00 PM - 07:00 PM', '07:00 PM - 08:00 PM'],
        status: 'scheduled',
        notes: 'Evening pediatric & family consultation visit.',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    }
  );

  try {
    const existingSnaps = await Promise.all(starterWrites.map((w) => getDoc(w.ref)));
    starterWrites.forEach((w, idx) => {
      if (!existingSnaps[idx].exists()) {
        batch.set(w.ref, w.data);
      }
    });

    batch.set(doc(db, 'notifications', `init-${Date.now()}`), {
      type: 'order',
      title: 'Store Catalog Initialized',
      message: `Starter categories, medicines, batches, and doctor schedules initialized by ${cleanStr(adminName, 80)}.`,
      customerUid: 'admin-init',
      read: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch-init');
  }
}

export type {
  Appointment,
  Batch,
  Bill,
  Category,
  Delivery,
  DeliveryStaff,
  Doctor,
  DoctorSchedule,
  Expense,
  Medicine,
  Order,
  PaymentRequest,
  Prescription,
  Purchase,
  Supplier,
  UserProfile,
};

export { orderBy };
