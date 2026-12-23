import { isDigiAlmImageUrl } from './response-sheet-providers.js?v=20261231a';
import { formatMarkInput, scorePoints, maximumPoints } from './cbt-marking.js?v=20261231a';

export function getScorecardDetails(header = {}, category = '') {
  return [
    ['Candidate name', header.candidate_name],
    ['Roll number', header.roll_number],
    ['Participant ID', header.participant_id],
    ['Registration number', header.registration_number],
    ['Application number', header.application_number],
    ['Exam', header.exam_name],
    ['Exam center', header.center],
    ['Exam date', header.exam_date],
    ['Shift', header.shift],
    ['Exam time', header.exam_time],
    ['Reporting time', header.reporting_time],
    ['Subject', header.subject],
    ['Category', category || header.category],
    ['Horizontal category', header.horizontal_category],
    ['Gender', header.gender],
    ['State / UT', header.state],
    ['Paper language', header.paper_language],
  ].filter(([, value]) => typeof value === 'string' && value.trim());
}

const colors = {
  navy: '#102a43', teal: '#027f81', darkTeal: '#016567', pale: '#e8f5f4',
  border: '#d5e7e6', muted: '#486581', surface: '#e8f5f4', paper: '#f5f8fa', onDark: '#ffffff',
  green: '#087448', red: '#b42318',
};
const SITE_ADDRESS = 'govtmatch.ceeras.in/answer-key-calculator';
const WIDTH = 1000;
const MARGIN = 40;
const INNER = WIDTH - MARGIN * 2;
const FONT = 'Inter, Arial, sans-serif';
const font = (size, weight = 400) => weight + ' ' + size + 'px ' + FONT;

function wrapText(ctx, value, width) {
  const lines = [];
  let line = '';
  for (const word of String(value ?? '').split(/\s+/).filter(Boolean)) {
    if (line && ctx.measureText(line + ' ' + word).width <= width) { line += ' ' + word; continue; }
    if (line) { lines.push(line); line = ''; }
    for (const char of word) {
      if (line && ctx.measureText(line + char).width > width) { lines.push(line); line = ''; }
      line += char;
    }
  }
  if (line || !lines.length) lines.push(line);
  return lines;
}

function rect(ctx, x, y, width, height, fill) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, width, height);
}

function strokeRect(ctx, x, y, width, height, color = colors.border) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
}

function line(ctx, x, y, width) {
  rect(ctx, x, y, width, 1, colors.border);
}

function textLines(ctx, lines, x, y, lineHeight, color, align = 'left') {
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  lines.forEach((value, i) => ctx.fillText(value, x, y + i * lineHeight));
}

export async function getExamHeaderImage(header) {
  if (!header.image_url) return { blob: null, missing: false };
  try {
    const url = new URL(header.image_url);
    if (!isDigiAlmImageUrl(url)) return { blob: null, missing: true };
    const response = await fetch('/api/exam-analysis/header-image', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image_url: url.toString() }), cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error();
    return { blob: await response.blob(), missing: false };
  } catch { return { blob: null, missing: true }; }
}

export function imageBlobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function loadExamImage(header, headerImage) {
  const { blob, missing } = await (headerImage || getExamHeaderImage(header));
  if (!blob) return { image: null, missing };
  try {
    if (typeof createImageBitmap === 'function') return { image: await createImageBitmap(blob), missing: false };
    const image = new Image();
    image.src = await imageBlobToDataUrl(blob);
    await image.decode();
    return { image, missing: false };
  } catch { return { image: null, missing: true }; }
}

function buildPngCanvas(score, header, category, scheme, image, { recorded = false, notes = [] } = {}) {
  const canvas = document.createElement('canvas');
  let ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not create the scorecard image.');
  const details = getScorecardDetails(header, category);
  const labelWidth = 245;
  const detailRows = details.map(([label, value]) => {
    ctx.font = font(19, 600);
    const labels = wrapText(ctx, label, labelWidth - 28);
    ctx.font = font(20, 600);
    const values = wrapText(ctx, value, INNER - labelWidth - 28);
    return { labels, values, height: Math.max(labels.length * 25, values.length * 26) + 22 };
  });
  const hasUnverified = Boolean(score.unresolved_count);
  const sectionPoints = (section) => recorded
    ? (section.raw_score == null ? '—' : Number(section.raw_score))
    : scorePoints(section.correct_count, section.incorrect_count, scheme);
  const totalPoints = sectionPoints(score);
  const maximum = recorded ? (score.maximum_score == null ? '—' : Number(score.maximum_score)) : maximumPoints(score.total_questions, scheme);
  const columns = hasUnverified
    ? [['Section', 0.31], ['Total', 0.10], ['Right', 0.10], ['Wrong', 0.11], ['Skip', 0.09], ['Unverified', 0.15], ['Score', 0.14]]
    : [['Section', 0.40], ['Total', 0.12], ['Right', 0.12], ['Wrong', 0.12], ['Skip', 0.11], ['Score', 0.13]];
  const sections = (score.sections || []).map((section) => [
    section.section_name, section.total_questions, section.correct_count, section.incorrect_count,
    section.unattempted_count, ...(hasUnverified ? [section.unresolved_count] : []),
    sectionPoints(section),
  ]);
  sections.push(['Grand total', score.total_questions, score.correct_count, score.incorrect_count,
    score.unattempted_count, ...(hasUnverified ? [score.unresolved_count] : []), totalPoints]);
  const tableRows = sections.map((values, index) => {
    ctx.font = font(19, index === sections.length - 1 ? 700 : 600);
    const cells = values.map((value, i) => wrapText(ctx, value, INNER * columns[i][1] - 16));
    return { cells, height: Math.max(48, ...cells.map((cell) => cell.length * 24 + 20)) };
  });
  const footerNotes = ['GovtMatch scorecard'];
  if (scheme.custom) footerNotes.push('Custom marking entered by the user.');
  else if (!scheme.name) footerNotes.push('Provisional marking. Check the official notice.');
  if (score.unresolved_count) footerNotes.push('Unverified answers need checking. Score uses confirmed answers.');
  footerNotes.push(...notes);
  ctx.font = font(17);
  const footerLines = footerNotes.flatMap((note) => wrapText(ctx, note, INNER));
  const bannerHeight = image ? 166 : 0;
  const height = 110 + bannerHeight + (image ? 22 : 0) + 76 +
    (detailRows.length ? 16 + detailRows.reduce((sum, row) => sum + row.height, 0) : 0) +
    28 + 44 + tableRows.reduce((sum, row) => sum + row.height, 0) + 30 + footerLines.length * 22 + 48 + MARGIN;
  const scale = Math.min(2, Math.sqrt(24000000 / (WIDTH * height)), 16000 / height);
  if (scale < 0.75) throw new Error('This scorecard is too large to export as one image.');
  canvas.width = Math.ceil(WIDTH * scale);
  canvas.height = Math.ceil(height * scale);
  ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  rect(ctx, 0, 0, WIDTH, height, colors.paper);
  const brandGradient = ctx.createLinearGradient(0, 0, WIDTH, 86);
  brandGradient.addColorStop(0, colors.navy);
  brandGradient.addColorStop(1, colors.darkTeal);
  rect(ctx, 0, 0, WIDTH, 86, brandGradient);
  rect(ctx, 0, 86, WIDTH, 4, colors.teal);
  ctx.font = font(34, 700);
  textLines(ctx, ['GovtMatch'], MARGIN, 23, 40, colors.onDark);
  ctx.font = font(17, 700);
  textLines(ctx, ['CBT SCORE REPORT'], WIDTH - MARGIN, 33, 22, colors.onDark, 'right');
  let y = 110;
  if (image) {
    rect(ctx, MARGIN, y, INNER, bannerHeight, colors.surface);
    strokeRect(ctx, MARGIN, y, INNER, bannerHeight, colors.border);
    const ratio = Math.min((INNER - 44) / image.width, (bannerHeight - 24) / image.height);
    const w = image.width * ratio, h = image.height * ratio;
    ctx.drawImage(image, MARGIN + (INNER - w) / 2, y + (bannerHeight - h) / 2, w, h);
    y += bannerHeight + 22;
  }
  ctx.font = font(31, 700);
  textLines(ctx, ['Scorecard'], MARGIN, y, 36, colors.navy);
  ctx.font = font(29, 700);
  textLines(ctx, [totalPoints + ' / ' + maximum], WIDTH - MARGIN, y, 36, colors.darkTeal, 'right');
  const penalty = formatMarkInput(scheme.negative);
  ctx.font = font(18);
  const marking = Number.isFinite(scheme.positive) && Number.isFinite(scheme.negative)
    ? 'Marking: +' + scheme.positive + ' correct, -' + penalty + ' wrong' : 'Marking scheme unavailable';
  textLines(ctx, [marking], MARGIN, y + 42, 24, colors.muted);
  y += 76;
  if (detailRows.length) {
    y += 16;
    const detailsTop = y;
    detailRows.forEach((row, index) => {
      rect(ctx, MARGIN, y, INNER, row.height, index % 2 ? colors.surface : colors.paper);
      ctx.font = font(19, 600);
      textLines(ctx, row.labels, MARGIN + 12, y + 11, 25, colors.muted);
      ctx.font = font(20, 600);
      textLines(ctx, row.values, MARGIN + labelWidth + 12, y + 11, 26, colors.navy);
      y += row.height;
      line(ctx, MARGIN, y - 1, INNER);
    });
    strokeRect(ctx, MARGIN, detailsTop, INNER, y - detailsTop, colors.border);
  }
  y += 28;
  const tableTop = y;
  rect(ctx, MARGIN, y, INNER, 44, colors.darkTeal);
  let x = MARGIN;
  ctx.font = font(17, 700);
  columns.forEach(([title, fraction], i) => {
    const width = INNER * fraction;
    textLines(ctx, [title], i ? x + width / 2 : x + 10, y + 13, 22, colors.onDark, i ? 'center' : 'left');
    x += width;
  });
  y += 44;
  tableRows.forEach((row, index) => {
    const total = index === tableRows.length - 1;
    rect(ctx, MARGIN, y, INNER, row.height, total ? colors.pale : index % 2 ? colors.paper : colors.surface);
    ctx.font = font(19, total ? 700 : 600);
    let left = MARGIN;
    row.cells.forEach((cell, i) => {
      const width = INNER * columns[i][1];
      const top = y + (row.height - cell.length * 24) / 2;
      const color = i === 2 ? colors.green : i === 3 ? colors.red : colors.navy;
      textLines(ctx, cell, i ? left + width / 2 : left + 10, top, 24, color, i ? 'center' : 'left');
      left += width;
    });
    y += row.height;
    line(ctx, MARGIN, y - 1, INNER);
  });
  strokeRect(ctx, MARGIN, tableTop, INNER, y - tableTop, colors.border);
  ctx.font = font(17);
  textLines(ctx, footerLines, MARGIN, y + 14, 22, colors.muted);
  const addressY = y + 26 + footerLines.length * 22;
  line(ctx, MARGIN, addressY - 9, INNER);
  ctx.font = font(21, 700);
  textLines(ctx, [SITE_ADDRESS], MARGIN, addressY, 28, colors.darkTeal);
  strokeRect(ctx, 1, 1, WIDTH - 2, height - 2, colors.border);
  return canvas;
}

export async function downloadScorecardPng(score, header = {}, category = '', scheme = { positive: 1, negative: 0 }, options = {}) {
  const { image, missing } = await loadExamImage(header, options.headerImage);
  try {
    const canvas = buildPngCanvas(score, header, category, scheme, image, options);
    const blob = await new Promise((resolve, reject) => canvas.toBlob(
      (value) => value ? resolve(value) : reject(new Error('The PNG could not be created. Please try again.')), 'image/png'));
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'govtmatch-scorecard.png';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return { headerMissing: missing };
  } finally { image?.close?.(); }
}
