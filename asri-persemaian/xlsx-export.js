// Generator file Excel (.xlsx) murni JavaScript tanpa library eksternal (bekerja 100% offline)
// Menghasilkan 5 sheet: Laman Satong, Belakang Klinik, Sedahan Jaya, Stok Bibit, Survival Rate

(function () {
  function escXml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx) {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function buildWorksheetXml(rows, colWidths = []) {
    const colsXml = colWidths.length
      ? '<cols>' +
        colWidths
          .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
          .join('') +
        '</cols>'
      : '';

    const sheetData = rows
      .map((row, rIdx) => {
        const rNum = rIdx + 1;
        const cells = row
          .map((cell, cIdx) => {
            if (cell === null || cell === undefined || cell === '') return '';
            const ref = `${colLetter(cIdx)}${rNum}`;
            const isObj = typeof cell === 'object' && cell !== null;
            const val = isObj ? cell.v : cell;
            const style = isObj && cell.s ? ` s="${cell.s}"` : '';
            if (typeof val === 'number' && !Number.isNaN(val)) {
              return `<c r="${ref}"${style}><v>${val}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"${style}><is><t>${escXml(val)}</t></is></c>`;
          })
          .filter(Boolean)
          .join('');
        return `<row r="${rNum}">${cells}</row>`;
      })
      .join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${colsXml}
<sheetData>${sheetData}</sheetData>
</worksheet>`;
  }

  // CRC32 table for ZIP
  const crcTable = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[i] = c >>> 0;
  }
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function createZip(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(({ name, content }) => {
      const nameBytes = encoder.encode(name);
      const dataBytes = typeof content === 'string' ? encoder.encode(content) : content;
      const crc = crc32(dataBytes);

      // Local file header (30 bytes + name)
      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true); // STORE
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);

      localParts.push(local, dataBytes);

      // Central directory header (46 bytes + name)
      const central = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(nameBytes, 46);

      centralParts.push(central);
      offset += local.length + dataBytes.length;
    });

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    });
  }

  function formatMonthLabel(monthKey) {
    const [y, m] = monthKey.split('-').map(Number);
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    return `${months[(m || 1) - 1]} ${y}`;
  }

  async function exportMonthlyExcel(monthKey) {
    const summary = await window.ASRI_DB.getCombinedSummary(monthKey);
    const monthLabel = formatMonthLabel(monthKey);
    const sheets = [];

    // Style index: 0 = default, 1 = bold header, 2 = bold total
    const H = (v) => ({ v, s: 1 });
    const B = (v) => ({ v, s: 2 });

    // 1-3: Sheet per Persemaian
    summary.reports.forEach(({ nursery, report }) => {
      const rows = [
        [
          H(`REKAP BIBIT ${nursery.name.toUpperCase()} - ${monthLabel.toUpperCase()}`),
          '', '', '', '', '', '', '', '', '', '', '', '', '', ''
        ],
        [
          H('No'),
          H('Jenis Bibit'),
          H('Stok Awal'),
          H('Masuk: Disemai/Beli (Cabutan)'),
          H('Masuk: Bibit Pasien'),
          H('Masuk: Bibit Sahut'),
          H('Masuk: UMKM'),
          H('Masuk: Persemaian Lain'),
          H('Keluar: Reboisasi'),
          H('Keluar: GTF'),
          H('Keluar: Lain-lain'),
          H('Keluar: Persemaian Lain'),
          H('Mati'),
          H('Stok Akhir'),
          H('Keterangan')
        ]
      ];

      report.rows.forEach((r, idx) => {
        rows.push([
          idx + 1,
          r.species,
          r.stokAwal,
          r.inCats.disemai_cabutan || '',
          r.inCats.bibit_pasien || '',
          r.inCats.bibit_sahut || '',
          r.inCats.umkm || '',
          r.inCats.persemaian_lain || '',
          r.outCats.reboisasi || '',
          r.outCats.gtf || '',
          r.outCats.lain_lain || '',
          r.outCats.persemaian_lain || '',
          r.mati || '',
          r.stokAkhir,
          r.notes
        ]);
      });

      const t = report.totals;
      rows.push([
        '',
        B('TOTAL'),
        B(t.stokAwal),
        B(t.disemai_cabutan),
        B(t.bibit_pasien),
        B(t.bibit_sahut),
        B(t.umkm),
        B(t.in_persemaian_lain),
        B(t.reboisasi),
        B(t.gtf),
        B(t.lain_lain),
        B(t.out_persemaian_lain),
        B(t.mati),
        B(t.stokAkhir),
        ''
      ]);

      sheets.push({
        name: nursery.shortName,
        xml: buildWorksheetXml(rows, [5, 22, 12, 16, 13, 13, 10, 15, 13, 10, 12, 15, 9, 12, 26])
      });
    });

    // 4: Sheet Stok Bibit
    const stokRows = [
      [H(`Bibit Masuk & Total Stok Bulan ${monthLabel}`)],
      [
        H('No'),
        H('Lokasi'),
        H('Disemai/ Beli (Cabutan)'),
        H('Bibit Pasien'),
        H('Bibit Sahut'),
        H('UMKM'),
        H('Total Stok Bibit')
      ]
    ];
    let totCab = 0, totPas = 0, totSah = 0, totUmkm = 0, totAll = 0;
    summary.stokBibit.forEach((s, idx) => {
      totCab += s.disemai_cabutan;
      totPas += s.bibit_pasien;
      totSah += s.bibit_sahut;
      totUmkm += s.umkm;
      totAll += s.totalStok;
      stokRows.push([
        idx + 1,
        s.lokasi,
        s.disemai_cabutan,
        s.bibit_pasien,
        s.bibit_sahut,
        s.umkm,
        s.totalStok
      ]);
    });
    stokRows.push(['', B('Total Bibit'), B(totCab), B(totPas), B(totSah), B(totUmkm), B(totAll)]);
    sheets.push({
      name: 'Stok Bibit',
      xml: buildWorksheetXml(stokRows, [5, 28, 24, 14, 14, 10, 18])
    });

    // 5: Sheet Survival Rate
    const survRows = [
      [H(`Survival Rate bibit di persemaian bulan ${monthLabel}`)],
      [
        H('No'),
        H('Lokasi'),
        H('Total Bibit'),
        H('Jumlah Bibit Mati (batang)'),
        H('Persentase Bibit Mati (%)'),
        H('Survival Rate (%)')
      ]
    ];
    summary.survivalRate.forEach((s, idx) => {
      survRows.push([idx + 1, s.lokasi, s.totalBibit, s.mati, `${s.pctMati}%`, `${s.pctSurvival}%`]);
    });
    survRows.push(['', '', '', '', B('Rata-rata'), B(`${summary.avgSurvival}%`)]);
    sheets.push({
      name: 'Survival Rate',
      xml: buildWorksheetXml(survRows, [5, 28, 14, 24, 22, 18])
    });

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheets
      .map((s, i) => `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('\n    ')}
  </sheets>
</workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD9EAD3"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color auto="1"/></left>
      <right style="thin"><color auto="1"/></right>
      <top style="thin"><color auto="1"/></top>
      <bottom style="thin"><color auto="1"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;

    const zipFiles = [
      { name: '[Content_Types].xml', content: contentTypes },
      { name: '_rels/.rels', content: rootRels },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: wbRels },
      { name: 'xl/styles.xml', content: stylesXml },
      ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, content: s.xml }))
    ];

    const blob = createZip(zipFiles);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Rekap_Bibit_ASRI_${monthKey}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  window.ASRI_XLSX = { exportMonthlyExcel };
})();
