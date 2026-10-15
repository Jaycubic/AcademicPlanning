// Code/src/pages/planning/workflow/stages/FacultyStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function FacultyStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 8: Faculty Assignments & Workload</Heading>
        <Text fontSize="sm" color="gray.500">
          Faculty allocation and department head workload sign-offs. (Implemented in Phase 10).
        </Text>
      </VStack>
    </Box>
  );
}
