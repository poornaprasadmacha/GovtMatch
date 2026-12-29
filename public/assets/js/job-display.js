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

export function jobFee(job) {
  let raw = job.application_fee_json;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const labels = {
    general: 'Gen/UR', ur: 'UR', obc: 'OBC', ews: 'EWS',
    sc: 'SC', st: 'ST', pwbd: 'PwBD', women: 'Women', ex_servicemen: 'ESM',
  };
  const entries = Object.entries(raw)
    .filter(([key, val]) => key in labels && val !== null && val !== '' && typeof val !== 'object')
    .map(([key, val]) => {
      const n = Number(val);
      return labels[key] + ' ' + (Number.isFinite(n) ? (n === 0 ? 'Nil' : '₹' + n.toLocaleString('en-IN')) : String(val));
    });
  if (!entries.length) return '';
  return entries.slice(0, 3).join(' · ');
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

const STATUS_BADGE_ICONS = {
  open: '<svg class="status-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  'closing-soon': '<svg class="status-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  'opening-soon': '<svg class="status-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  closed: '<svg class="status-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  cancelled: '<svg class="status-badge__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
};

/** Render a reusable animated CSS + inline SVG status badge. */
export function renderStatusBadge(jobOrStatus, customLabel = '', { compact = false, esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]) } = {}) {
  const status = typeof jobOrStatus === 'string'
    ? jobOrStatus
    : (jobOrStatus?.computed_application_status || 'OPEN');
  let mod = 'open';
  let label = 'Open';
  if (status === 'CANCELLED') { mod = 'cancelled'; label = 'Cancelled'; }
  else if (status === 'ARCHIVED') { mod = 'closed'; label = 'Archived'; }
  else if (status === 'CLOSED') { mod = 'closed'; label = 'Closed'; }
  else if (status === 'OPENING_SOON') { mod = 'opening-soon'; label = 'Opening Soon'; }
  else if (status === 'CLOSING_SOON') { mod = 'closing-soon'; label = 'Closing Soon'; }
  const text = customLabel || label;
  const cls = `status-badge status-badge--${mod}${compact ? ' status-badge--sm' : ''}`;
  return `<span class="${cls}">${STATUS_BADGE_ICONS[mod]}<span class="status-badge__label">${esc(text)}</span></span>`;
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
  const fee = jobFee(job);
  if (fee && facts.length < 3) facts.push(['credit-card', 'Fee', fee]);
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

const ORG_LOGO_DIR = '/assets/images/organisations/';

const ORG_LOGO_FILES = {
  // Central Commissions, Exam Boards & Civil Services
  upsc: 'upsc.png',
  'union-public-service-commission': 'upsc.png',
  ssc: 'ssc.webp',
  'staff-selection-commission': 'ssc.webp',
  rrb: 'rrb.svg',
  'rrb-unified': 'rrb.svg',
  rrc: 'rrb.svg',
  'railway-recruitment-boards': 'rrb.svg',
  'railway-recruitment-board': 'rrb.svg',
  'indian-railways': 'rrb.svg',
  'rpf-railways': 'rrb.svg',
  'railway-protection-force': 'rrb.svg',
  dsssb: 'dsssb.png',
  'delhi-subordinate-services-selection-board': 'dsssb.png',
  esic: 'esic.png',
  'employees-state-insurance-corporation': 'esic.png',
  epfo: 'epfo.png',
  'employees-provident-fund-organisation': 'epfo.png',
  fci: 'fci.svg',
  'food-corporation-of-india': 'fci.svg',
  npc: 'npc.jpg',
  'national-productivity-council': 'npc.jpg',

  // Defence, Paramilitary & Research
  drdo: 'drdo.png',
  'defence-research-and-development-organisation': 'drdo.png',
  'rac-drdo': 'drdo.png',
  rac: 'drdo.png',
  arde: 'drdo.png',
  debel: 'drdo.png',
  isro: 'isro.svg',
  'indian-space-research-organisation': 'isro.svg',
  barc: 'barc.svg',
  'bhabha-atomic-research-centre': 'barc.svg',
  npcil: 'npcil.gif',
  'nuclear-power-corporation-of-india': 'npcil.gif',
  csir: 'csir.webp',
  'council-of-scientific-and-industrial-research': 'csir.webp',
  icar: 'icar.svg',
  'indian-council-of-agricultural-research': 'icar.svg',
  'indian-council-of-agricultural-research-asrb': 'icar.svg',
  icmr: 'icmr.svg',
  'indian-council-of-medical-research': 'icmr.svg',
  aiims: 'aiims.webp',
  'all-india-institute-of-medical-sciences': 'aiims.webp',
  'indian-army': 'indian-army.png',
  'indian-army-join': 'indian-army.png',
  'join-indian-army': 'indian-army.png',
  army: 'indian-army.png',
  'indian-navy': 'indian-navy.png',
  'indian-navy-join': 'indian-navy.png',
  'join-indian-navy': 'indian-navy.png',
  navy: 'indian-navy.png',
  iaf: 'iaf.png',
  'indian-air-force': 'iaf.png',
  afcat: 'iaf.png',
  'indian-coast-guard': 'indian-coast-guard.png',
  icg: 'indian-coast-guard.png',
  bsf: 'bsf.png',
  'border-security-force': 'bsf.png',
  crpf: 'crpf.png',
  'central-reserve-police-force': 'crpf.png',

  // PSUs & Transport / Port / Infrastructure
  avnl: 'avnl.png',
  'armoured-vehicles-nigam': 'avnl.png',
  bel: 'bel.webp',
  'bharat-electronics': 'bel.webp',
  bhel: 'bhel.svg',
  'bharat-heavy-electricals': 'bhel.svg',
  bpcl: 'bpcl.svg',
  'bharat-petroleum-corporation': 'bpcl.svg',
  'bharat-petroleum': 'bpcl.svg',
  'coal-india': 'coal-india.png',
  cil: 'coal-india.png',
  ecl: 'coal-india.png',
  bccl: 'coal-india.png',
  ccl: 'coal-india.png',
  ncl: 'coal-india.png',
  secl: 'coal-india.png',
  wcl: 'coal-india.png',
  mcl: 'coal-india.png',
  cmpdi: 'coal-india.png',
  csl: 'csl.png',
  'cochin-shipyard': 'csl.png',
  ecil: 'ecil.svg',
  'electronics-corporation-of-india': 'ecil.svg',
  gail: 'gail.svg',
  'gail-india': 'gail.svg',
  hal: 'hal.webp',
  'hindustan-aeronautics': 'hal.webp',
  hpcl: 'hpcl.png',
  'hindustan-petroleum-corporation': 'hpcl.png',
  'hindustan-petroleum': 'hpcl.png',
  iocl: 'iocl.svg',
  'indian-oil-corporation': 'iocl.svg',
  'indian-oil': 'iocl.svg',
  'mazagon-dock': 'mazagon-dock.svg',
  'mazagon-dock-shipbuilders': 'mazagon-dock.svg',
  mdl: 'mazagon-dock.svg',
  nhpc: 'nhpc.png',
  ntpc: 'ntpc.svg',
  ongc: 'ongc.svg',
  'oil-and-natural-gas-corporation': 'ongc.svg',
  pgcil: 'pgcil.svg',
  powergrid: 'pgcil.svg',
  'power-grid': 'pgcil.svg',
  'power-grid-corporation-of-india': 'pgcil.svg',
  railtel: 'railtel.png',
  'railtel-corporation-of-india': 'railtel.png',
  sail: 'sail.svg',
  'steel-authority-of-india': 'sail.svg',
  vpa: 'vpa.png',
  'visakhapatnam-port': 'vpa.png',
  'visakhapatnam-port-authority': 'vpa.png',
  apsrtc: 'apsrtc.gif',
  asbb: 'asbb.png',
  'assam-state-biodiversity-board': 'asbb.png',

  // Banking, Finance & Insurance
  rbi: 'rbi.svg',
  'reserve-bank-of-india': 'rbi.svg',
  sbi: 'sbi.svg',
  'state-bank-of-india': 'sbi.svg',
  ibps: 'ibps.webp',
  'institute-of-banking-personnel-selection': 'ibps.webp',
  bob: 'bob.png',
  'bank-of-baroda': 'bob.png',
  canara: 'canara-bank.svg',
  'canara-bank': 'canara-bank.svg',
  'exim-bank': 'exim-bank.webp',
  eximbank: 'exim-bank.webp',
  'export-import-bank-of-india': 'exim-bank.webp',
  ippb: 'ippb.png',
  'india-post-payments-bank': 'ippb.png',
  lic: 'lic.png',
  'life-insurance-corporation': 'lic.png',
  'life-insurance-corporation-of-india': 'lic.png',
  sebi: 'sebi.png',
  'securities-and-exchange-board-of-india': 'sebi.png',
  sidbi: 'sidbi.png',
  'small-industries-development-bank-of-india': 'sidbi.png',

  // State PSCs & Union Territory Administrations
  appsc: 'appsc.png',
  'andhra-pradesh-psc': 'appsc.png',
  'andhra-pradesh-public-service-commission': 'appsc.png',
  apsc: 'apsc.png',
  'assam-psc': 'apsc.png',
  'assam-public-service-commission': 'apsc.png',
  bpsc: 'bpsc.png',
  'bihar-psc': 'bpsc.png',
  'bihar-public-service-commission': 'bpsc.png',
  cgpsc: 'cgpsc.png',
  'cg-psc': 'cgpsc.png',
  'chhattisgarh-psc': 'cgpsc.png',
  'chhattisgarh-public-service-commission': 'cgpsc.png',
  'gpsc-gj': 'gpsc-gj.png',
  'gujarat-psc': 'gpsc-gj.png',
  'gujarat-public-service-commission': 'gpsc-gj.png',
  gssc: 'gssc.png',
  hpsc: 'hpsc.png',
  'haryana-psc': 'hpsc.png',
  'haryana-public-service-commission': 'hpsc.png',
  jkpsc: 'jkpsc.png',
  'jk-psc': 'jkpsc.png',
  'jammu-and-kashmir-psc': 'jkpsc.png',
  'jammu-and-kashmir-public-service-commission': 'jkpsc.png',
  kpsc: 'kpsc.png',
  'karnataka-psc': 'kpsc.png',
  'karnataka-public-service-commission': 'kpsc.png',
  'kerala-govt': 'kerala-govt.png',
  'kerala-psc': 'kerala-govt.png',
  'kerala-public-service-commission': 'kerala-govt.png',
  'government-of-kerala': 'kerala-govt.png',
  kpesrb: 'kerala-govt.png',
  mppsc: 'mppsc.png',
  'mp-psc': 'mppsc.png',
  'madhya-pradesh-psc': 'mppsc.png',
  'madhya-pradesh-public-service-commission': 'mppsc.png',
  mpsc: 'mpsc.png',
  'maharashtra-psc': 'mpsc.png',
  'maharashtra-public-service-commission': 'mpsc.png',
  'manipur-psc': 'manipur-psc.svg',
  'manipur-public-service-commission': 'manipur-psc.svg',
  'mpsc-mn': 'manipur-psc.svg',
  'meghalaya-psc': 'meghalaya-psc.png',
  'meghalaya-public-service-commission': 'meghalaya-psc.png',
  'mpsc-ml': 'meghalaya-psc.png',
  'mizoram-psc': 'mizoram-psc.png',
  'mizoram-public-service-commission': 'mizoram-psc.png',
  'mpsc-mz': 'mizoram-psc.png',
  opsc: 'opsc.png',
  'odisha-psc': 'opsc.png',
  'odisha-public-service-commission': 'opsc.png',
  ppsc: 'ppsc.png',
  'punjab-psc': 'ppsc.png',
  'punjab-public-service-commission': 'ppsc.png',
  rpsc: 'rpsc.png',
  'rajasthan-psc': 'rpsc.png',
  'rajasthan-public-service-commission': 'rpsc.png',
  spsc: 'spsc.png',
  'sikkim-psc': 'spsc.png',
  'sikkim-public-service-commission': 'spsc.png',
  tgpsc: 'tgpsc.png',
  tspsc: 'tgpsc.png',
  'telangana-psc': 'tgpsc.png',
  'telangana-public-service-commission': 'tgpsc.png',
  'telangana-state-public-service-commission': 'tgpsc.png',
  tnpsc: 'tnpsc.png',
  'tn-psc': 'tnpsc.png',
  'tamil-nadu-psc': 'tnpsc.png',
  'tamil-nadu-public-service-commission': 'tnpsc.png',
  tpsc: 'tpsc.png',
  'tripura-psc': 'tpsc.png',
  'tripura-public-service-commission': 'tpsc.png',
  ukpsc: 'ukpsc.png',
  'uk-psc': 'ukpsc.png',
  'uttarakhand-psc': 'ukpsc.png',
  'uttarakhand-public-service-commission': 'ukpsc.png',
  uppsc: 'uppsc.svg',
  'up-psc': 'uppsc.svg',
  'uttar-pradesh-psc': 'uppsc.svg',
  'uttar-pradesh-public-service-commission': 'uppsc.svg',
  wbpsc: 'wbpsc.png',
  'wb-psc': 'wbpsc.png',
  'west-bengal-psc': 'wbpsc.png',
  'west-bengal-public-service-commission': 'wbpsc.png',
  andaman: 'andaman.png',
  'andaman-nicobar': 'andaman.png',
  'andaman-and-nicobar': 'andaman.png',
  'a-n-administration': 'andaman.png',
  an: 'andaman.png',
  aniims: 'andaman.png',
  chandigarh: 'chandigarh.svg',
  'chandigarh-administration': 'chandigarh.svg',
  chd: 'chandigarh.svg',
  ladakh: 'ladakh.png',
  'ladakh-administration': 'ladakh.png',
  puducherry: 'puducherry.png',
  'py-government': 'puducherry.png',
  'py-govt': 'puducherry.png',
  'puducherry-government': 'puducherry.png',

  // Higher Education, IITs, NITs, IIITs, IIMs, IISc, IISER, NIPER & Central Universities
  iisc: 'iisc.png',
  'indian-institute-of-science': 'iisc.png',
  'iit-dharwad': 'iit-dharwad.png',
  iitdh: 'iit-dharwad.png',
  'iit-goa': 'iit-goa.png',
  iitgoa: 'iit-goa.png',
  'iit-ism-dhanbad': 'iit-ism-dhanbad.png',
  'iit-dhanbad': 'iit-ism-dhanbad.png',
  'ism-dhanbad': 'iit-ism-dhanbad.png',
  iitism: 'iit-ism-dhanbad.png',
  'iit-jammu': 'iit-jammu.png',
  iitjmu: 'iit-jammu.png',
  'iit-tirupati': 'iit-tirupati.png',
  iittp: 'iit-tirupati.png',
  'nit-andhra-pradesh': 'nit-andhra-pradesh.png',
  'nit-ap': 'nit-andhra-pradesh.png',
  nitandhra: 'nit-andhra-pradesh.png',
  'nit-goa': 'nit-goa.png',
  nitgoa: 'nit-goa.png',
  'nit-kurukshetra': 'nit-kurukshetra.png',
  nitkkr: 'nit-kurukshetra.png',
  'iiit-guwahati': 'iiit-guwahati.webp',
  iiitg: 'iiit-guwahati.webp',
  'iiit-sonepat': 'iiit-sonepat.png',
  iiitsonepat: 'iiit-sonepat.png',
  'iiit-sri-city': 'iiit-sri-city.png',
  'iiit-sricity': 'iiit-sri-city.png',
  iiits: 'iiit-sri-city.png',
  'iiit-surat': 'iiit-surat.png',
  iiitsurat: 'iiit-surat.png',
  'iim-ahmedabad': 'iim-ahmedabad.svg',
  iima: 'iim-ahmedabad.svg',
  'iim-ranchi': 'iim-ranchi.png',
  iimr: 'iim-ranchi.png',
  'iiser-bhopal': 'iiser-bhopal.png',
  iiserb: 'iiser-bhopal.png',
  'niper-guwahati': 'niper-guwahati.png',
  niperg: 'niper-guwahati.png',
  'niper-hajipur': 'niper-hajipur.png',
  niperh: 'niper-hajipur.png',
  'niper-hyderabad': 'niper-hyderabad.png',
  niperhyd: 'niper-hyderabad.png',
  niftem: 'niftem.png',
  'niftem-t': 'niftem.png',
  'niftem-thanjavur': 'niftem.png',
  'niftem-kundli': 'niftem.png',
  rlbcau: 'rlbcau.png',
  'rani-lakshmi-bai-central-agricultural-university': 'rlbcau.png',
  'allahabad-university': 'allahabad-university.png',
  'university-of-allahabad': 'allahabad-university.png',
  cnlu: 'cnlu.webp',
  'cnlu-patna': 'cnlu.webp',
  'chanakya-national-law-university': 'cnlu.webp',
  dbrau: 'dbrau.webp',
  'dr-bhimrao-ambedkar-university': 'dbrau.webp',
};

export const ORG_LOGO_MAP = Object.freeze(
  Object.fromEntries(Object.entries(ORG_LOGO_FILES).map(([k, file]) => [k, `${ORG_LOGO_DIR}${file}`])),
);

const normalizeLogoKey = (v) => String(v || '')
  .toLowerCase()
  .replace(/&/g, ' and ')
  .replace(/[^a-z0-9-]+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-|-$/g, '');

const stripCollectorHash = (k) => k.replace(/-[0-9a-f]{6,12}$/, '');
const stripLegalSuffix = (k) => k.replace(/-(?:india-)?(?:limited|ltd)$/, '');

function matchOrgFamilyLogo(k) {
  if (!k) return null;
  if (k.startsWith('aiims-')) return ORG_LOGO_DIR + 'aiims.webp';
  if (k.startsWith('csir-') || k.includes('national-chemical-laboratory')) return ORG_LOGO_DIR + 'csir.webp';
  if (k.startsWith('icar-')) return ORG_LOGO_DIR + 'icar.svg';
  if (k.startsWith('icmr-')) return ORG_LOGO_DIR + 'icmr.svg';
  if (k.startsWith('ssc-')) return ORG_LOGO_DIR + 'ssc.webp';
  if (/^(?:rrb|rrc)-/.test(k)) return ORG_LOGO_DIR + 'rrb.svg';
  if (/(?:^|-)drdo(?:$|-)/.test(k) || k === 'arde' || k === 'debel') return ORG_LOGO_DIR + 'drdo.png';
  if (/^(?:coal-india|cil|ecl|bccl|ccl|ncl|secl|wcl|mcl|cmpdi)$/.test(k)) return ORG_LOGO_DIR + 'coal-india.png';
  if (/(?:^|-)isro(?:$|-)/.test(k) || /^(?:vssc|sdsc|sac|lpsc|ursc|iprc|nrsc|iirs|prl)$/.test(k)) return ORG_LOGO_DIR + 'isro.svg';
  if (k.startsWith('indian-army')) return ORG_LOGO_DIR + 'indian-army.png';
  if (k.startsWith('indian-navy')) return ORG_LOGO_DIR + 'indian-navy.png';
  if (k.startsWith('indian-coast-guard')) return ORG_LOGO_DIR + 'indian-coast-guard.png';
  if (k.startsWith('indian-air-force')) return ORG_LOGO_DIR + 'iaf.png';
  if (k.startsWith('allahabad-university') || k.startsWith('university-of-allahabad')) return ORG_LOGO_DIR + 'allahabad-university.png';
  if (k.startsWith('cnlu') || k.startsWith('chanakya-national-law-university')) return ORG_LOGO_DIR + 'cnlu.webp';
  if (k.startsWith('niftem')) return ORG_LOGO_DIR + 'niftem.png';
  if (k.startsWith('mazagon-dock')) return ORG_LOGO_DIR + 'mazagon-dock.svg';
  if (k.startsWith('andaman') || k.startsWith('a-n-administration')) return ORG_LOGO_DIR + 'andaman.png';
  if (k.startsWith('chandigarh')) return ORG_LOGO_DIR + 'chandigarh.svg';
  if (k.startsWith('ladakh')) return ORG_LOGO_DIR + 'ladakh.png';
  if (k.startsWith('puducherry')) return ORG_LOGO_DIR + 'puducherry.png';
  return null;
}

export function getOrgMonogram(name, abbr) {
  const src = String(abbr || name || 'GM').replace(/sample[- ]?/i, '').trim();
  if (abbr && src.length <= 4) return src.toUpperCase();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0] + (words[2]?.[0] || '')).toUpperCase();
  return src.slice(0, 3).toUpperCase();
}

export function getOrgLogoPath(slug, abbr = '', name = '') {
  const primary = [slug, name]
    .map(normalizeLogoKey)
    .filter(Boolean)
    .flatMap((k) => {
      const stripped = stripCollectorHash(k);
      return [k, stripped, stripLegalSuffix(stripped)];
    })
    .filter(Boolean);

  for (const k of primary) {
    if (ORG_LOGO_MAP[k]) return ORG_LOGO_MAP[k];
    const fam = matchOrgFamilyLogo(k);
    if (fam) return fam;
  }

  const primaryHint = primary.join(' ');
  const abbrKeys = [abbr]
    .map(normalizeLogoKey)
    .filter(Boolean)
    .flatMap((k) => {
      const stripped = stripCollectorHash(k);
      return [k, stripped, stripLegalSuffix(stripped)];
    })
    .filter(Boolean);

  for (const k of abbrKeys) {
    if (k === 'appsc' && primaryHint.includes('arunachal')) continue;
    if (k === 'mpsc' && /manipur|meghalaya|mizoram/.test(primaryHint)) continue;
    if (k === 'ncl' && /chemical|laboratory/.test(primaryHint)) return ORG_LOGO_DIR + 'csir.webp';
    if (ORG_LOGO_MAP[k]) return ORG_LOGO_MAP[k];
    const fam = matchOrgFamilyLogo(k);
    if (fam) return fam;
  }
  return null;
}

const NON_CIRCULAR_BANNER_LOGOS = new Set([
  'bel.webp', 'canara-bank.svg', 'csl.png', 'ecil.svg', 'esic.png',
  'exim-bank.webp', 'fci.svg', 'gpsc-gj.png', 'hal.webp', 'hpcl.png', 'hpsc.png',
  'ibps.webp', 'icmr.svg', 'iiit-guwahati.webp', 'iit-dharwad.png', 'indian-navy.png',
  'ippb.png', 'kerala-govt.png', 'ladakh.png', 'lic.png', 'mazagon-dock.svg',
  'mizoram-psc.png', 'nhpc.png', 'niftem.png', 'niper-hyderabad.png',
  'nit-andhra-pradesh.png', 'nit-goa.png', 'npcil.gif', 'ntpc.svg', 'pgcil.svg', 'railtel.png',
  'rpsc.png', 'sebi.png', 'sidbi.png', 'upsc.png',
]);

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
    const unlockQuestions = job.unlock_questions || [];
    const eligHtml = renderEligibilityFn ? renderEligibilityFn(eligStatus, unlockQuestions) : (
      eligStatus === 'ELIGIBLE' ? '<span class="job-item__elig job-item__elig--pass">Eligible</span>' :
      eligStatus === 'NOT_ELIGIBLE' ? '<span class="job-item__elig job-item__elig--fail">Not eligible</span>' : ''
    );
    const unlockPromptsHtml = unlockQuestions.length > 0
      ? unlockQuestions.map(q => {
          const prompt = q.prompt || 'Update your profile';
          const field = q.field || '';
          let linkHref = '/onboarding';
          if (field === 'age' || field === 'date_of_birth') linkHref = '/onboarding?step=0';
          else if (field === 'education' || field === 'qualification' || field === 'study_mode') linkHref = '/onboarding?step=1';
          else if (field.startsWith('experience') || field === 'employment') linkHref = '/onboarding?step=2';
          else if (field === 'amie_enrolment_date') linkHref = '/onboarding?step=1';
          else if (field === 'color_blindness') linkHref = '/onboarding?step=0';
          else if (field === 'ap_ts_local_zone') linkHref = '/onboarding';
          return `<a href="${esc(linkHref)}" class="job-item__unlock-link" data-field="${esc(field)}" title="${esc(prompt)}"><span class="job-item__unlock-text">Small tweak →</span></a>`;
        }).join('') : '';
    const reasonsHtml = renderReasonsFn ? renderReasonsFn(job) : '';
    const saved = isSavedFn(job);
    const saveBtnHtml = showSave && bookmarkHtmlFn ? bookmarkHtmlFn(job, saved) : '';
    const logoPath = getOrgLogoPath(job.organisation_slug, job.organisation_abbr, job.organisation_name);
    const logoFile = logoPath ? logoPath.slice(logoPath.lastIndexOf('/') + 1).toLowerCase() : '';
    const useLogo = logoPath && !NON_CIRCULAR_BANNER_LOGOS.has(logoFile);
    const logoHtml = useLogo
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
          ${unlockPromptsHtml}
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
          ${dl.pillText ? renderStatusBadge(dl.tone === 'warn' ? 'CLOSING_SOON' : dl.tone === 'info' ? 'OPENING_SOON' : dl.tone === 'muted' ? 'CLOSED' : 'OPEN', dl.pillText, { compact: true, esc }) : ''}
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
