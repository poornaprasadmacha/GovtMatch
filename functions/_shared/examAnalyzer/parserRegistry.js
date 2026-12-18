import { parseDigialmResponseSheet } from './parsers/digialm.js';

const PARSERS = new Map([
  ['digialm-html-v1', parseDigialmResponseSheet],
]);

export function getResponseSheetParser(key) {
  return PARSERS.get(String(key || '')) || null;
}

export function listBuiltInParsers() {
  return Array.from(PARSERS.keys());
}
