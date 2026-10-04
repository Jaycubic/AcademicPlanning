// src/components/planning/review/ReviewSectionsTab.jsx
import { Box, HStack, Tag } from '@chakra-ui/react';
import { useState } from 'react';
import { SectionsTable } from '../grid/SectionsTable';
import { useSectionsQuery } from '../../../hooks/planning/useSectionsQuery';
import { useFeedbackMap } from '../../../hooks/planning/useFeedbackMap';
import { buildGridParams } from '../../../utils/planning/gridParams';
import { PfNameCell } from '../workspace/cells/PfNameCell';
import { SfNameCell } from '../workspace/cells/SfNameCell';
import { TypeCell } from '../workspace/cells/TypeCell';
import { CreditsCell } from '../workspace/cells/CreditsCell';
import { RemarkCell } from '../workspace/cells/RemarkCell';
import { FeedbackCell } from '../workspace/cells/FeedbackCell';
import { canEditFaculty } from '../../../utils/planning/editPermissions';
import { SECTION_COLUMNS } from '../grid/columns';

const FACULTY_VISIBLE_KEYS = [
  'batch', 'semester', 'course_code', 'course_title', 'credits',
  'section_id', 'capacity', 'area',
  'pf_type', 'pf_name', 'pf_credits', 'pf_feedback',
  'sf_name', 'sf_type', 'sf_credits', 'remark',
];

const EXTRA_COLUMN = { key: 'pf_feedback', label: 'PF Feedback', width: 120, defaultVisible: true };

/**
 * Sections tab in the ReviewDrawer — read/write depending on Dean's permissions.
 */
export function ReviewSectionsTab({ cycleId, departmentId, cycle, scope, submission }) {
  const [sort, setSort] = useState({ field: null, dir: 'ASC' });
  const [filters, setFilters] = useState({});
  const params = buildGridParams({ sortField: sort.field, sortDir: sort.dir, filters: { department_id: departmentId, ...filters } });
  const { rows, isLoading, patchRow, refetch } = useSectionsQuery(cycleId, params);
  const { feedbackMap } = useFeedbackMap(rows);

  const ctx = { cycle, scope, department: departmentId, feedbackMap };

  const columnsOverride = [
    ...SECTION_COLUMNS,
    EXTRA_COLUMN,
  ];

  const QUICK = [
    { key: 'tbd', label: 'TBD', onClick: () => setFilters((p) => ({ ...p, faculty_status: p.faculty_status === 'tbd' ? '' : 'tbd' })), active: filters.faculty_status === 'tbd' },
    { key: 'missing', label: 'Missing', onClick: () => setFilters((p) => ({ ...p, faculty_status: p.faculty_status === 'missing' ? '' : 'missing' })), active: filters.faculty_status === 'missing' },
    { key: 'remark', label: 'Has remark', onClick: () => setFilters((p) => ({ ...p, has_remark: p.has_remark === 'true' ? '' : 'true' })), active: filters.has_remark === 'true' },
  ];

  return (
    <Box>
      <HStack mb={2} spacing={2}>
        {QUICK.map((q) => (
          <Tag
            key={q.key}
            size="sm"
            variant={q.active ? 'solid' : 'outline'}
            colorScheme={q.active ? 'blue' : 'gray'}
            cursor="pointer"
            onClick={q.onClick}
          >
            {q.label}
          </Tag>
        ))}
      </HStack>
      <SectionsTable
        rows={rows}
        isLoading={isLoading}
        sort={sort}
        onSortChange={(f) => setSort((p) => ({ field: f, dir: p.field === f && p.dir === 'ASC' ? 'DESC' : 'ASC' }))}
        mode="FACULTY"
        visibleColumnKeys={FACULTY_VISIBLE_KEYS}
        columnsOverride={columnsOverride}
        cellRenderers={{
          pf_name: PfNameCell,
          sf_name: SfNameCell,
          pf_type: TypeCell('PRIMARY'),
          sf_type: TypeCell('SECONDARY'),
          pf_credits: CreditsCell('PRIMARY'),
          sf_credits: CreditsCell('SECONDARY'),
          remark: RemarkCell,
          pf_feedback: FeedbackCell,
        }}
        patchRow={patchRow}
        refetch={refetch}
        ctx={ctx}
        disabledReason={(row) => {
          const { reason } = canEditFaculty({ scope, cycle, submission, departmentId: row.department_id });
          return reason;
        }}
      />
    </Box>
  );
}
