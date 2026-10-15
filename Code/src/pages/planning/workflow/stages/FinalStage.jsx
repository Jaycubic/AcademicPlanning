// Code/src/pages/planning/workflow/stages/FinalStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function FinalStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 9: Final Review & Baseline Lock</Heading>
        <Text fontSize="sm" color="gray.500">
          Cycle sign-off, validation suite, and baseline snapshot lock. (Implemented in Phase 11).
        </Text>
      </VStack>
    </Box>
  );
}
