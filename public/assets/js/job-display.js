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
