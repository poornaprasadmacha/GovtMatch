import { getScorecardDetails, getExamHeaderImage, imageBlobToDataUrl, downloadScorecardPng } from './cbt-scorecard-image.js?v=20261226b';
import { parseMarkInput, formatMarkInput, scorePoints, maximumPoints } from './cbt-marking.js?v=20261225a';

let scorecardSequence = 0;

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
};

export function renderCbtScorecard(root, score, category, examHeader = {}, scheme = { positive: 1, negative: 0 }) {
  const id = 'cbt-marking-' + (++scorecardSequence);
  let activeScheme = { ...scheme };
  let valid = true;
  let exporting = false;
  root.replaceChildren();

  const banner = element('div', 'cbt-score-banner');
  const brand = element('div', 'cbt-score-banner__brand');
  const logo = element('img');
  logo.src = '/assets/images/shield.webp';
  logo.alt = '';
  brand.append(logo, element('strong', '', 'GovtMatch'));
  banner.append(brand);
  const headerImage = getExamHeaderImage(examHeader);
  if (examHeader.image_url) headerImage.then(async ({ blob }) => {
    if (!blob) return;
    const image = element('img', 'cbt-score-banner__image');
    image.alt = 'Exam header';
    image.addEventListener('load', () => { brand.hidden = true; });
    image.addEventListener('error', () => { image.remove(); brand.hidden = false; });
    try {
      image.src = await imageBlobToDataUrl(blob);
      banner.append(image);
    } catch {}
  });
  root.append(banner);
  const details = element('dl', 'cbt-score-details');
  for (const [label, value] of getScorecardDetails(examHeader, category)) {
    const item = element('div', 'cbt-score-details__item');
    item.append(element('dt', '', label), element('dd', '', value));
    details.append(item);
  }
  if (details.childElementCount) root.append(details);

  const heading = element('div', 'cbt-score-heading');
  const scoreDisplay = element('strong', 'cbt-score-heading__score');
  heading.append(element('h2', '', 'Your scorecard'), scoreDisplay);
  root.append(heading);

  const marking = element('fieldset', 'cbt-marking');
  marking.append(element('legend', '', 'Marking scheme'));
  const fields = element('div', 'cbt-marking__fields');
  const inputs = [];
  for (const [label, value] of [['Marks per correct answer (+)', scheme.positive], ['Marks per wrong answer (?)', scheme.negative]]) {
    const field = element('label', 'cbt-marking__field');
    const input = element('input', 'form-control');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 32;
    input.value = formatMarkInput(value);
    input.setAttribute('aria-describedby', id + '-help ' + id + '-status');
    field.append(element('span', '', label), input);
    fields.append(field);
    inputs.push(input);
  }
  const help = element('p', 'cbt-marking__help', 'Enter the amount deducted for a wrong answer. Decimals and fractions are accepted.');
  help.id = id + '-help';
  const markingStatus = element('p', 'cbt-marking__status');
  markingStatus.id = id + '-status';
  markingStatus.setAttribute('role', 'status');
  const reset = element('button', 'cbt-marking__reset', 'Reset marks');
  reset.type = 'button';
  marking.append(fields, help, markingStatus, reset);
  root.append(marking);
  if (score.unresolved_count) root.append(element('p', 'cbt-calculator__status', score.unresolved_count + ' answers need checking. The score includes confirmed correct answers only.'));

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
  const scoreCells = [];
  function appendCells(row, values) {
    values.forEach((value, index) => {
      const cell = element('td', '', value);
      cell.dataset.label = columns[index];
      row.append(cell);
    });
    scoreCells.push(row.lastElementChild);
  }
  for (const section of rows) {
    const row = element('tr');
    appendCells(row, [section.section_name, section.total_questions, section.correct_count, section.incorrect_count, section.unattempted_count, ...(score.unresolved_count ? [section.unresolved_count] : []), '']);
    body.append(row);
  }
  const total = element('tr', 'cbt-score-table__total');
  appendCells(total, ['Grand total', score.total_questions, score.correct_count, score.incorrect_count, score.unattempted_count, ...(score.unresolved_count ? [score.unresolved_count] : []), '']);
  body.append(total);
  table.append(head, body);
  tableWrap.append(table);
  root.append(tableWrap);

  const actions = element('div', 'cbt-score-actions');
  const review = element('button', 'btn btn--secondary', 'Review answers');
  review.type = 'button';
  const download = element('button', 'btn btn--secondary', 'Download scorecard (PNG)');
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
  const downloadStatus = element('p', 'cbt-score-download-status');
  downloadStatus.setAttribute('role', 'status');
  function updateScores() {
    scoreDisplay.textContent = scorePoints(score.correct_count, score.incorrect_count, activeScheme) + ' / ' + maximumPoints(score.total_questions, activeScheme);
    [...rows, score].forEach((row, index) => {
      scoreCells[index].textContent = scorePoints(row.correct_count, row.incorrect_count, activeScheme);
    });
  }
  function updateMarking() {
    const positive = parseMarkInput(inputs[0].value);
    const negative = parseMarkInput(inputs[1].value, { deduction: true });
    valid = positive !== null && negative !== null &&
      Math.max(positive, negative) * Math.max(1, score.total_questions) <= Number.MAX_SAFE_INTEGER;
    inputs[0].setAttribute('aria-invalid', String(positive === null));
    inputs[1].setAttribute('aria-invalid', String(negative === null));
    download.disabled = !valid || exporting;
    downloadStatus.textContent = '';
    if (!valid) {
      markingStatus.textContent = 'Enter valid marks in both fields to update the score and download.';
      markingStatus.classList.add('cbt-marking__status--error');
      reset.hidden = false;
      return;
    }
    const changed = positive !== scheme.positive || negative !== scheme.negative;
    activeScheme = changed ? { positive, negative, custom: true } : { ...scheme };
    markingStatus.classList.remove('cbt-marking__status--error');
    markingStatus.textContent = changed ? 'Custom marks applied to the scorecard and PNG.'
      : scheme.name ? 'Using the ' + scheme.year + ' ' + scheme.name + ' notice. Check that it applies to your sheet.'
      : 'Provisional default marks. Check your official notice.';
    reset.hidden = !changed;
    updateScores();
  }
  inputs.forEach((input, index) => {
    input.addEventListener('input', updateMarking);
    input.addEventListener('blur', () => {
      const value = parseMarkInput(input.value, { deduction: index === 1 });
      if (value !== null && !String(value).includes('e')) input.value = formatMarkInput(value);
    });
  });
  reset.addEventListener('click', () => {
    inputs[0].value = formatMarkInput(scheme.positive);
    inputs[1].value = formatMarkInput(scheme.negative);
    updateMarking();
  });
  updateMarking();
  download.addEventListener('click', async () => {
    if (!valid || exporting) return;
    const exportScheme = { ...activeScheme };
    exporting = true;
    download.disabled = true;
    inputs.forEach((input) => { input.disabled = true; });
    reset.disabled = true;
    downloadStatus.textContent = 'Preparing your PNG?';
    try {
      const result = await downloadScorecardPng(score, examHeader, category, exportScheme, { headerImage });
      downloadStatus.textContent = result.headerMissing
        ? 'PNG downloaded. The exam header image could not be included.'
        : 'PNG downloaded.';
    } catch (error) {
      downloadStatus.textContent = error.message || 'The PNG could not be created. Please try again.';
    } finally {
      exporting = false;
      download.disabled = !valid;
      inputs.forEach((input) => { input.disabled = false; });
      reset.disabled = false;
    }
  });
  actions.append(review, download);
  root.append(actions, downloadStatus, panel);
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
