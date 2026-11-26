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

const NUMERIC_PAGING = /^(page|limit|offset|per_?page|page_?size|size)$/i;

/** Params worth filling with text: numeric paging params would make the control request itself fail. */
export function candidateParams(names) {
  return names.filter((n) => !NUMERIC_PAGING.test(n));
}

/** The combined control failed on its own, so a combined comparison proves nothing: go param by param. */
export function needsPerParam(control) {
  return control.status >= 500;
}

export function isSideEffectRoute(p) {
  return SIDE_EFFECT.test(p);
}
