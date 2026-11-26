// src/components/planning/workspace/cells/FeedbackCell.jsx
import { Skeleton } from '@chakra-ui/react';
import { useDisclosure } from '@chakra-ui/react';
import { FeedbackChip } from '../FeedbackChip';
import { FeedbackDrawer } from '../FeedbackDrawer';

/**
 * Feedback chip cell — reads from ctx.feedbackMap.
 * Clicking opens FeedbackDrawer for the PF.
 */
export function FeedbackCell({ row, ctx }) {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const facultyId = row.pf_faculty_id;
  const data = ctx?.feedbackMap?.get(facultyId);

  // data === undefined means still loading; data === null means no data
  const isLoading = data === undefined && !!facultyId;

  if (isLoading) return <Skeleton height="20px" width="60px" borderRadius="full" />;

  return (
    <>
      <FeedbackChip
        data={data ?? null}
        size="sm"
        facultyId={facultyId}
        onOpen={onOpen}
      />
      {isOpen && (
        <FeedbackDrawer
          isOpen={isOpen}
          onClose={onClose}
          facultyId={facultyId}
          facultyName={row.pf_name}
          cycleId={ctx?.cycle?.id}
          scope={ctx?.scope}
        />
      )}
    </>
  );
}
