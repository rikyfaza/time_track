const THEME_KEY = 'tracking_sprints';
const ACTIVE_PROJECT_KEY = 'tracking_sprints_active_project';

const PRIORITIES = ['High', 'Medium', 'Low'];
const CATEGORIES = ['Analysis', 'Docs', 'Database', 'Backend API', 'Frontend', 'UI/UX', 'QA & Testing', 'PM / Governance'];
const STATUS_PCT = {
  'Not Started': 0,
  'In Progress': 50,
  'On Hold': 25,
  'Test & Review': 80,
  'Complete': 100,
  'Cancel': 0
};
const KANBAN_COLS = ['Not Started', 'In Progress', 'Test & Review', 'Complete', 'On Hold'];
const ALL_STATUSES = ['Not Started', 'In Progress', 'Test & Review', 'Complete', 'On Hold', 'Cancel'];

let state = { project: null, projects: [], sprints: [], tasks: [] };
let projects = [];
let currentUser = null;
let managedUsers = [];
let activeProjectId = null;
let activeProject = null;
let executors = [];
let executorsLoading = false;
let executorsError = null;
let booted = false;
let saving = false;
let activeView = 'kanban';
let prevView = 'kanban';
let selectedSprintId = 'ALL';
let autoScrollLastSprint = true;
let sortKey = 'id';
let sortAsc = true;
let sprintSortKey = 'id';
let sprintSortAsc = true;
let sprintSearchQuery = '';
let draggedTaskId = null;

async function api(path, options = {}) {
  const opts = { ...options };
  if (opts.body !== undefined) {
    opts.headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  }
  const res = await fetch(path, opts);
  if (res.status === 401) {
    window.location.replace('/login');
    throw new Error('Sesi berakhir, silakan login kembali');
  }
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 180) }; }
  }
  if (!res.ok) throw new Error(data.error || `Permintaan gagal (${res.status})`);
  return data;
}

async function withSave(fn) {
  if (!booted || saving) return;
  saving = true;
  try {
    await fn();
  } catch (err) {
    alert(err.message || 'Gagal menyimpan ke database');
  } finally {
    saving = false;
  }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function picColor(name) {
  const palette = ['#2563eb', '#0d9488', '#7c3aed', '#db2777', '#d97706', '#059669', '#4f46e5', '#0284c7'];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

function formatDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
}

function daysBetween(a, b) {
  if (!a || !b) return '-';
  const diff = Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000) + 1;
  return diff > 0 ? diff : 1;
}

function getFilteredTasks() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const fPic = document.getElementById('filterPic').value;
  const fPrio = document.getElementById('filterPrio').value;
  const fStatus = document.getElementById('filterStatus').value;
  const fCat = document.getElementById('filterCat').value;

  return state.tasks.filter(t => {
    if (selectedSprintId !== 'ALL' && t.sprintId !== selectedSprintId) return false;
    if (fPic && t.pic !== fPic) return false;
    if (fPrio && t.priority !== fPrio) return false;
    if (fStatus && t.status !== fStatus) return false;
    if (fCat && t.category !== fCat) return false;
    if (q) {
      const hay = `${t.id} ${t.name} ${t.note} ${t.pic} ${t.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function getActivePicNames() {
  return executors.map(e => e.name).filter(Boolean);
}

function getAllKnownPicNames() {
  const seen = new Set();
  const list = [];
  for (const name of getActivePicNames()) {
    if (!seen.has(name)) { seen.add(name); list.push(name); }
  }
  for (const t of state.tasks) {
    if (t.pic && !seen.has(t.pic)) { seen.add(t.pic); list.push(t.pic); }
  }
  return list;
}

async function loadExecutors() {
  executorsLoading = true;
  executorsError = null;
  try {
    const data = await api('/api/executors');
    executors = Array.isArray(data.executors) ? data.executors : [];
  } catch (err) {
    executorsError = err.message || 'Gagal memuat daftar executor';
    if (!executors.length && Array.isArray(state.executors)) {
      executors = state.executors;
    }
  } finally {
    executorsLoading = false;
  }
}

function populatePicSelect(selectedPic = null) {
  const picEl = document.getElementById('fPic');
  if (!picEl) return;
  const activePics = getActivePicNames();

  if (executorsLoading && !activePics.length) {
    picEl.innerHTML = '<option value="" disabled>Memuat daftar PIC...</option>';
  } else if (executorsError && !activePics.length) {
    picEl.innerHTML = `<option value="" disabled>Gagal memuat PIC: ${esc(executorsError)}</option>`;
  } else {
    picEl.innerHTML = activePics.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  }

  if (selectedPic && !activePics.includes(selectedPic)) {
    picEl.innerHTML += `<option value="${esc(selectedPic)}">${esc(selectedPic)} (Nonaktif)</option>`;
  }
  if (selectedPic) {
    picEl.value = selectedPic;
  } else if (activePics.length) {
    picEl.value = activePics[0];
  }
}

function populateFilterSelects(selectedPic = null) {
  const fill = (id, label, items) => {
    const el = document.getElementById(id);
    const curr = el.value;
    el.innerHTML = `<option value="">${label}</option>` + items.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    el.value = curr;
  };
  fill('filterPic', 'Semua PIC', getAllKnownPicNames());
  fill('filterPrio', 'Semua Priority', PRIORITIES);
  fill('filterStatus', 'Semua Status', ALL_STATUSES);
  fill('filterCat', 'Semua Kategori', CATEGORIES);

  document.getElementById('fCat').innerHTML = CATEGORIES.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  populatePicSelect(selectedPic);
  document.getElementById('fPrio').innerHTML = PRIORITIES.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  document.getElementById('fStatus').innerHTML = ALL_STATUSES.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
  document.getElementById('fSprint').innerHTML = state.sprints.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
}

function renderKpis() {
  const scoped = selectedSprintId === 'ALL' ? state.tasks : state.tasks.filter(t => t.sprintId === selectedSprintId);
  const total = scoped.length;
  const done = scoped.filter(t => t.status === 'Complete').length;
  const active = scoped.filter(t => t.status === 'In Progress' || t.status === 'Test & Review').length;
  const totalSp = scoped.reduce((a, t) => a + Number(t.sp || 0), 0);
  const doneSp = scoped.filter(t => t.status === 'Complete').reduce((a, t) => a + Number(t.sp || 0), 0);
  const avgPct = total ? Math.round(scoped.reduce((a, t) => a + Number(t.pct || 0), 0) / total) : 0;

  const scopeLabel = selectedSprintId === 'ALL' ? `Seluruh ${state.sprints.length} Sprint` : (state.sprints.find(s => s.id === selectedSprintId)?.id || '');
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Tasks (${esc(scopeLabel)})</div>
      <div class="kpi-value">${total}</div>
      <div class="kpi-sub">${done} selesai • ${total - done} tersisa</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Active / Review</div>
      <div class="kpi-value" style="color:var(--info);">${active}</div>
      <div class="kpi-sub">Sedang dikerjakan &amp; review</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Story Points</div>
      <div class="kpi-value">${doneSp} <span style="font-size:14px;color:var(--text-muted);font-weight:600;">/ ${totalSp} SP</span></div>
      <div class="kpi-sub">Kapasitas selesai</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Progress Rata-rata</div>
      <div class="kpi-value" style="color:var(--success);">${avgPct}%</div>
      <div class="progress-track"><div class="progress-fill" style="width:${avgPct}%"></div></div>
    </div>
  `;
}

function renderSprintStrip() {
  const allTotal = state.tasks.length;
  const allDone = state.tasks.filter(t => t.status === 'Complete').length;
  const allPct = allTotal ? Math.round(state.tasks.reduce((a, t) => a + Number(t.pct || 0), 0) / allTotal) : 0;

  const starts = state.sprints.map(s => s.start).filter(Boolean).sort();
  const ends = state.sprints.map(s => s.end).filter(Boolean).sort();
  const allRange = starts.length && ends.length
    ? `${formatDate(starts[0])} – ${formatDate(ends[ends.length - 1])}`
    : '-';

  let html = `
    <div class="sprint-card sprint-card-static ${selectedSprintId === 'ALL' ? 'active' : ''}" data-sprint="ALL" tabindex="0">
      <div class="sprint-head">
        <span class="sprint-title">Semua Sprint (${state.sprints.length})</span>
        <span class="badge status-In Progress">${allPct}%</span>
      </div>
      <div class="sprint-dates">${allRange}</div>
      <div class="sprint-goal">Tampilkan seluruh backlog lintas sprint dalam project ${esc(activeProject?.name || 'ini')}.</div>
      <div class="sprint-meta"><span>${allDone}/${allTotal} Tasks</span><span>${state.tasks.reduce((a, t) => a + Number(t.sp || 0), 0)} SP</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:${allPct}%"></div></div>
    </div>
    <div class="sprint-scroll">
  `;

  for (const sp of state.sprints) {
    const list = state.tasks.filter(t => t.sprintId === sp.id);
    const done = list.filter(t => t.status === 'Complete').length;
    const pct = list.length ? Math.round(list.reduce((a, t) => a + Number(t.pct || 0), 0) / list.length) : 0;
    const spTotal = list.reduce((a, t) => a + Number(t.sp || 0), 0);
    const badgeCls = pct === 100 ? 'status-Complete' : (pct > 0 ? 'status-In Progress' : 'status-Not Started');

    html += `
      <div class="sprint-card ${selectedSprintId === sp.id ? 'active' : ''}" data-sprint="${esc(sp.id)}" tabindex="0">
        <div class="sprint-head">
          <span class="sprint-title">${esc(sp.name)}</span>
          <span class="badge ${badgeCls}">${pct}%</span>
        </div>
        <div class="sprint-dates">${formatDate(sp.start)} – ${formatDate(sp.end)} (${daysBetween(sp.start, sp.end)} hari)</div>
        <div class="sprint-goal">${esc(sp.goal)}</div>
        <div class="sprint-meta"><span>${done}/${list.length} Tasks</span><span>${spTotal} SP</span></div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
  }

  html += '</div>';

  const el = document.getElementById('sprintStrip');
  const prevScroll = el.querySelector('.sprint-scroll');
  const prevScrollLeft = prevScroll ? prevScroll.scrollLeft : 0;

  el.innerHTML = html;
  el.querySelectorAll('.sprint-card').forEach(card => {
    card.addEventListener('click', () => {
      selectedSprintId = card.dataset.sprint;
      render();
    });
  });

  const scrollEl = el.querySelector('.sprint-scroll');
  if (scrollEl) {
    if (autoScrollLastSprint) {
      scrollEl.scrollLeft = scrollEl.scrollWidth;
      const lastCard = scrollEl.querySelector('.sprint-card.active') || scrollEl.lastElementChild;
      if (lastCard) lastCard.focus({ preventScroll: true });
      autoScrollLastSprint = false;
    } else {
      scrollEl.scrollLeft = prevScrollLeft;
    }
  }
}

function renderKanban(tasks) {
  const colsHtml = KANBAN_COLS.map(colStatus => {
    const items = tasks.filter(t => t.status === colStatus);
    const cards = items.map(t => {
      const spName = state.sprints.find(s => s.id === t.sprintId)?.id || t.sprintId;
      return `
        <div class="task-card" draggable="true" data-id="${esc(t.id)}">
          <div class="task-card-top">
            <span class="task-id">${esc(t.id)} • ${esc(spName)}</span>
            <span class="badge prio-${esc(t.priority)}">${esc(t.priority)}</span>
          </div>
          <div class="task-title">${esc(t.name)}</div>
          ${t.note ? `<div class="task-note">${esc(t.note)}</div>` : ''}
          <div class="task-tags">
            <span class="tag">${esc(t.category)}</span>
            <span class="tag">${Number(t.sp)} SP</span>
            <span class="tag">${Number(t.pct)}%</span>
          </div>
          <div class="task-foot">
            <span class="pic-pill">
              <span class="avatar" style="background:${picColor(t.pic)}">${esc(t.pic.slice(0, 2))}</span>
              ${esc(t.pic)}
            </span>
            <span>Due ${formatDate(t.due)}</span>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="kanban-col" data-status="${esc(colStatus)}">
        <div class="kanban-col-head">
          <span class="badge status-${esc(colStatus)}">${esc(colStatus)}</span>
          <span class="kanban-count">${items.length}</span>
        </div>
        ${cards || '<div class="empty-state">Tidak ada task</div>'}
      </div>
    `;
  }).join('');

  const main = document.getElementById('mainView');
  main.innerHTML = `<div class="kanban">${colsHtml}</div>`;

  main.querySelectorAll('.task-card').forEach(card => {
    card.addEventListener('click', () => openTaskModal(card.dataset.id));
    card.addEventListener('dragstart', () => {
      draggedTaskId = card.dataset.id;
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      draggedTaskId = null;
    });
  });

  main.querySelectorAll('.kanban-col').forEach(col => {
    col.addEventListener('dragover', e => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', e => {
      e.preventDefault();
      col.classList.remove('drag-over');
      if (!draggedTaskId) return;
      const newStatus = col.dataset.status;
      const task = state.tasks.find(t => t.id === draggedTaskId);
      if (task && task.status !== newStatus) persistStatus(task, newStatus);
    });
  });
}

function persistStatus(task, status) {
  if (!booted || saving || task.status === status) return;
  const prev = { status: task.status, pct: task.pct };
  task.status = status;
  task.pct = STATUS_PCT[status] ?? task.pct;
  render();
  saving = true;
  api('/api/tasks/' + encodeURIComponent(task.id), {
    method: 'PATCH',
    body: JSON.stringify({ status: task.status, pct: task.pct })
  }).then(saved => {
    Object.assign(task, saved);
  }).catch(err => {
    task.status = prev.status;
    task.pct = prev.pct;
    render();
    alert(err.message || 'Gagal menyimpan ke database');
  }).finally(() => {
    saving = false;
  });
}

function renderTable(tasks) {
  const sorted = [...tasks].sort((a, b) => {
    let va = a[sortKey] ?? '';
    let vb = b[sortKey] ?? '';
    if (sortKey === 'sp' || sortKey === 'pct') {
      va = Number(va); vb = Number(vb);
    } else {
      va = String(va).toLowerCase(); vb = String(vb).toLowerCase();
    }
    if (va < vb) return sortAsc ? -1 : 1;
    if (va > vb) return sortAsc ? 1 : -1;
    return 0;
  });

  const rows = sorted.map(t => {
    const spName = state.sprints.find(s => s.id === t.sprintId)?.id || t.sprintId;
    const statusOpts = ALL_STATUSES.map(s => `<option value="${esc(s)}" ${t.status === s ? 'selected' : ''}>${esc(s)}</option>`).join('');
    return `
      <tr>
        <td><strong>${esc(t.id)}</strong></td>
        <td><span class="tag">${esc(spName)}</span></td>
        <td>
          <div style="font-weight:600;">${esc(t.name)}</div>
          ${t.note ? `<div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(t.note)}</div>` : ''}
        </td>
        <td>${esc(t.category)}</td>
        <td>
          <span class="pic-pill">
            <span class="avatar" style="background:${picColor(t.pic)}">${esc(t.pic.slice(0, 2))}</span>
            ${esc(t.pic)}
          </span>
        </td>
        <td><span class="badge prio-${esc(t.priority)}">${esc(t.priority)}</span></td>
        <td>
          <select class="inline-select status-${esc(t.status)}" data-inline-status="${esc(t.id)}">${statusOpts}</select>
        </td>
        <td style="text-align:center;font-weight:700;">${Number(t.sp)}</td>
        <td style="min-width:95px;">
          <div style="font-weight:700;font-size:12px;">${Number(t.pct)}%</div>
          <div class="progress-track" style="height:6px;margin-top:4px;"><div class="progress-fill" style="width:${Number(t.pct)}%"></div></div>
        </td>
        <td style="white-space:nowrap;font-size:12px;">
          ${formatDate(t.start)}<br/>
          <span style="color:var(--text-muted);">s.d. ${formatDate(t.due)} (${daysBetween(t.start, t.due)}h)</span>
        </td>
        <td><button class="btn-sm" data-edit-id="${esc(t.id)}">Edit</button></td>
      </tr>
    `;
  }).join('');

  const arrow = k => sortKey === k ? (sortAsc ? ' ▲' : ' ▼') : '';
  const main = document.getElementById('mainView');
  main.innerHTML = `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th data-sort="id">ID${arrow('id')}</th>
            <th data-sort="sprintId">Sprint${arrow('sprintId')}</th>
            <th data-sort="name">Task &amp; Deliverable${arrow('name')}</th>
            <th data-sort="category">Kategori${arrow('category')}</th>
            <th data-sort="pic">PIC${arrow('pic')}</th>
            <th data-sort="priority">Priority${arrow('priority')}</th>
            <th data-sort="status">Status${arrow('status')}</th>
            <th data-sort="sp" style="text-align:center;">SP${arrow('sp')}</th>
            <th data-sort="pct">Progress${arrow('pct')}</th>
            <th data-sort="due">Timeline${arrow('due')}</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="11" class="empty-state">Tidak ada task yang sesuai filter.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  main.querySelectorAll('th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (sortKey === k) sortAsc = !sortAsc;
      else { sortKey = k; sortAsc = true; }
      renderTable(getFilteredTasks());
    });
  });

  main.querySelectorAll('select[data-inline-status]').forEach(sel => {
    sel.addEventListener('change', () => {
      const task = state.tasks.find(t => t.id === sel.dataset.inlineStatus);
      if (task && task.status !== sel.value) persistStatus(task, sel.value);
    });
  });

  main.querySelectorAll('button[data-edit-id]').forEach(btn => {
    btn.addEventListener('click', () => openTaskModal(btn.dataset.editId));
  });
}

function renderAnalytics(tasks) {
  const picStats = getAllKnownPicNames().map(pic => {
    const list = tasks.filter(t => t.pic === pic);
    const done = list.filter(t => t.status === 'Complete').length;
    const sp = list.reduce((a, t) => a + Number(t.sp || 0), 0);
    const pct = list.length ? Math.round(list.reduce((a, t) => a + Number(t.pct || 0), 0) / list.length) : 0;
    return { pic, total: list.length, done, sp, pct };
  }).sort((a, b) => b.sp - a.sp);

  const statusStats = ALL_STATUSES.map(st => {
    const list = tasks.filter(t => t.status === st);
    const sp = list.reduce((a, t) => a + Number(t.sp || 0), 0);
    const share = tasks.length ? Math.round((list.length / tasks.length) * 100) : 0;
    return { st, count: list.length, sp, share };
  });

  const catStats = CATEGORIES.map(cat => {
    const list = tasks.filter(t => t.category === cat);
    const sp = list.reduce((a, t) => a + Number(t.sp || 0), 0);
    const pct = list.length ? Math.round(list.reduce((a, t) => a + Number(t.pct || 0), 0) / list.length) : 0;
    return { cat, count: list.length, sp, pct };
  });

  document.getElementById('mainView').innerHTML = `
    <div class="analytics-grid">
      <div class="panel">
        <h3>Beban Kerja per PIC</h3>
        ${picStats.map(p => `
          <div class="stat-row">
            <div class="stat-row-top">
              <span class="pic-pill">
                <span class="avatar" style="background:${picColor(p.pic)}">${esc(p.pic.slice(0, 2))}</span>
                ${esc(p.pic)}
              </span>
              <span><strong>${p.done}/${p.total}</strong> task • ${p.sp} SP (${p.pct}%)</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${p.pct}%"></div></div>
          </div>
        `).join('')}
      </div>

      <div class="panel">
        <h3>Distribusi Status Task</h3>
        ${statusStats.map(s => `
          <div class="stat-row">
            <div class="stat-row-top">
              <span class="badge status-${esc(s.st)}">${esc(s.st)}</span>
              <span><strong>${s.count}</strong> task (${s.share}%) • ${s.sp} SP</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${s.share}%"></div></div>
          </div>
        `).join('')}
      </div>

      <div class="panel">
        <h3>Progress per Kategori</h3>
        ${catStats.map(c => `
          <div class="stat-row">
            <div class="stat-row-top">
              <strong>${esc(c.cat)}</strong>
              <span>${c.count} task • ${c.sp} SP (${c.pct}%)</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${c.pct}%"></div></div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function renderProjectHeader() {
  const titleEl = document.getElementById('trackerTitle');
  const subEl = document.getElementById('trackerSubtitle');
  const switcher = document.getElementById('projectSwitcher');
  if (titleEl) titleEl.textContent = activeProject ? activeProject.name : 'Sprint Tracker';
  if (subEl) subEl.textContent = activeProject?.description || 'Tracking sprint and tasks';
  if (switcher) {
    const list = projects.length ? projects : (state.projects || []);
    switcher.innerHTML = list.map(p => `<option value="${esc(p.id)}" ${p.id === activeProjectId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  }
}

function render() {
  if (selectedSprintId !== 'ALL' && !state.sprints.some(s => s.id === selectedSprintId)) {
    selectedSprintId = 'ALL';
  }
  renderProjectHeader();
  populateFilterSelects();
  renderKpis();
  renderSprintStrip();
  const tasks = getFilteredTasks();
  if (activeView === 'kanban') renderKanban(tasks);
  else if (activeView === 'table') renderTable(tasks);
  else if (activeView === 'sprints') renderSprintsPage();
  else renderAnalytics(tasks);
}

function openTaskModal(editId = null) {
  if (!booted) return;
  const editTask = editId ? state.tasks.find(x => x.id === editId) : null;
  if (editId && !editTask) return;
  populateFilterSelects(editTask ? editTask.pic : null);
  const modal = document.getElementById('taskModal');
  const delBtn = document.getElementById('btnDeleteTask');
  const carryBtn = document.getElementById('btnCarryOverTask');
  if (editTask) {
    const t = editTask;
    document.getElementById('taskModalTitle').textContent = `Edit Task — ${t.id}`;
    document.getElementById('fEditId').value = t.id;
    document.getElementById('fId').value = t.id;
    document.getElementById('fSprint').value = t.sprintId;
    document.getElementById('fName').value = t.name;
    document.getElementById('fCat').value = t.category;
    populatePicSelect(t.pic);
    document.getElementById('fPrio').value = t.priority;
    document.getElementById('fStatus').value = t.status;
    document.getElementById('fSp').value = t.sp;
    document.getElementById('fPct').value = t.pct;
    document.getElementById('fStart').value = t.start;
    document.getElementById('fDue').value = t.due;
    document.getElementById('fNote').value = t.note || '';
    delBtn.style.display = 'inline-flex';
    carryBtn.style.display = t.status === 'Complete' ? 'none' : 'inline-flex';
  } else {
    if (!state.sprints.length) {
      alert('Belum ada sprint pada project ini. Silakan tambah sprint terlebih dahulu di Kelola Sprint.');
      return;
    }
    const nextNum = state.tasks.reduce((max, t) => {
      const m = String(t.id).match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0) + 1;
    const idPrefix = activeProjectId && activeProjectId !== 'PRJ-01' ? `${activeProjectId}-TSK-` : 'TSK-';
    const defaultSprint = selectedSprintId !== 'ALL' ? selectedSprintId : (state.sprints[0]?.id || '');
    const spObj = state.sprints.find(s => s.id === defaultSprint);
    document.getElementById('taskModalTitle').textContent = 'Tambah Task Baru';
    document.getElementById('fEditId').value = '';
    document.getElementById('fId').value = `${idPrefix}${String(nextNum).padStart(2, '0')}`;
    document.getElementById('fSprint').value = defaultSprint;
    document.getElementById('fName').value = '';
    document.getElementById('fCat').value = CATEGORIES[2];
    populatePicSelect(null);
    document.getElementById('fPrio').value = 'High';
    document.getElementById('fStatus').value = 'Not Started';
    document.getElementById('fSp').value = 3;
    document.getElementById('fPct').value = 0;
    document.getElementById('fStart').value = spObj?.start || '2026-08-03';
    document.getElementById('fDue').value = spObj?.end || '2026-08-14';
    document.getElementById('fNote').value = '';
    delBtn.style.display = 'none';
    carryBtn.style.display = 'none';
  }

  if ((executorsError || !executors.length) && !executorsLoading) {
    loadExecutors().then(() => {
      populatePicSelect(editTask ? editTask.pic : null);
    });
  }
  modal.classList.add('open');
}

function readTaskForm() {
  return {
    id: document.getElementById('fId').value.trim(),
    sprintId: document.getElementById('fSprint').value,
    name: document.getElementById('fName').value.trim(),
    category: document.getElementById('fCat').value,
    pic: document.getElementById('fPic').value,
    priority: document.getElementById('fPrio').value,
    status: document.getElementById('fStatus').value,
    sp: Number(document.getElementById('fSp').value),
    pct: Number(document.getElementById('fPct').value),
    start: document.getElementById('fStart').value,
    due: document.getElementById('fDue').value,
    note: document.getElementById('fNote').value.trim()
  };
}

function renderSprintsPage() {
  const q = sprintSearchQuery.trim().toLowerCase();
  const enriched = state.sprints.map(sp => {
    const list = state.tasks.filter(t => t.sprintId === sp.id);
    const done = list.filter(t => t.status === 'Complete').length;
    const totalSP = list.reduce((a, t) => a + Number(t.sp || 0), 0);
    const pct = list.length ? Math.round(list.reduce((a, t) => a + Number(t.pct || 0), 0) / list.length) : 0;
    return { ...sp, taskCount: list.length, doneCount: done, totalSP, pct };
  }).filter(sp => {
    if (!q) return true;
    return [sp.id, sp.name, sp.goal].some(v => String(v || '').toLowerCase().includes(q));
  });

  const sorted = [...enriched].sort((a, b) => {
    let va = a[sprintSortKey] ?? '';
    let vb = b[sprintSortKey] ?? '';
    if (sprintSortKey === 'totalSP' || sprintSortKey === 'pct') {
      va = Number(va); vb = Number(vb);
    } else {
      va = String(va).toLowerCase(); vb = String(vb).toLowerCase();
    }
    if (va < vb) return sprintSortAsc ? -1 : 1;
    if (va > vb) return sprintSortAsc ? 1 : -1;
    return 0;
  });

  const sprintRows = sorted.map(sp => {
    const badgeCls = sp.pct === 100 ? 'status-Complete' : (sp.pct > 0 ? 'status-In Progress' : 'status-Not Started');
    return `
      <tr>
        <td><strong>${esc(sp.id)}</strong></td>
        <td><div style="font-weight:600;">${esc(sp.name)}</div></td>
        <td><div style="font-size:12px;color:var(--text-muted);max-width:300px;">${esc(sp.goal || '-')}</div></td>
        <td style="white-space:nowrap;">${formatDate(sp.start)}</td>
        <td style="white-space:nowrap;">${formatDate(sp.end)}</td>
        <td style="min-width:120px;">
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="badge ${badgeCls}">${sp.pct}%</span>
            <span style="font-size:12px;color:var(--text-muted);">${sp.doneCount}/${sp.taskCount} Tasks</span>
          </div>
          <div class="progress-track" style="height:6px;margin-top:4px;"><div class="progress-fill" style="width:${sp.pct}%"></div></div>
        </td>
        <td style="text-align:center;font-weight:700;">${sp.totalSP}</td>
        <td style="white-space:nowrap;">
          <div style="display:flex;gap:6px;">
            <button class="btn-sm" data-edit-sprint="${esc(sp.id)}">Edit</button>
            <button class="btn-sm btn-danger" data-delete-sprint="${esc(sp.id)}">Hapus</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const arrow = k => sprintSortKey === k ? (sprintSortAsc ? ' ▲' : ' ▼') : '';
  const main = document.getElementById('mainView');
  main.innerHTML = `
    <div class="toolbar" style="margin-bottom:14px;">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <button class="btn-sm" id="btnBackFromSprints">← Kembali</button>
        <h2 style="font-size:16px;font-weight:700;margin:0;">Kelola Sprint (${sorted.length})</h2>
      </div>
      <div class="filters">
        <input type="search" class="input" id="sprintSearchInput" value="${esc(sprintSearchQuery)}" placeholder="Cari sprint, ID, goal..." style="min-width:210px;" />
        <button class="btn-primary" id="btnAddSprint">+ Tambah Sprint</button>
      </div>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th data-sort="id">ID${arrow('id')}</th>
            <th data-sort="name">Nama Sprint${arrow('name')}</th>
            <th data-sort="goal">Goal${arrow('goal')}</th>
            <th data-sort="start">Tanggal Mulai${arrow('start')}</th>
            <th data-sort="end">Tanggal Selesai${arrow('end')}</th>
            <th data-sort="pct">Progress${arrow('pct')}</th>
            <th data-sort="totalSP" style="text-align:center;">Total SP${arrow('totalSP')}</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${sprintRows || '<tr><td colspan="8" class="empty-state">Tidak ada sprint.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('btnBackFromSprints').addEventListener('click', () => {
    activeView = prevView && prevView !== 'sprints' ? prevView : 'kanban';
    document.querySelectorAll('.tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.view === activeView);
    });
    render();
  });

  document.getElementById('btnAddSprint').addEventListener('click', () => openSprintModal(null));

  const searchInput = document.getElementById('sprintSearchInput');
  searchInput.addEventListener('input', e => {
    sprintSearchQuery = e.target.value;
    const pos = e.target.selectionStart;
    renderSprintsPage();
    const nextInput = document.getElementById('sprintSearchInput');
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  main.querySelectorAll('th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (sprintSortKey === k) sprintSortAsc = !sprintSortAsc;
      else { sprintSortKey = k; sprintSortAsc = true; }
      renderSprintsPage();
    });
  });

  main.querySelectorAll('button[data-edit-sprint]').forEach(btn => {
    btn.addEventListener('click', () => openSprintModal(btn.dataset.editSprint));
  });

  main.querySelectorAll('button[data-delete-sprint]').forEach(btn => {
    btn.addEventListener('click', () => deleteSprint(btn.dataset.deleteSprint));
  });
}

function openSprintModal(sprintId = null) {
  if (!booted) return;
  const wrap = document.getElementById('sprintListEditor');
  const titleEl = document.getElementById('sprintModalTitle');
  const sprint = sprintId ? (state.sprints.find(s => s.id === sprintId) || null) : null;

  if (titleEl) {
    titleEl.textContent = sprint ? `Edit Sprint — ${sprint.id}` : 'Tambah Sprint';
  }
  wrap.innerHTML = renderSprintForm(sprint);

  const form = document.getElementById('sprintForm');
  form.addEventListener('submit', e => {
    e.preventDefault();
    saveSprint(new FormData(form));
  });

  document.getElementById('sprintModal').classList.add('open');
}

function closeSprintModal() {
  document.getElementById('sprintModal').classList.remove('open');
}

function renderSprintForm(sprint) {
  const isEdit = sprint !== null;
  const spPrefix = activeProjectId && activeProjectId !== 'PRJ-01' ? `${activeProjectId}-SPRINT-` : 'SPRINT-';
  const suggestedId = `${spPrefix}${state.sprints.length + 1}`;
  return `
    <form id="sprintForm">
      <input type="hidden" name="originalId" value="${isEdit ? esc(sprint.id) : ''}" />
      <div class="form-grid">
        <div class="form-group">
          <label for="sfId">Sprint ID</label>
          <input class="input" id="sfId" name="id" value="${isEdit ? esc(sprint.id) : esc(suggestedId)}" ${isEdit ? 'readonly' : ''} required />
        </div>
        <div class="form-group">
          <label for="sfName">Nama Sprint</label>
          <input class="input" id="sfName" name="name" value="${isEdit ? esc(sprint.name) : ''}" placeholder="Contoh: SPRINT 4 - Integrasi..." required />
        </div>
        <div class="form-group">
          <label for="sfStart">Tanggal Mulai</label>
          <input class="input" id="sfStart" name="start" type="date" value="${isEdit ? esc(sprint.start) : ''}" required />
        </div>
        <div class="form-group">
          <label for="sfEnd">Tanggal Selesai</label>
          <input class="input" id="sfEnd" name="end" type="date" value="${isEdit ? esc(sprint.end) : ''}" required />
        </div>
        <div class="form-group full">
          <label for="sfGoal">Sprint Goal</label>
          <textarea id="sfGoal" name="goal" placeholder="Tujuan utama sprint ini...">${isEdit ? esc(sprint.goal) : ''}</textarea>
        </div>
      </div>
      <div class="modal-foot">
        <div style="display:flex; gap:8px; margin-left:auto;">
          <button type="button" onclick="closeSprintModal()">Batal</button>
          <button type="submit" class="btn-primary">${isEdit ? 'Update' : 'Simpan'}</button>
        </div>
      </div>
    </form>
  `;
}

function saveSprint(formData) {
  const getVal = key => String(formData instanceof FormData ? (formData.get(key) ?? '') : (formData[key] ?? '')).trim();
  const originalId = getVal('originalId');
  const sprintObj = {
    id: getVal('id'),
    name: getVal('name'),
    start: getVal('start'),
    end: getVal('end'),
    goal: getVal('goal')
  };

  if (!sprintObj.id || !sprintObj.name || !sprintObj.start || !sprintObj.end) {
    alert('Sprint ID, Nama Sprint, Tanggal Mulai, dan Tanggal Selesai wajib diisi.');
    return;
  }
  if (sprintObj.end < sprintObj.start) {
    alert('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
    return;
  }

  let sprints;
  if (originalId) {
    const idx = state.sprints.findIndex(s => s.id === originalId);
    if (idx < 0) {
      alert('Sprint tidak ditemukan.');
      return;
    }
    sprints = state.sprints.map((s, i) => (i === idx ? sprintObj : s));
  } else {
    if (state.sprints.some(s => s.id === sprintObj.id)) {
      alert(`Sprint ID "${sprintObj.id}" sudah digunakan.`);
      return;
    }
    sprints = [...state.sprints, sprintObj];
  }

  withSave(async () => {
    await api('/api/sprints?projectId=' + encodeURIComponent(activeProjectId), {
      method: 'PUT',
      body: JSON.stringify({ projectId: activeProjectId, sprints })
    });
    await loadSprints();
    closeSprintModal();
  });
}

function deleteSprint(sprintId) {
  if (!booted) return;
  const linkedTasks = state.tasks.filter(t => t.sprintId === sprintId).length;
  if (linkedTasks > 0) {
    alert(`Sprint ${sprintId} masih memiliki ${linkedTasks} task. Pindahkan atau hapus task terlebih dahulu.`);
    return;
  }
  if (!confirm(`Hapus sprint ${sprintId}?`)) return;

  const sprints = state.sprints.filter(s => s.id !== sprintId);
  withSave(async () => {
    await api('/api/sprints?projectId=' + encodeURIComponent(activeProjectId), {
      method: 'PUT',
      body: JSON.stringify({ projectId: activeProjectId, sprints })
    });
    if (selectedSprintId === sprintId) selectedSprintId = 'ALL';
    await loadSprints();
  });
}

async function loadSprints() {
  state = await api('/api/state?projectId=' + encodeURIComponent(activeProjectId));
  activeProject = state.project || activeProject;
  if (Array.isArray(state.projects)) projects = state.projects;
  render();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

document.getElementById('fStatus').addEventListener('change', e => {
  const auto = STATUS_PCT[e.target.value];
  if (auto !== undefined) document.getElementById('fPct').value = auto;
});

document.getElementById('taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const editId = document.getElementById('fEditId').value;
  const obj = { ...readTaskForm(), projectId: activeProjectId };
  withSave(async () => {
    const saved = editId
      ? await api('/api/tasks/' + encodeURIComponent(editId), { method: 'PUT', body: JSON.stringify(obj) })
      : await api('/api/tasks', { method: 'POST', body: JSON.stringify(obj) });
    if (editId) {
      const idx = state.tasks.findIndex(t => t.id === editId);
      if (idx >= 0) state.tasks[idx] = saved;
    } else {
      state.tasks.push(saved);
    }
    document.getElementById('taskModal').classList.remove('open');
    render();
  });
});

document.getElementById('btnDeleteTask').addEventListener('click', () => {
  const editId = document.getElementById('fEditId').value;
  if (!editId || !confirm(`Hapus task ${editId}?`)) return;
  withSave(async () => {
    await api('/api/tasks/' + encodeURIComponent(editId), { method: 'DELETE' });
    state.tasks = state.tasks.filter(t => t.id !== editId);
    document.getElementById('taskModal').classList.remove('open');
    render();
  });
});

document.getElementById('btnCarryOverTask').addEventListener('click', () => {
  const editId = document.getElementById('fEditId').value;
  if (!editId) return;
  const task = state.tasks.find(t => t.id === editId);
  if (!task) return;
  if (task.status === 'Complete') {
    alert('Task yang sudah Complete tidak dapat di-carry over.');
    return;
  }
  withSave(async () => {
    const res = await api('/api/tasks/' + encodeURIComponent(editId) + '/carry-over', { method: 'POST' });
    state.tasks.push(res.task);
    document.getElementById('taskModal').classList.remove('open');
    render();
    alert(`Task berhasil di-carry over ke ${res.nextSprint.name} (${res.task.id}).`);
  });
});

document.getElementById('btnExportCsv').addEventListener('click', () => {
  if (!booted) return;
  const headers = ['Task ID', 'Sprint', 'Task Name', 'Category', 'PIC', 'Priority', 'Status', 'Story Points', '% Progress', 'Start Date', 'Due Date', 'Deliverable / Notes'];
  const csvEsc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(csvEsc).join(',')];
  for (const t of getFilteredTasks()) {
    const spName = state.sprints.find(s => s.id === t.sprintId)?.name || t.sprintId;
    lines.push([t.id, spName, t.name, t.category, t.pic, t.priority, t.status, t.sp, `${t.pct}%`, t.start, t.due, t.note].map(csvEsc).join(','));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, 'sprint_tracker_export.csv');
});

document.getElementById('btnExportJson').addEventListener('click', () => {
  if (!booted) return;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  downloadBlob(blob, 'sprint_tracker_backup.json');
});

document.getElementById('btnImportJson').addEventListener('click', () => {
  if (!booted) return;
  document.getElementById('importFileInput').click();
});

document.getElementById('importFileInput').addEventListener('change', e => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    withSave(async () => {
      let parsed;
      try {
        parsed = JSON.parse(reader.result);
      } catch (err) {
        throw new Error('Gagal membaca file JSON: ' + err.message);
      }
      if (!Array.isArray(parsed.sprints) || !Array.isArray(parsed.tasks)) {
        throw new Error('Format JSON tidak valid.');
      }
      state = await api('/api/state?projectId=' + encodeURIComponent(activeProjectId), {
        method: 'PUT',
        body: JSON.stringify(parsed)
      });
      render();
      alert('Data sprint berhasil di-import!');
    });
  };
  reader.readAsText(file);
  e.target.value = '';
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeView = btn.dataset.view;
    if (booted) render();
  });
});

['searchInput', 'filterPic', 'filterPrio', 'filterStatus', 'filterCat'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => { if (booted) render(); });
  document.getElementById(id).addEventListener('change', () => { if (booted) render(); });
});

document.getElementById('btnClearFilter').addEventListener('click', () => {
  document.getElementById('searchInput').value = '';
  document.getElementById('filterPic').value = '';
  document.getElementById('filterPrio').value = '';
  document.getElementById('filterStatus').value = '';
  document.getElementById('filterCat').value = '';
  selectedSprintId = 'ALL';
  if (booted) render();
});

document.getElementById('btnAddTask').addEventListener('click', () => openTaskModal(null));
document.getElementById('closeTaskModal').addEventListener('click', () => document.getElementById('taskModal').classList.remove('open'));
document.getElementById('cancelTaskModal').addEventListener('click', () => document.getElementById('taskModal').classList.remove('open'));
document.getElementById('btnManageSprints').addEventListener('click', () => {
  if (!booted) return;
  if (activeView !== 'sprints') prevView = activeView;
  activeView = 'sprints';
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  render();
});
document.getElementById('closeSprintModal').addEventListener('click', closeSprintModal);

document.getElementById('btnReset').addEventListener('click', () => {
  // if (!confirm('Kembalikan data ke 3 sprint sample awal (15 tasks)? Perubahan lokal akan ditimpa.')) return;
  // withSave(async () => {
  //   state = await api('/api/reset', { method: 'POST' });
  //   selectedSprintId = 'ALL';
  //   render();
  // });
});

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
}

const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
if (savedTheme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
document.getElementById('btnTheme').addEventListener('click', toggleTheme);
document.getElementById('btnThemeProjects').addEventListener('click', toggleTheme);

['taskModal', 'sprintModal', 'projectModal', 'userModal', 'profileModal'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('click', e => {
      if (e.target.id === id) e.target.classList.remove('open');
    });
  }
});

function renderProjectPage() {
  const grid = document.getElementById('projectGrid');
  if (!grid) return;
  const q = (document.getElementById('projectSearchInput')?.value || '').trim().toLowerCase();
  const st = document.getElementById('projectStatusFilter')?.value || '';

  const filtered = projects.filter(p => {
    if (st && p.status !== st) return false;
    if (q) {
      const hay = `${p.id} ${p.name} ${p.description} ${p.status}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Belum ada project yang sesuai. Klik <strong>+ Tambah Project</strong> untuk membuat project baru.</div>';
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const badgeCls = p.status === 'Completed' ? 'status-Complete'
      : (p.status === 'Active' ? 'status-In Progress'
      : (p.status === 'On Hold' ? 'status-On Hold' : 'status-Not Started'));
    const pct = Number(p.progressPct || 0);
    return `
      <article class="project-card">
        <div class="project-card-head">
          <div>
            <span class="tag">${esc(p.id)}</span>
            <h2 class="project-card-title">${esc(p.name)}</h2>
          </div>
          <span class="badge ${badgeCls}">${esc(p.status)}</span>
        </div>
        <p class="project-card-desc">${esc(p.description || 'Tidak ada deskripsi.')}</p>
        <div class="project-card-stats">
          <span>${Number(p.sprintCount || 0)} Sprint</span>
          <span>${Number(p.doneCount || 0)}/${Number(p.taskCount || 0)} Tasks</span>
          <span>${Number(p.totalSp || 0)} SP</span>
        </div>
        <div class="progress-track" style="height:6px;margin-top:0;"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="project-card-actions">
          <button class="btn-primary" style="flex:1;" data-open-project="${esc(p.id)}">Buka Sprint Tracker</button>
          <button class="btn-sm" data-edit-project="${esc(p.id)}">Edit</button>
          <button class="btn-sm btn-danger" data-delete-project="${esc(p.id)}">Hapus</button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('button[data-open-project]').forEach(btn => {
    btn.addEventListener('click', () => openProjectTracker(btn.dataset.openProject));
  });
  grid.querySelectorAll('button[data-edit-project]').forEach(btn => {
    btn.addEventListener('click', () => openProjectModal(btn.dataset.editProject));
  });
  grid.querySelectorAll('button[data-delete-project]').forEach(btn => {
    btn.addEventListener('click', () => deleteProject(btn.dataset.deleteProject));
  });
}

async function loadProjects() {
  const grid = document.getElementById('projectGrid');
  try {
    const data = await api('/api/projects');
    projects = Array.isArray(data.projects) ? data.projects : [];
    renderProjectPage();
  } catch (err) {
    if (grid) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Gagal memuat daftar project.<br>${esc(err.message)}</div>`;
    }
  }
}

function openProjectModal(projectId = null) {
  const modal = document.getElementById('projectModal');
  const titleEl = document.getElementById('projectModalTitle');
  const editEl = document.getElementById('pEditId');
  const idEl = document.getElementById('pId');
  const nameEl = document.getElementById('pName');
  const statusEl = document.getElementById('pStatus');
  const descEl = document.getElementById('pDesc');

  if (projectId) {
    const p = projects.find(x => x.id === projectId);
    if (!p) return;
    titleEl.textContent = `Edit Project — ${p.id}`;
    editEl.value = p.id;
    idEl.value = p.id;
    nameEl.value = p.name;
    statusEl.value = p.status || 'Active';
    descEl.value = p.description || '';
  } else {
    const nextNum = projects.reduce((max, p) => {
      const m = String(p.id).match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0) + 1;
    titleEl.textContent = 'Tambah Project Baru';
    editEl.value = '';
    idEl.value = `PRJ-${String(nextNum).padStart(2, '0')}`;
    nameEl.value = '';
    statusEl.value = 'Active';
    descEl.value = '';
  }
  modal.classList.add('open');
}

function closeProjectModal() {
  document.getElementById('projectModal').classList.remove('open');
}

async function deleteProject(projectId) {
  const p = projects.find(x => x.id === projectId);
  const label = p ? `${p.name} (${p.id})` : projectId;
  if (!confirm(`Hapus project ${label}? Semua sprint dan task di dalam project ini juga akan terhapus.`)) return;
  try {
    await api('/api/projects/' + encodeURIComponent(projectId), { method: 'DELETE' });
    if (activeProjectId === projectId) {
      activeProjectId = null;
      activeProject = null;
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
    await loadProjects();
  } catch (err) {
    alert(err.message || 'Gagal menghapus project');
  }
}

function showProjectPage() {
  booted = false;
  document.getElementById('trackerPage').style.display = 'none';
  document.getElementById('userManagementPage').style.display = 'none';
  document.getElementById('projectPage').style.display = 'block';
  const url = new URL(window.location.href);
  url.searchParams.delete('project');
  window.history.replaceState({}, '', url.pathname + url.search);
  loadProjects();
}

async function openProjectTracker(projectId) {
  activeProjectId = projectId;
  localStorage.setItem(ACTIVE_PROJECT_KEY, projectId);
  const url = new URL(window.location.href);
  url.searchParams.set('project', projectId);
  window.history.replaceState({}, '', url.pathname + url.search);

  document.getElementById('projectPage').style.display = 'none';
  document.getElementById('userManagementPage').style.display = 'none';
  document.getElementById('trackerPage').style.display = 'block';
  document.getElementById('mainView').innerHTML = '<div class="empty-state">Memuat data sprint...</div>';

  activeView = 'kanban';
  prevView = 'kanban';
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.view === 'kanban');
  });

  try {
    state = await api('/api/state?projectId=' + encodeURIComponent(projectId));
    activeProject = state.project || projects.find(p => p.id === projectId) || { id: projectId, name: projectId };
    if (Array.isArray(state.projects)) projects = state.projects;
    if (Array.isArray(state.executors)) executors = state.executors;
    await loadExecutors();
    selectedSprintId = state.sprints.length > 0 ? state.sprints[state.sprints.length - 1].id : 'ALL';
    autoScrollLastSprint = true;
    booted = true;
    render();
  } catch (err) {
    booted = false;
    alert(err.message || 'Project tidak dapat dimuat');
    showProjectPage();
  }
}

document.getElementById('btnAddProject').addEventListener('click', () => openProjectModal(null));
document.getElementById('closeProjectModal').addEventListener('click', closeProjectModal);
document.getElementById('cancelProjectModal').addEventListener('click', closeProjectModal);
document.getElementById('projectSearchInput').addEventListener('input', renderProjectPage);
document.getElementById('projectStatusFilter').addEventListener('change', renderProjectPage);

document.getElementById('projectForm').addEventListener('submit', async e => {
  e.preventDefault();
  const editId = document.getElementById('pEditId').value.trim();
  const payload = {
    id: document.getElementById('pId').value.trim(),
    name: document.getElementById('pName').value.trim(),
    status: document.getElementById('pStatus').value,
    description: document.getElementById('pDesc').value.trim(),
  };
  try {
    if (editId) {
      await api('/api/projects/' + encodeURIComponent(editId), { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await api('/api/projects', { method: 'POST', body: JSON.stringify(payload) });
    }
    closeProjectModal();
    await loadProjects();
  } catch (err) {
    alert(err.message || 'Gagal menyimpan project');
  }
});

document.getElementById('btnBackToProjects').addEventListener('click', showProjectPage);
document.getElementById('projectSwitcher').addEventListener('change', e => {
  const nextId = e.target.value;
  if (nextId && nextId !== activeProjectId) {
    openProjectTracker(nextId);
  }
});

function applyAuthUI() {
  const isAdmin = currentUser?.role === 'admin';
  const btnUserMgmt = document.getElementById('btnUserManagement');
  if (btnUserMgmt) btnUserMgmt.style.display = isAdmin ? '' : 'none';

  const btnProfile = document.getElementById('btnProfile');
  if (btnProfile && currentUser) {
    const labelName = currentUser.executor?.name || currentUser.username;
    btnProfile.textContent = `Profil (${labelName})`;
  }
}

function showUserManagementPage() {
  if (currentUser?.role !== 'admin') return;
  booted = false;
  document.getElementById('projectPage').style.display = 'none';
  document.getElementById('trackerPage').style.display = 'none';
  document.getElementById('userManagementPage').style.display = 'block';
  loadUsers();
}

function renderUserTable() {
  const tbody = document.getElementById('userTableBody');
  if (!tbody) return;
  if (!managedUsers.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">Belum ada data user.</td></tr>';
    return;
  }
  tbody.innerHTML = managedUsers.map(u => {
    const exName = u.executor?.name || u.username;
    const sortOrder = u.executor?.sortOrder ?? 0;
    const statusBadge = u.isActive
      ? '<span class="badge status-Complete">Aktif</span>'
      : '<span class="badge status-Not Started">Nonaktif</span>';
    const roleBadge = u.role === 'admin'
      ? '<span class="badge status-In Progress">admin</span>'
      : '<span class="badge status-On Hold">member</span>';
    const isSelf = currentUser && u.id === currentUser.id;
    return `
      <tr>
        <td><strong>${esc(exName)}</strong></td>
        <td><code>${esc(u.username)}</code></td>
        <td>${roleBadge}</td>
        <td>${Number(sortOrder)}</td>
        <td>${statusBadge}</td>
        <td style="text-align:right; white-space:nowrap;">
          <button class="btn-sm" data-edit-user="${u.id}">Edit</button>
          ${isSelf ? '' : `<button class="btn-sm btn-danger" data-delete-user="${u.id}">Hapus</button>`}
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('button[data-edit-user]').forEach(btn => {
    btn.addEventListener('click', () => openUserModal(Number(btn.dataset.editUser)));
  });
  tbody.querySelectorAll('button[data-delete-user]').forEach(btn => {
    btn.addEventListener('click', () => deleteUser(Number(btn.dataset.deleteUser)));
  });
}

async function loadUsers() {
  const tbody = document.getElementById('userTableBody');
  try {
    const data = await api('/api/users');
    managedUsers = Array.isArray(data.users) ? data.users : [];
    renderUserTable();
  } catch (err) {
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">Gagal memuat user: ${esc(err.message)}</td></tr>`;
    }
  }
}

function openUserModal(userId = null) {
  const modal = document.getElementById('userModal');
  const titleEl = document.getElementById('userModalTitle');
  const editIdEl = document.getElementById('uEditId');
  const nameEl = document.getElementById('uName');
  const usernameEl = document.getElementById('uUsername');
  const passwordEl = document.getElementById('uPassword');
  const hintEl = document.getElementById('uPasswordHint');
  const roleEl = document.getElementById('uRole');
  const sortEl = document.getElementById('uSortOrder');
  const activeEl = document.getElementById('uIsActive');

  if (userId) {
    const u = managedUsers.find(x => x.id === userId);
    if (!u) return;
    titleEl.textContent = `Edit User: ${u.username}`;
    editIdEl.value = String(u.id);
    nameEl.value = u.executor?.name || u.username;
    usernameEl.value = u.username;
    passwordEl.value = '';
    passwordEl.placeholder = 'Kosongkan jika tidak ubah password';
    hintEl.textContent = 'Isi plain text password baru untuk mengganti password user ini tanpa password lama.';
    roleEl.value = u.role || 'member';
    sortEl.value = String(u.executor?.sortOrder ?? 0);
    activeEl.checked = Boolean(u.isActive);
  } else {
    titleEl.textContent = 'Tambah User';
    editIdEl.value = '';
    nameEl.value = '';
    usernameEl.value = '';
    passwordEl.value = '1234';
    passwordEl.placeholder = 'Default: 1234';
    hintEl.textContent = 'Password plain text akan otomatis di-hash sebelum disimpan.';
    roleEl.value = 'member';
    sortEl.value = '0';
    activeEl.checked = true;
  }

  modal.classList.add('open');
}

function closeUserModal() {
  document.getElementById('userModal').classList.remove('open');
}

async function deleteUser(userId) {
  const u = managedUsers.find(x => x.id === userId);
  const label = u ? u.username : String(userId);
  if (!confirm(`Hapus user ${label} beserta data executor terkait?`)) return;
  try {
    await api('/api/users/' + encodeURIComponent(userId), { method: 'DELETE' });
    await loadUsers();
  } catch (err) {
    alert(err.message || 'Gagal menghapus user');
  }
}

function openProfileModal() {
  if (!currentUser) return;
  const name = currentUser.executor?.name || currentUser.username;
  document.getElementById('profName').value = name;
  document.getElementById('profUsername').value = name;
  document.getElementById('profPassword').value = '';
  document.getElementById('profileModal').classList.add('open');
}

function closeProfileModal() {
  document.getElementById('profileModal').classList.remove('open');
}

document.getElementById('btnUserManagement').addEventListener('click', showUserManagementPage);
document.getElementById('btnBackFromUsers').addEventListener('click', showProjectPage);
document.getElementById('btnAddUser').addEventListener('click', () => openUserModal(null));
document.getElementById('closeUserModal').addEventListener('click', closeUserModal);
document.getElementById('cancelUserModal').addEventListener('click', closeUserModal);
document.getElementById('uName').addEventListener('input', e => {
  document.getElementById('uUsername').value = e.target.value;
});

document.getElementById('userForm').addEventListener('submit', async e => {
  e.preventDefault();
  const editId = document.getElementById('uEditId').value.trim();
  const name = document.getElementById('uName').value.trim();
  const payload = {
    name,
    username: name,
    password: document.getElementById('uPassword').value,
    role: document.getElementById('uRole').value,
    sortOrder: Number(document.getElementById('uSortOrder').value || 0),
    isActive: document.getElementById('uIsActive').checked,
  };
  try {
    if (editId) {
      await api('/api/users/' + encodeURIComponent(editId), { method: 'PUT', body: JSON.stringify(payload) });
      if (currentUser && Number(editId) === currentUser.id) {
        const me = await api('/api/auth/me');
        currentUser = me.user;
        applyAuthUI();
      }
    } else {
      await api('/api/users', { method: 'POST', body: JSON.stringify(payload) });
    }
    closeUserModal();
    await loadUsers();
  } catch (err) {
    alert(err.message || 'Gagal menyimpan user');
  }
});

document.getElementById('btnProfile').addEventListener('click', openProfileModal);
document.getElementById('closeProfileModal').addEventListener('click', closeProfileModal);
document.getElementById('cancelProfileModal').addEventListener('click', closeProfileModal);
document.getElementById('profName').addEventListener('input', e => {
  document.getElementById('profUsername').value = e.target.value;
});

document.getElementById('profileForm').addEventListener('submit', async e => {
  e.preventDefault();
  const payload = {
    name: document.getElementById('profName').value.trim(),
    password: document.getElementById('profPassword').value,
  };
  try {
    const res = await api('/api/auth/profile', { method: 'PUT', body: JSON.stringify(payload) });
    currentUser = res.user;
    applyAuthUI();
    closeProfileModal();
    alert('Profil berhasil diperbarui');
  } catch (err) {
    alert(err.message || 'Gagal memperbarui profil');
  }
});

document.getElementById('btnLogout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } finally {
    window.location.replace('/login');
  }
});

async function boot() {
  try {
    const me = await api('/api/auth/me');
    if (!me?.user) {
      window.location.replace('/login');
      return;
    }
    currentUser = me.user;
    applyAuthUI();
  } catch {
    window.location.replace('/login');
    return;
  }

  const urlProjectId = new URLSearchParams(window.location.search).get('project');
  if (urlProjectId) {
    await loadProjects();
    await openProjectTracker(urlProjectId);
  } else {
    showProjectPage();
  }
}

boot();
