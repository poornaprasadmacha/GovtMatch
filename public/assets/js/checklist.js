import { esc } from './utils.js?v=20261231a';

const ANALYSIS_PREFIX = 'gm_job_analysis_v1:';

function verdict(status) {
  if (status === 'ELIGIBLE') return '<span class="post-result pass">Eligible</span>';
  if (status === 'NOT_ELIGIBLE') return '<span class="post-result fail">Not eligible</span>';
  return '';
}

function inlineVerdict(status) {
  if (status === 'ELIGIBLE') return '<span class="verdict-inline verdict-inline--eligible">Eligible</span>';
  if (status === 'NOT_ELIGIBLE') return '<span class="verdict-inline verdict-inline--not-eligible">Not eligible</span>';
  return '';
}

function storageKey(userId, jobId) {
  if (!userId || !jobId) return '';
  return `${ANALYSIS_PREFIX}${userId}:${jobId}`;
}

export function readLocalAnalysis(userId, jobId) {
  const key = storageKey(userId, jobId);
  if (!key) return null;
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalAnalysis(userId, jobId, payload) {
  const key = storageKey(userId, jobId);
  if (!key) return;
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(payload));
  } catch {}
}

export function clearAllLocalAnalyses() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    for (let i = ls.length - 1; i >= 0; i--) {
      const k = ls.key(i);
      if (k && k.startsWith(ANALYSIS_PREFIX)) ls.removeItem(k);
    }
  } catch {}
}

function buildBullets(post, ev, totalPosts) {
  const bullets = [];
  const checks = Array.isArray(post?.checks) ? post.checks : [];
  const postLabel = totalPosts > 1 && post?.name ? ` for ${post.name}` : '';
  const failed = checks.find((c) => c.status === 'FAILED');
  const missing = checks.find((c) => c.status === 'MISSING_INFO');
  const verify = checks.find((c) => c.status === 'NEEDS_VERIFICATION');

  if (post?.status === 'ELIGIBLE') {
    const pathway = ev?.applicable_qualification_pathway ? ` via ${ev.applicable_qualification_pathway}` : '';
    bullets.push(`<li class="pass"><strong>Eligibility:</strong> Qualified${esc(postLabel)}${esc(pathway)}.</li>`);
  } else if (post?.status === 'NOT_ELIGIBLE') {
    bullets.push(`<li class="fail"><strong>Eligibility:</strong> Not eligible${esc(postLabel)}${failed?.reason ? ` — ${esc(failed.reason)}` : '.'}</li>`);
  } else if (missing) {
    const link = missing.criterion === 'Experience' ? '/onboarding?step=2' : '/profile';
    bullets.push(`<li class="missing"><strong>Profile incomplete:</strong> ${esc(missing.reason)} <a href="${link}">Update profile</a></li>`);
  } else if (verify) {
    bullets.push(`<li><strong>Check notice:</strong> ${esc(verify.reason)}</li>`);
  }

  for (const check of checks) {
    const { status, criterion, reason } = check;
    if (check === failed && post?.status === 'NOT_ELIGIBLE') continue;
    if (check === missing && post?.status !== 'ELIGIBLE' && post?.status !== 'NOT_ELIGIBLE') continue;
    if (check === verify && !missing && post?.status !== 'ELIGIBLE' && post?.status !== 'NOT_ELIGIBLE') continue;
    if (!reason) continue;
    const isMissing = status === 'MISSING_INFO';
    const cls = status === 'FAILED' ? 'fail' : isMissing ? 'missing' : '';
    const link = criterion === 'Experience' ? '/onboarding?step=2' : '/profile';
    bullets.push(
      `<li${cls ? ` class="${cls}"` : ''}><strong>${esc(criterion)}:</strong> ${esc(reason)}${isMissing ? ` <a href="${link}">Update profile</a>` : ''}</li>`
    );
  }
  return bullets.slice(0, 6);
}

const SPARKLE_SVG = `<svg class="analysis-card__sparkle" viewBox="0 0 24 24" aria-hidden="true">
  <defs><linearGradient id="gm-sparkle-grad" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#029597"/><stop offset="100%" stop-color="#102A43"/>
  </linearGradient></defs>
  <path fill="url(#gm-sparkle-grad)" d="M10.5 2.5L12.7 8.3L18.5 10.5L12.7 12.7L10.5 18.5L8.3 12.7L2.5 10.5L8.3 8.3L10.5 2.5ZM18.5 14L19.6 16.9L22.5 18L19.6 19.1L18.5 22L17.4 19.1L14.5 18L17.4 16.9L18.5 14Z"/>
</svg>`;

const CHEVRON_UP_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 15l-6-6-6 6"/></svg>`;
const THUMB_UP_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10v12"/><path d="M15 5.88L14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/></svg>`;
const THUMB_DOWN_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14V2"/><path d="M9 18.12L10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/></svg>`;
const FLAG_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>`;

export function mountChecklist(box, ev, root = document, options = {}) {
  if (!ev?.posts?.length || !box) return;
  const userId = String(options.userId || '');
  const jobId = String(options.jobId || box.dataset?.jobId || ev.job_id || '');
  const posts = ev.posts;

  // Update inline verdict right after metadata (e.g. "Banking · Contractual · Eligible")
  const heroVerdict = root.querySelector('[data-hero-verdict]');
  if (heroVerdict) {
    const inlineHtml = inlineVerdict(ev.overall_status);
    const metaEl = heroVerdict.parentElement;
    if (inlineHtml) {
      const hasPrefix = Boolean(heroVerdict.previousSibling?.textContent?.trim());
      heroVerdict.innerHTML = `${hasPrefix ? '<span class="notice-meta__sep" aria-hidden="true"> · </span>' : ''}${inlineHtml}`;
      heroVerdict.hidden = false;
      if (metaEl) metaEl.hidden = false;
    } else {
      heroVerdict.innerHTML = '';
      heroVerdict.hidden = true;
    }
  }

  for (const row of root.querySelectorAll('[data-sibling]')) {
    const sibling = ev.siblings?.find((s) => s.slug === row.dataset.sibling);
    const label = row.querySelector('[data-verdict]');
    if (label) label.innerHTML = verdict(sibling?.status);
    row.classList.toggle('post-qualified', sibling?.status === 'ELIGIBLE');
  }

  const savedState = readLocalAnalysis(userId, jobId);
  let expanded = savedState?.expanded !== false;
  let feedback = savedState?.feedback || '';
  const panelId = `analysis-panel-${String(jobId || 'job').replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const persist = () => {
    if (!userId || !jobId) return;
    writeLocalAnalysis(userId, jobId, {
      user_id: userId,
      job_id: jobId,
      expanded,
      feedback,
      updated_at: Date.now(),
      evaluation: {
        job_id: jobId,
        overall_status: ev.overall_status,
        applicable_qualification_pathway: ev.applicable_qualification_pathway || null,
        selected_post: ev.selected_post || 0,
        stream_matches: ev.stream_matches || [],
        siblings: ev.siblings || [],
        posts,
      },
    });
  };
  persist();

  box.classList.add('profile-checks');
  box.innerHTML = `
    <div class="analysis-card" data-analysis-card>
      <button type="button" class="analysis-card__header" aria-expanded="${expanded ? 'true' : 'false'}" aria-controls="${esc(panelId)}">
        <span class="analysis-card__brand">
          ${SPARKLE_SVG}
          <span class="analysis-card__title">Eligibility Analysis</span>
        </span>
        <span class="analysis-card__toggle" aria-hidden="true">${CHEVRON_UP_SVG}</span>
      </button>
      <div class="analysis-card__body" id="${esc(panelId)}"${expanded ? '' : ' hidden'}>
        ${posts.length > 1
          ? `<div class="analysis-card__post-pick"><label for="${esc(panelId)}-post">Post</label><select id="${esc(panelId)}-post" class="form-control">${posts.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select></div>`
          : ''}
        <ul class="analysis-card__list" aria-live="polite"></ul>
        <div class="analysis-card__footer">
          <span>Did this analysis help?</span>
          <div class="analysis-card__feedback">
            <button type="button" class="analysis-fb-btn" data-feedback="up" aria-label="Analysis was helpful" aria-pressed="${feedback === 'up' ? 'true' : 'false'}">${THUMB_UP_SVG}</button>
            <button type="button" class="analysis-fb-btn" data-feedback="down" aria-label="Analysis was not helpful" aria-pressed="${feedback === 'down' ? 'true' : 'false'}">${THUMB_DOWN_SVG}</button>
            <a class="analysis-fb-btn analysis-fb-btn--flag" href="/contact${jobId ? `?job_id=${encodeURIComponent(jobId)}` : ''}" aria-label="Report incorrect analysis" title="Report an issue">${FLAG_SVG}</a>
          </div>
        </div>
      </div>
    </div>`;

  const toggleBtn = box.querySelector('.analysis-card__header');
  const bodyEl = box.querySelector('.analysis-card__body');
  const listEl = box.querySelector('.analysis-card__list');
  const picker = box.querySelector('select');

  function setExpandedState(next) {
    expanded = Boolean(next);
    toggleBtn?.setAttribute('aria-expanded', String(expanded));
    if (bodyEl) bodyEl.hidden = !expanded;
    persist();
  }

  toggleBtn?.addEventListener('click', () => setExpandedState(!expanded));

  for (const fbBtn of box.querySelectorAll('.analysis-fb-btn[data-feedback]')) {
    fbBtn.addEventListener('click', () => {
      const val = fbBtn.dataset.feedback;
      feedback = feedback === val ? '' : val;
      for (const b of box.querySelectorAll('.analysis-fb-btn[data-feedback]')) {
        b.setAttribute('aria-pressed', String(b.dataset.feedback === feedback));
      }
      persist();
    });
  }

  function select(i) {
    const post = posts[i];
    if (!post) return;
    if (picker) picker.value = String(i);
    if (listEl) listEl.innerHTML = buildBullets(post, ev, posts.length).join('');
  }
  if (picker) picker.onchange = () => select(Number(picker.value));
  select(ev.selected_post || 0);

  const matches = new Set(posts.flatMap((p) => p.rows || []));
  for (const row of root.querySelectorAll('[data-stream]')) row.classList.toggle('is-match', matches.has(row.dataset.stream));
  for (const node of root.querySelectorAll('[data-post]')) {
    const i = Number(node.dataset.post);
    const post = posts[i];
    if (!post) continue;
    const label = node.querySelector('[data-verdict]');
    if (label) label.innerHTML = verdict(post.status);
    node.classList.toggle('post-qualified', post.status === 'ELIGIBLE');
    for (const cell of node.querySelectorAll('[data-category]')) {
      const hit = Number(cell.textContent) > 0 && post.categories.includes(cell.dataset.category);
      cell.classList.toggle('category-hit', hit);
      if (hit) cell.title = 'Open or matching category';
    }
    const exp = post.checks.find((c) => c.criterion === 'Experience');
    const field = node.querySelector('[data-work]');
    if (field && exp) field.classList.add('work-' + exp.status);
    const action = node.querySelector('[data-check-post]');
    if (action) {
      action.hidden = false;
      action.onclick = () => {
        setExpandedState(true);
        select(i);
        box.tabIndex = -1;
        box.focus();
        box.scrollIntoView({ block: 'start' });
      };
    }
  }
}
