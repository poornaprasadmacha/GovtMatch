import './search-choices.js?v=1';
import { mountPublicShell } from './components.js?v=20261231a';
import { getCachedUserHint, getSessionState } from './auth.js?v=20261231a';
import { analyzeLocalResponseSheet } from './offline-response-sheet.js?v=20261231a';
import { renderCbtScorecard } from './cbt-scorecard.js?v=20261231a';
import { findCalculator, isCompatibleCalculator, matchCalculator } from './answer-key-catalog.js?v=20261231a';
import { isDigiAlmSheetUrl } from './response-sheet-providers.js?v=20261231a';

async function readSheet(response) {
  const limit = 3 * 1024 * 1024;
  if (Number(response.headers.get('content-length') || 0) > limit) throw new Error('Response sheets must be 3 MB or smaller.');
  if (!response.body) throw new Error('The response sheet is empty.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Response sheets must be 3 MB or smaller.');
    }
    chunks.push(value);
  }
  return new Blob(chunks, { type: 'text/html' });
}

export function initAnswerKeyCalculator() {
  const fonts = document.createElement('link');
  fonts.rel = 'stylesheet';
  fonts.href = 'https://fonts.googleapis.com/css2?family=Aboreto&family=Inter:wght@400;500;600;700&display=swap';
  document.head.append(fonts);
  mountPublicShell({ activePath: window.location.pathname, user: getCachedUserHint() });
  getSessionState().then(({ user }) => mountPublicShell({ activePath: window.location.pathname, user }));
  const form = document.getElementById('cbt-form');
  if (!form) return;
  const button = document.getElementById('cbt-submit');
  const status = document.getElementById('cbt-status');
  const result = document.getElementById('cbt-result');
  const selected = findCalculator(form.dataset.exam || '');
  document.getElementById('cbt-paste')?.addEventListener('click', async () => {
    const input = document.getElementById('cbt-url');
    try {
      const value = await navigator.clipboard.readText();
      if (value.trim()) input.value = value.trim();
    } catch {
      status.textContent = 'Use your device’s paste command in the URL field.';
    }
    input.focus();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    result.hidden = true;
    button.disabled = true;
    status.textContent = 'Calculating marks…';
    try {
      const link = new URL(document.getElementById('cbt-url').value.trim());
      if (!isDigiAlmSheetUrl(link)) {
        throw new Error('Enter a supported public DigiAlm response sheet link.');
      }
      const response = await fetch('/api/exam-analysis/sheet-preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_sheet_url: link.toString() }), cache: 'no-store',
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || 'The response sheet could not be retrieved.');
      }
      const sheet = await readSheet(response);
      const analysis = await analyzeLocalResponseSheet(new File([sheet], 'response.html', { type: 'text/html' }), { sourceUrl: link.toString() });
      const header = analysis.header;
      const matched = matchCalculator(header);
      if (selected && (!isCompatibleCalculator(selected, header) || (matched && matched.path !== selected.path))) {
        throw new Error('This sheet appears to use a different exam or year. Open the general calculator or choose the matching exam page.');
      }
      renderCbtScorecard(result, analysis.score, document.getElementById('cbt-category').value, header, selected || matched || undefined);
      result.hidden = false;
      status.textContent = 'Scorecard ready.';
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      status.textContent = error.message || 'Could not analyze this response sheet.';
    } finally { button.disabled = false; }
  });
}

initAnswerKeyCalculator();
