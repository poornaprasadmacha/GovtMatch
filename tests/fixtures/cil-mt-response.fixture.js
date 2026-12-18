const sections = [
  { name: 'General Knowledge Awareness', total: 25, correct: 13 },
  { name: 'Numerical Ability', total: 25, correct: 12 },
  { name: 'Reasoning', total: 25, correct: 19 },
  { name: 'General English', total: 25, correct: 19 },
  { name: 'Domain Knowledge', total: 100, correct: 67 },
];

export const CIL_MT_COUNTS = Object.freeze({ total: 200, correct: 130, incorrect: 70, unanswered: 0 });

export function makeCilMtResponseSheet() {
  let questionNumber = 0;
  const tables = sections.map((section) => Array.from({ length: section.total }, (_, index) => {
    questionNumber++;
    const selectedOption = index < section.correct ? 1 : 2;
    return `<table class="questionRowTbl"><tr><td>Question No.: ${questionNumber}</td></tr><tr><td>Section: ${section.name}</td></tr><tr><td>Question ID: ${section.name.replace(/\W+/g, '-')}-${index + 1}</td></tr><tr><td>Status: Answered</td></tr><tr><td>Chosen Option: ${selectedOption}</td></tr><tr><td>Option 1 ID: A</td></tr><tr><td>Option 2 ID: B</td></tr><tr><td class="rightAns">Option 1 ID: A</td></tr><tr><td class="wrngAns">Option 2 ID: B</td></tr></table>`;
  }).join('')).join('');
  return `<html><body><p>Examination: Synthetic CIL MT practice fixture</p><p>Test Date: 05/05/2026</p><p>Test Time: 10:00 AM</p><p>Shift: Shift 1</p><p>Discipline: Systems</p>${tables}</body></html>`;
}

export function makeSmallResponseSheet({ statuses = ['Answered', 'Answered'], chosen = ['1', '2'] } = {}) {
  return `<html><body>${statuses.map((status, index) => `<table class="questionRowTbl"><tr><td>Question No.: ${index + 1}</td></tr><tr><td>Section: Core</td></tr><tr><td>Question ID: q-${index + 1}</td></tr><tr><td>Status: ${status}</td></tr><tr><td>${status.toLowerCase().includes('unanswered') ? '' : `Chosen Option: ${chosen[index] ?? '1'}`}</td></tr><tr><td>Option 1 ID: A</td></tr><tr><td>Option 2 ID: B</td></tr></table>`).join('')}</body></html>`;
}
