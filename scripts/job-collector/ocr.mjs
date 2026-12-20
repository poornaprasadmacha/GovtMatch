import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFacts } from './pdf.mjs';

const run = promisify(execFile);

// Optional offline OCR. No downloads, cloud services or shell interpolation.
export async function ocrPdf(bytes, pageCount) {
  const directory = await mkdtemp(join(tmpdir(), 'govtmatch-ocr-'));
  try {
    const input = join(directory, 'notice.pdf'), prefix = join(directory, 'page');
    await writeFile(input, bytes, { mode: 0o600 });
    const last = Math.min(pageCount, 6);
    const settings = { timeout: 60000, maxBuffer: 2 * 1024 * 1024, windowsHide: true };
    await run('pdftoppm', ['-f', '1', '-l', String(last), '-scale-to', '2000', '-png', input, prefix], settings);
    const images = (await readdir(directory)).filter(f => /^page-\d+\.png$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
    if (!images.length) throw new Error('PDF renderer produced no pages');
    const pages = [];
    for (const image of images) {
      const page = Number(image.match(/\d+/)[0]);
      const { stdout } = await run('tesseract', [join(directory, image), 'stdout', '-l', 'eng', '--psm', '6'], settings);
      pages.push({ page, lines: stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean) });
    }
    return { ...extractFacts(pages), page_count: pageCount, pages_read: pages.length,
      truncated: pageCount > pages.length, has_text: pages.some(p => p.lines.length), method: 'LOCAL_OCR' };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
