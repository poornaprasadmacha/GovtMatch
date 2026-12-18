const decodeEntities = (value) => String(value || '')
  .replace(/&nbsp;|&#160;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

export function htmlToText(html) {
  return decodeEntities(String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?\s*>|<\/t[dh]\s*>|<\/tr\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' '))
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function labelValue(text, labels) {
  const boundaries = 'Question ID|Question No\\.?|Q\\.? No\\.?|Option \\d+ ID|Status|Chosen Option|Selected Option|Section|Roll Number|Registration Number|Candidate ID|Participant ID|Application Number|Participant Name|Candidate Name|Test Center Name|Test Centre Name|Examination|Exam Name|Test Name|Test Date|Exam Date|Date of Exam|Test Time|Exam Time|Time of Exam|Shift(?: Name)?|Discipline|Post|Branch|Subject';
  for (const label of labels) {
    const match = text.match(new RegExp(`(?:^|\\s)${label}\\s*:?\\s*([^|;]+?)(?=\\s+(?:${boundaries})\\s*:|$)`, 'i'));
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

function normaliseDate(value) {
  const text=String(value||'').trim();
  let match=text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if(match)return `${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
  match=text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if(match)return `${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
  match=text.match(/^(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})$/i);
  if(match){
    const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
    const index=months.findIndex((month)=>month===match[2].slice(0,3).toLowerCase());
    if(index>=0)return `${match[3]}-${String(index+1).padStart(2,'0')}-${match[1].padStart(2,'0')}`;
  }
  return text;
}

function extractQuestionTables(html) {
  const tables = [];
  const sectionLabels = Array.from(html.matchAll(/<div\b[^>]*class=["']section-lbl["'][^>]*>([\s\S]*?)<\/div>/gi),
    (match) => ({ index: match.index, name: htmlToText(match[1]).replace(/^Section\s*:\s*/i, '') }));
  let sectionIndex = 0;
  let currentSection = '';
  const opens = /<table\b([^>]*)>/gi;
  let open;
  while ((open = opens.exec(html))) {
    const classAttr = open[1].match(/\bclass\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    if (!classAttr.split(/\s+/).includes('questionRowTbl')) continue;
    let depth = 1;
    const tags = /<\/?table\b[^>]*>/gi;
    tags.lastIndex = opens.lastIndex;
    let tag;
    while ((tag = tags.exec(html))) {
      if (/^<\s*\/table/i.test(tag[0])) depth--;
      else depth++;
      if (depth === 0) {
        const after = html.slice(tags.lastIndex);
        const menu = after.match(/^\s*<table\b[^>]*class=["']menu-tbl["'][\s\S]*?<\/table>/i)?.[0] || '';
        while (sectionIndex < sectionLabels.length && sectionLabels[sectionIndex].index < open.index) {
          currentSection = sectionLabels[sectionIndex++].name;
        }
        tables.push({ html: html.slice(open.index, tags.lastIndex) + menu, section: currentSection });
        break;
      }
    }
  }
  return tables;
}

function parseQuestion(chunk, index) {
  const table = typeof chunk === 'string' ? chunk : chunk.html;
  const text = htmlToText(table);
  const qid = labelValue(text, ['Question ID']) || `question-${index + 1}`;
  const questionNumber = labelValue(text, ['Question No\\.?', 'Q\\.? No\\.?']) || text.match(/^Q\.(\d+)/i)?.[1] || String(index + 1);
  const section = labelValue(text, ['Section']) || chunk.section || 'Uncategorised';
  const status = labelValue(text, ['Status']);
  const chosen = labelValue(text, ['Chosen Option', 'Selected Option']);
  const optionIds = {};
  for (const match of text.matchAll(/\bOption (\d{1,2}) ID\s*:\s*([\w-]+)/gi)) {
    if (Number(match[1]) <= 10) optionIds[match[1]] = match[2];
  }

  let correctOptionId = '';
  const markedCells = /<(td|div|span)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
  let cell;
  while ((cell = markedCells.exec(table)) && !correctOptionId) {
    const classes = cell[2].match(/\bclass\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
    if (!classes.split(/\s+/).includes('rightAns')) continue;
    const cellText = htmlToText(cell[3]);
    const letter = cellText.match(/^([A-J])[.)]\s*/i)?.[1]?.toUpperCase();
    if (letter) { correctOptionId = optionIds[String(letter.charCodeAt(0) - 64)] || ''; if (correctOptionId) break; }
    const optionNumber = cellText.match(/(?:option|answer)\s*(?:no\.?\s*)?[:#-]?\s*(\d+)/i)?.[1];
    if (optionNumber && optionIds[optionNumber]) {
      correctOptionId = optionIds[optionNumber];
      break;
    }
    const optionId = cellText.match(/(?:option\s*)?id\s*[:#-]\s*([\w-]+)/i)?.[1];
    if (optionId && Object.values(optionIds).includes(optionId)) {
      correctOptionId = optionId;
      break;
    }
    if (Object.values(optionIds).includes(cellText)) correctOptionId = cellText;
  }

  const chosenInput = table.match(/<input\b([^>]*\bchecked\b[^>]*)>/i)?.[1] || '';
  const chosenInputValue = chosenInput.match(/\bvalue\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
  const selected = chosen || chosenInputValue;
  const optionIndex = selected.match(/^(?:OPTION\s*)?(\d+)$/i)?.[1] || '';
  const optionLetter = selected.match(/^([A-J])$/i)?.[1]?.toUpperCase();
  const selectedId = optionIds[optionIndex] || (optionLetter ? optionIds[String(optionLetter.charCodeAt(0) - 64)] : '') || (Object.values(optionIds).includes(selected) ? selected : '');
  const lowerStatus = status.toLowerCase();
  const isUnattempted = /not answered|unanswered|not attempted|unattempted/.test(lowerStatus);
  const isReview = /review/.test(lowerStatus);
  const answeredButMissingChoice = !isUnattempted && !selectedId;

  return {
    question_number: questionNumber,
    question_id: qid,
    section_name: section,
    chosen_option_id: isUnattempted ? '' : selectedId,
    correct_option_id: correctOptionId,
    response_status: isUnattempted ? (isReview ? 'UNANSWERED_REVIEW' : 'UNANSWERED') : answeredButMissingChoice ? 'UNKNOWN' : (isReview ? 'ANSWERED_REVIEW' : 'ANSWERED'),
    parse_status: status && !answeredButMissingChoice ? 'PARSED' : 'NEEDS_VERIFICATION',
  };
}

export function parseDigialmResponseSheet(html) {
  const source = String(html || '');
  if (source.length > 3_000_000) throw Object.assign(new Error('Response sheet exceeds the allowed size.'), { code: 'SHEET_TOO_LARGE' });
  const questionTables = extractQuestionTables(source);
  if (!questionTables.length) {
    throw Object.assign(new Error('Unsupported or unrecognised DigiAlm response sheet format.'), { code: 'UNSUPPORTED_FORMAT' });
  }
  const documentText = htmlToText(source.split(/<div\b[^>]*class=["']question-pnl["']/i)[0]);
  const candidateId = labelValue(documentText, ['Roll Number', 'Registration Number', 'Candidate ID', 'Participant ID', 'Application Number']);
  const questions = questionTables.map(parseQuestion);
  const sectionNames = Array.from(new Set(questions.map((q) => q.section_name)));
  const examDate = normaliseDate(labelValue(documentText, ['Test Date', 'Exam Date', 'Date of Exam']));
  const examTime = labelValue(documentText, ['Test Time', 'Exam Time', 'Time of Exam']);
  const examName = labelValue(documentText, ['Examination', 'Exam Name', 'Test Name']);
  const disciplineName = labelValue(documentText, ['Discipline', 'Post', 'Branch', 'Subject']);
  const shiftName = labelValue(documentText, ['Shift Name', 'Shift']);
  return {
    parser_key: 'digialm-html-v1',
    format_version: 1,
    candidate_id: candidateId,
    exam_name: examName,
    exam_date: examDate,
    exam_time: examTime,
    discipline_name: disciplineName,
    shift_name: shiftName,
    questions,
    sections: sectionNames,
    total_questions: questions.length,
    unresolved_questions: questions.filter((q) => q.parse_status !== 'PARSED').length,
  };
}
