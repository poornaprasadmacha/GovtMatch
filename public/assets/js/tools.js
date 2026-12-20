/**
 * GovtMatch — Client Controller for SEO Public Tools (/tools/*)
 * Pure client-side calculators (zero PII stored, instant execution).
 */

import { esc } from './utils.js?v=20261230c';

function parseIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return Number.isNaN(dt.getTime()) ? null : { y, m, d, dt };
}

function calculateExactAgeDiff(dobStr, cutoffStr) {
  const dob = parseIsoDate(dobStr);
  const cut = parseIsoDate(cutoffStr);
  if (!dob || !cut) return null;
  if (dob.dt > cut.dt) return { error: 'Date of birth cannot be after the cut-off date.' };

  let years = cut.y - dob.y;
  let months = cut.m - dob.m;
  let days = cut.d - dob.d;

  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(cut.y, cut.m - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}

function mergeDateIntervals(intervals) {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  const merged = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = merged[merged.length - 1];
    if (cur.startMs <= last.endMs) {
      if (cur.endMs > last.endMs) last.endMs = cur.endMs;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

export function initPublicTools() {
  const widget = document.querySelector('[data-tool-widget]');
  if (!widget) return;
  const slug = widget.dataset.toolWidget;
  const out = document.getElementById('t-calc-result');

  // Pre-fill cutoff from URL query if passed from job details page
  const qp = new URLSearchParams(window.location.search);
  const cutoffInput = document.getElementById('t-cutoff');
  if (cutoffInput && qp.get('cutoff')) cutoffInput.value = qp.get('cutoff');

  if (slug === 'age-calculator' || slug === 'cutoff-age-calculator') {
    const calc = () => {
      const dob = document.getElementById('t-dob')?.value;
      const cutoff = document.getElementById('t-cutoff')?.value;
      const minAge = Number(document.getElementById('t-min-age')?.value || 0);
      const maxAge = Number(document.getElementById('t-max-age')?.value || 0);
      const relax = Math.max(0, Number(document.getElementById('t-relax')?.value || 0));
      const res = calculateExactAgeDiff(dob, cutoff);
      if (!res || res.error) {
        out.innerHTML = `<span style="color:var(--error);font-weight:600;">${esc(res?.error || 'Enter valid dates.')}</span>`;
        return;
      }
      const effectiveMax = maxAge > 0 ? maxAge + relax : 0;
      const meetsMin = !minAge || res.years >= minAge;
      const meetsMax = !effectiveMax || res.years < effectiveMax || (res.years === effectiveMax && res.months === 0 && res.days === 0);
      const badge = meetsMin && meetsMax
        ? '<span class="badge badge--success">Within Age Limit</span>'
        : '<span class="badge badge--error">Outside Configured Limit</span>';
      out.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-size:1rem;color:var(--navy);">Exact Age: ${res.years} years, ${res.months} months, ${res.days} days</strong>
          ${minAge || maxAge ? badge : ''}
        </div>
        <div style="font-size:0.8125rem;color:var(--text-secondary);">
          Evaluated as on <strong>${esc(cutoff)}</strong>${effectiveMax ? ` &middot; Effective Upper Limit: <strong>${effectiveMax} years</strong> (${maxAge} + ${relax} relaxation)` : ''}.
        </div>`;
    };
    document.getElementById('t-calc-btn')?.addEventListener('click', calc);
    calc();
  } else if (slug === 'exam-marks-calculator' || slug === 'negative-marking-calculator') {
    const calc = () => {
      const total = Math.max(1, Number(document.getElementById('t-total-q')?.value || 0));
      const correct = Math.max(0, Number(document.getElementById('t-correct')?.value || 0));
      const wrong = Math.max(0, Number(document.getElementById('t-wrong')?.value || 0));
      const pos = Math.max(0, Number(document.getElementById('t-marks-pos')?.value || 0));
      const ratio = Math.max(0, Number(document.getElementById('t-neg-ratio')?.value || 0));
      const gross = correct * pos;
      const penalty = wrong * pos * ratio;
      const net = gross - penalty;
      const maxTotal = total * pos;
      const pct = maxTotal > 0 ? ((net / maxTotal) * 100).toFixed(2) : '0.00';
      const attempted = correct + wrong;
      const acc = attempted > 0 ? ((correct / attempted) * 100).toFixed(1) : '0.0';
      out.innerHTML = `
        <div style="font-size:1rem;font-weight:700;color:var(--navy);margin-bottom:4px;">Net Score: ${net.toFixed(2)} / ${maxTotal.toFixed(2)} (${pct}%)</div>
        <div style="font-size:0.8125rem;color:var(--text-secondary);">
          Positive: <strong>+${gross.toFixed(2)}</strong> &middot; Deduction: <strong>-${penalty.toFixed(2)}</strong> &middot; Accuracy: <strong>${acc}%</strong>
        </div>`;
    };
    document.getElementById('t-marks-btn')?.addEventListener('click', calc);
    calc();
  } else if (slug === 'experience-calculator' || slug === 'post-qualification-experience-calculator') {
    const rowsEl = document.getElementById('t-exp-rows');
    document.getElementById('t-add-exp-btn')?.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'grid-2 exp-row';
      row.style.gap = '10px';
      row.innerHTML = `
        <div class="form-group"><label class="form-label">Start Date</label><input type="date" class="form-control t-exp-start"></div>
        <div class="form-group"><label class="form-label">End Date</label><input type="date" class="form-control t-exp-end"></div>`;
      rowsEl?.appendChild(row);
    });

    const calc = () => {
      const qualDate = parseIsoDate(document.getElementById('t-qual-date')?.value);
      const intervals = [];
      document.querySelectorAll('.exp-row').forEach((row) => {
        const s = parseIsoDate(row.querySelector('.t-exp-start')?.value);
        const e = parseIsoDate(row.querySelector('.t-exp-end')?.value);
        if (!s || !e || e.dt < s.dt) return;
        let startMs = s.dt.getTime();
        if (qualDate && qualDate.dt.getTime() > startMs) startMs = qualDate.dt.getTime();
        const endMs = e.dt.getTime();
        if (endMs > startMs) intervals.push({ startMs, endMs });
      });
      const merged = mergeDateIntervals(intervals);
      const totalDays = merged.reduce((sum, it) => sum + Math.round((it.endMs - it.startMs) / 86400000), 0);
      const years = Math.floor(totalDays / 365);
      const remDays = totalDays % 365;
      const months = Math.floor(remDays / 30);
      const days = remDays % 30;
      out.innerHTML = `
        <div style="font-size:1rem;font-weight:700;color:var(--navy);margin-bottom:4px;">Total Experience: ${years} years, ${months} months, ${days} days (${totalDays} days)</div>
        <div style="font-size:0.8125rem;color:var(--text-secondary);">Merged <strong>${intervals.length}</strong> entries into <strong>${merged.length}</strong> non-overlapping period(s).</div>`;
    };
    document.getElementById('t-exp-btn')?.addEventListener('click', calc);
    calc();
  } else if (slug === 'salary-calculator') {
    const PAY_LEVEL_BASIC = {
      '1': 18000, '2': 19900, '3': 21700, '4': 25500, '5': 29200,
      '6': 35400, '7': 44900, '8': 47600, '9': 53100, '10': 56100,
      '11': 67700, '12': 78800, '13': 123100,
    };
    const levelSel = document.getElementById('t-pay-level');
    const basicInput = document.getElementById('t-basic-pay');
    levelSel?.addEventListener('change', () => {
      const preset = PAY_LEVEL_BASIC[levelSel.value];
      if (preset && basicInput) basicInput.value = String(preset);
      calc();
    });
    const calc = () => {
      const basic = Math.max(0, Number(basicInput?.value || 0));
      const daPct = Math.max(0, Number(document.getElementById('t-da-pct')?.value || 0));
      const hraPct = Math.max(0, Number(document.getElementById('t-hra-pct')?.value || 0));
      const ta = Math.max(0, Number(document.getElementById('t-ta-amt')?.value || 0));
      const daAmt = Math.round((basic * daPct) / 100);
      const hraAmt = Math.round((basic * hraPct) / 100);
      const gross = basic + daAmt + hraAmt + ta;
      const nps = Math.round(((basic + daAmt) * 10) / 100);
      const netEst = Math.max(0, gross - nps);
      out.innerHTML = `
        <div style="font-size:1rem;font-weight:700;color:var(--navy);margin-bottom:4px;">Estimated Gross Pay: &#8377;${gross.toLocaleString('en-IN')}/month</div>
        <div style="font-size:0.8125rem;color:var(--text-secondary);">
          Basic: <strong>&#8377;${basic.toLocaleString('en-IN')}</strong> &middot; DA (${daPct}%): <strong>&#8377;${daAmt.toLocaleString('en-IN')}</strong> &middot; HRA (${hraPct}%): <strong>&#8377;${hraAmt.toLocaleString('en-IN')}</strong> &middot; TA: <strong>&#8377;${ta.toLocaleString('en-IN')}</strong> &middot; Est. After 10% NPS: <strong>&#8377;${netEst.toLocaleString('en-IN')}</strong>
        </div>`;
    };
    document.getElementById('t-salary-btn')?.addEventListener('click', calc);
    calc();
  } else if (slug === 'eligibility-checker' || slug === 'qualification-job-finder') {
    document.getElementById('t-finder-btn')?.addEventListener('click', () => {
      const qSlug = document.getElementById('t-qual-pick')?.value;
      const sSlug = document.getElementById('t-scope-pick')?.value;
      if (qSlug) window.location.href = `/jobs/qualification/${encodeURIComponent(qSlug)}`;
      else if (sSlug) window.location.href = `/jobs/${encodeURIComponent(sSlug)}`;
      else window.location.href = '/jobs';
    });
  }
}
