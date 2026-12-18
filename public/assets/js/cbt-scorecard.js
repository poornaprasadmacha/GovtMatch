const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
};

export function renderCbtScorecard(root, score, category, examHeader = {}) {
  root.replaceChildren();
  const banner = element('div', 'cbt-score-banner');
  const brand = element('div', 'cbt-score-banner__brand');
  const logo = element('img');
  logo.src = '/assets/images/shield.webp';
  logo.alt = '';
  brand.append(logo, element('strong', '', 'GovtMatch'));
  banner.append(brand);
  if (examHeader.image_url) {
    try {
      const url = new URL(examHeader.image_url);
      if (url.protocol === 'https:' && url.hostname === 'cdn.digialm.com' && !url.username && !url.password && !url.port) {
        const image = element('img', 'cbt-score-banner__image');
        image.alt = 'Exam header';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => { image.remove(); brand.hidden = false; });
        image.src = url.toString();
        brand.hidden = true;
        banner.append(image);
      }
    } catch {}
  }
  root.append(banner);
  const details = element('dl', 'cbt-score-details');
  for (const [label, key] of [
    ['Candidate name', 'candidate_name'], ['Exam', 'exam_name'], ['Exam center', 'center'],
    ['Exam date', 'exam_date'], ['Shift', 'shift'], ['Exam time', 'exam_time'], ['Subject', 'subject'],
  ]) {
    if (!examHeader[key]) continue;
    const item = element('div', 'cbt-score-details__item');
    item.append(element('dt', '', label), element('dd', '', examHeader[key]));
    details.append(item);
  }
  if (details.childElementCount) root.append(details);
  const heading = element('div', 'cbt-score-heading');
  const title = element('div');
  title.append(element('h2', '', 'Your scorecard'), element('p', '', `Category: ${category} · +1 correct, 0 wrong`));
  heading.append(title, element('strong', 'cbt-score-heading__score', `${score.correct_count} / ${score.total_questions}`));
  root.append(heading);
  if (score.unresolved_count) root.append(element('p', 'cbt-calculator__status', `${score.unresolved_count} answers need checking. The score includes confirmed correct answers only.`));
  const tableWrap = element('div', 'cbt-score-table-wrap');
  const table = element('table', 'cbt-score-table');
  const head = element('thead');
  const header = element('tr');
  const columns = ['Section', 'Total', 'Right', 'Wrong', 'Skip', ...(score.unresolved_count ? ['Unverified'] : []), 'Score'];
  for (const title of columns) {
    const cell = element('th', '', title);
    cell.scope = 'col';
    header.append(cell);
  }
  head.append(header);
  const body = element('tbody');
  const rows = score.sections || [];
  for (const section of rows) {
    const row = element('tr');
    for (const value of [section.section_name, section.total_questions, section.correct_count, section.incorrect_count, section.unattempted_count, ...(score.unresolved_count ? [section.unresolved_count] : []), section.correct_count]) {
      row.append(element('td', '', value));
    }
    body.append(row);
  }
  const total = element('tr', 'cbt-score-table__total');
  for (const value of ['Grand total', score.total_questions, score.correct_count, score.incorrect_count, score.unattempted_count, ...(score.unresolved_count ? [score.unresolved_count] : []), score.correct_count]) total.append(element('td', '', value));
  body.append(total);
  table.append(head, body);
  tableWrap.append(table);
  root.append(tableWrap);
  const actions = element('div', 'cbt-score-actions');
  const review = element('button', 'btn btn--secondary', 'Review answers');
  review.type = 'button';
  const download = element('button', 'btn btn--secondary', 'Download scorecard (CSV)');
  download.type = 'button';
  const panel = element('section', 'cbt-review');
  panel.hidden = true;
  review.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    review.textContent = panel.hidden ? 'Review answers' : 'Close review';
    review.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden && !panel.childElementCount) renderReview(panel, score.question_results || []);
    if (!panel.hidden) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  review.setAttribute('aria-expanded', 'false');
  download.addEventListener('click', () => downloadScorecard(score));
  actions.append(review, download);
  root.append(actions, panel);
}

export function renderCbtRanking(root, ranking, onWithdraw) {
  const panel = element('section', 'cbt-ranking');
  panel.append(element('h3', '', 'Community ranking'));
  if (ranking.message) panel.append(element('p', '', ranking.message));
  for (const group of ranking.groups || []) {
    if (!group.available) continue;
    const row = element('div', 'cbt-ranking__row');
    row.append(element('span', '', group.label), element('strong', '', `#${group.rank} of ${group.participants}`));
    panel.append(row);
  }
  if (ranking.joined) {
    panel.append(element('p', '', `Rankings compare participating candidates with the same question set and answer key. At least ${ranking.minimum_sample_size} participants are needed for each rank.`));
  }
  if (ranking.joined || ranking.canWithdraw) {
    const remove = element('button', 'btn btn--secondary', 'Remove my ranking entry');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      try {
        const result = await onWithdraw();
        panel.replaceChildren(element('p', '', result?.removed ? 'Your ranking entry was removed.' : 'No ranking entry was found for this sheet.'));
      } catch (error) {
        panel.append(element('p', '', error.message || 'Could not remove your entry. Please try again.'));
        remove.disabled = false;
      }
    });
    panel.append(remove);
  }
  const actions = root.querySelector('.cbt-score-actions');
  if (actions) actions.before(panel);
  else root.append(panel);
}

function renderReview(panel, questions) {
  if (!questions.length) { panel.append(element('p', '', 'No answers are available to review.')); return; }
  let index = 0;
  const layout = element('div', 'cbt-review__layout');
  const detail = element('div', 'cbt-review__detail');
  const sidebar = element('aside', 'cbt-review__sidebar');
  const grid = element('div', 'cbt-review__grid');
  const section = element('select', 'form-control');
  section.setAttribute('aria-label', 'Filter by section');
  section.append(new Option('All sections', ''));
  for (const name of new Set(questions.map((q) => q.section_name))) section.append(new Option(name, name));
  const buttons = questions.map((question, i) => {
    const button = element('button', `cbt-review__number cbt-review__number--${question.result.toLowerCase()}`, question.question_number);
    button.type = 'button';
    button.setAttribute('aria-label', `Question ${question.question_number}, ${question.result.toLowerCase()}`);
    button.addEventListener('click', () => { index = i; show(); });
    grid.append(button);
    return button;
  });
  function visible() { return questions.map((q, i) => ({ q, i })).filter(({ q }) => !section.value || q.section_name === section.value).map(({ i }) => i); }
  function show() {
    const q = questions[index];
    detail.replaceChildren();
    const heading = element('h3', '', `Question ${q.question_number}`);
    heading.tabIndex = -1;
    detail.append(heading, element('p', 'cbt-review__section', q.section_name));
    detail.append(element('p', 'cbt-review__question', q.question_text || 'Question text is unavailable in this sheet.'));
    const options = element('div', 'cbt-review__options');
    for (const option of q.options || []) {
      const row = element('div', `cbt-review__option${option.correct ? ' cbt-review__option--correct' : option.selected ? ' cbt-review__option--wrong' : ''}`);
      row.append(element('span', '', option.text));
      if (option.correct || option.selected) row.append(element('strong', '', option.correct && option.selected ? 'Your answer · Correct' : option.correct ? 'Correct answer' : 'Your answer'));
      options.append(row);
    }
    detail.append(options);
    const nav = element('div', 'cbt-score-actions');
    const indices = visible();
    const position = indices.indexOf(index);
    for (const [label, next] of [['Previous', position - 1], ['Next', position + 1]]) {
      const button = element('button', 'btn btn--secondary', label);
      button.type = 'button';
      button.disabled = next < 0 || next >= indices.length;
      button.addEventListener('click', () => { index = indices[next]; show(); detail.querySelector('h3').focus(); });
      nav.append(button);
    }
    detail.append(nav);
    buttons.forEach((button, i) => { button.hidden = !indices.includes(i); button.setAttribute('aria-current', String(i === index)); });
  }
  section.addEventListener('change', () => { index = visible()[0] ?? 0; show(); });
  const legend = element('p', 'cbt-review__legend', 'Teal · Correct   Red · Incorrect   Grey · Skipped');
  if (questions.some((q) => q.result === 'UNRESOLVED')) legend.append(element('span', '', 'Amber · Unverified'));
  sidebar.append(section, grid, legend);
  layout.append(detail, sidebar);
  panel.append(layout);
  show();
}

function downloadScorecard(score) {
  const rows = [['Section', 'Total', 'Right', 'Wrong', 'Skip', 'Unverified', 'Score'],
    ...(score.sections || []).map((s) => [s.section_name, s.total_questions, s.correct_count, s.incorrect_count, s.unattempted_count, s.unresolved_count, s.correct_count]),
    ['Grand total', score.total_questions, score.correct_count, score.incorrect_count, score.unattempted_count, score.unresolved_count, score.correct_count]];
  const csv = rows.map((row) => row.map((value) => {
    const text = String(value);
    const safe = /^[=+@\-\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = element('a');
  link.href = url;
  link.download = 'govtmatch-scorecard.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
