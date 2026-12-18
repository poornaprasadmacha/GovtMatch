export function onRequestGet() {
  return new Response(null, { status: 301, headers: { Location: '/answer-key-calculator' } });
}
