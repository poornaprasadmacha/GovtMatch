import { apiRequest } from './api.js?v=20261217h';
import { getCachedUserHint } from './auth.js?v=20261217h';
import { mountPublicShell, mountUserShell } from './components.js?v=20261217h';
import { logoutUser, requireUserSession } from './auth.js?v=20261217h';
import { esc, showToast } from './utils.js?v=20261217h';
import { analyzeLocalResponseSheet } from './offline-response-sheet.js?v=20261219a';

const ACCESS_KEY = 'gm_exam_access_v1';
let session = { authenticated: false, user: null };
let currentResult = null;
let currentRank = null;
let selectedTab = 'overview';
let rankTimer = null;

const $ = (id) => document.getElementById(id);
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const showNumber = (value, decimals = 2) => value === null || value === undefined || !Number.isFinite(Number(value)) ? '—' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: decimals });

export async function initScoreAnalyzer() {
  mountPublicShell({ activePath: '/marks-calculator', user: getCachedUserHint() });
  const queryTab = new URLSearchParams(window.location.search).get('tab');
  if (['overview','sections','rank','analysis'].includes(queryTab)) selectedTab = queryTab;
  $('choose-response-file').addEventListener('click', () => $('response-file').click());
  $('response-file').addEventListener('change', () => {
    const file = $('response-file').files?.[0];
    $('response-file-name').textContent = file ? file.name : 'Private, on-device analysis';
    $('ranking-consent').disabled = Boolean(file);
    if (file) { $('ranking-consent').checked = false; $('response-url').value = ''; $('analyzer-form-status').textContent = 'Ready to analyze privately in this browser. Offline results do not include rank.'; }
  });
  $('response-url').addEventListener('input', () => {
    if ($('response-url').value.trim()) {
      $('response-file').value = '';
      $('response-file-name').textContent = 'Private, on-device analysis';
      let publicDigiAlm = false;
      try { publicDigiAlm = new URL($('response-url').value).hostname === 'cdn.digialm.com'; } catch {}
      $('ranking-consent').disabled = publicDigiAlm;
      if (publicDigiAlm) {
        $('ranking-consent').checked = false;
        $('analyzer-form-status').textContent = 'DigiAlm links show answer counts in your browser. Marks and rank need an exam setup and participant data.';
      }
    }
  });
  bindAnalyzerForm();
  bindResultTabs();
  bindScorecardActions();
  const pendingId = sessionStorage.getItem('gm_exam_open_id');
  if (pendingId) {
    sessionStorage.removeItem('gm_exam_open_id');
    await openSavedResult(pendingId);
  }
}

function bindAnalyzerForm() {
  $('paste-url-btn').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard access is unavailable. Paste the link into the field.');
      $('response-url').value = await navigator.clipboard.readText();
      $('response-url').dispatchEvent(new Event('input'));
      $('response-file').value = '';
      $('response-file-name').textContent = 'Private, on-device analysis';
      $('response-url').focus();
    } catch (err) { showToast(err.message || 'Could not read the clipboard.', 'error'); }
  });
  $('analyzer-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = $('response-file').files?.[0];
    const responseUrl = $('response-url').value.trim();
    if (!file && !responseUrl) { showToast('Choose a response sheet file or paste its link.', 'error'); $('response-url').focus(); return; }
    if (!file && $('ranking-consent').checked && !$('category-select').value) { showToast('Choose your category to use category rank comparisons.', 'error'); $('category-select').focus(); return; }
    const button = $('calculate-score-btn');
    button.disabled = true;
    button.textContent = 'Analyzing…';
    $('analyzer-form-status').textContent = file ? 'Reading your downloaded response sheet on this device…' : 'Checking the response sheet against approved exam settings…';
    try {
      let data;
      if (file) {
        data = await analyzeLocalResponseSheet(file);
        data.metadata.category = $('category-select').value;
        $('analyzer-form-status').textContent = 'Offline answer breakdown ready. Your file was not uploaded.';
      } else {
        let isDigiAlm = false;
        try { const url = new URL(responseUrl); isDigiAlm = url.hostname === 'cdn.digialm.com' && /^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname); } catch {}
        if (isDigiAlm) {
          const response = await fetch('/api/exam-analysis/sheet-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ response_sheet_url: responseUrl }) });
          if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            throw new Error(error.message || `DigiAlm preview returned HTTP ${response.status}.`);
          }
          const html = await response.text();
          data = await analyzeLocalResponseSheet(new File([html], 'DigiAlm-response.html', { type: 'text/html' }));
        } else {
          const response = await apiRequest('/api/exam-analysis/analyze-auto', {
            method: 'POST',
            body: JSON.stringify({ response_sheet_url: responseUrl, category: $('category-select').value, ranking_consent: $('ranking-consent').checked }),
          });
          data = response.data;
        }
        data.metadata = { ...(data.metadata || {}), category: $('category-select').value };
        $('analyzer-form-status').textContent = 'Response sheet analyzed.';
      }
      setCurrentResult(data);
      $('analyzer-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      const message = err.message || 'Could not analyze this response sheet.';
      showToast(message, 'error');
      $('analyzer-form-status').textContent = file
        ? message
        : `${message} If the database is unavailable, choose the downloaded HTML response sheet for private on-device answer counts.`;
    } finally {
      button.disabled = false;
      button.textContent = 'Analyze response sheet';
    }
  });
}

function setCurrentResult(result) {
  currentResult = result;
  currentRank = null;
  if (result.submission_id && result.access_token) {
    try { const tokens=JSON.parse(sessionStorage.getItem(ACCESS_KEY)||'{}'); tokens[result.submission_id]=result.access_token; sessionStorage.setItem(ACCESS_KEY,JSON.stringify(Object.fromEntries(Object.entries(tokens).slice(-20)))); } catch {}
  }
  if (result.submission_id && result.exam_instance_id) {
    try { sessionStorage.setItem(`${ACCESS_KEY}:last:${result.exam_instance_id}`,result.submission_id); } catch {}
  }
  $('analyzer-result').hidden = false;
  $('result-title').textContent = result.exam?.exam_name || 'Score analysis';
  $('result-meta').textContent = [result.exam?.recruitment_year, result.exam?.stage, result.metadata?.discipline_name, result.metadata?.exam_date, result.metadata?.shift_name, result.metadata?.exam_time, result.metadata?.category ? `Category ${result.metadata.category}` : '', result.answer_key_version?.version_label, result.answer_key_version?.status].filter(Boolean).join(' | ');
  const status = result.verification?.status || result.score?.verification_status || 'NEEDS_VERIFICATION';
  $('result-verification').textContent = status === 'VERIFIED'
    ? `Verified against a ${result.answer_key_version?.status || 'published'} answer key and configured marking scheme.`
    : status === 'OFFLINE_ANALYSIS' ? 'Answer counts were read from the response sheet. CBT marks need the exam marking scheme and rank needs participant data.'
    : status === 'MANUAL_UNVERIFIED' ? 'Personal estimate only. Manual results are not verified or ranked.'
      : status === 'NEEDS_ANSWER_KEY' ? 'Response data parsed, but an approved answer key is not available. No final score is shown.'
        : 'Some response data needs verification. Unresolved answers are not counted as wrong.';
  if (result.verification?.rank_unavailable_reason && status !== 'MANUAL_UNVERIFIED') $('result-verification').textContent += ` ${result.verification.rank_unavailable_reason}`;
  $('withdraw-rank-btn').hidden = !result.privacy?.ranking_consent;
  $('save-score-btn').hidden = !result.persisted || result.privacy?.saved_to_account || !session.authenticated;
  const deleteButton=$('delete-score-btn');
  if(deleteButton) deleteButton.hidden=!result.persisted;
  renderCurrentTab();
}

function bindResultTabs() {
  document.querySelectorAll('.analyzer-tab').forEach((button) => button.addEventListener('click', () => {
    selectedTab = button.dataset.tab;
    document.querySelectorAll('.analyzer-tab').forEach((tab) => tab.setAttribute('aria-selected', String(tab === button)));
    renderCurrentTab();
  }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && rankTimer) { clearInterval(rankTimer); rankTimer = null; }
    else if (document.visibilityState === 'visible' && selectedTab === 'rank') scheduleRankRefresh();
  });
}

function renderCurrentTab() {
  if (!currentResult) return;
  document.querySelectorAll('.analyzer-tab').forEach((button) => button.setAttribute('aria-selected', String(button.dataset.tab === selectedTab)));
  const panel = $('result-tab-panel');
  if (rankTimer) { clearInterval(rankTimer); rankTimer = null; }
  if (selectedTab === 'overview') panel.innerHTML = currentResult.offline ? renderOfflineOverview(currentResult.score) : renderOverview(currentResult.score);
  else if (selectedTab === 'sections') panel.innerHTML = currentResult.offline ? renderOfflineSections(currentResult.score.sections || []) : renderSections(currentResult.score.sections || []);
  else if (selectedTab === 'rank') {
    panel.innerHTML = `<div class="analyzer-actions"><button id="refresh-rank-btn" class="btn btn--secondary btn--sm" type="button" ${currentResult.submission_id && currentResult.privacy?.ranking_consent ? '' : 'disabled'}>Refresh Rank</button><span class="analyzer-disclaimer">${currentRank?.last_updated ? `Last updated ${esc(new Date(currentRank.last_updated).toLocaleString())}` : 'Rank is calculated from the latest verified participant pool.'}</span></div><div id="rank-content" style="margin-top:10px;"></div>`;
    $('refresh-rank-btn')?.addEventListener('click', loadRank);
    if (currentResult.submission_id && currentResult.privacy?.ranking_consent) { loadRank(); scheduleRankRefresh(); }
    else $('rank-content').innerHTML = `<p class="analyzer-offline-note">${currentResult.offline ? 'Ranking needs a live connection and verified participant data. Your category is shown with this result but never used to guess a rank.' : 'Rank requires a verified answer key, an approved candidate identifier and separate consent.'}</p>`;
  } else panel.innerHTML = currentResult.offline
    ? '<p class="analyzer-offline-note">Offline analysis shows answer counts only. Score comparisons need a published marking scheme and verified participant data.</p>'
    : renderAnalysis(currentResult.score, currentRank);
}

function renderScoringScheme(scheme = {}) {
  const base=scheme.default||scheme;
  const statements=[`Correct answer: +${base.marks_per_correct??scheme.marks_per_correct??1}`,`Incorrect answer: −${base.negative_marking??scheme.negative_marking??0}`,`Final rounding: ${scheme.display_decimals??2} decimal places`];
  const sections=Object.entries(scheme.sections||{}).map(([name,item])=>`${name}: +${item.marks_per_correct??base.marks_per_correct??1} / −${item.negative_marking??base.negative_marking??0}`);
  return [...statements,...sections].map((line)=>`<span class="analyzer-scheme-item">${esc(line)}</span>`).join('');
}

function renderOverview(score = {}) {
  const total = number(score.total_questions);
  const counts = [number(score.correct_count), number(score.incorrect_count), number(score.unattempted_count), number(score.unresolved_count)];
  const colors = ['#15803D','#B91C1C','#94A3B8','#B45309'];
  const radius = 44; const circumference = 2*Math.PI*radius;
  let offset = 0;
  const rings = counts.map((count,index) => {
    const length = total ? circumference * count/total : 0;
    const ring = `<circle cx="60" cy="60" r="${radius}" fill="none" stroke="${colors[index]}" stroke-width="13" stroke-dasharray="${length} ${circumference-length}" stroke-dashoffset="${-offset}" transform="rotate(-90 60 60)"></circle>`;
    offset += length;
    return ring;
  }).join('');
  const metrics = [['Correct',score.correct_count],['Incorrect',score.incorrect_count],['Unattempted',score.unattempted_count],['Accuracy',score.accuracy === null ? '—' : `${showNumber(score.accuracy)}%`]];
  return `<div class="analyzer-stats">${metrics.map(([label,value])=>`<div class="analyzer-stat"><div class="analyzer-stat__label">${esc(label)}</div><div class="analyzer-stat__value">${esc(value ?? 0)}</div></div>`).join('')}</div>
    <div class="analyzer-overview" style="margin-top:12px;"><svg class="analyzer-donut" viewBox="0 0 120 120" role="img" aria-label="Response distribution chart">${rings}<text x="60" y="56" text-anchor="middle" font-size="12" font-weight="700" fill="#102A43">${esc(showNumber(score.raw_score))}</text><text x="60" y="72" text-anchor="middle" font-size="7" fill="#64748B">of ${esc(showNumber(score.maximum_score))}</text></svg>
    <div class="analyzer-legend">${[['Correct',counts[0],''],['Incorrect',counts[1],'--wrong'],['Unattempted',counts[2],'--blank'],['Unresolved',counts[3],'--unknown']].map(([label,value,mod])=>`<div class="analyzer-legend__item"><span class="analyzer-legend__name"><i class="analyzer-legend__dot ${mod}"></i>${label}</span><strong>${value}</strong></div>`).join('')}</div></div>
    <div class="analyzer-table-wrap"><table class="analyzer-table"><tbody><tr><th>Attempted</th><td>${esc(score.attempted_count ?? 0)} / ${esc(total)}</td><th>Attempt rate</th><td>${score.attempt_percentage == null ? '—' : `${esc(showNumber(score.attempt_percentage))}%`}</td></tr><tr><th>Positive marks</th><td>${esc(showNumber(score.positive_marks))}</td><th>Negative marks</th><td>${esc(showNumber(score.negative_marks))}</td></tr><tr><th>Bonus marks</th><td>${esc(showNumber(score.bonus_marks))}</td><th>Score</th><td><strong>${esc(showNumber(score.raw_score))} / ${esc(showNumber(score.maximum_score))}</strong></td></tr></tbody></table></div>
    <div class="analyzer-scheme" aria-label="Marking scheme used">${renderScoringScheme(score.scoring_scheme||{})}</div>`;
}

function renderOfflineOverview(score = {}) {
  const metrics = [
    ['Correct answers', score.correct_count],
    ['Incorrect answers', score.incorrect_count],
    ['Unanswered', score.unattempted_count],
    ['Needs checking', score.unresolved_count],
  ];
  return `<div class="analyzer-stats">${metrics.map(([label,value])=>`<div class="analyzer-stat"><div class="analyzer-stat__label">${esc(label)}</div><div class="analyzer-stat__value">${esc(value ?? 0)}</div></div>`).join('')}</div>
    <div class="analyzer-table-wrap" style="margin-top:12px"><table class="analyzer-table"><tbody><tr><th>Attempted</th><td>${esc(score.attempted_count ?? 0)} / ${esc(score.total_questions ?? 0)}</td><th>Accuracy</th><td>${esc(showNumber(score.accuracy))}%</td></tr></tbody></table></div>
    <p class="analyzer-offline-note"><strong>Offline result:</strong> these are answer counts, not CBT marks. The exam’s marking scheme and live participant data are needed for marks and category rank.</p>`;
}

function renderOfflineSections(sections = []) {
  if (!sections.length) return '<p class="analyzer-disclaimer">This response sheet did not provide section labels.</p>';
  return `<div class="analyzer-section-list">${sections.map((section)=>`<article class="analyzer-section-card"><strong>${esc(section.section_name)}</strong><div class="analyzer-section-card__stats"><span>Total ${esc(section.total_questions)}</span><span>Correct ${esc(section.correct_count)}</span><span>Wrong ${esc(section.incorrect_count)}</span><span>Blank ${esc(section.unattempted_count)}</span><span>Needs checking ${esc(section.unresolved_count)}</span><span>Accuracy ${esc(showNumber(section.accuracy))}%</span></div></article>`).join('')}</div>`;
}

function renderSections(sections) {
  if (!sections.length) return '<p class="analyzer-disclaimer">Section details are unavailable for manual estimates or incomplete response sheets.</p>';
  const sorted = [...sections].sort((a,b)=>number(b.accuracy)-number(a.accuracy));
  const strongest = sorted[0]?.section_name; const weakest = sorted[sorted.length-1]?.section_name;
  return `<div class="analyzer-section-list">${sections.map((section)=>`<details class="analyzer-section-card"><summary>${esc(section.section_name)} · ${esc(showNumber(section.raw_score))}/${esc(showNumber(section.maximum_score))}</summary><div class="analyzer-section-card__stats"><span>Total ${esc(section.total_questions)}</span><span>Correct ${esc(section.correct_count)}</span><span>Wrong ${esc(section.incorrect_count)}</span><span>Blank ${esc(section.unattempted_count)}</span><span>Accuracy ${esc(showNumber(section.accuracy))}%</span><span>Positive ${esc(showNumber(section.positive_marks))}</span><span>Penalty ${esc(showNumber(section.negative_marks))}</span><span>Unresolved ${esc(section.unresolved_count)}</span></div><div class="analyzer-progress" aria-label="Section accuracy"><div class="analyzer-progress__fill" style="width:${Math.max(0,Math.min(100,number(section.accuracy)))}%"></div></div><p class="analyzer-disclaimer" style="margin-top:8px;">${section.section_name===strongest?'Strongest section. ':''}${section.section_name===weakest?'Lowest accuracy section. ':''}${section.wrong_question_numbers?.length?`Incorrect question numbers: ${esc(section.wrong_question_numbers.join(', '))}. `:''}${section.unattempted_question_numbers?.length?`Unattempted: ${esc(section.unattempted_question_numbers.join(', '))}.`:''}</p></details>`).join('')}</div>`;
}

async function loadRank() {
  const target = $('rank-content');
  if (!target || !currentResult?.submission_id) return;
  target.innerHTML = '<p class="analyzer-disclaimer" role="status">Refreshing participant ranking…</p>';
  try {
    const token = readAccessToken(currentResult.submission_id);
    const response = await apiRequest(`/api/exam-analysis/${encodeURIComponent(currentResult.submission_id)}/rank`, { headers: token ? { 'X-Exam-Access-Token': token } : {} });
    currentRank = response.data;
    if (!currentRank.available) {
      target.innerHTML = `<p class="analyzer-key-note">${esc(currentRank.message || currentRank.reason || 'Rank is not available for this result yet.')}</p>`;
      return;
    }
    const shiftRankLabel = currentRank.shift_percentile == null
      ? 'Shift rank'
      : `Shift rank · ${showNumber(currentRank.shift_percentile)}% shift percentile`;
    target.innerHTML = `<div class="analyzer-rank-grid"><div class="analyzer-rank-card"><strong>${esc(currentRank.overall_rank)} / ${esc(currentRank.participant_count)}</strong><span>Comparable-pool rank</span></div><div class="analyzer-rank-card"><strong>${esc(showNumber(currentRank.percentile))}%</strong><span>Participant percentile <abbr title="Cumulative distribution: participants at or below your score divided by eligible participants.">(?)</abbr></span></div><div class="analyzer-rank-card"><strong>${currentRank.shift_rank?`${esc(currentRank.shift_rank)} / ${esc(currentRank.shift_participant_count)}`:'—'}</strong><span>${esc(shiftRankLabel)}</span></div><div class="analyzer-rank-card"><strong>${currentRank.movement===null?'—':currentRank.movement>0?`↑ ${currentRank.movement}`:currentRank.movement<0?`↓ ${Math.abs(currentRank.movement)}`:'No change'}</strong><span>Rank movement</span></div></div><p class="analyzer-disclaimer" style="margin-top:8px;">${esc(currentRank.disclaimer)}</p><p class="analyzer-disclaimer">${esc(currentRank.rank_basis)} Percentile method: ${esc(currentRank.percentile_method)}</p>`;
  } catch (err) { target.innerHTML = `<p class="alert alert--error" role="alert">${esc(err.message || 'Rank could not be refreshed.')}</p>`; }
  if (currentRank?.available) target.insertAdjacentHTML('beforeend', renderSubgroupRanks(currentRank) + renderHistogram(currentRank.histogram || []) + renderRankHistory(currentRank.rank_history || []));
}

function renderSubgroupRanks(rank) {
  const items = [['Category rank',rank.category_rank],['Horizontal category rank',rank.horizontal_category_rank]].filter(([,item])=>item?.available&&item.rank);
  if (!items.length) return '';
  return `<div class="analyzer-rank-grid" style="margin-top:8px;">${items.map(([label,item])=>`<div class="analyzer-rank-card"><strong>${esc(item.rank)} / ${esc(item.participant_count)}</strong><span>${esc(label)}</span></div>`).join('')}</div>`;
}

function renderHistogram(items) {
  if (!items.length) return '';
  const max=Math.max(1,...items.map((item)=>number(item.participant_count)));
  return `<section class="analyzer-chart" aria-label="Participant score distribution"><h3>Participant score distribution</h3><div class="analyzer-histogram">${items.map((item)=>`<div class="analyzer-histogram__bar" title="${esc(item.score_range)}: ${esc(item.participant_count)} candidates"><span style="height:${Math.max(3,number(item.participant_count)/max*100)}%"></span></div>`).join('')}</div><div class="analyzer-chart__caption"><span>${esc(items[0].score_range)}</span><span>${esc(items[items.length-1].score_range)}</span></div></section>`;
}

function renderRankHistory(items) {
  if (items.length<2) return '';
  const ranks=items.map((item)=>number(item.overall_rank)); const min=Math.min(...ranks); const range=Math.max(1,Math.max(...ranks)-min);
  const points=ranks.map((rank,index)=>`${index/(ranks.length-1)*100},${8+(rank-min)/range*34}`).join(' ');
  return `<section class="analyzer-chart" aria-label="Rank history"><h3>Rank history</h3><svg viewBox="0 0 100 52" role="img" aria-label="Rank history line chart"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="analyzer-chart__caption"><span>Earlier</span><span>Rank ${esc(ranks[ranks.length-1])} latest</span></div></section>`;
}

function scheduleRankRefresh() {
  if (rankTimer || document.visibilityState === 'hidden') return;
  rankTimer = setInterval(() => { if (selectedTab === 'rank' && document.visibilityState === 'visible') loadRank(); }, 45000);
}

function renderAnalysis(score, rank) {
  if (!rank?.available) return '<p class="analyzer-disclaimer">Comparison statistics appear when the verified participant pool reaches its configured minimum.</p>';
  const stats = rank.statistics || {};
  const average = number(stats.average_score);
  const candidate = number(score.raw_score);
  const width = average > 0 ? Math.max(2,Math.min(100,candidate/average*50)) : 0;
  return `<div class="analyzer-stats">${[['Average',stats.average_score],['Median',stats.median_score],['Std. deviation',stats.standard_deviation],['Top 10% threshold',stats.top_ten_percent_threshold],['Highest score',stats.highest_score],['Lowest score',stats.lowest_score],['Scored higher',stats.higher_count],['Equal scores',stats.equal_count]].map(([label,value])=>`<div class="analyzer-stat"><div class="analyzer-stat__label">${label}</div><div class="analyzer-stat__value">${esc(showNumber(value))}</div></div>`).join('')}</div><div class="analyzer-panel" style="margin-top:10px;"><strong>Score compared with participant average</strong><div class="analyzer-progress" style="height:10px;margin-top:8px;"><div class="analyzer-progress__fill" style="width:${width}%"></div></div><p class="analyzer-disclaimer" style="margin-top:6px;">Your score: ${esc(showNumber(score.raw_score))} · Pool average: ${esc(showNumber(average))}</p></div>`;
}

function bindScorecardActions() {
  $('print-scorecard').addEventListener('click', () => window.print());
  $('download-scorecard').addEventListener('click', downloadPdfScorecard);
  $('share-scorecard')?.addEventListener('click', async () => {
    if (!currentResult) return;
    const summary = currentResult.offline
      ? `${currentResult.exam?.exam_name || 'CBT response sheet'}: ${currentResult.score?.correct_count || 0} correct, ${currentResult.score?.incorrect_count || 0} incorrect, ${currentResult.score?.unattempted_count || 0} unanswered. Marks and rank were not estimated offline. Unofficial analysis by GovtMatch.`
      : `${currentResult.exam?.exam_name || 'CBT Score'}: ${showNumber(currentResult.score?.raw_score)} / ${showNumber(currentResult.score?.maximum_score)} marks. ${currentResult.score?.correct_count || 0} correct, ${currentResult.score?.incorrect_count || 0} incorrect. ${currentRank?.available ? `GovtMatch participant rank ${currentRank.overall_rank} / ${currentRank.participant_count}.` : ''} Unofficial analysis by GovtMatch.`;
    try {
      if (navigator.share) await navigator.share({ title: 'My GovtMatch score summary', text: summary });
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(summary); showToast('Private details were excluded. Summary copied.', 'success'); }
      else showToast(summary, 'success');
    } catch (err) { if (err?.name !== 'AbortError') showToast('Could not share this summary.', 'error'); }
  });
  $('save-score-btn').addEventListener('click', async () => {
    if (!currentResult?.submission_id) return;
    try {
      const token = readAccessToken(currentResult.submission_id);
      await apiRequest('/api/exam-analysis/save', { method: 'POST', headers: token ? { 'X-Exam-Access-Token': token } : {}, body: JSON.stringify({ submission_id: currentResult.submission_id }) });
      currentResult.privacy.saved_to_account = true;
      $('save-score-btn').hidden = true;
      showToast('Score saved.', 'success');
    } catch (err) { showToast(err.message, 'error'); }
  });
  $('withdraw-rank-btn').addEventListener('click', async () => {
    if (!currentResult?.submission_id || !confirm('Withdraw this score from participant rankings?')) return;
    try {
      const token = readAccessToken(currentResult.submission_id);
      await apiRequest(`/api/exam-analysis/${encodeURIComponent(currentResult.submission_id)}/withdraw`, { method: 'POST', headers: token ? { 'X-Exam-Access-Token': token } : {} });
      currentResult.privacy.ranking_consent = false;
      $('withdraw-rank-btn').hidden = true;
      showToast('Ranking consent withdrawn.', 'success');
      if (selectedTab === 'rank') renderCurrentTab();
    } catch (err) { showToast(err.message, 'error'); }
  });
  $('delete-score-btn')?.addEventListener('click',async()=>{
    if(!currentResult?.submission_id||!confirm('Permanently delete this result? If you joined rankings, it will also be removed from the participant pool.'))return;
    try{
      const id=currentResult.submission_id;const token=readAccessToken(id);
      await apiRequest(`/api/exam-analysis/${encodeURIComponent(id)}`,{method:'DELETE',headers:token?{'X-Exam-Access-Token':token}:{}});
      try{const tokens=JSON.parse(sessionStorage.getItem(ACCESS_KEY)||'{}');delete tokens[id];sessionStorage.setItem(ACCESS_KEY,JSON.stringify(tokens));}catch{}
      currentResult=null;$('analyzer-result').hidden=true;showToast('Result deleted.','success');
    }catch(err){showToast(err.message||'Could not delete this result.','error');}
  });
}

function readAccessToken(id) {
  try { return JSON.parse(sessionStorage.getItem(ACCESS_KEY) || '{}')[id] || ''; } catch { return ''; }
}

async function openSavedResult(id) {
  try {
    const token = readAccessToken(id);
    const response = await apiRequest(`/api/exam-analysis/${encodeURIComponent(id)}`, { headers: token ? { 'X-Exam-Access-Token': token } : {} });
    const data = response.data;
    data.persisted = true;
    data.privacy = { ranking_consent: data.ranking_consent, saved_to_account: data.saved_to_account };
    setCurrentResult(data);
    selectedTab = 'overview';
  } catch (err) { showToast(err.message || 'Could not open this saved score.', 'error'); }
}

function downloadPdfScorecard() {
  if (!currentResult) return;
  const score = currentResult.score || {};
  const lines = [
    'Unofficial CBT scorecard',
    currentResult.exam?.exam_name || 'Exam analysis',
    `Cycle: ${currentResult.exam?.recruitment_year || 'Not specified'}  Stage: ${currentResult.exam?.stage || 'Not specified'}`,
    `Post / discipline: ${currentResult.metadata?.discipline_name || 'Not specified'}`,
    `Exam date: ${currentResult.metadata?.exam_date || 'Not specified'}`,
    `Exam shift: ${currentResult.metadata?.shift_name || currentResult.metadata?.exam_time || 'Not specified'}`,
    currentResult.offline ? 'Raw marks: Not calculated offline; no marking scheme was available.' : `Raw marks: ${showNumber(score.raw_score)} / ${showNumber(score.maximum_score)}`,
    `Correct: ${score.correct_count ?? 0}  Incorrect: ${score.incorrect_count ?? 0}  Unattempted: ${score.unattempted_count ?? 0}`,
    `Positive: ${showNumber(score.positive_marks)}  Negative: ${showNumber(score.negative_marks)}  Bonus: ${showNumber(score.bonus_marks)}`,
    `Accuracy: ${score.accuracy == null ? 'Not available' : `${showNumber(score.accuracy)}%`}`,
    `Key status: ${currentResult.answer_key_version?.status || 'Not available'}  Verification: ${score.verification_status || 'Not verified'}`,
    `Rank: ${currentRank?.available ? `${currentRank.overall_rank} / ${currentRank.participant_count}` : 'Not available'}`,
    `Percentile: ${currentRank?.available ? `${showNumber(currentRank.percentile)}%` : 'Not available'}`,
    `Analysis timestamp: ${new Date().toLocaleString()}`,
    'This is an unofficial analysis. Verify official answer keys and results with the examination authority.',
    ...(score.sections || []).flatMap((section) => [`Section: ${section.section_name}`, `Score ${showNumber(section.raw_score)} / ${showNumber(section.maximum_score)}; accuracy ${showNumber(section.accuracy)}%; correct ${section.correct_count}; incorrect ${section.incorrect_count}; unattempted ${section.unattempted_count}`]),
  ];
  const pdf = makeTextPdf(lines);
  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'govtmatch-unofficial-scorecard.pdf'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function makeTextPdf(lines) {
  const safe = lines.map((line) => String(line).normalize('NFKD').replace(/[^\x20-\x7E]/g,'').replace(/([\\()])/g,'\\$1').slice(0, 110));
  const textLines = safe.map((line,index) => `${index ? 'T*' : ''}(${line}) Tj`).join('\n');
  const commands = [
    'q','0.027 0.498 0.506 RG','2 w','50 780 m','545 780 l','S','Q',
    'BT','/F1 20 Tf','0.063 0.165 0.263 rg','50 798 Td','(GovtMatch) Tj','/F1 9 Tf','0.392 0.455 0.545 rg','0 -16 Td','(Score and Rank Analyzer) Tj','ET',
    '0.89 0.91 0.94 RG','1 w','50 50 495 720 re','S',
    'BT','/F1 10 Tf','0.063 0.165 0.263 rg','62 752 Td','13 TL',textLines,'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`,
  ];
  let output='%PDF-1.4\n'; const offsets=[0];
  objects.forEach((object,index)=>{ offsets.push(output.length); output+=`${index+1} 0 obj\n${object}\nendobj\n`; });
  const xref=output.length; output+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach((offset)=>{ output+=`${String(offset).padStart(10,'0')} 00000 n \n`; });
  output+=`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return output;
}

// A saved result id is kept in session storage rather than a public URL.
window.addEventListener('govtmatch:open-exam-score', (event) => openSavedResult(event.detail?.submissionId));

export async function initMyExamScores() {
  const session = await requireUserSession();
  if (!session) return;
  mountUserShell({ activePage: 'exam-scores', user: session.user, onLogout: () => logoutUser() });
  const root = $('exam-scores-root');
  try {
    const [scores, subscriptions] = await Promise.all([
      apiRequest('/api/user/exam-analysis'),
      apiRequest('/api/exam-analysis/subscriptions'),
    ]);
    const list = scores.data || [];
    const subs = (subscriptions.data || []).filter((item)=>item.active);
    root.innerHTML = `<section class="analyzer-panel"><div class="analyzer-result__header"><div><h2>Saved scorecards</h2><p class="analyzer-disclaimer">Your private results and the latest rank samples.</p></div><a class="btn btn--primary btn--sm" href="/marks-calculator/">Analyze a response sheet</a></div>${list.length?`<div class="analyzer-saved-list">${list.map((item)=>`<article class="analyzer-saved-card"><div><strong>${esc(item.exam_name)}</strong><div class="analyzer-disclaimer">${esc(item.recruitment_year)} ${item.stage?`· ${esc(item.stage)}`:''} · ${esc(new Date(item.submitted_at).toLocaleDateString())}</div></div><div class="analyzer-saved-card__score">${esc(showNumber(item.raw_score))} / ${esc(showNumber(item.maximum_score))}</div><div class="analyzer-actions"><button type="button" class="btn btn--secondary btn--sm" data-open-score="${esc(item.submission_id)}">Open</button><button type="button" class="btn btn--ghost btn--sm" data-withdraw-score="${esc(item.submission_id)}" ${item.ranking_consent?'':'hidden'}>Withdraw rank</button><button type="button" class="btn btn--ghost btn--sm" data-delete-score="${esc(item.submission_id)}">Delete</button></div></article>`).join('')}</div>`:'<p class="analyzer-disclaimer">No saved scorecards yet. A score is saved only when you choose that option.</p>'}</section><section class="analyzer-panel" style="margin-top:12px"><h2>Answer key email updates</h2><p class="analyzer-disclaimer">These emails require your separate opt-in. You can stop them at any time.</p>${subs.length?subs.map((item)=>`<label class="checkbox-label analyzer-subscription"><input type="checkbox" data-subscription-instance="${esc(item.exam_instance_id)}" checked><span>${esc(item.exam_name)} · ${esc(item.recruitment_year)}${item.stage?` · ${esc(item.stage)}`:''}</span></label>`).join(''):'<p class="analyzer-disclaimer">You are not subscribed to answer-key email updates.</p>'}</section>`;
    root.querySelectorAll('[data-open-score]').forEach((button)=>button.addEventListener('click',()=>{
      sessionStorage.setItem('gm_exam_open_id',button.dataset.openScore); window.location.href='/marks-calculator/';
    }));
    root.querySelectorAll('[data-delete-score]').forEach((button)=>button.addEventListener('click',async()=>{
      if(!confirm('Permanently delete this saved scorecard? If it is in participant rankings, it will also be removed from that pool.')) return;
      try { await apiRequest(`/api/exam-analysis/${encodeURIComponent(button.dataset.deleteScore)}`,{method:'DELETE'}); showToast('Scorecard deleted.','success'); window.location.reload(); }
      catch(err){showToast(err.message||'Could not delete this scorecard.','error');}
    }));
    root.querySelectorAll('[data-withdraw-score]').forEach((button)=>button.addEventListener('click',async()=>{
      if(!confirm('Remove this score from anonymous participant rankings?')) return;
      try { await apiRequest(`/api/exam-analysis/${encodeURIComponent(button.dataset.withdrawScore)}/withdraw`,{method:'POST'}); showToast('Ranking consent withdrawn.','success'); window.location.reload(); }
      catch(err){showToast(err.message||'Could not withdraw ranking consent.','error');}
    }));
    root.querySelectorAll('[data-subscription-instance]').forEach((input)=>input.addEventListener('change',async()=>{
      input.disabled=true;
      try { await apiRequest('/api/exam-analysis/subscriptions',{method:'POST',body:JSON.stringify({exam_instance_id:input.dataset.subscriptionInstance,active:input.checked})}); showToast(input.checked?'Answer key emails enabled.':'Answer key emails stopped.','success'); if(!input.checked) input.closest('label').remove(); }
      catch(err){input.checked=!input.checked;showToast(err.message||'Could not update this preference.','error');}
      finally{input.disabled=false;}
    }));
  } catch (err) { root.innerHTML = `<div class="alert alert--error">${esc(err.message||'Could not load My Exam Scores.')}</div>`; }
}
