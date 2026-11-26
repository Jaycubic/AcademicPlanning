// src/components/planning/workspace/FacultyOptionRow.jsx
import { Box, HStack, VStack, Text } from '@chakra-ui/react';
import { FacultyTypeChip } from './FacultyTypeChip';
import { LoadBar } from './LoadBar';
import { FeedbackChip } from './FeedbackChip';

/**
 * Single row in the FacultyPicker list.
 */
export function FacultyOptionRow({
  faculty,
  isHighlighted,
  feedbackData,
  onMouseEnter,
  onClick,
  workload = 12,
}) {
  const isInactive = faculty.is_active === false;

  return (
    <Box
      id={`faculty-option-${faculty.faculty_id}`}
      role="option"
      aria-selected={isHighlighted}
      px={3}
      py={2}
      bg={isHighlighted ? 'blue.50' : 'white'}
      _hover={{ bg: 'gray.50', cursor: 'pointer' }}
      borderBottom="1px solid"
      borderColor="gray.100"
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      opacity={isInactive ? 0.6 : 1}
    >
      <HStack spacing={2} justify="space-between">
        <VStack align="start" spacing={0} minW={0}>
          <HStack spacing={1.5} wrap="wrap">
            <Text fontWeight="semibold" fontSize="sm" noOfLines={1}>
              {faculty.name}
            </Text>
            {isInactive && (
              <Box
                as="span"
                fontSize="2xs"
                color="gray.400"
                bg="gray.100"
                px={1}
                borderRadius="sm"
              >
                inactive
              </Box>
            )}
          </HStack>
          <HStack spacing={1.5}>
            <FacultyTypeChip type={faculty.employment_type} />
            {faculty.department_short && (
              <Text fontSize="2xs" color="gray.500">
                {faculty.department_short}
              </Text>
            )}
          </HStack>
        </VStack>
        <HStack spacing={1.5} flexShrink={0}>
          <LoadBar
            planned={faculty.planned_load ?? 0}
            workload={faculty.workload_credits ?? workload}
          />
          <FeedbackChip data={feedbackData} size="xs" />
        </HStack>
      </HStack>
    </Box>
  );
}
