function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

export function rational(value = 0) {
  const raw = String(value ?? '0').trim();
  const fraction = raw.match(/^(-?\d+)\s*\/\s*(\d+)$/);
  let n;
  let d;
  if (fraction) {
    n = BigInt(fraction[1]);
    d = BigInt(fraction[2]);
    if (!d) throw new Error('A marking value cannot have a zero denominator.');
  } else {
    const decimal = raw.match(/^(-?)(\d+)(?:\.(\d+))?$/);
    if (!decimal) throw new Error(`Invalid marking value: ${raw}`);
    const scale = 10n ** BigInt((decimal[3] || '').length);
    n = BigInt(`${decimal[1]}${decimal[2]}${decimal[3] || ''}`);
    d = scale;
  }
  const divisor = gcd(n, d);
  return { n: n / divisor, d: d / divisor };
}

const add = (a, b) => rational(`${a.n * b.d + b.n * a.d}/${a.d * b.d}`);
const multiplyInt = (a, k) => rational(`${a.n * BigInt(k)}/${a.d}`);
const subtract = (a, b) => rational(`${a.n * b.d - b.n * a.d}/${a.d * b.d}`);

export function formatRational(value, decimals = 2) {
  const scale = 10n ** BigInt(Math.max(0, Math.min(10, decimals)));
  const negative = value.n < 0n;
  const absolute = negative ? -value.n : value.n;
  const scaled = absolute * scale;
  let rounded = scaled / value.d;
  if ((scaled % value.d) * 2n >= value.d) rounded += 1n;
  const whole = rounded / scale;
  const fraction = String(rounded % scale).padStart(Number(Math.log10(Number(scale)) || 0), '0');
  return `${negative ? '-' : ''}${whole}${decimals ? `.${fraction.slice(0, decimals).padEnd(decimals, '0')}` : ''}`;
}

function normalizeAnswer(value) {
  return String(value ?? '').trim().toUpperCase().replace(/^OPTION\s+/, '').replace(/[.)]$/, '');
}

function findKey(answerKey, question) {
  const sections = answerKey?.sections || {};
  const section = sections[question.section_name] || sections[question.section_name?.toLowerCase()];
  return section?.[question.question_id] ?? section?.[question.question_number]
    ?? answerKey?.answers?.[question.question_id] ?? answerKey?.answers?.[question.question_number]
    ?? answerKey?.[question.question_id] ?? answerKey?.[question.question_number];
}

function answerRecord(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return {
      accepted: value.accepted_answers || value.accepted || value.answers || [],
      dropped: Boolean(value.dropped || value.cancelled),
      bonus: value.bonus_marks ?? value.bonus ?? 0,
    };
  }
  return { accepted: Array.isArray(value) ? value : value == null ? [] : [value], dropped: false, bonus: 0 };
}

export function scoreParsedResponse(parsed, answerKey, markingScheme) {
  if (!answerKey) throw Object.assign(new Error('An official answer key is not available for this exam.'), { code: 'ANSWER_KEY_MISSING' });
  const scheme = markingScheme || {};
  const displayDecimals = Number.isInteger(Number(scheme.display_decimals)) ? Math.max(0, Math.min(4, Number(scheme.display_decimals))) : 2;
  const sectionConfigs = scheme.sections || {};
  const totals = { correct: 0, incorrect: 0, unattempted: 0, unresolved: 0, bonus: 0 };
  const sectionMap = new Map();
  let positive = rational(0);
  let negative = rational(0);
  let bonus = rational(0);
  let maximum = rational(0);
  const questionResults = [];

  for (const q of parsed.questions) {
    const config = sectionConfigs[q.section_name] || scheme.default || scheme;
    const correctMark = rational(config.marks_per_correct ?? scheme.marks_per_correct ?? 1);
    const wrongMark = rational(config.negative_marking ?? scheme.negative_marking ?? 0);
    const state = sectionMap.get(q.section_name) || {
      section_name: q.section_name, total: 0, correct: 0, incorrect: 0, unattempted: 0,
      unresolved: 0, bonus: 0, positive: rational(0), negative: rational(0), bonus_marks: rational(0),
      maximum: rational(0),
      wrong_question_numbers: [], unattempted_question_numbers: [],
    };
    state.total++;
    maximum = add(maximum, correctMark);
    state.maximum = add(state.maximum, correctMark);
    const key = findKey(answerKey, q);
    const record = answerRecord(key);
    const status = String(q.response_status || '').toUpperCase();
    let result = 'UNRESOLVED';
    if (record.dropped) {
      result = 'BONUS';
      const amount = rational(record.bonus || scheme.bonus_marks || 0);
      bonus = add(bonus, amount);
      maximum = add(subtract(maximum, correctMark), amount);
      state.maximum = add(subtract(state.maximum, correctMark), amount);
      state.bonus_marks = add(state.bonus_marks, amount);
      state.bonus++;
      totals.bonus++;
    } else if (status.startsWith('UNANSWERED')) {
      result = 'UNATTEMPTED';
      state.unattempted++;
      totals.unattempted++;
      state.unattempted_question_numbers.push(q.question_number);
    } else if (!key || record.accepted.length === 0 || q.parse_status !== 'PARSED') {
      result = 'UNRESOLVED';
      state.unresolved++;
      totals.unresolved++;
    } else if (record.accepted.some((accepted) => normalizeAnswer(accepted) === normalizeAnswer(q.chosen_option_id))) {
      result = 'CORRECT';
      positive = add(positive, correctMark);
      state.positive = add(state.positive, correctMark);
      const extraBonus = rational(record.bonus || 0);
      if (extraBonus.n > 0n) {
        bonus = add(bonus, extraBonus);
        state.bonus_marks = add(state.bonus_marks, extraBonus);
        maximum = add(maximum, extraBonus);
        state.maximum = add(state.maximum, extraBonus);
        totals.bonus++;
        state.bonus++;
      }
      state.correct++;
      totals.correct++;
    } else {
      result = 'INCORRECT';
      negative = add(negative, wrongMark);
      state.negative = add(state.negative, wrongMark);
      state.incorrect++;
      totals.incorrect++;
      state.wrong_question_numbers.push(q.question_number);
    }
    questionResults.push({ question_number: q.question_number, question_id: q.question_id, section_name: q.section_name, result });
    sectionMap.set(q.section_name, state);
  }

  const attempted = totals.correct + totals.incorrect;
  const raw = subtract(add(positive, bonus), negative);
  const sectionScores = Array.from(sectionMap.values()).map((section) => {
    const sectionRaw = subtract(add(section.positive, section.bonus_marks), section.negative);
    return {
      section_name: section.section_name,
      total_questions: section.total,
      correct_count: section.correct,
      incorrect_count: section.incorrect,
      unattempted_count: section.unattempted,
      unresolved_count: section.unresolved,
      attempted_count: section.correct + section.incorrect,
      accuracy: section.correct + section.incorrect ? Number(formatRational(rational(`${section.correct * 100}/${section.correct + section.incorrect}`), 2)) : 0,
      positive_marks: Number(formatRational(section.positive, displayDecimals)),
      negative_marks: Number(formatRational(section.negative, displayDecimals)),
      bonus_marks: Number(formatRational(section.bonus_marks, displayDecimals)),
      positive_marks_unrounded: formatRational(section.positive, 10),
      negative_marks_unrounded: formatRational(section.negative, 10),
      bonus_marks_unrounded: formatRational(section.bonus_marks, 10),
      raw_score: Number(formatRational(sectionRaw, displayDecimals)),
      maximum_score: Number(formatRational(section.maximum, displayDecimals)),
      raw_score_unrounded: formatRational(sectionRaw, 10),
      maximum_score_unrounded: formatRational(section.maximum, 10),
      wrong_question_numbers: section.wrong_question_numbers,
      unattempted_question_numbers: section.unattempted_question_numbers,
    };
  });
  return {
    total_questions: parsed.questions.length,
    correct_count: totals.correct,
    incorrect_count: totals.incorrect,
    unattempted_count: totals.unattempted,
    unresolved_count: totals.unresolved,
    attempted_count: attempted,
    positive_marks: Number(formatRational(positive, displayDecimals)),
    negative_marks: Number(formatRational(negative, displayDecimals)),
    bonus_marks: Number(formatRational(bonus, displayDecimals)),
    positive_marks_unrounded: formatRational(positive, 10),
    negative_marks_unrounded: formatRational(negative, 10),
    bonus_marks_unrounded: formatRational(bonus, 10),
    raw_score: Number(formatRational(raw, displayDecimals)),
    raw_score_unrounded: formatRational(raw, 10),
    maximum_score: Number(formatRational(maximum, displayDecimals)),
    accuracy: attempted ? Number(formatRational(rational(`${totals.correct * 100}/${attempted}`), 2)) : 0,
    attempt_percentage: parsed.questions.length ? Number(formatRational(rational(`${attempted * 100}/${parsed.questions.length}`), 2)) : 0,
    verification_status: totals.unresolved ? 'NEEDS_VERIFICATION' : 'VERIFIED',
    answer_key_status: answerKey.status || 'PROVISIONAL',
    score_decimals: displayDecimals,
    sections: sectionScores,
    question_results: questionResults,
    scoring_scheme: scheme,
  };
}
