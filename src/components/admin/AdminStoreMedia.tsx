import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  MapPin,
  Navigation,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  createDocument,
  removeDocument,
  saveStoreSettings,
  updateDocument,
  uploadStorePhoto,
} from '../../lib/firestoreService';
import { cleanStr } from '../../lib/utils';
import {
  ASSETS,
  type GalleryCategory,
  type GalleryPhoto,
  type StoreSettings,
} from '../../types';
import { StoreLocationMap, buildDirectionsUrl } from '../StoreLocationMap';

interface AdminStoreMediaProps {
  settings: StoreSettings;
  galleryPhotos: GalleryPhoto[];
  onRefresh: () => Promise<void>;
}

const GALLERY_CATEGORIES: Array<{ value: GalleryCategory; label: string }> = [
  { value: 'storefront', label: 'Storefront / Outside' },
  { value: 'interior', label: 'Inside Pharmacy' },
  { value: 'medicines', label: 'Medicine Shelves' },
  { value: 'clinic', label: 'Doctor Consultation Room' },
  { value: 'team', label: 'Pharmacist & Team' },
  { value: 'other', label: 'Other' },
];

function buildCleanSettingsPayload(
  base: StoreSettings,
  overrides: Partial<Omit<StoreSettings, 'updatedAt'>>
): Omit<StoreSettings, 'updatedAt'> {
  const merged: Omit<StoreSettings, 'updatedAt'> = {
    storeName: cleanStr(overrides.storeName ?? base.storeName, 140),
    tagline: cleanStr(overrides.tagline ?? base.tagline ?? '', 200),
    phone: cleanStr(overrides.phone ?? base.phone, 20),
    whatsappAdminNumber: cleanStr(overrides.whatsappAdminNumber ?? base.whatsappAdminNumber ?? '', 20),
    email: cleanStr(overrides.email ?? base.email ?? '', 160),
    address: cleanStr(overrides.address ?? base.address, 400),
    gstin: cleanStr(overrides.gstin ?? base.gstin ?? '', 25),
    drugLicenseNo: cleanStr(overrides.drugLicenseNo ?? base.drugLicenseNo ?? '', 60),
    upiId: cleanStr(overrides.upiId ?? base.upiId, 120),
    upiMerchantName: cleanStr(overrides.upiMerchantName ?? base.upiMerchantName, 120),
    deliveryFee: Math.max(0, Number(overrides.deliveryFee ?? base.deliveryFee) || 0),
    freeDeliveryAbove: Math.max(0, Number(overrides.freeDeliveryAbove ?? base.freeDeliveryAbove) || 0),
    lowStockThreshold: Math.max(0, Number(overrides.lowStockThreshold ?? base.lowStockThreshold) || 10),
    nearExpiryDays: Math.max(1, Number(overrides.nearExpiryDays ?? base.nearExpiryDays) || 90),
    openHours: cleanStr(overrides.openHours ?? base.openHours ?? '', 120),
    heroImageUrl: cleanStr(overrides.heroImageUrl ?? base.heroImageUrl ?? '', 1000),
    locationLandmark: cleanStr(overrides.locationLandmark ?? base.locationLandmark ?? '', 200),
    googleMapsUrl: cleanStr(overrides.googleMapsUrl ?? base.googleMapsUrl ?? '', 500),
  };

  const lat = overrides.storeLat !== undefined ? overrides.storeLat : base.storeLat;
  const lng = overrides.storeLng !== undefined ? overrides.storeLng : base.storeLng;
  if (typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90) {
    merged.storeLat = lat;
  }
  if (typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180) {
    merged.storeLng = lng;
  }

  return merged;
}

export function AdminStoreMedia({ settings, galleryPhotos, onRefresh }: AdminStoreMediaProps) {
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // 1. Homepage Hero Photo state
  const [heroUrl, setHeroUrl] = useState(settings.heroImageUrl || '');
  const [heroUploading, setHeroUploading] = useState(false);
  const [heroSaving, setHeroSaving] = useState(false);

  // 2. Gallery Photo form state
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [photoTitle, setPhotoTitle] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoCategory, setPhotoCategory] = useState<GalleryCategory>('storefront');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoOrder, setPhotoOrder] = useState('1');
  const [photoActive, setPhotoActive] = useState(true);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);

  // 3. Store Location state
  const [locAddress, setLocAddress] = useState(settings.address || '');
  const [locLandmark, setLocLandmark] = useState(settings.locationLandmark || '');
  const [locMapsUrl, setLocMapsUrl] = useState(settings.googleMapsUrl || '');
  const [locLat, setLocLat] = useState<string>(
    typeof settings.storeLat === 'number' ? String(settings.storeLat) : ''
  );
  const [locLng, setLocLng] = useState<string>(
    typeof settings.storeLng === 'number' ? String(settings.storeLng) : ''
  );
  const [locSaving, setLocSaving] = useState(false);

  useEffect(() => {
    setHeroUrl(settings.heroImageUrl || '');
    setLocAddress(settings.address || '');
    setLocLandmark(settings.locationLandmark || '');
    setLocMapsUrl(settings.googleMapsUrl || '');
    setLocLat(typeof settings.storeLat === 'number' ? String(settings.storeLat) : '');
    setLocLng(typeof settings.storeLng === 'number' ? String(settings.storeLng) : '');
  }, [settings]);

  const notify = (text: string) => {
    setErrMsg('');
    setMsg(text);
    setTimeout(() => setMsg(''), 4000);
  };

  const notifyError = (text: string) => {
    setMsg('');
    setErrMsg(text);
  };

  // ==================== HERO PHOTO HANDLERS ====================
  const handleHeroFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setHeroUploading(true);
    setErrMsg('');
    try {
      const uploaded = await uploadStorePhoto(file, 'hero');
      setHeroUrl(uploaded.imageUrl);
      await saveStoreSettings(buildCleanSettingsPayload(settings, { heroImageUrl: uploaded.imageUrl }));
      notify('Homepage main photo uploaded and published live on the website.');
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to upload homepage photo.');
    } finally {
      setHeroUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveHeroUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setHeroSaving(true);
    setErrMsg('');
    try {
      await saveStoreSettings(buildCleanSettingsPayload(settings, { heroImageUrl: heroUrl.trim() }));
      notify('Homepage main photo updated.');
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to save homepage photo.');
    } finally {
      setHeroSaving(false);
    }
  };

  const handleResetHeroPhoto = async () => {
    setHeroSaving(true);
    setErrMsg('');
    try {
      setHeroUrl('');
      await saveStoreSettings(buildCleanSettingsPayload(settings, { heroImageUrl: '' }));
      notify('Homepage photo reset to default.');
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to reset homepage photo.');
    } finally {
      setHeroSaving(false);
    }
  };

  // ==================== GALLERY PHOTO HANDLERS ====================
  const resetGalleryForm = () => {
    setEditingPhotoId(null);
    setPhotoTitle('');
    setPhotoCaption('');
    setPhotoCategory('storefront');
    setPhotoUrl('');
    setPhotoOrder(String(galleryPhotos.length + 1));
    setPhotoActive(true);
  };

  const handleGalleryFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setPhotoUploading(true);
    setErrMsg('');
    try {
      // If editing an existing photo, upload and replace its image immediately
      if (editingPhotoId) {
        const uploaded = await uploadStorePhoto(files[0], 'gallery');
        setPhotoUrl(uploaded.imageUrl);
        await updateDocument('galleryPhotos', editingPhotoId, {
          title: cleanStr(photoTitle || 'Pharmacy Photo', 140),
          caption: cleanStr(photoCaption, 400),
          category: photoCategory,
          imageUrl: cleanStr(uploaded.imageUrl, 1000),
          sortOrder: Math.max(0, Math.min(10000, Number(photoOrder) || 0)),
          active: Boolean(photoActive),
        });
        notify('Gallery photo replaced and updated live.');
        await onRefresh();
        return;
      }

      // Adding new gallery photo(s): upload and publish directly to Firestore Gallery immediately
      let baseOrder = Math.max(1, Number(photoOrder) || galleryPhotos.length + 1);
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploaded = await uploadStorePhoto(file, 'gallery');
        const inferredTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        const title =
          i === 0 && photoTitle.trim()
            ? photoTitle.trim()
            : inferredTitle
              ? inferredTitle.slice(0, 80)
              : `Dev Medicine Store Photo ${baseOrder}`;

        await createDocument('galleryPhotos', {
          title: cleanStr(title, 140),
          caption: cleanStr(i === 0 ? photoCaption : '', 400),
          category: photoCategory,
          imageUrl: cleanStr(uploaded.imageUrl, 1000),
          sortOrder: Math.min(10000, baseOrder),
          active: Boolean(photoActive),
        });
        baseOrder += 1;
      }

      resetGalleryForm();
      notify(
        files.length > 1
          ? `${files.length} photos uploaded and published to Store Gallery.`
          : 'Photo uploaded and published to Store Gallery.'
      );
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to upload gallery photo.');
    } finally {
      setPhotoUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveGalleryPhoto = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!photoUrl.trim()) {
      notifyError('Please upload a shop photo or enter a photo URL first.');
      return;
    }
    setPhotoSaving(true);
    setErrMsg('');
    try {
      const payload = {
        title: cleanStr(photoTitle || 'Pharmacy Photo', 140),
        caption: cleanStr(photoCaption, 400),
        category: photoCategory,
        imageUrl: cleanStr(photoUrl, 1000),
        sortOrder: Math.max(0, Math.min(10000, Number(photoOrder) || 0)),
        active: Boolean(photoActive),
      };
      if (editingPhotoId) {
        await updateDocument('galleryPhotos', editingPhotoId, payload);
        notify('Gallery photo updated.');
      } else {
        await createDocument('galleryPhotos', payload);
        notify('New photo added to the Store Gallery.');
      }
      resetGalleryForm();
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to save gallery photo.');
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleEditGalleryPhoto = (item: GalleryPhoto) => {
    setEditingPhotoId(item.id);
    setPhotoTitle(item.title);
    setPhotoCaption(item.caption || '');
    setPhotoCategory(item.category);
    setPhotoUrl(item.imageUrl);
    setPhotoOrder(String(item.sortOrder || 0));
    setPhotoActive(item.active !== false);
  };

  const handleDeleteGalleryPhoto = async (id: string) => {
    try {
      await removeDocument('galleryPhotos', id);
      if (editingPhotoId === id) resetGalleryForm();
      notify('Photo removed from Store Gallery.');
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to delete photo.');
    }
  };

  // ==================== LOCATION HANDLERS ====================
  const parsedLat = locLat.trim() !== '' && Number.isFinite(Number(locLat)) ? Number(locLat) : undefined;
  const parsedLng = locLng.trim() !== '' && Number.isFinite(Number(locLng)) ? Number(locLng) : undefined;

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocSaving(true);
    setErrMsg('');
    try {
      const payload = buildCleanSettingsPayload(settings, {
        address: locAddress.trim() || settings.address,
        locationLandmark: locLandmark.trim(),
        googleMapsUrl: locMapsUrl.trim(),
        storeLat: parsedLat,
        storeLng: parsedLng,
      });
      await saveStoreSettings(payload);
      notify('Store location and map pin saved live to the website.');
      await onRefresh();
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Unable to save store location.');
    } finally {
      setLocSaving(false);
    }
  };

  const previewDirectionsUrl = buildDirectionsUrl({
    googleMapsUrl: locMapsUrl,
    storeLat: parsedLat,
    storeLng: parsedLng,
    address: locAddress || settings.address,
  });

  return (
    <div className="space-y-8">
      {msg ? (
        <div className="p-3.5 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{msg}</span>
        </div>
      ) : null}
      {errMsg ? (
        <div className="p-3.5 text-xs font-medium text-red-900 bg-red-50 border border-red-200 rounded-lg">
          {errMsg}
        </div>
      ) : null}

      {/* ==================== 1. HOMEPAGE HERO PHOTO ==================== */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Camera className="w-4 h-4 text-emerald-700" />
              Homepage Main Store Photo
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Replace the default pharmacy image on your website homepage with your real shop photo.
            </p>
          </div>
          {settings.heroImageUrl ? (
            <button
              type="button"
              onClick={handleResetHeroPhoto}
              disabled={heroSaving}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg self-start"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset to Default
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5">
            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/10]">
              <img
                src={heroUrl || ASSETS.heroPharmacy}
                alt="Homepage Hero Preview"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = ASSETS.heroPharmacy;
                }}
                className="w-full h-full object-cover"
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              {heroUrl ? 'Custom shop photo active on homepage.' : 'Currently showing default store image.'}
            </p>
          </div>

          <form onSubmit={handleSaveHeroUrl} className="lg:col-span-7 space-y-4">
            <div className="p-4 bg-slate-50 border border-dashed border-slate-300 rounded-xl space-y-2.5">
              <p className="text-xs font-semibold text-slate-800">Upload New Homepage Photo (Recommended)</p>
              <p className="text-[11px] text-slate-500">
                Choose a clear horizontal photo of your medicine store front or counter (JPG, PNG, or WEBP, max 6MB).
              </p>
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{heroUploading ? 'Uploading Photo...' : 'Choose & Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleHeroFileSelect}
                  disabled={heroUploading}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700">
                Or Paste Direct Photo URL
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={heroUrl}
                  onChange={(e) => setHeroUrl(e.target.value)}
                  placeholder="https://... or uploaded /api/store-media/file/..."
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={heroSaving || heroUploading}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {heroSaving ? 'Saving...' : 'Save Homepage Photo'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* ==================== 2. STORE PHOTO GALLERY MANAGER ==================== */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ImageIcon className="w-4 h-4 text-emerald-700" />
            Shop Photo Gallery ({galleryPhotos.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Add, edit, or replace photos of your pharmacy storefront, shelves, counter, and consultation desk so visitors can inspect your store online.
          </p>
        </div>

        <form onSubmit={handleSaveGalleryPhoto} className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingPhotoId ? 'Edit / Replace Gallery Photo' : 'Add New Photo to Gallery'}
            </h3>
            {editingPhotoId ? (
              <button
                type="button"
                onClick={resetGalleryForm}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900"
              >
                Cancel Edit
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            <div className="md:col-span-4 space-y-2.5">
              <div className="aspect-[4/3] rounded-lg overflow-hidden border border-slate-200 bg-white flex items-center justify-center">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt="Gallery Preview"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center p-4 text-slate-400">
                    <ImageIcon className="w-7 h-7 mx-auto mb-1.5" />
                    <p className="text-[11px]">No photo selected</p>
                  </div>
                )}
              </div>
              <label className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{photoUploading ? 'Uploading...' : editingPhotoId ? 'Replace Photo from Gallery' : 'Upload Photo(s) from Gallery'}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple={!editingPhotoId}
                  onChange={handleGalleryFileSelect}
                  disabled={photoUploading}
                  className="hidden"
                />
              </label>
            </div>

            <div className="md:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Photo Title *</label>
                <input
                  required
                  value={photoTitle}
                  onChange={(e) => setPhotoTitle(e.target.value)}
                  placeholder="e.g., Dev Medicine Store Front View"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Section Category *</label>
                <select
                  value={photoCategory}
                  onChange={(e) => setPhotoCategory(e.target.value as GalleryCategory)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  {GALLERY_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Caption / Description (Optional)</label>
                <input
                  value={photoCaption}
                  onChange={(e) => setPhotoCaption(e.target.value)}
                  placeholder="Short note about this area of your pharmacy"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Photo URL (Auto-filled on upload)</label>
                <input
                  value={photoUrl}
                  onChange={(e) => setPhotoUrl(e.target.value)}
                  placeholder="Upload photo or paste URL"
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <label className="block font-medium text-slate-700 mb-1">Display Order</label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={photoOrder}
                    onChange={(e) => setPhotoOrder(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
                <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={photoActive}
                    onChange={(e) => setPhotoActive(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Visible
                </label>
              </div>
              <div className="sm:col-span-2 flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={photoSaving || photoUploading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {photoSaving ? 'Saving...' : editingPhotoId ? 'Update Gallery Photo' : 'Save to Gallery'}
                </button>
              </div>
            </div>
          </div>
        </form>

        {galleryPhotos.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500">
            No shop gallery photos uploaded yet. Use the form above to add photos of your store.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {galleryPhotos.map((item) => (
              <div
                key={item.id}
                className="border border-slate-200 rounded-xl overflow-hidden bg-white flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {!item.active ? (
                    <span className="absolute top-2 right-2 px-2 py-0.5 text-[10px] font-semibold bg-slate-900/80 text-white rounded">
                      Hidden
                    </span>
                  ) : null}
                </div>
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold text-emerald-700 capitalize">{item.category}</p>
                    <h4 className="text-sm font-bold text-slate-900 mt-0.5 line-clamp-1">{item.title}</h4>
                    {item.caption ? (
                      <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{item.caption}</p>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="text-[11px] text-slate-400 font-mono-num">Order #{item.sortOrder}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleEditGalleryPhoto(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteGalleryPhoto(item.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-md"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ==================== 3. STORE LOCATION & GOOGLE MAP PIN ==================== */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-emerald-700" />
              Store Location & Google Map Pin
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Set your exact shop location pin on Google Maps so customers can easily find Dev Medicine Store Bahanaga and open turn-by-turn directions.
            </p>
          </div>
          <a
            href={previewDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg self-start"
          >
            <Navigation className="w-3.5 h-3.5" />
            Test Directions Link
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <StoreLocationMap
          storeName={settings.storeName}
          address={locAddress || settings.address}
          landmark={locLandmark}
          phone={settings.phone}
          openHours={settings.openHours}
          googleMapsUrl={locMapsUrl}
          storeLat={parsedLat}
          storeLng={parsedLng}
          pickerMode
          heightClass="h-[340px]"
          onSelectPosition={(coords) => {
            setLocLat(String(coords.lat));
            setLocLng(String(coords.lng));
          }}
        />

        <form onSubmit={handleSaveLocation} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs pt-2">
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block font-medium text-slate-700 mb-1">Full Store Address *</label>
            <input
              required
              value={locAddress}
              onChange={(e) => setLocAddress(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Nearby Landmark / Directions Note</label>
            <input
              value={locLandmark}
              onChange={(e) => setLocLandmark(e.target.value)}
              placeholder="e.g., Near Bahanaga Bazar Chhak"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Latitude (Click map to auto-fill)</label>
            <input
              type="number"
              step="any"
              value={locLat}
              onChange={(e) => setLocLat(e.target.value)}
              placeholder="Auto-filled from map pin"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div>
            <label className="block font-medium text-slate-700 mb-1">Longitude (Click map to auto-fill)</label>
            <input
              type="number"
              step="any"
              value={locLng}
              onChange={(e) => setLocLng(e.target.value)}
              placeholder="Auto-filled from map pin"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block font-medium text-slate-700 mb-1">
              Optional Google Maps Share Link (if you want directions button to open your exact Google Business link)
            </label>
            <input
              type="url"
              value={locMapsUrl}
              onChange={(e) => setLocMapsUrl(e.target.value)}
              placeholder="https://maps.app.goo.gl/..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={locSaving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {locSaving ? 'Saving Location...' : 'Save Store Location'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
