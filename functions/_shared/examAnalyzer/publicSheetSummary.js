export function publicSheetSummary(parsed) {
  const counts = { correct_count: 0, incorrect_count: 0, unattempted_count: 0, unresolved_count: 0 };
  const sections = new Map();
  for (const question of parsed.questions) {
    const name = question.section_name || 'Uncategorised';
    const section = sections.get(name) || { section_name: name, total_questions: 0, correct_count: 0, incorrect_count: 0, unattempted_count: 0, unresolved_count: 0 };
    const key = question.response_status.startsWith('UNANSWERED') ? 'unattempted_count'
      : question.parse_status !== 'PARSED' || !question.correct_option_id || !question.chosen_option_id ? 'unresolved_count'
      : question.correct_option_id === question.chosen_option_id ? 'correct_count' : 'incorrect_count';
    counts[key]++;
    section[key]++;
    section.total_questions++;
    sections.set(name, section);
  }
  for (const section of sections.values()) {
    section.attempted_count = section.correct_count + section.incorrect_count;
    section.accuracy = section.attempted_count ? Number((section.correct_count / section.attempted_count * 100).toFixed(2)) : 0;
  }
  const attempted = counts.correct_count + counts.incorrect_count;
  return {
    offline: true,
    exam: { exam_name: parsed.exam_name || 'DigiAlm response sheet' },
    metadata: { discipline_name: parsed.discipline_name || '' },
    score: { ...counts, total_questions: parsed.questions.length, attempted_count: attempted,
      accuracy: attempted ? Number((counts.correct_count / attempted * 100).toFixed(2)) : 0,
      raw_score: null, maximum_score: null, sections: Array.from(sections.values()),
      verification_status: counts.unresolved_count ? 'NEEDS_VERIFICATION' : 'OFFLINE_ANALYSIS' },
    answer_key_version: { status: 'Embedded in response sheet' },
    verification: { status: counts.unresolved_count ? 'NEEDS_VERIFICATION' : 'OFFLINE_ANALYSIS', rank_eligible: false },
    persisted: false, privacy: { ranking_consent: false, saved_to_account: false },
  };
}
