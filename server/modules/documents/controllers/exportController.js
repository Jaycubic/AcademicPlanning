// server/controllers/exportController.js
const { buildCohortFilter } = require('../../../utils/cohortFilter');
const CgpaShortfall = require('../../../models/CgpaShortfall');
const SportsShortfall = require('../../../models/SportsShortfall');
const SpecializationMajorShortfall = require('../../../models/SpecializationMajorShortfall');
const SpecializationMinorShortfall = require('../../../models/SpecializationMinorShortfall');
const ExperientialLearningShortfall = require('../../../models/ExperientialLearningShortfall');
const FoundationCoreShortfall = require('../../../models/FoundationCoreShortfall');
const UokFinePerformingArts = require('../../../models/UokFinePerformingArts');
const UokGlobalStudies = require('../../../models/UokGlobalStudies');
const UokHumanities = require('../../../models/UokHumanities');
const UokPhysicalNaturalSciences = require('../../../models/UokPhysicalNaturalSciences');
const UokSocialSciences = require('../../../models/UokSocialSciences');
const OthersShortfall = require('../../../models/OthersShortfall');
const MajorCreditsShortfall = require('../../../models/MajorCreditsShortfall');
const MinorCreditsShortfall = require('../../../models/MinorCreditsShortfall');
const FourthYearStudentData = require('../../../models/FourthYearStudentData');
const DegreeProgressAudit = require('../../../models/DegreeProgressAudit');
const Annexure = require('../../../models/Annexure');
const StudentsMajorMinor = require('../../../models/StudentsMajorMinor');
const NegativePrerequisite = require('../../../models/NegativePrerequisite');
const PrerequisitesCoursesCache = require('../../../models/PrerequisitesCoursesCache');
const StudyAbroad = require('../../../models/StudyAbroad');

const { Op } = require('sequelize');
const ExcelJS = require('exceljs');

// Helpers for robust string matching
const normalize = (str) => {
    if (!str) return '';
    // Strip XML/Excel escape sequences, literal newlines, carriage returns, and non-printable characters
    return str.toString()
        .replace(/_x[0-9A-Fa-f]{4}_/g, '')
        .replace(/[\r\n]+/g, ' ') // Replace newlines/CR with a space to avoid concatenation artifacts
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
// No specialization filter needed as we use discipline_req_shortname directly
const isUok = (gn, target) => normalize(gn) === normalize(target);

const exportController = {
    async exportAuditToExcel(req, res) {
        console.log('[Export Audit] Export requested.', req.body);
        try {
            // Switched to POST — cohort context arrives in req.body
            const { batch, academicYear, period, fourthYearIds, cohortMode, auditMode } = req.body;
            if (!batch || !academicYear) {
                return res.status(400).json({ message: 'Batch and Academic Year are required' });
            }

            const normalizedYear = academicYear.replace(/[–—]/g, '-');
            const where = { batch, academic_year: normalizedYear };

            // For tables that use 'semester' or 'period'
            const specWhere = { ...where };
            if (period) specWhere.semester = period;

            const foundWhere = { ...where };
            if (period) foundWhere.period = period;

            // --- Inclusive Semester Logic for Annexure ---
            let inclusiveSemesters = ['Sem 1/2'];
            if (auditMode === 'specific') {
                if (period && period.startsWith('Sem ')) {
                    const targetSemNum = parseInt(period.split(' ')[1]);
                    if (targetSemNum <= 2) {
                        inclusiveSemesters = ['Sem 1/2'];
                    } else {
                        inclusiveSemesters = [`Sem ${targetSemNum}`];
                    }
                } else if (period && period.startsWith('Term-')) {
                    inclusiveSemesters = ['Sem 1/2'];
                }
            } else {
                if (period && period.startsWith('Sem ')) {
                    const targetSemNum = parseInt(period.split(' ')[1]);
                    for (let i = 3; i <= targetSemNum; i++) {
                        inclusiveSemesters.push(`Sem ${i}`);
                    }
                } else if (period && period.startsWith('Term-')) {
                    // Term 3/4 correspond to Sem 2 which is part of "Sem 1/2"
                    // No additional sems needed beyond "Sem 1/2" for Terms
                }
            }

            // Fetch Annexure Targets using mapped batch and flexible semester logic
            const lookupBatch = getLookupBatch(batch);
            const rawAnnexureRecords = await Annexure.findAll({
                where: { batch: lookupBatch },
                raw: true
            });

            console.log(`[Export Audit] Annexure records found for batch ${lookupBatch}: ${rawAnnexureRecords.length}`);

            // Pre-calculate target core counts per {area: {category: count}}
            const targetMap = {};
            rawAnnexureRecords.forEach(a => {
                const semNorm = normalizeSemForAnnexure(a.semester);
                if (!inclusiveSemesters.includes(semNorm)) return;

                const area = normalize(a.area);
                const category = normalize(a.category);
                const type = normalize(a.short_name);
                if (type === 'mjco' || type === 'mnco') {
                    if (!targetMap[area]) targetMap[area] = {};
                    if (!targetMap[area][category]) targetMap[area][category] = new Set();
                    targetMap[area][category].add(normalize(a.course_code));
                }
            });

            const getTargetCount = (area, cat) => {
                const a = normalize(area);
                const c = normalize(cat);
                return (targetMap[a] && targetMap[a][c]) ? targetMap[a][c].size : 0;
            };

            // 1. Fetch data in parallel
        const [
            cgpa,
            sports,
            specMajor,
            specMinor,
            exp,
            found,
            uokFine,
            uokGlobal,
            uokHuman,
            uokPhys,
            uokSocial,
            othersShortfall,
            creditsMajorRows,
            creditsMinorRows,
            fourthYearRows,
            degreeAuditData,
            studyAbroadData,
            { masterRecords, negPrereqs, prereqCache }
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
            MajorCreditsShortfall.findAll({ where: { batch }, raw: true }),
            MinorCreditsShortfall.findAll({ where: { batch }, raw: true }),
            FourthYearStudentData.findAll({ where: { batch }, attributes: ['StudentCvueNo'], raw: true }),
            DegreeProgressAudit.findAll({
                where: {
                    class_year: batch,
                    // Apply cohort filter: 'include' for 4th-year-only, 'exclude' for 3rd-year-only
                    ...buildCohortFilter(fourthYearIds, cohortMode || 'include')
                },
                attributes: [
                    'student_id', 'student_name', 'pe_group_name', 'course_credits_earned',
                    'grade', 'major', 'minor', 'my_term', 'cumulative_gpa',
                    'program_credits_earned', 'discipline_req_shortname', 'class_year',
                    'plan_requirement_name', 'parent_pe_discipline_req_name',
                    'course_code', 'course_connection_id', 'course_title'
                ],
                raw: true
            }),
            StudyAbroad.findAll({ where: { batch }, raw: true }),
            (async () => {
                const [master, neg, pc] = await Promise.all([
                    StudentsMajorMinor.findAll({ where: { batch }, raw: true }),
                    NegativePrerequisite.findAll({ where: { batch }, raw: true }),
                    PrerequisitesCoursesCache.findAll({ where: { batch }, raw: true })
                ]);
                return { masterRecords: master, negPrereqs: neg, prereqCache: pc };
            })()
        ]);

        // Build 4th-year student ID set for cohort tagging
        const fourthYearIdSet = new Set(
            fourthYearRows.map(r => String(r.student_cvue_no ?? r.StudentCvueNo))
        );
        // isMixedBatch: true when the batch has SOME students registered in FourthYearStudentData
        // (i.e. UGLE2023 where only some students are 4th-year continuing).
        // For a fully-graduating batch (e.g. UGLE2022), fourthYearIdSet is empty and every
        // student should be labelled '4th Year Graduating' — not '3rd Year Graduating'.
        const isMixedBatch = fourthYearIdSet.size > 0;
        const cohortLabel = (studentId) => {
            if (!isMixedBatch) return '4th Year Graduating';
            return fourthYearIdSet.has(String(studentId)) ? '4th Year Continuing' : '3rd Year Graduating';
        };


            // Post-filter shortfall tables by cohort student set (audit tables store all students
            // but we only want to export those matching the selected cohort).
            // Build the set of audited student IDs from the (already-filtered) degreeAuditData.
            const auditedStudentIds = new Set(degreeAuditData.map(r => String(r.student_id)));
            const filterByCohort = (arr) => arr.filter(r => auditedStudentIds.has(String(r.student_id)));

            const cgpaFiltered          = filterByCohort(cgpa);
            const sportsFiltered        = filterByCohort(sports);
            const specMajorFiltered     = filterByCohort(specMajor);
            const specMinorFiltered     = filterByCohort(specMinor);
            const expFiltered           = filterByCohort(exp);
            const foundFiltered         = filterByCohort(found);
            const uokFineFiltered       = filterByCohort(uokFine);
            const uokGlobalFiltered     = filterByCohort(uokGlobal);
            const uokHumanFiltered      = filterByCohort(uokHuman);
            const uokPhysFiltered       = filterByCohort(uokPhys);
            const uokSocialFiltered     = filterByCohort(uokSocial);
            const othersFiltered        = filterByCohort(othersShortfall);
            const creditsMajorFiltered  = filterByCohort(creditsMajorRows);
            const creditsMinorFiltered  = filterByCohort(creditsMinorRows);

            console.log(`[Export Audit] Data Counts - DegreeAudit: ${degreeAuditData.length}, CGPA: ${cgpaFiltered.length}, Sports: ${sportsFiltered.length}, SpecMajor: ${specMajorFiltered.length}, SpecMinor: ${specMinorFiltered.length}, Exp: ${expFiltered.length}, Found: ${foundFiltered.length}, Others: ${othersFiltered.length}`);
            console.log(`[Export Audit] UoK Counts - Fine: ${uokFine.length}, Global: ${uokGlobal.length}, Human: ${uokHuman.length}, Phys: ${uokPhys.length}, Social: ${uokSocial.length}`);

            // --- BUILD NEGATIVE PREREQUISITE CLUSTERS (CONNECTED COMPONENTS) ---
            // clusterLookup[area][category][course_code] -> cluster_id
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
                    [main, ...reps].forEach(code => {
                        if (!specG.adj[code]) specG.adj[code] = new Set();
                    });
                    reps.forEach(rep => {
                        specG.adj[main].add(rep);
                        specG.adj[rep].add(main);
                    });
                });
            });

            // Perform DFS to find connected components for each spec category
            Object.keys(clusterLookup).forEach(area => {
                Object.keys(clusterLookup[area]).forEach(cat => {
                    const specG = clusterLookup[area][cat];
                    const visited = new Set();
                    let clusterCounter = 0;

                    Object.keys(specG.adj).forEach(node => {
                        if (!visited.has(node)) {
                            clusterCounter++;
                            const clusterId = `cluster_${clusterCounter}`;
                            const stack = [node];
                            visited.add(node);
                            while (stack.length > 0) {
                                const curr = stack.pop();
                                specG.idMap[curr] = clusterId;
                                specG.adj[curr].forEach(neighbor => {
                                    if (!visited.has(neighbor)) {
                                        visited.add(neighbor);
                                        stack.push(neighbor);
                                    }
                                });
                            }
                        }
                    });
                });
            });
            console.log(`[Export Audit] Generated connected component clusters from ${negPrereqs.length} negative prerequisite rules.`);

            // --- RE-CALCULATE ANNEXURE TARGET COUNTS WITH CLUSTERS ---
            const targetMapRefined = {}; // area -> category -> Set(identity)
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
                    
                    // Check if course belongs to a cluster in this context
                    const clusterId = (clusterLookup[area] && clusterLookup[area][category]) 
                        ? clusterLookup[area][category].idMap[code] 
                        : null;
                    
                    const identity = clusterId ? `CLUSTER_${clusterId}` : code;
                    targetMapRefined[area][category].add(identity);
                }
            });

            const getTargetCountRefined = (area, cat) => {
                const a = normalize(area);
                const c = normalize(cat);
                return (targetMapRefined[a] && targetMapRefined[a][c]) ? targetMapRefined[a][c].size : 0;
            };

            // --- BUILD PREREQ TARGET MAP (From Cache) ---
            const prereqTargetMap = {}; // area -> category -> count
            (prereqCache || []).forEach(pc => {
                const area = normalize(pc.specialization);
                const category = normalize(pc.category);
                
                // Use the same cluster logic to count unique cores
                let courses = pc.prerequisite_courses || [];
                if (typeof courses === 'string') {
                    try { courses = JSON.parse(courses); } catch (e) { courses = []; }
                }
                if (!Array.isArray(courses)) courses = [];

                const uniqueCores = new Set();
                
                courses.forEach(c => {
                    const code = normalize(c);
                    // Check cluster
                    const clusterId = (clusterLookup[area] && clusterLookup[area][category]) 
                        ? clusterLookup[area][category].idMap[code] 
                        : null;
                    uniqueCores.add(clusterId ? `CLUSTER_${clusterId}` : code);
                });

                if (!prereqTargetMap[area]) prereqTargetMap[area] = {};
                prereqTargetMap[area][category] = uniqueCores.size;
            });

            const studentMap = {};
            const studentMasterMap = (masterRecords || []).reduce((acc, r) => {
                acc[r.student_id] = r;
                return acc;
            }, {});

            degreeAuditData.forEach(record => {
                if (!studentMap[record.student_id]) {
                    const master = studentMasterMap[record.student_id];
                    
                    // Robust Major/Minor Resolution: Fallback to record if master is missing OR empty
                    let initialMajor = (master && master.major) ? master.major : record.major;
                    let initialMinor = (master && master.minor) ? master.minor : record.minor;

                    const cleanStr = (val, fallback) => {
                        if (!val) return fallback;
                        let s = val.toString();
                        // Logic match with specializationAuditingController
                        s = s.replace(/Undeclared Major/gi, '').replace(/Undeclared Minor/gi, '');
                        s = s.replace(/[\r\n]+/g, ' ').replace(/_x[0-9A-Fa-f]{4}_/g, '');
                        s = s.trim();
                        if (s === '' || s.toLowerCase() === 'n/a') return fallback;
                        return s;
                    };

                    studentMap[record.student_id] = {
                        batch: record.class_year,
                        student_id: record.student_id,
                        student_name: record.student_name,
                        foundation_core: 0,
                        experiential_learning: 0,
                        uok_fine: 0,
                        uok_global: 0,
                        uok_human: 0,
                        uok_phys: 0,
                        uok_social: 0,
                        sports: 0,
                        value_added: 0,
                        major: cleanStr(initialMajor, ''),
                        major_earned_credits: 0,
                        major_core_satisfied: new Set(),
                        minor: cleanStr(initialMinor, ''),
                        minor_earned_credits: 0,
                        minor_core_satisfied: new Set(),
                        cgpa: 0,
                        total_earned_credits: 0,
                        max_term: 0,
                        cgpa_map: {}, 
                        program_credits_max: 0,
                        processed_courses: new Set() 
                    };
                }

                const s = studentMap[record.student_id];
                const credits = parseFloat(record.course_credits_earned) || 0;
                const hasCredits = record.course_credits_earned !== null && record.course_credits_earned !== undefined && record.course_credits_earned !== '';
                
                const identity = [
                    record.my_term || '0',
                    normalize(record.course_code) || 'no_code',
                    normalize(record.course_title) || 'no_title',
                    record.course_connection_id || 'no_conn'
                ].join('|');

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

                if (!isDuplicate && normalize(record.pe_group_name) === 'sports courses' && record.grade === 'S') {
                    s.sports += 1;
                }

                const type = normalize(record.discipline_req_shortname);
                const code = normalize(record.course_code);
                if (hasCredits && !isDuplicate) {
                    if (type === 'mjco' || type === 'mjel') s.major_earned_credits += credits;
                    if (type === 'mnco' || type === 'mnel') s.minor_earned_credits += credits;
                }
                
                if (!isDuplicate) {
                    if (type === 'mjco') {
                        const area = normalize(s.major);
                        const clusterId = (clusterLookup[area] && clusterLookup[area]['major']) 
                            ? clusterLookup[area]['major'].idMap[code] 
                            : null;
                        s.major_core_satisfied.add(clusterId ? `CLUSTER_${clusterId}` : code);
                    }
                    if (type === 'mnco') {
                        const area = normalize(s.minor);
                        const clusterId = (clusterLookup[area] && clusterLookup[area]['minor']) 
                            ? clusterLookup[area]['minor'].idMap[code] 
                            : null;
                        s.minor_core_satisfied.add(clusterId ? `CLUSTER_${clusterId}` : code);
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

            // --- Study Abroad Integration: Update Satisfied Cores and Credits ---
            studyAbroadData.forEach(sa => {
                const s = studentMap[sa.student_id];
                if (!s) return;

                const mappedCode = normalize(sa.flame_course_mapped);
                if (!mappedCode) return;

                const saCredits = parseFloat(sa.credits) || 0;
                const areaMaj = normalize(s.major);
                const areaMin = normalize(s.minor);

                // 1. Check if it fits Major Core (contextualized by Area-Category targets)
                const isMajorCore = (targetMapRefined[areaMaj] && targetMapRefined[areaMaj]['major'] && targetMapRefined[areaMaj]['major'].has(mappedCode)) ||
                                    (prereqCache.some(pc => normalize(pc.specialization) === areaMaj && normalize(pc.category) === 'major' && (pc.prerequisite_courses || []).includes(mappedCode)));
                
                if (isMajorCore) {
                    const clusterId = (clusterLookup[areaMaj] && clusterLookup[areaMaj]['major']) 
                        ? clusterLookup[areaMaj]['major'].idMap[mappedCode] 
                        : null;
                    const identity = clusterId ? `CLUSTER_${clusterId}` : mappedCode;
                    
                    if (!s.major_core_satisfied.has(identity)) {
                        s.major_core_satisfied.add(identity);
                        s.major_earned_credits += saCredits;
                        // console.log(`[Export Audit] Student ${s.student_id} Major Core ${mappedCode} satisfied via Study Abroad (${saCredits} cr)`);
                    }
                }

                // 2. Check if it fits Minor Core
                const isMinorCore = (targetMapRefined[areaMin] && targetMapRefined[areaMin]['minor'] && targetMapRefined[areaMin]['minor'].has(mappedCode)) ||
                                    (prereqCache.some(pc => normalize(pc.specialization) === areaMin && normalize(pc.category) === 'minor' && (pc.prerequisite_courses || []).includes(mappedCode)));

                if (isMinorCore) {
                    const clusterId = (clusterLookup[areaMin] && clusterLookup[areaMin]['minor']) 
                        ? clusterLookup[areaMin]['minor'].idMap[mappedCode] 
                        : null;
                    const identity = clusterId ? `CLUSTER_${clusterId}` : mappedCode;

                    if (!s.minor_core_satisfied.has(identity)) {
                        s.minor_core_satisfied.add(identity);
                        s.minor_earned_credits += saCredits;
                        // console.log(`[Export Audit] Student ${s.student_id} Minor Core ${mappedCode} satisfied via Study Abroad (${saCredits} cr)`);
                    }
                }
            });

            // Shortfall Lookup Maps
            const makeMap = (arr) => arr.reduce((acc, x) => { acc[x.student_id] = x; return acc; }, {});
            const ensureNum = (arr) => arr.map(x => ({ ...x, student_id: Number(x.student_id) }));

            // Use the cohort-filtered arrays built above
            const cgpaMap = makeMap(ensureNum(cgpaFiltered));
            const sportsMap = makeMap(ensureNum(sportsFiltered));
            const foundMap = makeMap(ensureNum(foundFiltered));
            const expMap = makeMap(ensureNum(expFiltered));
            const uokFineMap = makeMap(ensureNum(uokFineFiltered));
            const uokGlobalMap = makeMap(ensureNum(uokGlobalFiltered));
            const uokHumanMap = makeMap(ensureNum(uokHumanFiltered));
            const uokPhysMap = makeMap(ensureNum(uokPhysFiltered));
            const uokSocialMap = makeMap(ensureNum(uokSocialFiltered));
            const specMajorMap = makeMap(ensureNum(specMajorFiltered));
            const specMinorMap = makeMap(ensureNum(specMinorFiltered));
            const othersShortfallMap = makeMap(ensureNum(othersFiltered));
            // Specs can have multiple lines per student maybe? Assuming one shortfall obj per student in DB design or we handle multiples
            // The models usually store one row per shortfall context, but findAll returns rows. 
            // Specs are unique by student-sem usually? Wait, findAll returns arrays. 
            // For JSON consolidation, strictly following user order: Foundation -> Exp -> UoK -> Sports -> CGPA.
            // (Note: Major/Minor shortfalls not explicitly asked for in the JSON text prompt, user said "Order of Jsno... Foundation... Experinatial... Uoks... Sports... CGPA")

            const generalReportData = Object.values(studentMap).map(s => {
                // Finalize CGPA
                let finalCgpa = '';
                // Fallback logic: check max_term, if null check max_term - 1...
                for (let t = s.max_term; t >= 1; t--) {
                    if (s.cgpa_map[t]) {
                        finalCgpa = s.cgpa_map[t];
                        break;
                    }
                }

                s.cgpa = finalCgpa;
                s.total_earned_credits = s.program_credits_max;

                // Format Student ID as number
                const studentIdNum = Number(s.student_id);
                if (!isNaN(studentIdNum)) {
                    s.student_id = studentIdNum;
                }

                // Add Target Core Counts from Annexure OR Prerequisite Cache (for Year 1 / specific logic)
                const getBestTarget = (spec, cat) => {
                    if (!spec) return 0;
                    const s = normalize(spec);
                    const c = normalize(cat);
                    
                    // Priority 1: Prereq Cache — only trust it if count is > 0.
                    // A value of 0 means the cache entry has empty prerequisite_courses;
                    // fall through to the annexure in that case to avoid masking real targets.
                    if (prereqTargetMap[s] && prereqTargetMap[s][c] > 0) {
                        return prereqTargetMap[s][c];
                    }
                    
                    // Priority 2: Standard Annexure Count (Fallback for other batches)
                    return getTargetCountRefined(spec, cat);
                };

                const majorTarget = getBestTarget(s.major, 'Major');
                const minorTarget = getBestTarget(s.minor, 'Minor');

                s.major_core_count = `${s.major_core_satisfied.size} (${majorTarget})`;
                s.minor_core_count = `${s.minor_core_satisfied.size} (${minorTarget})`;

                // Adjust Major/Minor text if empty
                if (!s.major) s.major = 'Undeclared Major';
                if (!s.minor) s.minor = 'Undeclared Minor';
                if (s.value_added === 0) s.value_added = ''; // Keep blank if 0 (implied "no value added courses")? User said "DO NOT HAVE value... KEEP IT BLANK". If sum is 0, arguably they have none.

                // Build Shortfall Comment JSON
                const parts = {};

                // 1. Foundation
                if (foundMap[s.student_id]) {
                    const f = foundMap[s.student_id];
                    const fParts = {};
                    if (f.missing_courses && f.missing_courses.length) fParts['MISSING COURSES'] = f.missing_courses; // Array or string? DB is text[] or JSON? usually array in model.
                    if (f.failed_courses && f.failed_courses.length) fParts['FAILED COURSES'] = f.failed_courses;
                    if (Object.keys(fParts).length > 0) parts['FOUNDATION CORE'] = fParts;
                }

                // 2. Experiential
                if (expMap[s.student_id]) {
                    const e = expMap[s.student_id];
                    const eParts = {};
                    // Check schema for ExpShortfall columns. Usually 'missing_programs', 'failed_programs'? 
                    // Assuming standard structure or jsonb.
                    // Checking implementation of ExperientialLearningShortfall.js... usually has missing_... failed_...
                    // Let's assume standard arrays.
                    if (e.missing_programs && e.missing_programs.length) eParts['MISSING PROGRAMS'] = e.missing_programs;
                    if (e.failed_programs && e.failed_programs.length) eParts['FAILED PROGRAMS'] = e.failed_programs; // user said "MISSING COURSES" but for Exp it's programs? User said "Experinatial Learning Short in json order...". I'll use generic keys if unsure, but user exmple used "MISSING COURSES". I will use what's likely in data.
                    if (Object.keys(eParts).length > 0) parts['EXPERIENTIAL LEARNING'] = eParts;
                }

                // 3. UoK
                const uoks = [
                    { name: 'UOK - FINE & PERFORMING ARTS', data: uokFineMap[s.student_id] },
                    { name: 'UOK - GLOBAL STUDIES', data: uokGlobalMap[s.student_id] },
                    { name: 'UOK - HUMANITIES', data: uokHumanMap[s.student_id] },
                    { name: 'UOK - PHYSICAL & NATURAL SCIENCES', data: uokPhysMap[s.student_id] },
                    { name: 'UOK - SOCIAL SCIENCES', data: uokSocialMap[s.student_id] }
                ];
                uoks.forEach(u => {
                    if (u.data) {
                        // Use the detailed shortfall message from the database if it exists
                        // Otherwise fallback to user-instructed defaults based on count_met
                        let msg = u.data.shortfall_detail || '';
                        
                        if (!msg) {
                            const val = u.data.count_met;
                            if (val == 0) msg = 'NOT COMPLETED';
                            else if (val == 1) msg = 'FAILED COURSE';
                        }

                        if (msg) parts[u.name] = msg;
                    }
                });

                // 3a. Major Specialization
                if (specMajorMap[s.student_id]) {
                    const sm = specMajorMap[s.student_id];
                    const smParts = {};
                    if (sm.missing_courses && sm.missing_courses.length) smParts['MISSING COURSES'] = sm.missing_courses;
                    if (sm.failed_courses && sm.failed_courses.length) smParts['FAILED COURSES'] = sm.failed_courses;
                    if (Object.keys(smParts).length > 0) parts['MAJOR'] = smParts;
                }

                // 3b. Minor Specialization
                if (specMinorMap[s.student_id]) {
                    const sm = specMinorMap[s.student_id];
                    const smParts = {};
                    if (sm.missing_courses && sm.missing_courses.length) smParts['MISSING COURSES'] = sm.missing_courses;
                    if (sm.failed_courses && sm.failed_courses.length) smParts['FAILED COURSES'] = sm.failed_courses;
                    if (Object.keys(smParts).length > 0) parts['MINOR'] = smParts;
                }

                // 4. Sports
                if (sportsMap[s.student_id]) {
                    // User: "value is in the column 'shortfall_details:'"
                    if (sportsMap[s.student_id].shortfall_details) {
                        parts['SPORTS'] = sportsMap[s.student_id].shortfall_details;
                    }
                }

                // 4.5. Others Shortfall (Prerequisites & Duplicates)
                if (othersShortfallMap[s.student_id]) {
                    if (othersShortfallMap[s.student_id].shortfall_detail) {
                        parts['OTHERS SHORTFALL'] = othersShortfallMap[s.student_id].shortfall_detail.split('\n');
                    }
                }

                // 5. CGPA
                if (cgpaMap[s.student_id]) {
                    // User: "cumulative_gpa: value itself"
                    parts['CGPA'] = `cumulative_gpa: ${cgpaMap[s.student_id].cumulative_gpa}`;
                }

                // Format Rich Text for Excel
                if (Object.keys(parts).length > 0) {
                    const richText = [];
                    let isFirst = true;

                    for (const [section, content] of Object.entries(parts)) {
                        if (!isFirst) {
                            richText.push({ text: '\n\n' });
                        }
                        isFirst = false;

                        // Section Header
                        richText.push({ font: { bold: true }, text: `${section}\n` });

                        if (typeof content === 'string') {
                            richText.push({ text: `  • ${content}` });
                        } else if (Array.isArray(content)) {
                            content.forEach((item, idx) => {
                                richText.push({ text: `  • ${item}${idx < content.length - 1 ? '\n' : ''}` });
                            });
                        } else if (typeof content === 'object') {
                            const subKeys = Object.keys(content);
                            subKeys.forEach((subKey, idx) => {
                                const subVal = Array.isArray(content[subKey]) ? content[subKey].join(', ') : content[subKey];
                                const cleanSubKey = subKey.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
                                richText.push({ text: `  • ${cleanSubKey}: ${subVal}${idx < subKeys.length - 1 ? '\n' : ''}` });
                            });
                        }
                    }
                    s.shortfall_comment = { richText };
                } else {
                    s.shortfall_comment = '';
                }

                // Stamp cohort on the student row
                s.cohort = cohortLabel(s.student_id);

                return s;
            });

            console.log(`[Export Audit] General Audit Rows: ${generalReportData.length}`);

            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'Academic Planning System';
            workbook.created = new Date();

            const addSheet = (name, data, columns) => {
                if (!data || data.length === 0) return;
                const sheet = workbook.addWorksheet(name);
                sheet.columns = columns;
                sheet.addRows(data);

                // Styling
                sheet.getRow(1).font = { bold: true };
                sheet.getRow(1).fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: 'FFE0E0E0' }
                };
                sheet.columns.forEach(column => {
                    column.width = column.header.length < 20 ? 20 : column.header.length + 5;
                    // Standard alignment ensures Top reading
                    column.alignment = { vertical: 'top', wrapText: true };
                });
                
                // Extra formatting specifically for the General Report comment column
                if (name === 'General Audit Report') {
                    const lastCol = sheet.getColumn(columns.length); 
                    lastCol.width = 65; 
                }
            };

            // 1. General Audit Report (First Sheet)
            addSheet('General Audit Report', generalReportData, [
                { header: 'Batch', key: 'batch' },
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Cohort', key: 'cohort' },
                { header: 'Foundation Core', key: 'foundation_core' },
                { header: 'Experiential Learning', key: 'experiential_learning' },
                { header: 'UoK - Fine & Performing Arts', key: 'uok_fine' },
                { header: 'UoK - Global Studies', key: 'uok_global' },
                { header: 'UoK - Humanities', key: 'uok_human' },
                { header: 'UoK - Physical & Natural Sciences', key: 'uok_phys' },
                { header: 'UoK - Social Sciences', key: 'uok_social' },
                { header: 'Sports', key: 'sports' },
                { header: 'Value Added Courses', key: 'value_added' },
                { header: 'Major', key: 'major' },
                { header: 'Major Earned Credits', key: 'major_earned_credits' },
                { header: 'Major Core Count', key: 'major_core_count' },
                { header: 'Minor', key: 'minor' },
                { header: 'Minor Earned Credits', key: 'minor_earned_credits' },
                { header: 'Minor Core Count', key: 'minor_core_count' },
                { header: 'CGPA', key: 'cgpa' },
                { header: 'Total Earned Credits', key: 'total_earned_credits' },
                { header: 'Shortfall Comment', key: 'shortfall_comment' }
            ]);

            // UoK Sheets - use cohort-filtered arrays
            addSheet('UoK Fine Arts', ensureNum(uokFineFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Global Studies', ensureNum(uokGlobalFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Humanities', ensureNum(uokHumanFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Physical Sciences', ensureNum(uokPhysFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
            addSheet('UoK Social Sciences', ensureNum(uokSocialFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Requirement Met', key: 'count_met' }
            ]);
 
            // Sports
            addSheet('Sports', ensureNum(sportsFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Total Passes', key: 'total_passes' },
                { header: 'Shortfall', key: 'shortfall' }
            ]);
 
            // CGPA
            addSheet('CGPA', ensureNum(cgpaFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Cumulative GPA', key: 'cumulative_gpa' },
                { header: 'Status', key: 'cgpa_status' }
            ]);
 
            // Specialization
            const formatArray = (arr) => Array.isArray(arr) ? arr.join(', ') : (arr || '');
 
            addSheet('Spec Major', ensureNum(specMajorFiltered).map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Major', key: 'major' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);
 
            addSheet('Spec Minor', ensureNum(specMinorFiltered).map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Minor', key: 'minor' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);
 
            // Experiential
            addSheet('Experiential Learning', ensureNum(expFiltered).map(d => ({
                ...d,
                missing: formatArray(d.missing_programs),
                failed: formatArray(d.failed_programs)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Missing Programs', key: 'missing' },
                { header: 'Failed Programs', key: 'failed' }
            ]);
 
            // Foundation
            addSheet('Foundation Core', ensureNum(foundFiltered).map(d => ({
                ...d,
                missing: formatArray(d.missing_courses),
                failed: formatArray(d.failed_courses)
            })), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Missing Courses', key: 'missing' },
                { header: 'Failed Courses', key: 'failed' }
            ]);

            // Others Shortfalls
            addSheet('Others Shortfalls', ensureNum(othersFiltered), [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Major', key: 'major' },
                { header: 'Minor', key: 'minor' },
                { header: 'Shortfall Details', key: 'shortfall_detail' }
            ]);

            // Credits Shortfall (Major + Minor combined, with Cohort tag)
            // Use the cohort-filtered arrays so only the selected cohort's shortfalls appear
            const creditsShortfallRows = [
                ...ensureNum(creditsMajorFiltered).map(r => ({
                    student_id: r.student_id,
                    student_name: r.student_name,
                    type: 'Major',
                    cohort: cohortLabel(r.student_id),
                    credits_earned: r.major_earned_credits,
                    threshold: r.threshold,
                    shortfall: r.shortfall,
                    shortfall_detail: `Major earned credits: ${r.major_earned_credits || 0}`,
                    audit_date: r.audit_date ? new Date(r.audit_date).toLocaleDateString() : ''
                })),
                ...ensureNum(creditsMinorFiltered).map(r => ({
                    student_id: r.student_id,
                    student_name: r.student_name,
                    type: 'Minor',
                    cohort: cohortLabel(r.student_id),
                    credits_earned: r.minor_earned_credits,
                    threshold: r.threshold,
                    shortfall: r.shortfall,
                    shortfall_detail: `Minor earned credits: ${r.minor_earned_credits || 0}`,
                    audit_date: r.audit_date ? new Date(r.audit_date).toLocaleDateString() : ''
                }))
            ].sort((a, b) => String(a.student_id).localeCompare(String(b.student_id)));

            addSheet('Credits Shortfall', creditsShortfallRows, [
                { header: 'Student ID', key: 'student_id' },
                { header: 'Student Name', key: 'student_name' },
                { header: 'Type', key: 'type' },
                { header: 'Cohort', key: 'cohort' },
                { header: 'Credits Earned', key: 'credits_earned' },
                { header: 'Shortfall Details', key: 'shortfall_detail' },
                { header: 'Audit Date', key: 'audit_date' }
            ]);

            if (workbook.worksheets.length === 0) {
                return res.status(404).json({ message: 'No audited data found to export for the selected criteria' });
            }

            const modeLabel = auditMode === 'specific' ? `-${period || 'Specific'}-Specific` : '';
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename="${batch}-${normalizedYear}${modeLabel}-Audit.xlsx"`);

            await workbook.xlsx.write(res);
            res.end();

        } catch (error) {
            console.error('[Export Error]:', error);
            res.status(500).json({ message: 'Internal Server Error', error: error.message });
        }
    }
};

module.exports = exportController;
