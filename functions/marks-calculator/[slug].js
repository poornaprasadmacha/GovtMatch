import { ANSWER_KEY_EXAMS, calculatorPath } from '../../public/assets/js/answer-key-catalog.js';
import { notFoundResponse } from '../_shared/ssrRouteHelper.js';

// Preserve exact replacements for verified calculators. Unknown legacy pages are gone.
export function onRequestGet({ params, env }) {
  const exam = ANSWER_KEY_EXAMS.find((item) => item.path.replaceAll('/', '-') === params.slug);
  if (exam) return new Response(null, { status: 301, headers: { Location: calculatorPath(exam) } });
  return notFoundResponse(env, 'Calculator not found');
}
