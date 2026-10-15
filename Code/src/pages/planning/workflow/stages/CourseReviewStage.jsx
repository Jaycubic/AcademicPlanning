// Code/src/pages/planning/workflow/stages/CourseReviewStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function CourseReviewStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 4: Course Decisions & Review</Heading>
        <Text fontSize="sm" color="gray.500">
          Accept, drop, or edit allocated courses, set section minimums and mode. (Implemented in Phase 6).
        </Text>
      </VStack>
    </Box>
  );
}
