import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';
import { DATABASE_DDL_STATEMENTS } from '../functions/_shared/databaseSchema.js';
import { NOTIFICATION_DDL } from '../functions/_shared/notificationSchema.js';
import { cockroachConnectionOptions, retryTransaction } from '../functions/_shared/databaseClient.js';

// Preserve the original precision and JSON representation when copying values.
for (const oid of [1082, 1114, 1184, 114, 3802]) pg.types.setTypeParser(oid, v => v);
const magic = Buffer.from('GMDB01');
const headerSize = magic.length + 16 + 12;
const quote = s => '"' + String(s).replace(/"/g, '""') + '"';
const table = s => '"public".' + quote(s);
const confirm = flag => { if (!process.argv.includes(flag)) throw new Error('Required flag ' + flag); };
const secret = () => {
  const pass = process.env.BACKUP_PASSPHRASE || '';
  if (pass.length < 16) throw new Error('BACKUP_PASSPHRASE must contain at least 16 characters.');
  return pass;
};
const derive = (salt) => crypto.scryptSync(secret(), salt, 32);
function connection(url, source = false) {
  if (!url) throw new Error(source ? 'NEON_SOURCE_URL is required.' : 'COCKROACH_DATABASE_URL is required.');
  if (!source) return new pg.Client(cockroachConnectionOptions({ COCKROACH_DATABASE_URL: url,
    COCKROACH_ALLOW_LOCAL_INSECURE: process.env.COCKROACH_ALLOW_LOCAL_INSECURE,
    COCKROACH_CA_CERT: process.env.COCKROACH_CA_CERT }));
  const u = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(u.protocol)) throw new Error('Invalid source URL.');
  for (const k of ['sslmode','sslrootcert','sslcert','sslkey','channel_binding']) u.searchParams.delete(k);
  const local = ['localhost','127.0.0.1','[::1]'].includes(u.hostname) && process.env.NEON_ALLOW_LOCAL_INSECURE === 'true';
  return new pg.Client({ connectionString: u.toString(), ssl: local ? false : { rejectUnauthorized: true,
    ...(process.env.NEON_CA_CERT ? { ca: process.env.NEON_CA_CERT } : {}) }, connectionTimeoutMillis: 10000 });
}
async function metadata(c) {
  const extra = await c.query("SELECT table_schema FROM information_schema.tables WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('public','pg_catalog','information_schema','crdb_internal','pg_extension','pg_toast') AND table_schema NOT LIKE 'pg_temp_%' AND table_schema NOT LIKE 'pg_toast_%' LIMIT 1");
  if (extra.rows.length) throw new Error('Non-public application tables found. Use a native full database backup and extend the migration first.');
  const cols = (await c.query("SELECT table_name,column_name,data_type,ordinal_position FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position")).rows;
  const base = new Set((await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")).rows.map(x => x.table_name));
  const result = {};
  for (const col of cols) if (base.has(col.table_name)) {
    (result[col.table_name] ||= []).push({ name: col.column_name, type: col.data_type });
  }
  const pk = (await c.query("SELECT tc.table_name,kcu.column_name,kcu.ordinal_position FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema AND tc.table_name=kcu.table_name WHERE tc.table_schema='public' AND tc.constraint_type='PRIMARY KEY' ORDER BY tc.table_name,kcu.ordinal_position")).rows;
  const fk = (await c.query("SELECT tc.table_name AS child, ccu.table_name AS parent FROM information_schema.table_constraints tc JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name=ccu.constraint_name AND tc.constraint_schema=ccu.constraint_schema WHERE tc.table_schema='public' AND tc.constraint_type='FOREIGN KEY'")).rows;
  const keys = {};
  for (const x of pk) (keys[x.table_name] ||= []).push(x.column_name);
  return { tables: result, keys, foreignKeys: fk };
}
function orderTables(meta, names = Object.keys(meta.tables)) {
  if (meta.foreignKeys.some(f=>f.child===f.parent && names.includes(f.child)))
    throw new Error('Self-referencing foreign keys require a reviewed migration plan.');
  const remaining = new Set(names), ordered = [];
  while (remaining.size) {
    const ready = [...remaining].filter(n => !meta.foreignKeys.some(f => f.child === n && f.parent !== n && remaining.has(f.parent)));
    if (!ready.length) throw new Error('Foreign-key cycle requires a reviewed migration plan.');
    for (const n of ready) { ordered.push(n); remaining.delete(n); }
  }
  return ordered;
}
function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
  return value;
}
function normal(value, type) {
  if (value === null || value === undefined) return null;
  if (type==='bytea') return Buffer.isBuffer(value)?value.toString('base64'):value;
  if (/json/i.test(type)) {
    try { return stable(typeof value === 'string' ? JSON.parse(value) : value); } catch { return value; }
  }
  if (/^(numeric|decimal|real|double precision|bigint|integer|smallint)/i.test(type)) {
    return String(value).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  }
  if (/timestamp/i.test(type) && typeof value === 'string') {
    const m = value.match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d(?::?\d\d)?)?$/);
    if (m) {
      let zone = m[4] || 'Z';
      if (/^[+-]\d\d$/.test(zone)) zone += ':00';
      const t = Date.parse(m[1] + 'T' + m[2] + zone);
      if (Number.isFinite(t)) return new Date(t).toISOString().slice(0,19) + '.' + (m[3] || '').padEnd(6,'0').slice(0,6) + 'Z';
    }
  }
  return value;
}
// Order-independent multiset checksum, with row count, for cross-engine validation.
function accumulator(cols) {
  let count = 0, sum = 0n;
  const mask = (1n << 256n) - 1n;
  return {
    add(row) {
      const canonical = JSON.stringify(cols.map(c => normal(row[c.name], c.type)));
      sum = (sum + BigInt('0x' + crypto.createHash('sha256').update(canonical).digest('hex'))) & mask;
      count++;
    },
    result() { return { count, checksum: sum.toString(16).padStart(64,'0') }; }
  };
}
async function* rows(c, name, cols, keys) {
  if (!keys?.length) throw new Error('Table requires a primary key for verified pagination: ' + name);
  const keyList=keys.map(quote).join(','), order=' ORDER BY '+keyList;
  let last=null;
  for (;;) {
    const where=last?' WHERE ('+keyList+') > ('+keys.map((_,i)=>'$'+(i+1)).join(',')+')':'';
    const r = await c.query('SELECT ' + cols.map(x => quote(x.name)).join(',') + ' FROM ' + table(name) + where + order + ' LIMIT 250',last || []);
    for (const row of r.rows) yield row;
    if (r.rows.length < 250) return;
    last=keys.map(k=>r.rows[r.rows.length-1][k]);
  }
}
async function backup() {
  const filename = process.argv[3];
  if (!filename) throw new Error('Usage: backup <new-file.gmdb>');
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', derive(salt), iv);
  const c = connection(process.env.NEON_SOURCE_URL, true);
  const f = await fsp.open(filename, 'wx', 0o600);
  let complete = false;
  try {
    await f.write(Buffer.concat([magic, salt, iv]));
    const write = async obj => { const buf = cipher.update(JSON.stringify(obj) + '\n'); if (buf.length) await f.write(buf); };
    await c.connect();
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const meta = await metadata(c);
    await write({ type:'header', version:1, meta });
    const manifest = {};
    for (const name of orderTables(meta)) {
      const a = accumulator(meta.tables[name]);
      for await (const row of rows(c, name, meta.tables[name], meta.keys[name])) {
        a.add(row); await write({ type:'row', table:name, row });
      }
      manifest[name] = a.result();
    }
    await write({ type:'manifest', tables:manifest });
    await c.query('COMMIT');
    const tail = cipher.final();
    await f.write(Buffer.concat([tail, cipher.getAuthTag()]));
    await f.sync();
    complete = true;
    console.log('Encrypted backup complete:', Object.keys(manifest).length, 'tables.');
  } finally {
    await c.end().catch(() => {}); await f.close();
    if (!complete) console.error('Backup incomplete. Retain it for investigation or remove it manually.');
  }
}
async function decryptStream(filename) {
  const f = await fsp.open(filename, 'r');
  try {
    const size = (await f.stat()).size;
    if (size <= headerSize + 16) throw new Error('Invalid backup.');
    const header = Buffer.alloc(headerSize), tag = Buffer.alloc(16);
    await f.read(header, 0, headerSize, 0); await f.read(tag, 0, 16, size - 16);
    if (!header.subarray(0,magic.length).equals(magic)) throw new Error('Invalid backup header.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', derive(header.subarray(6,22)), header.subarray(22,34));
    decipher.setAuthTag(tag);
    return fs.createReadStream(filename, { start:headerSize, end:size-17 }).pipe(decipher);
  } finally { await f.close(); }
}
async function authenticatedBackup(filename) {
  // Authenticate the whole archive before any database writes.
  await pipeline(await decryptStream(filename), new Writable({ write(_chunk,_enc,cb) { cb(); } }));
  return true;
}
async function init(c) {
  const existing = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' LIMIT 1");
  if (existing.rows.length) throw new Error('Target must be empty. No tables were changed.');
  for (const statement of [...DATABASE_DDL_STATEMENTS, ...NOTIFICATION_DDL]) {
    // Settings are seeded after restore, so they never overwrite source data.
    if (/^\s*INSERT\s/i.test(statement)) continue;
    await c.query(statement);
  }
}
async function seed(c, sourceTables=null) {
  for (const statement of [...DATABASE_DDL_STATEMENTS, ...NOTIFICATION_DDL]) {
    const match=statement.match(/^\s*INSERT\s+INTO\s+(\w+)/i);
    if (match && (!sourceTables || !sourceTables[match[1]])) await c.query(statement);
  }
}
async function restoreOrVerify(restore) {
  const filename = process.argv[3];
  if (!filename) throw new Error('Provide the encrypted backup file.');
  await authenticatedBackup(filename);
  const c = connection(process.env.COCKROACH_DATABASE_URL);
  let meta, manifest, batch = [], current = '';
  async function flush() {
    if (!batch.length) return;
    const cols = meta.tables[current], values = [];
    const groups = batch.map(row => '(' + cols.map(col => {
      const v = row[col.name];
      values.push(col.type==='bytea' && v?.type==='Buffer' && Array.isArray(v.data)?Buffer.from(v.data):v === undefined ? null : v);
      return '$' + values.length;
    }).join(',') + ')');
    await retryTransaction(async () => {
      await c.query('BEGIN');
      try {
        await c.query('INSERT INTO ' + table(current) + ' (' + cols.map(x => quote(x.name)).join(',') + ') VALUES ' + groups.join(','), values);
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    });
    batch = [];
  }
  try {
    await c.connect();
    if (restore) await init(c);
    const input = await decryptStream(filename);
    const lines = readline.createInterface({ input, crlfDelay:Infinity });
    for await (const line of lines) {
      const item = JSON.parse(line);
      if (item.type === 'header') {
        if (item.version !== 1 || meta) throw new Error('Invalid backup header.');
        meta = item.meta;
        const target = await metadata(c);
        for (const [name, cols] of Object.entries(meta.tables)) {
          const targetCols = new Set((target.tables[name] || []).map(x => x.name));
          if (!targetCols.size || cols.some(x => !targetCols.has(x.name))) throw new Error('Target schema lacks source columns in ' + name);
        }
      } else if (item.type === 'row') {
        if (!meta?.tables[item.table]) throw new Error('Invalid backup row.');
        if (!restore) continue;
        if (current !== item.table || batch.length >= 100) await flush();
        current = item.table; batch.push(item.row);
      } else if (item.type === 'manifest') { await flush(); manifest = item.tables; }
      else throw new Error('Unknown backup record.');
    }
    if (!meta || !manifest) throw new Error('Incomplete backup.');
    await c.query('BEGIN');
    try {
      for (const [name, expected] of Object.entries(manifest)) {
        const a = accumulator(meta.tables[name]);
        for await (const row of rows(c, name, meta.tables[name], meta.keys[name])) a.add(row);
        const actual = a.result();
        if (actual.count !== expected.count || actual.checksum !== expected.checksum) throw new Error('Data mismatch in ' + name);
      }
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
    if (restore) await seed(c,meta.tables);
    console.log((restore ? 'Restored and verified' : 'Verified') + ': ' + Object.keys(manifest).length + ' tables, ' + Object.values(manifest).reduce((a,x) => a+x.count,0) + ' rows.');
  } catch (e) {
    if (restore) console.error('Target may be partially populated. Do not cut over. Use a new empty target for a retry.');
    throw e;
  } finally { await c.end().catch(() => {}); }
}
async function main() {
  const cmd = process.argv[2];
  if (cmd === 'backup') return backup();
  if (cmd === 'restore') { confirm('--confirm-empty-target'); return restoreOrVerify(true); }
  if (cmd === 'verify') return restoreOrVerify(false);
  if (cmd === 'init') {
    confirm('--confirm-empty-target');
    const c = connection(process.env.COCKROACH_DATABASE_URL);
    try { await c.connect(); await init(c); await seed(c); console.log('Empty CockroachDB schema initialized.'); }
    finally { await c.end().catch(() => {}); }
    return;
  }
  throw new Error('Commands: backup <file>, restore <file> --confirm-empty-target, verify <file>, init --confirm-empty-target');
}
main().catch(e => { console.error('Migration stopped:', String(e.message).replace(/postgres(?:ql)?:\/\/\S+/gi,'[redacted]')); process.exitCode = 1; });
