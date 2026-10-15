// Code/src/pages/planning/workflow/stages/CrossListStage.jsx
import React from 'react';
import { Box, Heading, Text, VStack } from '@chakra-ui/react';

export default function CrossListStage({ cycle, stage, onDataMutated }) {
  return (
    <Box p={6}>
      <VStack align="stretch" spacing={4}>
        <Heading size="sm" color="gray.700">Stage 2: Cross-Listing Rules</Heading>
        <Text fontSize="sm" color="gray.500">
          Manage cross-listing rules, parent/child courses, and combine criteria. (Implemented in Phase 4).
        </Text>
      </VStack>
    </Box>
  );
}
