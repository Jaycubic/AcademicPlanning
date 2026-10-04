// src/services/planning/mock.js
/**
 * Mock helper: imports fixture JSON and returns after a short delay.
 * Activated when VITE_PLANNING_MOCK=true or ?mock=1 in the URL.
 */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Eagerly import all fixtures so Vite can tree-shake non-mock builds.
import cyclesFixture from './__fixtures__/cycles.json';
import sectionsFixture from './__fixtures__/sections.json';
import offeringsFixture from './__fixtures__/offerings.json';
import preflightFixture from './__fixtures__/preflight.json';
import previewFixture from './__fixtures__/preview.json';
import findingsFixture from './__fixtures__/findings.json';
import ownersFixture from './__fixtures__/owners.json';
import sectionIdVectorsFixture from './__fixtures__/section_id_vectors.json';

export const fixtures = {
  cycles: cyclesFixture,
  sections: sectionsFixture,
  offerings: offeringsFixture,
  preflight: preflightFixture,
  preview: previewFixture,
  findings: findingsFixture,
  owners: ownersFixture,
  sectionIdVectors: sectionIdVectorsFixture,
};

/**
 * Returns a mock response after 250 ms.
 * @param {*} data - The fixture data to wrap in { data, meta }.
 * @param {object} [meta] - Optional meta override.
 */
export async function mockResponse(data, meta = {}) {
  await sleep(250);
  if (Array.isArray(data)) {
    return {
      data,
      meta: { total: data.length, page: 1, limit: data.length, ...meta },
    };
  }
  return { data, meta };
}

export { sectionIdVectorsFixture as sectionIdVectors };
