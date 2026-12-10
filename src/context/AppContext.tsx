import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { createTranslator } from '../lib/i18n';
import {
  checkIsAuthorizedAdminEmail,
  listCollection,
  loadStoreSettings,
  saveStoreSettings,
} from '../lib/firestoreService';
import { DEFAULT_STORE_SETTINGS, normalizeStoreSettings } from '../lib/utils';
import {
  resolveBundledAsset,
  type AppNotification,
  type CartItem,
  type Category,
  type Doctor,
  type DoctorSchedule,
  type GalleryPhoto,
  type Language,
  type Medicine,
  type StoreSettings,
  type UserProfile,
} from '../types';

export interface IntegrationStatus {
  whatsappApiConfigured: boolean;
  paymentGatewayConfigured: boolean;
  paymentWebhookConfigured: boolean;
}

interface AppContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  isPrimaryOwner: boolean;
  isDelivery: boolean;
  lang: Language;
  setLang: (lang: Language) => void;
  t: (key: string) => string;
  settings: StoreSettings;
  categories: Category[];
  medicines: Medicine[];
  doctors: Doctor[];
  schedules: DoctorSchedule[];
  galleryPhotos: GalleryPhoto[];
  catalogLoading: boolean;
  refreshCatalog: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  cart: CartItem[];
  addToCart: (medicine: Medicine, qty?: number) => void;
  updateCartQty: (medicineId: string, qty: number) => void;
  removeFromCart: (medicineId: string) => void;
  clearCart: () => void;
  notifications: AppNotification[];
  markNotificationRead: (id: string) => Promise<void>;
  integrations: IntegrationStatus;
  signInGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const CART_STORAGE_KEY = 'dev_medicine_bahanaga_cart_v1';
const LANG_STORAGE_KEY = 'dev_medicine_bahanaga_lang_v1';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isPrimaryOwner, setIsPrimaryOwner] = useState(false);
  const [isDelivery, setIsDelivery] = useState(false);
  const [lang, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'hi' || saved === 'or' ? saved : 'en';
  });

  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [settingsNeedsSync, setSettingsNeedsSync] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [schedules, setSchedules] = useState<DoctorSchedule[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationStatus>({
    whatsappApiConfigured: false,
    paymentGatewayConfigured: false,
    paymentWebhookConfigured: false,
  });

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  const setLang = useCallback((nextLang: Language) => {
    setLangState(nextLang);
    localStorage.setItem(LANG_STORAGE_KEY, nextLang);
  }, []);

  const t = useMemo(() => createTranslator(lang), [lang]);

  const refreshCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const [loadedSettings, cats, meds, docs, scheds, photos] = await Promise.all([
        loadStoreSettings().catch(() => null),
        listCollection<Category>('categories', 50).catch(() => []),
        listCollection<Medicine>('medicines', 150).catch(() => []),
        listCollection<Doctor>('doctors', 50).catch(() => []),
        listCollection<DoctorSchedule>('doctorSchedules', 100).catch(() => []),
        listCollection<GalleryPhoto>('galleryPhotos', 100).catch(() => []),
      ]);
      if (loadedSettings) {
        const normalized = normalizeStoreSettings(loadedSettings);
        setSettings({
          ...normalized.settings,
          heroImageUrl: resolveBundledAsset(normalized.settings.heroImageUrl),
        });
        setSettingsNeedsSync(normalized.changed);
      } else {
        setSettings(DEFAULT_STORE_SETTINGS);
      }
      setCategories(cats.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)));
      setMedicines(
        meds.map((m) => ({
          ...m,
          imageUrl: resolveBundledAsset(m.imageUrl),
        }))
      );
      setDoctors(
        docs.map((d) => ({
          ...d,
          photoUrl: resolveBundledAsset(d.photoUrl),
        }))
      );
      setSchedules(scheds.sort((a, b) => a.visitDate.localeCompare(b.visitDate)));
      setGalleryPhotos(
        photos
          .map((p) => ({
            ...p,
            imageUrl: resolveBundledAsset(p.imageUrl),
          }))
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      );
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshCatalog();
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.integrations) setIntegrations(data.integrations);
      })
      .catch(() => {});
  }, [refreshCatalog]);

  const syncUserProfile = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser) {
      setProfile(null);
      setIsAdmin(false);
      setIsPrimaryOwner(false);
      setIsDelivery(false);
      return;
    }

    const emailLower = (firebaseUser.email || '').trim().toLowerCase();
    const primaryOwnerFlag =
      firebaseUser.emailVerified && emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const adminFlag =
      primaryOwnerFlag ||
      (firebaseUser.emailVerified && Boolean(emailLower)
        ? await checkIsAuthorizedAdminEmail(emailLower)
        : false);

    let loadedProfile: UserProfile | null = null;
    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        loadedProfile = { id: snap.id, ...snap.data() } as UserProfile;
      } else if (firebaseUser.emailVerified) {
        const defaultRole = adminFlag ? 'admin' : 'customer';
        const newProfile = {
          uid: firebaseUser.uid,
          name: (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Customer').slice(0, 120),
          email: (firebaseUser.email || 'user@example.com').slice(0, 160),
          phone: '',
          address: '',
          city: 'Bahanaga',
          pincode: '756042',
          role: defaultRole,
          language: 'en' as Language,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(userRef, newProfile);
        loadedProfile = { id: firebaseUser.uid, ...newProfile } as unknown as UserProfile;
      }
    } catch {
      // Non-fatal profile read
    }

    if (adminFlag && firebaseUser.emailVerified) {
      try {
        const adminDocRef = doc(db, 'admins', firebaseUser.uid);
        const adminSnap = await getDoc(adminDocRef);
        if (!adminSnap.exists()) {
          await setDoc(adminDocRef, {
            email: (firebaseUser.email || BOOTSTRAPPED_ADMIN_EMAIL).slice(0, 160),
            name: (firebaseUser.displayName || 'Pharmacy Admin').slice(0, 120),
            createdAt: serverTimestamp(),
          });
        }
      } catch {
        // Already bootstrapped
      }
    }

    setProfile(loadedProfile);
    setIsPrimaryOwner(primaryOwnerFlag);
    setIsAdmin(adminFlag);
    setIsDelivery(adminFlag || (loadedProfile?.role === 'delivery' && loadedProfile?.active === true));
  }, []);

  const refreshProfile = useCallback(async () => {
    await syncUserProfile(auth.currentUser);
  }, [syncUserProfile]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      await syncUserProfile(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, [syncUserProfile]);

  // Automatically upgrade legacy placeholder store settings in Firestore once admin signs in
  useEffect(() => {
    if (!authReady || !isAdmin || !settingsNeedsSync) return;
    const { updatedAt: _omit, ...payload } = settings;
    void _omit;
    saveStoreSettings(payload)
      .then(() => setSettingsNeedsSync(false))
      .catch(() => {});
  }, [authReady, isAdmin, settingsNeedsSync, settings]);

  // Real-time Admin Dashboard notifications via Firestore onSnapshot
  useEffect(() => {
    if (!authReady || !user || !isAdmin) {
      setNotifications([]);
      return;
    }
    const notifQuery = query(
      collection(db, 'notifications'),
      where('read', '==', false),
      limit(30)
    );
    const unsub = onSnapshot(
      notifQuery,
      (snap) => {
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AppNotification);
        items.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setNotifications(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'notifications');
      }
    );
    return unsub;
  }, [authReady, user, isAdmin]);

  const markNotificationRead = useCallback(async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
    }
  }, []);

  const addToCart = useCallback((medicine: Medicine, qty = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.medicine.id === medicine.id);
      if (idx >= 0) {
        const next = [...prev];
        const maxQty = Math.max(1, medicine.availableStock);
        next[idx] = { ...next[idx], quantity: Math.min(maxQty, next[idx].quantity + qty) };
        return next;
      }
      return [...prev, { medicine, quantity: Math.min(Math.max(1, medicine.availableStock), qty) }];
    });
  }, []);

  const updateCartQty = useCallback((medicineId: string, qty: number) => {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.medicine.id !== medicineId));
      return;
    }
    setCart((prev) =>
      prev.map((i) =>
        i.medicine.id === medicineId
          ? { ...i, quantity: Math.min(Math.max(1, i.medicine.availableStock), qty) }
          : i
      )
    );
  }, []);

  const removeFromCart = useCallback((medicineId: string) => {
    setCart((prev) => prev.filter((i) => i.medicine.id !== medicineId));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const signInGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signInEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const value: AppContextValue = {
    authReady,
    user,
    profile,
    isAdmin,
    isPrimaryOwner,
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
    notifications,
    markNotificationRead,
    integrations,
    signInGoogle,
    signInEmail,
    logout,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
