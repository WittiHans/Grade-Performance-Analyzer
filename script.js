'use strict';
const KEY = 'gpa.data.v1';
const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const show = v => v === null ? 'Incomplete' : +v.toFixed(2);
const template = (name, spec, transmute = true) => ({ id: uid(), name, transmute,
  parts: spec.map(([n, weight]) => ({ id: uid(), name: n, weight })) });
const names = w => ['Written Works', 'Performance Tasks', 'Examinations'].map((n, i) => [n, w[i]]);
const fresh = () => ({ version: 1, passing: 75, custom: [], classes: [], subjects: [], students: [], assessments: [],
  templates: [
    template('Custom default 20/60/20', names([20, 60, 20])),
    template('DO 015 s.2026 Gr 4-10 academic 20/50/30', names([20, 50, 30])),
    template('DO 015 s.2026 Gr 4-10 MAPEH, EPP/TLE 20/60/20', names([20, 60, 20])),
    template('DO 8 s.2015 SHS core 25/50/25 (Gr 12)', names([25, 50, 25])),
    template('DO 8 s.2015 SHS academic track 25/45/30 (Gr 12)', names([25, 45, 30])),
  ] });

let data = fresh(), locked = false, classId = '', editing = null, charts = [];

/* ---------- Validation and storage ---------- */
function check(d) {
  const fail = () => { throw new Error('This is not a valid backup file.'); };
  const lists = ['classes', 'subjects', 'students', 'assessments', 'templates', 'custom'];
  if (d?.version !== 1 || lists.some(k => !Array.isArray(d[k])) || !(d.passing >= 0 && d.passing <= 100)) fail();
  const has = (list, id) => list.some(x => x.id === id);
  if (!d.templates.length || d.templates.some(t => !Grading.weightsValid(t.parts))) fail();
  if (d.classes.some(c => !c.id || ![3, 4].includes(c.periods))) fail();
  if (d.subjects.some(s => !has(d.classes, s.classId) || !has(d.templates, s.templateId) || !Array.isArray(s.weights))) fail();
  if (d.students.some(s => !has(d.classes, s.classId))) fail();
  for (const a of d.assessments) {
    const s = d.subjects.find(x => x.id === a.subjectId);
    const t = s && d.templates.find(x => x.id === s.templateId);
    if (!t || !has(t.parts, a.partId) || !(a.total > 0) || !(a.period >= 1 && a.period <= 4) ||
      Object.values(a.scores).some(v => typeof v !== 'number' || !(v >= 0 && v <= a.total))) fail();
  }
  const isBase = b => Number.isInteger(b) && b >= 0 && b <= 99;
  if (d.subjects.some(s => Object.values(s.conversions || {}).some(bases => !Object.values(bases).every(isBase)))) fail();
  if (d.custom.some(r => !(r[0] >= 0 && r[0] <= 100 && r[1] >= 0 && r[1] <= 100))) fail();
  return d;
}
function toast(msg) { $('#toast').textContent = msg; clearTimeout(toast.t); toast.t = setTimeout(() => $('#toast').textContent = '', 4000); }
// Apply a change to a copy, validate it, then save
function change(fn, msg = 'Saved.') {
  if (locked) return toast('Saved data is unreadable, so saving is off. Restore a backup in Settings.');
  const next = structuredClone(data);
  try { fn(next); check(next); localStorage.setItem(KEY, JSON.stringify(next)); }
  catch (e) { toast(e.message); return false; }
  data = next; render(); toast(msg); return true;
}

/* ---------- Lookups ---------- */
const cls = () => data.classes.find(c => c.id === classId);
const subjects = () => data.subjects.filter(s => s.classId === classId);
const learners = () => { const l = data.students.filter(s => s.classId === classId); return l.length ? l : [{ id: 'me', name: 'Me' }]; };
const tpl = s => data.templates.find(t => t.id === s.templateId);
const periodName = (c, n) => `${c.periods === 3 ? 'Term' : 'Quarter'} ${n}`;
const periods = () => Array.from({ length: cls().periods }, (_, i) => i + 1);
function result(subject, learner, period) {
  const t = tpl(subject);
  const items = data.assessments.filter(a => a.subjectId === subject.id && a.period === period && a.scores[learner] !== undefined)
    .map(a => ({ partId: a.partId, score: a.scores[learner], total: a.total }));
  const r = Grading.compute(t.parts, items, subject.conversions?.[period]);
  r.grade = r.initial === null ? null : t.transmute ? Grading.transmute(r.initial, data.custom) : Math.round(r.initial);
  return r;
}
const finalGrade = (s, l) => Grading.final(periods().map(p => result(s, l, p).grade), s.weights);

const baseLabel = base => base ? `${base}-based` : '0-based (raw)';
const pct = v => `${show(v)}%`;
function conversionView(subject, a) {
  const part = tpl(subject).parts.find(p => p.id === a.partId);
  const base = Grading.baseFor(part, subject.conversions?.[a.period]);
  return learners().filter(l => a.scores[l.id] !== undefined).map(l => {
    const raw = a.scores[l.id] / a.total * 100;
    return `<b>${esc(l.name)}</b><br>Raw score: ${a.scores[l.id]}/${a.total}<br>Raw percentage: ${pct(raw)}<br>Conversion: ${baseLabel(base)}<br><strong>Equivalent: ${pct(Grading.convert(raw, base))}</strong>`;
  }).join('<br>') || 'No scores';
}
function conversionCard() {
  if (!cls() || !subjects().length) return card('Assessment Score Conversion', '<p>Add a class and subject first.</p>');
  const s = subjects().find(x => x.id === pages.convSubject) || subjects()[0];
  const period = periods().includes(pages.convPeriod) ? pages.convPeriod : 1;
  pages.convSubject = s.id; pages.convPeriod = period;
  const rows = tpl(s).parts.map(p => {
    if (Grading.isExam(p)) return `<label>${esc(p.name)}<select disabled><option>0-based, fixed</option></select></label>`;
    const base = Grading.baseFor(p, s.conversions?.[period]);
    const preset = [0, 40, 50, 60, 70].includes(base) ? base : 'custom';
    return `<label>${esc(p.name)}<select name="preset:${esc(p.id)}" data-preset>${options([[0, '0-based (Raw Percentage)'], [40, '40-based'], [50, '50-based'], [60, '60-based'], [70, '70-based'], ['custom', 'Custom Base Value']], preset)}</select>
      <input name="custom:${esc(p.id)}" type="number" min="0" max="99" step="1" value="${base}" aria-label="Custom base for ${esc(p.name)}" ${preset === 'custom' ? '' : 'hidden'}></label>`;
  }).join('');
  return card('Assessment Score Conversion', `<p>Set per subject and period. Examinations stay 0-based.</p><form data-form="conversion">
    ${pick('Subject', 'convSubject', subjects().map(x => [x.id, x.name]), s.id)}${pick('Period', 'convPeriod', periods().map(p => [p, periodName(cls(), p)]), period)}${rows}<button>Save conversion</button></form>`);
}

/* ---------- HTML helpers ---------- */
const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('');
const field = (label, name, value = '', attrs = 'required') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const pick = (label, name, list, value) => `<label>${label}<select name="${name}">${options(list, value)}</select></label>`;
const card = (title, body) => `<article><h2>${title}</h2>${body}</article>`;
const table = (head, rows) => rows.length ? `<table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>` : '<p>Nothing here yet.</p>';
const btn = (act, id, text) => `<button type="button" data-act="${act}" data-id="${esc(id)}">${text}</button>`;

/* ---------- Pages ---------- */
const pages = {
  dashboard() {
    const rows = subjects().map(s => {
      const byPeriod = periods().map(p => mean(learners().map(l => result(s, l.id, p).grade).filter(g => g !== null)));
      return { s, byPeriod, avg: mean(byPeriod.filter(g => g !== null)) };
    });
    const ranked = rows.filter(r => r.avg !== null).sort((a, b) => b.avg - a.avg);
    const list = data.assessments.filter(a => subjects().some(s => s.id === a.subjectId));
    const label = r => r ? `${esc(r.s.name)} (${show(r.avg)})` : 'None';
    const stat = (t, v) => `<article>${t}<b>${v}</b></article>`;
    return `<h1>Dashboard</h1><div class="cards">${stat('Subjects', rows.length)}${stat('Assessments', list.length)}
      ${stat('Average grade', ranked.length ? show(mean(ranked.map(r => r.avg))) : 'None')}${stat('Highest subject', label(ranked[0]))}${stat('Lowest subject', label(ranked.at(-1)))}</div>
      ${['Subject comparison', 'Grade trend', 'Assessment score distribution'].map((t, i) => card(t, `<div class="chart"><canvas id="c${i}"></canvas></div>`)).join('')}
      ${card('Summary by period', table(['Subject', ...periods().map(p => periodName(cls(), p))], rows.map(r => [esc(r.s.name), ...r.byPeriod.map(g => g === null ? 'None' : show(g))])))}
      ${card('Recent assessments', table(['Date', 'Subject', 'Name'], [...list].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
        .map(a => [esc(a.date), esc(subjects().find(s => s.id === a.subjectId).name), esc(a.name)])))}`;
  },
  setup() {
    return `<h1>Classes and subjects</h1>` + card('New class', `<form data-form="class">${field('Academic year', 'year', '2026–2027')}${field('Grade level', 'grade')}${field('Section', 'section', '', 'required')}${pick('Periods', 'periods', [[3, 'Three terms'], [4, 'Four quarters']], 3)}<button>Add class</button></form>`)
      + (cls() ? card('New subject', `<form data-form="subject">${field('Subject', 'name')}${field('Teacher (optional)', 'teacher', '', '')}${pick('Grading template', 'templateId', data.templates.map(t => [t.id, t.name]))}<button>Add subject</button></form>`)
      + card('Subjects', table(['Subject', 'Teacher', 'Template', 'Period weights', ''], subjects().map(s => [esc(s.name), esc(s.teacher), esc(tpl(s).name), s.weights.join(' : '), btn('subject', s.id, 'Edit') + btn('delSubject', s.id, 'Delete')])))
      + card('Students (optional)', `<form data-form="student">${field('Name', 'name')}${field('Student ID', 'sid', '', '')}<button>Add student</button></form>` + table(['Name', 'ID', ''], data.students.filter(s => s.classId === classId).map(s => [esc(s.name), esc(s.sid), btn('delStudent', s.id, 'Delete')])))
      + btn('delClass', classId, 'Delete this class') : '');
  },
  assess() {
    if (!subjects().length) return '<h1>Assessments</h1><p>Add a subject first.</p>';
    const a = data.assessments.find(x => x.id === editing);
    const s = subjects().find(x => x.id === (a?.subjectId || pages.subject)) || subjects()[0];
    pages.subject = s.id;
    return `<h1>Assessments</h1>` + card(a ? 'Edit assessment' : 'Add assessment', `<form data-form="assessment">
      ${pick('Subject', 'subjectId', subjects().map(x => [x.id, x.name]), s.id)}${pick('Period', 'period', periods().map(p => [p, periodName(cls(), p)]), a?.period)}
      ${pick('Component', 'partId', tpl(s).parts.map(p => [p.id, p.name]), a?.partId)}${field('Assessment name', 'name', a?.name)}
      ${field('Date', 'date', a?.date, 'type="date" required')}${field('Total points', 'total', a?.total, 'type="number" min="0.01" step="any" required')}
      ${learners().map(l => field(`Score: ${esc(l.name)}`, `score:${esc(l.id)}`, a?.scores[l.id], 'type="number" min="0" step="any"')).join('')}
      <button>Save assessment</button>${a ? btn('cancel', '', 'Cancel') : ''}</form>`)
      + card('History for this subject', `<input id="search" type="search" placeholder="Search name, component or date">` + table(['Date', 'Period', 'Component', 'Name', 'Total', 'Scores and conversion', ''],
        data.assessments.filter(x => x.subjectId === s.id).sort((x, y) => y.date.localeCompare(x.date)).map(x => [esc(x.date), periodName(cls(), x.period), esc(tpl(s).parts.find(p => p.id === x.partId).name), esc(x.name), x.total, `<details><summary>View</summary>${conversionView(s, x)}</details>`, btn('edit', x.id, 'Edit') + btn('delAssessment', x.id, 'Delete')])));
  },
  grades() {
    if (!subjects().length) return '<h1>Grades</h1><p>Add a subject first.</p>';
    return `<h1>Grades</h1>` + subjects().map(s => card(esc(s.name), table(['Learner', ...periods().map(p => periodName(cls(), p)), 'Final', 'Remark'],
      learners().map(l => { const f = finalGrade(s, l.id); return [esc(l.name), ...periods().map(p => show(result(s, l.id, p).grade)), show(f), f === null ? '' : f >= data.passing ? 'Passed' : 'Below passing']; }))
      + `<details><summary>Show computation</summary>${learners().map(l => periods().map(p => { const r = result(s, l.id, p); return `<p>${esc(l.name)}, ${periodName(cls(), p)}: initial ${show(r.initial)}, reported ${show(r.grade)}</p>`
        + table(['Component', 'Raw points', 'Raw %', 'Conversion', 'Equivalent %', 'Weight', 'Contribution'], r.rows.map(x => [esc(x.name), `${x.score}/${x.total}`, x.percent === null ? 'None' : pct(x.percent), baseLabel(x.base), x.converted === null ? 'None' : `<strong>${pct(x.converted)}</strong>`, `${x.weight}%`, x.points === null ? 'None' : show(x.points)])); }).join('')).join('')}</details>`)).join('')
      + btn('csv', '', 'Export this class as CSV');
  },
  settings() {
    const t = data.templates.find(x => x.id === pages.template);
    return `<h1>Settings</h1>` + conversionCard() + card(t ? 'Edit template' : 'New template', `<form data-form="template">${field('Template name', 'name', t?.name)}
      <label>One component per line, as Name: weight<textarea name="parts" rows="4" required>${esc(t ? t.parts.map(p => `${p.name}: ${p.weight}`).join('\n') : 'Written Works: 20\nPerformance Tasks: 60\nExaminations: 20')}</textarea></label>
      ${pick('Reported grade', 'transmute', [['1', 'Transmuted'], ['', 'Rounded initial grade']], t && !t.transmute ? '' : '1')}<button>Save template</button></form>`
      + table(['Template', ''], data.templates.map(x => [esc(x.name), btn('template', x.id, 'Edit') + btn('delTemplate', x.id, 'Delete')])))
      + card('Passing grade and transmutation', `<form data-form="rules">${field('Passing grade', 'passing', data.passing, 'type="number" min="0" max="100" required')}<label>Custom table: minimum,grade per line (blank uses the built-in table)<textarea name="custom" rows="5">${data.custom.map(r => r.join(',')).join('\n')}</textarea></label><button>Save rules</button></form>`)
      + card('Backup', `<p>Data stays in this browser on this device and does not sync.</p>${btn('backup', '', 'Download JSON backup')} <label>Restore a backup<input type="file" id="restore" accept=".json"></label>`);
  },
};

function render() {
  if (!cls()) classId = data.classes[0]?.id || '';
  $('#classPick').innerHTML = options(data.classes.map(c => [c.id, `${c.grade} ${c.section}, ${c.year}`]), classId);
  let page = location.hash.slice(1);
  if (!['dashboard', 'setup', 'assess', 'grades', 'settings'].includes(page)) page = 'dashboard';
  const empty = !cls() && !['setup', 'settings'].includes(page);
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.hash === `#${page}`));
  charts.forEach(c => c.destroy()); charts = [];
  $('#view').innerHTML = empty ? '<h1>Add a class first</h1><p>This page needs a class. <a href="#setup">Open Classes and subjects</a> to add one.</p>' : pages[page]();
  if (page === 'dashboard' && !empty) drawCharts();
}
function drawCharts() {
  if (!window.Chart) return toast('Charts need an internet connection.');
  const avg = (s, p) => mean(learners().map(l => result(s, l.id, p).grade).filter(g => g !== null));
  const bins = [0, 0, 0, 0, 0];
  data.assessments.filter(a => subjects().some(s => s.id === a.subjectId)).forEach(a => Object.values(a.scores).forEach(v => {
    const pct = v / a.total * 100; bins[pct < 60 ? 0 : pct < 70 ? 1 : pct < 80 ? 2 : pct < 90 ? 3 : 4]++; }));
  [['bar', subjects().map(s => s.name), subjects().map(s => mean(periods().map(p => avg(s, p)).filter(g => g !== null)))],
    ['line', periods().map(p => periodName(cls(), p)), periods().map(p => mean(subjects().map(s => avg(s, p)).filter(g => g !== null)))],
    ['bar', ['Below 60%', '60s', '70s', '80s', '90-100%'], bins],
  ].forEach(([type, labels, values], i) => charts.push(new Chart($(`#c${i}`), { type,
    data: { labels, datasets: [{ data: values, backgroundColor: '#0f766e', borderColor: '#0f766e' }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } })));
}

/* ---------- Saving forms ---------- */
const save = {
  class: v => d => { const id = uid(); d.classes.push({ id, ...v, periods: +v.periods }); classId = id; },
  subject: v => d => d.subjects.push({ id: uid(), classId, ...v, weights: Array(cls().periods).fill(1) }),
  student: v => d => d.students.push({ id: uid(), classId, ...v }),
  assessment: v => d => {
    const a = { id: editing || uid(), subjectId: v.subjectId, period: +v.period, partId: v.partId, name: v.name, date: v.date, total: +v.total,
      scores: { ...d.assessments.find(x => x.id === editing)?.scores } };
    learners().forEach(l => { const s = v[`score:${l.id}`]; if (s === '') delete a.scores[l.id]; else a.scores[l.id] = +s; });
    if (Object.values(a.scores).some(s => s < 0 || s > a.total)) throw new Error('Scores must be from 0 to the total points.');
    const i = d.assessments.findIndex(x => x.id === a.id);
    if (i < 0) d.assessments.push(a); else d.assessments[i] = a;
    pages.subject = a.subjectId; editing = null;
  },
  template: v => d => {
    const old = d.templates.find(t => t.id === pages.template);
    const lines = v.parts.split('\n').filter(x => x.trim());
    const next = lines.map((line, i) => {
      const m = line.match(/^(.+):\s*(\d+(\.\d+)?)\s*%?\s*$/);
      if (!m) throw new Error('Write each line as Name: weight');
      const name = m[1].trim(), match = old?.parts.find(p => p.name === name) || (old?.parts.length === lines.length ? old.parts[i] : null);
      return { id: match?.id || uid(), name, weight: +m[2] };
    });
    if (new Set(next.map(p => p.id)).size < next.length || !Grading.weightsValid(next)) throw new Error('Use distinct names with weights totalling exactly 100%.');
    const used = d.subjects.filter(s => s.templateId === old?.id).map(s => s.id);
    if (d.assessments.some(a => used.includes(a.subjectId) && !next.some(p => p.id === a.partId))) throw new Error('That removes a component that has assessments.');
    const t = { id: old?.id || uid(), name: v.name, transmute: !!v.transmute, parts: next };
    if (old) d.templates[d.templates.indexOf(old)] = t; else d.templates.push(t);
    pages.template = null;
  },
  conversion: v => d => {
    const s = d.subjects.find(x => x.id === v.convSubject), bases = {};
    tpl(s).parts.filter(p => !Grading.isExam(p)).forEach(p => {
      const preset = v[`preset:${p.id}`], text = preset === 'custom' ? v[`custom:${p.id}`] : preset;
      const base = Number(text);
      if (text === '' || !Number.isInteger(base) || base < 0 || base > 99) throw new Error('Base values must be whole numbers from 0 to 99.');
      bases[p.id] = base;
    });
    s.conversions = { ...s.conversions, [v.convPeriod]: bases };
  },
  rules: v => d => { d.passing = +v.passing; d.custom = v.custom.split('\n').filter(x => x.trim()).map(x => x.split(',').map(Number));
    if (d.custom.length && !d.custom.some(r => r[0] === 0)) throw new Error('A custom table needs a row starting at 0.'); },
};

/* ---------- Actions ---------- */
function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
const sure = () => confirm('Delete this and its related records? This cannot be undone.');
const act = {
  edit: id => { editing = id; render(); scrollTo(0, 0); },
  cancel: () => { editing = null; render(); },
  template: id => { pages.template = id; render(); scrollTo(0, 0); },
  subject: id => {
    const s = data.subjects.find(x => x.id === id);
    const text = prompt(`Weight of each period for ${s.name}, separated by commas`, s.weights.join(','));
    if (text === null) return;
    const w = text.split(',').map(Number);
    if (w.length !== cls().periods || !w.every(n => n >= 0) || !w.some(n => n > 0)) return toast('Enter one weight for each period.');
    change(d => d.subjects.find(x => x.id === id).weights = w);
  },
  delAssessment: id => sure() && change(d => d.assessments = d.assessments.filter(a => a.id !== id), 'Deleted.'),
  delStudent: id => sure() && change(d => { d.students = d.students.filter(s => s.id !== id); d.assessments.forEach(a => delete a.scores[id]); }, 'Deleted.'),
  delSubject: id => sure() && change(d => { d.subjects = d.subjects.filter(s => s.id !== id); d.assessments = d.assessments.filter(a => a.subjectId !== id); }, 'Deleted.'),
  delClass: id => sure() && change(d => {
    const gone = d.subjects.filter(s => s.classId === id).map(s => s.id);
    d.classes = d.classes.filter(c => c.id !== id); d.students = d.students.filter(s => s.classId !== id);
    d.subjects = d.subjects.filter(s => s.classId !== id); d.assessments = d.assessments.filter(a => !gone.includes(a.subjectId));
  }, 'Deleted.'),
  delTemplate: id => data.subjects.some(s => s.templateId === id) ? toast('A subject uses this template.') : sure() && change(d => d.templates = d.templates.filter(t => t.id !== id), 'Deleted.'),
  backup: () => download('grade-backup.json', locked ? localStorage.getItem(KEY) : JSON.stringify(data)),
  csv: () => {
    const rows = [['Type', 'Subject', 'Learner', 'Period', 'Assessment', 'Date', 'Score', 'Total', 'Grade', 'Raw %', 'Conversion', 'Equivalent %']];
    subjects().forEach(s => learners().forEach(l => {
      data.assessments.filter(a => a.subjectId === s.id && a.scores[l.id] !== undefined).forEach(a => rows.push(['Score', s.name, l.name, periodName(cls(), a.period), a.name, a.date, a.scores[l.id], a.total, '', ...(raw => { const base = Grading.baseFor(tpl(s).parts.find(x => x.id === a.partId), s.conversions?.[a.period]); return [show(raw), baseLabel(base), show(Grading.convert(raw, base))]; })(a.scores[l.id] / a.total * 100)]));
      periods().forEach(p => rows.push(['Grade', s.name, l.name, periodName(cls(), p), '', '', '', '', show(result(s, l.id, p).grade)]));
      rows.push(['Final', s.name, l.name, '', '', '', '', '', show(finalGrade(s, l.id))]);
    }));
    download('grades.csv', rows.map(r => r.map(cell).join(',')).join('\r\n'));
  },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act[b.dataset.act](b.dataset.id); });
document.addEventListener('submit', e => {
  e.preventDefault();
  const values = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v.trim()]));
  change(save[e.target.dataset.form](values));
});
document.addEventListener('change', async e => {
  if (e.target.name === 'convSubject') { pages.convSubject = e.target.value; render(); }
  if (e.target.name === 'convPeriod') { pages.convPeriod = +e.target.value; render(); }
  if (e.target.dataset.preset !== undefined) {
    const input = e.target.nextElementSibling;
    input.hidden = e.target.value !== 'custom';
    if (!input.hidden) input.focus(); else input.value = e.target.value;
  }
  if (e.target.id === 'classPick') { classId = e.target.value; editing = null; render(); }
  if (e.target.name === 'subjectId') { pages.subject = e.target.value; editing = null; render(); }
  if (e.target.id === 'restore') {
    try {
      const next = check(JSON.parse(await e.target.files[0].text()));
      if (!confirm('Replace all current data with this backup?')) return;
      localStorage.setItem(KEY, JSON.stringify(next)); data = next; locked = false; render(); toast('Backup restored.');
    } catch (err) { toast(err.message); }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'search') e.target.parentNode.querySelectorAll('tr').forEach((r, i) => r.hidden = i > 0 && !r.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
});
addEventListener('hashchange', () => { editing = null; render(); });
try { const saved = localStorage.getItem(KEY); if (saved) data = check(JSON.parse(saved)); }
catch { locked = true; toast('Saved data could not be read. It has not been changed.'); }
render();
