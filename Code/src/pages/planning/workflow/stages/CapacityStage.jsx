// Code/src/pages/planning/workflow/stages/CapacityStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function CapacityStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 6: Capacity Review</Heading>
        <Text fontSize="sm" color="gray.500">
          Compute section counts, balance classroom capacities, and set overrides. (Implemented in Phase 8).
        </Text>
      </VStack>
    </Box>
  );
}
