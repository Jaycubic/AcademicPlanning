// server/utils/generalReportBuilder.js
// Shared utility: builds the General Audit Report row array.
// Used by exportController (Excel export) and communicationDashboardController
// (Communication Dashboard table). Both produce identical data from the same
// live DB queries.
const { Op } = require('sequelize');
const CgpaShortfall = require('../models/CgpaShortfall');
const SportsShortfall = require('../models/SportsShortfall');
const SpecializationMajorShortfall = require('../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../models/SpecializationMinorShortfall');
const ExperientialLearningShortfall = require('../models/ExperientialLearningShortfall');
const FoundationCoreShortfall = require('../models/FoundationCoreShortfall');
const UokFinePerformingArts = require('../models/UokFinePerformingArts');
const UokGlobalStudies = require('../models/UokGlobalStudies');
const UokHumanities = require('../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../models/UokPhysicalNaturalSciences');
const UokSocialSciences = require('../models/UokSocialSciences');
const OthersShortfall = require('../models/OthersShortfall');
const DegreeProgressAudit = require('../models/DegreeProgressAudit');
const Annexure = require('../models/Annexure');
const StudentsMajorMinor = require('../models/StudentsMajorMinor');
const NegativePrerequisite = require('../models/NegativePrerequisite');
const PrerequisitesCoursesCache = require('../models/PrerequisitesCoursesCache');
const StudyAbroad = require('../models/StudyAbroad');

// ─── String helpers ──────────────────────────────────────────────────────────
const normalize = (str) => {
  if (!str) return '';
  return str.toString()
    .replace(/_x[0-9A-Fa-f]{4}_/g, '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .toLowerCase();
};

const getLookupBatch = (batch) => batch || '';

const normalizeSemForAnnexure = (sem) => {
  if (!sem) return '';
  const s = sem.toString();
  if (/Sem\s*1\/2/i.test(s)) return 'Sem 1/2';
  const match = s.match(/Sem\s*-?\s*(\d+)/i);
  return match ? `Sem ${match[1]}` : s;
};

const isUok = (gn, target) => normalize(gn) === normalize(target);

const makeMap = (arr) => arr.reduce((acc, x) => { acc[x.student_id] = x; return acc; }, {});
const ensureNum = (arr) => arr.map(x => ({ ...x, student_id: Number(x.student_id) }));

// ─── Shortfall text builder (plain text version for web display) ─────────────
function buildShortfallText(s, foundMap, expMap, uokFineMap, uokGlobalMap, uokHumanMap, uokPhysMap, uokSocialMap, specMajorMap, specMinorMap, sportsMap, othersShortfallMap, cgpaMap) {
  const parts = {};

  if (foundMap[s.student_id]) {
    const f = foundMap[s.student_id];
    const fp = {};
    if (f.missing_courses && f.missing_courses.length) fp['MISSING COURSES'] = Array.isArray(f.missing_courses) ? f.missing_courses.join(', ') : f.missing_courses;
    if (f.failed_courses && f.failed_courses.length) fp['FAILED COURSES'] = Array.isArray(f.failed_courses) ? f.failed_courses.join(', ') : f.failed_courses;
    if (Object.keys(fp).length > 0) parts['FOUNDATION CORE'] = fp;
  }

  if (expMap[s.student_id]) {
    const e = expMap[s.student_id];
    const ep = {};
    if (e.missing_programs && e.missing_programs.length) ep['MISSING PROGRAMS'] = Array.isArray(e.missing_programs) ? e.missing_programs.join(', ') : e.missing_programs;
    if (e.failed_programs && e.failed_programs.length) ep['FAILED PROGRAMS'] = Array.isArray(e.failed_programs) ? e.failed_programs.join(', ') : e.failed_programs;
    if (Object.keys(ep).length > 0) parts['EXPERIENTIAL LEARNING'] = ep;
  }

  const uoks = [
    { name: 'UOK - FINE & PERFORMING ARTS', data: uokFineMap[s.student_id] },
    { name: 'UOK - GLOBAL STUDIES',         data: uokGlobalMap[s.student_id] },
    { name: 'UOK - HUMANITIES',             data: uokHumanMap[s.student_id] },
    { name: 'UOK - PHYSICAL & NAT. SCI.',   data: uokPhysMap[s.student_id] },
    { name: 'UOK - SOCIAL SCIENCES',        data: uokSocialMap[s.student_id] },
  ];
  uoks.forEach(u => {
    if (u.data) {
      let msg = u.data.shortfall_detail || '';
      if (!msg) {
        const val = u.data.count_met;
        if (val == 0) msg = 'NOT COMPLETED';
        else if (val == 1) msg = 'FAILED COURSE';
      }
      if (msg) parts[u.name] = msg;
    }
  });

  if (specMajorMap[s.student_id]) {
    const sm = specMajorMap[s.student_id];
    const sp = {};
    if (sm.missing_courses && sm.missing_courses.length) sp['MISSING COURSES'] = Array.isArray(sm.missing_courses) ? sm.missing_courses.join(', ') : sm.missing_courses;
    if (sm.failed_courses && sm.failed_courses.length) sp['FAILED COURSES'] = Array.isArray(sm.failed_courses) ? sm.failed_courses.join(', ') : sm.failed_courses;
    if (Object.keys(sp).length > 0) parts['MAJOR'] = sp;
  }

  if (specMinorMap[s.student_id]) {
    const sm = specMinorMap[s.student_id];
    const sp = {};
    if (sm.missing_courses && sm.missing_courses.length) sp['MISSING COURSES'] = Array.isArray(sm.missing_courses) ? sm.missing_courses.join(', ') : sm.missing_courses;
    if (sm.failed_courses && sm.failed_courses.length) sp['FAILED COURSES'] = Array.isArray(sm.failed_courses) ? sm.failed_courses.join(', ') : sm.failed_courses;
    if (Object.keys(sp).length > 0) parts['MINOR'] = sp;
  }

  if (sportsMap[s.student_id] && sportsMap[s.student_id].shortfall_details) {
    parts['SPORTS'] = sportsMap[s.student_id].shortfall_details;
  }

  if (othersShortfallMap[s.student_id] && othersShortfallMap[s.student_id].shortfall_detail) {
    parts['OTHERS SHORTFALL'] = othersShortfallMap[s.student_id].shortfall_detail;
  }

  if (cgpaMap[s.student_id]) {
    parts['CGPA'] = `cumulative_gpa: ${cgpaMap[s.student_id].cumulative_gpa}`;
  }

  if (Object.keys(parts).length === 0) return '';

  return Object.entries(parts).map(([section, content]) => {
    if (typeof content === 'string') return `${section}\n  • ${content}`;
    if (Array.isArray(content)) return `${section}\n${content.map(i => `  • ${i}`).join('\n')}`;
    if (typeof content === 'object') {
      return `${section}\n${Object.entries(content).map(([k, v]) => `  • ${k}: ${v}`).join('\n')}`;
    }
    return `${section}: ${content}`;
  }).join('\n\n');
}

// ─── Main exported function ───────────────────────────────────────────────────
/**
 * Build the General Audit Report row array for a given batch/year/period.
 * Returns a plain JS object array (not ExcelJS-formatted).
 *
 * @param {string} batch
 * @param {string} academicYear
 * @param {string|null} period
 * @returns {Promise<Array>}
 */
async function buildGeneralReportRows(batch, academicYear, period) {
  const normalizedYear = (academicYear || '').replace(/[–—]/g, '-');
  const where = { batch, academic_year: normalizedYear };
  const specWhere = { ...where };
  if (period) specWhere.semester = period;
  const foundWhere = { ...where };
  if (period) foundWhere.period = period;

  // Inclusive semesters for annexure
  let inclusiveSemesters = ['Sem 1/2'];
  if (period && period.startsWith('Sem ')) {
    const targetSemNum = parseInt(period.split(' ')[1]);
    for (let i = 3; i <= targetSemNum; i++) inclusiveSemesters.push(`Sem ${i}`);
  }

  const lookupBatch = getLookupBatch(batch);
  const rawAnnexureRecords = await Annexure.findAll({ where: { batch: lookupBatch }, raw: true });

  // Target map from annexure
  const targetMapRefined = {};
  rawAnnexureRecords.forEach(a => {
    const semNorm = normalizeSemForAnnexure(a.semester);
    if (!inclusiveSemesters.includes(semNorm)) return;
    const area = normalize(a.area);
    const category = normalize(a.category);
    const type = normalize(a.short_name);
    const code = normalize(a.course_code);
    if (type === 'mjco' || type === 'mnco') {
      if (!targetMapRefined[area]) targetMapRefined[area] = {};
      if (!targetMapRefined[area][category]) targetMapRefined[area][category] = new Set();
      targetMapRefined[area][category].add(code);
    }
  });

  // Fetch all data in parallel
  const [
    cgpa, sports, specMajor, specMinor, exp, found,
    uokFine, uokGlobal, uokHuman, uokPhys, uokSocial,
    othersShortfallArr, degreeAuditData, studyAbroadData,
    masterRecords, negPrereqs, prereqCache
  ] = await Promise.all([
    CgpaShortfall.findAll({ where, raw: true }),
    SportsShortfall.findAll({ where, raw: true }),
    SpecializationMajorShortfall.findAll({ where: specWhere, raw: true }),
    SpecializationMinorShortfall.findAll({ where: specWhere, raw: true }),
    ExperientialLearningShortfall.findAll({ where, raw: true }),
    FoundationCoreShortfall.findAll({ where: foundWhere, raw: true }),
    UokFinePerformingArts.findAll({ where, raw: true }),
    UokGlobalStudies.findAll({ where, raw: true }),
    UokHumanities.findAll({ where, raw: true }),
    UokPhysicalNaturalSciences.findAll({ where, raw: true }),
    UokSocialSciences.findAll({ where, raw: true }),
    OthersShortfall.findAll({ where: specWhere, raw: true }),
    DegreeProgressAudit.findAll({
      where: { class_year: batch },
      attributes: [
        'student_id', 'student_name', 'pe_group_name', 'course_credits_earned',
        'grade', 'major', 'minor', 'my_term', 'cumulative_gpa',
        'program_credits_earned', 'discipline_req_shortname', 'class_year',
        'course_code', 'course_connection_id', 'course_title'
      ],
      raw: true
    }),
    StudyAbroad.findAll({ where: { batch }, raw: true }),
    StudentsMajorMinor.findAll({ where: { batch }, raw: true }),
    NegativePrerequisite.findAll({ where: { batch }, raw: true }),
    PrerequisitesCoursesCache.findAll({ where: { batch }, raw: true }),
  ]);

  // Build negative prerequisite cluster lookup
  const clusterLookup = {};
  negPrereqs.forEach(rule => {
    const main = normalize(rule.course_code);
    const reps = rule.negative_prerequisites ? rule.negative_prerequisites.split(',').map(s => normalize(s.trim())) : [];
    if (!main || reps.length === 0) return;
    const specs = [];
    if (rule.major) specs.push({ area: normalize(rule.major), cat: 'major' });
    if (rule.minor) specs.push({ area: normalize(rule.minor), cat: 'minor' });
    specs.forEach(spec => {
      if (!clusterLookup[spec.area]) clusterLookup[spec.area] = {};
      if (!clusterLookup[spec.area][spec.cat]) clusterLookup[spec.area][spec.cat] = { adj: {}, idMap: {} };
      const specG = clusterLookup[spec.area][spec.cat];
      [main, ...reps].forEach(code => { if (!specG.adj[code]) specG.adj[code] = new Set(); });
      reps.forEach(rep => { specG.adj[main].add(rep); specG.adj[rep].add(main); });
    });
  });
  Object.keys(clusterLookup).forEach(area => {
    Object.keys(clusterLookup[area]).forEach(cat => {
      const specG = clusterLookup[area][cat];
      const visited = new Set();
      let cc = 0;
      Object.keys(specG.adj).forEach(node => {
        if (!visited.has(node)) {
          cc++;
          const cid = `cluster_${cc}`;
          const stack = [node];
          visited.add(node);
          while (stack.length > 0) {
            const curr = stack.pop();
            specG.idMap[curr] = cid;
            specG.adj[curr].forEach(nb => { if (!visited.has(nb)) { visited.add(nb); stack.push(nb); } });
          }
        }
      });
    });
  });

  // Refined target map with clusters
  const targetMapWithClusters = {};
  rawAnnexureRecords.forEach(a => {
    const semNorm = normalizeSemForAnnexure(a.semester);
    if (!inclusiveSemesters.includes(semNorm)) return;
    const area = normalize(a.area);
    const category = normalize(a.category);
    const type = normalize(a.short_name);
    const code = normalize(a.course_code);
    if (type === 'mjco' || type === 'mnco') {
      if (!targetMapWithClusters[area]) targetMapWithClusters[area] = {};
      if (!targetMapWithClusters[area][category]) targetMapWithClusters[area][category] = new Set();
      const clusterId = (clusterLookup[area] && clusterLookup[area][category]) ? clusterLookup[area][category].idMap[code] : null;
      targetMapWithClusters[area][category].add(clusterId ? `CLUSTER_${clusterId}` : code);
    }
  });

  // Prereq target map
  const prereqTargetMap = {};
  (prereqCache || []).forEach(pc => {
    const area = normalize(pc.specialization);
    const category = normalize(pc.category);
    let courses = pc.prerequisite_courses || [];
    if (typeof courses === 'string') { try { courses = JSON.parse(courses); } catch (e) { courses = []; } }
    if (!Array.isArray(courses)) courses = [];
    const uniqueCores = new Set();
    courses.forEach(c => {
      const code = normalize(c);
      const clusterId = (clusterLookup[area] && clusterLookup[area][category]) ? clusterLookup[area][category].idMap[code] : null;
      uniqueCores.add(clusterId ? `CLUSTER_${clusterId}` : code);
    });
    if (!prereqTargetMap[area]) prereqTargetMap[area] = {};
    prereqTargetMap[area][category] = uniqueCores.size;
  });

  const getBestTarget = (spec, cat) => {
    if (!spec) return 0;
    const s = normalize(spec);
    const c = normalize(cat);
    if (prereqTargetMap[s] && prereqTargetMap[s][c] !== undefined) return prereqTargetMap[s][c];
    return (targetMapWithClusters[s] && targetMapWithClusters[s][c]) ? targetMapWithClusters[s][c].size : 0;
  };

  const studentMasterMap = (masterRecords || []).reduce((acc, r) => { acc[r.student_id] = r; return acc; }, {});
  const studentMap = {};

  degreeAuditData.forEach(record => {
    if (!studentMap[record.student_id]) {
      const master = studentMasterMap[record.student_id];
      const cleanStr = (val, fallback) => {
        if (!val) return fallback;
        let ss = val.toString().replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '');
        ss = ss.replace(/[\r\n]+/g, ' ').replace(/_x[0-9A-Fa-f]{4}_/g, '').trim();
        if (ss === '' || ss.toLowerCase() === 'n/a') return fallback;
        return ss;
      };
      let initialMajor = (master && master.major) ? master.major : record.major;
      let initialMinor = (master && master.minor) ? master.minor : record.minor;
      studentMap[record.student_id] = {
        batch: record.class_year,
        student_id: record.student_id,
        student_name: record.student_name,
        foundation_core: 0, experiential_learning: 0,
        uok_fine: 0, uok_global: 0, uok_human: 0, uok_phys: 0, uok_social: 0,
        sports: 0, value_added: 0,
        major: cleanStr(initialMajor, ''),
        major_earned_credits: 0, major_core_satisfied: new Set(),
        minor: cleanStr(initialMinor, ''),
        minor_earned_credits: 0, minor_core_satisfied: new Set(),
        cgpa: 0, total_earned_credits: 0,
        max_term: 0, cgpa_map: {}, program_credits_max: 0,
        processed_courses: new Set()
      };
    }

    const s = studentMap[record.student_id];
    const credits = parseFloat(record.course_credits_earned) || 0;
    const hasCredits = record.course_credits_earned !== null && record.course_credits_earned !== undefined && record.course_credits_earned !== '';
    const identity = [record.my_term || '0', normalize(record.course_code) || 'no_code', normalize(record.course_title) || 'no_title', record.course_connection_id || 'no_conn'].join('|');
    const isDuplicate = s.processed_courses.has(identity);

    if (hasCredits && !isDuplicate) {
      const gn = normalize(record.pe_group_name);
      if (gn === 'foundation core') s.foundation_core += credits;
      if (gn === 'experiential learning programs') s.experiential_learning += credits;
      if (isUok(gn, 'UoK - Fine & Performing Arts')) s.uok_fine += credits;
      if (isUok(gn, 'UoK - Global Studies')) s.uok_global += credits;
      if (isUok(gn, 'UoK - Humanities')) s.uok_human += credits;
      if (isUok(gn, 'UoK - Physical & Natural Sciences')) s.uok_phys += credits;
      if (isUok(gn, 'UoK - Social Sciences')) s.uok_social += credits;
      if (gn === 'value added courses') s.value_added += credits;
    }
    s.processed_courses.add(identity);

    if (!isDuplicate && normalize(record.pe_group_name) === 'sports courses' && record.grade === 'S') s.sports += 1;

    const type = normalize(record.discipline_req_shortname);
    const code = normalize(record.course_code);
    if (hasCredits && !isDuplicate) {
      if (type === 'mjco' || type === 'mjel') s.major_earned_credits += credits;
      if (type === 'mnco' || type === 'mnel') s.minor_earned_credits += credits;
    }
    if (!isDuplicate) {
      if (type === 'mjco') {
        const area = normalize(s.major);
        const cid = (clusterLookup[area] && clusterLookup[area]['major']) ? clusterLookup[area]['major'].idMap[code] : null;
        s.major_core_satisfied.add(cid ? `CLUSTER_${cid}` : code);
      }
      if (type === 'mnco') {
        const area = normalize(s.minor);
        const cid = (clusterLookup[area] && clusterLookup[area]['minor']) ? clusterLookup[area]['minor'].idMap[code] : null;
        s.minor_core_satisfied.add(cid ? `CLUSTER_${cid}` : code);
      }
    }

    const termVal = parseInt(record.my_term);
    if (!isNaN(termVal)) {
      if (termVal > s.max_term) s.max_term = termVal;
      if (record.cumulative_gpa) s.cgpa_map[termVal] = record.cumulative_gpa;
    }
    const pCredits = parseInt(record.program_credits_earned) || 0;
    if (pCredits > s.program_credits_max) s.program_credits_max = pCredits;
  });

  // Study abroad integration
  studyAbroadData.forEach(sa => {
    const s = studentMap[sa.student_id];
    if (!s) return;
    const mappedCode = normalize(sa.flame_course_mapped);
    if (!mappedCode) return;
    const saCredits = parseFloat(sa.credits) || 0;
    const areaMaj = normalize(s.major);
    const areaMin = normalize(s.minor);

    const isMajorCore = (targetMapWithClusters[areaMaj] && targetMapWithClusters[areaMaj]['major'] && targetMapWithClusters[areaMaj]['major'].has(mappedCode));
    if (isMajorCore) {
      const cid = (clusterLookup[areaMaj] && clusterLookup[areaMaj]['major']) ? clusterLookup[areaMaj]['major'].idMap[mappedCode] : null;
      const id2 = cid ? `CLUSTER_${cid}` : mappedCode;
      if (!s.major_core_satisfied.has(id2)) { s.major_core_satisfied.add(id2); s.major_earned_credits += saCredits; }
    }
    const isMinorCore = (targetMapWithClusters[areaMin] && targetMapWithClusters[areaMin]['minor'] && targetMapWithClusters[areaMin]['minor'].has(mappedCode));
    if (isMinorCore) {
      const cid = (clusterLookup[areaMin] && clusterLookup[areaMin]['minor']) ? clusterLookup[areaMin]['minor'].idMap[mappedCode] : null;
      const id2 = cid ? `CLUSTER_${cid}` : mappedCode;
      if (!s.minor_core_satisfied.has(id2)) { s.minor_core_satisfied.add(id2); s.minor_earned_credits += saCredits; }
    }
  });

  // Build shortfall maps
  const cgpaMap = makeMap(ensureNum(cgpa));
  const sportsMap = makeMap(ensureNum(sports));
  const foundMap = makeMap(ensureNum(found));
  const expMap = makeMap(ensureNum(exp));
  const uokFineMap = makeMap(ensureNum(uokFine));
  const uokGlobalMap = makeMap(ensureNum(uokGlobal));
  const uokHumanMap = makeMap(ensureNum(uokHuman));
  const uokPhysMap = makeMap(ensureNum(uokPhys));
  const uokSocialMap = makeMap(ensureNum(uokSocial));
  const specMajorMap = makeMap(ensureNum(specMajor));
  const specMinorMap = makeMap(ensureNum(specMinor));
  const othersShortfallMap = makeMap(ensureNum(othersShortfallArr));

  // Finalize and return rows
  return Object.values(studentMap).map(s => {
    let finalCgpa = '';
    for (let t = s.max_term; t >= 1; t--) { if (s.cgpa_map[t]) { finalCgpa = s.cgpa_map[t]; break; } }
    s.cgpa = finalCgpa;
    s.total_earned_credits = s.program_credits_max;

    const studentIdNum = Number(s.student_id);
    if (!isNaN(studentIdNum)) s.student_id = studentIdNum;

    const majorTarget = getBestTarget(s.major, 'Major');
    const minorTarget = getBestTarget(s.minor, 'Minor');
    s.major_core_count = `${s.major_core_satisfied.size} (${majorTarget})`;
    s.minor_core_count = `${s.minor_core_satisfied.size} (${minorTarget})`;

    if (!s.major) s.major = 'Undeclared Major';
    if (!s.minor) s.minor = 'Undeclared Minor';
    if (s.value_added === 0) s.value_added = '';

    s.shortfall_comment = buildShortfallText(
      s, foundMap, expMap, uokFineMap, uokGlobalMap, uokHumanMap, uokPhysMap, uokSocialMap,
      specMajorMap, specMinorMap, sportsMap, othersShortfallMap, cgpaMap
    );

    // Clean up Sets before returning (not serializable)
    delete s.major_core_satisfied;
    delete s.minor_core_satisfied;
    delete s.max_term;
    delete s.cgpa_map;
    delete s.program_credits_max;
    delete s.processed_courses;

    return s;
  });
}

module.exports = { buildGeneralReportRows };
