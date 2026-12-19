import { mountPublicShell } from './components.js?v=20261226e';
import { getCachedUserHint } from './auth.js?v=20261217h';
import { analyzeLocalResponseSheet } from './offline-response-sheet.js?v=20261226b';
import { renderCbtScorecard, renderCbtRanking } from './cbt-scorecard.js?v=20261226b';
import { CBT_PROFILE_OPTIONS } from './cbt-profile-options.js?v=20261222a';

const $ = (id) => document.getElementById(id);

function mountProfileFields() {
  const form = $('cbt-form');
  const category = $('cbt-category').closest('.form-group');
  const grid = document.createElement('div');
  grid.className = 'cbt-profile-grid';
  category.before(grid);
  grid.append(category);
  const fields = [
    ['horizontal_category', 'Horizontal category', '', false],
    ['gender', 'Gender', 'Select gender', true],
    ['paper_language', 'Paper language', 'Select language (optional)', false],
    ['state', 'State / UT', 'Select state / UT', true],
  ];
  for (const [key, label, placeholder, required] of fields) {
    const group = document.createElement('div');
    group.className = 'form-group' + (key === 'state' ? ' cbt-profile-grid__state' : '');
    const caption = document.createElement('label');
    caption.className = 'form-label';
    caption.htmlFor = 'cbt-' + key;
    caption.textContent = label;
    const select = document.createElement('select');
    select.className = 'form-control';
    select.id = 'cbt-' + key;
    select.required = required;
    if (placeholder) select.append(new Option(placeholder, ''));
    for (const value of CBT_PROFILE_OPTIONS[key]) select.append(new Option(value, value));
    group.append(caption, select);
    grid.append(group);
  }
  const consent = document.createElement('label');
  consent.className = 'cbt-rank-consent';
  consent.hidden = true;
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.id = 'cbt-rank-consent';
  const text = document.createElement('span');
  text.textContent = 'Include my score and selections in community rankings';
  consent.append(checkbox, text);
  $('cbt-submit').before(consent);
  fetch('/api/exam-analysis/community-rank', { cache: 'no-store' })
    .then((response) => response.ok ? response.json() : null)
    .then((data) => { if (data?.data?.available) consent.hidden = false; })
    .catch(() => {});
  return () => ({
    category: $('cbt-category').value,
    horizontal_category: $('cbt-horizontal_category').value,
    gender: $('cbt-gender').value,
    paper_language: $('cbt-paper_language').value,
    state: $('cbt-state').value,
    participate: checkbox.checked && !consent.hidden,
  });
}

async function rankRequest(body) {
  const response = await fetch('/api/exam-analysis/community-rank', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Community rankings are currently unavailable.');
  return data.data;
}

export function initCbtCalculator() {
  mountPublicShell({ activePath: '/marks-calculator/', user: getCachedUserHint() });
  const getProfile = mountProfileFields();
  const input = $('cbt-url');
  const field = document.createElement('div');
  field.className = 'cbt-url-field';
  input.before(field);
  const paste = document.createElement('button');
  paste.type = 'button';
  paste.className = 'cbt-url-field__paste';
  paste.setAttribute('aria-label', 'Paste response sheet link');
  paste.title = 'Paste response sheet link';
  paste.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2"/><rect x="9" y="2" width="6" height="4" rx="1" fill="var(--bg-card)"/></svg>';
  field.append(input, paste);
  paste.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) input.value = text.trim();
      input.focus();
    } catch {
      input.focus();
      $('cbt-status').textContent = 'Paste the link into the field using your device’s paste command.';
    }
  });
  $('cbt-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('cbt-submit');
    const status = $('cbt-status');
    const result = $('cbt-result');
    result.hidden = true;
    button.disabled = true;
    status.textContent = 'Analyzing…';
    try {
      const link = new URL($('cbt-url').value.trim());
      if (link.protocol !== 'https:' || link.hostname !== 'cdn.digialm.com' || !/^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(link.pathname)) {
        throw new Error('Enter a supported DigiAlm response sheet link.');
      }
      const response = await fetch('/api/exam-analysis/sheet-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_sheet_url: link.toString() }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || 'The response sheet could not be retrieved. Please try again.');
      }
      const html = await response.text();
      const analysis = await analyzeLocalResponseSheet(new File([html], 'response.html', { type: 'text/html' }), { sourceUrl: link.toString() });
      const score = analysis.score;
      const profile = getProfile();
      renderCbtScorecard(result, score, profile.category, analysis.header);
      result.hidden = false;
      status.textContent = 'Scorecard ready.';
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const withdraw = () => rankRequest({ action: 'withdraw', response_sheet_url: link.toString() });
      if (profile.participate) {
        try {
          const ranking = await rankRequest({ action: 'join', response_sheet_url: link.toString(), profile, expected_score: score.correct_count });
          renderCbtRanking(result, ranking, withdraw);
          $('cbt-rank-consent').checked = false;
        } catch (error) {
          renderCbtRanking(result, { message: error.message, canWithdraw: true }, withdraw);
        }
      } else if (!$('cbt-rank-consent').closest('label').hidden) {
        renderCbtRanking(result, { canWithdraw: true }, withdraw);
      }
    } catch (error) {
      status.textContent = error.message || 'Could not analyze this response sheet.';
    } finally {
      button.disabled = false;
    }
  });
}
