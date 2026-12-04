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
      if (Array.isArray(saved) && saved.length) {
        if (!localStorage.getItem('asri_users_named_v3')) {
          const oldDefaults = new Set(['superadmin', 'kepala_satong', 'staf_satong', 'staf_klinik', 'staf_sedahan']);
          const kept = saved.filter((u) => !oldDefaults.has(u.username));
          const map = new Map(kept.map((u) => [u.username, u]));
          window.ASRI_DATA.USERS.forEach((def) => {
            if (!map.has(def.username)) map.set(def.username, def);
          });
          const migrated = Array.from(map.values());
          localStorage.setItem('asri_users_v1', JSON.stringify(migrated));
          localStorage.setItem('asri_users_named_v2', '1');
          localStorage.setItem('asri_users_named_v3', '1');
          return migrated;
        }
        return saved;
      }
    } catch (_) {}
    return window.ASRI_DATA.USERS;
  }

  function saveUsers(users) {
    localStorage.setItem('asri_users_v1', JSON.stringify(users));
  }

  async function hashPassword(pw) {
    try {
      if (window.crypto?.subtle) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pw));
        return 'sha256:' + Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    return pw;
  }

  async function verifyPassword(inputPw, storedPw) {
    if (!storedPw) return false;
    if (storedPw.startsWith('sha256:')) {
      return (await hashPassword(inputPw)) === storedPw;
    }
    return inputPw === storedPw;
  }

  function isManagerRole(role) {
    return role === 'coordinator' || role === 'super_admin';
  }

  function isManagerOnlyRole(role) {
    return role === 'manager';
  }

  function applyRolePermissions(user) {
    state.currentUser = user;
    const isCoord = isManagerRole(user.role);
    const isMgrOnly = isManagerOnlyRole(user.role);
    const roleLabels = {
      super_admin: 'Super Admin',
      coordinator: 'Koordinator',
      manager: 'Manager',
      head: 'Kepala Persemaian',
      staff: 'Staf Lapangan'
    };
    document.getElementById('userRoleSubtitle').textContent = `${user.name} (${roleLabels[user.role] || user.role})`;
    const sbUserName = document.getElementById('sidebarUserName');
    const sbUserRole = document.getElementById('sidebarUserRole');
    if (sbUserName) sbUserName.textContent = user.name;
    if (sbUserRole) sbUserRole.textContent = roleLabels[user.role] || user.role;

    // Hak akses Sidebar (Staff vs Koordinator vs Manager)
    const coordOnlyNavs = new Set(['dashboard', 'data_bibit', 'data_persemaian', 'laporan', 'settings']);
    const mgrAllowedNavs = new Set(['manager_dash', 'dashboard', 'history', 'laporan', 'audit_log']);
    document.querySelectorAll('#sidebarNav .sidebar-link').forEach((btn) => {
      const nav = btn.dataset.nav;
      if (isMgrOnly) {
        btn.classList.toggle('hidden', !mgrAllowedNavs.has(nav));
      } else if (isCoord) {
        btn.classList.remove('hidden');
      } else {
        btn.classList.toggle('hidden', coordOnlyNavs.has(nav) || nav === 'manager_dash' || nav === 'audit_log');
      }
    });

    // Staf & Kepala Persemaian bisa melihat Input, Rekap (persemaiannya sendiri), dan Riwayat; Master & Data khusus Koordinator/Super Admin
    document.querySelectorAll('[data-view="dashboard"]').forEach((el) => el.classList.remove('hidden'));
    document.querySelectorAll('[data-view="settings"]').forEach((el) => {
      el.classList.toggle('hidden', !isCoord);
    });
    document.getElementById('coordReportSubmitCard')?.classList.toggle('hidden', !isCoord);

    // Atur subtab Rekap sesuai peran
    document.querySelectorAll('#reportSubtabs .subtab').forEach((btn) => {
      if (isCoord || isMgrOnly) {
        btn.classList.remove('hidden');
      } else {
        btn.classList.toggle('hidden', btn.dataset.sheet !== user.nurseryId && btn.dataset.sheet !== 'bedeng_batch' && btn.dataset.sheet !== 'timesheet');
      }
    });
    state.reportSheet = isCoord || isMgrOnly ? 'stok_bibit' : user.nurseryId;
    document.querySelectorAll('#reportSubtabs .subtab').forEach((b) => {
      b.classList.toggle('active', b.dataset.sheet === state.reportSheet);
    });
    document.getElementById('btnExportXlsx')?.classList.toggle('hidden', !(isCoord || isMgrOnly));
    document.getElementById('dashboardCharts')?.classList.toggle('hidden', !(isCoord || isMgrOnly));

    // Kunci persemaian jika login sebagai Staf
    const txNursery = document.getElementById('txNursery');
    const maintNursery = document.getElementById('maintNursery');
    const tsNursery = document.getElementById('tsNursery');
    if (!isCoord && user.nurseryId !== 'all') {
      txNursery.value = user.nurseryId;
      txNursery.disabled = true;
      if (maintNursery) {
        maintNursery.value = user.nurseryId;
        maintNursery.disabled = true;
      }
      if (tsNursery) {
        tsNursery.value = user.nurseryId;
        tsNursery.disabled = true;
      }
      document.getElementById('filterHistoryNursery').value = user.nurseryId;
      document.getElementById('filterHistoryNursery').disabled = true;
    } else {
      txNursery.disabled = false;
      if (maintNursery) maintNursery.disabled = false;
      if (tsNursery) tsNursery.disabled = false;
      document.getElementById('filterHistoryNursery').disabled = false;
    }

    document.getElementById('txRecorder').value = user.name;
    const maintRec = document.getElementById('maintRecorder');
    if (maintRec) maintRec.value = user.name;
    const tsStaff = document.getElementById('tsStaffName');
    if (tsStaff) {
      const savedStaffName = localStorage.getItem('asri_ts_staff_name_' + user.username) || '';
      if (savedStaffName) {
        tsStaff.value = savedStaffName;
      } else {
        tsStaff.value = user.role === 'staff' && user.name.startsWith('Staf ') ? '' : user.name;
      }
    }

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
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setInputMode(mode) {
    document.querySelectorAll('#inputModeTabs .subtab').forEach((b) => {
      b.classList.toggle('active', b.dataset.inputMode === mode);
    });
    document.getElementById('txCard')?.classList.toggle('hidden', mode !== 'tx');
    document.getElementById('maintCard')?.classList.toggle('hidden', mode !== 'maint');
    document.getElementById('timesheetCard')?.classList.toggle('hidden', mode !== 'timesheet');
    if (mode === 'timesheet') renderMyTimesheetMonth();
  }

  function setReportSubtab(sheet) {
    state.reportSheet = sheet;
    document.querySelectorAll('#reportSubtabs .subtab').forEach((b) => {
      b.classList.toggle('active', b.dataset.sheet === sheet);
    });
  }

  function closeMobileSidebar() {
    document.getElementById('appSidebar')?.classList.remove('mobile-open');
    document.getElementById('sidebarOverlay')?.classList.add('hidden');
  }

  async function navigateByNavKey(navKey) {
    const labels = {
      overview: 'Dashboard',
      manager_dash: 'Dashboard Manager',
      input: 'Input Staf',
      dashboard: 'Rekap Koordinator',
      history: 'Riwayat Transaksi',
      data_bibit: 'Data Bibit',
      data_persemaian: 'Data Persemaian',
      data_bedeng: 'Data Bedeng',
      maint: 'Kegiatan Pemeliharaan',
      distribusi: 'Distribusi Bibit',
      timesheet: 'Timesheet Harian',
      laporan: 'Laporan',
      audit_log: 'Audit Log',
      settings: 'Master & Pengaturan'
    };
    const title = labels[navKey] || 'Dashboard';
    const bc = document.getElementById('breadcrumbTitle');
    const hdr = document.getElementById('pageHeaderTitle');
    if (bc) bc.textContent = title;
    if (hdr) hdr.textContent = title;

    document.querySelectorAll('#sidebarNav .sidebar-link').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === navKey);
    });
    closeMobileSidebar();

    const isCoord = isManagerRole(state.currentUser?.role);
    const isMgrOnly = isManagerOnlyRole(state.currentUser?.role);
    if (navKey === 'overview') {
      await switchView('overview');
    } else if (navKey === 'manager_dash') {
      await switchView('manager');
    } else if (navKey === 'input') {
      await switchView('input');
      setInputMode('tx');
      updateFormForType('masuk');
    } else if (navKey === 'maint') {
      await switchView('input');
      setInputMode('maint');
    } else if (navKey === 'distribusi') {
      await switchView('input');
      setInputMode('tx');
      updateFormForType('keluar');
    } else if (navKey === 'timesheet') {
      await switchView('input');
      setInputMode('timesheet');
    } else if (navKey === 'dashboard') {
      setReportSubtab(isCoord || isMgrOnly ? 'stok_bibit' : state.currentUser?.nurseryId || 'laman_satong');
      await switchView('dashboard');
    } else if (navKey === 'data_persemaian') {
      setReportSubtab(isCoord ? 'laman_satong' : state.currentUser?.nurseryId || 'laman_satong');
      await switchView('dashboard');
    } else if (navKey === 'data_bedeng') {
      setReportSubtab('bedeng_batch');
      await switchView('dashboard');
    } else if (navKey === 'laporan') {
      setReportSubtab(isCoord || isMgrOnly ? 'timesheet' : state.currentUser?.nurseryId || 'laman_satong');
      await switchView('dashboard');
      document.getElementById('btnExportXlsx')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (navKey === 'history') {
      await switchView('history');
    } else if (navKey === 'audit_log') {
      await switchView('history');
      document.querySelector('#historyModeTabs [data-hist-mode="audit"]')?.click();
    } else if (navKey === 'data_bibit') {
      await switchView('settings');
      document.getElementById('masterSpeciesSearch')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (navKey === 'settings') {
      await switchView('settings');
    }
  }

  async function renderOverviewDashboard() {
    const user = state.currentUser || { name: 'Pengguna', role: 'staff', nurseryId: 'laman_satong' };
    const isCoord = isManagerRole(user.role);
    const monthKey = state.reportMonth || new Date().toISOString().slice(0, 7);
    const summary = await window.ASRI_DB.getCombinedSummary(monthKey);
    const reports = isCoord
      ? summary.reports
      : summary.reports.filter((r) => r.nursery.id === user.nurseryId);

    const totals = reports.reduce(
      (acc, r) => {
        acc.stokAkhir += r.report.totals.stokAkhir;
        acc.siapTanam += r.report.totals.siapTanam;
        acc.totalMasuk += r.report.totals.totalMasuk;
        acc.totalKeluar += r.report.totals.totalKeluar;
        acc.mati += r.report.totals.mati;
        return acc;
      },
      { stokAkhir: 0, siapTanam: 0, totalMasuk: 0, totalKeluar: 0, mati: 0 }
    );

    const nurseryObj = window.ASRI_DATA.NURSERIES.find((n) => n.id === user.nurseryId);
    const ovScope = document.getElementById('ovWelcomeScope');
    const ovTitle = document.getElementById('ovWelcomeTitle');
    const ovBadge = document.getElementById('ovMonthBadge');
    if (ovScope) ovScope.textContent = isCoord ? 'Seluruh Persemaian ASRI (3 Lokasi)' : (nurseryObj?.name || user.nurseryId);
    if (ovTitle) ovTitle.textContent = `Selamat datang, ${user.name}!`;
    const [y, m] = monthKey.split('-').map(Number);
    const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    if (ovBadge) ovBadge.textContent = `${shortMonths[(m || 1) - 1]} ${y}`;

    document.getElementById('ovTotalStok').textContent = fmtNum(totals.stokAkhir);
    document.getElementById('ovSiapTanam').textContent = fmtNum(totals.siapTanam);
    document.getElementById('ovMasuk').textContent = fmtNum(totals.totalMasuk);
    document.getElementById('ovKeluar').textContent = fmtNum(totals.totalKeluar);
    document.getElementById('ovMati').textContent = fmtNum(totals.mati);
    document.getElementById('ovNurseries').textContent = String(reports.length);

    // Grafik Perkembangan Stok Bulanan (Nov vs Des dari DB aktual)
    const prevDate = new Date(y, (m || 1) - 2, 1);
    const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const prevSummary = await window.ASRI_DB.getCombinedSummary(prevKey);
    const prevReports = isCoord
      ? prevSummary.reports
      : prevSummary.reports.filter((r) => r.nursery.id === user.nurseryId);
    const prevTotal = prevReports.reduce((s, r) => s + r.report.totals.stokAkhir, 0);
    const prevSiap = prevReports.reduce((s, r) => s + r.report.totals.siapTanam, 0);

    if (window.ASRI_REPORTS) {
      window.ASRI_REPORTS.drawBarChart(
        document.getElementById('ovChartTrend'),
        [prevKey, monthKey],
        [
          { label: 'Total Stok Hidup', color: '#1b5e20', data: [prevTotal, totals.stokAkhir] },
          { label: 'Siap Tanam', color: '#43a047', data: [prevSiap, totals.siapTanam] }
        ]
      );
      window.ASRI_REPORTS.drawBarChart(
        document.getElementById('ovChartNursery'),
        reports.map((r) => r.nursery.shortName),
        [
          { label: 'Stok Hidup', color: '#1b5e20', data: reports.map((r) => r.report.totals.stokAkhir) },
          { label: 'Siap Tanam', color: '#2563eb', data: reports.map((r) => r.report.totals.siapTanam) }
        ]
      );
    }

    // Rekap Stok per Jenis Tanaman (top 8 aktual)
    const spMap = new Map();
    reports.forEach((r) => {
      r.report.rows.forEach((row) => {
        const cur = spMap.get(row.species) || { species: row.species, stokAkhir: 0, siapTanam: 0 };
        cur.stokAkhir += row.stokAkhir;
        cur.siapTanam += row.siapTanam;
        spMap.set(row.species, cur);
      });
    });
    const topSpecies = Array.from(spMap.values())
      .filter((s) => s.stokAkhir > 0)
      .sort((a, b) => b.stokAkhir - a.stokAkhir)
      .slice(0, 8);
    const spBody = document.getElementById('ovSpeciesBody');
    if (spBody) {
      spBody.innerHTML = topSpecies.length
        ? topSpecies
            .map(
              (s, i) => `<tr><td>${i + 1}</td><td><strong>${escapeHtml(s.species)}</strong></td><td>${fmtNum(s.stokAkhir)}</td><td>${fmtNum(s.siapTanam)}</td></tr>`
            )
            .join('')
        : '<tr><td colspan="4" style="text-align:center;color:var(--slate-500)">Belum ada data stok</td></tr>';
    }

    // Aktivitas Transaksi Terbaru
    const allTx = await window.ASRI_DB.listTransactions(false);
    const visibleTx = (isCoord ? allTx : allTx.filter((t) => t.nurseryId === user.nurseryId || t.toNurseryId === user.nurseryId)).slice(0, 5);
    const txListEl = document.getElementById('ovRecentTxList');
    if (txListEl) {
      txListEl.innerHTML = visibleTx.length
        ? visibleTx
            .map(
              (t) => `<div class="ov-activity-item">
                <div class="ov-act-ico">${t.type === 'masuk' ? '➕' : t.type === 'keluar' ? '📤' : t.type === 'mati' ? '🥀' : '⇄'}</div>
                <div>
                  <strong>${escapeHtml(t.species)} (${fmtNum(t.qty)} btg)</strong>
                  <small>${escapeHtml(getNurseryShort(t.nurseryId))} · ${escapeHtml(t.recorder || '-')} · ${escapeHtml(t.date)}</small>
                </div>
              </div>`
            )
            .join('')
        : '<div style="color:var(--slate-500);font-size:0.85rem;">Belum ada transaksi terbaru</div>';
    }

    // Kegiatan Pemeliharaan Terbaru
    const maintRows = (await window.ASRI_DB.listMaintenance(isCoord ? 'all' : user.nurseryId)).slice(0, 4);
    const mntListEl = document.getElementById('ovRecentMaintList');
    if (mntListEl) {
      mntListEl.innerHTML = maintRows.length
        ? maintRows
            .map(
              (mItem) => `<div class="ov-activity-item">
                <div class="ov-act-ico">🛠️</div>
                <div>
                  <strong>${escapeHtml(mItem.activityType)} ${mItem.species ? '— ' + escapeHtml(mItem.species) : ''}</strong>
                  <small>${escapeHtml(getNurseryShort(mItem.nurseryId))} · ${escapeHtml(mItem.recorder || '-')} · ${escapeHtml(mItem.date)}</small>
                </div>
              </div>`
            )
            .join('')
        : '<div style="color:var(--slate-500);font-size:0.85rem;">Belum ada kegiatan pemeliharaan</div>';
    }
  }

  async function switchView(viewName) {
    state.currentView = viewName;
    document.querySelectorAll('.nav-tab, .bottom-nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === viewName);
    });
    document.querySelectorAll('.view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });
    if (viewName === 'overview') await renderOverviewDashboard();
    if (viewName === 'manager') await renderManagerDashboard();
    if (viewName === 'input') updateHeroNursery();
    if (viewName === 'dashboard') {
      await renderDashboard();
      if (isOnline() && window.ASRI_DB.getSyncUrl()) {
        window.ASRI_DB.pullFromCloud()
          .then((res) => {
            if (res && (res.pulledTx > 0 || res.pulledSpecies > 0 || res.pulledTs > 0) && state.currentView === 'dashboard') {
              renderDashboard();
            }
          })
          .catch(() => {});
      }
    }
    if (viewName === 'history') {
      if (isOnline() && window.ASRI_DB.getSyncUrl()) {
        await window.ASRI_DB.pullFromCloud().catch(() => {});
      }
      renderHistory();
    }
    if (viewName === 'settings') {
      renderSpeciesChips();
      renderBedsList();
      renderSourcesChips();
      renderUsersList();
    }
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
    const { NURSERIES, MAINTENANCE_TYPES, SEED_CONDITIONS } = window.ASRI_DATA;
    const optionsHtml = NURSERIES.map((n) => `<option value="${n.id}">${n.name}</option>`).join('');
    document.getElementById('txNursery').innerHTML = optionsHtml;
    document.getElementById('txToNursery').innerHTML = optionsHtml;
    document.getElementById('baseNursery').innerHTML = optionsHtml;
    document.getElementById('maintNursery').innerHTML = optionsHtml;
    document.getElementById('tsNursery').innerHTML = optionsHtml;
    document.getElementById('bedNursery').innerHTML = optionsHtml;
    document.getElementById('newUserNursery').innerHTML = '<option value="all">Semua Persemaian</option>' + optionsHtml;
    const spScopeEl = document.getElementById('spScopeInput');
    if (spScopeEl) spScopeEl.innerHTML = '<option value="all">Semua Persemaian</option>' + optionsHtml;
    const subNurseryEl = document.getElementById('submitNurserySelect');
    if (subNurseryEl) subNurseryEl.innerHTML = optionsHtml;
    document.getElementById('reportNurseryFilter').innerHTML = '<option value="all">Semua Lokasi</option>' + optionsHtml;
    document.getElementById('txToNursery').value = 'belakang_klinik';

    document.getElementById('maintActivity').innerHTML = (MAINTENANCE_TYPES || [])
      .map((m) => `<option value="${m.id}">${m.label}</option>`)
      .join('');
    document.getElementById('txCondition').innerHTML = (SEED_CONDITIONS || [])
      .map((c) => `<option value="${c.id}">${c.label}</option>`)
      .join('');

    const histSelect = document.getElementById('filterHistoryNursery');
    histSelect.innerHTML =
      '<option value="all">Semua Persemaian</option>' +
      NURSERIES.map((n) => `<option value="${n.id}">${n.shortName}</option>`).join('');
  }

  async function refreshSourcesAndBeds() {
    const sources = await window.ASRI_DB.listSources();
    document.getElementById('txSource').innerHTML = sources
      .map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`)
      .join('');

    const nurseryId = document.getElementById('txNursery')?.value;
    const beds = await window.ASRI_DB.listBeds(nurseryId);
    const dl = document.getElementById('bedDatalist');
    if (dl) dl.innerHTML = beds.map((b) => `<option value="${escapeHtml(b.code)}">`).join('');
  }

  async function updateSpeciesStockHint() {
    const hint = document.getElementById('txStockHint');
    if (!hint) return;
    const species = document.getElementById('txSpecies').value.trim();
    const nurseryId = document.getElementById('txNursery').value;
    const dateVal = document.getElementById('txDate').value || new Date().toISOString().slice(0, 10);
    if (!species) {
      hint.textContent = '';
      hint.classList.remove('warn');
      return;
    }
    const avail = await window.ASRI_DB.getAvailableStock(nurseryId, species, dateVal.slice(0, 7));
    hint.textContent = `Stok tersedia di lokasi ini: ${fmtNum(avail)} batang`;
    hint.classList.toggle('warn', avail <= 0 && state.txType !== 'masuk');
  }

  function compressImageToBase64(file, maxWidth = 640, quality = 0.65) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function refreshSpeciesList() {
    const list = await window.ASRI_DB.listSpecies(false);
    const dl = document.getElementById('speciesDatalist');
    if (dl) dl.innerHTML = list.map((s) => `<option value="${escapeHtml(s.name)}">`).join('');
  }

  function openSpeciesModal(sp = null) {
    const modal = document.getElementById('speciesModal');
    if (!modal) return;
    document.getElementById('speciesModalTitle').textContent = sp ? `Edit Master Bibit: ${sp.name}` : '+ Tambah Jenis Bibit Baru';
    document.getElementById('spEditOldName').value = sp ? sp.name : '';
    document.getElementById('spNameInput').value = sp ? sp.name : '';
    document.getElementById('spGroupInput').value = sp?.category || 'Tanaman Hutan / Kayu';
    document.getElementById('spSciInput').value = sp?.scientificName || '';
    document.getElementById('spScopeInput').value = sp?.nurseryScope || 'all';
    modal.classList.remove('hidden');
  }

  async function renderSpeciesChips() {
    const all = await window.ASRI_DB.listSpecies(true);
    const q = (document.getElementById('masterSpeciesSearch')?.value || '').trim().toLowerCase();
    const showInactive = document.getElementById('chkShowInactiveSpecies')?.checked !== false;
    const filtered = all.filter((s) => {
      if (!showInactive && s.active === false) return false;
      if (!q) return true;
      return `${s.name} ${s.category || ''} ${s.scientificName || ''}`.toLowerCase().includes(q);
    });
    const wrap = document.getElementById('masterSpeciesTableWrap');
    if (wrap) {
      wrap.innerHTML = `<table>
        <thead><tr><th>No</th><th>Jenis Bibit</th><th>Kelompok</th><th>Lokasi</th><th>Status</th><th>Aksi</th></tr></thead>
        <tbody>${
          filtered.length
            ? filtered
                .map((s, i) => {
                  const isAct = s.active !== false;
                  const scopeLabel = s.nurseryScope && s.nurseryScope !== 'all' ? getNurseryShort(s.nurseryScope) : 'Semua';
                  return `<tr style="${isAct ? '' : 'opacity:0.6;'}">
                    <td>${i + 1}</td>
                    <td><strong>${escapeHtml(s.name)}</strong>${s.scientificName ? `<br><small style="color:var(--slate-500)"><i>${escapeHtml(s.scientificName)}</i></small>` : ''}</td>
                    <td>${escapeHtml(s.category || 'Tanaman Hutan / Kayu')}</td>
                    <td>${escapeHtml(scopeLabel)}</td>
                    <td><span class="badge ${isAct ? 'badge-synced' : 'badge-voided'}">${isAct ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td class="toolbar" style="gap:4px;">
                      <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.74rem;" data-sp-edit="${escapeHtml(s.name)}">Edit Data</button>
                      <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.74rem;" data-sp-adj="${escapeHtml(s.name)}">Penyesuaian Stok</button>
                      <button type="button" class="btn ${isAct ? 'btn-danger' : 'btn-primary'}" style="padding:4px 8px;font-size:0.74rem;" data-sp-toggle="${escapeHtml(s.name)}" data-sp-next="${isAct ? '0' : '1'}">${isAct ? 'Nonaktifkan' : 'Aktifkan'}</button>
                    </td>
                  </tr>`;
                })
                .join('')
            : '<tr><td colspan="6" style="text-align:center;color:var(--slate-500)">Tidak ada jenis bibit</td></tr>'
        }</tbody>
      </table>`;

      const spMap = new Map(all.map((s) => [s.name, s]));
      wrap.querySelectorAll('[data-sp-edit]').forEach((btn) => {
        btn.addEventListener('click', () => openSpeciesModal(spMap.get(btn.dataset.spEdit)));
      });
      wrap.querySelectorAll('[data-sp-adj]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          document.getElementById('baseSpecies').value = btn.dataset.spAdj;
          await refreshStockAdjustmentHint();
          document.getElementById('stockAdjustmentCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });
      wrap.querySelectorAll('[data-sp-toggle]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const spName = btn.dataset.spToggle;
          const nextActive = btn.dataset.spNext === '1';
          const reason = nextActive ? 'Diaktifkan kembali oleh Koordinator' : prompt(`Alasan menonaktifkan jenis bibit "${spName}"?`, 'Sudah tidak digunakan');
          if (!nextActive && reason === null) return;
          await window.ASRI_DB.toggleSpeciesActive(spName, nextActive, reason || '', state.currentUser);
          await refreshSpeciesList();
          await renderSpeciesChips();
          showToast(nextActive ? `✅ ${spName} diaktifkan kembali.` : `🚫 ${spName} dinonaktifkan (arsip aman).`);
        });
      });
    }
    const chips = document.getElementById('speciesChips');
    if (chips) chips.innerHTML = all.filter((s) => s.active !== false).map((s) => `<span class="chip">${escapeHtml(s.name)}</span>`).join('');
  }

  async function refreshStockAdjustmentHint() {
    const hint = document.getElementById('baseSystemStockHint');
    const deltaHint = document.getElementById('baseDeltaHint');
    if (!hint) return;
    const nurseryId = document.getElementById('baseNursery')?.value;
    const species = (document.getElementById('baseSpecies')?.value || '').trim();
    const dateVal = document.getElementById('baseMonth')?.value || new Date().toISOString().slice(0, 10);
    if (!nurseryId || !species) {
      hint.textContent = 'Stok tercatat sistem: -';
      if (deltaHint) deltaHint.textContent = '';
      return;
    }
    const sysQty = await window.ASRI_DB.getAvailableStock(nurseryId, species, dateVal.slice(0, 7));
    hint.textContent = `Stok tercatat sistem: ${fmtNum(sysQty)} batang`;
    const actualRaw = document.getElementById('baseQty')?.value;
    if (deltaHint && actualRaw !== '' && actualRaw !== undefined) {
      const diff = Number(actualRaw) - sysQty;
      deltaHint.textContent = `Selisih penyesuaian: ${diff >= 0 ? '+' : ''}${fmtNum(diff)} batang`;
      deltaHint.classList.toggle('warn', diff < 0);
    } else if (deltaHint) {
      deltaHint.textContent = '';
    }
  }

  function updateFormForType(type) {
    state.txType = type;
    document.querySelectorAll('.action-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.type === type);
    });

    const toWrap = document.getElementById('toNurseryWrap');
    const catWrap = document.getElementById('categoryWrap');
    const srcWrap = document.getElementById('sourceWrap');
    const condWrap = document.getElementById('conditionWrap');
    const catSelect = document.getElementById('txCategory');
    const nurseryLabel = document.getElementById('nurseryLabel');

    if (type === 'transfer') {
      toWrap.classList.remove('hidden');
      catWrap.classList.add('hidden');
      srcWrap.classList.add('hidden');
      condWrap.classList.remove('hidden');
      nurseryLabel.textContent = 'Dari Persemaian';
    } else if (type === 'mati') {
      toWrap.classList.add('hidden');
      catWrap.classList.add('hidden');
      srcWrap.classList.add('hidden');
      condWrap.classList.add('hidden');
      nurseryLabel.textContent = 'Lokasi Persemaian';
    } else {
      toWrap.classList.add('hidden');
      catWrap.classList.remove('hidden');
      srcWrap.classList.toggle('hidden', type !== 'masuk');
      condWrap.classList.remove('hidden');
      nurseryLabel.textContent = 'Lokasi Persemaian';
      const cats = type === 'masuk' ? window.ASRI_DATA.IN_CATEGORIES : window.ASRI_DATA.OUT_CATEGORIES;
      catSelect.innerHTML = cats.map((c) => `<option value="${c.id}">${c.label}</option>`).join('');
    }
    updateSpeciesStockHint();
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

    const notifBadge = document.getElementById('notifBadge');
    if (notifBadge) notifBadge.textContent = String(pending);
    const sbNetDot = document.getElementById('sidebarNetDot');
    const sbNetLbl = document.getElementById('sidebarNetLabel');
    const sbLastSync = document.getElementById('sidebarLastSync');
    if (sbNetDot) sbNetDot.style.background = online ? '#4ade80' : '#fca5a5';
    if (sbNetLbl) sbNetLbl.textContent = online ? 'Online' : 'Offline Mode';
    const lastSyncRaw = localStorage.getItem('asri_last_sync');
    const lastSyncFmt = lastSyncRaw ? new Date(lastSyncRaw).toLocaleString('id-ID') : 'Belum pernah';
    if (sbLastSync) sbLastSync.textContent = `Terakhir sinkron: ${lastSyncFmt}`;
    const ovBadge = document.getElementById('ovSyncBadge');
    const ovMeta = document.getElementById('ovSyncMeta');
    if (ovBadge) {
      ovBadge.classList.toggle('warn', pending > 0 || !online);
      ovBadge.textContent = !online ? '📴 Mode Offline' : pending > 0 ? `⏳ ${pending} Menunggu Sinkron` : '✅ Data Aman';
    }
    if (ovMeta) {
      ovMeta.textContent = `Terakhir sinkron: ${lastSyncFmt}`;
    }

    if (online && pending > 0) {
      try {
        const syncedCount = await window.ASRI_DB.syncPending();
        await window.ASRI_DB.syncMaintenancePending().catch(() => 0);
        await window.ASRI_DB.syncTimesheetsPending().catch(() => 0);
        if (syncedCount > 0) {
          showToast(`✅ ${syncedCount} data offline berhasil disinkronkan!`);
          updateNetworkUI();
          renderRecentTransactions();
        }
      } catch (err) {
        showToast('⚠️ Gagal sinkron ke Google Sheets: ' + err.message);
      }
    } else if (online) {
      await window.ASRI_DB.syncMaintenancePending().catch(() => 0);
      await window.ASRI_DB.syncTimesheetsPending().catch(() => 0);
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

  function openModal(title, html) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = html;
    document.getElementById('detailModal').classList.remove('hidden');
  }

  async function renderAuditLogs() {
    const logs = await window.ASRI_DB.listAuditLogs();
    const tbody = document.getElementById('auditBody');
    if (!tbody) return;
    if (!logs.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate-500)">Belum ada riwayat perubahan</td></tr>';
      return;
    }
    tbody.innerHTML = logs
      .map(
        (l) => `
      <tr>
        <td>${escapeHtml((l.createdAt || '').slice(0, 16).replace('T', ' '))}</td>
        <td><strong>${escapeHtml(l.action)}</strong>${l.dataLabel ? `<br><small style="color:var(--slate-500)">${escapeHtml(l.dataLabel)}</small>` : ''}</td>
        <td>${escapeHtml(l.userName || l.userId)}</td>
        <td>${escapeHtml(l.reason)}</td>
        <td>${l.beforeValue || l.afterValue ? `<code>${escapeHtml(l.beforeValue || '-')}</code> → <code>${escapeHtml(l.afterValue || '-')}</code><br>` : ''}${escapeHtml(l.detail)}</td>
      </tr>`
      )
      .join('');
  }

  async function renderCoordReportSubmitBar() {
    const card = document.getElementById('coordReportSubmitCard');
    if (!card || !isManagerRole(state.currentUser?.role)) return;
    const sel = document.getElementById('submitNurserySelect');
    const nurseryId = sel?.value || window.ASRI_DATA.NURSERIES[0].id;
    const doc = await window.ASRI_DB.getMonthlyReportDoc(state.reportMonth, nurseryId);
    const status = doc?.status || 'draft';
    const badge = document.getElementById('coordReportStatusBadge');
    if (badge) {
      badge.textContent = status === 'reviewed' ? 'Reviewed (Manager)' : status === 'submitted' ? 'Submitted (Terkunci)' : 'Draft';
      badge.className = 'badge ' + (status === 'reviewed' ? 'badge-synced' : status === 'submitted' ? 'badge-pending' : '');
    }
    const kEl = document.getElementById('coordKendalaInput');
    const tEl = document.getElementById('coordTindakInput');
    if (kEl && doc?.kendala !== undefined) kEl.value = doc.kendala || '';
    if (tEl && doc?.tindakLanjut !== undefined) tEl.value = doc.tindakLanjut || '';
    const isLocked = status === 'submitted' || status === 'reviewed';
    document.getElementById('btnSubmitMonthlyReport')?.classList.toggle('hidden', isLocked);
    document.getElementById('btnReopenMonthlyReport')?.classList.toggle('hidden', !isLocked);
  }

  function openReportSnapshotModal(doc, liveReport, maints) {
    const snap = doc?.snapshot || liveReport;
    const totals = snap.totals || {};
    const rows = snap.rows || [];
    const actList = doc?.snapshot?.maintActivities || maints || [];
    const revs = doc?.revisions || [];
    const rowsHtml = rows
      .filter((r) => r.stokAkhir > 0 || r.totalMasuk > 0 || r.totalKeluar > 0)
      .map((r) => `<tr><td>${escapeHtml(r.species)}</td><td class="num">${fmtNum(r.stokAwal)}</td><td class="num">${fmtNum(r.totalMasuk)}</td><td class="num">${fmtNum(r.totalKeluar)}</td><td class="num">${fmtNum(r.mati)}</td><td class="num"><b>${fmtNum(r.stokAkhir)}</b></td></tr>`)
      .join('');
    openModal(
      `Laporan Bulanan: ${escapeHtml(doc?.nurseryName || '')} (${escapeHtml(doc?.monthKey || '')})`,
      `<div style="font-size:0.85rem;line-height:1.55;">
        <div><b>Status:</b> ${escapeHtml((doc?.status || 'draft').toUpperCase())} | <b>Koordinator:</b> ${escapeHtml(doc?.submittedBy || '-')} | <b>Tgl Submit:</b> ${escapeHtml((doc?.submittedAt || '-').slice(0, 16).replace('T', ' '))}</div>
        <div style="margin:6px 0;"><b>Stok Awal:</b> ${fmtNum(totals.stokAwal)} | <b>Masuk:</b> ${fmtNum(totals.totalMasuk)} (Semai: ${fmtNum(totals.disemai_cabutan)}, Pasien: ${fmtNum(totals.bibit_pasien)}, Sahut: ${fmtNum(totals.bibit_sahut)}, UMKM: ${fmtNum(totals.umkm)}) | <b>Keluar:</b> ${fmtNum(totals.totalKeluar)} (Reboisasi: ${fmtNum(totals.reboisasi)}, GTF: ${fmtNum(totals.gtf)}, Lain: ${fmtNum(totals.lain_lain)}) | <b>Mati:</b> ${fmtNum(totals.mati)} | <b>Stok Akhir:</b> <b>${fmtNum(totals.stokAkhir)}</b></div>
        <div><b>Kendala:</b> ${escapeHtml(doc?.kendala || '-')}</div>
        <div><b>Tindak Lanjut:</b> ${escapeHtml(doc?.tindakLanjut || '-')}</div>
        <div style="margin-top:8px;"><b>Kegiatan Bulan Berjalan (${actList.length}):</b> ${actList.slice(0, 5).map((m) => `${escapeHtml(m.date)} ${escapeHtml(m.activityType)}`).join(', ') || '-'}</div>
        <div class="table-wrap" style="margin-top:10px;max-height:220px;overflow:auto;">
          <table><thead><tr><th>Jenis</th><th>Awal</th><th>Masuk</th><th>Keluar</th><th>Mati</th><th>Akhir</th></tr></thead><tbody>${rowsHtml || '<tr><td colspan="6">Tidak ada data</td></tr>'}</tbody></table>
        </div>
        ${revs.length ? `<div style="margin-top:8px;font-size:0.76rem;color:var(--slate-500);"><b>Riwayat Revisi:</b> ${revs.map((rv) => `${rv.at.slice(0, 16).replace('T', ' ')} (${rv.action} oleh ${escapeHtml(rv.by)}: ${escapeHtml(rv.reason)})`).join(' • ')}</div>` : ''}
      </div>`
    );
  }

  async function renderManagerDashboard() {
    const monthEl = document.getElementById('mgrMonthInput');
    if (monthEl && !monthEl.value) monthEl.value = state.reportMonth;
    const monthKey = monthEl?.value || state.reportMonth;
    const [summary, speciesList, docs, allMaints] = await Promise.all([
      window.ASRI_DB.getCombinedSummary(monthKey),
      window.ASRI_DB.listSpecies(false),
      window.ASRI_DB.listMonthlyReports(monthKey),
      window.ASRI_DB.listMaintenance('all')
    ]);
    const docMap = new Map(docs.map((d) => [d.nurseryId, d]));
    const tot = summary.combinedTotals;
    const denom = tot.stokAwal + tot.totalMasuk;
    const surv = denom > 0 ? `${(((denom - tot.mati) / denom) * 100).toFixed(1)}%` : 'Belum tersedia';

    document.getElementById('mgrTotalStok').textContent = fmtNum(tot.stokAkhir);
    document.getElementById('mgrSpeciesCount').textContent = fmtNum(speciesList.length);
    document.getElementById('mgrMasuk').textContent = fmtNum(tot.totalMasuk);
    document.getElementById('mgrKeluar').textContent = fmtNum(tot.totalKeluar);
    document.getElementById('mgrSurvival').textContent = surv;

    const tbody = document.getElementById('mgrReportsBody');
    const isMgrOnly = isManagerOnlyRole(state.currentUser?.role);
    if (tbody) {
      tbody.innerHTML = summary.reports
        .map(({ nursery, report }) => {
          const doc = docMap.get(nursery.id);
          const status = doc?.status || 'draft';
          const badgeCls = status === 'reviewed' ? 'badge-synced' : status === 'submitted' ? 'badge-pending' : '';
          const stokAkhirVal = doc?.snapshot?.totals?.stokAkhir ?? report.totals.stokAkhir;
          return `<tr>
            <td><strong>${escapeHtml(nursery.name)}</strong></td>
            <td>${escapeHtml(monthKey)}</td>
            <td><span class="badge ${badgeCls}">${status.toUpperCase()}</span></td>
            <td class="num"><strong>${fmtNum(stokAkhirVal)}</strong></td>
            <td>${escapeHtml(doc?.submittedBy || '-')}</td>
            <td>${escapeHtml(doc?.submittedAt ? doc.submittedAt.slice(0, 16).replace('T', ' ') : '-')}</td>
            <td class="toolbar" style="gap:4px;">
              <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-mgr-view="${nursery.id}">👁️ Lihat Laporan</button>
              <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-mgr-pdf="${nursery.id}">📄 Unduh PDF</button>
              <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-mgr-xls="${nursery.id}">📥 Unduh Excel</button>
              ${status === 'submitted' && (isMgrOnly || isManagerRole(state.currentUser?.role)) ? `<button type="button" class="btn btn-primary" style="padding:4px 8px;font-size:0.75rem;" data-mgr-rev="${nursery.id}">✅ Tandai Reviewed</button>` : ''}
            </td>
          </tr>`;
        })
        .join('');

      tbody.querySelectorAll('[data-mgr-view]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nId = btn.dataset.mgrView;
          const found = summary.reports.find((r) => r.nursery.id === nId);
          const doc = docMap.get(nId) || { nurseryId: nId, nurseryName: found?.nursery.name, monthKey, status: 'draft' };
          const maints = allMaints.filter((m) => m.nurseryId === nId && m.monthKey === monthKey);
          openReportSnapshotModal(doc, found?.report, maints);
        });
      });
      tbody.querySelectorAll('[data-mgr-pdf]').forEach((btn) => {
        btn.addEventListener('click', () => window.ASRI_REPORTS?.printStructuredReport('stok', monthKey, btn.dataset.mgrPdf));
      });
      tbody.querySelectorAll('[data-mgr-xls]').forEach((btn) => {
        btn.addEventListener('click', () => window.ASRI_XLSX?.exportMonthlyExcel(monthKey));
      });
      tbody.querySelectorAll('[data-mgr-rev]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await window.ASRI_DB.reviewMonthlyReport({ monthKey, nurseryId: btn.dataset.mgrRev, user: state.currentUser });
          await renderManagerDashboard();
          showToast('✅ Laporan ditandai Reviewed!');
        });
      });
    }

    const subList = document.getElementById('mgrSubmittedList');
    if (subList) {
      const submitted = docs.filter((d) => d.status === 'submitted' || d.status === 'reviewed');
      subList.innerHTML = submitted.length
        ? submitted
            .map(
              (d) => `<div class="ov-activity-item">
                <div class="ov-act-ico">${d.status === 'reviewed' ? '✅' : '📤'}</div>
                <div>
                  <strong>${escapeHtml(d.nurseryName)} — ${escapeHtml(d.monthKey)} (${d.status.toUpperCase()})</strong>
                  <small>Disubmit oleh ${escapeHtml(d.submittedBy)} pada ${escapeHtml((d.submittedAt || '').slice(0, 16).replace('T', ' '))} · Stok Akhir: ${fmtNum(d.snapshot?.totals?.stokAkhir)}</small>
                </div>
              </div>`
            )
            .join('')
        : '<div style="color:var(--slate-500);font-size:0.85rem;">Belum ada laporan yang disubmit Koordinator untuk periode ini.</div>';
    }
  }

  async function renderHistory() {
    const nurseryF = document.getElementById('filterHistoryNursery').value;
    const searchF = (document.getElementById('filterHistorySearch')?.value || '').trim().toLowerCase();
    const dateF = document.getElementById('filterHistoryDate')?.value || '';
    const typeF = document.getElementById('filterHistoryType')?.value || 'all';
    const statusF = document.getElementById('filterHistoryStatus')?.value || 'all';
    const recF = (document.getElementById('filterHistoryRecorder')?.value || '').trim().toLowerCase();

    let txs = await window.ASRI_DB.listTransactions(true);
    if (nurseryF !== 'all') txs = txs.filter((t) => t.nurseryId === nurseryF);
    if (searchF) txs = txs.filter((t) => (t.species + ' ' + (t.batchId || '')).toLowerCase().includes(searchF));
    if (dateF) txs = txs.filter((t) => t.date === dateF);
    if (typeF !== 'all') txs = txs.filter((t) => t.type === typeF);
    if (statusF === 'voided') txs = txs.filter((t) => t.deleted);
    else if (statusF !== 'all') txs = txs.filter((t) => !t.deleted && t.syncStatus === statusF);
    if (recF) txs = txs.filter((t) => (t.recorder || '').toLowerCase().includes(recF));

    const tbody = document.getElementById('historyBody');
    if (!txs.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:var(--slate-500)">Tidak ada data</td></tr>';
      return;
    }
    const isCoord = isManagerRole(state.currentUser?.role);
    const isMgrOnly = isManagerOnlyRole(state.currentUser?.role);
    const userNursery = state.currentUser?.nurseryId;

    const txMap = new Map(txs.map((t) => [t.id, t]));
    tbody.innerHTML = txs
      .map((t) => {
        const canAct = !isMgrOnly && (isCoord || (userNursery && t.nurseryId === userNursery));
        const statusBadge = t.deleted
          ? '<span class="badge badge-voided">Dibatalkan</span>'
          : `<span class="badge badge-${t.syncStatus}">${t.syncStatus === 'synced' ? 'Tersinkron' : 'Menunggu'}</span>`;
        const editBtn = isCoord && !t.deleted ? `<button class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-edit-tx="${t.id}">✏️ Edit</button>` : '';
        const actBtn = t.deleted
          ? ''
          : t.syncStatus === 'pending'
          ? `<button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;" data-del="${t.id}">Hapus</button>`
          : `<button class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;" data-void="${t.id}">Batalkan</button>`;
        return `
      <tr style="${t.deleted ? 'opacity:0.6;' : ''}">
        <td>${t.date}</td>
        <td>${escapeHtml(getNurseryShort(t.nurseryId))}</td>
        <td><strong>${escapeHtml(t.species)}</strong>${t.batchId ? `<br><small style="color:var(--slate-500)">${escapeHtml(t.batchId)}</small>` : ''}</td>
        <td><span class="badge badge-${t.type}">${t.type.toUpperCase()}</span> ${escapeHtml(getCategoryLabel(t.type, t.category))}</td>
        <td class="num">${fmtNum(t.qty)}</td>
        <td>${escapeHtml(t.recorder)}</td>
        <td>${statusBadge}</td>
        <td class="toolbar" style="gap:4px;">
          <button class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-detail="${t.id}">Detail</button>
          ${editBtn}
          ${canAct ? actBtn : ''}
        </td>
      </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-detail]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = txMap.get(btn.dataset.detail);
        if (!t) return;
        openModal(
          'Detail Transaksi',
          `<div style="font-size:0.88rem;line-height:1.7;">
            <div><strong>ID:</strong> <code>${escapeHtml(t.id)}</code></div>
            <div><strong>Tanggal:</strong> ${t.date} (${escapeHtml((t.createdAt || '').slice(0, 19).replace('T', ' '))})</div>
            <div><strong>Persemaian:</strong> ${escapeHtml(getNurseryShort(t.nurseryId))}</div>
            <div><strong>Jenis Bibit:</strong> ${escapeHtml(t.species)}</div>
            <div><strong>Tipe / Kategori:</strong> ${t.type.toUpperCase()} / ${escapeHtml(getCategoryLabel(t.type, t.category))}</div>
            <div><strong>Sumber Bibit:</strong> ${escapeHtml(t.source || '-')}</div>
            <div><strong>Bedeng / Batch:</strong> ${escapeHtml(t.bedId || '-')} / ${escapeHtml(t.batchId || '-')}</div>
            <div><strong>Kondisi:</strong> ${escapeHtml(t.condition || '-')}</div>
            <div><strong>Jumlah:</strong> ${fmtNum(t.qty)} batang</div>
            <div><strong>Petugas:</strong> ${escapeHtml(t.recorder)} (${escapeHtml(t.userId || '-')})</div>
            <div><strong>Keterangan:</strong> ${escapeHtml(t.notes || '-')}</div>
            ${t.deleted ? `<div style="color:var(--red-600);"><strong>Dibatalkan oleh:</strong> ${escapeHtml(t.voidBy)} (${escapeHtml(t.voidReason)})</div>` : ''}
            ${t.photoData ? `<div style="margin-top:10px;"><img src="${t.photoData}" style="max-width:100%;border-radius:10px;" /></div>` : ''}
          </div>`
        );
      });
    });

    tbody.querySelectorAll('[data-edit-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = txMap.get(btn.dataset.editTx);
        if (!t) return;
        document.getElementById('editTxId').value = t.id;
        document.getElementById('editTxDate').value = t.date;
        document.getElementById('editTxSpecies').value = t.species;
        document.getElementById('editTxQty').value = t.qty;
        document.getElementById('editTxNotes').value = t.notes || '';
        document.getElementById('editTxReason').value = '';
        document.getElementById('editTxModal')?.classList.remove('hidden');
      });
    });

    tbody.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Hapus catatan transaksi offline ini?')) return;
        await window.ASRI_DB.deleteTransaction(btn.dataset.del);
        showToast('Catatan offline dihapus.');
        renderHistory();
        renderRecentTransactions();
      });
    });

    tbody.querySelectorAll('[data-void]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reason = prompt('Masukkan alasan pembatalan/koreksi transaksi ini (wajib untuk audit):');
        if (!reason || !reason.trim()) return;
        await window.ASRI_DB.voidTransaction(btn.dataset.void, reason.trim(), state.currentUser);
        showToast('Transaksi dibatalkan & tercatat di Audit Log.');
        renderHistory();
        renderRecentTransactions();
      });
    });
  }

  async function renderDashboardCharts(targetMonth) {
    if (!window.ASRI_REPORTS) return;
    const allTx = await window.ASRI_DB.listTransactions(false);
    // 6 bulan terakhir hingga targetMonth
    const [y0, m0] = targetMonth.split('-').map(Number);
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(y0, m0 - 1 - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const shortM = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const labels = months.map((mk) => shortM[Number(mk.slice(5)) - 1]);
    const masukArr = months.map((mk) => allTx.filter((t) => t.monthKey === mk && t.type === 'masuk').reduce((s, t) => s + t.qty, 0));
    const keluarArr = months.map((mk) => allTx.filter((t) => t.monthKey === mk && t.type === 'keluar').reduce((s, t) => s + t.qty, 0));
    const matiArr = months.map((mk) => allTx.filter((t) => t.monthKey === mk && t.type === 'mati').reduce((s, t) => s + t.qty, 0));

    window.ASRI_REPORTS.drawBarChart(document.getElementById('chartMonthlyTrend'), labels, [
      { label: 'Masuk', color: '#2e7d32', data: masukArr },
      { label: 'Keluar', color: '#d97706', data: keluarArr },
      { label: 'Mati', color: '#dc2626', data: matiArr }
    ]);

    const summary = await window.ASRI_DB.getCombinedSummary(targetMonth);
    const nLabels = summary.reports.map((r) => r.nursery.shortName);
    const stokData = summary.reports.map((r) => r.report.totals.stokAkhir);
    const siapData = summary.reports.map((r) => r.report.totals.siapTanam);
    window.ASRI_REPORTS.drawBarChart(document.getElementById('chartNurseryCompare'), nLabels, [
      { label: 'Total Stok', color: '#1b5e20', data: stokData },
      { label: 'Siap Tanam', color: '#2563eb', data: siapData }
    ]);
  }

  async function renderDashboard() {
    await renderCoordReportSubmitBar();
    const summary = await window.ASRI_DB.getCombinedSummary(state.reportMonth);
    const isCoord = isManagerRole(state.currentUser?.role);
    const isMgrOnly = isManagerOnlyRole(state.currentUser?.role);
    const nurseryF = isCoord || isMgrOnly ? (document.getElementById('reportNurseryFilter')?.value || 'all') : state.currentUser?.nurseryId;
    const speciesF = (document.getElementById('reportSpeciesFilter')?.value || '').trim().toLowerCase();

    const lastSync = localStorage.getItem('asri_last_sync');
    const conflicts = Number(localStorage.getItem('asri_sync_conflicts') || 0);
    const syncBar = document.getElementById('syncInfoBar');
    if (syncBar) {
      syncBar.textContent = `Sinkron terakhir: ${lastSync ? new Date(lastSync).toLocaleString('id-ID') : 'Belum pernah'}${conflicts ? ` • ⚠️ ${conflicts} konflik data` : ''}`;
    }

    const activeReports = summary.reports.filter((r) => nurseryF === 'all' || r.nursery.id === nurseryF);
    let totalStok = 0, totalSiap = 0, totalMasuk = 0, totalKeluar = 0, totalMati = 0;

    activeReports.forEach(({ report }) => {
      const rows = speciesF ? report.rows.filter((x) => x.species.toLowerCase().includes(speciesF)) : report.rows;
      rows.forEach((x) => {
        totalStok += x.stokAkhir;
        totalSiap += x.siapTanam;
        totalMasuk += x.totalMasuk;
        totalKeluar += x.totalKeluar;
        totalMati += x.mati;
      });
    });

    const filteredSurv = summary.survivalRate.filter((s) => nurseryF === 'all' || s.nurseryId === nurseryF);
    const validSurv = filteredSurv.filter((s) => s.available);
    const survDisplay =
      validSurv.length > 0
        ? `${Number((validSurv.reduce((a, b) => a + b.pctSurvival, 0) / validSurv.length).toFixed(2))}%`
        : 'Belum tersedia';

    document.getElementById('kpiTotalStok').textContent = fmtNum(totalStok);
    document.getElementById('kpiSiapTanam').textContent = fmtNum(totalSiap);
    document.getElementById('kpiTotalMasuk').textContent = fmtNum(totalMasuk);
    document.getElementById('kpiTotalKeluar').textContent = fmtNum(totalKeluar);
    document.getElementById('kpiTotalMati').textContent = fmtNum(totalMati);
    document.getElementById('kpiSurvival').textContent = survDisplay;

    if (isCoord) renderDashboardCharts(state.reportMonth);

    const wrap = document.getElementById('reportTableWrap');
    const sheet = state.reportSheet;

    if (sheet === 'timesheet') {
      const users = getUsers();
      const staffCandidates = isCoord ? users : users.filter((u) => u.username === state.currentUser?.username);
      const selectedUserId = state.tsFilterUserId || (staffCandidates.find((u) => u.role === 'staff')?.username || staffCandidates[0]?.username || 'alamsyah');
      const selectedUser = users.find((u) => u.username === selectedUserId) || { username: selectedUserId, name: selectedUserId };
      let entries = await window.ASRI_DB.listTimesheets(state.reportMonth, 'all', 'all');
      entries = entries.filter((e) => e.userId === selectedUserId || (selectedUserId === 'joniardi' && e.userId === 'staf_sedahan'));
      const [y, m] = state.reportMonth.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const daysId = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const entryMap = new Map(entries.map((e) => [e.date, e]));

      let rowsHtml = '';
      for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dayName = daysId[new Date(y, m - 1, d).getDay()];
        const rec = entryMap.get(dateStr);
        let parafCell = '';
        if (rec) {
          const rawN = (rec.staffName || selectedUser.name || '').trim();
          const rawP = (rec.position || '').trim();
          const signer = /^staf\s+/i.test(rawN) && rawP && !/staf|koordinator|admin|kepala/i.test(rawP) ? rawP : rawN;
          const qrUrl = window.ASRI_REPORTS?.getQrDataUrl(`SIGNED BY: ${signer}\nTanggal: ${rec.date}\nYayasan ASRI Persemaian`);
          if (rec.signatureData) {
            parafCell = `<div style="text-align:center;"><img src="${rec.signatureData}" style="height:26px;max-width:72px;object-fit:contain;display:block;margin:0 auto;" /><small style="font-size:0.68rem;color:#15803d;">Signed by ${escapeHtml(signer)}</small></div>`;
          } else if (qrUrl) {
            parafCell = `<div style="text-align:center;"><img src="${qrUrl}" style="width:40px;height:40px;display:block;margin:0 auto;image-rendering:pixelated;" /><small style="font-size:0.68rem;color:#15803d;">Signed by ${escapeHtml(signer)}</small></div>`;
          } else {
            parafCell = `✓ ${escapeHtml(signer)}`;
          }
        }
        rowsHtml += `<tr>
          <td>${d}</td>
          <td>${dateStr}</td>
          <td>${dayName}</td>
          <td>${rec ? escapeHtml(rec.description) : '<span style="color:var(--slate-500)">-</span>'}</td>
          <td>${parafCell}</td>
          ${isCoord ? `<td style="text-align:center;">${rec ? `<button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.74rem;color:#b91c1c;border-color:#fecaca;" data-coord-del-ts="${escapeHtml(rec.id)}" data-coord-del-date="${escapeHtml(rec.date)}">🗑️ Hapus</button>` : ''}</td>` : ''}
        </tr>`;
      }

      const staffOptions = staffCandidates
        .map((u) => `<option value="${escapeHtml(u.username)}" ${u.username === selectedUserId ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.username)})</option>`)
        .join('');
      const latestEntry = entries[entries.length - 1];
      let displayStaffName = (latestEntry?.staffName || selectedUser.name || '').trim();
      let displayPosition = (latestEntry?.position || 'Staf Harian Persemaian').trim();
      if (/^staf\s+/i.test(displayStaffName) && displayPosition && !/staf|koordinator|admin|kepala/i.test(displayPosition)) {
        displayStaffName = displayPosition;
        displayPosition = 'Staf Harian Persemaian';
      }

      wrap.innerHTML = `
        <div class="toolbar" style="padding:10px;justify-content:space-between;background:#f8fafc;border-bottom:1px solid var(--slate-200);">
          <div class="toolbar">
            <label style="font-weight:700;font-size:0.85rem;">Pilih Staf:</label>
            <select id="tsReportStaffSelect" style="padding:7px 10px;border:1px solid var(--slate-200);border-radius:8px;">${staffOptions}</select>
            <span style="font-size:0.8rem;color:var(--slate-600);">Nama: <b>${escapeHtml(displayStaffName)}</b> · Jabatan: <b>${escapeHtml(displayPosition)}</b></span>
          </div>
          <button type="button" id="btnPrintTimesheetPdf" class="btn btn-primary" style="padding:8px 14px;font-size:0.84rem;">🖨️ Cetak / Simpan PDF Timesheet</button>
        </div>
        <table>
          <thead><tr><th>No</th><th>Tanggal</th><th>Hari</th><th>Deskripsi Kegiatan</th><th>Paraf / QR</th>${isCoord ? '<th>Aksi</th>' : ''}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;

      wrap.querySelectorAll('[data-coord-del-ts]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const tsId = btn.dataset.coordDelTs;
          const tsDate = btn.dataset.coordDelDate;
          if (!confirm(`Hapus catatan timesheet ${displayStaffName} tanggal ${tsDate}?`)) return;
          try {
            await window.ASRI_DB.deleteTimesheetEntry(tsId, isOnline());
            await renderDashboard();
            showToast('🗑️ Catatan timesheet berhasil dihapus!');
          } catch (err) {
            await renderDashboard();
            showToast('⚠️ Terhapus di laptop, tapi gagal hapus di server: ' + err.message);
          }
        });
      });

      document.getElementById('tsReportStaffSelect').addEventListener('change', (e) => {
        state.tsFilterUserId = e.target.value;
        renderDashboard();
      });
      document.getElementById('btnPrintTimesheetPdf').addEventListener('click', () => {
        window.ASRI_REPORTS?.printStaffTimesheetPDF({
          staffName: displayStaffName,
          position: displayPosition,
          monthKey: state.reportMonth,
          entries
        });
      });
      return;
    }

    if (sheet === 'bedeng_batch') {
      const ledger = await window.ASRI_DB.getStockLedgerBreakdown(state.reportMonth, nurseryF);
      const bedRows = ledger.byBed
        .filter((b) => !speciesF || b.species.toLowerCase().includes(speciesF))
        .map(
          (b, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${escapeHtml(getNurseryShort(b.nurseryId))}</td>
          <td><strong>${escapeHtml(b.bedId)}</strong></td>
          <td>${escapeHtml(b.species)}</td>
          <td class="num"><strong>${fmtNum(b.stokAkhir)}</strong></td>
          <td class="num">${fmtNum(b.siapTanam)}</td>
          <td class="num">${fmtNum(b.belumSiapTanam)}</td>
        </tr>`
        )
        .join('');

      const batchRows = ledger.byBatch
        .filter((b) => !speciesF || b.species.toLowerCase().includes(speciesF))
        .map(
          (b) => `
        <tr>
          <td><code>${escapeHtml(b.batchId)}</code></td>
          <td>${escapeHtml(getNurseryShort(b.nurseryId))}</td>
          <td>${escapeHtml(b.species)}</td>
          <td>${escapeHtml(b.bedId)}</td>
          <td class="num"><strong>${fmtNum(b.stokAkhir)}</strong></td>
          <td><button class="btn btn-outline" style="padding:4px 8px;font-size:0.75rem;" data-qr='${escapeHtml(JSON.stringify(b))}'>📲 QR</button></td>
        </tr>`
        )
        .join('');

      wrap.innerHTML = `
        <h4 style="margin:10px;">Stok per Bedeng</h4>
        <table><thead><tr><th>No</th><th>Lokasi</th><th>Bedeng</th><th>Jenis</th><th class="num">Stok Akhir</th><th class="num">Siap Tanam</th><th class="num">Belum Siap</th></tr></thead>
        <tbody>${bedRows || '<tr><td colspan="7" style="text-align:center;">Belum ada data bedeng</td></tr>'}</tbody></table>
        <h4 style="margin:14px 10px 8px;">Daftar Batch Aktif &amp; QR Code</h4>
        <table><thead><tr><th>Kode Batch</th><th>Lokasi</th><th>Jenis</th><th>Bedeng</th><th class="num">Stok</th><th>QR</th></tr></thead>
        <tbody>${batchRows || '<tr><td colspan="6" style="text-align:center;">Belum ada batch tercatat</td></tr>'}</tbody></table>`;

      wrap.querySelectorAll('[data-qr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const b = JSON.parse(btn.dataset.qr);
          openModal(
            `QR Batch: ${b.batchId}`,
            `<div style="text-align:center;">
              <canvas id="qrModalCanvas" style="border:1px solid #e2e8f0;border-radius:10px;"></canvas>
              <div style="margin-top:10px;font-size:0.88rem;text-align:left;line-height:1.6;">
                <div><strong>Batch:</strong> <code>${escapeHtml(b.batchId)}</code></div>
                <div><strong>Jenis Bibit:</strong> ${escapeHtml(b.species)}</div>
                <div><strong>Lokasi:</strong> ${escapeHtml(getNurseryShort(b.nurseryId))}</div>
                <div><strong>Bedeng:</strong> ${escapeHtml(b.bedId)}</div>
                <div><strong>Stok Aktif:</strong> ${fmtNum(b.stokAkhir)} batang</div>
              </div>
            </div>`
          );
          window.ASRI_REPORTS?.renderBatchQR(document.getElementById('qrModalCanvas'), b);
        });
      });
      return;
    }

    if (sheet === 'stok_bibit') {
      let c1 = 0, c2 = 0, c3 = 0, c4 = 0, cTotal = 0;
      const rowsHtml = summary.stokBibit
        .map((s, i) => {
          c1 += s.disemai_cabutan;
          c2 += s.bibit_pasien;
          c3 += s.bibit_sahut;
          c4 += s.umkm;
          cTotal += s.totalStok;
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
              <td class="num">${fmtNum(cTotal)}</td>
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
          <td class="num">${s.available ? `${s.pctMati}%` : 'Belum tersedia'}</td>
          <td class="num">
            ${s.available ? `<span class="surv-bar"><span class="surv-bar-fill" style="width:${Math.min(100, Math.max(0, s.pctSurvival))}%"></span></span><strong>${s.pctSurvival}%</strong>` : '<span style="color:var(--slate-500)">Belum tersedia</span>'}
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
              <td class="num">${summary.avgSurvival !== null ? `${summary.avgSurvival}%` : 'Belum tersedia'}</td>
            </tr>
          </tbody>
        </table>`;
      return;
    }

    // Sheet Persemaian Detail
    const found = summary.reports.find((r) => r.nursery.id === sheet);
    if (!found) return;
    const rawRows = found.report.rows;
    const rows = speciesF ? rawRows.filter((r) => r.species.toLowerCase().includes(speciesF)) : rawRows;
    const totals = speciesF
      ? rows.reduce(
          (acc, r) => {
            acc.stokAwal += r.stokAwal;
            acc.disemai_cabutan += r.inCats.disemai_cabutan;
            acc.bibit_pasien += r.inCats.bibit_pasien;
            acc.bibit_sahut += r.inCats.bibit_sahut;
            acc.umkm += r.inCats.umkm;
            acc.in_persemaian_lain += r.inCats.persemaian_lain;
            acc.reboisasi += r.outCats.reboisasi;
            acc.gtf += r.outCats.gtf;
            acc.lain_lain += r.outCats.lain_lain;
            acc.out_persemaian_lain += r.outCats.persemaian_lain;
            acc.mati += r.mati;
            acc.stokAkhir += r.stokAkhir;
            acc.siapTanam += r.siapTanam;
            acc.belumSiapTanam += r.belumSiapTanam;
            return acc;
          },
          {
            stokAwal: 0, disemai_cabutan: 0, bibit_pasien: 0, bibit_sahut: 0, umkm: 0,
            in_persemaian_lain: 0, reboisasi: 0, gtf: 0, lain_lain: 0, out_persemaian_lain: 0,
            mati: 0, stokAkhir: 0, siapTanam: 0, belumSiapTanam: 0
          }
        )
      : found.report.totals;

    const rowsHtml = rows
      .map(
        (r, i) => `
      <tr data-nursery-row="${escapeHtml(r.species)}">
        <td>${i + 1}</td>
        <td data-cell-name>
          ${isCoord
            ? `<span class="inline-editable" data-inline-edit="${escapeHtml(r.species)}" title="Klik untuk edit nama jenis bibit"><strong>${escapeHtml(r.species)}</strong></span>`
            : `<strong>${escapeHtml(r.species)}</strong>`}
          ${!r.isActive ? '<span class="badge badge-warn" style="margin-left:4px;font-size:0.65rem;">Nonaktif</span>' : ''}
        </td>
        <td class="num" data-cell-base>
          ${isCoord
            ? `<span class="inline-editable" data-inline-edit="${escapeHtml(r.species)}" data-focus="base" title="Klik untuk ubah stok awal periode">${fmtNum(r.stokAwal)}</span>`
            : fmtNum(r.stokAwal)}
        </td>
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
        <td class="num">${r.siapTanam ? fmtNum(r.siapTanam) : '0'}</td>
        <td class="num">${fmtNum(r.belumSiapTanam)}</td>
        ${isCoord ? `<td class="inline-actions-cell" data-cell-actions>
          <button type="button" class="btn btn-secondary btn-xs" data-inline-edit="${escapeHtml(r.species)}" title="Edit Nama & Stok Awal">✏️</button>
          <button type="button" class="btn btn-secondary btn-xs" data-inline-opname="${escapeHtml(r.species)}" data-akhir="${r.stokAkhir}" title="Stock Opname">⚖️</button>
          <button type="button" class="btn btn-secondary btn-xs" data-inline-toggle="${escapeHtml(r.species)}" data-active="${r.isActive ? '1' : '0'}" title="${r.isActive ? 'Nonaktifkan / Hapus' : 'Aktifkan Kembali'}">${r.isActive ? '🚫' : '♻️'}</button>
        </td>` : ''}
      </tr>`
      )
      .join('');

    const groupOpts = (window.ASRI_DATA.SPECIES_GROUPS || ['Kayu', 'Buah / MPTS', 'Endemik', 'Lainnya'])
      .map((g) => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`)
      .join('');

    const toolbarHtml = isCoord
      ? `<div class="inline-toolbar">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-xs" id="btnInlineAddSpecies">➕ Tambah Jenis Bibit</button>
            <span class="inline-hint">💡 Klik nama jenis bibit atau angka Stok Awal untuk mengedit langsung.</span>
          </div>
        </div>
        <div class="inline-add-bar hidden" id="inlineAddSpeciesBar">
          <input type="text" id="inlineNewSpName" placeholder="Nama jenis bibit baru..." style="min-width:170px;" />
          <input type="number" id="inlineNewSpQty" min="0" value="0" placeholder="Stok Awal" style="width:95px;" />
          <select id="inlineNewSpCat">${groupOpts}</select>
          <button type="button" class="btn btn-primary btn-xs" id="btnSaveInlineNewSp">Simpan</button>
          <button type="button" class="btn btn-secondary btn-xs" id="btnCancelInlineNewSp">Batal</button>
        </div>`
      : '';

    wrap.innerHTML = `
      ${toolbarHtml}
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
            <th class="num">Siap Tanam</th>
            <th class="num">Belum Siap</th>
            ${isCoord ? '<th>Aksi</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="${isCoord ? 17 : 16}" style="text-align:center;color:var(--slate-500);padding:16px;">Belum ada data bibit di persemaian ini untuk periode ${targetMonth}.</td></tr>`}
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
            <td class="num">${fmtNum(totals.siapTanam)}</td>
            <td class="num">${fmtNum(totals.belumSiapTanam)}</td>
            ${isCoord ? '<td></td>' : ''}
          </tr>
        </tbody>
      </table>`;

    if (isCoord) {
      const addBar = document.getElementById('inlineAddSpeciesBar');
      document.getElementById('btnInlineAddSpecies')?.addEventListener('click', () => {
        addBar?.classList.toggle('hidden');
        if (addBar && !addBar.classList.contains('hidden')) {
          document.getElementById('inlineNewSpName')?.focus();
        }
      });
      document.getElementById('btnCancelInlineNewSp')?.addEventListener('click', () => {
        addBar?.classList.add('hidden');
      });
      document.getElementById('btnSaveInlineNewSp')?.addEventListener('click', async () => {
        const spName = document.getElementById('inlineNewSpName')?.value.trim();
        const spQty = Number(document.getElementById('inlineNewSpQty')?.value || 0);
        const spCat = document.getElementById('inlineNewSpCat')?.value || 'Lainnya';
        if (!spName) {
          showToast('⚠️ Nama jenis bibit wajib diisi.');
          return;
        }
        try {
          await window.ASRI_DB.addNurserySpeciesWithInitialStock({
            nurseryId: sheet,
            speciesName: spName,
            initialQty: spQty,
            monthKey: targetMonth,
            category: spCat,
            nurseryScope: [sheet],
            user: state.currentUser
          });
          await refreshSpeciesList();
          await renderDashboard();
          await renderOverviewDashboard();
          showToast(`✅ Jenis bibit "${spName}" ditambahkan dengan stok awal ${fmtNum(spQty)}.`);
        } catch (err) {
          showToast('❌ ' + err.message);
        }
      });

      const activateRowEdit = (speciesName, focusTarget) => {
        const tr = wrap.querySelector(`tr[data-nursery-row="${CSS.escape(speciesName)}"]`);
        if (!tr) return;
        const rowData = rows.find((x) => x.species === speciesName);
        if (!rowData) return;

        const nameTd = tr.querySelector('[data-cell-name]');
        const baseTd = tr.querySelector('[data-cell-base]');
        const actTd = tr.querySelector('[data-cell-actions]');
        if (!nameTd || !baseTd || !actTd) return;

        nameTd.innerHTML = `<input type="text" class="inline-input" id="inlEditName" value="${escapeHtml(rowData.species)}" style="min-width:130px;" />`;
        baseTd.innerHTML = `<input type="number" min="0" class="inline-input num" id="inlEditBase" value="${rowData.stokAwal}" style="width:85px;" />`;
        actTd.innerHTML = `
          <button type="button" class="btn btn-primary btn-xs" id="inlSaveBtn">Simpan</button>
          <button type="button" class="btn btn-secondary btn-xs" id="inlCancelBtn">Batal</button>`;

        const nameInp = document.getElementById('inlEditName');
        const baseInp = document.getElementById('inlEditBase');
        if (focusTarget === 'base') baseInp?.focus();
        else nameInp?.focus();

        const saveEdit = async () => {
          const nextName = (nameInp?.value || '').trim();
          const nextBase = Math.max(0, Number(baseInp?.value || 0));
          if (!nextName) {
            showToast('⚠️ Nama jenis bibit tidak boleh kosong.');
            return;
          }
          try {
            let finalName = rowData.species;
            if (nextName !== rowData.species) {
              await window.ASRI_DB.renameSpecies(rowData.species, nextName, state.currentUser);
              finalName = nextName;
            }
            if (nextBase !== rowData.stokAwal) {
              await window.ASRI_DB.setPeriodBaseStock({
                nurseryId: sheet,
                species: finalName,
                monthKey: targetMonth,
                qty: nextBase,
                auditUser: state.currentUser
              });
            }
            await refreshSpeciesList();
            await renderDashboard();
            await renderOverviewDashboard();
            showToast('✅ Perubahan data bibit & stok awal disimpan.');
          } catch (err) {
            showToast('❌ ' + err.message);
          }
        };

        document.getElementById('inlSaveBtn')?.addEventListener('click', saveEdit);
        document.getElementById('inlCancelBtn')?.addEventListener('click', renderDashboard);
        [nameInp, baseInp].forEach((inp) => {
          inp?.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); saveEdit(); }
            if (ev.key === 'Escape') { ev.preventDefault(); renderDashboard(); }
          });
        });
      };

      wrap.querySelectorAll('[data-inline-edit]').forEach((el) => {
        el.addEventListener('click', () => activateRowEdit(el.dataset.inlineEdit, el.dataset.focus || 'name'));
      });

      wrap.querySelectorAll('[data-inline-opname]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sp = btn.dataset.inlineOpname;
          const nSel = document.getElementById('baseNursery');
          const mSel = document.getElementById('baseMonth');
          const sInp = document.getElementById('baseSpecies');
          const qInp = document.getElementById('baseQty');
          if (nSel) nSel.value = sheet;
          if (mSel) mSel.value = new Date().toISOString().slice(0, 10);
          if (sInp) sInp.value = sp;
          if (qInp) qInp.value = btn.dataset.akhir || '0';
          refreshStockAdjustmentHint();
          navigateByNavKey('master_data');
          document.getElementById('stockAdjustmentCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      });

      wrap.querySelectorAll('[data-inline-toggle]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sp = btn.dataset.inlineToggle;
          const currentlyActive = btn.dataset.active === '1';
          try {
            const hasHist = await window.ASRI_DB.hasSpeciesHistory(sp);
            if (currentlyActive && !hasHist) {
              if (confirm(`Jenis bibit "${sp}" belum memiliki riwayat transaksi. Hapus permanen dari Master Data? (Klik Cancel untuk menonaktifkan saja)`)) {
                await window.ASRI_DB.deleteSpeciesIfUnused(sp, state.currentUser);
                showToast(`🗑️ "${sp}" dihapus dari Master Data.`);
              } else {
                await window.ASRI_DB.toggleSpeciesActive(sp, false, 'Dinonaktifkan dari Data Persemaian', state.currentUser);
                showToast(`🚫 "${sp}" dinonaktifkan.`);
              }
            } else {
              await window.ASRI_DB.toggleSpeciesActive(sp, !currentlyActive, 'Ubah status dari Data Persemaian', state.currentUser);
              showToast(!currentlyActive ? `♻️ "${sp}" diaktifkan kembali.` : `🚫 "${sp}" diarsipkan/dinonaktifkan (riwayat tetap aman).`);
            }
            await refreshSpeciesList();
            await renderDashboard();
            await renderOverviewDashboard();
          } catch (err) {
            showToast('❌ ' + err.message);
          }
        });
      });
    }
  }

  async function renderRecentMaintenance() {
    const tbody = document.getElementById('recentMaintBody');
    if (!tbody) return;
    const isCoord = state.currentUser?.role === 'coordinator';
    const rows = (await window.ASRI_DB.listMaintenance(isCoord ? 'all' : state.currentUser?.nurseryId)).slice(0, 5);
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--slate-500)">Belum ada catatan pemeliharaan</td></tr>';
      return;
    }
    const maintMap = new Map((window.ASRI_DATA.MAINTENANCE_TYPES || []).map((m) => [m.id, m.label]));
    tbody.innerHTML = rows
      .map(
        (m) => `
      <tr>
        <td>${m.date}</td>
        <td>${escapeHtml(getNurseryShort(m.nurseryId))}</td>
        <td><strong>${escapeHtml(maintMap.get(m.activityType) || m.activityType)}</strong></td>
        <td>${escapeHtml([m.bedId, m.species].filter(Boolean).join(' • ') || '-')}</td>
        <td><span class="badge badge-${m.syncStatus}">${m.syncStatus === 'synced' ? 'Tersinkron' : 'Menunggu'}</span></td>
      </tr>`
      )
      .join('');
  }

  async function renderBedsList() {
    const wrap = document.getElementById('bedListWrap');
    if (!wrap) return;
    const beds = await window.ASRI_DB.listBeds('all');
    if (!beds.length) {
      wrap.innerHTML = '<div style="padding:10px;color:var(--slate-500);font-size:0.84rem;">Belum ada bedeng terdaftar.</div>';
      return;
    }
    wrap.innerHTML = `<table><thead><tr><th>Kode</th><th>Persemaian</th><th class="num">Kapasitas</th><th>Jenis Utama</th></tr></thead><tbody>${beds
      .map((b) => `<tr><td><strong>${escapeHtml(b.code)}</strong></td><td>${escapeHtml(getNurseryShort(b.nurseryId))}</td><td class="num">${fmtNum(b.capacity)}</td><td>${escapeHtml(b.species || '-')}</td></tr>`)
      .join('')}</tbody></table>`;
  }

  async function renderSourcesChips() {
    const wrap = document.getElementById('sourceChips');
    if (!wrap) return;
    const sources = await window.ASRI_DB.listSources();
    wrap.innerHTML = sources.map((s) => `<span class="chip">${escapeHtml(s.label)}</span>`).join('');
  }

  function renderUsersList() {
    const wrap = document.getElementById('userListWrap');
    if (!wrap) return;
    const users = getUsers();
    wrap.innerHTML = `<table><thead><tr><th>Username</th><th>Nama</th><th>Role</th><th>Lokasi</th><th>Aksi</th></tr></thead><tbody>${users
      .map(
        (u) => `<tr><td><code>${escapeHtml(u.username)}</code></td><td>${escapeHtml(u.name)}</td><td>${escapeHtml(u.role)}</td><td>${escapeHtml(u.nurseryId === 'all' ? 'Semua' : getNurseryShort(u.nurseryId))}</td><td>${u.username !== 'koordinator' ? `<button type="button" class="btn btn-danger" style="padding:4px 8px;font-size:0.75rem;" data-del-user="${escapeHtml(u.username)}">Hapus</button>` : '-'}</td></tr>`
      )
      .join('')}</tbody></table>`;

    wrap.querySelectorAll('[data-del-user]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uname = btn.dataset.delUser;
        if (!confirm(`Hapus akun ${uname}?`)) return;
        const next = getUsers().filter((u) => u.username !== uname);
        saveUsers(next);
        renderUsersList();
        applyRolePermissions(state.currentUser);
        showToast(`Akun ${uname} dihapus.`);
      });
    });
  }

  async function renderMyTimesheetMonth() {
    const tbody = document.getElementById('tsMyMonthBody');
    if (!tbody) return;
    const dateVal = document.getElementById('tsDate')?.value || new Date().toISOString().slice(0, 10);
    const monthKey = dateVal.slice(0, 7);
    const uid = state.currentUser?.username || 'all';
    const rows = await window.ASRI_DB.listTimesheets(monthKey, uid, 'all');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--slate-500)">Belum ada aktivitas bulan ini</td></tr>';
      return;
    }
    const rowMap = new Map(rows.map((r) => [r.id, r]));
    tbody.innerHTML = rows
      .map(
        (r) => `<tr>
        <td>${r.date}</td>
        <td>${escapeHtml(r.description)}</td>
        <td><span class="badge badge-${r.syncStatus}">${r.syncStatus === 'synced' ? 'Tersinkron' : 'Menunggu'}</span></td>
        <td style="white-space:nowrap;">
          <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;" data-edit-ts="${escapeHtml(r.id)}">Edit</button>
          <button type="button" class="btn btn-secondary" style="padding:4px 8px;font-size:0.75rem;color:#b91c1c;border-color:#fecaca;" data-del-ts="${escapeHtml(r.id)}">🗑️ Hapus</button>
        </td>
      </tr>`
      )
      .join('');
    tbody.querySelectorAll('[data-edit-ts]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const r = rowMap.get(btn.dataset.editTs);
        if (!r) return;
        document.getElementById('tsDate').value = r.date;
        if (r.staffName) document.getElementById('tsStaffName').value = r.staffName;
        document.getElementById('tsPosition').value = r.position || 'Staf Harian Persemaian';
        document.getElementById('tsDescription').value = r.description;
        showToast('Silakan ubah deskripsi lalu simpan.');
      });
    });
    tbody.querySelectorAll('[data-del-ts]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const r = rowMap.get(btn.dataset.delTs);
        if (!r) return;
        if (!confirm(`Hapus catatan timesheet tanggal ${r.date}?`)) return;
        try {
          await window.ASRI_DB.deleteTimesheetEntry(r.id, isOnline());
          await renderMyTimesheetMonth();
          showToast('🗑️ Catatan timesheet berhasil dihapus!');
        } catch (err) {
          await renderMyTimesheetMonth();
          showToast('⚠️ Terhapus di HP, tapi gagal hapus di server: ' + err.message);
        }
      });
    });
  }

  async function enterApp(user) {
    document.getElementById('loginScreen').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    applyRolePermissions(user);
    await refreshSourcesAndBeds();
    await navigateByNavKey(isManagerOnlyRole(user.role) ? 'manager_dash' : 'overview');
    await renderRecentTransactions();
    await renderRecentMaintenance();
    await renderMyTimesheetMonth();
    await updateHeroNursery();
    await updateNetworkUI();

    if (isOnline() && window.ASRI_DB.getSyncUrl()) {
      try {
        const res = await window.ASRI_DB.pullFromCloud();
        if (res.pulledTx > 0 || res.pulledSpecies > 0 || res.pulledTs > 0) {
          await refreshSpeciesList();
          await renderRecentTransactions();
          await renderMyTimesheetMonth();
          await updateHeroNursery();
          if (state.currentView === 'overview') await renderOverviewDashboard();
          if (state.currentView === 'dashboard') await renderDashboard();
          showToast(`☁️ Sinkron: +${res.pulledTx} transaksi, +${res.pulledTs} timesheet`);
        }
      } catch (_) {}
    }
  }

  async function init() {
    await window.ASRI_DB.initSeedIfEmpty();
    populateNurserySelects();
    await refreshSpeciesList();
    await refreshSourcesAndBeds();
    updateFormForType('masuk');

    // Default dates & sync URL
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById('txDate').value = today;
    document.getElementById('maintDate').value = today;
    document.getElementById('tsDate').value = today;
    document.getElementById('reportMonth').value = state.reportMonth;
    document.getElementById('baseMonth').value = today;
    document.getElementById('syncUrlInput').value = window.ASRI_DB.getSyncUrl();

    // Toggle lihat/sembunyikan password di layar login
    document.getElementById('btnTogglePassword').addEventListener('click', () => {
      const passInput = document.getElementById('loginPassword');
      const btn = document.getElementById('btnTogglePassword');
      const isHidden = passInput.type === 'password';
      passInput.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? '🙈' : '👁️';
    });

    // Login Form (mendukung password lama maupun hash SHA-256)
    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const uname = document.getElementById('loginUsername').value.trim().toLowerCase();
      const pass = document.getElementById('loginPassword').value;
      const users = getUsers();
      let found = null;
      for (const u of users) {
        if (u.username.toLowerCase() === uname && (await verifyPassword(pass, u.password))) {
          found = u;
          break;
        }
      }
      const errEl = document.getElementById('loginError');
      if (!found) {
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      const sessionUser = { username: found.username, name: found.name, role: found.role, nurseryId: found.nurseryId };
      localStorage.setItem('asri_session_user', JSON.stringify(sessionUser));
      await enterApp(sessionUser);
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
        if (state.currentView === 'timesheet') await renderMyTimesheetMonth();
        showToast(`✅ Selesai! +${res.pulledTx} transaksi, +${res.pulledSpecies} jenis, +${res.pulledTs || 0} timesheet.`);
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

    // Change Password (SHA-256)
    document.getElementById('changePassForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const uname = document.getElementById('passAccountSelect').value;
      const newPass = document.getElementById('newPasswordInput').value.trim();
      if (!newPass) return;
      const hashed = await hashPassword(newPass);
      const users = getUsers().map((u) => (u.username === uname ? { ...u, password: hashed } : u));
      saveUsers(users);
      document.getElementById('newPasswordInput').value = '';
      showToast(`✅ Password untuk ${uname} berhasil diperbarui (SHA-256).`);
    });

    // Sidebar navigation, drawer & bottom nav
    document.querySelectorAll('#sidebarNav .sidebar-link').forEach((btn) => {
      btn.addEventListener('click', () => navigateByNavKey(btn.dataset.nav));
    });
    document.querySelectorAll('.nav-tab, .bottom-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigateByNavKey(btn.dataset.view));
    });
    document.getElementById('btnToggleSidebar')?.addEventListener('click', () => {
      const sb = document.getElementById('appSidebar');
      const ov = document.getElementById('sidebarOverlay');
      if (!sb) return;
      if (window.innerWidth <= 900) {
        const open = sb.classList.toggle('mobile-open');
        ov?.classList.toggle('hidden', !open);
      } else {
        sb.classList.toggle('collapsed');
      }
    });
    document.getElementById('sidebarOverlay')?.addEventListener('click', closeMobileSidebar);
    document.getElementById('btnSidebarLogout')?.addEventListener('click', () => {
      document.getElementById('btnLogout')?.click();
    });
    document.getElementById('btnOvSeeSpecies')?.addEventListener('click', () => {
      navigateByNavKey(isManagerRole(state.currentUser?.role) ? 'dashboard' : 'data_bedeng');
    });
    document.getElementById('btnOvSeeHistory')?.addEventListener('click', () => navigateByNavKey('history'));
    document.getElementById('btnOvAddMaint')?.addEventListener('click', () => navigateByNavKey('maint'));
    document.getElementById('btnOvSyncNow')?.addEventListener('click', async () => {
      await updateNetworkUI();
      await handlePullCloud();
      if (state.currentView === 'overview') await renderOverviewDashboard();
    });
    document.getElementById('btnNotifBell')?.addEventListener('click', handlePullCloud);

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

    // Switch Transaksi Bibit vs Kegiatan Pemeliharaan vs Timesheet Harian
    document.querySelectorAll('#inputModeTabs .subtab').forEach((btn) => {
      btn.addEventListener('click', () => setInputMode(btn.dataset.inputMode));
    });

    // Generate Batch Code otomatis
    document.getElementById('btnGenBatch').addEventListener('click', () => {
      const nId = document.getElementById('txNursery').value;
      const prefix = nId === 'laman_satong' ? 'LS' : nId === 'belakang_klinik' ? 'BK' : 'SJ';
      const ym = (document.getElementById('txDate').value || '').slice(2, 7).replace('-', '');
      const rnd = Math.floor(10 + Math.random() * 90);
      document.getElementById('txBatch').value = `${prefix}-${ym}-${rnd}`;
    });

    // Live stock hint
    document.getElementById('txSpecies').addEventListener('input', updateSpeciesStockHint);
    document.getElementById('txNursery').addEventListener('change', async () => {
      await refreshSourcesAndBeds();
      await updateSpeciesStockHint();
    });
    document.getElementById('txDate').addEventListener('change', updateSpeciesStockHint);

    // Photo compression & preview
    let txPhotoData = '';
    let maintPhotoData = '';
    document.getElementById('txPhoto').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      const prev = document.getElementById('txPhotoPreview');
      if (!file) {
        txPhotoData = '';
        prev.classList.add('hidden');
        prev.innerHTML = '';
        return;
      }
      txPhotoData = await compressImageToBase64(file);
      prev.innerHTML = `<img src="${txPhotoData}" alt="Preview" /><small>Foto siap disimpan</small>`;
      prev.classList.remove('hidden');
    });

    document.getElementById('maintPhoto').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      const prev = document.getElementById('maintPhotoPreview');
      if (!file) {
        maintPhotoData = '';
        prev.classList.add('hidden');
        prev.innerHTML = '';
        return;
      }
      maintPhotoData = await compressImageToBase64(file);
      prev.innerHTML = `<img src="${maintPhotoData}" alt="Preview" /><small>Foto siap disimpan</small>`;
      prev.classList.remove('hidden');
    });

    // Submit transaction dengan validasi stok & anti-dobel
    let isSubmittingTx = false;
    let lastTxSig = '';
    let lastTxTime = 0;

    document.getElementById('txForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isSubmittingTx) return;

      const nurseryId = document.getElementById('txNursery').value;
      const toNurseryId = document.getElementById('txToNursery').value;
      const date = document.getElementById('txDate').value;
      const species = document.getElementById('txSpecies').value.trim();
      const category = document.getElementById('txCategory').value;
      const source = document.getElementById('txSource').value;
      const bedId = document.getElementById('txBed').value.trim();
      const batchId = document.getElementById('txBatch').value.trim();
      const condition = document.getElementById('txCondition').value;
      const qty = Number(document.getElementById('txQty').value);
      const recorder = document.getElementById('txRecorder').value.trim();
      const notes = document.getElementById('txNotes').value.trim();
      const userId = state.currentUser?.username || '';

      if (!species || !date || !Number.isFinite(qty) || qty <= 0) {
        showToast('⚠️ Pastikan jenis bibit, tanggal, dan jumlah positif terisi.');
        return;
      }

      if (state.txType === 'transfer' && nurseryId === toNurseryId) {
        showToast('⚠️ Persemaian asal dan tujuan tidak boleh sama.');
        return;
      }

      if (await window.ASRI_DB.isMonthLocked(date.slice(0, 7), nurseryId)) {
        showToast(`🔒 Laporan bulan ${date.slice(0, 7)} sudah disubmit & dikunci oleh Koordinator.`);
        return;
      }

      // Validasi stok keluar / mati / transfer tidak melebihi stok tersedia
      if (state.txType === 'keluar' || state.txType === 'mati' || state.txType === 'transfer') {
        const available = await window.ASRI_DB.getAvailableStock(nurseryId, species, date.slice(0, 7));
        if (qty > available) {
          showToast(`❌ Stok ${species} hanya ${fmtNum(available)} batang, tidak cukup untuk ${fmtNum(qty)} batang.`);
          return;
        }
      }

      // Pencegahan transaksi ganda dalam 30 detik
      const sig = `${nurseryId}|${species.toLowerCase()}|${state.txType}|${qty}|${date}`;
      if (sig === lastTxSig && Date.now() - lastTxTime < 30000) {
        if (!confirm('Transaksi yang sama baru saja dicatat dalam 30 detik terakhir. Tetap simpan lagi?')) {
          return;
        }
      }

      const submitBtn = document.getElementById('btnSubmitTx');
      isSubmittingTx = true;
      submitBtn.disabled = true;

      try {
        localStorage.setItem('asri_recorder', recorder);
        const saveAsSynced = isOnline() && !window.ASRI_DB.getSyncUrl();

        if (state.txType === 'transfer') {
          await window.ASRI_DB.addTransfer(
            { date, fromNurseryId: nurseryId, toNurseryId, species, qty, recorder, userId, bedId, batchId, condition, photoData: txPhotoData, notes },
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
              source: state.txType === 'masuk' ? source : '',
              bedId,
              batchId,
              condition: state.txType === 'mati' ? 'mati' : condition,
              qty,
              recorder,
              userId,
              photoData: txPhotoData,
              notes
            },
            saveAsSynced
          );
        }

        lastTxSig = sig;
        lastTxTime = Date.now();

        document.getElementById('txQty').value = '';
        document.getElementById('txNotes').value = '';
        document.getElementById('txBatch').value = '';
        document.getElementById('txPhoto').value = '';
        txPhotoData = '';
        document.getElementById('txPhotoPreview').classList.add('hidden');
        document.getElementById('txPhotoPreview').innerHTML = '';

        await refreshSpeciesList();
        await renderRecentTransactions();
        await updateHeroNursery();
        await updateSpeciesStockHint();
        await updateNetworkUI();
        showToast(isOnline() ? '✅ Tersimpan & disinkronkan!' : '📴 Tersimpan di HP (akan sinkron saat online)');
      } finally {
        isSubmittingTx = false;
        submitBtn.disabled = false;
      }
    });

    // Submit Kegiatan Pemeliharaan
    document.getElementById('maintForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btnSubmitMaint');
      btn.disabled = true;
      try {
        const saveAsSynced = isOnline() && !window.ASRI_DB.getSyncUrl();
        await window.ASRI_DB.addMaintenance(
          {
            date: document.getElementById('maintDate').value,
            nurseryId: document.getElementById('maintNursery').value,
            activityType: document.getElementById('maintActivity').value,
            bedId: document.getElementById('maintBed').value.trim(),
            species: document.getElementById('maintSpecies').value.trim(),
            recorder: document.getElementById('maintRecorder').value.trim(),
            userId: state.currentUser?.username || '',
            photoData: maintPhotoData,
            notes: document.getElementById('maintNotes').value.trim()
          },
          saveAsSynced
        );
        document.getElementById('maintNotes').value = '';
        document.getElementById('maintPhoto').value = '';
        maintPhotoData = '';
        document.getElementById('maintPhotoPreview').classList.add('hidden');
        document.getElementById('maintPhotoPreview').innerHTML = '';
        await renderRecentMaintenance();
        await updateNetworkUI();
        showToast('🛠️ Kegiatan pemeliharaan berhasil dicatat!');
      } finally {
        btn.disabled = false;
      }
    });

    // Canvas Paraf Staf pada Timesheet
    const tsSignCanvas = document.getElementById('tsSignCanvas');
    let tsHasSignature = false;
    function clearTsSignature() {
      if (!tsSignCanvas) return;
      const ctx = tsSignCanvas.getContext('2d');
      ctx.clearRect(0, 0, tsSignCanvas.width, tsSignCanvas.height);
      tsHasSignature = false;
    }
    if (tsSignCanvas) {
      const ctx = tsSignCanvas.getContext('2d');
      let drawing = false;
      const getPos = (ev) => {
        const rect = tsSignCanvas.getBoundingClientRect();
        return {
          x: ((ev.clientX - rect.left) * tsSignCanvas.width) / rect.width,
          y: ((ev.clientY - rect.top) * tsSignCanvas.height) / rect.height
        };
      };
      tsSignCanvas.addEventListener('pointerdown', (ev) => {
        drawing = true;
        tsHasSignature = true;
        const p = getPos(ev);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#0f172a';
        tsSignCanvas.setPointerCapture?.(ev.pointerId);
      });
      tsSignCanvas.addEventListener('pointermove', (ev) => {
        if (!drawing) return;
        const p = getPos(ev);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      });
      tsSignCanvas.addEventListener('pointerup', () => { drawing = false; });
      tsSignCanvas.addEventListener('pointercancel', () => { drawing = false; });
    }
    document.getElementById('btnClearTsSign')?.addEventListener('click', clearTsSignature);

    // Submit Timesheet Harian Staf
    document.getElementById('timesheetForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btnSubmitTs');
      btn.disabled = true;
      try {
        const uid = state.currentUser?.username || 'staf';
        const staffNameVal = document.getElementById('tsStaffName').value.trim();
        if (staffNameVal) {
          localStorage.setItem('asri_ts_staff_name_' + uid, staffNameVal);
        }
        const signatureData = tsHasSignature && tsSignCanvas ? tsSignCanvas.toDataURL('image/png') : '';
        const saveAsSynced = isOnline() && !window.ASRI_DB.getSyncUrl();
        await window.ASRI_DB.saveTimesheetEntry(
          {
            date: document.getElementById('tsDate').value,
            nurseryId: document.getElementById('tsNursery').value,
            userId: uid,
            staffName: staffNameVal,
            position: document.getElementById('tsPosition').value.trim(),
            description: document.getElementById('tsDescription').value.trim(),
            signatureData
          },
          saveAsSynced
        );
        document.getElementById('tsDescription').value = '';
        clearTsSignature();
        await renderMyTimesheetMonth();
        let syncWarning = '';
        if (isOnline() && window.ASRI_DB.getSyncUrl()) {
          try {
            await window.ASRI_DB.syncTimesheetsPending();
          } catch (err) {
            syncWarning = err.message || 'Gagal kirim ke Google Sheets';
          }
        }
        await updateNetworkUI();
        if (syncWarning) {
          showToast('⚠️ Timesheet tersimpan di HP, tapi gagal sync: ' + syncWarning);
        } else {
          showToast('📅 Timesheet harian tersimpan & tersinkron!');
        }
      } finally {
        btn.disabled = false;
      }
    });

    // Export Excel & Cetak PDF
    document.getElementById('btnExportXlsx').addEventListener('click', async () => {
      await window.ASRI_XLSX.exportMonthlyExcel(state.reportMonth);
      showToast('📥 File Excel 5 sheet berhasil diunduh!');
    });

    document.getElementById('btnPrintPdf').addEventListener('click', async () => {
      const rType = document.getElementById('printReportType').value;
      const nFilter = isManagerRole(state.currentUser?.role) ? document.getElementById('reportNurseryFilter').value : state.currentUser?.nurseryId;
      await window.ASRI_REPORTS?.printStructuredReport(rType, state.reportMonth, nFilter);
    });

    document.getElementById('reportNurseryFilter').addEventListener('change', renderDashboard);
    document.getElementById('reportSpeciesFilter').addEventListener('input', renderDashboard);

    // Modal close
    document.getElementById('btnCloseModal').addEventListener('click', () => {
      document.getElementById('detailModal').classList.add('hidden');
    });
    document.getElementById('detailModal').addEventListener('click', (e) => {
      if (e.target.id === 'detailModal') document.getElementById('detailModal').classList.add('hidden');
    });

    // History filters & mode tabs
    document.querySelectorAll('#historyModeTabs .subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.histMode;
        document.querySelectorAll('#historyModeTabs .subtab').forEach((b) => b.classList.toggle('active', b.dataset.histMode === mode));
        document.getElementById('historyTxPanel').classList.toggle('hidden', mode !== 'tx');
        document.getElementById('historyAuditPanel').classList.toggle('hidden', mode !== 'audit');
        if (mode === 'audit') renderAuditLogs();
      });
    });
    ['filterHistoryNursery', 'filterHistoryType', 'filterHistoryStatus', 'filterHistoryDate'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', renderHistory);
    });
    ['filterHistorySearch', 'filterHistoryRecorder'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', renderHistory);
    });

    // Add bulk species dengan pemeriksaan duplikasi / kemiripan
    document.getElementById('btnAddSpecies').addEventListener('click', async () => {
      const raw = document.getElementById('bulkSpeciesInput').value;
      const lines = raw.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) return;
      const existing = (await window.ASRI_DB.listSpecies()).map((s) => s.name);
      const similarWarnings = [];
      lines.forEach((cand) => {
        const cLow = cand.toLowerCase();
        existing.forEach((ex) => {
          const eLow = ex.toLowerCase();
          if (cLow !== eLow && (eLow.includes(cLow) || cLow.includes(eLow) || (cLow.slice(0, 5) === eLow.slice(0, 5) && Math.abs(cLow.length - eLow.length) <= 2))) {
            similarWarnings.push(`"${cand}" mirip dengan "${ex}"`);
          }
        });
      });
      if (similarWarnings.length && !confirm(`Terdeteksi nama mirip:\n${similarWarnings.slice(0, 5).join('\n')}\n\nTetap tambahkan?`)) {
        return;
      }
      const added = await window.ASRI_DB.addSpecies(lines);
      if (isOnline()) await window.ASRI_DB.pushSpeciesToCloud(lines);
      document.getElementById('bulkSpeciesInput').value = '';
      await refreshSpeciesList();
      await renderSpeciesChips();
      showToast(`✅ ${added} jenis bibit baru ditambahkan.`);
    });

    // Master Bedeng
    document.getElementById('bedForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      await window.ASRI_DB.saveBed({
        nurseryId: document.getElementById('bedNursery').value,
        code: document.getElementById('bedCode').value,
        capacity: document.getElementById('bedCapacity').value,
        species: document.getElementById('bedSpecies').value
      });
      document.getElementById('bedCode').value = '';
      document.getElementById('bedCapacity').value = '';
      document.getElementById('bedSpecies').value = '';
      await refreshSourcesAndBeds();
      await renderBedsList();
      showToast('✅ Bedeng berhasil disimpan.');
    });

    // Master Sumber Bibit
    document.getElementById('btnAddSource').addEventListener('click', async () => {
      const inp = document.getElementById('newSourceInput');
      if (!inp.value.trim()) return;
      await window.ASRI_DB.addSource(inp.value.trim());
      inp.value = '';
      await refreshSourcesAndBeds();
      await renderSourcesChips();
      showToast('✅ Sumber bibit ditambahkan.');
    });

    // Tambah Pengguna Baru (SHA-256)
    document.getElementById('addUserForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = document.getElementById('newUserUsername').value.trim().toLowerCase();
      const name = document.getElementById('newUserName').value.trim();
      const role = document.getElementById('newUserRole').value;
      const nurseryId = document.getElementById('newUserNursery').value;
      const rawPass = document.getElementById('newUserPass').value;
      const users = getUsers();
      if (users.some((u) => u.username.toLowerCase() === username)) {
        showToast('⚠️ Username sudah terdaftar.');
        return;
      }
      const password = await hashPassword(rawPass);
      users.push({ username, password, name, role, nurseryId });
      saveUsers(users);
      document.getElementById('newUserUsername').value = '';
      document.getElementById('newUserName').value = '';
      document.getElementById('newUserPass').value = '';
      renderUsersList();
      applyRolePermissions(state.currentUser);
      showToast(`✅ Akun ${username} ditambahkan (password terenkripsi SHA-256).`);
    });

    // Traceable Stock Adjustment (Stock Aktual -> Auto Delta) form
    document.getElementById('baseNursery')?.addEventListener('change', refreshStockAdjustmentHint);
    document.getElementById('baseMonth')?.addEventListener('change', refreshStockAdjustmentHint);
    document.getElementById('baseSpecies')?.addEventListener('input', refreshStockAdjustmentHint);
    document.getElementById('baseQty')?.addEventListener('input', refreshStockAdjustmentHint);

    document.getElementById('baseStockForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const actualRaw = document.getElementById('baseQty').value;
      const reason = document.getElementById('baseReason').value.trim();
      if (actualRaw === '' || Number(actualRaw) < 0) {
        showToast('⚠️ Isi jumlah stok aktual lapangan (>= 0).');
        return;
      }
      try {
        const saveAsSynced = isOnline() && !window.ASRI_DB.getSyncUrl();
        await window.ASRI_DB.addStockAdjustment(
          {
            nurseryId: document.getElementById('baseNursery').value,
            species: document.getElementById('baseSpecies').value.trim(),
            date: document.getElementById('baseMonth').value,
            actualQty: Number(actualRaw),
            reason,
            recorder: state.currentUser?.name || 'Koordinator',
            userId: state.currentUser?.username || ''
          },
          saveAsSynced
        );
        document.getElementById('baseQty').value = '';
        document.getElementById('baseReason').value = '';
        await refreshSpeciesList();
        await refreshStockAdjustmentHint();
        await updateNetworkUI();
        showToast('✅ Penyesuaian stok aktual tercatat di ledger & Audit Log!');
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });

    // Master Data Bibit Modal & Search
    document.getElementById('btnNewSpeciesModal')?.addEventListener('click', () => openSpeciesModal(null));
    document.getElementById('btnCloseSpeciesModal')?.addEventListener('click', () => document.getElementById('speciesModal')?.classList.add('hidden'));
    document.getElementById('masterSpeciesSearch')?.addEventListener('input', renderSpeciesChips);
    document.getElementById('chkShowInactiveSpecies')?.addEventListener('change', renderSpeciesChips);
    document.getElementById('btnOpenStockAdjFromMaster')?.addEventListener('click', () => {
      document.getElementById('stockAdjustmentCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    document.getElementById('btnOpenStockAdjFromDash')?.addEventListener('click', async () => {
      await navigateByNavKey('settings');
      document.getElementById('stockAdjustmentCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });

    document.getElementById('speciesMetaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const oldName = document.getElementById('spEditOldName').value.trim();
      const newName = document.getElementById('spNameInput').value.trim();
      const category = document.getElementById('spGroupInput').value;
      const scientificName = document.getElementById('spSciInput').value.trim();
      const nurseryScope = document.getElementById('spScopeInput').value;
      try {
        if (oldName && oldName !== newName) {
          await window.ASRI_DB.renameSpecies(oldName, newName, state.currentUser);
        }
        await window.ASRI_DB.saveSpeciesMeta({ name: newName, category, scientificName, nurseryScope, active: true }, state.currentUser);
        document.getElementById('speciesModal')?.classList.add('hidden');
        await refreshSpeciesList();
        await renderSpeciesChips();
        showToast('✅ Master Data Bibit berhasil disimpan!');
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });

    // Edit Transaksi Modal (Koordinator)
    document.getElementById('btnCloseEditTxModal')?.addEventListener('click', () => document.getElementById('editTxModal')?.classList.add('hidden'));
    document.getElementById('editTxForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await window.ASRI_DB.updateTransaction(
          document.getElementById('editTxId').value,
          {
            date: document.getElementById('editTxDate').value,
            species: document.getElementById('editTxSpecies').value.trim(),
            qty: Number(document.getElementById('editTxQty').value),
            notes: document.getElementById('editTxNotes').value.trim(),
            editReason: document.getElementById('editTxReason').value.trim()
          },
          state.currentUser
        );
        document.getElementById('editTxModal')?.classList.add('hidden');
        await renderHistory();
        await renderAuditLogs();
        showToast('✅ Transaksi dikoreksi & dicatat ke Audit Log!');
      } catch (err) {
        showToast('❌ ' + err.message);
      }
    });

    // Koordinator Submit / Reopen Laporan Bulanan & Manager Month Filter
    document.getElementById('submitNurserySelect')?.addEventListener('change', renderCoordReportSubmitBar);
    document.getElementById('btnSubmitMonthlyReport')?.addEventListener('click', async () => {
      const nurseryId = document.getElementById('submitNurserySelect').value;
      const kendala = document.getElementById('coordKendalaInput').value.trim();
      const tindakLanjut = document.getElementById('coordTindakInput').value.trim();
      if (!confirm(`Finalisasi & Submit laporan ${getNurseryShort(nurseryId)} bulan ${state.reportMonth} ke Manager? Data bulan ini akan dikunci.`)) return;
      await window.ASRI_DB.submitMonthlyReport({ monthKey: state.reportMonth, nurseryId, user: state.currentUser, kendala, tindakLanjut });
      await renderCoordReportSubmitBar();
      showToast('📤 Laporan bulanan berhasil disubmit ke Manager!');
    });
    document.getElementById('btnReopenMonthlyReport')?.addEventListener('click', async () => {
      const nurseryId = document.getElementById('submitNurserySelect').value;
      const reason = prompt('Masukkan alasan otorisasi pembukaan kembali laporan (wajib untuk riwayat revisi):');
      if (!reason || !reason.trim()) return;
      await window.ASRI_DB.reopenMonthlyReport({ monthKey: state.reportMonth, nurseryId, user: state.currentUser, reason });
      await renderCoordReportSubmitBar();
      showToast('🔓 Laporan dibuka kembali ke status Draft.');
    });
    document.getElementById('mgrMonthInput')?.addEventListener('change', renderManagerDashboard);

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
