/**
 * Wedding Planner API — Google Apps Script Backend
 * =================================================
 * Cara pakai singkat:
 * 1. Buat Google Sheet baru di Google Drive Anda.
 * 2. Klik menu: Extensions (Ekstensi) -> Apps Script.
 * 3. Hapus isi default di Code.gs, lalu tempel seluruh isi file ini.
 * 4. Simpan (Ctrl/Cmd + S).
 * 5. Pilih fungsi `setupSheets` di toolbar atas, lalu klik Run (Jalankan).
 *    - Berikan izin saat diminta.
 *    - Setelah selesai, semua tab & data contoh otomatis dibuat.
 * 6. Klik Deploy -> New deployment -> pilih tipe "Web app":
 *    - Execute as: Me (Saya)
 *    - Who has access: Anyone (Siapa saja)  <-- aman karena API wajib PIN/Token
 * 7. Salin Web App URL (berakhiran /exec) dan masukkan ke aplikasi HTML Anda.
 *
 * Keamanan:
 * - PIN disimpan dalam bentuk hash SHA-256 di Script Properties (`PIN_HASH`).
 * - Token akses acak disimpan di Script Properties (`ACCESS_TOKEN`).
 * - Setiap permintaan baca/tulis data wajib menyertakan token yang valid.
 */

// === KONFIGURASI AWAL ===
// Jika script dipasang terpisah dari Sheet, isi ID Spreadsheet di bawah ini.
// Jika dipasang lewat Extensions -> Apps Script di dalam Sheet, biarkan kosong ''.
const SPREADSHEET_ID = '';

// PIN default saat pertama kali setup (ganti setelah login melalui menu Pengaturan!)
const DEFAULT_PIN = '123456';

// Nama-nama tab di Google Sheet
const SHEETS = {
  SETTINGS: 'Settings',
  BUDGET_PLAN: 'Anggaran_Rencana',
  BUDGET_TX: 'Anggaran_Transaksi',
  TIMELINE: 'Timeline',
  SAVINGS: 'Tabungan',
  GUESTS: 'Tamu',
  VENDORS: 'Vendor',
  MEDICAL: 'Medical_Checkup',
  DOCUMENTS: 'Dokumen_Berkas',
  SESERAHAN: 'Seserahan',
};

// Definisi kolom tiap tab (urutan header di baris 1)
const SCHEMAS = {
  [SHEETS.SETTINGS]: ['key', 'value', 'updatedAt'],
  [SHEETS.BUDGET_PLAN]: ['id', 'category', 'name', 'targetAmount', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.BUDGET_TX]: ['id', 'planId', 'date', 'amount', 'payer', 'description', 'createdAt', 'updatedAt'],
  [SHEETS.TIMELINE]: ['id', 'title', 'category', 'pic', 'startDate', 'endDate', 'progress', 'status', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.SAVINGS]: ['id', 'date', 'owner', 'amount', 'method', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.GUESTS]: ['id', 'side', 'name', 'category', 'pax', 'phone', 'rsvp', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.VENDORS]: ['id', 'name', 'category', 'contactName', 'phone', 'instagram', 'priceRange', 'pricelistUrl', 'status', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.MEDICAL]: ['id', 'title', 'subject', 'scheduleDate', 'location', 'cost', 'status', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.DOCUMENTS]: ['id', 'title', 'side', 'pic', 'dueDate', 'status', 'notes', 'createdAt', 'updatedAt'],
  [SHEETS.SESERAHAN]: ['id', 'name', 'category', 'price', 'status', 'purchaseUrl', 'notes', 'createdAt', 'updatedAt'],
};

// Map kunci pendek dari frontend -> nama tab Google Sheet
const COLLECTION_MAP = {
  budgetPlan: SHEETS.BUDGET_PLAN,
  budgetTx: SHEETS.BUDGET_TX,
  timeline: SHEETS.TIMELINE,
  savings: SHEETS.SAVINGS,
  guests: SHEETS.GUESTS,
  vendors: SHEETS.VENDORS,
  medical: SHEETS.MEDICAL,
  documents: SHEETS.DOCUMENTS,
  seserahan: SHEETS.SESERAHAN,
};

// Kolom yang diperlakukan sebagai angka saat membaca/menulis
const NUMERIC_FIELDS = {
  [SHEETS.BUDGET_PLAN]: ['targetAmount'],
  [SHEETS.BUDGET_TX]: ['amount'],
  [SHEETS.TIMELINE]: ['progress'],
  [SHEETS.SAVINGS]: ['amount'],
  [SHEETS.GUESTS]: ['pax'],
  [SHEETS.MEDICAL]: ['cost'],
  [SHEETS.SESERAHAN]: ['price'],
};

// === FUNGSI SETUP OTOMATIS (JALANKAN SEKALI) ===
function setupSheets() {
  const ss = getSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const now = new Date().toISOString();

  // Pastikan konfigurasi PIN & Token tersedia
  if (!props.getProperty('PIN_HASH')) {
    props.setProperty('PIN_HASH', hashText(DEFAULT_PIN));
  }
  if (!props.getProperty('ACCESS_TOKEN')) {
    props.setProperty('ACCESS_TOKEN', generateToken());
  }

  // Warna pastel lembut untuk header tiap tab
  const headerColors = {
    [SHEETS.SETTINGS]: '#E8E3F5',
    [SHEETS.BUDGET_PLAN]: '#FDE8EC',
    [SHEETS.BUDGET_TX]: '#FCE4EC',
    [SHEETS.TIMELINE]: '#E3F2FD',
    [SHEETS.SAVINGS]: '#E6F4EA',
    [SHEETS.GUESTS]: '#FFF3E0',
    [SHEETS.VENDORS]: '#F3E5F5',
    [SHEETS.MEDICAL]: '#E0F7FA',
    [SHEETS.DOCUMENTS]: '#F9FBE7',
    [SHEETS.SESERAHAN]: '#FCE8D5',
  };

  Object.keys(SCHEMAS).forEach(function (sheetName) {
    let sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
    }
    const headers = SCHEMAS[sheetName];
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground(headerColors[sheetName] || '#F3F4F6')
        .setFontColor('#334155');
      sh.setFrozenRows(1);
    }
  });

  // Hapus sheet kosong default 'Sheet1' bila sudah ada tab lain
  const defaultSheet = ss.getSheetByName('Sheet1');
  if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
    ss.deleteSheet(defaultSheet);
  }

  // Isi settings awal jika kosong
  const settingsSheet = ss.getSheetByName(SHEETS.SETTINGS);
  if (settingsSheet.getLastRow() <= 1) {
    const defaultSettings = {
      coupleTitle: 'Raka & Nisa',
      groomName: 'Raka',
      brideName: 'Nisa',
      weddingDate: futureDateStr(180),
      savingsTargetMode: 'budget', // 'budget' | 'manual'
      savingsTargetManual: '150000000',
      budgetCategories: JSON.stringify([
        'Venue & Catering',
        'Dekorasi',
        'MUA & Busana',
        'Dokumentasi',
        'Wedding Organizer',
        'Undangan & Souvenir',
        'Cincin & Seserahan',
        'Hiburan & MC',
        'Administrasi',
        'Lain-lain',
      ]),
      guestCategories: JSON.stringify([
        'Keluarga Inti',
        'Keluarga Besar',
        'Teman Sekolah/Kuliah',
        'Rekan Kerja',
        'Tetangga',
        'VIP',
        'Lainnya',
      ]),
      vendorCategories: JSON.stringify([
        'Venue',
        'Catering',
        'Dekorasi',
        'MUA & Attire',
        'Fotografi & Video',
        'Wedding Organizer',
        'MC & Entertainment',
        'Undangan & Souvenir',
        'Lain-lain',
      ]),
      seserahanCategories: JSON.stringify([
        'Perlengkapan Ibadah',
        'Fashion & Busana',
        'Kosmetik & Skincare',
        'Parfum & Perawatan',
        'Sepatu & Tas',
        'Perhiasan',
        'Makanan & Kue',
        'Kotak & Dekor Seserahan',
        'Lain-lain',
      ]),
    };

    const rows = Object.keys(defaultSettings).map(function (k) {
      return [k, defaultSettings[k], now];
    });
    settingsSheet.getRange(2, 1, rows.length, 3).setValues(rows);
  }

  // Seed data contoh ringan bila tab masih kosong agar tampilan awal langsung hidup
  seedIfEmpty(ss, SHEETS.BUDGET_PLAN, [
    { id: 'bp-1', category: 'Venue & Catering', name: 'Sewa Gedung & Catering (400 pax)', targetAmount: 75000000, notes: 'Termasuk buffet & pondokan', createdAt: now, updatedAt: now },
    { id: 'bp-2', category: 'Dekorasi', name: 'Dekorasi Pelaminan & Akad', targetAmount: 22000000, notes: 'Tema putih pastel floral', createdAt: now, updatedAt: now },
    { id: 'bp-3', category: 'MUA & Busana', name: 'Rias Pengantin & Sewa Busana', targetAmount: 16000000, notes: 'Termasuk orang tua & akad', createdAt: now, updatedAt: now },
    { id: 'bp-4', category: 'Dokumentasi', name: 'Foto, Video & Album', targetAmount: 12000000, notes: 'Liputan akad & resepsi', createdAt: now, updatedAt: now },
    { id: 'bp-5', category: 'Wedding Organizer', name: 'Jasa WO Hari-H', targetAmount: 9000000, notes: 'Full team 6 orang', createdAt: now, updatedAt: now },
    { id: 'bp-6', category: 'Undangan & Souvenir', name: 'Undangan Digital, Cetak & Souvenir', targetAmount: 8000000, notes: '250 pcs souvenir', createdAt: now, updatedAt: now },
    { id: 'bp-7', category: 'Cincin & Seserahan', name: 'Cincin Kawin & Kotak Seserahan', targetAmount: 14000000, notes: 'Sepasang emas putih', createdAt: now, updatedAt: now },
    { id: 'bp-8', category: 'Administrasi', name: 'Biaya KUA, Medis & Berkas', targetAmount: 3000000, notes: 'Pendaftaran & checkup', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.BUDGET_TX, [
    { id: 'tx-1', planId: 'bp-1', date: pastDateStr(25), amount: 15000000, payer: 'Bersama', description: 'DP Booking Gedung & Catering', createdAt: now, updatedAt: now },
    { id: 'tx-2', planId: 'bp-4', date: pastDateStr(15), amount: 3000000, payer: 'Pria', description: 'DP Fotografer', createdAt: now, updatedAt: now },
    { id: 'tx-3', planId: 'bp-3', date: pastDateStr(8), amount: 4000000, payer: 'Wanita', description: 'DP MUA & Kebaya', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.TIMELINE, [
    { id: 'tl-1', title: 'Riset & Booking Venue', category: 'Venue', pic: 'Bersama', startDate: pastDateStr(30), endDate: futureDateStr(5), progress: 85, status: 'Berjalan', notes: 'Survey 3 gedung utama', createdAt: now, updatedAt: now },
    { id: 'tl-2', title: 'Pilih & DP WO, MUA, Dokumentasi', category: 'Vendor', pic: 'Bersama', startDate: pastDateStr(15), endDate: futureDateStr(30), progress: 50, status: 'Berjalan', notes: 'Bandingkan pricelist dulu', createdAt: now, updatedAt: now },
    { id: 'tl-3', title: 'Medical Checkup Pra-Nikah', category: 'Kesehatan', pic: 'Bersama', startDate: futureDateStr(20), endDate: futureDateStr(45), progress: 0, status: 'Belum Mulai', notes: 'Jadwalkan di lab/puskesmas', createdAt: now, updatedAt: now },
    { id: 'tl-4', title: 'Urus Surat N1–N4 & Daftar KUA', category: 'Administrasi', pic: 'Pria', startDate: futureDateStr(75), endDate: futureDateStr(120), progress: 0, status: 'Belum Mulai', notes: 'Siapkan berkas kedua pihak', createdAt: now, updatedAt: now },
    { id: 'tl-5', title: 'Fitting Busana & Food Tasting', category: 'Persiapan', pic: 'Wanita', startDate: futureDateStr(110), endDate: futureDateStr(145), progress: 0, status: 'Belum Mulai', notes: 'Ajak keluarga inti', createdAt: now, updatedAt: now },
    { id: 'tl-6', title: 'Finalisasi Tamu & Sebar Undangan', category: 'Tamu', pic: 'Bersama', startDate: futureDateStr(135), endDate: futureDateStr(165), progress: 0, status: 'Belum Mulai', notes: 'Kirim digital & fisik', createdAt: now, updatedAt: now },
    { id: 'tl-7', title: 'Technical Meeting & Gladi Resik', category: 'Hari-H', pic: 'WO', startDate: futureDateStr(166), endDate: futureDateStr(178), progress: 0, status: 'Belum Mulai', notes: 'Koordinasi seluruh vendor', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.SAVINGS, [
    { id: 'sv-1', date: pastDateStr(45), owner: 'Pria', amount: 15000000, method: 'Transfer Rekening Bersama', notes: 'Tabungan awal bulan 1', createdAt: now, updatedAt: now },
    { id: 'sv-2', date: pastDateStr(40), owner: 'Wanita', amount: 12000000, method: 'Transfer Rekening Bersama', notes: 'Tabungan awal bulan 1', createdAt: now, updatedAt: now },
    { id: 'sv-3', date: pastDateStr(15), owner: 'Pria', amount: 8000000, method: 'Transfer Rekening Bersama', notes: 'Sisihan gaji bulan ini', createdAt: now, updatedAt: now },
    { id: 'sv-4', date: pastDateStr(12), owner: 'Wanita', amount: 7500000, method: 'Transfer Rekening Bersama', notes: 'Sisihan gaji & bonus', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.GUESTS, [
    { id: 'gm-1', side: 'Pria', name: 'Bpk. Hendra & Keluarga', category: 'Keluarga Inti', pax: 4, phone: '6281234567890', rsvp: 'Hadir', notes: 'Meja VIP A', createdAt: now, updatedAt: now },
    { id: 'gm-2', side: 'Pria', name: 'Dimas Pratama', category: 'Teman Sekolah/Kuliah', pax: 2, phone: '6281298765432', rsvp: 'Terkirim', notes: 'Teman SMA', createdAt: now, updatedAt: now },
    { id: 'gm-3', side: 'Wanita', name: 'Ibu Sari & Keluarga', category: 'Keluarga Besar', pax: 3, phone: '6281311223344', rsvp: 'Hadir', notes: 'Meja VIP B', createdAt: now, updatedAt: now },
    { id: 'gm-4', side: 'Wanita', name: 'Alya Putri', category: 'Rekan Kerja', pax: 1, phone: '6281355667788', rsvp: 'Belum Dikirim', notes: 'Tim desain', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.VENDORS, [
    { id: 'vn-1', name: 'Balai Kartini Pastel Hall', category: 'Venue', contactName: 'Rina', phone: '628111222333', instagram: '@pastelhall.jkt', priceRange: 'Rp 70jt – 85jt (All-in)', pricelistUrl: '', status: 'Booking', notes: 'DP 15jt sudah masuk', createdAt: now, updatedAt: now },
    { id: 'vn-2', name: 'Senja Floral Decor', category: 'Dekorasi', contactName: 'Dita', phone: '628144455566', instagram: '@senjafloral', priceRange: 'Rp 18jt – 25jt', pricelistUrl: '', status: 'Negosiasi', notes: 'Cek portofolio outdoor & indoor', createdAt: now, updatedAt: now },
    { id: 'vn-3', name: 'Lumina Studio Photo', category: 'Fotografi & Video', contactName: 'Bagas', phone: '628177788899', instagram: '@luminastudio', priceRange: 'Rp 10jt – 15jt', pricelistUrl: '', status: 'Booking', notes: 'Include prewedding mini', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.MEDICAL, [
    { id: 'md-1', title: 'Cek Darah Lengkap & Golongan Darah', subject: 'Keduanya', scheduleDate: futureDateStr(25), location: 'Lab Prodia / Puskesmas', cost: 450000, status: 'Terjadwal', notes: 'Pastikan puasa bila perlu', createdAt: now, updatedAt: now },
    { id: 'md-2', title: 'Skrining Hepatitis B (HBsAg)', subject: 'Keduanya', scheduleDate: '', location: '', cost: 350000, status: 'Belum', notes: 'Direkomendasikan pra-nikah', createdAt: now, updatedAt: now },
    { id: 'md-3', title: 'Suntik TT (Tetanus Toxoid)', subject: 'Wanita', scheduleDate: '', location: 'Puskesmas', cost: 0, status: 'Belum', notes: 'Syarat administrasi KUA', createdAt: now, updatedAt: now },
    { id: 'md-4', title: 'Skrining HIV & Sifilis (VDRL)', subject: 'Keduanya', scheduleDate: '', location: '', cost: 400000, status: 'Belum', notes: 'Bisa satu paket pra-nikah', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.DOCUMENTS, [
    { id: 'dc-1', title: 'Fotokopi KTP & KK', side: 'Bersama', pic: 'Bersama', dueDate: futureDateStr(60), status: 'Siap', notes: 'Masing-masing 3 lembar', createdAt: now, updatedAt: now },
    { id: 'dc-2', title: 'Akta Kelahiran & Ijazah Terakhir', side: 'Bersama', pic: 'Bersama', dueDate: futureDateStr(60), status: 'Siap', notes: 'Bawa asli saat daftar', createdAt: now, updatedAt: now },
    { id: 'dc-3', title: 'Surat Pengantar RT/RW & Kelurahan (N1–N4)', side: 'Pria', pic: 'Pria', dueDate: futureDateStr(90), status: 'Belum Ada', notes: 'Urus sesuai domisili KTP', createdAt: now, updatedAt: now },
    { id: 'dc-4', title: 'Surat Pengantar RT/RW & Kelurahan (N1–N4)', side: 'Wanita', pic: 'Wanita', dueDate: futureDateStr(90), status: 'Belum Ada', notes: 'Urus sesuai domisili KTP', createdAt: now, updatedAt: now },
    { id: 'dc-5', title: 'Pas Foto Latar Biru 2x3 & 4x6', side: 'Bersama', pic: 'Bersama', dueDate: futureDateStr(80), status: 'Proses', notes: 'Masing-masing 5 lembar', createdAt: now, updatedAt: now },
    { id: 'dc-6', title: 'Surat Keterangan Sehat / Suntik TT', side: 'Wanita', pic: 'Wanita', dueDate: futureDateStr(95), status: 'Belum Ada', notes: 'Dari puskesmas', createdAt: now, updatedAt: now },
  ]);

  seedIfEmpty(ss, SHEETS.SESERAHAN, [
    { id: 'sr-1', name: 'Seperangkat Alat Sholat (Mukena, Sajadah, Al-Qur\'an)', category: 'Perlengkapan Ibadah', price: 850000, status: 'Sudah Dibeli', purchaseUrl: '', notes: 'Warna putih gading / sage pastel', createdAt: now, updatedAt: now },
    { id: 'sr-2', name: 'Paket Skincare Harian', category: 'Kosmetik & Skincare', price: 1200000, status: 'Dipesan', purchaseUrl: '', notes: 'Cek tanggal kedaluwarsa saat tiba', createdAt: now, updatedAt: now },
    { id: 'sr-3', name: 'Tas & Heels Warna Nude', category: 'Sepatu & Tas', price: 1500000, status: 'Belum Dibeli', purchaseUrl: '', notes: 'Ukuran sepatu 38', createdAt: now, updatedAt: now },
    { id: 'sr-4', name: 'Parfum Eau de Parfum', category: 'Parfum & Perawatan', price: 950000, status: 'Belum Dibeli', purchaseUrl: '', notes: 'Aroma floral lembut', createdAt: now, updatedAt: now },
    { id: 'sr-5', name: 'Sewa & Hias Box Akrilik Seserahan (7 Box)', category: 'Kotak & Dekor Seserahan', price: 1100000, status: 'Belum Dibeli', purchaseUrl: '', notes: 'Tema putih bunga pastel', createdAt: now, updatedAt: now },
  ]);

  Logger.log('SETUP SELESAI!');
  Logger.log('PIN Default: ' + DEFAULT_PIN);
  Logger.log('Access Token: ' + props.getProperty('ACCESS_TOKEN'));
}

// === FUNGSI RESET PIN DARURAT (BILA LUPA) ===
// Jalankan manual dari editor Apps Script bila lupa PIN.
function resetPinToDefault() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('PIN_HASH', hashText(DEFAULT_PIN));
  Logger.log('PIN berhasil di-reset ke: ' + DEFAULT_PIN);
}

// === HTTP ENTRY POINTS ===
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';
    return jsonResponse(handleRequest(action, params));
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let acquired = false;
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || '';

    // Kunci penulisan agar edit bersamaan dari HP pasangan tidak bentrok
    if (isWriteAction(action)) {
      acquired = lock.tryLock(10000);
      if (!acquired) {
        return jsonResponse({ ok: false, error: 'Server sedang sibuk memproses perubahan lain. Coba lagi sebentar.' });
      }
    }

    return jsonResponse(handleRequest(action, body));
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err.message || err) });
  } finally {
    if (acquired) {
      lock.releaseLock();
    }
  }
}

// === ROUTER UTAMA ===
function handleRequest(action, payload) {
  if (action === 'ping') {
    const settings = readSettings();
    return {
      ok: true,
      app: 'Wedding Planner API',
      version: '1.0.0',
      coupleTitle: settings.coupleTitle || 'Wedding Planner',
      serverTime: new Date().toISOString(),
    };
  }

  if (action === 'auth') {
    const props = PropertiesService.getScriptProperties();
    const storedHash = props.getProperty('PIN_HASH');
    const storedToken = props.getProperty('ACCESS_TOKEN');

    if (!storedHash || !storedToken) {
      return { ok: false, code: 'NOT_SETUP', error: 'Silakan jalankan fungsi setupSheets() di Apps Script terlebih dahulu.' };
    }

    const inputPin = String(payload.pin || '').trim();
    const inputToken = String(payload.token || '').trim();

    const pinValid = inputPin && hashText(inputPin) === storedHash;
    const tokenValid = inputToken && inputToken === storedToken;

    if (!pinValid && !tokenValid) {
      return { ok: false, code: 'UNAUTHORIZED', error: 'PIN atau token akses tidak valid.' };
    }

    const settings = readSettings();
    return {
      ok: true,
      token: storedToken,
      coupleTitle: settings.coupleTitle || 'Wedding Planner',
    };
  }

  // Semua aksi di bawah ini wajib menyertakan token yang valid
  if (!isAuthorized(payload.token)) {
    return { ok: false, code: 'UNAUTHORIZED', error: 'Sesi tidak valid atau token sudah diganti. Silakan login ulang.' };
  }

  switch (action) {
    case 'getAll': {
      return {
        ok: true,
        data: readAllData(),
        serverTime: new Date().toISOString(),
      };
    }

    case 'upsert': {
      const sheetName = COLLECTION_MAP[payload.collection];
      if (!sheetName) {
        return { ok: false, error: 'Koleksi tidak dikenali: ' + payload.collection };
      }
      const record = payload.record || {};
      const saved = upsertRecord(sheetName, record);
      return { ok: true, record: saved, serverTime: new Date().toISOString() };
    }

    case 'delete': {
      const sheetName = COLLECTION_MAP[payload.collection];
      if (!sheetName) {
        return { ok: false, error: 'Koleksi tidak dikenali: ' + payload.collection };
      }
      const deleted = deleteRecord(sheetName, String(payload.id || ''));
      return { ok: true, deleted: deleted, serverTime: new Date().toISOString() };
    }

    case 'saveSettings': {
      const updates = payload.settings || {};
      saveSettings(updates);
      return { ok: true, settings: readSettings(), serverTime: new Date().toISOString() };
    }

    case 'changePin': {
      const newPin = String(payload.newPin || '').trim();
      if (newPin.length < 4 || newPin.length > 12) {
        return { ok: false, error: 'PIN harus terdiri dari 4 hingga 12 karakter.' };
      }
      const props = PropertiesService.getScriptProperties();
      props.setProperty('PIN_HASH', hashText(newPin));
      let activeToken = props.getProperty('ACCESS_TOKEN');
      if (payload.rotateToken) {
        activeToken = generateToken();
        props.setProperty('ACCESS_TOKEN', activeToken);
      }
      return { ok: true, token: activeToken, message: 'PIN berhasil diperbarui.' };
    }

    case 'rotateToken': {
      const props = PropertiesService.getScriptProperties();
      const newToken = generateToken();
      props.setProperty('ACCESS_TOKEN', newToken);
      return { ok: true, token: newToken, message: 'Token link berbagi berhasil diperbarui. Link lama tidak berlaku lagi.' };
    }

    default:
      return { ok: false, error: 'Aksi tidak dikenali: ' + action };
  }
}

// === OPERASI DATA SHEET ===
function readAllData() {
  const result = { settings: readSettings() };
  Object.keys(COLLECTION_MAP).forEach(function (key) {
    result[key] = readSheetObjects(COLLECTION_MAP[key]);
  });
  return result;
}

function readSettings() {
  const sh = getSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  if (!sh || sh.getLastRow() <= 1) return {};
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  const out = {};
  values.forEach(function (row) {
    const key = String(row[0] || '').trim();
    if (!key) return;
    let val = row[1];
    if (typeof val === 'string' && (val.startsWith('[') || val.startsWith('{'))) {
      try {
        val = JSON.parse(val);
      } catch (e) {
        // Biarkan sebagai string
      }
    }
    out[key] = val;
  });
  return out;
}

function saveSettings(updates) {
  const sh = getSpreadsheet().getSheetByName(SHEETS.SETTINGS);
  const lastRow = sh.getLastRow();
  const existingMap = {};
  if (lastRow > 1) {
    const keys = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    keys.forEach(function (r, idx) {
      existingMap[String(r[0]).trim()] = idx + 2;
    });
  }

  const now = new Date().toISOString();
  Object.keys(updates).forEach(function (key) {
    const rawVal = updates[key];
    const storedVal = (typeof rawVal === 'object' && rawVal !== null) ? JSON.stringify(rawVal) : String(rawVal == null ? '' : rawVal);
    if (existingMap[key]) {
      sh.getRange(existingMap[key], 2, 1, 2).setValues([[storedVal, now]]);
    } else {
      sh.appendRow([key, storedVal, now]);
    }
  });
}

function readSheetObjects(sheetName) {
  const sh = getSpreadsheet().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return [];
  const headers = SCHEMAS[sheetName];
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
  const numFields = NUMERIC_FIELDS[sheetName] || [];

  return rows
    .filter(function (row) {
      return String(row[0] || '').trim() !== '';
    })
    .map(function (row) {
      const obj = {};
      headers.forEach(function (h, i) {
        let val = row[i];
        if (val instanceof Date) {
          val = Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
        } else if (numFields.indexOf(h) !== -1) {
          val = Number(val) || 0;
        } else {
          val = val == null ? '' : String(val);
        }
        obj[h] = val;
      });
      return obj;
    });
}

function upsertRecord(sheetName, record) {
  const sh = getSpreadsheet().getSheetByName(sheetName);
  const headers = SCHEMAS[sheetName];
  const numFields = NUMERIC_FIELDS[sheetName] || [];
  const now = new Date().toISOString();

  const id = String(record.id || '').trim() || generateId();
  let targetRow = -1;
  let existingCreatedAt = now;

  if (sh.getLastRow() > 1) {
    const idValues = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < idValues.length; i++) {
      if (String(idValues[i][0]).trim() === id) {
        targetRow = i + 2;
        const createdIdx = headers.indexOf('createdAt');
        if (createdIdx !== -1) {
          const prev = sh.getRange(targetRow, createdIdx + 1).getValue();
          if (prev) existingCreatedAt = prev instanceof Date ? prev.toISOString() : String(prev);
        }
        break;
      }
    }
  }

  const savedObj = {};
  const rowValues = headers.map(function (h) {
    let val;
    if (h === 'id') val = id;
    else if (h === 'createdAt') val = existingCreatedAt;
    else if (h === 'updatedAt') val = now;
    else if (numFields.indexOf(h) !== -1) val = Number(record[h]) || 0;
    else val = record[h] == null ? '' : String(record[h]);
    savedObj[h] = val;
    return val;
  });

  if (targetRow !== -1) {
    sh.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  } else {
    sh.appendRow(rowValues);
  }
  return savedObj;
}

function deleteRecord(sheetName, id) {
  if (!id) return false;
  const sh = getSpreadsheet().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return false;

  const idValues = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = idValues.length - 1; i >= 0; i--) {
    if (String(idValues[i][0]).trim() === id) {
      sh.deleteRow(i + 2);
      return true;
    }
  }
  return false;
}

function seedIfEmpty(ss, sheetName, items) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() > 1 || !items.length) return;
  const headers = SCHEMAS[sheetName];
  const rows = items.map(function (item) {
    return headers.map(function (h) {
      return item[h] == null ? '' : item[h];
    });
  });
  sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

// === HELPERS ===
function getSpreadsheet() {
  if (SPREADSHEET_ID) {
    return SpreadsheetApp.openById(SPREADSHEET_ID);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function isWriteAction(action) {
  return ['upsert', 'delete', 'saveSettings', 'changePin', 'rotateToken'].indexOf(action) !== -1;
}

function isAuthorized(token) {
  const storedToken = PropertiesService.getScriptProperties().getProperty('ACCESS_TOKEN');
  if (!storedToken || !token) return false;
  return String(token).trim() === storedToken;
}

function hashText(text) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text));
  return digest
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return v.toString(16).padStart(2, '0');
    })
    .join('');
}

function generateToken() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

function generateId() {
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function futureDateStr(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function pastDateStr(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
