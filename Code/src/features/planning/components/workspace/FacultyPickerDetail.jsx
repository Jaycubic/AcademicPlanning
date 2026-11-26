// src/components/planning/workspace/FacultyPickerDetail.jsx
import { VStack, HStack, Text, Divider, Box, Badge } from '@chakra-ui/react';
import { FacultyTypeChip } from './FacultyTypeChip';
import { LoadBar } from './LoadBar';
import { FeedbackPanel } from './FeedbackPanel';
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';

/**
 * Right-side detail pane of FacultyPicker — shows for the highlighted option.
 * Shows name, load, then FeedbackPanel for pre-commit review.
 */
export function FacultyPickerDetail({ faculty, courseCode, row, feedbackMap, workload = 12 }) {
  if (!faculty) {
    return (
      <Box p={4} color="gray.400" fontSize="sm">
        Hover over a faculty member to see details
      </Box>
    );
  }

  const plannedCredits = (faculty.planned_load ?? 0) + (row?.credits ?? 0);
  const isOverload = plannedCredits > (faculty.workload_credits ?? workload);
  const feedbackData = feedbackMap?.get(faculty.faculty_id);
  const isFeedbackLow = feedbackData?.band === 'LOW';

  return (
    <VStack align="stretch" spacing={3} p={3} h="100%" overflowY="auto">
      {/* Name & type */}
      <VStack align="start" spacing={0.5}>
        <Text fontWeight="bold" fontSize="sm">{faculty.name}</Text>
        <HStack spacing={1.5}>
          <FacultyTypeChip type={faculty.employment_type} />
          {faculty.department_short && (
            <Text fontSize="xs" color="gray.500">{faculty.department_short}</Text>
          )}
        </HStack>
      </VStack>

      {/* Load */}
      <Box>
        <Text fontSize="xs" color="gray.500" mb={1}>
          This cycle: {faculty.planned_load ?? 0}/{faculty.workload_credits ?? workload} credits
        </Text>
        <LoadBar
          planned={faculty.planned_load ?? 0}
          workload={faculty.workload_credits ?? workload}
        />
      </Box>

      {/* Warnings */}
      {isOverload && (
        <HStack
          bg="orange.50"
          borderRadius="md"
          px={2}
          py={1.5}
          spacing={1.5}
          borderLeft="3px solid"
          borderColor="orange.400"
        >
          <ExclamationTriangleIcon width={14} height={14} style={{ color: '#DD6B20' }} />
          <Text fontSize="xs" color="orange.700">
            Would reach {plannedCredits}/{faculty.workload_credits ?? workload}
          </Text>
        </HStack>
      )}
      {isFeedbackLow && (
        <Box
          bg="red.50"
          borderRadius="md"
          px={2}
          py={1.5}
          borderLeft="3px solid"
          borderColor="red.400"
        >
          <Text fontSize="xs" color="red.700">Below 70% of scale in recent terms</Text>
        </Box>
      )}

      <Divider />

      {/* Feedback */}
      <FeedbackPanel facultyId={faculty.faculty_id} courseCode={courseCode} />
    </VStack>
  );
}
