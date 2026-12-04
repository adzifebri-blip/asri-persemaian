// Offline-first IndexedDB storage & automatic monthly rollover calculation engine

(function () {
  const DB_NAME = 'asri_persemaian_db';
  const DB_VERSION = 4;
  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        const upgradeTx = e.target.transaction;
        if (!db.objectStoreNames.contains('species')) {
          db.createObjectStore('species', { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains('transactions')) {
          const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
          txStore.createIndex('monthKey', 'monthKey', { unique: false });
          txStore.createIndex('nurseryId', 'nurseryId', { unique: false });
          txStore.createIndex('type', 'type', { unique: false });
          txStore.createIndex('batchId', 'batchId', { unique: false });
          txStore.createIndex('bedId', 'bedId', { unique: false });
        } else {
          const txStore = upgradeTx.objectStore('transactions');
          if (!txStore.indexNames.contains('type')) txStore.createIndex('type', 'type', { unique: false });
          if (!txStore.indexNames.contains('batchId')) txStore.createIndex('batchId', 'batchId', { unique: false });
          if (!txStore.indexNames.contains('bedId')) txStore.createIndex('bedId', 'bedId', { unique: false });
        }
        if (!db.objectStoreNames.contains('baseStocks')) {
          // key: `${nurseryId}__${species}` -> { key, nurseryId, species, baseMonth, qty }
          db.createObjectStore('baseStocks', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('beds')) {
          const bedStore = db.createObjectStore('beds', { keyPath: 'id' });
          bedStore.createIndex('nurseryId', 'nurseryId', { unique: false });
        }
        if (!db.objectStoreNames.contains('batches')) {
          const batchStore = db.createObjectStore('batches', { keyPath: 'id' });
          batchStore.createIndex('nurseryId', 'nurseryId', { unique: false });
          batchStore.createIndex('species', 'species', { unique: false });
        }
        if (!db.objectStoreNames.contains('maintenance')) {
          const maintStore = db.createObjectStore('maintenance', { keyPath: 'id' });
          maintStore.createIndex('monthKey', 'monthKey', { unique: false });
          maintStore.createIndex('nurseryId', 'nurseryId', { unique: false });
        }
        if (!db.objectStoreNames.contains('auditLogs')) {
          const auditStore = db.createObjectStore('auditLogs', { keyPath: 'id' });
          auditStore.createIndex('createdAt', 'createdAt', { unique: false });
          auditStore.createIndex('targetId', 'targetId', { unique: false });
        }
        if (!db.objectStoreNames.contains('sources')) {
          db.createObjectStore('sources', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('timesheets')) {
          const tsStore = db.createObjectStore('timesheets', { keyPath: 'id' });
          tsStore.createIndex('monthKey', 'monthKey', { unique: false });
          tsStore.createIndex('userId', 'userId', { unique: false });
          tsStore.createIndex('nurseryId', 'nurseryId', { unique: false });
        }
        if (!db.objectStoreNames.contains('monthlyReports')) {
          const repStore = db.createObjectStore('monthlyReports', { keyPath: 'id' });
          repStore.createIndex('monthKey', 'monthKey', { unique: false });
          repStore.createIndex('nurseryId', 'nurseryId', { unique: false });
          repStore.createIndex('status', 'status', { unique: false });
        }
      };
      req.onsuccess = (e) => {
        dbInstance = e.target.result;
        resolve(dbInstance);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function withStore(storeName, mode, fn) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, mode);
          const store = tx.objectStore(storeName);
          const result = fn(store);
          tx.oncomplete = () => resolve(result?._result ?? result);
          tx.onerror = () => reject(tx.error);
        })
    );
  }

  function getAll(storeName) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function getOne(storeName, key) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).get(key);
          req.onsuccess = () => resolve(req.result || null);
          req.onerror = () => reject(req.error);
        })
    );
  }

  function uid() {
    return 'tx_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  async function ensureSourcesSeeded() {
    const existing = await getAll('sources');
    if (existing.length) return;
    const sources = window.ASRI_DATA.SEED_SOURCES || [];
    if (!sources.length) return;
    await withStore('sources', 'readwrite', (store) => {
      sources.forEach((s) => store.put({ ...s, active: true }));
    });
  }

  async function createAutoSnapshot() {
    try {
      const json = await exportBackupJSON();
      localStorage.setItem('asri_auto_backup_latest', json);
      localStorage.setItem('asri_auto_backup_at', new Date().toISOString());
    } catch (_) {}
  }

  async function initSeedIfEmpty() {
    await ensureSourcesSeeded();
    const initialized = await getOne('meta', 'seeded_v3');
    if (initialized) {
      await createAutoSnapshot();
      return;
    }

    // Bersihkan seed v1 lama jika ada agar otomatis terisi data lengkap Nov 2026
    const db = await openDB();
    await Promise.all(
      ['species', 'transactions', 'baseStocks', 'meta'].map(
        (name) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(name, 'readwrite');
            tx.objectStore(name).clear();
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          })
      )
    );

    const { DEFAULT_SPECIES, SEED_MONTH, SEED_INITIAL_STOCKS, SEED_TRANSACTIONS } = window.ASRI_DATA;

    await withStore('species', 'readwrite', (store) => {
      DEFAULT_SPECIES.forEach((name, idx) => {
        store.put({ name, order: idx + 1, createdAt: new Date().toISOString() });
      });
    });

    await withStore('baseStocks', 'readwrite', (store) => {
      Object.entries(SEED_INITIAL_STOCKS).forEach(([nurseryId, speciesMap]) => {
        Object.entries(speciesMap).forEach(([species, qty]) => {
          store.put({
            key: `${nurseryId}__${species}`,
            nurseryId,
            species,
            baseMonth: SEED_MONTH,
            qty: Number(qty) || 0
          });
        });
      });
    });

    await withStore('transactions', 'readwrite', (store) => {
      SEED_TRANSACTIONS.forEach((item) => {
        const monthKey = item.date.slice(0, 7);
        store.put({
          id: uid(),
          ...item,
          monthKey,
          syncStatus: 'synced',
          createdAt: new Date().toISOString()
        });
      });
    });

    await withStore('meta', 'readwrite', (store) => {
      store.put({ key: 'seeded_v3', value: true });
    });
  }

  async function listSpecies(includeInactive = false) {
    const rows = await getAll('species');
    const filtered = includeInactive ? rows : rows.filter((s) => s.active !== false);
    return filtered.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  async function addSpecies(names) {
    const list = Array.isArray(names) ? names : [names];
    const clean = list.map((s) => s.trim()).filter(Boolean);
    if (!clean.length) return 0;
    const existing = new Set((await listSpecies(true)).map((s) => s.name.toLowerCase()));
    let added = 0;
    await withStore('species', 'readwrite', (store) => {
      clean.forEach((name) => {
        if (!existing.has(name.toLowerCase())) {
          existing.add(name.toLowerCase());
          store.put({
            name,
            category: 'Tanaman Hutan / Kayu',
            scientificName: '',
            nurseryScope: 'all',
            active: true,
            createdAt: new Date().toISOString()
          });
          added++;
        }
      });
    });
    return added;
  }

  async function saveSpeciesMeta({ name, category, scientificName, nurseryScope, active }, auditUser) {
    const cleanName = (name || '').trim();
    if (!cleanName) throw new Error('Nama jenis bibit wajib diisi.');
    const existing = await getOne('species', cleanName);
    const nextRec = {
      ...(existing || {}),
      name: cleanName,
      category: (category || existing?.category || 'Tanaman Hutan / Kayu').trim(),
      scientificName: (scientificName ?? existing?.scientificName ?? '').trim(),
      nurseryScope: nurseryScope || existing?.nurseryScope || 'all',
      active: active !== undefined ? Boolean(active) : existing?.active !== false,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await withStore('species', 'readwrite', (s) => s.put(nextRec));
    if (auditUser) {
      await addAuditLog({
        action: existing ? 'species_update' : 'species_create',
        targetType: 'species',
        targetId: cleanName,
        dataLabel: `Master Jenis Bibit: ${cleanName}`,
        beforeValue: existing ? `${existing.category || '-'} (${existing.active === false ? 'Nonaktif' : 'Aktif'})` : '-',
        afterValue: `${nextRec.category} (${nextRec.active ? 'Aktif' : 'Nonaktif'})`,
        userId: auditUser.username || '',
        userName: auditUser.name || '',
        reason: existing ? 'Pembaruan master data bibit' : 'Penambahan jenis bibit baru'
      });
    }
    return nextRec;
  }

  async function renameSpecies(oldName, newName, auditUser) {
    const oldClean = (oldName || '').trim();
    const newClean = (newName || '').trim();
    if (!oldClean || !newClean) throw new Error('Nama lama dan nama baru wajib diisi.');
    if (oldClean === newClean) return;
    const allSp = await listSpecies(true);
    if (allSp.some((s) => s.name.toLowerCase() === newClean.toLowerCase() && s.name !== oldClean)) {
      throw new Error(`Jenis bibit "${newClean}" sudah ada di Master Data.`);
    }
    const oldRec = await getOne('species', oldClean);
    if (!oldRec) throw new Error('Jenis bibit tidak ditemukan.');

    await withStore('species', 'readwrite', (s) => {
      s.delete(oldClean);
      s.put({ ...oldRec, name: newClean, updatedAt: new Date().toISOString() });
    });

    const [txs, bases, beds, batches, maints] = await Promise.all([
      getAll('transactions'),
      getAll('baseStocks'),
      getAll('beds'),
      getAll('batches'),
      getAll('maintenance')
    ]);
    const txUpd = txs.filter((t) => t.species === oldClean);
    if (txUpd.length) {
      await withStore('transactions', 'readwrite', (s) => txUpd.forEach((t) => s.put({ ...t, species: newClean })));
    }
    const baseUpd = bases.filter((b) => b.species === oldClean);
    if (baseUpd.length) {
      await withStore('baseStocks', 'readwrite', (s) => {
        baseUpd.forEach((b) => {
          s.delete(b.key);
          const nextKey = b.monthKey ? `${b.nurseryId}__${newClean}__${b.monthKey}` : `${b.nurseryId}__${newClean}`;
          s.put({ ...b, key: nextKey, species: newClean });
        });
      });
    }
    const bedUpd = beds.filter((b) => b.species === oldClean);
    if (bedUpd.length) {
      await withStore('beds', 'readwrite', (s) => bedUpd.forEach((b) => s.put({ ...b, species: newClean })));
    }
    const batchUpd = batches.filter((b) => b.species === oldClean);
    if (batchUpd.length) {
      await withStore('batches', 'readwrite', (s) => batchUpd.forEach((b) => s.put({ ...b, species: newClean })));
    }
    const mntUpd = maints.filter((m) => m.species === oldClean);
    if (mntUpd.length) {
      await withStore('maintenance', 'readwrite', (s) => mntUpd.forEach((m) => s.put({ ...m, species: newClean })));
    }

    if (auditUser) {
      await addAuditLog({
        action: 'species_rename',
        targetType: 'species',
        targetId: newClean,
        dataLabel: 'Ubah Nama Jenis Bibit',
        beforeValue: oldClean,
        afterValue: newClean,
        userId: auditUser.username || '',
        userName: auditUser.name || '',
        reason: `Perubahan nama jenis bibit (${txUpd.length} transaksi diperbarui)`
      });
    }
  }

  async function toggleSpeciesActive(name, active, reason, auditUser) {
    const rec = await getOne('species', name);
    if (!rec) throw new Error('Jenis bibit tidak ditemukan.');
    const next = { ...rec, active: Boolean(active), updatedAt: new Date().toISOString() };
    await withStore('species', 'readwrite', (s) => s.put(next));
    if (auditUser) {
      await addAuditLog({
        action: active ? 'species_activate' : 'species_archive',
        targetType: 'species',
        targetId: name,
        dataLabel: `Status Jenis Bibit: ${name}`,
        beforeValue: rec.active === false ? 'Nonaktif' : 'Aktif',
        afterValue: next.active ? 'Aktif' : 'Nonaktif',
        userId: auditUser.username || '',
        userName: auditUser.name || '',
        reason: reason || (active ? 'Diaktifkan kembali' : 'Diarsipkan / dinonaktifkan')
      });
    }
    return next;
  }

  async function deleteSpeciesIfUnused(name, auditUser) {
    const [txs, bases] = await Promise.all([getAll('transactions'), getAll('baseStocks')]);
    const hasTx = txs.some((t) => t.species === name);
    const hasBase = bases.some((b) => b.species === name && (Number(b.qty) || 0) > 0);
    if (hasTx || hasBase) {
      throw new Error(`"${name}" sudah memiliki riwayat transaksi/stok. Gunakan tombol Nonaktifkan agar data historis tetap aman.`);
    }
    await withStore('species', 'readwrite', (s) => s.delete(name));
    if (auditUser) {
      await addAuditLog({
        action: 'species_delete',
        targetType: 'species',
        targetId: name,
        dataLabel: `Hapus Jenis Bibit: ${name}`,
        beforeValue: name,
        afterValue: 'Dihapus',
        userId: auditUser.username || '',
        userName: auditUser.name || '',
        reason: 'Jenis bibit belum memiliki transaksi'
      });
    }
  }

  async function setBaseStock(nurseryId, species, baseMonth, qty) {
    await addSpecies(species);
    return withStore('baseStocks', 'readwrite', (store) => {
      store.put({
        key: `${nurseryId}__${species}`,
        nurseryId,
        species,
        baseMonth,
        qty: Number(qty) || 0
      });
    });
  }

  async function hasSpeciesHistory(name) {
    const clean = (name || '').trim().toLowerCase();
    if (!clean) return false;
    const allTx = await getAll('transactions');
    return allTx.some((t) => !t.deleted && (t.species || '').trim().toLowerCase() === clean);
  }

  async function setPeriodBaseStock({ nurseryId, species, monthKey, qty, auditUser, reason }) {
    const cleanSpecies = (species || '').trim();
    if (!cleanSpecies) throw new Error('Nama jenis bibit wajib diisi.');
    if (!monthKey) throw new Error('Periode bulan wajib diisi.');
    if (await isMonthLocked(monthKey, nurseryId)) {
      throw new Error(`Laporan bulan ${monthKey} sudah disubmit/dikunci. Buka kembali laporan terlebih dahulu untuk mengubah stok awal.`);
    }
    const nextQty = Math.max(0, Number(qty) || 0);
    const report = await getMonthlyNurseryReport(nurseryId, monthKey);
    const existingRow = report.allRows.find((r) => r.species.toLowerCase() === cleanSpecies.toLowerCase());
    const prevQty = existingRow ? existingRow.stokAwal : 0;

    await addSpecies(cleanSpecies);
    const key = `${nurseryId}__${cleanSpecies}__${monthKey}`;
    await withStore('baseStocks', 'readwrite', (store) => {
      store.put({
        key,
        nurseryId,
        species: cleanSpecies,
        monthKey,
        baseMonth: monthKey,
        qty: nextQty,
        updatedAt: new Date().toISOString(),
        updatedBy: auditUser?.name || 'Koordinator'
      });
    });

    if (auditUser) {
      await addAuditLog({
        action: 'edit_stok_awal',
        targetType: 'baseStock',
        targetId: key,
        dataLabel: `Stok Awal: ${cleanSpecies} (${getNurseryShort(nurseryId)} - ${monthKey})`,
        beforeValue: prevQty,
        afterValue: nextQty,
        userId: auditUser.username || '',
        userName: auditUser.name || 'Koordinator',
        reason: (reason || '').trim() || 'Koreksi stok awal periode'
      });
    }
    return { key, nurseryId, species: cleanSpecies, monthKey, qty: nextQty, prevQty };
  }

  async function addNurserySpeciesWithInitialStock({ nurseryId, speciesName, initialQty, monthKey, category, nurseryScope, user }) {
    const clean = (speciesName || '').trim();
    if (!clean) throw new Error('Nama jenis bibit wajib diisi.');
    const existing = await listSpecies(true);
    if (existing.some((s) => s.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error(`Jenis bibit "${clean}" sudah ada di Master Data.`);
    }
    await saveSpeciesMeta(
      {
        name: clean,
        category: category || 'Lainnya',
        nurseryScope: nurseryScope || [nurseryId],
        active: true
      },
      null
    );
    const qty = Math.max(0, Number(initialQty) || 0);
    if (nurseryId && monthKey) {
      await setPeriodBaseStock({
        nurseryId,
        species: clean,
        monthKey,
        qty,
        auditUser: null,
        reason: 'Stok awal jenis bibit baru'
      });
    }
    if (user) {
      await addAuditLog({
        action: 'species_add',
        targetType: 'species',
        targetId: clean,
        dataLabel: `Tambah Jenis Bibit: ${clean} (${getNurseryShort(nurseryId)})`,
        beforeValue: '-',
        afterValue: `${clean} (Stok Awal: ${qty})`,
        userId: user.username || '',
        userName: user.name || 'Koordinator',
        reason: 'Penambahan jenis bibit baru di Data Persemaian'
      });
    }
    return { name: clean, initialQty: qty };
  }

  async function addTransaction(txInput, isOnline) {
    await addSpecies(txInput.species);
    const record = {
      id: uid(),
      date: txInput.date,
      monthKey: txInput.date.slice(0, 7),
      nurseryId: txInput.nurseryId,
      species: txInput.species,
      type: txInput.type, // 'masuk' | 'keluar' | 'mati' | 'opname'
      category: txInput.category,
      source: txInput.source || '',
      bedId: txInput.bedId || '',
      batchId: txInput.batchId || '',
      condition: txInput.condition || '',
      qty: Number(txInput.qty) || 0,
      recorder: txInput.recorder || 'Staf Lapangan',
      userId: txInput.userId || '',
      notes: txInput.notes || '',
      photoData: txInput.photoData || '',
      syncStatus: isOnline ? 'synced' : 'pending',
      createdAt: new Date().toISOString()
    };
    await withStore('transactions', 'readwrite', (store) => {
      store.put(record);
    });
    return record;
  }

  async function addTransfer({ date, fromNurseryId, toNurseryId, species, qty, recorder, userId, bedId, batchId, condition, photoData, notes }, isOnline) {
    const outTx = await addTransaction(
      {
        date,
        nurseryId: fromNurseryId,
        species,
        type: 'keluar',
        category: 'persemaian_lain',
        bedId,
        batchId,
        condition,
        qty,
        recorder,
        userId,
        photoData,
        notes: `Kirim ke ${getNurseryShort(toNurseryId)}${notes ? ' - ' + notes : ''}`
      },
      isOnline
    );
    const inTx = await addTransaction(
      {
        date,
        nurseryId: toNurseryId,
        species,
        type: 'masuk',
        category: 'persemaian_lain',
        source: 'persemaian_lain',
        batchId,
        condition,
        qty,
        recorder,
        userId,
        photoData,
        notes: `Terima dari ${getNurseryShort(fromNurseryId)}${notes ? ' - ' + notes : ''}`
      },
      isOnline
    );
    return [outTx, inTx];
  }

  async function getAvailableStock(nurseryId, species, targetMonth) {
    const report = await getMonthlyNurseryReport(nurseryId, targetMonth);
    const row = report.allRows.find((r) => r.species.toLowerCase() === species.trim().toLowerCase());
    return row ? row.stokAkhir : 0;
  }

  function getNurseryShort(id) {
    const found = window.ASRI_DATA.NURSERIES.find((n) => n.id === id);
    return found ? found.shortName : id;
  }

  async function deleteTransaction(id) {
    return withStore('transactions', 'readwrite', (store) => {
      store.delete(id);
    });
  }

  async function voidTransaction(id, reason, user) {
    const existing = await getOne('transactions', id);
    if (!existing) return false;
    const voided = {
      ...existing,
      deleted: true,
      voidReason: reason,
      voidBy: user?.name || user?.username || 'Petugas',
      voidAt: new Date().toISOString()
    };
    await withStore('transactions', 'readwrite', (s) => s.put(voided));
    await addAuditLog({
      action: 'void_transaction',
      targetType: 'transaction',
      targetId: id,
      userId: user?.username || '',
      userName: user?.name || '',
      reason,
      detail: `${existing.nurseryId} | ${existing.species} | ${existing.type} ${existing.qty}`
    });
    const url = getSyncUrl();
    if (url) {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'voidTransaction', id, reason, voidBy: voided.voidBy })
      }).catch(() => {});
    }
    return true;
  }

  async function listTransactions(includeVoided = false) {
    const rows = await getAll('transactions');
    const filtered = includeVoided ? rows : rows.filter((r) => !r.deleted);
    return filtered.sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
  }

  async function syncPending() {
    const all = await getAll('transactions');
    const pending = all.filter((t) => t.syncStatus === 'pending');
    if (!pending.length) return 0;

    const url = getSyncUrl();
    if (url) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'syncTransactions', transactions: pending })
      });
      if (!res.ok) throw new Error('Gagal mengirim data ke Google Sheets');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Sync ditolak oleh Google Sheets');
    }

    await withStore('transactions', 'readwrite', (store) => {
      pending.forEach((t) => {
        store.put({ ...t, syncStatus: 'synced', syncedAt: new Date().toISOString() });
      });
    });
    localStorage.setItem('asri_last_sync', new Date().toISOString());
    return pending.length;
  }

  function getSyncUrl() {
    const oldDefault = 'https://script.google.com/macros/s/AKfycbzZguK8tFU04UFFv6nY6mN8T6kgsDsLJnfBRQz_eyOFuTndA6xojEzNZ7LLPOKIx9ep/exec';
    const saved = (localStorage.getItem('asri_sync_url') || '').trim();
    if (saved === oldDefault) {
      localStorage.removeItem('asri_sync_url');
      return (window.ASRI_DATA.DEFAULT_SYNC_URL || '').trim();
    }
    return (saved || window.ASRI_DATA.DEFAULT_SYNC_URL || '').trim();
  }

  function setSyncUrl(url) {
    localStorage.setItem('asri_sync_url', (url || '').trim());
  }

  async function testSyncUrl(url) {
    const clean = (url || '').trim();
    if (!clean) throw new Error('URL belum diisi.');
    const res = await fetch(`${clean}?action=ping`);
    if (!res.ok) throw new Error('Tidak dapat menghubungi Web App.');
    const data = await res.json();
    if (!data.ok) throw new Error('Respon server tidak valid.');
    return data;
  }

  async function pullFromCloud() {
    const url = getSyncUrl();
    if (!url) return { pulledTx: 0, pulledSpecies: 0 };

    const res = await fetch(`${url}?action=pull`);
    if (!res.ok) throw new Error('Gagal mengambil data dari Google Sheets');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Gagal membaca data cloud');

    let pulledSpecies = 0;
    if (Array.isArray(data.species) && data.species.length) {
      pulledSpecies = await addSpecies(data.species.map((s) => s.name));
    }

    let pulledTx = 0;
    let conflicts = 0;
    if (Array.isArray(data.transactions)) {
      const localTx = await getAll('transactions');
      const localMap = new Map(localTx.map((t) => [t.id, t]));
      const toInsert = [];
      data.transactions.forEach((t) => {
        if (!t.id) return;
        const local = localMap.get(t.id);
        if (!local) {
          toInsert.push({ ...t, syncStatus: 'synced' });
        } else if (local.syncStatus === 'pending' && local.updatedAt && t.updatedAt && local.updatedAt !== t.updatedAt) {
          conflicts++;
        }
      });
      if (toInsert.length) {
        await withStore('transactions', 'readwrite', (store) => {
          toInsert.forEach((t) => store.put(t));
        });
        pulledTx = toInsert.length;
      }
      if (Array.isArray(data.deletedIds) && data.deletedIds.length) {
        const delSet = new Set(data.deletedIds);
        await withStore('transactions', 'readwrite', (store) => {
          localTx.forEach((lt) => {
            if (delSet.has(lt.id) && lt.syncStatus === 'synced' && !lt.deleted) {
              store.put({ ...lt, deleted: true, voidReason: lt.voidReason || 'Dibatalkan di server' });
            }
          });
        });
      }
    }
    if (Array.isArray(data.beds)) {
      const localBeds = await getAll('beds');
      const bedIds = new Set(localBeds.map((b) => b.id));
      const newBeds = data.beds.filter((b) => b.id && !bedIds.has(b.id));
      if (newBeds.length) {
        await withStore('beds', 'readwrite', (store) => newBeds.forEach((b) => store.put(b)));
      }
    }
    let pulledTs = 0;
    if (Array.isArray(data.timesheets)) {
      const localTs = await getAll('timesheets');
      const localMap = new Map(localTs.map((t) => [t.id, t]));
      const toPut = data.timesheets.filter((t) => {
        const loc = localMap.get(t.id);
        const normMonth = t.date ? String(t.date).slice(0, 7) : String(t.monthKey || '').slice(0, 7);
        return !loc || (loc.syncStatus === 'synced' && ((t.updatedAt || '') > (loc.updatedAt || '') || loc.monthKey !== normMonth));
      });
      if (toPut.length) {
        await withStore('timesheets', 'readwrite', (store) => {
          toPut.forEach((t) => {
            const normMonth = t.date ? String(t.date).slice(0, 7) : String(t.monthKey || '').slice(0, 7);
            store.put({ ...t, monthKey: normMonth, syncStatus: 'synced' });
          });
        });
        pulledTs = toPut.length;
      }
      const remoteTsIds = new Set(data.timesheets.map((t) => t.id));
      const toRemove = localTs.filter((loc) => loc.syncStatus === 'synced' && !remoteTsIds.has(loc.id));
      if (toRemove.length) {
        await withStore('timesheets', 'readwrite', (store) => {
          toRemove.forEach((loc) => store.delete(loc.id));
        });
        pulledTs += toRemove.length;
      }
    }
    if (conflicts > 0) {
      localStorage.setItem('asri_sync_conflicts', String(conflicts));
    }
    localStorage.setItem('asri_last_sync', new Date().toISOString());
    return { pulledTx, pulledSpecies, pulledTs, conflicts };
  }

  async function pushSpeciesToCloud(names) {
    const url = getSyncUrl();
    if (!url || !names.length) return;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'addSpecies', names })
    }).catch(() => {});
  }

  async function deleteRemoteTransaction(id) {
    const url = getSyncUrl();
    if (!url) return;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'deleteTransaction', id })
    }).catch(() => {});
  }

  /**
   * Menghitung rekap bulanan otomatis untuk 1 persemaian pada `targetMonth` (YYYY-MM).
   * Stok Awal otomatis dihitung dari baseStock + seluruh transaksi sebelum `targetMonth`.
   */
  async function getMonthlyNurseryReport(nurseryId, targetMonth) {
    const [speciesList, allTx, allBase] = await Promise.all([
      listSpecies(true),
      getAll('transactions'),
      getAll('baseStocks')
    ]);

    const baseBySpecies = new Map();
    allBase
      .filter((b) => b.nurseryId === nurseryId)
      .forEach((b) => {
        if (!baseBySpecies.has(b.species)) baseBySpecies.set(b.species, []);
        baseBySpecies.get(b.species).push(b);
      });

    const nurseryTx = allTx.filter((t) => t.nurseryId === nurseryId && !t.deleted);

    const rows = speciesList.map((sp) => {
      const name = sp.name;
      const baseRecords = baseBySpecies.get(name) || [];
      const periodOverrides = baseRecords
        .filter((b) => b.monthKey && b.monthKey <= targetMonth)
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
      const latestOverride = periodOverrides[0];
      const legacyBase = baseRecords.find((b) => !b.monthKey && b.baseMonth <= targetMonth);

      let stokAwal = 0;
      let rolloverStartMonth = null;
      if (latestOverride) {
        stokAwal = Number(latestOverride.qty) || 0;
        rolloverStartMonth = latestOverride.monthKey;
      } else if (legacyBase) {
        stokAwal = Number(legacyBase.qty) || 0;
        rolloverStartMonth = legacyBase.baseMonth;
      }

      // Rollover otomatis: tambahkan semua transaksi sebelum targetMonth (dan >= rolloverStartMonth jika ada)
      nurseryTx.forEach((t) => {
        if (t.species !== name) return;
        if (t.monthKey < targetMonth && (!rolloverStartMonth || t.monthKey >= rolloverStartMonth)) {
          if (t.type === 'masuk') stokAwal += t.qty;
          else if (t.type === 'keluar' || t.type === 'mati') stokAwal -= t.qty;
          else if (t.type === 'opname') stokAwal += t.qty;
        }
      });
      stokAwal = Math.max(0, stokAwal);

      const inCats = {
        disemai_cabutan: 0,
        bibit_pasien: 0,
        bibit_sahut: 0,
        umkm: 0,
        persemaian_lain: 0
      };
      const outCats = {
        reboisasi: 0,
        gtf: 0,
        lain_lain: 0,
        persemaian_lain: 0
      };
      let mati = 0;
      let opnameAdj = 0;
      let siapTanamDelta = 0;
      const notesArr = [];

      // Hitung kesiapan tanam kumulatif sampai targetMonth
      nurseryTx.forEach((t) => {
        if (t.species !== name || t.monthKey > targetMonth) return;
        if (t.condition === 'siap_tanam') {
          if (t.type === 'masuk' || t.type === 'opname') siapTanamDelta += t.qty;
          else if (t.type === 'keluar' || t.type === 'mati') siapTanamDelta -= t.qty;
        }
        if (t.monthKey !== targetMonth) return;
        if (t.type === 'masuk' && inCats[t.category] !== undefined) {
          inCats[t.category] += t.qty;
        } else if (t.type === 'keluar' && outCats[t.category] !== undefined) {
          outCats[t.category] += t.qty;
        } else if (t.type === 'mati') {
          mati += t.qty;
        } else if (t.type === 'opname') {
          opnameAdj += t.qty;
        }
        if (t.notes) notesArr.push(t.notes);
      });

      const totalMasuk = Object.values(inCats).reduce((a, b) => a + b, 0);
      const totalKeluar = Object.values(outCats).reduce((a, b) => a + b, 0);
      const mutasiMasuk = inCats.persemaian_lain;
      const mutasiKeluar = outCats.persemaian_lain;
      const masukReguler = totalMasuk - mutasiMasuk;
      const keluarReguler = totalKeluar - mutasiKeluar;
      const stokAkhir = Math.max(0, stokAwal + masukReguler + mutasiMasuk - keluarReguler - mati - mutasiKeluar + opnameAdj);
      const siapTanam = Math.min(stokAkhir, Math.max(0, siapTanamDelta));
      const belumSiapTanam = Math.max(0, stokAkhir - siapTanam);

      const hasCurrentOverride = periodOverrides.some((b) => b.monthKey === targetMonth);
      return {
        species: name,
        isActive: sp.active !== false,
        nurseryScope: sp.nurseryScope || 'all',
        hasPeriodOverride: hasCurrentOverride,
        stokAwal,
        inCats,
        totalMasuk,
        masukReguler,
        mutasiMasuk,
        outCats,
        totalKeluar,
        keluarReguler,
        mutasiKeluar,
        mati,
        opnameAdj,
        stokAkhir,
        siapTanam,
        belumSiapTanam,
        notes: [...new Set(notesArr)].join('; ')
      };
    });

    // Filter baris yang punya aktivitas, stok > 0, atau baru ditambahkan dengan override periode ini
    const activeRows = rows.filter(
      (r) => r.stokAwal > 0 || r.totalMasuk > 0 || r.totalKeluar > 0 || r.mati > 0 || r.opnameAdj !== 0 || r.stokAkhir > 0 || r.hasPeriodOverride
    );

    const totals = activeRows.reduce(
      (acc, r) => {
        acc.stokAwal += r.stokAwal;
        acc.disemai_cabutan += r.inCats.disemai_cabutan;
        acc.bibit_pasien += r.inCats.bibit_pasien;
        acc.bibit_sahut += r.inCats.bibit_sahut;
        acc.umkm += r.inCats.umkm;
        acc.in_persemaian_lain += r.inCats.persemaian_lain;
        acc.totalMasuk += r.totalMasuk;
        acc.masukReguler += r.masukReguler;
        acc.mutasiMasuk += r.mutasiMasuk;
        acc.reboisasi += r.outCats.reboisasi;
        acc.gtf += r.outCats.gtf;
        acc.lain_lain += r.outCats.lain_lain;
        acc.out_persemaian_lain += r.outCats.persemaian_lain;
        acc.totalKeluar += r.totalKeluar;
        acc.keluarReguler += r.keluarReguler;
        acc.mutasiKeluar += r.mutasiKeluar;
        acc.mati += r.mati;
        acc.opnameAdj += r.opnameAdj;
        acc.stokAkhir += r.stokAkhir;
        acc.siapTanam += r.siapTanam;
        acc.belumSiapTanam += r.belumSiapTanam;
        return acc;
      },
      {
        stokAwal: 0,
        disemai_cabutan: 0,
        bibit_pasien: 0,
        bibit_sahut: 0,
        umkm: 0,
        in_persemaian_lain: 0,
        totalMasuk: 0,
        masukReguler: 0,
        mutasiMasuk: 0,
        reboisasi: 0,
        gtf: 0,
        lain_lain: 0,
        out_persemaian_lain: 0,
        totalKeluar: 0,
        keluarReguler: 0,
        mutasiKeluar: 0,
        mati: 0,
        opnameAdj: 0,
        stokAkhir: 0,
        siapTanam: 0,
        belumSiapTanam: 0
      }
    );

    return { rows: activeRows, allRows: rows, totals };
  }

  async function getCombinedSummary(targetMonth) {
    const nurseries = window.ASRI_DATA.NURSERIES;
    const reports = await Promise.all(
      nurseries.map(async (n) => ({
        nursery: n,
        report: await getMonthlyNurseryReport(n.id, targetMonth)
      }))
    );

    const stokBibit = reports.map(({ nursery, report }) => ({
      nurseryId: nursery.id,
      lokasi: nursery.name,
      shortName: nursery.shortName,
      disemai_cabutan: report.totals.disemai_cabutan,
      bibit_pasien: report.totals.bibit_pasien,
      bibit_sahut: report.totals.bibit_sahut,
      umkm: report.totals.umkm,
      totalStok: report.totals.stokAkhir
    }));

    const survivalRate = reports
      .filter(({ nursery }) => !nursery.inactiveInSurvival)
      .map(({ nursery, report }) => {
        const totalHidup = report.totals.stokAkhir;
        const mati = report.totals.mati;
        const hasActivity = report.totals.stokAwal > 0 || report.totals.totalMasuk > 0 || report.totals.totalKeluar > 0 || mati > 0;
        if (!hasActivity || totalHidup + mati === 0) {
          return {
            nurseryId: nursery.id,
            lokasi: nursery.name,
            totalBibit: totalHidup,
            mati,
            pctMati: null,
            pctSurvival: null,
            available: false
          };
        }
        const pctMati = totalHidup > 0 ? (mati / totalHidup) * 100 : 100;
        const pctSurvival = Math.max(0, 100 - pctMati);
        return {
          nurseryId: nursery.id,
          lokasi: nursery.name,
          totalBibit: totalHidup,
          mati,
          pctMati: Number(pctMati.toFixed(2)),
          pctSurvival: Number(pctSurvival.toFixed(2)),
          available: true
        };
      });

    const validRates = survivalRate.filter((r) => r.available);
    const avgSurvival =
      validRates.length > 0
        ? Number((validRates.reduce((s, r) => s + r.pctSurvival, 0) / validRates.length).toFixed(2))
        : null;

    return { reports, stokBibit, survivalRate, avgSurvival };
  }

  async function listBeds(nurseryId) {
    const rows = await getAll('beds');
    const filtered = nurseryId && nurseryId !== 'all' ? rows.filter((b) => b.nurseryId === nurseryId) : rows;
    return filtered.sort((a, b) => (a.code || '').localeCompare(b.code || '', 'id'));
  }

  async function saveBed(bed) {
    const record = {
      id: bed.id || 'bed_' + Date.now().toString(36),
      code: (bed.code || '').trim(),
      nurseryId: bed.nurseryId,
      capacity: Number(bed.capacity) || 0,
      species: (bed.species || '').trim(),
      status: bed.status || 'aktif',
      updatedAt: new Date().toISOString()
    };
    await withStore('beds', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function listBatches(nurseryId) {
    const rows = await getAll('batches');
    const filtered = nurseryId && nurseryId !== 'all' ? rows.filter((b) => b.nurseryId === nurseryId) : rows;
    return filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async function saveBatch(batch) {
    const record = {
      id: batch.id || 'batch_' + Date.now().toString(36),
      batchCode: (batch.batchCode || '').trim(),
      nurseryId: batch.nurseryId,
      species: (batch.species || '').trim(),
      bedId: batch.bedId || '',
      source: batch.source || '',
      sowDate: batch.sowDate || '',
      condition: batch.condition || 'belum_siap_tanam',
      createdAt: batch.createdAt || new Date().toISOString()
    };
    await withStore('batches', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function listMaintenance(nurseryId) {
    const rows = await getAll('maintenance');
    const filtered = nurseryId && nurseryId !== 'all' ? rows.filter((m) => m.nurseryId === nurseryId) : rows;
    return filtered.sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
  }

  async function addMaintenance(entry, isOnline) {
    const record = {
      id: 'mnt_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      date: entry.date,
      monthKey: entry.date.slice(0, 7),
      nurseryId: entry.nurseryId,
      bedId: entry.bedId || '',
      species: entry.species || '',
      activityType: entry.activityType,
      recorder: entry.recorder || '',
      userId: entry.userId || '',
      notes: entry.notes || '',
      photoData: entry.photoData || '',
      syncStatus: isOnline ? 'synced' : 'pending',
      createdAt: new Date().toISOString()
    };
    await withStore('maintenance', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function listAuditLogs() {
    const rows = await getAll('auditLogs');
    return rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  async function addAuditLog({ action, targetType, targetId, dataLabel, beforeValue, afterValue, userId, userName, reason, detail }) {
    const record = {
      id: 'aud_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      action,
      targetType,
      targetId,
      dataLabel: dataLabel || '',
      beforeValue: beforeValue !== undefined ? String(beforeValue) : '',
      afterValue: afterValue !== undefined ? String(afterValue) : '',
      userId: userId || '',
      userName: userName || '',
      reason: reason || '',
      detail: detail || '',
      createdAt: new Date().toISOString()
    };
    await withStore('auditLogs', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function listSources() {
    const rows = await getAll('sources');
    return rows.filter((s) => s.active !== false);
  }

  async function addSource(label) {
    const clean = (label || '').trim();
    if (!clean) return null;
    const id = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const record = { id, label: clean, active: true };
    await withStore('sources', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function exportBackupJSON() {
    const [species, transactions, baseStocks, beds, batches, maintenance, auditLogs, sources, timesheets, monthlyReports] = await Promise.all([
      getAll('species'),
      getAll('transactions'),
      getAll('baseStocks'),
      getAll('beds'),
      getAll('batches'),
      getAll('maintenance'),
      getAll('auditLogs'),
      getAll('sources'),
      getAll('timesheets'),
      getAll('monthlyReports')
    ]);
    return JSON.stringify(
      {
        schemaVersion: DB_VERSION,
        exportedAt: new Date().toISOString(),
        species,
        transactions,
        baseStocks,
        beds,
        batches,
        maintenance,
        auditLogs,
        sources,
        timesheets,
        monthlyReports
      },
      null,
      2
    );
  }

  async function importBackupJSON(jsonText) {
    const data = JSON.parse(jsonText);
    if (!Array.isArray(data.transactions) || !Array.isArray(data.species)) {
      throw new Error('Format file backup tidak valid.');
    }
    await withStore('species', 'readwrite', (s) => data.species.forEach((x) => s.put(x)));
    await withStore('transactions', 'readwrite', (s) => data.transactions.forEach((x) => s.put(x)));
    if (Array.isArray(data.baseStocks)) {
      await withStore('baseStocks', 'readwrite', (s) => data.baseStocks.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.beds)) {
      await withStore('beds', 'readwrite', (s) => data.beds.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.batches)) {
      await withStore('batches', 'readwrite', (s) => data.batches.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.maintenance)) {
      await withStore('maintenance', 'readwrite', (s) => data.maintenance.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.auditLogs)) {
      await withStore('auditLogs', 'readwrite', (s) => data.auditLogs.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.sources)) {
      await withStore('sources', 'readwrite', (s) => data.sources.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.timesheets)) {
      await withStore('timesheets', 'readwrite', (s) => data.timesheets.forEach((x) => s.put(x)));
    }
    if (Array.isArray(data.monthlyReports)) {
      await withStore('monthlyReports', 'readwrite', (s) => data.monthlyReports.forEach((x) => s.put(x)));
    }
  }

  async function resetToSeed() {
    const db = await openDB();
    await Promise.all(
      ['species', 'transactions', 'baseStocks', 'meta'].map(
        (name) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(name, 'readwrite');
            tx.objectStore(name).clear();
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          })
      )
    );
    await initSeedIfEmpty();
  }

  async function getStockLedgerBreakdown(targetMonth, nurseryFilter = 'all') {
    const allTx = await getAll('transactions');
    const filtered = allTx.filter(
      (t) => !t.deleted && t.monthKey <= targetMonth && (nurseryFilter === 'all' || t.nurseryId === nurseryFilter)
    );

    const bedMap = new Map();
    const batchMap = new Map();

    filtered.forEach((t) => {
      const sign = t.type === 'masuk' || t.type === 'opname' ? 1 : -1;
      const bedKey = `${t.nurseryId}__${t.bedId || 'Tanpa Bedeng'}__${t.species}`;
      if (!bedMap.has(bedKey)) {
        bedMap.set(bedKey, {
          nurseryId: t.nurseryId,
          bedId: t.bedId || 'Tanpa Bedeng',
          species: t.species,
          stokAkhir: 0,
          siapTanam: 0
        });
      }
      const bEntry = bedMap.get(bedKey);
      bEntry.stokAkhir += sign * t.qty;
      if (t.condition === 'siap_tanam') bEntry.siapTanam += sign * t.qty;

      if (t.batchId) {
        const batchKey = `${t.nurseryId}__${t.batchId}__${t.species}`;
        if (!batchMap.has(batchKey)) {
          batchMap.set(batchKey, {
            nurseryId: t.nurseryId,
            batchId: t.batchId,
            species: t.species,
            bedId: t.bedId || '-',
            condition: t.condition || 'belum_siap_tanam',
            stokAkhir: 0
          });
        }
        batchMap.get(batchKey).stokAkhir += sign * t.qty;
      }
    });

    const byBed = Array.from(bedMap.values())
      .map((x) => ({
        ...x,
        stokAkhir: Math.max(0, x.stokAkhir),
        siapTanam: Math.max(0, Math.min(x.stokAkhir, x.siapTanam)),
        belumSiapTanam: Math.max(0, x.stokAkhir - Math.max(0, x.siapTanam))
      }))
      .filter((x) => x.stokAkhir > 0);

    const byBatch = Array.from(batchMap.values())
      .map((x) => ({ ...x, stokAkhir: Math.max(0, x.stokAkhir) }))
      .filter((x) => x.stokAkhir > 0);

    return { byBed, byBatch };
  }

  async function getMonthlyReportDoc(monthKey, nurseryId) {
    return getOne('monthlyReports', `${monthKey}__${nurseryId}`);
  }

  async function listMonthlyReports(monthKey) {
    const all = await getAll('monthlyReports');
    return monthKey ? all.filter((r) => r.monthKey === monthKey) : all;
  }

  async function isMonthLocked(monthKey, nurseryId) {
    const doc = await getMonthlyReportDoc(monthKey, nurseryId);
    return Boolean(doc && (doc.status === 'submitted' || doc.status === 'reviewed'));
  }

  async function submitMonthlyReport({ monthKey, nurseryId, user, kendala, tindakLanjut }) {
    const nursery = window.ASRI_DATA.NURSERIES.find((n) => n.id === nurseryId);
    const [report, maints, existing] = await Promise.all([
      getMonthlyNurseryReport(nurseryId, monthKey),
      listMaintenance(nurseryId),
      getMonthlyReportDoc(monthKey, nurseryId)
    ]);
    const monthMaints = maints.filter((m) => m.monthKey === monthKey);
    const now = new Date().toISOString();
    const revisions = Array.isArray(existing?.revisions) ? [...existing.revisions] : [];
    revisions.push({
      at: now,
      by: user?.name || 'Koordinator',
      action: 'submitted',
      reason: existing?.status === 'draft' && revisions.length ? 'Submit ulang setelah revisi' : 'Finalisasi laporan bulanan'
    });
    const doc = {
      id: `${monthKey}__${nurseryId}`,
      monthKey,
      nurseryId,
      nurseryName: nursery ? nursery.name : nurseryId,
      status: 'submitted',
      submittedBy: user?.name || 'Koordinator',
      submittedAt: now,
      reviewedBy: existing?.reviewedBy || '',
      reviewedAt: existing?.reviewedAt || '',
      kendala: (kendala || '').trim(),
      tindakLanjut: (tindakLanjut || '').trim(),
      snapshot: {
        totals: report.totals,
        rows: report.rows,
        maintenanceCount: monthMaints.length,
        maintActivities: monthMaints.slice(0, 30)
      },
      revisions,
      updatedAt: now
    };
    await withStore('monthlyReports', 'readwrite', (s) => s.put(doc));
    await addAuditLog({
      action: 'report_submit',
      targetType: 'monthlyReport',
      targetId: doc.id,
      dataLabel: `Laporan Bulanan ${doc.nurseryName} (${monthKey})`,
      beforeValue: existing?.status || 'draft',
      afterValue: 'submitted',
      userId: user?.username || '',
      userName: user?.name || '',
      reason: 'Finalisasi dan kirim laporan ke Manager'
    });
    return doc;
  }

  async function reviewMonthlyReport({ monthKey, nurseryId, user }) {
    const existing = await getMonthlyReportDoc(monthKey, nurseryId);
    if (!existing || existing.status === 'draft') {
      throw new Error('Laporan belum disubmit oleh Koordinator.');
    }
    const now = new Date().toISOString();
    const revisions = [...(existing.revisions || []), { at: now, by: user?.name || 'Manager', action: 'reviewed', reason: 'Ditinjau oleh Manager' }];
    const doc = { ...existing, status: 'reviewed', reviewedBy: user?.name || 'Manager', reviewedAt: now, revisions, updatedAt: now };
    await withStore('monthlyReports', 'readwrite', (s) => s.put(doc));
    await addAuditLog({
      action: 'report_review',
      targetType: 'monthlyReport',
      targetId: doc.id,
      dataLabel: `Review Laporan ${doc.nurseryName} (${monthKey})`,
      beforeValue: existing.status,
      afterValue: 'reviewed',
      userId: user?.username || '',
      userName: user?.name || '',
      reason: 'Peninjauan laporan bulanan oleh Manager'
    });
    return doc;
  }

  async function reopenMonthlyReport({ monthKey, nurseryId, user, reason }) {
    if (!reason || !reason.trim()) throw new Error('Alasan pembukaan kembali laporan wajib diisi.');
    const existing = await getMonthlyReportDoc(monthKey, nurseryId);
    if (!existing) throw new Error('Dokumen laporan tidak ditemukan.');
    const now = new Date().toISOString();
    const revisions = [...(existing.revisions || []), { at: now, by: user?.name || 'Koordinator', action: 'reopened', reason: reason.trim() }];
    const doc = { ...existing, status: 'draft', revisions, updatedAt: now };
    await withStore('monthlyReports', 'readwrite', (s) => s.put(doc));
    await addAuditLog({
      action: 'report_reopen',
      targetType: 'monthlyReport',
      targetId: doc.id,
      dataLabel: `Buka Kembali Laporan ${doc.nurseryName} (${monthKey})`,
      beforeValue: existing.status,
      afterValue: 'draft',
      userId: user?.username || '',
      userName: user?.name || '',
      reason: reason.trim()
    });
    return doc;
  }

  async function updateTransaction(id, patch, auditUser) {
    const existing = await getOne('transactions', id);
    if (!existing) throw new Error('Transaksi tidak ditemukan.');
    const targetMonth = (patch.date || existing.date).slice(0, 7);
    if (await isMonthLocked(targetMonth, existing.nurseryId)) {
      throw new Error(`Laporan bulan ${targetMonth} sudah disubmit/dikunci. Buka kembali laporan terlebih dahulu untuk mengedit.`);
    }
    const next = {
      ...existing,
      ...patch,
      monthKey: targetMonth,
      qty: patch.qty !== undefined ? Number(patch.qty) : existing.qty,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending'
    };
    await withStore('transactions', 'readwrite', (s) => s.put(next));
    await addAuditLog({
      action: 'tx_edit',
      targetType: 'transaction',
      targetId: id,
      dataLabel: `Edit Transaksi (${existing.species})`,
      beforeValue: `${existing.date} | ${existing.species} | ${existing.qty} btg`,
      afterValue: `${next.date} | ${next.species} | ${next.qty} btg`,
      userId: auditUser?.username || '',
      userName: auditUser?.name || '',
      reason: patch.editReason || 'Koreksi data transaksi oleh Koordinator'
    });
    return next;
  }

  async function addStockAdjustment({ nurseryId, species, date, actualQty, deltaQty, reason, recorder, userId }, isOnline) {
    const monthKey = (date || new Date().toISOString().slice(0, 10)).slice(0, 7);
    if (await isMonthLocked(monthKey, nurseryId)) {
      throw new Error(`Laporan bulan ${monthKey} sudah disubmit/dikunci. Buka kembali laporan terlebih dahulu untuk penyesuaian stok.`);
    }
    const systemQty = await getAvailableStock(nurseryId, species, monthKey);
    const computedActual = actualQty !== undefined ? Number(actualQty) : systemQty + (Number(deltaQty) || 0);
    const computedDelta = deltaQty !== undefined && actualQty === undefined ? Number(deltaQty) : computedActual - systemQty;

    const cleanReason = (reason || '').trim() || 'Penyesuaian stok (opname)';
    const tx = await addTransaction(
      {
        date,
        nurseryId,
        species,
        type: 'opname',
        category: 'opname',
        qty: computedDelta,
        recorder,
        userId,
        notes: `Penyesuaian Stok (Opname): ${cleanReason} [Sistem: ${systemQty} → Aktual: ${computedActual}, Selisih: ${computedDelta >= 0 ? '+' : ''}${computedDelta}]`
      },
      isOnline
    );
    await addAuditLog({
      action: 'stock_adjustment',
      targetType: 'transaction',
      targetId: tx.id,
      dataLabel: `Penyesuaian Stok: ${species} (${nurseryId})`,
      beforeValue: systemQty,
      afterValue: computedActual,
      userId,
      userName: recorder,
      reason: cleanReason,
      detail: `${nurseryId} | ${species} | sistem: ${systemQty} | aktual: ${computedActual} | selisih: ${computedDelta}`
    });
    return tx;
  }

  async function saveTimesheetEntry(entry, isOnline) {
    const userId = entry.userId || 'staf';
    const record = {
      id: `${userId}__${entry.date}`,
      date: entry.date,
      monthKey: entry.date.slice(0, 7),
      userId,
      staffName: (entry.staffName || '').trim(),
      position: (entry.position || 'Staf Harian Persemaian').trim(),
      nurseryId: entry.nurseryId,
      description: (entry.description || '').trim(),
      signatureData: entry.signatureData || '',
      syncStatus: isOnline ? 'synced' : 'pending',
      createdAt: entry.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await withStore('timesheets', 'readwrite', (s) => s.put(record));
    return record;
  }

  async function listTimesheets(monthKey, userIdFilter = 'all', nurseryFilter = 'all') {
    const rows = await getAll('timesheets');
    return rows
      .filter((r) => {
        const rowMonth = r.date ? String(r.date).slice(0, 7) : r.monthKey;
        return (
          (!monthKey || rowMonth === monthKey || r.monthKey === monthKey) &&
          (userIdFilter === 'all' || r.userId === userIdFilter) &&
          (nurseryFilter === 'all' || r.nurseryId === nurseryFilter)
        );
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  async function deleteTimesheetEntry(id, isOnlineNow) {
    await withStore('timesheets', 'readwrite', (store) => store.delete(id));
    const url = getSyncUrl();
    if (isOnlineNow && url) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'deleteTimesheet', id })
      });
      if (!res.ok) throw new Error('Gagal menghapus timesheet di server');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Hapus ditolak oleh Google Sheets');
    }
  }

  async function syncTimesheetsPending() {
    const all = await getAll('timesheets');
    const pending = all.filter((t) => t.syncStatus === 'pending');
    if (!pending.length) return 0;
    const url = getSyncUrl();
    if (url) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'syncTimesheets', timesheets: pending })
      });
      if (!res.ok) throw new Error('Gagal sinkronisasi timesheet');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Timesheet ditolak oleh Google Sheets');
    }
    await withStore('timesheets', 'readwrite', (store) => {
      pending.forEach((t) => store.put({ ...t, syncStatus: 'synced' }));
    });
    return pending.length;
  }

  async function syncMaintenancePending() {
    const all = await getAll('maintenance');
    const pending = all.filter((m) => m.syncStatus === 'pending');
    if (!pending.length) return 0;
    const url = getSyncUrl();
    if (url) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'syncMaintenance', maintenance: pending })
      });
      if (!res.ok) throw new Error('Gagal sinkronisasi pemeliharaan');
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Pemeliharaan ditolak oleh Google Sheets');
    }
    await withStore('maintenance', 'readwrite', (store) => {
      pending.forEach((m) => store.put({ ...m, syncStatus: 'synced' }));
    });
    return pending.length;
  }

  window.ASRI_DB = {
    initSeedIfEmpty,
    createAutoSnapshot,
    listSpecies,
    addSpecies,
    saveSpeciesMeta,
    renameSpecies,
    toggleSpeciesActive,
    deleteSpeciesIfUnused,
    hasSpeciesHistory,
    setBaseStock,
    setPeriodBaseStock,
    addNurserySpeciesWithInitialStock,
    addTransaction,
    updateTransaction,
    addTransfer,
    getAvailableStock,
    deleteTransaction,
    voidTransaction,
    listTransactions,
    listBeds,
    saveBed,
    listBatches,
    saveBatch,
    listMaintenance,
    addMaintenance,
    syncMaintenancePending,
    saveTimesheetEntry,
    deleteTimesheetEntry,
    listTimesheets,
    syncTimesheetsPending,
    listAuditLogs,
    addAuditLog,
    listSources,
    addSource,
    getMonthlyReportDoc,
    listMonthlyReports,
    isMonthLocked,
    submitMonthlyReport,
    reviewMonthlyReport,
    reopenMonthlyReport,
    syncPending,
    getSyncUrl,
    setSyncUrl,
    testSyncUrl,
    pullFromCloud,
    pushSpeciesToCloud,
    deleteRemoteTransaction,
    getMonthlyNurseryReport,
    getCombinedSummary,
    getStockLedgerBreakdown,
    addStockAdjustment,
    exportBackupJSON,
    importBackupJSON,
    resetToSeed
  };
})();
