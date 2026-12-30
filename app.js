/* ============================================================
   Wedding Planner — Logika Frontend & Adapter Google Sheets API
   ============================================================ */

(function () {
  'use strict';

  // === KONSTANTA STORAGE ===
  const LS_SESSION = 'wp_session_v1';
  const LS_DEMO_DATA = 'wp_demo_data_v1';
  const LS_DEMO_AUTH = 'wp_demo_auth_v1';
  const LS_PREFS = 'wp_prefs_v1';

  const DEFAULT_DEMO_PIN = '123456';

  const VIEW_META = {
    dashboard: { title: 'Dashboard', desc: 'Ringkasan seluruh persiapan pernikahan Anda' },
    budget: { title: 'Anggaran & Transaksi', desc: 'Rencana biaya yang otomatis terpenuhi dari input transaksi' },
    timeline: { title: 'Timeline', desc: 'Geser bar atau tarik ujungnya untuk mengatur jadwal secara dinamis' },
    savings: { title: 'Tabungan Bersama', desc: 'Pantau target, setoran pria & wanita, dan persentase kontribusi' },
    guests: { title: 'Daftar Tamu', desc: 'Dua tabel berdampingan untuk tamu pihak pria dan wanita' },
    vendors: { title: 'Daftar Vendor', desc: 'Kelola kontak, kategori, status, dan pricelist vendor' },
    medical: { title: 'Checklist Medical Checkup', desc: 'Daftar pemeriksaan kesehatan pra-nikah dan statusnya' },
    documents: { title: 'Checklist Dokumen Berkas', desc: 'Daftar persyaratan administrasi pernikahan dan progresnya' },
    seserahan: { title: 'Daftar Seserahan', desc: 'Kelola item seserahan, harga, kategori, status, dan link pembelian' },
  };

  // === STATE GLOBAL ===
  const state = {
    mode: 'live', // 'live' | 'demo'
    apiUrl: '',
    token: '',
    currentView: 'dashboard',
    syncing: false,
    authMode: 'live',
    data: {
      settings: {},
      budgetPlan: [],
      budgetTx: [],
      timeline: [],
      savings: [],
      guests: [],
      vendors: [],
      medical: [],
      documents: [],
      seserahan: [],
    },
    ui: {
      budgetTab: 'plan', // 'plan' | 'tx'
      budgetCatFilter: '',
      budgetSearch: '',
      txPlanFilter: '',
      txPayerFilter: '',
      txSearch: '',
      ganttScale: 'month', // 'week' | 'month'
      ganttStatusFilter: '',
      savingsOwnerFilter: '',
      guestSearch: '',
      guestCatFilter: '',
      guestRsvpFilter: '',
      vendorView: 'cards', // 'cards' | 'table'
      vendorSearch: '',
      vendorCatFilter: '',
      vendorStatusFilter: '',
      medSubjectFilter: '',
      medStatusFilter: '',
      medSearch: '',
      docSideFilter: '',
      docStatusFilter: '',
      docSearch: '',
      sesCatFilter: '',
      sesStatusFilter: '',
      sesSearch: '',
    },
  };

  // === UTILITAS ===
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(raw)) return 'https://' + raw;
    return '';
  }

  function cleanWaPhone(phone) {
    let digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('0')) digits = '62' + digits.slice(1);
    return digits;
  }

  function formatRupiah(num) {
    const n = Number(num) || 0;
    const sign = n < 0 ? '-' : '';
    return sign + 'Rp ' + Math.abs(Math.round(n)).toLocaleString('id-ID');
  }

  function formatShortRupiah(num) {
    const n = Number(num) || 0;
    const abs = Math.abs(n);
    const sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return sign + 'Rp ' + (abs / 1e9).toFixed(abs % 1e9 === 0 ? 0 : 1).replace('.', ',') + ' M';
    if (abs >= 1e6) return sign + 'Rp ' + (abs / 1e6).toFixed(abs % 1e6 === 0 ? 0 : 1).replace('.', ',') + ' jt';
    if (abs >= 1e3) return sign + 'Rp ' + Math.round(abs / 1e3) + ' rb';
    return formatRupiah(n);
  }

  function formatDateID(dateStr) {
    if (!dateStr) return '—';
    const d = parseDate(dateStr);
    if (!d) return dateStr;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatLongDateID(dateStr) {
    if (!dateStr) return 'Belum ditentukan';
    const d = parseDate(dateStr);
    if (!d) return dateStr;
    return d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function parseDate(str) {
    if (!str) return null;
    const m = String(str).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function toISO(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function todayISO() {
    return toISO(new Date());
  }

  function addDays(dateStr, days) {
    const d = parseDate(dateStr) || new Date();
    d.setDate(d.getDate() + days);
    return toISO(d);
  }

  function diffDays(aStr, bStr) {
    const a = parseDate(aStr);
    const b = parseDate(bStr);
    if (!a || !b) return 0;
    return Math.round((b - a) / 86400000);
  }

  function genId(prefix = 'id') {
    return prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function getSettingsList(key, fallback) {
    const val = state.data.settings[key];
    if (Array.isArray(val) && val.length) return val;
    if (typeof val === 'string' && val.trim()) {
      try {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      } catch (e) {
        return val.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
    return fallback;
  }

  function getCoupleLabel() {
    const s = state.data.settings;
    if (s.coupleTitle) return s.coupleTitle;
    if (s.groomName && s.brideName) return `${s.groomName} & ${s.brideName}`;
    return 'Wedding Planner';
  }

  function getGroomName() {
    return state.data.settings.groomName || 'Pria';
  }

  function getBrideName() {
    return state.data.settings.brideName || 'Wanita';
  }

  function toast(message, type = 'info') {
    const container = $('#toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '!' : 'ℹ';
    el.innerHTML = `<span>${icon}</span><span>${esc(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function csvDownload(filename, headers, rows) {
    const escapeCell = (v) => {
      const s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [headers.map(escapeCell).join(',')]
      .concat(rows.map((r) => r.map(escapeCell).join(',')))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast(`File ${filename} berhasil diunduh.`, 'success');
  }

  function rerenderKeepFocus(renderFn, el, inputId) {
    const active = document.getElementById(inputId);
    const start = active ? active.selectionStart : null;
    const end = active ? active.selectionEnd : null;
    renderFn(el);
    const next = document.getElementById(inputId);
    if (next) {
      next.focus();
      if (start !== null && end !== null) {
        try { next.setSelectionRange(start, end); } catch (e) { /* abaikan */ }
      }
    }
  }

  // === HASH SEDERHANA UNTUK PIN DEMO ===
  async function hashPinDemo(pin) {
    if (window.crypto && window.crypto.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('wp:' + pin));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    let h = 0;
    const s = 'wp:' + pin;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return 'fb-' + h.toString(16);
  }

  // === DATA DEMO BAWAAN ===
  function createDefaultDemoData() {
    const now = new Date().toISOString();
    const today = todayISO();
    const wedding = addDays(today, 180);
    return {
      settings: {
        coupleTitle: 'Raka & Nisa',
        groomName: 'Raka',
        brideName: 'Nisa',
        weddingDate: wedding,
        savingsTargetMode: 'budget',
        savingsTargetManual: '160000000',
        budgetCategories: [
          'Venue & Catering', 'Dekorasi', 'MUA & Busana', 'Dokumentasi',
          'Wedding Organizer', 'Undangan & Souvenir', 'Cincin & Seserahan',
          'Hiburan & MC', 'Administrasi', 'Lain-lain',
        ],
        guestCategories: [
          'Keluarga Inti', 'Keluarga Besar', 'Teman Sekolah/Kuliah',
          'Rekan Kerja', 'Tetangga', 'VIP', 'Lainnya',
        ],
        vendorCategories: [
          'Venue', 'Catering', 'Dekorasi', 'MUA & Attire',
          'Fotografi & Video', 'Wedding Organizer', 'MC & Entertainment',
          'Undangan & Souvenir', 'Lain-lain',
        ],
        seserahanCategories: [
          'Perlengkapan Ibadah', 'Fashion & Busana', 'Kosmetik & Skincare',
          'Parfum & Perawatan', 'Sepatu & Tas', 'Perhiasan',
          'Makanan & Kue', 'Kotak & Dekor Seserahan', 'Lain-lain',
        ],
      },
      budgetPlan: [
        { id: 'bp-1', category: 'Venue & Catering', name: 'Sewa Gedung & Catering (400 pax)', targetAmount: 75000000, notes: 'Termasuk buffet & 5 pondokan', createdAt: now, updatedAt: now },
        { id: 'bp-2', category: 'Dekorasi', name: 'Dekorasi Pelaminan & Akad', targetAmount: 22000000, notes: 'Tema putih & bunga pastel', createdAt: now, updatedAt: now },
        { id: 'bp-3', category: 'MUA & Busana', name: 'Rias Pengantin & Sewa Busana', targetAmount: 16000000, notes: 'Termasuk orang tua & akad', createdAt: now, updatedAt: now },
        { id: 'bp-4', category: 'Dokumentasi', name: 'Foto, Video & Album', targetAmount: 12000000, notes: 'Liputan akad + resepsi', createdAt: now, updatedAt: now },
        { id: 'bp-5', category: 'Wedding Organizer', name: 'Jasa WO Hari-H', targetAmount: 9000000, notes: 'Tim 6 orang full day', createdAt: now, updatedAt: now },
        { id: 'bp-6', category: 'Undangan & Souvenir', name: 'Undangan Digital, Cetak & Souvenir', targetAmount: 8000000, notes: '250 pcs souvenir', createdAt: now, updatedAt: now },
        { id: 'bp-7', category: 'Cincin & Seserahan', name: 'Cincin Kawin & Kotak Seserahan', targetAmount: 14000000, notes: 'Sepasang emas putih', createdAt: now, updatedAt: now },
        { id: 'bp-8', category: 'Administrasi', name: 'Biaya KUA, Medis & Berkas', targetAmount: 3000000, notes: 'Pendaftaran & lab', createdAt: now, updatedAt: now },
      ],
      budgetTx: [
        { id: 'tx-1', planId: 'bp-1', date: addDays(today, -28), amount: 20000000, payer: 'Bersama', description: 'DP Booking Gedung & Catering', createdAt: now, updatedAt: now },
        { id: 'tx-2', planId: 'bp-4', date: addDays(today, -15), amount: 12000000, payer: 'Pria', description: 'Pelunasan Paket Foto & Video', createdAt: now, updatedAt: now },
        { id: 'tx-3', planId: 'bp-3', date: addDays(today, -9), amount: 5000000, payer: 'Wanita', description: 'DP MUA & Kebaya Akad', createdAt: now, updatedAt: now },
        { id: 'tx-4', planId: 'bp-7', date: addDays(today, -3), amount: 6500000, payer: 'Pria', description: 'DP Pembuatan Cincin Kawin', createdAt: now, updatedAt: now },
      ],
      timeline: [
        { id: 'tl-1', title: 'Riset & Booking Venue', category: 'Venue', pic: 'Bersama', startDate: addDays(today, -32), endDate: addDays(today, 6), progress: 85, status: 'Berjalan', notes: 'Sudah DP, sisa finalisasi menu', createdAt: now, updatedAt: now },
        { id: 'tl-2', title: 'Pilih & DP WO, MUA, Dekorasi', category: 'Vendor', pic: 'Bersama', startDate: addDays(today, -14), endDate: addDays(today, 32), progress: 50, status: 'Berjalan', notes: 'Cek portofolio dekor pastel', createdAt: now, updatedAt: now },
        { id: 'tl-3', title: 'Medical Checkup Pra-Nikah', category: 'Kesehatan', pic: 'Bersama', startDate: addDays(today, 18), endDate: addDays(today, 48), progress: 0, status: 'Belum Mulai', notes: 'Jadwalkan di lab/puskesmas', createdAt: now, updatedAt: now },
        { id: 'tl-4', title: 'Urus Surat N1–N4 & Daftar KUA', category: 'Administrasi', pic: 'Pria', startDate: addDays(today, 70), endDate: addDays(today, 118), progress: 0, status: 'Belum Mulai', notes: 'Pastikan berkas lengkap', createdAt: now, updatedAt: now },
        { id: 'tl-5', title: 'Fitting Busana & Food Tasting', category: 'Persiapan', pic: 'Wanita', startDate: addDays(today, 105), endDate: addDays(today, 142), progress: 0, status: 'Belum Mulai', notes: 'Ajak orang tua', createdAt: now, updatedAt: now },
        { id: 'tl-6', title: 'Finalisasi Tamu & Sebar Undangan', category: 'Tamu', pic: 'Bersama', startDate: addDays(today, 130), endDate: addDays(today, 166), progress: 0, status: 'Belum Mulai', notes: 'Kirim digital & cetak VIP', createdAt: now, updatedAt: now },
        { id: 'tl-7', title: 'Technical Meeting & Gladi Resik', category: 'Hari-H', pic: 'WO', startDate: addDays(today, 167), endDate: addDays(today, 178), progress: 0, status: 'Belum Mulai', notes: 'H-7 bersama seluruh vendor', createdAt: now, updatedAt: now },
      ],
      savings: [
        { id: 'sv-1', date: addDays(today, -60), owner: 'Pria', amount: 18000000, method: 'Transfer Rek. Bersama', notes: 'Setoran awal bulan 1', createdAt: now, updatedAt: now },
        { id: 'sv-2', date: addDays(today, -56), owner: 'Wanita', amount: 14000000, method: 'Transfer Rek. Bersama', notes: 'Setoran awal bulan 1', createdAt: now, updatedAt: now },
        { id: 'sv-3', date: addDays(today, -30), owner: 'Pria', amount: 11000000, method: 'Auto-debit', notes: 'Sisihan gaji bulan 2', createdAt: now, updatedAt: now },
        { id: 'sv-4', date: addDays(today, -27), owner: 'Wanita', amount: 9500000, method: 'Transfer Rek. Bersama', notes: 'Sisihan gaji bulan 2', createdAt: now, updatedAt: now },
        { id: 'sv-5', date: addDays(today, -4), owner: 'Pria', amount: 10000000, method: 'Transfer Rek. Bersama', notes: 'Bonus project', createdAt: now, updatedAt: now },
        { id: 'sv-6', date: addDays(today, -2), owner: 'Wanita', amount: 8500000, method: 'Transfer Rek. Bersama', notes: 'Sisihan gaji bulan 3', createdAt: now, updatedAt: now },
      ],
      guests: [
        { id: 'gm-1', side: 'Pria', name: 'Bpk. Hendra & Keluarga', category: 'Keluarga Inti', pax: 4, phone: '6281234567890', rsvp: 'Hadir', notes: 'Meja VIP A', createdAt: now, updatedAt: now },
        { id: 'gm-2', side: 'Pria', name: 'Dimas Pratama', category: 'Teman Sekolah/Kuliah', pax: 2, phone: '6281298765432', rsvp: 'Terkirim', notes: 'Teman SMA', createdAt: now, updatedAt: now },
        { id: 'gm-3', side: 'Pria', name: 'Pak Budi Santoso', category: 'Rekan Kerja', pax: 2, phone: '6281511223344', rsvp: 'Belum Dikirim', notes: 'Atasan kantor', createdAt: now, updatedAt: now },
        { id: 'gm-4', side: 'Pria', name: 'Bpk. Joko & Ibu', category: 'Tetangga', pax: 2, phone: '', rsvp: 'Terkirim', notes: 'Tetangga blok C', createdAt: now, updatedAt: now },
        { id: 'gw-1', side: 'Wanita', name: 'Ibu Sari & Keluarga', category: 'Keluarga Inti', pax: 4, phone: '6281311223344', rsvp: 'Hadir', notes: 'Meja VIP B', createdAt: now, updatedAt: now },
        { id: 'gw-2', side: 'Wanita', name: 'Alya Putri', category: 'Rekan Kerja', pax: 1, phone: '6281355667788', rsvp: 'Hadir', notes: 'Bridesmaid', createdAt: now, updatedAt: now },
        { id: 'gw-3', side: 'Wanita', name: 'Nadia Kusuma', category: 'Teman Sekolah/Kuliah', pax: 2, phone: '6281399887766', rsvp: 'Terkirim', notes: 'Sahabat kuliah', createdAt: now, updatedAt: now },
        { id: 'gw-4', side: 'Wanita', name: 'Tante Ratna & Suami', category: 'Keluarga Besar', pax: 2, phone: '6281377665544', rsvp: 'Ragu', notes: 'Dari Bandung', createdAt: now, updatedAt: now },
      ],
      vendors: [
        { id: 'vn-1', name: 'Pastel Garden Hall', category: 'Venue', contactName: 'Rina', phone: '628111222333', instagram: '@pastelgardenhall', priceRange: 'Rp 70jt – 85jt (All-in)', pricelistUrl: '', status: 'Booking', notes: 'Kapasitas 500 pax, indoor AC + taman', createdAt: now, updatedAt: now },
        { id: 'vn-2', name: 'Senja Floral Decor', category: 'Dekorasi', contactName: 'Dita', phone: '628144455566', instagram: '@senjafloral', priceRange: 'Rp 18jt – 25jt', pricelistUrl: '', status: 'Negosiasi', notes: 'Include pelaminan 8m & photo corner', createdAt: now, updatedAt: now },
        { id: 'vn-3', name: 'Lumina Studio Photo', category: 'Fotografi & Video', contactName: 'Bagas', phone: '628177788899', instagram: '@luminastudio', priceRange: 'Rp 12jt (Full Day)', pricelistUrl: '', status: 'Lunas', notes: 'Include cetak album & video teaser 1 menit', createdAt: now, updatedAt: now },
        { id: 'vn-4', name: 'Kirana MUA & Kebaya', category: 'MUA & Attire', contactName: 'Kirana', phone: '628188899900', instagram: '@kiranamua', priceRange: 'Rp 14jt – 18jt', pricelistUrl: '', status: 'Booking', notes: 'Sudah DP 5jt, jadwalkan fitting', createdAt: now, updatedAt: now },
      ],
      medical: [
        { id: 'md-1', title: 'Cek Darah Lengkap & Golongan Darah', subject: 'Keduanya', scheduleDate: addDays(today, 22), location: 'Lab Prodia', cost: 450000, status: 'Terjadwal', notes: 'Pastikan istirahat cukup malam sebelumnya', createdAt: now, updatedAt: now },
        { id: 'md-2', title: 'Skrining Hepatitis B (HBsAg)', subject: 'Keduanya', scheduleDate: '', location: '', cost: 350000, status: 'Belum', notes: 'Cek ketersediaan paket pra-nikah', createdAt: now, updatedAt: now },
        { id: 'md-3', title: 'Suntik TT (Tetanus Toxoid)', subject: 'Wanita', scheduleDate: '', location: 'Puskesmas', cost: 0, status: 'Belum', notes: 'Wajib untuk berkas KUA', createdAt: now, updatedAt: now },
        { id: 'md-4', title: 'Skrining HIV & Sifilis (VDRL)', subject: 'Keduanya', scheduleDate: '', location: '', cost: 400000, status: 'Belum', notes: 'Direkomendasikan dokter', createdAt: now, updatedAt: now },
        { id: 'md-5', title: 'Konsultasi Kesehatan Reproduksi', subject: 'Keduanya', scheduleDate: addDays(today, -10), location: 'Klinik Sehat', cost: 250000, status: 'Selesai', notes: 'Hasil baik, disarankan konsumsi vitamin', createdAt: now, updatedAt: now },
      ],
      documents: [
        { id: 'dc-1', title: 'Fotokopi KTP & Kartu Keluarga (KK)', side: 'Bersama', pic: 'Bersama', dueDate: addDays(today, 45), status: 'Siap', notes: 'Masing-masing 3 lembar', createdAt: now, updatedAt: now },
        { id: 'dc-2', title: 'Akta Kelahiran & Ijazah Terakhir', side: 'Bersama', pic: 'Bersama', dueDate: addDays(today, 45), status: 'Siap', notes: 'Bawa dokumen asli saat daftar', createdAt: now, updatedAt: now },
        { id: 'dc-3', title: 'Surat Pengantar RT/RW & Kelurahan (N1–N4)', side: 'Pria', pic: 'Pria', dueDate: addDays(today, 80), status: 'Belum Ada', notes: 'Urus sesuai domisili KTP pria', createdAt: now, updatedAt: now },
        { id: 'dc-4', title: 'Surat Pengantar RT/RW & Kelurahan (N1–N4)', side: 'Wanita', pic: 'Wanita', dueDate: addDays(today, 80), status: 'Belum Ada', notes: 'Urus sesuai domisili KTP wanita', createdAt: now, updatedAt: now },
        { id: 'dc-5', title: 'Pas Foto Latar Biru 2x3 & 4x6', side: 'Bersama', pic: 'Bersama', dueDate: addDays(today, 75), status: 'Proses', notes: 'Masing-masing 5 lembar', createdAt: now, updatedAt: now },
        { id: 'dc-6', title: 'Surat Keterangan Sehat / Suntik TT', side: 'Wanita', pic: 'Wanita', dueDate: addDays(today, 85), status: 'Belum Ada', notes: 'Dari puskesmas setelah suntik TT', createdAt: now, updatedAt: now },
      ],
      seserahan: [
        { id: 'sr-1', name: 'Seperangkat Alat Sholat (Mukena, Sajadah, Al-Qur\'an)', category: 'Perlengkapan Ibadah', price: 850000, status: 'Sudah Dibeli', purchaseUrl: '', notes: 'Warna putih gading / sage pastel', createdAt: now, updatedAt: now },
        { id: 'sr-2', name: 'Paket Skincare Harian', category: 'Kosmetik & Skincare', price: 1200000, status: 'Dipesan', purchaseUrl: '', notes: 'Cek tanggal kedaluwarsa saat tiba', createdAt: now, updatedAt: now },
        { id: 'sr-3', name: 'Tas & Heels Warna Nude', category: 'Sepatu & Tas', price: 1500000, status: 'Belum Dibeli', purchaseUrl: '', notes: 'Ukuran sepatu 38', createdAt: now, updatedAt: now },
        { id: 'sr-4', name: 'Parfum Eau de Parfum', category: 'Parfum & Perawatan', price: 950000, status: 'Belum Dibeli', purchaseUrl: '', notes: 'Aroma floral lembut', createdAt: now, updatedAt: now },
        { id: 'sr-5', name: 'Sewa & Hias Box Akrilik Seserahan (7 Box)', category: 'Kotak & Dekor Seserahan', price: 1100000, status: 'Siap Dihias', purchaseUrl: '', notes: 'Tema putih bunga pastel', createdAt: now, updatedAt: now },
      ],
    };
  }

  function loadDemoData() {
    try {
      const raw = localStorage.getItem(LS_DEMO_DATA);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* abaikan */ }
    const seeded = createDefaultDemoData();
    localStorage.setItem(LS_DEMO_DATA, JSON.stringify(seeded));
    return seeded;
  }

  function saveDemoData() {
    localStorage.setItem(LS_DEMO_DATA, JSON.stringify(state.data));
  }

  async function ensureDemoAuth() {
    try {
      const raw = localStorage.getItem(LS_DEMO_AUTH);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* abaikan */ }
    const auth = {
      pinHash: await hashPinDemo(DEFAULT_DEMO_PIN),
      token: 'demo-' + Math.random().toString(36).slice(2, 12),
    };
    localStorage.setItem(LS_DEMO_AUTH, JSON.stringify(auth));
    return auth;
  }

  // === ADAPTER API (GOOGLE APPS SCRIPT / DEMO) ===
  function setSyncIndicator(status) {
    const dot = $('#conn-dot');
    const lbl = $('#conn-label');
    if (!dot || !lbl) return;
    dot.className = 'conn-dot';
    if (status === 'syncing') {
      dot.classList.add('syncing');
      lbl.textContent = 'Menyinkronkan...';
    } else if (state.mode === 'live') {
      dot.classList.add('live');
      lbl.textContent = 'Google Sheets Live';
    } else {
      dot.classList.add('demo');
      lbl.textContent = 'Mode Demo Lokal';
    }
  }

  async function apiCall(payload) {
    // PENTING: gunakan Content-Type text/plain agar Apps Script tidak kena CORS preflight OPTIONS!
    const res = await fetch(state.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({}, payload, state.token ? { token: state.token } : {})),
      redirect: 'follow',
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error('Respons server bukan JSON yang valid. Pastikan URL deployment diakhiri /exec dan akses diset "Anyone".');
    }
    if (!json.ok) {
      const err = new Error(json.error || 'Terjadi kesalahan pada server.');
      err.code = json.code || '';
      throw err;
    }
    return json;
  }

  async function loadAllData(showToast = false) {
    state.syncing = true;
    setSyncIndicator('syncing');
    try {
      if (state.mode === 'demo') {
        state.data = loadDemoData();
        if (!Array.isArray(state.data.seserahan)) {
          state.data.seserahan = [];
        }
      } else {
        const res = await apiCall({ action: 'getAll' });
        state.data = Object.assign({
          settings: {}, budgetPlan: [], budgetTx: [], timeline: [],
          savings: [], guests: [], vendors: [], medical: [], documents: [], seserahan: [],
        }, res.data || {});
      }
      renderAll();
      if (showToast) toast('Data berhasil disinkronkan.', 'success');
    } catch (err) {
      if (err.code === 'UNAUTHORIZED') {
        toast('Sesi berakhir atau token berubah. Silakan login kembali.', 'error');
        logout();
        return;
      }
      toast(err.message, 'error');
    } finally {
      state.syncing = false;
      setSyncIndicator('idle');
    }
  }

  async function upsertItem(collection, record) {
    const now = new Date().toISOString();
    const isNew = !record.id;
    const prepared = Object.assign({}, record, {
      id: record.id || genId(collection.slice(0, 2)),
      updatedAt: now,
      createdAt: record.createdAt || now,
    });

    if (state.mode === 'demo') {
      const list = state.data[collection];
      const idx = list.findIndex((x) => x.id === prepared.id);
      if (idx >= 0) list[idx] = prepared;
      else list.push(prepared);
      saveDemoData();
      renderAll();
      return prepared;
    }

    setSyncIndicator('syncing');
    try {
      const res = await apiCall({ action: 'upsert', collection, record: prepared });
      const saved = res.record || prepared;
      const list = state.data[collection];
      const idx = list.findIndex((x) => x.id === saved.id);
      if (idx >= 0) list[idx] = saved;
      else list.push(saved);
      renderAll();
      return saved;
    } catch (err) {
      toast('Gagal menyimpan: ' + err.message, 'error');
      throw err;
    } finally {
      setSyncIndicator('idle');
    }
  }

  async function deleteItem(collection, id) {
    if (state.mode === 'demo') {
      state.data[collection] = state.data[collection].filter((x) => x.id !== id);
      saveDemoData();
      renderAll();
      return true;
    }

    setSyncIndicator('syncing');
    try {
      await apiCall({ action: 'delete', collection, id });
      state.data[collection] = state.data[collection].filter((x) => x.id !== id);
      renderAll();
      return true;
    } catch (err) {
      toast('Gagal menghapus: ' + err.message, 'error');
      throw err;
    } finally {
      setSyncIndicator('idle');
    }
  }

  async function saveSettingsData(updates) {
    if (state.mode === 'demo') {
      state.data.settings = Object.assign({}, state.data.settings, updates);
      saveDemoData();
      renderAll();
      return state.data.settings;
    }

    setSyncIndicator('syncing');
    try {
      const res = await apiCall({ action: 'saveSettings', settings: updates });
      state.data.settings = res.settings || Object.assign({}, state.data.settings, updates);
      renderAll();
      return state.data.settings;
    } catch (err) {
      toast('Gagal menyimpan pengaturan: ' + err.message, 'error');
      throw err;
    } finally {
      setSyncIndicator('idle');
    }
  }

  // === AUTENTIKASI & SESI ===
  function saveSession() {
    localStorage.setItem(LS_SESSION, JSON.stringify({
      mode: state.mode,
      apiUrl: state.apiUrl,
      token: state.token,
    }));
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(LS_SESSION);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function savePrefs() {
    localStorage.setItem(LS_PREFS, JSON.stringify({ lastApiUrl: state.apiUrl }));
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(LS_PREFS);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function showAuthScreen(errorMsg = '') {
    $('#auth-screen').classList.remove('hidden');
    $('#app-shell').classList.add('hidden');
    const errEl = $('#auth-error');
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.classList.remove('hidden');
    } else {
      errEl.classList.add('hidden');
    }
    setAuthMode(state.authMode);
  }

  function showAppShell() {
    $('#auth-screen').classList.add('hidden');
    $('#app-shell').classList.remove('hidden');
    setSyncIndicator('idle');
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    $('#tab-mode-live').classList.toggle('active', mode === 'live');
    $('#tab-mode-demo').classList.toggle('active', mode === 'demo');
    $('#api-url-group').classList.toggle('hidden', mode === 'demo');
    const hint = $('#auth-hint');
    if (mode === 'demo') {
      hint.innerHTML = '<strong>Mode Demo Lokal:</strong> Data disimpan di browser ini (<code>localStorage</code>). PIN default adalah <code>123456</code>. Cocok untuk langsung mencoba seluruh fitur sebelum menghubungkan Google Sheet.';
    } else {
      hint.innerHTML = '<strong>Google Sheets Live:</strong> Masukkan URL Web App Apps Script (berakhiran <code>/exec</code>) dan PIN bersama. Pasangan Anda juga bisa langsung masuk melalui <em>Link Berbagi Ber-Token</em> dari menu Akses.';
    }
  }

  function logout() {
    state.token = '';
    localStorage.removeItem(LS_SESSION);
    $('#auth-pin').value = '';
    showAuthScreen();
  }

  async function tryAutoLogin() {
    const params = new URLSearchParams(window.location.search);
    const linkApi = params.get('api');
    const linkToken = params.get('token');
    const prefs = loadPrefs();
    const saved = loadSession();

    if (prefs.lastApiUrl) {
      $('#auth-api-url').value = prefs.lastApiUrl;
    }

    // 1. Jika dibuka dari Link Berbagi Ber-Token
    if (linkToken) {
      const apiUrl = linkApi || (saved && saved.apiUrl) || prefs.lastApiUrl || '';
      if (apiUrl) {
        state.mode = 'live';
        state.apiUrl = apiUrl;
        state.token = linkToken;
        try {
          await apiCall({ action: 'auth', token: linkToken });
          saveSession();
          savePrefs();
          // Bersihkan token dari URL bar supaya lebih aman
          window.history.replaceState({}, document.title, window.location.pathname);
          showAppShell();
          await loadAllData(false);
          toast('Berhasil masuk melalui link berbagi!', 'success');
          return;
        } catch (err) {
          state.token = '';
          window.history.replaceState({}, document.title, window.location.pathname);
          state.authMode = 'live';
          $('#auth-api-url').value = apiUrl;
          showAuthScreen('Link berbagi tidak valid atau sudah diganti. Silakan masukkan PIN terbaru.');
          return;
        }
      }
    }

    // 2. Coba pulihkan sesi sebelumnya
    if (saved && saved.token) {
      state.mode = saved.mode || 'demo';
      state.apiUrl = saved.apiUrl || '';
      state.token = saved.token;
      if (state.mode === 'demo') {
        showAppShell();
        await loadAllData(false);
        return;
      }
      if (state.apiUrl) {
        try {
          await apiCall({ action: 'auth', token: state.token });
          showAppShell();
          await loadAllData(false);
          return;
        } catch (err) {
          localStorage.removeItem(LS_SESSION);
        }
      }
    }

    showAuthScreen();
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const btn = $('#auth-submit-btn');
    const errEl = $('#auth-error');
    const pin = $('#auth-pin').value.trim();
    errEl.classList.add('hidden');

    if (!pin) {
      errEl.textContent = 'Masukkan PIN terlebih dahulu.';
      errEl.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Memeriksa akses...';

    try {
      if (state.authMode === 'demo') {
        const auth = await ensureDemoAuth();
        const inputHash = await hashPinDemo(pin);
        if (inputHash !== auth.pinHash) {
          throw new Error('PIN salah. Untuk mode demo awal, gunakan PIN default: 123456');
        }
        state.mode = 'demo';
        state.apiUrl = '';
        state.token = auth.token;
        saveSession();
        showAppShell();
        await loadAllData(false);
        toast('Selamat datang di Mode Demo Lokal!', 'success');
      } else {
        const url = $('#auth-api-url').value.trim();
        if (!url || !/^https:\/\/script\.google\.com\//i.test(url)) {
          throw new Error('Masukkan URL Web App Google Apps Script yang valid (https://script.google.com/macros/s/.../exec).');
        }
        state.mode = 'live';
        state.apiUrl = url;
        state.token = '';
        const res = await apiCall({ action: 'auth', pin });
        state.token = res.token;
        saveSession();
        savePrefs();
        showAppShell();
        await loadAllData(false);
        toast('Terhubung ke Google Sheets!', 'success');
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
      const card = $('#auth-card');
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Buka Wedding Planner';
    }
  }

  // === PERHITUNGAN RINGKASAN ===
  function computeMetrics() {
    const plan = state.data.budgetPlan || [];
    const tx = state.data.budgetTx || [];
    const savings = state.data.savings || [];
    const guests = state.data.guests || [];
    const medical = state.data.medical || [];
    const docs = state.data.documents || [];
    const seserahan = state.data.seserahan || [];

    const txByPlan = {};
    let totalRealized = 0;
    tx.forEach((t) => {
      const amt = Number(t.amount) || 0;
      totalRealized += amt;
      if (t.planId) txByPlan[t.planId] = (txByPlan[t.planId] || 0) + amt;
    });

    const totalBudget = plan.reduce((s, p) => s + (Number(p.targetAmount) || 0), 0);
    const budgetPct = totalBudget > 0 ? Math.round((totalRealized / totalBudget) * 100) : 0;

    let savingsGroom = 0;
    let savingsBride = 0;
    savings.forEach((sv) => {
      const amt = Number(sv.amount) || 0;
      if (sv.owner === 'Wanita') savingsBride += amt;
      else savingsGroom += amt;
    });
    const totalSavings = savingsGroom + savingsBride;
    const settings = state.data.settings || {};
    const targetMode = settings.savingsTargetMode || 'budget';
    const manualTarget = Number(settings.savingsTargetManual) || 0;
    const savingsTarget = targetMode === 'budget' && totalBudget > 0 ? totalBudget : manualTarget;
    const savingsPct = savingsTarget > 0 ? Math.round((totalSavings / savingsTarget) * 100) : 0;
    const groomSharePct = totalSavings > 0 ? (savingsGroom / totalSavings) * 100 : 0;
    const brideSharePct = totalSavings > 0 ? (savingsBride / totalSavings) * 100 : 0;

    const groomGuests = guests.filter((g) => g.side === 'Pria');
    const brideGuests = guests.filter((g) => g.side === 'Wanita');
    const groomPax = groomGuests.reduce((s, g) => s + (Number(g.pax) || 1), 0);
    const bridePax = brideGuests.reduce((s, g) => s + (Number(g.pax) || 1), 0);
    const totalPax = groomPax + bridePax;

    const medDone = medical.filter((m) => m.status === 'Selesai').length;
    const docDone = docs.filter((d) => d.status === 'Siap' || d.status === 'Diserahkan').length;
    const isSesBought = (x) => x.status === 'Sudah Dibeli' || x.status === 'Siap Dihias';
    const sesDone = seserahan.filter(isSesBought).length;
    const sesTotalPrice = seserahan.reduce((s, x) => s + (Number(x.price) || 0), 0);
    const sesBoughtPrice = seserahan.filter(isSesBought).reduce((s, x) => s + (Number(x.price) || 0), 0);

    const weddingDate = settings.weddingDate || '';
    const daysLeft = weddingDate ? diffDays(todayISO(), weddingDate) : null;

    return {
      txByPlan,
      totalBudget,
      totalRealized,
      budgetRemaining: totalBudget - totalRealized,
      budgetPct,
      savingsGroom,
      savingsBride,
      totalSavings,
      savingsTarget,
      savingsTargetMode: targetMode,
      savingsRemaining: Math.max(0, savingsTarget - totalSavings),
      savingsPct,
      groomSharePct,
      brideSharePct,
      groomGuests,
      brideGuests,
      groomPax,
      bridePax,
      totalPax,
      medDone,
      medTotal: medical.length,
      docDone,
      docTotal: docs.length,
      sesDone,
      sesTotal: seserahan.length,
      sesTotalPrice,
      sesBoughtPrice,
      sesRemainPrice: Math.max(0, sesTotalPrice - sesBoughtPrice),
      daysLeft,
      weddingDate,
    };
  }

  // === RENDER UTAMA & NAVIGASI ===
  function switchView(view) {
    if (!VIEW_META[view]) return;
    state.currentView = view;
    $$('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
    $('#page-title').textContent = VIEW_META[view].title;
    $('#page-desc').textContent = VIEW_META[view].desc;
    // Tutup drawer mobile
    $('#sidebar').classList.remove('open');
    $('#sidebar-overlay').classList.remove('open');
    renderCurrentView();
  }

  function renderAll() {
    const m = computeMetrics();
    $('#sidebar-couple').textContent = getCoupleLabel();
    $('#sidebar-date').textContent = m.weddingDate ? formatDateID(m.weddingDate) : 'Atur tanggal di Akses';

    if (m.daysLeft === null) {
      $('#topbar-countdown').textContent = '❤ Atur Tanggal Hari-H';
    } else if (m.daysLeft > 0) {
      $('#topbar-countdown').textContent = `❤ H-${m.daysLeft} menuju hari bahagia`;
    } else if (m.daysLeft === 0) {
      $('#topbar-countdown').textContent = '🎉 Selamat Hari Bahagia!';
    } else {
      $('#topbar-countdown').textContent = `❤ ${Math.abs(m.daysLeft)} hari sejak Hari-H`;
    }

    $('#nav-badge-budget').textContent = `${m.budgetPct}%`;
    $('#nav-badge-savings').textContent = `${m.savingsPct}%`;
    $('#nav-badge-guests').textContent = `${m.totalPax}`;
    $('#nav-badge-vendors').textContent = `${state.data.vendors.length}`;
    $('#nav-badge-medical').textContent = `${m.medDone}/${m.medTotal}`;
    $('#nav-badge-documents').textContent = `${m.docDone}/${m.docTotal}`;
    $('#nav-badge-seserahan').textContent = `${m.sesDone}/${m.sesTotal}`;

    renderCurrentView();
  }

  function renderCurrentView() {
    const container = $('#view-container');
    switch (state.currentView) {
      case 'dashboard': renderDashboard(container); break;
      case 'budget': renderBudget(container); break;
      case 'timeline': renderTimeline(container); break;
      case 'savings': renderSavings(container); break;
      case 'guests': renderGuests(container); break;
      case 'vendors': renderVendors(container); break;
      case 'medical': renderMedical(container); break;
      case 'documents': renderDocuments(container); break;
      case 'seserahan': renderSeserahan(container); break;
    }
  }

  // ==================== 1. DASHBOARD ====================
  function renderDashboard(el) {
    const m = computeMetrics();
    const groomName = getGroomName();
    const brideName = getBrideName();

    const upcoming = state.data.timeline
      .filter((t) => t.status !== 'Selesai')
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))
      .slice(0, 5);

    const recentTx = [...state.data.budgetTx]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .slice(0, 4);

    const planNameMap = {};
    state.data.budgetPlan.forEach((p) => { planNameMap[p.id] = p.name; });

    const checkPct = (m.medTotal + m.docTotal) > 0
      ? Math.round(((m.medDone + m.docDone) / (m.medTotal + m.docTotal)) * 100)
      : 0;

    el.innerHTML = `
      <div class="hero-banner">
        <div>
          <div class="hero-eyebrow">&#10047; Wedding Planner Bersama</div>
          <h2 class="hero-names">${esc(getCoupleLabel())}</h2>
          <p class="hero-date">${esc(formatLongDateID(m.weddingDate))}</p>
        </div>
        <div class="countdown-box">
          <div class="countdown-num">${m.daysLeft === null ? '—' : m.daysLeft > 0 ? m.daysLeft : m.daysLeft === 0 ? '0' : '+' + Math.abs(m.daysLeft)}</div>
          <div class="countdown-label">${m.daysLeft === null ? 'Atur Tanggal' : m.daysLeft > 0 ? 'Hari Menuju Akad' : m.daysLeft === 0 ? 'Hari Ini!' : 'Hari Bersama'}</div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card rose">
          <div class="kpi-top">
            <span class="kpi-label">Anggaran Terpenuhi</span>
            <span class="kpi-icon">&#128176;</span>
          </div>
          <div class="kpi-value font-mono">${formatShortRupiah(m.totalRealized)}</div>
          <div class="kpi-foot">${m.budgetPct}% dari rencana ${formatShortRupiah(m.totalBudget)}</div>
          <div class="progress-track sm" style="margin-top:10px;">
            <div class="progress-fill rose" style="width:${Math.min(100, m.budgetPct)}%"></div>
          </div>
        </div>

        <div class="kpi-card sage">
          <div class="kpi-top">
            <span class="kpi-label">Tabungan Terkumpul</span>
            <span class="kpi-icon">&#127974;</span>
          </div>
          <div class="kpi-value font-mono">${formatShortRupiah(m.totalSavings)}</div>
          <div class="kpi-foot">${m.savingsPct}% dari target ${formatShortRupiah(m.savingsTarget)}</div>
          <div class="progress-track sm" style="margin-top:10px;">
            <div class="progress-fill sky" style="width:${m.savingsTarget > 0 ? Math.min(100, (m.savingsGroom / m.savingsTarget) * 100) : 0}%"></div>
            <div class="progress-fill rose" style="width:${m.savingsTarget > 0 ? Math.min(100, (m.savingsBride / m.savingsTarget) * 100) : 0}%"></div>
          </div>
        </div>

        <div class="kpi-card sky">
          <div class="kpi-top">
            <span class="kpi-label">Total Tamu Undangan</span>
            <span class="kpi-icon">&#128101;</span>
          </div>
          <div class="kpi-value">${m.totalPax} <span class="small muted" style="font-weight:500;">pax</span></div>
          <div class="kpi-foot">${esc(groomName)}: ${m.groomPax} pax · ${esc(brideName)}: ${m.bridePax} pax</div>
        </div>

        <div class="kpi-card lavender">
          <div class="kpi-top">
            <span class="kpi-label">Progres Checklist</span>
            <span class="kpi-icon">&#9989;</span>
          </div>
          <div class="kpi-value">${checkPct}%</div>
          <div class="kpi-foot">Medis ${m.medDone}/${m.medTotal} · Berkas ${m.docDone}/${m.docTotal}</div>
          <div class="progress-track sm" style="margin-top:10px;">
            <div class="progress-fill lavender" style="width:${checkPct}%"></div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">&#128197; Agenda Terdekat</h3>
              <p class="card-subtitle">Kegiatan yang sedang berjalan atau akan dimulai</p>
            </div>
            <button class="btn btn-soft btn-sm" data-goto="timeline">Lihat Timeline</button>
          </div>
          ${upcoming.length ? `
            <div class="mini-list">
              ${upcoming.map((t) => `
                <div class="mini-item">
                  <div style="min-width:0;">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(t.title)}</div>
                    <div class="small muted">${formatDateID(t.startDate)} – ${formatDateID(t.endDate)} · PIC: ${esc(t.pic || 'Bersama')}</div>
                  </div>
                  <span class="badge ${statusBadgeClass(t.status)}">${esc(t.status)}</span>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state"><div class="emoji">&#127881;</div>Semua kegiatan selesai!</div>'}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">&#128184; Transaksi Terbaru</h3>
              <p class="card-subtitle">Pembayaran terakhir yang memenuhi pos anggaran</p>
            </div>
            <button class="btn btn-soft btn-sm" data-goto="budget">Kelola</button>
          </div>
          ${recentTx.length ? `
            <div class="mini-list">
              ${recentTx.map((t) => `
                <div class="mini-item">
                  <div style="min-width:0;">
                    <div style="font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(t.description || planNameMap[t.planId] || 'Transaksi')}</div>
                    <div class="small muted">${formatDateID(t.date)} · ${esc(planNameMap[t.planId] || 'Umum')} · ${esc(t.payer || 'Bersama')}</div>
                  </div>
                  <div class="font-mono" style="font-weight:700; color:var(--pastel-rose-deep); white-space:nowrap;">${formatRupiah(t.amount)}</div>
                </div>
              `).join('')}
            </div>
          ` : '<div class="empty-state"><div class="emoji">&#128179;</div>Belum ada transaksi tercatat.</div>'}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">&#128149; Rasio Tabungan ${esc(groomName)} &amp; ${esc(brideName)}</h3>
            <p class="card-subtitle">Perbandingan kontribusi dari total tabungan terkumpul</p>
          </div>
          <button class="btn btn-soft btn-sm" data-goto="savings">Input Setoran</button>
        </div>
        <div class="progress-track lg">
          <div class="progress-fill sky" style="width:${m.groomSharePct.toFixed(1)}%; border-radius:${m.brideSharePct > 0 ? '999px 0 0 999px' : '999px'}"></div>
          <div class="progress-fill rose" style="width:${m.brideSharePct.toFixed(1)}%; border-radius:${m.groomSharePct > 0 ? '0 999px 999px 0' : '999px'}"></div>
        </div>
        <div class="split-bar-legend">
          <div class="split-stat">
            <span class="dot-swatch sky"></span>
            <div>
              <div class="small muted">${esc(groomName)} (Pria)</div>
              <div class="font-mono" style="font-weight:700;">${formatRupiah(m.savingsGroom)} <span class="badge badge-sky">${m.groomSharePct.toFixed(1)}%</span></div>
            </div>
          </div>
          <div class="split-stat">
            <span class="dot-swatch rose"></span>
            <div>
              <div class="small muted">${esc(brideName)} (Wanita)</div>
              <div class="font-mono" style="font-weight:700;">${formatRupiah(m.savingsBride)} <span class="badge badge-rose">${m.brideSharePct.toFixed(1)}%</span></div>
            </div>
          </div>
          <div class="split-stat">
            <span class="dot-swatch muted"></span>
            <div>
              <div class="small muted">Sisa Menuju Target</div>
              <div class="font-mono" style="font-weight:700;">${formatRupiah(m.savingsRemaining)}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    $$('[data-goto]', el).forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.goto));
    });
  }

  // ==================== 2. ANGGARAN ====================
  function renderBudget(el) {
    const m = computeMetrics();
    const categories = getSettingsList('budgetCategories', ['Venue & Catering', 'Dekorasi', 'MUA & Busana', 'Dokumentasi', 'Lain-lain']);
    const planMap = {};
    state.data.budgetPlan.forEach((p) => { planMap[p.id] = p; });

    const filteredPlan = state.data.budgetPlan.filter((p) => {
      const q = state.ui.budgetSearch.toLowerCase();
      const matchQ = !q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q) || (p.notes || '').toLowerCase().includes(q);
      const matchCat = !state.ui.budgetCatFilter || p.category === state.ui.budgetCatFilter;
      return matchQ && matchCat;
    });

    const filteredTx = [...state.data.budgetTx]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .filter((t) => {
        const q = state.ui.txSearch.toLowerCase();
        const pName = (planMap[t.planId] && planMap[t.planId].name) || '';
        const matchQ = !q || (t.description || '').toLowerCase().includes(q) || pName.toLowerCase().includes(q);
        const matchPlan = !state.ui.txPlanFilter || t.planId === state.ui.txPlanFilter;
        const matchPayer = !state.ui.txPayerFilter || t.payer === state.ui.txPayerFilter;
        return matchQ && matchPlan && matchPayer;
      });

    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card lavender">
          <div class="kpi-top"><span class="kpi-label">Total Rencana</span><span class="kpi-icon">&#128221;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.totalBudget)}</div>
          <div class="kpi-foot">${state.data.budgetPlan.length} komponen anggaran</div>
        </div>
        <div class="kpi-card rose">
          <div class="kpi-top"><span class="kpi-label">Sudah Terpenuhi</span><span class="kpi-icon">&#128179;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.totalRealized)}</div>
          <div class="kpi-foot">${state.data.budgetTx.length} transaksi tercatat</div>
        </div>
        <div class="kpi-card ${m.budgetRemaining >= 0 ? 'sage' : 'peach'}">
          <div class="kpi-top"><span class="kpi-label">${m.budgetRemaining >= 0 ? 'Sisa Kebutuhan' : 'Overbudget'}</span><span class="kpi-icon">${m.budgetRemaining >= 0 ? '&#128204;' : '&#9888;'}</span></div>
          <div class="kpi-value font-mono">${formatRupiah(Math.abs(m.budgetRemaining))}</div>
          <div class="kpi-foot">${m.budgetRemaining >= 0 ? 'Belum terbayar dari rencana' : 'Melebihi total rencana'}</div>
        </div>
        <div class="kpi-card sky">
          <div class="kpi-top"><span class="kpi-label">Persentase Pemenuhan</span><span class="kpi-icon">&#128200;</span></div>
          <div class="kpi-value">${m.budgetPct}%</div>
          <div class="progress-track sm" style="margin-top:10px;">
            <div class="progress-fill ${m.budgetPct > 100 ? 'danger' : 'sage'}" style="width:${Math.min(100, m.budgetPct)}%"></div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="subtabs" style="margin-bottom:0;">
            <button class="subtab ${state.ui.budgetTab === 'plan' ? 'active' : ''}" data-btab="plan">Rencana Anggaran (${state.data.budgetPlan.length})</button>
            <button class="subtab ${state.ui.budgetTab === 'tx' ? 'active' : ''}" data-btab="tx">Riwayat Transaksi (${state.data.budgetTx.length})</button>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-soft btn-sm" id="btn-export-budget">&#128229; Export CSV</button>
            <button class="btn btn-soft btn-sm" id="btn-add-plan">+ Komponen Anggaran</button>
            <button class="btn btn-primary btn-sm" id="btn-add-tx">+ Input Transaksi</button>
          </div>
        </div>

        ${state.ui.budgetTab === 'plan' ? `
          <div class="toolbar">
            <div class="toolbar-group">
              <input class="input search-input" id="budget-search" placeholder="Cari komponen..." value="${esc(state.ui.budgetSearch)}" />
              <select class="select" id="budget-cat-filter">
                <option value="">Semua Kategori</option>
                ${categories.map((c) => `<option value="${esc(c)}" ${state.ui.budgetCatFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
          </div>
          ${filteredPlan.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Komponen</th>
                    <th>Kategori</th>
                    <th class="text-right">Target</th>
                    <th class="text-right">Terpenuhi</th>
                    <th class="text-right">Sisa</th>
                    <th style="min-width:140px;">Progres</th>
                    <th>Status</th>
                    <th class="text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredPlan.map((p) => {
                    const target = Number(p.targetAmount) || 0;
                    const paid = m.txByPlan[p.id] || 0;
                    const rem = target - paid;
                    const pct = target > 0 ? Math.round((paid / target) * 100) : 0;
                    let statusLabel = 'Belum Terpenuhi';
                    let badgeCls = 'badge-muted';
                    let fillCls = 'rose';
                    if (paid > target && target > 0) { statusLabel = 'Overbudget'; badgeCls = 'badge-danger'; fillCls = 'danger'; }
                    else if (paid >= target && target > 0) { statusLabel = 'Lunas'; badgeCls = 'badge-sage'; fillCls = 'sage'; }
                    else if (paid > 0) { statusLabel = 'Sebagian'; badgeCls = 'badge-butter'; fillCls = 'peach'; }
                    return `
                      <tr>
                        <td>
                          <div style="font-weight:600;">${esc(p.name)}</div>
                          ${p.notes ? `<div class="small muted">${esc(p.notes)}</div>` : ''}
                        </td>
                        <td><span class="badge badge-lavender">${esc(p.category || 'Umum')}</span></td>
                        <td class="text-right font-mono">${formatRupiah(target)}</td>
                        <td class="text-right font-mono" style="font-weight:600; color:var(--pastel-sage-deep);">${formatRupiah(paid)}</td>
                        <td class="text-right font-mono ${rem < 0 ? '' : 'muted'}" style="${rem < 0 ? 'color:var(--danger-text); font-weight:600;' : ''}">${formatRupiah(rem)}</td>
                        <td>
                          <div style="display:flex; align-items:center; gap:7px;">
                            <div class="progress-track sm" style="flex:1;">
                              <div class="progress-fill ${fillCls}" style="width:${Math.min(100, pct)}%"></div>
                            </div>
                            <span class="small font-mono" style="min-width:34px; text-align:right;">${pct}%</span>
                          </div>
                        </td>
                        <td><span class="badge ${badgeCls}">${statusLabel}</span></td>
                        <td class="text-right" style="white-space:nowrap;">
                          <button class="btn btn-soft btn-sm" data-pay-plan="${esc(p.id)}" title="Input transaksi untuk komponen ini">+ Bayar</button>
                          <button class="btn-icon" data-edit-plan="${esc(p.id)}" title="Edit">&#9998;</button>
                          <button class="btn-icon del" data-del-plan="${esc(p.id)}" title="Hapus">&#128465;</button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          ` : '<div class="empty-state"><div class="emoji">&#128221;</div>Belum ada komponen anggaran yang cocok.</div>'}
        ` : `
          <div class="toolbar">
            <div class="toolbar-group">
              <input class="input search-input" id="tx-search" placeholder="Cari transaksi..." value="${esc(state.ui.txSearch)}" />
              <select class="select" id="tx-plan-filter">
                <option value="">Semua Komponen</option>
                ${state.data.budgetPlan.map((p) => `<option value="${esc(p.id)}" ${state.ui.txPlanFilter === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
              </select>
              <select class="select" id="tx-payer-filter">
                <option value="">Semua Pembayar</option>
                <option value="Pria" ${state.ui.txPayerFilter === 'Pria' ? 'selected' : ''}>${esc(getGroomName())} (Pria)</option>
                <option value="Wanita" ${state.ui.txPayerFilter === 'Wanita' ? 'selected' : ''}>${esc(getBrideName())} (Wanita)</option>
                <option value="Bersama" ${state.ui.txPayerFilter === 'Bersama' ? 'selected' : ''}>Bersama</option>
              </select>
            </div>
          </div>
          ${filteredTx.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Tanggal</th>
                    <th>Komponen Anggaran</th>
                    <th>Keterangan</th>
                    <th>Pembayar</th>
                    <th class="text-right">Nominal</th>
                    <th class="text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredTx.map((t) => `
                    <tr>
                      <td style="white-space:nowrap;">${formatDateID(t.date)}</td>
                      <td><span class="badge badge-lavender">${esc((planMap[t.planId] && planMap[t.planId].name) || '—')}</span></td>
                      <td>${esc(t.description || '—')}</td>
                      <td><span class="badge ${t.payer === 'Pria' ? 'badge-sky' : t.payer === 'Wanita' ? 'badge-rose' : 'badge-sage'}">${esc(t.payer || 'Bersama')}</span></td>
                      <td class="text-right font-mono" style="font-weight:700;">${formatRupiah(t.amount)}</td>
                      <td class="text-right" style="white-space:nowrap;">
                        <button class="btn-icon" data-edit-tx="${esc(t.id)}" title="Edit">&#9998;</button>
                        <button class="btn-icon del" data-del-tx="${esc(t.id)}" title="Hapus">&#128465;</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : '<div class="empty-state"><div class="emoji">&#128179;</div>Belum ada transaksi. Klik <strong>+ Input Transaksi</strong> untuk memenuhi komponen anggaran.</div>'}
        `}
      </div>
    `;

    $$('[data-btab]', el).forEach((b) => b.addEventListener('click', () => {
      state.ui.budgetTab = b.dataset.btab;
      renderBudget(el);
    }));
    $('#btn-add-plan', el).addEventListener('click', () => openBudgetPlanModal());
    $('#btn-add-tx', el).addEventListener('click', () => openBudgetTxModal());
    $('#btn-export-budget', el).addEventListener('click', () => {
      if (state.ui.budgetTab === 'plan') {
        csvDownload('anggaran-rencana.csv', ['Kategori', 'Komponen', 'Target', 'Terpenuhi', 'Sisa', 'Catatan'],
          state.data.budgetPlan.map((p) => {
            const paid = m.txByPlan[p.id] || 0;
            return [p.category, p.name, p.targetAmount, paid, (Number(p.targetAmount) || 0) - paid, p.notes];
          }));
      } else {
        csvDownload('anggaran-transaksi.csv', ['Tanggal', 'Komponen', 'Keterangan', 'Pembayar', 'Nominal'],
          state.data.budgetTx.map((t) => [t.date, (planMap[t.planId] && planMap[t.planId].name) || '', t.description, t.payer, t.amount]));
      }
    });

    if (state.ui.budgetTab === 'plan') {
      $('#budget-search', el).addEventListener('input', (e) => { state.ui.budgetSearch = e.target.value; rerenderKeepFocus(renderBudget, el, 'budget-search'); });
      $('#budget-cat-filter', el).addEventListener('change', (e) => { state.ui.budgetCatFilter = e.target.value; renderBudget(el); });
      $$('[data-pay-plan]', el).forEach((b) => b.addEventListener('click', () => openBudgetTxModal(null, b.dataset.payPlan)));
      $$('[data-edit-plan]', el).forEach((b) => b.addEventListener('click', () => {
        const item = state.data.budgetPlan.find((x) => x.id === b.dataset.editPlan);
        if (item) openBudgetPlanModal(item);
      }));
      $$('[data-del-plan]', el).forEach((b) => b.addEventListener('click', async () => {
        const item = state.data.budgetPlan.find((x) => x.id === b.dataset.delPlan);
        if (!item) return;
        const linked = state.data.budgetTx.filter((t) => t.planId === item.id).length;
        const msg = linked ? `Hapus "${item.name}"? (${linked} transaksi terkait akan kehilangan tautan komponen.)` : `Hapus komponen anggaran "${item.name}"?`;
        if (confirm(msg)) {
          await deleteItem('budgetPlan', item.id);
          toast('Komponen anggaran dihapus.', 'success');
        }
      }));
    } else {
      $('#tx-search', el).addEventListener('input', (e) => { state.ui.txSearch = e.target.value; rerenderKeepFocus(renderBudget, el, 'tx-search'); });
      $('#tx-plan-filter', el).addEventListener('change', (e) => { state.ui.txPlanFilter = e.target.value; renderBudget(el); });
      $('#tx-payer-filter', el).addEventListener('change', (e) => { state.ui.txPayerFilter = e.target.value; renderBudget(el); });
      $$('[data-edit-tx]', el).forEach((b) => b.addEventListener('click', () => {
        const item = state.data.budgetTx.find((x) => x.id === b.dataset.editTx);
        if (item) openBudgetTxModal(item);
      }));
      $$('[data-del-tx]', el).forEach((b) => b.addEventListener('click', async () => {
        if (confirm('Hapus transaksi ini?')) {
          await deleteItem('budgetTx', b.dataset.delTx);
          toast('Transaksi dihapus.', 'success');
        }
      }));
    }
  }

  function openBudgetPlanModal(item = null) {
    const categories = getSettingsList('budgetCategories', ['Venue & Catering', 'Dekorasi', 'MUA & Busana', 'Dokumentasi', 'Lain-lain']);
    openModal({
      title: item ? 'Edit Komponen Anggaran' : 'Tambah Komponen Anggaran',
      body: `
        <form id="m-plan-form">
          <div class="form-group">
            <label class="form-label">Kategori</label>
            <select class="select" name="category">
              ${categories.map((c) => `<option value="${esc(c)}" ${item && item.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Nama Komponen *</label>
            <input class="input" name="name" required placeholder="Contoh: Sewa Gedung & Catering" value="${esc(item ? item.name : '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Target Anggaran (Rp) *</label>
            <input class="input font-mono" name="targetAmount" type="number" min="0" step="1" required value="${esc(item ? item.targetAmount : '')}" placeholder="15000000" />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <textarea class="textarea" name="notes" placeholder="Detail paket, estimasi pax, dll">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan',
      onSubmit: async () => {
        const form = $('#m-plan-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('budgetPlan', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          category: fd.get('category'),
          name: fd.get('name').trim(),
          targetAmount: Number(fd.get('targetAmount')) || 0,
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Komponen anggaran diperbarui.' : 'Komponen anggaran ditambahkan.', 'success');
      },
    });
  }

  function openBudgetTxModal(item = null, presetPlanId = '') {
    if (!state.data.budgetPlan.length) {
      toast('Tambahkan komponen anggaran terlebih dahulu.', 'error');
      openBudgetPlanModal();
      return;
    }
    const activePlan = item ? item.planId : (presetPlanId || state.data.budgetPlan[0].id);
    openModal({
      title: item ? 'Edit Transaksi Anggaran' : 'Input Transaksi Anggaran',
      body: `
        <form id="m-tx-form">
          <div class="form-group">
            <label class="form-label">Komponen Anggaran *</label>
            <select class="select" name="planId" required>
              ${state.data.budgetPlan.map((p) => `<option value="${esc(p.id)}" ${p.id === activePlan ? 'selected' : ''}>${esc(p.name)} (${esc(p.category)})</option>`).join('')}
            </select>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Tanggal *</label>
              <input class="input" type="date" name="date" required value="${esc(item ? item.date : todayISO())}" />
            </div>
            <div class="form-group">
              <label class="form-label">Nominal (Rp) *</label>
              <input class="input font-mono" type="number" name="amount" min="1" step="1" required value="${esc(item ? item.amount : '')}" placeholder="5000000" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Pembayar</label>
            <select class="select" name="payer">
              <option value="Bersama" ${item && item.payer === 'Bersama' ? 'selected' : ''}>Bersama (Tabungan Nikah)</option>
              <option value="Pria" ${item && item.payer === 'Pria' ? 'selected' : ''}>${esc(getGroomName())} (Pria)</option>
              <option value="Wanita" ${item && item.payer === 'Wanita' ? 'selected' : ''}>${esc(getBrideName())} (Wanita)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Keterangan</label>
            <input class="input" name="description" placeholder="Contoh: DP 30% atau Pelunasan" value="${esc(item ? item.description : '')}" />
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Simpan Transaksi',
      onSubmit: async () => {
        const form = $('#m-tx-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('budgetTx', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          planId: fd.get('planId'),
          date: fd.get('date'),
          amount: Number(fd.get('amount')) || 0,
          payer: fd.get('payer'),
          description: fd.get('description').trim(),
        });
        toast(item ? 'Transaksi diperbarui.' : 'Transaksi dicatat & anggaran otomatis terupdate!', 'success');
      },
    });
  }

  // ==================== 3. TIMELINE ====================
  function computeTimelineProgress(task) {
    if (!task) return 0;
    if (task.status === 'Selesai') return 100;
    const s = task.startDate;
    const e = (task.endDate && task.endDate >= s) ? task.endDate : s;
    if (!s) return 0;
    const today = todayISO();
    if (today < s) return 0;
    if (today >= e) return 100;
    const total = Math.max(1, diffDays(s, e));
    const elapsed = Math.max(0, diffDays(s, today));
    return Math.max(0, Math.min(100, Math.round((elapsed / total) * 100)));
  }

  function renderTimeline(el) {
    const items = [...state.data.timeline]
      .filter((t) => !state.ui.ganttStatusFilter || t.status === state.ui.ganttStatusFilter)
      .sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));

    const today = todayISO();
    const weddingDate = state.data.settings.weddingDate || addDays(today, 180);

    // Tentukan rentang kalender Gantt secara otomatis
    let minDate = addDays(today, -30);
    let maxDate = addDays(weddingDate, 14);
    items.forEach((t) => {
      if (t.startDate && t.startDate < minDate) minDate = addDays(t.startDate, -10);
      if (t.endDate && t.endDate > maxDate) maxDate = addDays(t.endDate, 14);
    });

    const scale = state.ui.ganttScale; // 'week' | 'month'
    const pxPerDay = scale === 'week' ? 22 : 7.5;

    // Bangun kolom header
    const cols = [];
    const startObj = parseDate(minDate);
    const endObj = parseDate(maxDate);
    if (scale === 'week') {
      const cursor = new Date(startObj);
      const dayOfWeek = cursor.getDay();
      cursor.setDate(cursor.getDate() - ((dayOfWeek + 6) % 7)); // Senin
      const startISO = toISO(cursor);
      minDate = startISO;
      while (cursor <= endObj) {
        const wStart = new Date(cursor);
        const wEnd = new Date(cursor);
        wEnd.setDate(wEnd.getDate() + 6);
        cols.push({
          label: `${wStart.getDate()} ${wStart.toLocaleDateString('id-ID', { month: 'short' })}`,
          sub: `s/d ${wEnd.getDate()}`,
          days: 7,
          width: 7 * pxPerDay,
        });
        cursor.setDate(cursor.getDate() + 7);
      }
    } else {
      const cursor = new Date(startObj.getFullYear(), startObj.getMonth(), 1);
      minDate = toISO(cursor);
      while (cursor <= endObj) {
        const y = cursor.getFullYear();
        const mo = cursor.getMonth();
        const daysInMonth = new Date(y, mo + 1, 0).getDate();
        cols.push({
          label: cursor.toLocaleDateString('id-ID', { month: 'short' }),
          sub: String(y),
          days: daysInMonth,
          width: daysInMonth * pxPerDay,
        });
        cursor.setMonth(mo + 1);
      }
    }

    const totalWidth = cols.reduce((s, c) => s + c.width, 0);
    const todayX = Math.max(0, diffDays(minDate, today) * pxPerDay);
    const weddingX = Math.max(0, diffDays(minDate, weddingDate) * pxPerDay);

    const barPalette = {
      'Venue': { bg: '#f7dce5', color: '#7a2c48' },
      'Vendor': { bg: '#ebe3fa', color: '#4c328f' },
      'Kesehatan': { bg: '#d9f2f0', color: '#216964' },
      'Administrasi': { bg: '#fcf0d1', color: '#7a5d10' },
      'Persiapan': { bg: '#deecfc', color: '#244e85' },
      'Tamu': { bg: '#fcead9', color: '#8a4c1b' },
      'Hari-H': { bg: '#dff1e7', color: '#225e3e' },
    };

    const doneCount = state.data.timeline.filter((t) => t.status === 'Selesai').length;

    el.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <div class="subtabs" style="margin-bottom:0;">
            <button class="subtab ${scale === 'month' ? 'active' : ''}" data-scale="month">Bulanan</button>
            <button class="subtab ${scale === 'week' ? 'active' : ''}" data-scale="week">Mingguan</button>
          </div>
          <select class="select" id="gantt-status-filter">
            <option value="">Semua Status</option>
            ${['Belum Mulai', 'Berjalan', 'Selesai', 'Tertunda'].map((s) => `<option value="${s}" ${state.ui.ganttStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
          <span class="badge badge-sage">${doneCount}/${state.data.timeline.length} selesai</span>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-soft btn-sm" id="btn-jump-today">Hari Ini</button>
          <button class="btn btn-soft btn-sm" id="btn-jump-wedding">Hari-H</button>
          <button class="btn btn-primary btn-sm" id="btn-add-task">+ Kegiatan</button>
        </div>
      </div>

      <div class="gantt-shell">
        ${items.length ? `
          <div class="gantt-scroller" id="gantt-scroller">
            <div class="gantt-labels">
              <div class="gantt-label-header">Kegiatan &amp; PIC</div>
              ${items.map((t) => `
                <div class="gantt-label-row">
                  <div class="gantt-label-info">
                    <div class="gantt-label-title" title="${esc(t.title)}">${esc(t.title)}</div>
                    <div class="gantt-label-meta">${formatDateID(t.startDate)} – ${formatDateID(t.endDate)}</div>
                  </div>
                  <button class="btn-icon" data-edit-task="${esc(t.id)}" title="Edit tanggal & detail">&#9998;</button>
                </div>
              `).join('')}
            </div>

            <div class="gantt-grid-wrap" style="width:${totalWidth}px;">
              <div class="gantt-header">
                ${cols.map((c) => `<div class="gantt-col-head" style="width:${c.width}px;"><span>${esc(c.label)}</span><small>${esc(c.sub)}</small></div>`).join('')}
              </div>

              <div class="gantt-body" id="gantt-body">
                <div class="gantt-marker today" style="left:${todayX}px;">
                  <span class="gantt-marker-tag">Hari Ini</span>
                </div>
                <div class="gantt-marker wedding" style="left:${weddingX}px;">
                  <span class="gantt-marker-tag">Hari-H</span>
                </div>

                ${items.map((t) => {
                  const s = t.startDate || today;
                  const e = (t.endDate && t.endDate >= s) ? t.endDate : s;
                  const left = diffDays(minDate, s) * pxPerDay;
                  const durDays = Math.max(1, diffDays(s, e) + 1);
                  const width = Math.max(22, durDays * pxPerDay);
                  const pal = barPalette[t.category] || { bg: '#f1eaf7', color: '#4c3e59' };
                  const prog = computeTimelineProgress(t);
                  return `
                    <div class="gantt-row" style="background-size:${scale === 'week' ? 7 * pxPerDay : 30 * pxPerDay}px 100%;">
                      <div class="gantt-bar"
                           data-task-id="${esc(t.id)}"
                           data-start="${esc(s)}"
                           data-end="${esc(e)}"
                           style="left:${left}px; width:${width}px; background:${pal.bg}; color:${pal.color};"
                           title="${esc(t.title)} (${formatDateID(s)} s/d ${formatDateID(e)}) — Geser untuk ubah tanggal">
                        <div class="gantt-bar-progress" style="width:${prog}%;"></div>
                        <div class="gantt-handle left" data-mode="resize-left"></div>
                        <span class="gantt-bar-text">${esc(t.title)} (${prog}%)</span>
                        <div class="gantt-handle right" data-mode="resize-right"></div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        ` : '<div class="empty-state"><div class="emoji">&#128197;</div>Belum ada kegiatan timeline. Tambahkan kegiatan pertama Anda!</div>'}

        <div class="gantt-legend">
          <span><strong>Tip:</strong> Progres (%) dihitung otomatis dari posisi <strong>Hari Ini</strong> terhadap rentang tanggal mulai–selesai (atau 100% jika status <em>Selesai</em>). Geser bar atau tarik ujungnya untuk ubah jadwal, atau klik ikon pensil untuk edit presisi.</span>
        </div>
      </div>
    `;

    $$('[data-scale]', el).forEach((b) => b.addEventListener('click', () => {
      state.ui.ganttScale = b.dataset.scale;
      renderTimeline(el);
    }));
    $('#gantt-status-filter', el).addEventListener('change', (e) => {
      state.ui.ganttStatusFilter = e.target.value;
      renderTimeline(el);
    });
    $('#btn-add-task', el).addEventListener('click', () => openTimelineModal());
    $$('[data-edit-task]', el).forEach((b) => b.addEventListener('click', () => {
      const item = state.data.timeline.find((x) => x.id === b.dataset.editTask);
      if (item) openTimelineModal(item);
    }));

    const scroller = $('#gantt-scroller', el);
    if (scroller) {
      $('#btn-jump-today', el).addEventListener('click', () => scroller.scrollTo({ left: Math.max(0, todayX - 180), behavior: 'smooth' }));
      $('#btn-jump-wedding', el).addEventListener('click', () => scroller.scrollTo({ left: Math.max(0, weddingX - 320), behavior: 'smooth' }));
    }

    // Pasang drag-and-drop & resize interaktif
    attachGanttDrag(el, minDate, pxPerDay);
  }

  function attachGanttDrag(root, minDate, pxPerDay) {
    const tooltip = $('#gantt-tooltip');
    $$('.gantt-bar', root).forEach((bar) => {
      bar.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();

        const taskId = bar.dataset.taskId;
        const origStart = bar.dataset.start;
        const origEnd = bar.dataset.end;
        const origDur = Math.max(0, diffDays(origStart, origEnd));
        const mode = e.target.dataset.mode || 'move';
        const startX = e.clientX;
        const origLeft = parseFloat(bar.style.left) || 0;
        const origWidth = parseFloat(bar.style.width) || 24;

        let newStart = origStart;
        let newEnd = origEnd;
        let moved = false;

        bar.classList.add('dragging');
        bar.setPointerCapture(e.pointerId);

        const onMove = (ev) => {
          const dx = ev.clientX - startX;
          const dayDelta = Math.round(dx / pxPerDay);
          if (dayDelta !== 0) moved = true;

          if (mode === 'move') {
            newStart = addDays(origStart, dayDelta);
            newEnd = addDays(origEnd, dayDelta);
            bar.style.left = `${diffDays(minDate, newStart) * pxPerDay}px`;
          } else if (mode === 'resize-right') {
            const candidate = addDays(origEnd, dayDelta);
            newEnd = candidate < origStart ? origStart : candidate;
            const days = Math.max(1, diffDays(origStart, newEnd) + 1);
            bar.style.width = `${Math.max(22, days * pxPerDay)}px`;
          } else if (mode === 'resize-left') {
            const candidate = addDays(origStart, dayDelta);
            newStart = candidate > origEnd ? origEnd : candidate;
            bar.style.left = `${diffDays(minDate, newStart) * pxPerDay}px`;
            const days = Math.max(1, diffDays(newStart, origEnd) + 1);
            bar.style.width = `${Math.max(22, days * pxPerDay)}px`;
          }

          tooltip.textContent = `${formatDateID(newStart)} → ${formatDateID(newEnd)} (${diffDays(newStart, newEnd) + 1} hari)`;
          tooltip.style.left = `${Math.min(window.innerWidth - 220, ev.clientX + 14)}px`;
          tooltip.style.top = `${Math.max(10, ev.clientY - 38)}px`;
          tooltip.classList.remove('hidden');
        };

        const onUp = async () => {
          bar.classList.remove('dragging');
          tooltip.classList.add('hidden');
          bar.removeEventListener('pointermove', onMove);
          bar.removeEventListener('pointerup', onUp);
          bar.removeEventListener('pointercancel', onUp);

          if (!moved || (newStart === origStart && newEnd === origEnd)) {
            bar.style.left = `${origLeft}px`;
            bar.style.width = `${origWidth}px`;
            return;
          }

          const task = state.data.timeline.find((t) => t.id === taskId);
          if (!task) return;
          try {
            const autoProg = computeTimelineProgress({ startDate: newStart, endDate: newEnd, status: task.status });
            await upsertItem('timeline', Object.assign({}, task, { startDate: newStart, endDate: newEnd, progress: autoProg }));
            toast(`Jadwal "${task.title}" diperbarui: ${formatDateID(newStart)} – ${formatDateID(newEnd)} (${autoProg}%)`, 'success');
          } catch (err) {
            renderTimeline(root);
          }
        };

        bar.addEventListener('pointermove', onMove);
        bar.addEventListener('pointerup', onUp);
        bar.addEventListener('pointercancel', onUp);
      });
    });
  }

  function openTimelineModal(item = null) {
    const categories = ['Venue', 'Vendor', 'Kesehatan', 'Administrasi', 'Persiapan', 'Tamu', 'Hari-H'];
    const initialProg = computeTimelineProgress(item || { startDate: todayISO(), endDate: addDays(todayISO(), 14), status: 'Belum Mulai' });
    openModal({
      title: item ? 'Edit Kegiatan Timeline' : 'Tambah Kegiatan Timeline',
      body: `
        <form id="m-tl-form">
          <div class="form-group">
            <label class="form-label">Nama Kegiatan *</label>
            <input class="input" name="title" required value="${esc(item ? item.title : '')}" placeholder="Contoh: Fitting Busana Pengantin" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Kategori</label>
              <select class="select" name="category">
                ${categories.map((c) => `<option value="${c}" ${item && item.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">PIC / Penanggung Jawab</label>
              <input class="input" name="pic" value="${esc(item ? item.pic : 'Bersama')}" placeholder="Bersama / Pria / Wanita / WO" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Tanggal Mulai *</label>
              <input class="input" type="date" name="startDate" id="tl-start-input" required value="${esc(item ? item.startDate : todayISO())}" />
            </div>
            <div class="form-group">
              <label class="form-label">Tanggal Selesai *</label>
              <input class="input" type="date" name="endDate" id="tl-end-input" required value="${esc(item ? item.endDate : addDays(todayISO(), 14))}" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Status</label>
              <select class="select" name="status" id="tl-status-input">
                ${['Belum Mulai', 'Berjalan', 'Selesai', 'Tertunda'].map((s) => `<option value="${s}" ${item && item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Progres Otomatis (<span id="tl-prog-lbl">${initialProg}</span>%)</label>
              <div class="progress-track" style="margin-top:10px;">
                <div class="progress-fill sky" id="tl-prog-fill" style="width:${initialProg}%;"></div>
              </div>
              <div class="small muted" style="margin-top:4px;">Otomatis dari tanggal hari ini (100% jika Selesai).</div>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <textarea class="textarea" name="notes">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan',
      extraLeftHtml: item ? `<button type="button" class="btn btn-danger-soft btn-sm" id="m-tl-del">Hapus</button>` : '',
      onOpen: (close) => {
        const sInp = $('#tl-start-input');
        const eInp = $('#tl-end-input');
        const stInp = $('#tl-status-input');
        const refreshPreview = () => {
          const p = computeTimelineProgress({ startDate: sInp.value, endDate: eInp.value, status: stInp.value });
          $('#tl-prog-lbl').textContent = p;
          $('#tl-prog-fill').style.width = `${p}%`;
        };
        sInp.addEventListener('change', refreshPreview);
        eInp.addEventListener('change', refreshPreview);
        stInp.addEventListener('change', refreshPreview);

        const delBtn = $('#m-tl-del');
        if (delBtn) delBtn.addEventListener('click', async () => {
          if (confirm(`Hapus kegiatan "${item.title}"?`)) {
            await deleteItem('timeline', item.id);
            close();
            toast('Kegiatan dihapus.', 'success');
          }
        });
      },
      onSubmit: async () => {
        const form = $('#m-tl-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        const s = fd.get('startDate');
        const e = fd.get('endDate');
        if (e < s) {
          toast('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', 'error');
          return false;
        }
        const status = fd.get('status');
        const progress = computeTimelineProgress({ startDate: s, endDate: e, status });
        await upsertItem('timeline', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          title: fd.get('title').trim(),
          category: fd.get('category'),
          pic: fd.get('pic').trim() || 'Bersama',
          startDate: s,
          endDate: e,
          status,
          progress,
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Kegiatan diperbarui.' : 'Kegiatan ditambahkan ke Timeline.', 'success');
      },
    });
  }

  // ==================== 4. TABUNGAN ====================
  function renderSavings(el) {
    const m = computeMetrics();
    const groom = getGroomName();
    const bride = getBrideName();

    const monthsLeft = m.daysLeft && m.daysLeft > 0 ? Math.max(1, Math.ceil(m.daysLeft / 30)) : 0;
    const perMonthNeed = monthsLeft > 0 ? m.savingsRemaining / monthsLeft : 0;

    const list = [...state.data.savings]
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .filter((s) => !state.ui.savingsOwnerFilter || s.owner === state.ui.savingsOwnerFilter);

    // SVG Donut chart
    const r = 60;
    const circ = 2 * Math.PI * r;
    const gLen = (m.groomSharePct / 100) * circ;
    const bLen = (m.brideSharePct / 100) * circ;

    el.innerHTML = `
      <div class="savings-hero-grid">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">&#127974; Progres Tabungan Menuju Target</h3>
              <p class="card-subtitle">
                Mode target: <strong>${m.savingsTargetMode === 'budget' ? 'Mengikuti Total Rencana Anggaran' : 'Target Manual'}</strong>
              </p>
            </div>
            <button class="btn btn-soft btn-sm" id="btn-edit-target">&#9881; Atur Target</button>
          </div>

          <div style="display:flex; align-items:baseline; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
            <div>
              <div class="small muted">Total Terkumpul</div>
              <div class="kpi-value font-mono" style="font-size:28px; color:var(--pastel-sage-deep);">${formatRupiah(m.totalSavings)}</div>
            </div>
            <div style="text-align:right;">
              <div class="small muted">Target Tabungan</div>
              <div class="font-mono" style="font-size:17px; font-weight:700;">${formatRupiah(m.savingsTarget)}</div>
            </div>
          </div>

          <div class="progress-track lg">
            <div class="progress-fill sky" style="width:${m.savingsTarget > 0 ? Math.min(100, (m.savingsGroom / m.savingsTarget) * 100) : 0}%; border-radius:999px 0 0 999px;"></div>
            <div class="progress-fill rose" style="width:${m.savingsTarget > 0 ? Math.min(100, (m.savingsBride / m.savingsTarget) * 100) : 0}%; border-radius:0 999px 999px 0;"></div>
          </div>

          <div class="split-bar-legend" style="margin-top:16px;">
            <div>
              <div class="small muted">Pencapaian</div>
              <div style="font-weight:800; font-size:17px; color:var(--pastel-lavender-deep);">${m.savingsPct}%</div>
            </div>
            <div>
              <div class="small muted">Sisa Target</div>
              <div class="font-mono" style="font-weight:700;">${formatRupiah(m.savingsRemaining)}</div>
            </div>
            <div>
              <div class="small muted">Estimasi / Bulan ${monthsLeft ? `(${monthsLeft} bln)` : ''}</div>
              <div class="font-mono" style="font-weight:700;">${monthsLeft ? formatRupiah(perMonthNeed) : '—'}</div>
            </div>
          </div>

          <div style="display:flex; gap:10px; margin-top:18px; flex-wrap:wrap;">
            <button class="btn btn-sky" id="btn-save-groom">+ Setoran ${esc(groom)} (Pria)</button>
            <button class="btn btn-primary" id="btn-save-bride">+ Setoran ${esc(bride)} (Wanita)</button>
          </div>
        </div>

        <div class="card donut-wrap">
          <div style="font-weight:700; font-size:14.5px;">Persentase Kontribusi</div>
          <svg width="156" height="156" viewBox="0 0 156 156" aria-label="Diagram rasio tabungan">
            <circle cx="78" cy="78" r="${r}" fill="none" stroke="#f0eaf5" stroke-width="20"></circle>
            <circle cx="78" cy="78" r="${r}" fill="none" stroke="#6ea2de" stroke-width="20"
              stroke-dasharray="${gLen} ${circ}" transform="rotate(-90 78 78)"></circle>
            <circle cx="78" cy="78" r="${r}" fill="none" stroke="#e47b9f" stroke-width="20"
              stroke-dasharray="${bLen} ${circ}" stroke-dashoffset="${-gLen}" transform="rotate(-90 78 78)"></circle>
            <text x="78" y="74" text-anchor="middle" font-size="20" font-weight="800" fill="#2d2635">${m.savingsPct}%</text>
            <text x="78" y="92" text-anchor="middle" font-size="11" font-weight="600" fill="#7d728a">tercapai</text>
          </svg>
          <div style="display:flex; gap:16px; width:100%; justify-content:center; flex-wrap:wrap;">
            <div class="split-stat">
              <span class="dot-swatch sky"></span>
              <div>
                <div class="small muted">${esc(groom)}</div>
                <div class="font-mono" style="font-weight:700;">${m.groomSharePct.toFixed(1)}%</div>
              </div>
            </div>
            <div class="split-stat">
              <span class="dot-swatch rose"></span>
              <div>
                <div class="small muted">${esc(bride)}</div>
                <div class="font-mono" style="font-weight:700;">${m.brideSharePct.toFixed(1)}%</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="kpi-card sky">
          <div class="kpi-top"><span class="kpi-label">Total Setoran ${esc(groom)} (Pria)</span><span class="kpi-icon">&#128104;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.savingsGroom)}</div>
          <div class="kpi-foot">${m.groomSharePct.toFixed(1)}% dari terkumpul · ${m.savingsTarget > 0 ? ((m.savingsGroom / m.savingsTarget) * 100).toFixed(1) : 0}% dari target</div>
        </div>
        <div class="kpi-card rose">
          <div class="kpi-top"><span class="kpi-label">Total Setoran ${esc(bride)} (Wanita)</span><span class="kpi-icon">&#128105;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.savingsBride)}</div>
          <div class="kpi-foot">${m.brideSharePct.toFixed(1)}% dari terkumpul · ${m.savingsTarget > 0 ? ((m.savingsBride / m.savingsTarget) * 100).toFixed(1) : 0}% dari target</div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <h3 class="card-title">&#128214; Riwayat Setoran Tabungan</h3>
          <div class="toolbar-group">
            <select class="select" id="sv-owner-filter">
              <option value="">Semua Pihak</option>
              <option value="Pria" ${state.ui.savingsOwnerFilter === 'Pria' ? 'selected' : ''}>${esc(groom)} (Pria)</option>
              <option value="Wanita" ${state.ui.savingsOwnerFilter === 'Wanita' ? 'selected' : ''}>${esc(bride)} (Wanita)</option>
            </select>
          </div>
        </div>
        ${list.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Dari</th>
                  <th>Metode / Rekening</th>
                  <th>Catatan</th>
                  <th class="text-right">Nominal</th>
                  <th class="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((s) => `
                  <tr>
                    <td style="white-space:nowrap;">${formatDateID(s.date)}</td>
                    <td><span class="badge ${s.owner === 'Pria' ? 'badge-sky' : 'badge-rose'}">${s.owner === 'Pria' ? esc(groom) + ' (Pria)' : esc(bride) + ' (Wanita)'}</span></td>
                    <td>${esc(s.method || '—')}</td>
                    <td class="muted">${esc(s.notes || '—')}</td>
                    <td class="text-right font-mono" style="font-weight:700;">${formatRupiah(s.amount)}</td>
                    <td class="text-right" style="white-space:nowrap;">
                      <button class="btn-icon" data-edit-sv="${esc(s.id)}">&#9998;</button>
                      <button class="btn-icon del" data-del-sv="${esc(s.id)}">&#128465;</button>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state"><div class="emoji">&#127974;</div>Belum ada setoran tabungan tercatat.</div>'}
      </div>
    `;

    $('#btn-save-groom', el).addEventListener('click', () => openSavingsModal(null, 'Pria'));
    $('#btn-save-bride', el).addEventListener('click', () => openSavingsModal(null, 'Wanita'));
    $('#btn-edit-target', el).addEventListener('click', openSavingsTargetModal);
    $('#sv-owner-filter', el).addEventListener('change', (e) => {
      state.ui.savingsOwnerFilter = e.target.value;
      renderSavings(el);
    });
    $$('[data-edit-sv]', el).forEach((b) => b.addEventListener('click', () => {
      const item = state.data.savings.find((x) => x.id === b.dataset.editSv);
      if (item) openSavingsModal(item);
    }));
    $$('[data-del-sv]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus catatan setoran tabungan ini?')) {
        await deleteItem('savings', b.dataset.delSv);
        toast('Setoran tabungan dihapus.', 'success');
      }
    }));
  }

  function openSavingsModal(item = null, presetOwner = 'Pria') {
    const owner = item ? item.owner : presetOwner;
    openModal({
      title: item ? 'Edit Setoran Tabungan' : 'Input Setoran Tabungan',
      body: `
        <form id="m-sv-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Pihak Penyetor *</label>
              <select class="select" name="owner" required>
                <option value="Pria" ${owner === 'Pria' ? 'selected' : ''}>${esc(getGroomName())} (Pria)</option>
                <option value="Wanita" ${owner === 'Wanita' ? 'selected' : ''}>${esc(getBrideName())} (Wanita)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Tanggal *</label>
              <input class="input" type="date" name="date" required value="${esc(item ? item.date : todayISO())}" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Nominal Setoran (Rp) *</label>
            <input class="input font-mono" type="number" name="amount" min="1" step="1" required value="${esc(item ? item.amount : '')}" placeholder="5000000" />
          </div>
          <div class="form-group">
            <label class="form-label">Metode / Tujuan</label>
            <input class="input" name="method" value="${esc(item ? item.method : 'Transfer Rek. Bersama')}" placeholder="Transfer / Deposito / Emas / Tunai" />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <input class="input" name="notes" value="${esc(item ? item.notes : '')}" placeholder="Sisihan gaji bulan ini, bonus, dll" />
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Simpan Setoran',
      onSubmit: async () => {
        const form = $('#m-sv-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('savings', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          owner: fd.get('owner'),
          date: fd.get('date'),
          amount: Number(fd.get('amount')) || 0,
          method: fd.get('method').trim(),
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Setoran diperbarui.' : 'Setoran tabungan berhasil dicatat!', 'success');
      },
    });
  }

  function openSavingsTargetModal() {
    const s = state.data.settings || {};
    const mode = s.savingsTargetMode || 'budget';
    openModal({
      title: 'Atur Target Tabungan',
      body: `
        <form id="m-target-form">
          <div class="form-group">
            <label class="form-label">Sumber Target</label>
            <select class="select" name="savingsTargetMode" id="m-target-mode">
              <option value="budget" ${mode === 'budget' ? 'selected' : ''}>Otomatis ikuti Total Rencana Anggaran</option>
              <option value="manual" ${mode === 'manual' ? 'selected' : ''}>Tentukan target nominal manual</option>
            </select>
          </div>
          <div class="form-group" id="m-manual-wrap">
            <label class="form-label">Target Manual (Rp)</label>
            <input class="input font-mono" type="number" name="savingsTargetManual" min="0" step="1" value="${esc(s.savingsTargetManual || '150000000')}" />
          </div>
        </form>
      `,
      submitText: 'Simpan Target',
      onOpen: () => {
        const sel = $('#m-target-mode');
        const wrap = $('#m-manual-wrap');
        const sync = () => wrap.classList.toggle('hidden', sel.value === 'budget');
        sel.addEventListener('change', sync);
        sync();
      },
      onSubmit: async () => {
        const fd = new FormData($('#m-target-form'));
        await saveSettingsData({
          savingsTargetMode: fd.get('savingsTargetMode'),
          savingsTargetManual: String(Number(fd.get('savingsTargetManual')) || 0),
        });
        toast('Target tabungan diperbarui.', 'success');
      },
    });
  }

  // ==================== 5. LIST TAMU (DUA TABEL BERDAMPINGAN) ====================
  function renderGuests(el) {
    const m = computeMetrics();
    const groom = getGroomName();
    const bride = getBrideName();
    const categories = getSettingsList('guestCategories', ['Keluarga Inti', 'Keluarga Besar', 'Teman Sekolah/Kuliah', 'Rekan Kerja', 'Tetangga', 'VIP', 'Lainnya']);
    const rsvpOpts = ['Belum Dikirim', 'Terkirim', 'Hadir', 'Ragu', 'Tidak Hadir'];

    const filterFn = (g) => {
      const q = state.ui.guestSearch.toLowerCase();
      const matchQ = !q || g.name.toLowerCase().includes(q) || (g.category || '').toLowerCase().includes(q) || (g.notes || '').toLowerCase().includes(q);
      const matchCat = !state.ui.guestCatFilter || g.category === state.ui.guestCatFilter;
      const matchRsvp = !state.ui.guestRsvpFilter || g.rsvp === state.ui.guestRsvpFilter;
      return matchQ && matchCat && matchRsvp;
    };

    const gList = m.groomGuests.filter(filterFn);
    const bList = m.brideGuests.filter(filterFn);

    const panelHtml = (side, label, list, allSide, cls) => {
      const sidePax = allSide.reduce((s, g) => s + (Number(g.pax) || 1), 0);
      const hadirPax = allSide.filter((g) => g.rsvp === 'Hadir').reduce((s, g) => s + (Number(g.pax) || 1), 0);
      return `
        <div class="guest-panel ${cls}">
          <div class="guest-panel-head">
            <div>
              <h3 class="card-title">${side === 'Pria' ? '&#128104;' : '&#128105;'} Pihak ${esc(side)} — ${esc(label)}</h3>
              <div class="guest-mini-stats">
                <span><strong>${allSide.length}</strong> undangan</span>
                <span><strong>${sidePax}</strong> pax</span>
                <span><strong>${hadirPax}</strong> hadir</span>
              </div>
            </div>
            <button class="btn ${side === 'Pria' ? 'btn-sky' : 'btn-primary'} btn-sm" data-add-guest="${side}">+ Tambah</button>
          </div>
          ${list.length ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Nama Tamu</th>
                    <th>Kategori</th>
                    <th class="text-center">Pax</th>
                    <th>Status</th>
                    <th class="text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${list.map((g) => `
                    <tr>
                      <td>
                        <div style="font-weight:600;">${esc(g.name)}</div>
                        ${g.notes ? `<div class="small muted">${esc(g.notes)}</div>` : ''}
                      </td>
                      <td><span class="badge ${guestCatBadge(g.category)}">${esc(g.category || 'Lainnya')}</span></td>
                      <td class="text-center font-mono"><strong>${Number(g.pax) || 1}</strong></td>
                      <td>
                        <select class="inline-select ${rsvpBadgeClass(g.rsvp)}" data-rsvp-id="${esc(g.id)}">
                          ${rsvpOpts.map((o) => `<option value="${o}" ${g.rsvp === o ? 'selected' : ''}>${o}</option>`).join('')}
                        </select>
                      </td>
                      <td class="text-right" style="white-space:nowrap;">
                        ${cleanWaPhone(g.phone) ? `<a class="btn-icon" href="https://wa.me/${cleanWaPhone(g.phone)}" target="_blank" rel="noopener" title="Chat WA">&#128172;</a>` : ''}
                        <button class="btn-icon" data-edit-guest="${esc(g.id)}" title="Edit">&#9998;</button>
                        <button class="btn-icon del" data-del-guest="${esc(g.id)}" title="Hapus">&#128465;</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : '<div class="empty-state"><div class="emoji">&#128140;</div>Belum ada tamu pada filter ini.</div>'}
        </div>
      `;
    };

    el.innerHTML = `
      <div class="kpi-grid" style="grid-template-columns: repeat(3, minmax(0, 1fr));">
        <div class="kpi-card sky">
          <div class="kpi-top"><span class="kpi-label">Tamu ${esc(groom)} (Pria)</span><span class="kpi-icon">&#128104;</span></div>
          <div class="kpi-value">${m.groomPax} <span class="small muted" style="font-weight:500;">pax</span></div>
          <div class="kpi-foot">${m.groomGuests.length} nama undangan</div>
        </div>
        <div class="kpi-card rose">
          <div class="kpi-top"><span class="kpi-label">Tamu ${esc(bride)} (Wanita)</span><span class="kpi-icon">&#128105;</span></div>
          <div class="kpi-value">${m.bridePax} <span class="small muted" style="font-weight:500;">pax</span></div>
          <div class="kpi-foot">${m.brideGuests.length} nama undangan</div>
        </div>
        <div class="kpi-card lavender">
          <div class="kpi-top"><span class="kpi-label">Gabungan Total</span><span class="kpi-icon">&#128101;</span></div>
          <div class="kpi-value">${m.totalPax} <span class="small muted" style="font-weight:500;">pax</span></div>
          <div class="kpi-foot">${state.data.guests.length} undangan total</div>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <input class="input search-input" id="guest-search" placeholder="Cari nama tamu..." value="${esc(state.ui.guestSearch)}" />
          <select class="select" id="guest-cat-filter">
            <option value="">Semua Kategori</option>
            ${categories.map((c) => `<option value="${esc(c)}" ${state.ui.guestCatFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="select" id="guest-rsvp-filter">
            <option value="">Semua Status</option>
            ${rsvpOpts.map((o) => `<option value="${o}" ${state.ui.guestRsvpFilter === o ? 'selected' : ''}>${o}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-soft btn-sm" id="btn-export-guests">&#128229; Export CSV</button>
      </div>

      <div class="guest-dual-grid">
        ${panelHtml('Pria', groom, gList, m.groomGuests, 'groom')}
        ${panelHtml('Wanita', bride, bList, m.brideGuests, 'bride')}
      </div>
    `;

    $('#guest-search', el).addEventListener('input', (e) => { state.ui.guestSearch = e.target.value; rerenderKeepFocus(renderGuests, el, 'guest-search'); });
    $('#guest-cat-filter', el).addEventListener('change', (e) => { state.ui.guestCatFilter = e.target.value; renderGuests(el); });
    $('#guest-rsvp-filter', el).addEventListener('change', (e) => { state.ui.guestRsvpFilter = e.target.value; renderGuests(el); });
    $('#btn-export-guests', el).addEventListener('click', () => {
      csvDownload('daftar-tamu.csv', ['Pihak', 'Nama', 'Kategori', 'Pax', 'No HP', 'Status RSVP', 'Catatan'],
        state.data.guests.map((g) => [g.side, g.name, g.category, g.pax, g.phone, g.rsvp, g.notes]));
    });
    $$('[data-add-guest]', el).forEach((b) => b.addEventListener('click', () => openGuestModal(null, b.dataset.addGuest)));
    $$('[data-edit-guest]', el).forEach((b) => b.addEventListener('click', () => {
      const item = state.data.guests.find((x) => x.id === b.dataset.editGuest);
      if (item) openGuestModal(item);
    }));
    $$('[data-del-guest]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus tamu dari daftar?')) {
        await deleteItem('guests', b.dataset.delGuest);
        toast('Tamu dihapus.', 'success');
      }
    }));
    $$('[data-rsvp-id]', el).forEach((sel) => sel.addEventListener('change', async () => {
      const item = state.data.guests.find((x) => x.id === sel.dataset.rsvpId);
      if (!item) return;
      await upsertItem('guests', Object.assign({}, item, { rsvp: sel.value }));
      toast(`Status "${item.name}" → ${sel.value}`, 'success');
    }));
  }

  function openGuestModal(item = null, presetSide = 'Pria') {
    const categories = getSettingsList('guestCategories', ['Keluarga Inti', 'Keluarga Besar', 'Teman Sekolah/Kuliah', 'Rekan Kerja', 'Tetangga', 'VIP', 'Lainnya']);
    const side = item ? item.side : presetSide;
    openModal({
      title: item ? 'Edit Data Tamu' : `Tambah Tamu Pihak ${side}`,
      body: `
        <form id="m-guest-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Pihak *</label>
              <select class="select" name="side" required>
                <option value="Pria" ${side === 'Pria' ? 'selected' : ''}>Pria (${esc(getGroomName())})</option>
                <option value="Wanita" ${side === 'Wanita' ? 'selected' : ''}>Wanita (${esc(getBrideName())})</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Kategori</label>
              <select class="select" name="category">
                ${categories.map((c) => `<option value="${esc(c)}" ${item && item.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Nama Tamu / Keluarga *</label>
            <input class="input" name="name" required value="${esc(item ? item.name : '')}" placeholder="Contoh: Bpk. Andi & Ibu" />
          </div>
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">Jumlah Pax *</label>
              <input class="input font-mono" type="number" name="pax" min="1" max="50" required value="${esc(item ? item.pax : 2)}" />
            </div>
            <div class="form-group">
              <label class="form-label">Status RSVP</label>
              <select class="select" name="rsvp">
                ${['Belum Dikirim', 'Terkirim', 'Hadir', 'Ragu', 'Tidak Hadir'].map((o) => `<option value="${o}" ${item && item.rsvp === o ? 'selected' : ''}>${o}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">No. WhatsApp</label>
              <input class="input" name="phone" value="${esc(item ? item.phone : '')}" placeholder="0812..." />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan (Meja/VIP/dll)</label>
            <input class="input" name="notes" value="${esc(item ? item.notes : '')}" placeholder="Opsional" />
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan Tamu',
      onSubmit: async () => {
        const form = $('#m-guest-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('guests', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          side: fd.get('side'),
          category: fd.get('category'),
          name: fd.get('name').trim(),
          pax: Math.max(1, Number(fd.get('pax')) || 1),
          rsvp: fd.get('rsvp'),
          phone: fd.get('phone').trim(),
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Data tamu diperbarui.' : 'Tamu berhasil ditambahkan.', 'success');
      },
    });
  }

  // ==================== 6. LIST VENDOR ====================
  function parsePricelistLinks(raw) {
    if (Array.isArray(raw)) {
      return raw
        .map((x) => ({
          label: String((x && x.label) || '').trim(),
          url: safeUrl(x && x.url),
        }))
        .filter((x) => x.url);
    }
    const str = String(raw || '').trim();
    if (!str) return [];
    if (str.startsWith('[')) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) {
          return parsed
            .map((x) => ({
              label: String((x && x.label) || '').trim(),
              url: safeUrl(typeof x === 'string' ? x : (x && x.url)),
            }))
            .filter((x) => x.url);
        }
      } catch (e) { /* lanjutkan ke pemisah teks biasa */ }
    }
    return str
      .split(/[\n,]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((url) => ({ label: '', url: safeUrl(url) }))
      .filter((x) => x.url);
  }

  function serializePricelistLinks(links) {
    const clean = (links || [])
      .map((x) => ({
        label: String(x.label || '').trim(),
        url: String(x.url || '').trim(),
      }))
      .filter((x) => x.url);
    if (!clean.length) return '';
    if (clean.length === 1 && !clean[0].label) return clean[0].url;
    return JSON.stringify(clean);
  }

  function formatPricelistLabel(link, idx, total) {
    if (link.label) return link.label;
    return total > 1 ? `Pricelist ${idx + 1}` : 'Link Pricelist';
  }

  function renderVendors(el) {
    const categories = getSettingsList('vendorCategories', ['Venue', 'Catering', 'Dekorasi', 'MUA & Attire', 'Fotografi & Video', 'Wedding Organizer', 'Lain-lain']);
    const statuses = ['Survei', 'Negosiasi', 'Booking', 'Lunas'];

    const list = state.data.vendors.filter((v) => {
      const q = state.ui.vendorSearch.toLowerCase();
      const matchQ = !q || v.name.toLowerCase().includes(q) || (v.contactName || '').toLowerCase().includes(q) || (v.category || '').toLowerCase().includes(q) || (v.notes || '').toLowerCase().includes(q);
      const matchCat = !state.ui.vendorCatFilter || v.category === state.ui.vendorCatFilter;
      const matchSt = !state.ui.vendorStatusFilter || v.status === state.ui.vendorStatusFilter;
      return matchQ && matchCat && matchSt;
    });

    el.innerHTML = `
      <div class="toolbar">
        <div class="toolbar-group">
          <input class="input search-input" id="v-search" placeholder="Cari vendor..." value="${esc(state.ui.vendorSearch)}" />
          <select class="select" id="v-cat">
            <option value="">Semua Kategori</option>
            ${categories.map((c) => `<option value="${esc(c)}" ${state.ui.vendorCatFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="select" id="v-status">
            <option value="">Semua Status</option>
            ${statuses.map((s) => `<option value="${s}" ${state.ui.vendorStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="toolbar-group">
          <div class="subtabs" style="margin-bottom:0;">
            <button class="subtab ${state.ui.vendorView === 'cards' ? 'active' : ''}" data-vview="cards">Kartu</button>
            <button class="subtab ${state.ui.vendorView === 'table' ? 'active' : ''}" data-vview="table">Tabel</button>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-add-vendor">+ Tambah Vendor</button>
        </div>
      </div>

      ${!list.length ? '<div class="card empty-state"><div class="emoji">&#127978;</div>Belum ada vendor yang cocok. Klik <strong>+ Tambah Vendor</strong> untuk mulai mencatat.</div>' :
        state.ui.vendorView === 'cards' ? `
          <div class="vendor-grid">
            ${list.map((v) => {
              const wa = cleanWaPhone(v.phone);
              const ig = String(v.instagram || '').replace(/^@/, '').trim();
              const plLinks = parsePricelistLinks(v.pricelistUrl);
              return `
                <div class="vendor-card">
                  <div class="vendor-card-head">
                    <div style="min-width:0;">
                      <h3 class="vendor-name">${esc(v.name)}</h3>
                      <span class="badge badge-lavender">${esc(v.category || 'Lain-lain')}</span>
                    </div>
                    <span class="badge ${vendorStatusBadge(v.status)}">${esc(v.status || 'Survei')}</span>
                  </div>
                  <div class="vendor-price">${esc(v.priceRange || 'Pricelist belum diisi')}</div>
                  <div class="vendor-meta">
                    <div>&#128100; Kontak: <strong>${esc(v.contactName || '—')}</strong></div>
                    ${v.phone ? `<div>&#128222; ${esc(v.phone)}</div>` : ''}
                    ${ig ? `<div>&#128247; @${esc(ig)}</div>` : ''}
                    ${v.notes ? `<div class="muted" style="margin-top:3px;">${esc(v.notes)}</div>` : ''}
                  </div>
                  ${plLinks.length ? `
                    <div class="vendor-links">
                      ${plLinks.map((pl, idx) => `<a class="btn btn-soft btn-sm" href="${esc(pl.url)}" target="_blank" rel="noopener noreferrer">${esc(formatPricelistLabel(pl, idx, plLinks.length))} &#8599;</a>`).join('')}
                    </div>
                  ` : ''}
                  <div class="vendor-links" style="margin-top:auto; padding-top:6px;">
                    ${wa ? `<a class="btn btn-sage btn-sm" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
                    ${ig ? `<a class="btn btn-soft btn-sm" href="https://instagram.com/${encodeURIComponent(ig)}" target="_blank" rel="noopener">Instagram</a>` : ''}
                    <span style="flex:1;"></span>
                    <button class="btn-icon" data-edit-vendor="${esc(v.id)}" title="Edit">&#9998;</button>
                    <button class="btn-icon del" data-del-vendor="${esc(v.id)}" title="Hapus">&#128465;</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="card">
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Vendor</th>
                    <th>Kategori</th>
                    <th>Kontak</th>
                    <th>Pricelist</th>
                    <th>Status</th>
                    <th class="text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  ${list.map((v) => {
                    const wa = cleanWaPhone(v.phone);
                    const plLinks = parsePricelistLinks(v.pricelistUrl);
                    return `
                      <tr>
                        <td>
                          <div style="font-weight:600;">${esc(v.name)}</div>
                          ${v.notes ? `<div class="small muted">${esc(v.notes)}</div>` : ''}
                        </td>
                        <td><span class="badge badge-lavender">${esc(v.category)}</span></td>
                        <td>
                          <div>${esc(v.contactName || '—')}</div>
                          ${wa ? `<a class="small" href="https://wa.me/${wa}" target="_blank" rel="noopener">${esc(v.phone)}</a>` : ''}
                        </td>
                        <td>
                          <div style="font-weight:600;">${esc(v.priceRange || '—')}</div>
                          ${plLinks.length ? `
                            <div style="display:flex; flex-direction:column; gap:2px; margin-top:3px;">
                              ${plLinks.map((pl, idx) => `<a class="small" href="${esc(pl.url)}" target="_blank" rel="noopener noreferrer">${esc(formatPricelistLabel(pl, idx, plLinks.length))} &#8599;</a>`).join('')}
                            </div>
                          ` : ''}
                        </td>
                        <td><span class="badge ${vendorStatusBadge(v.status)}">${esc(v.status || 'Survei')}</span></td>
                        <td class="text-right" style="white-space:nowrap;">
                          <button class="btn-icon" data-edit-vendor="${esc(v.id)}">&#9998;</button>
                          <button class="btn-icon del" data-del-vendor="${esc(v.id)}">&#128465;</button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `
      }
    `;

    $('#v-search', el).addEventListener('input', (e) => { state.ui.vendorSearch = e.target.value; rerenderKeepFocus(renderVendors, el, 'v-search'); });
    $('#v-cat', el).addEventListener('change', (e) => { state.ui.vendorCatFilter = e.target.value; renderVendors(el); });
    $('#v-status', el).addEventListener('change', (e) => { state.ui.vendorStatusFilter = e.target.value; renderVendors(el); });
    $$('[data-vview]', el).forEach((b) => b.addEventListener('click', () => { state.ui.vendorView = b.dataset.vview; renderVendors(el); }));
    $('#btn-add-vendor', el).addEventListener('click', () => openVendorModal());
    $$('[data-edit-vendor]', el).forEach((b) => b.addEventListener('click', () => {
      const item = state.data.vendors.find((x) => x.id === b.dataset.editVendor);
      if (item) openVendorModal(item);
    }));
    $$('[data-del-vendor]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus vendor ini?')) {
        await deleteItem('vendors', b.dataset.delVendor);
        toast('Vendor dihapus.', 'success');
      }
    }));
  }

  function openVendorModal(item = null) {
    const categories = getSettingsList('vendorCategories', ['Venue', 'Catering', 'Dekorasi', 'MUA & Attire', 'Fotografi & Video', 'Wedding Organizer', 'Lain-lain']);
    const existingLinks = parsePricelistLinks(item ? item.pricelistUrl : '');
    const initialRows = existingLinks.length ? existingLinks : [{ label: '', url: '' }];

    const renderPlRowHtml = (pl = { label: '', url: '' }) => `
      <div class="pl-link-row">
        <input class="input" data-pl-label placeholder="Label (opsional, mis: Akad)" value="${esc(pl.label || '')}" />
        <input class="input" data-pl-url placeholder="https://drive.google.com/..." value="${esc(pl.url || '')}" />
        <button type="button" class="btn-icon del" data-pl-remove title="Hapus link">&times;</button>
      </div>
    `;

    openModal({
      title: item ? 'Edit Vendor' : 'Tambah Vendor',
      large: true,
      body: `
        <form id="m-vendor-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Nama Vendor *</label>
              <input class="input" name="name" required value="${esc(item ? item.name : '')}" placeholder="Contoh: Senja Floral Decor" />
            </div>
            <div class="form-group">
              <label class="form-label">Kategori</label>
              <select class="select" name="category">
                ${categories.map((c) => `<option value="${esc(c)}" ${item && item.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Nama Kontak / CP</label>
              <input class="input" name="contactName" value="${esc(item ? item.contactName : '')}" placeholder="Nama admin/owner" />
            </div>
            <div class="form-group">
              <label class="form-label">No. Telepon / WhatsApp</label>
              <input class="input" name="phone" value="${esc(item ? item.phone : '')}" placeholder="0812..." />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Instagram</label>
              <input class="input" name="instagram" value="${esc(item ? item.instagram : '')}" placeholder="@namavendor" />
            </div>
            <div class="form-group">
              <label class="form-label">Status</label>
              <select class="select" name="status">
                ${['Survei', 'Negosiasi', 'Booking', 'Lunas'].map((s) => `<option value="${s}" ${item && item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Kisaran / Ringkasan Pricelist</label>
            <input class="input" name="priceRange" value="${esc(item ? item.priceRange : '')}" placeholder="Rp 15jt – 22jt" />
          </div>
          <div class="form-group">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
              <label class="form-label" style="margin-bottom:0;">Link Pricelist (bisa lebih dari 1)</label>
              <button type="button" class="btn btn-soft btn-sm" id="btn-add-pl-row">+ Tambah Link</button>
            </div>
            <div id="m-vendor-pl-list" class="vendor-pl-list">
              ${initialRows.map(renderPlRowHtml).join('')}
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan</label>
            <textarea class="textarea" name="notes" placeholder="Bonus, kelebihan, ketentuan DP, dll">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan Vendor',
      onOpen: () => {
        const listEl = $('#m-vendor-pl-list');
        const bindRemove = (rowEl) => {
          const btn = $('[data-pl-remove]', rowEl);
          if (!btn) return;
          btn.addEventListener('click', () => {
            if ($$('.pl-link-row', listEl).length <= 1) {
              $('[data-pl-label]', rowEl).value = '';
              $('[data-pl-url]', rowEl).value = '';
            } else {
              rowEl.remove();
            }
          });
        };
        $$('.pl-link-row', listEl).forEach(bindRemove);
        $('#btn-add-pl-row').addEventListener('click', () => {
          const wrap = document.createElement('div');
          wrap.innerHTML = renderPlRowHtml();
          const newRow = wrap.firstElementChild;
          listEl.appendChild(newRow);
          bindRemove(newRow);
          const urlInp = $('[data-pl-url]', newRow);
          if (urlInp) urlInp.focus();
        });
      },
      onSubmit: async () => {
        const form = $('#m-vendor-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        const rawLinks = $$('.pl-link-row', form).map((row) => ({
          label: $('[data-pl-label]', row).value.trim(),
          url: $('[data-pl-url]', row).value.trim(),
        }));
        const invalidLink = rawLinks.find((l) => l.url && !safeUrl(l.url));
        if (invalidLink) {
          toast(`Link pricelist tidak valid: "${invalidLink.url}"`, 'error');
          return false;
        }
        await upsertItem('vendors', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          name: fd.get('name').trim(),
          category: fd.get('category'),
          contactName: fd.get('contactName').trim(),
          phone: fd.get('phone').trim(),
          instagram: fd.get('instagram').trim(),
          status: fd.get('status'),
          priceRange: fd.get('priceRange').trim(),
          pricelistUrl: serializePricelistLinks(rawLinks),
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Data vendor diperbarui.' : 'Vendor ditambahkan.', 'success');
      },
    });
  }

  // ==================== 7. CHECKLIST MEDICAL CHECKUP ====================
  function renderMedical(el) {
    const all = state.data.medical;
    const done = all.filter((x) => x.status === 'Selesai').length;
    const pct = all.length ? Math.round((done / all.length) * 100) : 0;
    const totalEstCost = all.reduce((s, x) => s + (Number(x.cost) || 0), 0);

    const list = all.filter((x) => {
      const q = state.ui.medSearch.toLowerCase();
      const matchQ = !q || x.title.toLowerCase().includes(q) || (x.location || '').toLowerCase().includes(q) || (x.notes || '').toLowerCase().includes(q);
      const matchSub = !state.ui.medSubjectFilter || x.subject === state.ui.medSubjectFilter;
      const matchSt = !state.ui.medStatusFilter || x.status === state.ui.medStatusFilter;
      return matchQ && matchSub && matchSt;
    });

    el.innerHTML = `
      <div class="checklist-progress-card">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
          <div>
            <div style="font-weight:700; font-size:15.5px;">&#129658; Progres Medical Checkup Pra-Nikah</div>
            <div class="small muted">${done} dari ${all.length} pemeriksaan selesai · Estimasi total biaya: <strong class="font-mono">${formatRupiah(totalEstCost)}</strong></div>
          </div>
          <div style="font-size:22px; font-weight:800; color:var(--pastel-sage-deep);">${pct}%</div>
        </div>
        <div class="progress-track lg">
          <div class="progress-fill sage" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <input class="input search-input" id="med-search" placeholder="Cari pemeriksaan..." value="${esc(state.ui.medSearch)}" />
          <select class="select" id="med-sub">
            <option value="">Semua Pihak</option>
            <option value="Keduanya" ${state.ui.medSubjectFilter === 'Keduanya' ? 'selected' : ''}>Keduanya</option>
            <option value="Pria" ${state.ui.medSubjectFilter === 'Pria' ? 'selected' : ''}>Pria (${esc(getGroomName())})</option>
            <option value="Wanita" ${state.ui.medSubjectFilter === 'Wanita' ? 'selected' : ''}>Wanita (${esc(getBrideName())})</option>
          </select>
          <select class="select" id="med-status">
            <option value="">Semua Status</option>
            ${['Belum', 'Terjadwal', 'Selesai'].map((s) => `<option value="${s}" ${state.ui.medStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-add-med">+ Tambah Pemeriksaan</button>
      </div>

      ${list.length ? `
        <div class="checklist-list">
          ${list.map((m) => {
            const isDone = m.status === 'Selesai';
            return `
              <div class="check-item ${isDone ? 'done' : ''}">
                <div class="check-left">
                  <button type="button" class="check-toggle ${isDone ? 'checked' : ''}" data-toggle-med="${esc(m.id)}" title="Tandai selesai/belum">${isDone ? '✓' : ''}</button>
                  <div style="min-width:0;">
                    <div class="check-title">${esc(m.title)}</div>
                    <div class="check-meta">
                      <span class="badge ${m.subject === 'Pria' ? 'badge-sky' : m.subject === 'Wanita' ? 'badge-rose' : 'badge-lavender'}">${esc(m.subject || 'Keduanya')}</span>
                      ${m.scheduleDate ? `<span>&#128197; ${formatDateID(m.scheduleDate)}</span>` : ''}
                      ${m.location ? `<span>&#128205; ${esc(m.location)}</span>` : ''}
                      ${Number(m.cost) > 0 ? `<span class="font-mono">&#128176; ${formatRupiah(m.cost)}</span>` : ''}
                    </div>
                    ${m.notes ? `<div class="small muted" style="margin-top:4px;">${esc(m.notes)}</div>` : ''}
                  </div>
                </div>
                <div class="check-right">
                  <select class="inline-select ${medBadgeClass(m.status)}" data-med-status="${esc(m.id)}">
                    ${['Belum', 'Terjadwal', 'Selesai'].map((s) => `<option value="${s}" ${m.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                  <button class="btn-icon" data-edit-med="${esc(m.id)}">&#9998;</button>
                  <button class="btn-icon del" data-del-med="${esc(m.id)}">&#128465;</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="card empty-state"><div class="emoji">&#129658;</div>Belum ada item medical checkup.</div>'}
    `;

    $('#med-search', el).addEventListener('input', (e) => { state.ui.medSearch = e.target.value; rerenderKeepFocus(renderMedical, el, 'med-search'); });
    $('#med-sub', el).addEventListener('change', (e) => { state.ui.medSubjectFilter = e.target.value; renderMedical(el); });
    $('#med-status', el).addEventListener('change', (e) => { state.ui.medStatusFilter = e.target.value; renderMedical(el); });
    $('#btn-add-med', el).addEventListener('click', () => openMedicalModal());
    $$('[data-toggle-med]', el).forEach((b) => b.addEventListener('click', async () => {
      const item = all.find((x) => x.id === b.dataset.toggleMed);
      if (!item) return;
      const next = item.status === 'Selesai' ? 'Belum' : 'Selesai';
      await upsertItem('medical', Object.assign({}, item, { status: next }));
    }));
    $$('[data-med-status]', el).forEach((sel) => sel.addEventListener('change', async () => {
      const item = all.find((x) => x.id === sel.dataset.medStatus);
      if (!item) return;
      await upsertItem('medical', Object.assign({}, item, { status: sel.value }));
      toast(`Status diperbarui → ${sel.value}`, 'success');
    }));
    $$('[data-edit-med]', el).forEach((b) => b.addEventListener('click', () => {
      const item = all.find((x) => x.id === b.dataset.editMed);
      if (item) openMedicalModal(item);
    }));
    $$('[data-del-med]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus item pemeriksaan ini?')) {
        await deleteItem('medical', b.dataset.delMed);
        toast('Item dihapus.', 'success');
      }
    }));
  }

  function openMedicalModal(item = null) {
    openModal({
      title: item ? 'Edit Medical Checkup' : 'Tambah Medical Checkup',
      body: `
        <form id="m-med-form">
          <div class="form-group">
            <label class="form-label">Nama Pemeriksaan *</label>
            <input class="input" name="title" required value="${esc(item ? item.title : '')}" placeholder="Contoh: Cek Darah Lengkap & Rhesus" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Untuk Siapa</label>
              <select class="select" name="subject">
                <option value="Keduanya" ${item && item.subject === 'Keduanya' ? 'selected' : ''}>Keduanya</option>
                <option value="Pria" ${item && item.subject === 'Pria' ? 'selected' : ''}>Pria (${esc(getGroomName())})</option>
                <option value="Wanita" ${item && item.subject === 'Wanita' ? 'selected' : ''}>Wanita (${esc(getBrideName())})</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Status</label>
              <select class="select" name="status">
                ${['Belum', 'Terjadwal', 'Selesai'].map((s) => `<option value="${s}" ${item && item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">Tanggal Jadwal</label>
              <input class="input" type="date" name="scheduleDate" value="${esc(item ? item.scheduleDate : '')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Lokasi / Lab</label>
              <input class="input" name="location" value="${esc(item ? item.location : '')}" placeholder="Lab / Puskesmas" />
            </div>
            <div class="form-group">
              <label class="form-label">Estimasi Biaya (Rp)</label>
              <input class="input font-mono" type="number" name="cost" min="0" step="1" value="${esc(item ? item.cost : 0)}" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Catatan / Hasil</label>
            <textarea class="textarea" name="notes" placeholder="Catatan dokter atau hasil cek">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan',
      onSubmit: async () => {
        const form = $('#m-med-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('medical', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          title: fd.get('title').trim(),
          subject: fd.get('subject'),
          status: fd.get('status'),
          scheduleDate: fd.get('scheduleDate'),
          location: fd.get('location').trim(),
          cost: Number(fd.get('cost')) || 0,
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Medical checkup diperbarui.' : 'Pemeriksaan ditambahkan.', 'success');
      },
    });
  }

  // ==================== 8. CHECKLIST DOKUMEN BERKAS ====================
  function renderDocuments(el) {
    const all = state.data.documents;
    const ready = all.filter((x) => x.status === 'Siap' || x.status === 'Diserahkan').length;
    const pct = all.length ? Math.round((ready / all.length) * 100) : 0;
    const statuses = ['Belum Ada', 'Proses', 'Siap', 'Diserahkan'];

    const list = all.filter((x) => {
      const q = state.ui.docSearch.toLowerCase();
      const matchQ = !q || x.title.toLowerCase().includes(q) || (x.pic || '').toLowerCase().includes(q) || (x.notes || '').toLowerCase().includes(q);
      const matchSide = !state.ui.docSideFilter || x.side === state.ui.docSideFilter;
      const matchSt = !state.ui.docStatusFilter || x.status === state.ui.docStatusFilter;
      return matchQ && matchSide && matchSt;
    });

    el.innerHTML = `
      <div class="checklist-progress-card" style="background:linear-gradient(135deg, var(--pastel-lavender-soft), var(--pastel-peach-soft)); border-color:var(--pastel-lavender);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:10px;">
          <div>
            <div style="font-weight:700; font-size:15.5px;">&#128196; Progres Dokumen &amp; Berkas Nikah</div>
            <div class="small muted">${ready} dari ${all.length} dokumen sudah Siap / Diserahkan</div>
          </div>
          <div style="font-size:22px; font-weight:800; color:var(--pastel-lavender-deep);">${pct}%</div>
        </div>
        <div class="progress-track lg">
          <div class="progress-fill lavender" style="width:${pct}%"></div>
        </div>
      </div>

      <div class="toolbar">
        <div class="toolbar-group">
          <input class="input search-input" id="doc-search" placeholder="Cari dokumen..." value="${esc(state.ui.docSearch)}" />
          <select class="select" id="doc-side">
            <option value="">Semua Pihak</option>
            <option value="Bersama" ${state.ui.docSideFilter === 'Bersama' ? 'selected' : ''}>Bersama</option>
            <option value="Pria" ${state.ui.docSideFilter === 'Pria' ? 'selected' : ''}>Pria (${esc(getGroomName())})</option>
            <option value="Wanita" ${state.ui.docSideFilter === 'Wanita' ? 'selected' : ''}>Wanita (${esc(getBrideName())})</option>
          </select>
          <select class="select" id="doc-status">
            <option value="">Semua Status</option>
            ${statuses.map((s) => `<option value="${s}" ${state.ui.docStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-add-doc">+ Tambah Dokumen</button>
      </div>

      ${list.length ? `
        <div class="checklist-list">
          ${list.map((d) => {
            const isDone = d.status === 'Siap' || d.status === 'Diserahkan';
            return `
              <div class="check-item ${isDone ? 'done' : ''}">
                <div class="check-left">
                  <button type="button" class="check-toggle ${isDone ? 'checked' : ''}" data-toggle-doc="${esc(d.id)}" title="Tandai siap/belum">${isDone ? '✓' : ''}</button>
                  <div style="min-width:0;">
                    <div class="check-title">${esc(d.title)}</div>
                    <div class="check-meta">
                      <span class="badge ${d.side === 'Pria' ? 'badge-sky' : d.side === 'Wanita' ? 'badge-rose' : 'badge-lavender'}">${esc(d.side || 'Bersama')}</span>
                      ${d.pic ? `<span>&#128100; PIC: ${esc(d.pic)}</span>` : ''}
                      ${d.dueDate ? `<span>&#128197; Target: ${formatDateID(d.dueDate)}</span>` : ''}
                    </div>
                    ${d.notes ? `<div class="small muted" style="margin-top:4px;">${esc(d.notes)}</div>` : ''}
                  </div>
                </div>
                <div class="check-right">
                  <select class="inline-select ${docBadgeClass(d.status)}" data-doc-status="${esc(d.id)}">
                    ${statuses.map((s) => `<option value="${s}" ${d.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                  <button class="btn-icon" data-edit-doc="${esc(d.id)}">&#9998;</button>
                  <button class="btn-icon del" data-del-doc="${esc(d.id)}">&#128465;</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : '<div class="card empty-state"><div class="emoji">&#128196;</div>Belum ada dokumen berkas.</div>'}
    `;

    $('#doc-search', el).addEventListener('input', (e) => { state.ui.docSearch = e.target.value; rerenderKeepFocus(renderDocuments, el, 'doc-search'); });
    $('#doc-side', el).addEventListener('change', (e) => { state.ui.docSideFilter = e.target.value; renderDocuments(el); });
    $('#doc-status', el).addEventListener('change', (e) => { state.ui.docStatusFilter = e.target.value; renderDocuments(el); });
    $('#btn-add-doc', el).addEventListener('click', () => openDocumentModal());
    $$('[data-toggle-doc]', el).forEach((b) => b.addEventListener('click', async () => {
      const item = all.find((x) => x.id === b.dataset.toggleDoc);
      if (!item) return;
      const next = (item.status === 'Siap' || item.status === 'Diserahkan') ? 'Belum Ada' : 'Siap';
      await upsertItem('documents', Object.assign({}, item, { status: next }));
    }));
    $$('[data-doc-status]', el).forEach((sel) => sel.addEventListener('change', async () => {
      const item = all.find((x) => x.id === sel.dataset.docStatus);
      if (!item) return;
      await upsertItem('documents', Object.assign({}, item, { status: sel.value }));
      toast(`Status dokumen → ${sel.value}`, 'success');
    }));
    $$('[data-edit-doc]', el).forEach((b) => b.addEventListener('click', () => {
      const item = all.find((x) => x.id === b.dataset.editDoc);
      if (item) openDocumentModal(item);
    }));
    $$('[data-del-doc]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus dokumen dari checklist?')) {
        await deleteItem('documents', b.dataset.delDoc);
        toast('Dokumen dihapus.', 'success');
      }
    }));
  }

  function openDocumentModal(item = null) {
    openModal({
      title: item ? 'Edit Dokumen Berkas' : 'Tambah Dokumen Berkas',
      body: `
        <form id="m-doc-form">
          <div class="form-group">
            <label class="form-label">Nama Dokumen / Berkas *</label>
            <input class="input" name="title" required value="${esc(item ? item.title : '')}" placeholder="Contoh: Surat Pengantar N1–N4" />
          </div>
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">Pihak Terkait</label>
              <select class="select" name="side">
                <option value="Bersama" ${item && item.side === 'Bersama' ? 'selected' : ''}>Bersama</option>
                <option value="Pria" ${item && item.side === 'Pria' ? 'selected' : ''}>Pria (${esc(getGroomName())})</option>
                <option value="Wanita" ${item && item.side === 'Wanita' ? 'selected' : ''}>Wanita (${esc(getBrideName())})</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">PIC</label>
              <input class="input" name="pic" value="${esc(item ? item.pic : 'Bersama')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Status</label>
              <select class="select" name="status">
                ${['Belum Ada', 'Proses', 'Siap', 'Diserahkan'].map((s) => `<option value="${s}" ${item && item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Target Tanggal Siap</label>
            <input class="input" type="date" name="dueDate" value="${esc(item ? item.dueDate : '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan (Jumlah rangkap, lokasi urus, dll)</label>
            <textarea class="textarea" name="notes">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan',
      onSubmit: async () => {
        const form = $('#m-doc-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('documents', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          title: fd.get('title').trim(),
          side: fd.get('side'),
          pic: fd.get('pic').trim(),
          status: fd.get('status'),
          dueDate: fd.get('dueDate'),
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Dokumen diperbarui.' : 'Dokumen ditambahkan.', 'success');
      },
    });
  }

  // ==================== 9. SESERAHAN ====================
  function renderSeserahan(el) {
    const all = state.data.seserahan || [];
    const m = computeMetrics();
    const categories = getSettingsList('seserahanCategories', [
      'Perlengkapan Ibadah', 'Fashion & Busana', 'Kosmetik & Skincare',
      'Parfum & Perawatan', 'Sepatu & Tas', 'Perhiasan',
      'Makanan & Kue', 'Kotak & Dekor Seserahan', 'Lain-lain',
    ]);
    const statuses = ['Belum Dibeli', 'Dipesan', 'Sudah Dibeli', 'Siap Dihias'];
    const isBought = (st) => st === 'Sudah Dibeli' || st === 'Siap Dihias';
    const pct = all.length ? Math.round((m.sesDone / all.length) * 100) : 0;

    const list = all.filter((x) => {
      const q = state.ui.sesSearch.toLowerCase();
      const matchQ = !q || (x.name || '').toLowerCase().includes(q) || (x.category || '').toLowerCase().includes(q) || (x.notes || '').toLowerCase().includes(q);
      const matchCat = !state.ui.sesCatFilter || x.category === state.ui.sesCatFilter;
      const matchSt = !state.ui.sesStatusFilter || x.status === state.ui.sesStatusFilter;
      return matchQ && matchCat && matchSt;
    });

    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card peach">
          <div class="kpi-top"><span class="kpi-label">Progres Item</span><span class="kpi-icon">&#127873;</span></div>
          <div class="kpi-value">${m.sesDone}/${m.sesTotal} <span class="small muted" style="font-weight:500;">(${pct}%)</span></div>
          <div class="progress-track sm" style="margin-top:10px;">
            <div class="progress-fill peach" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="kpi-card lavender">
          <div class="kpi-top"><span class="kpi-label">Total Harga Seserahan</span><span class="kpi-icon">&#128176;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.sesTotalPrice)}</div>
          <div class="kpi-foot">${all.length} item tercatat</div>
        </div>
        <div class="kpi-card sage">
          <div class="kpi-top"><span class="kpi-label">Sudah Dibeli</span><span class="kpi-icon">&#9989;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.sesBoughtPrice)}</div>
          <div class="kpi-foot">Sudah Dibeli / Siap Dihias</div>
        </div>
        <div class="kpi-card rose">
          <div class="kpi-top"><span class="kpi-label">Sisa Belum Dibeli</span><span class="kpi-icon">&#128722;</span></div>
          <div class="kpi-value font-mono">${formatRupiah(m.sesRemainPrice)}</div>
          <div class="kpi-foot">Belum Dibeli / Dipesan</div>
        </div>
      </div>

      <div class="card">
        <div class="toolbar">
          <div class="toolbar-group">
            <input class="input search-input" id="ses-search" placeholder="Cari item seserahan..." value="${esc(state.ui.sesSearch)}" />
            <select class="select" id="ses-cat">
              <option value="">Semua Kategori</option>
              ${categories.map((c) => `<option value="${esc(c)}" ${state.ui.sesCatFilter === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
            </select>
            <select class="select" id="ses-status">
              <option value="">Semua Status</option>
              ${statuses.map((s) => `<option value="${s}" ${state.ui.sesStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-soft btn-sm" id="btn-export-ses">&#128229; Export CSV</button>
            <button class="btn btn-primary btn-sm" id="btn-add-ses">+ Tambah Item</button>
          </div>
        </div>

        ${list.length ? `
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:42px;"></th>
                  <th>Item Seserahan</th>
                  <th>Kategori</th>
                  <th class="text-right">Harga</th>
                  <th>Link Pembelian</th>
                  <th>Status</th>
                  <th class="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((s) => {
                  const bought = isBought(s.status);
                  const link = safeUrl(s.purchaseUrl);
                  return `
                    <tr>
                      <td>
                        <button type="button" class="check-toggle ${bought ? 'checked' : ''}" data-toggle-ses="${esc(s.id)}" title="Tandai sudah dibeli / belum" style="margin-top:0;">${bought ? '✓' : ''}</button>
                      </td>
                      <td>
                        <div style="font-weight:600; ${bought ? 'color:var(--text-secondary);' : ''}">${esc(s.name)}</div>
                        ${s.notes ? `<div class="small muted">${esc(s.notes)}</div>` : ''}
                      </td>
                      <td><span class="badge badge-peach">${esc(s.category || 'Lain-lain')}</span></td>
                      <td class="text-right font-mono" style="font-weight:700; white-space:nowrap;">${formatRupiah(s.price)}</td>
                      <td>
                        ${link
                          ? `<a class="btn btn-soft btn-sm" href="${esc(link)}" target="_blank" rel="noopener noreferrer">Buka Link &#8599;</a>`
                          : '<span class="small muted">—</span>'}
                      </td>
                      <td>
                        <select class="inline-select ${seserahanBadgeClass(s.status)}" data-ses-status="${esc(s.id)}">
                          ${statuses.map((st) => `<option value="${st}" ${s.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                        </select>
                      </td>
                      <td class="text-right" style="white-space:nowrap;">
                        <button class="btn-icon" data-edit-ses="${esc(s.id)}" title="Edit">&#9998;</button>
                        <button class="btn-icon del" data-del-ses="${esc(s.id)}" title="Hapus">&#128465;</button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        ` : '<div class="empty-state"><div class="emoji">&#127873;</div>Belum ada item seserahan yang cocok. Klik <strong>+ Tambah Item</strong> untuk mulai membuat daftar.</div>'}
      </div>
    `;

    $('#ses-search', el).addEventListener('input', (e) => { state.ui.sesSearch = e.target.value; rerenderKeepFocus(renderSeserahan, el, 'ses-search'); });
    $('#ses-cat', el).addEventListener('change', (e) => { state.ui.sesCatFilter = e.target.value; renderSeserahan(el); });
    $('#ses-status', el).addEventListener('change', (e) => { state.ui.sesStatusFilter = e.target.value; renderSeserahan(el); });
    $('#btn-add-ses', el).addEventListener('click', () => openSeserahanModal());
    $('#btn-export-ses', el).addEventListener('click', () => {
      csvDownload('daftar-seserahan.csv', ['Item', 'Kategori', 'Harga', 'Status', 'Link Pembelian', 'Catatan'],
        all.map((s) => [s.name, s.category, s.price, s.status, s.purchaseUrl, s.notes]));
    });
    $$('[data-toggle-ses]', el).forEach((b) => b.addEventListener('click', async () => {
      const item = all.find((x) => x.id === b.dataset.toggleSes);
      if (!item) return;
      const next = isBought(item.status) ? 'Belum Dibeli' : 'Sudah Dibeli';
      await upsertItem('seserahan', Object.assign({}, item, { status: next }));
    }));
    $$('[data-ses-status]', el).forEach((sel) => sel.addEventListener('change', async () => {
      const item = all.find((x) => x.id === sel.dataset.sesStatus);
      if (!item) return;
      await upsertItem('seserahan', Object.assign({}, item, { status: sel.value }));
      toast(`Status "${item.name}" → ${sel.value}`, 'success');
    }));
    $$('[data-edit-ses]', el).forEach((b) => b.addEventListener('click', () => {
      const item = all.find((x) => x.id === b.dataset.editSes);
      if (item) openSeserahanModal(item);
    }));
    $$('[data-del-ses]', el).forEach((b) => b.addEventListener('click', async () => {
      if (confirm('Hapus item seserahan ini?')) {
        await deleteItem('seserahan', b.dataset.delSes);
        toast('Item seserahan dihapus.', 'success');
      }
    }));
  }

  function openSeserahanModal(item = null) {
    const categories = getSettingsList('seserahanCategories', [
      'Perlengkapan Ibadah', 'Fashion & Busana', 'Kosmetik & Skincare',
      'Parfum & Perawatan', 'Sepatu & Tas', 'Perhiasan',
      'Makanan & Kue', 'Kotak & Dekor Seserahan', 'Lain-lain',
    ]);
    const statuses = ['Belum Dibeli', 'Dipesan', 'Sudah Dibeli', 'Siap Dihias'];
    openModal({
      title: item ? 'Edit Item Seserahan' : 'Tambah Item Seserahan',
      body: `
        <form id="m-ses-form">
          <div class="form-group">
            <label class="form-label">Nama Item Seserahan *</label>
            <input class="input" name="name" required value="${esc(item ? item.name : '')}" placeholder="Contoh: Seperangkat Alat Sholat" />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Kategori</label>
              <select class="select" name="category">
                ${categories.map((c) => `<option value="${esc(c)}" ${item && item.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Status Pembelian</label>
              <select class="select" name="status">
                ${statuses.map((s) => `<option value="${s}" ${item && item.status === s ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Harga (Rp) *</label>
            <input class="input font-mono" type="number" name="price" min="0" step="1" required value="${esc(item ? item.price : '')}" placeholder="850000" />
          </div>
          <div class="form-group">
            <label class="form-label">Link Pembelian (Shopee / Tokopedia / Web)</label>
            <input class="input" name="purchaseUrl" value="${esc(item ? item.purchaseUrl : '')}" placeholder="https://shopee.co.id/..." />
          </div>
          <div class="form-group">
            <label class="form-label">Catatan (Warna, ukuran, toko, dll)</label>
            <textarea class="textarea" name="notes" placeholder="Opsional">${esc(item ? item.notes : '')}</textarea>
          </div>
        </form>
      `,
      submitText: item ? 'Simpan Perubahan' : 'Tambahkan Item',
      onSubmit: async () => {
        const form = $('#m-ses-form');
        if (!form.reportValidity()) return false;
        const fd = new FormData(form);
        await upsertItem('seserahan', {
          id: item ? item.id : undefined,
          createdAt: item ? item.createdAt : undefined,
          name: fd.get('name').trim(),
          category: fd.get('category'),
          status: fd.get('status'),
          price: Number(fd.get('price')) || 0,
          purchaseUrl: fd.get('purchaseUrl').trim(),
          notes: fd.get('notes').trim(),
        });
        toast(item ? 'Item seserahan diperbarui.' : 'Item seserahan ditambahkan.', 'success');
      },
    });
  }

  // ==================== PENGATURAN, PIN & LINK BERBAGI PASANGAN ====================
  function openSettingsModal() {
    const s = state.data.settings || {};
    const baseUrl = window.location.origin === 'null' ? window.location.href.split('?')[0] : `${window.location.origin}${window.location.pathname}`;
    const shareLink = state.mode === 'live'
      ? `${baseUrl}?api=${encodeURIComponent(state.apiUrl)}&token=${encodeURIComponent(state.token)}`
      : '';

    openModal({
      title: 'Pengaturan & Akses Pasangan',
      large: true,
      body: `
        <form id="m-settings-form">
          <div class="form-row-3">
            <div class="form-group">
              <label class="form-label">Judul Pasangan</label>
              <input class="input" name="coupleTitle" value="${esc(s.coupleTitle || '')}" placeholder="Raka & Nisa" />
            </div>
            <div class="form-group">
              <label class="form-label">Nama Pria</label>
              <input class="input" name="groomName" value="${esc(s.groomName || 'Pria')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Nama Wanita</label>
              <input class="input" name="brideName" value="${esc(s.brideName || 'Wanita')}" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Tanggal Pernikahan (Hari-H)</label>
            <input class="input" type="date" name="weddingDate" value="${esc(s.weddingDate || '')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Kategori Tamu (pisahkan dengan koma)</label>
            <input class="input" name="guestCategories" value="${esc(getSettingsList('guestCategories', ['Keluarga Inti', 'Keluarga Besar', 'Teman Sekolah/Kuliah', 'Rekan Kerja', 'Tetangga', 'VIP', 'Lainnya']).join(', '))}" />
          </div>
          <div class="form-group">
            <label class="form-label">Kategori Anggaran (pisahkan dengan koma)</label>
            <input class="input" name="budgetCategories" value="${esc(getSettingsList('budgetCategories', ['Venue & Catering', 'Dekorasi', 'MUA & Busana', 'Dokumentasi', 'Wedding Organizer', 'Undangan & Souvenir', 'Cincin & Seserahan', 'Hiburan & MC', 'Administrasi', 'Lain-lain']).join(', '))}" />
          </div>
          <div class="form-group">
            <label class="form-label">Kategori Seserahan (pisahkan dengan koma)</label>
            <input class="input" name="seserahanCategories" value="${esc(getSettingsList('seserahanCategories', ['Perlengkapan Ibadah', 'Fashion & Busana', 'Kosmetik & Skincare', 'Parfum & Perawatan', 'Sepatu & Tas', 'Perhiasan', 'Makanan & Kue', 'Kotak & Dekor Seserahan', 'Lain-lain']).join(', '))}" />
          </div>
          <div style="text-align:right; margin-bottom:18px;">
            <button type="submit" class="btn btn-primary btn-sm">Simpan Profil &amp; Kategori</button>
          </div>
        </form>

        <hr style="border:none; border-top:1px dashed var(--border-strong); margin:16px 0;" />

        <h4 style="margin:0 0 10px; font-size:14.5px;">&#128279; Link Berbagi &amp; Token Pasangan</h4>
        ${state.mode === 'live' ? `
          <div class="share-box">
            <div class="small"><strong>Link Akses Langsung (Token):</strong> Bagikan link ini secara pribadi ke pasangan agar bisa membuka aplikasi langsung tanpa mengetik ulang URL &amp; PIN.</div>
            <div class="code-line" id="share-link-text">${esc(shareLink)}</div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <button type="button" class="btn btn-sky btn-sm" id="btn-copy-share">Salin Link Pasangan</button>
              <button type="button" class="btn btn-soft btn-sm" id="btn-rotate-token">Putar / Ganti Token Baru</button>
            </div>
          </div>
        ` : `
          <div class="auth-hint" style="margin-top:0; margin-bottom:14px;">
            Anda sedang dalam <strong>Mode Demo Lokal</strong>. Hubungkan ke Google Sheets Live (<code>Code.gs</code>) agar data tersinkron real-time dengan HP pasangan dan Link Berbagi Ber-Token aktif.
          </div>
        `}

        <h4 style="margin:0 0 10px; font-size:14.5px;">&#128272; Ganti PIN Akses Bersama</h4>
        <div class="form-row">
          <div class="form-group">
            <input class="input" type="password" inputmode="numeric" id="new-pin-input" maxlength="12" placeholder="PIN baru (4–12 karakter)" />
          </div>
          <div class="form-group" style="display:flex; gap:8px; align-items:center;">
            <button type="button" class="btn btn-soft btn-sm" id="btn-change-pin">Perbarui PIN</button>
            ${state.mode === 'demo' ? `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-reset-demo">Reset Demo</button>` : ''}
          </div>
        </div>
      `,
      hideFooter: true,
      onOpen: (close) => {
        $('#m-settings-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const toArr = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
          await saveSettingsData({
            coupleTitle: fd.get('coupleTitle').trim(),
            groomName: fd.get('groomName').trim() || 'Pria',
            brideName: fd.get('brideName').trim() || 'Wanita',
            weddingDate: fd.get('weddingDate'),
            guestCategories: toArr(fd.get('guestCategories')),
            budgetCategories: toArr(fd.get('budgetCategories')),
            seserahanCategories: toArr(fd.get('seserahanCategories')),
          });
          toast('Pengaturan profil & kategori disimpan.', 'success');
          close();
        });

        const copyBtn = $('#btn-copy-share');
        if (copyBtn) copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText($('#share-link-text').textContent);
            toast('Link berbagi berhasil disalin!', 'success');
          } catch (e) {
            toast('Gagal menyalin otomatis, silakan salin teks link secara manual.', 'error');
          }
        });

        const rotBtn = $('#btn-rotate-token');
        if (rotBtn) rotBtn.addEventListener('click', async () => {
          if (!confirm('Buat token baru? Link lama yang pernah dibagikan tidak akan bisa dipakai lagi.')) return;
          try {
            const res = await apiCall({ action: 'rotateToken' });
            state.token = res.token;
            saveSession();
            const newLink = `${baseUrl}?api=${encodeURIComponent(state.apiUrl)}&token=${encodeURIComponent(state.token)}`;
            $('#share-link-text').textContent = newLink;
            toast('Token baru dibuat! Link lama sudah tidak berlaku.', 'success');
          } catch (err) {
            toast(err.message, 'error');
          }
        });

        $('#btn-change-pin').addEventListener('click', async () => {
          const newPin = $('#new-pin-input').value.trim();
          if (newPin.length < 4 || newPin.length > 12) {
            toast('PIN harus terdiri dari 4 hingga 12 karakter.', 'error');
            return;
          }
          if (state.mode === 'demo') {
            const auth = await ensureDemoAuth();
            auth.pinHash = await hashPinDemo(newPin);
            localStorage.setItem(LS_DEMO_AUTH, JSON.stringify(auth));
            $('#new-pin-input').value = '';
            toast('PIN Mode Demo berhasil diperbarui.', 'success');
          } else {
            try {
              const res = await apiCall({ action: 'changePin', newPin, rotateToken: false });
              if (res.token) { state.token = res.token; saveSession(); }
              $('#new-pin-input').value = '';
              toast('PIN bersama berhasil diperbarui!', 'success');
            } catch (err) {
              toast(err.message, 'error');
            }
          }
        });

        const resetBtn = $('#btn-reset-demo');
        if (resetBtn) resetBtn.addEventListener('click', () => {
          if (!confirm('Kembalikan seluruh data Demo Lokal ke contoh awal?')) return;
          state.data = createDefaultDemoData();
          saveDemoData();
          renderAll();
          close();
          toast('Data demo di-reset ke awal.', 'success');
        });
      },
    });
  }

  // ==================== MODAL HELPER ====================
  function openModal({ title, body, submitText = 'Simpan', onSubmit, onOpen, large = false, hideFooter = false, extraLeftHtml = '' }) {
    const root = $('#modal-root');
    root.classList.remove('hidden');
    root.innerHTML = `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal ${large ? 'modal-lg' : ''}" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3 class="modal-title">${esc(title)}</h3>
            <button type="button" class="btn-icon" id="modal-close-x" aria-label="Tutup">&#10005;</button>
          </div>
          <div class="modal-body">${body}</div>
          ${hideFooter ? '' : `
            <div class="modal-footer" style="justify-content:space-between;">
              <div>${extraLeftHtml}</div>
              <div style="display:flex; gap:8px;">
                <button type="button" class="btn btn-soft" id="modal-cancel">Batal</button>
                <button type="button" class="btn btn-primary" id="modal-submit">${esc(submitText)}</button>
              </div>
            </div>
          `}
        </div>
      </div>
    `;

    const close = () => {
      root.classList.add('hidden');
      root.innerHTML = '';
    };

    $('#modal-close-x').addEventListener('click', close);
    $('#modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') close(); });
    if (!hideFooter) {
      $('#modal-cancel').addEventListener('click', close);
      $('#modal-submit').addEventListener('click', async () => {
        const btn = $('#modal-submit');
        btn.disabled = true;
        try {
          const res = onSubmit ? await onSubmit() : undefined;
          if (res !== false) close();
        } catch (err) {
          // Toast sudah ditampilkan di adapter
        } finally {
          if (document.body.contains(btn)) btn.disabled = false;
        }
      });
    }
    if (onOpen) onOpen(close);
  }

  // ==================== BADGE HELPERS ====================
  function statusBadgeClass(st) {
    if (st === 'Selesai') return 'badge-sage';
    if (st === 'Berjalan') return 'badge-sky';
    if (st === 'Tertunda') return 'badge-peach';
    return 'badge-muted';
  }

  function vendorStatusBadge(st) {
    if (st === 'Lunas') return 'badge-sage';
    if (st === 'Booking') return 'badge-sky';
    if (st === 'Negosiasi') return 'badge-butter';
    return 'badge-muted';
  }

  function rsvpBadgeClass(rsvp) {
    if (rsvp === 'Hadir') return 'badge-sage';
    if (rsvp === 'Terkirim') return 'badge-sky';
    if (rsvp === 'Ragu') return 'badge-butter';
    if (rsvp === 'Tidak Hadir') return 'badge-danger';
    return 'badge-muted';
  }

  function guestCatBadge(cat) {
    const c = String(cat || '').toLowerCase();
    if (c.includes('keluarga')) return 'badge-rose';
    if (c.includes('vip')) return 'badge-butter';
    if (c.includes('kerja')) return 'badge-sky';
    if (c.includes('teman')) return 'badge-lavender';
    if (c.includes('tetangga')) return 'badge-sage';
    return 'badge-muted';
  }

  function medBadgeClass(st) {
    if (st === 'Selesai') return 'badge-sage';
    if (st === 'Terjadwal') return 'badge-sky';
    return 'badge-muted';
  }

  function docBadgeClass(st) {
    if (st === 'Diserahkan') return 'badge-sage';
    if (st === 'Siap') return 'badge-sky';
    if (st === 'Proses') return 'badge-butter';
    return 'badge-muted';
  }

  function seserahanBadgeClass(st) {
    if (st === 'Siap Dihias') return 'badge-sage';
    if (st === 'Sudah Dibeli') return 'badge-sky';
    if (st === 'Dipesan') return 'badge-butter';
    return 'badge-muted';
  }

  // ==================== INISIALISASI EVENT ====================
  function init() {
    $('#tab-mode-live').addEventListener('click', () => setAuthMode('live'));
    $('#tab-mode-demo').addEventListener('click', () => setAuthMode('demo'));
    $('#auth-form').addEventListener('submit', handleAuthSubmit);
    $('#pin-toggle-btn').addEventListener('click', () => {
      const inp = $('#auth-pin');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    $$('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $('#menu-btn').addEventListener('click', () => {
      $('#sidebar').classList.toggle('open');
      $('#sidebar-overlay').classList.toggle('open');
    });
    $('#sidebar-overlay').addEventListener('click', () => {
      $('#sidebar').classList.remove('open');
      $('#sidebar-overlay').classList.remove('open');
    });

    $('#btn-sync').addEventListener('click', () => loadAllData(true));
    $('#btn-open-settings').addEventListener('click', openSettingsModal);
    $('#btn-logout').addEventListener('click', logout);

    tryAutoLogin();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
