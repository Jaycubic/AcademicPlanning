// src/components/planning/grid/columns.js
/**
 * SECTION_COLUMNS registry — contract between P7 and P8.
 * Do NOT rename keys. P8 registers cell renderers via CELL_RENDERERS.
 */
export const SECTION_COLUMNS = [
  { key: 'batch',       label: 'Batch',               width: 150, sticky: true, sortable: true, defaultVisible: true,  locked: true },
  { key: 'semester',    label: 'Semester',             width: 90,  sortable: 'semester_no' },
  { key: 'course_code', label: 'Course Code',          width: 110, sticky: true, sortable: true, defaultVisible: true,  locked: true },
  { key: 'course_title',label: 'Course Title',         width: 280, sortable: true },
  { key: 'credits',     label: 'Credits',              width: 70,  align: 'right', sortable: true },
  { key: 'section_id',  label: 'Section ID',           width: 130, sortable: true },
  { key: 'capacity',    label: 'Capacity',             width: 90,  align: 'right', sortable: true },
  { key: 'enrolled',    label: 'Enrolled',             width: 80,  align: 'right', defaultVisible: false },
  { key: 'major',       label: 'Major',                width: 100, mobile: true },
  { key: 'minor',       label: 'Minor',                width: 100 },
  { key: 'area',        label: 'Area',                 width: 170 },
  { key: 'department',  label: 'Department',           width: 190, sortable: true, mobile: true },
  { key: 'school',      label: 'School',               width: 220, defaultVisible: false },
  { key: 'pf_type',     label: 'PF Regular/Visiting',  width: 120 },
  { key: 'pf_name',     label: 'Primary Faculty',      width: 200, sortable: true, mobile: true },
  { key: 'pf_credits',  label: 'PF Credits',           width: 90,  align: 'right' },
  { key: 'sf_name',     label: 'Secondary Faculty',    width: 200, defaultVisible: false },
  { key: 'sf_type',     label: 'SF Regular/Visiting',  width: 120, defaultVisible: false },
  { key: 'sf_credits',  label: 'SF Credits',           width: 90,  align: 'right', defaultVisible: false },
  { key: 'remark',      label: 'Remark',               width: 220 },
  { key: 'source',      label: 'Source',               width: 100 },
  { key: '_actions',    label: '',                     width: 48,  locked: true },
]

/**
 * Cell renderer registry.
 * P8 registers renderers for: pf_name, pf_type, pf_credits, sf_name, sf_type, sf_credits, remark, pf_feedback
 * Signature: ({ row, column, value, disabled, disabledReason, patchRow, refetch, ctx }) => ReactNode
 */
export const CELL_RENDERERS = {}
