import type { Timestamp } from 'firebase/firestore';
import storeLogoImg from './assets/images/store_logo_1796815070828.jpg';
import heroPharmacyImg from './assets/images/hero_pharmacy_storefront_1796812982395.jpg';
import doctorMaleImg from './assets/images/doctor_portrait_male_1796812982737.jpg';
import doctorFemaleImg from './assets/images/doctor_portrait_female_1796812983324.jpg';
import medicinesPackImg from './assets/images/category_medicines_pack_1796812984126.jpg';
import wellnessCareImg from './assets/images/category_wellness_care_1796812983931.jpg';

export type Language = 'en' | 'hi' | 'or';
export type UserRole = 'customer' | 'delivery' | 'admin';

export const ASSETS = {
  storeLogo: storeLogoImg,
  heroPharmacy: heroPharmacyImg,
  doctorMale: doctorMaleImg,
  doctorFemale: doctorFemaleImg,
  medicinesPack: medicinesPackImg,
  wellnessCare: wellnessCareImg,
} as const;

const LEGACY_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/store_logo_1796815070828.jpg': storeLogoImg,
  '/src/assets/images/hero_pharmacy_storefront_1796812982395.jpg': heroPharmacyImg,
  '/src/assets/images/doctor_portrait_male_1796812982737.jpg': doctorMaleImg,
  '/src/assets/images/doctor_portrait_female_1796812983324.jpg': doctorFemaleImg,
  '/src/assets/images/category_medicines_pack_1796812984126.jpg': medicinesPackImg,
  '/src/assets/images/category_wellness_care_1796812983931.jpg': wellnessCareImg,
};

export function resolveBundledAsset(url?: string): string {
  if (!url) return '';
  return LEGACY_ASSET_MAP[url.trim()] || url;
}

export interface UserProfile {
  id: string;
  uid: string;
  name: string;
  email: string;
  phone?: string;
  address?: string;
  city?: string;
  pincode?: string;
  role: UserRole;
  language?: Language;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AdminEmailGrant {
  id: string;
  email: string;
  name: string;
  addedBy: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Category {
  id: string;
  name: string;
  nameHi?: string;
  nameOr?: string;
  slug: string;
  description?: string;
  sortOrder: number;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Medicine {
  id: string;
  name: string;
  genericName?: string;
  brand?: string;
  categoryId: string;
  categoryName: string;
  sku?: string;
  description?: string;
  dosageForm?: string;
  packSize?: string;
  mrp: number;
  sellingPrice: number;
  purchasePrice?: number;
  gstRate: number;
  hsnCode?: string;
  requiresPrescription: boolean;
  availableStock: number;
  minStockLevel: number;
  nearestExpiry?: string;
  hasExpiredBatch?: boolean;
  supplierId?: string;
  supplierName?: string;
  imageUrl?: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Batch {
  id: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  purchasePrice: number;
  sellingPrice: number;
  quantity: number;
  initialQuantity?: number;
  supplierId?: string;
  supplierName?: string;
  status: 'active' | 'expired' | 'depleted';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Doctor {
  id: string;
  name: string;
  qualification: string;
  specialization: string;
  registrationNo?: string;
  experienceYears?: number;
  consultationFee: number;
  bio?: string;
  photoUrl?: string;
  nextVisitDate?: string;
  dailyVisit?: boolean;
  verified: boolean;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DoctorSchedule {
  id: string;
  doctorId: string;
  doctorName: string;
  visitDate: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  maxTokens: number;
  bookedTokens: number;
  timeSlots: string[];
  status: 'scheduled' | 'completed' | 'cancelled';
  dailyVisit?: boolean;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Appointment {
  id: string;
  doctorId: string;
  doctorName: string;
  scheduleId: string;
  visitDate: string;
  timeSlot: string;
  tokenNumber: number;
  tokenCode: string;
  patientUid: string;
  patientName: string;
  patientPhone: string;
  patientAge?: number;
  symptoms?: string;
  consultationFee: number;
  paymentMethod?: 'upi' | 'clinic';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cancelled';
  paymentRequestId?: string;
  upiPayerName?: string;
  utrNumber?: string;
  status: 'booked' | 'checked_in' | 'in_consultation' | 'completed' | 'cancellation_requested' | 'cancelled';
  cancellationReason?: string;
  whatsappAdminStatus?: string;
  whatsappCustomerStatus?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Prescription {
  id: string;
  customerUid: string;
  customerName: string;
  customerPhone?: string;
  fileUrl: string;
  fileName: string;
  notes?: string;
  orderId?: string;
  status: 'pending_review' | 'approved' | 'rejected';
  pharmacistNotes?: string;
  reviewedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrderItem {
  medicineId: string;
  name: string;
  packSize?: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  total: number;
  requiresPrescription: boolean;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerUid: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city?: string;
  pincode?: string;
  items: OrderItem[];
  subtotal: number;
  gstAmount: number;
  deliveryFee: number;
  discount?: number;
  totalAmount: number;
  requiresPrescription: boolean;
  prescriptionId?: string;
  prescriptionStatus: 'not_required' | 'pending_review' | 'approved' | 'rejected';
  paymentMethod: 'upi' | 'cod';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cancelled';
  paymentRequestId?: string;
  upiPayerName?: string;
  utrNumber?: string;
  orderStatus:
    | 'placed'
    | 'awaiting_rx_review'
    | 'confirmed'
    | 'packed'
    | 'assigned'
    | 'out_for_delivery'
    | 'delivered'
    | 'cancelled';
  deliveryStaffUid?: string;
  deliveryStaffName?: string;
  deliveryNotes?: string;
  deliveredAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrderTracking {
  id: string;
  orderNumber: string;
  orderId: string;
  orderStatus: Order['orderStatus'];
  paymentMethod: Order['paymentMethod'];
  paymentStatus: Order['paymentStatus'];
  requiresPrescription: boolean;
  prescriptionStatus: Order['prescriptionStatus'];
  itemCount: number;
  totalAmount: number;
  deliveryStaffName?: string;
  trackingNote?: string;
  placedAt: string;
  updatedAt?: Timestamp;
}

export interface PaymentRequest {
  id: string;
  referenceType: 'order' | 'appointment' | 'manual_qr' | 'billing';
  referenceId: string;
  customerUid: string;
  customerName: string;
  customerPhone?: string;
  upiPayerName?: string;
  amount: number;
  upiId: string;
  merchantName: string;
  upiIntentUrl?: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  utrNumber?: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  verifiedByWebhook: boolean;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Delivery {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  city?: string;
  pincode?: string;
  totalAmount: number;
  paymentMethod: 'upi' | 'cod';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cancelled';
  deliveryStaffUid: string;
  deliveryStaffName: string;
  status: 'assigned' | 'picked_up' | 'out_for_delivery' | 'delivered' | 'failed';
  remarks?: string;
  completedAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DeliveryStaff {
  id: string;
  uid?: string;
  name: string;
  email: string;
  phone: string;
  vehicleNo?: string;
  zone?: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson?: string;
  phone: string;
  email?: string;
  gstin?: string;
  drugLicenseNo?: string;
  address?: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PurchaseItem {
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  purchasePrice: number;
  sellingPrice: number;
  gstRate: number;
  total: number;
}

export interface Purchase {
  id: string;
  invoiceNo: string;
  supplierId: string;
  supplierName: string;
  purchaseDate: string;
  items: PurchaseItem[];
  subtotal: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: 'pending' | 'paid' | 'partial';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BillItem {
  medicineId: string;
  name: string;
  hsnCode?: string;
  batchNumber?: string;
  quantity: number;
  unitPrice: number;
  gstRate: number;
  taxAmount: number;
  total: number;
}

export interface Bill {
  id: string;
  billNumber: string;
  billType: 'normal' | 'gst';
  customerName: string;
  customerPhone?: string;
  customerGstin?: string;
  items: BillItem[];
  subtotal: number;
  cgstAmount?: number;
  sgstAmount?: number;
  gstAmount: number;
  discount?: number;
  totalAmount: number;
  paymentMethod: 'cash' | 'upi' | 'card';
  paymentStatus: 'pending' | 'paid' | 'failed' | 'cancelled';
  paymentRequestId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Expense {
  id: string;
  title: string;
  category: string;
  amount: number;
  expenseDate: string;
  paymentMode: string;
  vendor?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AppNotification {
  id: string;
  type: 'appointment' | 'order' | 'prescription' | 'cancellation' | 'payment' | 'expiry' | 'low_stock';
  title: string;
  message: string;
  referenceId?: string;
  customerUid: string;
  read: boolean;
  createdAt?: Timestamp;
}

export interface StoreSettings {
  storeName: string;
  tagline?: string;
  phone: string;
  whatsappAdminNumber?: string;
  email?: string;
  address: string;
  gstin?: string;
  drugLicenseNo?: string;
  upiId: string;
  upiMerchantName: string;
  deliveryFee: number;
  freeDeliveryAbove: number;
  lowStockThreshold: number;
  nearExpiryDays: number;
  openHours?: string;
  heroImageUrl?: string;
  locationLandmark?: string;
  googleMapsUrl?: string;
  storeLat?: number;
  storeLng?: number;
  updatedAt?: Timestamp;
}

export type GalleryCategory = 'storefront' | 'interior' | 'medicines' | 'clinic' | 'team' | 'other';

export interface GalleryPhoto {
  id: string;
  title: string;
  caption?: string;
  category: GalleryCategory;
  imageUrl: string;
  sortOrder: number;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CartItem {
  medicine: Medicine;
  quantity: number;
}
