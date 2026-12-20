import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';

const require = createRequire(import.meta.url);

const CATEGORY = /^(?:UR|UR\s*\(GEN\)|GEN(?:ERAL)?|OPEN|EWS|OBC(?:[ -]?NCL)?|SC|ST|PwBD|PwD|PH)$/i;
const categoryName = text => {
  const key = text.toUpperCase().replace(/[ ()-]/g, '');
  if (['UR', 'URGEN', 'GEN', 'GENERAL', 'OPEN'].includes(key)) return 'UR';
  if (['OBC', 'OBCNCL'].includes(key)) return key === 'OBCNCL' ? 'OBC-NCL' : 'OBC';
  if (['PWBD', 'PWD', 'PH'].includes(key)) return 'PwBD';
  return key;
};
const integer = s => /^\d{1,7}$/.test(s.trim().replace(/,/g, '')) ?
  Number(s.trim().replace(/,/g, '')) : null;

export const hashBytes = bytes => createHash('sha256').update(bytes).digest('hex');

function lineCells(items) {
  const lines = [];
  for (const item of items.filter(i => typeof i.str === 'string' && i.str.trim())) {
    const x = item.transform[4], y = item.transform[5];
    let line = lines.find(l => Math.abs(l.y - y) < 3);
    if (!line) { line = { y, items: [] }; lines.push(line); }
    line.items.push({ x, width: item.width || 0, text: item.str.trim() });
  }
  return lines.sort((a, b) => b.y - a.y).map(line => {
    const parts = []; let last;
    for (const item of line.items.sort((a, b) => a.x - b.x)) {
      const gap = last ? item.x - (last.x + last.width) : 0;
      if (!parts.length || gap > 13) parts.push(item.text);
      else parts[parts.length - 1] += ' ' + item.text;
      last = item;
    }
    return parts.join(' | ').replace(/\s+/g, ' ').trim().slice(0, 1200);
  }).filter(Boolean);
}

function isoDate(raw) {
  const match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(raw);
  const named = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\s*,?\s*(\d{4})$/i.exec(raw);
  if (!match && !named) return null;
  let day, month, year;
  if (match) [, day, month, year] = match;
  else {
    [, day, month, year] = named;
    const names = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    month = String(names.indexOf(month.toLowerCase().slice(0, 3)) + 1);
    if (month === '0') return null;
  }
  const d = new Date(Date.UTC(+year, +month - 1, +day));
  if (d.getUTCFullYear() !== +year || d.getUTCMonth() !== +month - 1 || d.getUTCDate() !== +day) return null;
  return year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0');
}

const numberWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };

// Some notices list each post in prose, followed by a reservation line.
function narrativeRows(pages) {
  const rows = [];
  for (const { page, lines } of pages) {
    for (let i = 0; i < lines.length && rows.length < 100; i++) {
      const line = lines[i].replace(/ \| /g, ' ');
      const match = /\bVacancy No\.?\s*([A-Z0-9/._-]{3,50})\s*\)?\s*(\d+|[a-z]+)\s+vacanc(?:y|ies)\s+for\s+(?:the\s+)?post\s+of\s+(.+)/i.exec(line);
      if (!match) continue;
      const total = /^\d+$/.test(match[2]) ? Number(match[2]) : numberWords[match[2].toLowerCase()];
      if (!Number.isInteger(total) || total < 1 || total > 1000000) continue;
      let title = match[3], reservation = '', foundHeader = false;
      for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) {
        const next = lines[j].replace(/ \| /g, ' ');
        if (/\bVacancy No\.?/i.test(next)) break;
        if (/reservation position|category.wise (?:vacancies|details)/i.test(next)) {
          foundHeader = true; reservation += ' ' + next; continue;
        }
        if (foundHeader) {
          reservation += ' ' + next;
          if (/\b(?:UR|EWS|OBC|SC|ST)\s*[-:–=]\s*\d/i.test(next)) break;
        } else if (j <= i + 3 && !/[.!;]$/.test(title) && !/^[A-Z\s]{5,}$/.test(next)) {
          title += ' ' + next;
        }
      }
      title = title.split(/,?\s+(?:Ministry|Department|Government) of\b|RESERVATION POSITION/i)[0].trim().slice(0, 180);
      const counts = {}, horizontal = {};
      for (const c of reservation.matchAll(/\b(UR|EWS|OBC(?:[ -]?NCL)?|SC|ST|PwBD|PwD|PH)\s*[-:–=]\s*(\d{1,7})\b/gi)) {
        const name = categoryName(c[1]);
        (name === 'PwBD' ? horizontal : counts)[name] = Number(c[2]);
      }
      if (title) rows.push({ job_title: title, vacancy_number: match[1], total_vacancies: total,
        category_vacancies: counts, horizontal_vacancies: horizontal, page,
        excerpt: (line + ' ' + reservation).slice(0, 350), status: 'UNVERIFIED' });
    }
  }
  return rows;
}

// All extracted values are suggestions with page evidence. They require review.
export function extractFacts(pages) {
  const facts = {}, evidence = [], vacancyRows = [];
  const datePattern = /\b\d{1,2}[./-]\d{1,2}[./-]\d{4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*,?\s*\d{4}\b/gi;
  const dateRules = [
    ['application_start_date', /(?:online application(?:s)? (?:start|begin)|start(?:ing)? date|date of commencement|opening date)/i],
    ['application_end_date', /(?:last date\s*(?:for|of|to)\s*(?:submission|receipt|submit|apply|online|application|registration)|last date\s*[:|=-]|closing date|application(?:s)? (?:end|close)|registration (?:end|close))/i],
    ['age_cutoff_date', /(?:age (?:as on|on|cut[ -]?off)|cut[ -]?off date.*age)/i],
    ['notification_date', /(?:notice\s+date|date\s+of\s+(?:issue|publication|notification|advertisement)|published\s+on|\bdated\s*[:|=-])/i],
    ['exam_date', /(?:exam(?:ination)?\s+date|date\s+of\s+exam(?:ination)?|cbt\s+date|written\s+test\s+date|interview\s+date|document\s+verification\s+date|scheduled\s+(?:to\s+be\s+held\s+)?on|will\s+be\s+held\s+on)/i]
  ];
  function add(field, value, page, line) {
    if (value === null || value === '') return;
    const list = facts[field] ||= [];
    if (!list.some(v => v.value === value && v.page === page)) list.push({ value, page, excerpt: line.slice(0, 350) });
  }
  for (const { page, lines } of pages) {
    let header = null;
    for (const line of lines) {
      if (evidence.length < 60 && /vacanc|qualification|experience|age limit|last date|closing date|advt\.? no|reservation|PwBD|category|corrigendum|admit card|exam(?:ination)? date|schedule|answer key|result|interview|document verification/i.test(line)) {
        evidence.push({ page, excerpt: line.slice(0, 350) });
      }
      const ad = /\b(?:advertisement|advt\.?|notification|cen)\s*(?:no\.?|number|#)\s*[:.-]?\s*([a-z0-9][a-z0-9/._-]{1,50})/i.exec(line) ||
        /\b(CEN\s*\d{1,3}\/\d{4})\b/i.exec(line);
      if (ad) add('advertisement_number', ad[1], page, line);
      const total = /\b(?:total\s+(?:number\s+of\s+|no\.?\s+of\s+)?(?:vacancies|posts)|(?:no\.?|number)\s+of\s+vacancies)\s*[:|=-]?\s*([\d,]{1,9})\b/i.exec(line);
      if (total) add('total_vacancies', integer(total[1]), page, line);
      for (const [field, label] of dateRules) {
        if (!label.test(line)) continue;
        const dates = [...line.matchAll(datePattern)];
        if (dates.length === 1 || (field === 'exam_date' && dates.length >= 1)) add(field, isoDate(dates[0][0]), page, line);
      }
      const age = /\bage(?:\s+limit)?\s*[:|=-]?\s*(\d{2})\s*(?:to|[-–])\s*(\d{2})\b/i.exec(line);
      if (age && +age[1] <= +age[2] && +age[2] <= 80) add('age_range', { min: +age[1], max: +age[2] }, page, line);
      const labelled = [
        ['qualification_text', /(?:essential (?:educational )?qualifications?|educational qualifications?|qualifications? required)\s*[:|–-]\s*(.{8,350})/i],
        ['experience_text', /(?:essential experience|experience required|minimum experience)\s*[:|–-]\s*(.{5,350})/i],
        ['application_fee_text', /(?:application fee|examination fee|registration fee)\s*[:|–-]\s*(.{2,350})/i],
        ['pay_text', /(?:pay scale|pay level|salary|pay matrix)\s*[:|–-]\s*(.{3,350})/i],
        ['selection_text', /(?:selection process|method of selection|selection procedure)\s*[:|–-]\s*(.{5,350})/i]
      ];
      for (const [field, pattern] of labelled) {
        const value = pattern.exec(line)?.[1]?.trim();
        if (value && !value.includes('@')) add(field, value, page, line);
      }
      const cells = line.split(' | ').map(c => c.trim());
      const categories = cells.filter(c => CATEGORY.test(c));
      if (categories.length >= 3) { header = cells; continue; }
      if (header && cells.length === header.length) {
        const counts = {}, horizontal = {}; let valid = true;
        for (let i = 0; i < header.length; i++) {
          if (!CATEGORY.test(header[i])) continue;
          const n = integer(cells[i]);
          if (n === null) { valid = false; break; }
          const name = categoryName(header[i]);
          const target = name === 'PwBD' ? horizontal : counts;
          if (name in target) { valid = false; break; }
          target[name] = n;
        }
        const titleIndex = header.findIndex(c => /^(?:post(?: name)?|name of (?:the )?post|designation)$/i.test(c));
        const totalIndex = header.findIndex(c => /^(?:total|total posts|total vacancies)$/i.test(c));
        if (valid && Object.keys(counts).length >= 2 && titleIndex >= 0 && vacancyRows.length < 100) {
          vacancyRows.push({ job_title: cells[titleIndex], category_vacancies: counts,
            horizontal_vacancies: horizontal, total_vacancies: totalIndex >= 0 ? integer(cells[totalIndex]) : null,
            page, header, excerpt: line.slice(0, 350), status: 'UNVERIFIED' });
        }
      } else if (cells.length > 1) header = null;
    }
  }
  return { facts, vacancy_rows: [...vacancyRows, ...narrativeRows(pages)].slice(0, 100), evidence };
}

export async function readPdfUnsafe(bytes, { maxPages = 100 } = {}) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const assets = dirname(require.resolve('pdfjs-dist/package.json'));
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false,
    disableFontFace: true, useSystemFonts: false, maxImageSize: 0, stopAtErrors: true,
    standardFontDataUrl: join(assets, 'standard_fonts') + sep,
    cMapUrl: join(assets, 'cmaps') + sep, cMapPacked: true, verbosity: 0 });
  let doc;
  try {
    doc = await task.promise;
    const pages = [];
    for (let page = 1; page <= Math.min(doc.numPages, maxPages); page++) {
      const p = await doc.getPage(page);
      const content = await p.getTextContent();
      pages.push({ page, lines: lineCells(content.items) });
      p.cleanup();
    }
    const hasText = pages.some(p => p.lines.join('').trim().length > 20);
    return { ...extractFacts(pages), page_count: doc.numPages, pages_read: pages.length,
      truncated: doc.numPages > maxPages, has_text: hasText };
  } finally {
    if (doc) await doc.destroy();
    else await task.destroy();
  }
}

// Bound time and memory spent on untrusted public PDF files.
export function readPdf(bytes, { maxPages = 100, timeoutMs = 45000 } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./pdf-worker.mjs', import.meta.url), {
      workerData: { bytes: new Uint8Array(bytes), maxPages }, execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 192 }
    });
    let settled = false, exited = false;
    let pending = null;
    const settle = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const timer = setTimeout(() => {
      void worker.terminate();
      settle(new Error('PDF processing timed out'));
    }, timeoutMs);
    worker.once('message', message => {
      pending = message.error ? { error: new Error(message.error) } : { value: message.result };
      if (exited) settle(pending.error, pending.value);
      else setTimeout(() => { if (!exited) void worker.terminate(); }, 500).unref();
    });
    worker.once('error', error => {
      void worker.terminate();
      settle(error);
    });
    worker.once('exit', code => {
      exited = true;
      if (pending) settle(pending.error, pending.value);
      else if (!settled) settle(new Error('PDF worker exited (' + code + ')'));
    });
  });
}
