// Salin seluruh kode ini ke Google Apps Script (Extensions -> Apps Script di Google Sheets Anda)
// Lalu Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone)

const SHEET_TX = 'Transaksi';
const SHEET_SPECIES = 'JenisBibit';

function ensureSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let txSheet = ss.getSheetByName(SHEET_TX);
  if (!txSheet) {
    txSheet = ss.insertSheet(SHEET_TX);
    txSheet.appendRow([
      'id',
      'date',
      'monthKey',
      'nurseryId',
      'species',
      'type',
      'category',
      'qty',
      'recorder',
      'notes',
      'createdAt',
      'deleted'
    ]);
    txSheet.setFrozenRows(1);
  }

  let spSheet = ss.getSheetByName(SHEET_SPECIES);
  if (!spSheet) {
    spSheet = ss.insertSheet(SHEET_SPECIES);
    spSheet.appendRow(['name', 'createdAt']);
    spSheet.setFrozenRows(1);
  }
  return { txSheet, spSheet };
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'pull';
  if (action === 'ping') {
    return jsonResponse({ ok: true, message: 'ASRI Persemaian Sync Active' });
  }

  const { txSheet, spSheet } = ensureSheets();
  const txRows = txSheet.getDataRange().getValues();
  const transactions = [];
  for (let i = 1; i < txRows.length; i++) {
    const r = txRows[i];
    if (!r[0] || r[11] === true || r[11] === 'TRUE') continue;
    transactions.push({
      id: String(r[0]),
      date: formatDateCell(r[1]),
      monthKey: String(r[2] || '').slice(0, 7),
      nurseryId: String(r[3]),
      species: String(r[4]),
      type: String(r[5]),
      category: String(r[6]),
      qty: Number(r[7]) || 0,
      recorder: String(r[8] || ''),
      notes: String(r[9] || ''),
      syncStatus: 'synced',
      createdAt: String(r[10] || '')
    });
  }

  const spRows = spSheet.getDataRange().getValues();
  const species = [];
  for (let i = 1; i < spRows.length; i++) {
    if (spRows[i][0]) {
      species.push({ name: String(spRows[i][0]), createdAt: String(spRows[i][1] || '') });
    }
  }

  return jsonResponse({ ok: true, transactions, species });
}

function doPost(e) {
  const payload = JSON.parse(e.postData.contents || '{}');
  const { txSheet, spSheet } = ensureSheets();

  if (payload.action === 'syncTransactions') {
    const incoming = Array.isArray(payload.transactions) ? payload.transactions : [];
    const existingData = txSheet.getDataRange().getValues();
    const existingIds = new Set();
    for (let i = 1; i < existingData.length; i++) {
      if (existingData[i][0]) existingIds.add(String(existingData[i][0]));
    }

    let added = 0;
    incoming.forEach((t) => {
      if (!t.id || existingIds.has(String(t.id))) return;
      existingIds.add(String(t.id));
      txSheet.appendRow([
        t.id,
        t.date,
        t.monthKey || String(t.date).slice(0, 7),
        t.nurseryId,
        t.species,
        t.type,
        t.category,
        Number(t.qty) || 0,
        t.recorder || '',
        t.notes || '',
        t.createdAt || new Date().toISOString(),
        false
      ]);
      added++;
    });

    return jsonResponse({ ok: true, added });
  }

  if (payload.action === 'addSpecies') {
    const names = Array.isArray(payload.names) ? payload.names : [];
    const existingData = spSheet.getDataRange().getValues();
    const existing = new Set();
    for (let i = 1; i < existingData.length; i++) {
      if (existingData[i][0]) existing.add(String(existingData[i][0]).toLowerCase());
    }
    let added = 0;
    names.forEach((name) => {
      const clean = String(name || '').trim();
      if (!clean || existing.has(clean.toLowerCase())) return;
      existing.add(clean.toLowerCase());
      spSheet.appendRow([clean, new Date().toISOString()]);
      added++;
    });
    return jsonResponse({ ok: true, added });
  }

  if (payload.action === 'deleteTransaction') {
    const targetId = String(payload.id || '');
    const data = txSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === targetId) {
        txSheet.getRange(i + 1, 12).setValue(true);
        return jsonResponse({ ok: true, deleted: true });
      }
    }
    return jsonResponse({ ok: true, deleted: false });
  }

  return jsonResponse({ ok: false, error: 'Unknown action' });
}

function formatDateCell(val) {
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(val || '').slice(0, 10);
}
