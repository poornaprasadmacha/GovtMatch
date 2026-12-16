/**
 * GovtMatch - Free Career Calculators & Quick Eligibility Checker
 */

import { getConfig } from './api.js';
import { getSessionState, getCachedUserHint } from './auth.js';
import { mountPublicShell } from './components.js';
import { calculateAgeSummary } from './eligibility.js';
import { esc } from './utils.js';

export async function initToolsPage() {
  mountPublicShell({ activePath: '/tools', user: getCachedUserHint() });
  getSessionState().then((s) => mountPublicShell({ activePath: '/tools', user: s.user })).catch(() => {});
  getConfig().catch(() => {});

  // 1. Age Calculator
  const cutoffInput = document.getElementById('ta-cutoff');
  if (cutoffInput && !cutoffInput.value) {
    cutoffInput.value = new Date().toISOString().slice(0, 10);
  }
  document.getElementById('tool-age-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const dob = document.getElementById('ta-dob')?.value;
    const cutoff = document.getElementById('ta-cutoff')?.value;
    const out = document.getElementById('ta-out');
    const age = calculateAgeSummary(dob, cutoff);
    if (!age || age.years < 0) {
      out.innerHTML = '<div class="alert alert--warning">Cut-off date must be after date of birth.</div>';
      return;
    }
    out.innerHTML = `<div class="alert alert--success"><strong>Exact Age:</strong> ${esc(age.years)} years, ${esc(age.months)} months, ${esc(age.days)} days</div>`;
  });

  // 2. Marks Calculator
  document.getElementById('tool-marks-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const obt = Number(document.getElementById('tm-obt')?.value);
    const max = Number(document.getElementById('tm-max')?.value);
    const out = document.getElementById('tm-out');
    if (!(max > 0) || obt < 0 || obt > max) {
      out.innerHTML = '<div class="alert alert--warning">Enter valid marks obtained and maximum marks.</div>';
      return;
    }
    const pct = ((obt / max) * 100).toFixed(2);
    out.innerHTML = `<div class="alert alert--success"><strong>Percentage:</strong> ${esc(pct)}%</div>`;
  });

  // 3. Experience Calculator (Merges overlapping intervals accurately)
  const expRows = document.getElementById('tool-exp-rows');
  document.getElementById('tool-add-exp')?.addEventListener('click', () => {
    expRows?.insertAdjacentHTML('beforeend', `
      <div class="form-row tool-exp-row" style="margin-bottom:6px;">
        <div class="form-group"><input type="date" class="form-control te-start" required></div>
        <div class="form-group"><input type="date" class="form-control te-end" required></div>
      </div>
    `);
  });

  document.getElementById('tool-exp-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const intervals = [];
    document.querySelectorAll('.tool-exp-row').forEach((row) => {
      const s = row.querySelector('.te-start')?.value;
      const en = row.querySelector('.te-end')?.value;
      if (s && en && en >= s) intervals.push([new Date(s).getTime(), new Date(en).getTime()]);
    });
    const out = document.getElementById('te-out');
    if (intervals.length === 0) {
      out.innerHTML = '<div class="alert alert--warning">Add at least one valid date range.</div>';
      return;
    }
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [intervals[0]];
    for (let i = 1; i < intervals.length; i++) {
      const last = merged[merged.length - 1];
      if (intervals[i][0] <= last[1]) last[1] = Math.max(last[1], intervals[i][1]);
      else merged.push(intervals[i]);
    }
    const totalDays = merged.reduce((sum, [a, b]) => sum + Math.round((b - a) / 86400000) + 1, 0);
    const years = Math.floor(totalDays / 365);
    const months = Math.floor((totalDays % 365) / 30);
    const days = (totalDays % 365) % 30;
    out.innerHTML = `<div class="alert alert--success"><strong>Net Non-Overlapping Experience:</strong> ${esc(years)} yrs, ${esc(months)} mos, ${esc(days)} days (${esc(totalDays)} days)</div>`;
  });

  // 4. Quick Eligibility Finder
  document.getElementById('tool-elig-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const params = new URLSearchParams();
    const q = document.getElementById('tel-qual')?.value;
    const age = document.getElementById('tel-age')?.value;
    if (q) params.set('qualification', q);
    if (age) params.set('age', age);
    window.location.href = `/jobs?${params.toString()}`;
  });
}
