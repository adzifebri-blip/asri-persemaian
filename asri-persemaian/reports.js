// Modul Grafik Canvas (Offline), Laporan Cetak/PDF, dan QR Code Batch untuk ASRI Persemaian

(function () {
  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function drawBarChart(canvas, labels, seriesList) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 420;
    const height = 210;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const padL = 48;
    const padR = 14;
    const padT = 28;
    const padB = 34;
    const chartW = Math.max(80, width - padL - padR);
    const chartH = Math.max(60, height - padT - padB);

    let maxVal = 1;
    seriesList.forEach((s) => s.data.forEach((v) => { if (v > maxVal) maxVal = v; }));

    // Gridlines
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px system-ui, sans-serif';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (chartH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      const val = Math.round(maxVal * (1 - i / 4));
      ctx.textAlign = 'right';
      ctx.fillText(val >= 1000 ? (val / 1000).toFixed(1) + 'k' : String(val), padL - 6, y + 4);
    }

    // Legend
    let lx = padL;
    seriesList.forEach((s) => {
      ctx.fillStyle = s.color;
      ctx.fillRect(lx, 6, 10, 10);
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'left';
      ctx.fillText(s.label, lx + 14, 15);
      lx += ctx.measureText(s.label).width + 28;
    });

    // Bars
    const groupCount = labels.length || 1;
    const groupW = chartW / groupCount;
    const barW = Math.max(6, Math.min(26, (groupW - 10) / seriesList.length));

    labels.forEach((lbl, gIdx) => {
      const groupX = padL + gIdx * groupW + (groupW - barW * seriesList.length) / 2;
      seriesList.forEach((s, sIdx) => {
        const val = s.data[gIdx] || 0;
        const barH = (val / maxVal) * chartH;
        const x = groupX + sIdx * barW;
        const y = padT + chartH - barH;
        ctx.fillStyle = s.color;
        ctx.fillRect(x, y, barW - 2, barH);
      });
      ctx.fillStyle = '#334155';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, padL + gIdx * groupW + groupW / 2, height - 12);
    });
  }

  // Generator QR Code standar ISO/IEC 18004 (100% offline, dapat di-scan kamera HP)
  const QR_EXP = new Uint8Array(512);
  const QR_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      QR_EXP[i] = x;
      QR_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255];
  })();

  function qrMul(a, b) {
    return a === 0 || b === 0 ? 0 : QR_EXP[QR_LOG[a] + QR_LOG[b]];
  }

  function qrRsEc(data, ecCount) {
    let gen = [1];
    for (let i = 0; i < ecCount; i++) {
      const next = new Array(gen.length + 1).fill(0);
      const factor = QR_EXP[i];
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= qrMul(gen[j], factor);
      }
      gen = next;
    }
    const res = new Array(data.length + ecCount).fill(0);
    for (let i = 0; i < data.length; i++) res[i] = data[i];
    for (let i = 0; i < data.length; i++) {
      const coef = res[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) res[i + j] ^= qrMul(gen[j], coef);
      }
    }
    return res.slice(data.length);
  }

  function encodeQrMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    // Tabel versi ECC Level L (Byte mode, 8-bit length untuk V1-V7)
    const specs = [
      { ver: 1, size: 21, cap: 17, totalData: 19, ecPerBlock: 7, blocks: 1, align: [] },
      { ver: 2, size: 25, cap: 32, totalData: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
      { ver: 3, size: 29, cap: 53, totalData: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
      { ver: 4, size: 33, cap: 78, totalData: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
      { ver: 5, size: 37, cap: 106, totalData: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
      { ver: 6, size: 41, cap: 134, totalData: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
      { ver: 7, size: 45, cap: 154, totalData: 156, ecPerBlock: 20, blocks: 2, align: [6, 22, 38] }
    ];
    const spec = specs.find((s) => bytes.length <= s.cap) || specs[specs.length - 1];
    const usedBytes = bytes.slice(0, spec.cap);

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4); // Byte mode
    pushBits(usedBytes.length, 8);
    usedBytes.forEach((b) => pushBits(b, 8));
    const maxBits = spec.totalData * 8;
    pushBits(0, Math.min(4, maxBits - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    let padIdx = 0;
    while (bits.length < maxBits) {
      pushBits(padIdx % 2 === 0 ? 0xec : 0x11, 8);
      padIdx++;
    }

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataBytes.push(b);
    }

    const blockSize = Math.floor(spec.totalData / spec.blocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
      const slice = dataBytes.slice(b * blockSize, (b + 1) * blockSize);
      dataBlocks.push(slice);
      ecBlocks.push(qrRsEc(slice, spec.ecPerBlock));
    }
    const finalBytes = [];
    for (let i = 0; i < blockSize; i++) {
      for (let b = 0; b < spec.blocks; b++) finalBytes.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
      for (let b = 0; b < spec.blocks; b++) finalBytes.push(ecBlocks[b][i]);
    }

    const finalBits = [];
    finalBytes.forEach((b) => {
      for (let i = 7; i >= 0; i--) finalBits.push((b >> i) & 1);
    });

    const N = spec.size;
    const grid = Array.from({ length: N }, () => Array(N).fill(false));
    const isFunc = Array.from({ length: N }, () => Array(N).fill(false));

    function setMod(r, c, val) {
      if (r < 0 || r >= N || c < 0 || c >= N) return;
      grid[r][c] = Boolean(val);
      isFunc[r][c] = true;
    }

    function setFinder(r0, c0) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
          const dark =
            r >= 0 && r <= 6 && c >= 0 && c <= 6 &&
            (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          setMod(rr, cc, dark);
        }
      }
    }

    function setAlign(r0, c0) {
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const dark = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
          setMod(r0 + r, c0 + c, dark);
        }
      }
    }

    setFinder(0, 0);
    setFinder(0, N - 7);
    setFinder(N - 7, 0);

    for (let i = 0; i < spec.align.length; i++) {
      for (let j = 0; j < spec.align.length; j++) {
        const r = spec.align[i];
        const c = spec.align[j];
        if ((r === 6 && c === 6) || (r === 6 && c === N - 7) || (r === N - 7 && c === 6)) continue;
        setAlign(r, c);
      }
    }

    for (let i = 8; i < N - 8; i++) {
      if (!isFunc[6][i]) setMod(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setMod(i, 6, i % 2 === 0);
    }
    setMod(4 * spec.ver + 9, 8, true);

    // Reserve format info
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) isFunc[8][i] = true;
      if (!isFunc[i][8]) isFunc[i][8] = true;
    }
    for (let i = N - 8; i < N; i++) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
    // Version 7 version info (0x07c94)
    if (spec.ver === 7) {
      const vBits = 0x07c94;
      for (let i = 0; i < 18; i++) {
        const bit = Boolean((vBits >> i) & 1);
        const a = Math.floor(i / 3);
        const b = N - 11 + (i % 3);
        setMod(a, b, bit);
        setMod(b, a, bit);
      }
    }

    // Place data bits (standard zig-zag)
    let bitIdx = 0;
    let upward = true;
    for (let right = N - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < N; step++) {
        const r = upward ? N - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (!isFunc[r][c]) {
            grid[r][c] = bitIdx < finalBits.length ? Boolean(finalBits[bitIdx]) : false;
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    // Format info ECC-L (01) untuk mask 0..7 (sudah BCH + XOR 0x5412)
    const FORMAT_L = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976];
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyMaskAndFormat(maskIdx) {
      const mGrid = grid.map((row, r) =>
        row.map((v, c) => (isFunc[r][c] ? v : maskFns[maskIdx](r, c) ? !v : v))
      );
      const fmt = FORMAT_L[maskIdx];
      for (let i = 0; i < 6; i++) mGrid[8][i] = Boolean((fmt >> (14 - i)) & 1);
      mGrid[8][7] = Boolean((fmt >> 8) & 1);
      mGrid[8][8] = Boolean((fmt >> 7) & 1);
      mGrid[7][8] = Boolean((fmt >> 6) & 1);
      for (let i = 0; i < 6; i++) mGrid[5 - i][8] = Boolean((fmt >> (5 - i)) & 1);
      for (let i = 0; i < 7; i++) mGrid[N - 1 - i][8] = Boolean((fmt >> i) & 1);
      for (let i = 0; i < 8; i++) mGrid[8][N - 8 + i] = Boolean((fmt >> (7 + i)) & 1);
      return mGrid;
    }

    function penaltyScore(mGrid) {
      let score = 0;
      for (let r = 0; r < N; r++) {
        let run = 1;
        for (let c = 1; c < N; c++) {
          if (mGrid[r][c] === mGrid[r][c - 1]) run++;
          else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) score += 3 + (run - 5);
      }
      for (let c = 0; c < N; c++) {
        let run = 1;
        for (let r = 1; r < N; r++) {
          if (mGrid[r][c] === mGrid[r - 1][c]) run++;
          else { if (run >= 5) score += 3 + (run - 5); run = 1; }
        }
        if (run >= 5) score += 3 + (run - 5);
      }
      for (let r = 0; r < N - 1; r++) {
        for (let c = 0; c < N - 1; c++) {
          const v = mGrid[r][c];
          if (v === mGrid[r][c + 1] && v === mGrid[r + 1][c] && v === mGrid[r + 1][c + 1]) score += 3;
        }
      }
      return score;
    }

    let bestGrid = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const candidate = applyMaskAndFormat(m);
      const sc = penaltyScore(candidate);
      if (sc < bestScore) {
        bestScore = sc;
        bestGrid = candidate;
      }
    }
    return bestGrid;
  }

  function renderBatchQR(canvas, payloadObj) {
    if (!canvas) return;
    const str = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
    const grid = encodeQrMatrix(str);
    const size = grid.length;
    const cell = 6;
    const margin = cell * 4; // Quiet zone standar minimal 4 modul agar mudah di-scan HP
    const dim = size * cell + margin * 2;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#000000';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) {
          ctx.fillRect(margin + c * cell, margin + r * cell, cell, cell);
        }
      }
    }
  }

  function fmtIdNum(val) {
    return (Number(val) || 0).toLocaleString('id-ID');
  }

  async function printStructuredReport(reportType, monthKey, nurseryFilter) {
    const summary = await window.ASRI_DB.getCombinedSummary(monthKey);
    const allTx = await window.ASRI_DB.listTransactions(false);
    const maint = await window.ASRI_DB.listMaintenance(nurseryFilter);
    const titleMap = {
      stok: 'Laporan Stok Bibit per Persemaian',
      produksi: 'Laporan Produksi Bibit (Bibit Masuk)',
      pemeliharaan: 'Laporan Kegiatan Pemeliharaan',
      seleksi: 'Laporan Seleksi & Kesiapan Tanam',
      distribusi: 'Laporan Distribusi Bibit (Bibit Keluar)'
    };
    const title = titleMap[reportType] || 'Laporan Persemaian ASRI';
    let bodyHtml = '';

    if (reportType === 'stok' || reportType === 'seleksi') {
      const filtered = summary.reports.filter((r) => nurseryFilter === 'all' || r.nursery.id === nurseryFilter);
      const grandTotals = {
        stokAwal: 0,
        totalMasuk: 0,
        totalKeluar: 0,
        mati: 0,
        stokAkhir: 0,
        siapTanam: 0,
        belumSiapTanam: 0
      };
      const nurserySubtotals = [];

      bodyHtml = filtered
        .map(({ nursery, report }) => {
          const nTotal = (report.rows || []).reduce(
            (acc, r) => {
              acc.stokAwal += Number(r.stokAwal) || 0;
              acc.totalMasuk += Number(r.totalMasuk) || 0;
              acc.totalKeluar += Number(r.totalKeluar) || 0;
              acc.mati += Number(r.mati) || 0;
              acc.stokAkhir += Number(r.stokAkhir) || 0;
              acc.siapTanam += Number(r.siapTanam) || 0;
              acc.belumSiapTanam += Number(r.belumSiapTanam) || 0;
              return acc;
            },
            { stokAwal: 0, totalMasuk: 0, totalKeluar: 0, mati: 0, stokAkhir: 0, siapTanam: 0, belumSiapTanam: 0 }
          );

          grandTotals.stokAwal += nTotal.stokAwal;
          grandTotals.totalMasuk += nTotal.totalMasuk;
          grandTotals.totalKeluar += nTotal.totalKeluar;
          grandTotals.mati += nTotal.mati;
          grandTotals.stokAkhir += nTotal.stokAkhir;
          grandTotals.siapTanam += nTotal.siapTanam;
          grandTotals.belumSiapTanam += nTotal.belumSiapTanam;
          nurserySubtotals.push({ name: nursery.name, ...nTotal });

          const rows = (report.rows || [])
            .map(
              (r, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${escHtml(r.species)}</td>
              <td class="num">${fmtIdNum(r.stokAwal)}</td>
              <td class="num">${fmtIdNum(r.totalMasuk)}</td>
              <td class="num">${fmtIdNum(r.totalKeluar)}</td>
              <td class="num">${fmtIdNum(r.mati)}</td>
              <td class="num"><strong>${fmtIdNum(r.stokAkhir)}</strong></td>
              <td class="num">${fmtIdNum(r.siapTanam)}</td>
              <td class="num">${fmtIdNum(r.belumSiapTanam)}</td>
            </tr>`
            )
            .join('');

          const totalRow = `
            <tr class="total-row">
              <td></td>
              <td>TOTAL</td>
              <td class="num">${fmtIdNum(nTotal.stokAwal)}</td>
              <td class="num">${fmtIdNum(nTotal.totalMasuk)}</td>
              <td class="num">${fmtIdNum(nTotal.totalKeluar)}</td>
              <td class="num">${fmtIdNum(nTotal.mati)}</td>
              <td class="num">${fmtIdNum(nTotal.stokAkhir)}</td>
              <td class="num">${fmtIdNum(nTotal.siapTanam)}</td>
              <td class="num">${fmtIdNum(nTotal.belumSiapTanam)}</td>
            </tr>`;

          return `<h3>${escHtml(nursery.name)}</h3>
            <table>
              <thead>
                <tr><th>No</th><th>Jenis</th><th class="num">Awal</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Mati</th><th class="num">Akhir</th><th class="num">Siap Tanam</th><th class="num">Belum Siap</th></tr>
              </thead>
              <tbody>
                ${rows || '<tr><td colspan="9" style="text-align:center;color:#64748b;">Belum ada data bibit pada periode ini</td></tr>'}
                ${totalRow}
              </tbody>
            </table>`;
        })
        .join('');

      if (filtered.length > 1) {
        const subRows = nurserySubtotals
          .map(
            (s, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${escHtml(s.name)}</td>
            <td class="num">${fmtIdNum(s.stokAwal)}</td>
            <td class="num">${fmtIdNum(s.totalMasuk)}</td>
            <td class="num">${fmtIdNum(s.totalKeluar)}</td>
            <td class="num">${fmtIdNum(s.mati)}</td>
            <td class="num"><strong>${fmtIdNum(s.stokAkhir)}</strong></td>
            <td class="num">${fmtIdNum(s.siapTanam)}</td>
            <td class="num">${fmtIdNum(s.belumSiapTanam)}</td>
          </tr>`
          )
          .join('');
        bodyHtml += `
          <div class="grand-total-section">
            <h3>TOTAL KESELURUHAN (${filtered.length} Persemaian)</h3>
            <table>
              <thead>
                <tr><th>No</th><th>Persemaian</th><th class="num">Awal</th><th class="num">Masuk</th><th class="num">Keluar</th><th class="num">Mati</th><th class="num">Akhir</th><th class="num">Siap Tanam</th><th class="num">Belum Siap</th></tr>
              </thead>
              <tbody>
                ${subRows}
                <tr class="total-row">
                  <td></td>
                  <td>TOTAL KESELURUHAN</td>
                  <td class="num">${fmtIdNum(grandTotals.stokAwal)}</td>
                  <td class="num">${fmtIdNum(grandTotals.totalMasuk)}</td>
                  <td class="num">${fmtIdNum(grandTotals.totalKeluar)}</td>
                  <td class="num">${fmtIdNum(grandTotals.mati)}</td>
                  <td class="num">${fmtIdNum(grandTotals.stokAkhir)}</td>
                  <td class="num">${fmtIdNum(grandTotals.siapTanam)}</td>
                  <td class="num">${fmtIdNum(grandTotals.belumSiapTanam)}</td>
                </tr>
              </tbody>
            </table>
          </div>`;
      }
    } else if (reportType === 'pemeliharaan') {
      const rows = maint
        .filter((m) => m.monthKey === monthKey)
        .map((m, i) => `<tr><td>${i + 1}</td><td>${escHtml(m.date)}</td><td>${escHtml(m.nurseryId)}</td><td>${escHtml(m.activityType)}</td><td>${escHtml(m.bedId || '-')}</td><td>${escHtml(m.species || '-')}</td><td>${escHtml(m.recorder)}</td><td>${escHtml(m.notes || '')}</td></tr>`)
        .join('');
      bodyHtml = `<table><thead><tr><th>No</th><th>Tanggal</th><th>Lokasi</th><th>Kegiatan</th><th>Bedeng</th><th>Jenis</th><th>Petugas</th><th>Keterangan</th></tr></thead><tbody>${rows || '<tr><td colspan="8">Belum ada data</td></tr>'}</tbody></table>`;
    } else {
      const targetType = reportType === 'produksi' ? 'masuk' : 'keluar';
      const rows = allTx
        .filter((t) => t.monthKey === monthKey && t.type === targetType && (nurseryFilter === 'all' || t.nurseryId === nurseryFilter))
        .map((t, i) => `<tr><td>${i + 1}</td><td>${escHtml(t.date)}</td><td>${escHtml(t.nurseryId)}</td><td>${escHtml(t.species)}</td><td>${escHtml(t.category)}</td><td>${escHtml(t.source || '-')}</td><td class="num">${fmtIdNum(t.qty)}</td><td>${escHtml(t.recorder)}</td></tr>`)
        .join('');
      bodyHtml = `<table><thead><tr><th>No</th><th>Tanggal</th><th>Lokasi</th><th>Jenis</th><th>Kategori</th><th>Sumber</th><th class="num">Jumlah</th><th>Petugas</th></tr></thead><tbody>${rows || '<tr><td colspan="8">Belum ada data</td></tr>'}</tbody></table>`;
    }

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>${title} - ${monthKey}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
        h1 { color: #1b5e20; margin-bottom: 4px; font-size: 18px; }
        h3 { color: #14532d; margin: 18px 0 6px; font-size: 14px; }
        p { margin-top: 0; color: #475569; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; margin: 8px 0 20px; font-size: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
        th { background: #e8f5e9; color: #14532d; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .num { text-align: right; }
        tr.total-row td {
          font-weight: 700;
          background: #dcfce7 !important;
          border-top: 2px solid #15803d;
          border-bottom: 2px solid #15803d;
          color: #14532d;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .grand-total-section { margin-top: 24px; page-break-inside: avoid; }
        @media print { button { display: none; } body { padding: 8px; } }
      </style></head><body>
      <button onclick="window.print()" style="padding:8px 14px;background:#1b5e20;color:#fff;border:none;border-radius:6px;cursor:pointer;margin-bottom:12px;">🖨️ Cetak / Simpan PDF</button>
      <h1>Yayasan ASRI — ${title}</h1>
      <p>Periode: ${monthKey} | Dicetak: ${new Date().toLocaleString('id-ID')}</p>
      ${bodyHtml}
      </body></html>`);
    win.document.close();
  }

  function getQrDataUrl(payloadObj) {
    const c = document.createElement('canvas');
    renderBatchQR(c, payloadObj);
    return c.toDataURL('image/png');
  }

  function resolveStaffIdentity(rawName, rawPosition) {
    let name = (rawName || '').trim();
    let pos = (rawPosition || '').trim();
    if (/^staf\s+/i.test(name) && pos && !/staf|koordinator|admin|kepala/i.test(pos)) {
      name = pos;
      pos = 'Staf Harian Persemaian';
    }
    return {
      staffName: name || 'Staf Persemaian',
      position: pos || 'Staf Harian Persemaian'
    };
  }

  function printStaffTimesheetPDF({ staffName, position, monthKey, entries }) {
    const resolvedHeader = resolveStaffIdentity(staffName, position);
    staffName = resolvedHeader.staffName;
    position = resolvedHeader.position;
    const [y, m] = (monthKey || '2026-12').split('-').map(Number);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const daysId = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const daysInMonth = new Date(y, m, 0).getDate();
    const entryMap = new Map((entries || []).map((e) => [e.date, e]));

    let rowsHtml = '';
    for (let d = 1; d <= 31; d++) {
      if (d <= daysInMonth) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dt = new Date(y, m - 1, d);
        const dayName = daysId[dt.getDay()];
        const rec = entryMap.get(dateStr);
        let parafHtml = '';
        if (rec) {
          const signer = resolveStaffIdentity(rec.staffName || staffName, rec.position || position).staffName;
          const qrUrl = getQrDataUrl(`SIGNED BY: ${signer}\nTanggal: ${rec.date}\nYayasan ASRI Persemaian`);
          if (rec.signatureData) {
            parafHtml = `<img src="${rec.signatureData}" style="height:24px;max-width:64px;object-fit:contain;display:block;margin:0 auto;" /><div style="font-size:7px;color:#15803d;line-height:1.1;">Signed by ${escHtml(signer)}</div>`;
          } else {
            parafHtml = `<img src="${qrUrl}" style="width:32px;height:32px;display:block;margin:0 auto;image-rendering:pixelated;" /><div style="font-size:7px;color:#15803d;line-height:1.1;">Signed by ${escHtml(signer)}</div>`;
          }
        }
        rowsHtml += `<tr>
          <td style="text-align:center;">${d}</td>
          <td style="text-align:center;white-space:nowrap;">${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}</td>
          <td>${dayName}</td>
          <td>${escHtml(rec ? rec.description : '')}</td>
          <td style="text-align:center;padding:2px 4px;">${parafHtml}</td>
        </tr>`;
      } else {
        rowsHtml += `<tr><td style="text-align:center;">${d}</td><td></td><td></td><td></td><td></td></tr>`;
      }
    }
    const footerQrUrl = getQrDataUrl(`SIGNED BY: ${staffName}\nJabatan: ${position || 'Staf Harian Persemaian'}\nBulan: ${monthKey}\nYayasan ASRI Persemaian`);

    const win = window.open('', '_blank', 'width=900,height=750');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Timesheet ${escHtml(staffName)} - ${monthKey}</title>
      <style>
        @page { size: A4; margin: 12mm 14mm; }
        body { font-family: Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; padding: 16px; }
        .meta { width: 100%; margin-bottom: 10px; border-collapse: collapse; }
        .meta td { border: none; padding: 3px 6px; font-weight: bold; }
        h2 { text-align: center; margin: 8px 0 10px; font-size: 14px; text-transform: uppercase; }
        table.ts { width: 100%; border-collapse: collapse; }
        table.ts th, table.ts td { border: 1px solid #334155; padding: 4px 6px; height: 19px; }
        table.ts th { background: #e8f5e9; text-align: center; }
        .sig { width: 100%; margin-top: 22px; border-collapse: collapse; }
        .sig td { border: none; text-align: center; vertical-align: top; width: 50%; }
        .sig-space { height: 55px; }
        @media print { button { display: none; } body { padding: 0; } }
      </style></head><body>
      <button onclick="window.print()" style="padding:8px 14px;background:#1b5e20;color:#fff;border:none;border-radius:6px;cursor:pointer;margin-bottom:10px;">🖨️ Cetak / Simpan PDF</button>
      <table class="meta">
        <tr><td style="width:120px;">NAMA STAF</td><td>: ${escHtml(staffName)}</td><td style="width:80px;">BULAN</td><td>: ${months[(m || 1) - 1]} ${y}</td></tr>
        <tr><td>JABATAN</td><td>: ${escHtml(position || 'Staf Harian Persemaian')}</td><td></td><td></td></tr>
      </table>
      <h2>Timesheet / Kalender Aktivitas Harian</h2>
      <table class="ts">
        <thead>
          <tr><th style="width:32px;">No</th><th style="width:82px;">Tanggal</th><th style="width:65px;">Hari</th><th>Deskripsi Kegiatan</th><th style="width:55px;">Paraf</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <table class="sig">
        <tr><td colspan="2" style="padding-bottom:6px;">Mengetahui,</td></tr>
        <tr>
          <td>Staf Harian<div style="margin:6px auto;"><img src="${footerQrUrl}" style="width:74px;height:74px;display:block;margin:0 auto;image-rendering:pixelated;" /><div style="font-size:8px;color:#15803d;font-weight:bold;margin-top:2px;">SIGNED BY: ${escHtml(staffName)}</div></div>( ${escHtml(staffName)} )</td>
          <td>Koordinator<div class="sig-space"></div>( Koordinator Persemaian )</td>
        </tr>
      </table>
      </body></html>`);
    win.document.close();
  }

  window.ASRI_REPORTS = {
    drawBarChart,
    renderBatchQR,
    getQrDataUrl,
    printStructuredReport,
    printStaffTimesheetPDF
  };
})();
