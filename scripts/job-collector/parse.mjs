import { parse } from 'parse5';
import { cleanUrl } from './network.mjs';
import { isOfficialHost } from './sources.mjs';

const JOB = /recruit|vacanc|advertis|employment|jobs?\b|appointment|engagement|corrigendum|addendum|extension|revised|notification|notice/i;
const NOISE = /\b(?:e-?tender|tender\s+notice|tenders?|procurement|quotation|auction|empane?lment\s+of\s+(?:vendor|agency|consultant|firm)|job\s+fairs?|rozgar\s+mela|recruitment\s+policy|reporting\s+vacancies)\b/i;
const GENERIC_NAV = /^(?:recruitment|latest notifications|job notifications|recruitment notices|careers|vacancies|advertisements|all jobs|recruitment advertisements|notifications|notification|advertisement|current advertisement|latest recruitment|recruitments|admit cards?|hall tickets?|results?|answer keys?|exam(?:ination)? dates?|exam(?:ination)? schedules?|syllabus|welcome to the new website of railway recruitment boards\.)\s*[›»]?$/i;
const UPDATE_RULES = [
  ['Recruitment Cancellation', /\b(?:cancel(?:led|lation)?|withdrawn|annulled)\b.*\b(?:recruitment|exam|notification|advt|vacanc|post)\b|\b(?:recruitment|exam(?:ination)?|notification|post)\b.*\b(?:cancel(?:led|lation)?|withdrawn|annulled)\b/i],
  ['Admit Card', /\b(?:admit[ -]?card|e-?admit|hall[ -]?ticket|call[ -]?letter)\b/i],
  ['Answer Key', /\b(?:answer[ -]?key|response[ -]?sheet|objection\s+(?:tracker|window|link|notice))\b/i],
  ['Final Selection', /\b(?:final\s+(?:result|selection|merit\s+list|panel)|provisional\s+allotment|selected\s+candidates\s+list)\b/i],
  ['Result', /\b(?:results?|score[ -]?cards?|mark[ -]?sheets?|cut[ -]?off\s+marks?|merit\s+list)\b/i],
  ['Document Verification', /\b(?:document\s+verification|dv\s+schedule|medical\s+exam(?:ination)?|re-?medical|documents?\s+re-?upload|scrutiny\s+of\s+documents)\b/i],
  ['Interview', /\b(?:interview\s+(?:schedule|date|dates|list|call|notice)|viva[ -]?voce|skill\s+test\s+(?:schedule|date)|typing\s+test\s+(?:schedule|date)|pet\/pst|physical\s+(?:test|efficiency|standard)\s+(?:schedule|date))\b/i],
  ['Shortlist', /\b(?:shortlist(?:ed)?|provisional(?:ly)?\s+eligib|rejection\s+list|ineligible\s+(?:candidates|list)|provisionally\s+rejected)\b/i],
  ['Examination Postponement', /\b(?:postpone(?:d|ment)?|reschedul(?:e|ed|ing)?|defer(?:red|ment)?)\b.*\b(?:exam(?:ination)?|cbt|test|interview)\b|\b(?:exam(?:ination)?|cbt|test|interview)\b.*\b(?:postpone(?:d|ment)?|reschedul(?:e|ed|ing)?|defer(?:red|ment)?)\b/i],
  ['Examination Schedule', /\b(?:exam(?:ination)?\s+(?:date|dates|schedule|calendar|time\s*table|city|intimation)|cbt\s+(?:date|dates|schedule)|written\s+test\s+(?:date|dates|schedule)|tier[- ]?[12i]+\s+(?:date|dates|schedule)|block\s+date)\b/i],
  ['Application Deadline Extension', /\b(?:last\s+date\s+extended|closing\s+date\s+extended|exten(?:d|ded|sion)\s+(?:of|for)\s+(?:last\s+date|closing\s+date|application|registration|submission)|re-?open(?:ed|ing)?\s+(?:of\s+)?(?:application|registration|portal))\b/i],
  ['Correction Window', /\b(?:correction\s+window|edit\s+window|modify\s+application|application\s+correction)\b/i],
  ['Vacancy Revision', /\b(?:revised\s+vacanc|tentative\s+vacanc|increase\s+(?:in|of)\s+vacanc|vacancy\s+revision)\b/i],
  ['Eligibility Revision', /\b(?:eligibility\s+revision|revised\s+eligibility|relaxation\s+in\s+eligibility)\b/i],
  ['Corrigendum', /\b(?:corrigendum|addendum|amendment|errata)\b/i],
  ['Application Opening', /\b(?:application\s+open(?:s|ing)?|online\s+registration\s+begins?)\b/i],
];
const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'footer', 'header', 'nav', 'aside']);
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value || '';
const children = node => node.childNodes || [];
const compact = value => value.replace(/\s+/g, ' ').trim();

export function classifyNotice(title, url = '') {
  const text = compact(String(title || ''));
  if (!text || text.length < 8 || NOISE.test(text)) return null;
  try {
    const pathname = url ? new URL(url, 'https://example.invalid').pathname : '';
    if (/(?:^|\/)(?:login|signin|signup|register|privacy|terms|contact-us)(?:\/|$)/i.test(pathname)) return null;
  } catch {}
  for (const [updateType, pattern] of UPDATE_RULES) {
    if (pattern.test(text)) return { type: 'update', update_type: updateType };
  }
  if (/\b(?:revised|extension|re[- ]?open(?:ed|ing)?)\b/i.test(text) && /\b(?:notice|date|schedule|application|exam|recruitment)\b/i.test(text)) {
    return { type: 'update', update_type: 'Corrigendum' };
  }
  if (JOB.test(text)) return { type: 'recruitment', update_type: '' };
  return null;
}

function walk(node, visit, skip = new Set()) {
  if (skip.has(node.tagName)) return;
  visit(node);
  for (const child of children(node)) walk(child, visit, skip);
}

function nodeText(node, max = 240) {
  let text = '';
  function append(n) {
    if (text.length >= max * 2 || ['script', 'style', 'noscript', 'svg'].includes(n.tagName)) return;
    if (n.nodeName === '#text') { text += ' ' + n.value; return; }
    for (const child of children(n)) append(child);
  }
  append(node);
  return compact(text).slice(0, max);
}

function contextTitle(node) {
  for (let parent = node.parentNode, depth = 0; parent && depth < 5; parent = parent.parentNode, depth++) {
    if (['tr', 'li', 'article'].includes(parent.tagName)) {
      const text = nodeText(parent, 220);
      if (text.length > 14 && !/^get details\b/i.test(text)) return text.replace(/\bget details\b/ig, '').trim();
    }
  }
  return '';
}

function slugTitle(url) {
  const slug = new URL(url).pathname.split('/').filter(Boolean).at(-1) || '';
  return compact(slug.replace(/\.html?$/i, '').replace(/-\d{5,}$/, '').replace(/[-_]+/g, ' '));
}

export function parseListing(html, base, kind, limit = 25) {
  const root = parse(html), found = new Map(), follow = new Map();
  const baseHost = new URL(base).hostname.replace(/^www\./, '');
  function inspect(node) {
    if (node.tagName !== 'a') return;
    const url = cleanUrl(attr(node, 'href'), base);
    if (!url || url === base) return;
    const parsed = new URL(url), label = nodeText(node, 160);
    if (kind === 'discovery') {
      const sameDiscoveryHost = parsed.hostname.replace(/^www\./, '') === baseHost;
      if (sameDiscoveryHost && url !== base && (
        /\brel=["']?next\b/i.test(attr(node, 'rel')) ||
        /\/page\/[23]\/?$/i.test(parsed.pathname) ||
        /^[?&](?:page|paged)=[23]$/i.test(parsed.search) ||
        /^(?:next|older\s+posts?|page\s*2|2)$/i.test(label)
      )) {
        follow.set(url, label || 'next');
      }
      const freeJobAlert = /(^|\.)freejobalert\.com$/i.test(parsed.hostname) && /^\/articles\/[^/]+/i.test(parsed.pathname);
      const indGovtJobs = /^(?:www\.)?indgovtjobs\.in$/i.test(parsed.hostname) && /^\/\d{4}\/\d{2}\/[^/]+\.html$/i.test(parsed.pathname);
      const govtJobGuru = /^(?:www\.)?govtjobguru\.in$/i.test(parsed.hostname) && /^\/jobs\/[^/]+\/?$/i.test(parsed.pathname);
      if (!freeJobAlert && !indGovtJobs && !govtJobGuru) return;
      if (indGovtJobs && (!/recruitment|vacanc|notification|advertis|exam|officer|assistant|engineer|apprentice|teacher|trainee|cadet|posts|constable|manager|admit|result|answer|schedule|corrigendum/i.test(parsed.pathname) ||
        /(?:govt|government|railway|bank|no-exam)-jobs\.html$/i.test(parsed.pathname))) return;
      const title = (indGovtJobs || govtJobGuru) ? slugTitle(url) + (label.length > 3 ? ' · ' + label : '') :
        label.length > 14 && !/^get details$/i.test(label) ? label : contextTitle(node) || slugTitle(url);
      const classified = classifyNotice(title, url);
      if (!classified) return;
      if (!found.has(url)) found.set(url, { url, title, ...classified });
      return;
    }
    if (!isOfficialHost(parsed.hostname)) return;
    if (parsed.hostname === 'rrb.indianrailways.gov.in' && parsed.pathname === '/getdata') {
      const cen = parsed.searchParams.get('cenum'), category = parsed.searchParams.get('category');
      const date = /\b\d{2}-\d{2}-\d{4}\b/.exec(label)?.[0];
      if (!cen || !category || !date || !/notification|special notice|corrigendum|admit|exam|schedule|answer|result|shortlist|document verification|panel/i.test(category)) return;
      const identity = ['rrb-unified', cen, category.toLowerCase(), date].join('|');
      const classified = classifyNotice('RRB ' + label, url) || {
        type: /special notice/i.test(category) ? 'update' : 'recruitment',
        update_type: /special notice/i.test(category) ? 'Corrigendum' : ''
      };
      if (!found.has(identity)) found.set(identity, { url, identity, title: 'RRB ' + label, ...classified });
      return;
    }
    const sameHost = parsed.hostname.replace(/^www\./, '') === baseHost;
    if (sameHost && /^(?:careers?|recruitment|vacancies|advertisements|job openings|current openings|recruitment notices)$/i.test(label) &&
      !/\.pdf(?:$|\?)/i.test(url)) follow.set(url, label);
    if (label.length < 12 || GENERIC_NAV.test(label)) return;
    const classified = classifyNotice(label, url);
    if (!classified) return;
    if (classified.type === 'recruitment') {
      if (!/recruit|vacanc|advertis|employment|job\b|appointment|engagement|notification/i.test(label)) return;
      if (!/(?:recruitment|vacanc(?:y|ies)|engagement|appointment|employment|advertisement|notification)\s+(?:of|for|to|no\b|number\b|:|\d)|advt\.?\s*no/i.test(label) &&
        !(/\.pdf(?:$|\?)/i.test(url) && /recruit|vacanc|notification|advertisement/i.test(label))) return;
    }
    if (!found.has(url)) found.set(url, { url, title: label, ...classified });
  }
  // Navigation is useful for locating a careers page, but is never a vacancy.
  if (kind !== 'discovery') walk(root, node => {
    if (node.tagName !== 'a') return;
    const label = nodeText(node, 80);
    if (!/^(?:careers?|recruitment|vacancies|advertisements|job openings|current openings)$/i.test(label)) return;
    const url = cleanUrl(attr(node, 'href'), base);
    if (url && url !== base && new URL(url).hostname.replace(/^www\./, '') === baseHost) follow.set(url, label);
  });
  walk(root, inspect, SKIP);
  // UPSC exposes public English PDF URLs in its Next.js page data. Decode
  // JSON only. Never execute scripts supplied by a site.
  if (kind !== 'discovery' && /(^|\.)upsc\.gov\.in$/i.test(baseHost)) {
    walk(root, node => {
      if (node.tagName !== 'script') return;
      const script = children(node).map(n => n.value || '').join('');
      if (!script.startsWith('self.__next_f.push(') || !script.includes('pdfEnglishUrl')) return;
      try {
        const payload = JSON.parse(script.slice('self.__next_f.push('.length, script.lastIndexOf(')')));
        const data = typeof payload[1] === 'string' ? payload[1] : '';
        for (const match of data.matchAll(/"advertisementNumber":"([^"]+)"[^{}]{0,400}?"pdfEnglishUrl":"([^"]+\.pdf)"/gi)) {
          const url = cleanUrl(match[2], base);
          if (url && isOfficialHost(new URL(url).hostname) && !found.has(url)) {
            found.set(url, { url, title: 'UPSC Advertisement No. ' + match[1], type: 'recruitment', update_type: '' });
          }
        }
      } catch { /* Unknown page format remains visible as an unparsed source. */ }
    });
  }
  return { entries: [...found.values()].slice(0, limit), follow: [...follow.keys()].slice(0, 3) };
}

export function officialLinks(html, base, expectedType = 'recruitment', expectedUpdateType = '') {
  const root = parse(html), links = new Map();
  walk(root, node => {
    if (node.tagName !== 'a') return;
    if (!attr(node, 'href')) return;
    const url = cleanUrl(attr(node, 'href'), base);
    if (!url || !isOfficialHost(new URL(url).hostname)) return;
    const label = nodeText(node, 140), pdf = /\.pdf(?:$|\?)/i.test(url);
    if (!label || /login|sign in|register|privacy|terms/i.test(label)) return;
    let score = 0;
    if (/notification|advertisement|detailed notice|recruitment notice|vacancy notice|notice no|corrigendum|addendum|amendment|extension notice|closing date notice|admit[ -]?card|hall[ -]?ticket|call[ -]?letter|exam(?:ination)?\s*(?:date|schedule|city|notice)|answer[ -]?key|result|merit\s+list|shortlist|interview\s+schedule|document\s+verification/i.test(label)) score += 5;
    if (/official website|official site|official portal|download|click here|link/i.test(label) && !/^home$/i.test(label)) score += 2;
    if (pdf && score >= 5) score += 3;
    if (expectedType === 'update' && /corrigendum|addendum|revised|extension|amendment|admit|hall ticket|call letter|exam|schedule|answer key|result|shortlist|interview|verification|postpone|cancel/i.test(label)) score += 3;
    if (expectedUpdateType && label.toLowerCase().includes(expectedUpdateType.toLowerCase())) score += 2;
    if (score >= 2 && (!links.has(url) || links.get(url).score < score)) links.set(url, { url, label, pdf, score });
  }, SKIP);
  return [...links.values()].sort((a, b) => b.score - a.score).slice(0, 5);
}

export function applicationLinks(html, base) {
  const found = new Set();
  walk(parse(html), node => {
    if (node.tagName !== 'a' || !attr(node, 'href')) return;
    const label = nodeText(node, 100);
    if (!/^(?:apply online|apply now|online application|application form)(?:\b|$)/i.test(label)) return;
    const url = cleanUrl(attr(node, 'href'), base);
    if (url && isOfficialHost(new URL(url).hostname)) found.add(url);
  }, SKIP);
  return [...found].slice(0, 5);
}

export function htmlEvidence(html) {
  const root = parse(html);
  let title = '';
  walk(root, n => { if (n.tagName === 'title' && !title) title = nodeText(n, 180); });
  return { title, links: officialLinks(html, 'https://www.freejobalert.com/') };
}
