import { mountPublicShell } from './components.js?v=20261217h';
import { getCachedUserHint } from './auth.js?v=20261217h';
import { analyzeLocalResponseSheet } from './offline-response-sheet.js?v=20261221a';
import { renderCbtScorecard } from './cbt-scorecard.js?v=20261221a';

const $ = (id) => document.getElementById(id);

export function initCbtCalculator() {
  mountPublicShell({ activePath: '/marks-calculator/', user: getCachedUserHint() });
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
      const analysis = await analyzeLocalResponseSheet(new File([html], 'response.html', { type: 'text/html' }));
      const score = analysis.score;
      renderCbtScorecard(result, score, $('cbt-category').value);
      result.hidden = false;
      status.textContent = 'Scorecard ready.';
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      status.textContent = error.message || 'Could not analyze this response sheet.';
    } finally {
      button.disabled = false;
    }
  });
}
