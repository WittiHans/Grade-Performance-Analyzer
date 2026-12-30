'use strict';
const STORAGE_KEY = 'mpa.records.v1';
const TYPES = ['Quiz', 'Examination', 'Assignment', 'Performance Task', 'Other'];
const FIELDS = ['id', 'date', 'subject', 'topic', 'type', 'score', 'total', 'base'];
const $ = (selector) => document.querySelector(selector);
const form = $('#form');
const charts = {};
let records = [];
let editingId = null;
let storageLocked = false;

/* ---------- Calculations ---------- */
const percent = (r) => (r.score / r.total) * 100;
const grade = (r) => r.base + percent(r) * (100 - r.base) / 100;
const average = (list) => list.reduce((sum, r) => sum + percent(r), 0) / list.length;
const fmt = (n) => `${n.toFixed(2)}%`;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function groupBy(list, keyOf) {
  const groups = new Map();
  list.forEach((r) => {
    const key = keyOf(r).toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: keyOf(r), items: [] });
    groups.get(key).items.push(r);
  });
  return [...groups.values()].map((g) => ({ name: g.name, count: g.items.length, avg: average(g.items) }));
}

/* ---------- Validation and storage ---------- */
function validate(r) {
  const date = new Date(`${r.date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || isNaN(date) || !date.toISOString().startsWith(r.date)) return 'Enter a valid date.';
  if (!r.subject || !r.topic) return 'Subject and topic are required.';
  if (!TYPES.includes(r.type)) return 'Choose a valid assessment type.';
  if (!Number.isFinite(r.total) || r.total <= 0) return 'Total possible score must be greater than zero.';
  if (!Number.isFinite(r.score) || r.score < 0) return 'Score must be zero or higher.';
  if (r.score > r.total) return 'Score cannot exceed the total possible score.';
  if (!Number.isFinite(r.base) || r.base < 0 || r.base > 99) return 'Grading base must be from 0 to 99.';
  return '';
}

function toRecord(data) {
  const number = (v) => (String(v ?? '').trim() === '' ? NaN : Number(v));
  return {
    id: data.id || newId(),
    date: String(data.date || ''),
    subject: String(data.subject || '').trim(),
    topic: String(data.topic || '').trim(),
    type: data.type,
    score: number(data.score),
    total: number(data.total),
    base: number(data.base || 0),
  };
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    records = saved.map(toRecord);
    if (records.some(validate)) throw new Error('Invalid data');
  } catch {
    records = [];
    storageLocked = true; // never overwrite data we could not read
    notify('Saved data could not be read. Saving is turned off to protect it.', true);
  }
}

function commit(next) {
  if (storageLocked) return notify('Saving is turned off to protect your stored data.', true), false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    return notify('Could not save. Browser storage is full or blocked.', true), false;
  }
  records = next;
  render();
  return true;
}

/* ---------- Interface ---------- */
let toastTimer;
function notify(message, isError = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.className = isError ? 'show error' : 'show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.className = ''), 4000);
}

function table(list, editable) {
  if (!list.length) return '<p class="empty">No assessments to show. Add one to get started.</p>';
  const rows = list.map((r) => `<tr>
    <td>${r.date}</td><td>${escapeHtml(r.subject)}</td><td>${escapeHtml(r.topic)}</td><td>${r.type}</td>
    <td>${r.score} / ${r.total}</td><td>${fmt(percent(r))}</td><td>${grade(r).toFixed(2)}${r.base ? ` (base ${r.base})` : ''}</td>
    ${editable ? `<td><button class="small ghost" data-edit="${escapeHtml(r.id)}">Edit</button><button class="small ghost" data-delete="${escapeHtml(r.id)}">Delete</button></td>` : ''}
  </tr>`).join('');
  return `<table><thead><tr><th>Date</th><th>Subject</th><th>Topic</th><th>Type</th><th>Score</th><th>Percentage</th><th>Grade</th>${editable ? '<th>Actions</th>' : ''}</tr></thead><tbody>${rows}</tbody></table>`;
}

const metric = (label, value) => `<div class="metric"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`;

function draw(id, type, labels, data, label, isPercent = true) {
  if (!window.Chart) return;
  charts[id]?.destroy();
  charts[id] = new Chart($(`#${id}`), {
    type,
    data: { labels, datasets: [{ label, data, backgroundColor: '#0f766e', borderColor: '#14294a' }] },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, max: isPercent ? 100 : undefined, ticks: { precision: 0 } } },
    },
  });
}

const byDate = (a, b) => a.date.localeCompare(b.date);

function renderHistory() {
  const query = $('#search').value.trim().toLowerCase();
  const subject = $('#filterSubject').value;
  const type = $('#filterType').value;
  const direction = $('#sort').value === 'asc' ? 1 : -1;
  const list = records
    .filter((r) => `${r.subject} ${r.topic}`.toLowerCase().includes(query))
    .filter((r) => (!subject || r.subject.toLowerCase() === subject) && (!type || r.type === type))
    .sort((a, b) => direction * byDate(a, b));
  $('#table').innerHTML = table(list, true);
}

function render() {
  const values = records.map(percent);
  const has = records.length > 0;
  const subjects = groupBy(records, (r) => r.subject);
  const topics = groupBy(records, (r) => `${r.subject}: ${r.topic}`).sort((a, b) => b.avg - a.avg);
  const sorted = [...records].sort(byDate);

  $('#metrics').innerHTML = metric('Assessments', records.length)
    + metric('Overall average', has ? fmt(average(records)) : 'None')
    + metric('Highest', has ? fmt(Math.max(...values)) : 'None')
    + metric('Lowest', has ? fmt(Math.min(...values)) : 'None');
  const named = (t) => (t ? `${t.name} (${fmt(t.avg)})` : 'None');
  $('#extremes').innerHTML = metric('Strongest topic', named(topics[0])) + metric('Lowest topic', named(topics.at(-1)));
  $('#recent').innerHTML = table(sorted.slice(-5).reverse(), false);

  const current = $('#filterSubject').value;
  $('#filterSubject').innerHTML = '<option value="">All subjects</option>'
    + subjects.map((s) => `<option value="${escapeHtml(s.name.toLowerCase())}">${escapeHtml(s.name)}</option>`).join('');
  $('#filterSubject').value = subjects.some((s) => s.name.toLowerCase() === current) ? current : '';
  $('#subjects').innerHTML = subjects.map((s) => `<option value="${escapeHtml(s.name)}">`).join('');
  renderHistory();

  const names = (g) => g.map((x) => x.name);
  draw('subjectChart', 'bar', names(subjects), subjects.map((s) => s.avg), 'Average %');
  draw('topicChart', 'bar', names(topics), topics.map((t) => t.avg), 'Average %');
  draw('countChart', 'bar', names(subjects), subjects.map((s) => s.count), 'Assessments', false);
  const bins = [0, 0, 0, 0, 0];
  values.forEach((v) => bins[v < 60 ? 0 : v < 70 ? 1 : v < 80 ? 2 : v < 90 ? 3 : 4]++);
  draw('distChart', 'bar', ['Below 60', '60 to <70', '70 to <80', '80 to <90', '90 to 100'], bins, 'Assessments', false);
  ['trendChart', 'trendChart2'].forEach((id) => draw(id, 'line', sorted.map((r) => r.date), sorted.map(percent), 'Score %'));
}

/* Charts are drawn while their section is visible so they size correctly. */
function showSection() {
  const id = ['dashboard', 'add', 'history', 'analytics'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
  document.querySelectorAll('section').forEach((s) => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.hash === `#${id}`));
  render();
}

/* ---------- Form ---------- */
function updatePreview() {
  const r = toRecord(Object.fromEntries(new FormData(form)));
  const ok = r.total > 0 && r.score >= 0 && r.score <= r.total && r.base >= 0 && r.base <= 99;
  $('#preview').textContent = ok ? `Percentage: ${fmt(percent(r))}. Grade: ${grade(r).toFixed(2)}` : '';
}

function syncPreset() {
  const value = form.elements.base.value;
  $('#basePreset').value = ['0', '40', '50', '60'].includes(value) ? value : 'custom';
}

function resetForm() {
  const base = form.elements.base.value;
  form.reset();
  editingId = null;
  const now = new Date();
  form.elements.date.value = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  form.elements.base.value = base;
  syncPreset();
  updatePreview();
  $('#formTitle').textContent = 'Add Assessment';
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const record = toRecord({ ...Object.fromEntries(new FormData(form)), id: editingId });
  const error = validate(record);
  if (error) return notify(error, true);
  const next = editingId ? records.map((r) => (r.id === editingId ? record : r)) : [...records, record];
  if (!commit(next)) return;
  notify(editingId ? 'Assessment updated.' : 'Assessment saved.');
  resetForm();
});

form.addEventListener('input', (event) => {
  if (event.target.id === 'basePreset') {
    if (event.target.value !== 'custom') form.elements.base.value = event.target.value;
    else form.elements.base.focus();
  } else if (event.target.name === 'base') syncPreset();
  updatePreview();
});
$('#cancel').addEventListener('click', resetForm);

$('#table').addEventListener('click', (event) => {
  const { edit, delete: remove } = event.target.dataset;
  if (remove && confirm('Delete this assessment? This cannot be undone.')) {
    if (commit(records.filter((r) => r.id !== remove))) {
      if (editingId === remove) resetForm();
      notify('Assessment deleted.');
    }
  }
  if (edit) {
    const record = records.find((r) => r.id === edit);
    FIELDS.slice(1).forEach((key) => (form.elements[key].value = record[key]));
    editingId = edit;
    syncPreset();
    updatePreview();
    $('#formTitle').textContent = 'Edit Assessment';
    location.hash = 'add';
  }
});

/* ---------- CSV ---------- */
function toCsvCell(value) {
  let text = String(value);
  if (/^'*[=+\-@]/.test(text)) text = `'${text}`; // stop spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
}

function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell);
  if (quoted) throw new Error('The file has an unclosed quote.');
  return rows.filter((row) => row.some((v) => v.trim()));
}

$('#export').addEventListener('click', () => {
  if (!records.length) return notify('There is nothing to export yet.', true);
  const lines = [FIELDS, ...records.map((r) => FIELDS.map((key) => r[key]))];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.map((l) => l.map(toCsvCell).join(',')).join('\r\n')], { type: 'text/csv' }));
  link.download = 'math-performance-backup.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

$('#import').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const [header, ...rows] = parseCsv((await file.text()).replace(/^\uFEFF/, ''));
    if (!header || FIELDS.some((f) => !header.includes(f)) || !rows.length) throw new Error('Use a CSV exported by this app.');
    const ids = new Set(records.map((r) => r.id));
    const added = [];
    rows.forEach((row, index) => {
      const data = Object.fromEntries(header.map((key, i) => [key, (row[i] || '').replace(/^'(?='*[=+\-@])/, '')]));
      const record = toRecord(data);
      const error = validate(record);
      if (error) throw new Error(`Row ${index + 2}: ${error} Nothing was imported.`);
      if (!ids.has(record.id)) { ids.add(record.id); added.push(record); }
    });
    if (commit([...records, ...added])) notify(`Imported ${added.length}. Skipped ${rows.length - added.length} duplicates.`);
  } catch (error) {
    notify(error.message, true);
  }
});

/* ---------- Start ---------- */
const options = TYPES.map((t) => `<option>${t}</option>`).join('');
form.elements.type.innerHTML = options;
$('#filterType').innerHTML = `<option value="">All types</option>${options}`;
['search', 'filterSubject', 'filterType', 'sort'].forEach((id) => $(`#${id}`).addEventListener('input', renderHistory));
window.addEventListener('hashchange', showSection);
window.addEventListener('storage', () => { load(); render(); }); // keep open tabs in step
load();
resetForm();
showSection();
if (!window.Chart) notify('Charts could not load. Check your internet connection.', true);
