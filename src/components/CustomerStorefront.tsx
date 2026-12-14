import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Home,
  Image as ImageIcon,
  LogOut,
  MapPin,
  MessageCircle,
  Minus,
  Navigation,
  Package,
  Phone,
  Pill,
  Plus,
  Printer,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  Trash2,
  Truck,
  Upload,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { auth } from '../lib/firebase';
import {
  downloadAppointmentReceiptPng,
  type AppointmentReceiptData,
} from '../lib/appointmentReceipt';
import {
  bookDoctorAppointmentAtomic,
  createCustomerOrder,
  createDocument,
  listScopedCollection,
  lookupOrderTracking,
  removeDocument,
  requestAppointmentCancellation,
  submitPrescriptionRecord,
  updateDocument,
  uploadPrescriptionFile,
  uploadStorePhoto,
  type BookAppointmentResult,
} from '../lib/firestoreService';
import {
  buildUpiIntentUrl,
  cleanStr,
  formatINR,
  formatTimestamp,
  generateQrDataUrl,
  isExpiredDate,
  todayISO,
} from '../lib/utils';
import {
  ASSETS,
  type Appointment,
  type Doctor,
  type DoctorSchedule,
  type GalleryCategory,
  type Language,
  type Medicine,
  type Order,
  type OrderTracking,
  type PaymentRequest,
  type Prescription,
} from '../types';
import { AuthView } from './AuthView';
import { UpiPaymentPanel } from './UpiPaymentPanel';
import { StoreLocationMap, buildDirectionsUrl } from './StoreLocationMap';

type StoreView =
  | 'home'
  | 'medicines'
  | 'medicine_detail'
  | 'doctors'
  | 'doctor_detail'
  | 'prescription'
  | 'gallery'
  | 'location'
  | 'cart'
  | 'track'
  | 'account'
  | 'auth'
  | 'settings';

interface CustomerStorefrontProps {
  onSwitchToAdmin: (section?: 'dashboard' | 'store_media') => void;
  onSwitchToDelivery: () => void;
}

export function CustomerStorefront({
  onSwitchToAdmin,
  onSwitchToDelivery,
}: CustomerStorefrontProps) {
  const {
    user,
    profile,
    isAdmin,
    isDelivery,
    lang,
    setLang,
    t,
    settings,
    categories,
    medicines,
    doctors,
    schedules,
    galleryPhotos,
    catalogLoading,
    refreshCatalog,
    refreshProfile,
    cart,
    addToCart,
    updateCartQty,
    removeFromCart,
    clearCart,
    logout,
  } = useApp();

  const [view, setView] = useState<StoreView>('home');
  const [historyStack, setHistoryStack] = useState<StoreView[]>([]);
  const [selectedMedicine, setSelectedMedicine] = useState<Medicine | null>(null);
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [doctorTab, setDoctorTab] = useState<'today' | 'upcoming' | 'all'>('today');
  const [galleryFilter, setGalleryFilter] = useState<'all' | GalleryCategory>('all');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [showGalleryUploader, setShowGalleryUploader] = useState(false);
  const [newGalleryTitle, setNewGalleryTitle] = useState('');
  const [newGalleryCaption, setNewGalleryCaption] = useState('');
  const [newGalleryCategory, setNewGalleryCategory] = useState<GalleryCategory>('storefront');
  const [galleryUploadBusy, setGalleryUploadBusy] = useState(false);
  const [galleryFeedback, setGalleryFeedback] = useState('');
  const [galleryError, setGalleryError] = useState('');

  const visibleGalleryPhotos = useMemo(
    () => galleryPhotos.filter((p) => p.active !== false),
    [galleryPhotos]
  );

  const filteredGalleryPhotos = useMemo(
    () =>
      galleryFilter === 'all'
        ? visibleGalleryPhotos
        : visibleGalleryPhotos.filter((p) => p.category === galleryFilter),
    [visibleGalleryPhotos, galleryFilter]
  );

  const storeDirectionsUrl = buildDirectionsUrl({
    googleMapsUrl: settings.googleMapsUrl,
    storeLat: settings.storeLat,
    storeLng: settings.storeLng,
    address: settings.address,
  });

  // Booking form state
  const [selectedScheduleId, setSelectedScheduleId] = useState('');
  const [selectedSlot, setSelectedSlot] = useState('');
  const [patientName, setPatientName] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [bookingStep, setBookingStep] = useState<'details' | 'payment'>('details');
  const [appointmentPaymentMethod, setAppointmentPaymentMethod] = useState<'upi' | 'clinic'>('upi');
  const [upiPayerName, setUpiPayerName] = useState('');
  const [upiUtrNumber, setUpiUtrNumber] = useState('');
  const [step2QrDataUrl, setStep2QrDataUrl] = useState('');
  const [upiIdCopied, setUpiIdCopied] = useState(false);
  const [bookingPaymentStatus, setBookingPaymentStatus] = useState<'pending' | 'paid' | 'failed' | 'cancelled'>('pending');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [receiptDownloading, setReceiptDownloading] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingResult, setBookingResult] = useState<BookAppointmentResult | null>(null);
  const [recentReceipts, setRecentReceipts] = useState<AppointmentReceiptData[]>(() => {
    try {
      const raw = localStorage.getItem('dev_medicine_appt_receipts_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as AppointmentReceiptData[];
      return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
    } catch {
      return [];
    }
  });

  // Prescription upload state
  const [rxFile, setRxFile] = useState<File | null>(null);
  const [rxNotes, setRxNotes] = useState('');
  const [rxPhone, setRxPhone] = useState('');
  const [rxBusy, setRxBusy] = useState(false);
  const [rxFeedback, setRxFeedback] = useState('');

  // Checkout state
  const [checkoutName, setCheckoutName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutAddress, setCheckoutAddress] = useState('');
  const [checkoutCity, setCheckoutCity] = useState('Bahanaga');
  const [checkoutPincode, setCheckoutPincode] = useState('756042');
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'cod'>('upi');
  const [orderUpiPayerName, setOrderUpiPayerName] = useState('');
  const [orderUtrNumber, setOrderUtrNumber] = useState('');
  const [orderQrDataUrl, setOrderQrDataUrl] = useState('');
  const [orderUpiIdCopied, setOrderUpiIdCopied] = useState(false);
  const [selectedRxId, setSelectedRxId] = useState('');
  const [checkoutRxFile, setCheckoutRxFile] = useState<File | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [orderSuccess, setOrderSuccess] = useState<{
    orderId: string;
    orderNumber: string;
    totalAmount: number;
    paymentMethod: 'upi' | 'cod';
    paymentRequestId?: string;
    upiIntentUrl?: string;
    gatewayOrderId?: string;
    upiPayerName?: string;
    utrNumber?: string;
    requiresPrescription: boolean;
  } | null>(null);

  // Customer account records
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myAppointments, setMyAppointments] = useState<Appointment[]>([]);
  const [myPrescriptions, setMyPrescriptions] = useState<Prescription[]>([]);
  const [myPayments, setMyPayments] = useState<PaymentRequest[]>([]);
  const [accountTab, setAccountTab] = useState<'orders' | 'appointments' | 'prescriptions' | 'profile'>('orders');
  const [trackInput, setTrackInput] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<OrderTracking | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackSearched, setTrackSearched] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [copiedOrderId, setCopiedOrderId] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileAddress, setProfileAddress] = useState('');
  const [profileCity, setProfileCity] = useState('');
  const [profilePincode, setProfilePincode] = useState('');
  const [profileMsg, setProfileMsg] = useState('');
  const [cancelReasonMap, setCancelReasonMap] = useState<Record<string, string>>({});

  const handleTrackLookup = async (rawCode?: string) => {
    const code = (rawCode ?? trackInput).trim().toUpperCase();
    if (!code) {
      setTrackError('Please enter your Order ID (e.g., ORD-...).');
      setTrackedOrder(null);
      setTrackSearched(false);
      return;
    }
    setTrackLoading(true);
    setTrackError('');
    setTrackSearched(true);
    try {
      const found = await lookupOrderTracking(code);
      if (found) {
        setTrackedOrder(found);
      } else {
        // Fallback: if signed in and searching an older order before orderTracking existed
        const localMatch = myOrders.find((o) => o.orderNumber.toUpperCase() === code);
        if (localMatch) {
          setTrackedOrder({
            id: localMatch.orderNumber,
            orderNumber: localMatch.orderNumber,
            orderId: localMatch.id,
            orderStatus: localMatch.orderStatus,
            paymentMethod: localMatch.paymentMethod,
            paymentStatus: localMatch.paymentStatus,
            requiresPrescription: localMatch.requiresPrescription,
            prescriptionStatus: localMatch.prescriptionStatus,
            itemCount: Math.max(1, localMatch.items.reduce((s, i) => s + i.quantity, 0)),
            totalAmount: localMatch.totalAmount,
            deliveryStaffName: localMatch.deliveryStaffName,
            trackingNote: localMatch.deliveryNotes,
            placedAt: localMatch.createdAt?.toDate
              ? localMatch.createdAt.toDate().toISOString()
              : new Date().toISOString(),
            updatedAt: localMatch.updatedAt,
          });
        } else {
          setTrackedOrder(null);
          setTrackError(`No order found for Order ID "${code}". Please check your Order ID and try again.`);
        }
      }
    } catch {
      setTrackedOrder(null);
      setTrackError('Unable to fetch tracking details right now. Please try again.');
    } finally {
      setTrackLoading(false);
    }
  };

  const openTrackWithOrderId = (orderNum: string) => {
    setTrackInput(orderNum);
    navigate('track');
    void handleTrackLookup(orderNum);
  };

  const navigate = (next: StoreView) => {
    if (next !== view) {
      setHistoryStack((prev) => [...prev.slice(-19), view]);
      setView(next);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    if (historyStack.length > 0) {
      const previous = historyStack[historyStack.length - 1];
      setHistoryStack((prev) => prev.slice(0, -1));
      setView(previous);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (view !== 'home') {
      setView('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (window.history.length > 1) {
      window.history.back();
    }
  };

  useEffect(() => {
    if (profile) {
      setPatientName((prev) => prev || profile.name || '');
      setPatientPhone((prev) => prev || profile.phone || '');
      setRxPhone((prev) => prev || profile.phone || '');
      setCheckoutName((prev) => prev || profile.name || '');
      setCheckoutPhone((prev) => prev || profile.phone || '');
      setCheckoutAddress((prev) => prev || profile.address || '');
      setCheckoutCity((prev) => prev || profile.city || 'Bahanaga');
      setCheckoutPincode((prev) => prev || profile.pincode || '756042');
      setProfileName(profile.name || '');
      setProfilePhone(profile.phone || '');
      setProfileAddress(profile.address || '');
      setProfileCity(profile.city || 'Bahanaga');
      setProfilePincode(profile.pincode || '756042');
    } else if (user) {
      setPatientName((prev) => prev || user.displayName || '');
      setCheckoutName((prev) => prev || user.displayName || '');
    }
  }, [profile, user]);

  const loadCustomerRecords = async () => {
    if (!user) {
      setMyOrders([]);
      setMyAppointments([]);
      setMyPrescriptions([]);
      setMyPayments([]);
      return;
    }
    const [ords, appts, rxs, pays] = await Promise.all([
      listScopedCollection<Order>('orders', 'customerUid', user.uid, 50).catch(() => []),
      listScopedCollection<Appointment>('appointments', 'patientUid', user.uid, 50).catch(() => []),
      listScopedCollection<Prescription>('prescriptions', 'customerUid', user.uid, 50).catch(() => []),
      listScopedCollection<PaymentRequest>('paymentRequests', 'customerUid', user.uid, 50).catch(() => []),
    ]);
    setMyOrders(ords.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
    setMyAppointments(appts.sort((a, b) => b.visitDate.localeCompare(a.visitDate)));
    setMyPrescriptions(rxs.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)));
    setMyPayments(pays);
  };

  useEffect(() => {
    if (user && (view === 'account' || view === 'track' || view === 'cart' || view === 'prescription')) {
      loadCustomerRecords();
    }
  }, [user, view]);

  const today = todayISO();

  const formatVisitDateBadge = (isoDate?: string): string => {
    if (!isoDate) return '';
    if (isoDate === today) return 'Today';
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return parsed.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  const resolveDoctorVisitDate = (docObj?: Doctor, explicitDate?: string): string => {
    if (explicitDate) return explicitDate;
    if (docObj?.nextVisitDate) return docObj.nextVisitDate;
    if (!docObj) return '';
    const upcoming = schedules.find(
      (s) => s.doctorId === docObj.id && s.status === 'scheduled' && s.visitDate >= today
    );
    return upcoming?.visitDate || '';
  };

  const renderDoctorPhoto = (
    photoUrl: string | undefined,
    name: string,
    visitDate?: string,
    dailyVisit?: boolean
  ) => {
    const label = formatVisitDateBadge(visitDate);
    return (
      <div className="relative w-28 h-28 rounded-xl overflow-hidden bg-slate-100 shrink-0 border border-slate-200">
        <img
          src={photoUrl || ASSETS.doctorMale}
          alt={name}
          referrerPolicy="no-referrer"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = ASSETS.doctorMale;
          }}
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-x-0 bottom-0 bg-emerald-950/90 backdrop-blur-[2px] text-white px-1.5 py-1 text-center">
          <p className="text-[10px] font-semibold leading-tight font-mono-num truncate">
            {dailyVisit ? 'Daily Visit' : label ? `Visit: ${label}` : 'Date Soon'}
          </p>
        </div>
      </div>
    );
  };

  const activeMedicines = useMemo(
    () => medicines.filter((m) => m.active !== false),
    [medicines]
  );

  const filteredMedicines = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeMedicines.filter((m) => {
      if (selectedCategory !== 'all' && m.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.genericName || '').toLowerCase().includes(q) ||
        (m.brand || '').toLowerCase().includes(q) ||
        m.categoryName.toLowerCase().includes(q)
      );
    });
  }, [activeMedicines, selectedCategory, searchTerm]);

  const todaysSchedules = useMemo(
    () => schedules.filter((s) => s.visitDate === today && s.status === 'scheduled'),
    [schedules, today]
  );

  const upcomingSchedules = useMemo(
    () => schedules.filter((s) => s.visitDate > today && s.status === 'scheduled'),
    [schedules, today]
  );

  const doctorMap = useMemo(() => {
    const map = new Map<string, Doctor>();
    doctors.forEach((d) => map.set(d.id, d));
    return map;
  }, [doctors]);

  const cartSummary = useMemo(() => {
    let subtotal = 0;
    let gstAmount = 0;
    let requiresPrescription = false;
    for (const item of cart) {
      const lineTotal = item.medicine.sellingPrice * item.quantity;
      const base = lineTotal / (1 + (item.medicine.gstRate || 0) / 100);
      subtotal += base;
      gstAmount += lineTotal - base;
      if (item.medicine.requiresPrescription) requiresPrescription = true;
    }
    const itemsTotal = subtotal + gstAmount;
    const deliveryFee =
      itemsTotal === 0 || itemsTotal >= settings.freeDeliveryAbove ? 0 : settings.deliveryFee;
    const totalAmount = itemsTotal + deliveryFee;
    return { subtotal, gstAmount, itemsTotal, deliveryFee, totalAmount, requiresPrescription };
  }, [cart, settings]);

  const cartCount = cart.reduce((acc, i) => acc + i.quantity, 0);

  const getCategoryLabel = (cat: { name: string; nameHi?: string; nameOr?: string }) => {
    if (lang === 'hi' && cat.nameHi) return cat.nameHi;
    if (lang === 'or' && cat.nameOr) return cat.nameOr;
    return cat.name;
  };

  const openMedicineDetail = (med: Medicine) => {
    setSelectedMedicine(med);
    navigate('medicine_detail');
  };

  const getScheduleDisplayTime = (sched: DoctorSchedule): string => {
    if (sched.timeSlots && sched.timeSlots.length === 1 && sched.timeSlots[0]?.trim()) {
      return sched.timeSlots[0].trim();
    }
    if (sched.startTime && sched.endTime && sched.startTime !== sched.endTime) {
      return `${sched.startTime} - ${sched.endTime}`;
    }
    return sched.startTime || sched.timeSlots?.[0] || 'Visiting Hours';
  };

  const openDoctorDetail = (docItem: Doctor, initialSchedule?: DoctorSchedule) => {
    setSelectedDoctor(docItem);
    setBookingResult(null);
    setBookingError('');
    setBookingStep('details');
    setAppointmentPaymentMethod('upi');
    setBookingPaymentStatus('pending');
    const docScheds = schedules.filter(
      (s) => s.doctorId === docItem.id && s.status === 'scheduled' && s.visitDate >= today
    );
    const chosen = initialSchedule || docScheds[0];
    setSelectedScheduleId(chosen?.id || '');
    setSelectedSlot(chosen ? getScheduleDisplayTime(chosen) : '');
    setUpiPayerName('');
    setUpiUtrNumber('');
    navigate('doctor_detail');
  };

  const step2UpiIntentUrl = useMemo(() => {
    if (!selectedDoctor || selectedDoctor.consultationFee <= 0 || !settings.upiId) return '';
    return buildUpiIntentUrl({
      upiId: settings.upiId,
      merchantName: settings.upiMerchantName || settings.storeName,
      amount: selectedDoctor.consultationFee,
      note: `Doctor Fee - ${selectedDoctor.name}`,
      txRef: `DOC${Date.now().toString().slice(-8)}`,
    });
  }, [selectedDoctor, settings.upiId, settings.upiMerchantName, settings.storeName]);

  useEffect(() => {
    let active = true;
    if (bookingStep === 'payment' && appointmentPaymentMethod === 'upi' && step2UpiIntentUrl) {
      generateQrDataUrl(step2UpiIntentUrl)
        .then((url) => {
          if (active) setStep2QrDataUrl(url);
        })
        .catch(() => {
          if (active) setStep2QrDataUrl('');
        });
    }
    return () => {
      active = false;
    };
  }, [bookingStep, appointmentPaymentMethod, step2UpiIntentUrl]);

  const orderUpiIntentUrl = useMemo(() => {
    if (cartSummary.totalAmount <= 0 || !settings.upiId) return '';
    return buildUpiIntentUrl({
      upiId: settings.upiId,
      merchantName: settings.upiMerchantName || settings.storeName,
      amount: cartSummary.totalAmount,
      note: `Medicine Order - ${settings.storeName}`,
      txRef: `ORD${Date.now().toString().slice(-8)}`,
    });
  }, [cartSummary.totalAmount, settings.upiId, settings.upiMerchantName, settings.storeName]);

  useEffect(() => {
    let active = true;
    if (view === 'cart' && paymentMethod === 'upi' && orderUpiIntentUrl) {
      generateQrDataUrl(orderUpiIntentUrl)
        .then((url) => {
          if (active) setOrderQrDataUrl(url);
        })
        .catch(() => {
          if (active) setOrderQrDataUrl('');
        });
    }
    return () => {
      active = false;
    };
  }, [view, paymentMethod, orderUpiIntentUrl]);

  const handleProceedToAppointmentPayment = (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError('');
    if (!selectedDoctor) return;
    const sched = schedules.find((s) => s.id === selectedScheduleId);
    if (!sched) {
      setBookingError('Please select an available visiting date.');
      return;
    }
    setSelectedSlot(getScheduleDisplayTime(sched));
    if (!patientName.trim() || patientPhone.replace(/\D/g, '').length < 10) {
      setBookingError('Please provide patient name and a valid 10-digit mobile number.');
      return;
    }
    setBookingStep('payment');
  };

  const getOrCreateGuestPatientId = (): string => {
    const storageKey = 'dev_medicine_guest_uid_v1';
    try {
      const existing = localStorage.getItem(storageKey);
      if (existing && /^guest_[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
        return existing;
      }
      const generated = `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(storageKey, generated);
      return generated;
    } catch {
      return `guest_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
  };

  const buildReceiptFromResult = (
    result: BookAppointmentResult,
    paymentStatus: AppointmentReceiptData['paymentStatus']
  ): AppointmentReceiptData => ({
    tokenCode: result.tokenCode,
    appointmentId: result.appointmentId,
    doctorName: result.doctorName,
    doctorQualification: result.doctorQualification,
    doctorSpecialization: result.doctorSpecialization,
    visitDate: result.visitDate,
    timeSlot: result.timeSlot,
    patientName: result.patientName,
    patientPhone: result.patientPhone,
    patientAge: result.patientAge,
    symptoms: result.symptoms,
    consultationFee: result.consultationFee,
    paymentMethod: result.paymentMethod,
    paymentStatus,
    upiId: settings.upiId,
    upiIntentUrl: result.upiIntentUrl,
    upiPayerName: result.upiPayerName,
    utrNumber: result.utrNumber,
    bookedAt: result.bookedAt,
    storeName: settings.storeName,
    storeAddress: settings.address,
    storePhone: settings.phone,
    storeGstin: settings.gstin,
    storeDl: settings.drugLicenseNo,
  });

  const handleDownloadReceipt = async (receiptData: AppointmentReceiptData) => {
    setReceiptDownloading(true);
    try {
      await downloadAppointmentReceiptPng(receiptData);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to download receipt.');
    } finally {
      setReceiptDownloading(false);
    }
  };

  const handleQuickGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setGalleryUploadBusy(true);
    setGalleryError('');
    setGalleryFeedback('');
    try {
      let baseOrder = galleryPhotos.length + 1;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploaded = await uploadStorePhoto(file, 'gallery');
        const inferredTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const title =
          i === 0 && newGalleryTitle.trim()
            ? newGalleryTitle.trim()
            : inferredTitle
              ? inferredTitle.slice(0, 80)
              : `${settings.storeName} Photo ${baseOrder}`;

        await createDocument('galleryPhotos', {
          title: cleanStr(title, 140),
          caption: cleanStr(i === 0 ? newGalleryCaption : '', 400),
          category: newGalleryCategory,
          imageUrl: cleanStr(uploaded.imageUrl, 350000),
          sortOrder: Math.min(10000, baseOrder),
          active: true,
        });
        baseOrder += 1;
      }
      setNewGalleryTitle('');
      setNewGalleryCaption('');
      setShowGalleryUploader(false);
      setGalleryFeedback(
        files.length > 1
          ? `${files.length} photos added to Store Gallery and live for all visitors.`
          : 'Photo added to Store Gallery and live for all visitors.'
      );
      setTimeout(() => setGalleryFeedback(''), 5000);
      await refreshCatalog();
    } catch (err) {
      setGalleryError(err instanceof Error ? err.message : 'Unable to upload photo to gallery.');
    } finally {
      setGalleryUploadBusy(false);
      e.target.value = '';
    }
  };

  const handleQuickGalleryDelete = async (photoId: string) => {
    setGalleryError('');
    setGalleryFeedback('');
    try {
      await removeDocument('galleryPhotos', photoId);
      setLightboxIndex(null);
      setGalleryFeedback('Photo removed from Store Gallery.');
      setTimeout(() => setGalleryFeedback(''), 4000);
      await refreshCatalog();
    } catch (err) {
      setGalleryError(err instanceof Error ? err.message : 'Unable to delete photo.');
    }
  };

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError('');
    if (!selectedDoctor) return;
    const sched = schedules.find((s) => s.id === selectedScheduleId);
    if (!sched) {
      setBookingError('Please select an available visiting date.');
      return;
    }
    const effectiveTimeSlot = getScheduleDisplayTime(sched);
    if (!patientName.trim() || patientPhone.replace(/\D/g, '').length < 10) {
      setBookingError('Please provide patient name and a valid 10-digit mobile number.');
      return;
    }

    const cleanPayer = upiPayerName.trim();
    const cleanUtr = upiUtrNumber.replace(/\s+/g, '').toUpperCase();
    if (appointmentPaymentMethod === 'upi' && selectedDoctor.consultationFee > 0) {
      if (cleanPayer.length < 2) {
        setBookingError('Please enter the Payer Name (the name from whose UPI / bank account you sent the payment).');
        return;
      }
      if (!/^[A-Z0-9]{6,40}$/.test(cleanUtr)) {
        setBookingError('Please enter a valid UTR / Transaction Reference Number (e.g., 12-digit UTR from PhonePe, GPay, or Paytm) to confirm payment.');
        return;
      }
    }

    setBookingBusy(true);
    try {
      const signedInUser = user || auth.currentUser;
      const patientUid =
        signedInUser && signedInUser.emailVerified
          ? signedInUser.uid
          : getOrCreateGuestPatientId();

      const result = await bookDoctorAppointmentAtomic({
        doctor: selectedDoctor,
        schedule: sched,
        timeSlot: effectiveTimeSlot,
        patientUid,
        patientName: patientName.trim(),
        patientPhone: patientPhone.trim(),
        patientAge: patientAge ? Number(patientAge) : undefined,
        symptoms: symptoms.trim(),
        paymentMethod: appointmentPaymentMethod,
        upiPayerName: appointmentPaymentMethod === 'upi' ? cleanPayer : undefined,
        utrNumber: appointmentPaymentMethod === 'upi' ? cleanUtr : undefined,
        settings,
      });
      setBookingResult(result);
      setBookingPaymentStatus('pending');
      setBookingStep('details');
      setUpiPayerName('');
      setUpiUtrNumber('');

      const receiptRecord = buildReceiptFromResult(result, 'pending');
      setRecentReceipts((prev) => {
        const next = [receiptRecord, ...prev.filter((r) => r.appointmentId !== receiptRecord.appointmentId)].slice(0, 8);
        try {
          localStorage.setItem('dev_medicine_appt_receipts_v1', JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });

      await refreshCatalog();
      if (signedInUser) {
        await loadCustomerRecords();
      }
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Unable to book appointment.');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleStandaloneRxUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setRxFeedback('');
    if (!user) {
      navigate('auth');
      return;
    }
    if (!user.emailVerified) {
      setRxFeedback('Please verify your email address (or sign in with Google) before uploading prescriptions.');
      return;
    }
    if (!rxFile) {
      setRxFeedback('Please choose a prescription image (JPG/PNG/WEBP) or PDF file.');
      return;
    }

    setRxBusy(true);
    try {
      const uploaded = await uploadPrescriptionFile(user.uid, rxFile);
      await submitPrescriptionRecord({
        customerUid: user.uid,
        customerName: profile?.name || user.displayName || 'Customer',
        customerPhone: rxPhone || profile?.phone || '',
        fileUrl: uploaded.fileUrl,
        fileName: uploaded.fileName,
        notes: rxNotes,
      });
      setRxFile(null);
      setRxNotes('');
      setRxFeedback('Prescription uploaded and sent to our licensed pharmacist for verification.');
      await loadCustomerRecords();
    } catch (err) {
      setRxFeedback(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setRxBusy(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError('');
    if (!user) {
      navigate('auth');
      return;
    }
    if (!user.emailVerified) {
      setCheckoutError('Please verify your email address (or sign in with Google) before placing an order.');
      return;
    }
    if (cart.length === 0) {
      setCheckoutError('Your cart is empty.');
      return;
    }
    for (const item of cart) {
      if (item.medicine.hasExpiredBatch || isExpiredDate(item.medicine.nearestExpiry)) {
        setCheckoutError(`${item.medicine.name} has an expired batch and is blocked from purchase.`);
        return;
      }
      if (item.medicine.availableStock < item.quantity) {
        setCheckoutError(`Insufficient stock for ${item.medicine.name}.`);
        return;
      }
    }
    if (!checkoutName.trim() || checkoutPhone.replace(/\D/g, '').length < 10 || checkoutAddress.trim().length < 5) {
      setCheckoutError('Please enter your name, 10-digit mobile number, and full delivery address.');
      return;
    }

    let prescriptionId = selectedRxId;
    if (cartSummary.requiresPrescription && !prescriptionId && !checkoutRxFile) {
      setCheckoutError('Your cart contains prescription-required medicine. Please upload or select a prescription.');
      return;
    }

    const cleanOrderPayer = orderUpiPayerName.trim();
    const cleanOrderUtr = orderUtrNumber.replace(/\s+/g, '').toUpperCase();
    if (paymentMethod === 'upi') {
      if (cleanOrderPayer.length < 2) {
        setCheckoutError(
          'Please enter the Account Holder / Payer Name (jis bank account / naam se paisa bheja hai).'
        );
        return;
      }
      if (!/^[A-Z0-9]{6,40}$/.test(cleanOrderUtr)) {
        setCheckoutError(
          'Please enter a valid UTR / Transaction Reference Number (e.g., 12-digit UTR from PhonePe, GPay, or Paytm).'
        );
        return;
      }
    }

    setCheckoutBusy(true);
    try {
      if (cartSummary.requiresPrescription && !prescriptionId && checkoutRxFile) {
        const uploaded = await uploadPrescriptionFile(user.uid, checkoutRxFile);
        prescriptionId = await submitPrescriptionRecord({
          customerUid: user.uid,
          customerName: checkoutName.trim(),
          customerPhone: checkoutPhone.trim(),
          fileUrl: uploaded.fileUrl,
          fileName: uploaded.fileName,
          notes: 'Attached during checkout',
        });
      }

      const result = await createCustomerOrder({
        customerUid: user.uid,
        customerName: checkoutName.trim(),
        customerPhone: checkoutPhone.trim(),
        deliveryAddress: checkoutAddress.trim(),
        city: checkoutCity.trim(),
        pincode: checkoutPincode.trim(),
        items: cart.map((c) => ({
          medicineId: c.medicine.id,
          name: c.medicine.name,
          packSize: c.medicine.packSize || '',
          quantity: c.quantity,
          unitPrice: c.medicine.sellingPrice,
          gstRate: c.medicine.gstRate,
          total: Number((c.medicine.sellingPrice * c.quantity).toFixed(2)),
          requiresPrescription: c.medicine.requiresPrescription,
        })),
        subtotal: cartSummary.subtotal,
        gstAmount: cartSummary.gstAmount,
        deliveryFee: cartSummary.deliveryFee,
        totalAmount: cartSummary.totalAmount,
        requiresPrescription: cartSummary.requiresPrescription,
        prescriptionId: prescriptionId || undefined,
        paymentMethod,
        upiPayerName: paymentMethod === 'upi' ? cleanOrderPayer : undefined,
        utrNumber: paymentMethod === 'upi' ? cleanOrderUtr : undefined,
        settings,
      });

      setOrderSuccess({
        ...result,
        totalAmount: cartSummary.totalAmount,
        paymentMethod,
        requiresPrescription: cartSummary.requiresPrescription,
      });
      clearCart();
      setCheckoutRxFile(null);
      setOrderUpiPayerName('');
      setOrderUtrNumber('');
      await loadCustomerRecords();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Order could not be placed.');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setProfileMsg('');
    try {
      await updateDocument('users', user.uid, {
        name: profileName.trim().slice(0, 120),
        phone: profilePhone.trim().slice(0, 20),
        address: profileAddress.trim().slice(0, 400),
        city: profileCity.trim().slice(0, 80),
        pincode: profilePincode.trim().slice(0, 12),
        language: lang,
      });
      await refreshProfile();
      setProfileMsg('Profile saved.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    }
  };

  const handleRequestCancel = async (appt: Appointment) => {
    if (!user) return;
    const reason = cancelReasonMap[appt.id] || 'Unable to attend scheduled slot';
    await requestAppointmentCancellation(appt.id, user.uid, appt.tokenCode, reason);
    await loadCustomerRecords();
  };

  const renderMedicineCard = (med: Medicine) => {
    const expired = Boolean(med.hasExpiredBatch) || isExpiredDate(med.nearestExpiry);
    const outOfStock = med.availableStock <= 0;
    const blocked = expired || outOfStock;

    return (
      <article
        key={med.id}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
      >
        <button
          type="button"
          onClick={() => openMedicineDetail(med)}
          className="text-left block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="aspect-[4/3] bg-slate-50 overflow-hidden relative">
            <img
              src={med.imageUrl || ASSETS.medicinesPack}
              alt={med.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = ASSETS.medicinesPack;
              }}
            />
          </div>
          <div className="p-5 pb-3">
            <p className="text-xs text-slate-500 truncate">
              {med.categoryName} · {med.requiresPrescription ? t('rxRequired') : t('otcAvailable')}
            </p>
            <h3 className="mt-1 text-base font-semibold text-slate-900 line-clamp-1">{med.name}</h3>
            <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">
              {med.genericName || med.brand || med.packSize || 'Standard Pack'}
            </p>
          </div>
        </button>

        <div className="px-5 pb-5 mt-auto pt-2 flex items-end justify-between gap-3 border-t border-slate-100">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-bold text-slate-900 font-mono-num">
                {formatINR(med.sellingPrice)}
              </span>
              {med.mrp > med.sellingPrice ? (
                <span className="text-xs text-slate-400 line-through font-mono-num">
                  {formatINR(med.mrp)}
                </span>
              ) : null}
            </div>
            <p className={`text-xs mt-0.5 ${expired ? 'text-red-700 font-medium' : outOfStock ? 'text-amber-700' : 'text-emerald-700'}`}>
              {expired ? t('expiredBlocked') : outOfStock ? t('outOfStock') : `${t('inStock')} (${med.availableStock})`}
            </p>
          </div>

          <button
            type="button"
            disabled={blocked}
            onClick={() => addToCart(med, 1)}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed"
          >
            {expired ? 'Blocked' : outOfStock ? 'Sold Out' : t('addToCart')}
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A] pb-20">
      {/* Clean Mobile-App Style Top Header: Store Logo & Name Only */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {view !== 'home' ? (
              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center justify-center w-9 h-9 text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors shrink-0"
                aria-label={t('back')}
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap truncate"
            >
              <img
                src={ASSETS.storeLogo}
                alt="Dev Medicine Store Bahanaga Logo"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-lg object-cover border border-emerald-200 bg-white shrink-0"
              />
              <span className="truncate">{t('brandName')}</span>
            </button>
          </div>

          {isAdmin ? (
            <button
              type="button"
              onClick={() => onSwitchToAdmin()}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 transition-colors"
            >
              {t('adminPanel')}
            </button>
          ) : null}
        </div>
      </header>

      <main className="flex-1">
        {view === 'auth' ? (
          <AuthView
            mode="customer"
            onBack={goBack}
            onSuccess={() => navigate('account')}
          />
        ) : null}

        {/* ==================== HOMEPAGE ==================== */}
        {view === 'home' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-16">
            {/* Hero Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 flex flex-col justify-between">
                <div>
                  <p className="text-xs font-medium text-emerald-700">{t('heroKicker')}</p>
                  <h1 className="mt-3 text-3xl sm:text-4xl lg:text-[2.65rem] font-bold tracking-tight text-slate-900 leading-[1.12] [text-wrap:balance]">
                    {t('heroTitle')}
                  </h1>
                  <p className="mt-4 text-base text-slate-600 leading-relaxed max-w-xl">
                    {t('heroSubtitle')}
                  </p>
                </div>

                <div className="mt-8 space-y-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('doctors')}
                      className="px-5 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {t('heroSecondaryCta')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('medicines')}
                      className="px-5 py-3 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {t('heroPrimaryCta')}
                    </button>
                  </div>

                  <div className="pt-5 border-t border-slate-100 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-500">
                    <span>Drug License: {settings.drugLicenseNo || 'Licensed Retail Pharmacy'}</span>
                    <span>·</span>
                    <span>{settings.openHours}</span>
                    <span>·</span>
                    <span>{t('upiIdLabel')}: <strong className="text-slate-700 font-mono">{settings.upiId}</strong></span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[280px]">
                <img
                  src={settings.heroImageUrl || ASSETS.heroPharmacy}
                  alt="Dev Medicine Store Bahanaga Pharmacy"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = ASSETS.heroPharmacy;
                  }}
                  className="w-full h-full object-cover"
                />
              </div>
            </section>

            {/* Visiting Doctors Spotlight */}
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">
                    {todaysSchedules.length > 0 ? t('todaysDoctors') : t('allDoctors')}
                  </h2>
                  <p className="text-sm text-slate-500 mt-1">
                    Verified physicians · Sequential daily tokens · Instant WhatsApp confirmation
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('doctors')}
                  className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
                >
                  All Visiting Schedules
                </button>
              </div>

              {doctors.filter((d) => d.active !== false).length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-600">
                  No visiting doctors have been added yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {doctors
                    .filter((d) => d.active !== false)
                    .slice(0, 4)
                    .map((docItem) => {
                      const nextSched =
                        (docItem.nextVisitDate
                          ? schedules.find(
                              (s) =>
                                s.doctorId === docItem.id &&
                                s.status === 'scheduled' &&
                                s.visitDate === docItem.nextVisitDate
                            )
                          : undefined) ||
                        schedules.find(
                          (s) => s.doctorId === docItem.id && s.status === 'scheduled' && s.visitDate >= today
                        );
                      const displayVisitDate = resolveDoctorVisitDate(docItem);
                      return (
                        <div
                          key={docItem.id}
                          className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row gap-5 items-start"
                        >
                          {renderDoctorPhoto(
                            docItem.photoUrl,
                            docItem.name,
                            displayVisitDate,
                            Boolean(docItem.dailyVisit || nextSched?.dailyVisit)
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs text-emerald-700 font-medium">
                              {docItem.verified ? 'Verified Physician' : 'Visiting Doctor'} · {docItem.specialization}
                            </p>
                            <h3 className="text-lg font-bold text-slate-900 mt-0.5">{docItem.name}</h3>
                            <p className="text-xs text-slate-600 mt-0.5">{docItem.qualification}</p>
                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                              <span className="font-mono-num font-semibold text-slate-900">
                                {t('consultationFee')}: {formatINR(docItem.consultationFee)}
                              </span>
                              {nextSched ? (
                                <span className="font-medium text-emerald-800">
                                  {docItem.dailyVisit || nextSched.dailyVisit
                                    ? 'Daily Visit'
                                    : nextSched.visitDate === today
                                    ? 'Today'
                                    : nextSched.visitDate}{' '}
                                  · {getScheduleDisplayTime(nextSched)}
                                </span>
                              ) : docItem.dailyVisit ? (
                                <span className="font-medium text-emerald-700">Daily Visit</span>
                              ) : displayVisitDate ? (
                                <span className="font-mono-num font-medium text-emerald-700">
                                  Visit Date: {formatVisitDateBadge(displayVisitDate)}
                                </span>
                              ) : (
                                <span className="text-slate-400">Next visit date pending</span>
                              )}
                            </div>
                            <div className="mt-4">
                              <button
                                type="button"
                                onClick={() => openDoctorDetail(docItem, nextSched)}
                                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                              >
                                {t('bookAppointment')}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </section>

            {/* Search & Featured Medicines */}
            <section className="space-y-6">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">{t('featuredMedicines')}</h2>
                  <p className="text-sm text-slate-500 mt-1">
                    Batch-tracked medicines · Automatic expired-stock blocking · Pharmacist Rx verification
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder={t('searchPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('medicines')}
                    className="text-sm font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
                  >
                    View All ({activeMedicines.length})
                  </button>
                </div>
              </div>

              {/* Category Filter Bar */}
              {categories.length > 0 ? (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {t('allCategories')}
                  </button>
                  {categories
                    .filter((c) => c.active !== false)
                    .map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategory(cat.id)}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          selectedCategory === cat.id
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {getCategoryLabel(cat)}
                      </button>
                    ))}
                </div>
              ) : null}

              {catalogLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : filteredMedicines.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                  <p className="text-sm text-slate-600">{t('noMedicinesFound')}</p>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => onSwitchToAdmin()}
                      className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Open Admin Panel to Add Medicines
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredMedicines.slice(0, 6).map(renderMedicineCard)}
                </div>
              )}
            </section>

            {/* Shop Gallery Preview & Store Location Spotlight */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900">{t('storeGallery')}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Real photos of Dev Medicine Store Bahanaga counter, medicine shelves, and clinic desk
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('gallery')}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0"
                  >
                    Open Gallery ({visibleGalleryPhotos.length})
                  </button>
                </div>

                {visibleGalleryPhotos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {visibleGalleryPhotos.slice(0, 4).map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => {
                          setGalleryFilter('all');
                          setLightboxIndex(idx);
                          navigate('gallery');
                        }}
                        className="group relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 text-left"
                      >
                        <img
                          src={photo.imageUrl}
                          alt={photo.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-slate-950/75 px-2 py-1">
                          <p className="text-[10px] font-medium text-white truncate">{photo.title}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <ImageIcon className="w-6 h-6 text-emerald-700 shrink-0" />
                      <p className="text-xs text-slate-600">
                        Explore our pharmacy photos and inside views in the Store Gallery.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('gallery')}
                      className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      View Gallery
                    </button>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    {t('storeLocation')}
                  </p>
                  <h2 className="text-xl font-bold text-slate-900">{settings.storeName}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{settings.address}</p>
                  {settings.locationLandmark ? (
                    <p className="text-xs font-medium text-emerald-800">{settings.locationLandmark}</p>
                  ) : null}
                  <p className="text-xs text-slate-500 pt-1">
                    {settings.openHours} · <span className="font-mono-num text-slate-700">{settings.phone}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => navigate('location')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    View Map & Location
                  </button>
                  <a
                    href={storeDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Get Directions
                  </a>
                </div>
              </div>
            </section>
          </div>
        ) : null}

        {/* ==================== FULL MEDICINES CATALOG ==================== */}
        {view === 'medicines' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{t('navMedicines')}</h1>
                <p className="text-sm text-slate-500 mt-0.5">
                  Showing {filteredMedicines.length} medicines · Expired batches automatically blocked
                </p>
              </div>
              <div className="relative w-full md:w-80">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('searchPlaceholder')}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {t('allCategories')}
              </button>
              {categories
                .filter((c) => c.active !== false)
                .map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                      selectedCategory === cat.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {getCategoryLabel(cat)}
                  </button>
                ))}
            </div>

            {filteredMedicines.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                {t('noMedicinesFound')}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredMedicines.map(renderMedicineCard)}
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== MEDICINE DETAIL PAGE (WITH BACK NAV) ==================== */}
        {view === 'medicine_detail' && selectedMedicine ? (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
            <button
              type="button"
              onClick={goBack}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('back')}
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <img
                  src={selectedMedicine.imageUrl || ASSETS.medicinesPack}
                  alt={selectedMedicine.name}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-[4/3] object-cover"
                />
              </div>

              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7 space-y-5">
                <div>
                  <p className="text-xs text-slate-500">
                    {selectedMedicine.categoryName} · {selectedMedicine.brand || 'Genuine Pharmacy Stock'} ·{' '}
                    <span className={selectedMedicine.requiresPrescription ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
                      {selectedMedicine.requiresPrescription ? t('rxRequired') : t('otcAvailable')}
                    </span>
                  </p>
                  <h1 className="text-2xl font-bold text-slate-900 mt-1">{selectedMedicine.name}</h1>
                  {selectedMedicine.genericName ? (
                    <p className="text-sm text-slate-600 mt-1">Composition: {selectedMedicine.genericName}</p>
                  ) : null}
                </div>

                <div className="flex items-baseline gap-3 pt-2 border-t border-slate-100">
                  <span className="text-3xl font-bold text-slate-900 font-mono-num">
                    {formatINR(selectedMedicine.sellingPrice)}
                  </span>
                  {selectedMedicine.mrp > selectedMedicine.sellingPrice ? (
                    <span className="text-sm text-slate-400 line-through font-mono-num">
                      MRP {formatINR(selectedMedicine.mrp)}
                    </span>
                  ) : null}
                  <span className="text-xs text-slate-500">Inclusive of {selectedMedicine.gstRate}% GST</span>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 py-4 border-y border-slate-100 text-xs">
                  <div>
                    <dt className="text-slate-500">Pack Size</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">{selectedMedicine.packSize || 'Standard'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Dosage Form</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">{selectedMedicine.dosageForm || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Available Stock</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5 font-mono-num">{selectedMedicine.availableStock} units</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Nearest Expiry</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5 font-mono-num">
                      {selectedMedicine.nearestExpiry || 'Verified in store'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">HSN Code</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5 font-mono-num">{selectedMedicine.hsnCode || '3004'}</dd>
                  </div>
                </dl>

                {selectedMedicine.description ? (
                  <p className="text-sm text-slate-600 leading-relaxed">{selectedMedicine.description}</p>
                ) : null}

                {selectedMedicine.requiresPrescription ? (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900">
                    {t('pharmacistReviewNote')}
                  </div>
                ) : null}

                {Boolean(selectedMedicine.hasExpiredBatch) || isExpiredDate(selectedMedicine.nearestExpiry) ? (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
                    This medicine currently has an expired batch alert and is automatically blocked from checkout for patient safety.
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      disabled={selectedMedicine.availableStock <= 0}
                      onClick={() => {
                        addToCart(selectedMedicine, 1);
                        navigate('cart');
                      }}
                      className="px-6 py-3 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      {selectedMedicine.availableStock <= 0 ? t('outOfStock') : `${t('addToCart')} & Checkout`}
                    </button>
                    <button
                      type="button"
                      disabled={selectedMedicine.availableStock <= 0}
                      onClick={() => addToCart(selectedMedicine, 1)}
                      className="px-5 py-3 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
                    >
                      {t('addToCart')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* ==================== DOCTORS DIRECTORY ==================== */}
        {view === 'doctors' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{t('allDoctors')}</h1>
                <p className="text-sm text-slate-500 mt-1">
                  Reserve a unique daily consultation token with visiting doctors at Dev Medicine Store Bahanaga
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setDoctorTab('today')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    doctorTab === 'today' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t('todaysDoctors')} ({todaysSchedules.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDoctorTab('upcoming')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    doctorTab === 'upcoming' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t('upcomingDoctors')} ({upcomingSchedules.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDoctorTab('all')}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    doctorTab === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  All Profiles ({doctors.filter((d) => d.active !== false).length})
                </button>
              </div>
            </div>

            {recentReceipts.length > 0 ? (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-emerald-900">
                    Your Recent Appointment Receipts ({recentReceipts.length})
                  </p>
                  <span className="text-[11px] text-emerald-700">Saved on this device</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {recentReceipts.slice(0, 3).map((rec) => (
                    <div
                      key={rec.appointmentId}
                      className="bg-white border border-emerald-200 rounded-lg p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 text-xs">
                        <p className="font-bold text-emerald-800 font-mono-num">{rec.tokenCode}</p>
                        <p className="font-semibold text-slate-900 truncate">{rec.doctorName}</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {rec.visitDate} · {rec.patientName}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={receiptDownloading}
                        onClick={() => handleDownloadReceipt(rec)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg shrink-0 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Receipt
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {doctorTab === 'today' || doctorTab === 'upcoming' ? (
              (() => {
                const list = doctorTab === 'today' ? todaysSchedules : upcomingSchedules;
                if (list.length === 0) {
                  return (
                    <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
                      {doctorTab === 'today' ? t('noDoctorsToday') : t('noUpcomingDoctors')}
                    </div>
                  );
                }
                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {list.map((sched) => {
                      const docObj = doctorMap.get(sched.doctorId);
                      const isFull = sched.bookedTokens >= sched.maxTokens;
                      return (
                        <div
                          key={sched.id}
                          className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row gap-5"
                        >
                          {renderDoctorPhoto(
                            docObj?.photoUrl,
                            sched.doctorName,
                            sched.visitDate,
                            Boolean(docObj?.dailyVisit || sched.dailyVisit)
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-xs text-emerald-700 font-medium">
                              {docObj?.verified ? 'Verified Doctor' : 'Visiting Doctor'} · {docObj?.specialization || 'Consultation'}
                              {docObj?.dailyVisit || sched.dailyVisit ? ' · Daily Visit' : ''}
                            </p>
                            <h3 className="text-lg font-bold text-slate-900 mt-0.5">{sched.doctorName}</h3>
                            <p className="text-xs text-slate-600">{docObj?.qualification}</p>

                            <div className="mt-3 space-y-1 text-xs text-slate-600">
                              <p className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                <span className="font-mono-num">{sched.visitDate}</span>
                                <span>·</span>
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span className="font-medium text-slate-800">{getScheduleDisplayTime(sched)}</span>
                              </p>
                              <p className="font-mono-num">
                                Fee: <strong className="text-slate-900">{formatINR(docObj?.consultationFee || 0)}</strong>
                              </p>
                            </div>

                            <div className="mt-4">
                              <button
                                type="button"
                                disabled={!docObj || isFull}
                                onClick={() => docObj && openDoctorDetail(docObj, sched)}
                                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:bg-slate-200 disabled:text-slate-500"
                              >
                                {isFull ? 'Bookings Closed' : t('bookAppointment')}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {doctors
                  .filter((d) => d.active !== false)
                  .map((docObj) => {
                    const visitDate = resolveDoctorVisitDate(docObj);
                    return (
                    <div key={docObj.id} className="bg-white border border-slate-200 rounded-xl p-6 flex gap-5">
                      {renderDoctorPhoto(docObj.photoUrl, docObj.name, visitDate, Boolean(docObj.dailyVisit))}
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-emerald-700 font-medium">
                          {docObj.verified ? 'Verified' : 'Visiting'} · {docObj.specialization}
                          {docObj.dailyVisit ? ' · Daily Visit' : ''}
                        </p>
                        <h3 className="text-lg font-bold text-slate-900 mt-0.5">{docObj.name}</h3>
                        <p className="text-xs text-slate-600">{docObj.qualification}</p>
                        {docObj.registrationNo ? (
                          <p className="text-xs text-slate-500 font-mono-num mt-1">Reg No: {docObj.registrationNo}</p>
                        ) : null}
                        <p className="text-xs font-semibold text-slate-900 font-mono-num mt-2">
                          {t('consultationFee')}: {formatINR(docObj.consultationFee)}
                        </p>
                        <button
                          type="button"
                          onClick={() => openDoctorDetail(docObj)}
                          className="mt-3 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          {t('viewDetails')} & Book
                        </button>
                      </div>
                    </div>
                    );
                  })}
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== DOCTOR DETAIL & APPOINTMENT BOOKING (WITH BACK NAV) ==================== */}
        {view === 'doctor_detail' && selectedDoctor ? (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
            <button
              type="button"
              onClick={() => setView('doctors')}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6"
            >
              <ArrowLeft className="w-4 h-4" />
              {t('back')}
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-4">
                  {renderDoctorPhoto(
                    selectedDoctor.photoUrl,
                    selectedDoctor.name,
                    resolveDoctorVisitDate(
                      selectedDoctor,
                      schedules.find((s) => s.id === selectedScheduleId)?.visitDate
                    ),
                    Boolean(selectedDoctor.dailyVisit)
                  )}
                  <div>
                    <p className="text-xs text-emerald-700 font-semibold">
                      {selectedDoctor.verified ? 'Verified Doctor' : 'Visiting Specialist'}
                    </p>
                    <h1 className="text-xl font-bold text-slate-900 mt-0.5">{selectedDoctor.name}</h1>
                    <p className="text-xs text-slate-600">{selectedDoctor.qualification}</p>
                    <p className="text-xs text-slate-500 mt-0.5">{selectedDoctor.specialization}</p>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-3 pt-4 border-t border-slate-100 text-xs">
                  <div>
                    <dt className="text-slate-500">Consultation Fee</dt>
                    <dd className="text-base font-bold text-slate-900 font-mono-num mt-0.5">
                      {formatINR(selectedDoctor.consultationFee)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Experience</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">
                      {selectedDoctor.experienceYears ? `${selectedDoctor.experienceYears} years` : 'Senior Specialist'}
                    </dd>
                  </div>
                  {selectedDoctor.registrationNo ? (
                    <div className="col-span-2">
                      <dt className="text-slate-500">Medical Registration</dt>
                      <dd className="font-mono-num text-slate-800 mt-0.5">{selectedDoctor.registrationNo}</dd>
                    </div>
                  ) : null}
                </dl>

                {selectedDoctor.bio ? (
                  <p className="text-sm text-slate-600 leading-relaxed pt-2 border-t border-slate-100">
                    {selectedDoctor.bio}
                  </p>
                ) : null}
              </div>

              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                {bookingResult ? (
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <h2 className="text-xl font-bold text-slate-900">Appointment Confirmed</h2>
                          <p className="text-sm text-slate-600 mt-1">
                            Instant notification sent to Store Admin Panel. Download your official booking receipt below.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Printable / Downloadable Official Receipt Preview */}
                    <div className="rounded-xl border border-emerald-200 overflow-hidden bg-white">
                      <div className="bg-emerald-700 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold tracking-wide uppercase">{settings.storeName}</p>
                          <p className="text-[11px] text-emerald-100">{settings.address}</p>
                        </div>
                        <span className="text-xs font-semibold bg-white/15 px-2.5 py-1 rounded">
                          Official Receipt
                        </span>
                      </div>
                      <div className="p-5 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs font-medium text-emerald-800">Unique Daily Token Number</p>
                          <p className="text-3xl font-bold text-emerald-900 font-mono-num mt-1">
                            {bookingResult.tokenCode}
                          </p>
                        </div>
                        <div className="text-right text-xs text-emerald-900 space-y-0.5">
                          <p className="font-semibold text-sm">{bookingResult.doctorName}</p>
                          <p className="font-mono-num">{bookingResult.visitDate} · {bookingResult.timeSlot}</p>
                          <p className="font-medium">
                            {bookingResult.patientName}
                            {bookingResult.patientAge ? ` (${bookingResult.patientAge} yrs)` : ''} · {bookingResult.patientPhone}
                          </p>
                        </div>
                      </div>
                      <div className="px-5 py-3.5 bg-white grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-b border-slate-100">
                        <div>
                          <p className="text-slate-500">Consultation Fee</p>
                          <p className="font-bold text-slate-900 font-mono-num mt-0.5">
                            {formatINR(bookingResult.consultationFee)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Payment Mode</p>
                          <p className="font-semibold text-slate-900 mt-0.5">
                            {bookingResult.paymentMethod === 'upi' ? 'Online UPI' : 'Pay at Clinic'}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-500">Booked On</p>
                          <p className="font-medium text-slate-800 mt-0.5">
                            {new Date(bookingResult.bookedAt).toLocaleString('en-IN')}
                          </p>
                        </div>
                        {bookingResult.upiPayerName ? (
                          <div>
                            <p className="text-slate-500">Paid By (UPI Name)</p>
                            <p className="font-semibold text-slate-900 mt-0.5">{bookingResult.upiPayerName}</p>
                          </div>
                        ) : null}
                        {bookingResult.utrNumber ? (
                          <div className="col-span-2">
                            <p className="text-slate-500">UTR / Transaction Reference No.</p>
                            <p className="font-bold text-emerald-800 font-mono-num mt-0.5">
                              {bookingResult.utrNumber}
                            </p>
                          </div>
                        ) : null}
                      </div>
                      <div className="p-4 bg-slate-50 flex flex-wrap items-center gap-2.5 no-print">
                        <button
                          type="button"
                          disabled={receiptDownloading}
                          onClick={() =>
                            handleDownloadReceipt(buildReceiptFromResult(bookingResult, bookingPaymentStatus))
                          }
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50"
                        >
                          <Download className="w-4 h-4" />
                          {receiptDownloading ? 'Generating Receipt...' : 'Download Receipt (PNG)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors"
                        >
                          <Printer className="w-4 h-4" />
                          Print Receipt
                        </button>
                      </div>
                    </div>

                    {/* Payment Summary (UPI UTR Confirmed or Pay at Clinic) */}
                    {bookingResult.paymentMethod === 'upi' && bookingResult.utrNumber ? (
                      <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3">
                        <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-emerald-950 space-y-1">
                          <p className="font-bold text-sm text-emerald-900">
                            UPI Payment Details Submitted & Confirmed ({formatINR(bookingResult.consultationFee)})
                          </p>
                          <p>
                            Paid By: <strong>{bookingResult.upiPayerName || bookingResult.patientName}</strong> · UTR:{' '}
                            <strong className="font-mono-num">{bookingResult.utrNumber}</strong>
                          </p>
                          <p className="text-emerald-800">
                            Your UTR and sender name have been sent to {settings.storeName} Admin for quick cross-check. Please carry your downloaded receipt at the clinic.
                          </p>
                        </div>
                      </div>
                    ) : bookingResult.paymentMethod === 'upi' &&
                      bookingResult.paymentRequestId &&
                      bookingResult.upiIntentUrl ? (
                      <UpiPaymentPanel
                        referenceId={bookingResult.paymentRequestId}
                        amount={bookingResult.consultationFee}
                        upiId={settings.upiId}
                        merchantName={settings.upiMerchantName}
                        upiIntentUrl={bookingResult.upiIntentUrl}
                        gatewayOrderId={bookingResult.gatewayOrderId}
                        status={bookingPaymentStatus}
                        onStatusChecked={(data) => setBookingPaymentStatus(data.status)}
                      />
                    ) : (
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-3">
                        <Wallet className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                        <div className="text-xs text-slate-700 space-y-1">
                          <p className="font-semibold text-slate-900 text-sm">
                            Pay at Clinic Selected ({formatINR(bookingResult.consultationFee)})
                          </p>
                          <p>
                            Please pay the consultation fee at the {settings.storeName} counter when you arrive for your token.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Direct Store Owner WhatsApp Share Card */}
                    <div className="p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-3 no-print">
                      <div className="flex items-start gap-2.5">
                        <MessageCircle className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            Send Booking Details to Store WhatsApp ({settings.phone})
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Store Admin has been notified automatically. You can also send your token details on WhatsApp in one tap.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        {bookingResult.whatsapp.adminWhatsappUrl ? (
                          <a
                            href={bookingResult.whatsapp.adminWhatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                          >
                            <MessageCircle className="w-4 h-4" />
                            Send Details on Store WhatsApp
                          </a>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 no-print">
                      {user ? (
                        <button
                          type="button"
                          onClick={() => navigate('account')}
                          className="px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                        >
                          View in My Appointments
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setBookingResult(null);
                          setBookingStep('details');
                        }}
                        className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        Book Another Token
                      </button>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const docSchedules = schedules.filter(
                      (s) => s.doctorId === selectedDoctor.id && s.status === 'scheduled' && s.visitDate >= today
                    );
                    if (docSchedules.length === 0) {
                      return (
                        <div className="space-y-4">
                          <h2 className="text-lg font-bold text-slate-900">{t('bookAppointment')}</h2>
                          <p className="text-sm text-slate-600 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                            No active visiting schedules posted for this doctor yet. Please check back soon or call {settings.phone}.
                          </p>
                        </div>
                      );
                    }
                    const activeSched = docSchedules.find((s) => s.id === selectedScheduleId) || docSchedules[0];

                    return bookingStep === 'details' ? (
                      <form onSubmit={handleProceedToAppointmentPayment} className="space-y-5">
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                          <h2 className="text-lg font-bold text-slate-900">{t('bookAppointment')}</h2>
                          <span className="text-xs font-semibold text-emerald-700">Step 1 of 2 · Patient Details</span>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-2">
                            Select Visiting Date & Time
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {docSchedules.map((sc) => {
                              const isSel = activeSched.id === sc.id;
                              const visitTimeLabel = getScheduleDisplayTime(sc);
                              return (
                                <button
                                  key={sc.id}
                                  type="button"
                                  onClick={() => {
                                    setSelectedScheduleId(sc.id);
                                    setSelectedSlot(visitTimeLabel);
                                  }}
                                  className={`p-3 text-left rounded-lg border transition-colors ${
                                    isSel
                                      ? 'border-emerald-700 bg-emerald-50/70'
                                      : 'border-slate-200 bg-white hover:border-slate-300'
                                  }`}
                                >
                                  <p className="text-sm font-semibold text-slate-900 font-mono-num">
                                    {sc.visitDate === today ? `Today (${sc.visitDate})` : sc.visitDate}
                                  </p>
                                  <p className="text-xs text-emerald-800 font-medium mt-0.5 flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span>{visitTimeLabel}</span>
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Patient Full Name *</label>
                            <input
                              type="text"
                              required
                              value={patientName}
                              onChange={(e) => setPatientName(e.target.value)}
                              placeholder="Enter patient name"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Patient WhatsApp / Phone *</label>
                            <input
                              type="tel"
                              required
                              value={patientPhone}
                              onChange={(e) => setPatientPhone(e.target.value)}
                              placeholder="10-digit mobile number"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Age (Optional)</label>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              value={patientAge}
                              onChange={(e) => setPatientAge(e.target.value)}
                              placeholder="Years"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">Reason / Symptoms</label>
                            <input
                              type="text"
                              value={symptoms}
                              onChange={(e) => setSymptoms(e.target.value)}
                              placeholder="Brief note for doctor"
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                        </div>

                        {bookingError ? (
                          <p className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                            {bookingError}
                          </p>
                        ) : null}

                        <button
                          type="submit"
                          disabled={activeSched.bookedTokens >= activeSched.maxTokens}
                          className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50"
                        >
                          {activeSched.bookedTokens >= activeSched.maxTokens
                            ? 'All Tokens Booked'
                            : `Continue to Payment Option (${formatINR(selectedDoctor.consultationFee)})`}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleBookAppointment} className="space-y-5">
                        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                          <div>
                            <h2 className="text-lg font-bold text-slate-900">Select Payment Option</h2>
                            <p className="text-xs text-slate-500 mt-0.5">Step 2 of 2 · Review details & choose how to pay</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setBookingError('');
                              setBookingStep('details');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Edit Details
                          </button>
                        </div>

                        {/* Summary Card */}
                        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                          <div>
                            <p className="text-slate-500">Doctor & Schedule</p>
                            <p className="font-semibold text-slate-900 mt-0.5">{selectedDoctor.name}</p>
                            <p className="text-slate-600 font-mono-num">{activeSched.visitDate} · {selectedSlot}</p>
                          </div>
                          <div>
                            <p className="text-slate-500">Patient Details</p>
                            <p className="font-semibold text-slate-900 mt-0.5">
                              {patientName}{patientAge ? ` (${patientAge} yrs)` : ''}
                            </p>
                            <p className="text-slate-600 font-mono-num">{patientPhone}</p>
                            {symptoms.trim() ? (
                              <p className="text-slate-600 mt-0.5 line-clamp-1">Note: {symptoms.trim()}</p>
                            ) : null}
                          </div>
                          <div className="sm:col-span-2 pt-2.5 border-t border-slate-200 flex items-center justify-between">
                            <span className="font-semibold text-slate-700">Consultation Fee</span>
                            <span className="text-base font-bold text-emerald-700 font-mono-num">
                              {formatINR(selectedDoctor.consultationFee)}
                            </span>
                          </div>
                        </div>

                        {/* Payment Method Selector */}
                        <div className="space-y-2.5">
                          <label className="block text-xs font-semibold text-slate-700">
                            Choose Payment Method
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                              type="button"
                              onClick={() => setAppointmentPaymentMethod('upi')}
                              className={`p-4 text-left rounded-xl border transition-colors ${
                                appointmentPaymentMethod === 'upi'
                                  ? 'border-emerald-700 bg-emerald-50/70'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                                <CreditCard className="w-4 h-4 text-emerald-700 shrink-0" />
                                <span>Pay Online (UPI / QR)</span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">
                                Google Pay, PhonePe, Paytm or BHIM QR ({settings.upiId})
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => setAppointmentPaymentMethod('clinic')}
                              className={`p-4 text-left rounded-xl border transition-colors ${
                                appointmentPaymentMethod === 'clinic'
                                  ? 'border-emerald-700 bg-emerald-50/70'
                                  : 'border-slate-200 bg-white hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                                <Wallet className="w-4 h-4 text-emerald-700 shrink-0" />
                                <span>Pay at Clinic (Cash)</span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1">
                                Pay directly at Dev Medicine Store counter during your visit
                              </p>
                            </button>
                          </div>
                        </div>

                        {/* Inline UPI QR + Mandatory Payer Name & UTR Verification when Online UPI is selected */}
                        {appointmentPaymentMethod === 'upi' && selectedDoctor.consultationFee > 0 ? (
                          <div className="p-5 bg-emerald-50/50 border border-emerald-200 rounded-xl space-y-4">
                            <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b border-emerald-200/80">
                              <div className="w-36 h-36 bg-white border border-slate-200 rounded-xl p-2 flex items-center justify-center shrink-0">
                                {step2QrDataUrl ? (
                                  <img
                                    src={step2QrDataUrl}
                                    alt="Scan UPI QR Code"
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <span className="text-[11px] text-slate-400">Loading QR...</span>
                                )}
                              </div>
                              <div className="flex-1 space-y-2 text-center sm:text-left">
                                <p className="text-sm font-bold text-slate-900">
                                  1. Pay {formatINR(selectedDoctor.consultationFee)} via UPI
                                </p>
                                <p className="text-xs text-slate-600">
                                  Scan the QR code or pay to UPI ID below using PhonePe, Google Pay, Paytm, or BHIM:
                                </p>
                                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                                  <code className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-semibold text-slate-900">
                                    {settings.upiId}
                                  </code>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(settings.upiId).catch(() => {});
                                      setUpiIdCopied(true);
                                      setTimeout(() => setUpiIdCopied(false), 2000);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    {upiIdCopied ? 'Copied!' : 'Copy UPI ID'}
                                  </button>
                                </div>
                                {step2UpiIntentUrl ? (
                                  <div className="pt-1">
                                    <a
                                      href={step2UpiIntentUrl}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      Open GPay / PhonePe / Paytm
                                    </a>
                                  </div>
                                ) : null}
                              </div>
                            </div>

                            <div className="space-y-3">
                              <p className="text-sm font-bold text-slate-900">
                                2. Enter Payment Proof to Confirm & Get Receipt
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                                    Payer Name (Jis naam se payment kiya) *
                                  </label>
                                  <input
                                    type="text"
                                    required
                                    value={upiPayerName}
                                    onChange={(e) => setUpiPayerName(e.target.value)}
                                    placeholder="e.g., Rajesh Kumar (Bank/UPI Name)"
                                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                                  />
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    Enter the exact name from whose UPI/bank account the amount was sent.
                                  </p>
                                </div>
                                <div>
                                  <label className="block text-xs font-semibold text-slate-800 mb-1">
                                    UTR / Transaction Reference No. *
                                  </label>
                                  <input
                                    type="text"
                                    required
                                    value={upiUtrNumber}
                                    onChange={(e) => setUpiUtrNumber(e.target.value)}
                                    placeholder="e.g., 412345678901 (12-digit UTR)"
                                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono-num uppercase focus:outline-none focus:border-emerald-600"
                                  />
                                  <p className="text-[11px] text-slate-500 mt-1">
                                    Check your PhonePe / GPay / Paytm receipt for the 12-digit UTR / UPI Ref No.
                                  </p>
                                </div>
                              </div>
                            </div>
                          </div>
                        ) : null}

                        <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                          Your appointment details{appointmentPaymentMethod === 'upi' ? ', UPI Payer Name & UTR' : ''} will be sent directly to our <strong>Admin Panel</strong> and ready for instant confirmation on <strong>Store WhatsApp ({settings.phone})</strong>.
                        </div>

                        {bookingError ? (
                          <p className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                            {bookingError}
                          </p>
                        ) : null}

                        <button
                          type="submit"
                          disabled={bookingBusy}
                          className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50"
                        >
                          {bookingBusy
                            ? 'Confirming Payment & Generating Receipt...'
                            : appointmentPaymentMethod === 'upi'
                            ? `Confirm Payment & Get Receipt (${formatINR(selectedDoctor.consultationFee)})`
                            : `Confirm Booking & Get Receipt — Pay at Clinic (${formatINR(selectedDoctor.consultationFee)})`}
                        </button>
                      </form>
                    );
                  })()
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* ==================== PRESCRIPTION UPLOAD ==================== */}
        {view === 'prescription' ? (
          <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{t('uploadPrescription')}</h1>
              <p className="text-sm text-slate-600 mt-1">{t('pharmacistReviewNote')}</p>
            </div>

            <form onSubmit={handleStandaloneRxUpload} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Prescription Photo or PDF (JPG, PNG, WEBP, PDF · Max 5MB)
                </label>
                <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-emerald-600 bg-slate-50/50">
                  <Upload className="w-6 h-6 text-emerald-700 mb-2" />
                  <span className="text-sm font-medium text-slate-800">
                    {rxFile ? rxFile.name : 'Click to select prescription file'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => setRxFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Contact Mobile Number</label>
                  <input
                    type="tel"
                    required
                    value={rxPhone}
                    onChange={(e) => setRxPhone(e.target.value)}
                    placeholder="10-digit phone number"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Notes for Pharmacist</label>
                  <input
                    type="text"
                    value={rxNotes}
                    onChange={(e) => setRxNotes(e.target.value)}
                    placeholder="e.g., Need 15 days dosage"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              {rxFeedback ? (
                <p className="p-3 text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg">
                  {rxFeedback}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={rxBusy}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
              >
                {rxBusy ? 'Uploading...' : user ? 'Submit for Pharmacist Review' : 'Sign In to Upload'}
              </button>
            </form>

            {user && myPrescriptions.length > 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <h2 className="text-base font-bold text-slate-900 mb-4">{t('myPrescriptions')}</h2>
                <div className="divide-y divide-slate-100">
                  {myPrescriptions.map((rx) => (
                    <div key={rx.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <p className="font-medium text-slate-900">{rx.fileName}</p>
                        <p className="text-xs text-slate-500">
                          {formatTimestamp(rx.createdAt)} · Status:{' '}
                          <strong
                            className={
                              rx.status === 'approved'
                                ? 'text-emerald-700'
                                : rx.status === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }
                          >
                            {rx.status.replace('_', ' ')}
                          </strong>
                        </p>
                        {rx.pharmacistNotes ? (
                          <p className="text-xs text-slate-600 mt-0.5">Pharmacist: {rx.pharmacistNotes}</p>
                        ) : null}
                      </div>
                      <a
                        href={rx.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
                      >
                        View File
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== CART & CHECKOUT ==================== */}
        {view === 'cart' ? (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
            <button
              type="button"
              onClick={() => navigate('medicines')}
              className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6"
            >
              <ArrowLeft className="w-4 h-4" />
              Continue Shopping
            </button>

            {orderSuccess ? (
              <div className="max-w-3xl mx-auto space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl p-7">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <h1 className="text-2xl font-bold text-slate-900">
                        Order Placed Successfully
                      </h1>
                      <p className="text-sm text-slate-600 mt-1">
                        {orderSuccess.requiresPrescription
                          ? 'Your order contains prescription medicines and is currently queued for authorized pharmacist review before fulfilment.'
                          : 'Your order has been received by Dev Medicine Store Bahanaga.'}
                      </p>
                      <div className="mt-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                            Your Order Tracking ID
                          </p>
                          <p className="text-lg font-bold font-mono-num text-emerald-950">
                            {orderSuccess.orderNumber}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(orderSuccess.orderNumber);
                              setCopiedOrderId(true);
                              setTimeout(() => setCopiedOrderId(false), 2000);
                            } catch {
                              // Ignore clipboard errors
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          {copiedOrderId ? 'Copied!' : 'Copy Order ID'}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => openTrackWithOrderId(orderSuccess.orderNumber)}
                      className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      Track This Order
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderSuccess(null);
                        navigate('medicines');
                      }}
                      className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                    >
                      Back to Store
                    </button>
                  </div>
                </div>

                {orderSuccess.paymentMethod === 'upi' && orderSuccess.utrNumber ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="text-xs text-emerald-950 space-y-1">
                      <p className="font-bold text-sm">UPI Payment Proof Submitted</p>
                      <p>
                        Account Holder / Paid By:{' '}
                        <strong>{orderSuccess.upiPayerName || checkoutName}</strong> · UTR / Ref No:{' '}
                        <strong className="font-mono-num">{orderSuccess.utrNumber}</strong>
                      </p>
                      <p className="text-emerald-800">
                        Amount {formatINR(orderSuccess.totalAmount)} sent to {settings.upiId}. Our pharmacy admin will match this UTR in bank records and confirm dispatch shortly.
                      </p>
                    </div>
                  </div>
                ) : orderSuccess.paymentMethod === 'upi' &&
                orderSuccess.paymentRequestId &&
                orderSuccess.upiIntentUrl ? (
                  <UpiPaymentPanel
                    referenceId={orderSuccess.paymentRequestId}
                    amount={orderSuccess.totalAmount}
                    upiId={settings.upiId}
                    merchantName={settings.upiMerchantName}
                    upiIntentUrl={orderSuccess.upiIntentUrl}
                    gatewayOrderId={orderSuccess.gatewayOrderId}
                    status="pending"
                  />
                ) : null}
              </div>
            ) : cart.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
                <p className="text-base font-medium text-slate-700">{t('emptyCart')}</p>
                <button
                  type="button"
                  onClick={() => navigate('medicines')}
                  className="mt-4 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  {t('heroPrimaryCta')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                  <h1 className="text-xl font-bold text-slate-900 mb-4">
                    {t('navCart')} ({cartCount})
                  </h1>
                  <div className="divide-y divide-slate-100">
                    {cart.map((item) => (
                      <div key={item.medicine.id} className="py-4 flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900">{item.medicine.name}</h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {formatINR(item.medicine.sellingPrice)} · GST {item.medicine.gstRate}%
                            {item.medicine.requiresPrescription ? ' · Rx Required' : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center border border-slate-200 rounded-lg">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.medicine.id, item.quantity - 1)}
                              className="p-1.5 text-slate-600 hover:text-slate-900"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-2.5 text-xs font-mono-num font-semibold">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.medicine.id, item.quantity + 1)}
                              className="p-1.5 text-slate-600 hover:text-slate-900"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <span className="text-sm font-bold text-slate-900 font-mono-num w-20 text-right">
                            {formatINR(item.medicine.sellingPrice * item.quantity)}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.medicine.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600"
                            aria-label="Remove item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={handlePlaceOrder}
                  className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
                >
                  <h2 className="text-lg font-bold text-slate-900">{t('checkout')}</h2>

                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between text-slate-600">
                      <span>Taxable {t('subtotal')}</span>
                      <span className="font-mono-num">{formatINR(cartSummary.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>{t('gstLabel')}</span>
                      <span className="font-mono-num">{formatINR(cartSummary.gstAmount)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>{t('deliveryFee')} (Free above {formatINR(settings.freeDeliveryAbove)})</span>
                      <span className="font-mono-num">
                        {cartSummary.deliveryFee === 0 ? t('freeDelivery') : formatINR(cartSummary.deliveryFee)}
                      </span>
                    </div>
                    <div className="flex justify-between text-base font-bold text-slate-900 pt-3 border-t border-slate-200">
                      <span>{t('total')}</span>
                      <span className="font-mono-num">{formatINR(cartSummary.totalAmount)}</span>
                    </div>
                  </div>

                  {cartSummary.requiresPrescription ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3">
                      <p className="text-xs font-semibold text-amber-900">
                        Prescription Required — Pharmacist Verification Mandatory
                      </p>
                      {myPrescriptions.length > 0 ? (
                        <select
                          value={selectedRxId}
                          onChange={(e) => setSelectedRxId(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-amber-300 rounded-lg"
                        >
                          <option value="">Upload a new prescription file below</option>
                          {myPrescriptions.map((rx) => (
                            <option key={rx.id} value={rx.id}>
                              {rx.fileName} ({rx.status})
                            </option>
                          ))}
                        </select>
                      ) : null}
                      {!selectedRxId ? (
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          onChange={(e) => setCheckoutRxFile(e.target.files?.[0] || null)}
                          className="block w-full text-xs text-slate-700"
                        />
                      ) : null}
                    </div>
                  ) : null}

                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      required
                      value={checkoutName}
                      onChange={(e) => setCheckoutName(e.target.value)}
                      placeholder="Full Name"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="tel"
                      required
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      placeholder="10-digit Mobile Number"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <textarea
                      required
                      rows={2}
                      value={checkoutAddress}
                      onChange={(e) => setCheckoutAddress(e.target.value)}
                      placeholder="Full Delivery Address (House / Street / Landmark)"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={checkoutCity}
                        onChange={(e) => setCheckoutCity(e.target.value)}
                        placeholder="Town / City"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        value={checkoutPincode}
                        onChange={(e) => setCheckoutPincode(e.target.value)}
                        placeholder="Pincode"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <p className="text-xs font-semibold text-slate-700">Payment Method</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('upi')}
                        className={`p-3 text-left rounded-lg border text-xs ${
                          paymentMethod === 'upi'
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-900 font-semibold'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {t('payWithUpi')}
                        <span className="block text-[11px] font-normal text-slate-500 mt-0.5 truncate">
                          {t('upiIdLabel')}: {settings.upiId}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMethod('cod')}
                        className={`p-3 text-left rounded-lg border text-xs ${
                          paymentMethod === 'cod'
                            ? 'border-emerald-700 bg-emerald-50 text-emerald-900 font-semibold'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        {t('cashOnDelivery')}
                        <span className="block text-[11px] font-normal text-slate-500 mt-0.5">
                          Pay at doorstep
                        </span>
                      </button>
                    </div>

                    {paymentMethod === 'upi' ? (
                      <div className="mt-3 p-4 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-3.5">
                        <div className="flex flex-col sm:flex-row items-center gap-3.5 pb-3.5 border-b border-emerald-200/80">
                          <div className="w-28 h-28 bg-white border border-slate-200 rounded-lg p-1.5 flex items-center justify-center shrink-0">
                            {orderQrDataUrl ? (
                              <img
                                src={orderQrDataUrl}
                                alt="Scan UPI QR Code"
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-400">Loading QR...</span>
                            )}
                          </div>
                          <div className="flex-1 space-y-1.5 text-center sm:text-left min-w-0">
                            <p className="text-xs font-bold text-slate-900">
                              1. Pay {formatINR(cartSummary.totalAmount)} via UPI
                            </p>
                            <p className="text-[11px] text-slate-600">
                              Scan QR or pay to our UPI ID using PhonePe, Google Pay, or Paytm:
                            </p>
                            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5">
                              <code className="px-2 py-1 bg-white border border-slate-200 rounded text-[11px] font-mono font-semibold text-slate-900 truncate max-w-full">
                                {settings.upiId}
                              </code>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(settings.upiId).catch(() => {});
                                  setOrderUpiIdCopied(true);
                                  setTimeout(() => setOrderUpiIdCopied(false), 2000);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded"
                              >
                                <Copy className="w-3 h-3" />
                                {orderUpiIdCopied ? 'Copied!' : 'Copy'}
                              </button>
                            </div>
                            {orderUpiIntentUrl ? (
                              <div className="pt-0.5">
                                <a
                                  href={orderUpiIntentUrl}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  Open GPay / PhonePe / Paytm
                                </a>
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-xs font-bold text-slate-900">
                            2. Enter Payment Proof to Confirm Order
                          </p>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                              Account Holder / Payer Name (Jis bank account / naam se paisa bheja) *
                            </label>
                            <input
                              type="text"
                              required
                              value={orderUpiPayerName}
                              onChange={(e) => setOrderUpiPayerName(e.target.value)}
                              placeholder="e.g., Rajesh Kumar (Bank / UPI Name)"
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-800 mb-1">
                              UTR / UPI Transaction Ref Number *
                            </label>
                            <input
                              type="text"
                              required
                              value={orderUtrNumber}
                              onChange={(e) => setOrderUtrNumber(e.target.value)}
                              placeholder="e.g., 412345678901 (12-digit UTR)"
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-mono-num uppercase focus:outline-none focus:border-emerald-600"
                            />
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {checkoutError ? (
                    <p className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                      {checkoutError}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={checkoutBusy}
                    className="w-full py-3 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {checkoutBusy
                      ? 'Submitting Order...'
                      : user
                      ? `${t('placeOrder')} · ${formatINR(cartSummary.totalAmount)}`
                      : 'Sign In to Checkout'}
                  </button>
                </form>
              </div>
            )}
          </div>
        ) : null}

        {/* ==================== PUBLIC ORDER TRACKING (NO SIGN IN REQUIRED) ==================== */}
        {view === 'track' ? (
          <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">{t('navTrack')}</h1>
              <p className="text-sm text-slate-500 mt-1">
                Enter your Order ID below to check live order status (Pending, Verified, Packed, Out for Delivery, Delivered) — no sign-in required.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleTrackLookup();
              }}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row gap-3"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  value={trackInput}
                  onChange={(e) => setTrackInput(e.target.value)}
                  placeholder="Enter Order ID (e.g., ORD-261209-1234)"
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono-num bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-700"
                />
              </div>
              <button
                type="submit"
                disabled={trackLoading}
                className="px-6 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {trackLoading ? 'Checking...' : 'Track Order'}
              </button>
            </form>

            {trackError ? (
              <div className="p-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl">
                {trackError}
              </div>
            ) : null}

            {trackedOrder ? (
              (() => {
                const statusLabelMap: Record<Order['orderStatus'], string> = {
                  placed: 'Pending',
                  awaiting_rx_review: 'Pending (Prescription Review)',
                  confirmed: 'Verified',
                  packed: 'Packed',
                  assigned: 'Delivery Assigned',
                  out_for_delivery: 'Out for Delivery',
                  delivered: 'Delivered',
                  cancelled: 'Cancelled',
                };
                const timelineSteps: Array<{ key: string; label: string; desc: string }> = [
                  { key: 'pending', label: 'Pending', desc: 'Order received' },
                  { key: 'verified', label: 'Verified', desc: 'Store confirmed' },
                  { key: 'packed', label: 'Packed', desc: 'Ready to dispatch' },
                  { key: 'out_for_delivery', label: 'Out for Delivery', desc: 'On the way' },
                  { key: 'delivered', label: 'Delivered', desc: 'Completed' },
                ];
                const stageIndexMap: Record<Order['orderStatus'], number> = {
                  placed: 0,
                  awaiting_rx_review: 0,
                  confirmed: 1,
                  packed: 2,
                  assigned: 2,
                  out_for_delivery: 3,
                  delivered: 4,
                  cancelled: -1,
                };
                const activeStage = stageIndexMap[trackedOrder.orderStatus] ?? 0;

                return (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                      <div>
                        <p className="text-xs font-medium text-slate-500">Order Tracking ID</p>
                        <p className="text-xl font-bold text-slate-900 font-mono-num">
                          {trackedOrder.orderNumber}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Placed: {new Date(trackedOrder.placedAt).toLocaleString('en-IN')} · {trackedOrder.itemCount} item(s) ·{' '}
                          {trackedOrder.paymentMethod.toUpperCase()} ({trackedOrder.paymentStatus})
                        </p>
                      </div>
                      <div className="text-right space-y-1">
                        <p className="text-lg font-bold text-slate-900 font-mono-num">
                          {formatINR(trackedOrder.totalAmount)}
                        </p>
                        <span
                          className={`inline-block px-2.5 py-1 text-xs font-semibold rounded-md ${
                            trackedOrder.orderStatus === 'cancelled'
                              ? 'bg-red-50 text-red-700 border border-red-200'
                              : trackedOrder.orderStatus === 'delivered'
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {statusLabelMap[trackedOrder.orderStatus]}
                        </span>
                      </div>
                    </div>

                    {trackedOrder.orderStatus !== 'cancelled' ? (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                          {timelineSteps.map((step, idx) => {
                            const completed = activeStage >= idx;
                            const isCurrent = activeStage === idx;
                            return (
                              <div
                                key={step.key}
                                className={`p-3 rounded-lg border ${
                                  isCurrent
                                    ? 'border-emerald-700 bg-emerald-50/70'
                                    : completed
                                    ? 'border-emerald-200 bg-white'
                                    : 'border-slate-200 bg-slate-50/60'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <span
                                    className={`w-6 h-6 rounded-full text-xs font-bold font-mono-num flex items-center justify-center ${
                                      completed
                                        ? 'bg-emerald-700 text-white'
                                        : 'bg-slate-200 text-slate-500'
                                    }`}
                                  >
                                    {idx + 1}
                                  </span>
                                  {completed ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                                  ) : (
                                    <Clock className="w-4 h-4 text-slate-300" />
                                  )}
                                </div>
                                <p
                                  className={`text-xs font-bold ${
                                    completed ? 'text-slate-900' : 'text-slate-400'
                                  }`}
                                >
                                  {step.label}
                                </p>
                                <p className="text-[11px] text-slate-500">{step.desc}</p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm font-medium text-red-800">
                        This order has been cancelled.
                      </div>
                    )}

                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <Truck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                        <div className="text-xs text-slate-700 space-y-0.5">
                          <p className="font-semibold text-slate-900">Latest Status Update</p>
                          <p>
                            {trackedOrder.trackingNote ||
                              `Order is currently marked as ${statusLabelMap[trackedOrder.orderStatus]}.`}
                          </p>
                          {trackedOrder.deliveryStaffName ? (
                            <p className="text-slate-600">
                              Delivery Partner: <strong>{trackedOrder.deliveryStaffName}</strong>
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleTrackLookup(trackedOrder.orderNumber)}
                        className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-50 rounded-lg"
                      >
                        Refresh Status
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : !trackSearched ? (
              <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
                <Package className="w-8 h-8 text-emerald-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-900">
                  Track Any Order Using Your Order ID
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  After placing an online order, copy your Order ID (like ORD-...) and search it above to see real-time progress from Pending to Delivered.
                </p>
              </div>
            ) : null}

            {/* Convenience list for signed-in customers without blocking guest lookup */}
            {user && myOrders.length > 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h2 className="text-sm font-bold text-slate-900">Your Recent Orders</h2>
                </div>
                <div className="divide-y divide-slate-100">
                  {myOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold font-mono-num text-slate-900">{ord.orderNumber}</p>
                        <p className="text-xs text-slate-500">
                          {formatTimestamp(ord.createdAt)} · {formatINR(ord.totalAmount)} ·{' '}
                          <span className="capitalize font-medium text-emerald-700">
                            {ord.orderStatus.replace(/_/g, ' ')}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTrackInput(ord.orderNumber);
                          void handleTrackLookup(ord.orderNumber);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                      >
                        View Live Status
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== CUSTOMER ACCOUNT ==================== */}
        {view === 'account' ? (
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            {!user ? (
              <AuthView
                mode="customer"
                onBack={goBack}
                onSuccess={() => navigate('account')}
              />
            ) : (
              <>
                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                      <UserIcon className="w-6 h-6" />
                    </div>
                    <div>
                      <h1 className="text-xl font-bold text-slate-900">
                        {profile?.name || user.displayName || 'Customer Account'}
                      </h1>
                      <p className="text-xs text-slate-500">
                        {user.email} · {user.emailVerified ? 'Verified Account' : 'Email Unverified'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => onSwitchToAdmin()}
                        className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Open {t('adminPanel')}
                      </button>
                    ) : null}
                    {isDelivery ? (
                      <button
                        type="button"
                        onClick={onSwitchToDelivery}
                        className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        Open {t('deliveryPortal')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={async () => {
                        await logout();
                        navigate('home');
                      }}
                      className="px-4 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                    >
                      {t('signOut')}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit overflow-x-auto">
                  {(
                    [
                      ['orders', t('orderHistory')],
                      ['appointments', t('myAppointments')],
                      ['prescriptions', t('myPrescriptions')],
                      ['profile', t('profileDetails')],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAccountTab(id)}
                      className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        accountTab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {accountTab === 'orders' ? (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {myOrders.length === 0 ? (
                      <p className="p-8 text-sm text-slate-500 text-center">No orders placed yet.</p>
                    ) : (
                      myOrders.map((ord) => (
                        <div key={ord.id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-sm">
                          <div>
                            <p className="font-bold text-slate-900 font-mono-num">{ord.orderNumber}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {formatTimestamp(ord.createdAt)} · {ord.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-bold text-slate-900 font-mono-num">{formatINR(ord.totalAmount)}</p>
                            <p className="text-xs text-emerald-700 capitalize">
                              {ord.orderStatus.replace(/_/g, ' ')} · Payment: {ord.paymentStatus}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {accountTab === 'appointments' ? (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {myAppointments.length === 0 ? (
                      <p className="p-8 text-sm text-slate-500 text-center">No doctor appointments booked yet.</p>
                    ) : (
                      myAppointments.map((appt) => (
                        <div key={appt.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="text-xs font-mono-num font-bold text-emerald-700">
                              Token {appt.tokenCode} · {appt.visitDate} ({appt.timeSlot})
                            </p>
                            <h3 className="text-base font-bold text-slate-900 mt-0.5">{appt.doctorName}</h3>
                            <p className="text-xs text-slate-600 mt-0.5">
                              Patient: {appt.patientName} · Fee: {formatINR(appt.consultationFee)} · Status:{' '}
                              <strong className="capitalize">{appt.status.replace(/_/g, ' ')}</strong>
                            </p>
                          </div>

                          {appt.status === 'booked' ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={cancelReasonMap[appt.id] || ''}
                                onChange={(e) =>
                                  setCancelReasonMap((prev) => ({ ...prev, [appt.id]: e.target.value }))
                                }
                                placeholder="Reason for cancellation"
                                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                              />
                              <button
                                type="button"
                                onClick={() => handleRequestCancel(appt)}
                                className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg whitespace-nowrap"
                              >
                                {t('requestCancellation')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {accountTab === 'prescriptions' ? (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {myPrescriptions.length === 0 ? (
                      <p className="p-8 text-sm text-slate-500 text-center">No prescriptions uploaded yet.</p>
                    ) : (
                      myPrescriptions.map((rx) => (
                        <div key={rx.id} className="p-5 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{rx.fileName}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Status: <strong className="capitalize">{rx.status.replace('_', ' ')}</strong>
                              {rx.pharmacistNotes ? ` · Pharmacist: ${rx.pharmacistNotes}` : ''}
                            </p>
                          </div>
                          <a
                            href={rx.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-semibold text-emerald-700 hover:underline"
                          >
                            View
                          </a>
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {accountTab === 'profile' ? (
                  <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                        <input
                          type="text"
                          required
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Mobile Number</label>
                        <input
                          type="tel"
                          value={profilePhone}
                          onChange={(e) => setProfilePhone(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
                      <textarea
                        rows={2}
                        value={profileAddress}
                        onChange={(e) => setProfileAddress(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Town / City</label>
                        <input
                          type="text"
                          value={profileCity}
                          onChange={(e) => setProfileCity(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">Pincode</label>
                        <input
                          type="text"
                          value={profilePincode}
                          onChange={(e) => setProfilePincode(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                    </div>
                    {profileMsg ? <p className="text-xs text-emerald-700 font-medium">{profileMsg}</p> : null}
                    <button
                      type="submit"
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      {t('saveProfile')}
                    </button>
                  </form>
                ) : null}
              </>
            )}
          </div>
        ) : null}
        {/* ==================== STORE GALLERY ==================== */}
        {view === 'gallery' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{t('storeGallery')}</h1>
                <p className="text-sm text-slate-500 mt-1">
                  Photos of {settings.storeName} — storefront, medicine counter, shelves, and doctor consultation room
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start">
                {isAdmin ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowGalleryUploader((prev) => !prev);
                        setGalleryError('');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      {showGalleryUploader ? 'Close Uploader' : 'Add Photo to Gallery'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSwitchToAdmin('store_media')}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                    >
                      Manage in Admin
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSwitchToAdmin('store_media')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Owner: Add Photos
                  </button>
                )}
              </div>
            </div>

            {galleryFeedback ? (
              <div className="p-3.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>{galleryFeedback}</span>
              </div>
            ) : null}
            {galleryError ? (
              <div className="p-3.5 text-xs font-medium text-red-900 bg-red-50 border border-red-200 rounded-lg">
                {galleryError}
              </div>
            ) : null}

            {/* Inline Quick Gallery Uploader (Admin Only) */}
            {isAdmin && showGalleryUploader ? (
              <div className="bg-white border border-emerald-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Upload New Shop Photo(s) to Gallery</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select 1 or multiple photos from your phone or computer gallery — they publish live immediately for all visitors.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Photo Title (Optional)</label>
                    <input
                      type="text"
                      value={newGalleryTitle}
                      onChange={(e) => setNewGalleryTitle(e.target.value)}
                      placeholder="e.g., Front Counter View"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Category</label>
                    <select
                      value={newGalleryCategory}
                      onChange={(e) => setNewGalleryCategory(e.target.value as GalleryCategory)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="storefront">Storefront / Outside</option>
                      <option value="interior">Inside Store</option>
                      <option value="medicines">Medicine Shelves</option>
                      <option value="clinic">Doctor Clinic</option>
                      <option value="team">Pharmacist & Team</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Caption / Note (Optional)</label>
                    <input
                      type="text"
                      value={newGalleryCaption}
                      onChange={(e) => setNewGalleryCaption(e.target.value)}
                      placeholder="Short note about this photo"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer">
                    <Upload className="w-4 h-4" />
                    <span>{galleryUploadBusy ? 'Uploading Photo(s)...' : 'Choose & Upload Photo(s) Now'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handleQuickGalleryUpload}
                      disabled={galleryUploadBusy}
                      className="hidden"
                    />
                  </label>
                  <span className="text-[11px] text-slate-500">
                    JPG, PNG, or WEBP · Auto-compressed for fast loading on mobile
                  </span>
                </div>
              </div>
            ) : null}

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {(
                [
                  { id: 'all', label: `All Photos (${visibleGalleryPhotos.length})` },
                  { id: 'storefront', label: 'Storefront' },
                  { id: 'interior', label: 'Inside Store' },
                  { id: 'medicines', label: 'Medicine Shelves' },
                  { id: 'clinic', label: 'Doctor Clinic' },
                  { id: 'team', label: 'Team' },
                  { id: 'other', label: 'Other' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setGalleryFilter(tab.id);
                    setLightboxIndex(null);
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    galleryFilter === tab.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredGalleryPhotos.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
                <div className="max-w-lg mx-auto rounded-xl overflow-hidden border border-slate-200 aspect-[16/10] bg-slate-100">
                  <img
                    src={settings.heroImageUrl || ASSETS.heroPharmacy}
                    alt={settings.storeName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = ASSETS.heroPharmacy;
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{settings.storeName}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    {visibleGalleryPhotos.length === 0
                      ? 'More store photos will appear here as soon as the store admin uploads them.'
                      : 'No photos in this category yet. Select "All Photos" to view the rest of the gallery.'}
                  </p>
                  {isAdmin && visibleGalleryPhotos.length === 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowGalleryUploader(true)}
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                    >
                      <Plus className="w-4 h-4" />
                      Upload Your First Shop Photo
                    </button>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredGalleryPhotos.map((photo, index) => (
                  <article
                    key={photo.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-emerald-300 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(index)}
                      className="aspect-[4/3] bg-slate-100 overflow-hidden block w-full text-left"
                    >
                      <img
                        src={photo.imageUrl}
                        alt={photo.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                      />
                    </button>
                    <div className="p-4 flex items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] font-semibold text-emerald-700 capitalize">{photo.category}</p>
                        <h3 className="text-sm font-bold text-slate-900 truncate">{photo.title}</h3>
                        {photo.caption ? (
                          <p className="text-xs text-slate-600 leading-relaxed">{photo.caption}</p>
                        ) : null}
                      </div>
                      {isAdmin ? (
                        <button
                          type="button"
                          onClick={() => handleQuickGalleryDelete(photo.id)}
                          title="Delete photo from gallery"
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* Full-Size Photo Lightbox Modal */}
            {lightboxIndex !== null && filteredGalleryPhotos[lightboxIndex] ? (
              <div
                className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
                role="dialog"
                aria-modal="true"
              >
                <div className="relative max-w-4xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {filteredGalleryPhotos[lightboxIndex].title}
                      </p>
                      <p className="text-xs text-slate-500 capitalize">
                        {filteredGalleryPhotos[lightboxIndex].category} · {lightboxIndex + 1} / {filteredGalleryPhotos.length}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(null)}
                      className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                      aria-label="Close photo preview"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="bg-slate-950 flex items-center justify-center max-h-[70vh] relative">
                    <img
                      src={filteredGalleryPhotos[lightboxIndex].imageUrl}
                      alt={filteredGalleryPhotos[lightboxIndex].title}
                      referrerPolicy="no-referrer"
                      className="max-h-[70vh] w-auto object-contain"
                    />
                    {filteredGalleryPhotos.length > 1 ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxIndex(
                              (lightboxIndex - 1 + filteredGalleryPhotos.length) % filteredGalleryPhotos.length
                            )
                          }
                          className="absolute left-3 p-2 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow"
                          aria-label="Previous photo"
                        >
                          <ChevronLeft className="w-5 h-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxIndex((lightboxIndex + 1) % filteredGalleryPhotos.length)
                          }
                          className="absolute right-3 p-2 rounded-full bg-white/90 hover:bg-white text-slate-900 shadow"
                          aria-label="Next photo"
                        >
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </>
                    ) : null}
                  </div>
                  {filteredGalleryPhotos[lightboxIndex].caption ? (
                    <div className="px-4 py-3 text-xs text-slate-600 border-t border-slate-200">
                      {filteredGalleryPhotos[lightboxIndex].caption}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== STORE LOCATION & GOOGLE MAP ==================== */}
        {view === 'location' ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900">{t('storeLocation')}</h1>
                <p className="text-sm text-slate-500 mt-1">
                  Find {settings.storeName} on Google Maps and get instant turn-by-turn directions
                </p>
              </div>
              <a
                href={storeDirectionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg self-start"
              >
                <Navigation className="w-4 h-4" />
                Get Directions on Google Maps
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
                <StoreLocationMap
                  storeName={settings.storeName}
                  address={settings.address}
                  landmark={settings.locationLandmark}
                  phone={settings.phone}
                  openHours={settings.openHours}
                  googleMapsUrl={settings.googleMapsUrl}
                  storeLat={settings.storeLat}
                  storeLng={settings.storeLng}
                  heightClass="h-[380px] sm:h-[460px]"
                />
              </div>

              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div>
                  <p className="text-xs font-semibold text-emerald-700">Licensed Retail Pharmacy</p>
                  <h2 className="text-lg font-bold text-slate-900 mt-0.5">{settings.storeName}</h2>
                  <p className="text-xs text-slate-600 mt-2 leading-relaxed">{settings.address}</p>
                  {settings.locationLandmark ? (
                    <p className="text-xs font-semibold text-emerald-800 mt-2 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{settings.locationLandmark}</span>
                    </p>
                  ) : null}
                </div>

                <dl className="space-y-3 pt-4 border-t border-slate-100 text-xs">
                  <div>
                    <dt className="text-slate-500">Contact Number</dt>
                    <dd className="font-mono-num font-semibold text-slate-900 mt-0.5">{settings.phone}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Store Opening Hours</dt>
                    <dd className="font-medium text-slate-800 mt-0.5">{settings.openHours}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">GSTIN</dt>
                    <dd className="font-mono-num font-medium text-slate-800 mt-0.5">{settings.gstin || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Drug License Numbers</dt>
                    <dd className="font-mono-num font-medium text-slate-800 mt-0.5">{settings.drugLicenseNo || '—'}</dd>
                  </div>
                </dl>

                <div className="pt-4 border-t border-slate-100 flex flex-col gap-2.5">
                  <a
                    href={storeDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    <Navigation className="w-4 h-4" />
                    Open in Google Maps
                  </a>
                  <a
                    href={`tel:${settings.phone.replace(/\s+/g, '')}`}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                  >
                    <Phone className="w-4 h-4" />
                    Call Pharmacy
                  </a>
                  {settings.whatsappAdminNumber ? (
                    <a
                      href={`https://wa.me/${settings.whatsappAdminNumber.replace(/\D/g, '')}?text=${encodeURIComponent(
                        `Hello ${settings.storeName}, I need directions/help with medicines.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Message on WhatsApp
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {view === 'settings' ? (
          <div className="max-w-2xl mx-auto space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 font-display">{t('settings')}</h1>
              <p className="text-sm text-slate-500 mt-1">
                Sign in to your account, track orders, and manage app preferences.
              </p>
            </div>

            {/* Primary Settings Menu: Sign In / Account + Track Order */}
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
              <button
                type="button"
                onClick={() => navigate(user ? 'account' : 'auth')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <UserIcon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {user ? profile?.name || user.displayName || t('navAccount') : t('signIn')}
                    </p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {user
                        ? user.email || 'View orders, appointments & profile'
                        : 'Sign in or register for orders, tokens & prescriptions'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => navigate('track')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-10 h-10 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                    <Truck className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{t('navTrack')}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Check live order & delivery status using your Order ID
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => onSwitchToAdmin()}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{t('adminPanel')}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Manage medicines, doctors, orders & store settings
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ) : null}

              {isDelivery ? (
                <button
                  type="button"
                  onClick={onSwitchToDelivery}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-10 h-10 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                      <Package className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{t('deliveryPortal')}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        View assigned deliveries and update delivery status
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ) : null}
            </div>

            {/* Language Selector */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Language</p>
                <p className="text-xs text-slate-500 mt-0.5">Choose your preferred display language</p>
              </div>
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg" role="group" aria-label="Language selector">
                {(['en', 'hi', 'or'] as Language[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLang(code)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                      lang === code
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {code === 'en' ? 'English' : code === 'hi' ? 'हिन्दी' : 'ଓଡ଼ିଆ'}
                  </button>
                ))}
              </div>
            </div>

            {user ? (
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  navigate('home');
                }}
                className="w-full px-5 py-3.5 text-sm font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-xl flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                {t('signOut')}
              </button>
            ) : null}
          </div>
        ) : null}
      </main>

      {/* Clean Pharmacy Footer */}
      <footer className="bg-white border-t border-slate-200 mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-8 text-sm">
          <div>
            <p className="font-bold text-slate-900 font-display">{settings.storeName}</p>
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">{settings.address}</p>
            <p className="text-xs text-slate-500 mt-2">
              GSTIN: <span className="font-mono-num">{settings.gstin || '—'}</span> · DL: {settings.drugLicenseNo || '—'}
            </p>
          </div>
          <div className="space-y-2 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">Contact & Hours</p>
            <p className="flex items-center gap-2"><Phone className="w-3.5 h-3.5" /> {settings.phone}</p>
            <p className="flex items-center gap-2"><MapPin className="w-3.5 h-3.5" /> {settings.openHours}</p>
            <p className="flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> {t('upiIdLabel')}: <span className="font-mono">{settings.upiId}</span>
            </p>
          </div>
          <div className="space-y-2 text-xs">
            <p className="font-semibold text-slate-900">Quick Access & Language</p>
            <div className="flex items-center gap-3 pb-2 border-b border-slate-100" role="group" aria-label="Language selector">
              {(['en', 'hi', 'or'] as Language[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLang(code)}
                  className={`transition-colors whitespace-nowrap shrink-0 ${
                    lang === code ? 'text-emerald-700 font-semibold underline underline-offset-4' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {code === 'en' ? 'EN' : code === 'hi' ? 'हिन्दी' : 'ଓଡ଼ିଆ'}
                </button>
              ))}
            </div>
            <div className="flex flex-col items-start gap-1.5 text-slate-600 pt-1">
              <button type="button" onClick={() => navigate('doctors')} className="hover:text-emerald-700">
                Doctor Appointments & Tokens
              </button>
              <button type="button" onClick={() => navigate('medicines')} className="hover:text-emerald-700">
                Browse Medicines
              </button>
              <button type="button" onClick={() => navigate('prescription')} className="hover:text-emerald-700">
                Upload Prescription
              </button>
              <button type="button" onClick={() => navigate('gallery')} className="hover:text-emerald-700">
                {t('storeGallery')}
              </button>
              <button type="button" onClick={() => navigate('location')} className="hover:text-emerald-700">
                {t('storeLocation')}
              </button>
              <button type="button" onClick={onSwitchToDelivery} className="hover:text-emerald-700">
                {t('deliveryPortal')}
              </button>
              <button type="button" onClick={() => onSwitchToAdmin()} className="hover:text-emerald-700">
                {t('adminPanel')}
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Fixed Mobile-App Style Bottom Navigation Bar */}
      <nav
        aria-label="App Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-2px_12px_rgba(15,23,42,0.06)]"
      >
        <div className="max-w-5xl mx-auto flex items-center md:grid md:grid-cols-8 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {[
            {
              id: 'home',
              label: t('navHome'),
              icon: Home,
              active: view === 'home',
              onClick: () => navigate('home'),
            },
            {
              id: 'doctors',
              label: t('navDoctors'),
              icon: Stethoscope,
              active: view === 'doctors' || view === 'doctor_detail',
              onClick: () => navigate('doctors'),
            },
            {
              id: 'medicines',
              label: t('navMedicines'),
              icon: Pill,
              active: view === 'medicines' || view === 'medicine_detail',
              onClick: () => navigate('medicines'),
            },
            {
              id: 'prescription',
              label: t('navPrescription'),
              icon: FileText,
              active: view === 'prescription',
              onClick: () => navigate('prescription'),
            },
            {
              id: 'cart',
              label: t('navCart'),
              icon: ShoppingBag,
              badge: cartCount,
              active: view === 'cart',
              onClick: () => {
                setOrderSuccess(null);
                navigate('cart');
              },
            },
            {
              id: 'gallery',
              label: t('navGallery'),
              icon: ImageIcon,
              active: view === 'gallery',
              onClick: () => navigate('gallery'),
            },
            {
              id: 'location',
              label: t('navLocation'),
              icon: MapPin,
              active: view === 'location',
              onClick: () => navigate('location'),
            },
            {
              id: 'settings',
              label: t('settings'),
              icon: Settings,
              active:
                view === 'settings' ||
                view === 'track' ||
                view === 'account' ||
                view === 'auth',
              onClick: () => navigate('settings'),
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`relative min-w-[60px] md:min-w-0 h-[62px] px-1.5 flex flex-col items-center justify-center gap-1 shrink-0 transition-colors ${
                  item.active
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-500 hover:text-slate-900 font-medium'
                }`}
              >
                {item.active ? (
                  <span className="absolute top-0 left-3 right-3 h-0.5 bg-emerald-700 rounded-b" />
                ) : null}
                <span className="relative flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-700 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="text-[10px] sm:text-[11px] leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
