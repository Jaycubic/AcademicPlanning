// Classifiers for the quote-injection probe.

const SQL_SIGNAL = /syntax error at or near|unterminated quoted (string|identifier)|SequelizeDatabaseError|invalid input syntax|ER_PARSE_ERROR|You have an error in your SQL syntax|42601|42P01|column .* does not exist/i;

/** base, probe: {status, body}. Returns 'sqli' | 'leak' | 'clean'. */
export function classify(base, probe) {
  if (probe.status >= 500 && base.status < 500) {
    return SQL_SIGNAL.test(probe.body) ? 'sqli' : 'leak';
  }
  if (probe.status >= 500 && SQL_SIGNAL.test(probe.body) && !SQL_SIGNAL.test(base.body)) return 'sqli';
  return 'clean';
}

const SIDE_EFFECT = /(sync|send|e?mail|import|rebuild|\/run\b|trigger|generate|refresh|google|sheet|drive|webhook|notify|backup|migrate|repair|clean|delete|reset|logout|bypass|approve|publish|electives-portal|photo-portal|masterclass-portal|download-all|zip)/i;

export function isSideEffectRoute(p) {
  return SIDE_EFFECT.test(p);
}
