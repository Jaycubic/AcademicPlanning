// Code/src/pages/planning/workflow/stages/AllocationStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function AllocationStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 3: Course Allocation Run</Heading>
        <Text fontSize="sm" color="gray.500">
          Compute deterministic cohort courses and preview headcounts. (Implemented in Phase 5).
        </Text>
      </VStack>
    </Box>
  );
}
