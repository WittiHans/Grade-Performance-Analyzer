/* Pure grading logic: no page or storage access. */
const Grading = {
  // items: [{partId, score, total}] for one learner, subject and period
  // Examination components always stay 0-based
  isExam: part => /exam|periodical|quarterly assessment/i.test(part.name),
  baseFor: (part, bases = {}) => Grading.isExam(part) ? 0 : bases[part.id] ?? 0,
  convert: (percent, base) => base + percent * (100 - base) / 100,
  // bases: { partId: base value } for this subject and period
  compute(parts, items, bases) {
    const rows = parts.map(p => {
      const own = items.filter(i => i.partId === p.id);
      const score = own.reduce((s, i) => s + i.score, 0), total = own.reduce((s, i) => s + i.total, 0);
      const percent = total > 0 ? score / total * 100 : null;
      const base = Grading.baseFor(p, bases);
      const converted = percent === null ? null : Grading.convert(percent, base);
      return { ...p, score, total, percent, base, converted, points: converted === null ? null : converted * p.weight / 100 };
    });
    const complete = rows.every(r => r.weight === 0 || r.percent !== null);
    return { rows, initial: complete ? Math.round(rows.reduce((s, r) => s + (r.points || 0), 0) * 100) / 100 : null };
  },
  // Adjusted SY 2026-2027 table; custom is [[minimumInitial, grade], ...]
  transmute(initial, custom = []) {
    if (custom.length) return [...custom].sort((a, b) => b[0] - a[0]).find(r => initial >= r[0])?.[1] ?? null;
    if (initial >= 70) return Math.min(100, 75 + Math.floor((initial - 70) / 1.18 + 1e-9));
    let grade = 60;
    for (let k = 1; k <= 14; k++) if (initial >= Math.round((k * 70 / 15 + 0.01) * 100) / 100) grade++;
    return grade;
  },
  // Weighted mean of period grades; null until every period has one
  final(grades, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!(sum > 0) || grades.length !== weights.length || grades.includes(null)) return null;
    return Math.round(grades.reduce((s, g, i) => s + g * weights[i], 0) / sum + 1e-9);
  },
  weightsValid: parts => parts.length > 0 && parts.every(p => p.name && p.weight >= 0) &&
    Math.abs(parts.reduce((s, p) => s + p.weight, 0) - 100) < 0.001,
};
if (typeof module !== 'undefined') module.exports = Grading;
