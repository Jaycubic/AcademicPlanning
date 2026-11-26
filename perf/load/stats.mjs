// Pure statistics helpers for the ramp load generator.

/** Nearest-rank percentile. `xs` need not be sorted. */
export function percentile(xs, p) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * s.length);
  return s[Math.min(s.length, Math.max(1, rank)) - 1];
}

const isError = (status) => !(status >= 200 && status < 400);

/** samples: [{ms, status}] ; windowMs: wall time the samples were collected over. */
export function summarize(samples, windowMs) {
  const ms = samples.map((x) => x.ms);
  const errors = samples.filter((x) => isError(x.status)).length;
  return {
    n: samples.length,
    errors,
    errorRate: samples.length ? errors / samples.length : 0,
    rps: windowMs > 0 ? samples.length / (windowMs / 1000) : 0,
    p50: percentile(ms, 50),
    p95: percentile(ms, 95),
    p99: percentile(ms, 99),
    max: ms.length ? ms.reduce((a, b) => (b > a ? b : a), -Infinity) : null,
  };
}

/**
 * Streaming recorder: exact request/error/status/byte counts per key, latencies kept in a fixed-size
 * reservoir (Algorithm R) so memory stays bounded at any request rate.
 */
export class Recorder {
  constructor(capacity = 50000) { this.capacity = capacity; this.m = new Map(); }
  #slot(k) {
    let s = this.m.get(k);
    if (!s) { s = { n: 0, errors: 0, bytes: 0, statuses: {}, lat: [] }; this.m.set(k, s); }
    return s;
  }
  add(k, ms, status, bytes = 0) {
    for (const key of [k, '__all__']) {
      const s = this.#slot(key);
      s.n++; s.bytes += bytes;
      if (isError(status)) s.errors++;
      s.statuses[status] = (s.statuses[status] || 0) + 1;
      if (s.lat.length < this.capacity) s.lat.push(ms);
      else { const j = Math.floor(Math.random() * s.n); if (j < this.capacity) s.lat[j] = ms; }
    }
  }
  keys() { return [...this.m.keys()].filter((k) => k !== '__all__'); }
  stored(k) { return this.#slot(k).lat.length; }
  summary(k = '__all__', windowMs) {
    const s = this.#slot(k);
    return {
      n: s.n, errors: s.errors, errorRate: s.n ? s.errors / s.n : 0,
      rps: windowMs > 0 ? s.n / (windowMs / 1000) : 0,
      p50: percentile(s.lat, 50), p95: percentile(s.lat, 95), p99: percentile(s.lat, 99),
      max: s.lat.length ? s.lat.reduce((a, b) => (b > a ? b : a), -Infinity) : null,
      avgKb: s.n ? Math.round(s.bytes / s.n / 1024) : 0,
      statuses: s.statuses,
    };
  }
}

/** 'ok' | 'errors' | 'latency' against an SLO. */
export function verdict(s, slo) {
  if (s.errorRate > slo.maxErrorRate) return 'errors';
  if (s.p95 != null && s.p95 > slo.maxP95) return 'latency';
  return 'ok';
}
