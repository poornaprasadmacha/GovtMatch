import { parentPort, workerData } from 'node:worker_threads';
import { readPdfUnsafe } from './pdf.mjs';

try {
  parentPort.postMessage({ result: await readPdfUnsafe(workerData.bytes, { maxPages: workerData.maxPages }) });
} catch (error) {
  parentPort.postMessage({ error: String(error.message || error).slice(0, 180) });
} finally {
  parentPort.close();
}
