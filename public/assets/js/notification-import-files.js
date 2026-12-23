import { IMPORT_FIELDS, IMPORT_FIELD_NAMES, MAX_IMPORT_ROWS, tableToRecords } from './notification-import-fields.js?v=20261231a';

export const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 20 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function join(parts) {
  const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}
function header(size) {
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  return { bytes, u16: (p, n) => view.setUint16(p, n, true), u32: (p, n) => view.setUint32(p, n, true) };
}
// A stored ZIP is sufficient for the small, downloadable Excel template.
export function makeZip(files) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const filename = encoder.encode(name), data = typeof content === 'string' ? encoder.encode(content) : content;
    const crc = crc32(data), l = header(30), c = header(46);
    l.u32(0, 0x04034b50); l.u16(4, 20); l.u16(6, 0x800); l.u16(12, 33);
    l.u32(14, crc); l.u32(18, data.length); l.u32(22, data.length); l.u16(26, filename.length);
    c.u32(0, 0x02014b50); c.u16(4, 20); c.u16(6, 20); c.u16(8, 0x800); c.u16(14, 33);
    c.u32(16, crc); c.u32(20, data.length); c.u32(24, data.length); c.u16(28, filename.length); c.u32(42, offset);
    local.push(l.bytes, filename, data); central.push(c.bytes, filename);
    offset += l.bytes.length + filename.length + data.length;
  }
  const directory = join(central), end = header(22), count = Object.keys(files).length;
  end.u32(0, 0x06054b50); end.u16(8, count); end.u16(10, count);
  end.u32(12, directory.length); end.u32(16, offset);
  return join([...local, directory, end.bytes]);
}

async function inflateRaw(bytes, limit) {
  let stream;
  try { stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')); }
  catch { throw new Error('This browser cannot read compressed Excel files. Save as CSV or use a current browser.'); }
  const reader = stream.getReader(), parts = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) { await reader.cancel(); throw new Error('The Excel file expands beyond the allowed size.'); }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  return join(parts);
}
export async function readZip(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length > MAX_FILE_BYTES || bytes.length < 22) throw new Error('Excel file is too large or invalid.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = p => view.getUint16(p, true), u32 = p => view.getUint32(p, true);
  let end = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
    if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) { end = p; break; }
  }
  if (end < 0 || u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) throw new Error('Invalid or unsupported Excel archive.');
  const count = u16(end + 10), start = u32(end + 16), size = u32(end + 12);
  if (!count || count > 256 || start + size !== end) throw new Error('Invalid or oversized Excel archive.');
  const entries = [], names = new Set();
  let pos = start, expanded = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw new Error('Invalid Excel directory.');
    const flags = u16(pos + 8), method = u16(pos + 10), crc = u32(pos + 16);
    const packed = u32(pos + 20), unpacked = u32(pos + 24), nameLen = u16(pos + 28);
    const extra = u16(pos + 30), comment = u16(pos + 32), offset = u32(pos + 42);
    if (pos + 46 + nameLen + extra + comment > end) throw new Error('Invalid Excel entry.');
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    if ((flags & 1) || ![0, 8].includes(method) || /(^\/|\\|(^|\/)\.\.(\/|$)|vbaProject\.bin$)/i.test(name) || names.has(name)) {
      throw new Error('Encrypted, macro-enabled or invalid Excel files are not supported.');
    }
    expanded += unpacked;
    if (expanded > MAX_EXPANDED_BYTES || offset + 30 > start) throw new Error('Excel file expands beyond the allowed size.');
    names.add(name); entries.push({ name, flags, method, crc, packed, unpacked, offset });
    pos += 46 + nameLen + extra + comment;
  }
  if (pos !== end) throw new Error('Invalid Excel directory length.');
  const files = new Map();
  for (const entry of entries) {
    const { name, method, crc, packed, unpacked, offset } = entry;
    if (u32(offset) !== 0x04034b50 || (u16(offset + 6) & 1) || u16(offset + 8) !== method) throw new Error('Invalid Excel entry header.');
    const nameLen = u16(offset + 26), extra = u16(offset + 28), dataStart = offset + 30 + nameLen + extra;
    if (dataStart + packed > start || decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen)) !== name) throw new Error('Invalid Excel entry data.');
    const packedBytes = bytes.subarray(dataStart, dataStart + packed);
    const data = method === 0 ? packedBytes : await inflateRaw(packedBytes, unpacked);
    if (data.length !== unpacked || crc32(data) !== crc) throw new Error('Excel entry failed its integrity check.');
    files.set(name, data);
  }
  return files;
}

const escapeXml = value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlStart = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const mainNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkgNs = 'http://schemas.openxmlformats.org/package/2006/relationships';
function columnName(index) {
  let name = '';
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}
function sheetXml(rows, widths, freeze = false) {
  const cols = widths.map((width, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + width + '" customWidth="1"/>').join('');
  const body = rows.map((row, r) => '<row r="' + (r + 1) + '">' + row.map((value, c) =>
    '<c r="' + columnName(c) + (r + 1) + '" t="inlineStr"' + (r === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + escapeXml(value) + '</t></is></c>').join('') + '</row>').join('');
  return xmlStart + '<worksheet xmlns="' + mainNs + '">' +
    (freeze ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '') +
    '<cols>' + cols + '</cols><sheetData>' + body + '</sheetData></worksheet>';
}
export function excelTemplate() {
  const guide = [
    ['Column', 'Section', 'Instructions', 'Example'],
    ...IMPORT_FIELDS.map(f => [f.name, f.group, f.description, f.example]),
  ];
  // The example is on a separate sheet and is never read as notification data.
  const example = {
    organisation_name: 'Example Board (replace with an existing organisation)',
    advertisement_number: 'EXAMPLE/2026/01', notification_title: 'Example recruitment',
    recruitment_year: '2026', official_source_url: 'https://example.gov.in/notice',
    application_start_date: '2026-06-01', application_end_date: '2026-07-01',
    job_title: 'Management Trainee Civil', recruitment_category: 'PSU', recruitment_scope: 'PSU',
    employment_type: 'Permanent', locations: 'All India', total_vacancies: '48',
    fresh_UR: '19', fresh_EWS: '5', fresh_OBC_NCL: '13', fresh_SC: '7', fresh_ST: '4',
    pwbd_visual: '2', minimum_age: '18', maximum_age: '30', age_cutoff_date: '2026-07-01',
    degrees: 'B.Tech|B.E.', specialisations: 'Civil Engineering', experience_months: '0',
    age_relaxation_obc: '3', fee_UR: '500', fee_SC: '0', selection_process: 'CBT|Interview',
  };
  const files = {
    '[Content_Types].xml': xmlStart + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      [1, 2, 3].map(n => '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels': xmlStart + '<Relationships xmlns="' + pkgNs + '"><Relationship Id="rId1" Type="' + relNs + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': xmlStart + '<workbook xmlns="' + mainNs + '" xmlns:r="' + relNs + '"><sheets><sheet name="Notifications" sheetId="1" r:id="rId1"/><sheet name="Column guide" sheetId="2" r:id="rId2"/><sheet name="Example only" sheetId="3" r:id="rId3"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': xmlStart + '<Relationships xmlns="' + pkgNs + '">' +
      [1, 2, 3].map(n => '<Relationship Id="rId' + n + '" Type="' + relNs + '/worksheet" Target="worksheets/sheet' + n + '.xml"/>').join('') +
      '<Relationship Id="rId4" Type="' + relNs + '/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': xmlStart + '<styleSheet xmlns="' + mainNs + '"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    'xl/worksheets/sheet1.xml': sheetXml([IMPORT_FIELD_NAMES], IMPORT_FIELD_NAMES.map(() => 26), true),
    'xl/worksheets/sheet2.xml': sheetXml(guide, [30, 22, 100, 42], true),
    'xl/worksheets/sheet3.xml': sheetXml([IMPORT_FIELD_NAMES, IMPORT_FIELD_NAMES.map(name => example[name] || '')],
      IMPORT_FIELD_NAMES.map(() => 26), true),
  };
  return makeZip(files);
}

function decodeEntities(value) {
  return value.replace(/&([^;]+);/g, (_, entity) => {
    const known = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (Object.hasOwn(known, entity)) return known[entity];
    if (/^#(?:x[0-9a-f]+|\d+)$/i.test(entity)) {
      const n = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      if (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) return String.fromCodePoint(n);
    }
    throw new Error('Unsupported XML entity in Excel file.');
  });
}
// Parse the small subset of XML needed by OOXML without executing formulas or external entities.
function xmlTree(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('External XML definitions are not supported.');
  const root = { name: '', children: [], text: '', attrs: {} }, stack = [root];
  const tokens = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]*>|[^<]+/g;
  let match, last = 0, nodes = 0;
  while ((match = tokens.exec(text))) {
    if (match.index !== last) throw new Error('Invalid Excel XML.');
    last = tokens.lastIndex;
    const token = match[0], parent = stack.at(-1);
    if (token.startsWith('<!--') || token.startsWith('<?')) continue;
    if (token.startsWith('<![CDATA[')) { parent.text += token.slice(9, -3); continue; }
    if (token.startsWith('</')) {
      if (stack.length < 2 || parent.fullName !== token.slice(2, -1).trim()) throw new Error('Invalid Excel XML nesting.');
      stack.pop(); continue;
    }
    if (token.startsWith('<')) {
      const opening = /^<([\w:.-]+)/.exec(token);
      if (!opening || ++nodes > 300000 || stack.length > 64) throw new Error('Excel XML is too complex.');
      const fullName = opening[1], attrs = {};
      const attrRe = /([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g;
      let attr;
      while ((attr = attrRe.exec(token))) attrs[attr[1]] = decodeEntities(attr[2].slice(1, -1));
      const node = { name: fullName.split(':').at(-1), fullName, attrs, children: [], text: '' };
      parent.children.push(node);
      if (!/\/\s*>$/.test(token)) stack.push(node);
    } else parent.text += decodeEntities(token);
  }
  if (last !== text.length || stack.length !== 1) throw new Error('Incomplete Excel XML.');
  return root;
}
const children = (node, name) => (node?.children || []).filter(child => child.name === name);
const child = (node, name) => children(node, name)[0];
function richText(node) {
  return children(node, 't').map(n => n.text).join('') +
    children(node, 'r').map(r => children(r, 't').map(n => n.text).join('')).join('');
}
function packagePath(base, target) {
  const parts = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) throw new Error('Invalid workbook relationship.'); parts.pop(); }
    else parts.push(part);
  }
  return parts.join('/');
}
function excelDate(serial, date1904) {
  const n = Number(serial);
  if (!Number.isInteger(n) || n < (date1904 ? 0 : 1) || n > 2958465 || (!date1904 && n === 60)) throw new Error('Invalid Excel date.');
  const base = Date.UTC(1899, 11, 31);
  const days = date1904 ? n + 1462 : n > 60 ? n - 1 : n;
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}
export async function readExcel(input) {
  const files = await readZip(input);
  const read = name => {
    if (!files.has(name)) throw new Error('Required workbook part is missing: ' + name);
    return xmlTree(decoder.decode(files.get(name)));
  };
  const workbook = child(read('xl/workbook.xml'), 'workbook');
  const sheets = children(child(workbook, 'sheets'), 'sheet');
  const sheet = sheets.find(s => String(s.attrs.name).toLowerCase() === 'notifications') || sheets[0];
  if (!sheet) throw new Error('No worksheet found.');
  const rels = children(child(read('xl/_rels/workbook.xml.rels'), 'Relationships'), 'Relationship');
  const rel = rels.find(r => r.attrs.Id === sheet.attrs['r:id']);
  if (!rel || rel.attrs.TargetMode === 'External' || !rel.attrs.Type?.endsWith('/worksheet')) throw new Error('Invalid worksheet relationship.');
  const sharedRel = rels.find(r => r.attrs.Type?.endsWith('/sharedStrings') && r.attrs.TargetMode !== 'External');
  const shared = sharedRel
    ? children(child(read(packagePath('xl/workbook.xml', sharedRel.attrs.Target)), 'sst'), 'si').map(richText) : [];
  const worksheet = child(read(packagePath('xl/workbook.xml', rel.attrs.Target)), 'worksheet');
  const rows = children(child(worksheet, 'sheetData'), 'row'), table = [];
  const date1904 = ['1', 'true'].includes(child(workbook, 'workbookPr')?.attrs.date1904);
  for (const row of rows) {
    const rowNum = Number(row.attrs.r || table.length + 1);
    if (!Number.isInteger(rowNum) || rowNum < 1 || rowNum > 1000) throw new Error('Worksheet has too many rows.');
    const values = [];
    for (const cell of children(row, 'c')) {
      const ref = /^([A-Z]+)(\d+)$/.exec(cell.attrs.r || '');
      if (!ref || Number(ref[2]) !== rowNum) throw new Error('Invalid worksheet cell reference.');
      let col = 0;
      for (const letter of ref[1]) col = col * 26 + letter.charCodeAt(0) - 64;
      if (col > IMPORT_FIELDS.length) throw new Error('Worksheet has columns beyond the template.');
      if (child(cell, 'f')) throw new Error('Formulas are not supported. Paste values only (cell ' + cell.attrs.r + ').');
      const type = cell.attrs.t || 'n', raw = child(cell, 'v')?.text || '';
      let value = type === 'inlineStr' ? richText(child(cell, 'is')) : type === 's' ? shared[Number(raw)] : raw;
      if (type === 'e' || value === undefined) throw new Error('Invalid Excel value at ' + cell.attrs.r + '.');
      const heading = table[0]?.[col - 1];
      if (type === 'd' && ['notification_date', 'application_start_date', 'application_end_date', 'age_cutoff_date'].includes(heading)) value = raw.slice(0, 10);
      if (type === 'n' && raw && ['notification_date', 'application_start_date', 'application_end_date', 'age_cutoff_date'].includes(heading) && /^\d+(?:\.0+)?$/.test(raw)) value = excelDate(raw, date1904);
      if (type === 'n' && raw && heading === 'application_end_time' && Number(raw) >= 0 && Number(raw) < 1) {
        const minutes = Math.round(Number(raw) * 1440);
        value = String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
      }
      values[col - 1] = value;
    }
    if (rowNum > MAX_IMPORT_ROWS + 1 && values.some(v => String(v ?? '').trim())) throw new Error('The file exceeds 250 data rows.');
    table[rowNum - 1] = values;
  }
  return tableToRecords(table);
}
