/* ═══════════════════════════════════════════════════════════════════════
   Trello Export – Dashboard JavaScript
   ═══════════════════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  // ── State ──────────────────────────────────────────────────────────
  let allCards = [];
  let webhookLogs = [];
  let autoRefreshTimer = null;

  // ── DOM refs ───────────────────────────────────────────────────────
  const navLinks = document.querySelectorAll('.sidebar-nav a');
  const sections = document.querySelectorAll('.page-section');
  const searchInput = document.getElementById('searchInput');
  const cardsTableBody = document.getElementById('cardsTableBody');
  const totalCardsEl = document.getElementById('totalCards');
  const todayCardsEl = document.getElementById('todayCards');
  const lastExportEl = document.getElementById('lastExport');
  const webhookStatusEl = document.getElementById('webhookStatus');
  const logListEl = document.getElementById('logList');
  const logCountEl = document.getElementById('logCount');
  const cardCountBadge = document.getElementById('cardCountBadge');
  const mobileToggle = document.getElementById('mobileToggle');
  const sidebar = document.querySelector('.sidebar');

  // ── Navigation ─────────────────────────────────────────────────────
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const target = link.dataset.page;
      navLinks.forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      sections.forEach(s => s.classList.toggle('active', s.id === target));
      if (sidebar.classList.contains('open')) sidebar.classList.remove('open');
    });
  });

  mobileToggle?.addEventListener('click', () => sidebar.classList.toggle('open'));

  // ── API ────────────────────────────────────────────────────────────
  async function fetchCards() {
    try {
      const res = await fetch('/api/cards');
      const data = await res.json();
      allCards = data.cards || [];
      renderCards(allCards);
      updateStats();
      populateYearFilter();
      renderReport();
    } catch (err) {
      showToast('Erreur de chargement des cartes', 'error');
    }
  }

  async function fetchLogs() {
    try {
      const res = await fetch('/api/logs');
      const data = await res.json();
      webhookLogs = data.logs || [];
      renderLogs();
    } catch (err) {
      console.error('Erreur chargement logs:', err);
    }
  }

  async function deleteCard(cardId) {
    try {
      const res = await fetch(`/api/cards/${cardId}`, { method: 'DELETE' });
      if (res.ok) {
        showToast('Carte supprimée', 'success');
        fetchCards();
        fetchLogs();
      }
    } catch (err) {
      showToast('Erreur lors de la suppression', 'error');
    }
  }

  async function deleteAllCards() {
    try {
      const res = await fetch('/api/cards', { method: 'DELETE' });
      if (res.ok) {
        showToast('Toutes les cartes ont été supprimées', 'success');
        fetchCards();
        fetchLogs();
      }
    } catch (err) {
      showToast('Erreur lors de la purge', 'error');
    }
  }

  async function downloadExport() {
    try {
      const res = await fetch('/api/cards');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data.cards, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'export_trello.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Export téléchargé', 'success');
    } catch (err) {
      showToast('Erreur lors du téléchargement', 'error');
    }
  }

  // ── Render Cards ───────────────────────────────────────────────────
  function renderCards(cards) {
    cardCountBadge.textContent = cards.length;

    if (cards.length === 0) {
      cardsTableBody.innerHTML = `
        <tr>
          <td colspan="5">
            <div class="empty-state">
              <div class="empty-icon">📭</div>
              <h4>Aucune carte exportée</h4>
              <p>Les cartes apparaîtront ici dès qu'elles seront déplacées vers la liste cible.</p>
            </div>
          </td>
        </tr>`;
      return;
    }

    cardsTableBody.innerHTML = cards
      .slice()
      .reverse()
      .map(card => {
        const date = new Date(card.exported_at);
        const dateStr = date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
        const timeStr = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        return `
          <tr>
            <td data-label="ID"><span class="card-id">${escapeHtml(card.id.substring(0, 10))}…</span></td>
            <td data-label="Nom"><span class="card-name">${escapeHtml(card.name)}</span></td>
            <td data-label="Description"><span class="card-desc" title="${escapeHtml(card.description)}">${escapeHtml(card.description || '—')}</span></td>
            <td data-label="Liste"><span class="card-list-badge">${escapeHtml(card.list)}</span></td>
            <td data-label="Exporté le"><span class="card-date">${dateStr} ${timeStr}</span></td>
            <td data-label="Actions">
              <button class="btn btn-sm btn-secondary" onclick="window.app.showCardDetail('${card.id}')" title="Voir">👁️</button>
              <button class="btn btn-sm btn-danger" onclick="window.app.confirmDeleteCard('${card.id}')" title="Supprimer">🗑️</button>
            </td>
          </tr>`;
      })
      .join('');
  }

  // ── Render Logs ────────────────────────────────────────────────────
  function renderLogs() {
    logCountEl.textContent = webhookLogs.length;

    if (webhookLogs.length === 0) {
      logListEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📋</div>
          <h4>Aucun événement</h4>
          <p>Les événements webhook apparaîtront ici.</p>
        </div>`;
      return;
    }

    logListEl.innerHTML = webhookLogs
      .slice()
      .reverse()
      .map(log => {
        const time = new Date(log.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `
          <div class="log-entry">
            <span class="log-time">${time}</span>
            <span class="log-badge ${log.type}">${log.type}</span>
            <span class="log-message">${escapeHtml(log.message)}</span>
          </div>`;
      })
      .join('');
  }

  // ── Stats ──────────────────────────────────────────────────────────
  function updateStats() {
    totalCardsEl.textContent = allCards.length;

    const today = new Date().toDateString();
    const todayCount = allCards.filter(c => new Date(c.exported_at).toDateString() === today).length;
    todayCardsEl.textContent = todayCount;

    if (allCards.length > 0) {
      const last = allCards[allCards.length - 1];
      const d = new Date(last.exported_at);
      lastExportEl.textContent = d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })
        + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    } else {
      lastExportEl.textContent = '—';
    }
  }

  // ── Search ─────────────────────────────────────────────────────────
  searchInput?.addEventListener('input', () => {
    const q = searchInput.value.toLowerCase().trim();
    if (!q) {
      renderCards(allCards);
      return;
    }
    const filtered = allCards.filter(c =>
      c.name.toLowerCase().includes(q)
      || c.description.toLowerCase().includes(q)
      || c.id.toLowerCase().includes(q)
    );
    renderCards(filtered);
  });

  // ── Card Detail Modal ──────────────────────────────────────────────
  function showCardDetail(cardId) {
    const card = allCards.find(c => c.id === cardId);
    if (!card) return;

    const date = new Date(card.exported_at);
    document.getElementById('modalCardName').textContent = card.name;
    document.getElementById('modalCardId').textContent = card.id;
    document.getElementById('modalCardDesc').textContent = card.description || 'Aucune description';
    document.getElementById('modalCardList').textContent = card.list;
    document.getElementById('modalCardDate').textContent = date.toLocaleString('fr-FR');
    document.getElementById('cardDetailModal').classList.add('show');
  }

  function closeModal() {
    document.getElementById('cardDetailModal').classList.remove('show');
  }

  function confirmDeleteCard(cardId) {
    if (confirm('Êtes-vous sûr de vouloir supprimer cette carte ?')) {
      deleteCard(cardId);
    }
  }

  function confirmDeleteAll() {
    if (confirm('⚠️ Supprimer TOUTES les cartes exportées ? Cette action est irréversible.')) {
      deleteAllCards();
    }
  }

  // ── Toast ──────────────────────────────────────────────────────────
  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <span class="toast-icon">${icons[type]}</span>
      <span class="toast-message">${escapeHtml(message)}</span>
      <button class="toast-close" onclick="this.parentElement.remove()">✕</button>`;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
  }

  // ── Auto-Refresh ───────────────────────────────────────────────────
  function startAutoRefresh() {
    autoRefreshTimer = setInterval(() => {
      fetchCards();
      fetchLogs();
    }, 15000); // refresh every 15s
  }

  // ── Utils ──────────────────────────────────────────────────────────
  function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  // ══════════════════════════════════════════════════════════════════════
  // REPORTS
  // ══════════════════════════════════════════════════════════════════════

  let reportView = 'week'; // 'week' | 'month'

  // ── ISO week helpers ───────────────────────────────────────────────
  function getISOWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  }

  function getWeekDateRange(year, week) {
    const jan4 = new Date(year, 0, 4);
    const dayOfWeek = jan4.getDay() || 7;
    const monday = new Date(jan4);
    monday.setDate(jan4.getDate() - dayOfWeek + 1 + (week - 1) * 7);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const fmt = (d) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
    return `${fmt(monday)} → ${fmt(sunday)}`;
  }

  function getMonthName(monthIndex) {
    return new Date(2000, monthIndex).toLocaleDateString('fr-FR', { month: 'long' });
  }

  // ── Group cards ────────────────────────────────────────────────────
  function groupCards(cards, mode) {
    const groups = {};

    cards.forEach(card => {
      const d = new Date(card.exported_at);
      const year = d.getFullYear();
      let key, label, subtitle, sortKey;

      if (mode === 'week') {
        const w = getISOWeek(d);
        key = `${year}-W${String(w).padStart(2, '0')}`;
        label = `Semaine ${w}`;
        subtitle = getWeekDateRange(year, w);
        sortKey = key;
      } else {
        const m = d.getMonth();
        key = `${year}-M${String(m).padStart(2, '0')}`;
        label = getMonthName(m).charAt(0).toUpperCase() + getMonthName(m).slice(1);
        subtitle = `${year}`;
        sortKey = key;
      }

      if (!groups[key]) {
        groups[key] = { key, year, label, subtitle, sortKey, cards: [] };
      }
      groups[key].cards.push(card);
    });

    return Object.values(groups).sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  }

  // ── Populate year filter ───────────────────────────────────────────
  function populateYearFilter() {
    const select = document.getElementById('reportYearFilter');
    const years = [...new Set(allCards.map(c => new Date(c.exported_at).getFullYear()))].sort((a, b) => b - a);
    const current = select.value;
    select.innerHTML = '<option value="all">Toutes</option>';
    years.forEach(y => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      select.appendChild(opt);
    });
    if (current && [...select.options].some(o => o.value === current)) {
      select.value = current;
    }
  }

  // ── Render Report ──────────────────────────────────────────────────
  function renderReport() {
    const container = document.getElementById('reportContent');
    const yearFilter = document.getElementById('reportYearFilter').value;
    const searchQuery = (document.getElementById('reportSearch')?.value || '').toLowerCase().trim();

    let filtered = [...allCards];

    // Year filter
    if (yearFilter !== 'all') {
      filtered = filtered.filter(c => new Date(c.exported_at).getFullYear() === parseInt(yearFilter));
    }

    // Search filter
    if (searchQuery) {
      filtered = filtered.filter(c =>
        c.name.toLowerCase().includes(searchQuery)
        || (c.description || '').toLowerCase().includes(searchQuery)
      );
    }

    // Update summary
    const groups = groupCards(filtered, reportView);
    document.getElementById('reportTotalCards').textContent = filtered.length;
    document.getElementById('reportTotalWeeks').textContent = groups.length;
    document.getElementById('reportPeriodLabel').textContent = reportView === 'week' ? 'semaines' : 'mois';
    document.getElementById('reportAvgLabel').textContent = reportView === 'week' ? 'semaine' : 'mois';
    document.getElementById('reportAvgCards').textContent = groups.length > 0
      ? (filtered.length / groups.length).toFixed(1)
      : '0';

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">📈</div>
          <h4>Aucune donnée pour ce rapport</h4>
          <p>Modifiez les filtres ou attendez que des cartes soient exportées.</p>
        </div>`;
      return;
    }

    const maxCount = Math.max(...groups.map(g => g.cards.length));
    let currentYear = null;
    let html = '';

    groups.forEach(group => {
      // Year separator
      if (group.year !== currentYear) {
        currentYear = group.year;
        const yearCards = filtered.filter(c => new Date(c.exported_at).getFullYear() === currentYear);
        html += `
          <div class="report-year-separator">
            <span class="year-label">📆 ${currentYear}</span>
            <span class="year-line"></span>
            <span class="year-stats">${yearCards.length} carte${yearCards.length > 1 ? 's' : ''}</span>
          </div>`;
      }

      const barWidth = maxCount > 0 ? Math.round((group.cards.length / maxCount) * 100) : 0;

      html += `
        <div class="report-group" data-group="${group.key}">
          <div class="report-group-header" onclick="window.app.toggleGroup('${group.key}')">
            <div class="group-title">
              <span class="group-icon">▼</span>
              <div>
                <h4>${escapeHtml(group.label)} <span class="group-subtitle">${escapeHtml(group.subtitle)}</span></h4>
              </div>
            </div>
            <div class="group-meta">
              <div class="group-bar-container">
                <div class="group-bar" style="width: ${barWidth}%"></div>
              </div>
              <span class="group-count">${group.cards.length} carte${group.cards.length > 1 ? 's' : ''}</span>
            </div>
          </div>
          <div class="report-group-body">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Nom de la carte</th>
                  <th>Description</th>
                  <th>Date d'export</th>
                </tr>
              </thead>
              <tbody>
                ${group.cards.map((card, idx) => {
                  const d = new Date(card.exported_at);
                  const dateStr = d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
                  const timeStr = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
                  return `
                    <tr>
                      <td data-label="#"><span class="card-number">${idx + 1}</span></td>
                      <td data-label="Nom"><span class="card-name">${escapeHtml(card.name)}</span></td>
                      <td data-label="Description"><span class="card-desc" title="${escapeHtml(card.description)}">${escapeHtml(card.description || '—')}</span></td>
                      <td data-label="Date"><span class="card-date">${dateStr} ${timeStr}</span></td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>`;
    });

    container.innerHTML = html;
  }

  function setReportView(view) {
    reportView = view;
    document.getElementById('btnViewWeek').classList.toggle('active', view === 'week');
    document.getElementById('btnViewMonth').classList.toggle('active', view === 'month');
    renderReport();
  }

  function toggleGroup(key) {
    const el = document.querySelector(`.report-group[data-group="${key}"]`);
    if (el) el.classList.toggle('collapsed');
  }

  function toggleExportMenu() {
    document.getElementById('exportMenu').classList.toggle('show');
  }

  // Close export menu on outside click
  document.addEventListener('click', (e) => {
    const menu = document.getElementById('exportMenu');
    const btn = document.getElementById('reportExportBtn');
    if (menu && !menu.contains(e.target) && e.target !== btn) {
      menu.classList.remove('show');
    }
  });

  // ── Export functions ───────────────────────────────────────────────
  function exportReport(format) {
    document.getElementById('exportMenu').classList.remove('show');

    const yearFilter = document.getElementById('reportYearFilter').value;
    const searchQuery = (document.getElementById('reportSearch')?.value || '').toLowerCase().trim();

    let filtered = [...allCards];
    if (yearFilter !== 'all') {
      filtered = filtered.filter(c => new Date(c.exported_at).getFullYear() === parseInt(yearFilter));
    }
    if (searchQuery) {
      filtered = filtered.filter(c =>
        c.name.toLowerCase().includes(searchQuery)
        || (c.description || '').toLowerCase().includes(searchQuery)
      );
    }

    const groups = groupCards(filtered, reportView);

    if (format === 'print') {
      // Expand all groups before printing
      document.querySelectorAll('.report-group.collapsed').forEach(g => g.classList.remove('collapsed'));
      window.print();
      return;
    }

    if (format === 'json') {
      const report = {
        generated_at: new Date().toISOString(),
        view: reportView,
        total_cards: filtered.length,
        groups: groups.map(g => ({
          period: g.label,
          range: g.subtitle,
          year: g.year,
          count: g.cards.length,
          cards: g.cards.map(c => ({
            id: c.id,
            name: c.name,
            description: c.description,
            exported_at: c.exported_at
          }))
        }))
      };
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
      downloadBlob(blob, `rapport_trello_${reportView}_${new Date().toISOString().slice(0, 10)}.json`);
      showToast('Rapport JSON téléchargé', 'success');
      return;
    }

    if (format === 'csv') {
      const BOM = '\uFEFF';
      const period = reportView === 'week' ? 'Semaine' : 'Mois';
      let csv = BOM + `"${period}","Période","Nom","Description","Date d'export"\n`;
      groups.forEach(g => {
        g.cards.forEach(card => {
          const d = new Date(card.exported_at).toLocaleString('fr-FR');
          csv += `"${g.label}","${g.subtitle}","${csvEscape(card.name)}","${csvEscape(card.description || '')}","${d}"\n`;
        });
      });
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      downloadBlob(blob, `rapport_trello_${reportView}_${new Date().toISOString().slice(0, 10)}.csv`);
      showToast('Rapport CSV téléchargé', 'success');
      return;
    }
  }

  function csvEscape(str) {
    return (str || '').replace(/"/g, '""');
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ══════════════════════════════════════════════════════════════════════
  // IMPORT
  // ══════════════════════════════════════════════════════════════════════

  let importFile = null;
  let importPreviewData = null;
  let importPreviewCards = [];

  // ── Drag & Drop + File Input ───────────────────────────────────────
  const dropzone = document.getElementById('importDropzone');
  const fileInput = document.getElementById('importFileInput');

  if (dropzone) {
    dropzone.addEventListener('click', (e) => {
      if (e.target.tagName !== 'BUTTON') fileInput.click();
    });

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const files = e.dataTransfer.files;
      if (files.length > 0 && files[0].name.endsWith('.json')) {
        handleImportFile(files[0]);
      } else {
        showToast('Veuillez déposer un fichier .json', 'error');
      }
    });
  }

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      if (fileInput.files.length > 0) {
        handleImportFile(fileInput.files[0]);
      }
    });
  }

  // ── Handle File Selection ──────────────────────────────────────────
  function handleImportFile(file) {
    importFile = file;

    // Show file info
    document.getElementById('importDropzone').style.display = 'none';
    const info = document.getElementById('importFileInfo');
    info.style.display = 'flex';
    document.getElementById('importFileName').textContent = file.name;
    document.getElementById('importFileSize').textContent = formatFileSize(file.size);

    // Request preview
    loadImportPreview(file);
  }

  function clearImport() {
    importFile = null;
    importPreviewData = null;
    importPreviewCards = [];

    document.getElementById('importDropzone').style.display = '';
    document.getElementById('importFileInfo').style.display = 'none';
    document.getElementById('importPreviewPanel').style.display = 'none';
    document.getElementById('importResultPanel').style.display = 'none';
    document.getElementById('importArchivedOnly').checked = false;
    fileInput.value = '';
  }

  // ── Preview ────────────────────────────────────────────────────────
  async function loadImportPreview(file) {
    const previewPanel = document.getElementById('importPreviewPanel');
    const tbody = document.getElementById('importPreviewBody');

    previewPanel.style.display = '';
    tbody.innerHTML = `<tr><td colspan="6"><div class="import-loading"><div class="spinner"></div>Analyse du fichier…</div></td></tr>`;

    try {
      const formData = new FormData();
      formData.append('file', file);

      const archivedOnly = document.getElementById('importArchivedOnly').checked;
      formData.append('archived_only', archivedOnly ? 'true' : 'false');

      const res = await fetch('/api/import/preview', { method: 'POST', body: formData });
      const data = await res.json();

      if (!res.ok) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">⚠️</div><h4>${escapeHtml(data.error)}</h4></div></td></tr>`;
        document.getElementById('importConfirmBtn').disabled = true;
        return;
      }

      importPreviewData = data;
      importPreviewCards = data.cards || [];

      // Update stats
      document.getElementById('impStatBoard').textContent = data.board || '—';
      document.getElementById('impStatActions').textContent = data.total_actions;
      document.getElementById('impStatMatched').textContent = data.matched_actions;
      document.getElementById('impStatUnique').textContent = data.unique_cards;
      document.getElementById('impStatNew').textContent = data.new_cards;
      document.getElementById('impStatExisting').textContent = data.existing_cards;
      document.getElementById('impStatArchived').textContent = data.archived_cards || 0;
      document.getElementById('importPreviewCount').textContent = data.unique_cards;
      document.getElementById('importArchivedCount').textContent = data.archived_cards || 0;

      // Populate list filter
      const listFilter = document.getElementById('importListFilter');
      listFilter.innerHTML = '<option value="all">Toutes les listes</option>';
      (data.lists || []).forEach(l => {
        const opt = document.createElement('option');
        opt.value = l;
        opt.textContent = l;
        listFilter.appendChild(opt);
      });

      renderImportPreview(importPreviewCards);
      document.getElementById('importConfirmBtn').disabled = false;

    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">❌</div><h4>Erreur lors de l'analyse</h4><p>${escapeHtml(err.message)}</p></div></td></tr>`;
    }
  }

  function filterImportPreview() {
    const listVal = document.getElementById('importListFilter').value;
    let cards = importPreviewCards;
    if (listVal !== 'all') {
      cards = cards.filter(c => c.list === listVal);
    }
    renderImportPreview(cards);
    document.getElementById('importPreviewCount').textContent = cards.length;
  }

  function toggleArchivedOnly() {
    // Re-fetch preview with the new filter
    if (importFile) {
      loadImportPreview(importFile);
    }
  }

  function renderImportPreview(cards) {
    const tbody = document.getElementById('importPreviewBody');

    if (cards.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">📭</div><h4>Aucune carte à importer</h4></div></td></tr>`;
      return;
    }

    tbody.innerHTML = cards.map(card => {
      const d = card.exported_at ? new Date(card.exported_at) : null;
      const dateStr = d ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
      const statusClass = card.is_new ? 'new' : 'existing';
      const statusLabel = card.is_new ? '🆕 Nouvelle' : '🔄 Existante';
      const archivedLabel = card.is_archived ? '📦 Oui' : '—';
      const archivedClass = card.is_archived ? 'archived' : '';

      return `
        <tr class="${archivedClass}">
          <td data-label="Statut"><span class="import-status-badge ${statusClass}">${statusLabel}</span></td>
          <td data-label="Nom"><span class="card-name">${escapeHtml(card.name)}</span></td>
          <td data-label="Description"><span class="card-desc" title="${escapeHtml(card.description)}">${escapeHtml(card.description || '—')}</span></td>
          <td data-label="Liste"><span class="card-list-badge">${escapeHtml(card.list || '—')}</span></td>
          <td data-label="Archivée"><span class="import-archived-badge ${archivedClass}">${archivedLabel}</span></td>
          <td data-label="Date"><span class="card-date">${dateStr}</span></td>
        </tr>`;
    }).join('');
  }

  // ── Confirm Import ─────────────────────────────────────────────────
  async function confirmImport() {
    if (!importFile) return;
    if (!confirm(`Importer ${importPreviewData?.unique_cards || '?'} cartes depuis « ${importPreviewData?.board || '?'} » ?`)) return;

    const btn = document.getElementById('importConfirmBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Import en cours…';

    try {
      const formData = new FormData();
      formData.append('file', importFile);

      const archivedOnly = document.getElementById('importArchivedOnly').checked;
      formData.append('archived_only', archivedOnly ? 'true' : 'false');

      const res = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await res.json();

      if (!res.ok) {
        showToast(data.error || 'Erreur lors de l\'import', 'error');
        btn.disabled = false;
        btn.textContent = '✅ Importer les cartes';
        return;
      }

      // Show result
      document.getElementById('importPreviewPanel').style.display = 'none';
      const resultPanel = document.getElementById('importResultPanel');
      resultPanel.style.display = '';

      document.getElementById('importResultContent').innerHTML = `
        <div class="result-icon">🎉</div>
        <h4>Import réussi !</h4>
        <p>Board : <strong>${escapeHtml(data.board)}</strong></p>
        <div class="result-details">
          <div class="result-detail">
            <strong>${data.unique_cards}</strong>
            <span>Cartes traitées</span>
          </div>
          <div class="result-detail">
            <strong style="color: var(--success)">${data.new}</strong>
            <span>Nouvelles</span>
          </div>
          <div class="result-detail">
            <strong style="color: var(--warning)">${data.updated}</strong>
            <span>Mises à jour</span>
          </div>
        </div>
        <div class="result-actions">
          <button class="btn btn-secondary" onclick="window.app.clearImport()">📥 Nouvel import</button>
          <button class="btn btn-primary" onclick="window.app.goToCards()">🗂️ Voir les cartes</button>
        </div>`;

      showToast(`${data.unique_cards} cartes importées avec succès`, 'success');
      fetchCards();
      fetchLogs();

    } catch (err) {
      showToast('Erreur réseau : ' + err.message, 'error');
      btn.disabled = false;
      btn.textContent = '✅ Importer les cartes';
    }
  }

  function goToCards() {
    document.querySelector('[data-page="cardsSection"]').click();
  }

  // ── Utils ──────────────────────────────────────────────────────────
  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' o';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
    return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
  }

  // ── Public API ─────────────────────────────────────────────────────
  window.app = {
    showCardDetail,
    closeModal,
    confirmDeleteCard,
    confirmDeleteAll,
    downloadExport,
    setReportView,
    renderReport,
    toggleGroup,
    toggleExportMenu,
    exportReport,
    clearImport,
    filterImportPreview,
    toggleArchivedOnly,
    confirmImport,
    goToCards,
    refreshData: () => {
      fetchCards();
      fetchLogs();
      showToast('Données actualisées', 'info');
    },
    clearLogs: async () => {
      try {
        await fetch('/api/logs', { method: 'DELETE' });
        fetchLogs();
        showToast('Historique vidé', 'success');
      } catch { showToast('Erreur', 'error'); }
    }
  };

  // ── Init ───────────────────────────────────────────────────────────
  fetchCards();
  fetchLogs();
  startAutoRefresh();
});
