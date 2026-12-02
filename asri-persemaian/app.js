(function () {
  const state = {
    currentView: 'input',
    txType: 'masuk',
    reportSheet: 'stok_bibit',
    reportMonth: '2026-12',
    simulatedOffline: false,
    currentUser: null
  };

  function getUsers() {
    try {
      const saved = JSON.parse(localStorage.getItem('asri_users_v1') || 'null');
      if (Array.isArray(saved) && saved.length) return saved;
    } catch (_) {}
    return window.ASRI_DATA.USERS;
  }

  function saveUsers(users) {
    localStorage.setItem('asri_users_v1', JSON.stringify(users));
  }

  function applyRolePermissions(user) {
    state.currentUser = user;
    const isCoord = user.role === 'coordinator';
    document.getElementById('userRoleSubtitle').textContent = `${user.name} (${isCoord ? 'Koordinator' : 'Staf Lapangan'})`;

    // Staf bisa melihat Input, Rekap (persemaiannya sendiri), dan Riwayat; hanya Master & Data khusus Koordinator
    document.querySelectorAll('[data-view="dashboard"]').forEach((el) => el.classList.remove('hidden'));
    document.querySelectorAll('[data-view="settings"]').forEach((el) => {
      el.classList.toggle('hidden', !isCoord);
    });

    // Atur subtab Rekap sesuai peran
    document.querySelectorAll('#reportSubtabs .subtab').forEach((btn) => {
      if (isCoord) {
        btn.classList.remove('hidden');
      } else {
        btn.classList.toggle('hidden', btn.dataset.sheet !== user.nurseryId);
      }
    });
    state.reportSheet = isCoord ? 'stok_bibit' : user.nurseryId;
    document.querySelectorAll('#reportSubtabs .subtab').forEach((b) => {
      b.classList.toggle('active', b.dataset.sheet === state.reportSheet);
    });
    document.getElementById('btnExportXlsx')?.classList.toggle('hidden', !isCoord);

    // Kunci persemaian jika login sebagai Staf
    const txNursery = document.getElementById('txNursery');
    if (!isCoord && user.nurseryId !== 'all') {
      txNursery.value = user.nurseryId;
      txNursery.disabled = true;
      document.getElementById('filterHistoryNursery').value = user.nurseryId;
      document.getElementById('filterHistoryNursery').disabled = true;
    } else {
      txNursery.disabled = false;
      document.getElementById('filterHistoryNursery').disabled = false;
    }

    document.getElementById('txRecorder').value = user.name;

    // Populate dropdown ubah password
    const passSelect = document.getElementById('passAccountSelect');
    if (passSelect) {
      passSelect.innerHTML = getUsers()
        .map((u) => `<option value="${u.username}">${u.name} (${u.username})</option>`)
        .join('');
    }
  }

  function isOnline() {
    return navigator.onLine && !state.simulatedOffline;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  function fmtNum(n) {
    return Number(n || 0).toLocaleString('id-ID');
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function switchView(viewName) {
    state.currentView = viewName;
    document.querySelectorAll('.nav-tab, .bottom-nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });
    if (viewName === 'input') updateHeroNursery();
    if (viewName === 'dashboard') {
      if (isOnline() && window.ASRI_DB.getSyncUrl()) {
        await window.ASRI_DB.pullFromCloud().catch(() => {});
      }
      renderDashboard();
    }
    if (viewName === 'history') {
      if (isOnline() && window.ASRI_DB.getSyncUrl()) {
        await window.ASRI_DB.pullFromCloud().catch(() => {});
      }
      renderHistory();
    }
    if (viewName === 'settings') renderSpeciesChips();
  }

  async function updateHeroNursery() {
    const nurseryId = document.getElementById('txNursery')?.value || 'laman_satong';
    const dateVal = document.getElementById('txDate')?.value || new Date().toISOString().slice(0, 10);
    const monthKey = dateVal.slice(0, 7);
    const nursery = window.ASRI_DATA.NURSERIES.find((n) => n.id === nurseryId);
    const rep = await window.ASRI_DB.getMonthlyNurseryReport(nurseryId, monthKey);
    document.getElementById('heroNurseryLabel').textContent = nursery ? nursery.name : nurseryId;
    document.getElementById('heroNurseryStock').innerHTML = `${fmtNum(rep.totals.stokAkhir)} <span>bibit hidup</span>`;
    const [y, m] = monthKey.split('-').map(Number);
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    document.getElementById('heroMonthBadge').textContent = `${shortMonths[(m || 1) - 1]} ${y}`;
  }

  function populateNurserySelects() {
    const { NURSERIES } = window.ASRI_DATA;
    const optionsHtml = NURSERIES.map((n) => `<option value="${n.id}">${n.name}</option>`).join('');
    document.getElementById('txNursery').innerHTML = optionsHtml;
    document.getElementById('txToNursery').innerHTML = optionsHtml;
    document.getElementById('baseNursery').innerHTML = optionsHtml;
    document.getElementById('txToNursery').value = 'belakang_klinik';

    const histSelect = document.getElementById('filterHistoryNursery');
    histSelect.innerHTML =
      '<option value="all">Semua Persemaian</option>' +
      NURSERIES.map((n) => `<option value="${n.id}">${n.shortName}</option>`).join('');
  }

  async function refreshSpeciesList() {
    const list = await window.ASRI_DB.listSpecies();
    const dl = document.getElementById('speciesDatalist');
    dl.innerHTML = list.map((s) => `<option value="${escapeHtml(s.name)}">`).join('');
  }

  async function renderSpeciesChips() {
    const list = await window.ASRI_DB.listSpecies();
    const wrap = document.getElementById('speciesChips');
    wrap.innerHTML = list.map((s) => `<span class="chip">${escapeHtml(s.name)}</span>`).join('');
  }

  function updateFormForType(type) {
    state.txType = type;
    document.querySelectorAll('.action-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.type === type);
    });

    const toWrap = document.getElementById('toNurseryWrap');
    const catWrap = document.getElementById('categoryWrap');
    const catSelect = document.getElementById('txCategory');
    const nurseryLabel = document.getElementById('nurseryLabel');

    if (type === 'transfer') {
      toWrap.classList.remove('hidden');
      catWrap.classList.add('hidden');
      nurseryLabel.textContent = 'Dari Persemaian';
    } else if (type === 'mati') {
      toWrap.classList.add('hidden');
      catWrap.classList.add('hidden');
      nurseryLabel.textContent = 'Lokasi Persemaian';
    } else {
      toWrap.classList.add('hidden');
      catWrap.classList.remove('hidden');
      nurseryLabel.textContent = 'Lokasi Persemaian';
      const cats = type === 'masuk' ? window.ASRI_DATA.IN_CATEGORIES : window.ASRI_DATA.OUT_CATEGORIES;
      catSelect.innerHTML = cats.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    }
  }

  async function updateNetworkUI() {
    const online = isOnline();
    const pill = document.getElementById('networkPill');
    const label = document.getElementById('networkLabel');
    pill.classList.toggle('offline', !online);
    label.textContent = online ? 'Online' : 'Offline Mode';

    const allTx = await window.ASRI_DB.listTransactions();
    const pending = allTx.filter((t) => t.syncStatus === 'pending').length;
    const syncPill = document.getElementById('syncPill');
    document.getElementById('pendingCount').textContent = pending;
    syncPill.classList.toggle('hidden', pending === 0);

    if (online && pending > 0) {
      try {
        const syncedCount = await window.ASRI_DB.syncPending();
        if (syncedCount > 0) {
          showToast(`✅ ${syncedCount} data offline berhasil disinkronkan!`);
          updateNetworkUI();
          renderRecentTransactions();
        }
      } catch (err) {
        showToast('⚠️ Gagal sinkron ke Google Sheets: ' + err.message);
      }
    }

    const pullBtn = document.getElementById('btnPullCloud');
    if (pullBtn) {
      pullBtn.classList.toggle('hidden', !window.ASRI_DB.getSyncUrl() || !online);
    }
  }

  function getCategoryLabel(type, catId) {
    if (type === 'mati') return 'Mati';
    const list = type === 'masuk' ? window.ASRI_DATA.IN_CATEGORIES : window.ASRI_DATA.OUT_CATEGORIES;
    return list.find((c) => c.id === catId)?.label || catId;
  }

  function getNurseryShort(id) {
    return window.ASRI_DATA.NURSERIES.find((n) => n.id === id)?.shortName || id;
  }

  async function renderRecentTransactions() {
    const txs = (await window.ASRI_DB.listTransactions()).slice(0, 5);
    const tbody = document.getElementById('recentTxBody');
    if (!txs.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--slate-500)">Belum ada catatan</td></tr>';
      return;
    }
    tbody.innerHTML = txs
      .map(
        (t) => `
      <tr>
        <td>${t.date}</td>
        <td>${escapeHtml(getNurseryShort(t.nurseryId))}</td>
        <td><strong>${escapeHtml(t.species)}</strong></td>
        <td><span class="badge badge-${t.type}">${t.type.toUpperCase()}</span></td>
        <td class="num">${fmtNum(t.qty)}</td>
        <td><span class="badge badge-${t.syncStatus}">${t.syncStatus === 'synced' ? 'Tersinkron' : 'Menunggu'}</span></td>
      </tr>`
      )
      .join('');
  }

  async function renderHistory() {
    const filter = document.getElementById('filterHistoryNursery').value;
    let txs = await window.ASRI_DB.listTransactions();
    if (filter !== 'all') txs = txs.filter((t) => t.nurseryId === filter);

    const tbody = document.getElementById('historyBody');
    if (!txs.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--slate-500)">Tidak ada data</td></tr>';
      return;
    }
    const isCoord = state.currentUser?.role === 'coordinator';
    const userNursery = state.currentUser?.nurseryId;
    tbody.innerHTML = txs
      .map(
        (t) => {
          const canDelete = isCoord || (userNursery && t.nurseryId === userNursery);
          return `
      <tr>
        <td>${t.date}</td>
        <td>${escapeHtml(getNurseryShort(t.nurseryId))}</td>
        <td><strong>${escapeHtml(t.species)}</strong></td>
        <td><span class="badge badge-${t.type}">${t.type.toUpperCase()}</span> ${escapeHtml(getCategoryLabel(t.type, t.category))}</td>
        <td class="num">${fmtNum(t.qty)}</td>
        <td>${escapeHtml(t.recorder)}</td>
        <td><span class="badge badge-${t.syncStatus}">${t.syncStatus === 'synced' ? 'Tersinkron' : 'Menunggu'}</span></td>
        <td>${canDelete ? `<button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;" data-del="${t.id}">Hapus</button>` : '-'}</td>
      </tr>`;
        }
      )
      .join('');

    tbody.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Hapus catatan transaksi ini?')) return;
        await window.ASRI_DB.deleteTransaction(btn.dataset.del);
        await window.ASRI_DB.deleteRemoteTransaction(btn.dataset.del);
        showToast('Catatan dihapus.');
        renderHistory();
        renderRecentTransactions();
      });
    });
  }

  async function renderDashboard() {
    const summary = await window.ASRI_DB.getCombinedSummary(state.reportMonth);
    const isCoord = state.currentUser?.role === 'coordinator';

    let totalStok, totalMasuk, totalKeluar, totalMati, survivalPct;
    if (isCoord) {
      totalStok = summary.stokBibit.reduce((s, r) => s + r.totalStok, 0);
      totalMasuk = summary.reports.reduce((s, r) => s + r.report.totals.totalMasuk, 0);
      totalKeluar = summary.reports.reduce((s, r) => s + r.report.totals.totalKeluar, 0);
      totalMati = summary.survivalRate.reduce((s, r) => s + r.mati, 0);
      survivalPct = summary.avgSurvival;
    } else {
      const own = summary.reports.find((r) => r.nursery.id === state.currentUser?.nurseryId);
      const ownSurv = summary.survivalRate.find((r) => r.nurseryId === state.currentUser?.nurseryId);
      totalStok = own ? own.report.totals.stokAkhir : 0;
      totalMasuk = own ? own.report.totals.totalMasuk : 0;
      totalKeluar = own ? own.report.totals.totalKeluar : 0;
      totalMati = own ? own.report.totals.mati : 0;
      survivalPct = ownSurv ? ownSurv.pctSurvival : 100;
    }

    document.getElementById('kpiTotalStok').textContent = fmtNum(totalStok);
    document.getElementById('kpiTotalMasuk').textContent = fmtNum(totalMasuk);
    document.getElementById('kpiTotalKeluar').textContent = fmtNum(totalKeluar);
    document.getElementById('kpiTotalMati').textContent = fmtNum(totalMati);
    document.getElementById('kpiSurvival').textContent = `${survivalPct}%`;

    const wrap = document.getElementById('reportTableWrap');
    const sheet = state.reportSheet;

    if (sheet === 'stok_bibit') {
      let c1 = 0, c2 = 0, c3 = 0, c4 = 0;
      const rowsHtml = summary.stokBibit
        .map((s, i) => {
          c1 += s.disemai_cabutan;
          c2 += s.bibit_pasien;
          c3 += s.bibit_sahut;
          c4 += s.umkm;
          return `
          <tr>
            <td>${i + 1}</td>
            <td><strong>${escapeHtml(s.lokasi)}</strong></td>
            <td class="num">${fmtNum(s.disemai_cabutan)}</td>
            <td class="num">${fmtNum(s.bibit_pasien)}</td>
            <td class="num">${fmtNum(s.bibit_sahut)}</td>
            <td class="num">${fmtNum(s.umkm)}</td>
            <td class="num"><strong>${fmtNum(s.totalStok)}</strong></td>
          </tr>`;
        })
        .join('');

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Lokasi</th>
              <th class="num">Disemai/ Beli (Cabutan)</th>
              <th class="num">Bibit Pasien</th>
              <th class="num">Bibit Sahut</th>
              <th class="num">UMKM</th>
              <th class="num">Total Stok Bibit</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td></td>
              <td>Total Bibit</td>
              <td class="num">${fmtNum(c1)}</td>
              <td class="num">${fmtNum(c2)}</td>
              <td class="num">${fmtNum(c3)}</td>
              <td class="num">${fmtNum(c4)}</td>
              <td class="num">${fmtNum(totalStok)}</td>
            </tr>
          </tbody>
        </table>`;
      return;
    }

    if (sheet === 'survival_rate') {
      const rowsHtml = summary.survivalRate
        .map(
          (s, i) => `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${escapeHtml(s.lokasi)}</strong></td>
          <td class="num">${fmtNum(s.totalBibit)}</td>
          <td class="num">${fmtNum(s.mati)}</td>
          <td class="num">${s.pctMati}%</td>
          <td class="num">
            <span class="surv-bar"><span class="surv-bar-fill" style="width:${Math.min(100, Math.max(0, s.pctSurvival))}%"></span></span>
            <strong>${s.pctSurvival}%</strong>
          </td>
        </tr>`
        )
        .join('');

      wrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>No</th>
              <th>Lokasi</th>
              <th class="num">Total Bibit</th>
              <th class="num">Jumlah Bibit Mati (batang)</th>
              <th class="num">Persentase Bibit Mati (%)</th>
              <th class="num">Survival Rate (%)</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td colspan="4"></td>
              <td class="num">Rata-rata</td>
              <td class="num">${summary.avgSurvival}%</td>
            </tr>
          </tbody>
        </table>`;
      return;
    }

    // Sheet Persemaian Detail
    const found = summary.reports.find((r) => r.nursery.id === sheet);
    if (!found) return;
    const { rows, totals } = found.report;

    const rowsHtml = rows
      .map(
        (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><strong>${escapeHtml(r.species)}</strong></td>
        <td class="num">${fmtNum(r.stokAwal)}</td>
        <td class="num">${r.inCats.disemai_cabutan ? fmtNum(r.inCats.disemai_cabutan) : ''}</td>
        <td class="num">${r.inCats.bibit_pasien ? fmtNum(r.inCats.bibit_pasien) : ''}</td>
        <td class="num">${r.inCats.bibit_sahut ? fmtNum(r.inCats.bibit_sahut) : ''}</td>
        <td class="num">${r.inCats.umkm ? fmtNum(r.inCats.umkm) : ''}</td>
        <td class="num">${r.inCats.persemaian_lain ? fmtNum(r.inCats.persemaian_lain) : ''}</td>
        <td class="num">${r.outCats.reboisasi ? fmtNum(r.outCats.reboisasi) : ''}</td>
        <td class="num">${r.outCats.gtf ? fmtNum(r.outCats.gtf) : ''}</td>
        <td class="num">${r.outCats.lain_lain ? fmtNum(r.outCats.lain_lain) : ''}</td>
        <td class="num">${r.outCats.persemaian_lain ? fmtNum(r.outCats.persemaian_lain) : ''}</td>
        <td class="num">${r.mati ? fmtNum(r.mati) : ''}</td>
        <td class="num"><strong>${fmtNum(r.stokAkhir)}</strong></td>
        <td>${escapeHtml(r.notes)}</td>
      </tr>`
      )
      .join('');

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>No</th>
            <th>Jenis Bibit</th>
            <th class="num">Stok Awal</th>
            <th class="num">Masuk: Cabutan</th>
            <th class="num">Masuk: Pasien</th>
            <th class="num">Masuk: Sahut</th>
            <th class="num">Masuk: UMKM</th>
            <th class="num">Masuk: Lain</th>
            <th class="num">Keluar: Reboisasi</th>
            <th class="num">Keluar: GTF</th>
            <th class="num">Keluar: Lain</th>
            <th class="num">Keluar: Persemaian</th>
            <th class="num">Mati</th>
            <th class="num">Stok Akhir</th>
            <th>Keterangan</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="total-row">
            <td></td>
            <td>TOTAL</td>
            <td class="num">${fmtNum(totals.stokAwal)}</td>
            <td class="num">${fmtNum(totals.disemai_cabutan)}</td>
            <td class="num">${fmtNum(totals.bibit_pasien)}</td>
            <td class="num">${fmtNum(totals.bibit_sahut)}</td>
            <td class="num">${fmtNum(totals.umkm)}</td>
            <td class="num">${fmtNum(totals.in_persemaian_lain)}</td>
            <td class="num">${fmtNum(totals.reboisasi)}</td>
            <td class="num">${fmtNum(totals.gtf)}</td>
            <td class="num">${fmtNum(totals.lain_lain)}</td>
            <td class="num">${fmtNum(totals.out_persemaian_lain)}</td>
            <td class="num">${fmtNum(totals.mati)}</td>
            <td class="num">${fmtNum(totals.stokAkhir)}</td>
            <td></td>
          </tr>
        </tbody>
      </table>`;
  }

  async function enterApp(user) {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    applyRolePermissions(user);
    switchView(user.role === 'coordinator' ? 'dashboard' : 'input');
    await renderRecentTransactions();
    await updateHeroNursery();
    await updateNetworkUI();

    if (isOnline() && window.ASRI_DB.getSyncUrl()) {
      try {
        const res = await window.ASRI_DB.pullFromCloud();
        if (res.pulledTx > 0 || res.pulledSpecies > 0) {
          await refreshSpeciesList();
          await renderRecentTransactions();
          await updateHeroNursery();
          if (state.currentView === 'dashboard') await renderDashboard();
          showToast(`☁️ Sinkron: +${res.pulledTx} transaksi terbaru dari Google Sheets`);
        }
      } catch (_) {}
    }
  }

  async function init() {
    await window.ASRI_DB.initSeedIfEmpty();
    populateNurserySelects();
    await refreshSpeciesList();
    updateFormForType('masuk');

    // Default dates & sync URL
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById('txDate').value = today;
    document.getElementById('reportMonth').value = state.reportMonth;
    document.getElementById('baseMonth').value = state.reportMonth;
    document.getElementById('syncUrlInput').value = window.ASRI_DB.getSyncUrl();

    // Toggle lihat/sembunyikan password di layar login
    document.getElementById('btnTogglePassword').addEventListener('click', () => {
      const passInput = document.getElementById('loginPassword');
      const btn = document.getElementById('btnTogglePassword');
      const isHidden = passInput.type === 'password';
      passInput.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? '🙈' : '👁️';
    });

    // Login Form
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const uname = document.getElementById('loginUsername').value.trim().toLowerCase();
      const pass = document.getElementById('loginPassword').value;
      const found = getUsers().find((u) => u.username.toLowerCase() === uname && u.password === pass);
      const errEl = document.getElementById('loginError');
      if (!found) {
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      localStorage.setItem('asri_session_user', JSON.stringify(found));
      await enterApp(found);
    });

    // Logout
    document.getElementById('btnLogout').addEventListener('click', () => {
      localStorage.removeItem('asri_session_user');
      document.getElementById('appShell').classList.add('hidden');
      document.getElementById('loginScreen').classList.remove('hidden');
      document.getElementById('loginPassword').value = '';
    });

    // Pull Cloud Data button
    async function handlePullCloud() {
      if (!isOnline()) {
        showToast('📴 Tidak bisa tarik data saat Offline.');
        return;
      }
      try {
        showToast('🔄 Mengambil data dari Google Sheets...');
        const res = await window.ASRI_DB.pullFromCloud();
        await refreshSpeciesList();
        await renderRecentTransactions();
        await updateHeroNursery();
        if (state.currentView === 'dashboard') await renderDashboard();
        if (state.currentView === 'history') await renderHistory();
        showToast(`✅ Selesai! +${res.pulledTx} transaksi, +${res.pulledSpecies} jenis baru.`);
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    }
    document.getElementById('btnPullCloud').addEventListener('click', handlePullCloud);
    document.getElementById('btnPullCloudSettings').addEventListener('click', handlePullCloud);

    // Save & Test Google Sheets URL
    document.getElementById('btnSaveSyncUrl').addEventListener('click', async () => {
      const url = document.getElementById('syncUrlInput').value.trim();
      window.ASRI_DB.setSyncUrl(url);
      if (!url) {
        await updateNetworkUI();
        showToast('URL dihapus. Aplikasi berjalan dalam mode lokal.');
        return;
      }
      try {
        await window.ASRI_DB.testSyncUrl(url);
        await updateNetworkUI();
        showToast('✅ Koneksi Google Sheets berhasil terhubung!');
      } catch (err) {
        showToast('❌ Gagal terhubung: ' + err.message);
      }
    });

    // Change Password
    document.getElementById('changePassForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const uname = document.getElementById('passAccountSelect').value;
      const newPass = document.getElementById('newPasswordInput').value.trim();
      if (!newPass) return;
      const users = getUsers().map((u) => (u.username === uname ? { ...u, password: newPass } : u));
      saveUsers(users);
      document.getElementById('newPasswordInput').value = '';
      showToast(`✅ Password untuk ${uname} berhasil diperbarui.`);
    });

    // Nav tabs & Android bottom nav
    document.querySelectorAll('.nav-tab, .bottom-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('txNursery').addEventListener('change', updateHeroNursery);
    document.getElementById('txDate').addEventListener('change', updateHeroNursery);

    // PWA Install prompt (Android Chrome)
    let deferredInstallPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      document.getElementById('installBanner').classList.remove('hidden');
    });
    document.getElementById('btnInstallApp').addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      document.getElementById('installBanner').classList.add('hidden');
    });

    // Action type buttons
    document.querySelectorAll('.action-btn').forEach((btn) => {
      btn.addEventListener('click', () => updateFormForType(btn.dataset.type));
    });

    // Report subtabs
    document.querySelectorAll('#reportSubtabs .subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.reportSheet = btn.dataset.sheet;
        document.querySelectorAll('#reportSubtabs .subtab').forEach((b) => {
          b.classList.toggle('active', b.dataset.sheet === state.reportSheet);
        });
        renderDashboard();
      });
    });

    document.getElementById('reportMonth').addEventListener('change', (e) => {
      state.reportMonth = e.target.value || '2026-11';
      renderDashboard();
    });

    // Network status & simulation toggle
    document.getElementById('networkPill').addEventListener('click', () => {
      state.simulatedOffline = !state.simulatedOffline;
      updateNetworkUI();
      showToast(state.simulatedOffline ? '📴 Simulasi Mode Offline aktif' : '🌐 Kembali Online');
    });

    document.getElementById('syncPill').addEventListener('click', () => updateNetworkUI());
    window.addEventListener('online', updateNetworkUI);
    window.addEventListener('offline', updateNetworkUI);

    // Submit transaction
    document.getElementById('txForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const nurseryId = document.getElementById('txNursery').value;
      const toNurseryId = document.getElementById('txToNursery').value;
      const date = document.getElementById('txDate').value;
      const species = document.getElementById('txSpecies').value.trim();
      const category = document.getElementById('txCategory').value;
      const qty = Number(document.getElementById('txQty').value);
      const recorder = document.getElementById('txRecorder').value.trim();
      const notes = document.getElementById('txNotes').value.trim();

      if (!species || qty <= 0) return;
      localStorage.setItem('asri_recorder', recorder);

      // Selalu simpan sebagai pending dulu jika ada Sync URL agar aman saat koneksi putus
      const saveAsSynced = isOnline() && !window.ASRI_DB.getSyncUrl();

      if (state.txType === 'transfer') {
        if (nurseryId === toNurseryId) {
          showToast('⚠️ Persemaian asal dan tujuan tidak boleh sama.');
          return;
        }
        await window.ASRI_DB.addTransfer(
          { date, fromNurseryId: nurseryId, toNurseryId, species, qty, recorder, notes },
          saveAsSynced
        );
      } else {
        await window.ASRI_DB.addTransaction(
          {
            date,
            nurseryId,
            species,
            type: state.txType,
            category: state.txType === 'mati' ? 'mati' : category,
            qty,
            recorder,
            notes
          },
          saveAsSynced
        );
      }

      document.getElementById('txQty').value = '';
      document.getElementById('txNotes').value = '';
      await refreshSpeciesList();
      await renderRecentTransactions();
      await updateHeroNursery();
      await updateNetworkUI();
      showToast(isOnline() ? '✅ Tersimpan & disinkronkan!' : '📴 Tersimpan di HP (akan sinkron saat online)');
    });

    // Export Excel
    document.getElementById('btnExportXlsx').addEventListener('click', async () => {
      await window.ASRI_XLSX.exportMonthlyExcel(state.reportMonth);
      showToast('📥 File Excel 5 sheet berhasil diunduh!');
    });

    // History filter
    document.getElementById('filterHistoryNursery').addEventListener('change', renderHistory);

    // Add bulk species
    document.getElementById('btnAddSpecies').addEventListener('click', async () => {
      const raw = document.getElementById('bulkSpeciesInput').value;
      const lines = raw.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
      const added = await window.ASRI_DB.addSpecies(lines);
      if (isOnline()) await window.ASRI_DB.pushSpeciesToCloud(lines);
      document.getElementById('bulkSpeciesInput').value = '';
      await refreshSpeciesList();
      await renderSpeciesChips();
      showToast(`✅ ${added} jenis bibit baru ditambahkan.`);
    });

    // Base stock form
    document.getElementById('baseStockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await window.ASRI_DB.setBaseStock(
        document.getElementById('baseNursery').value,
        document.getElementById('baseSpecies').value.trim(),
        document.getElementById('baseMonth').value,
        Number(document.getElementById('baseQty').value)
      );
      await refreshSpeciesList();
      showToast('✅ Stok awal berhasil diperbarui.');
    });

    // Backup & Restore
    document.getElementById('btnBackupJson').addEventListener('click', async () => {
      const json = await window.ASRI_DB.exportBackupJSON();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_asri_persemaian_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    document.getElementById('inputRestoreJson').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        await window.ASRI_DB.importBackupJSON(text);
        await refreshSpeciesList();
        await renderRecentTransactions();
        showToast('✅ Backup berhasil dipulihkan!');
      } catch (err) {
        showToast('❌ ' + err.message);
      }
      e.target.value = '';
    });

    document.getElementById('btnResetSeed').addEventListener('click', async () => {
      if (!confirm('Reset semua data ke contoh November 2026?')) return;
      await window.ASRI_DB.resetToSeed();
      await refreshSpeciesList();
      await renderRecentTransactions();
      await updateHeroNursery();
      await updateNetworkUI();
      showToast('🔄 Data direset ke contoh November 2026.');
    });

    // Register Service Worker for offline PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    // Auto-login jika sesi masih tersimpan
    try {
      const savedSession = JSON.parse(localStorage.getItem('asri_session_user') || 'null');
      if (savedSession && savedSession.username) {
        await enterApp(savedSession);
      }
    } catch (_) {}
  }

  window.ASRI_APP = { switchView };
  window.addEventListener('DOMContentLoaded', init);
})();
