import { esc, showToast } from './utils.js?v=20261231a';
import { apiRequest } from './api.js?v=20261231a';

const STORAGE_PREFIX = 'gm:analysis:v2:';
const ANALYSIS_SPARKLE_SVG = '<svg class="analysis-card__sparkle" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="gm-sparkle-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#027F81"/><stop offset="100%" stop-color="#102A43"/></linearGradient></defs><path fill="url(#gm-sparkle-grad)" d="M10.5 2 12.6 8.4 19 10.5 12.6 12.6 10.5 19 8.4 12.6 2 10.5 8.4 8.4 10.5 2Zm8.5 12 .9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9.9-2.6Z"/></svg>';
const CHEVRON_UP_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
const TICK_SVG = '<svg class="analysis-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><defs><linearGradient id="gm-tick-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#027F81"/><stop offset="100%" stop-color="#15803D"/></linearGradient></defs><path d="M13.2 4.3 6.5 11 3 7.5" fill="none" stroke="url(#gm-tick-grad)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CROSS_SVG = '<svg class="analysis-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><defs><linearGradient id="gm-cross-grad" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#B91C1C"/><stop offset="100%" stop-color="#7F1D1D"/></linearGradient></defs><path d="M4.5 4.5l7 7m0-7-7 7" fill="none" stroke="url(#gm-cross-grad)" stroke-width="2" stroke-linecap="round"/></svg>';
const SELECT_CHEVRON_SVG = '<svg class="analysis-card__select-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const INFO_SVG = '<svg class="analysis-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 7v4m0-6.2v.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';

function storageKey(userId, jobId) {
  return userId && jobId ? `${STORAGE_PREFIX}${userId}:${jobId}` : '';
}

export function readLocalAnalysis(userId, jobId) {
  const key = storageKey(userId, jobId);
  if (!key) return null;
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.evaluation ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalAnalysis(userId, jobId, evaluation) {
  const key = storageKey(userId, jobId);
  if (!key || !evaluation) return;
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify({
      saved_at: Date.now(),
      evaluation,
    }));
  } catch {}
}

export function clearAllLocalAnalyses() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    for (let i = ls.length - 1; i >= 0; i--) {
      const k = ls.key(i);
      if (k && k.startsWith('gm:analysis:')) ls.removeItem(k);
    }
  } catch {}
}

function statusVisual(status) {
  if (status === 'PASSED') return { cls: 'pass', icon: TICK_SVG };
  if (status === 'FAILED') return { cls: 'fail', icon: CROSS_SVG };
  if (status === 'MISSING_INFO') return { cls: 'missing', icon: INFO_SVG };
  return { cls: 'review', icon: INFO_SVG };
}

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry',
];

function getInlineFixMeta(row) {
  const lbl = displayLabel(row.criterion);
  const reason = String(row.reason || '');
  const status = String(row.status || '');
  if (row.cert_prompt || getCertPromptMeta(row)) return null;
  if (lbl === 'Qualification' && /check\s+passing\s+date|passing\s+date\s+missing|completion\s+date/i.test(reason)) {
    return { kind: 'passing_date', hint: reason };
  }
  if (lbl === 'Qualification' && (status === 'MISSING_INFO' || /check\s+.*(?:percentage|marks|cgpa)/i.test(reason)) && /percentage|marks|cgpa/i.test(reason)) {
    return { kind: 'percentage', hint: reason };
  }
  if (lbl === 'Age' && (status === 'MISSING_INFO' || /add\s+your\s+date\s+of\s+birth|dob\s+missing|date\s+of\s+birth\s+is\s+missing/i.test(reason))) {
    return { kind: 'dob', hint: reason };
  }
  if (lbl === 'Domicile' && (status === 'MISSING_INFO' || /add\s+.*domicile|domicile.*missing/i.test(reason))) {
    return { kind: 'domicile', hint: reason };
  }
  if (lbl === 'Category' && status === 'MISSING_INFO') {
    return { kind: 'category', hint: reason };
  }
  if (lbl === 'Experience' && (status === 'MISSING_INFO' || /add\s+.*experience|experience.*missing/i.test(reason))) {
    return { kind: 'experience', hint: reason };
  }
  return null;
}

function renderInlineFixHtml(fix, rowIdx) {
  if (!fix) return '';
  if (fix.kind === 'passing_date') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="passing_date" data-fix-hint="${esc(fix.hint || '')}">
        <form class="inline-fix__form" data-fix-form>
          <span class="inline-fix__label">Passing date:</span>
          <input class="inline-fix__input" type="date" name="completion_date" required aria-label="Qualification passing date">
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
          <a href="/onboarding?step=1" class="cert-mini-link">Profile</a>
        </form>
      </div>
    `;
  }
  if (fix.kind === 'percentage') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="percentage" data-fix-hint="${esc(fix.hint || '')}">
        <form class="inline-fix__form" data-fix-form>
          <span class="inline-fix__label">Marks (%):</span>
          <input class="inline-fix__input" type="number" name="percentage" min="0" max="100" step="0.01" required placeholder="e.g. 72.5" aria-label="Percentage marks">
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
          <a href="/onboarding?step=1" class="cert-mini-link">Profile</a>
        </form>
      </div>
    `;
  }
  if (fix.kind === 'dob') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="dob">
        <form class="inline-fix__form" data-fix-form>
          <span class="inline-fix__label">Date of birth:</span>
          <input class="inline-fix__input" type="date" name="date_of_birth" required aria-label="Date of birth">
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
          <a href="/onboarding?step=0" class="cert-mini-link">Profile</a>
        </form>
      </div>
    `;
  }
  if (fix.kind === 'domicile') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="domicile">
        <form class="inline-fix__form" data-fix-form>
          <span class="inline-fix__label">Domicile state:</span>
          <select class="inline-fix__input" name="domicile_state" required aria-label="Domicile state">
            <option value="">Select state</option>
            ${INDIAN_STATES.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('')}
          </select>
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
        </form>
      </div>
    `;
  }
  if (fix.kind === 'category') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="category">
        <form class="inline-fix__form" data-fix-form>
          <span class="inline-fix__label">Category:</span>
          <select class="inline-fix__input" name="category" required aria-label="Category">
            <option value="">Select category</option>
            <option value="UR">UR / General</option>
            <option value="EWS">EWS</option>
            <option value="OBC-NCL">OBC-NCL</option>
            <option value="SC">SC</option>
            <option value="ST">ST</option>
          </select>
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
        </form>
      </div>
    `;
  }
  if (fix.kind === 'experience') {
    return `
      <div class="inline-fix" data-inline-fix="${rowIdx}" data-fix-kind="experience">
        <div class="cert-mini-prompt__ask">
          <span>Have relevant work experience?</span>
          <span class="cert-mini-prompt__btns">
            <button type="button" class="cert-mini-btn cert-mini-btn--yes" data-exp-yes>Yes</button>
            <button type="button" class="cert-mini-btn" data-exp-no>No (Fresher)</button>
          </span>
        </div>
        <form class="inline-fix__form inline-fix__exp-grid" data-fix-form hidden>
          <input class="inline-fix__input" type="text" name="organisation" required placeholder="Organisation" aria-label="Organisation">
          <input class="inline-fix__input" type="text" name="designation" required placeholder="Role / Title" aria-label="Job title">
          <input class="inline-fix__input" type="date" name="start_date" required aria-label="Start date">
          <input class="inline-fix__input" type="date" name="end_date" aria-label="End date">
          <button type="submit" class="btn btn--primary btn--sm">Save</button>
          <a href="/onboarding?step=2" class="cert-mini-link">Profile</a>
        </form>
      </div>
    `;
  }
  return '';
}

function actionLink(row) {
  const criterion = String(row.criterion || '');
  const reason = String(row.reason || '');
  if (row.cert_prompt || getCertPromptMeta(row) || getInlineFixMeta(row)) return '';
  if (row.status !== 'MISSING_INFO' && !/missing|add your/i.test(reason)) return '';
  if (/age/i.test(criterion)) return '<a href="/onboarding?step=0">Add DOB</a>';
  if (/experience/i.test(criterion)) return '<a href="/onboarding?step=2">Update work</a>';
  if (/education|qualification|course|branch/i.test(criterion)) return '<a href="/onboarding?step=1">Add education</a>';
  return '<a href="/onboarding?step=0">Update profile</a>';
}

function getCertPromptMeta(row) {
  if (row.cert_prompt) return row.cert_prompt;
  if (row.status !== 'MISSING_INFO' && row.status !== 'FAILED') return null;
  const c = String(row.criterion || '');
  if (/gate\s*\/\s*net/i.test(c)) return { types: ['GATE', 'UGC-NET', 'CSIR-NET'], allows_2027: /2027/.test(row.reason || ''), label: 'GATE / UGC-NET' };
  if (/gate/i.test(c)) return { types: ['GATE'], allows_2027: /2027/.test(row.reason || ''), label: 'GATE' };
  if (/ugc[\s-]*net|\bnet\b|\bset\b/i.test(c)) return { types: ['UGC-NET', 'CSIR-NET', 'SET'], allows_2027: false, label: 'UGC-NET / SET' };
  if (/ctet|\btet\b/i.test(c)) return { types: ['CTET', 'TET'], allows_2027: false, label: 'CTET / TET' };
  return null;
}

function renderCertPromptHtml(prompt, rowIdx) {
  if (!prompt) return '';
  const types = Array.isArray(prompt.types) && prompt.types.length ? prompt.types : ['GATE'];
  const label = prompt.label || types.join(' / ');
  const hint2027 = prompt.allows_2027 ? ' (2027 allowed)' : '';
  const declaredNo = Boolean(prompt.declared_no);
  return `
    <div class="cert-mini-prompt" data-cert-prompt="${rowIdx}" data-cert-label="${esc(label)}" data-cert-types="${esc(types.join(','))}">
      ${declaredNo ? `
        <div class="cert-mini-prompt__ask">
          <span>Saved in profile: No ${esc(label)}.</span>
          <button type="button" class="cert-mini-btn cert-mini-btn--yes" data-cert-yes>Add ${esc(label)}</button>
        </div>
      ` : `
        <div class="cert-mini-prompt__ask">
          <span>Have a valid ${esc(label)}${esc(hint2027)}?</span>
          <span class="cert-mini-prompt__btns">
            <button type="button" class="cert-mini-btn cert-mini-btn--yes" data-cert-yes>Yes</button>
            <button type="button" class="cert-mini-btn" data-cert-no>No</button>
          </span>
        </div>
      `}
      <form class="cert-mini-form" data-cert-form hidden>
        <select class="cert-mini-input" name="cert_type" aria-label="Exam type">
          ${types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
        </select>
        <input class="cert-mini-input" name="cert_name" type="text" required placeholder="${esc(types[0])} paper / subject" aria-label="Paper or subject">
        <input class="cert-mini-input" name="cert_score" type="text" placeholder="${prompt.allows_2027 ? 'Score / 2026 or 2027' : 'Score / Year'}" aria-label="Score or year">
        <button type="submit" class="btn btn--primary btn--sm">Save</button>
        <a href="/onboarding?step=1" class="cert-mini-link">Profile</a>
      </form>
      <p class="cert-mini-note" data-cert-note hidden></p>
    </div>
  `;
}

function displayLabel(criterion) {
  if (['Education', 'Course and branch', 'Educational Qualification', 'Course requirements'].includes(criterion)) {
    return 'Qualification';
  }
  if (criterion === 'Departmental Eligibility') return 'Department';
  if (criterion === 'GATE Qualification') return 'GATE';
  if (criterion === 'Domicile & Citizenship') return 'Domicile';
  if (criterion === 'PwBD Disability Suitability') return 'PwBD';
  if (criterion === 'Gender Eligibility') return 'Gender';
  if (criterion === 'Language Proficiency') return 'Language';
  return criterion || 'Check';
}

const SKIP_CRITERIA = new Set(['Other conditions', 'Additional Conditions', 'Stream conditions']);
const PRIORITY_ORDER = new Map([
  ['Age', 1],
  ['Education', 2],
  ['Course and branch', 2],
  ['Educational Qualification', 2],
  ['Course requirements', 3],
  ['Experience', 4],
  ['Departmental Eligibility', 5],
  ['GATE Qualification', 6],
  ['Category', 7],
]);

function renderBulletsHtml(data, post) {
  const rawList = (post?.checks?.length ? post.checks : (data.rule_results || []))
    .filter((row) => !SKIP_CRITERIA.has(row.criterion));

  const seenLabels = new Set();
  const list = rawList
    .slice()
    .sort((a, b) => (PRIORITY_ORDER.get(a.criterion) || 20) - (PRIORITY_ORDER.get(b.criterion) || 20))
    .filter((row) => {
      const lbl = displayLabel(row.criterion);
      if (lbl === 'Domicile' && row.status === 'PASSED' && /no state domicile/i.test(row.reason || '')) return false;
      if (seenLabels.has(lbl)) return false;
      seenLabels.add(lbl);
      return true;
    });

  if (!list.length) {
    const fallback = data.applicable_qualification_pathway || data.explanation || 'Update your profile to view condition-by-condition checks.';
    return `<li class="review"><span class="analysis-ico-wrap">${INFO_SVG}</span><span>${esc(fallback)}</span></li>`;
  }

  return list.map((row, idx) => {
    const lbl = displayLabel(row.criterion);
    const { cls, icon } = statusVisual(row.status);
    let reason = String(row.reason || '').trim();
    if (lbl === 'Qualification' && row.status === 'PASSED' && data.applicable_qualification_pathway && !reason.includes(data.applicable_qualification_pathway)) {
      reason = data.applicable_qualification_pathway;
    }
    const link = actionLink(row);
    const promptHtml = renderCertPromptHtml(getCertPromptMeta(row), idx);
    const fixHtml = renderInlineFixHtml(getInlineFixMeta(row), idx);
    return `<li class="${cls}"><span class="analysis-ico-wrap">${icon}</span><span class="analysis-li-body"><strong>${esc(lbl)}:</strong> ${esc(reason)}${link ? ` ${link}` : ''}${promptHtml}${fixHtml}</span></li>`;
  }).join('');
}

function inlineVerdict(node, status, badgeClass, textPrefix = '') {
  if (!node) return;
  if (status === 'ELIGIBLE') {
    const cls = badgeClass === 'post-result' ? 'post-result pass' : `${badgeClass} ${badgeClass}--eligible`;
    node.innerHTML = `${textPrefix}<span class="${cls}">Eligible</span>`;
    node.hidden = false;
  } else if (status === 'NOT_ELIGIBLE') {
    const cls = badgeClass === 'post-result' ? 'post-result fail' : `${badgeClass} ${badgeClass}--not-eligible`;
    node.innerHTML = `${textPrefix}<span class="${cls}">Not eligible</span>`;
    node.hidden = false;
  } else {
    node.innerHTML = '';
    node.hidden = true;
  }
}

function applyStreamHighlights(root, rows = [], categories = [], ev = null, post = null) {
  const rowSet = new Set(rows);
  const catSet = new Set(categories);
  for (const el of root.querySelectorAll?.('[data-stream]') || []) {
    el.classList?.toggle?.('is-match', rowSet.has(el.dataset?.stream));
  }
  for (const el of root.querySelectorAll?.('[data-category]') || []) {
    el.classList?.toggle?.('is-match', catSet.has(el.dataset?.category));
  }
  // Static job page green highlighting: matched functional group, category column, fee & qualifying marks rows
  const matchedGroups = new Set();
  for (const r of rows) {
    const idx = String(r).split('-')[0];
    if (idx !== '') matchedGroups.add(idx);
  }
  for (const m of ev?.stream_matches || []) {
    if (m?.row != null) matchedGroups.add(String(m.row).split('-')[0]);
  }
  for (const tr of root.querySelectorAll?.('[data-group-idx]') || []) {
    const isHit = matchedGroups.has(String(tr.dataset?.groupIdx));
    tr.classList?.toggle?.('sj-row-match', isHit);
    const firstCell = tr.querySelector?.('td');
    if (firstCell) {
      let badge = firstCell.querySelector?.('.sj-match-badge');
      if (isHit && !badge) {
        badge = root.createElement?.('span') || document.createElement('span');
        badge.className = 'sj-match-badge';
        badge.textContent = 'Matched';
        firstCell.appendChild(badge);
      } else if (!isHit && badge) {
        badge.remove();
      }
    }
  }
  const catRow = (post?.checks || ev?.rule_results || []).find((c) => /category/i.test(String(c.criterion || '')));
  const catText = String(catRow?.reason || categories[0] || '').toUpperCase();
  const normCat = /\bSC\b/.test(catText) ? 'SC'
    : /\bST\b/.test(catText) ? 'ST'
      : /\bOBC/.test(catText) ? 'OBC_NCL'
        : /\bEWS\b/.test(catText) ? 'EWS'
          : /\bUR\b/.test(catText) ? 'UR' : '';
  if (normCat) {
    for (const el of root.querySelectorAll?.('[data-cat-col]') || []) {
      el.classList?.toggle?.('sj-col-match', el.dataset?.catCol === normCat);
    }
    const feeKey = (normCat === 'SC' || normCat === 'ST') ? 'SC_ST' : (normCat === 'OBC_NCL' || normCat === 'EWS') ? 'OBC_EWS' : 'UR';
    for (const el of root.querySelectorAll?.('[data-fee-group]') || []) {
      el.classList?.toggle?.('sj-row-match', el.dataset?.feeGroup === feeKey);
    }
    for (const el of root.querySelectorAll?.('[data-qual-group]') || []) {
      el.classList?.toggle?.('sj-row-match', el.dataset?.qualGroup === feeKey);
    }
  }
}

export function mountChecklist(box, ev, root = document, options = {}) {
  const userId = options.userId || '';
  const jobId = options.jobId || box?.dataset?.jobId || '';
  const isSiblingRoute = Boolean(options.sibling);
  if (userId && jobId && !ev.preview_only) writeLocalAnalysis(userId, jobId, ev);

  const heroVerdict = root.querySelector?.('[data-hero-verdict]');
  if (heroVerdict) {
    const hasLeadingText = Boolean(String(heroVerdict.previousSibling?.textContent || '').trim());
    inlineVerdict(heroVerdict, ev.overall_status, 'verdict-inline', hasLeadingText ? ' · ' : '');
    if (!heroVerdict.hidden && heroVerdict.parentElement) heroVerdict.parentElement.hidden = false;
  }

  for (const el of root.querySelectorAll?.('[data-sibling]') || []) {
    const hit = (ev.siblings || []).find((s) => s.slug === el.dataset.sibling);
    const label = el.querySelector?.('[data-verdict]') || el;
    if (hit) inlineVerdict(label, hit.status, 'post-result');
  }

  const posts = ev.posts || [];
  for (const el of root.querySelectorAll?.('[data-post]') || []) {
    const p = posts[Number(el.dataset.post)];
    const label = el.querySelector?.('[data-verdict]');
    if (label && p) inlineVerdict(label, p.status, 'post-result');
  }

  if (!box) return;
  box.classList?.remove?.('profile-checks');
  for (const link of root.querySelectorAll?.('[data-age-calc-link]') || []) {
    link.hidden = true;
  }

  const initialPost = Math.min(Math.max(0, Number(ev.selected_post || 0)), Math.max(0, posts.length - 1));
  box.innerHTML = `
    <div class="analysis-card">
      <button type="button" class="analysis-card__header" aria-expanded="true">
        <span class="analysis-card__brand">
          ${ANALYSIS_SPARKLE_SVG}
          <span class="analysis-card__title">Eligibility Analysis</span>
        </span>
        <span class="analysis-card__toggle" aria-hidden="true">${CHEVRON_UP_SVG}</span>
      </button>
      <div class="analysis-card__body">
        ${posts.length > 1 ? `
          <div class="analysis-card__post-pick">
            <label for="post-select">Post</label>
            <span class="analysis-card__select-wrap">
              <select id="post-select" class="analysis-card__select">${posts.map((p, i) => `<option value="${i}"${i === initialPost ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
              ${SELECT_CHEVRON_SVG}
            </span>
          </div>
        ` : ''}
        <ul class="analysis-card__list"></ul>
      </div>
    </div>
  `;

  const toggleBtn = box.querySelector('.analysis-card__header');
  const bodyEl = box.querySelector('.analysis-card__body');
  const listEl = box.querySelector('.analysis-card__list');

  toggleBtn?.addEventListener('click', () => {
    const expanded = toggleBtn.getAttribute('aria-expanded') === 'true';
    toggleBtn.setAttribute('aria-expanded', String(!expanded));
    if (bodyEl) bodyEl.hidden = expanded;
  });

  function bindCertPrompts() {
    for (const wrap of box.querySelectorAll?.('[data-cert-prompt]') || []) {
      const yesBtn = wrap.querySelector('[data-cert-yes]');
      const noBtn = wrap.querySelector('[data-cert-no]');
      const form = wrap.querySelector('[data-cert-form]');
      const note = wrap.querySelector('[data-cert-note]');
      const label = wrap.dataset.certLabel || 'exam';
      yesBtn?.addEventListener('click', () => {
        if (form) form.hidden = false;
        if (note) note.hidden = true;
      });
      noBtn?.addEventListener('click', async () => {
        if (form) form.hidden = true;
        if (noBtn) noBtn.disabled = true;
        if (yesBtn) yesBtn.disabled = true;
        const typesList = String(wrap.dataset.certTypes || 'GATE').split(',').map((t) => t.trim()).filter(Boolean);
        try {
          const profRes = await apiRequest('/api/user/profile');
          const prevOther = profRes?.data?.profile?.other_conditions || {};
          const prevDeclared = (prevOther && typeof prevOther.declared_missing === 'object' && prevOther.declared_missing) || {};
          const nextDeclared = { ...prevDeclared };
          for (const t of typesList) nextDeclared[t] = true;
          await apiRequest('/api/user/profile', {
            method: 'PUT',
            body: JSON.stringify({
              other_conditions: { ...prevOther, declared_missing: nextDeclared },
            }),
          });
          showToast(`Saved: No ${label} score.`, 'success');
          if (jobId) {
            const refreshed = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/eligibility`);
            if (refreshed?.data) {
              mountChecklist(box, refreshed.data, root, options);
              return;
            }
          }
          if (note) {
            note.textContent = `Not eligible — saved in your profile as no ${label}.`;
            note.hidden = false;
          }
        } catch (err) {
          showToast(err?.message || 'Could not update profile.', 'error');
          if (noBtn) noBtn.disabled = false;
          if (yesBtn) yesBtn.disabled = false;
        }
      });
      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const cType = String(fd.get('cert_type') || 'GATE');
        const cName = String(fd.get('cert_name') || '').trim();
        const cScore = String(fd.get('cert_score') || '').trim();
        if (!cName) return;
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          await apiRequest('/api/user/certifications', {
            method: 'POST',
            body: JSON.stringify({ certification_type: cType, certification_name: cName, paper: cName, score: cScore }),
          });
          showToast(`Added ${cType}: ${cName}.`, 'success');
          if (jobId) {
            const refreshed = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/eligibility`);
            if (refreshed?.data) {
              mountChecklist(box, refreshed.data, root, options);
              return;
            }
          }
          if (note) {
            note.textContent = `Saved ${cType}. Reload the page to refresh eligibility.`;
            note.hidden = false;
          }
          form.hidden = true;
        } catch (err) {
          showToast(err?.message || 'Could not save score. Please try again.', 'error');
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  function pickTargetQualification(quals, hint, field) {
    if (!Array.isArray(quals) || !quals.length) return null;
    const missing = quals.filter((q) => !q?.[field]);
    const pool = missing.length ? missing : quals;
    const h = String(hint || '').toLowerCase();
    const match = pool.find((q) => {
      const deg = String(q.degree_name || '').toLowerCase();
      const spec = String(q.specialisation || '').toLowerCase();
      const degOk = deg && h.includes(deg.replace(/[^a-z0-9]/g, '')) || (deg && h.includes(deg));
      const specToken = spec.split(/\s+/).find((w) => w.length >= 4);
      const specOk = specToken && h.includes(specToken);
      return degOk && specOk;
    }) || pool.find((q) => {
      const deg = String(q.degree_name || '').toLowerCase();
      const spec = String(q.specialisation || '').toLowerCase();
      const specToken = spec.split(/\s+/).find((w) => w.length >= 4);
      return (deg && h.includes(deg)) || (specToken && h.includes(specToken));
    });
    return match || pool[0];
  }

  async function refreshEligibility() {
    if (!jobId) return false;
    try {
      const freshProf = await apiRequest('/api/user/profile');
      if (freshProf?.data && userId) {
        const { writeLocalProfileBundle } = await import('./profile-cache.js?v=20261231a');
        writeLocalProfileBundle(userId, freshProf.data);
        if (options.jobRules?.job_id) {
          const { evaluateCandidateForJob } = await import('./eligibility-engine.min.js?v=20261231a');
          const bundle = freshProf.data;
          const isPremium = Boolean(options.isPremium || bundle?.subscription?.is_active);
          const localEv = evaluateCandidateForJob({
            userId,
            profile: bundle.profile || {},
            qualifications: bundle.qualifications || [],
            experience: bundle.experience || [],
            certifications: bundle.certifications || [],
            job: options.jobRules,
            eligibilityRules: options.jobRules.eligibility_rules || [],
            ageRelaxations: options.jobRules.age_relaxations || [],
          });
          if (localEv?.overall_status) {
            const payload = isPremium ? localEv : {
              job_id: options.jobRules.job_id,
              overall_status: localEv.overall_status,
              stream_matches: localEv.stream_matches,
              unlock_questions: localEv.unlock_questions || [],
              stage2_relevance_score: localEv.stage2_relevance_score || 0,
              posts: localEv.posts,
              selected_post: localEv.selected_post,
              preview_only: true,
            };
            mountChecklist(box, payload, root, { ...options, isPremium });
            return true;
          }
        }
      }
    } catch {}
    const refreshed = await apiRequest(`/api/jobs/${encodeURIComponent(jobId)}/eligibility`);
    if (refreshed?.data) {
      mountChecklist(box, refreshed.data, root, options);
      return true;
    }
    return false;
  }

  function bindInlineFixes() {
    for (const wrap of box.querySelectorAll?.('[data-inline-fix]') || []) {
      const kind = wrap.dataset.fixKind || '';
      const hint = wrap.dataset.fixHint || '';
      const form = wrap.querySelector('[data-fix-form]');
      const expYes = wrap.querySelector('[data-exp-yes]');
      const expNo = wrap.querySelector('[data-exp-no]');

      expYes?.addEventListener('click', () => {
        if (form) form.hidden = false;
      });
      expNo?.addEventListener('click', async () => {
        if (expNo) expNo.disabled = true;
        if (expYes) expYes.disabled = true;
        try {
          const profRes = await apiRequest('/api/user/profile');
          const prevOther = profRes?.data?.profile?.other_conditions || {};
          await apiRequest('/api/user/profile', {
            method: 'PUT',
            body: JSON.stringify({ other_conditions: { ...prevOther, declared_fresher: true } }),
          });
          showToast('Saved: No prior work experience (Fresher).', 'success');
          await refreshEligibility();
        } catch (err) {
          showToast(err?.message || 'Could not save experience status.', 'error');
          if (expNo) expNo.disabled = false;
          if (expYes) expYes.disabled = false;
        }
      });

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        try {
          if (kind === 'passing_date' || kind === 'percentage') {
            const profRes = await apiRequest('/api/user/profile');
            const quals = profRes?.data?.qualifications || [];
            const field = kind === 'passing_date' ? 'completion_date' : 'percentage';
            const target = pickTargetQualification(quals, hint, field);
            if (!target?.qualification_id) {
              showToast('Please add your qualification in Profile first.', 'error');
              return;
            }
            const nextVal = kind === 'passing_date'
              ? String(fd.get('completion_date') || '')
              : Number(fd.get('percentage'));
            if (!nextVal && nextVal !== 0) return;
            await apiRequest(`/api/user/qualifications/${encodeURIComponent(target.qualification_id)}`, {
              method: 'PUT',
              body: JSON.stringify({ ...target, [field]: nextVal }),
            });
            showToast(kind === 'passing_date' ? `Saved passing date for ${target.degree_name}.` : `Saved marks for ${target.degree_name}.`, 'success');
          } else if (kind === 'dob') {
            const dob = String(fd.get('date_of_birth') || '');
            if (!dob) return;
            await apiRequest('/api/user/profile', { method: 'PUT', body: JSON.stringify({ date_of_birth: dob }) });
            showToast('Saved date of birth.', 'success');
          } else if (kind === 'domicile') {
            const domicile = String(fd.get('domicile_state') || '');
            if (!domicile) return;
            await apiRequest('/api/user/profile', { method: 'PUT', body: JSON.stringify({ domicile_state: domicile }) });
            showToast(`Saved domicile: ${domicile}.`, 'success');
          } else if (kind === 'category') {
            const category = String(fd.get('category') || '');
            if (!category) return;
            await apiRequest('/api/user/profile', { method: 'PUT', body: JSON.stringify({ category, central_category: category }) });
            showToast(`Saved category: ${category}.`, 'success');
          } else if (kind === 'experience') {
            const organisation = String(fd.get('organisation') || '').trim();
            const designation = String(fd.get('designation') || '').trim();
            const start_date = String(fd.get('start_date') || '');
            const end_date = String(fd.get('end_date') || '');
            if (!organisation || !designation || !start_date) return;
            await apiRequest('/api/user/experience', {
              method: 'POST',
              body: JSON.stringify({ organisation, designation, start_date, end_date, currently_working: !end_date, employment_sector: 'Private', employment_type: 'Regular', full_time: true }),
            });
            showToast(`Added experience: ${designation}.`, 'success');
          }
          await refreshEligibility();
        } catch (err) {
          showToast(err?.message || 'Could not save details. Please try again.', 'error');
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  function showPost(index) {
    const post = posts[index] || posts[0];
    applyStreamHighlights(root, post?.rows || [], post?.categories || [], ev, post);
    if (listEl) {
      listEl.innerHTML = renderBulletsHtml(ev, post);
      bindCertPrompts();
      bindInlineFixes();
    }
    if (isSiblingRoute) return;
  }

  showPost(initialPost);
  box.querySelector('#post-select')?.addEventListener('change', (e) => showPost(Number(e.target.value)));
}
