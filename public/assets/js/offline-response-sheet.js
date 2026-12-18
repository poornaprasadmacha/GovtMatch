import { isDigiAlmImageUrl } from './response-sheet-providers.js?v=20261226b';

const MAX_FILE_SIZE = 3 * 1024 * 1024;

const textOf = (node) => String(node?.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();

function displayText(node) {
  if (!node) return '';
  const copy = node.cloneNode(true);
  for (const image of copy.querySelectorAll('img')) image.replaceWith(document.createTextNode(image.alt || ''));
  for (const lineBreak of copy.querySelectorAll('br')) lineBreak.replaceWith(document.createTextNode(' '));
  for (const block of copy.querySelectorAll('p, div, li')) block.append(document.createTextNode(' '));
  return textOf(copy);
}

function findHeaderImage(source, sourceUrl) {
  const header = source.split(/<table\b[^>]*class=["'][^"']*\bquestionRowTbl\b/i)[0];
  const candidates = [];
  for (const [tag] of header.matchAll(/<img\b[^>]*>/gi)) {
    const src = tag.match(/\ssrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (!src) continue;
    try {
      const path = (src[1] || src[2] || src[3]).replace(/&amp;/gi, '&').replace(/^\/\/per\//i, '/per/');
      if (!sourceUrl && !/^https:\/\//i.test(path) && !/^\/\/(?:cdn|ssc|rrb)\.digialm\.com\//i.test(path)) continue;
      const url = new URL(path, sourceUrl || 'https://cdn.digialm.com/');
      if (!isDigiAlmImageUrl(url)) continue;
      const width = Number(tag.match(/\swidth\s*=\s*["']?(\d+)/i)?.[1] || 0);
      const height = Number(tag.match(/\sheight\s*=\s*["']?(\d+)/i)?.[1] || 0);
      const described = /banner|header|logo|masthead|organisation|organization/i.test(tag);
      if ((width && width < 100) || (height && height < 25) || (!described && width < 120)) continue;
      candidates.push({ url: url.toString(), score: (described ? 1000 : 0) + width });
    } catch {}
  }
  return candidates.sort((a, b) => b.score - a.score)[0]?.url || '';
}

function readSheetHeader(document) {
  const firstQuestion = document.querySelector('table.questionRowTbl');
  if (!firstQuestion) return {};
  const labels = {
    candidate_name: /^(?:name|(?:participant|candidate|applicant)(?:'s)? name|name of (?:the )?(?:participant|candidate|applicant))$/i,
    roll_number: /^(?:(?:candidate|examination|exam) )?roll (?:no|number|id)$/i,
    participant_id: /^(?:participant|candidate|candidate registration) id$/i,
    registration_number: /^(?:registration|reg) (?:no|number|id)$/i,
    application_number: /^application (?:no|number|id)$/i,
    exam_name: /^(?:examination|exam name|test name|examination name|exam level)$/i,
    center: /^(?:(?:test|exam|examination) cent(?:er|re)(?: name)?|cent(?:er|re) name|(?:test|exam) venue|venue name)$/i,
    exam_date: /^(?:test date|exam date|date of exam|examination date)$/i,
    exam_time: /^(?:test time|test time and shift|exam time|time of exam|examination time)$/i,
    reporting_time: /^(?:reporting time|test reporting time)$/i,
    shift: /^(?:shift|shift name|exam shift|test shift)$/i,
    subject: /^(?:subject|discipline|post|branch)$/i,
    category: /^(?:(?:candidate|social|vertical) )?category$/i,
    horizontal_category: /^horizontal category$/i,
    gender: /^(?:gender|sex)$/i,
    state: /^(?:state|state\s*\/\s*ut|state or ut|domicile state)$/i,
    paper_language: /^(?:paper language|question paper language|language)$/i,
  };
  const values = {};
  const cleanLabel = (text) => text.replace(/[.:]+$/g, '').trim();
  const assign = (label, value) => {
    if (!value || value.length > 160) return;
    for (const [key, pattern] of Object.entries(labels)) {
      if (!values[key] && pattern.test(cleanLabel(label))) values[key] = value.trim();
    }
  };
  for (const row of document.querySelectorAll('tr')) {
    if (!(row.compareDocumentPosition(firstQuestion) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    const cells = Array.from(row.children).filter((cell) => /^(TD|TH)$/.test(cell.tagName));
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].querySelector('table')) continue;
      const text = displayText(cells[i]);
      const match = text.match(/^([^:]{2,55}?)\s*:\s*(.*)$/);
      const label = (match ? match[1] : text).trim();
      const value = (match?.[2] || displayText(cells[i + 1]) || '').trim();
      assign(label, value);
    }
  }
  // Some sheets use definition lists or inline labels above the question table.
  for (const node of document.querySelectorAll('dt, p, div, li')) {
    if (node.contains(firstQuestion) || !(node.compareDocumentPosition(firstQuestion) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
    if (node.querySelector('table, p, div, li, dt')) continue;
    const text = displayText(node);
    if (text.length > 220) continue;
    const inline = text.match(/^([^:]{2,55}?)\s*:\s*(.+)$/);
    if (inline) assign(inline[1], inline[2]);
    else if (node.tagName === 'DT' && node.nextElementSibling?.tagName === 'DD') assign(text, displayText(node.nextElementSibling));
  }
  return values;
}

function fieldValue(text, label) {
  const boundaries = 'Question ID|Question No\\.?|Q\\.? No\\.?|Option \\d+ ID|Status|Chosen Option|Selected Option|Section|Roll Number|Registration Number|Candidate ID|Application Number|Examination|Exam Name|Test Name|Test Date|Exam Date|Date of Exam|Test Time|Exam Time|Time of Exam|Shift(?: Name)?|Discipline|Post|Branch|Subject';
  const match = text.match(new RegExp(`(?:^|\\s)${label}\\s*:?\\s*([^|;]+?)(?=\\s+(?:${boundaries})\\s*:|$)`, 'i'));
  return match?.[1]?.trim() || '';
}

function parseQuestion(table, index) {
  const menu = table.closest('.question-pnl')?.querySelector('table.menu-tbl')
    || (table.nextElementSibling?.matches('table.menu-tbl') ? table.nextElementSibling : null);
  const text = menu ? Array.from(menu.querySelectorAll('tr')).map(textOf).join(' ') : textOf(table);
  const questionId = fieldValue(text, 'Question ID') || `question-${index + 1}`;
  const questionNumber = fieldValue(text, 'Question No\\.?') || fieldValue(text, 'Q\\.? No\\.?') || String(index + 1);
  const labels = Array.from(table.ownerDocument.querySelectorAll('.section-lbl')).filter((label) => label.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING);
  const sectionName = fieldValue(text, 'Section') || (labels.length ? textOf(labels.at(-1)).replace(/^Section\s*:\s*/i, '') : '') || 'Uncategorised';
  const status = fieldValue(text, 'Status');
  const chosen = fieldValue(text, 'Chosen Option') || fieldValue(text, 'Selected Option');
  const optionIds = {};
  for (let option = 1; option <= 10; option++) {
    const id = fieldValue(text, `Option ${option} ID`);
    if (id) optionIds[String(option)] = id;
  }

  let correctOptionId = '';
  for (const cell of table.querySelectorAll('.rightAns')) {
    const cellText = textOf(cell);
    const letter = cellText.match(/^([A-J])[.)]/i)?.[1]?.toUpperCase();
    if (letter && optionIds[String(letter.charCodeAt(0) - 64)]) { correctOptionId = optionIds[String(letter.charCodeAt(0) - 64)]; break; }
    const optionNumber = cellText.match(/(?:option|answer)\s*(?:no\.?\s*)?[:#-]?\s*(\d+)/i)?.[1];
    if (optionNumber && optionIds[optionNumber]) { correctOptionId = optionIds[optionNumber]; break; }
    const optionId = cellText.match(/(?:option\s*)?id\s*[:#-]\s*([\w-]+)/i)?.[1];
    if (optionId && Object.values(optionIds).includes(optionId)) { correctOptionId = optionId; break; }
    if (Object.values(optionIds).includes(cellText)) { correctOptionId = cellText; break; }
  }

  const lowerStatus = status.toLowerCase();
  const unanswered = /not answered|unanswered|not attempted|unattempted/.test(lowerStatus);
  const optionNumber = chosen.match(/^(?:OPTION\s*)?(\d+)$/i)?.[1] || '';
  const letter = chosen.match(/^([A-J])$/i)?.[1]?.toUpperCase();
  const chosenOptionId = optionIds[optionNumber] || (letter ? optionIds[String(letter.charCodeAt(0) - 64)] : '') || (Object.values(optionIds).includes(chosen) ? chosen : '');
  const needsVerification = !status || (!unanswered && (!chosenOptionId || !correctOptionId));
  const cells = Array.from(table.querySelectorAll('td'));
  const numberCell = cells.findIndex((cell) => /^Q\.\d+$/i.test(textOf(cell)));
  const questionText = numberCell >= 0 ? displayText(cells[numberCell + 1]) : '';
  const labeledCells = cells.slice(numberCell >= 0 ? numberCell + 2 : 0).filter((cell) => /^[A-J][.)]/i.test(textOf(cell)) &&
    !Array.from(cell.querySelectorAll('td')).some((nested) => /^[A-J][.)]/i.test(textOf(nested))));
  const optionCells = labeledCells.length ? labeledCells : Array.from(table.querySelectorAll('.rightAns, .wrngAns'));
  const options = optionCells.map((cell) => {
    const label = textOf(cell);
    const optionLetter = label.match(/^([A-J])[.)]/i)?.[1]?.toUpperCase() || '';
    const id = optionLetter ? optionIds[String(optionLetter.charCodeAt(0) - 64)] : '';
    const correct = cell.matches('.rightAns') || Boolean(cell.querySelector('.rightAns')) || Boolean(cell.closest('.rightAns'));
    return { text: displayText(cell), correct, selected: Boolean(!unanswered && id && id === chosenOptionId) };
  });
  return {
    question_number: questionNumber,
    question_id: questionId,
    section_name: sectionName,
    chosen_option_id: unanswered ? '' : chosenOptionId,
    correct_option_id: correctOptionId,
    response_status: unanswered ? 'UNANSWERED' : !chosenOptionId ? 'UNKNOWN' : 'ANSWERED',
    parse_status: needsVerification ? 'NEEDS_VERIFICATION' : 'PARSED',
    question_text: questionText,
    options,
  };
}

export async function analyzeLocalResponseSheet(file, { sourceUrl = '' } = {}) {
  if (!(file instanceof File)) throw new Error('Choose a downloaded response sheet file.');
  if (file.size > MAX_FILE_SIZE) throw new Error('Response sheet files must be 3 MB or smaller.');
  if (!/\.(?:html?|xhtml)$/i.test(file.name) && !/^(?:text\/html|application\/xhtml\+xml)$/i.test(file.type)) {
    throw new Error('For offline analysis, choose the response sheet saved as an HTML file.');
  }
  const rawSource = await file.text();
  const headerImage = findHeaderImage(rawSource, sourceUrl);
  const source = rawSource.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/\s(?:src|srcset|href|poster|data)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  const document = new DOMParser().parseFromString(source, 'text/html');
  const header = { ...readSheetHeader(document), image_url: headerImage };
  const tables = Array.from(document.querySelectorAll('table.questionRowTbl'));
  if (!tables.length) throw new Error('This file is not a supported DigiAlm HTML response sheet.');
  const questions = tables.map(parseQuestion);
  const counts = { correct: 0, incorrect: 0, unanswered: 0, unresolved: 0 };
  const sections = new Map();
  for (const question of questions) {
    const section = sections.get(question.section_name) || { section_name: question.section_name, total_questions: 0, correct_count: 0, incorrect_count: 0, unattempted_count: 0, unresolved_count: 0, attempted_count: 0, accuracy: 0 };
    section.total_questions++;
    if (question.response_status === 'UNANSWERED') { counts.unanswered++; section.unattempted_count++; }
    else if (question.parse_status !== 'PARSED') { counts.unresolved++; section.unresolved_count++; }
    else if (question.chosen_option_id.trim().toUpperCase() === question.correct_option_id.trim().toUpperCase()) { counts.correct++; section.correct_count++; }
    else { counts.incorrect++; section.incorrect_count++; }
    sections.set(question.section_name, section);
  }
  for (const section of sections.values()) {
    section.attempted_count = section.correct_count + section.incorrect_count;
    section.accuracy = section.attempted_count ? Number((section.correct_count / section.attempted_count * 100).toFixed(2)) : 0;
  }
  const attempted = counts.correct + counts.incorrect;
  const accuracy = attempted ? Number((counts.correct / attempted * 100).toFixed(2)) : 0;
  const parsedText = textOf(document.body);
  const examName = fieldValue(parsedText, 'Examination') || fieldValue(parsedText, 'Exam Name') || fieldValue(parsedText, 'Test Name') || file.name.replace(/\.[^.]+$/, '');
  const discipline = fieldValue(parsedText, 'Discipline') || fieldValue(parsedText, 'Post') || fieldValue(parsedText, 'Branch') || fieldValue(parsedText, 'Subject');
  const hasAnswerKey = questions.some((question) => question.correct_option_id);
  if (!hasAnswerKey) throw new Error('This response sheet does not include a visible answer key, so marks cannot be calculated.');
  const score = {
    total_questions: questions.length,
    correct_count: counts.correct,
    incorrect_count: counts.incorrect,
    unattempted_count: counts.unanswered,
    unresolved_count: counts.unresolved,
    attempted_count: attempted,
    accuracy,
    attempt_percentage: questions.length ? Number((attempted / questions.length * 100).toFixed(2)) : 0,
    raw_score: null,
    maximum_score: null,
    positive_marks: null,
    negative_marks: null,
    bonus_marks: null,
    verification_status: counts.unresolved ? 'NEEDS_VERIFICATION' : 'OFFLINE_ANALYSIS',
    sections: Array.from(sections.values()),
    question_results: questions.map((question) => ({ question_number: question.question_number, section_name: question.section_name, question_text: question.question_text, options: question.options, result: question.response_status === 'UNANSWERED' ? 'UNATTEMPTED' : question.parse_status !== 'PARSED' ? 'UNRESOLVED' : question.chosen_option_id.trim().toUpperCase() === question.correct_option_id.trim().toUpperCase() ? 'CORRECT' : 'INCORRECT' })),
  };
  return {
    offline: true,
    header,
    exam: { exam_name: examName },
    metadata: { discipline_name: discipline, category: '' },
    score,
    answer_key_version: { status: 'Embedded in response sheet' },
    verification: { status: score.verification_status, rank_eligible: false },
    persisted: false,
    privacy: { ranking_consent: false, saved_to_account: false },
  };
}
