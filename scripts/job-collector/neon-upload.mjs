import { availableJobSlug, availableUpdateSlug } from '../../functions/_shared/jobSlugs.js';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqlOne, sqlQuery, isSqlConfigured } from '../../functions/_shared/databaseClient.js';
import { ALL_LOCATIONS, RECRUITMENT_CATEGORIES, UPDATE_TYPES } from '../../functions/_shared/masters.js';
import { PRIORITY_ORGANISATIONS, buildJobSlug, buildOrgSlug, buildUpdateSlug, getCanonicalBase } from '../../functions/_shared/seoCatalog.js';
import { enqueueIndexingEvent } from '../../functions/_shared/indexingApi.js';
import { inferExperienceSpec, inferAgeSpec } from '../../public/assets/js/streams.js';
import { extractDepartmentalRestriction } from '../../functions/_shared/departmental.js';
import { SOURCES, isOfficialHost } from './sources.mjs';
import { cleanUrl } from './network.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const sha256 = value => createHash('sha256').update(String(value || '')).digest('hex');
const norm = value => String(value || '').trim().toLowerCase();
const compact = value => String(value || '').replace(/\s+/g, ' ').trim();

const UPLOADABLE_STATUSES = new Set([
  'DOCUMENT_READ_NEEDS_REVIEW',
  'OCR_NEEDS_REVIEW',
  'SCANNED_PDF_NEEDS_REVIEW',
  'OFFICIAL_PAGE_ONLY',
  'PORTAL_REVIEW_NEEDED',
]);

const GROUP_TO_CATEGORY = {
  central: 'Central Government',
  railway: 'Railways',
  bank: 'Banking',
  psu: 'PSU',
  state: 'State Government',
  science: 'Research Institutions',
  health: 'Healthcare',
  directory: 'Central Government',
  board: 'Central Government',
};

const SOURCE_STATE_BY_PREFIX = [
  ['appsc', 'Andhra Pradesh'], ['tspsc', 'Telangana'], ['arunachal-psc', 'Arunachal Pradesh'],
  ['assam-psc', 'Assam'], ['bihar-psc', 'Bihar'], ['cg-psc', 'Chhattisgarh'], ['goa-psc', 'Goa'],
  ['gujarat-psc', 'Gujarat'], ['haryana-psc', 'Haryana'], ['hp-psc', 'Himachal Pradesh'],
  ['jharkhand-psc', 'Jharkhand'], ['karnataka-psc', 'Karnataka'], ['kerala-psc', 'Kerala'],
  ['mp-psc', 'Madhya Pradesh'], ['maharashtra-psc', 'Maharashtra'], ['manipur-psc', 'Manipur'],
  ['meghalaya-psc', 'Meghalaya'], ['mizoram-psc', 'Mizoram'], ['nagaland-psc', 'Nagaland'],
  ['odisha-psc', 'Odisha'], ['punjab-psc', 'Punjab'], ['rajasthan-psc', 'Rajasthan'],
  ['sikkim-psc', 'Sikkim'], ['tn-psc', 'Tamil Nadu'], ['tripura-psc', 'Tripura'],
  ['up-psc', 'Uttar Pradesh'], ['wb-psc', 'West Bengal'], ['jk-psc', 'Jammu and Kashmir'],
  ['dsssb', 'Delhi'], ['py-government', 'Puducherry'], ['chandigarh', 'Chandigarh'],
  ['ladakh', 'Ladakh'], ['andaman', 'Andaman and Nicobar Islands'],
  ['dd-dnh', 'Dadra and Nagar Haveli and Daman and Diu'], ['lakshadweep', 'Lakshadweep'],
];

const HOST_STATE_HINTS = [
  [/\bap\.gov\.in$/i, 'Andhra Pradesh'], [/\b(?:ts|tg|tgpsc)\.gov\.in$/i, 'Telangana'],
  [/\bapsc\.nic\.in$|\bassam\.gov\.in$/i, 'Assam'], [/\bbihar\.gov\.in$/i, 'Bihar'],
  [/\bcg\.gov\.in$/i, 'Chhattisgarh'], [/\bgoa\.gov\.in$/i, 'Goa'], [/\bgujarat\.gov\.in$/i, 'Gujarat'],
  [/\b(?:hpsc|haryana)\.gov\.in$/i, 'Haryana'], [/\bhp\.gov\.in$/i, 'Himachal Pradesh'],
  [/\bjharkhand\.gov\.in$/i, 'Jharkhand'], [/\b(?:kar\.nic\.in|karnataka\.gov\.in)$/i, 'Karnataka'],
  [/\bkerala(?:psc)?\.gov\.in$/i, 'Kerala'], [/\bmp(?:psc)?\.gov\.in$/i, 'Madhya Pradesh'],
  [/\bmaharashtra\.gov\.in$/i, 'Maharashtra'], [/\bmpscmanipur\.gov\.in$|\bmanipur\.gov\.in$/i, 'Manipur'],
  [/\bmeghalaya\.gov\.in$/i, 'Meghalaya'], [/\bmizoram\.gov\.in$/i, 'Mizoram'],
  [/\bnagaland\.gov\.in$/i, 'Nagaland'], [/\b(?:opsc|odisha)\.gov\.in$/i, 'Odisha'],
  [/\bppsc\.gov\.in$|\bpunjab\.gov\.in$/i, 'Punjab'], [/\brajasthan\.gov\.in$/i, 'Rajasthan'],
  [/\bsikkim\.gov\.in$/i, 'Sikkim'], [/\b(?:tnpsc|tn)\.gov\.in$/i, 'Tamil Nadu'],
  [/\btripura\.gov\.in$/i, 'Tripura'], [/\bup(?:psc)?\.(?:up\.)?(?:gov|nic)\.in$/i, 'Uttar Pradesh'],
  [/\bwb\.gov\.in$/i, 'West Bengal'], [/\bjk(?:psc)?\.(?:gov|nic)\.in$/i, 'Jammu and Kashmir'],
  [/\bdelhi\.gov\.in$/i, 'Delhi'], [/\bpy\.gov\.in$/i, 'Puducherry'],
  [/\bchandigarh\.gov\.in$/i, 'Chandigarh'], [/\bladakh\.gov\.in$/i, 'Ladakh'],
  [/\bandaman\.gov\.in$/i, 'Andaman and Nicobar Islands'], [/\bddd\.gov\.in$/i, 'Dadra and Nagar Haveli and Daman and Diu'],
  [/\blakshadweep\.gov\.in$/i, 'Lakshadweep'],
];

const PRIORITY_CAT_MAP = {
  Central: 'Central Government',
  Research: 'Research Institutions',
  Defence: 'Defence',
  PSU: 'PSU',
  Banking: 'Banking',
  Railways: 'Railways',
};

const CANONICAL_SOURCE_ALIAS = new Map([
  ['ssc-central', 'ssc'], ['ssc-eastern', 'ssc'], ['ssc-kk', 'ssc'], ['ssc-mpr', 'ssc'],
  ['ssc-ner', 'ssc'], ['ssc-nr', 'ssc'], ['ssc-nwr', 'ssc'], ['ssc-southern', 'ssc'],
  ['ssc-western', 'ssc'], ['upsc-capf', 'upsc'], ['rrb-india', 'rrb-chandigarh'],
]);

function parseEnvFile(path) {
  const vars = {};
  if (!existsSync(path)) return vars;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

export function loadCollectorEnv(repoRoot = REPO_ROOT, baseEnv = process.env) {
  const fileVars = {
    ...parseEnvFile(join(repoRoot, '.env')),
    ...parseEnvFile(join(repoRoot, '.dev.vars')),
  };
  const merged = { ...fileVars, ...baseEnv };
  if (!merged.DATABASE_URL && merged.DATABASE_URL_UNPOOLED) {
    merged.DATABASE_URL = merged.DATABASE_URL_UNPOOLED;
  }
  if (!merged.DATABASE_PROVIDER && merged.DATABASE_URL) {
    merged.DATABASE_PROVIDER = 'neon';
  }
  return merged;
}

export function redactDbError(error) {
  return String(error?.message || error || 'Database error')
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 220);
}

function todayIstDateStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function validDate(value) {
  const s = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : '';
}

function singleFact(facts, key) {
  const values = [...new Set((facts?.[key] || []).map(f => JSON.stringify(f.value)))];
  return values.length === 1 ? JSON.parse(values[0]) : null;
}

function inferState(sourceId, host, title) {
  for (const [prefix, state] of SOURCE_STATE_BY_PREFIX) {
    if (sourceId === prefix) return state;
  }
  for (const [pattern, state] of HOST_STATE_HINTS) {
    if (pattern.test(host)) return state;
  }
  const lowerTitle = norm(title);
  for (const loc of ALL_LOCATIONS) {
    if (loc.name.length >= 4 && new RegExp('\\b' + loc.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(lowerTitle)) {
      return loc.name;
    }
  }
  return 'All India';
}

function inferCategory(sourceGroup, title, officialUrl, state) {
  const hay = `${title} ${officialUrl}`.toLowerCase();
  if (sourceGroup && GROUP_TO_CATEGORY[sourceGroup] && sourceGroup !== 'board' && sourceGroup !== 'directory') {
    return GROUP_TO_CATEGORY[sourceGroup];
  }
  if (/\b(?:rrb|rrc|railway)\b/.test(hay)) return 'Railways';
  if (/\b(?:ibps|sbi|rbi|nabard|bank|grameen)\b/.test(hay)) return 'Banking';
  if (/\b(?:lic|niacl|uiic|nicl|oicl|insurance)\b/.test(hay)) return 'Insurance';
  if (/\b(?:aiims|icmr|nimhans|jipmer|medical|hospital|nursing|health)\b/.test(hay)) return 'Healthcare';
  if (/\b(?:isro|drdo|barc|csir|icar|research|laboratory|institute of science)\b/.test(hay)) return 'Research Institutions';
  if (/\b(?:university|iit|nit|iiit|central university|college)\b/.test(hay)) return 'Government Universities';
  if (/\b(?:court|judicial|judiciary|district judge|high court)\b/.test(hay)) return 'Judiciary';
  if (/\b(?:police|constable|sub[- ]?inspector|si recruitment)\b/.test(hay)) return 'Police';
  if (/\b(?:army|navy|air force|agniveer|defence|bsf|crpf|cisf|itbp|ssb|cds|nda)\b/.test(hay)) return 'Defence';
  if (/\b(?:apprentice|apprenticeship)\b/.test(hay)) return 'Government Apprenticeships';
  if (/\b(?:ntpc|bhel|bel|gail|ongc|iocl|hal|sail|coal india|pgcil|nhpc|railtel|ecil|psu)\b/.test(hay)) return 'PSU';
  if (state && state !== 'All India') return 'State Government';
  return 'Central Government';
}

function inferScope(category, state) {
  if (category === 'State Government' || (state && state !== 'All India')) return 'STATE';
  if (category === 'PSU') return 'PSU';
  if (category === 'Autonomous Institutions') return 'AUTONOMOUS';
  return 'CENTRAL';
}

function inferEmploymentType(title) {
  const t = String(title || '');
  if (/\bapprentice/i.test(t)) return 'Apprenticeship';
  if (/\bcontract(?:ual)?\b/i.test(t)) return 'Contractual';
  if (/\bfixed[- ]term\b/i.test(t)) return 'Fixed-Term';
  if (/\btrainee\b/i.test(t)) return 'Trainee';
  return 'Permanent';
}

function inferSelectionProcess(selectionText) {
  const text = String(selectionText || '').toLowerCase();
  if (!text) return [];
  const list = [];
  if (/\bcbt\b|computer[- ]based/i.test(text)) list.push('CBT Only');
  else if (/\bwritten/i.test(text)) list.push('Written Examination Only');
  if (/\binterview\b/i.test(text) && !/\bno interview\b/i.test(text)) list.push('Interview Only');
  if (/\bgate\b/i.test(text)) list.push('GATE-based Selection');
  if (/\bskill test|typing|trade test\b/i.test(text)) list.push('Skill Test');
  if (/\bphysical|pet|pst\b/i.test(text)) list.push('Physical Test');
  if (/\bmerit\b/i.test(text) && !list.length) list.push('Merit-based Selection');
  return [...new Set(list)];
}

function cleanHostnameLabel(host) {
  const stripped = String(host || '')
    .toLowerCase()
    .replace(/^(?:www|careers?|recruit(?:ment)?|apply|portal|cdn|assets|online|exam)\./, '')
    .replace(/\.(?:gov|nic|ac|res|edu|org|co)\.in$|\.(?:in|org|com|net)$/i, '');
  const parts = stripped.split('.').filter(Boolean);
  const token = parts[0] || 'government';
  if (token.length <= 6) return token.toUpperCase();
  return token.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function extractTitleOrgCandidate(title) {
  const cleaned = compact(title)
    .replace(/^(?:latest|apply\s+online|download|official|sarkari)\s+/i, '')
    .replace(/^\s*\[[^\]]+\]\s*/, '');
  const split = cleaned.split(/\s+(?:recruitment|vacanc(?:y|ies)|notification|advertisement|advt\.?|admit[ -]?card|hall[ -]?ticket|exam(?:ination)?\s+(?:date|schedule)|answer[ -]?key|result|corrigendum|addendum|extension|notice\s+for|invit(?:es|ing)|20\d{2})\b/i);
  const prefix = compact(split[0] || '').replace(/[:\-–|,]+$/, '').trim();
  if (prefix.length < 2 || prefix.length > 90) return '';
  if (/^(?:government|central government|state government|online form|job|jobs|notice|important|download|latest|recruitment)$/i.test(prefix)) return '';
  return prefix;
}

function matchPriorityOrg(title, host, sourceId) {
  const canonicalId = /^rrb-(?!india$)/.test(sourceId) ? 'rrb' : (CANONICAL_SOURCE_ALIAS.get(sourceId) || sourceId);
  if (canonicalId) {
    const byId = PRIORITY_ORGANISATIONS.find(o => o.slug === canonicalId || norm(o.abbr) === norm(canonicalId) ||
      (canonicalId === 'rrb-chandigarh' && o.slug === 'rrb'));
    if (byId) return byId;
  }
  for (const org of PRIORITY_ORGANISATIONS) {
    try {
      const orgHost = new URL(org.website).hostname.replace(/^www\./, '').toLowerCase();
      if (host === orgHost || host.endsWith('.' + orgHost)) return org;
    } catch {}
    if (org.abbr && org.abbr.length >= 2) {
      const re = new RegExp('\\b' + org.abbr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
      if (re.test(title)) return org;
    }
    if (org.name && title.toLowerCase().includes(org.name.toLowerCase())) return org;
  }
  return null;
}

function resolveSourceMeta(item) {
  const officialId = (item.source_ids || []).find(id => {
    const src = SOURCES.find(s => s.id === id);
    return src && src.kind === 'official';
  });
  if (!officialId) return null;
  const canonical = CANONICAL_SOURCE_ALIAS.get(officialId) || officialId;
  return SOURCES.find(s => s.id === canonical) || SOURCES.find(s => s.id === officialId) || null;
}

export function resolveOfficialUrl(item, draft) {
  const itemUrl = cleanUrl(item?.url || '');
  const itemHost = itemUrl ? new URL(itemUrl).hostname : '';
  if (itemHost === 'rrb.indianrailways.gov.in' && new URL(itemUrl).pathname === '/getdata') {
    const boardUrl = (item.source_urls || []).find(u => {
      const cleaned = cleanUrl(u);
      return cleaned && isOfficialHost(new URL(cleaned).hostname) && new URL(cleaned).pathname !== '/getdata';
    });
    if (boardUrl) return cleanUrl(boardUrl);
    const src = resolveSourceMeta(item);
    return src ? cleanUrl(src.url) : 'https://rrb.indianrailways.gov.in/';
  }
  const candidates = [
    draft?.notification?.official_source_url,
    draft?.update?.official_url,
    draft?.document?.url,
    draft?.document?.page_url,
    item?.kind === 'official' ? item?.url : '',
  ];
  for (const candidate of candidates) {
    const cleaned = cleanUrl(candidate);
    if (cleaned && isOfficialHost(new URL(cleaned).hostname)) return cleaned;
  }
  return '';
}

function findExistingOrganisation(existingOrgs, { name, abbr, host, slug }) {
  const normName = norm(name);
  const normAbbr = norm(abbr);
  const normSlug = norm(slug);
  for (const org of existingOrgs) {
    if (normSlug && norm(org.slug) === normSlug) return org;
    if (normName && norm(org.organisation_name) === normName) return org;
    if (normAbbr && norm(org.abbreviation) === normAbbr) return org;
    if (host) {
      for (const rawUrl of [org.official_website, org.recruitment_page_url]) {
        try {
          const orgHost = new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
          if (orgHost && !['gov.in', 'nic.in'].includes(orgHost) && (host === orgHost || host.endsWith('.' + orgHost))) return org;
        } catch {}
      }
    }
  }
  if (normName) {
    for (const org of existingOrgs) {
      if (org.abbreviation && org.abbreviation.length >= 2) {
        const re = new RegExp('\\b' + org.abbreviation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
        if (re.test(name)) return org;
      }
    }
  }
  return null;
}

async function ensureOrganisation(env, existingOrgs, item, officialUrl, now) {
  const urlObj = new URL(officialUrl);
  const host = urlObj.hostname.replace(/^www\./, '').toLowerCase();
  const source = resolveSourceMeta(item);
  const priority = matchPriorityOrg(item.title, host, source?.id || '');
  const state = inferState(source?.id || '', host, item.title);
  const category = priority
    ? (PRIORITY_CAT_MAP[priority.category] || (RECRUITMENT_CATEGORIES.includes(priority.category) ? priority.category : inferCategory(source?.group, item.title, officialUrl, state)))
    : inferCategory(source?.group, item.title, officialUrl, state);

  let candidateName = priority?.name || source?.name || extractTitleOrgCandidate(item.title) || cleanHostnameLabel(host);
  let candidateAbbr = priority?.abbr || '';
  if (!candidateAbbr && candidateName.length <= 12 && /^[A-Z0-9\s.-]+$/.test(candidateName)) {
    candidateAbbr = candidateName;
  }
  const website = priority?.website || source?.url || `https://${urlObj.hostname}`;
  const recruitmentPage = source?.url || website;
  const candidateSlug = priority?.slug || buildOrgSlug({ abbreviation: candidateAbbr, organisation_name: candidateName });

  const matched = findExistingOrganisation(existingOrgs, {
    name: candidateName,
    abbr: candidateAbbr,
    host,
    slug: candidateSlug,
  });
  if (matched) return matched;

  const orgKey = priority?.slug || (/^rrb-/.test(source?.id || '') ? 'rrb' : source?.id) || norm(candidateName) || host;
  const organisationId = 'ORG_COL_' + sha256(orgKey).slice(0, 14);
  const safeBaseSlug = candidateSlug || ('org-' + organisationId.slice(-8).toLowerCase());
  const slugConflict = existingOrgs.some(o => norm(o.slug) === norm(safeBaseSlug));
  const finalSlug = slugConflict ? `${safeBaseSlug.slice(0, 60)}-${organisationId.slice(-6).toLowerCase()}` : safeBaseSlug;

  const row = await sqlOne(
    env,
    `INSERT INTO organisations (
       organisation_id, organisation_name, abbreviation, recruitment_category, state,
       official_website, recruitment_page_url, organisation_status, slug, indexable, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,TRUE,$9,$9)
     ON CONFLICT (organisation_id) DO UPDATE SET
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [
      organisationId,
      candidateName.slice(0, 180),
      candidateAbbr.slice(0, 40),
      category,
      state,
      website,
      recruitmentPage,
      finalSlug,
      now,
    ]
  );
  if (row) existingOrgs.push(row);
  return row;
}

function inferYear(item, draft, now) {
  const candidates = [
    draft?.notification?.advertisement_number,
    draft?.notification?.notification_date,
    draft?.notification?.application_start_date,
    draft?.notification?.application_end_date,
    draft?.update?.effective_date,
    item?.title,
  ];
  for (const val of candidates) {
    const match = /\b(202[4-9]|203[0-5])\b/.exec(String(val || ''));
    if (match) return match[1];
  }
  return todayIstDateStr(now).slice(0, 4);
}

async function resolveParentLinks(env, item, draft, orgId) {
  if (item.discovered_via) {
    const parentNotifId = 'NTF_COL_' + item.discovered_via;
    const parentJob = await sqlOne(
      env,
      'SELECT notification_id, job_id FROM job_posts WHERE notification_id = $1 ORDER BY created_at ASC LIMIT 1',
      [parentNotifId]
    );
    if (parentJob) return { notification_id: parentJob.notification_id, job_id: parentJob.job_id };
    const parentNotif = await sqlOne(env, 'SELECT notification_id FROM notifications WHERE notification_id = $1 LIMIT 1', [parentNotifId]);
    if (parentNotif) return { notification_id: parentNotif.notification_id, job_id: '' };
  }
  const advt = compact(draft?.update?.advertisement_number || draft?.notification?.advertisement_number || '');
  if (advt && advt.length >= 4) {
    const found = await sqlOne(
      env,
      `SELECT n.notification_id, COALESCE(j.job_id, '') AS job_id
       FROM notifications n
       LEFT JOIN job_posts j ON j.notification_id = n.notification_id
       WHERE ($1 = '' OR n.organisation_id = $1)
         AND lower(btrim(n.advertisement_number)) = lower(btrim($2))
       ORDER BY n.created_at DESC, j.created_at ASC
       LIMIT 1`,
      [orgId || '', advt]
    );
    if (found) return { notification_id: found.notification_id, job_id: found.job_id };
  }
  return { notification_id: '', job_id: '' };
}

function buildUpdateDescription(org, updateType, advt, effectiveDate, document) {
  const parts = [`${org?.organisation_name || 'Official authority'} published ${updateType} update`];
  if (advt) parts[0] += ` (Advt: ${advt})`;
  parts[0] += '.';
  if (effectiveDate) parts.push(`Date referenced: ${effectiveDate}.`);
  if (document?.sha256) parts.push('Official PDF notice verified from approved portal.');
  parts.push('Check the official notice link for full candidate instructions.');
  return parts.join(' ').slice(0, 1200);
}

async function uploadRecruitmentItem(env, item, draft, org, officialUrl, now) {
  const notice = draft?.notification || {};
  const facts = draft?.extraction?.facts || {};
  const advt = compact(notice.advertisement_number || singleFact(facts, 'advertisement_number') || '');
  const year = inferYear(item, draft, new Date(now));
  const pdfUrl = cleanUrl(notice.notification_pdf_url || draft?.document?.url || '');
  const validPdfUrl = pdfUrl && /\.pdf(?:$|\?)/i.test(pdfUrl) && isOfficialHost(new URL(pdfUrl).hostname) ? pdfUrl : '';
  const appUrl = cleanUrl(notice.application_url || '');
  const validAppUrl = appUrl && isOfficialHost(new URL(appUrl).hostname) ? appUrl : '';
  const notifDate = validDate(notice.notification_date || singleFact(facts, 'notification_date')) || todayIstDateStr(new Date(now));
  const startDate = validDate(notice.application_start_date || singleFact(facts, 'application_start_date'));
  const endDate = validDate(notice.application_end_date || singleFact(facts, 'application_end_date'));
  const collectorNotifId = 'NTF_COL_' + item.id;

  const existingAdminNotif = await sqlOne(
    env,
    `SELECT notification_id, publication_status
     FROM notifications
     WHERE notification_id <> $1
       AND (
         ($2 <> '' AND organisation_id = $3 AND lower(btrim(advertisement_number)) = lower(btrim($2)) AND recruitment_year = $4)
         OR ($5 <> '' AND official_source_url = $5)
         OR ($6 <> '' AND notification_pdf_url = $6)
       )
     LIMIT 1`,
    [collectorNotifId, advt, org.organisation_id, year, officialUrl, validPdfUrl]
  );

  if (existingAdminNotif && !String(existingAdminNotif.notification_id).startsWith('NTF_COL_')) {
    return { kind: 'recruitment', action: 'skipped_existing_admin', notification_id: existingAdminNotif.notification_id, job_ids: [] };
  }

  const notifId = existingAdminNotif?.notification_id || collectorNotifId;
  await sqlOne(
    env,
    `INSERT INTO notifications (
       notification_id, organisation_id, advertisement_number, notification_title, recruitment_year,
       notification_pdf_url, official_source_url, application_url, notification_date,
       application_start_date, application_end_date, application_end_time, publication_status,
       published_at, source_verified_at, created_by, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'23:59','PUBLISHED',$12,$12,'collectjobs',$12,$12)
     ON CONFLICT (notification_id) DO UPDATE SET
       organisation_id = EXCLUDED.organisation_id,
       advertisement_number = CASE WHEN notifications.advertisement_number = '' THEN EXCLUDED.advertisement_number ELSE notifications.advertisement_number END,
       notification_title = EXCLUDED.notification_title,
       recruitment_year = EXCLUDED.recruitment_year,
       notification_pdf_url = CASE WHEN EXCLUDED.notification_pdf_url <> '' THEN EXCLUDED.notification_pdf_url ELSE notifications.notification_pdf_url END,
       official_source_url = EXCLUDED.official_source_url,
       application_url = CASE WHEN EXCLUDED.application_url <> '' THEN EXCLUDED.application_url ELSE notifications.application_url END,
       notification_date = CASE WHEN notifications.notification_date = '' THEN EXCLUDED.notification_date ELSE notifications.notification_date END,
       application_start_date = CASE WHEN EXCLUDED.application_start_date <> '' THEN EXCLUDED.application_start_date ELSE notifications.application_start_date END,
       application_end_date = CASE WHEN EXCLUDED.application_end_date <> '' THEN EXCLUDED.application_end_date ELSE notifications.application_end_date END,
       publication_status = 'PUBLISHED',
       published_at = CASE WHEN notifications.published_at = '' THEN EXCLUDED.published_at ELSE notifications.published_at END,
       source_verified_at = CASE WHEN notifications.source_verified_at = '' THEN EXCLUDED.source_verified_at ELSE notifications.source_verified_at END,
       updated_at = EXCLUDED.updated_at
     RETURNING notification_id`,
    [
      notifId,
      org.organisation_id,
      advt,
      compact(notice.notification_title || item.title).slice(0, 220),
      year,
      validPdfUrl,
      officialUrl,
      validAppUrl,
      notifDate,
      startDate,
      endDate,
      now,
    ]
  );

  const ageRange = singleFact(facts, 'age_range');
  const ageCutoff = validDate(singleFact(facts, 'age_cutoff_date'));
  const qualText = compact(singleFact(facts, 'qualification_text') || '').slice(0, 400);
  const expText = compact(singleFact(facts, 'experience_text') || '').slice(0, 300);
  const payText = compact(singleFact(facts, 'pay_text') || '').slice(0, 200);
  const feeText = compact(singleFact(facts, 'application_fee_text') || '').slice(0, 300);
  const selProcess = inferSelectionProcess(singleFact(facts, 'selection_text'));
  const selText = selProcess.join(' ').toLowerCase();
  const scope = inferScope(org.recruitment_category, org.state);
  const locations = org.state && org.state !== 'All India' ? [org.state] : ['All India'];
  const fallbackTotal = singleFact(facts, 'total_vacancies');

  const rawPosts = Array.isArray(draft?.jobs) && draft.jobs.length > 0
    ? draft.jobs
    : [{
        job_title: compact(notice.notification_title || item.title).slice(0, 180),
        total_vacancies: Number.isInteger(fallbackTotal) ? fallbackTotal : 0,
        category_vacancies: {},
        horizontal_vacancies: {},
        source_page_reference: draft?.document?.sha256 ? 'Official PDF' : 'Official portal notice',
      }];

  const jobIds = [];
  const base = getCanonicalBase(env);
  for (let index = 0; index < rawPosts.length; index++) {
    const post = rawPosts[index];
    const jobTitle = compact(post.job_title || item.title).slice(0, 180);
    const jobHash = sha256(JSON.stringify([notifId, index, norm(jobTitle)])).slice(0, 16);
    const jobId = 'JOB_COL_' + jobHash;
    const baseSlug = buildJobSlug({
      job_id: jobId,
      job_title: jobTitle,
      organisation_abbr: org.abbreviation,
      organisation_name: org.organisation_name,
      recruitment_year: year,
      application_start_date: startDate || notifDate,
    });
    const finalSlug = await availableJobSlug(env, jobId, baseSlug, advt, true);
    const totalVacancies = Number.isInteger(post.total_vacancies) && post.total_vacancies >= 0 ? post.total_vacancies : 0;
    const categoryJson = post.category_vacancies && Object.keys(post.category_vacancies).length > 0
      ? { ...(post.category_vacancies.total ? { total: post.category_vacancies.total } : { total: post.category_vacancies }),
          ...(post.horizontal_vacancies && Object.keys(post.horizontal_vacancies).length ? { horizontal: post.horizontal_vacancies } : {}) }
      : {};
    const extraNotes = [
      feeText ? `Application fee (from notice): ${feeText}` : '',
      post.source_page_reference ? `Source reference: ${post.source_page_reference}` : '',
    ].filter(Boolean).join('\n');

    const postText = [expText, qualText, extraNotes, post.job_description].filter(Boolean).join('. ');
    const postAgeSpec = inferAgeSpec(postText);
    const resolvedAgeCutoff = ageCutoff || postAgeSpec.age_cutoff_date || '';
    const postMinAge = Number.isInteger(post.minimum_age) ? post.minimum_age : (ageRange?.min ?? postAgeSpec.minimum_age ?? null);
    const postMaxAge = Number.isInteger(post.maximum_age) ? post.maximum_age : (ageRange?.max ?? postAgeSpec.maximum_age ?? null);
    const postExpSpec = inferExperienceSpec(postText);
    const deptSpec = extractDepartmentalRestriction({
      job_title: jobTitle,
      qualification_summary: qualText,
      additional_conditions: extraNotes,
      job_description: compact(post.job_description || ''),
      organisation_name: org.organisation_name,
      organisation_abbr: org.abbreviation,
    });

    await sqlOne(
      env,
      `INSERT INTO job_posts (
         job_id, notification_id, organisation_id, job_title, department, recruitment_category,
         recruitment_scope, employment_type, locations_json, total_vacancies, category_vacancies_json,
         minimum_age, maximum_age, age_cutoff_date, qualification_summary, experience_summary,
         pay_level, selection_process_json, application_fee_json, application_start_date,
         application_end_date, application_end_time, additional_conditions, eligibility_rule_version,
         publication_status, slug, indexable, published_at, source_verified_at, official_source_url,
         gate_required, interview_required, cbt_only, job_description, created_at, updated_at
       ) VALUES ($1,$2,$3,$4,'',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'{}',$18,$19,'23:59',$20,1,'PUBLISHED',$21,TRUE,$22,$22,$23,$24,$25,$26,$27,$22,$22)
       ON CONFLICT (job_id) DO UPDATE SET
         total_vacancies = CASE WHEN EXCLUDED.total_vacancies > 0 THEN EXCLUDED.total_vacancies ELSE job_posts.total_vacancies END,
         category_vacancies_json = CASE WHEN job_posts.category_vacancies_json LIKE '%"streams"%' THEN job_posts.category_vacancies_json WHEN EXCLUDED.category_vacancies_json <> '{}' THEN EXCLUDED.category_vacancies_json ELSE job_posts.category_vacancies_json END,
         age_cutoff_date = CASE WHEN job_posts.age_cutoff_date = '' THEN EXCLUDED.age_cutoff_date ELSE job_posts.age_cutoff_date END,
         application_start_date = CASE WHEN EXCLUDED.application_start_date <> '' THEN EXCLUDED.application_start_date ELSE job_posts.application_start_date END,
         application_end_date = CASE WHEN EXCLUDED.application_end_date <> '' THEN EXCLUDED.application_end_date ELSE job_posts.application_end_date END,
         official_source_url = EXCLUDED.official_source_url,
         publication_status = 'PUBLISHED',
         published_at = CASE WHEN job_posts.published_at = '' THEN EXCLUDED.published_at ELSE job_posts.published_at END,
         source_verified_at = CASE WHEN job_posts.source_verified_at = '' THEN EXCLUDED.source_verified_at ELSE job_posts.source_verified_at END,
         updated_at = EXCLUDED.updated_at
       RETURNING job_id`,
      [
        jobId,
        notifId,
        org.organisation_id,
        jobTitle,
        org.recruitment_category || 'Central Government',
        scope,
        inferEmploymentType(jobTitle),
        JSON.stringify(locations),
        totalVacancies,
        JSON.stringify(categoryJson),
        postMinAge,
        postMaxAge,
        resolvedAgeCutoff,
        qualText,
        expText,
        payText,
        JSON.stringify(selProcess),
        startDate,
        endDate,
        extraNotes,
        finalSlug,
        now,
        officialUrl,
        selText.includes('gate'),
        selText.includes('interview') && !selText.includes('no interview'),
        selText.includes('cbt') && !selText.includes('interview'),
        compact(post.job_description || ''),
      ]
    );

    const ruleGroup = {
      education: {
        type: 'MANUAL_VERIFICATION',
        description: qualText || 'Verify exact educational qualification, age, and experience conditions in the official notice.',
      },
      experience: {
        mandatory: postExpSpec.min_experience_months > 0,
        freshers_eligible: postExpSpec.freshers_eligible || postExpSpec.min_experience_months === 0,
        min_experience_months: postExpSpec.min_experience_months,
        post_qualification_only: postExpSpec.post_qualification_only,
        allowed_domains: postExpSpec.allowed_domains,
      },
      meta: {
        required_citizenship: 'Indian',
        departmental_only: deptSpec.departmental_only,
        eligible_departments: deptSpec.eligible_departments,
        allow_govt_deputation: deptSpec.allow_govt_deputation,
      },
    };
    await sqlQuery(
      env,
      `INSERT INTO eligibility_rules (
         rule_id, job_id, rule_version, rule_group_json, source_page_reference, mandatory,
         verification_status, created_by, created_at, updated_at
       ) VALUES ($1,$2,1,$3,$4,TRUE,'COLLECTED','collectjobs',$5,$5)
       ON CONFLICT (rule_id) DO UPDATE SET
         rule_group_json = EXCLUDED.rule_group_json,
         updated_at = EXCLUDED.updated_at
       WHERE eligibility_rules.created_by = 'collectjobs'`,
      ['RUL_' + jobId, jobId, JSON.stringify(ruleGroup), String(post.source_page_reference || ''), now]
    );

    await sqlQuery(
      env,
      `INSERT INTO official_sources (
         source_id, entity_type, entity_id, source_title, source_url, source_type,
         verified_at, verified_by, status, created_at
       ) VALUES ($1,'JOB',$2,$3,$4,'OFFICIAL_NOTIFICATION',$5,'collectjobs','VERIFIED',$5)
       ON CONFLICT (source_id) DO NOTHING`,
      ['SRC_' + jobId, jobId, jobTitle, officialUrl, now]
    );

    if (validAppUrl && endDate && endDate >= todayIstDateStr(new Date(now)) && compact(post.job_description || '')) {
      await enqueueIndexingEvent(env, {
        url: `${base}/jobs/${finalSlug}`,
        entityType: 'JOB',
        entityId: jobId,
        actionType: 'URL_UPDATED',
      }).catch(() => {});
    }
    jobIds.push(jobId);
  }

  return { kind: 'recruitment', action: 'published', notification_id: notifId, job_ids: jobIds, organisation_id: org.organisation_id };
}

async function uploadUpdateItem(env, item, draft, org, officialUrl, now) {
  const upd = draft?.update || {};
  const facts = draft?.extraction?.facts || {};
  const rawType = upd.update_type || item.update_type || 'Corrigendum';
  const updateType = UPDATE_TYPES.includes(rawType) ? rawType : 'Corrigendum';
  const updateTitle = compact(upd.update_title || item.title).slice(0, 220);
  const effectiveDate = validDate(upd.effective_date || singleFact(facts, 'exam_date') || singleFact(facts, 'notification_date')) || todayIstDateStr(new Date(now));
  const updateId = 'UPD_COL_' + item.id;

  const existingDuplicate = await sqlOne(
    env,
    `SELECT update_id FROM job_updates
     WHERE update_id <> $1
       AND official_url <> '' AND lower(official_url) = lower($2)
       AND lower(update_title) = lower($3)
     LIMIT 1`,
    [updateId, officialUrl, updateTitle]
  );
  if (existingDuplicate && !String(existingDuplicate.update_id).startsWith('UPD_COL_')) {
    return { kind: 'update', update_type: updateType, action: 'skipped_existing_admin', update_id: existingDuplicate.update_id };
  }

  const resolvedId = existingDuplicate?.update_id || updateId;
  const links = await resolveParentLinks(env, item, draft, org?.organisation_id || '');
  const advt = compact(upd.advertisement_number || singleFact(facts, 'advertisement_number') || '');
  const description = compact(upd.description || '') || buildUpdateDescription(org, updateType, advt, effectiveDate, draft?.document);
  const baseSlug = buildUpdateSlug({ update_id: resolvedId, update_title: updateTitle });
  const slug = await availableUpdateSlug(env,resolvedId,baseSlug);

  await sqlOne(
    env,
    `INSERT INTO job_updates (
       update_id, notification_id, job_id, update_type, update_title, description,
       official_url, effective_date, published_at, created_by, slug, seo_title, meta_description, indexable
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'collectjobs',$10,'','',TRUE)
     ON CONFLICT (update_id) DO UPDATE SET
       notification_id = CASE WHEN job_updates.notification_id = '' THEN EXCLUDED.notification_id ELSE job_updates.notification_id END,
       job_id = CASE WHEN job_updates.job_id = '' THEN EXCLUDED.job_id ELSE job_updates.job_id END,
       update_type = EXCLUDED.update_type,
       update_title = EXCLUDED.update_title,
       description = EXCLUDED.description,
       official_url = EXCLUDED.official_url,
       effective_date = EXCLUDED.effective_date
     RETURNING update_id`,
    [
      resolvedId,
      links.notification_id,
      links.job_id,
      updateType,
      updateTitle,
      description,
      officialUrl,
      effectiveDate,
      now,
      slug,
    ]
  );

  return {
    kind: 'update',
    update_type: updateType,
    action: 'published',
    update_id: resolvedId,
    notification_id: links.notification_id,
    job_id: links.job_id,
    standalone: !links.notification_id && !links.job_id,
    organisation_id: org?.organisation_id || '',
  };
}

export async function uploadCollectedToNeon({ root, state, env, now = new Date(), refresh = false, itemIds = null, readDraft }) {
  const report = {
    status: 'skipped',
    reason: '',
    organisations_created: 0,
    notifications_published: 0,
    jobs_published: 0,
    updates_published: 0,
    standalone_updates: 0,
    skipped_unready: 0,
    already_synced: 0,
    failed: 0,
    items: [],
    errors: [],
  };
  if (!env || !isSqlConfigured(env)) {
    report.reason = 'DATABASE_URL not configured';
    return report;
  }

  let existingOrgs;
  try {
    const orgRes = await sqlQuery(
      env,
      'SELECT organisation_id, organisation_name, abbreviation, official_website, recruitment_page_url, recruitment_category, state, slug, organisation_status FROM organisations'
    );
    existingOrgs = orgRes.rows || [];
  } catch (error) {
    report.status = 'failed';
    const msg = error?.pgCode === '42P01' || /does not exist/i.test(String(error?.message || ''))
      ? 'Neon schema tables missing. Run npm run db:init:neon -- --confirm-empty-target first.'
      : redactDbError(error);
    report.reason = msg;
    report.errors.push({ error: msg });
    return report;
  }

  const startOrgCount = existingOrgs.length;
  const stamp = now.toISOString();
  const candidates = Object.values(state.items || {}).filter(item => !itemIds || itemIds.has(item.id));

  for (const item of candidates) {
    if (!UPLOADABLE_STATUSES.has(item.status)) {
      report.skipped_unready++;
      continue;
    }
    const draft = await readDraft(join(root, 'drafts', item.id + '.json'), null);
    const draftSig = draft ? sha256(JSON.stringify(draft)) : '';
    const syncSignature = sha256((item.document_hash || item.url) + '|' + (item.update_type || '') + '|' + draftSig);
    if (!refresh && item.neon_synced_hash === syncSignature) {
      report.already_synced++;
      continue;
    }
    const officialUrl = resolveOfficialUrl(item, draft);
    if (!officialUrl) {
      report.skipped_unready++;
      continue;
    }
    if (item.type !== 'update') {
      const notif = draft?.notification || {};
      const facts = draft?.extraction?.facts || {};
      const jobs = Array.isArray(draft?.jobs) ? draft.jobs : [];
      const todayIst = todayIstDateStr(now);
      const endDate = validDate(notif.application_end_date || singleFact(facts, 'application_end_date'));
      const hasValidFutureDeadline = Boolean(endDate) && endDate >= todayIst;
      const hasCoreFacts =
        Number(notif.total_vacancies) > 0 ||
        Number(singleFact(facts, 'total_vacancies')) > 0 ||
        Boolean(String(notif.qualification_summary || '').trim()) ||
        jobs.some(j =>
          Number(j?.total_vacancies) > 0 ||
          Boolean(String(j?.qualification_summary || '').trim()) ||
          Number(j?.maximum_age) > 0 ||
          Boolean(j?.category_vacancies?.streams?.length)
        );
      if (!hasValidFutureDeadline || !hasCoreFacts) {
        report.skipped_unready++;
        continue;
      }
    }
    try {
      const org = await ensureOrganisation(env, existingOrgs, item, officialUrl, stamp);
      const result = item.type === 'update'
        ? await uploadUpdateItem(env, item, draft, org, officialUrl, stamp)
        : await uploadRecruitmentItem(env, item, draft, org, officialUrl, stamp);

      item.neon_synced_hash = syncSignature;
      item.neon_synced_at = stamp;
      item.neon_publication_status = 'PUBLISHED';
      item.neon_record = result;

      if (result.kind === 'recruitment' && result.action === 'published') {
        report.notifications_published++;
        report.jobs_published += result.job_ids.length;
      } else if (result.kind === 'update' && result.action === 'published') {
        report.updates_published++;
        if (result.standalone) report.standalone_updates++;
      }
      report.items.push({ id: item.id, title: item.title, ...result });
    } catch (error) {
      report.failed++;
      const msg = redactDbError(error);
      report.errors.push({ id: item.id, title: item.title, error: msg });
    }
  }

  report.organisations_created = Math.max(0, existingOrgs.length - startOrgCount);
  if (report.notifications_published || report.updates_published || report.organisations_created) {
    await sqlQuery(
      env,
      `INSERT INTO audit_logs (audit_id, actor_user_id, actor_role, action_type, target_type, target_id, metadata_json, created_at)
       VALUES ($1,'system:collectjobs','COLLECTOR','COLLECTJOBS_NEON_UPLOAD','BATCH','collectjobs',$2,$3)`,
      [
        'AUD_' + randomUUID().replace(/-/g, '').slice(0, 14),
        JSON.stringify({
          organisations_created: report.organisations_created,
          notifications_published: report.notifications_published,
          jobs_published: report.jobs_published,
          updates_published: report.updates_published,
          standalone_updates: report.standalone_updates,
          failed: report.failed,
        }),
        stamp,
      ]
    ).catch(() => {});
  }

  report.status = report.failed > 0 ? 'partial' : 'ok';
  return report;
}
