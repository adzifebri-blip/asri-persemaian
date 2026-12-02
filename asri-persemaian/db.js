// Offline-first IndexedDB storage & automatic monthly rollover calculation engine

(function () {
  const DB_NAME = 'asri_persemaian_db';
  const DB_VERSION = 1;
  let dbInstance = null;

  function openDB() {
    if (dbInstance) return Promise.resolve(dbInstance);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('species')) {
          db.createObjectStore('species', { keyPath: 'name' });
        }
        if (!db.objectStoreNames.contains('transactions')) {
          const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
          txStore.createIndex('monthKey', 'monthKey', { unique: false });
          txStore.createIndex('nurseryId', 'nurseryId', { unique: false });
        }
        if (!db.objectStoreNames.contains('baseStocks')) {
          // key: `${nurseryId}__${species}` -> { key, nurseryId, species, baseMonth, qty }
          db.createObjectStore('baseStocks', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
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

  async function initSeedIfEmpty() {
    const initialized = await getOne('meta', 'seeded_v3');
    if (initialized) return;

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

  async function listSpecies() {
    const rows = await getAll('species');
    return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  async function addSpecies(names) {
    const list = Array.isArray(names) ? names : [names];
    const clean = list.map((s) => s.trim()).filter(Boolean);
    if (!clean.length) return 0;
    const existing = new Set((await listSpecies()).map((s) => s.name.toLowerCase()));
    let added = 0;
    await withStore('species', 'readwrite', (store) => {
      clean.forEach((name) => {
        if (!existing.has(name.toLowerCase())) {
          existing.add(name.toLowerCase());
          store.put({ name, createdAt: new Date().toISOString() });
          added++;
        }
      });
    });
    return added;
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
      qty: Number(txInput.qty) || 0,
      recorder: txInput.recorder || 'Staf Lapangan',
      notes: txInput.notes || '',
      syncStatus: isOnline ? 'synced' : 'pending',
      createdAt: new Date().toISOString()
    };
    await withStore('transactions', 'readwrite', (store) => {
      store.put(record);
    });
    return record;
  }

  async function addTransfer({ date, fromNurseryId, toNurseryId, species, qty, recorder, notes }, isOnline) {
    const outTx = await addTransaction(
      {
        date,
        nurseryId: fromNurseryId,
        species,
        type: 'keluar',
        category: 'persemaian_lain',
        qty,
        recorder,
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
        qty,
        recorder,
        notes: `Terima dari ${getNurseryShort(fromNurseryId)}${notes ? ' - ' + notes : ''}`
      },
      isOnline
    );
    return [outTx, inTx];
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

  async function listTransactions() {
    const rows = await getAll('transactions');
    return rows.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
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
    return pending.length;
  }

  function getSyncUrl() {
    return (localStorage.getItem('asri_sync_url') || window.ASRI_DATA.DEFAULT_SYNC_URL || '').trim();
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
    if (Array.isArray(data.transactions)) {
      const localTx = await getAll('transactions');
      const localIds = new Set(localTx.map((t) => t.id));
      const toInsert = data.transactions.filter((t) => t.id && !localIds.has(t.id));
      if (toInsert.length) {
        await withStore('transactions', 'readwrite', (store) => {
          toInsert.forEach((t) => store.put({ ...t, syncStatus: 'synced' }));
        });
        pulledTx = toInsert.length;
      }
    }
    return { pulledTx, pulledSpecies };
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
      listSpecies(),
      getAll('transactions'),
      getAll('baseStocks')
    ]);

    const baseMap = new Map();
    allBase
      .filter((b) => b.nurseryId === nurseryId)
      .forEach((b) => baseMap.set(b.species, b));

    const nurseryTx = allTx.filter((t) => t.nurseryId === nurseryId);

    const rows = speciesList.map((sp) => {
      const name = sp.name;
      const base = baseMap.get(name);
      let stokAwal = 0;

      if (base) {
        if (base.baseMonth <= targetMonth) {
          stokAwal = base.qty;
        }
      }

      // Rollover otomatis: tambahkan semua transaksi sebelum targetMonth (dan >= baseMonth jika ada)
      nurseryTx.forEach((t) => {
        if (t.species !== name) return;
        if (t.monthKey < targetMonth && (!base || t.monthKey >= base.baseMonth)) {
          if (t.type === 'masuk') stokAwal += t.qty;
          else if (t.type === 'keluar' || t.type === 'mati') stokAwal -= t.qty;
          else if (t.type === 'opname') stokAwal += t.qty;
        }
      });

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
      const notesArr = [];

      nurseryTx.forEach((t) => {
        if (t.species !== name || t.monthKey !== targetMonth) return;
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
      const stokAkhir = Math.max(0, stokAwal + totalMasuk - totalKeluar - mati + opnameAdj);

      return {
        species: name,
        stokAwal,
        inCats,
        totalMasuk,
        outCats,
        totalKeluar,
        mati,
        opnameAdj,
        stokAkhir,
        notes: [...new Set(notesArr)].join('; ')
      };
    });

    // Filter baris yang punya aktivitas atau stok > 0 agar tabel rapi, atau tampilkan semua jika diminta
    const activeRows = rows.filter(
      (r) => r.stokAwal > 0 || r.totalMasuk > 0 || r.totalKeluar > 0 || r.mati > 0 || r.stokAkhir > 0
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
        acc.reboisasi += r.outCats.reboisasi;
        acc.gtf += r.outCats.gtf;
        acc.lain_lain += r.outCats.lain_lain;
        acc.out_persemaian_lain += r.outCats.persemaian_lain;
        acc.totalKeluar += r.totalKeluar;
        acc.mati += r.mati;
        acc.stokAkhir += r.stokAkhir;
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
        reboisasi: 0,
        gtf: 0,
        lain_lain: 0,
        out_persemaian_lain: 0,
        totalKeluar: 0,
        mati: 0,
        stokAkhir: 0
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
        const pctMati = totalHidup > 0 ? (mati / totalHidup) * 100 : 0;
        const pctSurvival = 100 - pctMati;
        return {
          nurseryId: nursery.id,
          lokasi: nursery.name,
          totalBibit: totalHidup,
          mati,
          pctMati: Number(pctMati.toFixed(2)),
          pctSurvival: Number(pctSurvival.toFixed(2))
        };
      });

    const avgSurvival =
      survivalRate.length > 0
        ? Number((survivalRate.reduce((s, r) => s + r.pctSurvival, 0) / survivalRate.length).toFixed(2))
        : 100;

    return { reports, stokBibit, survivalRate, avgSurvival };
  }

  async function exportBackupJSON() {
    const [species, transactions, baseStocks] = await Promise.all([
      getAll('species'),
      getAll('transactions'),
      getAll('baseStocks')
    ]);
    return JSON.stringify({ exportedAt: new Date().toISOString(), species, transactions, baseStocks }, null, 2);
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

  window.ASRI_DB = {
    initSeedIfEmpty,
    listSpecies,
    addSpecies,
    setBaseStock,
    addTransaction,
    addTransfer,
    deleteTransaction,
    listTransactions,
    syncPending,
    getSyncUrl,
    setSyncUrl,
    testSyncUrl,
    pullFromCloud,
    pushSpeciesToCloud,
    deleteRemoteTransaction,
    getMonthlyNurseryReport,
    getCombinedSummary,
    exportBackupJSON,
    importBackupJSON,
    resetToSeed
  };
})();
