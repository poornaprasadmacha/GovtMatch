import { mountPublicShell } from './components.js?v=20261217h';
import { getCachedUserHint } from './auth.js?v=20261217h';
import { analyzeLocalResponseSheet } from './offline-response-sheet.js?v=20261220a';

const $ = (id) => document.getElementById(id);

export function initCbtCalculator() {
  mountPublicShell({ activePath: '/marks-calculator/', user: getCachedUserHint() });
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
      const metrics = [
        ['Total questions', score.total_questions],
        ['Attempted', score.attempted_count],
        ['Unanswered', score.unattempted_count],
        ['Correct', score.correct_count],
        ['Incorrect', score.incorrect_count],
        ['Total score', `${score.correct_count} / ${score.total_questions}`],
      ];
      if (score.unresolved_count) metrics.push(['Needs checking', score.unresolved_count]);
      $('cbt-metrics').replaceChildren(...metrics.map(([label, value]) => {
        const item = document.createElement('div');
        item.className = 'cbt-calculator__metric';
        const name = document.createElement('span');
        name.textContent = label;
        const number = document.createElement('strong');
        number.textContent = String(value);
        item.append(name, number);
        return item;
      }));
      result.querySelector('h2').textContent = `Your score · ${$('cbt-category').value}`;
      result.hidden = false;
      status.textContent = score.unresolved_count ? 'Some answers could not be checked. The score includes confirmed correct answers only.' : '';
      result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      status.textContent = error.message || 'Could not analyze this response sheet.';
    } finally {
      button.disabled = false;
    }
  });
}
