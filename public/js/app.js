const API = '';
let monitors = [];
let adminToken = null;
localStorage.removeItem('uw_admin');
let isAdmin = false;
let autoRefreshTimer = null;

// ── Init ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadAll();
  setupNav();
  startAutoRefresh();
});

function adminOptions() {
  return adminToken ? { headers: { 'x-admin-token': adminToken } } : {};
}

function startAutoRefresh() {
  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshTimer = setInterval(loadAll, 60000);
}

// ── Navigation ────────────────────────────────────
function setupNav() {
  document.querySelectorAll('.nav-item[data-page]').forEach(el => {
    el.addEventListener('click', e => {
      e.preventDefault();
      switchPage(el.dataset.page);
      document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
      el.classList.add('active');
    });
  });
}

function switchPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-' + page)?.classList.add('active');
  if (page === 'incidents') loadIncidents();
}

// ── Load All ──────────────────────────────────────
async function loadAll() {
  await Promise.all([loadStats(), loadMonitors()]);
}

async function loadStats() {
  try {
    const res = await fetch(`${API}/api/stats`, adminOptions());
    const data = await res.json();
    document.getElementById('st-total').textContent = data.total;
    document.getElementById('st-up').textContent = data.up;
    document.getElementById('st-down').textContent = data.down;
    document.getElementById('st-uptime').textContent = data.avg_uptime + '%';
    document.getElementById('st-resp').textContent = data.avg_response ? data.avg_response + 'ms' : '—';

    const title = data.all_operational
      ? '✓ Tüm sistemler çalışıyor'
      : `⚠ ${data.down} site çevrimdışı`;
    document.getElementById('overallStatus').textContent = title;
    document.getElementById('lastUpdate').textContent = 'güncellendi: ' + new Date().toLocaleTimeString('tr-TR');
  } catch(e) { console.error('Stats yüklenemedi', e); }
}

async function loadMonitors() {
  try {
    const res = await fetch(`${API}/api/monitors`, adminOptions());
    const data = await res.json();
    monitors = data.monitors || [];
    renderMonitorList('dashMonitorList', monitors, true);
    renderMonitorList('fullMonitorList', monitors, false);
  } catch(e) {
    console.error('Monitörler yüklenemedi', e);
  }
}

// ── Render Monitors ───────────────────────────────
function renderMonitorList(containerId, list, compact) {
  const el = document.getElementById(containerId);
  if (!list.length) {
    el.innerHTML = `<div class="empty-state">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      <p>Henüz monitör eklenmemiş.</p>
    </div>`;
    return;
  }

  el.innerHTML = list.map(m => monitorCard(m, compact)).join('');
}

function monitorCard(m, compact) {
  const statusCls = m.is_paused ? 'paused' : (m.status || 'pending');
  const badgeLabel = m.is_paused ? 'Duraklatıldı' : {
    up: 'Çevrimiçi', down: 'Çevrimdışı', pending: 'Kontrol ediliyor'
  }[m.status] || m.status;

  const lastChange = m.last_status_change_at
    ? 'bu durumda ' + timeAgo(m.last_status_change_at)
    : '';

  const uptime = m.uptime_percentage != null ? Number(m.uptime_percentage).toFixed(2) + '%' : '—';
  const ping = m.avg_response_time ? m.avg_response_time + 'ms' : '—';

  const bars = compact ? '' : `<div class="uptime-bars" title="Son kontroller">
    ${Array(60).fill(0).map((_, i) => `<div class="ubar empty" style="height:${30+Math.random()*70}%"></div>`).join('')}
  </div>`;

  const adminBtns = isAdmin ? `<div class="mc-actions">
    <button onclick="event.stopPropagation(); manualCheck('${m.id}')">Şimdi Kontrol Et</button>
    <button onclick="event.stopPropagation(); editMonitor('${m.id}')">Düzenle</button>
    <button onclick="event.stopPropagation(); togglePause('${m.id}', ${m.is_paused})">${m.is_paused ? 'Devam Et' : 'Duraklat'}</button>
    <button class="danger" onclick="event.stopPropagation(); deleteMonitor('${m.id}')">Sil</button>
  </div>` : '';

  return `<div class="monitor-card ${m.status === 'down' ? 'is-down' : ''} ${m.is_paused ? 'is-paused' : ''}" onclick="openDetail('${m.id}')">
    <div class="mc-row">
      <div class="status-dot ${statusCls}"></div>
      <div class="mc-info">
        <div class="mc-name">${escHtml(m.name)}</div>
        <div class="mc-url">${escHtml(m.url || '')}</div>
      </div>
      <div class="mc-badge ${statusCls}">${badgeLabel}</div>
      <div class="mc-uptime">${uptime}<span>30g uptime</span></div>
      <div class="mc-ping">${ping}<span>ort. yanıt</span></div>
    </div>
    ${bars}
    ${adminBtns}
  </div>`;
}

// ── Monitor Detail ────────────────────────────────
async function openDetail(id) {
  try {
    const res = await fetch(`${API}/api/monitors?id=${id}`, adminOptions());
    const data = await res.json();
    const m = data.monitor;
    // Basit bir alert yerine bir sonraki geliştirmede modal açılabilir
    alert(`${m.name}\n${m.url || ''}\nDurum: ${m.status}\nUptime 7g: ${data.uptime_7d}%\nUptime 30g: ${data.uptime_30d}%\nOrtalama yanıt: ${m.avg_response_time}ms`);
  } catch(e) {}
}

// ── Incidents ─────────────────────────────────────
async function loadIncidents() {
  try {
    const res = await fetch(`${API}/api/monitors`, adminOptions());
    const { monitors: mons } = await res.json();

    // Tüm monitörlerin incidentlerini çek
    const allIncidents = [];
    for (const m of mons.slice(0, 20)) {
      const r = await fetch(`${API}/api/monitors?id=${m.id}`, adminOptions());
      const d = await r.json();
      (d.incidents || []).forEach(inc => {
        allIncidents.push({ ...inc, monitor_name: m.name, monitor_url: m.url });
      });
    }
    allIncidents.sort((a, b) => new Date(b.started_at) - new Date(a.started_at));

    const el = document.getElementById('incidentList');
    if (!allIncidents.length) {
      el.innerHTML = `<div class="empty-state"><p>Hiç incident kaydı yok — harika!</p></div>`;
      return;
    }

    el.innerHTML = allIncidents.map(inc => `
      <div class="incident-card">
        <div class="incident-header">
          <div class="incident-site">${escHtml(inc.monitor_name)}</div>
          <span class="incident-badge ${inc.is_resolved ? 'resolved' : 'active'}">${inc.is_resolved ? 'Çözüldü' : 'Devam ediyor'}</span>
        </div>
        <div class="incident-meta">
          Başladı: ${new Date(inc.started_at).toLocaleString('tr-TR')}
          ${inc.resolved_at ? ` · Çözüldü: ${new Date(inc.resolved_at).toLocaleString('tr-TR')}` : ''}
          ${inc.duration_minutes ? ` · Süre: ${inc.duration_minutes} dk` : ''}
        </div>
      </div>
    `).join('');
  } catch(e) { console.error(e); }
}

// ── Admin Actions ─────────────────────────────────
async function manualCheck(id) {
  await fetch(`${API}/api/monitors?id=${id}&action=check`, {
    method: 'PATCH',
    headers: { 'x-admin-token': adminToken }
  });
  await loadAll();
}

async function togglePause(id, isPaused) {
  await fetch(`${API}/api/monitors?id=${id}&action=${isPaused ? 'resume' : 'pause'}`, {
    method: 'PATCH',
    headers: { 'x-admin-token': adminToken }
  });
  await loadAll();
}

async function deleteMonitor(id) {
  const name = monitors.find(monitor => monitor.id === id)?.name || '';
  if (!confirm(`"${name}" monitörünü silmek istiyor musunuz?`)) return;
  await fetch(`${API}/api/monitors?id=${id}`, {
    method: 'DELETE',
    headers: { 'x-admin-token': adminToken }
  });
  await loadAll();
}

function editMonitor(id) {
  const m = monitors.find(x => x.id === id);
  if (!m) return;
  document.getElementById('editId').value = m.id;
  document.getElementById('f-name').value = m.name;
  document.getElementById('f-keyword').value = m.keyword || '';
  document.getElementById('f-timeout').value = m.timeout_seconds;
  document.getElementById('f-public').checked = m.is_public;
  document.getElementById('formError').style.display = 'none';
  document.getElementById('f-url').value = m.url;
  document.getElementById('f-type').value = m.type || 'http';
  document.getElementById('f-interval').value = m.interval_minutes || 5;
  document.getElementById('f-email').value = m.notify_email || '';
  document.getElementById('f-webhook').value = m.notify_webhook || '';
  document.getElementById('modalTitle').textContent = 'Monitörü Düzenle';
  toggleKeyword();
  openModal('addModal');
}

// ── Add/Edit Monitor ──────────────────────────────
function openAddMonitor() {
  document.getElementById('editId').value = '';
  document.getElementById('f-name').value = '';
  document.getElementById('f-timeout').value = 30;
  document.getElementById('f-public').checked = false;
  document.getElementById('f-url').value = '';
  document.getElementById('f-type').value = 'http';
  document.getElementById('f-interval').value = '5';
  document.getElementById('f-keyword').value = '';
  document.getElementById('f-email').value = '';
  document.getElementById('f-webhook').value = '';
  document.getElementById('modalTitle').textContent = 'Monitör Ekle';
  document.getElementById('formError').style.display = 'none';
  toggleKeyword();
  openModal('addModal');
}

function toggleKeyword() {
  const t = document.getElementById('f-type').value;
  document.getElementById('keywordRow').style.display = t === 'keyword' ? 'flex' : 'none';
}

async function saveMonitor() {
  const editId = document.getElementById('editId').value;
  const body = {
    name: document.getElementById('f-name').value.trim(),
    url: document.getElementById('f-url').value.trim(),
    type: document.getElementById('f-type').value,
    keyword: document.getElementById('f-keyword').value.trim() || null,
    timeout_seconds: Number(document.getElementById('f-timeout').value),
    is_public: document.getElementById('f-public').checked,
    interval_minutes: parseInt(document.getElementById('f-interval').value),
    notify_email: document.getElementById('f-email').value.trim() || null,
    notify_webhook: document.getElementById('f-webhook').value.trim() || null
  };

  if (!body.name || !body.url) {
    showFormError('Ad ve URL zorunludur.');
    return;
  }

  const method = editId ? 'PUT' : 'POST';
  const url = editId ? `${API}/api/monitors?id=${editId}` : `${API}/api/monitors`;

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
    body: JSON.stringify(body)
  });

  const data = await res.json();
  if (!res.ok) { showFormError(data.error || 'Bir hata oluştu.'); return; }

  closeModal('addModal');
  await loadAll();
}

function showFormError(msg) {
  const el = document.getElementById('formError');
  el.textContent = msg;
  el.style.display = 'block';
}

// ── Login ─────────────────────────────────────────
function toggleLogin() {
  if (isAdmin) {
    if (confirm('Admin oturumunu kapatmak istiyor musunuz?')) logout();
    return;
  }
  openModal('loginModal');
}

async function doLogin() {
  const pass = document.getElementById('adminPass').value;
  const res = await fetch(`${API}/api/monitors`, {
    headers: { 'x-admin-token': pass }
  });
  if (pass && res.ok) {
    adminToken = pass;
    isAdmin = true;
    document.getElementById('loginLabel').textContent = 'Admin ✓';
    document.getElementById('adminSection').style.display = 'block';
    document.getElementById('loginError').style.display = 'none';
    document.getElementById('adminPass').value = '';
    closeModal('loginModal');
    await loadAll();
  } else {
    document.getElementById('loginError').style.display = 'block';
  }
}

function logout() {
  adminToken = null;
  isAdmin = false;
  document.getElementById('loginLabel').textContent = 'Admin Girişi';
  document.getElementById('adminSection').style.display = 'none';
  loadAll();
}

// ── Modal helpers ─────────────────────────────────
function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id || 'addModal').classList.remove('open'); }
function closeLoginModal() { closeModal('loginModal'); }

document.querySelectorAll('.modal-overlay').forEach(el => {
  el.addEventListener('click', e => { if (e.target === el) el.classList.remove('open'); });
});

// ── Helpers ───────────────────────────────────────
function escHtml(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function timeAgo(isoStr) {
  const diff = Math.floor((Date.now() - new Date(isoStr)) / 1000);
  if (diff < 60) return diff + 's önce';
  if (diff < 3600) return Math.floor(diff/60) + 'dk önce';
  if (diff < 86400) return Math.floor(diff/3600) + 'sa önce';
  return Math.floor(diff/86400) + 'g önce';
}
