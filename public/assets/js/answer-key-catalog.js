const sources = {
  cgl: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_cgl_2026.pdf',
  chsl: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/Notice_of_adv_chsl_2025.pdf',
  graduate: 'https://www.rrbcdg.gov.in/uploads/2024/05-NTPCG/Detailed%20CEN%2005-2024%20NTPC.pdf',
  undergraduate: 'https://www.rrbcdg.gov.in/uploads/2024/06-NTPCUG/Detailed%20CEN%2006-2024%20NTPC.pdf',
  cil: 'https://d3u7ubx0okog7j.cloudfront.net/documents/Advertisement_03_2026_dated_05.05.2026.pdf',
};

const entry = (path, name, authority, year, positive, negative, source, pattern, stage, note) => ({
  path, name, authority, year, positive, negative, source: sources[source], pattern, stage, note,
});

// These are notice-specific objective-paper rules. Add a page only after reviewing
// its official notice and confirming that its sheet uses the supported format.
export const ANSWER_KEY_EXAMS = [
  entry('ssc/cgl/tier-1', 'SSC CGL Tier 1', 'Staff Selection Commission', 2026, 2, 0.5, 'cgl', 'CGL|Combined Graduate Level', 'Tier[ -]*(?:I|1)\\b', 'Tier 1 is an objective screening examination.'),
  entry('ssc/cgl/tier-2', 'SSC CGL Tier 2 Paper 1', 'Staff Selection Commission', 2026, 3, 1, 'cgl', 'CGL|Combined Graduate Level', 'Tier[ -]*(?:II|2)\\b.*Paper[ -]*(?:I|1)\\b', 'This covers the objective sections of Paper 1. The computer knowledge and skill tests have qualifying rules.'),
  entry('ssc/chsl/tier-1', 'SSC CHSL Tier 1', 'Staff Selection Commission', 2025, 2, 0.5, 'chsl', 'CHSL|Combined Higher Secondary', 'Tier[ -]*(?:I|1)\\b', 'Tier 1 uses objective questions across four subjects.'),
  entry('ssc/chsl/tier-2', 'SSC CHSL Tier 2', 'Staff Selection Commission', 2025, 3, 1, 'chsl', 'CHSL|Combined Higher Secondary', 'Tier[ -]*(?:II|2)\\b', 'The objective sections are scored here. Computer knowledge and skill or typing tests have qualifying rules.'),
  entry('rrb/ntpc/graduate/cbt-1', 'RRB NTPC Graduate CBT 1', 'Railway Recruitment Boards', 2024, 1, 1/3, 'graduate', 'NTPC.*\\bGraduate\\b|\\bGraduate\\b.*NTPC', '(?:CBT[ -]*1|1st Stage|First Stage)\\b', 'CEN 05/2024 uses the first CBT for screening.'),
  entry('rrb/ntpc/graduate/cbt-2', 'RRB NTPC Graduate CBT 2', 'Railway Recruitment Boards', 2024, 1, 1/3, 'graduate', 'NTPC.*\\bGraduate\\b|\\bGraduate\\b.*NTPC', '(?:CBT[ -]*2|2nd Stage|Second Stage)\\b', 'CEN 05/2024 uses the second CBT for further shortlisting.'),
  entry('rrb/ntpc/undergraduate/cbt-1', 'RRB NTPC Undergraduate CBT 1', 'Railway Recruitment Boards', 2024, 1, 1/3, 'undergraduate', 'NTPC.*Undergraduate|Undergraduate.*NTPC|NTPC.*UG\\b', '(?:CBT[ -]*1|1st Stage|First Stage)\\b', 'CEN 06/2024 uses the first CBT for screening.'),
  entry('rrb/ntpc/undergraduate/cbt-2', 'RRB NTPC Undergraduate CBT 2', 'Railway Recruitment Boards', 2024, 1, 1/3, 'undergraduate', 'NTPC.*Undergraduate|Undergraduate.*NTPC|NTPC.*UG\\b', '(?:CBT[ -]*2|2nd Stage|Second Stage)\\b', 'CEN 06/2024 uses the second CBT before the applicable typing test or document verification.'),
  entry('cil/management-trainee', 'Coal India Management Trainee', 'Coal India Limited', 2026, 1, 0, 'cil', 'CIL|Coal India', 'Management Trainee|\\bMT\\b', 'The CBT contains two papers of 100 questions each. Paper 2 covers the relevant discipline.'),
];

export const calculatorPath = (exam) => '/answer-key-calculator/' + exam.path;
export const findCalculator = (path) => ANSWER_KEY_EXAMS.find((exam) => exam.path === path);

export function matchCalculator(header = {}) {
  const text = [header.exam_name, header.subject, header.shift].filter(Boolean).join(' ');
  const matches = ANSWER_KEY_EXAMS.filter((exam) =>
    new RegExp('(?:' + exam.pattern + ')', 'i').test(text) &&
    new RegExp(exam.stage, 'i').test(text) && new RegExp('\\b' + exam.year + '\\b').test(text) &&
    isCompatibleCalculator(exam, header));
  return matches.length === 1 ? matches[0] : null;
}

export function isCompatibleCalculator(exam, header = {}) {
  const text = [header.exam_name, header.subject, header.shift].filter(Boolean).join(' ');
  const years = text.match(/\b20\d{2}\b/g) || [];
  if (exam.authority === 'Railway Recruitment Boards') {
    const cen = /\bCEN\s*(?:No\.?\s*)?(\d{1,2})\s*\/\s*(\d{4})\b/i.exec(text);
    const expected = exam.path.includes('/undergraduate/') ? 6 : 5;
    if (cen && (Number(cen[1]) !== expected || Number(cen[2]) !== exam.year)) return false;
  } else if (years.length && !years.includes(String(exam.year))) return false;
  const family = /\b(?:CGL|CHSL|NTPC|CIL)\b/i.exec(text)?.[0]?.toUpperCase();
  if (family && !exam.path.toUpperCase().split('/').includes(family)) return false;
  if (family === 'NTPC' && /\bUndergraduate\b/i.test(text) && !exam.path.includes('/undergraduate/')) return false;
  if (family === 'NTPC' && /\bGraduate\b/i.test(text) && !exam.path.includes('/graduate/')) return false;
  const stage = /\b(Tier|CBT)[ -]*(II|I|2|1)\b/i.exec(text);
  if (stage) {
    const number = /^(?:II|2)$/i.test(stage[2]) ? 2 : 1;
    const expected = stage[1].toLowerCase() + '-' + number;
    if (!exam.path.endsWith(expected)) return false;
  }
  return true;
}

export function formatPenalty(value) {
  return Math.abs(value - 1/3) < 0.000001 ? '1/3' : String(value);
}
