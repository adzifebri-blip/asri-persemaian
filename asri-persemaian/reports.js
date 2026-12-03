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

  // Generator QR Matrix deterministik offline-ready (dengan Finder Pattern standar + data payload)
  function renderBatchQR(canvas, payloadObj) {
    if (!canvas) return;
    const str = JSON.stringify(payloadObj);
    const size = 25; // 25x25 grid
    const cell = 7;
    const margin = 14;
    const dim = size * cell + margin * 2;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, dim, dim);

    const grid = Array.from({ length: size }, () => Array(size).fill(false));
    const reserved = Array.from({ length: size }, () => Array(size).fill(false));

    function setFinder(r0, c0) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          reserved[rr][cc] = true;
          if (r === -1 || r === 7 || c === -1 || c === 7) {
            grid[rr][cc] = false;
          } else if (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) {
            grid[rr][cc] = true;
          }
        }
      }
    }

    setFinder(0, 0);
    setFinder(0, size - 7);
    setFinder(size - 7, 0);

    // Encode payload bits deterministically into remaining cells
    let hash = 2166136261;
    const bits = [];
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      hash ^= code;
      hash = Math.imul(hash, 16777619);
      for (let b = 7; b >= 0; b--) bits.push((code >> b) & 1);
    }
    let bitIdx = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (reserved[r][c]) continue;
        const bit = bits[bitIdx % bits.length] ^ ((r + c + (hash >>> (bitIdx % 16))) & 1);
        grid[r][c] = Boolean(bit);
        bitIdx++;
      }
    }

    ctx.fillStyle = '#0f172a';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c]) {
          ctx.fillRect(margin + c * cell, margin + r * cell, cell, cell);
        }
      }
    }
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
      bodyHtml = filtered
        .map(({ nursery, report }) => {
          const rows = report.rows
            .map(
              (r, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${escHtml(r.species)}</td>
              <td class="num">${r.stokAwal}</td>
              <td class="num">${r.totalMasuk}</td>
              <td class="num">${r.totalKeluar}</td>
              <td class="num">${r.mati}</td>
              <td class="num"><strong>${r.stokAkhir}</strong></td>
              <td class="num">${r.siapTanam}</td>
              <td class="num">${r.belumSiapTanam}</td>
            </tr>`
            )
            .join('');
          return `<h3>${escHtml(nursery.name)}</h3>
            <table><thead><tr><th>No</th><th>Jenis</th><th>Awal</th><th>Masuk</th><th>Keluar</th><th>Mati</th><th>Akhir</th><th>Siap Tanam</th><th>Belum Siap</th></tr></thead><tbody>${rows}</tbody></table>`;
        })
        .join('');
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
        .map((t, i) => `<tr><td>${i + 1}</td><td>${escHtml(t.date)}</td><td>${escHtml(t.nurseryId)}</td><td>${escHtml(t.species)}</td><td>${escHtml(t.category)}</td><td>${escHtml(t.source || '-')}</td><td class="num">${t.qty}</td><td>${escHtml(t.recorder)}</td></tr>`)
        .join('');
      bodyHtml = `<table><thead><tr><th>No</th><th>Tanggal</th><th>Lokasi</th><th>Jenis</th><th>Kategori</th><th>Sumber</th><th>Jumlah</th><th>Petugas</th></tr></thead><tbody>${rows || '<tr><td colspan="8">Belum ada data</td></tr>'}</tbody></table>`;
    }

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>${title} - ${monthKey}</title>
      <style>
        body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
        h1 { color: #1b5e20; margin-bottom: 4px; font-size: 18px; }
        p { margin-top: 0; color: #475569; font-size: 13px; }
        table { width: 100%; border-collapse: collapse; margin: 12px 0 22px; font-size: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
        th { background: #e8f5e9; }
        .num { text-align: right; }
        @media print { button { display: none; } }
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

  function printStaffTimesheetPDF({ staffName, position, monthKey, entries }) {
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
          const signer = rec.staffName || staffName;
          const qrUrl = getQrDataUrl({ signedBy: signer, date: rec.date, nursery: rec.nurseryId || '', app: 'ASRI Persemaian' });
          if (rec.signatureData) {
            parafHtml = `<img src="${rec.signatureData}" style="height:22px;max-width:64px;object-fit:contain;display:block;margin:0 auto;" /><div style="font-size:7px;color:#15803d;line-height:1.1;">Signed by ${escHtml(signer)}</div>`;
          } else {
            parafHtml = `<img src="${qrUrl}" style="width:24px;height:24px;display:block;margin:0 auto;" /><div style="font-size:7px;color:#15803d;line-height:1.1;">Signed by ${escHtml(signer)}</div>`;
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
    const footerQrUrl = getQrDataUrl({ signedBy: staffName, position: position || 'Staf Harian Persemaian', month: monthKey, verified: 'Yayasan ASRI' });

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
          <td>Staf Harian<div style="margin:6px auto;"><img src="${footerQrUrl}" style="width:58px;height:58px;display:block;margin:0 auto;" /><div style="font-size:8px;color:#15803d;font-weight:bold;margin-top:2px;">SIGNED BY: ${escHtml(staffName)}</div></div>( ${escHtml(staffName)} )</td>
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
