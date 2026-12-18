export function validateParsedResponse(parsed, expectedQuestionCount = null) {
  const errors = [];
  if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) errors.push('No questions were recognised.');
  if (expectedQuestionCount && parsed?.questions?.length !== Number(expectedQuestionCount)) {
    errors.push(`Expected ${expectedQuestionCount} questions but recognised ${parsed?.questions?.length || 0}.`);
  }
  const ids = new Set();
  for (const question of parsed?.questions || []) {
    const identity = `${question.section_name}:${question.question_id}`;
    if (!question.question_id || ids.has(identity)) question.parse_status = 'NEEDS_VERIFICATION';
    ids.add(identity);
    if (!['ANSWERED', 'ANSWERED_REVIEW', 'UNANSWERED', 'UNANSWERED_REVIEW'].includes(question.response_status)) {
      question.parse_status = 'NEEDS_VERIFICATION';
    }
  }
  const unresolvedQuestions = (parsed?.questions || []).filter((question) => question.parse_status !== 'PARSED').length;
  if (parsed) parsed.unresolved_questions = unresolvedQuestions;
  if (unresolvedQuestions || errors.length) {
    return { ok: false, errors, verification_status: 'NEEDS_VERIFICATION' };
  }
  return { ok: true, errors: [], verification_status: 'VERIFIED' };
}
