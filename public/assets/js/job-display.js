// Presentation only. Keep the original notification text and identifiers intact.
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();

export function noticeFact(value) {
  const text = clean(value);
  if (/^(?:see the role requirements above|-|n\/a|unknown|null|not (?:available|specified|mentioned)(?: in (?:the )?(?:notification|notice))?|\d+ marks?|(?:check|see|refer to|as per) (?:the )?(?:official )?(?:notification|notice|pdf)(?: pdf)?|check experience in notice|source reference: official (?:pdf|portal notice))\.?$/i.test(text)) return '';
  return text;
}

export function updateLabel(job) {
  const title = clean(job.job_title);
  if (/\b(?:show[ -]cause notice|missed (?:their )?(?:dv|document verification)|rejection (?:list|and provisional eligibility)|list of (?:rejected|shortlisted|selected) candidates)\b/i.test(title)) return 'Candidate update';
  if (/^(?:notice (?:regarding|for) |release of |download |provisional |final )?(?:answer keys?|admit cards?|exam(?:ination)? (?:schedule|date)|document verification (?:schedule|date)|corrigendum|merit list|results? (?:of|for))\b/i.test(title)) return 'Recruitment update';
  return '';
}

function shortWords(text, limit) {
  if (text.length <= limit) return text;
  const head = text.slice(0, limit + 1).replace(/\s+\S*$/, '').replace(/\s+(?:for|of|in|on|and|to|at|the|&|or)$/i, '');
  return head.length > limit ? text.slice(0, limit) + '…' : head;
}

export function jobDisplayTitle(job) {
  const raw = clean(job.job_title);
  const org = clean(job.organisation_abbr || job.organisation_name);
  const update = updateLabel(job);
  if (update) return [shortWords(org, 25), update].filter(Boolean).join(' ');
  const title = raw.replace(/^\d{1,2}[./-]\d{1,2}[./-]20\d\d\s*[-:–]?\s*/, '');
  const year = clean(job.recruitment_year).match(/\b20\d\d\b/)?.[0] ||
    title.match(/\b20\d\d\b/)?.[0] || '';
  const source = [org, job.organisation_name, title].join(' ');
  const coal = /\b(?:cil|coal india)\b/i.test(source);
  const eastern = /\b(?:rrcer|rrc\/er|eastern railway)\b/i.test(source) && !/\b(?:north|south) eastern railway\b/i.test(source);
  const prefix = coal ? 'Coal India' : eastern ? 'Eastern Railway' : shortWords(org, 22);
  const named = role => [prefix, role, 'Recruitment', year].filter(Boolean).join(' ');
  if (eastern && /\bsports quota\b/i.test(title)) return named('Sports Quota');
  if (eastern && /\b(?:act )?apprentices?\b/i.test(title)) return named('Apprentice');
  const mt = title.match(/\b(?:management trainees?|mt)\b(?:\s*\(MT\))?(?:\s*(?:in |[-:(]\s*)?(systems?|civil|electrical|mechanical|mining|electronics|finance|marketing|chemical|hr|ece|cse|it|information technology)\b)?/i);
  if (mt && (coal || /management trainee/i.test(title))) {
    const branch = mt[1]?.replace(/information technology/i, 'IT');
    return named(branch ? 'MT ' + branch : 'MT');
  }

  const role = title
    .replace(/^(?:(?:detailed )?(?:advertisement|notification|notice|recruitment|engagement|selection|appointment|applications? (?:are )?invited|online applications?) (?:for |of |to )?|(?:the )?posts? of )+/i, '')
    .replace(/(?:,?\s+(?:advt\.?|advertisement|notification|notice)\s*(?:no\.?|number|#)|\s+for (?:training slots?|the year)|\s*[-–:,]?\s+\d[\d,]*\s+(?:posts?|vacancies|seats?)\b|\s+[|–—]\s+).*$/i, '')
    .replace(/\s*[-–,/.:]+\s*$/, '').trim();
  if (role && role === title && role.length <= 52) return role;
  const compact = shortWords(role || title || 'Recruitment', 40);
  const parts = [];
  if (prefix && prefix.length <= 16 && !compact.toLowerCase().includes(prefix.toLowerCase())) parts.push(prefix);
  parts.push(compact);
  if (year && !compact.includes(year)) parts.push(year);
  return parts.join(' ');
}

export function jobPay(job) {
  const money = value => '₹' + Number(value).toLocaleString('en-IN');
  const min = Number(job.salary_min), max = Number(job.salary_max);
  if (min > 0 || max > 0) {
    const pay = min > 0 ? money(min) + (max > min ? ' – ' + money(max) : '') : 'Up to ' + money(max);
    return [pay, noticeFact(job.salary_type)].filter(Boolean).join(' · ');
  }
  return noticeFact(job.pay_level);
}

export function jobAge(job) {
  const min = Number(job.minimum_age), max = Number(job.maximum_age);
  if (min > 0 && max > 0) return `${min} to ${max} years`;
  if (max > 0) return `Up to ${max} years`;
  if (min > 0) return `At least ${min} years`;
  return '';
}

export function jobDate(value) {
  const date = clean(value).slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return '';
  const [y, m, d] = date.split('-').map(Number);
  const month = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m - 1];
  return month && d ? `${d} ${month} ${y}` : '';
}

export function jobHighlights(job) {
  const upcoming = job.computed_application_status === 'OPENING_SOON';
  const date = jobDate(upcoming ? job.application_start_date : job.application_end_date);
  const deadline = job.computed_application_status === 'CLOSED' ? 'Closed' : 'Apply by';
  return [
    date && ['calendar', upcoming ? 'Opens' : deadline, date],
    Number(job.total_vacancies) > 0 && ['briefcase', 'Vacancies', Number(job.total_vacancies).toLocaleString('en-IN')],
    jobAge(job) && ['user', 'Age limit', jobAge(job)],
  ].filter(Boolean);
}

export function jobCardSummary(job, escape) {
  const facts = jobHighlights(job).slice(0, 2);
  const qualification = noticeFact(job.qualification_summary);
  if (qualification && qualification.length <= 36 && facts.length < 3) facts.push(['file', '', qualification]);
  if (!facts.length) return '';
  return '<div class="job-card__summary-line">' + facts.map(([icon, label, value]) => {
    const text = label === 'Vacancies' ? value + (value === '1' ? ' post' : ' posts') :
      [label, value].filter(Boolean).join(' ');
    return `<span class="job-card__summary-item"><svg class="icon icon--sm" aria-hidden="true"><use href="/assets/svg/icons.svg#icon-${icon}"></use></svg>${escape(text)}</span>`;
  }).join('') + '</div>';
}

// The board compares calendar days in India. Exact closing times are checked by the server.
export function deadlineHint(job, now = Date.now()) {
  if (!job.application_end_date || !['OPEN', 'CLOSING_SOON'].includes(job.computed_application_status)) return '';
  const indiaToday = new Date(now + 19800000).toISOString().slice(0, 10);
  const days = (Date.parse(job.application_end_date.slice(0, 10)) - Date.parse(indiaToday)) / 86400000;
  if (days === 0) return 'Closes today';
  if (days === 1) return 'Closes tomorrow';
  return days > 1 && days <= 7 ? days + ' days left' : '';
}

const SHORT_QUALS = new Map([
  ['btech', 'B.Tech'], ['be', 'B.E.'], ['btechbe', 'B.Tech / B.E.'],
  ['mtech', 'M.Tech'], ['me', 'M.E.'], ['msc', 'M.Sc'], ['bsc', 'B.Sc'],
  ['bcom', 'B.Com'], ['ba', 'B.A.'], ['bca', 'BCA'], ['bba', 'BBA'],
  ['mca', 'MCA'], ['mba', 'MBA'], ['phd', 'PhD'], ['iti', 'ITI'],
  ['diploma', 'Diploma'], ['bachelorsdegree', 'Graduate'], ['mastersdegree', 'Post Graduate'],
  ['mbbs', 'MBBS'], ['ca', 'CA'], ['cma', 'CMA'], ['llb', 'LLB'],
]);

function shortQualToken(raw) {
  const cleanStr = clean(raw);
  const k = cleanStr.toLowerCase().replace(/[^a-z0-9]/g, '');
  return SHORT_QUALS.get(k) || cleanStr;
}

export function jobsTableQualification(job = {}) {
  let cv = job.category_vacancies_json ?? job.category_vacancies;
  if (typeof cv === 'string') {
    try { cv = JSON.parse(cv); } catch { cv = {}; }
  }
  const streams = Array.isArray(cv?.streams) ? cv.streams : [];
  if (streams.length) {
    const uniq = [];
    for (const s of streams) {
      for (const r of s?.routes || []) {
        for (const d of r?.degrees || []) {
          const lbl = shortQualToken(d);
          if (lbl && !uniq.includes(lbl)) uniq.push(lbl);
        }
      }
    }
    if (uniq.length) {
      return uniq.length > 4 ? `${uniq.slice(0, 3).join(', ')} & More` : uniq.join(', ');
    }
  }
  const accepted = Array.isArray(job.accepted_qualifications_list)
    ? job.accepted_qualifications_list
    : (() => {
        try {
          const v = JSON.parse(job.accepted_qualifications_json || '[]');
          return Array.isArray(v) ? v : [];
        } catch { return []; }
      })();
  if (accepted.length) {
    const labels = [...new Set(accepted.map(shortQualToken).filter(Boolean))];
    if (labels.length) return labels.length > 4 ? `${labels.slice(0, 3).join(', ')} & More` : labels.join(', ');
  }
  if (Array.isArray(job.eligibility_rules) && job.eligibility_rules.length) {
    const ruleDegrees = [];
    for (const rule of job.eligibility_rules) {
      let rg = rule?.rule_group_json;
      if (typeof rg === 'string') {
        try { rg = JSON.parse(rg); } catch { rg = null; }
      }
      const edu = rg?.education || rg;
      const collect = (node) => {
        if (!node || typeof node !== 'object') return;
        for (const d of node.degrees || []) {
          const lbl = shortQualToken(d);
          if (lbl && !ruleDegrees.includes(lbl)) ruleDegrees.push(lbl);
        }
        for (const child of node.rules || []) collect(child);
      };
      collect(edu);
    }
    if (ruleDegrees.length) {
      return ruleDegrees.length > 4 ? `${ruleDegrees.slice(0, 3).join(', ')} & More` : ruleDegrees.join(', ');
    }
  }
  const rawSummary = noticeFact(job.qualification_summary)
    .replace(/\s*(?:Check|Verify|See|Confirm|Follow)\s+[^.]+\.?$/i, '')
    .trim();
  if (rawSummary) return shortWords(rawSummary, 68);
  return '—';
}

const ORG_LOGO_MAP = {
  bel: '/assets/images/organisations/bel.webp',
  hal: '/assets/images/organisations/hal.webp',
  csir: '/assets/images/organisations/csir.webp',
  ibps: '/assets/images/organisations/ibps.webp',
  'exim-bank': '/assets/images/organisations/exim-bank.webp',
  eximbank: '/assets/images/organisations/exim-bank.webp',
  aiims: '/assets/images/organisations/aiims.webp',
  bhel: '/assets/images/organisations/bhel.svg',
  ecil: '/assets/images/organisations/ecil.svg',
  gail: '/assets/images/organisations/gail.svg',
  icar: '/assets/images/organisations/icar.svg',
  iocl: '/assets/images/organisations/iocl.svg',
  isro: '/assets/images/organisations/isro.svg',
  ntpc: '/assets/images/organisations/ntpc.svg',
  ongc: '/assets/images/organisations/ongc.svg',
  rbi: '/assets/images/organisations/rbi.svg',
  rrb: '/assets/images/organisations/rrb.svg',
  sail: '/assets/images/organisations/sail.svg',
  sbi: '/assets/images/organisations/sbi.svg',
};

export function getOrgMonogram(name, abbr) {
  const src = String(abbr || name || 'GM').replace(/sample[- ]?/i, '').trim();
  if (abbr && src.length <= 4) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

export function getOrgLogoPath(slug, abbr) {
  const keys = [slug, abbr]
    .filter(Boolean)
    .map((v) => String(v).toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, ''));
  for (const k of keys) {
    if (ORG_LOGO_MAP[k]) return ORG_LOGO_MAP[k];
  }
  return null;
}

export function jobsTableDeadline(job = {}, now = Date.now()) {
  const status = job.computed_application_status || '';
  const upcoming = status === 'OPENING_SOON';
  const raw = clean(upcoming ? job.application_start_date : job.application_end_date).slice(0, 10);
  const hasIso = /^\d{4}-\d\d-\d\d$/.test(raw);
  const dateLabel = hasIso ? `${raw.slice(8, 10)}-${raw.slice(5, 7)}-${raw.slice(0, 4)}` : '—';
  if (status === 'CLOSED') {
    return { dateLabel, pillText: 'Closed', tone: 'muted' };
  }
  if (!hasIso) {
    return { dateLabel: '—', pillText: '', tone: '' };
  }
  if (upcoming) {
    return { dateLabel, pillText: 'Opens', tone: 'info' };
  }
  const indiaToday = new Date(now + 19800000).toISOString().slice(0, 10);
  const days = Math.round((Date.parse(raw) - Date.parse(indiaToday)) / 86400000);
  if (days < 0) return { dateLabel, pillText: 'Closed', tone: 'muted' };
  if (days === 0) return { dateLabel, pillText: 'Closes today', tone: 'warn' };
  if (days === 1) return { dateLabel, pillText: '1 day left', tone: 'warn' };
  if (days <= 7) return { dateLabel, pillText: `${days} days left`, tone: 'warn' };
  if (days <= 365) return { dateLabel, pillText: `${days} days left`, tone: 'ok' };
  return { dateLabel, pillText: '', tone: 'ok' };
}

export function jobsTablePostTitle(job = {}, orgLabel = '') {
  const display = jobDisplayTitle(job);
  const orgClean = clean(orgLabel);
  if (orgClean && display.toLowerCase().startsWith(orgClean.toLowerCase() + ' ')) {
    const rest = display.slice(orgClean.length).trim();
    if (rest.length >= 10) return rest;
  }
  return display;
}

export function renderJobsTableMarkup(jobs = [], options = {}) {
  const {
    esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]),
    showSave = false,
    savedSet = null,
    isSavedFn = (job) => Boolean(savedSet?.has?.(job.job_id)),
    bookmarkHtmlFn = null,
    renderEligibilityFn = null,
    renderReasonsFn = null,
    now = Date.now(),
    compact = false,
    ariaLabel = 'Government recruitment notifications',
  } = options;

  if (!Array.isArray(jobs) || !jobs.length) return '';
  const indiaToday = new Date(now + 19800000).toISOString().slice(0, 10);
  const threeDaysAgo = new Date(Date.parse(indiaToday) - 3 * 86400000).toISOString().slice(0, 10);

  const itemsHtml = jobs.map((job) => {
    const href = job.slug ? `/jobs/${encodeURIComponent(job.slug)}` : `/job?id=${encodeURIComponent(job.job_id)}`;
    const orgFull = clean(job.organisation_name || job.organisation_abbr || 'Government Organisation');
    const orgShort = clean(job.organisation_abbr || job.organisation_name || 'Govt');
    const orgLink = job.organisation_slug ? `/organisations/${encodeURIComponent(job.organisation_slug)}` : '';
    const postTitle = jobsTablePostTitle(job, orgShort) || jobsTablePostTitle(job, orgFull);
    const qualText = jobsTableQualification(job);
    const seats = Number(job.total_vacancies) > 0 ? Number(job.total_vacancies).toLocaleString('en-IN') : '';
    const dl = jobsTableDeadline(job, now);
    const pubDate = clean(job.published_at || job.application_start_date).slice(0, 10);
    const isNew = Boolean(pubDate && /^\d{4}-\d\d-\d\d$/.test(pubDate) && pubDate >= threeDaysAgo && job.computed_application_status !== 'CLOSED');
    const eligStatus = job.eligibility_status || job.eligibility?.overall_status || null;
    const eligHtml = renderEligibilityFn ? renderEligibilityFn(eligStatus) : (
      eligStatus === 'ELIGIBLE' ? '<span class="job-item__elig job-item__elig--pass">Eligible</span>' :
      eligStatus === 'NOT_ELIGIBLE' ? '<span class="job-item__elig job-item__elig--fail">Not eligible</span>' : ''
    );
    const reasonsHtml = renderReasonsFn ? renderReasonsFn(job) : '';
    const saved = isSavedFn(job);
    const saveBtnHtml = showSave && bookmarkHtmlFn ? bookmarkHtmlFn(job, saved) : '';
    const logoPath = getOrgLogoPath(job.organisation_slug, job.organisation_abbr);
    const logoHtml = logoPath
      ? `<div class="job-item__logo"><img src="${esc(logoPath)}" alt="" width="28" height="28" loading="lazy" decoding="async"></div>`
      : `<div class="job-item__logo job-item__logo--mono" aria-hidden="true">${esc(getOrgMonogram(orgFull, orgShort))}</div>`;
    const showDeadline = dl.dateLabel !== '—' || Boolean(dl.pillText);

    return `<article class="job-item${job._selected ? ' is-selected' : ''}" role="listitem" data-job-id="${esc(job.job_id)}" data-href="${esc(href)}">
      ${logoHtml}
      <div class="job-item__body">
        <div class="job-item__meta">
          ${orgLink ? `<a href="${esc(orgLink)}" class="job-item__org-link" title="${esc(orgFull)}">${esc(orgShort)}</a>` : `<span class="job-item__org-text" title="${esc(orgFull)}">${esc(orgShort)}</span>`}
          ${seats ? `<span class="job-item__sep" aria-hidden="true">&middot;</span><span class="job-item__posts">${esc(seats)} ${seats === '1' ? 'post' : 'posts'}</span>` : ''}
          ${isNew ? '<span class="job-item__new">New</span>' : ''}
          ${eligHtml}
        </div>
        <div class="job-item__title-wrap">
          <a href="${esc(href)}" class="job-item__title-link job-card-link">${esc(postTitle)}</a>
        </div>
        ${qualText !== '—' ? `<div class="job-item__qual">${esc(qualText)}</div>` : ''}
        ${reasonsHtml}
      </div>
      <div class="job-item__side">
        ${showDeadline ? `<div class="job-item__deadline">
          ${dl.dateLabel !== '—' ? `<span class="job-item__date job-item__date--${esc(dl.tone || 'none')}">${esc(dl.dateLabel)}</span>` : ''}
          ${dl.pillText ? `<span class="job-item__countdown job-item__countdown--${esc(dl.tone)}">${esc(dl.pillText)}</span>` : ''}
        </div>` : ''}
        <div class="job-item__actions">
          <a href="${esc(href)}" class="job-item__detail-link"><span>Detail</span><svg class="job-item__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></a>
          ${saveBtnHtml}
        </div>
      </div>
    </article>`;
  }).join('');

  return `<div class="job-feed${compact ? ' job-feed--compact' : ''}" role="list" aria-label="${esc(ariaLabel)}">${itemsHtml}</div>`;
}

export const renderJobFeedMarkup = renderJobsTableMarkup;

export function boardColumns(job, escape) {
  const locs = job.locations_list || [];
  const place = locs.length > 2 ? locs.slice(0, 2).join(', ') + ' +' + (locs.length - 2) : locs.join(', ');
  const upcoming = job.computed_application_status === 'OPENING_SOON';
  const date = jobDate(upcoming ? job.application_start_date : job.application_end_date);
  const qualification = noticeFact(job.qualification_summary);
  const hint = deadlineHint(job);
  return '<div class="board-facts"><div>' + escape(qualification || '—') +
    (place ? '<small>' + escape(place) + '</small>' : '') + '</div><div>' +
    (Number(job.total_vacancies) > 0 ? Number(job.total_vacancies).toLocaleString('en-IN') : '—') +
    '</div><div>' + escape(date || '—') + (upcoming ? '<small>Opens</small>' : hint ? '<small class="deadline-soon">' + escape(hint) + '</small>' : '') + '</div></div>';
}
