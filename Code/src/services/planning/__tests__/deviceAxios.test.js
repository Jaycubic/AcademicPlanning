import { describe, it, expect, beforeEach } from 'vitest';
import { deviceAxios } from '../http';

// The planning API checks the device fingerprint on every request; calls without x-device-id are
// rejected with 401 (SectioningStage / FacultyStage / FinalStage used bare axios and always failed).
describe('deviceAxios', () => {
  beforeEach(() => localStorage.setItem('deviceId', 'test-device-1234'));

  it('adds x-device-id and sends credentials on every request', async () => {
    let seen;
    await deviceAxios.get('/api/planning/cycles/1/offerings', {
      adapter: async (config) => { seen = config; return { data: { ok: 1 }, status: 200, statusText: 'OK', headers: {}, config }; },
    });
    expect(seen.headers['x-device-id']).toBe('test-device-1234');
    expect(seen.withCredentials).toBe(true);
    expect(seen.url).toBe('/api/planning/cycles/1/offerings');
  });

  it('keeps caller headers', async () => {
    let seen;
    await deviceAxios.post('/api/planning/cycles/1/lock', { a: 1 }, {
      headers: { 'X-Extra': 'y' },
      adapter: async (config) => { seen = config; return { data: {}, status: 200, statusText: 'OK', headers: {}, config }; },
    });
    expect(seen.headers['X-Extra']).toBe('y');
    expect(seen.headers['x-device-id']).toBe('test-device-1234');
  });
});
