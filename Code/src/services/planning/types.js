// src/services/planning/types.js
/**
 * @typedef {Object} Cycle
 * @property {number} id
 * @property {string} academic_year - e.g. "AY 2027-28"
 * @property {string} [annexure_academic_year]
 * @property {'DRAFT'|'DEMAND_READY'|'SECTIONED'|'FACULTY_ENTRY'|'UNDER_REVIEW'|'LOCKED'} status
 * @property {boolean} is_baseline
 * @property {number} [prior_cycle_id]
 * @property {number} default_capacity
 * @property {number} min_tail_ratio
 * @property {'FILL_THEN_REBALANCE'|'EVEN'} sectioning_strategy
 * @property {number} workload_credits_per_faculty
 * @property {Object} [config]
 * @property {string[]} [allowed_transitions]
 * @property {string} [created_at]
 * @property {string} [updated_at]
 */

/**
 * @typedef {Object} OfferingRow
 * @property {number} id
 * @property {number} cycle_id
 * @property {string} batch
 * @property {string} semester
 * @property {number} semester_no
 * @property {string} course_code
 * @property {string} course_title
 * @property {number} credits
 * @property {string} area
 * @property {string} department
 * @property {string} school
 * @property {number|null} department_id
 * @property {number|null} school_id
 * @property {string|null} major
 * @property {string|null} minor
 * @property {number} demand_count
 * @property {number} major_demand
 * @property {number} secondary_major_demand
 * @property {number} minor_demand
 * @property {number} sections_count
 * @property {number} capacity_total
 * @property {number} enrolled_total
 * @property {number} gap
 * @property {number} capacity_resolved
 * @property {'CYCLE_DEFAULT'|'POLICY_BATCH_COURSE'|'POLICY_COURSE'|'POLICY_AREA'|'ANNEXURE'} capacity_source
 * @property {'DEMAND'|'MANUAL'|'COPY_FORWARD'|'XLSX'} source
 * @property {string} status
 * @property {Object} [flags]
 * @property {string} updated_at
 */

/**
 * @typedef {Object} SectionRow
 * @property {number} id
 * @property {number} section_pk - Primary key of plan_section
 * @property {number} cycle_id
 * @property {number} offering_id
 * @property {string} batch
 * @property {string} semester
 * @property {number} semester_no
 * @property {string} course_code
 * @property {string} course_title
 * @property {number} credits
 * @property {string|null} section_id
 * @property {number} capacity
 * @property {number} enrolled
 * @property {string} area
 * @property {string} department
 * @property {string} school
 * @property {number|null} department_id
 * @property {number|null} school_id
 * @property {string|null} major
 * @property {string|null} minor
 * @property {string|null} pf_type
 * @property {string|null} pf_name
 * @property {number|null} pf_credits
 * @property {number|null} pf_faculty_id
 * @property {string|null} sf_name
 * @property {string|null} sf_type
 * @property {number|null} sf_credits
 * @property {number|null} sf_faculty_id
 * @property {string|null} remark
 * @property {'ENGINE'|'MANUAL'|'COPY_FORWARD'|'XLSX'} source
 * @property {'ACTIVE'|'CANCELLED'} status
 * @property {boolean} locked
 * @property {boolean} is_merged
 * @property {boolean} credits_ok
 * @property {string} updated_at
 */

/**
 * @typedef {Object} Finding
 * @property {string} rule - e.g. "V001", "V005"
 * @property {'ERROR'|'WARN'|'INFO'} severity
 * @property {string} message
 * @property {string} [hint]
 * @property {number} [offering_id]
 * @property {number} [section_pk]
 * @property {string} [course_code]
 * @property {string} [batch]
 */

/**
 * @typedef {Object} Scope
 * @property {boolean} is_admin
 * @property {Array<{id: number, name: string}>} departments
 * @property {Array<{id: number, name: string}>} schools
 * @property {{review: boolean, submit: boolean, edit: boolean}} [can]
 */

export {};
