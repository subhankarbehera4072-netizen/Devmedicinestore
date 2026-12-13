import React, { useMemo, useState } from 'react';
import { MessageCircle, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import {
  createDocument,
  removeDocument,
  updateDocument,
  uploadDoctorPhoto,
} from '../../lib/firestoreService';
import { cleanStr, formatINR, slugify, todayISO } from '../../lib/utils';
import {
  ASSETS,
  type Appointment,
  type Category,
  type Doctor,
  type DoctorSchedule,
  type Medicine,
  type Supplier,
} from '../../types';

interface AdminCatalogClinicProps {
  section: 'medicines' | 'categories' | 'doctors' | 'doctor_schedules' | 'appointments' | 'token_queue';
  categories: Category[];
  medicines: Medicine[];
  doctors: Doctor[];
  schedules: DoctorSchedule[];
  appointments: Appointment[];
  suppliers: Supplier[];
  onRefresh: () => Promise<void>;
}

export function AdminCatalogClinic({
  section,
  categories,
  medicines,
  doctors,
  schedules,
  appointments,
  suppliers,
  onRefresh,
}: AdminCatalogClinicProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // Medicine Form
  const [editingMedId, setEditingMedId] = useState<string | null>(null);
  const [medForm, setMedForm] = useState({
    name: '',
    genericName: '',
    brand: '',
    categoryId: '',
    sku: '',
    description: '',
    dosageForm: 'Tablet',
    packSize: 'Strip of 10',
    mrp: '',
    sellingPrice: '',
    purchasePrice: '',
    gstRate: '12',
    hsnCode: '30049099',
    requiresPrescription: false,
    availableStock: '0',
    minStockLevel: '15',
    nearestExpiry: '',
    supplierId: '',
    imageUrl: ASSETS.medicinesPack as string,
    active: true,
  });

  // Category Form
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catForm, setCatForm] = useState({
    name: '',
    nameHi: '',
    nameOr: '',
    description: '',
    sortOrder: '1',
    active: true,
  });

  // Doctor Form
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [docPhotoUploading, setDocPhotoUploading] = useState(false);
  const [docPhotoError, setDocPhotoError] = useState('');
  const [docForm, setDocForm] = useState({
    name: '',
    qualification: '',
    specialization: '',
    registrationNo: '',
    experienceYears: '5',
    consultationFee: '300',
    bio: '',
    photoUrl: ASSETS.doctorMale as string,
    nextVisitDate: todayISO(),
    visitTime: '10:00 AM - 02:00 PM',
    dailyVisit: false,
    verified: true,
    active: true,
  });

  const getConsecutiveDates = (startIso: string, days = 7): string[] => {
    const base = new Date(`${startIso || todayISO()}T00:00:00`);
    const safeBase = Number.isNaN(base.getTime()) ? new Date() : base;
    const out: string[] = [];
    for (let i = 0; i < days; i++) {
      const d = new Date(safeBase.getTime() + i * 86400000);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      out.push(`${y}-${m}-${day}`);
    }
    return out;
  };

  const parseSingleVisitTime = (raw: string) => {
    const cleanTime = cleanStr(raw, 40) || '10:00 AM - 02:00 PM';
    const parts = cleanTime
      .split(/\s*[-–—]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    const startTime = cleanStr(parts[0] || cleanTime, 20) || '10:00 AM';
    const endTime = cleanStr(parts[1] || parts[0] || cleanTime, 20) || startTime;
    return { cleanTime, startTime, endTime };
  };

  const formatSingleScheduleTime = (s: DoctorSchedule): string => {
    if (s.timeSlots && s.timeSlots.length === 1 && s.timeSlots[0]?.trim()) {
      return s.timeSlots[0].trim();
    }
    if (s.startTime && s.endTime && s.startTime !== s.endTime) {
      return `${s.startTime} - ${s.endTime}`;
    }
    return s.startTime || s.timeSlots?.[0] || '10:00 AM - 02:00 PM';
  };

  const handleDoctorPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocPhotoError('');
    setDocPhotoUploading(true);
    try {
      const { photoUrl } = await uploadDoctorPhoto(file);
      setDocForm((prev) => ({ ...prev, photoUrl }));
      notify('Doctor photo uploaded and ready to save.');
    } catch (err) {
      setDocPhotoError(err instanceof Error ? err.message : 'Unable to upload doctor photo.');
    } finally {
      setDocPhotoUploading(false);
      e.target.value = '';
    }
  };

  // Schedule Form
  const [editingSchedId, setEditingSchedId] = useState<string | null>(null);
  const [schedForm, setSchedForm] = useState({
    doctorId: '',
    visitDate: todayISO(),
    visitTime: '10:00 AM - 02:00 PM',
    dailyVisit: false,
    status: 'scheduled' as DoctorSchedule['status'],
    notes: '',
  });

  // Token Queue Filters
  const [queueDate, setQueueDate] = useState(todayISO());
  const [queueDoctorId, setQueueDoctorId] = useState('all');

  const notify = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  };

  // ==================== MEDICINES ====================
  const handleSaveMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const cat = categories.find((c) => c.id === medForm.categoryId) || categories[0];
      if (!cat) {
        notify('Please create a Category first before adding medicines.');
        setBusy(false);
        return;
      }
      const sup = suppliers.find((s) => s.id === medForm.supplierId);
      const payload: Record<string, unknown> = {
        name: cleanStr(medForm.name, 160),
        genericName: cleanStr(medForm.genericName, 160),
        brand: cleanStr(medForm.brand, 100),
        categoryId: cat.id,
        categoryName: cleanStr(cat.name, 100),
        sku: cleanStr(medForm.sku, 64),
        description: cleanStr(medForm.description, 1200),
        dosageForm: cleanStr(medForm.dosageForm, 60),
        packSize: cleanStr(medForm.packSize, 60),
        mrp: Math.max(0, Number(medForm.mrp) || 0),
        sellingPrice: Math.max(0, Number(medForm.sellingPrice) || 0),
        purchasePrice: Math.max(0, Number(medForm.purchasePrice) || 0),
        gstRate: Math.min(28, Math.max(0, Number(medForm.gstRate) || 0)),
        hsnCode: cleanStr(medForm.hsnCode, 20),
        requiresPrescription: medForm.requiresPrescription,
        availableStock: Math.max(0, Number(medForm.availableStock) || 0),
        minStockLevel: Math.max(0, Number(medForm.minStockLevel) || 0),
        nearestExpiry: cleanStr(medForm.nearestExpiry, 20),
        hasExpiredBatch: false,
        supplierId: sup?.id || '',
        supplierName: sup?.name || '',
        imageUrl: cleanStr(medForm.imageUrl || ASSETS.medicinesPack, 350000),
        active: medForm.active,
      };
      if (editingMedId) {
        await updateDocument('medicines', editingMedId, payload);
        notify('Medicine updated in Firestore.');
      } else {
        await createDocument('medicines', payload);
        notify('Medicine added to Firestore.');
      }
      setEditingMedId(null);
      setMedForm({
        name: '',
        genericName: '',
        brand: '',
        categoryId: categories[0]?.id || '',
        sku: '',
        description: '',
        dosageForm: 'Tablet',
        packSize: 'Strip of 10',
        mrp: '',
        sellingPrice: '',
        purchasePrice: '',
        gstRate: '12',
        hsnCode: '30049099',
        requiresPrescription: false,
        availableStock: '0',
        minStockLevel: '15',
        nearestExpiry: '',
        supplierId: '',
        imageUrl: ASSETS.medicinesPack,
        active: true,
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  // ==================== CATEGORIES ====================
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: cleanStr(catForm.name, 100),
        nameHi: cleanStr(catForm.nameHi, 120),
        nameOr: cleanStr(catForm.nameOr, 120),
        slug: slugify(catForm.name),
        description: cleanStr(catForm.description, 300),
        sortOrder: Math.max(0, Number(catForm.sortOrder) || 0),
        active: catForm.active,
      };
      if (editingCatId) {
        await updateDocument('categories', editingCatId, payload);
        notify('Category updated.');
      } else {
        await createDocument('categories', payload);
        notify('Category added.');
      }
      setEditingCatId(null);
      setCatForm({ name: '', nameHi: '', nameOr: '', description: '', sortOrder: '1', active: true });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  // ==================== DOCTORS ====================
  const handleSaveDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const isDaily = Boolean(docForm.dailyVisit);
      const visitDate = isDaily ? todayISO() : cleanStr(docForm.nextVisitDate, 20);
      const payload = {
        name: cleanStr(docForm.name, 120),
        qualification: cleanStr(docForm.qualification, 160),
        specialization: cleanStr(docForm.specialization, 120),
        registrationNo: cleanStr(docForm.registrationNo, 64),
        experienceYears: Math.max(0, Number(docForm.experienceYears) || 0),
        consultationFee: Math.max(0, Number(docForm.consultationFee) || 0),
        bio: cleanStr(docForm.bio, 800),
        photoUrl: cleanStr(docForm.photoUrl || ASSETS.doctorMale, 350000),
        nextVisitDate: visitDate,
        dailyVisit: isDaily,
        verified: docForm.verified,
        active: docForm.active,
      };

      let savedDoctorId = editingDocId || '';
      if (editingDocId) {
        await updateDocument('doctors', editingDocId, payload);
        notify(isDaily ? 'Doctor updated as Daily Visit.' : 'Doctor profile & visiting date updated.');
      } else {
        savedDoctorId = await createDocument('doctors', payload);
        notify(isDaily ? 'Doctor added with Daily Visit schedule.' : 'Doctor added with visiting date.');
      }

      // Automatically create or update visiting schedules for either Daily Visit (next 7 days) or the selected visiting date
      if (visitDate && savedDoctorId) {
        const { cleanTime, startTime, endTime } = parseSingleVisitTime(docForm.visitTime);
        const datesToSync = isDaily ? getConsecutiveDates(todayISO(), 7) : [visitDate];
        for (const targetDate of datesToSync) {
          const existingSchedOnDate = schedules.find(
            (s) => s.doctorId === savedDoctorId && s.visitDate === targetDate && s.status === 'scheduled'
          );
          if (existingSchedOnDate) {
            await updateDocument('doctorSchedules', existingSchedOnDate.id, {
              doctorName: payload.name,
              startTime,
              endTime,
              timeSlots: [cleanTime],
              dailyVisit: isDaily,
            }).catch(() => {});
          } else {
            await createDocument('doctorSchedules', {
              doctorId: savedDoctorId,
              doctorName: payload.name,
              visitDate: targetDate,
              startTime,
              endTime,
              maxTokens: 500,
              bookedTokens: 0,
              timeSlots: [cleanTime],
              status: 'scheduled',
              dailyVisit: isDaily,
              notes: isDaily ? 'Daily Visit schedule.' : 'Scheduled via Doctor Profile visiting date.',
            }).catch(() => {});
          }
        }
      }

      setEditingDocId(null);
      setDocForm({
        name: '',
        qualification: '',
        specialization: '',
        registrationNo: '',
        experienceYears: '5',
        consultationFee: '300',
        bio: '',
        photoUrl: ASSETS.doctorMale,
        nextVisitDate: todayISO(),
        visitTime: '10:00 AM - 02:00 PM',
        dailyVisit: false,
        verified: true,
        active: true,
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  // ==================== SCHEDULES ====================
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const docObj = doctors.find((d) => d.id === schedForm.doctorId) || doctors[0];
      if (!docObj) {
        notify('Add a doctor profile first.');
        setBusy(false);
        return;
      }
      if (!schedForm.visitTime.trim()) {
        notify('Please enter the doctor visiting time.');
        setBusy(false);
        return;
      }
      const { cleanTime, startTime, endTime } = parseSingleVisitTime(schedForm.visitTime);
      const existingSched = schedules.find((s) => s.id === editingSchedId);

      if (editingSchedId) {
        const payload = {
          doctorId: docObj.id,
          doctorName: docObj.name,
          visitDate: schedForm.visitDate,
          startTime,
          endTime,
          maxTokens: existingSched?.maxTokens || 500,
          bookedTokens: existingSched?.bookedTokens || 0,
          timeSlots: [cleanTime],
          status: schedForm.status,
          dailyVisit: Boolean(schedForm.dailyVisit),
          notes: cleanStr(schedForm.notes, 300),
        };
        await updateDocument('doctorSchedules', editingSchedId, payload);
        notify('Doctor schedule updated.');
      } else if (schedForm.dailyVisit) {
        const startIso = schedForm.visitDate || todayISO();
        const datesToSync = getConsecutiveDates(startIso, 7);
        for (const targetDate of datesToSync) {
          const existingOnDate = schedules.find(
            (s) => s.doctorId === docObj.id && s.visitDate === targetDate && s.status === 'scheduled'
          );
          if (existingOnDate) {
            await updateDocument('doctorSchedules', existingOnDate.id, {
              doctorName: docObj.name,
              startTime,
              endTime,
              timeSlots: [cleanTime],
              status: schedForm.status,
              dailyVisit: true,
            }).catch(() => {});
          } else {
            await createDocument('doctorSchedules', {
              doctorId: docObj.id,
              doctorName: docObj.name,
              visitDate: targetDate,
              startTime,
              endTime,
              maxTokens: 500,
              bookedTokens: 0,
              timeSlots: [cleanTime],
              status: schedForm.status,
              dailyVisit: true,
              notes: cleanStr(schedForm.notes || 'Daily Visit schedule.', 300),
            }).catch(() => {});
          }
        }
        await updateDocument('doctors', docObj.id, { dailyVisit: true, nextVisitDate: startIso }).catch(() => {});
        notify('Daily Visit schedule published for the next 7 days.');
      } else {
        const payload = {
          doctorId: docObj.id,
          doctorName: docObj.name,
          visitDate: schedForm.visitDate,
          startTime,
          endTime,
          maxTokens: 500,
          bookedTokens: 0,
          timeSlots: [cleanTime],
          status: schedForm.status,
          dailyVisit: false,
          notes: cleanStr(schedForm.notes, 300),
        };
        await createDocument('doctorSchedules', payload);
        notify('Doctor visiting schedule created.');
      }
      setEditingSchedId(null);
      setSchedForm({
        doctorId: docObj.id,
        visitDate: todayISO(),
        visitTime: '10:00 AM - 02:00 PM',
        dailyVisit: false,
        status: 'scheduled',
        notes: '',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const filteredMeds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return medicines.filter(
      (m) =>
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.genericName || '').toLowerCase().includes(q) ||
        m.categoryName.toLowerCase().includes(q)
    );
  }, [medicines, search]);

  const filteredAppts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return appointments.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (!q) return true;
      return (
        a.patientName.toLowerCase().includes(q) ||
        a.tokenCode.toLowerCase().includes(q) ||
        a.doctorName.toLowerCase().includes(q) ||
        a.patientPhone.includes(q)
      );
    });
  }, [appointments, search, statusFilter]);

  const queueItems = useMemo(() => {
    return appointments
      .filter((a) => a.visitDate === queueDate && (queueDoctorId === 'all' || a.doctorId === queueDoctorId))
      .sort((a, b) => a.tokenNumber - b.tokenNumber);
  }, [appointments, queueDate, queueDoctorId]);

  return (
    <div className="space-y-6">
      {msg ? (
        <div className="p-3 text-xs font-medium text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg">
          {msg}
        </div>
      ) : null}

      {/* ==================== MEDICINES ==================== */}
      {section === 'medicines' ? (
        <>
          <form onSubmit={handleSaveMedicine} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingMedId ? 'Edit Medicine' : 'Add New Medicine'}
              </h2>
              {editingMedId ? (
                <button
                  type="button"
                  onClick={() => setEditingMedId(null)}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  Cancel Edit
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                placeholder="Medicine Name *"
                value={medForm.name}
                onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Generic Salt / Composition"
                value={medForm.genericName}
                onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Brand / Manufacturer"
                value={medForm.brand}
                onChange={(e) => setMedForm({ ...medForm, brand: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                required
                value={medForm.categoryId}
                onChange={(e) => setMedForm({ ...medForm, categoryId: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Select Category *</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                placeholder="Pack Size (e.g., Strip of 15)"
                value={medForm.packSize}
                onChange={(e) => setMedForm({ ...medForm, packSize: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="MRP (Rs) *"
                value={medForm.mrp}
                onChange={(e) => setMedForm({ ...medForm, mrp: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="Selling Price (Rs) *"
                value={medForm.sellingPrice}
                onChange={(e) => setMedForm({ ...medForm, sellingPrice: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Purchase Price (Rs)"
                value={medForm.purchasePrice}
                onChange={(e) => setMedForm({ ...medForm, purchasePrice: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="GST % (0, 5, 12, 18)"
                value={medForm.gstRate}
                onChange={(e) => setMedForm({ ...medForm, gstRate: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="HSN Code"
                value={medForm.hsnCode}
                onChange={(e) => setMedForm({ ...medForm, hsnCode: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Available Stock"
                value={medForm.availableStock}
                onChange={(e) => setMedForm({ ...medForm, availableStock: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="date"
                title="Nearest Expiry Date"
                value={medForm.nearestExpiry}
                onChange={(e) => setMedForm({ ...medForm, nearestExpiry: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={medForm.supplierId}
                onChange={(e) => setMedForm({ ...medForm, supplierId: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Default Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <select
                value={medForm.imageUrl}
                onChange={(e) => setMedForm({ ...medForm, imageUrl: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value={ASSETS.medicinesPack}>Medicine Pack Image</option>
                <option value={ASSETS.wellnessCare}>Wellness & Care Image</option>
              </select>
              <input
                placeholder="Description"
                value={medForm.description}
                onChange={(e) => setMedForm({ ...medForm, description: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg sm:col-span-2"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-5 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={medForm.requiresPrescription}
                    onChange={(e) => setMedForm({ ...medForm, requiresPrescription: e.target.checked })}
                  />
                  Prescription Required (Pharmacist Review)
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={medForm.active}
                    onChange={(e) => setMedForm({ ...medForm, active: e.target.checked })}
                  />
                  Active on Storefront
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingMedId ? 'Update Medicine' : 'Save Medicine'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h3 className="text-sm font-bold text-slate-900">Medicines ({filteredMeds.length})</h3>
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search medicines..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Medicine</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold text-right">MRP / Sell</th>
                    <th className="px-4 py-3 font-semibold text-right">GST</th>
                    <th className="px-4 py-3 font-semibold text-right">Stock</th>
                    <th className="px-4 py-3 font-semibold">Rx / Expiry</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMeds.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{m.name}</p>
                        <p className="text-[11px] text-slate-500">{m.genericName || m.brand || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{m.categoryName}</td>
                      <td className="px-4 py-3 text-right font-mono-num">
                        <span className="text-slate-400 line-through mr-1.5">{formatINR(m.mrp)}</span>
                        <strong className="text-slate-900">{formatINR(m.sellingPrice)}</strong>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num">{m.gstRate}%</td>
                      <td className={`px-4 py-3 text-right font-mono-num font-semibold ${m.availableStock <= m.minStockLevel ? 'text-amber-700' : 'text-slate-900'}`}>
                        {m.availableStock}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {m.requiresPrescription ? 'Rx Required' : 'OTC'} · <span className="font-mono-num">{m.nearestExpiry || '—'}</span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMedId(m.id);
                            setMedForm({
                              name: m.name,
                              genericName: m.genericName || '',
                              brand: m.brand || '',
                              categoryId: m.categoryId,
                              sku: m.sku || '',
                              description: m.description || '',
                              dosageForm: m.dosageForm || 'Tablet',
                              packSize: m.packSize || '',
                              mrp: String(m.mrp),
                              sellingPrice: String(m.sellingPrice),
                              purchasePrice: String(m.purchasePrice || 0),
                              gstRate: String(m.gstRate),
                              hsnCode: m.hsnCode || '',
                              requiresPrescription: m.requiresPrescription,
                              availableStock: String(m.availableStock),
                              minStockLevel: String(m.minStockLevel),
                              nearestExpiry: m.nearestExpiry || '',
                              supplierId: m.supplierId || '',
                              imageUrl: m.imageUrl || ASSETS.medicinesPack,
                              active: m.active,
                            });
                          }}
                          className="p-1.5 text-slate-500 hover:text-emerald-700"
                          title="Edit"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeDocument('medicines', m.id);
                            notify('Medicine deleted.');
                            await onRefresh();
                          }}
                          className="p-1.5 text-slate-500 hover:text-red-700 ml-1"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      {/* ==================== CATEGORIES ==================== */}
      {section === 'categories' ? (
        <>
          <form onSubmit={handleSaveCategory} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              {editingCatId ? 'Edit Category' : 'Add Medicine Category (English / Hindi / Odia)'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                placeholder="Category Name (English) *"
                value={catForm.name}
                onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Name in Hindi (हिन्दी)"
                value={catForm.nameHi}
                onChange={(e) => setCatForm({ ...catForm, nameHi: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Name in Odia (ଓଡ଼ିଆ)"
                value={catForm.nameOr}
                onChange={(e) => setCatForm({ ...catForm, nameOr: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Sort Order"
                value={catForm.sortOrder}
                onChange={(e) => setCatForm({ ...catForm, sortOrder: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex items-center justify-between">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={catForm.active}
                  onChange={(e) => setCatForm({ ...catForm, active: e.target.checked })}
                />
                Active
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                {editingCatId ? 'Update Category' : 'Save Category'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">English</th>
                  <th className="px-4 py-3 font-semibold">Hindi</th>
                  <th className="px-4 py-3 font-semibold">Odia</th>
                  <th className="px-4 py-3 font-semibold">Order</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-slate-600">{c.nameHi || '—'}</td>
                    <td className="px-4 py-3 text-slate-600">{c.nameOr || '—'}</td>
                    <td className="px-4 py-3 font-mono-num">{c.sortOrder}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatId(c.id);
                          setCatForm({
                            name: c.name,
                            nameHi: c.nameHi || '',
                            nameOr: c.nameOr || '',
                            description: c.description || '',
                            sortOrder: String(c.sortOrder),
                            active: c.active,
                          });
                        }}
                        className="p-1.5 text-slate-500 hover:text-emerald-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeDocument('categories', c.id);
                          notify('Category deleted.');
                          await onRefresh();
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-700 ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {/* ==================== DOCTORS ==================== */}
      {section === 'doctors' ? (
        <>
          <form onSubmit={handleSaveDoctor} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              {editingDocId ? 'Edit Doctor Profile' : 'Add Verified Visiting Doctor'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                required
                placeholder="Doctor Name *"
                value={docForm.name}
                onChange={(e) => setDocForm({ ...docForm, name: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Qualification (e.g., MBBS, MD) *"
                value={docForm.qualification}
                onChange={(e) => setDocForm({ ...docForm, qualification: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                required
                placeholder="Specialization *"
                value={docForm.specialization}
                onChange={(e) => setDocForm({ ...docForm, specialization: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                placeholder="Medical Registration No."
                value={docForm.registrationNo}
                onChange={(e) => setDocForm({ ...docForm, registrationNo: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                required
                placeholder="Consultation Fee (Rs) *"
                value={docForm.consultationFee}
                onChange={(e) => setDocForm({ ...docForm, consultationFee: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                placeholder="Years of Experience"
                value={docForm.experienceYears}
                onChange={(e) => setDocForm({ ...docForm, experienceYears: e.target.value })}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">
                  Visit Type *
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDocForm({ ...docForm, dailyVisit: false })}
                    className={`px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      !docForm.dailyVisit
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Specific Date
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocForm({ ...docForm, dailyVisit: true })}
                    className={`px-2.5 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                      docForm.dailyVisit
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Daily Visit
                  </button>
                </div>
              </div>
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">
                  {docForm.dailyVisit ? 'Visiting Schedule' : 'Doctor Visiting Date *'}
                </label>
                {docForm.dailyVisit ? (
                  <div className="px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
                    Daily Visit (Every Day)
                  </div>
                ) : (
                  <input
                    type="date"
                    required
                    value={docForm.nextVisitDate}
                    onChange={(e) => setDocForm({ ...docForm, nextVisitDate: e.target.value })}
                    className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                )}
              </div>
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">
                  Visiting Time *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g., 10:00 AM - 02:00 PM"
                  value={docForm.visitTime}
                  onChange={(e) => setDocForm({ ...docForm, visitTime: e.target.value })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div className="flex flex-col sm:col-span-2 lg:col-span-3">
                <label className="text-[11px] font-medium text-slate-600 mb-1">Short Bio</label>
                <input
                  placeholder="Short Bio"
                  value={docForm.bio}
                  onChange={(e) => setDocForm({ ...docForm, bio: e.target.value })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            {/* Doctor Photo Upload & Preview */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="relative w-24 h-24 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0">
                <img
                  src={docForm.photoUrl || ASSETS.doctorMale}
                  alt={docForm.name || 'Doctor preview'}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).src = ASSETS.doctorMale;
                  }}
                  className="w-full h-full object-cover"
                />
                {docForm.nextVisitDate ? (
                  <div className="absolute inset-x-0 bottom-0 bg-emerald-900/90 text-white text-[10px] font-semibold font-mono-num text-center py-0.5 px-1 truncate">
                    {docForm.nextVisitDate}
                  </div>
                ) : null}
              </div>
              <div className="flex-1 space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer transition-colors">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{docPhotoUploading ? 'Uploading Photo...' : 'Upload Doctor Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={docPhotoUploading}
                      onChange={handleDoctorPhotoChange}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setDocForm((prev) => ({ ...prev, photoUrl: ASSETS.doctorMale }))}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                  >
                    Default Male
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocForm((prev) => ({ ...prev, photoUrl: ASSETS.doctorFemale }))}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                  >
                    Default Female
                  </button>
                </div>
                <input
                  type="text"
                  placeholder="Or paste Doctor Photo URL (JPG/PNG/WEBP)"
                  value={docForm.photoUrl}
                  onChange={(e) => setDocForm({ ...docForm, photoUrl: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
                {docPhotoError ? (
                  <p className="text-xs text-red-700 font-medium">{docPhotoError}</p>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Upload a JPG, PNG, or WEBP portrait (max 5MB) directly from your phone or computer.
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={docForm.verified}
                    onChange={(e) => setDocForm({ ...docForm, verified: e.target.checked })}
                  />
                  Verified Doctor
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={docForm.active}
                    onChange={(e) => setDocForm({ ...docForm, active: e.target.checked })}
                  />
                  Active
                </label>
              </div>
              <button
                type="submit"
                disabled={busy || docPhotoUploading}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg disabled:opacity-50"
              >
                {docPhotoUploading ? 'Uploading Photo...' : editingDocId ? 'Update Doctor' : 'Save Doctor'}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {doctors.map((d) => {
              const matchedSched =
                (d.nextVisitDate
                  ? schedules.find(
                      (s) => s.doctorId === d.id && s.status === 'scheduled' && s.visitDate === d.nextVisitDate
                    )
                  : undefined) ||
                schedules.find(
                  (s) => s.doctorId === d.id && s.status === 'scheduled' && s.visitDate >= todayISO()
                );
              const upcomingDate = d.nextVisitDate || matchedSched?.visitDate || '';
              const upcomingTime = matchedSched ? formatSingleScheduleTime(matchedSched) : '';
              return (
              <div key={d.id} className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200 shrink-0 bg-slate-100">
                    <img
                      src={d.photoUrl || ASSETS.doctorMale}
                      alt={d.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {d.dailyVisit ? (
                      <span className="absolute inset-x-0 bottom-0 bg-emerald-800/95 text-white text-[9px] font-semibold text-center py-0.5 truncate">
                        Daily Visit
                      </span>
                    ) : upcomingDate ? (
                      <span className="absolute inset-x-0 bottom-0 bg-emerald-900/90 text-white text-[9px] font-semibold font-mono-num text-center py-0.5 truncate">
                        {upcomingDate}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">{d.name}</p>
                    <p className="text-xs text-slate-600 truncate">{d.qualification} · {d.specialization}</p>
                    <p className="text-xs font-mono-num text-emerald-700 mt-0.5">
                      Fee: {formatINR(d.consultationFee)} ·{' '}
                      {d.dailyVisit
                        ? `Daily Visit${upcomingTime ? ` (${upcomingTime})` : ''}`
                        : upcomingDate
                        ? `Visit: ${upcomingDate}${upcomingTime ? ` (${upcomingTime})` : ''}`
                        : 'Date not set'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDocId(d.id);
                      setDocForm({
                        name: d.name,
                        qualification: d.qualification,
                        specialization: d.specialization,
                        registrationNo: d.registrationNo || '',
                        experienceYears: String(d.experienceYears || 5),
                        consultationFee: String(d.consultationFee),
                        bio: d.bio || '',
                        photoUrl: d.photoUrl || ASSETS.doctorMale,
                        nextVisitDate: upcomingDate || todayISO(),
                        visitTime: upcomingTime || '10:00 AM - 02:00 PM',
                        dailyVisit: Boolean(d.dailyVisit),
                        verified: d.verified,
                        active: d.active,
                      });
                    }}
                    className="p-2 text-slate-500 hover:text-emerald-700"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await removeDocument('doctors', d.id);
                      notify('Doctor removed.');
                      await onRefresh();
                    }}
                    className="p-2 text-slate-500 hover:text-red-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </>
      ) : null}

      {/* ==================== DOCTOR SCHEDULES ==================== */}
      {section === 'doctor_schedules' ? (
        <>
          <form onSubmit={handleSaveSchedule} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              {editingSchedId ? 'Edit Visiting Schedule' : 'Create Doctor Visiting Schedule'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">Doctor *</label>
                <select
                  required
                  value={schedForm.doctorId}
                  onChange={(e) => setSchedForm({ ...schedForm, doctorId: e.target.value })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">Select Doctor *</option>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">
                  {schedForm.dailyVisit ? 'Start Date (Daily Visit) *' : 'Visit Date *'}
                </label>
                <input
                  type="date"
                  required
                  value={schedForm.visitDate}
                  onChange={(e) => setSchedForm({ ...schedForm, visitDate: e.target.value })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">Visiting Time *</label>
                <input
                  required
                  placeholder="e.g., 10:00 AM - 02:00 PM"
                  value={schedForm.visitTime}
                  onChange={(e) => setSchedForm({ ...schedForm, visitTime: e.target.value })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-[11px] font-medium text-slate-600 mb-1">Status</label>
                <select
                  value={schedForm.status}
                  onChange={(e) => setSchedForm({ ...schedForm, status: e.target.value as DoctorSchedule['status'] })}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={schedForm.dailyVisit}
                  onChange={(e) => setSchedForm({ ...schedForm, dailyVisit: e.target.checked })}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Daily Visit (Auto-schedule every day for next 7 days)</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                {editingSchedId
                  ? 'Update Schedule'
                  : schedForm.dailyVisit
                  ? 'Publish Daily Visit Schedule'
                  : 'Publish Visiting Schedule'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Doctor</th>
                  <th className="px-4 py-3 font-semibold">Visit Date</th>
                  <th className="px-4 py-3 font-semibold">Visiting Time</th>
                  <th className="px-4 py-3 font-semibold text-right">Bookings</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{s.doctorName}</td>
                    <td className="px-4 py-3 font-mono-num">
                      {s.visitDate}
                      {s.dailyVisit ? (
                        <span className="ml-1.5 text-[10px] font-sans font-semibold text-emerald-700">
                          · Daily Visit
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatSingleScheduleTime(s)}</td>
                    <td className="px-4 py-3 text-right font-mono-num">
                      {s.bookedTokens}
                    </td>
                    <td className="px-4 py-3 capitalize font-medium text-emerald-700">{s.status}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSchedId(s.id);
                          setSchedForm({
                            doctorId: s.doctorId,
                            visitDate: s.visitDate,
                            visitTime: formatSingleScheduleTime(s),
                            dailyVisit: Boolean(s.dailyVisit),
                            status: s.status,
                            notes: s.notes || '',
                          });
                        }}
                        className="p-1.5 text-slate-500 hover:text-emerald-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeDocument('doctorSchedules', s.id);
                          notify('Schedule deleted.');
                          await onRefresh();
                        }}
                        className="p-1.5 text-slate-500 hover:text-red-700 ml-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {/* ==================== APPOINTMENTS ==================== */}
      {section === 'appointments' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900">Appointments ({filteredAppts.length})</h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search token, patient, doctor..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Statuses</option>
                <option value="booked">Booked</option>
                <option value="checked_in">Checked In</option>
                <option value="in_consultation">In Consultation</option>
                <option value="completed">Completed</option>
                <option value="cancellation_requested">Cancellation Requested</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Token</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Doctor & Slot</th>
                  <th className="px-4 py-3 font-semibold text-right">Fee</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAppts.map((a) => {
                  const cleanPhone = a.patientPhone.replace(/\D/g, '');
                  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
                  const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                    `Hello ${a.patientName}, update for your Dev Medicine Store Bahanaga Token ${a.tokenCode} with ${a.doctorName} on ${a.visitDate} (${a.timeSlot}). Status: ${a.status}.`
                  )}`;
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-3 font-mono-num font-bold text-emerald-700">{a.tokenCode}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {a.patientName}
                          {a.patientAge ? (
                            <span className="font-normal text-slate-500"> ({a.patientAge} yrs)</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-slate-500 font-mono-num">{a.patientPhone}</p>
                        {a.symptoms ? (
                          <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">Note: {a.symptoms}</p>
                        ) : null}
                        {a.cancellationReason ? (
                          <p className="text-[11px] text-red-700 mt-0.5">Cancel reason: {a.cancellationReason}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{a.doctorName}</p>
                        <p className="text-[11px] text-slate-500 font-mono-num">
                          {a.visitDate} · {a.timeSlot}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num">
                        <p className="font-semibold">{formatINR(a.consultationFee)}</p>
                        <p className="text-[10px] font-sans text-slate-500">
                          {a.paymentMethod === 'upi' ? 'UPI Online' : 'Pay at Clinic'}
                        </p>
                        {a.upiPayerName ? (
                          <p className="text-[10px] font-sans text-slate-700 font-medium">
                            Paid by: {a.upiPayerName}
                          </p>
                        ) : null}
                        {a.utrNumber ? (
                          <p className="text-[10px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 inline-block mt-0.5">
                            UTR: {a.utrNumber}
                          </p>
                        ) : null}
                        <div>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDocument('appointments', a.id, {
                                paymentStatus: a.paymentStatus === 'paid' ? 'pending' : 'paid',
                              });
                              await onRefresh();
                            }}
                            className={`text-[11px] underline ${a.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'}`}
                          >
                            {a.paymentStatus === 'paid' ? 'Paid ✓' : 'Verify & Mark Paid'}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={a.status}
                          onChange={async (e) => {
                            await updateDocument('appointments', a.id, { status: e.target.value });
                            notify(`Updated ${a.tokenCode} status.`);
                            await onRefresh();
                          }}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="booked">Booked</option>
                          <option value="checked_in">Checked In</option>
                          <option value="in_consultation">In Consultation</option>
                          <option value="completed">Completed</option>
                          <option value="cancellation_requested">Cancel Requested</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* ==================== TOKEN QUEUE ==================== */}
      {section === 'token_queue' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Live Daily Token Queue</h2>
              <p className="text-xs text-slate-500">Sequential clinic check-in and consultation flow</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={queueDate}
                onChange={(e) => setQueueDate(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={queueDoctorId}
                onChange={(e) => setQueueDoctorId(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All Doctors</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>

          {queueItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No tokens booked for {queueDate}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {queueItems.map((q) => (
                <div key={q.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-start justify-between">
                    <span className="text-xl font-bold font-mono-num text-emerald-700">{q.tokenCode}</span>
                    <span className="text-xs font-semibold capitalize text-slate-600">
                      {q.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{q.patientName}</p>
                    <p className="text-xs text-slate-500">
                      {q.doctorName} · {q.timeSlot}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    {q.status === 'booked' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDocument('appointments', q.id, { status: 'checked_in' });
                          await onRefresh();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                      >
                        Check In
                      </button>
                    ) : null}
                    {q.status === 'checked_in' || q.status === 'booked' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDocument('appointments', q.id, { status: 'in_consultation' });
                          await onRefresh();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Call Inside
                      </button>
                    ) : null}
                    {q.status !== 'completed' && q.status !== 'cancelled' ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDocument('appointments', q.id, { status: 'completed', paymentStatus: 'paid' });
                          await onRefresh();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                      >
                        Complete
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
